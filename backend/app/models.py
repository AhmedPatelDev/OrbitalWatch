"""Pydantic response and event models for OrbitalWatch."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel

AttackSourceType = Literal["crowdsec", "fail2ban"]


class AttackEvent(BaseModel):
    """Normalized security attack event emitted by CrowdSec or Fail2ban."""

    id: str
    source: AttackSourceType
    timestamp: str
    epoch: float
    ip: str
    country: Optional[str] = None
    city: Optional[str] = None
    lat: float
    lon: float
    scenario: str
    bantime: Optional[int] = None


class AccessEvent(BaseModel):
    """Normalized live HTTP access event parsed from Caddy JSON logs."""

    id: str
    timestamp: str
    epoch: float
    ip: str
    country: Optional[str] = None
    city: Optional[str] = None
    lat: float
    lon: float
    host: str
    method: str
    uri: str
    status: int
    duration: float = 0.0


class HomeLocation(BaseModel):
    """Target home coordinates for incoming arcs."""

    lat: float
    lon: float
    label: str


class EventCounts(BaseModel):
    """Attack event counts in the requested window."""

    total: int
    crowdsec: int
    fail2ban: int


class EventsResponse(BaseModel):
    """Payload returned by GET /api/events."""

    window: str
    home: HomeLocation
    max_arcs: int
    demo_mode: bool
    counts: EventCounts
    events: list[AttackEvent]


class AccessRecentResponse(BaseModel):
    """Payload returned by GET /api/access/recent."""

    enabled: bool
    home: HomeLocation
    max_arcs: int
    demo_mode: bool
    hosts: list[str]
    events: list[AccessEvent]


class ConfigResponse(BaseModel):
    """Payload returned by GET /api/config."""

    home: HomeLocation
    max_arcs: int
    demo_mode: bool
    access_enabled: bool
    sources: dict[str, bool]
