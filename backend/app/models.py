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


class HomeLocation(BaseModel):
    """Target home coordinates for incoming attack arcs."""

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


class ConfigResponse(BaseModel):
    """Payload returned by GET /api/config."""

    home: HomeLocation
    max_arcs: int
    demo_mode: bool
    sources: dict[str, bool]
