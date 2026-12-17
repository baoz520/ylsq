# -*- coding: utf-8 -*-
"""
馨福颐养社区 · 数字孪生运营中心 — Python 全功能 E2E 测试
========================================================
覆盖 README 中全部功能：页面加载、KPI、3D 场景、空间树、图层切换、
楼栋钻取、楼层剖切、房间详情、告警闭环、一键呼叫、房顶信息、
模块占位、社区概览、导航返回、JS 错误检查。

用法：
  # 1. 先启动开发服务器：  npm run dev   （确保 http://127.0.0.1:5174 可访问）
  # 2. 运行测试：
  .venv-pytest\\Scripts\\python.exe -m pytest scripts/test_website_full.py -v --tb=short
  # 或快速单条运行：
  .venv-pytest\\Scripts\\python.exe scripts/test_website_full.py
"""

import re
import sys
import time

import pytest
from playwright.sync_api import sync_playwright, expect

BASE_URL = "http://127.0.0.1:5174"

# ---------------------------------------------------------------- 常量
# 楼栋清单（与 src/data/community.js 对应）
BUILDINGS = [
    {"id": "A", "name": "颐养公寓 A 座", "short": "A 座", "floors": 6, "rooms": 96},
    {"id": "B", "name": "颐养公寓 B 座", "short": "B 座", "floors": 6, "rooms": 96},
    {"id": "C", "name": "医疗护理中心", "short": "护理中心", "floors": 3, "rooms": 30},
    {"id": "D", "name": "综合服务中心", "short": "服务中心", "floors": 2, "rooms": 24},
    {"id": "E", "name": "康复活动中心", "short": "活动中心", "floors": 1, "rooms": 8},
    {"id": "F", "name": "认知症照护单元", "short": "认知照护", "floors": 3, "rooms": 24},
]

# 模块列表（与 App.vue modules 对应）
MODULES = [
    {"id": "overview", "name": "全域态势", "ready": True},
    {"id": "health", "name": "健康监测", "ready": False},
    {"id": "safety", "name": "安全守护", "ready": False},
    {"id": "service", "name": "生活服务", "ready": False},
    {"id": "analysis", "name": "运营分析", "ready": False},
]

# 图层列表（与 SceneView.vue layerOptions 对应）
LAYERS = ["常态", "告警", "能耗", "人员"]

# KPI 卡片标签
KPI_LABELS = ["在住老人", "床位使用率", "待处置告警", "护理人员在岗", "室内平均温度"]

# 环境指标
METRICS = ["温度", "湿度", "CO₂", "用电"]

# 屋顶信息字段
ROOF_FIELDS = ["屋顶材料", "屋顶面积", "保养状态", "最近巡检", "下次巡检"]

# 护理等级
CARE_LEVELS = ["自理", "半自理", "全护理", "认知照护"]


# ---------------------------------------------------------------- fixture
@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        yield b
        b.close()


@pytest.fixture(scope="session")
def context(browser):
    ctx = browser.new_context(viewport={"width": 1600, "height": 900})
    yield ctx
    ctx.close()


@pytest.fixture(scope="session")
def page(context):
    """共享 Page，所有测试按顺序在同一页面上执行。"""
    pg = context.new_page()
    # 收集 JS 错误
    pg.js_errors = []
    pg.on("pageerror", lambda err: pg.js_errors.append(str(err)))
    pg.on("console", lambda msg: pg.js_errors.append(msg.text) if msg.type == "error" else None)

    pg.goto(BASE_URL, wait_until="networkidle", timeout=30000)
    pg.wait_for_timeout(1500)
    yield pg
    pg.close()


# ---------------------------------------------------------------- 工具
def assert_visible(locator, name=""):
    """断言元素可见。"""
    assert locator.count() > 0, f"元素不存在: {name}"
    assert locator.first.is_visible(), f"元素不可见: {name}"


def click_and_wait(page, locator, ms=500):
    locator.first.click()
    page.wait_for_timeout(ms)


# ================================================================
# A. 页面基础
# ================================================================
class TestPageLoad:
    def test_page_opens(self, page):
        assert page.url.startswith(BASE_URL), f"URL 不正确: {page.url}"

    def test_title(self, page):
        title = page.title()
        assert re.search(r"数字孪生|社区", title), f"标题不含关键词: {title}"

    def test_no_vite_error_overlay(self, page):
        assert page.locator(".vite-plugin-error-overlay").count() == 0, "Vite 错误遮罩存在"

    def test_statusbar(self, page):
        sb = page.locator(".statusbar")
        assert_visible(sb, "页脚状态栏")
        text = sb.text_content()
        assert "模拟" in text or "数据源" in text, f"状态栏内容异常: {text}"

    def test_no_js_errors(self, page):
        assert len(page.js_errors) == 0, f"JS 错误: {page.js_errors[:3]}"


