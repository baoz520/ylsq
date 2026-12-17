"""Isolated administration system (data source A)."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import sqlite3
import time
import uuid
import urllib.error
import urllib.request
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path

from flask import Flask, jsonify, make_response, request, send_from_directory

import sys
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from common import db, guard, tokens  # noqa: E402
from common.argon2 import verify_password  # noqa: E402

guard.enforce("admin")

APP_ROOT = Path(__file__).resolve().parent
COOKIE_NAME = "admin_session"
SYSTEM = "admin"

app = Flask(__name__, static_folder=None)


def conn() -> sqlite3.Connection:
    return db.connect(SYSTEM)


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def client_ip() -> str:
    forwarded = request.headers.get("X-Forwarded-For", "")
    return forwarded.split(",")[0].strip() if forwarded else (request.remote_addr or "")


def audit(username: str, result: str, reason: str = "", action: str = "login") -> None:
    c = conn()
    c.execute(
        """INSERT INTO audit_logs(system,username,ip,user_agent,action,result,reason,created_at)
           VALUES(?,?,?,?,?,?,?,?)""",
        (SYSTEM, username or "-", client_ip(), request.headers.get("User-Agent", ""),
         action, result, reason, utcnow()),
    )
    c.commit()
    c.close()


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
                    "credential": guard.credential_fingerprint(os.environ["ADMIN_DB_KEY"])})


@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    c = conn()
    row = c.execute("SELECT * FROM accounts WHERE username=?", (username,)).fetchone()
    now_ts = time.time()

    if row is None or row["system"] != SYSTEM:
        reason = "account_not_found" if row is None else "wrong_system"
        audit(username, "failure", reason)
        c.close()
        return jsonify({"error": "账号或密码错误"}), 401

    if not row["active"]:
        audit(username, "failure", "disabled")
        c.close()
        return jsonify({"error": "账号已停用"}), 403

    if row["locked_until"] and float(row["locked_until"]) > now_ts:
        audit(username, "failure", "locked")
        c.close()
        return jsonify({"error": "账号已锁定，请 5 分钟后再试"}), 423

    if not verify_password(row["password_hash"], password):
        attempts = int(row["failed_attempts"]) + 1
        locked_until = now_ts + 300 if attempts >= 5 else None
        c.execute("UPDATE accounts SET failed_attempts=?, locked_until=?, updated_at=? WHERE username=?",
                  (attempts, locked_until, utcnow(), username))
        c.commit()
        audit(username, "failure", "bad_password" if locked_until is None else "locked_after_5")
        c.close()
        return jsonify({"error": "账号或密码错误", "failedAttempts": attempts}), 401

    c.execute("UPDATE accounts SET failed_attempts=0, locked_until=NULL, updated_at=? WHERE username=?",
              (utcnow(), username))
    c.commit()
    c.close()
    audit(username, "success", "ok")
    token = tokens.issue(SYSTEM, username, row["role"])
    resp = jsonify({"ok": True, "user": {"username": username, "system": SYSTEM, "role": row["role"],
                                        "displayName": row["display_name"]}})
    resp.set_cookie(COOKIE_NAME, token, httponly=True, samesite="Lax", path="/admin", max_age=3600)
    return resp


@app.post("/api/auth/logout")
def logout():
    audit(current_user().get("sub", "-") if current_user() else "-", "success", "logout")
    resp = jsonify({"ok": True})
    resp.delete_cookie(COOKIE_NAME, path="/admin")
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
    counts = {
        "accounts": c.execute("SELECT COUNT(*) FROM accounts").fetchone()[0],
        "dataSources": c.execute("SELECT COUNT(*) FROM data_sources").fetchone()[0],
        "assets": c.execute("SELECT COUNT(*) FROM asset_metadata").fetchone()[0],
        "auditLogs": c.execute("SELECT COUNT(*) FROM audit_logs").fetchone()[0],
        "quotas": c.execute("SELECT COUNT(*) FROM twin_quotas").fetchone()[0],
        "configEvents": c.execute("SELECT COUNT(*) FROM config_events").fetchone()[0],
    }
    c.close()
    return jsonify({"counts": counts, "dataSource": "A", "system": SYSTEM})


def table_endpoint(table: str, order: str = "id"):
    def handler(user):
        c = conn()
        rows = [dict(r) for r in c.execute(f"SELECT * FROM {table} ORDER BY {order}")]
        c.close()
        return jsonify({"rows": rows})
    return handler


app.add_url_rule("/api/accounts", "accounts", require_auth(table_endpoint("accounts", "username")), methods=["GET"])
app.add_url_rule("/api/permissions", "permissions", require_auth(table_endpoint("permissions")), methods=["GET"])
app.add_url_rule("/api/data-sources", "data_sources", require_auth(table_endpoint("data_sources")), methods=["GET"])
app.add_url_rule("/api/assets", "api_assets", require_auth(table_endpoint("asset_metadata", "asset_key")), methods=["GET"])
app.add_url_rule("/api/audit", "audit", require_auth(table_endpoint("audit_logs", "id DESC")), methods=["GET"])
app.add_url_rule("/api/quotas", "quotas", require_auth(table_endpoint("twin_quotas", "instance_key")), methods=["GET"])
app.add_url_rule("/api/config-events", "config_events", require_auth(table_endpoint("config_events", "published_at DESC")), methods=["GET"])


@app.post("/api/config-events")
@require_auth
def publish_event(user):
    data = request.get_json(silent=True) or {}
    event_type = str(data.get("eventType", "")).strip()
    payload = data.get("payload") or {}
    if event_type not in {"config.updated", "quota.updated", "asset.published"}:
        return jsonify({"error": "unsupported eventType"}), 400

    event_id = uuid.uuid4().hex
    published_at = utcnow()
    body = json.dumps(
        {"id": event_id, "type": event_type, "payload": payload, "publishedAt": published_at},
        ensure_ascii=False, separators=(",", ":"),
    ).encode("utf-8")
    signature = hmac.new(os.environ["EVENT_SIGNING_SECRET"].encode("utf-8"), body, hashlib.sha256).hexdigest()

    c = conn()
    c.execute(
        """INSERT INTO config_events(id,event_type,payload_json,published_at,status)
           VALUES(?,?,?,?,'published')""",
        (event_id, event_type, json.dumps(payload, ensure_ascii=False), published_at),
    )
    c.commit()
    c.close()

    base = os.environ.get("TWIN_BASE_URL", "http://127.0.0.1:5102").rstrip("/")
    req = urllib.request.Request(
        base + "/internal/config/events",
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Source-System": SYSTEM,
            "X-Event-Signature": signature,
        },
    )
    status, response_text = 0, ""
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            status = resp.status
            response_text = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        status = exc.code
        response_text = exc.read().decode("utf-8", "replace")
    except Exception as exc:
        response_text = str(exc)

    result = "delivered" if 200 <= status < 300 else "failed"
    c = conn()
    c.execute(
        "UPDATE config_events SET status=?, delivered_at=?, response_json=? WHERE id=?",
        (result, utcnow(), json.dumps({"status": status, "body": response_text[:500]}, ensure_ascii=False), event_id),
    )
    c.commit()
    c.close()
    audit(user.get("sub", "-"), "success", f"event.{result}:{event_type}", action="publish_event")
    return jsonify({"ok": result == "delivered", "eventId": event_id, "status": status,
                    "result": result, "response": response_text[:500]}), (200 if result == "delivered" else 502)


@app.post("/internal/verify-account")
def internal_verify_account():
    """Narrow RPC for the twin login domain. Never exposes the accounts table."""
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))
    requested_system = data.get("system")
    if requested_system != "twin":
        return jsonify({"ok": False, "reason": "invalid_system"}), 400

    c = conn()
    row = c.execute("SELECT * FROM accounts WHERE username=? AND system='twin'", (username,)).fetchone()
    now_ts = time.time()
    if row is None:
        c.close()
        return jsonify({"ok": False, "reason": "wrong_system"})
    if not row["active"]:
        c.close()
        return jsonify({"ok": False, "reason": "disabled"})
    if row["locked_until"] and float(row["locked_until"]) > now_ts:
        c.close()
        return jsonify({"ok": False, "reason": "locked"})

    if not verify_password(row["password_hash"], password):
        attempts = int(row["failed_attempts"]) + 1
        locked_until = now_ts + 300 if attempts >= 5 else None
        c.execute("UPDATE accounts SET failed_attempts=?, locked_until=?, updated_at=? WHERE username=?",
                  (attempts, locked_until, utcnow(), username))
        c.commit()
        reason = "locked_after_5" if locked_until else "bad_password"
        c.execute(
            """INSERT INTO audit_logs(system,username,ip,user_agent,action,result,reason,created_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            ("twin", username, client_ip(), request.headers.get("User-Agent", ""),
             "login", "failure", reason, utcnow()),
        )
        c.commit()
        c.close()
        return jsonify({"ok": False, "reason": reason})

    c.execute("UPDATE accounts SET failed_attempts=0, locked_until=NULL, updated_at=? WHERE username=?",
              (utcnow(), username))
    c.commit()
    c.execute(
        """INSERT INTO audit_logs(system,username,ip,user_agent,action,result,reason,created_at)
           VALUES(?,?,?,?,?,?,?,?)""",
        ("twin", username, client_ip(), request.headers.get("User-Agent", ""),
         "login", "success", "ok", utcnow()),
    )
    c.commit()
    role = row["role"]
    c.close()
    return jsonify({"ok": True, "role": role, "username": username})


@app.errorhandler(404)
def not_found(_):
    return jsonify({"error": "not found"}), 404


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.getenv("ADMIN_PORT", "5101")), threaded=True)
