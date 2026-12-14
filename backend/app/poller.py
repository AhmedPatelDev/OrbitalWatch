"""In-memory event hub, background SQLite poller, and SSE broadcaster."""

from __future__ import annotations

import asyncio
import logging
import random
import time
from datetime import datetime, timezone
from typing import Any, Optional

from .config import Settings
from .demo import generate_demo_event, generate_initial_demo_events
from .geoip import GeoIPResolver
from .models import AttackEvent, EventCounts
from .sources.crowdsec import CrowdSecSource
from .sources.fail2ban import Fail2banSource

logger = logging.getLogger("orbitalwatch.poller")

WINDOW_SECONDS: dict[str, int] = {
    "1h": 3600,
    "24h": 86400,
    "7d": 604800,
}

_RETENTION_SECONDS = 7 * 86400
_MAX_STORED_EVENTS = 10_000


def _format_utc(epoch: float) -> str:
    return (
        datetime.fromtimestamp(epoch, tz=timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


class EventHub:
    """Maintains rolling attack state, polls data sources, and fans out SSE updates."""

    def __init__(self, settings: Settings, geoip: GeoIPResolver) -> None:
        self.settings = settings
        self.geoip = geoip
        self.crowdsec = CrowdSecSource(settings.crowdsec_db_path)
        self.fail2ban = Fail2banSource(settings.fail2ban_db_path)

        self._events: dict[str, AttackEvent] = {}
        self._subscribers: set[asyncio.Queue[AttackEvent]] = set()
        self._task: Optional[asyncio.Task[None]] = None
        self._stop_event = asyncio.Event()

    def source_status(self) -> dict[str, bool]:
        """Return availability flags for each configured source."""
        if self.settings.demo_mode:
            return {"crowdsec": True, "fail2ban": True}
        return {
            "crowdsec": self.crowdsec.is_available(),
            "fail2ban": self.fail2ban.is_available(),
        }

    def subscribe(self) -> asyncio.Queue[AttackEvent]:
        queue: asyncio.Queue[AttackEvent] = asyncio.Queue(maxsize=256)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[AttackEvent]) -> None:
        self._subscribers.discard(queue)

    def _prune(self, now: Optional[float] = None) -> None:
        cutoff = (now if now is not None else time.time()) - _RETENTION_SECONDS
        stale_ids = [eid for eid, evt in self._events.items() if evt.epoch < cutoff]
        for eid in stale_ids:
            self._events.pop(eid, None)

        if len(self._events) > _MAX_STORED_EVENTS:
            ordered = sorted(self._events.values(), key=lambda evt: evt.epoch, reverse=True)
            self._events = {evt.id: evt for evt in ordered[:_MAX_STORED_EVENTS]}

    def add_event(self, event: AttackEvent, broadcast: bool = True) -> bool:
        """Store an event if unseen and optionally push it to live SSE subscribers."""
        if event.id in self._events:
            return False

        self._events[event.id] = event
        self._prune()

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

    def get_events(
        self,
        window: str = "24h",
        source: Optional[str] = None,
    ) -> tuple[list[AttackEvent], EventCounts]:
        """Return events in the requested time window plus source counts."""
        seconds = WINDOW_SECONDS[window]
        now = time.time()
        self._prune(now)
        cutoff = now - seconds

        in_window = [evt for evt in self._events.values() if evt.epoch >= cutoff]
        in_window.sort(key=lambda evt: evt.epoch, reverse=True)

        crowdsec_count = sum(1 for evt in in_window if evt.source == "crowdsec")
        fail2ban_count = sum(1 for evt in in_window if evt.source == "fail2ban")
        counts = EventCounts(
            total=len(in_window),
            crowdsec=crowdsec_count,
            fail2ban=fail2ban_count,
        )

        if source in ("crowdsec", "fail2ban"):
            filtered = [evt for evt in in_window if evt.source == source]
        else:
            filtered = in_window

        return filtered, counts

    async def _materialize_raw(self, raw: dict[str, Any]) -> Optional[AttackEvent]:
        lat = raw.get("lat")
        lon = raw.get("lon")
        country = raw.get("country")
        city = raw.get("city")

        if lat is None or lon is None:
            geo = await self.geoip.resolve(raw["ip"])
            if geo is None:
                return None
            lat = geo.lat
            lon = geo.lon
            country = country or geo.country
            city = city or geo.city

        epoch = float(raw["epoch"])
        return AttackEvent(
            id=raw["id"],
            source=raw["source"],
            timestamp=_format_utc(epoch),
            epoch=epoch,
            ip=raw["ip"],
            country=country,
            city=city,
            lat=float(lat),
            lon=float(lon),
            scenario=raw["scenario"],
            bantime=raw.get("bantime"),
        )

    async def _poll_once(self, initial: bool) -> None:
        since_epoch = time.time() - _RETENTION_SECONDS

        cs_raw, f2b_raw = await asyncio.gather(
            asyncio.to_thread(self.crowdsec.fetch_events, since_epoch, initial),
            asyncio.to_thread(self.fail2ban.fetch_events, since_epoch, initial),
        )

        combined = cs_raw + f2b_raw
        # On initial load, resolve newest first so recent attacks populate immediately;
        # on incremental polls, emit chronological order so SSE feed updates naturally.
        combined.sort(key=lambda item: float(item["epoch"]), reverse=initial)

        cs_loaded = 0
        f2b_loaded = 0
        geoip_dropped = 0

        for raw in combined:
            if self._stop_event.is_set():
                break
            if raw["id"] in self._events:
                continue
            event = await self._materialize_raw(raw)
            if event is None:
                geoip_dropped += 1
                continue
            if self.add_event(event, broadcast=not initial):
                if event.source == "crowdsec":
                    cs_loaded += 1
                elif event.source == "fail2ban":
                    f2b_loaded += 1

        if initial:
            logger.info(
                "Loaded %d CrowdSec events, %d Fail2ban events (%d dropped due to missing GeoIP)",
                cs_loaded,
                f2b_loaded,
                geoip_dropped,
            )
            if geoip_dropped > 0:
                logger.warning(
                    "%d initial events were dropped because GeoIP coordinates could not be resolved",
                    geoip_dropped,
                )

    async def _run_loop(self) -> None:
        if self.settings.demo_mode:
            logger.info("Starting OrbitalWatch in DEMO_MODE")
            for evt in generate_initial_demo_events():
                self.add_event(evt, broadcast=False)

            while not self._stop_event.is_set():
                try:
                    await asyncio.wait_for(
                        self._stop_event.wait(),
                        timeout=random.uniform(1.8, 4.2),
                    )
                    break
                except asyncio.TimeoutError:
                    pass
                self.add_event(generate_demo_event(), broadcast=True)
            return

        logger.info(
            "Starting live SQLite poller (interval=%ss, crowdsec=%s, fail2ban=%s)",
            self.settings.poll_interval,
            self.settings.crowdsec_db_path or "disabled",
            self.settings.fail2ban_db_path or "disabled",
        )

        try:
            await self._poll_once(initial=True)
        except Exception:
            logger.exception("Error during initial source poll")

        while not self._stop_event.is_set():
            try:
                await asyncio.wait_for(
                    self._stop_event.wait(),
                    timeout=self.settings.poll_interval,
                )
                break
            except asyncio.TimeoutError:
                pass

            try:
                await self._poll_once(initial=False)
            except Exception:
                logger.exception("Error during periodic source poll")

    async def start(self) -> None:
        self._stop_event.clear()
        self._task = asyncio.create_task(self._run_loop(), name="orbitalwatch-poller")

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
