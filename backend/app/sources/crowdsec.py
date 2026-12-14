"""Read-only CrowdSec SQLite alert reader."""

from __future__ import annotations

import logging
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Optional

from ..geoip import normalize_public_ip
from .sqlite_ro import get_table_columns, query_readonly

logger = logging.getLogger("orbitalwatch.sources.crowdsec")

_INITIAL_LIMIT = 5000
_POLL_LIMIT = 500


def _parse_timestamp(value: Any) -> Optional[float]:
    """Parse CrowdSec created_at timestamps into UTC Unix epoch seconds."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)

    text = str(value).strip()
    if not text:
        return None

    if text.endswith("Z"):
        text = text[:-1] + "+00:00"

    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S"):
            try:
                dt = datetime.strptime(text, fmt)
                break
            except ValueError:
                continue
        else:
            return None

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def _parse_optional_coord(value: Any) -> Optional[float]:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


class CrowdSecSource:
    """Polls local alerts from a CrowdSec SQLite database without modifying it."""

    def __init__(self, db_path: Optional[str]) -> None:
        self.db_path = db_path
        self._last_id = 0
        self._columns: Optional[set[str]] = None
        self._logged_missing = False

    def is_available(self) -> bool:
        return bool(self.db_path and os.path.isfile(self.db_path))

    def _ensure_columns(self) -> set[str]:
        if self._columns is not None:
            return self._columns
        if not self.db_path:
            return set()
        cols = get_table_columns(self.db_path, "alerts")
        if cols:
            self._columns = cols
        return cols

    def fetch_events(self, since_epoch: float, initial: bool = False) -> list[dict[str, Any]]:
        """Return normalized raw alert dicts since ``since_epoch``."""
        if not self.db_path:
            return []

        if not os.path.isfile(self.db_path):
            if not self._logged_missing:
                logger.info("CrowdSec database not found at %s; skipping source", self.db_path)
                self._logged_missing = True
            return []

        self._logged_missing = False

        try:
            cols = self._ensure_columns()
        except sqlite3.Error as exc:
            logger.warning("Failed to inspect CrowdSec schema at %s: %s", self.db_path, exc)
            return []

        if not cols or "id" not in cols or "source_ip" not in cols:
            return []

        select_parts = [
            "id",
            "created_at" if "created_at" in cols else "NULL AS created_at",
            "source_ip",
            "scenario" if "scenario" in cols else "'crowdsec' AS scenario",
            "source_country" if "source_country" in cols else "NULL AS source_country",
            "source_latitude" if "source_latitude" in cols else "NULL AS source_latitude",
            "source_longitude" if "source_longitude" in cols else "NULL AS source_longitude",
        ]

        where_clauses = [
            "source_ip IS NOT NULL",
            "TRIM(source_ip) != ''",
        ]

        if "scenario" in cols:
            where_clauses.extend(
                [
                    "LOWER(COALESCE(scenario, '')) NOT LIKE '%capi%'",
                    "LOWER(COALESCE(scenario, '')) NOT LIKE '%community-blocklist%'",
                    "LOWER(COALESCE(scenario, '')) NOT LIKE 'update :%'",
                ]
            )
        if "source_scope" in cols:
            where_clauses.append("UPPER(COALESCE(source_scope, '')) NOT IN ('CAPI', 'LISTS')")
        if "simulated" in cols:
            where_clauses.append("COALESCE(simulated, 0) = 0")

        params: tuple[Any, ...] = ()
        if initial or self._last_id == 0:
            order_limit = f"ORDER BY id DESC LIMIT {_INITIAL_LIMIT}"
        else:
            where_clauses.append("id > ?")
            params = (self._last_id,)
            order_limit = f"ORDER BY id ASC LIMIT {_POLL_LIMIT}"

        sql = (
            f"SELECT {', '.join(select_parts)} "
            f"FROM alerts "
            f"WHERE {' AND '.join(where_clauses)} "
            f"{order_limit};"
        )

        try:
            rows = query_readonly(self.db_path, sql, params)
        except sqlite3.Error as exc:
            logger.warning("Failed to query CrowdSec database %s: %s", self.db_path, exc)
            return []

        if not rows:
            return []

        max_id = self._last_id
        events: list[dict[str, Any]] = []

        for row in rows:
            row_id = int(row["id"])
            if row_id > max_id:
                max_id = row_id

            epoch = _parse_timestamp(row.get("created_at"))
            if epoch is None or epoch < since_epoch:
                continue

            public_ip = normalize_public_ip(row.get("source_ip"))
            if not public_ip:
                continue

            lat = _parse_optional_coord(row.get("source_latitude"))
            lon = _parse_optional_coord(row.get("source_longitude"))
            if lat is not None and lon is not None and (lat != 0.0 or lon != 0.0):
                has_coords = -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0
            else:
                has_coords = False

            country_raw = row.get("source_country")
            country = str(country_raw).strip().upper() if country_raw else None

            scenario_raw = row.get("scenario")
            scenario = str(scenario_raw).strip() if scenario_raw else "crowdsec/alert"

            events.append(
                {
                    "id": f"cs:{row_id}",
                    "source": "crowdsec",
                    "epoch": epoch,
                    "ip": public_ip,
                    "country": country or None,
                    "city": None,
                    "lat": lat if has_coords else None,
                    "lon": lon if has_coords else None,
                    "scenario": scenario,
                    "bantime": None,
                }
            )

        self._last_id = max_id
        return events
