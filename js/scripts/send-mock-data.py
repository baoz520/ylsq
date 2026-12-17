"""
馨福颐养社区 · 数字孪生 — 模拟数据发送小程序

用途：向 Python 后端 API 定时发送模拟的传感器遥测数据、告警和呼叫，
用于测试前端页面的数据联动效果。

用法：
    cd D:\ylsq\js\backend
    python ../scripts/send-mock-data.py [选项]

选项：
    --interval 秒       发送间隔秒数（默认 5）
    --rooms 房间号       指定房间（如 A-101，可重复，默认全部房间轮询）
    --alerts            按顺序轮询发送各类型告警（跌倒/离床/心率/燃气/紧急呼叫）
    --alert-type 类型   指定发送的告警类型（可选：跌倒告警 / 夜间离床未归 / 心率异常 / 燃气浓度偏高 / 紧急呼叫）
    --calls             同时随机发送呼叫
    --once              只发送一轮后退出
    --api-base URL      后端地址（默认 http://127.0.0.1:5000）

示例：
    python send-mock-data.py --interval 3 --alerts --calls
    python send-mock-data.py --rooms A-101 A-102 --interval 2
    python send-mock-data.py --once
    python send-mock-data.py --alerts --alert-type "紧急呼叫" --once
"""

import argparse
import json
import random
import sys
import time
import urllib.error
import urllib.request

API_BASE = "http://127.0.0.1:5000"

# 模拟房间列表（与前端一致）
ROOMS = [
    "A-101", "A-102", "A-103", "A-104", "A-105",
    "B-101", "B-102", "B-201", "B-304",
    "C-101", "C-201", "C-301",
    "D-101", "D-102", "D-201",
    "E-101", "E-102",
    "F-101", "F-201", "F-301",
]

ALERT_TYPES = [
    ("跌倒告警", "紧急", "卫生间毫米波雷达"),
    ("夜间离床未归", "重要", "床垫传感器"),
    ("心率异常", "重要", "智能手环"),
    ("燃气浓度偏高", "重要", "后厨燃气报警"),
    ("紧急呼叫", "紧急", "床头呼叫器"),
]

# 告警类型轮询索引（确保每种类型都会被发送到）
_alert_idx = 0


def http_post(path, payload=None):
    url = API_BASE + path
    data = json.dumps(payload or {}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        print(f"  [HTTP {e.code}] {path} -> {body[:120]}")
        return None
    except Exception as e:
        print(f"  [错误] {path} -> {e}")
        return None


def http_get(path):
    url = API_BASE + path
    try:
        with urllib.request.urlopen(url, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as e:
        print(f"  [错误] GET {path} -> {e}")
        return None


def send_telemetry(room_id):
    """发送单个房间的传感器遥测数据"""
    payload = {
        "temp": round(random.uniform(22.0, 28.0), 1),
        "humidity": random.randint(35, 65),
        "co2": random.randint(400, 1200),
        "power": round(random.uniform(0.2, 3.0), 2),
    }
    result = http_post(f"/api/rooms/{room_id}/telemetry", payload)
    if result:
        tel = result.get("telemetry", {})
        print(
            f"  [遥测] {room_id}: 温{tel.get('temp')}°C 湿{tel.get('humidity')}% "
            f"CO2{tel.get('co2')}ppm 电{tel.get('power')}kW"
        )
    return result


def send_alert(alert_type=None):
    """发送一条模拟告警（按顺序轮询 ALERT_TYPES，确保各类型都会发到）"""
    global _alert_idx
    if alert_type is None:
        atype, level, source = ALERT_TYPES[_alert_idx % len(ALERT_TYPES)]
        _alert_idx += 1
    else:
        match = next((t for t in ALERT_TYPES if t[0] == alert_type), None)
        if not match:
            print(f"  [错误] 未知告警类型：{alert_type}，可用类型：{', '.join(t[0] for t in ALERT_TYPES)}")
            return None
        atype, level, source = match
    room_id = random.choice(ROOMS)
    payload = {
        "roomId": room_id,
        "type": atype,
        "level": level,
        "source": source,
    }
    result = http_post("/api/alerts", payload)
    if result:
        print(
            f"  [告警] {result.get('roomId')} · {result.get('type')} · {result.get('level')} · {result.get('source')} (ID: {result.get('id')})"
        )
    return result


def send_call(room_id):
    """发送模拟呼叫"""
    result = http_post("/api/call", {"roomId": room_id})
    if result:
        print(f"  [呼叫] {room_id} · {result.get('time')} · {result.get('status')}")
    return result


def main():
    global API_BASE
    parser = argparse.ArgumentParser(description="馨福颐养社区 · 模拟数据发送小程序")
    parser.add_argument("--interval", type=float, default=5, help="发送间隔秒数（默认 5）")
    parser.add_argument("--rooms", nargs="*", default=None, help="指定房间号，如 A-101 B-201")
    parser.add_argument("--alerts", action="store_true", help="按顺序轮询发送各类型告警")
    parser.add_argument("--alert-type", choices=[t[0] for t in ALERT_TYPES], help="指定发送的告警类型")
    parser.add_argument("--calls", action="store_true", help="同时随机发送呼叫")
    parser.add_argument("--once", action="store_true", help="只发送一轮后退出")
    parser.add_argument("--api-base", default=API_BASE, help="后端地址")
    args = parser.parse_args()

    API_BASE = args.api_base

    target_rooms = args.rooms if args.rooms else ROOMS
    all_rooms = http_get("/api/rooms") or []
    existing_ids = {r["id"] for r in all_rooms}
    target_rooms = [r for r in target_rooms if r in existing_ids]
    if not target_rooms:
        print("没有可用的房间，请检查后端是否运行且房间数据正确。")
        sys.exit(1)

    print(f"后端地址：{API_BASE}")
    print(f"目标房间：{', '.join(target_rooms)}")
    print(f"发送间隔：{args.interval} 秒")
    print(f"告警模拟：{'开启' if args.alerts else '关闭'}")
    if args.alert_type:
        print(f"告警类型：{args.alert_type}")
    print(f"呼叫模拟：{'开启' if args.calls else '关闭'}")
    print("按 Ctrl+C 停止\n")

    idx = 0
    try:
        while True:
            room_id = target_rooms[idx % len(target_rooms)]
            idx += 1
            print(f"[{time.strftime('%H:%M:%S')}] 发送数据 -> {room_id}")
            send_telemetry(room_id)
            if args.alerts:
                send_alert(args.alert_type)
            if args.calls:
                send_call(room_id)
            print()
            if args.once:
                break
            time.sleep(args.interval)
    except KeyboardInterrupt:
        print("\n已停止。")


if __name__ == "__main__":
    main()
