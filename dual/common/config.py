"""Static role configuration and local secret management."""
from __future__ import annotations

import json
import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = ROOT / "config"
DATA_DIR = ROOT / "data"
KEYS_FILE = DATA_DIR / ".keys.json"


def load_config(system: str) -> dict:
    if system not in ("admin", "twin"):
        raise ValueError("invalid system")
    with open(CONFIG_DIR / f"{system}.json", "r", encoding="utf-8") as fh:
        return json.load(fh)


def load_gateway_config() -> dict:
    with open(CONFIG_DIR / "gateway.json", "r", encoding="utf-8") as fh:
        return json.load(fh)


def ensure_keys() -> dict:
    if KEYS_FILE.exists():
        with open(KEYS_FILE, "r", encoding="utf-8") as fh:
            keys = json.load(fh)
    else:
        keys = {
            "ADMIN_DB_KEY": secrets.token_urlsafe(32),
            "TWIN_DB_KEY": secrets.token_urlsafe(32),
            "ADMIN_JWT_SECRET": secrets.token_urlsafe(48),
            "TWIN_JWT_SECRET": secrets.token_urlsafe(48),
            "EVENT_SIGNING_SECRET": secrets.token_urlsafe(48),
        }
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        with open(KEYS_FILE, "w", encoding="utf-8") as fh:
            json.dump(keys, fh, ensure_ascii=False, indent=2)
        try:
            os.chmod(KEYS_FILE, 0o600)
        except OSError:
            pass
    required = {
        "ADMIN_DB_KEY", "TWIN_DB_KEY", "ADMIN_JWT_SECRET",
        "TWIN_JWT_SECRET", "EVENT_SIGNING_SECRET",
    }
    if not required.issubset(keys):
        raise RuntimeError("incomplete local key file")
    if keys["ADMIN_DB_KEY"] == keys["TWIN_DB_KEY"]:
        raise RuntimeError("admin and twin DB credentials must differ")
    if keys["ADMIN_JWT_SECRET"] == keys["TWIN_JWT_SECRET"]:
        raise RuntimeError("admin and twin JWT secrets must differ")
    return keys


def write_key_fingerprints(keys: dict) -> None:
    """Bind each process to its own credential without exposing the other role's key."""
    import hashlib

    for system in ("admin", "twin"):
        path = CONFIG_DIR / f"{system}.json"
        with open(path, "r", encoding="utf-8") as fh:
            cfg = json.load(fh)
        cfg["db_key_fingerprint"] = hashlib.sha256(
            keys[f"{system.upper()}_DB_KEY"].encode("utf-8")
        ).hexdigest()
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(cfg, fh, ensure_ascii=False, indent=2)
            fh.write("\n")


def minimal_env(keys: dict, system: str, password: str) -> dict:
    """Return a deliberately minimal environment for one system process."""
    env = {
        "PATH": os.environ.get("PATH", ""),
        "SYSTEMROOT": os.environ.get("SYSTEMROOT", ""),
        "APPDATA": os.environ.get("APPDATA", ""),
        "LOCALAPPDATA": os.environ.get("LOCALAPPDATA", ""),
        "USERPROFILE": os.environ.get("USERPROFILE", ""),
        "PYTHONIOENCODING": "utf-8",
        "SYSTEM_ROLE": system,
        f"{system.upper()}_DB_PATH": load_config(system)["db_path"],
        f"{system.upper()}_DB_KEY": keys[f"{system.upper()}_DB_KEY"],
        f"{system.upper()}_JWT_SECRET": keys[f"{system.upper()}_JWT_SECRET"],
        f"{system.upper()}_INITIAL_PASSWORD": password,
        "EVENT_SIGNING_SECRET": keys["EVENT_SIGNING_SECRET"],
    }
    if system == "admin":
        env["TWIN_BASE_URL"] = load_gateway_config()["twin_internal_base"]
    return env
