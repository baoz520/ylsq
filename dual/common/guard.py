"""Runtime isolation guard.

Each role process receives only its own database credential. The twin process
must never receive the admin database credential, and vice versa.
"""
from __future__ import annotations

import hashlib
import hmac
import os
from pathlib import Path

from .config import load_config

_ENV_KEY = {
    "admin": "ADMIN_DB_KEY",
    "twin": "TWIN_DB_KEY",
}
_FORBIDDEN_KEY = {"admin": "TWIN_DB_KEY", "twin": "ADMIN_DB_KEY"}
_DB_NAME = {"admin": "admin.db", "twin": "twin.db"}


class IsolationError(RuntimeError):
    pass


def enforce(system: str) -> dict:
    if system not in ("admin", "twin"):
        raise IsolationError("SYSTEM_ROLE must be admin or twin")
    if os.environ.get("SYSTEM_ROLE") != system:
        raise IsolationError(f"SYSTEM_ROLE mismatch: expected {system}")

    forbidden = _FORBIDDEN_KEY[system]
    if forbidden in os.environ:
        raise IsolationError(f"{system} process must not hold {forbidden}")

    Path = os.environ.get(f"{system.upper()}_DB_PATH")
    if not path:
        raise IsolationError(f"missing {system.upper()}_DB_PATH")
    path = str(Path(path).resolve())
    if Path(path).name != _DB_NAME[system]:
        raise IsolationError(f"{system} database filename must be {_DB_NAME[system]}, got {Path(path).name}")

    key = os.getenv(f"{system.upper()}_DB_KEY")
    if not key:
        raise IsolationError(f"missing {system.upper()}_DB_KEY")

    cfg = load_config(system)
    if str(Path(cfg["db_path"]).resolve()) != path:
        raise IsolationError(f"{system} DB path does not match signed configuration")
    if cfg.get("system") != system or cfg.get("db_role") != f"{system}_runtime":
        raise IsolationError("invalid system/db_role in configuration")
    return cfg


def credential_fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]


def credentials_match(provided: str, expected: str) -> bool:
    return hmac.compare_digest(provided, expected)
