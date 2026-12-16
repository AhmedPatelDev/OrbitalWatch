"""In-memory ring buffer, Caddy log tailing task, and SSE broadcaster for Live Access."""

from __future__ import annotations

import asyncio
import logging
import random
from collections import deque
from datetime import datetime, timezone
from typing import Any, Optional

from .config import Settings
from .demo import generate_demo_access_event, generate_initial_demo_access_events
from .geoip import GeoIPResolver
from .models import AccessEvent
from .sources.caddy import CaddyLogTailer

logger = logging.getLogger("orbitalwatch.access")

_MAX_RING_BUFFER = 5000
_TAIL_POLL_INTERVAL_SECONDS = 0.5


def _format_utc(epoch: float) -> str:
    return (
        datetime.fromtimestamp(epoch, tz=timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


class AccessHub:
    """Maintains rolling Caddy access events and streams live traffic over SSE."""

    def __init__(self, settings: Settings, geoip: GeoIPResolver) -> None:
        self.settings = settings
        self.geoip = geoip
        self.tailer = CaddyLogTailer(
            log_path=settings.caddy_log_path,
            dedupe_seconds=settings.caddy_tail_dedupe_seconds,
        )
        self._buffer: deque[AccessEvent] = deque(maxlen=_MAX_RING_BUFFER)
        self._seen_ids: set[str] = set()
        self._subscribers: set[asyncio.Queue[AccessEvent]] = set()
        self._task: Optional[asyncio.Task[None]] = None
        self._stop_event = asyncio.Event()

    def is_enabled(self) -> bool:
        """Return True when DEMO_MODE is active or CADDY_LOG_PATH is configured."""
        return bool(self.settings.demo_mode or self.settings.caddy_log_path)

    def subscribe(self) -> asyncio.Queue[AccessEvent]:
        queue: asyncio.Queue[AccessEvent] = asyncio.Queue(maxsize=256)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[AccessEvent]) -> None:
        self._subscribers.discard(queue)

    def add_event(self, event: AccessEvent, broadcast: bool = True) -> bool:
        if event.id in self._seen_ids:
            return False

        if len(self._buffer) == _MAX_RING_BUFFER:
            evicted = self._buffer[0]
            self._seen_ids.discard(evicted.id)

        self._buffer.append(event)
        self._seen_ids.add(event.id)

        if broadcast and self._subscribers:
            for queue in list(self._subscribers):
                if queue.full():
                    try:
                        queue.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                try:
                    queue.put_nowait(event)
                except asyncio.QueueFull:
                    pass

        return True

    def get_recent(
        self,
        limit: int = 100,
        host: Optional[str] = None,
    ) -> tuple[list[AccessEvent], list[str]]:
        """Return newest-first access events plus sorted unique observed hosts."""
        ordered = sorted(self._buffer, key=lambda evt: evt.epoch, reverse=True)
        hosts = sorted({evt.host for evt in ordered if evt.host})

        if host:
            target = host.strip().lower()
            ordered = [evt for evt in ordered if evt.host == target]

        return ordered[:limit], hosts

    async def _materialize_raw(self, raw: dict[str, Any]) -> Optional[AccessEvent]:
        geo = await self.geoip.resolve(raw["ip"])
        if geo is None:
            return None

        epoch = float(raw["epoch"])
        return AccessEvent(
            id=raw["id"],
            timestamp=_format_utc(epoch),
            epoch=epoch,
            ip=raw["ip"],
            country=geo.country,
            city=geo.city,
            lat=geo.lat,
            lon=geo.lon,
            host=raw["host"],
            method=raw["method"],
            uri=raw["uri"],
            status=int(raw["status"]),
            duration=float(raw.get("duration") or 0.0),
        )

    async def _ingest_batch(self, raw_events: list[dict[str, Any]], broadcast: bool) -> tuple[int, int]:
        loaded = 0
        dropped = 0
        for raw in raw_events:
            if self._stop_event.is_set():
                break
            event = await self._materialize_raw(raw)
            if event is None:
                dropped += 1
                continue
            if self.add_event(event, broadcast=broadcast):
                loaded += 1
        return loaded, dropped

    async def _run_loop(self) -> None:
        if self.settings.demo_mode:
            logger.info("Starting Live Access view in DEMO_MODE")
            for evt in generate_initial_demo_access_events():
                self.add_event(evt, broadcast=False)

            while not self._stop_event.is_set():
                try:
                    await asyncio.wait_for(
                        self._stop_event.wait(),
                        timeout=random.uniform(1.2, 2.8),
                    )
                    break
                except asyncio.TimeoutError:
                    pass
                self.add_event(generate_demo_access_event(), broadcast=True)
            return

        if not self.settings.caddy_log_path:
            return

        logger.info(
            "Starting Caddy JSON access log tailer (%s, dedupe=%ss)",
            self.settings.caddy_log_path,
            self.settings.caddy_tail_dedupe_seconds,
        )

        try:
            seeded = await asyncio.to_thread(self.tailer.open_at_tail, 1000)
            if seeded:
                loaded, dropped = await self._ingest_batch(seeded, broadcast=False)
                logger.info(
                    "Seeded %d Caddy access events (%d dropped due to missing GeoIP)",
                    loaded,
                    dropped,
                )
        except Exception:
            logger.exception("Error seeding initial Caddy access log lines")

        while not self._stop_event.is_set():
            try:
                await asyncio.wait_for(
                    self._stop_event.wait(),
                    timeout=_TAIL_POLL_INTERVAL_SECONDS,
                )
                break
            except asyncio.TimeoutError:
                pass

            try:
                new_rows = await asyncio.to_thread(self.tailer.read_new_events)
                if new_rows:
                    await self._ingest_batch(new_rows, broadcast=True)
            except Exception:
                logger.exception("Error tailing Caddy access log")

    async def start(self) -> None:
        if not self.is_enabled():
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self._run_loop(), name="orbitalwatch-caddy-tailer")

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        self.tailer.close()
