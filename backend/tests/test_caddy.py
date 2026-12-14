"""Unit and integration tests for Caddy JSON access log tailing and API endpoints."""

from __future__ import annotations

import asyncio
import importlib
import json
import os
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.access_hub import AccessHub  # noqa: E402
from app.config import Settings  # noqa: E402
from app.geoip import GeoIPResolver  # noqa: E402
from app.sources.caddy import CaddyLogTailer, parse_caddy_line  # noqa: E402


def _caddy_line(
    *,
    ip: str = "34.76.65.191",
    client_ip: str | None = None,
    host: str = "jellyfin.ahmedpatel.dev",
    method: str = "GET",
    uri: str = "/web/index.html",
    status: int = 200,
    ts: float | None = None,
    duration: float = 0.024,
    logger_name: str = "http.log.access.log0",
) -> str:
    req: dict[str, object] = {
        "remote_ip": ip,
        "remote_port": "51234",
        "host": host,
        "method": method,
        "uri": uri,
    }
    if client_ip is not None:
        req["client_ip"] = client_ip

    return json.dumps(
        {
            "level": "info",
            "ts": ts if ts is not None else time.time(),
            "logger": logger_name,
            "msg": "handled request",
            "request": req,
            "status": status,
            "duration": duration,
        }
    )


def test_parse_caddy_line_client_ip_and_fields() -> None:
    now = 1765690000.5
    line = _caddy_line(
        ip="10.0.0.2",
        client_ip="34.76.65.191:54321",
        host="Jellyfin.AhmedPatel.dev:443",
        method="post",
        uri="/Users/AuthenticateByName",
        status=200,
        ts=now,
        duration=0.112,
    )
    parsed = parse_caddy_line(line)
    assert parsed is not None
    assert parsed["ip"] == "34.76.65.191"
    assert parsed["host"] == "jellyfin.ahmedpatel.dev"
    assert parsed["method"] == "POST"
    assert parsed["uri"] == "/Users/AuthenticateByName"
    assert parsed["status"] == 200
    assert parsed["epoch"] == pytest.approx(now)
    assert parsed["duration"] == pytest.approx(0.112)

    # Fallback to remote_ip when client_ip is absent
    fallback = parse_caddy_line(_caddy_line(ip="185.220.101.4", client_ip=None))
    assert fallback is not None
    assert fallback["ip"] == "185.220.101.4"

    # Non-access loggers and malformed JSON are ignored
    assert parse_caddy_line(_caddy_line(logger_name="tls.obtain")) is None
    assert parse_caddy_line("{not valid json") is None
    assert parse_caddy_line("") is None


def test_parse_caddy_line_filters_private_ips_and_static_assets() -> None:
    for lan_ip in ("10.0.0.27", "192.168.1.44", "172.16.5.9", "127.0.0.1"):
        assert parse_caddy_line(_caddy_line(ip=lan_ip)) is None

    for noisy_uri in (
        "/assets/index-D7DO4YW-.js",
        "/styles/main.css?v=123",
        "/images/logo.png",
        "/photo.jpg",
        "/favicon.svg",
        "/favicon.ico",
        "/fonts/inter.woff2",
        "/api/stream",
        "/api/access/stream",
        "/api/health",
    ):
        assert parse_caddy_line(_caddy_line(uri=noisy_uri)) is None

    # Regular HTML/API route passes through
    ok = parse_caddy_line(_caddy_line(uri="/api/v1/items?limit=10"))
    assert ok is not None


