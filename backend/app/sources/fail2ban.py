"""Read-only Fail2ban SQLite ban reader."""

from __future__ import annotations

import logging
import os
import sqlite3
from typing import Any, Optional

from ..geoip import normalize_public_ip
from .sqlite_ro import get_table_columns, query_readonly

logger = logging.getLogger("orbitalwatch.sources.fail2ban")

_INITIAL_LIMIT = 5000
_POLL_LIMIT = 500


class Fail2banSource:
    """Polls active/recent bans from a Fail2ban SQLite database without modifying it."""

    def __init__(self, db_path: Optional[str]) -> None:
        self.db_path = db_path
        self._last_timeofban = 0
        self._columns: Optional[set[str]] = None
        self._logged_missing = False

    def is_available(self) -> bool:
        return bool(self.db_path and os.path.isfile(self.db_path))

    def _ensure_columns(self) -> set[str]:
        if self._columns is not None:
            return self._columns
        if not self.db_path:
            return set()
        cols = get_table_columns(self.db_path, "bans")
        if cols:
            self._columns = cols
        return cols

    def fetch_events(self, since_epoch: float, initial: bool = False) -> list[dict[str, Any]]:
        """Return normalized raw ban dicts since ``since_epoch``."""
        if not self.db_path:
            return []

        if not os.path.isfile(self.db_path):
            if not self._logged_missing:
                logger.info("Fail2ban database not found at %s; skipping source", self.db_path)
                self._logged_missing = True
            return []

        self._logged_missing = False

        try:
            cols = self._ensure_columns()
        except sqlite3.Error as exc:
            logger.warning("Failed to inspect Fail2ban schema at %s: %s", self.db_path, exc)
            return []

        if not cols or "ip" not in cols or "timeofban" not in cols:
            return []

        select_parts = [
            "jail" if "jail" in cols else "'fail2ban' AS jail",
            "ip",
            "timeofban",
            "bantime" if "bantime" in cols else "NULL AS bantime",
        ]

        if initial or self._last_timeofban == 0:
            cutoff = int(since_epoch)
            order_limit = f"ORDER BY timeofban DESC LIMIT {_INITIAL_LIMIT}"
        else:
            # Overlap by 1s so multiple bans sharing the same integer timestamp are not skipped;
            # downstream EventHub deduplicates by deterministic event ID.
            cutoff = max(int(since_epoch), self._last_timeofban - 1)
            order_limit = f"ORDER BY timeofban ASC LIMIT {_POLL_LIMIT}"

        sql = (
            f"SELECT {', '.join(select_parts)} "
            f"FROM bans "
            f"WHERE ip IS NOT NULL AND TRIM(ip) != '' AND timeofban >= ? "
            f"{order_limit};"
        )

        try:
            rows = query_readonly(self.db_path, sql, (cutoff,))
        except sqlite3.Error as exc:
            logger.warning("Failed to query Fail2ban database %s: %s", self.db_path, exc)
            return []

        if not rows:
            return []

        max_time = self._last_timeofban
        events: list[dict[str, Any]] = []

        for row in rows:
            try:
                ban_epoch = int(row["timeofban"])
            except (TypeError, ValueError):
                continue

            if ban_epoch > max_time:
                max_time = ban_epoch

            if ban_epoch < since_epoch:
                continue

            public_ip = normalize_public_ip(row.get("ip"))
            if not public_ip:
                continue

            jail_raw = row.get("jail")
            jail = str(jail_raw).strip() if jail_raw else "fail2ban"

            bantime_raw = row.get("bantime")
            try:
                bantime = int(bantime_raw) if bantime_raw is not None else None
            except (TypeError, ValueError):
                bantime = None

            events.append(
                {
                    "id": f"f2b:{jail}:{public_ip}:{ban_epoch}",
                    "source": "fail2ban",
                    "epoch": float(ban_epoch),
                    "ip": public_ip,
                    "country": None,
                    "city": None,
                    "lat": None,
                    "lon": None,
                    "scenario": jail,
                    "bantime": bantime,
                }
            )

        self._last_timeofban = max_time
        return events
