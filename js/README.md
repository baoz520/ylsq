# 馨福颐养社区 · 数字孪生运营中心

智慧养老社区的三维数字孪生前端原型。Vue 3 + Three.js + Vite，可选 Python Flask 后端提供实时数据，适合作为后续业务功能的骨架。

> 所有老人、设备、告警、温湿度数据均为**模拟数据**，界面已标注。接入真实系统时替换 `src/data/community.js` 即可。

## 后端接口（Python Flask）

本项目可选部署 `backend/` 目录下的 Python 后端，为前端提供 REST API 数据。

| 接口 | 方法 | 说明 |
| --- | --- | --- |
| `/api/health` | GET | 健康检查 |
| `/api/campus` | GET | 社区基础信息 |
| `/api/buildings` | GET | 楼栋列表 |
| `/api/buildings/<id>` | GET | 单个楼栋详情 |
| `/api/buildings/summary` | GET | 楼栋汇总统计 |
| `/api/rooms` | GET | 房间列表（支持 `?buildingId=` / `?floor=` / `?careCategory=`） |
| `/api/rooms/<id>` | GET | 单个房间详情 |
| `/api/kpi` | GET | 关键指标统计 |
| `/api/alerts` | GET | 告警列表 |
| `/api/alerts/<id>/status` | POST | 更新告警状态 |
| `/api/call` | POST | 发送呼叫记录 |
| `/api/roofinfos` | GET | 房顶信息（预留接口） |
| `/api/roofinfos/<id>` | GET | 单个楼栋房顶信息 |
| `/api/floors` | GET | 楼层列表 |
| `/api/modules/health` | GET | 健康监测：体征汇总、异常名单、慢病分布、用药计划 |
| `/api/modules/safety` | GET | 安全守护：告警流、重点关怀、设备在线、24h 趋势 |
| `/api/modules/services` | GET | 生活服务：餐单、活动、保洁、家属探视 |
| `/api/modules/analysis` | GET | 运营分析：入住趋势、收入结构、楼栋效率、能耗与人力 |

后端最后自动更新时间：2026-11-11 10:34:40

## 登录与账号

数字孪生（5174）与运营后台（5175）**各自独立登录**。账号保存在后端 SQLite 中，密码使用 PBKDF2-SHA256 加盐哈希存储；登录成功后前端保存 Bearer Token（8 小时有效），所有 `/api/*` 请求与 WebSocket 都必须携带令牌。

| 系统 | 默认账号 | 默认密码 | 入口 |
| --- | --- | --- | --- |
| 数字孪生 | `twin` | `12345` | http://127.0.0.1:5174 |
| 运营后台 | `admin` | `12345` | http://127.0.0.1:5175 |

- 首次启动时自动创建上述账号；账号已存在时不会被覆盖。
- 首次启动前可用环境变量 `TWIN_INITIAL_PASSWORD` / `ADMIN_INITIAL_PASSWORD` 指定初始密码。
- 连续 5 次密码错误会锁定账号 5 分钟（接口返回 423）。
- 两个系统的令牌不能混用：令牌只能访问所属系统的接口，跨系统访问会返回 401；从错误入口登录返回 403。
- 无需登录的接口：`GET /api/health`、`POST /api/auth/login`、`GET /api/auth/status`。

```powershell
# 登录示例（system 取 twin 或 admin）
curl -X POST http://127.0.0.1:5000/api/auth/login `
  -H "Content-Type: application/json" `
  -d '{"system":"twin","username":"twin","password":"12345"}'
```

登录返回的 `token` 通过 `Authorization: Bearer <token>` 使用；WebSocket 连接在 `?token=` 中携带。

---

## TCP 多源数据接入

后端在 `8888` 端口提供原生 TCP 服务，**多台设备/网关可以同时连接**，互不影响。每条消息一行 JSON（NDJSON）；不带换行的连续 JSON 也能解析。

```text
设备 A ─┐
设备 B ─┼─→ 127.0.0.1:8888（Flask 进程内）─→ 房间遥测 / 告警 → WebSocket 推送前台
设备 C ─┘
```

### 消息格式

```jsonc
// 1. 握手：声明来源名称；带上 roomId 后，后续消息可省略房间号
{"type":"hello","source":"A座温湿度网关","roomId":"A-101"}

// 2. 心跳
{"type":"ping"}

// 3. 遥测：更新房间温湿度、CO₂、功率
{"type":"telemetry","roomId":"A-101","temp":23.6,"humidity":47,"co2":570,"power":1.28}

// 由 hello 绑定房间后，可省略 roomId
{"type":"telemetry","temp":23.8,"humidity":46}

// 4. 告警：创建待处置告警，level 为「紧急」时前台会弹紧急告警窗
{"type":"alert","roomId":"A-108","alertType":"跌倒告警","level":"紧急","source":"A座雷达"}

// 5. 兼容旧格式（SOS / 求助 / 跌倒 / 冲突 / 工单）
{"data":{"detail":"人员#7 SOS 倒计时结束","title":"紧急呼叫"}}

// 需要回执时加 "ack": true，会收到 {"type":"ack","ok":true}
```

