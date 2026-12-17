"""Isolated digital-twin system (data source B)."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import sqlite3
import sys
import time
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

import urllib.request

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from common import db, guard, tokens  # noqa: E402
from common.argon2 import verify_password  # noqa: E402

guard.enforce("twin")

APP_ROOT = Path(__file__).resolve().parent
COOKIE_NAME = "twin_session"
SYSTEM = "twin"

app = Flask(__name__, static_folder=None)


def conn() -> sqlite3.Connection:
    return db.connect(SYSTEM)


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def client_ip() -> str:
    forwarded = request.headers.get("X-Forwarded-For", "")
    return forwarded.split(",")[0].strip() if forwarded else (request.remote_addr or "")


def current_user() -> dict | None:
    token = request.cookies.get(COOKIE_NAME) or ""
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.lower().startswith("bearer "):
            token = auth[7:].strip()
    return tokens.verify(token, SYSTEM)


def require_auth(fn):
    @wraps(fn)
    def inner(*args, **kwargs):
        user = current_user()
        if not user:
            return jsonify({"error": "unauthorized"}), 401
        return fn(user, *args, **kwargs)
    return inner


@app.get("/")
def index():
    return send_from_directory(APP_ROOT / "static", "index.html")


@app.get("/assets/<path:filename>")
def assets(filename: str):
    return send_from_directory(APP_ROOT / "static", filename)


@app.get("/api/health")
def health():
    c = conn()
    system = c.execute("SELECT value FROM system_meta WHERE key='system'").fetchone()[0]
    tables = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
    c.close()
    return jsonify({"status": "ok", "system": system, "tables": tables,
                    "credential": guard.credential_fingerprint(os.environ["TWIN_DB_KEY"])})


@app.get("/api/isolation")
def isolation():
    return jsonify({
        "system": SYSTEM,
        "adminDbKeyPresent": "ADMIN_DB_KEY" in os.environ,
        "twinDbKeyPresent": "TWIN_DB_KEY" in os.environ,
        "dbPath": os.environ.get("TWIN_DB_PATH"),
    })


@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    # Twin login accounts are owned by the admin management domain, but the
    # twin process never opens that database. It verifies through a narrow RPC
    # endpoint that accepts only a delegated system-specific proof.
    proof_url = os.environ.get("ADMIN_VERIFY_URL", "http://127.0.0.1:5101/internal/verify-account")
    body = json.dumps({"username": username, "password": password, "system": SYSTEM}).encode("utf-8")
    req = urllib.request.Request(proof_url, data=body, method="POST",
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            result = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return jsonify({"error": "authentication service unavailable", "detail": str(exc)}), 503
    if not result.get("ok"):
        reason = result.get("reason", "invalid_credentials")
        c = conn()
        c.execute("INSERT INTO login_audit(username,ip,result,reason,system,created_at) VALUES(?,?,?,?,?,?)",
                  (username, client_ip(), "failure", reason, SYSTEM, utcnow()))
        c.commit()
        c.close()
        status = 423 if reason == "locked" else 401
        return jsonify({"error": "账号或密码错误", "reason": reason}), status

    c = conn()
    c.execute("INSERT INTO login_audit(username,ip,result,reason,system,created_at) VALUES(?,?,?,?,?,?)",
              (username, client_ip(), "success", "ok", SYSTEM, utcnow()))
    c.commit()
    c.close()
    token = tokens.issue(SYSTEM, username, result.get("role", "twin_operator"))
    resp = jsonify({"ok": True, "user": {"username": username, "system": SYSTEM,
                                        "role": result.get("role", "twin_operator")}})
    resp.set_cookie(COOKIE_NAME, token, httponly=True, samesite="Lax", path="/twin", max_age=3600)
    return resp


@app.post("/api/auth/logout")
def logout():
    resp = jsonify({"ok": True})
    resp.delete_cookie(COOKIE_NAME, path="/twin")
    return resp


@app.get("/api/me")
@require_auth
def me(user):
    return jsonify({"user": {"username": user.get("sub"), "system": user.get("system"),
                             "role": user.get("role"), "aud": user.get("aud")}})


@app.get("/api/overview")
@require_auth
def overview(user):
    c = conn()
    result = {
        "instances": c.execute("SELECT COUNT(*) FROM twin_instances").fetchone()[0],
        "devices": c.execute("SELECT COUNT(*) FROM device_states").fetchone()[0],
        "online": c.execute("SELECT COUNT(*) FROM device_states WHERE status='online'").fetchone()[0],
        "series": c.execute("SELECT COUNT(*) FROM time_series").fetchone()[0],
        "assets": c.execute("SELECT COUNT(*) FROM render_assets").fetchone()[0],
        "events": c.execute("SELECT COUNT(*) FROM received_events").fetchone()[0],
    }
    c.close()
    result.update({"dataSource": "B", "system": SYSTEM})
    return jsonify(result)


@app.get("/api/instances")
@require_auth
def instances(user):
    c = conn()
    rows = [dict(r) for r in c.execute("SELECT * FROM twin_instances")]
    c.close()
    return jsonify({"rows": rows})


@app.get("/api/devices")
@require_auth
def devices(user):
    c = conn()
    rows = [dict(r) for r in c.execute("SELECT * FROM device_states ORDER BY device_id")]
    c.close()
    return jsonify({"rows": rows})


@app.get("/api/series")
@require_auth
def series(user):
    c = conn()
    rows = [dict(r) for r in c.execute(
        "SELECT device_id,metric,value,ts FROM time_series ORDER BY id DESC LIMIT 60")]
    c.close()
    return jsonify({"rows": rows[::-1]})


@app.get("/api/render-assets")
@require_auth
def render_assets(user):
    c = conn()
    rows = [dict(r) for r in c.execute("SELECT * FROM render_assets")]
    c.close()
    return jsonify({"rows": rows})


@app.get("/api/config-events")
@require_auth
def received_events(user):
    c = conn()
    rows = [dict(r) for r in c.execute("SELECT * FROM received_events ORDER BY received_at DESC")]
    c.close()
    return jsonify({"rows": rows})


@app.post("/internal/config/events")
def receive_event():
    raw = request.get_data()
    source = request.headers.get("X-Source-System", "")
    signature = request.headers.get("X-Event-Signature", "")
    expected = hmac.new(os.environ["EVENT_SIGNING_SECRET"].encode("utf-8"), raw, hashlib.sha256).hexdigest()
    if source != "admin" or not hmac.compare_digest(signature, expected):
        return jsonify({"error": "invalid event signature"}), 401
    try:
        body = json.loads(raw.decode("utf-8"))
        event_id = body["id"]
        event_type = body["type"]
        payload = body.get("payload") or {}
    except Exception:
        return jsonify({"error": "invalid event body"}), 400

    c = conn()
    exists = c.execute("SELECT 1 FROM received_events WHERE event_id=?", (event_id,)).fetchone()
    if exists:
        c.close()
        return jsonify({"ok": True, "duplicate": True, "eventId": event_id})

    c.execute(
        """INSERT INTO received_events
           (event_id,event_type,payload_json,source,signature_valid,received_at,applied_at)
           VALUES(?,?,?,?,1,?,?)""",
        (event_id, event_type, json.dumps(payload, ensure_ascii=False), source, utcnow(), utcnow()),
    )
    if event_type in {"config.updated", "quota.updated"}:
        row = c.execute("SELECT config_json FROM twin_instances WHERE instance_key='ylsq-main'").fetchone()
        cfg = json.loads(row[0]) if row else {}
        cfg.update(payload)
        cfg["lastEventId"] = event_id
        c.execute("UPDATE twin_instances SET config_json=?, updated_at=? WHERE instance_key='ylsq-main'",
                  (json.dumps(cfg, ensure_ascii=False), utcnow()))
    c.commit()
    c.close()
    return jsonify({"ok": True, "eventId": event_id, "applied": True})


@app.errorhandler(404)
def not_found(_):
    return jsonify({"error": "not found"}), 404


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.getenv("TWIN_PORT", "5102")), threaded=True)