# ================================================================
# B. 顶栏
# ================================================================
class TestTopbar:
    def test_brand_visible(self, page):
        brand = page.locator(".brand-text strong")
        assert_visible(brand, "品牌名称")

    def test_subtitle_visible(self, page):
        sub = page.locator(".brand-text span")
        assert_visible(sub, "品牌副标题")

    def test_clock_shows(self, page):
        clock = page.locator(".clock strong")
        assert_visible(clock, "时钟")
        text = clock.text_content().strip()
        assert re.match(r"\d{2}:\d{2}:\d{2}", text), f"时钟格式异常: {text}"

    def test_clock_updates(self, page):
        t1 = page.locator(".clock strong").text_content().strip()
        page.wait_for_timeout(2200)
        t2 = page.locator(".clock strong").text_content().strip()
        assert t1 != t2, f"时钟未更新: {t1} == {t2}"

    def test_date_shown(self, page):
        date_el = page.locator(".clock span")
        assert_visible(date_el, "日期显示")
        assert "模拟数据" in date_el.text_content(), "日期区未标注模拟数据"

    def test_all_tabs_present(self, page):
        tabs = page.locator(".tab")
        assert tabs.count() == len(MODULES), f"Tab 数量: {tabs.count()} != {len(MODULES)}"
        for m in MODULES:
            assert tabs.filter(has_text=m["name"]).count() > 0, f"缺少 Tab: {m['name']}"

    def test_overview_tab_active_by_default(self, page):
        active = page.locator(".tab.active")
        assert active.count() == 1, f"激活 Tab 数量: {active.count()}"
        assert "全域态势" in active.text_content(), f"默认激活 Tab 错误: {active.text_content()}"

    def test_pending_dots_on_unready_tabs(self, page):
        for m in MODULES:
            if not m["ready"]:
                tab = page.locator(f".tab:has-text('{m['name']}')")
                assert tab.locator(".pending-dot").count() > 0, f"{m['name']} 缺少 pending-dot"

    def test_alert_pill_shows_count(self, page):
        pill = page.locator(".alert-pill")
        assert_visible(pill, "待处置按钮")
        assert "待处置" in pill.text_content(), f"按钮文案: {pill.text_content()}"

    def test_alert_pill_click_shows_toast(self, page):
        click_and_wait(page, page.locator(".alert-pill"), 400)
        toast = page.locator(".toast")
        assert toast.is_visible(), "toast 未出现"
        assert "待处置" in toast.text_content(), f"toast 内容: {toast.text_content()}"
        page.wait_for_timeout(2800)  # 等 toast 自动消失


# ================================================================
# C. KPI 卡片
# ================================================================
class TestKpiCards:
    def test_kpi_count(self, page):
        cards = page.locator(".kpi-card")
        assert cards.count() == len(KPI_LABELS), f"KPI 卡片数: {cards.count()}"

    @pytest.mark.parametrize("label", KPI_LABELS)
    def test_kpi_label(self, page, label):
        labels = page.locator(".kpi-label")
        texts = [labels.nth(i).text_content() for i in range(labels.count())]
        assert label in texts, f"缺少 KPI: {label}"

    def test_kpi_residents_value(self, page):
        cards = page.locator(".kpi-card")
        text = cards.nth(0).text_content()
        assert "人" in text and "床位" in text, f"在住老人卡片内容: {text}"

    def test_kpi_occupancy_value(self, page):
        text = page.locator(".kpi-card").nth(1).text_content()
        assert "%" in text, f"床位使用率卡片: {text}"

    def test_kpi_alerts_warn_class(self, page):
        card = page.locator(".kpi-card").nth(2)
        assert "warn" in (card.get_attribute("class") or ""), "告警 KPI 未加 warn 样式"

    def test_kpi_staff_value(self, page):
        text = page.locator(".kpi-card").nth(3).text_content()
        assert "人" in text, f"护理人员卡片: {text}"

    def test_kpi_temp_value(self, page):
        text = page.locator(".kpi-card").nth(4).text_content()
        assert "°C" in text, f"温度卡片: {text}"


