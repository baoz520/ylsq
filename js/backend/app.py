# -*- coding: utf-8 -*-
"""
馨福颐养社区 · 数字孪生 — Python 后端 (重建版)
REST API + WebSocket + TCP 监听
"""
import os, json, copy, random, re, threading, time, socket as _socket, uuid
from datetime import datetime, timedelta
from pathlib import Path
from flask import Flask, jsonify, request, g
from flask_cors import CORS
from flask_sock import Sock
import auth
from database import (
    upsert_space, get_spaces, get_space,
    upsert_device, get_devices, get_device,
    create_event, update_event, get_events, get_event, delete_event,
    add_event_action, get_event_actions,
    create_task, update_task, get_tasks,
    upsert_resident, get_residents,
    compute_risk_stats, get_risk_stats, get_risk_heatmap,
)
from apscheduler.schedulers.background import BackgroundScheduler

# ── 路径 ──
BACKEND_DIR = Path(__file__).parent
PROJECT_DIR = BACKEND_DIR.parent

# ── 数据 ──
CAMPUS = {
    "name": "馨福颐养社区", "coordinateSystem": "自定义坐标系", "floorHeight": 3.4,
    "corridor": 3.2, "updatedAt": "2026-11",
}

CARE_CATEGORIES = [
    {"id": "self", "label": "可自理", "color": "#10b981"},
    {"id": "dependent", "label": "不可自理", "color": "#ef4444"},
    {"id": "public", "label": "公共服务", "color": "#94a3b8"},
]
CARE_CATEGORY_MAP = {c["id"]: c for c in CARE_CATEGORIES}

SELF_PLAN = [
    {"type": "适老单人间", "beds": 1, "kind": "resident"},
    {"type": "适老双人间", "beds": 2, "kind": "resident"},
    {"type": "适老双人间", "beds": 2, "kind": "resident"},
    {"type": "自理套房", "beds": 1, "kind": "resident"},
]
CARE_PLAN = [
    {"type": "医疗护理病房", "beds": 2, "kind": "resident"},
    {"type": "康复训练室", "beds": 0, "kind": "public"},
    {"type": "医务室", "beds": 0, "kind": "public"},
    {"type": "治疗室", "beds": 0, "kind": "public"},
]
MEMORY_PLAN = [
    {"type": "认知照护单间", "beds": 1, "kind": "resident"},
    {"type": "认知照护单间", "beds": 1, "kind": "resident"},
    {"type": "认知活动室", "beds": 0, "kind": "public"},
]
FULL_CARE_PLAN = [
    {"type": "全护理单间", "beds": 1, "kind": "resident"},
    {"type": "全护理双人间", "beds": 2, "kind": "resident"},
    {"type": "全护理双人间", "beds": 2, "kind": "resident"},
    {"type": "护理站", "beds": 0, "kind": "public"},
]
SERVICE_PLAN = [
    {"type": "餐厅", "beds": 0, "kind": "public"},
    {"type": "多功能厅", "beds": 0, "kind": "public"},
    {"type": "书画室", "beds": 0, "kind": "public"},
    {"type": "接待大厅", "beds": 0, "kind": "public"},
    {"type": "员工办公", "beds": 0, "kind": "public"},
]
ACTIVITY_PLAN = [
    {"type": "健身房", "beds": 0, "kind": "public"},
    {"type": "棋牌室", "beds": 0, "kind": "public"},
    {"type": "手工坊", "beds": 0, "kind": "public"},
    {"type": "阅览室", "beds": 0, "kind": "public"},
]

BUILDINGS = [
    {"id": "A", "name": "自理颐养公寓 A 座", "short": "自理A座", "care_category": "self", "care_category_label": "可自理", "x": -50, "z": -46, "width": 62, "depth": 18, "floors": 6, "perSide": 8, "color": "#c9b99a", "balcony": True, "kind": "resident", "plan": SELF_PLAN},
    {"id": "B", "name": "自理颐养公寓 B 座", "short": "自理B座", "care_category": "self", "care_category_label": "可自理", "x": 50, "z": -46, "width": 62, "depth": 18, "floors": 6, "perSide": 8, "color": "#c0b090", "balcony": True, "kind": "resident", "plan": SELF_PLAN},
    {"id": "C", "name": "医疗护理中心", "short": "护理中心", "care_category": "dependent", "care_category_label": "不可自理", "x": -70, "z": 68, "width": 34, "depth": 18, "floors": 3, "perSide": 5, "color": "#b8a880", "balcony": False, "kind": "resident", "plan": CARE_PLAN},
    {"id": "D", "name": "综合服务中心", "short": "服务中心", "care_category": "public", "care_category_label": "公共服务", "x": 60, "z": -12, "width": 56, "depth": 22, "floors": 2, "perSide": 6, "color": "#d4c4a8", "balcony": False, "kind": "public", "plan": SERVICE_PLAN},
    {"id": "E", "name": "康复活动中心", "short": "活动中心", "care_category": "public", "care_category_label": "公共服务", "x": 44, "z": 23, "width": 30, "depth": 18, "floors": 1, "perSide": 4, "color": "#e0d4b8", "balcony": False, "kind": "public", "plan": ACTIVITY_PLAN},
    {"id": "F", "name": "认知症照护单元", "short": "认知照护", "care_category": "dependent", "care_category_label": "不可自理", "x": -28, "z": 68, "width": 30, "depth": 16, "floors": 3, "perSide": 4, "labelOffsetX": 45, "color": "#d8c8ac", "balcony": False, "kind": "resident", "plan": MEMORY_PLAN},
    {"id": "G", "name": "全护理中心", "short": "全护理中心", "care_category": "dependent", "care_category_label": "不可自理", "x": -70, "z": -10, "width": 30, "depth": 16, "floors": 3, "perSide": 4, "color": "#cbb79a", "balcony": False, "kind": "resident", "plan": FULL_CARE_PLAN},
]

DEVICE_POOL = ["紧急呼叫按钮", "门磁传感器", "智能空调", "新风系统", "温湿度计", "护理床", "跌倒雷达", "智能灯控"]
CARE_TYPES = ["自理", "半自理", "全护理", "认知照护"]
LAST_NAMES = ["张", "王", "李", "赵", "陈", "刘", "黄", "吴", "周", "徐", "孙", "马", "朱", "胡"]
FIRST_NAMES_M = ["建国", "志强", "伟", "国栋", "建军", "文博", "明德", "永刚", "学良", "俊杰", "海峰", "子轩"]
FIRST_NAMES_F = ["秀英", "玉兰", "桂芳", "淑珍", "金凤", "秀兰", "美玲", "丽华", "翠花", "雅琴", "雪梅", "慧敏"]

ROOMS = []
ALERTS = []

# ── 告警编号分配 ──
# 内存告警列表重启后会清空，若编号从固定基数重新递增，会与 SQLite events 表里已有的
# AL-xxxx 主键冲突（UNIQUE constraint failed），导致新告警无法落库。这里从「内存 + 数据库」
# 已有编号的最大值继续递增，保证唯一。
_alert_id_lock = threading.Lock()
_alert_seq_floor = None


def _next_alert_id():
    global _alert_seq_floor
    with _alert_id_lock:
        if _alert_seq_floor is None:
            floor = 2405  # 基线告警 AL-2400~2405 占用的编号
            for a in ALERTS:
                m = re.match(r"^AL-(\d+)$", str(a.get("id", "")))
                if m:
                    floor = max(floor, int(m.group(1)))
            try:
                for ev in get_events(limit=100000):
                    m = re.match(r"^AL-(\d+)$", str(ev.get("event_id", "")))
                    if m:
                        floor = max(floor, int(m.group(1)))
            except Exception as e:
                print(f"[DB] 读取历史告警编号失败，按内存编号继续: {e}")
            _alert_seq_floor = floor
        used = {a.get("id") for a in ALERTS}
        while True:
            _alert_seq_floor += 1
            aid = f"AL-{_alert_seq_floor}"
            if aid not in used:
                return aid

# 真实设备遥测的保鲜期（秒）：超过该时长没有新推送，视为设备已断开，
# 自动退回模拟抖动，避免"真实数据"标记永久冻结导致温度一直不动。
TELEMETRY_FRESH_SECONDS = 90


def _telemetry_is_fresh(room):
    """房间是否在保鲜期内收到过真实设备遥测。"""
    if not room.get("telemetryLive"):
        return False
    ts = room.get("telemetryUpdatedAt")
    if not ts:
        return False
    try:
        # 时间戳格式为 HH:MM:SS（本地时间）
        h, m, s = (int(x) for x in ts.split(":"))
        updated = h * 3600 + m * 60 + s
        now = datetime.now()
        current = now.hour * 3600 + now.minute * 60 + now.second
        delta = current - updated
        # 处理跨午夜：updated 比 current 大很多时视为前一天
        if delta < -12 * 3600:
            delta += 24 * 3600
        return 0 <= delta <= TELEMETRY_FRESH_SECONDS
    except (ValueError, TypeError):
        return False


# ── 数据生成 ──
def _care_for_room(b, room_type):
    """按楼栋分区与房型确定老人护理等级，保证同一楼栋不混住两类老人。"""
    if b.get("care_category") == "self":
        return random.choice(["自理", "半自理"])
    if "认知" in room_type:
        return "认知照护"
    return "全护理"


def _make_resident(room, index, b):
    gender = "女" if (index + room["floor"]) % 2 == 0 else "男"
    fn = random.choice(FIRST_NAMES_F if gender == "女" else FIRST_NAMES_M)
    care = _care_for_room(b, room["type"])
    return {
        "id": f"{room['id']}-R{index}", "name": random.choice(LAST_NAMES) + fn,
        "age": random.randint(68, 94), "gender": gender,
        "care": care,
        "careCategory": "self" if care in ("自理", "半自理") else "dependent",
        "bed": f"{index+1} 号床",
        "moveIn": f"202{random.randint(0,5)}-{random.randint(1,12):02d}",
        "contact": f"138****{random.randint(1000,9999)}",
        "tags": random.sample(["高血压", "糖尿病", "骨质疏松", "冠心病", "关节炎", "失眠", "轻度认知障碍"], min(3, index % 4 + 1)),
    }


def _generate_data():
    global ROOMS, ALERTS
    ROOMS = []
    ALERTS = []
    random.seed(42)
    for b in BUILDINGS:
        plan = b["plan"]
        for f in range(1, b["floors"] + 1):
            usable = b["width"] - 8
            room_w = usable / b["perSide"]
            for side in (-1, 1):
                for i in range(b["perSide"]):
                    room_no = (0 if side < 0 else b["perSide"]) + i + 1
                    rid = f"{b['id']}-{f}{room_no:02d}"
                    spec = plan[i % len(plan)]
                    rtype = spec["type"]
                    beds = spec["beds"]
                    kind = spec["kind"]
                    x = b["x"] - usable / 2 + room_w / 2 + i * room_w
                    z = b["z"] + side * (3.2 / 2 + (b["depth"] - 3.2) / 4)
                    room = {
                        "id": rid, "number": rid, "buildingId": b["id"], "buildingName": b["name"],
                        "careCategory": b["care_category"],
                        "careCategoryLabel": b["care_category_label"],
                        "floor": f, "type": rtype, "area": 25 if beds else 40,
                        "kind": kind, "capacity": beds, "beds": beds,
                        "x": x, "z": z, "width": room_w, "depth": (b["depth"] - 3.2) / 2,
                        "side": side,
                        "residents": [],
                        "devices": random.sample(DEVICE_POOL, min(8, 5 + i % 4)),
                        "telemetry": {
                            "temp": round(random.uniform(22, 28), 1),
                            "humidity": random.randint(35, 65),
                            "co2": random.randint(400, 1200),
                            "power": round(random.uniform(0.2, 3.0), 2),
                        },
                    }
                    if kind == "resident" and beds > 0 and random.random() < 0.85:
                        for j in range(beds):
                            room["residents"].append(_make_resident(room, j, b))
                    ROOMS.append(room)

    # 按 85% 床位入住率精确收敛
    total_beds = sum(r["beds"] for r in ROOMS if r["kind"] == "resident")
    target = round(total_beds * 0.85)
    current = sum(len(r["residents"]) for r in ROOMS)
    while current > target:
        occupied = [r for r in ROOMS if r["residents"]]
        if not occupied:
            break
        random.choice(occupied)["residents"].pop()
        current -= 1
    while current < target:
        free = [r for r in ROOMS if r["kind"] == "resident" and len(r["residents"]) < r["beds"]]
        if not free:
            break
        room = random.choice(free)
        b = next(x for x in BUILDINGS if x["id"] == room["buildingId"])
        room["residents"].append(_make_resident(room, len(room["residents"]), b))
        current += 1

    # 所有住客姓名统一脱敏为 老人1、老人2……（按房间号 + 床位稳定编号，重启后不变）
    _name_seq = 0
    for _room in sorted(ROOMS, key=lambda r: r["id"]):
        for _res in _room["residents"]:
            _name_seq += 1
            _res["name"] = f"老人{_name_seq}"

    # 基线告警
    baseline = [
        ("A-101", "跌倒告警", "紧急", "卫生间毫米波雷达", "待处置", "设备组"),
        ("A-205", "夜间离床未归", "重要", "床垫传感器", "已派单", "护理一组"),
        ("B-102", "心率异常", "重要", "智能手环", "处理中", "医务室"),
        ("C-201", "心率异常", "重要", "智能手环", "处理中", "医务室"),
        ("D-101", "燃气浓度偏高", "重要", "后厨燃气报警", "已闭环", "安保组"),
        ("G-201", "跌倒告警", "紧急", "护理床压力雷达", "待处置", "设备组"),
    ]
    for i, (rid, atype, lvl, src, st, hdlr) in enumerate(baseline):
        ALERTS.append({
            "id": f"AL-{2400+i}", "roomId": rid, "roomNumber": rid,
            "type": atype, "level": lvl, "source": src, "status": st,
            "handler": hdlr, "time": f"{7+i:02d}:{random.randint(10,59):02d}",
        })

