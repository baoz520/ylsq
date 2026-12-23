# -*- coding: utf-8 -*-
"""后端主动发送（点击数据转发）端到端验证脚本。

用法：后端启动后执行 python scripts/test-outbound.py
覆盖：配置读写与校验、connect(TCP) 发送、类型过滤、UDP 发送、
      ingest（回发给已接入 8888 的 TCP 客户端）、发送日志、配置持久化。
"""
import json
import socket
import sys
import threading
import time
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:5000"
TOKEN = ""
RECEIVED = {"tcp": [], "udp": []}
FAILS = []


def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail else ""))
    if not cond:
        FAILS.append(name)


def api(method, path, body=None, token=True):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    if token and TOKEN:
        req.add_header("Authorization", "Bearer " + TOKEN)
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"raw": raw}


def wait_backend():
    for _ in range(60):
        try:
            with urllib.request.urlopen(BASE + "/api/health", timeout=1) as r:
                if r.status == 200:
                    return True
        except Exception:
            time.sleep(0.5)
    return False


def tcp_server(port, store_key):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", port))
    srv.listen(5)
    srv.settimeout(0.5)

    def loop():
        end = time.time() + 40
        while time.time() < end:
            try:
                conn, _ = srv.accept()
            except socket.timeout:
                continue
            conn.settimeout(1.0)
            buf = b""
            try:
                while True:
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    buf += chunk
            except socket.timeout:
                pass
            finally:
                conn.close()
            for line in buf.decode("utf-8", errors="replace").splitlines():
                line = line.strip()
                if line:
                    try:
                        RECEIVED[store_key].append(json.loads(line))
                    except Exception:
                        RECEIVED[store_key].append({"_raw": line})
    threading.Thread(target=loop, daemon=True).start()
    return srv