def test_caddy_tailer_dedupe_truncation_and_rotation(tmp_path: Path) -> None:
    log_file = tmp_path / "access.log"
    base_ts = 1765690000.0
    log_file.write_text(
        "\n".join(
            [
                _caddy_line(ip="34.76.65.191", host="a.example.dev", ts=base_ts),
                # Same (ip, host) 2s later -> deduped within 5s window
                _caddy_line(ip="34.76.65.191", host="a.example.dev", ts=base_ts + 2.0),
                # Different host -> kept
                _caddy_line(ip="34.76.65.191", host="b.example.dev", ts=base_ts + 2.0),
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    tailer = CaddyLogTailer(str(log_file), dedupe_seconds=5)
    try:
        seeded = tailer.open_at_tail(seed_lines=200)
        assert len(seeded) == 2
        assert {item["host"] for item in seeded} == {"a.example.dev", "b.example.dev"}

        # Append a new line after dedupe window -> picked up incrementally
        with log_file.open("a", encoding="utf-8") as fp:
            fp.write(_caddy_line(ip="34.76.65.191", host="a.example.dev", ts=base_ts + 8.0) + "\n")

        added = tailer.read_new_events()
        assert len(added) == 1
        assert added[0]["host"] == "a.example.dev"

        # Simulate copytruncate rotation (truncate file to 0, then write smaller content)
        log_file.write_text(
            _caddy_line(ip="45.33.32.156", host="c.example.dev", ts=base_ts + 12.0) + "\n",
            encoding="utf-8",
        )
        after_truncate = tailer.read_new_events()
        assert len(after_truncate) == 1
        assert after_truncate[0]["ip"] == "45.33.32.156"

        # Simulate rename/create rotation (Windows-compatible: close/replace via rename)
        rotated_old = tmp_path / "access.log.1"
        os.replace(log_file, rotated_old)
        assert tailer.read_new_events() == []  # temporarily missing does not crash

        log_file.write_text(
            _caddy_line(ip="185.220.101.1", host="d.example.dev", ts=base_ts + 20.0) + "\n",
            encoding="utf-8",
        )
        after_rotate = tailer.read_new_events()
        assert len(after_rotate) == 1
        assert after_rotate[0]["ip"] == "185.220.101.1"
    finally:
        tailer.close()


def test_api_access_recent_endpoint(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    log_file = tmp_path / "access.log"
    now = time.time()
    log_file.write_text(
        "\n".join(
            [
                _caddy_line(
                    ip="34.76.65.191",
                    host="jellyfin.example.dev",
                    method="GET",
                    uri="/web/index.html",
                    status=200,
                    ts=now - 10,
                ),
                _caddy_line(
                    ip="45.33.32.156",
                    host="watch.example.dev",
                    method="GET",
                    uri="/.env",
                    status=404,
                    ts=now - 5,
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    monkeypatch.setenv("HOME_LAT", "53.75")
    monkeypatch.setenv("HOME_LON", "-2.48")
    monkeypatch.setenv("DEMO_MODE", "false")
    monkeypatch.setenv("CROWDSEC_DB_PATH", "")
    monkeypatch.setenv("FAIL2BAN_DB_PATH", "")
    monkeypatch.setenv("GEOIP_DB_PATH", "")
    monkeypatch.setenv("CADDY_LOG_PATH", str(log_file))

    import app.main as main_mod

    main_mod = importlib.reload(main_mod)

    coords = {
        "34.76.65.191": (50.9009, 4.4855, "BE", "Brussels"),
        "45.33.32.156": (37.751, -97.822, "US", "Ashburn"),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        ip = request.url.path.rsplit("/", 1)[-1]
        lat, lon, country, city = coords[ip]
        return httpx.Response(
            200,
            json={"status": "success", "countryCode": country, "city": city, "lat": lat, "lon": lon},
        )

    mock_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    test_settings = Settings(
        home_lat=53.75,
        home_lon=-2.48,
        home_label="Home",
        crowdsec_db_path=None,
        fail2ban_db_path=None,
        geoip_db_path=None,
        poll_interval=60,
        max_arcs=100,
        demo_mode=False,
        static_dir=os.getenv("STATIC_DIR", "/app/static"),
        log_level="INFO",
        caddy_log_path=str(log_file),
        caddy_tail_dedupe_seconds=5,
    )
    test_geoip = GeoIPResolver(mmdb_path=None, min_api_interval=0.0, http_client=mock_client)
    test_access = AccessHub(settings=test_settings, geoip=test_geoip)

    async def seed() -> None:
        seeded = test_access.tailer.open_at_tail(200)
        await test_access._ingest_batch(seeded, broadcast=False)
        test_access.tailer.close()

    asyncio.run(seed())

    monkeypatch.setattr(main_mod, "settings", test_settings)
    monkeypatch.setattr(main_mod, "geoip_resolver", test_geoip)
    monkeypatch.setattr(main_mod, "access_hub", test_access)

    with TestClient(main_mod.app) as client:
        cfg = client.get("/api/config").json()
        assert cfg["access_enabled"] is True
        assert cfg["sources"]["caddy"] is True

        res = client.get("/api/access/recent?limit=100")
        assert res.status_code == 200
        body = res.json()
        assert body["enabled"] is True
        assert body["hosts"] == ["jellyfin.example.dev", "watch.example.dev"]
        assert len(body["events"]) == 2
        assert body["events"][0]["status"] == 404
        assert body["events"][1]["status"] == 200

    asyncio.run(mock_client.aclose())