# ================================================================
# D. 3D 场景
# ================================================================
class TestScene3D:
    def test_canvas_exists(self, page):
        assert page.locator("canvas").count() > 0, "Three.js canvas 不存在"

    def test_scene_labels_rendered(self, page):
        labels = page.locator(".scene-label")
        assert labels.count() >= 3, f"3D 楼栋标签过少: {labels.count()}"

    def test_scene_label_click_selects_building(self, page):
        label = page.locator(".scene-label").first
        click_and_wait(page, label, 800)
        panel_title = page.locator(".detail-panel .panel-title h2").text_content()
        assert panel_title.strip() != "社区概览", f"点击标签后未切换面板: {panel_title}"
        # 恢复
        click_and_wait(page, page.locator(".detail-panel .link-btn"), 400)

    def test_reset_view_button(self, page):
        btn = page.locator(".reset-btn")
        assert_visible(btn, "重置视角按钮")
        assert "重置" in btn.text_content(), f"按钮文案: {btn.text_content()}"

    def test_reset_view_resets(self, page):
        # 先选中一个楼栋
        click_and_wait(page, page.locator(".tree-name").first, 600)
        assert page.locator(".detail-panel .panel-title h2").text_content().strip() != "社区概览"
        # 重置
        click_and_wait(page, page.locator(".reset-btn"), 600)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "社区概览" in title, f"重置后未回概览: {title}"

    def test_stage_caption(self, page):
        cap = page.locator(".stage-caption")
        assert_visible(cap, "场景说明")
        assert "全景" in cap.text_content() or "点击" in cap.text_content()

    def test_stage_hint(self, page):
        hint = page.locator(".stage-hint")
        assert_visible(hint, "操作提示")
        assert "拖动" in hint.text_content() or "旋转" in hint.text_content()

    def test_toolbar_layers_visible(self, page):
        toolbar = page.locator(".stage-toolbar")
        assert_visible(toolbar, "工具栏")


# ================================================================
# E. 空间树
# ================================================================
class TestSpaceTree:
    def test_tree_title(self, page):
        h2 = page.locator(".space-tree .panel-title h2")
        assert_visible(h2, "空间树标题")
        assert "空间树" in h2.text_content()

    def test_all_buildings_listed(self, page):
        names = page.locator(".tree-name")
        texts = [names.nth(i).text_content() for i in range(names.count())]
        for b in BUILDINGS:
            assert b["name"] in texts, f"空间树缺少楼栋: {b['name']}"

    def test_building_meta_shows_floors_rooms(self, page):
        metas = page.locator(".tree-meta")
        text = metas.first.text_content()
        assert "F" in text and "间" in text, f"楼栋 meta: {text}"

    def test_caret_toggle(self, page):
        caret = page.locator(".tree-building .caret").first
        was_open = "open" in (caret.get_attribute("class") or "")
        click_and_wait(page, caret, 300)
        now_open = "open" in (caret.get_attribute("class") or "")
        assert was_open != now_open, "展开/折叠未切换"
        # 确保展开
        if "open" not in (caret.get_attribute("class") or ""):
            click_and_wait(page, caret, 300)

    def test_tree_legend(self, page):
        legend = page.locator(".tree-legend")
        assert_visible(legend, "图例")
        text = legend.text_content()
        assert "在住" in text and "空置" in text and "告警" in text, f"图例: {text}"

    def test_back_to_panorama(self, page):
        btn = page.locator(".space-tree .link-btn")
        assert_visible(btn, "返回全景按钮")
        assert "全景" in btn.text_content()


# ================================================================
# F. 图层切换
# ================================================================
class TestLayerSwitch:
    @pytest.mark.parametrize("name", LAYERS)
    def test_layer_button_exists(self, page, name):
        btns = page.locator(f".tool-btn:has-text('{name}')")
        assert btns.count() > 0, f"缺少图层按钮: {name}"

    @pytest.mark.parametrize("name", LAYERS)
    def test_layer_switch(self, page, name):
        btn = page.locator(f".tool-btn:has-text('{name}')")
        click_and_wait(page, btn, 400)
        cls = btn.first.get_attribute("class") or ""
        assert "active" in cls, f"图层 {name} 未激活"

    def test_default_layer_is_normal(self, page):
        btn = page.locator(".tool-btn:has-text('常态')")
        click_and_wait(page, btn, 300)
        assert "active" in (btn.first.get_attribute("class") or ""), "常态图层未激活"


