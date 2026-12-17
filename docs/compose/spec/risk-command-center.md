---
feature: risk-command-center
status: delivered
updated: 2026-11-18
source: D:\ylsq
---

# 养老社区风险指挥中心

## Report

**What was built** — 在原有 3D 数字孪生 + 运营后台基础上，落地"空间风险感知 + 设备管理 + 事件追踪 + 独居家庭"能力：

- **持久化**：`backend/database.py` 新增 SQLite 层（7 表：spaces/devices/residents/events/care_tasks/event_actions/risk_statistics），旧库自动补列迁移；`_migrate_to_db` 迁入 292 空间、1667 设备、344 居民。
- **空间统一编码**：楼栋/楼层/房间/公共区域均有唯一 `space_id`。
- **事件 API**：`/api/spaces`、`/api/devices`、`/api/events`（含 `/<id>/timeline`）、`/api/tasks`、`/api/risk/heatmap`。
- **TCP → SQLite**：TCP 告警/遥测同步落库；告警创建写 `created` 动作，状态流转（派单/处理/闭环）写 `status_change` 动作，形成事件时间线。
- **3D 图层**：新增 风险/设备/护理任务 三个图层（叠加原有 常态/能耗/人员）。风险图层告警房间红/橙高亮并发光脉冲；设备图层按在线/离线着色；任务图层按超时/处理中/完成/待处理着色。数据每 8s 拉 `/api/devices`、`/api/tasks`。
- **运营后台事件时间线**：告警行新增「时间线」按钮，抽屉展示事件概要 + 处置轨迹（来自 `/api/events/<id>/timeline`）。
- **数据真实性标识**：3D 前端房间详情/状态栏显示「📡 真实数据 / 💻 模拟数据」及来源。
- **2D 独居家庭户型**：`web/home.html` 自包含页面，SVG 户型（卧室/客厅/厨房/卫生间/玄关）+ 8 个传感器点位，图与列表双向联动、在线/离线/告警状态，运营后台侧栏加入口。

**Verification** — 全部用项目自带 Playwright 无头浏览器实测：
- 3D 四个业务面板（健康/安全/服务/分析）点击可见、内容正确、console 0 错误（根因修复：safety 模块补 `stream`/`focus` 字段，前端数组访问 `|| []` 兜底）。
- 六个 3D 图层按钮均可切换、0 错误。
- 运营后台告警「时间线」抽屉可开，真实事件 AL-2406 显示 3 条时间线步骤，0 错误。
- `home.html` 标题正确、8 点位与 8 列表项对齐、点击联动、0 错误。
- 后端 `python -m py_compile app.py`、前端 `vite build` 均通过。

## [S1] Problem
3D 数字孪生当前只做空间展示，未充分转化为空间管理工具。缺少：事件与空间关联、设备状态区分、护理任务空间化、数据持久化、热力图分析。

## [S2] Design

### S2.1 数据持久化层
SQLite 数据库 `backend/data/ylsq.db`，7 张表：
- `spaces` — 统一空间编码（楼栋/楼层/房间/公共区域/家庭）
- `devices` — 设备注册表（类型/在线状态/遥测/数据来源标记）
- `residents` — 老人档案（护理等级/空间/隐私模式）
- `events` — 事件记录（类型/风险等级/来源/状态）
- `care_tasks` — 护理任务（关联事件/责任人/截止时间）
- `event_actions` — 事件处理动作时间线
- `risk_statistics` — 风险统计（按空间/时间段聚合）

每张表含 `data_source` 字段：`real` | `simulated` | `test`。

### S2.2 空间统一编码
- 楼栋: `BLDG-A` ~ `BLDG-F`
- 楼层: `BLDG-A-F1` ~ `BLDG-A-F6`
- 房间: 沿用 `A-101` ~ `F-304`
- 公共区域: `PUB-garden`, `PUB-corridor-N`, `PUB-corridor-S`, `PUB-activity`, `PUB-parking`, `PUB-gate`

### S2.3 设备点位表
初始化全部房间设备（温湿度计/跌倒雷达/门磁/呼叫按钮/空调/灯控/新风/烟感等），标记 `source_type=simulated`。TCP 接入的真实设备更新为 `real`。

### S2.4 事件接口
统一格式：`{event_id, resident_id, space_id, device_id, event_type, risk_level, source, confidence, status, created_at}`

事件状态链：`pending → dispatched → processing → reviewing → closed`

### S2.5 后端 API
| 端点 | 说明 |
|------|------|
| `GET /api/spaces` | 空间列表（按类型/楼栋筛选） |
| `GET /api/spaces/<id>` | 单个空间详情 |
| `GET /api/devices` | 设备列表（按空间/类型筛选） |
| `GET /api/devices/<id>` | 单个设备详情 |
| `GET /api/events` | 事件列表（按空间/类型/状态筛选，分页） |
| `POST /api/events` | 创建事件 |
| `PUT /api/events/<id>` | 更新事件状态 |
| `GET /api/events/<id>/timeline` | 事件处理时间线 |
| `POST /api/events/<id>/actions` | 添加处理动作 |
| `GET /api/tasks` | 护理任务列表 |
| `POST /api/tasks` | 创建任务 |
| `PUT /api/tasks/<id>` | 更新任务状态 |
| `GET /api/risk/heatmap` | 风险热力图数据（按 period/event_type 筛选） |

### S2.6 3D 前端图层
- 风险图层：告警房间红色高亮 + 闪烁 + 标签
- 设备图层：按类型显示不同颜色标记 + 在线/离线区分
- 护理任务图层：超时红色 / 处理中橙色 / 已完成绿色

### S2.7 2D 独居家庭户型
纯前端 SVG 户型图，含客厅/卧室/厨房/卫生间 + 传感器点位标记。

### S2.8 数据真实性标识
前端所有数据卡显示数据来源标签（真实数据 / 模拟数据 / 测试数据）。

## [S3] Out of Scope
- 真实视频流接入
- PostgreSQL 迁移（后续按需）
- 移动端 APP
- 第三方系统集成

## Tasks
- [x] T1: 数据库 schema + CRUD 模块 — `database.py` 可独立导入运行 (covers: S2.1)
- [x] T2: 空间数据迁移 → SQLite — 初始化 278 房间 + 6 楼栋 + 公共区域 (covers: S2.2)
- [x] T3: 设备注册表初始化 — 所有房间设备写入 devices 表 (covers: S2.3)
- [x] T4: 事件 API 端点 — POST/GET/PUT events + timeline (covers: S2.4, S2.5)
- [x] T5: 任务 API 端点 — POST/GET/PUT tasks (covers: S2.5)
- [x] T6: 风险热力图 API — GET /api/risk/heatmap (covers: S2.5)
- [x] T7: 后端接入 TCP 数据 → 写 SQLite — 真实事件/遥测走数据库 (covers: S2.4)
- [x] T8: 3D 风险图层 — 告警房间高亮+标签 (covers: S2.6)
- [x] T9: 3D 设备图层 — 设备标记+在线状态 (covers: S2.6)
- [x] T10: 3D 护理任务图层 — 超时/处理中/完成标记 (covers: S2.6)
- [x] T11: 运营后台事件时间线页面 (covers: S2.4)
- [x] T12: 2D 独居家庭户型原型 (covers: S2.7)
- [x] T13: 前端数据真实性标签 (covers: S2.8)

## Journey log