# -*- coding: utf-8 -*-
"""馨福颐养 · SQLite 持久化数据库层
表: spaces, devices, residents, events, care_tasks, event_actions, risk_statistics
"""

import sqlite3, json, os, threading, time
from datetime import datetime
from pathlib import Path

DB_PATH = Path(__file__).parent / "data" / "ylsq.db"
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

_lock = threading.Lock()
_BUSY_TIMEOUT_MS = 10000


class _SafeConnection(sqlite3.Connection):
    """执行失败时立即回滚并关闭连接，避免异常路径把写锁一直攥在手里导致 database is locked。"""

    def _abort(self):
        try:
            self.rollback()
        except sqlite3.Error:
            pass
        try:
            self.close()
        except sqlite3.Error:
            pass

    def execute(self, sql, parameters=(), /):
        try:
            return super().execute(sql, parameters)
        except sqlite3.Error:
            self._abort()
            raise

    def commit(self):
        try:
            return super().commit()
        except sqlite3.Error:
            self._abort()
            raise


# ── 连接管理 ──
def get_db(safe=True):
    if safe:
        conn = sqlite3.connect(str(DB_PATH), timeout=_BUSY_TIMEOUT_MS / 1000, factory=_SafeConnection)
    else:
        conn = sqlite3.connect(str(DB_PATH), timeout=_BUSY_TIMEOUT_MS / 1000)
    conn.row_factory = sqlite3.Row
    conn.execute(f"PRAGMA busy_timeout={_BUSY_TIMEOUT_MS}")
    conn.execute("PRAGMA foreign_keys=ON")
    # journal_mode 是持久化设置，已为 WAL 时不再重复切换（切换需要独占锁，并发下会报 database is locked）
    try:
        mode = sqlite3.Connection.execute(conn, "PRAGMA journal_mode").fetchone()
        if not mode or str(mode[0]).lower() != "wal":
            sqlite3.Connection.execute(conn, "PRAGMA journal_mode=WAL")
    except sqlite3.Error:
        pass
    return conn