# ================================================================
# G. 楼栋钻取
# ================================================================
class TestBuildingDrilldown:
    def test_select_building_shows_detail(self, page):
        # 点击空间树第一个楼栋（A 座）
        click_and_wait(page, page.locator(".tree-name").first, 700)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "A" in title or "颐养" in title, f"楼栋详情标题: {title}"

    def test_building_stats_displayed(self, page):
        stats = page.locator(".building-stats")
        assert_visible(stats, "楼栋统计")
        text = stats.text_content()
        for kw in ["楼层", "房间", "在住", "入住率"]:
            assert kw in text, f"楼栋统计缺少: {kw}"

    def test_floor_grid_shows_floors(self, page):
        grid = page.locator(".floor-grid")
        assert_visible(grid, "楼层选择网格")
        btns = page.locator(".floor-btn")
        assert btns.count() == BUILDINGS[0]["floors"], f"A 座楼层数: {btns.count()}"

    def test_floor_btn_text(self, page):
        btns = page.locator(".floor-btn")
        text = btns.first.text_content()
        assert "1F" in text and "间" in text, f"楼层按钮: {text}"

    def test_building_alerts_section(self, page):
        sec = page.locator(".detail-panel .section:has-text('楼栋告警')")
        assert sec.count() > 0, "缺少楼栋告警区块"

    def test_building_actions(self, page):
        actions = page.locator(".detail-panel .actions")
        assert_visible(actions, "楼栋操作区")
        text = actions.text_content()
        for kw in ["楼栋台账", "巡检计划", "屋顶信息"]:
            assert kw in text, f"缺少操作按钮: {kw}"

    def test_building_back_to_community(self, page):
        btn = page.locator(".detail-panel .link-btn:has-text('返回社区')")
        assert btn.count() > 0, "缺少返回社区按钮"
        click_and_wait(page, btn, 500)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "社区概览" in title, f"返回社区后标题: {title}"


# ================================================================
# H. 楼层视图
# ================================================================
class TestFloorView:
    def test_enter_floor(self, page):
        # 进入 A 座
        click_and_wait(page, page.locator(".tree-name").first, 500)
        # 点击 1F
        click_and_wait(page, page.locator(".floor-btn").first, 600)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "1F" in title, f"楼层视图标题: {title}"

    def test_floor_room_list(self, page):
        room_list = page.locator(".floor-list")
        assert_visible(room_list, "房间列表")

    def test_floor_room_count(self, page):
        rooms = page.locator(".floor-room")
        # A 座每层 16 间
        assert rooms.count() > 0, "房间列表为空"

    def test_floor_room_info(self, page):
        room = page.locator(".floor-room").first
        text = room.text_content()
        assert "A-" in text, f"房间按钮内容: {text}"

    def test_floor_rooms_show_state(self, page):
        states = page.locator(".room-state")
        assert states.count() > 0, "房间状态标签不存在"
        text = states.first.text_content()
        assert "人" in text or "空置" in text, f"状态: {text}"

    def test_floor_back_to_building(self, page):
        btn = page.locator(".detail-panel .link-btn:has-text('返回楼栋')")
        assert btn.count() > 0, "缺少返回楼栋按钮"
        click_and_wait(page, btn, 500)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "座" in title or "中心" in title or "单元" in title, f"返回楼栋后标题: {title}"


# ================================================================
# I. 房间详情
# ================================================================
class TestRoomDetail:
    @pytest.fixture(autouse=True)
    def navigate_to_room(self, page):
        """确保进入 A 座 1F 第一个房间。"""
        click_and_wait(page, page.locator(".reset-btn"), 400)  # 先回全景，避免重复点楼栋被取消选中
        click_and_wait(page, page.locator(".tree-name").first, 500)  # A 座
        click_and_wait(page, page.locator(".floor-btn").first, 500)  # 1F
        click_and_wait(page, page.locator(".floor-room").first, 700)

    def test_room_title_shows_number(self, page):
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert re.match(r"A-1\d{2}", title.strip()), f"房间标题: {title}"

    def test_room_basic_info(self, page):
        sub = page.locator(".room-sub").text_content()
        assert "㎡" in sub and "F" in sub, f"房间基础信息: {sub}"

    def test_room_type_shown(self, page):
        sub = page.locator(".room-sub").text_content()
        assert any(kw in sub for kw in ["单人间", "双人间", "护理套房"]), f"房型: {sub}"

    def test_resident_list_or_empty(self, page):
        has_residents = page.locator(".resident-list").count() > 0
        has_empty = page.locator(".empty-box").count() > 0
        assert has_residents or has_empty, "既无老人列表也无空置提示"

    def test_resident_card_content(self, page):
        if page.locator(".resident-list").count() == 0:
            pytest.skip("当前房间为空置")
        card = page.locator(".resident-card").first
        text = card.text_content()
        assert "岁" in text, f"老人卡片缺少年龄: {text[:80]}"
        # 应有护理等级标签
        assert any(lv in text for lv in CARE_LEVELS), f"缺少护理等级: {text[:80]}"

    def test_resident_tags(self, page):
        if page.locator(".resident-list").count() == 0:
            pytest.skip("当前房间为空置")
        tags = page.locator(".mini-tag")
        assert tags.count() > 0, "老人标签为空"

    def test_env_metrics_all(self, page):
        grid = page.locator(".metric-grid")
        assert_visible(grid, "环境数据网格")
        text = grid.text_content()
        for kw in METRICS:
            assert kw in text, f"缺少环境指标: {kw}"
        assert "°C" in text and "%" in text and "ppm" in text and "kW" in text, f"单位不全: {text}"

    def test_device_list(self, page):
        sec = page.locator(".detail-panel .section:has-text('房间设备')")
        assert sec.count() > 0, "缺少房间设备区块"
        chips = sec.locator(".chip")
        assert chips.count() > 0, "设备列表为空"

    def test_device_contains_sensors(self, page):
        sec = page.locator(".detail-panel .section:has-text('房间设备')")
        text = sec.text_content()
        assert "紧急呼叫" in text, f"设备缺少紧急呼叫: {text[:80]}"

    def test_action_buttons(self, page):
        actions = page.locator(".detail-panel .actions")
        text = actions.text_content()
        assert "发起呼叫" in text, f"缺少发起呼叫: {text}"
        assert "护理记录" in text, f"缺少护理记录: {text}"

    def test_back_to_floor(self, page):
        btn = page.locator(".detail-panel .link-btn:has-text('返回楼层')")
        assert btn.count() > 0, "缺少返回楼层按钮"
        click_and_wait(page, btn, 500)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "1F" in title, f"返回楼层后标题: {title}"


