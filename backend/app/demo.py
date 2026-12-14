"""Realistic synthetic attack generator for DEMO_MODE."""

from __future__ import annotations

import itertools
import random
import time
from datetime import datetime, timezone
from typing import Optional

from .models import AttackEvent

_DEMO_COUNTER = itertools.count(1)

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