# ── 建表 ──
SCHEMA = """
CREATE TABLE IF NOT EXISTS spaces (
    space_id    TEXT PRIMARY KEY,
    parent_id   TEXT,
    space_type  TEXT NOT NULL DEFAULT 'room',
    name        TEXT NOT NULL,
    short_name  TEXT,
    building_id TEXT,
    floor       INTEGER,
    room_number TEXT,
    coordinates TEXT,  -- JSON {x,z,width,depth}
    kind        TEXT,
    care_category TEXT DEFAULT 'public',  -- self/dependent/public
    care_category_label TEXT,
    area        REAL,
    capacity    INTEGER DEFAULT 0,
    beds        INTEGER DEFAULT 0,
    properties  TEXT DEFAULT '{}',  -- JSON extra properties
    x           REAL,
    z           REAL,
    width       REAL,
    depth       REAL,
    source      TEXT DEFAULT 'simulated',  -- real/simulated/test (legacy name for data_source)
    data_source TEXT DEFAULT 'simulated',
    created_at  TEXT DEFAULT (datetime('now','localtime')),
    updated_at  TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS devices (
    device_id   TEXT PRIMARY KEY,
    space_id    TEXT NOT NULL,
    device_type TEXT NOT NULL,
    name        TEXT,
    online_status TEXT DEFAULT 'unknown',
    last_seen   TEXT,
    last_value  TEXT DEFAULT '{}',
    telemetry   TEXT DEFAULT '{}',
    properties  TEXT DEFAULT '{}',
    source_type TEXT DEFAULT 'simulated',
    created_at  TEXT DEFAULT (datetime('now','localtime')),
    updated_at  TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (space_id) REFERENCES spaces(space_id)
);

CREATE TABLE IF NOT EXISTS residents (
    resident_id TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    gender      TEXT,
    age         INTEGER,
    care_level  TEXT,  -- 自理/半自理/全护理/认知照护
    care_category TEXT DEFAULT 'self',  -- self/dependent
    space_id    TEXT,
    bed         TEXT,
    move_in     TEXT,
    contact     TEXT,
    tags        TEXT DEFAULT '[]',  -- JSON array
    privacy_mode TEXT DEFAULT 'normal',
    data_source TEXT DEFAULT 'simulated',
    created_at  TEXT DEFAULT (datetime('now','localtime')),
    updated_at  TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (space_id) REFERENCES spaces(space_id)
);

CREATE TABLE IF NOT EXISTS events (
    event_id     TEXT PRIMARY KEY,
    resident_id  TEXT,
    space_id     TEXT NOT NULL,
    device_id    TEXT,
    event_type   TEXT NOT NULL,
    risk_level   TEXT DEFAULT 'normal',
    source       TEXT,
    confidence   REAL,
    detail       TEXT,
    properties   TEXT DEFAULT '{}',
    status       TEXT DEFAULT 'pending',
    created_at   TEXT DEFAULT (datetime('now','localtime')),
    updated_at   TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (space_id) REFERENCES spaces(space_id)
);

CREATE TABLE IF NOT EXISTS care_tasks (
    task_id      TEXT PRIMARY KEY,
    event_id     TEXT,
    resident_id  TEXT,
    space_id     TEXT NOT NULL,
    task_type    TEXT DEFAULT 'routine',  -- routine/alert/followup/other
    description  TEXT,
    assignee_id  TEXT,
    assignee_name TEXT,
    due_at       TEXT,
    status       TEXT DEFAULT 'pending',  -- pending/dispatched/processing/reviewing/closed
    created_at   TEXT DEFAULT (datetime('now','localtime')),
    updated_at   TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (space_id) REFERENCES spaces(space_id)
);

CREATE TABLE IF NOT EXISTS event_actions (
    action_id    TEXT PRIMARY KEY,
    event_id     TEXT NOT NULL,
    actor_id     TEXT,
    actor_name   TEXT,
    action_type  TEXT NOT NULL,  -- created/dispatched/accepted/processed/reviewed/closed/comment
    result       TEXT,
    detail       TEXT,
    created_at   TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (event_id) REFERENCES events(event_id)
);

CREATE TABLE IF NOT EXISTS risk_statistics (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    space_id     TEXT,
    period       TEXT,  -- today/7d/30d
    event_type   TEXT,
    event_count  INTEGER DEFAULT 0,
    exposure_time REAL DEFAULT 0,
    risk_score   REAL DEFAULT 0,
    calculated_at TEXT DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (space_id) REFERENCES spaces(space_id)
);

CREATE INDEX IF NOT EXISTS idx_events_space ON events(space_id);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at);
CREATE INDEX IF NOT EXISTS idx_devices_space ON devices(space_id);
CREATE INDEX IF NOT EXISTS idx_tasks_space ON care_tasks(space_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON care_tasks(status);
CREATE INDEX IF NOT EXISTS idx_residents_space ON residents(space_id);
"""

