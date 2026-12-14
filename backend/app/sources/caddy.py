"""Real-time Caddy v2 JSON access log tailer with rotation and deduplication."""

from __future__ import annotations

import itertools
import json
import logging
import os
import time
from typing import Any, Optional

from ..geoip import normalize_public_ip

logger = logging.getLogger("orbitalwatch.sources.caddy")

_EVENT_COUNTER = itertools.count(1)

_STATIC_EXTENSIONS: tuple[str, ...] = (
    ".js",
    ".css",
    ".png",
    ".jpg",
    ".jpeg",
    ".svg",
    ".ico",
    ".woff2",
    ".woff",
    ".gif",
    ".webp",
    ".map",
)

_IGNORED_URI_PREFIXES: tuple[str, ...] = (
    "/api/stream",
    "/api/access/stream",
    "/api/health",
)

_SEED_TAIL_BYTES = 262_144  # 256 KB max read when seeding last 200 lines at startup


def _strip_ip_port(raw_ip: Any) -> Optional[str]:
    """Extract bare IPv4/IPv6 string from values like '1.2.3.4:54321' or '[::1]:443'."""
    if raw_ip is None:
        return None
    text = str(raw_ip).strip()
    if not text:
        return None

    if text.startswith("["):
        closing = text.find("]")
        if closing != -1:
            return text[1:closing]
    elif text.count(":") == 1:
        host_part, port_part = text.rsplit(":", 1)
        if port_part.isdigit():
            return host_part

    return text


def _is_noisy_uri(uri: str) -> bool:
    path = uri.split("?", 1)[0].split("#", 1)[0].strip().lower()
    if not path:
        return False
    for prefix in _IGNORED_URI_PREFIXES:
        if path == prefix or path.startswith(prefix + "/"):
            return True
    return path.endswith(_STATIC_EXTENSIONS)


def parse_caddy_line(line: str) -> Optional[dict[str, Any]]:
    """Parse one Caddy v2 JSON access log line into a normalized raw access dict."""
    text = line.strip()
    if not text:
        return None

    try:
        payload = json.loads(text)
    except ValueError:
        return None

    if not isinstance(payload, dict):
        return None

    log_name = payload.get("logger")
    if not isinstance(log_name, str) or not log_name.startswith("http.log.access"):
        return None

    request = payload.get("request")
    if not isinstance(request, dict):
        return None

    raw_ip = request.get("client_ip") or request.get("remote_ip")
    public_ip = normalize_public_ip(_strip_ip_port(raw_ip))
    if not public_ip:
        return None

    uri = str(request.get("uri") or "/").strip() or "/"
    if _is_noisy_uri(uri):
        return None

    host = str(request.get("host") or "unknown").strip().lower() or "unknown"
    if ":" in host and not host.startswith("["):
        host_only, port_part = host.rsplit(":", 1)
        if port_part.isdigit():
            host = host_only

    method = str(request.get("method") or "GET").strip().upper() or "GET"

    ts_raw = payload.get("ts")
    try:
        epoch = float(ts_raw) if ts_raw is not None else time.time()
    except (TypeError, ValueError):
        epoch = time.time()

    status_raw = payload.get("status")
    try:
        status = int(status_raw) if status_raw is not None else 200
    except (TypeError, ValueError):
        return None

    duration_raw = payload.get("duration")
    try:
        duration = float(duration_raw) if duration_raw is not None else 0.0
    except (TypeError, ValueError):
        duration = 0.0

    seq = next(_EVENT_COUNTER)
    return {
        "id": f"caddy:{int(epoch * 1000)}:{seq}",
        "epoch": epoch,
        "ip": public_ip,
        "host": host,
        "method": method,
        "uri": uri,
        "status": status,
        "duration": duration,
    }


