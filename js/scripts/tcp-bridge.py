"""TCP→Flask 告警桥接器 — 监听 TCP 8888，SOS/工单事件转 POST 到 Flask"""
import socket, json, time, threading, urllib.request

FLASK = "http://127.0.0.1:5000"
TCP_PORT = 8888

def post_alert(atype, level, source):
    try:
        data = json.dumps({"roomId": "A-101", "type": atype, "level": level, "source": source}).encode()
        req = urllib.request.Request(f"{FLASK}/api/alerts", data=data, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=3) as r:
            return json.loads(r.read())
    except Exception as e:
        print(f"  [HTTP错误] {e}")
        return None

def handle(conn, addr):
    tag = f"{addr[0]}:{addr[1]}"
    try:
        conn.settimeout(3)
        chunks = []
        time.sleep(0.3)
        while True:
            try:
                d = conn.recv(4096)
                if not d: break
                chunks.append(d)
            except socket.timeout:
                if chunks: break
                return
        if not chunks: return
        raw = b"".join(chunks).decode("utf-8", errors="replace")
        print(f"[{tag}] RAW: {raw[:200]}")

        # JSON 解析
        buf = raw; depth = 0; start = -1
        for i, ch in enumerate(buf):
            if ch == "{":
                if depth == 0: start = i
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0 and start >= 0:
                    try: msg = json.loads(buf[start:i+1])
                    except: start = -1; continue
                    # 格式A: 应用事件
                    if isinstance(msg.get("data"), dict):
                        d = msg["data"]
                        detail = d.get("detail", "")
                        if "SOS" in detail or "倒计时" in detail:
                            print(f"  🚨 SOS检测 → 创建告警")
                            r = post_alert("紧急呼叫", "紧急", f"移动端SOS ({tag})")
                            if r: print(f"  ✅ 告警: {r.get('id')}")
                        elif "工单" in detail:
                            print(f"  📋 工单检测 → 创建告警")
                            r = post_alert("跌倒告警", "重要", f"社区工单 ({tag})")
                            if r: print(f"  ✅ 告警: {r.get('id')}")
                        return
                    # 格式B: 火焰传感器
                    if any(k.startswith("device") for k in msg):
                        print(f"  🔥 火焰数据: {list(msg.keys())[:3]}...")
                        return
                    start = -1
    except Exception as e:
        print(f"[{tag}] 错误: {e}")
    finally:
        try: conn.close()
        except: pass

server = socket.socket()
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind(("0.0.0.0", TCP_PORT))
server.listen(10)
server.settimeout(1)

print(f"TCP→Flask 桥接器")
print(f"TCP 监听: 0.0.0.0:{TCP_PORT}")
print(f"转发到: {FLASK}/api/alerts")
print(f"Ctrl+C 退出\n")

try:
    while True:
        try:
            conn, addr = server.accept()
            threading.Thread(target=handle, args=(conn, addr), daemon=True).start()
        except socket.timeout: continue
except KeyboardInterrupt:
    print("\n已停止")
    server.close()