"""火焰多源监听 — 主动连网关(Client) + 开端口收电脑(Server)"""
# 列出所有本机 IP，不再依赖可能不准的 gethostbyname
import socket, json, sys, time, threading, urllib.request

def get_my_ips():
    ips = set()
    try:
        # 通过连接外部地址获取主网卡 IP
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.1)
        s.connect(("192.168.1.1", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except: pass
    try:
        ips.add(socket.gethostbyname(socket.gethostname()))
    except: pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None):
            ip = info[4][0]
            if not ip.startswith("127.") and ":" not in ip:
                ips.add(ip)
    except: pass
    return list(ips) if ips else ["?.?.?.?"]

MY_IPS = get_my_ips()
MY_IP = MY_IPS[0]

GW_HOST, GW_PORT = "192.168.1.3", 8888
MY_PORT = 8888
last, buf_lock = {}, threading.Lock()
printed_initial = False

if len(sys.argv) >= 2: GW_HOST = sys.argv[1]
if len(sys.argv) >= 3: GW_PORT = int(sys.argv[2])
if len(sys.argv) >= 4: MY_PORT = int(sys.argv[3])

try: MY_IP = socket.gethostbyname(socket.gethostname())
except: MY_IP = "?.?.?.?"

print(f"火焰多源监听")
print(f"  → 网关 {GW_HOST}:{GW_PORT} (主动连)")
print(f"  ← 电脑监听 0.0.0.0:{MY_PORT} (等电脑连 {MY_IP}:{MY_PORT})")
print("Ctrl+C 退出\n")

# ---- 数据解析 ----
API_BASE = "http://127.0.0.1:5000"

def post_alert(room_id, alert_type, level, source):
    """向 Flask 后端创建告警"""
    try:
        req = urllib.request.Request(
            f"{API_BASE}/api/alerts",
            data=json.dumps({"roomId": room_id, "type": alert_type, "level": level, "source": source}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST"
        )
        with urllib.request.urlopen(req, timeout=3) as resp:
            result = json.loads(resp.read())
            return result
    except Exception as e:
        print(f"\n  [HTTP错误] {e}")
        return None

def process(raw, tag):
    global printed_initial, last
    changed = []
    with buf_lock:
        # ── 格式 A: 设备事件流 ──
        if "data" in raw and "kind" in raw.get("data", {}):
            d = raw["data"]
            kind = d.get("kind", "?")
            detail = d.get("detail", "")
            label = d.get("label", "")
            ts = d.get("ts", 0)
            prev = last.get("event", {})
            for k, v in d.items():
                old = prev.get(k)
                if old != v and old is not None:
                    changed.append(f"  {k}: {old} → {v}")
            last["event"] = dict(d)

            # ── 事件 → 数字孪生告警映射 ──
            if "SOS" in detail or "倒计时" in detail:
                print(f"\n  🚨 SOS事件触发 → detail={detail[:80]}")
                result = post_alert("A-101", "紧急呼叫", "紧急",
                    f"移动端SOS ({time.strftime('%H:%M:%S')})")
                if result:
                    print(f"  ✅ 告警已创建: {result.get('id', '?')}")
                else:
                    print(f"  ❌ 告警创建失败，Flask后端是否在运行？")
            elif "工单" in detail and ("推送" in detail or "分派" in detail):
                print(f"\n  📋 工单触发 → detail={detail[:80]}")
                result = post_alert("A-101", "跌倒告警", "重要",
                    f"社区工单 ({time.strftime('%H:%M:%S')})")
                if result:
                    print(f"  ✅ 告警已创建: {result.get('id', '?')}")
            elif kind == "mode":
                mode = d.get("mode", "?")
                print(f"\n  👤 模式切换: {mode}")

        # ── 格式 B: 火焰传感器 ──
        else:
            for dev, nodes in raw.items():
                if dev == "time": changed.append(f"🕐 {nodes}"); continue
                if not isinstance(nodes, dict): continue
                prev = last.get(dev, {})
                for node, val in nodes.items():
                    old = prev.get(node)
                    if old != val and old is not None:
                        changed.append(f"  {dev}.{node}: {old} → {val} {'↑' if val > old else '↓'}")
                last[dev] = dict(nodes)

        if changed:
            print(f"\n[{time.strftime('%H:%M:%S')}] {tag} 变化:")
            for c in changed: print(c)
        else:
            sys.stdout.write(".")
            sys.stdout.flush()

# ---- 读取 + 拼合 JSON ----
def recv_all(conn, tag):
    try:
        conn.settimeout(0.5)
        chunks = []
        while True:
            try:
                d = conn.recv(4096)
                if not d: break
                chunks.append(d)
            except socket.timeout:
                if chunks: break
        if chunks:
            return b"".join(chunks).decode("utf-8", errors="replace")
    except: pass
    return ""

def parse_json(buf):
    depth = 0; start = -1; results = []
    for i, ch in enumerate(buf):
        if ch == '{':
            if depth == 0: start = i
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0 and start >= 0:
                try: results.append(json.loads(buf[start:i+1]))
                except: pass
                start = -1
    return results, buf[start:] if start >= 0 else ""

# ---- Client: 连网关 ----
def client_loop():
    while True:
        try:
            s = socket.socket(); s.settimeout(0.5)
            s.connect((GW_HOST, GW_PORT))
            time.sleep(0.3)  # 等网关准备好数据
            raw = recv_all(s, "GW")
            s.close()
            if raw:
                buf = raw
                msgs, buf = parse_json(buf)
                for m in msgs: process(m, "网关")
            else:
                sys.stdout.write(".")
                sys.stdout.flush()
        except (ConnectionRefusedError, ConnectionResetError, TimeoutError, OSError):
            sys.stdout.write("\r[等待网关]")
            sys.stdout.flush()
            time.sleep(2)
            continue
        time.sleep(1)

# ---- Server: 收电脑 ----
def server_loop():
    server = socket.socket(); server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("0.0.0.0", MY_PORT)); server.listen(10); server.settimeout(1)
    print(f"[Server] 监听 {MY_IP}:{MY_PORT}")
    def handle(conn, addr):
        tag = f"{addr[0]}:{addr[1]}"
        print(f"\n[连入] {tag}")
        buf = ""
        try:
            while True:
                raw = recv_all(conn, tag)
                if not raw: break
                buf += raw
                msgs, buf = parse_json(buf)
                for m in msgs: process(m, tag)
        except Exception as e: print(f"\n[{tag}] 错误: {e}")
        finally:
            try: conn.close()
            except: pass
            print(f"\n[断线] {tag}")
    try:
        while True:
            try:
                conn, addr = server.accept()
                threading.Thread(target=handle, args=(conn, addr), daemon=True).start()
            except socket.timeout: continue
    except KeyboardInterrupt: server.close()

# ---- 启动 ----
threading.Thread(target=server_loop, daemon=True).start()
threading.Thread(target=client_loop, daemon=True).start()

try:
    while True: time.sleep(1)
except KeyboardInterrupt:
    print("\n已停止")