"""Strictly read-only SQLite query helpers with immutable fallback."""

from __future__ import annotations

import logging
import re
import sqlite3
from pathlib import Path
from typing import Any
from urllib.parse import quote

logger = logging.getLogger("orbitalwatch.sqlite")

_logged_immutable_paths: set[str] = set()
_IDENTIFIER_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _build_sqlite_uri(db_path: str, immutable: bool = False) -> str:
    """Build a properly URI-encoded SQLite file URI for POSIX or Windows paths."""
    resolved = Path(db_path).resolve()
    posix = resolved.as_posix()
    if not posix.startswith("/"):
        posix = "/" + posix
    encoded = quote(posix, safe="/:")
    query = "mode=ro&immutable=1" if immutable else "mode=ro"
    return f"file:{encoded}?{query}"


def _execute_readonly(uri: str, sql: str, params: tuple[Any, ...]) -> list[dict[str, Any]]:
    conn = sqlite3.connect(uri, uri=True, timeout=2.0, check_same_thread=False)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only = ON;")
        cursor = conn.execute(sql, params)
        rows = cursor.fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()


def query_readonly(
    db_path: str,
    sql: str,
    params: tuple[Any, ...] = (),
) -> list[dict[str, Any]]:
    """Execute a SQLite query strictly in read-only mode.

    Opens with ``mode=ro`` first and falls back to ``mode=ro&immutable=1`` if an
    OperationalError occurs (such as inaccessible ``-wal`` / ``-shm`` sidecar files
    inside a read-only container mount).
    """
    primary_uri = _build_sqlite_uri(db_path, immutable=False)
    try:
        return _execute_readonly(primary_uri, sql, params)
    except sqlite3.OperationalError as primary_err:
        if db_path not in _logged_immutable_paths:
            logger.info(
                "Retrying SQLite read-only query with immutable=1 for %s (%s)",
                db_path,
                primary_err,
            )
            _logged_immutable_paths.add(db_path)

        immutable_uri = _build_sqlite_uri(db_path, immutable=True)
        return _execute_readonly(immutable_uri, sql, params)


def get_table_columns(db_path: str, table_name: str) -> set[str]:
    """Return the column names for a SQLite table, or an empty set if missing."""
    if not _IDENTIFIER_RE.match(table_name):
        raise ValueError(f"Invalid SQLite table identifier: {table_name!r}")

    rows = query_readonly(db_path, f"PRAGMA table_info({table_name});")
    return {str(row["name"]) for row in rows if "name" in row}
