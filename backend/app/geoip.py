"""GeoIP resolution with local MMDB support, rate-limited API fallback, and LRU cache."""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Optional

import geoip2.database
import geoip2.errors
import httpx

logger = logging.getLogger("orbitalwatch.geoip")

_CACHE_MAX_SIZE = 10_000
_MIN_API_INTERVAL_SECONDS = 1.5


@dataclass(frozen=True, slots=True)
class GeoLocation:
    """Resolved geographic coordinates and metadata for an IP address."""

    lat: float
    lon: float
    country: Optional[str] = None
    city: Optional[str] = None


def normalize_public_ip(raw_ip: Optional[str]) -> Optional[str]:
    """Validate an IP/CIDR string and return canonical IP if globally routable.

    Filters out private, loopback, link-local, multicast, reserved, and unspecified
    addresses (including 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 127.0.0.0/8).
    """
    if not raw_ip:
        return None
    candidate = str(raw_ip).strip()
    if not candidate:
        return None

    try:
        addr = (
            ipaddress.ip_interface(candidate).ip
            if "/" in candidate
            else ipaddress.ip_address(candidate)
        )
    except ValueError:
        return None

    if (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    ):
        return None

    return str(addr)


class GeoIPResolver:
    """Resolve public IP coordinates via optional local MMDB or rate-limited ip-api.com."""

    def __init__(
        self,
        mmdb_path: Optional[str] = None,
        *,
        min_api_interval: float = _MIN_API_INTERVAL_SECONDS,
        http_client: Optional[httpx.AsyncClient] = None,
    ) -> None:
        self._mmdb_path = mmdb_path
        self._min_api_interval = max(0.0, float(min_api_interval))
        self._reader: Optional[geoip2.database.Reader] = None
        self._cache: OrderedDict[str, Optional[GeoLocation]] = OrderedDict()
        self._http_client: Optional[httpx.AsyncClient] = http_client
        self._owns_http_client = http_client is None
        self._api_lock = asyncio.Lock()
        self._last_api_call = 0.0

        if mmdb_path:
            if os.path.isfile(mmdb_path):
                try:
                    self._reader = geoip2.database.Reader(mmdb_path)
                    logger.info("Loaded local GeoIP MMDB database: %s", mmdb_path)
                except Exception as exc:
                    logger.warning(
                        "Failed to open GeoIP MMDB at %s (%s); falling back to ip-api.com",
                        mmdb_path,
                        exc,
                    )
            else:
                logger.info(
                    "GeoIP MMDB not found at %s; using cached ip-api.com fallback",
                    mmdb_path,
                )
        else:
            logger.info("GEOIP_DB_PATH not set; using cached ip-api.com fallback")

    @property
    def has_mmdb(self) -> bool:
        return self._reader is not None

    def _cache_get(self, ip: str) -> tuple[bool, Optional[GeoLocation]]:
        if ip not in self._cache:
            return False, None
        self._cache.move_to_end(ip)
        return True, self._cache[ip]

    def _cache_set(self, ip: str, value: Optional[GeoLocation]) -> None:
        if ip in self._cache:
            self._cache.move_to_end(ip)
        self._cache[ip] = value
        while len(self._cache) > _CACHE_MAX_SIZE:
            self._cache.popitem(last=False)

    def _lookup_mmdb(self, ip: str) -> Optional[GeoLocation]:
        if self._reader is None:
            return None
        try:
            response = self._reader.city(ip)
        except (geoip2.errors.AddressNotFoundError, ValueError):
            return None
        except Exception as exc:
            logger.warning("MMDB lookup failed for %s: %s", ip, exc)
            return None

        lat = response.location.latitude
        lon = response.location.longitude
        if lat is None or lon is None:
            return None

        return GeoLocation(
            lat=float(lat),
            lon=float(lon),
            country=response.country.iso_code,
            city=response.city.name,
        )

    async def _lookup_ip_api(self, ip: str) -> tuple[Optional[GeoLocation], bool]:
        """Query ip-api.com for ``ip``.

        Returns ``(location, should_cache)`` so transient HTTP/network errors are
        retried on subsequent polls rather than permanently cached as ``None``.
        """
        async with self._api_lock:
            found, cached = self._cache_get(ip)
            if found:
                return cached, True

            if self._min_api_interval > 0:
                now = time.monotonic()
                wait_for = self._min_api_interval - (now - self._last_api_call)
                if wait_for > 0:
                    await asyncio.sleep(wait_for)

            if self._http_client is None:
                self._http_client = httpx.AsyncClient(
                    timeout=httpx.Timeout(8.0, connect=5.0),
                    headers={"User-Agent": "OrbitalWatch/1.0"},
                )

            self._last_api_call = time.monotonic()
            try:
                resp = await self._http_client.get(
                    f"http://ip-api.com/json/{ip}",
                    params={"fields": "status,message,countryCode,city,lat,lon"},
                )
            except Exception as exc:
                logger.warning("ip-api.com lookup failed for %s: %s", ip, exc)
                return None, False

            if resp.status_code == 429:
                logger.warning("ip-api.com rate limit hit for %s; backing off", ip)
                self._last_api_call = time.monotonic() + 5.0
                return None, False

            if resp.status_code != 200:
                logger.warning(
                    "ip-api.com returned HTTP %s for %s",
                    resp.status_code,
                    ip,
                )
                return None, False

            try:
                payload = resp.json()
            except Exception as exc:
                logger.warning("ip-api.com returned invalid JSON for %s: %s", ip, exc)
                return None, False

            status = payload.get("status")
            if status != "success":
                message = payload.get("message") or "unknown error"
                logger.warning("ip-api.com lookup failed for %s: %s", ip, message)
                return None, status == "fail"

            lat = payload.get("lat")
            lon = payload.get("lon")
            if lat is None or lon is None:
                logger.warning("ip-api.com response missing coordinates for %s", ip)
                return None, False

            return (
                GeoLocation(
                    lat=float(lat),
                    lon=float(lon),
                    country=payload.get("countryCode") or None,
                    city=payload.get("city") or None,
                ),
                True,
            )

    async def resolve(self, ip: str) -> Optional[GeoLocation]:
        """Resolve coordinates for a public IP, caching permanent hits and misses in LRU."""
        found, cached = self._cache_get(ip)
        if found:
            return cached

        if self._reader is not None:
            location = self._lookup_mmdb(ip)
            self._cache_set(ip, location)
            return location

        location, should_cache = await self._lookup_ip_api(ip)
        if should_cache:
            self._cache_set(ip, location)
        return location

    async def close(self) -> None:
        """Close local MMDB reader and owned HTTP client resources."""
        if self._reader is not None:
            try:
                self._reader.close()
            except Exception:
                pass
            self._reader = None
        if self._http_client is not None and self._owns_http_client:
            try:
                await self._http_client.aclose()
            except Exception:
                pass
            self._http_client = None