# ================================================================
# J. 告警闭环
# ================================================================
class TestAlertWorkflow:
    """在房间详情中测试告警流转：待处置 → 已派单 → 处理中 → 已闭环。"""

    def test_alert_flow_in_room(self, page):
        """选择 A-201（有跌倒告警），完成完整流转。"""
        # 导航到 A 座 2F，找到 A-201
        click_and_wait(page, page.locator(".tree-name").first, 500)  # A 座
        # 点击 2F（第 2 个 floor-btn）
        click_and_wait(page, page.locator(".floor-btn").nth(1), 600)
        # 找 A-201
        room_btn = page.locator(".floor-room:has-text('A-201')")
        if room_btn.count() == 0:
            pytest.skip("A-201 不在 2F（数据随机布局）")
        click_and_wait(page, room_btn, 700)

        # 检查关联告警
        alert_sec = page.locator(".detail-panel .section:has-text('关联告警')")
        assert alert_sec.count() > 0, "A-201 无关联告警"

        alert_text = alert_sec.text_content()
        # 初始状态：待处置
        assert "待处置" in alert_text, f"初始状态异常: {alert_text[:80]}"

        # 点击「派单」→ 已派单
        btn = alert_sec.locator(".mini-btn")
        assert btn.count() > 0, "无操作按钮"
        click_and_wait(page, btn, 600)
        new_text = page.locator(".detail-panel .section:has-text('关联告警')").text_content()
        assert "已派单" in new_text, f"派单后: {new_text[:80]}"

        # toast 应出现
        toast = page.locator(".toast")
        if toast.is_visible():
            assert "已更新为" in toast.text_content(), f"toast: {toast.text_content()}"

        # 点击「开始处理」→ 处理中
        page.wait_for_timeout(2800)  # 等 toast 消失
        btn = page.locator(".detail-panel .section:has-text('关联告警') .mini-btn")
        click_and_wait(page, btn, 600)
        new_text = page.locator(".detail-panel .section:has-text('关联告警')").text_content()
        assert "处理中" in new_text, f"开始处理后: {new_text[:80]}"

        # 点击「闭环」→ 已闭环
        page.wait_for_timeout(2800)
        btn = page.locator(".detail-panel .section:has-text('关联告警') .mini-btn")
        click_and_wait(page, btn, 600)
        new_text = page.locator(".detail-panel .section:has-text('关联告警')").text_content()
        assert "已闭环" in new_text, f"闭环后: {new_text[:80]}"

    def test_building_alert_locate(self, page):
        """楼栋告警列表中的「定位」按钮可跳转到对应房间。"""
        # 回到 A 座楼栋视图
        click_and_wait(page, page.locator(".reset-btn"), 500)
        click_and_wait(page, page.locator(".tree-name").first, 700)
        alert_sec = page.locator(".detail-panel .section:has-text('楼栋告警')")
        if alert_sec.count() == 0:
            pytest.skip("A 座无告警")
        locate_btn = alert_sec.locator(".mini-btn:has-text('定位')")
        if locate_btn.count() == 0:
            pytest.skip("无定位按钮")
        click_and_wait(page, locate_btn, 700)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert re.match(r"[A-F]-\d{3,4}", title.strip()), f"定位后未跳到房间: {title}"