def udp_server(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(("127.0.0.1", port))
    s.settimeout(0.5)

    def loop():
        end = time.time() + 40
        while time.time() < end:
            try:
                data, _ = s.recvfrom(65535)
            except socket.timeout:
                continue
            for line in data.decode("utf-8", errors="replace").splitlines():
                if line.strip():
                    RECEIVED["udp"].append(json.loads(line))
    threading.Thread(target=loop, daemon=True).start()
    return s


def send_tcp_raw(obj):
    """向本机 8888 发送一条设备报文（模拟烟雾/火焰传感器或 App 告警上报）。"""
    s = socket.create_connection(("127.0.0.1", 8888), timeout=3)
    s.sendall((json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8"))
    time.sleep(0.2)
    s.close()


def wait_alarm(pred, timeout=3.5):
    end = time.time() + timeout
    while time.time() < end:
        for m in RECEIVED["tcp"]:
            if m.get("type") == "alarm" and pred(m):
                return m
        time.sleep(0.1)
    return None


def main():
    global TOKEN
    if not wait_backend():
        print("FAIL 后端 5000 未就绪")
        return 1
    status, data = api("POST", "/api/auth/login",
                       {"username": "twin", "password": "12345", "system": "twin"}, token=False)
    if status != 200 or not data.get("token"):
        print("FAIL 登录失败", status, data)
        return 1
    TOKEN = data["token"]

    # 0. 未登录不可访问
    st, _ = api("GET", "/api/outbound/config", token=False)
    check("未登录访问 /api/outbound/config 返回 401", st == 401, f"status={st}")

    # 1. 读取配置（记录测试前的原始配置，测试结束后恢复，避免覆盖用户已保存的设置）
    import os
    cfg_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend", "data", "outbound.json")
    cfg_file_existed = os.path.exists(cfg_path)
    st, d = api("GET", "/api/outbound/config")
    check("GET /api/outbound/config 200", st == 200 and "config" in d, f"status={st}")
    original_cfg = dict(d.get("config") or {})
    check("配置含 enabled/mode/host/port/actions/forwardAlarms 字段",
          all(k in original_cfg for k in ("enabled", "mode", "host", "port", "actions", "forwardAlarms")), str(original_cfg))

    tcp_server(19001, "tcp")
    udp_server(19002)

    # 2. 保存配置校验
    st, d = api("POST", "/api/outbound/config", {"enabled": True, "mode": "connect", "protocol": "tcp", "host": "", "port": 19001})
    check("connect 模式缺少 host 返回 400", st == 400 and d.get("error") == "invalid_host", f"status={st} {d}")
    st, d = api("POST", "/api/outbound/config", {"enabled": True, "mode": "connect", "host": "127.0.0.1", "port": 70000})
    check("端口越界被规整/拒绝", st in (200, 400), f"status={st}")

    # 3. TCP connect 模式：保存 + 点击房间
    st, d = api("POST", "/api/outbound/config", {
        "enabled": True, "mode": "connect", "protocol": "tcp",
        "host": "127.0.0.1", "port": 19001, "timeout": 2,
        "actions": ["building", "room", "alert", "call", "other"],
    })
    check("保存 TCP 配置成功", st == 200 and d["config"]["enabled"] and d["config"]["host"] == "127.0.0.1", f"status={st}")

    st, d = api("POST", "/api/click", {"action": "room", "roomId": "A-101", "buildingId": "A", "floor": 1, "label": "A-101"})
    check("点击房间返回 forwarded=true", st == 200 and d.get("forwarded") is True, f"status={st} {d.get('result')}")
    time.sleep(0.6)
    msg = RECEIVED["tcp"][-1] if RECEIVED["tcp"] else {}
    check("TCP 接收端收到点击消息", msg.get("type") == "click" and msg.get("action") == "room", str(msg)[:160])
    check("消息包含房间快照与遥测", isinstance(msg.get("room"), dict) and msg["room"].get("id") == "A-101"
          and "temp" in msg["room"], str(msg.get("room"))[:160])
    check("消息包含楼栋信息", (msg.get("building") or {}).get("id") == "A", str(msg.get("building"))[:120])

    # 4. 点击楼栋 / 告警 / 呼叫 / 图层
    api("POST", "/api/click", {"action": "building", "buildingId": "B", "floor": 0, "label": "自理颐养公寓 B 座"})
    api("POST", "/api/click", {"action": "call", "roomId": "A-101", "label": "A-101 发起呼叫"})
    api("POST", "/api/click", {"action": "layer", "layer": "heat", "label": "切换图层 · heat"})
    time.sleep(0.6)
    kinds = [(m.get("action"), m.get("category")) for m in RECEIVED["tcp"]]
    check("楼栋/呼叫/图层三类点击均已转发", ("building", "building") in kinds and ("call", "call") in kinds and ("layer", "other") in kinds, str(kinds))

    # 4.1 收到的告警（烟雾 / 火焰 / 其他告警）一并转发
    created_alert_ids = []
    send_tcp_raw({"t": 4, "msgid": "out-test-fire", "datas": {"wd": 25.5, "sd": 60, "hy": 1, "yw": 0, "jbd": 1, "fx": 0}})
    m_fire = wait_alarm(lambda m: m.get("alarmType") == "火焰告警" and (m.get("sensor") or {}).get("type") == "generic")
    check("通用传感器 hy=1 火焰告警已转发", m_fire is not None, str(m_fire)[:180])
    if m_fire:
        created_alert_ids.append(m_fire.get("alertId"))
        check("火焰告警消息字段完整(type=alarm/level/alert/room)",
              m_fire.get("category") == "alarm" and m_fire.get("level") == "紧急"
              and (m_fire.get("alert") or {}).get("type") == "火焰告警"
              and (m_fire.get("room") or {}).get("id") == "A-304", str({k: m_fire.get(k) for k in ("type", "action", "category", "alarmType", "level", "roomId", "alertId")}))
        check("火焰告警带传感器原始位 hy/jbd 与读数",
              (m_fire.get("sensor") or {}).get("datas", {}).get("hy") == 1
              and (m_fire.get("sensor") or {}).get("datas", {}).get("jbd") == 1
              and (m_fire.get("sensor") or {}).get("datas", {}).get("wd") == 25.5, str(m_fire.get("sensor"))[:160])

    send_tcp_raw({"t": 4, "msgid": "out-test-smoke", "datas": {"wd": 26.1, "sd": 58, "hy": 0, "yw": 1, "jbd": 0}})
    m_smoke = wait_alarm(lambda m: m.get("alarmType") == "烟雾告警" and (m.get("sensor") or {}).get("type") == "generic")
    check("通用传感器 yw=1 烟雾告警已转发", m_smoke is not None and (m_smoke.get("sensor") or {}).get("datas", {}).get("yw") == 1, str(m_smoke)[:180])
    if m_smoke:
        created_alert_ids.append(m_smoke.get("alertId"))

    send_tcp_raw({"device01": {"node0101": 31.2, "node0102": 0.8, "node0103": 1, "node0104": 88}, "time": "2026-12-19 15:00:00"})
    m_flame = wait_alarm(lambda m: (m.get("sensor") or {}).get("type") == "flame")
    check("火焰探测器 node0103=1 火警已转发", m_flame is not None and m_flame.get("alarmType") == "火焰告警"
          and (m_flame.get("sensor") or {}).get("device") == "device01"
          and (m_flame.get("sensor") or {}).get("node0103") == 1, str(m_flame)[:180])
    if m_flame:
        created_alert_ids.append(m_flame.get("alertId"))

    send_tcp_raw({"type": "alert", "alertType": "跌倒告警", "level": "紧急", "roomId": "A-101", "source": "测试手环"})
    m_fall = wait_alarm(lambda m: m.get("alarmType") == "跌倒告警")
    check("App 告警(type=alert) 也已转发", m_fall is not None and (m_fall.get("alert") or {}).get("roomId") == "A-304", str(m_fall)[:180])
    if m_fall:
        created_alert_ids.append(m_fall.get("alertId"))

    # 4.2 关闭「接收到的告警一并转发」后：告警不转发，点击仍转发
    api("POST", "/api/outbound/config", {
        "enabled": True, "mode": "connect", "protocol": "tcp",
        "host": "127.0.0.1", "port": 19001, "actions": ["building", "room", "alert", "call", "other"],
        "forwardAlarms": False,
    })
    alarm_count_before = sum(1 for m in RECEIVED["tcp"] if m.get("type") == "alarm")
    click_count_before = sum(1 for m in RECEIVED["tcp"] if m.get("type") == "click")
    send_tcp_raw({"type": "alert", "alertType": "紧急求助", "level": "紧急", "roomId": "A-101", "source": "关闭开关测试"})
    time.sleep(1.2)
    # 该告警未被转发，但已在后端生成，记录编号供最后清理
    st_al, alerts_now = api("GET", "/api/alerts")
    for a in (alerts_now if isinstance(alerts_now, list) else []):
        if a.get("type") == "紧急求助" and a.get("source") == "关闭开关测试":
            created_alert_ids.append(a.get("id"))
    alarm_count_after = sum(1 for m in RECEIVED["tcp"] if m.get("type") == "alarm")
    check("forwardAlarms=false 时告警不再转发", alarm_count_after == alarm_count_before, f"{alarm_count_before}->{alarm_count_after}")
    api("POST", "/api/click", {"action": "room", "roomId": "A-101"})
    time.sleep(0.6)
    click_count_after = sum(1 for m in RECEIVED["tcp"] if m.get("type") == "click")
    check("forwardAlarms=false 时点击仍正常转发", click_count_after > click_count_before, f"{click_count_before}->{click_count_after}")
    # 恢复开启告警转发，供后续用例
    api("POST", "/api/outbound/config", {
        "enabled": True, "mode": "connect", "protocol": "tcp",
        "host": "127.0.0.1", "port": 19001, "actions": ["building", "room", "alert", "call", "other"],
        "forwardAlarms": True,
    })

    # 5. 类型过滤
    api("POST", "/api/outbound/config", {
        "enabled": True, "mode": "connect", "protocol": "tcp",
        "host": "127.0.0.1", "port": 19001, "actions": ["room"],
    })
    before = len(RECEIVED["tcp"])
    st, d = api("POST", "/api/click", {"action": "building", "buildingId": "C", "floor": 0})
    check("未勾选的楼栋点击被过滤", d.get("forwarded") is False and (d.get("result") or {}).get("reason") == "filtered", str(d.get("result")))
    time.sleep(0.3)
    check("过滤后接收端无新增", len(RECEIVED["tcp"]) == before, f"{before}->{len(RECEIVED['tcp'])}")

    # 6. 关闭开关后不发送
    api("POST", "/api/outbound/config", {"enabled": False, "mode": "connect", "host": "127.0.0.1", "port": 19001})
    st, d = api("POST", "/api/click", {"action": "room", "roomId": "A-102"})
    check("未启用时点击返回 skipped=disabled", d.get("forwarded") is False and (d.get("result") or {}).get("reason") == "disabled", str(d.get("result")))

    # 7. 测试发送（connect TCP）
    st, d = api("POST", "/api/outbound/test", {"mode": "connect", "protocol": "tcp", "host": "127.0.0.1", "port": 19001, "timeout": 2})
    check("测试发送 TCP 成功", st == 200 and d.get("sent") is True and d.get("latencyMs") is not None, str(d))
    time.sleep(0.5)
    check("接收端收到 test 消息", any(m.get("type") == "test" for m in RECEIVED["tcp"]), str(RECEIVED["tcp"][-1:]))

    # 8. 测试发送失败场景（未监听端口）
    st, d = api("POST", "/api/outbound/test", {"mode": "connect", "protocol": "tcp", "host": "127.0.0.1", "port": 19999, "timeout": 0.5})
    check("连接不可达端口返回失败与错误信息", d.get("sent") is False and bool(d.get("error")), str(d))

    # 9. UDP 模式
    st, d = api("POST", "/api/outbound/test", {"mode": "connect", "protocol": "udp", "host": "127.0.0.1", "port": 19002, "timeout": 1})
    check("测试发送 UDP 成功", st == 200 and d.get("sent") is True, str(d))
    time.sleep(0.5)
    check("UDP 接收端收到 test 消息", any(m.get("type") == "test" for m in RECEIVED["udp"]), str(RECEIVED["udp"][-1:]))

    # 10. ingest 模式：TCP 客户端接入 8888，后端回发点击数据
    cli = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    cli.settimeout(3)
    cli.connect(("127.0.0.1", 8888))
    time.sleep(0.5)
    st, d = api("GET", "/api/outbound/config")
    peers = [c["peer"] for c in d["ingest"]["clients"]]
    check("ingest 客户端列表包含新接入设备", len(peers) >= 1, str(peers))
    peer = peers[-1]
    st, d = api("POST", "/api/outbound/config", {
        "enabled": True, "mode": "ingest", "targetPeer": peer,
        "actions": ["building", "room", "alert", "call", "other"],
    })
    check("保存 ingest 配置成功", st == 200 and d["config"]["mode"] == "ingest" and d["config"]["targetPeer"] == peer, str(d.get("config")))
    st, d = api("POST", "/api/click", {"action": "room", "roomId": "A-103", "label": "A-103"})
    check("ingest 模式点击房间转发成功", d.get("forwarded") is True, str(d.get("result")))
    buf = b""
    try:
        while True:
            chunk = cli.recv(4096)
            if not chunk:
                break
            buf += chunk
            if b"\n" in buf:
                break
    except socket.timeout:
        pass
    lines = [ln for ln in buf.decode("utf-8", errors="replace").splitlines() if ln.strip()]
    got = None
    for ln in lines:
        try:
            obj = json.loads(ln)
            if obj.get("type") == "click" and obj.get("roomId") == "A-103":
                got = obj
        except Exception:
            pass
    check("已接入 8888 的客户端收到点击数据", got is not None and got["room"]["id"] == "A-103", str(lines)[:200])
    cli.close()
    time.sleep(0.5)
    st, d = api("POST", "/api/click", {"action": "room", "roomId": "A-104"})
    check("设备断开后 ingest 发送返回失败", d.get("forwarded") is False and bool((d.get("result") or {}).get("error")), str(d.get("result")))

    # 11. 发送日志
    st, d = api("GET", "/api/outbound/logs")
    logs = d.get("logs") or []
    check("发送日志包含成功与失败记录", st == 200 and any(x.get("ok") for x in logs) and any(not x.get("ok") for x in logs), f"count={len(logs)}")
    check("日志含 test/click 类型", any(x.get("action") == "test" for x in logs) and any(x.get("action") == "room" for x in logs), str([x.get("action") for x in logs[:6]]))

    # 12. 配置持久化：直接读文件
    try:
        with open(cfg_path, "r", encoding="utf-8") as f:
            saved = json.load(f)
        check("配置已写入 backend/data/outbound.json", saved.get("mode") == "ingest" and saved.get("targetPeer") == peer, str(saved)[:160])
    except Exception as e:
        check("配置已写入 backend/data/outbound.json", False, str(e))

    # 13. 关闭状态下允许保存空目标配置，并清理测试配置
    st, d = api("POST", "/api/outbound/config", {"enabled": False, "mode": "connect", "host": "", "port": 9000})
    check("关闭状态可保存空目标配置", st == 200 and d["config"]["enabled"] is False, f"status={st}")
    # 恢复测试前的配置（保留用户原有设置），测试前没有配置文件则删除
    if original_cfg:
        st, d = api("POST", "/api/outbound/config", original_cfg)
        restored = d.get("config") or {}
        check("测试后恢复原发送配置", st == 200 and restored.get("host") == original_cfg.get("host")
              and restored.get("port") == original_cfg.get("port")
              and restored.get("enabled") == original_cfg.get("enabled"), str(restored)[:160])
    if not cfg_file_existed:
        try:
            os.remove(cfg_path)
        except OSError:
            pass

    # 14. 清理本次测试产生的告警（内存 + events 表）
    removed = 0
    for aid in created_alert_ids:
        if not aid:
            continue
        st, _ = api("DELETE", f"/api/alerts/{aid}")
        if st == 200:
            removed += 1
    check("测试告警已清理", removed == len([a for a in created_alert_ids if a]), f"{removed}/{len(created_alert_ids)}")

    print("\nRESULT:", "PASS" if not FAILS else f"FAIL ({len(FAILS)}): {FAILS}")
    return 0 if not FAILS else 1


if __name__ == "__main__":
    sys.exit(main())