def _ensure_columns(conn):
    """为已存在的旧表补上新增列（SQLite 无法用 CREATE IF NOT EXISTS 加列）。"""
    wanted = {
        "spaces": {
            "room_number": "TEXT", "properties": "TEXT DEFAULT '{}'",
            "x": "REAL", "z": "REAL", "width": "REAL", "depth": "REAL",
            "source": "TEXT DEFAULT 'simulated'", "data_source": "TEXT DEFAULT 'simulated'",
            "area": "REAL", "care_category": "TEXT DEFAULT 'public'",
            "care_category_label": "TEXT",
        },
        "devices": {
            "last_value": "TEXT DEFAULT '{}'", "properties": "TEXT DEFAULT '{}'",
            "telemetry": "TEXT DEFAULT '{}'",
        },
        "events": {
            "properties": "TEXT DEFAULT '{}'", "updated_at": "TEXT",
        },
        "care_tasks": {"completed_at": "TEXT"},
        "residents": {"data_source": "TEXT DEFAULT 'simulated'", "care_category": "TEXT DEFAULT 'self'"},
    }
    for table, cols in wanted.items():
        try:
            existing = {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
        except sqlite3.Error:
            continue
        for col, decl in cols.items():
            if col not in existing:
                try:
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {decl}")
                except sqlite3.Error as e:
                    print(f"[DB] 补列 {table}.{col} 失败: {e}")

def init_db():
    with _lock:
        conn = get_db(safe=False)
        conn.executescript(SCHEMA)
        _ensure_columns(conn)
        conn.commit()
        conn.close()

# ── 空间 CRUD ──
def upsert_space(space_id, **kwargs):
    with _lock:
        conn = get_db()
        cur = conn.execute("SELECT space_id FROM spaces WHERE space_id=?", (space_id,))
        exists = cur.fetchone()
        kwargs["space_id"] = space_id
        kwargs["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if not kwargs.get("created_at"):
            kwargs["created_at"] = kwargs["updated_at"]
        if exists:
            cols = ", ".join(f"{k}=?" for k in kwargs if k != "space_id")
            vals = [kwargs[k] for k in kwargs if k != "space_id"] + [space_id]
            conn.execute(f"UPDATE spaces SET {cols} WHERE space_id=?", vals)
        else:
            cols = ", ".join(kwargs.keys())
            placeholders = ", ".join("?" for _ in kwargs)
            conn.execute(f"INSERT INTO spaces ({cols}) VALUES ({placeholders})", list(kwargs.values()))
        conn.commit()
        conn.close()

def get_spaces(space_type=None, building_id=None, parent_id=None, floor=None, care_category=None):
    with _lock:
        conn = get_db()
        q = "SELECT * FROM spaces WHERE 1=1"
        params = []
        if space_type:
            q += " AND space_type=?"; params.append(space_type)
        if building_id:
            q += " AND building_id=?"; params.append(building_id)
        if parent_id:
            q += " AND parent_id=?"; params.append(parent_id)
        if floor is not None:
            q += " AND floor=?"; params.append(floor)
        if care_category:
            q += " AND care_category=?"; params.append(care_category)
        q += " ORDER BY space_id"
        rows = conn.execute(q, params).fetchall()
        conn.close()
        return [dict(r) for r in rows]

def get_space(space_id):
    with _lock:
        conn = get_db()
        row = conn.execute("SELECT * FROM spaces WHERE space_id=?", (space_id,)).fetchone()
        conn.close()
        return dict(row) if row else None

# ── 设备 CRUD ──
def upsert_device(device_id, **kwargs):
    with _lock:
        conn = get_db()
        cur = conn.execute("SELECT device_id FROM devices WHERE device_id=?", (device_id,))
        exists = cur.fetchone()
        kwargs["device_id"] = device_id
        kwargs["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if not kwargs.get("created_at"):
            kwargs["created_at"] = kwargs["updated_at"]
        if isinstance(kwargs.get("telemetry"), dict):
            kwargs["telemetry"] = json.dumps(kwargs["telemetry"], ensure_ascii=False)
        if exists:
            cols = ", ".join(f"{k}=?" for k in kwargs if k != "device_id")
            vals = [kwargs[k] for k in kwargs if k != "device_id"] + [device_id]
            conn.execute(f"UPDATE devices SET {cols} WHERE device_id=?", vals)
        else:
            cols = ", ".join(kwargs.keys())
            placeholders = ", ".join("?" for _ in kwargs)
            conn.execute(f"INSERT INTO devices ({cols}) VALUES ({placeholders})", list(kwargs.values()))
        conn.commit()
        conn.close()

def get_devices(space_id=None, device_type=None, online_status=None):
    with _lock:
        conn = get_db()
        q = "SELECT * FROM devices WHERE 1=1"
        params = []
        if space_id:
            q += " AND space_id=?"; params.append(space_id)
        if device_type:
            q += " AND device_type=?"; params.append(device_type)
        if online_status:
            q += " AND online_status=?"; params.append(online_status)
        q += " ORDER BY device_id"
        rows = conn.execute(q, params).fetchall()
        conn.close()
        return [dict(r) for r in rows]

def get_device(device_id):
    with _lock:
        conn = get_db()
        row = conn.execute("SELECT * FROM devices WHERE device_id=?", (device_id,)).fetchone()
        conn.close()
        return dict(row) if row else None

# ── 事件 CRUD ──
def create_event(event_id, **kwargs):
    with _lock:
        conn = get_db()
        kwargs["event_id"] = event_id
        kwargs.setdefault("created_at", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
        kwargs.setdefault("updated_at", kwargs["created_at"])
        kwargs.setdefault("status", "pending")
        cols = ", ".join(kwargs.keys())
        placeholders = ", ".join("?" for _ in kwargs)
        conn.execute(f"INSERT INTO events ({cols}) VALUES ({placeholders})", list(kwargs.values()))
        conn.commit()
        conn.close()
    return event_id

def update_event(event_id, **kwargs):
    with _lock:
        conn = get_db()
        kwargs["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cols = ", ".join(f"{k}=?" for k in kwargs)
        vals = list(kwargs.values()) + [event_id]
        conn.execute(f"UPDATE events SET {cols} WHERE event_id=?", vals)
        conn.commit()
        conn.close()

def get_events(space_id=None, event_type=None, status=None, limit=100, offset=0):
    with _lock:
        conn = get_db()
        q = "SELECT * FROM events WHERE 1=1"
        params = []
        if space_id:
            q += " AND space_id=?"; params.append(space_id)
        if event_type:
            q += " AND event_type=?"; params.append(event_type)
        if status:
            q += " AND status=?"; params.append(status)
        q += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
        params.extend([limit, offset])
        rows = conn.execute(q, params).fetchall()
        conn.close()
        return [dict(r) for r in rows]

def get_event(event_id):
    with _lock:
        conn = get_db()
        row = conn.execute("SELECT * FROM events WHERE event_id=?", (event_id,)).fetchone()
        conn.close()
        return dict(row) if row else None

def delete_event(event_id):
    """删除事件及其时间线，并解除关联任务的 event_id。返回删除的事件数。"""
    with _lock:
        conn = get_db()
        # 先删子表（event_actions 外键引用 events），再删主表，避免外键约束失败
        conn.execute("DELETE FROM event_actions WHERE event_id=?", (event_id,))
        conn.execute("UPDATE care_tasks SET event_id=NULL WHERE event_id=?", (event_id,))
        cur = conn.execute("DELETE FROM events WHERE event_id=?", (event_id,))
        deleted = cur.rowcount
        conn.commit()
        conn.close()
        return deleted

# ── 护理任务 CRUD ──
def create_task(task_id, **kwargs):
    with _lock:
        conn = get_db()
        kwargs["task_id"] = task_id
        kwargs.setdefault("created_at", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
        kwargs.setdefault("updated_at", kwargs["created_at"])
        kwargs.setdefault("status", "pending")
        cols = ", ".join(kwargs.keys())
        placeholders = ", ".join("?" for _ in kwargs)
        conn.execute(f"INSERT INTO care_tasks ({cols}) VALUES ({placeholders})", list(kwargs.values()))
        conn.commit()
        conn.close()
    return task_id

def update_task(task_id, **kwargs):
    with _lock:
        conn = get_db()
        kwargs["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cols = ", ".join(f"{k}=?" for k in kwargs)
        vals = list(kwargs.values()) + [task_id]
        conn.execute(f"UPDATE care_tasks SET {cols} WHERE task_id=?", vals)
        conn.commit()
        conn.close()

def get_tasks(space_id=None, status=None, assignee_id=None, limit=100):
    with _lock:
        conn = get_db()
        q = "SELECT * FROM care_tasks WHERE 1=1"
        params = []
        if space_id:
            q += " AND space_id=?"; params.append(space_id)
        if status:
            q += " AND status=?"; params.append(status)
        if assignee_id:
            q += " AND assignee_id=?"; params.append(assignee_id)
        q += " ORDER BY created_at DESC LIMIT ?"
        params.append(limit)
        rows = conn.execute(q, params).fetchall()
        conn.close()
        return [dict(r) for r in rows]

# ── 事件动作 CRUD ──
def add_event_action(action_id, event_id, **kwargs):
    with _lock:
        conn = get_db()
        kwargs["action_id"] = action_id
        kwargs["event_id"] = event_id
        kwargs.setdefault("created_at", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
        cols = ", ".join(kwargs.keys())
        placeholders = ", ".join("?" for _ in kwargs)
        conn.execute(f"INSERT INTO event_actions ({cols}) VALUES ({placeholders})", list(kwargs.values()))
        conn.commit()
        conn.close()

def get_event_actions(event_id):
    with _lock:
        conn = get_db()
        rows = conn.execute(
            "SELECT * FROM event_actions WHERE event_id=? ORDER BY created_at",
            (event_id,)
        ).fetchall()
        conn.close()
        return [dict(r) for r in rows]

# ── 居民 CRUD ──
def upsert_resident(resident_id, **kwargs):
    with _lock:
        conn = get_db()
        cur = conn.execute("SELECT resident_id FROM residents WHERE resident_id=?", (resident_id,))
        exists = cur.fetchone()
        kwargs["resident_id"] = resident_id
        kwargs["updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if not kwargs.get("created_at"):
            kwargs["created_at"] = kwargs["updated_at"]
        if isinstance(kwargs.get("tags"), list):
            kwargs["tags"] = json.dumps(kwargs["tags"], ensure_ascii=False)
        if exists:
            cols = ", ".join(f"{k}=?" for k in kwargs if k != "resident_id")
            vals = [kwargs[k] for k in kwargs if k != "resident_id"] + [resident_id]
            conn.execute(f"UPDATE residents SET {cols} WHERE resident_id=?", vals)
        else:
            cols = ", ".join(kwargs.keys())
            placeholders = ", ".join("?" for _ in kwargs)
            conn.execute(f"INSERT INTO residents ({cols}) VALUES ({placeholders})", list(kwargs.values()))
        conn.commit()
        conn.close()

def get_residents(space_id=None, care_category=None):
    with _lock:
        conn = get_db()
        q = "SELECT * FROM residents WHERE 1=1"
        params = []
        if space_id:
            q += " AND space_id=?"; params.append(space_id)
        if care_category:
            q += " AND care_category=?"; params.append(care_category)
        q += " ORDER BY resident_id"
        rows = conn.execute(q, params).fetchall()
        conn.close()
        return [dict(r) for r in rows]

# ── 风险统计 ──
def compute_risk_stats(period="today"):
    with _lock:
        conn = get_db()
        if period == "today":
            time_filter = "date(created_at) = date('now','localtime')"
        elif period == "7d":
            time_filter = "created_at >= datetime('now','localtime','-7 days')"
        elif period == "30d":
            time_filter = "created_at >= datetime('now','localtime','-30 days')"
        else:
            time_filter = "1=1"
        conn.execute("DELETE FROM risk_statistics WHERE period=?", (period,))
        rows = conn.execute(f"""
            SELECT space_id, event_type, COUNT(*) as event_count
            FROM events WHERE {time_filter}
            GROUP BY space_id, event_type
        """).fetchall()
        for r in rows:
            risk_score = r["event_count"]  # simplified: event_count as risk_score
            conn.execute(
                """INSERT INTO risk_statistics (space_id, period, event_type, event_count, risk_score)
                   VALUES (?,?,?,?,?)""",
                (r["space_id"], period, r["event_type"], r["event_count"], risk_score)
            )
        conn.commit()
        conn.close()

def get_risk_stats(period="today", space_id=None):
    with _lock:
        conn = get_db()
        q = "SELECT * FROM risk_statistics WHERE period=?"
        params = [period]
        if space_id:
            q += " AND space_id=?"
            params.append(space_id)
        rows = conn.execute(q, params).fetchall()
        conn.close()
        return [dict(r) for r in rows]

# ── 按空间聚合风险（用于热力图） ──
def get_risk_heatmap(period="today", event_type=None):
    with _lock:
        conn = get_db()
        if period == "today":
            time_filter = "date(e.created_at) = date('now','localtime')"
        elif period == "7d":
            time_filter = "e.created_at >= datetime('now','localtime','-7 days')"
        elif period == "30d":
            time_filter = "e.created_at >= datetime('now','localtime','-30 days')"
        else:
            time_filter = "1=1"
        q = f"""
            SELECT e.space_id, s.name, s.x, s.z, s.floor, s.space_type,
                   COUNT(*) as event_count, GROUP_CONCAT(DISTINCT e.event_type) as event_types
            FROM events e LEFT JOIN spaces s ON e.space_id = s.space_id
            WHERE {time_filter}
        """
        params = []
        if event_type:
            q += " AND e.event_type=?"
            params.append(event_type)
        q += " GROUP BY e.space_id ORDER BY event_count DESC"
        rows = conn.execute(q, params).fetchall()
        conn.close()
        return [dict(r) for r in rows]

# ── 初始化 ──
init_db()
print(f"[DB] SQLite 已初始化: {DB_PATH}")