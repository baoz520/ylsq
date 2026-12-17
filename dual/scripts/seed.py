"""Create both isolated databases and seed them.

Passwords are read ONLY from environment variables. No plaintext password is
written to either database or to any frontend asset.
"""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from common.argon2 import hash_password  # noqa: E402
from common.config import load_config  # noqa: E402
from common.db import set_identity  # noqa: E402

ADMIN_SCHEMA = """
CREATE TABLE IF NOT EXISTS system_meta (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  username TEXT PRIMARY KEY,
  system TEXT NOT NULL CHECK(system IN ('admin','twin')),
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  display_name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until REAL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  UNIQUE(role, permission)
);
CREATE TABLE IF NOT EXISTS data_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  system TEXT NOT NULL,
  role_label TEXT NOT NULL,
  db_path_masked TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS asset_metadata (
  asset_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  version TEXT NOT NULL,
  checksum TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  render_profile TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  system TEXT NOT NULL,
  username TEXT NOT NULL,
  ip TEXT NOT NULL,
  user_agent TEXT,
  action TEXT NOT NULL,
  result TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS twin_quotas (
  instance_key TEXT PRIMARY KEY,
  max_instances INTEGER NOT NULL,
  max_devices INTEGER NOT NULL,
  max_series_per_day INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS config_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  published_at TEXT NOT NULL,
  status TEXT NOT NULL,
  delivered_at TEXT,
  response_json TEXT
);
"""

TWIN_SCHEMA = """
CREATE TABLE IF NOT EXISTS system_meta (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS twin_instances (
  instance_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  config_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS device_states (
  device_id TEXT PRIMARY KEY,
  instance_key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  metrics_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS time_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_key TEXT NOT NULL,
  device_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  value REAL NOT NULL,
  ts TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS render_assets (
  asset_key TEXT PRIMARY KEY,
  uri TEXT NOT NULL,
  format TEXT NOT NULL,
  checksum TEXT NOT NULL,
  loaded_at TEXT NOT NULL,
  meta_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS received_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  source TEXT NOT NULL,
  signature_valid INTEGER NOT NULL,
  received_at TEXT NOT NULL,
  applied_at TEXT
);
CREATE TABLE IF NOT EXISTS login_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  ip TEXT NOT NULL,
  result TEXT NOT NULL,
  reason TEXT,
  system TEXT NOT NULL,
  created_at TEXT NOT NULL
);
"""

ADMIN_TABLES = {
    "system_meta", "accounts", "permissions", "data_sources", "asset_metadata",
    "audit_logs", "twin_quotas", "config_events",
}
TWIN_TABLES = {
    "system_meta", "twin_instances", "device_states", "time_series",
    "render_assets", "received_events", "login_audit",
}


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def open_db(system: str) -> sqlite3.Connection:
    cfg = load_config(system)
    con = sqlite3.connect(cfg["db_path"])
    con.execute("PRAGMA foreign_keys=ON")
    set_identity(con, system)
    return con


def seed_admin(admin_password: str) -> None:
    con = open_db("admin")
    con.executescript(ADMIN_SCHEMA)
    ts = now()
    con.execute("INSERT OR REPLACE INTO system_meta(key,value) VALUES('system','admin')")
    con.execute("INSERT OR REPLACE INTO system_meta(key,value) VALUES('schema_version','1.0.0')")

    for username, system, role, name in (
        ("dami", "admin", "admin", "数据管理员"),
        ("baoz", "twin", "twin_operator", "孪生操作员"),
    ):
        con.execute(
            """INSERT INTO accounts(username,system,password_hash,role,display_name,active,created_at,updated_at)
               VALUES(?,?,?,?,?,1,?,?)
               ON CONFLICT(username) DO UPDATE SET
                 system=excluded.system, password_hash=excluded.password_hash,
                 role=excluded.role, display_name=excluded.display_name,
                 active=1, updated_at=excluded.updated_at""",
            (username, system, hash_password(admin_password if system == "admin" else os.environ["TWIN_INITIAL_PASSWORD"]),
             role, name, ts, ts),
        )

    for role, perm in (
        ("admin", "account.read"), ("admin", "account.write"),
        ("admin", "datasource.read"), ("admin", "datasource.write"),
        ("admin", "audit.read"), ("admin", "quota.write"), ("admin", "event.publish"),
        ("twin_operator", "twin.read"), ("twin_operator", "twin.write"),
    ):
        con.execute("INSERT OR IGNORE INTO permissions(role,permission) VALUES(?,?)", (role, perm))

    con.execute(
        """INSERT OR IGNORE INTO data_sources(name,system,role_label,db_path_masked,status,created_at)
           VALUES('Admin Management Store','admin','admin_runtime','***/admin.db','isolated',?)""", (ts,))
    con.execute(
        """INSERT OR IGNORE INTO data_sources(name,system,role_label,db_path_masked,status,created_at)
           VALUES('Twin Runtime Store','twin','twin_runtime','***/twin.db','isolated',?)""", (ts,))

    for key, name, category, version, size, profile in (
        ("BED-TERMINAL-ST100", "智能床头终端", "device", "1.2.0", 3628, "medical-abs"),
        ("CAMPUS-G1", "社区数字孪生场地", "scene", "1.0.0", 77198, "webgl-standard"),
        ("FLOOR-PLAN-A", "自理区 A 座楼层平面", "drawing", "1.0.0", 1024, "2d-vector"),
    ):
        con.execute(
            """INSERT OR IGNORE INTO asset_metadata
               (asset_key,name,category,version,checksum,size_bytes,render_profile,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,?,?)""",
            (key, name, category, version, f"sha256-{key.lower()}", size, profile, ts, ts),
        )

    con.execute(
        """INSERT OR IGNORE INTO twin_quotas(instance_key,max_instances,max_devices,max_series_per_day,updated_at)
           VALUES('ylsq-main',10,5000,2000000,?)""", (ts,))
    con.commit()
    con.close()


