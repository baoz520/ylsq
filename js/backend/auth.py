# -*- coding: utf-8 -*-
"""账号密码登录：数字孪生（twin）与运营后台（admin）两套独立账号。

- 账号按系统隔离，登录时校验账号所属系统，跨系统账号无法登录；
- 密码使用 PBKDF2-SHA256 加盐哈希存储，数据库与前端均不保存明文；
- 登录令牌使用 HMAC-SHA256 签名，令牌中带有 system 声明；
- 同一个账号连续失败 5 次锁定 5 分钟，并写入登录审计。
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from database import get_db

SYSTEMS = ("twin", "admin")
SYSTEM_LABELS = {"twin": "数字孪生", "admin": "运营后台"}

# 两个前端各自使用的端口，用于识别请求来自哪个系统
ORIGIN_PORTS = {5174: "twin", 5175: "admin"}

TOKEN_TTL = int(os.environ.get("AUTH_TOKEN_TTL_SECONDS", str(8 * 3600)))
MAX_FAILED_ATTEMPTS = 5
LOCK_SECONDS = 300
SECRET_FILE = Path(__file__).parent / "data" / ".auth_secret"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS auth_accounts (
    username        TEXT PRIMARY KEY,
    system          TEXT NOT NULL,
    password_hash   TEXT NOT NULL,
    role            TEXT NOT NULL DEFAULT 'operator',
    display_name    TEXT,
    active          INTEGER NOT NULL DEFAULT 1,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until    REAL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_audit (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    username   TEXT,
    system     TEXT,
    ip         TEXT,
    user_agent TEXT,
    action     TEXT NOT NULL DEFAULT 'login',
    result     TEXT NOT NULL,
    reason     TEXT,
    created_at TEXT NOT NULL
);
"""

_ready = False
_ready_lock = threading.Lock()
_secret_cache = None
_secret_lock = threading.Lock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def hash_password(password: str, iterations: int = 210_000) -> str:
    """生成 PBKDF2-SHA256 密码哈希，格式：pbkdf2_sha256$迭代次数$盐$哈希。"""
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2_sha256${iterations}${_b64e(salt)}${_b64e(digest)}"


def verify_password(stored: str, password: str) -> bool:
    try:
        algo, iterations, salt_b64, digest_b64 = stored.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        salt = _b64d(salt_b64)
        expected = _b64d(digest_b64)
        actual = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt, int(iterations)
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def _secret() -> str:
    """令牌签名密钥：优先环境变量，否则使用本地自动生成的密钥文件。"""
    global _secret_cache
    if _secret_cache:
        return _secret_cache
    with _secret_lock:
        if _secret_cache:
            return _secret_cache
        value = os.environ.get("AUTH_TOKEN_SECRET", "").strip()
        if not value:
            if SECRET_FILE.exists():
                value = SECRET_FILE.read_text(encoding="utf-8").strip()
            if not value:
                value = secrets.token_urlsafe(48)
                SECRET_FILE.parent.mkdir(parents=True, exist_ok=True)
                SECRET_FILE.write_text(value, encoding="utf-8")
                try:
                    os.chmod(SECRET_FILE, 0o600)
                except OSError:
                    pass
        _secret_cache = value
        return value


