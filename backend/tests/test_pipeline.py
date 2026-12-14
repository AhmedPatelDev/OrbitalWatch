"""Tests for Fail2ban SQLite reader, GeoIP fallback, and /api/events pipeline."""

from __future__ import annotations

import asyncio
import importlib
import logging
import os
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import Settings  # noqa: E402
from app.geoip import GeoIPResolver  # noqa: E402
from app.poller import EventHub  # noqa: E402
from app.sources.fail2ban import Fail2banSource  # noqa: E402


def _create_fail2ban_db(db_path: Path, now_epoch: float) -> None:
    recent_epoch = int(now_epoch) - 1800
    older_bips_epoch = int(now_epoch) - 3600
    iso_timestamp = (
        datetime.fromtimestamp(int(now_epoch) - 7200, tz=timezone.utc)
        .strftime("%Y-%m-%d %H:%M:%S")
    )

    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            "CREATE TABLE bans (jail TEXT, ip TEXT, timeofban INTEGER, bantime INTEGER, data TEXT)"
        )
        conn.execute(
            "CREATE TABLE bips (ip TEXT, jail TEXT, timeofban INTEGER, bantime INTEGER)"
        )
        # In both bans and bips -> must be deduplicated
        conn.execute(
            "INSERT INTO bans (jail, ip, timeofban, bantime, data) VALUES (?, ?, ?, ?, ?)",
            ("caddy-scanners", "34.76.65.191", recent_epoch, 3600, "{}"),
        )
        conn.execute(
            "INSERT INTO bips (ip, jail, timeofban, bantime) VALUES (?, ?, ?, ?)",
            ("34.76.65.191", "caddy-scanners", recent_epoch, 3600),
        )
        # Private IP -> must be filtered out
        conn.execute(
            "INSERT INTO bans (jail, ip, timeofban, bantime, data) VALUES (?, ?, ?, ?, ?)",
            ("sshd", "192.168.1.55", recent_epoch, 3600, "{}"),
        )
        # Only present in bips (e.g. purged from bans after dbpurgeage)
        conn.execute(
            "INSERT INTO bips (ip, jail, timeofban, bantime) VALUES (?, ?, ?, ?)",
            ("34.38.171.29", "caddy-scanners", older_bips_epoch, 86400),
        )
        # ISO datetime string in timeofban
        conn.execute(
            "INSERT INTO bips (ip, jail, timeofban, bantime) VALUES (?, ?, ?, ?)",
            ("185.220.101.1", "sshd", iso_timestamp, 7200),
        )
        conn.commit()
    finally:
        conn.close()


def _create_crowdsec_db(db_path: Path, now_epoch: float) -> None:
    created = (
        datetime.fromtimestamp(int(now_epoch) - 900, tz=timezone.utc)
        .isoformat()
        .replace("+00:00", "Z")
    )
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            """
            CREATE TABLE alerts (
                id INTEGER PRIMARY KEY,
                created_at TEXT,
                source_ip TEXT,
                scenario TEXT,
                source_country TEXT,
                source_latitude REAL,
                source_longitude REAL,
                source_scope TEXT,
                simulated INTEGER
            )
            """
        )
        conn.execute(
            "INSERT INTO alerts VALUES (1, ?, ?, ?, ?, ?, ?, ?, 0)",
            (created, "45.33.32.156", "crowdsecurity/ssh-bf", "US", 37.751, -97.822, "Ip"),
        )
        # CAPI community blocklist entry -> must be excluded
        conn.execute(
            "INSERT INTO alerts VALUES (2, ?, ?, ?, ?, ?, ?, ?, 0)",
            (created, "8.8.8.8", "crowdsecurity/community-blocklist", "US", 37.38, -122.08, "CAPI"),
        )
        conn.commit()
    finally:
        conn.close()


def test_fail2ban_reader_bans_and_bips_dedup(tmp_path: Path) -> None:
    now = time.time()
    db_path = tmp_path / "fail2ban.sqlite3"
    _create_fail2ban_db(db_path, now)

    source = Fail2banSource(str(db_path))
    events = source.fetch_events(since_epoch=now - 7 * 86400, initial=True)

    ips = {evt["ip"] for evt in events}
    assert ips == {"34.76.65.191", "34.38.171.29", "185.220.101.1"}
    assert len(events) == 3

    target = next(evt for evt in events if evt["ip"] == "34.76.65.191")
    assert target["source"] == "fail2ban"
    assert target["scenario"] == "caddy-scanners"
    assert target["bantime"] == 3600