def _compute_kpi():
    alerts_snapshot = list(ALERTS)  # 快照，避免推送线程与告警写入并发时迭代异常
    resident_rooms = [r for r in ROOMS if r.get("kind") == "resident"]
    total_residents = sum(len(r.get("residents", [])) for r in resident_rooms)
    total_beds = sum(r.get("beds", r.get("capacity", 0)) for r in resident_rooms)
    open_alerts = sum(1 for a in alerts_snapshot if a.get("status") != "已闭环")
    temps = [r["telemetry"]["temp"] for r in ROOMS if isinstance(r.get("telemetry", {}).get("temp"), (int, float))]
    # 固定护理等级输出顺序（自理 → 半自理 → 全护理 → 认知照护），避免 REST/WS 序列化顺序不一致
    care_load = {"自理": 0, "半自理": 0, "全护理": 0, "认知照护": 0}
    care_category = {c["id"]: {"residents": 0, "beds": 0, "occupancy": 0, "alerts": 0} for c in CARE_CATEGORIES if c["id"] != "public"}
    for r in resident_rooms:
        cat = r.get("careCategory", "self")
        if cat in care_category:
            care_category[cat]["beds"] += r.get("beds", r.get("capacity", 0))
        for res in r.get("residents", []):
            c = res.get("care", "自理")
            care_load[c] = care_load.get(c, 0) + 1
            rcat = res.get("careCategory", "self" if c in ("自理", "半自理") else "dependent")
            if rcat in care_category:
                care_category[rcat]["residents"] += 1
    for a in alerts_snapshot:
        if a.get("status") == "已闭环":
            continue
        room = next((r for r in ROOMS if r["id"] == a.get("roomId")), None)
        if room and room.get("careCategory") in care_category:
            care_category[room["careCategory"]]["alerts"] += 1
    for item in care_category.values():
        item["occupancy"] = round(item["residents"] / item["beds"] * 100) if item["beds"] else 0
    return {
        "residents": total_residents, "beds": total_beds,
        "occupancy": round(total_residents / total_beds * 100) if total_beds else 0,
        "openAlerts": open_alerts, "staffOnDuty": 24, "avgAge": 82,
        "avgTemp": round(sum(temps) / len(temps), 1) if temps else 24.0,
        "careLoad": care_load,
        "careCategory": care_category,
        "careCategories": CARE_CATEGORIES,
    }

def _compute_building_summary():
    result = []
    for b in BUILDINGS:
        b_rooms = [r for r in ROOMS if r["buildingId"] == b["id"]]
        resident_rooms = [r for r in b_rooms if r.get("kind") == "resident"]
        capacity = sum(r.get("capacity", 0) for r in resident_rooms)
        residents = sum(len(r.get("residents", [])) for r in resident_rooms)
        result.append({
            "id": b["id"], "name": b["name"],
            "careCategory": b.get("care_category"),
            "careCategoryLabel": b.get("care_category_label"),
            "floors": b["floors"], "rooms": len(b_rooms),
            "capacity": capacity, "residents": residents,
            "occupancy": round(residents / capacity * 100) if capacity else 0,
        })
    return result

# ── Flask ──
app = Flask(__name__)
app.json.sort_keys = False  # 保持字段/键插入顺序，避免 REST 与 WebSocket 返回的 careLoad 顺序不一致
CORS(app, resources={r"/api/*": {"origins": "*", "expose_headers": ["X-Refresh-Token"]}}, supports_credentials=True)
sock = Sock(app)
# WebSocket 服务端选项：每 25 秒发送一次 ping，及时清理掉线/休眠客户端，并防止空闲连接被中间层掐断
app.config["SOCK_SERVER_OPTIONS"] = {"ping_interval": 25, "max_message_size": 65536}
data_lock = threading.Lock()
_ws_clients = set()
_ws_lock = threading.Lock()

# ── 账号密码登录（数字孪生 / 运营后台）──
auth.ensure_ready()

# 不需要登录即可访问的接口：健康检查与登录入口
_PUBLIC_API = {"/api/health", "/api/auth/login", "/api/auth/status"}


def _client_ip() -> str:
    forwarded = request.headers.get("X-Forwarded-For", "")
    return forwarded.split(",")[0].strip() if forwarded else (request.remote_addr or "")


def _origin_system() -> str | None:
    """请求来自 5174 视为数字孪生，来自 5175 视为运营后台。"""
    return auth.system_from_origin(request.headers.get("Origin"))


@app.before_request
def _require_login():
    """除公开接口外，所有 /api/* 接口都必须携带有效登录令牌。"""
    path = request.path
    if request.method == "OPTIONS" or not path.startswith("/api/"):
        return None
    if path in _PUBLIC_API:
        return None
    token = auth.bearer_token(request.headers.get("Authorization"))
    user = auth.verify_token(token, _origin_system())
    if not user:
        return jsonify({"error": "unauthorized", "message": "请先登录"}), 401
    g.user = user
    return None


@app.after_request
def _slide_session(resp):
    """长时挂机保活：令牌剩余有效期不足一半时随响应下发新令牌（X-Refresh-Token），
    前端自动替换本地令牌，避免长时间运行后令牌过期被踢回登录页。"""
    try:
        user = getattr(g, "user", None)
        path = request.path
        if user and path.startswith("/api/") and path not in _PUBLIC_API:
            exp = int(user.get("exp", 0) or 0)
            if exp and exp - int(time.time()) < auth.TOKEN_TTL // 2:
                fresh = auth.issue_token(
                    user.get("sub", ""), user.get("system", "twin"),
                    user.get("role", "operator"), user.get("name", ""),
                )
                resp.headers["X-Refresh-Token"] = fresh
    except Exception:
        pass
    return resp


@app.post("/api/auth/login")
def auth_login():
    data = request.get_json(silent=True) or {}
    system = str(data.get("system", "")).strip()
    origin_system = _origin_system()
    if origin_system and origin_system != system:
        return jsonify({"error": "wrong_system", "message": "该入口不能登录此系统"}), 403
    status, payload = auth.authenticate(
        str(data.get("username", "")),
        str(data.get("password", "")),
        system,
        _client_ip(),
        request.headers.get("User-Agent", ""),
    )
    return jsonify(payload), status


@app.get("/api/auth/me")
def auth_me():
    return jsonify({"user": g.user})


@app.post("/api/auth/logout")
def auth_logout():
    auth.record_logout(g.user, _client_ip(), request.headers.get("User-Agent", ""))
    return jsonify({"ok": True})


@app.get("/api/auth/status")
def auth_status():
    return jsonify({
        "enabled": True,
        "systems": [{"id": s, "label": auth.SYSTEM_LABELS[s]} for s in auth.SYSTEMS],
    })


@app.route("/api/debug/sos-test")
def debug_sos_test():
    """调试端点：模拟收到 SOS TCP 消息"""
    msg = {"data": {"kind": "alert", "detail": "SOS 倒计时结束，已升级为社区工单", "label": "debug"}}
    _process_tcp_msg(msg, ("127.0.0.1", 0))
    return jsonify({"status": "sent", "alerts_count": len(ALERTS)})

@app.route("/", methods=["POST"])
def root_ingest():
    """兜底路由：接收发到根路径 / 的 JSON 数据，转 TCP 消息处理管线。"""
    body = request.get_json(force=True, silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "expected JSON object"}), 400
    client = {"peer": f"http:{request.remote_addr}", "name": "", "roomId": "", "lastSeen": time.time(), "messages": 0, "errors": 0}
    try:
        _dispatch_tcp_msg(body, client, None)
    except Exception as e:
        _record_error(client, f"HTTP 兜底处理异常: {e}")
        return jsonify({"error": str(e)}), 500
    return jsonify({"ok": True, "messages": client["messages"], "errors": client["errors"]})


@app.route("/api/health")
def health():
    return jsonify({"status": "ok", "time": datetime.now().strftime("%H:%M:%S")})

@app.route("/api/campus")
def get_campus():
    return jsonify(CAMPUS)


def _building_payload(b):
    item = copy.deepcopy(b)
    # 同时输出驼峰字段，前端 3D/空间树直接以 careCategory 消费
    item["careCategory"] = b.get("care_category", "public")
    item["careCategoryLabel"] = b.get("care_category_label", "公共服务")
    item["rooms"] = [r for r in ROOMS if r["buildingId"] == b["id"]]
    item["floorsList"] = list(range(1, b["floors"] + 1))
    return item


@app.route("/api/buildings")
def get_buildings():
    return jsonify([_building_payload(b) for b in BUILDINGS])


@app.route("/api/buildings/<bid>")
def get_building(bid):
    b = next((x for x in BUILDINGS if x["id"] == bid), None)
    if not b:
        return jsonify({"error": "building not found"}), 404
    return jsonify(_building_payload(b))


@app.route("/api/kpi")
def get_kpi():
    return jsonify(_compute_kpi())

@app.route("/api/buildings/summary")
def get_buildings_summary():
    return jsonify(_compute_building_summary())

@app.route("/api/rooms")
def get_rooms():
    building_id = request.args.get("buildingId")
    floor = request.args.get("floor")
    care_category = request.args.get("careCategory")
    # 抖动直接写回内存 ROOMS：/api/kpi 的 avgTemp 与 /api/rooms 读同一份数据，
    # 否则抖动只作用在副本上，KPI 永远读到冻结的初值（曾导致温度一直不动）。
    with data_lock:
        for r in ROOMS:
            tel = r.setdefault("telemetry", {})
            # 真实设备还在保鲜期内 → 保留真实值，不加抖动
            if r.get("telemetryLive"):
                if _telemetry_is_fresh(r):
                    continue
                # 超过保鲜期未再推送，视为设备断开，清除标记恢复模拟
                r["telemetryLive"] = False
            tel["temp"] = round(tel.get("temp", 24) + (random.random() - 0.5) * 2, 1)
            tel["humidity"] = max(30, min(70, tel.get("humidity", 50) + random.randint(-5, 5)))
            tel["co2"] = max(400, min(1500, tel.get("co2", 800) + random.randint(-50, 50)))
            tel["power"] = round(max(0.1, tel.get("power", 1.0) + (random.random() - 0.5) * 0.5), 2)
        result = copy.deepcopy(ROOMS)
    if building_id: result = [r for r in result if r["buildingId"] == building_id]
    if floor: result = [r for r in result if r["floor"] == int(floor)]
    if care_category: result = [r for r in result if r.get("careCategory") == care_category]
    return jsonify(result)

@app.route("/api/rooms/<rid>")
def get_room(rid):
    room = next((r for r in ROOMS if r["id"] == rid), None)
    if not room: return jsonify({"error": "room not found"}), 404
    return jsonify(room)

@app.route("/api/rooms/<rid>/telemetry", methods=["POST"])
def update_telemetry(rid):
    with data_lock:
        room = next((r for r in ROOMS if r["id"] == rid), None)
        if not room: return jsonify({"error": "room not found"}), 404
        body = request.get_json(force=True, silent=True) or {}
        tel = room.setdefault("telemetry", {})
        for k in ("temp", "humidity", "co2", "power"):
            if k in body: tel[k] = body[k]
    return jsonify({"roomId": rid, "telemetry": tel})

@app.route("/api/alerts")
def get_alerts():
    return jsonify(ALERTS)

@app.route("/api/alerts", methods=["POST"])
def create_alert():
    with data_lock:
        body = request.get_json(force=True, silent=True) or {}
        aid = _next_alert_id()
        alert = {
            "id": aid, "roomId": body.get("roomId", "A-101"),
            "roomNumber": body.get("roomId", "A-101"),
            "type": body.get("type", "未知"), "level": body.get("level", "一般"),
            "source": body.get("source", ""), "status": "待处置",
            "time": datetime.now().strftime("%H:%M"), "handler": body.get("handler", "自动"),
        }
        ALERTS.append(alert)
        _persist_alert_event(aid, alert["roomId"], alert["type"], alert["level"], alert["source"] or "手动", ev_source="manual")
    return jsonify(alert)

@app.route("/api/alerts/<aid>/status", methods=["POST"])
def update_alert(aid):
    with data_lock:
        alert = next((a for a in ALERTS if a["id"] == aid), None)
        if not alert: return jsonify({"error": "alert not found"}), 404
        body = request.get_json(force=True, silent=True) or {}
        prev = alert["status"]
        if "status" in body: alert["status"] = body["status"]
        if "handler" in body: alert["handler"] = body["handler"]
        new_status = alert["status"]
        handler = alert.get("handler") or body.get("handler") or "运营后台"
    # 同步事件库状态 + 记录时间线
    if "status" in body:
        status_map = {"待处置": "pending", "已派单": "dispatched", "处理中": "processing", "待复核": "reviewing", "已闭环": "closed"}
        update_event(aid, status=status_map.get(new_status, new_status))
        _record_event_action(aid, handler, "status_change", f"状态：{prev} → {new_status}", result=new_status)
    return jsonify(alert)

@app.route("/api/alerts/<aid>", methods=["DELETE"])
def delete_alert(aid):
    """删除告警：内存列表 + 事件库（含时间线）一并移除。"""
    removed_mem = False
    with data_lock:
        for i, a in enumerate(ALERTS):
            if a["id"] == aid:
                ALERTS.pop(i)
                removed_mem = True
                break
    removed_db = delete_event(aid)
    if not removed_mem and not removed_db:
        return jsonify({"error": "alert not found"}), 404
    print(f"[ALERT] 删除 {aid} (memory={removed_mem}, db={removed_db})", flush=True)
    return jsonify({"id": aid, "deleted": True, "memory": removed_mem, "db": removed_db})

@app.route("/api/call", methods=["POST"])
def call_room():
    body = request.get_json(force=True, silent=True) or {}
    rid = body.get("roomId", "A-101")
    return jsonify({"roomId": rid, "time": datetime.now().strftime("%H:%M:%S"), "status": "已呼"})

# 模块接口
# 四个业务模块的数据结构与前端 data/modules.js 的兜底结构保持一致，
# 否则运营后台会出现「暂无符合条件的数据」或图表空白。
_trend_data = {}


def _hash_text(text):
    h = 0
    for ch in str(text):
        h = (h * 131 + ord(ch)) % 999983
    return h


def _day_label(offset):
    d = datetime.now() - timedelta(days=offset)
    return d.strftime("%m-%d")


def _build_focus_list(residents, limit=8):
    """重点关怀名单：按护理等级 + 年龄排序，取前 limit 人。"""
    care_rank = {"认知照护": 0, "全护理": 1, "半自理": 2, "自理": 3}
    notes = ["夜间离床风险", "需 2 小时巡视", "跌倒高风险", "认知游走风险"]
    ordered = sorted(
        residents,
        key=lambda r: (care_rank.get(r.get("care"), 9), -(r.get("age") or 0)),
    )[:limit]
    result = []
    for r in ordered:
        h = _hash_text(r["id"])
        result.append({
            "id": r["id"], "name": r.get("name", "?"), "age": r.get("age") or 0,
            "care": r.get("care", "自理"),
            "careCategory": r.get("careCategory", "self"),
            "roomId": r.get("roomId", ""),
            "roomNumber": r.get("roomId", ""),
            "note": notes[h % len(notes)],
            "lastSeen": f"{max(1, h % 12)} 分钟前",
        })
    return result