class CaddyLogTailer:
    """Tails a Caddy v2 JSON access log file from EOF with rotation/truncation handling."""

    def __init__(self, log_path: Optional[str], dedupe_seconds: int = 5) -> None:
        self.log_path = log_path
        self.dedupe_seconds = max(0, int(dedupe_seconds))
        self._initialized = False
        self._stat_key: Optional[tuple[int, int]] = None
        self._offset = 0
        self._recent_hits: dict[tuple[str, str], float] = {}
        self._logged_missing = False

    def is_available(self) -> bool:
        return bool(self.log_path and os.path.isfile(self.log_path))

    def should_dedupe(self, ip: str, host: str, epoch: float) -> bool:
        """Return True if (ip, host) was already seen within ``dedupe_seconds``."""
        if self.dedupe_seconds <= 0:
            return False

        key = (ip, host)
        last_seen = self._recent_hits.get(key)
        if last_seen is not None and 0.0 <= (epoch - last_seen) < self.dedupe_seconds:
            return True

        self._recent_hits[key] = epoch
        if len(self._recent_hits) > 4096:
            cutoff = epoch - max(self.dedupe_seconds * 4, 60)
            self._recent_hits = {
                k: ts for k, ts in self._recent_hits.items() if ts >= cutoff
            }
        return False

    def _parse_lines(self, raw_lines: list[bytes]) -> list[dict[str, Any]]:
        events: list[dict[str, Any]] = []
        for raw_line in raw_lines:
            line = raw_line.decode("utf-8", errors="replace")
            parsed = parse_caddy_line(line)
            if parsed is None:
                continue
            if self.should_dedupe(parsed["ip"], parsed["host"], parsed["epoch"]):
                continue
            events.append(parsed)
        return events

    def open_at_tail(self, seed_lines: int = 200) -> list[dict[str, Any]]:
        """Position tail offset at EOF and optionally parse up to ``seed_lines`` recent lines."""
        if not self.log_path:
            return []

        if not os.path.isfile(self.log_path):
            if not self._logged_missing:
                logger.info("Caddy access log not found at %s; waiting for file", self.log_path)
                self._logged_missing = True
            return []

        self._logged_missing = False
        try:
            with open(self.log_path, "rb") as fp:
                st = os.fstat(fp.fileno())
                size = st.st_size
                seeded: list[dict[str, Any]] = []

                if seed_lines > 0 and size > 0:
                    start_pos = max(0, size - _SEED_TAIL_BYTES)
                    fp.seek(start_pos, os.SEEK_SET)
                    chunk = fp.read()
                    if start_pos > 0:
                        first_nl = chunk.find(b"\n")
                        chunk = chunk[first_nl + 1 :] if first_nl != -1 else b""
                    lines = chunk.splitlines()[-seed_lines:]
                    seeded = self._parse_lines(lines)

                fp.seek(0, os.SEEK_END)
                self._initialized = True
                self._stat_key = (st.st_ino, st.st_dev)
                self._offset = fp.tell()
                return seeded
        except OSError as exc:
            logger.warning("Failed to open Caddy log %s: %s", self.log_path, exc)
            return []

    def read_new_events(self) -> list[dict[str, Any]]:
        """Read newly appended complete JSON lines, handling rotation and truncation."""
        if not self.log_path:
            return []

        try:
            st = os.stat(self.log_path)
        except FileNotFoundError:
            self.close()
            return []
        except OSError as exc:
            logger.warning("Failed to stat Caddy log %s: %s", self.log_path, exc)
            return []

        if not self._initialized:
            return self.open_at_tail(seed_lines=200)

        rotated = st.st_ino != 0 and (st.st_ino, st.st_dev) != self._stat_key
        truncated = st.st_size < self._offset

        if rotated or truncated:
            logger.info(
                "Caddy log %s (%s); reading from start",
                "rotated" if rotated else "truncated",
                self.log_path,
            )
            self._offset = 0
            self._stat_key = (st.st_ino, st.st_dev)

        try:
            with open(self.log_path, "rb") as fp:
                fp.seek(self._offset, os.SEEK_SET)
                chunk = fp.read()
        except OSError as exc:
            logger.warning("Error reading Caddy log %s: %s", self.log_path, exc)
            return []

        if not chunk:
            return []

        last_nl = chunk.rfind(b"\n")
        if last_nl == -1:
            return []

        complete_bytes = chunk[: last_nl + 1]
        self._offset += len(complete_bytes)
        return self._parse_lines(complete_bytes.splitlines())

    def close(self) -> None:
        self._initialized = False
        self._stat_key = None
        self._offset = 0
