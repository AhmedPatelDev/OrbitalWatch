"""Read-only Fail2ban SQLite ban reader supporting both bans and bips tables."""

from __future__ import annotations

import logging
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Optional

from ..geoip import normalize_public_ip
from .sqlite_ro import get_table_columns, query_readonly

logger = logging.getLogger("orbitalwatch.sources.fail2ban")

_INITIAL_LIMIT = 5000
_POLL_LIMIT = 500
_FAIL2BAN_TABLES = ("bans", "bips")


def _parse_timeofban(value: Any) -> Optional[float]:
    """Parse Fail2ban ``timeofban`` (Unix seconds, ms, numeric string, or datetime) to UTC epoch."""
    if value is None:
        return None

    if isinstance(value, (int, float)):
        epoch = float(value)
        return epoch / 1000.0 if epoch > 1e12 else epoch

    text = str(value).strip()
    if not text:
        return None

    try:
        epoch = float(text)
        return epoch / 1000.0 if epoch > 1e12 else epoch
    except ValueError:
        pass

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


class Fail2banSource:
    """Polls active/recent bans from Fail2ban's ``bans`` and ``bips`` tables read-only."""

    def __init__(self, db_path: Optional[str]) -> None:
        self.db_path = db_path
        self._table_columns: dict[str, dict[str, str]] = {}
        self._logged_missing = False
        self._logged_no_tables = False

    def is_available(self) -> bool:
        return bool(self.db_path and os.path.isfile(self.db_path))

    def _get_table_col_map(self, table_name: str) -> dict[str, str]:
        if table_name in self._table_columns:
            return self._table_columns[table_name]
        if not self.db_path:
            return {}
        cols = get_table_columns(self.db_path, table_name)
        col_map = {col.lower(): col for col in cols}
        if col_map:
            self._table_columns[table_name] = col_map
        return col_map

    def _fetch_table_rows(
        self,
        table_name: str,
        col_map: dict[str, str],
        limit: int,
    ) -> list[dict[str, Any]]:
        assert self.db_path is not None
        ip_col = col_map["ip"]
        time_col = col_map["timeofban"]
        jail_expr = f"{col_map['jail']} AS jail" if "jail" in col_map else "'fail2ban' AS jail"
        bantime_expr = (
            f"{col_map['bantime']} AS bantime" if "bantime" in col_map else "NULL AS bantime"
        )

        sql = (
            f"SELECT {jail_expr}, {ip_col} AS ip, {time_col} AS timeofban, {bantime_expr} "
            f"FROM {table_name} "
            f"WHERE {ip_col} IS NOT NULL AND TRIM({ip_col}) != '' "
            f"ORDER BY {time_col} DESC "
            f"LIMIT {limit};"
        )
        return query_readonly(self.db_path, sql)

    def fetch_events(self, since_epoch: float, initial: bool = False) -> list[dict[str, Any]]:
        """Return normalized, deduplicated raw ban dicts since ``since_epoch``."""
        if not self.db_path:
            return []

        if not os.path.isfile(self.db_path):
            if not self._logged_missing:
                logger.info("Fail2ban database not found at %s; skipping source", self.db_path)
                self._logged_missing = True
            return []

        self._logged_missing = False
        limit = _INITIAL_LIMIT if initial else _POLL_LIMIT

        usable_tables: list[tuple[str, dict[str, str]]] = []
        for table_name in _FAIL2BAN_TABLES:
            try:
                col_map = self._get_table_col_map(table_name)
            except sqlite3.Error as exc:
                logger.warning(
                    "Failed to inspect Fail2ban table %s at %s: %s",
                    table_name,
                    self.db_path,
                    exc,
                )
                continue
            if "ip" in col_map and "timeofban" in col_map:
                usable_tables.append((table_name, col_map))

        if not usable_tables:
            if not self._logged_no_tables:
                logger.warning(
                    "Fail2ban database %s has no usable 'bans' or 'bips' table with ip/timeofban columns",
                    self.db_path,
                )
                self._logged_no_tables = True
            return []

        self._logged_no_tables = False
        deduped: dict[tuple[str, str, int], dict[str, Any]] = {}

        for table_name, col_map in usable_tables:
            try:
                rows = self._fetch_table_rows(table_name, col_map, limit=limit)
            except sqlite3.Error as exc:
                logger.warning(
                    "Failed to query Fail2ban table %s in %s: %s",
                    table_name,
                    self.db_path,
                    exc,
                )
                continue

            for row in rows:
                ban_epoch = _parse_timeofban(row.get("timeofban"))
                if ban_epoch is None or ban_epoch < since_epoch:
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

                epoch_sec = int(ban_epoch)
                key = (jail, public_ip, epoch_sec)
                existing = deduped.get(key)
                if existing is not None:
                    if existing.get("bantime") is None and bantime is not None:
                        existing["bantime"] = bantime
                    continue

                deduped[key] = {
                    "id": f"f2b:{jail}:{public_ip}:{epoch_sec}",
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

        return list(deduped.values())