def _build_module_data():
    """按房间/住客真实数据生成四个业务模块的演示数据。"""
    global _trend_data

    residents = []
    for room in ROOMS:
        for res in room.get("residents", []):
            residents.append({
                **res,
                "careCategory": res.get("careCategory") or ("self" if res.get("care") in ("自理", "半自理") else "dependent"),
                "roomId": room["id"],
                "buildingName": room["buildingName"],
                "roomType": room["type"],
            })

    # ── 健康监测：体征、慢病、用药、趋势 ──
    vitals = []
    for res in residents:
        h = _hash_text(res["id"])
        hr = 62 + h % 26
        spo2 = 94 + h % 6
        sbp = 112 + h % 34
        dbp = 68 + h % 18
        abnormal = hr > 100 or spo2 < 94 or sbp > 150
        if abnormal and res.get("care") in ("全护理", "认知照护"):
            risk = "high"
        elif abnormal or res.get("care") in ("全护理", "认知照护"):
            risk = "medium"
        else:
            risk = "low"
        vitals.append({
            "id": res["id"], "name": res["name"], "age": res["age"],
            "gender": res["gender"], "care": res["care"],
            "careCategory": res.get("careCategory", "self"),
            "roomId": res["roomId"], "buildingName": res["buildingName"],
            "tags": res.get("tags", []),
            "hr": hr, "spo2": spo2, "sbp": sbp, "dbp": dbp,
            "temp": round(36.2 + (h % 9) / 10, 1),
            "sleep": round(5.2 + (h % 32) / 10, 1),
            "steps": 700 + h % 4300,
            "adherence": 70 + h % 31,
            "abnormal": abnormal, "risk": risk,
        })
    rank = {"high": 0, "medium": 1, "low": 2}
    vitals.sort(key=lambda v: (rank[v["risk"]], 0 if v["abnormal"] else 1, -v["age"]))

    conditions = {}
    for res in residents:
        for tag in res.get("tags", []):
            conditions[tag] = conditions.get(tag, 0) + 1
    condition_list = sorted(
        ({"name": k, "count": v} for k, v in conditions.items()),
        key=lambda item: item["count"], reverse=True,
    )

    total = max(1, len(vitals))
    avg_hr = round(sum(v["hr"] for v in vitals) / total)
    avg_spo2 = round(sum(v["spo2"] for v in vitals) / total, 1)
    avg_sleep = round(sum(v["sleep"] for v in vitals) / total, 1)
    adherence = round(sum(v["adherence"] for v in vitals) / total)

    trend = []
    for i in range(7):
        seed = _hash_text(_day_label(6 - i))
        trend.append({
            "date": _day_label(6 - i),
            "hr": 72 + seed % 8,
            "spo2": 95 + seed % 3,
            "sleep": round(6.1 + (seed % 17) / 10, 1),
            "abnormal": seed % 7,
        })

    _trend_data["health"] = {
        "summary": {
            "monitored": len(vitals), "abnormal": sum(1 for v in vitals if v["abnormal"]),
            "avgHr": avg_hr, "avgSpo2": avg_spo2, "avgSleep": avg_sleep,
            "adherence": adherence,
            "avgSteps": round(sum(v["steps"] for v in vitals) / total),
            "byCategory": {
                c: sum(1 for v in vitals if v["careCategory"] == c) for c in ("self", "dependent")
            },
        },
        "vitals": vitals,
        "conditions": condition_list,
        "trend": trend,
        "meds": [
            {"time": "08:00", "name": "晨间用药", "total": len(vitals), "done": max(0, len(vitals) - 6)},
            {"time": "12:30", "name": "午间用药", "total": len(vitals), "done": max(0, len(vitals) - 14)},
            {"time": "18:30", "name": "晚间用药", "total": len(vitals), "done": max(0, len(vitals) - 38)},
        ],
    }

    # ── 安全守护：告警趋势与设备在线 ──
    open_alerts = sum(1 for a in ALERTS if a.get("status") != "已闭环")
    devices = []
    for name in ["温湿度计", "跌倒雷达", "门磁传感器", "紧急呼叫按钮", "智能空调",
                 "智能灯控", "新风系统", "燃气报警", "漏水检测", "烟感探测器",
                 "摄像头", "智能手环"]:
        h = _hash_text(name)
        total_dev = 40 + h % 160
        online = total_dev - (0 if h % 4 else 5 + h % 20)
        devices.append({
            "name": name, "total": total_dev, "online": online,
            "status": "正常" if online == total_dev else "部分离线",
        })
    _trend_data["safety"] = {
        "trend": [{"hour": h, "count": _hash_text(f"{h}-alert") % 4} for h in range(24)],
        "summary": {
            "open": open_alerts, "closedToday": sum(1 for a in ALERTS if a.get("status") == "已闭环"),
            "avgResponse": 8, "urgent": sum(1 for a in ALERTS if a.get("level") == "紧急"),
            "onlineRate": 97.5,
            "devices": sum(d["total"] for d in devices),
        },
        "devices": devices,
        # 实时告警流（倒序，最新在前）
        "stream": sorted(
            ({"id": a["id"], "roomId": a["roomId"], "roomNumber": a.get("roomNumber", a["roomId"]),
              "type": a["type"], "level": a["level"], "status": a["status"],
              "careCategory": next((r.get("careCategory") for r in ROOMS if r["id"] == a["roomId"]), "public"),
              "source": a.get("source", ""), "handler": a.get("handler", ""), "time": a.get("time", "")}
             for a in ALERTS),
            key=lambda x: x["time"], reverse=True,
        ),
        # 重点关怀名单（按护理等级 + 年龄排序）
        "focus": _build_focus_list(residents),
    }

    # ── 生活服务：餐食、活动、保洁、探访 ──
    activities = [
        {"time": "09:30", "name": "书法课", "place": "活动室", "enrolled": 18, "capacity": 20},
        {"time": "10:30", "name": "康复训练", "place": "康复室", "enrolled": 12, "capacity": 16},
        {"time": "14:00", "name": "健康讲座", "place": "多功能厅", "enrolled": 36, "capacity": 40},
        {"time": "15:30", "name": "手工制作", "place": "手工室", "enrolled": 14, "capacity": 18},
        {"time": "16:30", "name": "太极拳", "place": "中心花园", "enrolled": 22, "capacity": 30},
    ]
    cleaning = [
        {"zone": "A 座 1-2F", "staff": "王秀兰", "progress": 100, "status": "已完成"},
        {"zone": "A 座 3-4F", "staff": "李桂芳", "progress": 100, "status": "已完成"},
        {"zone": "A 座 5-6F", "staff": "张淑珍", "progress": 70, "status": "处理中"},
        {"zone": "B 座 1-3F", "staff": "刘玉兰", "progress": 100, "status": "已完成"},
        {"zone": "B 座 4-6F", "staff": "陈秀英", "progress": 55, "status": "处理中"},
        {"zone": "G 座 1-3F", "staff": "赵美玲", "progress": 80, "status": "处理中"},
        {"zone": "公共活动区", "staff": "孙丽华", "progress": 100, "status": "已完成"},
    ]
    visits = [
        {"time": "09:20", "name": "张建国", "relation": "子女", "roomId": "A-102", "status": "已完成"},
        {"time": "10:05", "name": "王丽华", "relation": "子女", "roomId": "B-205", "status": "进行中"},
        {"time": "10:40", "name": "李志强", "relation": "亲属", "roomId": "C-301", "status": "进行中"},
        {"time": "11:15", "name": "刘俊杰", "relation": "子女", "roomId": "A-108", "status": "已完成"},
        {"time": "14:30", "name": "陈雅琴", "relation": "亲属", "roomId": "G-102", "status": "待开始"},
    ]
    menu = [
        {"meal": "早餐", "calories": 520, "dishes": "小米粥 · 鸡蛋 · 时蔬 · 豆浆", "ordered": 196},
        {"meal": "午餐", "calories": 760, "dishes": "米饭 · 清蒸鱼 · 西兰花 · 紫菜蛋汤", "ordered": 214},
        {"meal": "晚餐", "calories": 640, "dishes": "杂粮饭 · 番茄牛腩 · 青菜 · 水果", "ordered": 188},
    ]
    _trend_data["services"] = {
        "summary": {
            "meals": sum(m["ordered"] for m in menu), "activities": len(activities),
            "cleaning": len(cleaning),
            "satisfaction": 96.2, "visits": len(visits),
        },
        "activities": activities,
        "cleaning": cleaning,
        "visits": visits,
        "menu": menu,
    }

    # ── 运营分析：收入、入住、能耗、人力 ──
    kpi = _compute_kpi()
    revenue, cost = 1280000, 980000
    months = []
    for i in range(12):
        d = datetime.now()
        month_index = (d.month - 1 - (11 - i)) % 12 + 1
        months.append({"month": f"{month_index}月"})
    base = max(55, kpi["occupancy"] - 12)
    for i, item in enumerate(months):
        seed = _hash_text(item["month"])
        step = round((kpi["occupancy"] - base) * i / 11)
        item["rate"] = max(50, min(96, base + step + seed % 3 - 1))
    _trend_data["analysis"] = {
        "summary": {
            "revenueMonth": revenue, "costMonth": cost,
            "profitMonth": revenue - cost, "energyMonth": 42000,
            "occupancy": kpi["occupancy"],
            "residentsPerStaff": round(kpi["residents"] / max(1, kpi["staffOnDuty"]), 1),
        },
        "occupancyTrend": months,
        "energy": [
            {"day": _day_label(6 - i), "power": 1180 + _hash_text(_day_label(6 - i)) % 260,
             "water": 168 + _hash_text(_day_label(6 - i)) % 42}
            for i in range(7)
        ],
        "staffLoad": [
            {"role": "护士", "count": 6, "load": 78},
            {"role": "护理员", "count": 15, "load": 86},
            {"role": "安保", "count": 3, "load": 54},
            {"role": "餐饮", "count": 8, "load": 72},
            {"role": "保洁", "count": 6, "load": 68},
        ],
        "revenueSplit": [
            {"name": "床位费", "value": 46},
            {"name": "护理费", "value": 32},
            {"name": "餐饮费", "value": 12},
            {"name": "其他收入", "value": 10},
        ],
    }


@app.route("/api/modules/<name>")
def get_module(name):
    if name not in _trend_data: return jsonify({"error": "unknown module"}), 404
    d = copy.deepcopy(_trend_data[name])
    # safety 模块的告警流/统计需实时反映当前 ALERTS（新增/删除告警后立即生效）
    if name == "safety":
        try:
            with data_lock:
                live = [dict(a) for a in ALERTS]
            d["stream"] = sorted(
                ({"id": a["id"], "roomId": a["roomId"], "roomNumber": a.get("roomNumber", a["roomId"]),
                  "type": a.get("type", ""), "level": a.get("level", ""), "status": a.get("status", ""),
                  "source": a.get("source", ""), "handler": a.get("handler", ""), "time": a.get("time", "")}
                 for a in live),
                key=lambda x: x["time"], reverse=True,
            )
            s = d.setdefault("summary", {})
            s["open"] = sum(1 for a in live if a.get("status") != "已闭环")
            s["urgent"] = sum(1 for a in live if a.get("level") == "紧急")
            s["closedToday"] = sum(1 for a in live if a.get("status") == "已闭环")
        except Exception as e:
            print(f"[modules] safety 实时构建失败: {e}", flush=True)
    d["updatedAt"] = datetime.now().strftime("%H:%M:%S")
    d["dataSource"] = "simulated"  # 本系统模块数据均为演示/模拟，供前端真实性标识
    return jsonify(d)

ROOF_INFOS = {
    "A": {"buildingId": "A", "material": "多级坡瓦", "area": 1232, "maintain": "正常", "lastInspect": "2026-11-08", "nextInspect": "2026-12-08", "note": "预留接入巡检/报修系统"},
    "B": {"buildingId": "B", "material": "多级坡瓦", "area": 1232, "maintain": "正常", "lastInspect": "2026-11-08", "nextInspect": "2026-12-08", "note": "预留接入巡检/报修系统"},
    "C": {"buildingId": "C", "material": "平坡屋顶", "area": 612, "maintain": "正常", "lastInspect": "2026-11-15", "nextInspect": "2026-12-15", "note": "预留接入巡检/报修系统"},
    "D": {"buildingId": "D", "material": "人字顶", "area": 1058, "maintain": "正常", "lastInspect": "2026-11-12", "nextInspect": "2026-12-12", "note": "预留接入巡检/报修系统"},
    "E": {"buildingId": "E", "material": "浅坡+花园", "area": 620, "maintain": "正常", "lastInspect": "2026-11-20", "nextInspect": "2026-12-20", "note": "预留接入巡检/报修系统"},
    "F": {"buildingId": "F", "material": "人字顶", "area": 830, "maintain": "正常", "lastInspect": "2026-11-18", "nextInspect": "2026-12-18", "note": "预留接入巡检/报修系统"},
    "G": {"buildingId": "G", "material": "平坡屋顶", "area": 820, "maintain": "正常", "lastInspect": "2026-11-22", "nextInspect": "2026-12-22", "note": "预留接入巡检/报修系统"},
}


@app.route("/api/roofinfos")
def get_roof_infos():
    return jsonify(list(ROOF_INFOS.values()))


@app.route("/api/roofinfos/<bid>")
def get_roof_info(bid):
    info = ROOF_INFOS.get(bid)
    if not info:
        return jsonify({"error": "roof info not found"}), 404
    return jsonify(info)

@app.route("/api/floors")
def get_floors():
    floors = []
    for b in BUILDINGS:
        for f in range(1, b["floors"] + 1):
            floors.append({"id": f"{b['id']}-F{f}", "buildingId": b["id"], "number": f, "name": f"{f}F"})
    return jsonify(floors)


@app.route("/api/ingest/status")
def get_ingest_status():
    """TCP 数据接入状态：当前在线设备、消息量与最近错误。"""
    with _ingest_lock:
        clients = [
            {
                "peer": c["peer"], "name": c["name"], "roomId": c["roomId"],
                "connectedAt": c["connectedAt"], "messages": c["messages"],
                "errors": c["errors"], "bytes": c["bytes"],
                "lastPayload": c["lastPayload"], "lastError": c["lastError"],
            }
            for c in _ingest_clients.values()
        ]
        stats = dict(_ingest_stats)
    return jsonify({
        "host": TCP_INGEST_HOST, "port": TCP_INGEST_PORT,
        "listening": _tcp_ready.is_set(),
        "clientCount": len(clients), "clients": clients, "stats": stats,
    })

@app.route("/api/ingest/raw")
def get_raw_log():
    """查看最近 20 条原始 TCP 数据（调试用）。"""
    with _ingest_lock:
        return jsonify(list(_raw_log))


# ═══════════════════════════════════════════════
# 后端主动发送：点击数据转发至另一台设备
# 后端原先只在 8888 接收设备上报；这里补齐「发」的能力：
# 数字孪生里点击楼栋/楼层/房间/告警/呼叫等，前端 POST /api/click，
# 后端把点击数据（一行 JSON + 换行，UTF-8）发送给目标设备：
#   mode=connect：主动连接目标设备 host:port（TCP 或 UDP）
#   mode=ingest ：发送给当前已接入本后端 8888 端口的在线设备（指定 peer 或全部）
# ═══════════════════════════════════════════════
OUTBOUND_CONFIG_FILE = BACKEND_DIR / "data" / "outbound.json"
_OUTBOUND_ACTIONS = ("building", "room", "alert", "call", "other")
_OUTBOUND_DEFAULTS = {
    "enabled": False,
    "mode": "connect",       # connect=主动连接目标设备；ingest=发给已接入 8888 的设备
    "protocol": "tcp",       # tcp / udp（仅 connect 模式生效）
    "host": "",
    "port": 9000,
    "timeout": 2.0,
    "targetPeer": "",        # ingest 模式：指定设备 peer，空=全部在线设备
    "actions": list(_OUTBOUND_ACTIONS),
    "forwardAlarms": True,   # 后端收到的告警（烟雾/火焰/跌倒/呼叫等）是否一并转发
}
# 前端点击动作 → 转发范围分类
_CLICK_ACTION_CATEGORY = {
    "building": "building", "floor": "building",
    "room": "room", "roomView": "room",
    "alert": "alert",
    "call": "call",
}
_outbound_lock = threading.Lock()
_outbound_logs = []          # 最近发送记录（按时间正序追加，接口返回时倒序）
_OUTBOUND_LOG_LIMIT = 50