def seed_twin() -> None:
    con = open_db("twin")
    con.executescript(TWIN_SCHEMA)
    ts = now()
    con.execute("INSERT OR REPLACE INTO system_meta(key,value) VALUES('system','twin')")
    con.execute("INSERT OR REPLACE INTO system_meta(key,value) VALUES('schema_version','1.0.0')")

    con.execute(
        """INSERT OR IGNORE INTO twin_instances
           (instance_key,name,status,config_json,created_at,updated_at)
           VALUES('ylsq-main','馨福颐养社区数字孪生','running',?,?,?)""",
        (json.dumps({"refresh_interval": 15, "theme": "dark", "lod": "balanced"}, ensure_ascii=False), ts, ts),
    )
    devices = [
        ("BED-A-101-CALL", "A-101 呼叫按钮", "call_button", "online", {"battery": 92, "signal": -61}),
        ("ENV-C-F1-TEMP", "C-F1 环境温度", "sensor", "online", {"value": 24.4, "unit": "C"}),
        ("CAM-G-CORRIDOR", "G 栋走廊摄像机", "camera", "online", {"fps": 25, "resolution": "1080p"}),
        ("DEV-D-DOOR", "D 栋出入口门禁", "access", "offline", {"battery": 12}),
    ]
    for did, name, dtype, status, metrics in devices:
        con.execute(
            """INSERT OR IGNORE INTO device_states
               (device_id,instance_key,name,type,status,last_seen,metrics_json)
               VALUES(?,?,?,?,?,?,?)""",
            (did, "ylsq-main", name, dtype, status, ts, json.dumps(metrics, ensure_ascii=False)),
        )
    base = int(time.time()) - 5
    for i in range(12):
        con.execute(
            "INSERT INTO time_series(instance_key,device_id,metric,value,ts) VALUES(?,?,?,?,?)",
            ("ylsq-main", "ENV-C-F1-TEMP", "temperature", 23.5 + (i % 5) * 0.3, datetime.fromtimestamp(base + i * 60, timezone.utc).isoformat()),
        )
    con.execute(
        """INSERT OR IGNORE INTO render_assets(asset_key,uri,format,checksum,loaded_at,meta_json)
           VALUES('CAMPUS-G1','/assets/campus.glb','glb','sha256-campus-g1',?,?)""",
        (ts, json.dumps({"triangles": 77198, "lod": 2}, ensure_ascii=False)),
    )
    con.commit()
    con.close()


def verify_no_plaintext(admin_password: str, twin_password: str) -> None:
    for system in ("admin", "twin"):
        cfg = load_config(system)
        with open(cfg["db_path"], "rb") as fh:
            blob = fh.read()
        for secret in (admin_password, twin_password):
            if secret.encode("utf-8") in blob:
                raise RuntimeError(f"plaintext password found in {system}.db")


def main() -> None:
    admin_pw = os.environ.get("ADMIN_INITIAL_PASSWORD")
    twin_pw = os.environ.get("TWIN_INITIAL_PASSWORD")
    if not admin_pw or not twin_pw:
        raise SystemExit("ADMIN_INITIAL_PASSWORD and TWIN_INITIAL_PASSWORD must be provided via environment")
    seed_admin(admin_pw)
    seed_twin()
    verify_no_plaintext(admin_pw, twin_pw)

    tables = {}
    for system in ("admin", "twin"):
        con = open_db(system)
        tables[system] = {r[0] for r in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
        con.close()
    if tables["admin"] != ADMIN_TABLES or tables["twin"] != TWIN_TABLES:
        raise RuntimeError(f"unexpected table set: {tables}")
    print("SEED_OK", json.dumps({k: sorted(v) for k, v in tables.items()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