- 房间号支持 `roomId` / `roomNumber` / `room` / `room_id` / `roomNo`。
- 遥测字段兼容 `temp`/`temperature`、`humidity`/`hum`/`rh`、`co2`、`power`/`kw`。
- 同一来源、房间、类型的告警默认 10 秒内去重。
- 连接空闲超过 180 秒自动断开；设备应定期发送 `ping` 或遥测。

### 查看接入状态

```powershell
curl http://127.0.0.1:5000/api/ingest/status
```

返回当前在线设备、每个来源的消息数/错误数/最近报文，以及全局消息、遥测、告警统计。

### 环境变量

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `TCP_INGEST_HOST` | `0.0.0.0` | 监听地址，`0.0.0.0` 允许局域网设备连接 |
| `TCP_INGEST_PORT` | `8888` | 监听端口 |
| `TCP_IDLE_TIMEOUT` | `180` | 空闲断开秒数 |
| `TCP_ALERT_DEDUP_SECONDS` | `10` | 告警去重窗口 |
| `TCP_GATEWAY_HOSTS` | `192.168.1.3,192.168.1.104` | 需要后端主动拉取的网关，逗号分隔；留空则关闭 |

> 当前数据保存在内存中，重启后端会恢复到演示基线。

---



## 快速启动

双击 `start-dev.cmd`，或命令行：

```powershell
cd D:/ylsq/js
$env:Path = "D:/ylsq/js/.tools/node;$env:Path"
npm install
npm run dev
```

打开 http://127.0.0.1:5174，使用默认账号 `twin` / `12345` 登录（见下文「登录与账号」）。

> 本目录自带便携版 Node（`.tools/node`），不依赖系统安装。

## 启动 Python 后端

```powershell
cd D:/ylsq/js/backend
pip install -r requirements.txt
python app.py
```

后端默认运行在 http://127.0.0.1:5000，前端可通过 `fetch` 调用。

## 当前实现

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| 全域态势 | ✅ 可用 | 3D 社区全景、楼栋标签、空间树、KPI、社区概览 |
| 照护分区 | ✅ 可用 | 可自理/不可自理分区楼栋、配色与标签、空间树筛选、分区 KPI |
| 空间钻取 | ✅ 可用 | 社区 → 楼栋 → 楼层（剖切）→ 房间 |
| 悬停高亮 | ✅ 可用 | 鼠标滑过楼层高亮整层，剖切后滑过房间高亮该房间 |
| 楼层飞升动画 | ✅ 可用 | 选楼层后，上面的楼层/屋顶缓缓向上飞走；切换回更低楼层会自动飞回 |
| 自动缓慢旋转 | ✅ 可用 | 空闲时摄像机缓慢自转，用户操作（拖拽/滚轮）时停止 |
| 小人行走 | ✅ 可用 | 园区内几个人沿圆形路径缓缓行走（5 人） |
| 房间详情 | ✅ 可用 | 老人档案、护理等级、温湿度/CO₂/用电、设备清单 |
| 告警闭环 | ✅ 可用 | 待处置 → 已派单 → 处理中 → 已闭环 |
| 一键呼叫 | ✅ 模拟 | 写入呼叫记录并提示护工响应 |
| 图层切换 | ✅ 可用 | 常态 / 告警 / 能耗 / 人员 |
| 健康监测 | ✅ 可用 | 体征汇总、7 日心率趋势、异常体征名单、慢病分布、用药依从，可一键定位房间 |
| 安全守护 | ✅ 可用 | 24h 告警分布、实时告警流（可直接派单/处理/闭环）、重点关怀名单、设备在线率 |
| 生活服务 | ✅ 可用 | 今日餐单加订、活动报名、保洁进度、家属探视登记 |
| 运营分析 | ✅ 可用 | 12 个月入住趋势、收入结构环形图、各楼栋入住率、人力负荷、7 日能耗 |

## 目录

```
src/
  data/community.js          社区、楼栋、房间、老人、设备、告警（改这里）
  data/modules.js            四大业务模块数据（对接 /api/modules/*，含兜底）
  data/api.js                后端 API 封装
  scene/communityScene.js    程序化建模：楼栋、绿化、连廊、场地
  composables/useTwin.js     共享状态、轮询同步与交互逻辑
  components/SceneView.vue   Three.js 场景、拾取、相机、楼层剖切
  components/SpaceTree.vue   左侧空间树
  components/DetailPanel.vue 右侧详情面板
  components/HealthPanel.vue 健康监测面板
  components/SafetyPanel.vue 安全守护面板
  components/ServicePanel.vue 生活服务面板
  components/AnalysisPanel.vue 运营分析面板
  components/charts/         SVG 趋势图 / 柱状图组件
  App.vue                    顶栏、KPI、布局、业务模块容器
  style.css                  现代渐变风主题与样式
backend/
  app.py                     Python Flask 后端 API
  auth.py                    账号、密码哈希与登录令牌
  requirements.txt           Python 依赖
  start-backend.cmd          后端启动脚本
scripts/
  test-data.mjs              数据完整性测试（npm run test）
  test-website.mjs           网站功能 E2E 测试（npm run test:web）
```