def _sanitize_outbound(raw, base=None):
    """把请求体/文件内容规整为合法的发送配置。"""
    cfg = copy.deepcopy(base if base is not None else _OUTBOUND_DEFAULTS)
    if not isinstance(raw, dict):
        return cfg
    if "enabled" in raw:
        cfg["enabled"] = bool(raw.get("enabled"))
    if "mode" in raw:
        mode = str(raw.get("mode") or "connect").strip().lower()
        cfg["mode"] = mode if mode in ("connect", "ingest") else "connect"
    if "protocol" in raw:
        proto = str(raw.get("protocol") or "tcp").strip().lower()
        cfg["protocol"] = proto if proto in ("tcp", "udp") else "tcp"
    if "host" in raw:
        cfg["host"] = str(raw.get("host") or "").strip()[:128]
    if "port" in raw:
        try:
            port = int(raw.get("port"))
        except (TypeError, ValueError):
            port = 0
        cfg["port"] = port if 1 <= port <= 65535 else 9000
    if "timeout" in raw:
        try:
            timeout = float(raw.get("timeout"))
        except (TypeError, ValueError):
            timeout = 2.0
        cfg["timeout"] = max(0.2, min(10.0, timeout))
    if "targetPeer" in raw:
        cfg["targetPeer"] = str(raw.get("targetPeer") or "").strip()[:64]
    if "actions" in raw:
        acts = raw.get("actions")
        if isinstance(acts, (list, tuple)):
            picked = {str(x) for x in acts}
            cfg["actions"] = [a for a in _OUTBOUND_ACTIONS if a in picked]
        else:
            cfg["actions"] = list(_OUTBOUND_ACTIONS)
    if "forwardAlarms" in raw:
        cfg["forwardAlarms"] = bool(raw.get("forwardAlarms"))
    return cfg


def _load_outbound_config():
    try:
        if OUTBOUND_CONFIG_FILE.exists():
            data = json.loads(OUTBOUND_CONFIG_FILE.read_text(encoding="utf-8"))
            return _sanitize_outbound(data)
    except Exception as e:
        print(f"[OUT] 读取发送配置失败，使用默认配置: {e}", flush=True)
    return copy.deepcopy(_OUTBOUND_DEFAULTS)