# ================================================================
# K. 一键呼叫
# ================================================================
class TestEmergencyCall:
    def test_send_call(self, page):
        # 进入任意有老人的房间
        click_and_wait(page, page.locator(".reset-btn"), 400)
        click_and_wait(page, page.locator(".tree-name").first, 500)
        click_and_wait(page, page.locator(".floor-btn").first, 500)
        click_and_wait(page, page.locator(".floor-room").first, 700)

        call_btn = page.locator(".detail-panel .actions .primary:has-text('发起呼叫')")
        assert call_btn.count() > 0, "缺少发起呼叫按钮"
        click_and_wait(page, call_btn, 500)

        # toast 提示
        toast = page.locator(".toast")
        assert toast.is_visible(), "呼叫后无 toast"
        assert "呼叫" in toast.text_content(), f"toast: {toast.text_content()}"

        # 呼叫记录
        page.wait_for_timeout(300)
        call_sec = page.locator(".detail-panel .section:has-text('呼叫记录')")
        assert call_sec.count() > 0, "无呼叫记录区块"
        text = call_sec.text_content()
        assert "手动呼叫" in text and "已响应" in text, f"呼叫记录: {text}"

    def test_nursing_record_toast(self, page):
        page.wait_for_timeout(2800)
        btn = page.locator(".detail-panel .actions .ghost:has-text('护理记录')")
        if btn.count() == 0:
            pytest.skip("不在房间详情页")
        click_and_wait(page, btn, 400)
        toast = page.locator(".toast")
        assert toast.is_visible(), "护理记录点击后无 toast"
        assert "预留" in toast.text_content() or "护理" in toast.text_content(), f"toast: {toast.text_content()}"


# ================================================================
# L. 房顶信息弹窗
# ================================================================
class TestRoofInfo:
    def test_open_roof_modal(self, page):
        # 确保在 A 座楼栋视图
        click_and_wait(page, page.locator(".reset-btn"), 400)
        click_and_wait(page, page.locator(".tree-name").first, 600)

        btn = page.locator(".detail-panel .actions .primary:has-text('屋顶信息')")
        assert btn.count() > 0, "缺少屋顶信息按钮"
        click_and_wait(page, btn, 500)

        modal = page.locator(".modal-card")
        assert modal.is_visible(), "房顶弹窗未出现"

    def test_roof_modal_fields(self, page):
        body = page.locator(".roof-body")
        assert_visible(body, "屋顶信息内容")
        text = body.text_content()
        for kw in ROOF_FIELDS:
            assert kw in text, f"缺少字段: {kw}"

    def test_roof_modal_title(self, page):
        h3 = page.locator(".modal-card .modal-head h3")
        text = h3.text_content()
        assert "屋顶" in text, f"弹窗标题: {text}"

    def test_close_roof_modal(self, page):
        close_btn = page.locator(".modal-card .link-btn")
        click_and_wait(page, close_btn, 400)
        assert page.locator(".modal-card").count() == 0, "弹窗未关闭"

    def test_close_by_mask(self, page):
        # 再次打开
        click_and_wait(page, page.locator(".detail-panel .actions .primary:has-text('屋顶信息')"), 500)
        assert page.locator(".modal-card").is_visible()
        # 点遮罩关闭
        page.locator(".modal-mask").click(position={"x": 5, "y": 5})
        page.wait_for_timeout(400)
        assert page.locator(".modal-card").count() == 0, "点遮罩后弹窗未关闭"


# ================================================================
# M. 模块占位卡片
# ================================================================
class TestModulePanels:
    @pytest.mark.parametrize("mod", MODULES)
    def test_tab_click(self, page, mod):
        tab = page.locator(f".tab:has-text('{mod['name']}')")
        click_and_wait(page, tab, 500)
        active = page.locator(".tab.active")
        assert mod["name"] in active.text_content(), f"Tab 未激活: {mod['name']}"

    @pytest.mark.parametrize("mod", [m for m in MODULES if not m["ready"]])
    def test_module_placeholder(self, page, mod):
        tab = page.locator(f".tab:has-text('{mod['name']}')")
        click_and_wait(page, tab, 500)
        panel = page.locator(".module-panel")
        assert panel.is_visible(), f"{mod['name']} 占位面板未出现"
        text = panel.text_content()
        assert mod["name"] in text, f"面板标题不含模块名: {text[:60]}"
        assert "数据块" in text or "接入" in text or "预留" in text, f"面板内容: {text[:80]}"

    def test_module_has_blocks_list(self, page):
        tab = page.locator(".tab:has-text('健康监测')")
        click_and_wait(page, tab, 500)
        body = page.locator(".module-body")
        assert_visible(body, "模块内容")
        ul = body.locator("ul li")
        assert ul.count() > 0, "数据块列表为空"

    def test_module_dev_hint(self, page):
        body = page.locator(".module-body")
        text = body.text_content()
        assert "Panel.vue" in text or "开发提示" in text, f"缺少开发提示: {text[:80]}"

    def test_module_close(self, page):
        close_btn = page.locator(".module-card .link-btn:has-text('关闭')")
        if close_btn.count() == 0:
            pytest.skip("不在模块面板")
        click_and_wait(page, close_btn, 500)
        assert page.locator(".module-panel").count() == 0, "模块面板未关闭"
        active = page.locator(".tab.active")
        assert "全域态势" in active.text_content(), "关闭后未回到全域态势"

    @pytest.mark.parametrize("mod", [m for m in MODULES if not m["ready"]])
    def test_each_module_shows_its_blocks(self, page, mod):
        tab = page.locator(f".tab:has-text('{mod['name']}')")
        click_and_wait(page, tab, 500)
        text = page.locator(".module-body").text_content()
        assert mod["name"] in text
        # 每个模块应有至少 2 个数据块
        items = page.locator(".module-body ul li")
        assert items.count() >= 2, f"{mod['name']} 数据块不足: {items.count()}"
        # 关闭
        click_and_wait(page, page.locator(".module-card .link-btn"), 400)


