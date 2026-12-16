"""Realistic synthetic attack generator for DEMO_MODE."""

from __future__ import annotations

import itertools
import random
import time
from datetime import datetime, timezone
from typing import Optional

from .models import AccessEvent, AttackEvent

_DEMO_COUNTER = itertools.count(1)
_ACCESS_DEMO_COUNTER = itertools.count(1)

# (country_code, city, lat, lon, ip_prefix)
_ORIGIN_HUBS: tuple[tuple[str, str, float, float, str], ...] = (
    ("US", "Ashburn", 39.0438, -77.4874, "198.51.100"),
    ("US", "Los Angeles", 34.0522, -118.2437, "45.33.32"),
    ("DE", "Frankfurt", 50.1109, 8.6821, "185.220.101"),
    ("NL", "Amsterdam", 52.3676, 4.9041, "193.142.146"),
    ("FR", "Paris", 48.8566, 2.3522, "51.158.112"),
    ("GB", "London", 51.5074, -0.1278, "178.62.94"),
    ("RU", "Moscow", 55.7558, 37.6173, "91.240.118"),
    ("CN", "Beijing", 39.9042, 116.4074, "223.166.152"),
    ("CN", "Shanghai", 31.2304, 121.4737, "114.80.166"),
    ("BR", "Sao Paulo", -23.5505, -46.6333, "177.54.148"),
    ("IN", "Mumbai", 19.0760, 72.8777, "103.21.124"),
    ("SG", "Singapore", 1.3521, 103.8198, "128.199.180"),
    ("JP", "Tokyo", 35.6762, 139.6503, "133.242.18"),
    ("KR", "Seoul", 37.5665, 126.9780, "121.134.88"),
    ("AU", "Sydney", -33.8688, 151.2093, "103.102.44"),
    ("CA", "Toronto", 43.6532, -79.3832, "192.99.45"),
    ("UA", "Kyiv", 50.4501, 30.5234, "194.26.135"),
    ("PL", "Warsaw", 52.2297, 21.0122, "185.156.73"),
    ("TR", "Istanbul", 41.0082, 28.9784, "185.92.2"),
    ("VN", "Ho Chi Minh City", 10.8231, 106.6297, "113.161.72"),
    ("ID", "Jakarta", -6.2088, 106.8456, "103.147.22"),
    ("ZA", "Johannesburg", -26.2041, 28.0473, "196.25.1"),
    ("AR", "Buenos Aires", -34.6037, -58.3816, "190.210.42"),
    ("HK", "Hong Kong", 22.3193, 114.1694, "45.146.164"),
)

_CROWDSEC_SCENARIOS: tuple[str, ...] = (
    "crowdsecurity/ssh-bf",
    "crowdsecurity/ssh-slow-bf",
    "crowdsecurity/http-probing",
    "crowdsecurity/http-bad-user-agent",
    "crowdsecurity/http-path-traversal-probing",
    "crowdsecurity/http-sqli-probing",
    "crowdsecurity/http-cve-2021-41773",
    "crowdsecurity/nginx-req-limit-exceeded",
    "crowdsecurity/iptables-scan-multi_ports",
)

_FAIL2BAN_JAILS: tuple[tuple[str, int], ...] = (
    ("sshd", 3600),
    ("nginx-http-auth", 1800),
    ("nginx-botsearch", 7200),
    ("recidive", 86400),
    ("postfix-sasl", 3600),
    ("dovecot", 3600),
)