def _save_outbound_config():
    try:
        OUTBOUND_CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = OUTBOUND_CONFIG_FILE.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(OUTBOUND, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(OUTBOUND_CONFIG_FILE)
    except Exception as e:
        print(f"[OUT] 保存发送配置失败: {e}", flush=True)


OUTBOUND = _load_outbound_config()


def _outbound_log(entry):
    with _outbound_lock:
        _outbound_logs.append(entry)
        if len(_outbound_logs) > _OUTBOUND_LOG_LIMIT:
            del _outbound_logs[:-_OUTBOUND_LOG_LIMIT]


def _outbound_target_label(cfg):
    if cfg.get("mode") == "ingest":
        return "已接入设备 " + (cfg.get("targetPeer") or "全部在线设备")
    return f"{str(cfg.get('protocol') or 'tcp').upper()} {cfg.get('host', '')}:{cfg.get('port', '')}"


def _outbound_deliver(payload, cfg, entry):
    """真正把 payload 发送出去（一行 JSON + 换行），结果写回 entry。"""
    data = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
    entry["bytes"] = len(data)
    t0 = time.time()
    mode = cfg.get("mode", "connect")
    try:
        if mode == "ingest":
            want = str(cfg.get("targetPeer") or "").strip()
            with _ingest_lock:
                targets = [
                    (c.get("peer"), c.get("name") or "", c.get("conn"))
                    for c in _ingest_clients.values()
                ]
            targets = [t for t in targets if t[2] is not None and (not want or t[0] == want or t[1] == want)]
            if not targets:
                raise RuntimeError("当前没有已接入 8888 的在线设备" + (f"（{want}）" if want else ""))
            ok_count = 0
            errors = []
            for peer, _name, conn in targets:
                try:
                    conn.sendall(data)
                    ok_count += 1
                except OSError as e:
                    errors.append(f"{peer}: {e}")
            if not ok_count:
                raise RuntimeError("；".join(errors) or "发送失败")
            entry["ok"] = True
            entry["target"] = f"已接入设备 {want or '全部'}（{ok_count}/{len(targets)}）"
            if errors:
                entry["error"] = "部分失败：" + "；".join(errors)[:160]
        else:
            host = str(cfg.get("host") or "").strip()
            port = int(cfg.get("port") or 0)
            timeout = float(cfg.get("timeout") or 2.0)
            if not host:
                raise RuntimeError("未配置目标设备 IP/主机")
            if not (1 <= port <= 65535):
                raise RuntimeError("目标端口无效")
            proto = str(cfg.get("protocol") or "tcp").lower()
            if proto == "udp":
                sock = _socket.socket(_socket.AF_INET, _socket.SOCK_DGRAM)
                try:
                    sock.settimeout(timeout)
                    sock.sendto(data, (host, port))
                finally:
                    sock.close()
            else:
                sock = _socket.create_connection((host, port), timeout=timeout)
                try:
                    sock.settimeout(timeout)
                    sock.sendall(data)
                finally:
                    sock.close()
            entry["ok"] = True
    except Exception as e:
        entry["ok"] = False
        entry["error"] = str(e)[:200]
    entry["latencyMs"] = round((time.time() - t0) * 1000, 1)
    return entry


def _outbound_dispatch(payload, action="click", category="other", label=""):
    """按当前配置决定是否发送，并记录发送日志。"""
    with _outbound_lock:
        cfg = copy.deepcopy(OUTBOUND)
    now = datetime.now()
    entry = {
        "time": now.strftime("%H:%M:%S"),
        "ts": now.strftime("%Y-%m-%d %H:%M:%S"),
        "action": action, "category": category, "label": label or action,
        "mode": cfg.get("mode"), "target": _outbound_target_label(cfg),
        "ok": False, "error": "", "latencyMs": 0, "bytes": 0,
        "payload": json.dumps(payload, ensure_ascii=False)[:400],
    }
    if not cfg.get("enabled"):
        entry["error"] = "未启用点击转发"
        return {"sent": False, "skipped": True, "reason": "disabled", "target": entry["target"]}
    if action != "test":
        if category == "alarm":
            # 接收告警转发由独立开关控制（烟雾/火焰/跌倒/呼叫等收到的告警）
            if not cfg.get("forwardAlarms", True):
                entry["error"] = "未启用接收告警转发"
                return {"sent": False, "skipped": True, "reason": "filtered", "target": entry["target"]}
        else:
            allowed = cfg.get("actions")
            if not isinstance(allowed, list):
                allowed = list(_OUTBOUND_ACTIONS)
            # 空列表表示所有点击都不转发（用户把范围全部取消勾选）
            if category not in allowed:
                entry["error"] = "该类型点击未勾选转发"
                return {"sent": False, "skipped": True, "reason": "filtered", "target": entry["target"]}
    _outbound_deliver(payload, cfg, entry)
    _outbound_log(entry)
    if not entry["ok"]:
        print(f"[OUT] 发送失败 → {entry['target']}: {entry['error']}", flush=True)
    else:
        print(f"[OUT] 已发送 {action}/{label} → {entry['target']}（{entry['latencyMs']}ms）", flush=True)
    return {
        "sent": entry["ok"], "target": entry["target"],
        "latencyMs": entry["latencyMs"], "error": entry["error"],
    }


def _room_click_snapshot(room):
    """点击房间时随消息发出的房间快照（保持精简，方便设备端解析）。"""
    tel = room.get("telemetry") or {}
    alerts = [
        a for a in list(ALERTS)
        if a.get("roomId") == room.get("id") and a.get("status") != "已闭环"
    ]
    return {
        "id": room.get("id"), "buildingId": room.get("buildingId"), "buildingName": room.get("buildingName"),
        "floor": room.get("floor"), "type": room.get("type"), "kind": room.get("kind"),
        "careCategory": room.get("careCategory"), "careCategoryLabel": room.get("careCategoryLabel"),
        "temp": tel.get("temp"), "humidity": tel.get("humidity"), "co2": tel.get("co2"), "power": tel.get("power"),
        "residentCount": len(room.get("residents") or []),
        "residents": [r.get("name") for r in (room.get("residents") or [])],
        "devices": list(room.get("devices") or []),
        "openAlertCount": len(alerts),
        "openAlerts": [
            {"id": a.get("id"), "type": a.get("type"), "level": a.get("level"), "status": a.get("status")}
            for a in alerts
        ],
    }


def _build_click_payload(body):
    """把前端上报的点击信息补全为发给设备的 JSON 数据。"""
    action = str(body.get("action") or "click").strip()[:32] or "click"
    category = _CLICK_ACTION_CATEGORY.get(action, "other")
    payload = {
        "type": "click",
        "ts": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "action": action,
        "category": category,
        "source": "twin",
    }
    for k in ("buildingId", "floor", "roomId", "roomNumber", "label", "layer", "module", "alertId", "status"):
        if k in body and body[k] not in (None, ""):
            payload[k] = body[k]
    bid = str(body.get("buildingId") or "").strip()
    if bid:
        b = next((x for x in BUILDINGS if x["id"] == bid), None)
        if b:
            payload.setdefault("buildingName", b["name"])
            payload["building"] = {
                "id": b["id"], "name": b["name"],
                "careCategory": b.get("care_category"), "careCategoryLabel": b.get("care_category_label"),
                "floors": b.get("floors"),
            }
    rid = str(body.get("roomId") or "").strip().upper()
    if rid:
        with data_lock:
            room = next((r for r in ROOMS if r["id"] == rid), None)
            room_snap = _room_click_snapshot(room) if room else None
            if room:
                payload["roomId"] = room.get("id")
                payload["roomNumber"] = room.get("id")
                payload.setdefault("buildingId", room.get("buildingId"))
                payload.setdefault("floor", room.get("floor"))
                payload.setdefault("label", room.get("id"))
        if room_snap:
            payload["room"] = room_snap
            if room_snap.get("buildingName"):
                payload.setdefault("buildingName", room_snap["buildingName"])
    aid = str(body.get("alertId") or "").strip()
    if aid:
        with data_lock:
            alert = next((a for a in list(ALERTS) if a.get("id") == aid), None)
            if alert:
                payload["alert"] = dict(alert)
                payload.setdefault("roomId", alert.get("roomId"))
                payload.setdefault("label", f"{alert.get('roomId', '')} {alert.get('type', '')}".strip())
    return payload, category


def _build_alarm_payload(alert, extra=None):
    """把后端收到的告警（烟雾/火焰/跌倒/呼叫等）补全为发给设备的 JSON 数据。"""
    room_id = alert.get("roomId")
    atype = alert.get("type") or "告警"
    payload = {
        "type": "alarm",
        "ts": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "action": "alarm",
        "category": "alarm",
        "source": "twin",
        "alertId": alert.get("id"),
        "roomId": room_id,
        "roomNumber": alert.get("roomNumber") or room_id,
        "label": f"{atype} {room_id or ''}".strip(),
        "alarmType": atype,
        "level": alert.get("level"),
        "status": alert.get("status"),
        "alert": dict(alert),
    }
    if room_id:
        with data_lock:
            room = next((r for r in ROOMS if r["id"] == room_id), None)
            room_snap = _room_click_snapshot(room) if room else None
        if room_snap:
            payload["room"] = room_snap
            if room_snap.get("buildingName"):
                payload["buildingName"] = room_snap["buildingName"]
    if isinstance(extra, dict):
        for k, v in extra.items():
            if v is not None:
                payload[k] = v
    return payload


def _forward_alarm_task(alert, extra=None):
    try:
        payload = _build_alarm_payload(alert, extra)
        label = f"{alert.get('type', '告警')} {alert.get('roomId', '')}".strip()
        _outbound_dispatch(payload, action="alarm", category="alarm", label=label)
    except Exception as e:
        print(f"[OUT] 告警转发异常: {e}", flush=True)


def _schedule_alarm_forward(alert, extra=None):
    """告警创建后异步转发给目标设备：不阻塞接收线程，也不在网络发送期间持有 data_lock。"""
    try:
        with _outbound_lock:
            enabled = bool(OUTBOUND.get("enabled"))
            forward_alarms = bool(OUTBOUND.get("forwardAlarms", True))
        if not enabled or not forward_alarms:
            return
        alert_copy = dict(alert)
        extra_copy = copy.deepcopy(extra) if isinstance(extra, dict) else None
        threading.Thread(target=_forward_alarm_task, args=(alert_copy, extra_copy), daemon=True).start()
    except Exception as e:
        print(f"[OUT] 告警转发调度失败: {e}", flush=True)


def _outbound_clients_snapshot():
    with _ingest_lock:
        return [
            {"peer": c.get("peer"), "name": c.get("name") or "", "connectedAt": c.get("connectedAt", ""),
             "messages": c.get("messages", 0)}
            for c in _ingest_clients.values() if c.get("conn") is not None
        ]


def _outbound_state_payload(include_logs=True):
    with _outbound_lock:
        cfg = copy.deepcopy(OUTBOUND)
        logs = list(reversed(_outbound_logs))[:30] if include_logs else []
    return {
        "config": cfg,
        "ingest": {
            "host": TCP_INGEST_HOST, "port": TCP_INGEST_PORT,
            "listening": _tcp_ready.is_set(),
            "clients": _outbound_clients_snapshot(),
        },
        "logs": logs,
    }


@app.route("/api/outbound/config", methods=["GET", "POST"])
def api_outbound_config():
    """读取 / 保存后端主动发送配置（持久化到 backend/data/outbound.json）。"""
    if request.method == "POST":
        body = request.get_json(silent=True) or {}
        with _outbound_lock:
            new_cfg = _sanitize_outbound(body, base=OUTBOUND)
            # 仅在启用「主动连接」时才强制要求目标地址；关闭状态下允许先保存空配置
            if new_cfg["enabled"] and new_cfg["mode"] == "connect":
                if not new_cfg["host"]:
                    return jsonify({"error": "invalid_host", "message": "请填写目标设备 IP 或主机名"}), 400
                if not (1 <= int(new_cfg["port"]) <= 65535):
                    return jsonify({"error": "invalid_port", "message": "目标端口需在 1~65535 之间"}), 400
            OUTBOUND.clear()
            OUTBOUND.update(new_cfg)
            _save_outbound_config()
        print(f"[OUT] 发送配置已更新：启用={OUTBOUND['enabled']} 方式={OUTBOUND['mode']} 目标={_outbound_target_label(OUTBOUND)}", flush=True)
        return jsonify({"ok": True, "saved": True, **_outbound_state_payload()})
    return jsonify(_outbound_state_payload())


@app.route("/api/outbound/logs")
def api_outbound_logs():
    with _outbound_lock:
        logs = list(reversed(_outbound_logs))[:50]
    return jsonify({"logs": logs})


@app.route("/api/outbound/test", methods=["POST"])
def api_outbound_test():
    """按当前表单/已保存配置发送一条测试消息（忽略启用开关与类型过滤）。"""
    body = request.get_json(silent=True) or {}
    with _outbound_lock:
        cfg = _sanitize_outbound(body, base=OUTBOUND)
    if cfg["mode"] == "connect":
        if not cfg["host"]:
            return jsonify({"sent": False, "ok": False, "error": "请填写目标设备 IP 或主机名"}), 400
        if not (1 <= int(cfg["port"]) <= 65535):
            return jsonify({"sent": False, "ok": False, "error": "目标端口需在 1~65535 之间"}), 400
    now = datetime.now()
    payload = {
        "type": "test",
        "ts": now.strftime("%Y-%m-%d %H:%M:%S"),
        "source": "twin-backend",
        "message": "这是一条来自数字孪生后端的测试消息",
    }
    entry = {
        "time": now.strftime("%H:%M:%S"), "ts": now.strftime("%Y-%m-%d %H:%M:%S"),
        "action": "test", "category": "test", "label": "测试发送",
        "mode": cfg.get("mode"), "target": _outbound_target_label(cfg),
        "ok": False, "error": "", "latencyMs": 0, "bytes": 0,
        "payload": json.dumps(payload, ensure_ascii=False)[:400],
    }
    _outbound_deliver(payload, cfg, entry)
    _outbound_log(entry)
    print(f"[OUT] 测试发送 → {entry['target']}：{'成功' if entry['ok'] else '失败 ' + entry['error']}", flush=True)
    return jsonify({
        "sent": entry["ok"], "ok": entry["ok"], "target": entry["target"],
        "latencyMs": entry["latencyMs"], "error": entry["error"], "payload": payload,
    })


@app.route("/api/click", methods=["POST"])
def api_click():
    """前端上报点击数据：后端按配置转发给另一台设备。"""
    body = request.get_json(silent=True) or {}
    payload, category = _build_click_payload(body)
    label = payload.get("label") or payload.get("roomId") or payload.get("buildingName") or payload.get("action") or "点击"
    result = _outbound_dispatch(payload, action=payload["action"], category=category, label=str(label))
    return jsonify({"ok": True, "forwarded": bool(result.get("sent")), "result": result, "payload": payload})


# ═══════════════════════════════════════════════
# 空间与设备 API（数据库持久化）
# ═══════════════════════════════════════════════

@app.route("/api/spaces")
def api_get_spaces():
    space_type = request.args.get("type")
    building_id = request.args.get("buildingId")
    parent_id = request.args.get("parentId")
    care_category = request.args.get("careCategory")
    rows = get_spaces(space_type=space_type, building_id=building_id, parent_id=parent_id, care_category=care_category)
    for r in rows:
        if r.get("properties"):
            try: r["properties"] = json.loads(r["properties"])
            except: pass
    return jsonify(rows)

@app.route("/api/devices")
def api_get_devices():
    space_id = request.args.get("spaceId")
    device_type = request.args.get("type")
    online_status = request.args.get("status")
    rows = get_devices(space_id=space_id, device_type=device_type, online_status=online_status)
    for r in rows:
        for f in ("properties", "last_value"):
            if r.get(f):
                try: r[f] = json.loads(r[f])
                except: pass
    return jsonify(rows)

@app.route("/api/devices/<device_id>/status", methods=["POST"])
def api_update_device_status(device_id):
    body = request.get_json(force=True, silent=True) or {}
    upsert_device(device_id,
        online_status=body.get("online_status", "unknown"),
        last_seen=db_now(),
        last_value=json.dumps(body.get("last_value", {}), ensure_ascii=False) if body.get("last_value") else None,
    )
    return jsonify({"device_id": device_id, "status": "ok"})

# ═══════════════════════════════════════════════
# 事件 API（数据库持久化 + 时间线）
# ═══════════════════════════════════════════════

@app.route("/api/events", methods=["GET"])
def api_get_events():
    space_id = request.args.get("spaceId")
    status = request.args.get("status")
    event_type = request.args.get("type")
    limit = int(request.args.get("limit", 100))
    offset = int(request.args.get("offset", 0))
    rows = get_events(space_id=space_id, status=status, event_type=event_type, limit=limit, offset=offset)
    for r in rows:
        if r.get("properties"):
            try: r["properties"] = json.loads(r["properties"])
            except: pass
    return jsonify(rows)

@app.route("/api/events", methods=["POST"])
def api_create_event():
    body = request.get_json(force=True, silent=True) or {}
    eid = body.get("event_id") or f"EVT-{uuid.uuid4().hex[:8].upper()}"
    create_event(
        event_id=eid,
        resident_id=body.get("resident_id"),
        space_id=body.get("space_id"),
        device_id=body.get("device_id"),
        event_type=body.get("event_type", "unknown"),
        risk_level=body.get("risk_level", "normal"),
        source=body.get("source", "manual"),
        confidence=body.get("confidence"),
        detail=body.get("detail", ""),
        status=body.get("status", "pending"),
    )
    if body.get("space_id") and body.get("event_type"):
        update_risk_stats(body["space_id"], "daily", body["event_type"])
    return jsonify({"event_id": eid, "status": "created"})

@app.route("/api/events/<event_id>", methods=["POST"])
def api_update_event(event_id):
    body = request.get_json(force=True, silent=True) or {}
    update_event(event_id, **{k: v for k, v in body.items() if v is not None})
    for a in ALERTS:
        if a.get("id") == event_id:
            if "status" in body: a["status"] = body["status"]
            if "handler" in body: a["handler"] = body["handler"]
            break
    return jsonify({"event_id": event_id, "status": "updated"})

@app.route("/api/events/<event_id>/timeline")
def api_event_timeline(event_id):
    return jsonify(get_event_timeline(event_id))

# ═══════════════════════════════════════════════
# 护理任务 API
# ═══════════════════════════════════════════════

@app.route("/api/tasks", methods=["GET"])
def api_get_tasks():
    space_id = request.args.get("spaceId")
    status = request.args.get("status")
    assignee_id = request.args.get("assigneeId")
    return jsonify(get_tasks(space_id=space_id, status=status, assignee_id=assignee_id))

@app.route("/api/tasks", methods=["POST"])
def api_create_task():
    body = request.get_json(force=True, silent=True) or {}
    tid = body.get("task_id") or f"TSK-{uuid.uuid4().hex[:6].upper()}"
    upsert_task(tid,
        event_id=body.get("event_id"),
        resident_id=body.get("resident_id"),
        space_id=body.get("space_id"),
        assignee_id=body.get("assignee_id"),
        task_type=body.get("task_type", "check"),
        description=body.get("description", ""),
        due_at=body.get("due_at"),
        status=body.get("status", "pending"),
    )
    return jsonify({"task_id": tid, "status": "created"})

@app.route("/api/tasks/<task_id>", methods=["POST"])
def api_update_task(task_id):
    body = request.get_json(force=True, silent=True) or {}
    kwargs = {k: v for k, v in body.items() if v is not None}
    if "status" in kwargs and kwargs["status"] == "completed":
        kwargs["completed_at"] = db_now()
    upsert_task(task_id, **kwargs)
    return jsonify({"task_id": task_id, "status": "updated"})

# ═══════════════════════════════════════════════
# 风险热力图 API
# ═══════════════════════════════════════════════

@app.route("/api/risk/heatmap")
def api_risk_heatmap():
    period = request.args.get("period", "today")
    event_type = request.args.get("type")
    return jsonify(get_risk_heatmap(period=period, event_type=event_type))

# ── 辅助函数 ──
def db_now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def get_event_timeline(event_id):
    return get_event_actions(event_id)

def upsert_task(task_id, **kwargs):
    """create or update task"""
    existing = None
    try:
        conn = __import__('database').get_db()
        existing = conn.execute("SELECT task_id FROM care_tasks WHERE task_id=?", (task_id,)).fetchone()
        conn.close()
    except: pass
    if existing:
        update_task(task_id, **kwargs)
    else:
        create_task(task_id, **kwargs)

def update_risk_stats(space_id, period, event_type):
    """increment risk count for a space"""
    compute_risk_stats(period)

# ── 数据迁移 ──
_device_type_map = {
    "紧急呼叫按钮": "sos", "门磁传感器": "door", "智能空调": "ac",
    "新风系统": "ac", "温湿度计": "temp", "护理床": "bed",
    "跌倒雷达": "mmwave", "智能灯控": "light", "燃气报警": "smoke",
    "明厨监控": "camera", "客流计数": "camera", "运动心率带": "health",
    "空气监测": "temp", "烟感探测器": "smoke", "摄像头": "camera",
    "智能手环": "health", "漏水检测": "water",
}

def _migrate_to_db():
    """将内存数据同步到 SQLite"""
    try:
        for sid, pid, stype, name, short in [
            ("PUB-GARDEN", None, "public", "中央疗愈花园", "花园"),
            ("PUB-SPORT", None, "public", "健身广场", "健身广场"),
            ("PUB-PARK", None, "public", "停车场", "停车场"),
            ("PUB-GATE", None, "public", "社区大门", "大门"),
            ("PUB-CANTEEN", None, "public", "餐厅", "餐厅"),
            ("PUB-HALL", None, "public", "多功能厅", "多功能厅"),
            ("PUB-ACTIVITY", None, "public", "活动中心", "活动中心"),
        ]:
            upsert_space(sid, parent_id=pid, space_type=stype, name=name, short_name=short,
                        kind="public", data_source="simulated")
        for b in BUILDINGS:
            upsert_space(b["id"], space_type="building", name=b["name"],
                        short_name=b.get("short", b["name"]),
                        kind=b.get("kind", "resident"),
                        care_category=b.get("care_category", "public"),
                        care_category_label=b.get("care_category_label", "公共服务"),
                        x=b.get("x"), z=b.get("z"),
                        width=b.get("width"), depth=b.get("depth"),
                        properties=json.dumps({"floors": b["floors"], "color": b.get("color", "")}, ensure_ascii=False),
                        data_source="simulated")
        building_map = {b["id"]: b for b in BUILDINGS}
        for r in ROOMS:
            bid = r.get("buildingId", r["id"].split("-")[0])
            b = building_map.get(bid, {})
            floor_id = f"{bid}-F{r.get('floor', 1)}"
            upsert_space(r["id"], parent_id=bid, space_type="room",
                        name=r.get("name", r["id"]), building_id=bid,
                        floor=r.get("floor"), room_number=r["id"],
                        kind=r.get("kind", "resident"),
                        care_category=r.get("careCategory", b.get("care_category", "public")),
                        care_category_label=r.get("careCategoryLabel", b.get("care_category_label", "公共服务")),
                        area=r.get("area"), capacity=r.get("capacity", 0),
                        beds=r.get("beds", 0),
                        x=r.get("x"), z=r.get("z"),
                        width=r.get("width"), depth=r.get("depth"),
                        data_source="simulated")
            upsert_space(floor_id, parent_id=bid, space_type="floor",
                        name=f"{bid}栋{r.get('floor', 1)}F",
                        building_id=bid, floor=r.get("floor", 1),
                        care_category=r.get("careCategory", b.get("care_category", "public")),
                        care_category_label=r.get("careCategoryLabel", b.get("care_category_label", "公共服务")),
                        data_source="simulated")
            for d_name in r.get("devices", []):
                dev_id = f"DEV-{r['id']}-{d_name}"
                upsert_device(dev_id, space_id=r["id"],
                            device_type=_device_type_map.get(d_name, "unknown"),
                            name=d_name, source_type="simulated",
                            online_status="unknown")
            # 迁移居民
            for res in r.get("residents", []):
                care = res.get("care", "自理")
                care_category = res.get("careCategory") or ("self" if care in ("自理", "半自理") else "dependent")
                upsert_resident(res["id"], name=res["name"], gender=res.get("gender"),
                               age=res.get("age"), care_level=care,
                               care_category=care_category,
                               space_id=r["id"], bed=res.get("bed"),
                               move_in=res.get("moveIn"), contact=res.get("contact"),
                               tags=res.get("tags", []),
                               data_source="simulated")
        print(f"[DB] 迁移完成：{len(BUILDINGS)} 楼栋 + {len(ROOMS)} 房间")
    except Exception as e:
        print(f"[DB] 迁移失败：{e}")

# ── WebSocket ──
@sock.route("/ws")
def ws_endpoint(ws):
    token = request.args.get("token", "")
    user = auth.verify_token(token, _origin_system())
    if not user:
        try:
            ws.send(json.dumps({"type": "error", "error": "unauthorized", "message": "登录已过期，请重新登录"}, ensure_ascii=False))
        except Exception:
            pass
        return
    with _ws_lock:
        _ws_clients.add(ws)
    try:
        # 带超时接收：既响应客户端 ping，也能周期性检查连接是否已关闭，避免线程长期挂死
        while True:
            msg = ws.receive(timeout=30)
            if msg is None:
                if not getattr(ws, "connected", True):
                    break
                continue
            if isinstance(msg, (bytes, bytearray)):
                msg = msg.decode("utf-8", errors="replace")
            try:
                payload = json.loads(msg)
            except (TypeError, ValueError):
                continue
            kind = payload.get("type") if isinstance(payload, dict) else None
            if kind in ("ping", "heartbeat"):
                try:
                    ws.send(json.dumps({"type": "pong", "time": datetime.now().strftime("%H:%M:%S")}))
                except Exception:
                    break
            elif kind == "close":
                break
    except Exception:
        pass
    finally:
        with _ws_lock:
            _ws_clients.discard(ws)


def _ws_push_loop():
    """实时推送循环：单轮异常不影响后续推送，死连接逐个剔除，避免线程悄悄退出导致实时数据停更。"""
    while True:
        time.sleep(2)
        try:
            with _ws_lock:
                clients = list(_ws_clients)
            if not clients:
                # 无前端在线时清空待推送消息，避免下次登录补弹历史消息
                with _tcp_event_lock:
                    _tcp_events.clear()
                continue
            with _tcp_event_lock:
                tcp_events = list(_tcp_events)
                _tcp_events.clear()
            data = json.dumps({
                "type": "live",
                "kpi": _compute_kpi(),
                "alerts": list(ALERTS),  # 快照，避免其它线程并发增删告警时序列化异常
                "buildings": _compute_building_summary(),
                "tcpEvents": tcp_events,
                "time": datetime.now().strftime("%H:%M:%S"),
            }, ensure_ascii=False)
            dead = []
            for ws in clients:
                try:
                    ws.send(data)
                except Exception:
                    dead.append(ws)
            if dead:
                with _ws_lock:
                    for ws in dead:
                        _ws_clients.discard(ws)
        except Exception as e:
            print(f"[WS] 推送异常（已忽略，下一轮继续）：{e}", flush=True)

# ── TCP 监听 ──
# 设备/网关统一通过这一个 TCP 端口接入，支持多台设备同时在线。
# 报文格式：一行一个 JSON（NDJSON）；也兼容不带换行、首尾相连的 JSON。
#   {"type":"hello","source":"A座网关","roomId":"A-101"}
#   {"type":"ping"}
#   {"type":"telemetry","roomId":"A-101","temp":24.6,"humidity":52,"co2":620,"power":1.2}
#   {"type":"alert","roomId":"A-101","alertType":"跌倒","level":"紧急"}
#   {"data":{"detail":"人员#3 SOS 倒计时结束","title":"紧急呼叫"}}   # 兼容旧格式
# 注：V3.4 起，以上所有告警报文（含 App 告警、旧格式、通用传感器、火焰探测器）统一归类到 INGEST_ALERT_ROOM_ID（默认 A-304）。
TCP_INGEST_HOST = os.environ.get("TCP_INGEST_HOST", "0.0.0.0")
TCP_INGEST_PORT = int(os.environ.get("TCP_INGEST_PORT", "8888"))
TCP_IDLE_TIMEOUT = float(os.environ.get("TCP_IDLE_TIMEOUT", "180"))
TCP_ALERT_DEDUP_SECONDS = float(os.environ.get("TCP_ALERT_DEDUP_SECONDS", "10"))
# V3.4 接收告警统一归属：8888 端口收到的所有告警报文（App 告警、旧格式 SOS/跌倒/工单、通用传感器、火焰探测器）
# 一律归类到该房间，不再采用报文自带的 roomId、人员编号映射或默认 A-101。可用环境变量覆盖。
INGEST_ALERT_ROOM_ID = os.environ.get("INGEST_ALERT_ROOM_ID", "A-304").strip().upper() or "A-304"
TCP_MAX_BUFFER = 1024 * 1024
TCP_GATEWAY_HOSTS = [h.strip() for h in os.environ.get("TCP_GATEWAY_HOSTS", "192.168.1.3,192.168.1.104").split(",") if h.strip()]

_ingest_lock = threading.Lock()
_ingest_clients = {}
_ingest_stats = {"messages": 0, "telemetry": 0, "alerts": 0, "errors": 0, "lastAt": "", "lastError": ""}
_alert_dedup = {}
_tcp_ready = threading.Event()
_raw_log = []  # 最近 20 条原始 TCP 数据
_msg_lock = threading.Lock()
_tcp_event_lock = threading.Lock()
_tcp_events = []  # 待通过 WebSocket 推送到前端的消息弹窗事件
_door_state_last = {}  # 门磁状态去抖：room_id -> (state, ts)
# 仅这几类关键消息弹窗提示，避免遥测/连接日志频繁刷屏
_TCP_POPUP_KEYWORDS = ("跳过重复", "告警", "未匹配", "错误：")
_DOOR_OPEN_WORDS = ("门开", "开门", "已开", "打开", "开启", "open")
_DOOR_CLOSE_WORDS = ("门关", "关门", "已关", "关闭", "closed", "close")
_DOOR_HINT_WORDS = ("门磁", "门开", "门关", "开门", "关门", "door", "magnet", "mc")
_DOOR_STATUS_KEYS = ("door", "mc", "magnet", "door_status", "doorstatus", "doorstate", "mc_status")


def _is_tcp_popup(text):
    if text.startswith(("断开", "新连接", "<<<", "正在启动", "监听已启动")):
        return False
    return any(k in text for k in _TCP_POPUP_KEYWORDS)


def _process_door_magnet(msg):
    """识别门磁开关报文，推送「304房间 老人46 门开/门关」消息弹窗事件。
    兼容旧格式 data.detail、通用 datas.mc 以及英文 door/open/close 字段。"""
    if not isinstance(msg, dict):
        return False
    nested = msg.get("data") if isinstance(msg.get("data"), dict) else None
    if nested is None and isinstance(msg.get("datas"), dict):
        nested = msg.get("datas")
    containers = [msg] + ([nested] if isinstance(nested, dict) else [])

    parts = []
    status_hint = None
    for container in containers:
        for key, value in container.items():
            kl = str(key).lower()
            parts.append(kl)
            if isinstance(value, (str, int, float)):
                parts.append(str(value).lower())
            if kl in _DOOR_STATUS_KEYS and isinstance(value, (str, int, float)):
                sv = str(value).strip().lower()
                if sv in ("1", "open", "on", "门开", "开门"):
                    status_hint = "open"
                elif sv in ("0", "close", "closed", "off", "门关", "关门"):
                    status_hint = "close"
    blob = " ".join(parts)
    # 「超时警报 / 老人长时未回归」属于需要全屏紧急警报的持续异常，不走门开/门关轻提示
    if any(k in blob for k in ("未回归", "长时未归", "长时间未归", "超时警报", "超时告警")):
        return False
    if not any(h in blob for h in _DOOR_HINT_WORDS):
        return False

    state = None
    # 兼容设备「er 0 → 1」「由 0 变为 1」这类数值变化描述（门磁对应 er 字段）
    er_open = re.search(r"(?:由|从)\s*0\s*(?:变为|变成|变到|→|->)\s*1|\ber\s*0\s*(?:→|->|变为|变成)\s*1", blob)
    er_close = re.search(r"(?:由|从)\s*1\s*(?:变为|变成|变到|→|->)\s*0|\ber\s*1\s*(?:→|->|变为|变成)\s*0", blob)
    if any(w in blob for w in _DOOR_OPEN_WORDS) or er_open:
        state = "open"
    elif any(w in blob for w in _DOOR_CLOSE_WORDS) or er_close:
        state = "close"
    else:
        state = status_hint
    if not state:
        return False

    room = _find_room(_ingest_alert_room_id()) or _find_room("A-304")
    if not room:
        return False
    residents = room.get("residents") or []
    resident_name = str(residents[0].get("name") or "") if residents else ""
    short = re.sub(r"^[A-Za-z]-", "", str(room.get("number") or room.get("id") or ""))
    state_cn = "门开" if state == "open" else "门关"
    text = f"{short}房间 " + (f"{resident_name} " if resident_name else "") + state_cn

    now_ts = time.time()
    with _msg_lock:
        last = _door_state_last.get(room["id"])
        if last and last[0] == state and now_ts - last[1] < 2:
            return True
        _door_state_last[room["id"]] = (state, now_ts)
    with _tcp_event_lock:
        _tcp_events.append({
            "time": datetime.now().strftime("%H:%M:%S"),
            "text": text,
            "kind": "door",
            "state": state,
            "roomId": room["id"],
            "resident": resident_name,
        })
        if len(_tcp_events) > 20:
            del _tcp_events[:len(_tcp_events) - 20]
    _ingest_log(f"门磁状态：{text}")
    return True


def _ingest_log(text):
    line = f"[TCP] {text}"
    print(line, flush=True)
    if _is_tcp_popup(text):
        with _tcp_event_lock:
            _tcp_events.append({
                "time": datetime.now().strftime("%H:%M:%S"),
                "text": line[:300],
            })
            if len(_tcp_events) > 20:
                del _tcp_events[:len(_tcp_events) - 20]


def _client_label(client):
    if not client:
        return "unknown"
    return client.get("name") or client.get("peer") or "unknown"


def _record_error(client, err):
    with _ingest_lock:
        _ingest_stats["errors"] += 1
        _ingest_stats["lastError"] = str(err)[:200]
        if client:
            client["errors"] += 1
            client["lastError"] = str(err)[:200]
    _ingest_log(f"错误：{err}")


def _send_json(conn, payload):
    if not conn:
        return
    try:
        conn.sendall((json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8"))
    except OSError:
        pass


def _extract_json_objects(buf):
    """从缓冲区提取完整的顶层 JSON 对象，返回 (对象列表, 未完成片段)。"""
    objects = []
    depth = 0
    start = -1
    in_string = False
    escaped = False
    for i, ch in enumerate(buf):
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            if depth > 0:
                in_string = True
        elif ch == "{":
            if depth == 0:
                start = i
            depth += 1
        elif ch == "}" and depth > 0:
            depth -= 1
            if depth == 0 and start >= 0:
                try:
                    obj = json.loads(buf[start:i + 1])
                    if isinstance(obj, dict):
                        objects.append(obj)
                except json.JSONDecodeError as e:
                    _record_error(None, f"JSON 解析失败: {e}")
                start = -1
    rest = buf[start:] if depth > 0 and start >= 0 else ""
    return objects, rest


def _drain_tcp_buffer(buf, client, conn):
    """按换行优先、其次按花括号配平，尽量解析出所有完整消息。"""
    while "\n" in buf:
        line, buf = buf.split("\n", 1)
        line = line.strip().rstrip("\r")
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            # 不是标准单行 JSON，交回配平解析，避免拆坏跨行对象
            buf = line + "\n" + buf
            break
        if isinstance(msg, dict):
            _dispatch_tcp_msg(msg, client, conn)
        else:
            _record_error(client, "消息不是 JSON 对象")

    objects, rest = _extract_json_objects(buf)
    for msg in objects:
        _dispatch_tcp_msg(msg, client, conn)
    return rest


def _handle_tcp_client(conn, addr):
    peer = f"{addr[0]}:{addr[1]}"
    client = {
        "peer": peer, "name": "", "roomId": "",
        "connectedAt": datetime.now().strftime("%H:%M:%S"),
        "lastSeen": time.time(), "messages": 0, "errors": 0,
        "bytes": 0, "lastPayload": "", "lastError": "",
        # 保存连接句柄，供「后端主动发送」向已接入设备回发数据（/api/outbound/* 使用）
        "conn": conn,
    }
    with _ingest_lock:
        _ingest_clients[peer] = client
    _ingest_log(f"新连接 {peer}")
    conn.settimeout(1.0)
    # 开启 TCP keepalive，设备异常掉线时能较快回收连接
    try:
        conn.setsockopt(_socket.SOL_SOCKET, _socket.SO_KEEPALIVE, 1)
        if hasattr(_socket, "SIO_KEEPALIVE_VALS"):
            conn.ioctl(_socket.SIO_KEEPALIVE_VALS, (1, 30000, 5000))
    except OSError:
        pass
    buf = ""
    try:
        while True:
            try:
                chunk = conn.recv(4096)
            except _socket.timeout:
                if time.time() - client["lastSeen"] > TCP_IDLE_TIMEOUT:
                    _ingest_log(f"{peer} 空闲超时，断开")
                    break
                continue
            if not chunk:
                break
            client["lastSeen"] = time.time()
            client["bytes"] += len(chunk)
            decoded = chunk.decode("utf-8", errors="replace")
            _ingest_log(f"<<< {peer} RAW ({len(chunk)}B): {decoded[:500]}")
            # 保存最近 20 条原始数据到全局列表，方便排查
            with _ingest_lock:
                _raw_log.append({"peer": peer, "time": datetime.now().strftime("%H:%M:%S.%f")[:-3], "bytes": len(chunk), "data": decoded[:2000]})
                if len(_raw_log) > 20:
                    _raw_log.pop(0)
            buf += decoded
            buf = _drain_tcp_buffer(buf, client, conn)
            if len(buf) > TCP_MAX_BUFFER:
                _record_error(client, "缓冲区超过 1MB，已重置")
                buf = ""
    except (ConnectionResetError, ConnectionAbortedError):
        _ingest_log(f"{peer} 客户端主动断开")
    except OSError as e:
        _record_error(client, f"连接异常: {e}")
    finally:
        try:
            conn.close()
        except OSError:
            pass
        with _ingest_lock:
            _ingest_clients.pop(peer, None)
        _ingest_log(f"断开 {peer}（收到 {client['messages']} 条，错误 {client['errors']} 次）")


def _tcp_listener(host, port):
    _ingest_log(f"正在启动监听 {host}:{port} ...")
    server = _socket.socket(_socket.AF_INET, _socket.SOCK_STREAM)
    server.setsockopt(_socket.SOL_SOCKET, _socket.SO_REUSEADDR, 1)
    try:
        server.bind((host, port))
    except OSError as e:
        _ingest_log(f"端口 {port} 被占用：{e}")
        return
    server.listen(50)
    server.settimeout(1)
    _tcp_ready.set()
    _ingest_log(f"监听已启动 {host}:{port}（支持多设备并发连接）")
    while True:
        try:
            conn, addr = server.accept()
        except _socket.timeout:
            continue
        except OSError as e:
            _ingest_log(f"accept 异常：{e}")
            time.sleep(0.5)
            continue
        threading.Thread(target=_handle_tcp_client, args=(conn, addr), daemon=True).start()

def _process_tcp_msg(msg, addr):
    """兼容旧调用（调试端点/网关拉取）：按 data.detail 识别 SOS / 求助 / 跌倒等。"""
    if not isinstance(msg, dict):
        return None
    data = msg.get("data")
    if not isinstance(data, dict):
        return None
    detail = str(data.get("detail", "") or "")
    title = str(data.get("title", "") or "")
    if not detail and not title:
        return None
    client = {"peer": f"{addr[0]}:{addr[1]}", "name": "", "roomId": ""} if addr else None

    # V3.4：接收到的告警统一归类到 304 房间（A-304），不再按报文 roomId / 人员编号分散归属
    room_id = _ingest_alert_room_id()

    # 长时未回归按房间固定键去重，避免报文内变化的时间戳绕过 10 秒去重导致紧急弹窗刷屏
    if any(k in detail or k in title for k in ("未回归", "长时未归", "长时间未归", "超时警报", "超时告警")):
        dedup_key = f"long-absence|{room_id}"
    else:
        dedup_key = f"{_client_label(client)}|{room_id}|{title or detail[:20]}"
    now_ts = time.time()
    with _msg_lock:
        if now_ts - _alert_dedup.get(dedup_key, 0) < TCP_ALERT_DEDUP_SECONDS:
            _ingest_log(f"跳过重复：{dedup_key}")
            return None
        _alert_dedup[dedup_key] = now_ts

    alert_type = None
    if any(k in detail or k in title for k in ("未回归", "长时未归", "长时间未归", "超时警报", "超时告警")):
        alert_type = "老人长时未回归告警"
    elif "SOS" in detail or "倒计时" in detail or data.get("kind") == "sos":
        alert_type = "紧急呼叫"
    elif "求助" in detail or "求助" in title or data.get("type") == "求助":
        alert_type = "紧急求助"
    elif "跌倒" in detail:
        alert_type = "跌倒告警"
    elif "冲突" in detail or "打斗" in detail or "推搡" in detail:
        alert_type = "安全告警"
    elif "工单" in detail or data.get("type") == "SOS 求助":
        alert_type = "工单告警"

    if not alert_type:
        _ingest_log(f"旧格式消息未匹配告警类型：{detail[:60]}")
        return None

    with data_lock:
        alert = _create_alert_internal(room_id, alert_type, "紧急", detail[:60],
                                       extra={"origin": "tcp-legacy", "device": _client_label(client)})
    with _ingest_lock:
        _ingest_stats["alerts"] += 1
    _ingest_log(f"告警 {alert['id']} {room_id} {alert_type} <- {title or detail[:40]}")
    return alert


def _find_room(room_id):
    if not room_id:
        return None
    target = str(room_id).strip().upper()
    for room in ROOMS:
        if str(room.get("id", "")).upper() == target or str(room.get("number", "")).upper() == target:
            return room
    return None


def _ingest_alert_room_id():
    """接收告警统一归属房间（默认 A-304，可用 INGEST_ALERT_ROOM_ID 覆盖）。
    配置的房间不存在时回退 A-101，保证收到的告警不丢。"""
    room = _find_room(INGEST_ALERT_ROOM_ID)
    if room:
        return room["id"]
    _ingest_log(f"告警归属房间 {INGEST_ALERT_ROOM_ID} 不存在，回退 A-101")
    fallback = _find_room("A-101")
    if fallback:
        return fallback["id"]
    return ROOMS[0]["id"] if ROOMS else INGEST_ALERT_ROOM_ID


def _resident_room_ids():
    return sorted({r["id"] for r in ROOMS if r.get("kind") == "resident"})


def _room_for_person(num):
    """把旧系统的人员编号稳定映射到现有的居住房间。"""
    ids = _resident_room_ids()
    if not ids:
        return "A-101"
    return ids[num % len(ids)]


def _msg_room_id(msg, client=None):
    if not isinstance(msg, dict):
        return None
    for key in ("roomId", "roomNumber", "room", "room_id", "roomNo"):
        value = msg.get(key)
        if value:
            return str(value)
    if client and client.get("roomId"):
        return client["roomId"]
    return None


def _to_float(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


_TELEMETRY_ALIASES = {
    "temp": ("temp", "temperature", "t"),
    "humidity": ("humidity", "hum", "rh"),
    "co2": ("co2", "carbondioxide"),
    "power": ("power", "kw", "watt"),
}


def _sync_telemetry_to_db(room_id, fields):
    """将遥测数据同步到 SQLite 设备表"""
    try:
        room = next((r for r in ROOMS if r["id"] == room_id), None)
        if not room:
            return
        for d_name in room.get("devices", []):
            dev_id = f"DEV-{room_id}-{d_name}"
            d_type = _device_type_map.get(d_name, "unknown")
            # 温湿度计/空气监测 → temp/humidity
            if d_type in ("temp",):
                upsert_device(dev_id, space_id=room_id, device_type=d_type,
                            online_status="online",
                            last_seen=db_now(),
                            last_value=json.dumps(fields, ensure_ascii=False),
                            source_type="real")
    except Exception as e:
        print(f"[DB] 遥测同步失败: {e}")

def _apply_telemetry(msg, room_id, client):
    payload = msg.get("telemetry") if isinstance(msg.get("telemetry"), dict) else msg
    lowered = {str(k).lower(): v for k, v in payload.items()}
    fields = {}
    for target, aliases in _TELEMETRY_ALIASES.items():
        for alias in aliases:
            if alias in lowered:
                value = _to_float(lowered[alias])
                if value is not None:
                    fields[target] = value
                break
    if not fields:
        return False

    room = _find_room(room_id)
    if not room:
        _record_error(client, f"房间不存在：{room_id}")
        return False

    if "temp" in fields:
        fields["temp"] = round(max(-20.0, min(60.0, fields["temp"])), 1)
    if "humidity" in fields:
        fields["humidity"] = round(max(0.0, min(100.0, fields["humidity"])), 1)
    if "co2" in fields:
        fields["co2"] = round(max(0.0, min(10000.0, fields["co2"])))
    if "power" in fields:
        fields["power"] = round(max(0.0, min(100.0, fields["power"])), 2)

    with data_lock:
        telemetry = room.setdefault("telemetry", {})
        telemetry.update(fields)
        room["telemetryUpdatedAt"] = datetime.now().strftime("%H:%M:%S")
        room["telemetrySource"] = _client_label(client)
        room["telemetryLive"] = True
        _sync_telemetry_to_db(room_id, fields)

    if client:
        client["roomId"] = room["id"]
    with _ingest_lock:
        _ingest_stats["telemetry"] += 1
    _ingest_log(f"遥测 {room['id']} <- {_client_label(client)} {fields}")
    return True


def _create_ingest_alert(msg, room_id, client):
    # V3.4：无论报文是否携带 roomId，收到的告警一律归类到统一房间（A-304）；room_id 仅用于日志留痕
    requested_room = room_id
    room = _find_room(_ingest_alert_room_id())
    if not room:
        _record_error(client, f"房间不存在：{_ingest_alert_room_id()}")
        return None
    alert_type = str(msg.get("alertType") or msg.get("alert_type") or msg.get("event") or msg.get("title") or "设备告警").strip()[:40] or "设备告警"
    level = str(msg.get("level") or msg.get("severity") or "一般").strip()[:20] or "一般"
    source = str(msg.get("source") or _client_label(client))[:60]
    key = f"{source}|{room['id']}|{alert_type}"
    now_ts = time.time()
    with _msg_lock:
        if now_ts - _alert_dedup.get(key, 0) < TCP_ALERT_DEDUP_SECONDS:
            _ingest_log(f"跳过重复告警：{key}")
            return None
        _alert_dedup[key] = now_ts
    with data_lock:
        alert = _create_alert_internal(room["id"], alert_type, level, source,
                                       extra={"origin": "tcp-alert", "device": _client_label(client)})
    if client:
        client["roomId"] = room["id"]
    with _ingest_lock:
        _ingest_stats["alerts"] += 1
    merged = f"（原报文房间 {requested_room} 已归并）" if requested_room and str(requested_room).strip().upper() != room["id"].upper() else ""
    _ingest_log(f"告警 {alert['id']} {room['id']} {alert_type}/{level} <- {source}{merged}")
    return alert


# ── 通用传感器字段映射 ──
_SENSOR_FIELDS = {
    "wd": "temp",       # 温度
    "sd": "humidity",   # 湿度
    "hy": "hy",         # 火烟
    "yw": "yw",         # 烟雾
    "fx": "fx",         # 风向
    "jbd": "jbd",       # 火焰探测器随附数据位，仅作遥测记录，不触发告警
}


def _process_generic_sensor(msg, client, conn):
    """处理通用传感器: {"t":4,"msgid":...,"datas":{"wd":24.67,"sd":72.99,...}}
    遥测写入全部房间。"""
    datas = msg.get("datas")
    if not isinstance(datas, dict):
        return

    telemetry_fields = {}
    alert_triggered = False
    alert_reason = []
    alarm_kind = None  # (中文告警类型, 级别, 设备名)

    # 报警位定义：hy = 火焰（火）传感器报警，yw = 烟雾传感器报警。
    # jbd 是火焰探测器随上报的数据位，并非独立紧急按钮，
    # 不得识别为紧急呼叫；仅在遥测字段中保留，不触发告警。
    _ALARM_DEFS = {
        "hy": ("火焰告警", "紧急", "火焰传感器"),
        "yw": ("烟雾告警", "紧急", "烟雾传感器"),
    }

    for raw_key, value in datas.items():
        mapped = _SENSOR_FIELDS.get(raw_key)
        if not mapped:
            continue
        val = _to_float(value)
        if val is None:
            continue

        if raw_key in _ALARM_DEFS and int(val) == 1:
            atype, alevel, adevice = _ALARM_DEFS[raw_key]
            alert_triggered = True
            if alarm_kind is None or alevel == "紧急":
                alarm_kind = (atype, alevel, adevice)
            reason = f"{adevice}报警"
            if reason not in alert_reason:
                alert_reason.append(reason)

        if raw_key == "wd":
            telemetry_fields["temp"] = round(max(-20.0, min(60.0, val)), 1)
        elif raw_key == "sd":
            telemetry_fields["humidity"] = round(max(0.0, min(100.0, val)), 1)
        else:
            telemetry_fields[mapped] = val

    if not telemetry_fields:
        return

    # ── 写入全部房间 ──
    updated = 0
    now = datetime.now().strftime("%H:%M:%S")
    with data_lock:
        for room in ROOMS:
            tel = room.setdefault("telemetry", {})
            tel.update(telemetry_fields)
            room["telemetryUpdatedAt"] = now
            room["telemetrySource"] = _client_label(client)
            room["telemetryLive"] = True
            updated += 1

    with _ingest_lock:
        _ingest_stats["telemetry"] += updated
    _ingest_log(f"遥测 ALL({updated}间) <- {_client_label(client)} {telemetry_fields}")

    if alert_triggered:
        atype, alevel, adevice = alarm_kind or ("传感器告警", "重要", "传感器")
        reason_str = "、".join(alert_reason)
        key = f"sensor|all|{'-'.join(sorted(alert_reason))}"
        now_ts = time.time()
        with _ingest_lock:
            if now_ts - _alert_dedup.get(key, 0) < TCP_ALERT_DEDUP_SECONDS:
                _ingest_log(f"跳过重复传感器告警：{key}")
            else:
                _alert_dedup[key] = now_ts
                alert_room = _ingest_alert_room_id()
                raw_bits = "、".join(f"{k}={datas.get(k)}" for k in datas if k in _ALARM_DEFS)
                source_text = f"{adevice} {_client_label(client)}（{reason_str}，{raw_bits}，msgid={msg.get('msgid', '-')}）"
                sensor_extra = {
                    "origin": "tcp-sensor",
                    "sensor": {
                        "type": "generic",
                        "from": _client_label(client),
                        "msgid": msg.get("msgid"),
                        "reason": reason_str,
                        # 烟雾/火焰等报警位及温湿度等原始读数一并带给目标设备
                        "datas": {k: datas.get(k) for k in ("wd", "sd", "hy", "yw", "fx", "jbd") if k in datas},
                    },
                }
                with data_lock:
                    alert = _create_alert_internal(alert_room, atype, alevel, source_text, extra=sensor_extra)
                _ingest_stats["alerts"] += 1
                _ingest_log(f"⚠ {atype} {alert['id']} {alert_room} <- {source_text}")

    if msg.get("ack"):
        _send_json(conn, {"type": "ack", "ok": True})


def _room_for_device(device_key):
    """device01 → A-101, device02 → A-102, ..., deviceNN → A-{100+NN}"""
    m = re.match(r"^device(\d+)$", str(device_key))
    if not m:
        return None
    num = int(m.group(1))
    return f"A-{100 + num}" if num < 100 else f"A-{num}"


def _process_flame_sensors(msg, device_keys, client, conn):
    """处理火焰探测器数据：{"device01":{node0101~04}, "device02":..., "time":"..."}"""
    processed = 0
    alerts_created = 0
    for dk in sorted(device_keys):
        nodes = msg[dk]
        if not isinstance(nodes, dict):
            continue
        room_id = _room_for_device(dk)
        room = _find_room(room_id)
        if not room:
            _ingest_log(f"火焰传感器 {dk} → {room_id} 房间不存在，遥测跳过、告警仍归类到 {_ingest_alert_room_id()}")

        temp = _to_float(nodes.get("node0101"))
        gas = _to_float(nodes.get("node0102"))
        alarm = int(nodes.get("node0103", 0) or 0)
        signal = _to_float(nodes.get("node0104"))

        # 写入遥测：温度 + 燃气浓度
        telemetry_fields = {}
        if temp is not None:
            telemetry_fields["temp"] = round(max(-20.0, min(60.0, temp)), 1)
        if gas is not None:
            telemetry_fields["co2"] = round(max(0.0, min(10000.0, gas * 100)), 1)
        if signal is not None:
            telemetry_fields["rssi"] = round(max(0.0, min(100.0, signal)), 1)

        if telemetry_fields and room:
            with data_lock:
                tel = room.setdefault("telemetry", {})
                tel.update(telemetry_fields)
                room["telemetryUpdatedAt"] = datetime.now().strftime("%H:%M:%S")
                room["telemetrySource"] = _client_label(client)
                room["telemetryLive"] = True
                _sync_telemetry_to_db(room_id, telemetry_fields)
            if client:
                client["roomId"] = room_id
            with _ingest_lock:
                _ingest_stats["telemetry"] += 1
            processed += 1

        # 告警状态 node0103 == 1 → 火警（V3.4：统一归类到 A-304，不再按设备映射房间分散）
        if alarm == 1:
            alert_room = _ingest_alert_room_id()
            key = f"flame|{alert_room}|{dk}"
            now_ts = time.time()
            with _ingest_lock:
                if now_ts - _alert_dedup.get(key, 0) < TCP_ALERT_DEDUP_SECONDS:
                    _ingest_log(f"跳过重复火焰告警：{key}")
                    continue
                _alert_dedup[key] = now_ts
            flame_extra = {
                "origin": "tcp-flame",
                "sensor": {
                    "type": "flame",
                    "device": dk,
                    "from": _client_label(client),
                    "node0101": temp,
                    "node0102": gas,
                    "node0103": alarm,
                    "node0104": signal,
                },
            }
            with data_lock:
                alert = _create_alert_internal(alert_room, "火焰告警", "紧急",
                    f"火焰探测器 {dk} 报警 (浓度 {gas or '?'})", extra=flame_extra)
            alerts_created += 1
            merged = f"（设备映射房间 {room_id} 已归并）" if room_id and room_id != alert_room else ""
            _ingest_log(f"🔥 火警 {alert['id']} {alert_room} <- {dk}{merged}")

    if msg.get("ack"):
        _send_json(conn, {"type": "ack", "ok": True, "devices": processed, "alerts": alerts_created})

    _ingest_log(f"火焰传感器 {_client_label(client)}: {processed} 遥测 {alerts_created} 告警")


def _dispatch_tcp_msg(msg, client, conn=None):
    if not isinstance(msg, dict):
        _record_error(client, "消息不是 JSON 对象")
        return
    now_ts = time.time()
    with _ingest_lock:
        _ingest_stats["messages"] += 1
        _ingest_stats["lastAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if client:
            client["messages"] += 1
            client["lastSeen"] = now_ts
            try:
                client["lastPayload"] = json.dumps(msg, ensure_ascii=False)[:200]
            except (TypeError, ValueError):
                client["lastPayload"] = ""

    if _process_door_magnet(msg):
        return

    kind = str(msg.get("type") or msg.get("kind") or "").strip().lower()

    if kind in ("hello", "register"):
        name = str(msg.get("source") or msg.get("name") or msg.get("device") or "").strip()
        room_id = _msg_room_id(msg)
        if client:
            if name:
                client["name"] = name[:60]
            if room_id:
                client["roomId"] = room_id
        _send_json(conn, {
            "type": "hello_ack", "ok": True, "source": _client_label(client),
            "roomId": (client or {}).get("roomId", ""), "time": datetime.now().strftime("%H:%M:%S"),
        })
        _ingest_log(f"握手 {_client_label(client)} room={client.get('roomId', '') if client else ''}")
        return

    if kind in ("ping", "heartbeat"):
        _send_json(conn, {"type": "pong", "time": datetime.now().strftime("%H:%M:%S")})
        return

    if isinstance(msg.get("data"), dict) and ("detail" in msg["data"] or "title" in msg["data"]):
        alert = _process_tcp_msg(msg, None)
        if alert and msg.get("ack"):
            _send_json(conn, {"type": "ack", "ok": True, "alertId": alert["id"]})
        return

    room_id = _msg_room_id(msg, client)
    telemetry_payload = msg
    if not any(k in msg for k in ("temp", "temperature", "humidity", "hum", "co2", "power")) and isinstance(msg.get("data"), dict):
        if any(k in msg["data"] for k in ("temp", "temperature", "humidity", "co2", "power")):
            telemetry_payload = msg["data"]
            room_id = room_id or _msg_room_id(msg["data"], client)

    is_alert = kind in ("alert", "alarm", "sos", "event") or bool(msg.get("alertType") or msg.get("alert_type") or msg.get("severity"))
    if is_alert:
        alert = _create_ingest_alert(msg, room_id, client)
        if alert and msg.get("ack"):
            _send_json(conn, {"type": "ack", "ok": True, "alertId": alert["id"]})
        return

    is_telemetry = kind in ("telemetry", "metric", "metrics", "data") or any(
        k in telemetry_payload for k in ("temp", "temperature", "humidity", "hum", "co2", "power")
    )
    if is_telemetry:
        if not _apply_telemetry(telemetry_payload, room_id, client):
            _record_error(client, f"遥测缺少房间号或房间不存在：{room_id or '未提供'}")
        elif msg.get("ack"):
            _send_json(conn, {"type": "ack", "ok": True})
        return

    # ── 通用传感器格式: {"t":4,"msgid":...,"datas":{"wd":24.67,"sd":72.99,"hy":0,"yw":0,...}} ──
    if isinstance(msg.get("datas"), dict) and msg.get("t") is not None:
        _process_generic_sensor(msg, client, conn)
        return

    # ── 火焰传感器格式：{"device01":{"node0101":24.6,...}, "device02":{...}, "time":"..."} ──
    device_keys = [k for k in msg if re.match(r"^device\d+$", str(k))]
    if device_keys and all(isinstance(msg[k], dict) for k in device_keys):
        _process_flame_sensors(msg, device_keys, client, conn)
        return

    # ── APP 操作事件：{"type":"app.action", ...} → 仅应答，不存储 ──
    if kind == "app.action":
        if msg.get("ack"):
            _send_json(conn, {"type": "ack", "ok": True})
        return

    if room_id and _find_room(room_id):
        _record_error(client, f"未知消息类型：{kind or '无 type'}")
    else:
        _record_error(client, f"未知消息类型且缺少有效房间号：{kind or '无 type'}")

def _create_alert_internal(room_id, alert_type, level, source, extra=None):
    aid = _next_alert_id()
    alert = {"id": aid, "roomId": room_id, "roomNumber": room_id, "type": alert_type, "level": level, "status": "待处置", "source": source, "time": datetime.now().strftime("%H:%M"), "handler": "系统自动"}
    ALERTS.append(alert)
    # ── 同步写入 SQLite 事件表 ──
    _persist_alert_event(aid, room_id, alert_type, level, source)
    # ── 按「后端发送设置」把收到的告警（烟雾/火焰/跌倒/呼叫等）一并转发给目标设备 ──
    _schedule_alarm_forward(alert, extra)
    return alert

def _alert_type_to_event_type(alert_type):
    """中文告警类型 → 英文字段名"""
    mapping = {
        "紧急呼叫": "sos", "紧急求助": "sos", "跌倒告警": "fall",
        "安全告警": "security", "工单告警": "workorder",
        "老人长时未回归告警": "absence",
        "火焰告警": "fire", "烟雾告警": "smoke", "烟雾报警": "smoke", "烟感": "smoke",
        "传感器告警": "sensor",
    }
    for k, v in mapping.items():
        if k in alert_type:
            return v
    return "other"

def _alert_level_to_risk(level):
    return "critical" if level == "紧急" else "important"

def _persist_alert_event(aid, room_id, alert_type, level, source, ev_source="tcp"):
    try:
        # 找房间对应的居民
        room = next((r for r in ROOMS if r["id"] == room_id), None)
        resident_id = room["residents"][0]["id"] if room and room.get("residents") else None
        create_event(
            event_id=aid,
            resident_id=resident_id,
            space_id=room_id,
            event_type=_alert_type_to_event_type(alert_type),
            risk_level=_alert_level_to_risk(level),
            source=ev_source,
            detail=f"{alert_type}: {source[:100]}",
            properties=json.dumps({
                "alertType": alert_type, "level": level, "source": source,
                "handler": "系统自动",
            }, ensure_ascii=False),
            status="pending",
        )
        # 时间线首条：事件创建
        add_event_action(
            action_id=f"{aid}-ACT-0",
            event_id=aid,
            actor_name="系统",
            action_type="created",
            detail=f"事件创建：{alert_type} · 来源 {source[:80]}",
        )
    except Exception as e:
        print(f"[DB] 告警持久化失败: {e}")


def _record_event_action(event_id, actor, action_type, detail, result=""):
    """安全地追加一条事件处理动作（时间线）。事件不存在时静默跳过。"""
    try:
        if not get_event(event_id):
            return
        with _ingest_lock:
            seq = len(get_event_actions(event_id))
        add_event_action(
            action_id=f"{event_id}-ACT-{seq}",
            event_id=event_id,
            actor_name=actor,
            action_type=action_type,
            detail=detail,
            result=result,
        )
    except Exception as e:
        print(f"[DB] 事件动作记录失败: {e}")

# ── TCP Client：主动连接网关（网关是 TCP Server，需要 client 去拉数据）──
def _tcp_gateway_connector(host, port):
    """后台线程：每隔 2 秒主动连接一次网关 TCP Server 拉取数据"""
    while True:
        try:
            s = _socket.socket(_socket.AF_INET, _socket.SOCK_STREAM)
            s.settimeout(3)
            s.connect((host, port))
            time.sleep(0.3)
            chunks = []
            while True:
                try:
                    d = s.recv(4096)
                    if not d: break
                    chunks.append(d)
                except _socket.timeout:
                    if chunks: break
                    raise
            s.close()
            if chunks:
                raw = b"".join(chunks).decode("utf-8", errors="replace")
                _ingest_log(f"网关 {host}:{port} 拉取 {len(raw)}B RAW: {raw[:300]}")
                with _ingest_lock:
                    _raw_log.append({"peer": f"gw:{host}:{port}", "time": datetime.now().strftime("%H:%M:%S.%f")[:-3], "bytes": len(raw), "data": raw[:2000]})
                    if len(_raw_log) > 20:
                        _raw_log.pop(0)
                client = {
                    "peer": f"{host}:{port}", "name": f"网关 {host}", "roomId": "",
                    "lastSeen": time.time(), "messages": 0, "errors": 0,
                }
                _drain_tcp_buffer(raw, client, None)
        except (ConnectionRefusedError, TimeoutError, ConnectionResetError, OSError):
            pass  # 网关没就绪，静默重试
        time.sleep(2)

# ── 设备在线状态播种（保证设备图层/悬浮窗有在线/离线与最后上报时间）──
def _seed_device_status():
    try:
        devs = get_devices()
        now = datetime.now()
        n = 0
        for d in devs:
            if d.get("online_status") not in (None, "unknown") and d.get("last_seen"):
                continue
            h = _hash_text(d["device_id"])
            if h % 100 >= 8:
                status = "online"
                last = now - timedelta(seconds=h % 120)
            else:
                status = "offline"
                last = now - timedelta(minutes=30 + h % 240)
            upsert_device(d["device_id"], online_status=status,
                          last_seen=last.strftime("%Y-%m-%d %H:%M:%S"))
            n += 1
        if n:
            print(f"[DB] 设备状态播种 {n} 台", flush=True)
    except Exception as e:
        print(f"[DB] 设备状态播种失败: {e}", flush=True)

# ── 基线告警落库（保证重启后历史事件留存，验收用例7）──
_STATUS_TO_EVENT = {"待处置": "pending", "已派单": "dispatched", "处理中": "processing", "待复核": "reviewing", "已闭环": "closed"}
def _persist_baseline_alerts():
    try:
        n = 0
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        for a in list(ALERTS):
            if get_event(a["id"]):
                # 刷新演示基线事件时间戳并纠正 source，保证"今日/近7天"热力窗口有数据且标识为模拟
                update_event(a["id"], created_at=now_str, source="simulated")
                continue
            _persist_alert_event(a["id"], a["roomId"], a["type"], a["level"], a.get("source", "基线"), ev_source="simulated")
            update_event(a["id"], status=_STATUS_TO_EVENT.get(a.get("status"), "pending"), created_at=now_str)
            n += 1
        if n:
            print(f"[DB] 基线告警落库 {n} 条", flush=True)
    except Exception as e:
        print(f"[DB] 基线告警落库失败: {e}", flush=True)

# ── 演示护理任务（首次启动且任务表为空时写入）──
def _seed_demo_tasks():
    try:
        if get_tasks(limit=1):
            return
        base = [
            ("协助进餐", "护理", "张护士", "pending", -2),
            ("翻身拍背", "护理", "李护工", "processing", 1),
            ("血糖测量", "护士", "王护士", "pending", -1),
            ("认知训练", "康复", "赵老师", "completed", -1),
            ("服药提醒", "护士", "李护工", "processing", 2),
            ("康复步行", "康复", "赵老师", "pending", 3),
            ("血压监测", "护士", "王护士", "pending", -3),
            ("协助洗浴", "护理", "张护士", "pending", 4),
            ("翻身拍背", "护理", "李护工", "pending", -4),
            ("营养配餐", "餐饮", "食堂", "completed", -2),
            ("巡房检查", "护理", "张护士", "processing", 1),
            ("褥疮护理", "护理", "李护工", "pending", -1),
            ("口腔护理", "护理", "陈护工", "pending", 2),
            ("情绪安抚", "照护", "刘社工", "pending", -2),
            ("康复理疗", "康复", "赵老师", "processing", 3),
            ("血糖复测", "护士", "王护士", "completed", -3),
            ("夜间巡视", "护理", "李护工", "pending", 5),
            ("饮水提醒", "护理", "张护士", "pending", 1),
            ("体征记录", "护士", "王护士", "pending", -1),
            ("协助如厕", "护理", "陈护工", "processing", 2),
        ]
        care_rooms = sorted([r for r in ROOMS if r.get("residents")], key=lambda r: r["id"])
        if not care_rooms:
            return
        now = datetime.now()
        count = 0
        target = min(48, len(care_rooms))
        for i in range(target):
            # 步进 7 + 跨楼栋分布，保证每个楼栋/楼层都有一些任务
            room = care_rooms[(i * 7) % len(care_rooms)]
            task_type, dept, name, status, due_offset = base[i % len(base)]
            due_at = (now + timedelta(hours=due_offset)).strftime("%Y-%m-%d %H:%M:%S")
            resident_id = room["residents"][0]["id"] if room.get("residents") else None
            upsert_task(
                f"TSK-SEED-{i+1:02d}",
                space_id=room["id"],
                resident_id=resident_id,
                task_type=task_type,
                description=f"{task_type}（{dept}）",
                assignee_id=f"STAFF-{dept}",
                assignee_name=name,
                due_at=due_at,
                status=status,
            )
            count += 1
        print(f"[DB] 已写入 {count} 条演示护理任务", flush=True)
    except Exception as e:
        print(f"[DB] 演示护理任务写入失败: {e}", flush=True)

def _restore_recent_tcp_alerts():
    """后端重启后内存告警列表会清空：把事件库里「今天产生且未闭环」的 TCP 实时告警恢复到内存，
    保证界面 /api/alerts 与 events 表一致（例如刚收到的烟雾告警不会因重启消失）。"""
    try:
        today = datetime.now().strftime("%Y-%m-%d")
        rows = get_events(limit=500)
    except Exception as e:
        print(f"[ALERT] 读取历史实时告警失败: {e}", flush=True)
        return
    type_cn = {
        "sos": "紧急呼叫", "fall": "跌倒告警", "security": "安全告警", "workorder": "工单告警",
        "fire": "火焰告警", "smoke": "烟雾告警", "sensor": "传感器告警", "other": "告警",
    }
    status_cn = {"pending": "待处置", "dispatched": "已派单", "processing": "处理中",
                 "reviewing": "待复核", "closed": "已闭环"}
    risk_cn = {"critical": "紧急", "important": "重要"}
    existing = {a.get("id") for a in ALERTS}
    restored = []
    for ev in rows:
        eid = ev.get("event_id") or ""
        if not re.match(r"^AL-\d+$", eid) or eid in existing:
            continue
        if ev.get("source") != "tcp" or ev.get("status") == "closed":
            continue
        created = ev.get("created_at") or ""
        if not created.startswith(today):
            continue
        props = {}
        try:
            props = json.loads(ev.get("properties") or "{}")
        except Exception:
            props = {}
        detail = ev.get("detail") or ""
        atype = props.get("alertType") or type_cn.get(ev.get("event_type"), "告警")
        level = props.get("level") or risk_cn.get(ev.get("risk_level"), "重要")
        src = props.get("source") or (detail.split(": ", 1)[1] if ": " in detail else detail)
        restored.append({
            "id": eid,
            "roomId": ev.get("space_id"),
            "roomNumber": ev.get("space_id"),
            "type": atype,
            "level": level,
            "source": src,
            "status": status_cn.get(ev.get("status"), "待处置"),
            "handler": props.get("handler", "系统自动"),
            "time": created[11:16] if len(created) >= 16 else "",
        })
    restored.sort(key=lambda a: int(a["id"].split("-")[1]))
    ALERTS.extend(restored)
    if restored:
        print(f"[ALERT] 已从事件库恢复今日未闭环实时告警 {len(restored)} 条: {', '.join(a['id'] for a in restored)}", flush=True)


# ── 启动 ──
if __name__ == "__main__":
    _generate_data()
    _build_module_data()
    _migrate_to_db()
    _seed_device_status()
    _persist_baseline_alerts()
    _restore_recent_tcp_alerts()
    _seed_demo_tasks()
    scheduler = BackgroundScheduler()
    scheduler.start()
    _ws_thread = threading.Thread(target=_ws_push_loop, daemon=True)
    _ws_thread.start()
    # TCP Server：接收多台设备/网关主动推送
    _tcp_thread = threading.Thread(target=_tcp_listener, args=(TCP_INGEST_HOST, TCP_INGEST_PORT), daemon=True)
    _tcp_thread.start()
    # TCP Client：可选，主动拉取网关数据（TCP_GATEWAY_HOSTS 为空则关闭）
    for host in TCP_GATEWAY_HOSTS:
        t = threading.Thread(target=_tcp_gateway_connector, args=(host, TCP_INGEST_PORT), daemon=True)
        t.start()
    print("=" * 50)
    print(f"馨福颐养 · 后端  HTTP:5000  WS:5000/ws  TCP Server:{TCP_INGEST_PORT}")
    print(f"TCP 网关拉取：{', '.join(TCP_GATEWAY_HOSTS) if TCP_GATEWAY_HOSTS else '未启用'}")
    print("=" * 50)
    app.run(host="0.0.0.0", port=5000, debug=False, threaded=True)