"""Launch gateway + admin + twin with least-privilege environments."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from common.config import ensure_keys, load_config, minimal_env, write_key_fingerprints  # noqa: E402
from scripts.preflight import validate  # noqa: E402


def wait_health(url: str, timeout: float = 30) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(.4)
    return False


def main() -> int:
    keys = ensure_keys()
    configs = {"admin": load_config("admin"), "twin": load_config("twin")}
    errors = validate(configs, keys)
    if errors:
        print(json.dumps({"ok": False, "errors": errors}, ensure_ascii=False))
        return 3
    write_key_fingerprints(keys)

    admin_pw = os.environ.get("ADMIN_INITIAL_PASSWORD") or ""
    twin_pw = os.environ.get("TWIN_INITIAL_PASSWORD") or ""
    if not admin_pw or not twin_pw:
        print("ADMIN_INITIAL_PASSWORD and TWIN_INITIAL_PASSWORD are required")
        return 2

    seed_env = dict(os.environ)
    seed_env.update({"ADMIN_INITIAL_PASSWORD": admin_pw, "TWIN_INITIAL_PASSWORD": twin_pw,
                     "PYTHONIOENCODING": "utf-8"})
    seed = subprocess.run([sys.executable, str(ROOT / "scripts" / "seed.py")],
                          env=seed_env, cwd=str(ROOT), capture_output=True, text=True)
    if seed.returncode != 0:
        print(seed.stdout)
        print(seed.stderr)
        return seed.returncode
    print(seed.stdout.strip())

    procs = {}
    specs = [
        ("admin", ROOT / "admin" / "app.py", keys["ADMIN_JWT_SECRET"]),
        ("twin", ROOT / "twin" / "app.py", keys["TWIN_JWT_SECRET"]),
    ]
    for name, script, _ in specs:
        env = minimal_env(keys, name, admin_pw if name == "admin" else twin_pw)
        if name == "twin":
            env["ADMIN_VERIFY_URL"] = "http://127.0.0.1:5101/internal/verify-account"
        log_path = ROOT / "data" / f"{name}.log"
        log = open(log_path, "w", encoding="utf-8")
        procs[name] = subprocess.Popen([sys.executable, str(script)], env=env,
                                       cwd=str(ROOT), stdout=log, stderr=subprocess.STDOUT)

    gateway_env = {
        "PATH": os.environ.get("PATH", ""),
        "SYSTEMROOT": os.environ.get("SYSTEMROOT", ""),
        "APPDATA": os.environ.get("APPDATA", ""),
        "LOCALAPPDATA": os.environ.get("LOCALAPPDATA", ""),
        "USERPROFILE": os.environ.get("USERPROFILE", ""),
        "PYTHONIOENCODING": "utf-8",
        "GATEWAY_PORT": "5100",
    }
    log = open(ROOT / "data" / "gateway.log", "w", encoding="utf-8")
    procs["gateway"] = subprocess.Popen([sys.executable, str(ROOT / "gateway" / "app.py")],
                                        env=gateway_env, cwd=str(ROOT),
                                        stdout=log, stderr=subprocess.STDOUT)

    for name, url in (
        ("admin", "http://127.0.0.1:5101/api/health"),
        ("twin", "http://127.0.0.1:5102/api/health"),
        ("gateway", "http://127.0.0.1:5100/health"),
    ):
        if not wait_health(url):
            print(f"FAILED: {name} did not become healthy")
            return 4

    pids = {name: proc.pid for name, proc in procs.items()}
    (ROOT / "data" / "pids.json").write_text(json.dumps(pids, indent=2), encoding="utf-8")
    print(json.dumps({"ok": True, "pids": pids,
                      "urls": {"gateway": "http://127.0.0.1:5100/",
                               "admin": "http://127.0.0.1:5100/admin/",
                               "twin": "http://127.0.0.1:5100/twin/"}}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
