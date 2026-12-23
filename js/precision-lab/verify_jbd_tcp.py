# -*- coding: utf-8 -*-
"""端到端：向运行中的后端 TCP 8888 发 jbd=1 报文，确认不再触发紧急呼叫告警。"""
import json, socket, time, urllib.request

BASE = "http://127.0.0.1:5000"


def get_json(path, token=None):
    req = urllib.request.Request(BASE + path)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.loads(r.read().decode("utf-8"))


def login():
    body = json.dumps({"username": "twin", "password": "12345", "system": "twin"}).encode()
    req = urllib.request.Request(
        BASE + "/api/auth/login", data=body,
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.loads(r.read().decode("utf-8"))


def alert_types(alerts):
    return [a.get("type") for a in alerts]


tok = login().get("token")
before = get_json("/api/alerts", tok)

s = socket.create_connection(("127.0.0.1", 8888), timeout=5)
s.settimeout(3)
payload = {"t": 4, "msgid": 888888,
           "datas": {"wd": 24.6, "sd": 55, "jbd": 1, "fx": 0}}
s.sendall((json.dumps(payload) + "\n").encode("utf-8"))
time.sleep(1.5)
s.close()

after = get_json("/api/alerts", tok)
new = after[len(before):]
print("新增告警:", alert_types(new))
ok = len(new) == 0
print("RESULT:", "PASS (jbd=1 未产生任何告警)" if ok else "FAIL")
