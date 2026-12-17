"""Public gateway exposing /admin and /twin from two isolated processes."""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

from flask import Flask, Response, redirect, request, send_from_directory

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from common.config import load_gateway_config  # noqa: E402

CFG = load_gateway_config()
APP_ROOT = Path(__file__).resolve().parent

app = Flask(__name__, static_folder=None)

HOP_BY_HOP = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade", "content-length", "host",
}


def proxy(system: str, suffix: str):
    target_base = CFG[f"{system}_internal_base"].rstrip("/")
    target = target_base + suffix
    body = request.get_data()
    headers = {k: v for k, v in request.headers if k.lower() not in HOP_BY_HOP}
    headers["X-Forwarded-For"] = request.headers.get("X-Forwarded-For", request.remote_addr or "")
    headers["X-Forwarded-Prefix"] = f"/{system}"
    req = urllib.request.Request(target, data=body if body else None,
                                 headers=headers, method=request.method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = resp.read()
            status = resp.status
            response_headers = [(k, v) for k, v in resp.headers.items()
                                if k.lower() not in HOP_BY_HOP]
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        status = exc.code
        response_headers = [(k, v) for k, v in exc.headers.items()
                            if k.lower() not in HOP_BY_HOP]
    except Exception as exc:
        return Response(json.dumps({"error": "upstream unavailable", "detail": str(exc)}),
                        status=502, mimetype="application/json")
    return Response(payload, status=status, headers=response_headers)


@app.get("/")
def root():
    html = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>双系统入口</title><style>body{font-family:system-ui;background:#0f172a;color:#e2e8f0;
padding:48px}a{display:block;margin:18px 0;padding:18px 24px;border:1px solid #334155;
border-radius:14px;color:#93c5fd;text-decoration:none;font-size:18px}</style></head>
<body><h1>馨福颐养 · 双系统入口</h1>
<a href="/admin/">数据独立化后台 · 数据源 A · dami</a>
<a href="/twin/">数字孪生 · 数据源 B · baoz</a></body></html>"""
    return Response(html, mimetype="text/html; charset=utf-8")


@app.route("/admin", defaults={"suffix": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
@app.route("/admin/", defaults={"suffix": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
@app.route("/admin/<path:suffix>", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
def admin_proxy(suffix: str):
    return proxy("admin", "/" + suffix)


@app.route("/twin", defaults={"suffix": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
@app.route("/twin/", defaults={"suffix": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
@app.route("/twin/<path:suffix>", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
def twin_proxy(suffix: str):
    return proxy("twin", "/" + suffix)


@app.get("/health")
def health():
    return {"status": "ok", "port": CFG["port"],
            "routes": ["/admin", "/twin"]}


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.getenv("GATEWAY_PORT", str(CFG["port"]))), threaded=True)
