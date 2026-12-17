"""Startup isolation guard: refuses to launch on misconfigured separation."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from common.config import ensure_keys, load_config, write_key_fingerprints  # noqa: E402
from scripts.seed import ADMIN_TABLES, TWIN_TABLES  # noqa: E402


def resolve(path: str) -> str:
    return str(Path(path).resolve()).replace("\\", "/")


def validate(configs: dict, keys: dict) -> list[str]:
    errors: list[str] = []
    admin, twin = configs["admin"], configs["twin"]
    if resolve(admin["db_path"]) == resolve(twin["db_path"]):
        errors.append("FATAL: admin and twin connections point to the same database")
    if Path(admin["db_path"]).name != "admin.db" or Path(twin["db_path"]).name != "twin.db":
        errors.append("FATAL: database filenames must be admin.db / twin.db")
    if admin.get("db_role") != "admin_runtime" or twin.get("db_role") != "twin_runtime":
        errors.append("FATAL: db_role mismatch")
    if keys["ADMIN_DB_KEY"] == keys["TWIN_DB_KEY"]:
        errors.append("FATAL: admin and twin DB credentials are identical")
    if keys["ADMIN_JWT_SECRET"] == keys["TWIN_JWT_SECRET"]:
        errors.append("FATAL: admin and twin JWT secrets are identical")
    overlap = ADMIN_TABLES & TWIN_TABLES - {"system_meta"}
    if overlap:
        errors.append(f"FATAL: shared business tables: {sorted(overlap)}")
    return errors


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "ok"
    keys = ensure_keys()
    configs = {"admin": load_config("admin"), "twin": load_config("twin")}
    if mode == "bad-db":
        configs["twin"]["db_path"] = configs["admin"]["db_path"]
    elif mode == "bad-key":
        keys = dict(keys)
        keys["TWIN_DB_KEY"] = keys["ADMIN_DB_KEY"]
    elif mode != "ok":
        print(json.dumps({"error": "unknown mode", "mode": mode}))
        return 2

    if mode == "ok":
        write_key_fingerprints(keys)
    errors = validate(configs, keys)
    payload = {
        "mode": mode,
        "ok": not errors,
        "errors": errors,
        "adminDb": resolve(configs["admin"]["db_path"]),
        "twinDb": resolve(configs["twin"]["db_path"]),
        "credentialFingerprints": {
            "admin": __import__("hashlib").sha256(keys["ADMIN_DB_KEY"].encode()).hexdigest()[:12],
            "twin": __import__("hashlib").sha256(keys["TWIN_DB_KEY"].encode()).hexdigest()[:12],
        },
    }
    print(json.dumps(payload, ensure_ascii=False))
    return 0 if not errors else 3


if __name__ == "__main__":
    raise SystemExit(main())
