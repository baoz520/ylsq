"""Role-scoped SQLite connections.

The logical DB key is a per-system connection credential supplied only to the
owning process. No ATTACH, no shared connection, no cross-database SQL.
"""
from __future__ import annotations

import hashlib
import os
import sqlite3
from pathlib import Path

from .config import load_config

_APPLICATION_ID = {"admin": 0x41444D49, "twin": 0x5457494E}


def set_identity(con: sqlite3.Connection, system: str) -> None:
    con.execute(f"PRAGMA application_id={_APPLICATION_ID[system]}")
    con.execute("PRAGMA journal_mode=WAL")


def connect(system: str) -> sqlite3.Connection:
    if system not in ("admin", "twin"):
        raise ValueError("invalid system")
    cfg = load_config(system)
    provided_key = os.getenv(f"{system.upper()}_DB_KEY") or ""
    provided_fp = hashlib.sha256(provided_key.encode("utf-8")).hexdigest()
    if provided_fp != cfg["db_key_fingerprint"]:
        raise PermissionError(f"{system} database credential rejected")

    db_path = os.getenv(f"{system.upper()}_DB_PATH")
    if not db_path:
        raise PermissionError("database path not configured")
    db_path = str(Path(db_path).resolve())
    if Path(db_path).name != f"{system}.db":
        raise PermissionError("database filename violates isolation policy")

    con = sqlite3.connect(db_path, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    return con


def fetchall(con: sqlite3.Connection, sql: str, args: tuple = ()) -> list[dict]:
    return [dict(row) for row in con.execute(sql, args).fetchall()]


def fetchone(con: sqlite3.Connection, sql: str, args: tuple = ()) -> dict | None:
    row = con.execute(sql, args).fetchone()
    return dict(row) if row else None
