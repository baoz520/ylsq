# 项目长期记忆 · ylsq（馨福颐养智慧养老社区）

## 项目定位
智慧养老社区数字孪生与运营后台技能大赛项目，核心是「感知—研判—定位—处置—回执」闭环。三套可独立启动的 Web 服务 + ESP32 终端工程。

## 架构速查
- `js/` — Vue 3 + Three.js + Vite 3D 数字孪生（端口 5174，便携 Node 在 `js/.tools/node`）。源码在 `js/src/`；`data/community.js` 是社区/楼栋/房间/老人/告警模拟数据源，`scene/communityScene.js` 程序化建模，`SceneView.vue` 负责拾取/相机/剖切。
- `js/backend/` — Flask 单文件后端 `app.py`（REST 5000、WebSocket /ws、TCP 接入 8888）+ `database.py`（SQLite，7 表）与 `data/ylsq.db`。告警五态：待处置 → 已派单 → 处理中 → 待复核 → 已闭环。
- `web/` — 零依赖原生 HTML/CSS/JS 运营后台（5175），hash 路由九个页面，API 指向 Flask 5000；`home.html` 是独居家庭 2D SVG 户型。
- `终端/` — ESP32-S3 LVGL 终端开源工程（PlatformIO / ESP-IDF 两版）及 WROOM-32E 2.8 寸屏适配副本；`引脚适配说明.md` 记录 CS/DC 交换、内置 DAC 释放触摸时钟等踩坑，固件在 `esp32-s3/固件/`。
- `start-all.cmd` 一键启动 5000/5174/5175/8888；`stop-all.cmd` 停止。
- `docs/compose/spec/` 三份风险指挥中心交付规格（已交付）；`docs/screenshots/` 是 3D 与后台截图。
- 根目录 PDF/PPTX 是技能大赛汇报与系统说明；`馨福颐养数字孪生系统说明.docx` 是 9 章完整系统文档 v1.2.0（PDF/PPT 仍是旧版分区，用户明确不重做）。
- `_docs*.txt` 是 UTF-16LE 编码的 traceback/文档转储，普通读取工具会识别为二进制，需要转码；根目录 `gen_ppt.py` / `gen_deck2.py` 等是文档/幻灯片生成脚本。

## 关键约定
- 所有演示数据为模拟，界面需标注来源（真实/模拟/测试）；接真实系统优先改 `js/src/data/community.js` 与后端数据库。
- 空间统一编码：`BLDG-A`~`BLDG-G`、楼层 `BLDG-A-F1`、房间 `A-101`、公共区 `PUB-*`，贯穿 3D/后台/API/热力图。
- 照护分区：新增 `careCategory`（self/dependent/public）。可自理=自理+半自理，住 A/B；不可自理=全护理+认知照护，住 C/F/G；D/E 为公共服务，严禁跨分区混住。C=医疗护理中心（全护理），F=认知症照护单元，G=全护理中心。演示库按 85% 床位入住率重建：7 楼栋 / 302 房间 / 340 空间 / 1946 设备（1800 在线）/ 306 住客。
- 分区配色沿用现有告警色：可自理=绿（#10b981），不可自理=红（#ef4444），公共服务=灰。前端 KPI 分总览 + 两类分区卡，空间树与后台房间页支持分区筛选。
- 3D 场地摆位（按真实地形重排，前端 `community.js` / 后端 `app.py` / SQLite 三处必须同步）：北带 A(-50,-46)、B(50,-46) 为可自理；西侧 G(-70,-10)、C(-70,68)、F(-28,68) 三栋连成不可自理护理带；东侧 D(60,-12)、E(44,23) 为公共服务。硬约束=`buildSite()` 的道路/步道/连廊/花园/球场/停车场，软约束=树/路灯/绿篱；改坐标后要重建 `ylsq.db`（房间绝对坐标由楼栋 x/z 派生）。标签像素偏移用 `labelOffsetX`，必须前后端同时声明才能经 `/api/buildings` 透传，因为 `_fillBuildings()` 会用 API 数据替换前端楼栋数组。
- 七图层：常态 / 风险 / 热力 / 设备 / 护理任务 / 能耗 / 人员，切换时顶部显示颜色图例。
- 轮询 + WebSocket 双通道；模块数据 15s、设备/任务 8s、后台核心 10s / 模块 30s。
- 编辑 UTF-8 源码务必用专用读写工具，避免 PowerShell 5.1 默认 GBK 造成乱码（见 polish 规格 Journey log）。
- 3D 真实度增强（v1，2026-12-11）：`js/src/scene/realismMaterials.js` + `realismDetails.js` 提供程序化 PBR 贴图与高精度细节，`communityScene.js` 仅以 `enhanceCommunity(world, data)` 一次调用叠加；原文件备份 `communityScene.orig.js`，删该调用即可回退。新增构件必须 `raycast` 置空以不干扰 `findMeta` 拾取链，且不得改动原有 mesh 的 userData/坐标/返回契约；Node 端无 DOM 时材质自动降级纯色。静态细节按 parent+材质合批（5737→3022 mesh，面数 149142 不变，FPS ~64）。验证脚本与前后截图在 `js/precision-lab/realism/`。
- 用户级技能目录 `C:/Users/Baoz/.workbuddy/skills/` 已安装 3D 建模渲染技能包 29 个（GitHub Wenmao-AI-Lab/3d-modeling-rendering-skills），按中文 displayName 命名目录，含 Web 三维展示/Three.js/程序化建模/材质灯光/资产优化等模块。
- 5174 数字孪生前端有登录门禁：默认账号 twin / 密码 12345，走 5000 `/api/auth/login`；无头浏览器截图需先登录才能看到 3D 场景。
