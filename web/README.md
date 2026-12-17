# 馨福颐养 · 运营后台

浅色 Light Dashboard 风格的独立运营后台，数据直接读取 `D:\ylsq\js` 数字孪生的 Flask API（默认 `http://127.0.0.1:5000`）。不使用构建工具，原生 HTML / CSS / JavaScript。

## 启动

1. 启动后端：

   ```powershell
   Start-Process python -ArgumentList 'app.py' -WorkingDirectory 'D:\ylsq\js\backend' -WindowStyle Hidden
   ```

2. 双击 `start.cmd`，或手动启动静态服务：

   ```powershell
   cd D:\ylsq\web
   python -m http.server 5175 --bind 127.0.0.1
   ```

3. 打开 <http://127.0.0.1:5175>。

## 登录

运营后台与 3D 数字孪生是两个独立系统，分别登录：

| 系统 | 地址 | 默认账号 | 初始密码 |
| --- | --- | --- | --- |
| 运营后台 | <http://127.0.0.1:5175> | `admin` | `12345` |
| 3D 数字孪生 | <http://localhost:5174> | `twin` | `12345` |

- 账号按系统隔离，后台账号不能登录数字孪生，反之亦然。
- 首次启动时由后端自动创建账号；可在启动前设置 `ADMIN_INITIAL_PASSWORD` / `TWIN_INITIAL_PASSWORD` 环境变量覆盖初始密码（已存在的账号不会被重置）。
- 登录状态保存在浏览器本地，关闭页面后 8 小时内免登录；点击顶栏「退出」可注销。
- 所有 `/api/*` 数据接口、WebSocket 与后台静态页面均已要求登录，未登录直接访问会回到登录页。

3D 数字孪生仍运行在 <http://localhost:5174>，顶栏「打开 3D 数字孪生」可直接跳转。地址可在「系统设置」中修改。

## 页面

| 路由 | 页面 | 数据来源 |
| --- | --- | --- |
| `#/dashboard` | 仪表盘：总览 KPI + 可自理/不可自理分区 KPI、入住率、护理分布、告警时段、楼栋入住 | `/api/kpi`、`/api/alerts`、`/api/buildings/summary`、`/api/modules/safety`、`/api/modules/analysis` |
| `#/alerts` | 实时告警：筛选、派单、开始处理、闭环 | `/api/alerts`、`POST /api/alerts/<id>/status`、`/api/modules/safety` |
| `#/rooms` | 楼栋房间：筛选、搜索、分页、房间抽屉 | `/api/rooms`、`/api/buildings/summary`、`POST /api/call`、`POST /api/alerts` |
| `#/devices` | 设备状态：在线率、离线点位、按类明细 | `/api/modules/safety` |
| `#/health` | 健康档案：体征趋势、睡眠、慢病、用药、重点名单 | `/api/modules/health` |
| `#/services` | 生活服务：活动、保洁、探访、餐食 | `/api/modules/services` |
| `#/analysis` | 运营分析：收入、成本、入住趋势、能耗、人员负荷 | `/api/modules/analysis`、`/api/kpi` |
| `#/settings` | 系统设置：API 地址、刷新间隔、告警处理人 | 本地 `localStorage` |

## 交互约定

- 告警状态链：待处置 → 已派单 → 处理中 → 已闭环。后台推进状态时，处理人写入「运营后台」（可在设置中修改）。
- 房间抽屉可「发送呼叫」和「模拟跌倒告警」，分别调用 `POST /api/call` 与 `POST /api/alerts`，会真实写入后端内存数据。
- 核心数据默认 10 秒轮询，模块数据默认 30 秒轮询；页面隐藏时暂停。可在设置中关闭自动刷新。
- 后端断开时保留最近一次数据，顶栏与侧栏状态点变红，不覆盖已有内容。
- 房间列表仅在进入页面或手动刷新时拉取，避免 302 条数据反复传输。房间页支持按「可自理 / 不可自理 / 公共服务」分区与楼栋联动筛选。

## 设计系统

- 颜色：近黑 `#111827`、Mist `#f9fafb`、白卡 `#ffffff`、Indigo `#6366f1`、Positive `#10b981`、Negative `#ef4444`。
- 字体：Inter（回退 system-ui / Segoe UI）；数值使用 JetBrains Mono（回退 ui-monospace）并开启 `tabular-nums`。
- 布局：侧栏 240px；内容区最大 1600px、内边距 24px；区块间距 24px、卡片间距 16px。
- 卡片：12px 圆角、1px `#f3f4f6` 描边、`0 1px 2px rgba(17,24,39,.06)` 阴影，hover 升为 `0 4px 12px rgba(17,24,39,.08)`。
- 表格：表头 11px 大写、36px 高；行高 44px；数值右对齐等宽；状态用 10% 底色芯片。
- 图表：自绘 SVG，只保留水平虚线网格，高度固定 280px，配色限定在 Indigo 同源色阶。

## 文件

```
D:\ylsq\web
├─ index.html          页面骨架与侧栏导航
├─ start.cmd           静态服务启动脚本
├─ README.md
└─ assets
   ├─ styles.css       设计系统与组件样式
   └─ app.js           API、路由、8 个视图、SVG 图表、抽屉与轮询
```
