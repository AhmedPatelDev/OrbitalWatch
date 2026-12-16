"""FastAPI entrypoint for OrbitalWatch backend and bundled frontend."""

from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .access_hub import AccessHub
from .config import Settings, load_settings
from .geoip import GeoIPResolver
from .models import AccessRecentResponse, ConfigResponse, EventsResponse, HomeLocation
from .poller import WINDOW_SECONDS, EventHub


def _configure_logging(level: str) -> None:
    logging.basicConfig(
        level=getattr(logging, level, logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )


def _resolve_static_dir(configured_dir: str) -> Optional[Path]:
    candidates = [
        Path(configured_dir),
        Path(__file__).resolve().parents[2] / "frontend" / "dist",
    ]
    for candidate in candidates:
        if (candidate / "index.html").is_file():
            return candidate.resolve()
    return None


settings: Settings = load_settings()
_configure_logging(settings.log_level)
logger = logging.getLogger("orbitalwatch.api")

geoip_resolver = GeoIPResolver(settings.geoip_db_path)
event_hub = EventHub(settings=settings, geoip=geoip_resolver)
access_hub = AccessHub(settings=settings, geoip=geoip_resolver)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    await event_hub.start()
    await access_hub.start()
    try:
        yield
    finally:
        await access_hub.stop()
        await event_hub.stop()
        await geoip_resolver.close()


app = FastAPI(
    title="OrbitalWatch",
    description="Minimalist Mission Control globe visualizer for CrowdSec and Fail2ban",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_methods=["GET"],
    allow_headers=["*"],
)


def _home_location() -> HomeLocation:
    return HomeLocation(
        lat=settings.home_lat,
        lon=settings.home_lon,
        label=settings.home_label,
    )


@app.get("/api/health")
async def health() -> dict[str, object]:
    """Liveness and source status endpoint for container healthchecks."""
    sources = event_hub.source_status()
    sources["caddy"] = access_hub.is_enabled()
    return {
        "status": "ok",
        "demo_mode": settings.demo_mode,
        "sources": sources,
    }


@app.get("/api/config", response_model=ConfigResponse)
async def get_config() -> ConfigResponse:
    """Return home coordinates, arc cap, and source availability."""
    sources = event_hub.source_status()
    sources["caddy"] = access_hub.is_enabled()
    return ConfigResponse(
        home=_home_location(),
        max_arcs=settings.max_arcs,
        demo_mode=settings.demo_mode,
        access_enabled=access_hub.is_enabled(),
        sources=sources,
    )


@app.get("/api/events", response_model=EventsResponse)
async def get_events(
    window: str = Query(default="24h"),
    source: Optional[str] = Query(default=None),
) -> EventsResponse:
    """Return historical attack events within the requested window."""
    normalized_window = window.lower().strip()
    if normalized_window not in WINDOW_SECONDS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid window {window!r}. Expected one of: 1h, 24h, 7d.",
        )

    normalized_source: Optional[str] = None
    if source is not None and source.strip():
        normalized_source = source.lower().strip()
        if normalized_source not in ("crowdsec", "fail2ban"):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid source {source!r}. Expected 'crowdsec' or 'fail2ban'.",
            )

    events, counts = event_hub.get_events(
        window=normalized_window,
        source=normalized_source,
    )

    return EventsResponse(
        window=normalized_window,
        home=_home_location(),
        max_arcs=settings.max_arcs,
        demo_mode=settings.demo_mode,
        counts=counts,
        events=events,
    )


@app.get("/api/stream")
async def stream_events(request: Request) -> StreamingResponse:
    """Stream real-time CrowdSec and Fail2ban attack events over Server-Sent Events."""
    queue = event_hub.subscribe()

    async def event_generator() -> AsyncIterator[str]:
        try:
            hello_payload = json.dumps(
                {
                    "status": "connected",
                    "demo_mode": settings.demo_mode,
                }
            )
            yield f"event: connected\ndata: {hello_payload}\n\n"

            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"event: attack\ndata: {event.model_dump_json()}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        except asyncio.CancelledError:
            raise
        finally:
            event_hub.unsubscribe(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/access/recent", response_model=AccessRecentResponse)
async def get_recent_access(
    limit: int = Query(default=100, ge=1, le=5000),
    host: Optional[str] = Query(default=None),
) -> AccessRecentResponse:
    """Return recent live Caddy HTTP access events."""
    events, hosts = access_hub.get_recent(limit=limit, host=host)
    return AccessRecentResponse(
        enabled=access_hub.is_enabled(),
        home=_home_location(),
        max_arcs=settings.max_arcs,
        demo_mode=settings.demo_mode,
        hosts=hosts,
        events=events,
    )


@app.get("/api/access/stream")
async def stream_access(request: Request) -> StreamingResponse:
    """Stream real-time Caddy HTTP access events over Server-Sent Events."""
    queue = access_hub.subscribe()

    async def access_generator() -> AsyncIterator[str]:
        try:
            hello_payload = json.dumps(
                {
                    "status": "connected",
                    "enabled": access_hub.is_enabled(),
                    "demo_mode": settings.demo_mode,
                }
            )
            yield f"event: connected\ndata: {hello_payload}\n\n"

            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"event: access\ndata: {event.model_dump_json()}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        except asyncio.CancelledError:
            raise
        finally:
            access_hub.unsubscribe(queue)

    return StreamingResponse(
        access_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


_static_dir = _resolve_static_dir(settings.static_dir)
if _static_dir is not None:
    logger.info("Serving bundled frontend static assets from %s", _static_dir)
    _assets_dir = _static_dir / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="assets")

    _index_file = _static_dir / "index.html"

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str) -> FileResponse:
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")

        if full_path:
            target = (_static_dir / full_path).resolve()
            try:
                target.relative_to(_static_dir)
            except ValueError:
                raise HTTPException(status_code=404, detail="Not found") from None
            if target.is_file():
                return FileResponse(target)

        return FileResponse(_index_file)
else:
    logger.warning(
        "Static frontend directory not found (checked %s); API-only mode active",
        settings.static_dir,
    )