# ================================================================
# N. 社区概览
# ================================================================
class TestCommunityOverview:
    def test_overview_visible(self, page):
        click_and_wait(page, page.locator(".reset-btn"), 500)
        title = page.locator(".detail-panel .panel-title h2")
        assert "社区概览" in title.text_content(), f"标题: {title.text_content()}"

    def test_overview_head(self, page):
        head = page.locator(".overview-head")
        assert_visible(head, "概览头")
        text = head.text_content()
        assert "馨福" in text or "社区" in text, f"概览头: {text[:60]}"

    def test_overview_stats(self, page):
        stats = page.locator(".detail-panel .building-stats")
        assert_visible(stats, "社区统计")
        text = stats.text_content()
        for kw in ["楼栋", "床位", "在住", "入住率"]:
            assert kw in text, f"社区统计缺少: {kw}"

    def test_care_level_distribution(self, page):
        sec = page.locator(".detail-panel .section:has-text('护理等级分布')")
        assert sec.count() > 0, "缺少护理等级分布"
        text = sec.text_content()
        for lv in CARE_LEVELS:
            assert lv in text, f"缺少护理等级: {lv}"

    def test_care_level_bars(self, page):
        bars = page.locator(".bar-row")
        assert bars.count() >= len(CARE_LEVELS), f"分布条数: {bars.count()}"

    def test_pending_events_list(self, page):
        sec = page.locator(".detail-panel .section:has-text('待处置事件')")
        assert sec.count() > 0, "缺少待处置事件"
        rows = sec.locator(".alert-row")
        assert rows.count() > 0, "待处置事件为空"

    def test_event_click_locates_room(self, page):
        sec = page.locator(".detail-panel .section:has-text('待处置事件')")
        if sec.locator(".alert-row").count() == 0:
            pytest.skip("无待处置事件")
        click_and_wait(page, sec.locator(".alert-row").first, 700)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert re.match(r"[A-F]-\d{3,4}", title.strip()), f"定位后: {title}"

    def test_quick_entries(self, page):
        click_and_wait(page, page.locator(".reset-btn"), 500)
        sec = page.locator(".detail-panel .section:has-text('快捷入口')")
        assert sec.count() > 0, "缺少快捷入口"
        text = sec.text_content()
        for kw in ["健康监测", "餐饮服务", "活动排期", "家属服务"]:
            assert kw in text, f"缺少快捷入口: {kw}"

    def test_quick_entry_toast(self, page):
        sec = page.locator(".detail-panel .section:has-text('快捷入口')")
        click_and_wait(page, sec.locator(".quick").first, 500)
        toast = page.locator(".toast")
        assert toast.is_visible(), "快捷入口无 toast"
        assert "预留" in toast.text_content() or "模块" in toast.text_content(), f"toast: {toast.text_content()}"


# ================================================================
# O. 空间树导航（楼层展开 / 房间点击）
# ================================================================
class TestTreeNavigation:
    def test_tree_expand_shows_floors(self, page):
        click_and_wait(page, page.locator(".reset-btn"), 400)
        # 点击 A 座展开
        building_row = page.locator(".tree-building").first
        click_and_wait(page, building_row.locator(".tree-row"), 500)
        floors = building_row.locator(".tree-floor")
        assert floors.count() == BUILDINGS[0]["floors"], f"楼层节点数: {floors.count()}"

    def test_tree_floor_row_click(self, page):
        building_row = page.locator(".tree-building").first
        floor_row = building_row.locator(".floor-row").first
        click_and_wait(page, floor_row, 600)
        # 应显示房间网格
        grid = page.locator(".room-grid")
        assert grid.count() > 0, "房间网格未出现"

    def test_tree_room_chip_click(self, page):
        chip = page.locator(".room-chip").first
        if chip.count() == 0:
            pytest.skip("无房间 chip")
        click_and_wait(page, chip, 700)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert re.match(r"[A-F]-\d{3,4}", title.strip()), f"点击 chip 后: {title}"

    def test_tree_room_chip_classes(self, page):
        chips = page.locator(".room-chip")
        assert chips.count() > 0, "无房间 chip"
        cls = chips.first.get_attribute("class") or ""
        assert "occupied" in cls or "alert" in cls or "" == cls, f"chip class: {cls}"

    def test_tree_building_active_class(self, page):
        click_and_wait(page, page.locator(".reset-btn"), 400)
        click_and_wait(page, page.locator(".tree-name").first, 500)
        building = page.locator(".tree-building").first
        assert "active" in (building.get_attribute("class") or ""), "选中楼栋未高亮"


