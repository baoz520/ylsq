"""Stop the dual-system processes recorded by launch.py."""
from __future__ import annotations

import json
import os
import signal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PID_FILE = ROOT / "data" / "pids.json"


def main() -> int:
    if not PID_FILE.exists():
        print(json.dumps({"ok": True, "stopped": []}))
        return 0
    pids = json.loads(PID_FILE.read_text(encoding="utf-8"))
    stopped = []
    for name, pid in pids.items():
        try:
            os.kill(int(pid), signal.SIGTERM)
            stopped.append({"name": name, "pid": pid})
        except Exception as exc:
            stopped.append({"name": name, "pid": pid, "error": str(exc)})
    PID_FILE.unlink(missing_ok=True)
    print(json.dumps({"ok": True, "stopped": stopped}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