def issue_token(username: str, system: str, role: str, display_name: str) -> str:
    now = int(time.time())
    payload = {
        "sub": username,
        "system": system,
        "role": role,
        "name": display_name or username,
        "iat": now,
        "exp": now + TOKEN_TTL,
    }
    body = _b64e(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    signature = hmac.new(_secret().encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64e(signature)}"


def verify_token(token: str, expected_system: str | None = None) -> dict | None:
    if not token:
        return None
    try:
        body, signature = token.split(".", 1)
        expected_sig = hmac.new(
            _secret().encode("utf-8"), body.encode("ascii"), hashlib.sha256
        ).digest()
        if not hmac.compare_digest(_b64d(signature), expected_sig):
            return None
        claims = json.loads(_b64d(body).decode("utf-8"))
        if int(claims.get("exp", 0)) < int(time.time()):
            return None
        if claims.get("system") not in SYSTEMS:
            return None
        if expected_system and claims.get("system") != expected_system:
            return None
        return claims
    except (ValueError, TypeError, UnicodeDecodeError, json.JSONDecodeError):
        return None


def bearer_token(header_value: str | None) -> str:
    value = (header_value or "").strip()
    if value.lower().startswith("bearer "):
        return value[7:].strip()
    return ""


def system_from_origin(origin: str | None) -> str | None:
    """根据请求来源端口判断前端系统；无法判断时返回 None（不做跨系统限制）。"""
    if not origin:
        return None
    try:
        port = urlsplit(origin).port
    except ValueError:
        return None
    return ORIGIN_PORTS.get(port)


def _audit(conn: sqlite3.Connection, username: str, system: str, ip: str,
           user_agent: str, result: str, reason: str = "", action: str = "login") -> None:
    try:
        conn.execute(
            """INSERT INTO auth_audit(username,system,ip,user_agent,action,result,reason,created_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            (username or "-", system or "-", ip or "", (user_agent or "")[:300],
             action, result, reason, _now_iso()),
        )
        conn.commit()
    except sqlite3.Error:
        try:
            conn.rollback()
        except sqlite3.Error:
            pass


def _seed_accounts(conn: sqlite3.Connection) -> None:
    """首次启动时写入默认账号；已存在的账号不会被重置。"""
    accounts = (
        ("twin", os.environ.get("TWIN_USERNAME", "twin").strip() or "twin",
         os.environ.get("TWIN_INITIAL_PASSWORD", "12345"),
         "twin_operator", "孪生操作员"),
        ("admin", os.environ.get("ADMIN_USERNAME", "admin").strip() or "admin",
         os.environ.get("ADMIN_INITIAL_PASSWORD", "12345"),
         "admin", "运营管理员"),
    )
    ts = _now_iso()
    for system, username, password, role, display_name in accounts:
        exists = conn.execute(
            "SELECT 1 FROM auth_accounts WHERE system=?", (system,)
        ).fetchone()
        if exists:
            continue
        conn.execute(
            """INSERT OR IGNORE INTO auth_accounts
               (username,system,password_hash,role,display_name,active,failed_attempts,
                locked_until,created_at,updated_at)
               VALUES(?,?,?,?,?,1,0,NULL,?,?)""",
            (username, system, hash_password(password), role, display_name, ts, ts),
        )
    conn.commit()


def ensure_ready() -> None:
    global _ready
    if _ready:
        return
    with _ready_lock:
        if _ready:
            return
        conn = get_db()
        try:
            conn.executescript(_SCHEMA)
            _seed_accounts(conn)
        finally:
            conn.close()
        _ready = True


def authenticate(username: str, password: str, system: str,
                 ip: str = "", user_agent: str = "") -> tuple[int, dict]:
    """校验账号密码，返回 (HTTP 状态码, 响应体)。"""
    ensure_ready()
    username = (username or "").strip()
    password = password or ""
    if system not in SYSTEMS:
        return 400, {"error": "invalid_system", "message": "未知的系统类型"}

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT * FROM auth_accounts WHERE username=?", (username,)
        ).fetchone()
        now_ts = time.time()

        if row is None or row["system"] != system:
            reason = "account_not_found" if row is None else "wrong_system"
            _audit(conn, username, system, ip, user_agent, "failure", reason)
            return 401, {"error": "bad_credentials", "message": "账号或密码错误"}

        if not row["active"]:
            _audit(conn, username, system, ip, user_agent, "failure", "disabled")
            return 403, {"error": "disabled", "message": "账号已停用"}

        locked_until = row["locked_until"] or 0
        if locked_until > now_ts:
            remaining = int(locked_until - now_ts) + 1
            _audit(conn, username, system, ip, user_agent, "failure", "locked")
            return 423, {
                "error": "locked",
                "message": f"账号已锁定，请 {remaining} 秒后再试",
                "retryAfter": remaining,
            }

        if not verify_password(row["password_hash"], password):
            attempts = int(row["failed_attempts"] or 0) + 1
            lock_until = now_ts + LOCK_SECONDS if attempts >= MAX_FAILED_ATTEMPTS else None
            conn.execute(
                "UPDATE auth_accounts SET failed_attempts=?, locked_until=?, updated_at=? WHERE username=?",
                (attempts, lock_until, _now_iso(), username),
            )
            conn.commit()
            _audit(conn, username, system, ip, user_agent, "failure",
                   "locked_after_5" if lock_until else "bad_password")
            body = {
                "error": "bad_credentials",
                "message": "账号或密码错误",
                "failedAttempts": attempts,
            }
            if lock_until:
                body["message"] = "账号连续失败 5 次，已锁定 5 分钟"
                body["retryAfter"] = LOCK_SECONDS
            return 401, body

        conn.execute(
            "UPDATE auth_accounts SET failed_attempts=0, locked_until=NULL, updated_at=? WHERE username=?",
            (_now_iso(), username),
        )
        conn.commit()
        _audit(conn, username, system, ip, user_agent, "success", "ok")
    finally:
        conn.close()

    token = issue_token(username, system, row["role"], row["display_name"])
    return 200, {
        "ok": True,
        "token": token,
        "expiresIn": TOKEN_TTL,
        "user": {
            "username": username,
            "system": system,
            "role": row["role"],
            "displayName": row["display_name"] or username,
        },
    }


def record_logout(user: dict, ip: str = "", user_agent: str = "") -> None:
    ensure_ready()
    conn = get_db()
    try:
        _audit(conn, user.get("sub", "-"), user.get("system", "-"), ip, user_agent,
               "success", "logout", action="logout")
    finally:
        conn.close()