# ================================================================
# P. 导航返回链路
# ================================================================
class TestNavigation:
    def test_full_drilldown_and_back(self, page):
        """社区 → 楼栋 → 楼层 → 房间 → 逐级返回。"""
        # 社区
        click_and_wait(page, page.locator(".reset-btn"), 400)
        assert "社区概览" in page.locator(".detail-panel .panel-title h2").text_content()

        # → 楼栋
        click_and_wait(page, page.locator(".tree-name").first, 500)
        assert "座" in page.locator(".detail-panel .panel-title h2").text_content() or \
               "中心" in page.locator(".detail-panel .panel-title h2").text_content()

        # → 楼层
        click_and_wait(page, page.locator(".floor-btn").first, 500)
        assert "1F" in page.locator(".detail-panel .panel-title h2").text_content()

        # → 房间
        click_and_wait(page, page.locator(".floor-room").first, 600)
        assert re.match(r"[A-F]-\d", page.locator(".detail-panel .panel-title h2").text_content().strip())

        # ← 返回楼层
        click_and_wait(page, page.locator(".detail-panel .link-btn:has-text('返回楼层')"), 500)
        assert "1F" in page.locator(".detail-panel .panel-title h2").text_content()

        # ← 返回楼栋
        click_and_wait(page, page.locator(".detail-panel .link-btn:has-text('返回楼栋')"), 500)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "座" in title or "中心" in title or "单元" in title

        # ← 返回社区
        click_and_wait(page, page.locator(".detail-panel .link-btn:has-text('返回社区')"), 500)
        assert "社区概览" in page.locator(".detail-panel .panel-title h2").text_content()

    def test_tree_back_to_panorama(self, page):
        click_and_wait(page, page.locator(".tree-name").first, 500)
        click_and_wait(page, page.locator(".space-tree .link-btn"), 500)
        assert "社区概览" in page.locator(".detail-panel .panel-title h2").text_content()

    def test_back_to_floor_from_room(self, page):
        click_and_wait(page, page.locator(".tree-name").first, 500)
        click_and_wait(page, page.locator(".floor-btn").first, 500)
        click_and_wait(page, page.locator(".floor-room").first, 600)
        btn = page.locator(".detail-panel .link-btn:has-text('返回楼层')")
        assert btn.count() > 0
        click_and_wait(page, btn, 500)
        title = page.locator(".detail-panel .panel-title h2").text_content()
        assert "F" in title, f"返回楼层后: {title}"


# ================================================================
# Q. 告警提示与 KPI 联动
# ================================================================
class TestAlertKpiSync:
    def test_alert_pill_count_matches_kpi(self, page):
        click_and_wait(page, page.locator(".reset-btn"), 400)
        pill_text = page.locator(".alert-pill").text_content()
        kpi_text = page.locator(".kpi-card").nth(2).text_content()
        pill_num = re.search(r"(\d+)", pill_text)
        kpi_num = re.search(r"(\d+)", kpi_text)
        assert pill_num and kpi_num, f"提取数字失败: pill={pill_text} kpi={kpi_text}"
        assert pill_num.group(1) == kpi_num.group(1), f"数量不一致: pill={pill_num.group(1)} kpi={kpi_num.group(1)}"

    def test_alert_level_badge(self, page):
        click_and_wait(page, page.locator(".tree-name").first, 500)
        sec = page.locator(".detail-panel .section:has-text('楼栋告警')")
        if sec.count() == 0:
            pytest.skip("无楼栋告警")
        badge = sec.locator(".level").first
        assert badge.count() > 0, "无告警级别标签"
        text = badge.text_content()
        assert text in ["紧急", "重要"], f"级别: {text}"


# ================================================================
# R. 全局 JS 错误最终检查
# ================================================================
class TestNoJsErrors:
    def test_no_js_errors_at_end(self, page):
        assert len(page.js_errors) == 0, f"测试过程中 JS 错误: {page.js_errors[:5]}"


# ================================================================
# 独立运行入口
# ================================================================
if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-v", "--tb=short", "-x"]))