def _format_utc(epoch: float) -> str:
    return (
        datetime.fromtimestamp(epoch, tz=timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


def generate_demo_event(epoch: Optional[float] = None) -> AttackEvent:
    """Create a realistic simulated CrowdSec or Fail2ban attack event."""
    ts = float(epoch if epoch is not None else time.time())
    seq = next(_DEMO_COUNTER)
    country, city, base_lat, base_lon, ip_prefix = random.choice(_ORIGIN_HUBS)
    last_octet = random.randint(2, 253)
    ip = f"{ip_prefix}.{last_octet}"

    lat = max(-85.0, min(85.0, round(base_lat + random.uniform(-0.35, 0.35), 4)))
    lon = round(base_lon + random.uniform(-0.35, 0.35), 4)
    if lon > 180.0:
        lon -= 360.0
    elif lon < -180.0:
        lon += 360.0

    is_crowdsec = random.random() < 0.56
    if is_crowdsec:
        return AttackEvent(
            id=f"demo-cs-{seq}",
            source="crowdsec",
            timestamp=_format_utc(ts),
            epoch=ts,
            ip=ip,
            country=country,
            city=city,
            lat=lat,
            lon=lon,
            scenario=random.choice(_CROWDSEC_SCENARIOS),
            bantime=None,
        )

    jail, bantime = random.choice(_FAIL2BAN_JAILS)
    return AttackEvent(
        id=f"demo-f2b-{seq}",
        source="fail2ban",
        timestamp=_format_utc(ts),
        epoch=ts,
        ip=ip,
        country=country,
        city=city,
        lat=lat,
        lon=lon,
        scenario=jail,
        bantime=bantime,
    )


def generate_initial_demo_events(now: Optional[float] = None) -> list[AttackEvent]:
    """Seed realistic demo history across 1h, 24h, and 7d time windows."""
    ref = float(now if now is not None else time.time())
    events: list[AttackEvent] = []

    # Last 1 hour (~24 events)
    for _ in range(24):
        events.append(generate_demo_event(ref - random.uniform(5, 3550)))

    # 1 hour to 24 hours (~32 events)
    for _ in range(32):
        events.append(generate_demo_event(ref - random.uniform(3650, 86200)))

    # 24 hours to 7 days (~24 events)
    for _ in range(24):
        events.append(generate_demo_event(ref - random.uniform(86500, 604000)))

    events.sort(key=lambda evt: evt.epoch)
    return events


_ACCESS_HOSTS: tuple[str, ...] = (
    "jellyfin.ahmedpatel.dev",
    "watch.ahmedpatel.dev",
    "git.ahmedpatel.dev",
    "cloud.ahmedpatel.dev",
    "status.ahmedpatel.dev",
)

_ACCESS_ROUTES: tuple[tuple[str, str, int, float], ...] = (
    ("GET", "/", 200, 0.018),
    ("GET", "/web/index.html", 200, 0.032),
    ("POST", "/Users/AuthenticateByName", 200, 0.145),
    ("GET", "/Sessions", 200, 0.024),
    ("GET", "/api/v1/repos/search", 200, 0.041),
    ("GET", "/login", 302, 0.012),
    ("GET", "/remote.php/dav", 207, 0.068),
    ("GET", "/.env", 403, 0.004),
    ("GET", "/wp-login.php", 404, 0.006),
    ("GET", "/admin/config.json", 404, 0.005),
    ("POST", "/api/v1/webhook", 502, 0.512),
)


_RECURRING_DEMO_VISITORS: tuple[tuple[str, str, float, float, str], ...] = tuple(
    (country, city, lat, lon, f"{prefix}.{10 + idx * 17}")
    for idx, (country, city, lat, lon, prefix) in enumerate(_ORIGIN_HUBS[:14])
)


def generate_demo_access_event(epoch: Optional[float] = None) -> AccessEvent:
    """Create a realistic simulated Caddy HTTP access event."""
    ts = float(epoch if epoch is not None else time.time())
    seq = next(_ACCESS_DEMO_COUNTER)

    if random.random() < 0.80:
        country, city, base_lat, base_lon, ip = random.choice(_RECURRING_DEMO_VISITORS)
        lat = base_lat
        lon = base_lon
    else:
        country, city, base_lat, base_lon, ip_prefix = random.choice(_ORIGIN_HUBS)
        ip = f"{ip_prefix}.{random.randint(2, 253)}"
        lat = max(-85.0, min(85.0, round(base_lat + random.uniform(-0.35, 0.35), 4)))
        lon = round(base_lon + random.uniform(-0.35, 0.35), 4)
        if lon > 180.0:
            lon -= 360.0
        elif lon < -180.0:
            lon += 360.0

    # Weight toward normal 2xx/3xx traffic with occasional 4xx probes and rare 5xx
    roll = random.random()
    if roll < 0.72:
        candidates = [r for r in _ACCESS_ROUTES if 200 <= r[2] < 400]
    elif roll < 0.94:
        candidates = [r for r in _ACCESS_ROUTES if 400 <= r[2] < 500]
    else:
        candidates = [r for r in _ACCESS_ROUTES if r[2] >= 500]

    method, uri, status, base_dur = random.choice(candidates)
    duration = round(base_dur * random.uniform(0.6, 1.8), 4)

    return AccessEvent(
        id=f"demo-acc-{seq}",
        timestamp=_format_utc(ts),
        epoch=ts,
        ip=ip,
        country=country,
        city=city,
        lat=lat,
        lon=lon,
        host=random.choice(_ACCESS_HOSTS),
        method=method,
        uri=uri,
        status=status,
        duration=duration,
    )


def generate_initial_demo_access_events(now: Optional[float] = None) -> list[AccessEvent]:
    """Seed realistic Caddy live access history across the last 30 minutes."""
    ref = float(now if now is not None else time.time())
    events = [
        generate_demo_access_event(ref - random.uniform(2, 1800))
        for _ in range(36)
    ]
    events.sort(key=lambda evt: evt.epoch)
    return events
