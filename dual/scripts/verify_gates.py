"""Automated G1-G7 acceptance gates for the dual-system build."""
from __future__ import annotations

import http.cookiejar
import json
import os
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from common.argon2 import hash_password  # noqa: E402
from common.config import load_config, minimal_env  # noqa: E402
from scripts.preflight import validate  # noqa: E402

BASE = "http://127.0.0.1:5100"
ADMIN_PASSWORD = os.environ.get("ADMIN_INITIAL_PASSWORD", "12345")
TWIN_PASSWORD = os.environ.get("TWIN_INITIAL_PASSWORD", "12345")
REPORT = ROOT / "reports" / "G1-G7.json"


def opener_with_jar():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


def request(opener, path, method="GET", payload=None, token=None):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with opener.open(req, timeout=10) as resp:
            body = resp.read().decode("utf-8", "replace")
            try:
                parsed = json.loads(body)
            except Exception:
                parsed = body
            return resp.status, parsed, dict(resp.headers)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        try:
            parsed = json.loads(body)
        except Exception:
            parsed = body
        return exc.code, parsed, dict(exc.headers)


def cookie_token(jar, name):
    for c in jar:
        if c.name == name:
            return c.value
    return ""


def db_tables(system):
    cfg = load_config(system)
    con = sqlite3.connect(cfg["db_path"])
    tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    con.close()
    return cfg, tables


def source_has_attach():
    needles = ("ATTACH DATABASE", "ATTACH ")
    for path in (ROOT / "admin" / "app.py", ROOT / "twin" / "app.py",
                 ROOT / "common" / "db.py"):
        text = path.read_text(encoding="utf-8")
        if any(n in text.upper() for n in needles):
            return True
    return False


def run_cli(args, env=None):
    proc = subprocess.run([sys.executable] + [str(p) for p in args], cwd=str(ROOT),
                          env=env or os.environ.copy(), capture_output=True, text=True, timeout=30)
    return proc.returncode, proc.stdout + proc.stderr