## 七个楼栋与照护分区

老人按照护能力分为两类，**不同分区不混住在同一栋楼**：

- **可自理（self）**：自理 / 半自理，住在 A、B 栋。
- **不可自理（dependent）**：全护理 / 认知照护，住在 C、F、G 栋。
- **公共服务（public）**：D、E 栋不安排长期住宿。

| 编号 | 名称 | 分区 | 层数 | 房间 | 收住对象 |
| --- | --- | --- | --- | --- | --- |
| A / B | 自理颐养公寓 A / B 座 | 可自理 | 6F | 各 96 间 | 自理 / 半自理 |
| C | 医疗护理中心 | 不可自理 | 3F | 30 间 | 全护理 |
| D | 综合服务中心 | 公共服务 | 2F | 24 间 | — |
| E | 康复活动中心 | 公共服务 | 1F | 8 间 | — |
| F | 认知症照护单元 | 不可自理 | 3F | 24 间 | 认知照护 |
| G | 全护理中心 | 不可自理 | 3F | 24 间 | 全护理 |

统计（入住人数、入住率、护理分布、分区 KPI、告警数）全部由数据自动计算，改数据后自动更新；内置演示数据按 **85% 床位入住率**生成。

## 常见修改

**改社区名称**：`src/data/community.js` → `campus.name` / `campus.address`

**改楼栋位置、层数、房间数**：`buildingDefs` 里的 `x`、`z`、`width`、`depth`、`floors`、`perSide`

**改房型比例**：`buildingDefs[].plan` 的 `weight` 和 `type`

**改老人信息**：`makeResident()`，或直接给某个房间写死 `residents`。护理等级由楼栋 `careCategory` 决定：A/B 只生成自理/半自理，C/G 只生成全护理，F 只生成认知照护。新增字段 `careCategory` 取值为 `self` / `dependent` / `public`，不要跨分区写死老人。

**改告警**：`alerts` 数组，`roomId` 必须是真实存在的房间号（如 `A-301`）

**改配色**：`src/style.css` 顶部 CSS 变量；3D 颜色在 `communityScene.js` 内

**换真实模型**：把 GLB 放进 `public/models/`，在 `SceneView.vue` 用 `GLTFLoader` 加载并替换 `createCommunity()`。拾取/悬停依赖 `userData`，建议把标记打在**父级 Group** 上，子网格自动继承：楼层 `{ kind: 'floor', id: 'A', floor: 3 }`、房间 `{ kind: 'room', id: 'A-305' }`、楼栋 `{ kind: 'building', id: 'A' }`。

## 业务模块与实时同步

四大业务模块（健康监测 / 安全守护 / 生活服务 / 运营分析）通过 `GET /api/modules/*` 获取后端数据：

- 前端 `src/data/modules.js` 用 `reactive` 保存模块数据，并内置一份离线兜底数据，后端不可用时页面仍可演示。
- 首次加载会拉取一次，之后每 15 秒轮询刷新；面板右上角显示「后端实时 / 连接中断 / 本地模拟」。
- 健康监测与安全守护中的「定位」按钮会调用 `selectRoom()` 并自动返回三维场景，直接看到对应房间。
- 安全守护的告警按钮会写回后端 `/api/alerts/<id>/status`，与右侧详情面板的告警闭环共用同一份状态。
- 生活服务的订餐、活动报名、探视登记为界面内即时交互，并给出 toast 反馈。

## 新增业务模块

1. 在 `src/components/` 下新建面板组件（参考 `HealthPanel.vue`）
2. 在 `App.vue` 的 `moduleComponents` 中注册模块 ID 与组件
3. 在顶部 `modules` 数组中补充导航项
4. 数据接口写入 `src/data/api.js` + `src/data/modules.js`，并保留离线兜底

3D 场景、空间树、告警状态都不受影响。

## 界面风格

当前采用 **现代渐变风（Modern Gradient）**：深色背景、玻璃质感卡片、紫→品红渐变按钮与彩色光晕；3D 舞台上的标签和提示使用深色玻璃底以提升可读性。

三维场景采用暮色数字孪生配色：深紫渐变天空、低饱和墨绿地被、蓝紫步道与暖色窗光，配合雾效和画面边缘渐隐，与深色界面自然融合。样式集中在 `src/style.css`，场景配色集中在 `src/scene/communityScene.js` 与 `src/components/SceneView.vue`。

## 后续可加

- 老人定位与电子围栏
- 护理计划 / 排班 / 用药提醒推送
- 餐饮营养分析与忌口管理
- 家属端 App 与在线探视预约
- 能耗分项统计与节能策略
- WebSocket 实时推送告警与体征异常