def test_geoip_fallback_resolves_caches_and_warns_on_failure(
    caplog: pytest.LogCaptureFixture,
) -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if request.url.path.endswith("/34.76.65.191"):
            return httpx.Response(
                200,
                json={
                    "status": "success",
                    "countryCode": "BE",
                    "city": "Brussels",
                    "lat": 50.9009,
                    "lon": 4.4855,
                },
            )
        return httpx.Response(503, text="Service Unavailable")

    async def run_test() -> None:
        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        resolver = GeoIPResolver(
            mmdb_path=None,
            min_api_interval=0.0,
            http_client=client,
        )
        try:
            first = await resolver.resolve("34.76.65.191")
            second = await resolver.resolve("34.76.65.191")
            assert first is not None
            assert first.lat == pytest.approx(50.9009)
            assert first.lon == pytest.approx(4.4855)
            assert first.country == "BE"
            assert second == first
            # Cached on second call: only 1 HTTP request made
            assert len(calls) == 1

            failed = await resolver.resolve("34.38.171.29")
            assert failed is None
        finally:
            await resolver.close()
            await client.aclose()

    with caplog.at_level(logging.WARNING, logger="orbitalwatch.geoip"):
        asyncio.run(run_test())

    assert any("ip-api.com returned HTTP 503 for 34.38.171.29" in rec.message for rec in caplog.records)


def test_api_events_returns_crowdsec_and_fail2ban_end_to_end(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    now = time.time()
    cs_db = tmp_path / "crowdsec.db"
    f2b_db = tmp_path / "fail2ban.sqlite3"
    _create_crowdsec_db(cs_db, now)
    _create_fail2ban_db(f2b_db, now)

    monkeypatch.setenv("HOME_LAT", "53.75")
    monkeypatch.setenv("HOME_LON", "-2.48")
    monkeypatch.setenv("HOME_LABEL", "Home")
    monkeypatch.setenv("DEMO_MODE", "false")
    monkeypatch.setenv("CROWDSEC_DB_PATH", str(cs_db))
    monkeypatch.setenv("FAIL2BAN_DB_PATH", str(f2b_db))
    monkeypatch.setenv("GEOIP_DB_PATH", "")

    import app.main as main_mod

    main_mod = importlib.reload(main_mod)

    geo_coords = {
        "34.76.65.191": (50.9009, 4.4855, "BE", "Brussels"),
        "34.38.171.29": (50.8503, 4.3517, "BE", "Brussels"),
        "185.220.101.1": (50.1109, 8.6821, "DE", "Frankfurt"),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        ip = request.url.path.rsplit("/", 1)[-1]
        lat, lon, country, city = geo_coords[ip]
        return httpx.Response(
            200,
            json={
                "status": "success",
                "countryCode": country,
                "city": city,
                "lat": lat,
                "lon": lon,
            },
        )

    mock_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    test_settings = Settings(
        home_lat=53.75,
        home_lon=-2.48,
        home_label="Home",
        crowdsec_db_path=str(cs_db),
        fail2ban_db_path=str(f2b_db),
        geoip_db_path=None,
        poll_interval=60,
        max_arcs=100,
        demo_mode=False,
        static_dir=os.getenv("STATIC_DIR", "/app/static"),
        log_level="INFO",
    )
    test_geoip = GeoIPResolver(
        mmdb_path=None,
        min_api_interval=0.0,
        http_client=mock_client,
    )
    test_hub = EventHub(settings=test_settings, geoip=test_geoip)

    monkeypatch.setattr(main_mod, "settings", test_settings)
    monkeypatch.setattr(main_mod, "geoip_resolver", test_geoip)
    monkeypatch.setattr(main_mod, "event_hub", test_hub)

    with caplog.at_level(logging.INFO, logger="orbitalwatch.poller"):
        asyncio.run(test_hub._poll_once(initial=True))

    assert any(
        "Loaded 1 CrowdSec events, 3 Fail2ban events (0 dropped due to missing GeoIP)"
        in rec.message
        for rec in caplog.records
    )

    with TestClient(main_mod.app) as client:
        resp = client.get("/api/events?window=7d")
        assert resp.status_code == 200
        payload = resp.json()

    assert payload["counts"] == {"total": 4, "crowdsec": 1, "fail2ban": 3}
    events = payload["events"]
    sources = {evt["source"] for evt in events}
    assert sources == {"crowdsec", "fail2ban"}

    for evt in events:
        assert isinstance(evt["lat"], (int, float))
        assert isinstance(evt["lon"], (int, float))

    f2b_events = [evt for evt in events if evt["source"] == "fail2ban"]
    assert len(f2b_events) == 3
    assert any(evt["ip"] == "34.76.65.191" and evt["lat"] == pytest.approx(50.9009) for evt in f2b_events)
    assert any(evt["ip"] == "34.38.171.29" and evt["lon"] == pytest.approx(4.3517) for evt in f2b_events)

    asyncio.run(mock_client.aclose())