def main() -> int:
    results = {}
    details = {}

    # ---------- G1 数据隔离 ----------
    admin_cfg, admin_tables = db_tables("admin")
    twin_cfg, twin_tables = db_tables("twin")
    overlap = (admin_tables & twin_tables) - {"system_meta", "sqlite_sequence"}
    _, twin_iso, _ = request(urllib.request.build_opener(), "/twin/api/isolation")
    g1_errors = []
    if Path(admin_cfg["db_path"]).resolve() == Path(twin_cfg["db_path"]).resolve():
        g1_errors.append("same DB path")
    if overlap:
        g1_errors.append(f"shared tables: {sorted(overlap)}")
    if "accounts" in twin_tables or "audit_logs" in twin_tables:
        g1_errors.append("twin DB contains admin management table")
    if "device_states" in admin_tables or "time_series" in admin_tables:
        g1_errors.append("admin DB contains twin runtime table")
    if twin_iso.get("adminDbKeyPresent"):
        g1_errors.append("twin process holds ADMIN_DB_KEY")
    if source_has_attach():
        g1_errors.append("ATTACH found in source")
    results["G1"] = not g1_errors
    details["G1"] = {
        "adminDb": admin_cfg["db_path"], "twinDb": twin_cfg["db_path"],
        "adminTables": sorted(admin_tables), "twinTables": sorted(twin_tables),
        "sharedBusinessTables": sorted(overlap), "errors": g1_errors,
    }

    # ---------- login helpers ----------
    admin_op, admin_jar = opener_with_jar()
    twin_op, twin_jar = opener_with_jar()
    status, admin_login, _ = request(admin_op, "/admin/api/auth/login", "POST",
                                     {"username": "dami", "password": ADMIN_PASSWORD})
    status_t, twin_login, _ = request(twin_op, "/twin/api/auth/login", "POST",
                                      {"username": "baoz", "password": TWIN_PASSWORD})
    admin_token = cookie_token(admin_jar, "admin_session")
    twin_token = cookie_token(twin_jar, "twin_session")

    # ---------- G2 交叉登录 ----------
    cross_op1, _ = opener_with_jar()
    cross_op2, _ = opener_with_jar()
    s1, d1, _ = request(cross_op1, "/admin/api/auth/login", "POST",
                        {"username": "baoz", "password": TWIN_PASSWORD})
    s2, d2, _ = request(cross_op2, "/twin/api/auth/login", "POST",
                        {"username": "dami", "password": ADMIN_PASSWORD})
    g2_ok = (status == 200 and status_t == 200 and s1 == 401 and s2 == 401
             and admin_token and twin_token)
    results["G2"] = bool(g2_ok)
    details["G2"] = {
        "correctAdmin": status, "correctTwin": status_t,
        "baozToAdmin": {"status": s1, "body": d1},
        "damiToTwin": {"status": s2, "body": d2},
    }

    # ---------- G3 跨系统令牌 ----------
    plain = urllib.request.build_opener()
    s3, d3, _ = request(plain, "/twin/api/overview", token=admin_token)
    s4, d4, _ = request(plain, "/admin/api/overview", token=twin_token)
    s5, d5, _ = request(plain, "/twin/api/overview", token=twin_token)
    s6, d6, _ = request(plain, "/admin/api/overview", token=admin_token)
    results["G3"] = s3 in (401, 403) and s4 in (401, 403) and s5 == 200 and s6 == 200
    details["G3"] = {
        "adminTokenToTwin": {"status": s3, "body": d3},
        "twinTokenToAdmin": {"status": s4, "body": d4},
        "twinTokenToTwin": s5, "adminTokenToAdmin": s6,
    }

    # ---------- G4 无明文密码 ----------
    con = sqlite3.connect(admin_cfg["db_path"])
    hashes = [r[0] for r in con.execute("SELECT password_hash FROM accounts")]
    con.close()
    blob_admin = Path(admin_cfg["db_path"]).read_bytes()
    blob_twin = Path(twin_cfg["db_path"]).read_bytes()
    frontend = b"".join(p.read_bytes() for p in [
        ROOT / "admin" / "static" / "index.html", ROOT / "admin" / "static" / "app.js",
        ROOT / "twin" / "static" / "index.html", ROOT / "twin" / "static" / "app.js",
    ])
    secrets = [ADMIN_PASSWORD, TWIN_PASSWORD]
    leaked = [s for s in secrets if s.encode() in blob_admin + blob_twin + frontend]
    results["G4"] = (not leaked and len(hashes) == 2
                     and all(h.startswith("$argon2id$v=19$") for h in hashes))
    details["G4"] = {"leakedSecrets": leaked, "hashPrefixes": [h[:24] for h in hashes],
                     "algorithm": "Argon2id (RFC 9106 self-tested)"}

    # ---------- G5 审计完整 ----------
    con = sqlite3.connect(admin_cfg["db_path"])
    admin_audit_cols = [r[1] for r in con.execute("PRAGMA table_info(audit_logs)")]
    admin_audit_rows = [dict(zip([c[0] for c in con.execute("SELECT * FROM audit_logs LIMIT 1").description], row))
                        for row in con.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 8")]
    con.close()
    con = sqlite3.connect(twin_cfg["db_path"])
    twin_audit_cols = [r[1] for r in con.execute("PRAGMA table_info(login_audit)")]
    twin_audit_rows = [dict(zip([c[0] for c in con.execute("SELECT * FROM login_audit LIMIT 1").description], row))
                       for row in con.execute("SELECT * FROM login_audit ORDER BY id DESC LIMIT 8")]
    con.close()
    required = {"username", "ip", "created_at", "result", "system"}
    g5_ok = (required.issubset(admin_audit_cols) and required.issubset(twin_audit_cols)
             and any(r.get("system") == "admin" and r.get("result") == "success" for r in admin_audit_rows)
             and any(r.get("system") == "admin" and r.get("result") == "failure" for r in admin_audit_rows)
             and any(r.get("system") == "twin" and r.get("result") in ("success", "failure") for r in twin_audit_rows))
    results["G5"] = g5_ok
    details["G5"] = {"adminColumns": admin_audit_cols, "twinColumns": twin_audit_cols,
                     "adminRecent": admin_audit_rows[:5], "twinRecent": twin_audit_rows[:5]}

    # ---------- G6 错误配置拒绝启动 ----------
    rc_db, out_db = run_cli([ROOT / "scripts" / "preflight.py", "bad-db"])
    rc_key, out_key = run_cli([ROOT / "scripts" / "preflight.py", "bad-key"])
    from common.config import ensure_keys
    keys = ensure_keys()
    bad_env = minimal_env(keys, "twin", TWIN_PASSWORD)
    bad_env["ADMIN_DB_KEY"] = keys["ADMIN_DB_KEY"]
    rc_proc, out_proc = run_cli([ROOT / "twin" / "app.py"], env=bad_env)
    results["G6"] = (rc_db == 3 and rc_key == 3 and rc_proc != 0
                     and "same database" in out_db and "must not hold" in out_proc)
    details["G6"] = {"badDbExit": rc_db, "badDbOutput": out_db.strip(),
                     "badKeyExit": rc_key, "badKeyOutput": out_key.strip(),
                     "twinProcessWithAdminKeyExit": rc_proc,
                     "twinProcessOutput": out_proc.strip()[-400:]}

    # ---------- G7 事件联动且无共享表 ----------
    event_payload = {"refresh_interval": 8, "theme": "dark", "lod": "high"}
    s7, d7, _ = request(admin_op, "/admin/api/config-events", "POST",
                        {"eventType": "config.updated", "payload": event_payload})
    event_id = d7.get("eventId", "") if isinstance(d7, dict) else ""
    time.sleep(1.2)
    s8, d8, _ = request(twin_op, "/twin/api/config-events")
    matched = [r for r in (d8.get("rows") or []) if r.get("event_id") == event_id]
    con = sqlite3.connect(twin_cfg["db_path"])
    cfg_json = con.execute("SELECT config_json FROM twin_instances WHERE instance_key='ylsq-main'").fetchone()[0]
    con.close()
    applied = json.loads(cfg_json)
    con = sqlite3.connect(admin_cfg["db_path"])
    admin_event = con.execute("SELECT status FROM config_events WHERE id=?", (event_id,)).fetchone()
    con.close()
    g7_ok = (s7 == 200 and s8 == 200 and bool(matched) and matched[0].get("signature_valid") == 1
             and matched[0].get("source") == "admin" and applied.get("refresh_interval") == 8
             and applied.get("lastEventId") == event_id
             and admin_event and admin_event[0] == "delivered"
             and not overlap)
    results["G7"] = g7_ok
    details["G7"] = {"publishStatus": s7, "publish": d7,
                     "receivedStatus": s8, "received": matched[:1],
                     "appliedConfig": applied, "adminEventStatus": admin_event[0] if admin_event else None,
                     "sharedTables": sorted(overlap)}

    # ---------- Extra: failed-attempt lockout ----------
    con = sqlite3.connect(admin_cfg["db_path"])
    con.execute(
        """INSERT OR REPLACE INTO accounts
           (username,system,password_hash,role,display_name,active,failed_attempts,locked_until,created_at,updated_at)
           VALUES('locktest','admin',?,'admin','锁定测试',1,0,NULL,?,?)""",
        (hash_password("temporary-lock-test"), time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
         time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())),
    )
    con.commit()
    con.close()
    lock_statuses = []
    for _ in range(5):
        st, _, _ = request(urllib.request.build_opener(), "/admin/api/auth/login", "POST",
                           {"username": "locktest", "password": "definitely-wrong"})
        lock_statuses.append(st)
    st6, _, _ = request(urllib.request.build_opener(), "/admin/api/auth/login", "POST",
                        {"username": "locktest", "password": "definitely-wrong"})
    con = sqlite3.connect(admin_cfg["db_path"])
    locked_until = con.execute("SELECT locked_until FROM accounts WHERE username='locktest'").fetchone()[0]
    con.execute("DELETE FROM accounts WHERE username='locktest'")
    con.commit()
    con.close()
    extra = {
        "lockout": {
            "fiveFailures": lock_statuses,
            "sixthStatus": st6,
            "lockedUntilSet": bool(locked_until),
            "passed": all(s == 401 for s in lock_statuses) and st6 == 423 and bool(locked_until),
        }
    }

    passed = sum(1 for v in results.values() if v)
    payload = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "gates": results,
        "passed": passed,
        "total": len(results),
        "conclusion": "全量通过：可交付" if passed == len(results) else "未通过：附失败项",
        "details": details,
        "extraChecks": extra,
        "baseline_disclosure": {
            "passwords": "用户提供，启动时经环境变量注入；种子脚本读取环境变量",
            "argon2": "纯 Python RFC 9106 实现，已用官方测试向量自校验",
            "ports": "5100 网关 / 5101 后台 / 5102 孪生 [默认值]",
        },
    }
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"gates": results, "passed": passed, "total": len(results),
                      "conclusion": payload["conclusion"], "report": str(REPORT)}, ensure_ascii=False, indent=2))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
