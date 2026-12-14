"""Application configuration loaded from environment variables."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import Optional

logger = logging.getLogger("orbitalwatch.config")

_TRUE_VALUES = {"1", "true", "yes", "on"}


def _parse_bool(raw: Optional[str], default: bool = False) -> bool:
    if raw is None:
        return default
    return raw.strip().lower() in _TRUE_VALUES


def _parse_optional_path(name: str, default: str) -> Optional[str]:
    raw = os.getenv(name)
    if raw is None:
        return default
    cleaned = raw.strip()
    return cleaned if cleaned else None


def _parse_int(name: str, default: int, minimum: int = 1) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise ValueError(f"Environment variable {name} must be an integer, got {raw!r}") from exc
    if value < minimum:
        raise ValueError(f"Environment variable {name} must be >= {minimum}, got {value}")
    return value


def _parse_float(name: str, default: Optional[float] = None) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        if default is not None:
            return default
        raise ValueError(f"Required environment variable {name} is not set")
    try:
        return float(raw.strip())
    except ValueError as exc:
        raise ValueError(f"Environment variable {name} must be a float, got {raw!r}") from exc


@dataclass(frozen=True, slots=True)
class Settings:
    """Immutable runtime settings for OrbitalWatch."""

    home_lat: float
    home_lon: float
    home_label: str
    crowdsec_db_path: Optional[str]
    fail2ban_db_path: Optional[str]
    geoip_db_path: Optional[str]
    poll_interval: int
    max_arcs: int
    demo_mode: bool
    static_dir: str
    log_level: str
    caddy_log_path: Optional[str] = None
    caddy_tail_dedupe_seconds: int = 5


def load_settings() -> Settings:
    """Load and validate application settings from environment variables."""
    demo_mode = _parse_bool(os.getenv("DEMO_MODE"), default=False)

    lat_raw = os.getenv("HOME_LAT")
    lon_raw = os.getenv("HOME_LON")

    if demo_mode and (lat_raw is None or not lat_raw.strip()):
        logger.warning("HOME_LAT not set in DEMO_MODE; defaulting to 53.75")
        home_lat = 53.75
    else:
        home_lat = _parse_float("HOME_LAT")

    if demo_mode and (lon_raw is None or not lon_raw.strip()):
        logger.warning("HOME_LON not set in DEMO_MODE; defaulting to -2.48")
        home_lon = -2.48
    else:
        home_lon = _parse_float("HOME_LON")

    if not -90.0 <= home_lat <= 90.0:
        raise ValueError(f"HOME_LAT must be between -90 and 90, got {home_lat}")
    if not -180.0 <= home_lon <= 180.0:
        raise ValueError(f"HOME_LON must be between -180 and 180, got {home_lon}")

    home_label = (os.getenv("HOME_LABEL") or "Home").strip() or "Home"
    crowdsec_db_path = _parse_optional_path("CROWDSEC_DB_PATH", "/data/crowdsec/crowdsec.db")
    fail2ban_db_path = _parse_optional_path("FAIL2BAN_DB_PATH", "/data/fail2ban/fail2ban.sqlite3")
    geoip_db_path = _parse_optional_path("GEOIP_DB_PATH", "/data/geoip/GeoLite2-City.mmdb")
    poll_interval = _parse_int("POLL_INTERVAL", default=5, minimum=1)
    max_arcs = _parse_int("MAX_ARCS", default=100, minimum=1)
    static_dir = (os.getenv("STATIC_DIR") or "/app/static").strip() or "/app/static"
    log_level = (os.getenv("LOG_LEVEL") or "INFO").strip().upper() or "INFO"

    caddy_raw = os.getenv("CADDY_LOG_PATH")
    caddy_log_path = caddy_raw.strip() if caddy_raw and caddy_raw.strip() else None
    caddy_tail_dedupe_seconds = _parse_int("CADDY_TAIL_DEDUPE_SECONDS", default=5, minimum=0)

    return Settings(
        home_lat=home_lat,
        home_lon=home_lon,
        home_label=home_label,
        crowdsec_db_path=crowdsec_db_path,
        fail2ban_db_path=fail2ban_db_path,
        geoip_db_path=geoip_db_path,
        poll_interval=poll_interval,
        max_arcs=max_arcs,
        demo_mode=demo_mode,
        static_dir=static_dir,
        log_level=log_level,
        caddy_log_path=caddy_log_path,
        caddy_tail_dedupe_seconds=caddy_tail_dedupe_seconds,
    )
