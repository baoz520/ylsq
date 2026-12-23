"""V3.4 接收告警统一归类验收：
向 TCP 8888 发送 7 种格式的告警报文（旧格式 SOS/跌倒、带 roomId 的 alert、App 告警、通用传感器、火焰探测器），
验证全部归到 A-304 房间，验证后删除测试告警，不污染演示数据。
用法：python scripts/test-ingest-alert-room.py
"""
import json
import socket
import sqlite3
import sys
import time
import urllib.request

BASE = "http://127.0.0.1:5000"
DB = __file__.replace("\\scripts\\test-ingest-alert-room.py", "\\backend\\data\\ylsq.db").replace("/scripts/test-ingest-alert-room.py", "/backend/data/ylsq.db")
TARGET_ROOM = "A-304"


def http(method, path, body=None, token=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def send_tcp(payload, wait=0.6):
    raw = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
    with socket.create_connection(("127.0.0.1", 8888), timeout=5) as s:
        s.sendall(raw)
        time.sleep(wait)
        try:
            s.settimeout(0.4)
            s.recv(4096)
        except OSError:
            pass


def main():
    login = http("POST", "/api/auth/login", {"system": "twin", "username": "twin", "password": "12345"})
    token = login.get("token") or (login.get("data") or {}).get("token")
    assert token, f"登录失败: {login}"

    before = http("GET", "/api/alerts", token=token)
    before_ids = {a["id"] for a in before}

    cases = [
        ("旧格式 SOS", {"data": {"detail": "人员#7 SOS 倒计时结束", "title": "紧急呼叫"}}),
        ("旧格式 跌倒", {"data": {"detail": "卫生间检测到老人跌倒", "title": "跌倒告警"}}),
        ("alert 带 roomId=B-102", {"type": "alert", "roomId": "B-102", "alertType": "跌倒告警", "level": "紧急", "source": "测试设备A", "ack": True}),
        ("App 告警", {"v": 1, "type": "alert", "device": "app-cddc41e8", "app": "com.ankang.guardian", "data": {"title": "紧急求助", "detail": "老人按下一键求助按钮", "kind": "sos"}}),
        ("alert 带 roomId=A-101", {"type": "alert", "roomId": "A-101", "alertType": "设备离线", "level": "一般", "source": "测试设备B"}),
        ("通用传感器 yw 报警", {"t": 4, "msgid": 987654, "datas": {"wd": 24.6, "sd": 52, "hy": 0, "yw": 1, "jbd": 0}}),
        ("火焰探测器 node0103=1", {"device01": {"node0101": 25.1, "node0102": 0.2, "node0103": 1, "node0104": 80}}),
    ]

    for name, payload in cases:
        send_tcp(payload)
        print(f"[发送] {name}")

    time.sleep(1.0)
    after = http("GET", "/api/alerts", token=token)
    new_alerts = [a for a in after if a["id"] not in before_ids]

    con = sqlite3.connect(DB)
    cur = con.cursor()
    rows = []
    for a in new_alerts:
        ev = cur.execute("SELECT space_id, resident_id, event_type, source, detail FROM events WHERE event_id=?", (a["id"],)).fetchone()
        rows.append((a["id"], a["roomId"], a["roomNumber"], a["type"], a["level"], a["source"], ev))

    print(f"\n新增告警 {len(new_alerts)} 条（期望 7 条）：")
    ok = len(new_alerts) == len(cases)
    for r in rows:
        good = r[1] == TARGET_ROOM and r[2] == TARGET_ROOM and r[6] and r[6][0] == TARGET_ROOM and r[6][1] == "A-304-R0"
        ok = ok and good
        print(("  ✅" if good else "  ❌"), f"{r[0]} room={r[1]} number={r[2]} type={r[3]} level={r[4]} source={r[5]} db_event={r[6][:4] if r[6] else None}")

    # 清理测试告警（内存 + events + 时间线）
    for a in new_alerts:
        http("DELETE", f"/api/alerts/{a['id']}", token=token)
    left_mem = [a for a in http("GET", "/api/alerts", token=token) if a["id"] in {x["id"] for x in new_alerts}]
    left_db = cur.execute(f"SELECT count(*) FROM events WHERE event_id IN ({','.join('?' * len(new_alerts))})", [x["id"] for x in new_alerts]).fetchone()[0] if new_alerts else 0
    con.close()
    print(f"\n清理测试告警：内存残留 {len(left_mem)}，数据库残留 {left_db}")
    ok = ok and not left_mem and left_db == 0
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
