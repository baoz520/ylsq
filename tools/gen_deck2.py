# -*- coding: utf-8 -*-
"""生成《智慧养老社区》技能大赛汇报 PPT"""
import os
from lxml import etree
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.dml import MSO_LINE_DASH_STYLE
from pptx.oxml.ns import qn

# ---------------- 设计系统 ----------------
INK      = RGBColor(0x10, 0x2A, 0x33)
INK2     = RGBColor(0x2C, 0x4A, 0x54)
GRAY     = RGBColor(0x6A, 0x86, 0x8E)
GRAY_L   = RGBColor(0x9F, 0xB4, 0xBA)
DEEP     = RGBColor(0x0B, 0x35, 0x42)
DEEP2    = RGBColor(0x11, 0x5A, 0x66)
TEAL     = RGBColor(0x10, 0xA8, 0x99)
TEAL_D   = RGBColor(0x0B, 0x7C, 0x73)
MINT     = RGBColor(0xE4, 0xF5, 0xF2)
MINT2    = RGBColor(0xF1, 0xF9, 0xF8)
ORANGE   = RGBColor(0xF2, 0x7A, 0x3C)
ORANGE_L = RGBColor(0xFD, 0xF0, 0xE8)
BLUE     = RGBColor(0x2C, 0x6F, 0x9E)
BLUE_L   = RGBColor(0xE8, 0xF1, 0xF7)
WHITE    = RGBColor(0xFF, 0xFF, 0xFF)
PAPER    = RGBColor(0xF7, 0xFA, 0xFA)
LINE     = RGBColor(0xDC, 0xE7, 0xE7)

F  = "微软雅黑"
FN = "Bahnschrift"

W, H = 13.333, 7.5
L, R = 0.85, 12.48


def set_font(run, size=14, bold=False, color=INK, font=F, italic=False, spc=None):
    f = run.font
    f.name = font
    f.size = Pt(size)
    f.bold = bold
    f.italic = italic
    f.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    ea = rPr.find(qn('a:ea'))
    if ea is None:
        ea = etree.SubElement(rPr, qn('a:ea'))
    ea.set('typeface', font)
    if spc is not None:
        rPr.set('spc', str(int(spc * 100)))


def textbox(slide, x, y, w, h, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    tf.paragraphs[0].alignment = align
    return tb, tf


def para(tf, text, size=14, bold=False, color=INK, align=PP_ALIGN.LEFT,
         space_before=0, space_after=0, line=1.25, font=F, first=False, spc=None):
    p = tf.paragraphs[0] if first else tf.add_paragraph()
    p.alignment = align
    p.space_before = Pt(space_before)
    p.space_after = Pt(space_after)
    p.line_spacing = line
    r = p.add_run()
    r.text = text
    set_font(r, size, bold, color, font, spc=spc)
    return p


def txt(slide, x, y, w, h, text, size=14, bold=False, color=INK,
        align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, line=1.25, font=F, spc=None):
    tb, tf = textbox(slide, x, y, w, h, align, anchor)
    para(tf, text, size, bold, color, align, line=line, font=font, first=True, spc=spc)
    return tb


def rect(slide, x, y, w, h, fill=None, line_color=None, line_w=1.0,
         shape=MSO_SHAPE.RECTANGLE, radius=None, dash=None):
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    s.shadow.inherit = False
    if fill is None:
        s.fill.background()
    else:
        s.fill.solid()
        s.fill.fore_color.rgb = fill
    if line_color is None:
        s.line.fill.background()
    else:
        s.line.color.rgb = line_color
        s.line.width = Pt(line_w)
        if dash:
            s.line.dash_style = dash
    if radius is not None and shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        s.adjustments[0] = radius
    s.text_frame.word_wrap = True
    s.text_frame.margin_left = 0
    s.text_frame.margin_right = 0
    s.text_frame.margin_top = 0
    s.text_frame.margin_bottom = 0
    return s


def soft_shadow(shape, blur=16, dist=5, alpha=16, direction=5400000, color='0E2C34'):
    spPr = shape._element.spPr
    for e in spPr.findall(qn('a:effectLst')):
        spPr.remove(e)
    eff = etree.SubElement(spPr, qn('a:effectLst'))
    sh = etree.SubElement(eff, qn('a:outerShdw'))
    sh.set('blurRad', str(int(blur * 12700)))
    sh.set('dist', str(int(dist * 12700)))
    sh.set('dir', str(direction))
    sh.set('algn', 'ctr')
    sh.set('rotWithShape', '0')
    c = etree.SubElement(sh, qn('a:srgbClr'))
    c.set('val', color)
    a = etree.SubElement(c, qn('a:alpha'))
    a.set('val', str(int(alpha * 1000)))


def alpha_fill(shape, pct):
    """pct: 0-100 opacity"""
    clr = shape.fill.fore_color._xFill.find(qn('a:srgbClr'))
    a = etree.SubElement(clr, qn('a:alpha'))
    a.set('val', str(int(pct * 1000)))


def alpha_line(shape, pct):
    clr = shape.line.color._xFill.find(qn('a:srgbClr'))
    a = etree.SubElement(clr, qn('a:alpha'))
    a.set('val', str(int(pct * 1000)))


def gradient_bg(slide, c1, c2, angle=45):
    s = rect(slide, 0, 0, W, H, fill=c1)
    f = s.fill
    f.gradient()
    f.gradient_angle = angle
    st = f.gradient_stops
    st[0].color.rgb = c1
    st[0].position = 0.0
    st[1].color.rgb = c2
    st[1].position = 1.0
    return s


PAGE = [0]


def content_header(slide, num, title, kicker, dark=False):
    c1 = TEAL if not dark else RGBColor(0x5F, 0xD6, 0xC7)
    rect(slide, L, 0.62, 0.30, 0.075, fill=ORANGE)
    txt(slide, L + 0.42, 0.52, 6.0, 0.28, num, 10, True, c1, font=FN, line=1.0, spc=1.4)
    txt(slide, L, 0.86, 10.6, 0.62, title, 27, True, INK if not dark else WHITE, line=1.1)
    if kicker:
        txt(slide, L, 1.50, 10.9, 0.34, kicker, 11.5, False, GRAY, line=1.2)
    rect(slide, L, 1.86, 11.63, 0.012, fill=LINE if not dark else RGBColor(0x3A, 0x5C, 0x64))


def footer(slide, dark=False, label="智慧养老社区 · 多源感知与数字孪生赋能智慧康养"):
    c = GRAY_L if not dark else RGBColor(0x6E, 0x92, 0x99)
    txt(slide, L, 7.08, 8.0, 0.22, label, 8.5, False, c, line=1.0)
    PAGE[0] += 1
    txt(slide, 11.0, 7.06, 1.48, 0.26, "%02d" % PAGE[0], 10, True, c, align=PP_ALIGN.RIGHT, font=FN, line=1.0)


def notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text


def new(_=None):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg = rect(s, 0, 0, W, H, fill=PAPER)
    return s


def big_num(slide, x, y, num, unit, w=2.6, h=0.9, size=46, unit_size=13, color=INK, align=PP_ALIGN.LEFT):
    tb, tf = textbox(slide, x, y, w, h, align)
    p = tf.paragraphs[0]
    p.alignment = align
    p.line_spacing = 1.0
    r1 = p.add_run()
    r1.text = num
    set_font(r1, size, True, color, FN)
    if unit:
        r2 = p.add_run()
        r2.text = " " + unit
        set_font(r2, unit_size, True, color, F)
    return tb


def pill(slide, x, y, w, h, text, size=10, color=TEAL_D, bg=MINT, bold=False):
    s = rect(slide, x, y, w, h, fill=bg, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5)
    tf = s.text_frame
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = Inches(0.06)
    tf.margin_right = Inches(0.06)
    para(tf, text, size, bold, color, PP_ALIGN.CENTER, first=True, line=1.0)
    return s


# ---------------- 建 Presentation ----------------
prs = Presentation()
prs.slide_width = Inches(W)
prs.slide_height = Inches(H)


# =========================================================
# 01 封面
# =========================================================
s = prs.slides.add_slide(prs.slide_layouts[6])
gradient_bg(s, RGBColor(0x08, 0x2B, 0x37), RGBColor(0x0E, 0x5A, 0x63), 40)

for i, (cx, cy, d, op) in enumerate([(11.9, 1.1, 6.6, 9), (11.9, 1.1, 4.6, 13), (11.9, 1.1, 2.8, 20)]):
    c = rect(s, cx - d / 2, cy - d / 2, d, d, fill=None,
             line_color=RGBColor(0x7F, 0xE2, 0xD5), line_w=0.9, shape=MSO_SHAPE.OVAL)
    alpha_line(c, op)

for i in range(11):
    for j in range(4):
        d = rect(s, 9.35 + i * 0.34, 4.62 + j * 0.30, 0.045, 0.045, fill=RGBColor(0x7F, 0xE2, 0xD5), shape=MSO_SHAPE.OVAL)
        alpha_fill(d, 26)

rect(s, 0.95, 1.02, 0.34, 0.075, fill=ORANGE)
txt(s, 1.42, 0.88, 8.8, 0.34, "2026 年职业院校技能大赛　·　人工智能赛道　·　高职组", 11.5, False, RGBColor(0x9A, 0xD8, 0xD0))

txt(s, 0.93, 1.50, 9.2, 0.95, "馨福颐养", 56, True, WHITE, line=1.05)
txt(s, 0.95, 2.42, 10.2, 0.5, "智慧养老社区数字孪生系统", 26, False, RGBColor(0xC7, 0xEC, 0xE6), line=1.2)

tb, tf = textbox(s, 0.95, 3.16, 8.8, 0.9)
para(tf, "多源感知 · 行为识别 · 数字孪生 · 闭环处置", 16, False, RGBColor(0x8F, 0xC9, 0xC2), first=True, line=1.4)

rect(s, 0.95, 4.16, 1.55, 0.05, fill=ORANGE)
txt(s, 2.72, 4.04, 6.8, 0.3, "智慧康养数智化应用方向 / 项目方案汇报", 11.5, False, RGBColor(0x8F, 0xC9, 0xC2))

for i, t in enumerate(["6 栋 / 278 房", "344 位长者", "96.77% 准确率", "2 秒级同步"]):
    pill(s, 0.95 + i * 2.05, 4.56, 1.86, 0.42, t, 9.5, RGBColor(0xCF, 0xEE, 0xE9), RGBColor(0x1B, 0x5B, 0x63))

rect(s, 0.95, 6.42, 11.4, 0.012, fill=RGBColor(0x3D, 0x6C, 0x74))
txt(s, 0.95, 6.62, 11.4, 0.3, "参赛团队：＿＿＿＿＿＿　　指导教师：＿＿＿＿＿＿　　汇报时间：2026 年 12 月", 11, False, RGBColor(0x88, 0xB6, 0xBC))
notes(s, "各位评委老师好，我们汇报的是《馨福颐养——智慧养老社区数字孪生系统》。系统由现场硬件与数据中转、行为识别算法、3D 数字孪生和运营后台四部分组成，目前已在 6 栋楼、278 间房、344 位长者的演示环境中跑通从设备到处置的完整链路。")

# =========================================================
# 02 目录
# =========================================================
s = new(s)
rect(s, 0, 0, 4.15, H, fill=DEEP)
for i, (cy, d, op) in enumerate([(1.2, 5.4, 8), (1.2, 3.2, 14)]):
    c = rect(s, 4.15 - d / 2, cy - d / 2, d, d, fill=None, line_color=RGBColor(0x7F, 0xE2, 0xD5), line_w=0.8, shape=MSO_SHAPE.OVAL)
    alpha_line(c, op)
rect(s, 0.9, 1.18, 0.32, 0.07, fill=ORANGE)
txt(s, 0.9, 1.36, 2.6, 0.4, "CONTENTS", 12, True, RGBColor(0x86, 0xC9, 0xC1), font=FN, spc=2)
txt(s, 0.88, 2.05, 2.6, 1.0, "目 录", 42, True, WHITE, line=1.1)
txt(s, 0.9, 3.45, 2.9, 2.2, "五个部分\n讲清一套\n能跑的系统", 13, False, RGBColor(0x9A, 0xC8, 0xC6), line=1.7)
txt(s, 0.9, 6.35, 2.9, 0.3, "2026 技能大赛 · 项目汇报", 9.5, False, RGBColor(0x6E, 0x9A, 0xA0))

items = [
    ("01", "项目概况", "现场看不见 · 运营算不清 · 风险管不住"),
    ("02", "系统方案", "五端组成 · 数据链路 · 两类场景 · 数字孪生"),
    ("03", "核心技术", "告警闭环 · 数据中转 · 硬件接入 · 行为识别"),
    ("04", "运行成效", "性能指标 · 口径边界 · 验证清单"),
    ("05", "团队与展望", "四岗分工 · 演示脚本 · 应用价值"),
]
y0 = 1.30
for i, (n, t, d) in enumerate(items):
    y = y0 + i * 1.10
    tb2, tf2 = textbox(s, 4.62, y - 0.12, 1.0, 0.48, anchor=MSO_ANCHOR.MIDDLE)
    para(tf2, n, 26, True, RGBColor(0xC8, 0xDD, 0xDA), first=True, line=1.0, font=FN)
    txt(s, 5.62, y - 0.10, 3.2, 0.42, t, 19, True, INK, line=1.1)
    txt(s, 5.62, y + 0.31, 6.6, 0.3, d, 10.5, False, GRAY, line=1.1)
    rect(s, 4.62, y + 0.76, 7.55, 0.01, fill=LINE)
footer(s, label="")
notes(s, "汇报分五个部分：为什么做、系统怎么组成、四个子系统的核心技术、跑出来什么结果、谁在做以及现场怎么演示。")

# =========================================================
# 03 背景与痛点
# =========================================================
s = new(s)
content_header(s, "01 / BACKGROUND", "三类问题，倒逼一套能看、能算、能管的系统", "面向养老机构日常运营的真实痛点，而非单一功能堆叠")

stats = [("3.1", "亿", "60 岁及以上人口", "占总人口 22.0%"),
         ("90", "%", "选择居家 / 社区养老", "机构与社区是主战场"),
         ("278", "间", "本项目纳管房间", "6 栋楼 · 396 张床位"),
         ("1790", "台", "接入设备", "在线 1655 · 离线 135")]
cw = 2.73
for i, (num, unit, label, note) in enumerate(stats):
    x = L + i * (cw + 0.24)
    c = rect(s, x, 2.02, cw, 1.42, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
    soft_shadow(c, 14, 4, 10)
    big_num(s, x + 0.26, 2.14, num, unit, w=cw - 0.5, h=0.62, size=34, unit_size=12, color=TEAL_D)
    txt(s, x + 0.26, 2.82, cw - 0.45, 0.26, label, 11, True, INK, line=1.0)
    txt(s, x + 0.26, 3.08, cw - 0.45, 0.24, note, 9.5, False, GRAY, line=1.0)

cols = [
    ("现场看不见", "某栋楼某一层某个房间住着谁、体征如何、设备是否在线，只能靠人跑、靠电话问。", "→ 3D 数字孪生：四级下钻"),
    ("运营算不清", "入住率、收入结构、人力负荷分散在多张表里，月度复盘靠手工汇总。", "→ 运营后台：九页台账"),
    ("风险管不住", "跌倒、离床、燃气超标发生的那几秒没有提醒，事后也说不清谁处理的。", "→ 告警闭环：五状态留痕"),
]
for i, (t, d, tag) in enumerate(cols):
    x = L + i * 3.94
    rect(s, x, 3.72, 0.28, 0.045, fill=ORANGE if i == 2 else TEAL)
    txt(s, x, 3.86, 3.5, 0.34, t, 15.5, True, INK, line=1.1)
    txt(s, x, 4.26, 3.55, 1.10, d, 10.5, False, INK2, line=1.62)
    txt(s, x, 5.36, 3.55, 0.28, tag, 9.5, True, TEAL_D, line=1.0)

rect(s, L, 5.86, 11.63, 0.86, fill=MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
txt(s, L + 0.34, 6.02, 0.34, 0.4, "“", 26, True, TEAL, font=FN, line=1.0)
txt(s, L + 0.78, 6.06, 10.4, 0.44, "一个 3D 前端 + 一个运营后台 + 一个业务后端，共享同一份数据，2 秒内互相看见。", 13, True, TEAL_D, line=1.0)
footer(s)
notes(s, "先看问题。养老机构同时面对三件事：现场看不见、运营算不清、风险管不住。我们的做法不是再做一个 App，而是用'一个 3D 前端 + 一个后台 + 一个后端'共享同一份数据，任何一端的变化 2 秒内同步到另一端。")

# =========================================================
# 04 系统组成
# =========================================================
s = new(s)
content_header(s, "02 / SYSTEM", "五个子系统，一套数据底座", "四名学生各负责一个子系统，通过统一空间编码与统一报文对接")

parts = [("01", "现场硬件", "烟感 / 温感探测器 · ADAM 采集模块 · N720 边缘网关", "Socket TCP"),
         ("02", "数据中转", "twin-1 统一帧 · 认证入库 · 格式转换 · 断网补发", "9000 / 8888"),
         ("03", "行为识别", "YOLOv8n-pose · 17 关键点 · 六类异常行为", "ONNX CPU"),
         ("04", "数字孪生", "Vue3 + Three.js · 四级下钻 · 七图层 · 风险热力", "5174"),
         ("05", "运营后台", "九页台账 · 告警闭环 · 健康 / 服务 / 分析", "5175 / 5000")]
for i, (n, t, d, tag) in enumerate(parts):
    x = L + i * 2.36
    c = rect(s, x, 2.02, 2.24, 3.24, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(c, 14, 4, 9)
    txt(s, x + 0.24, 2.20, 0.6, 0.3, n, 10, True, TEAL, font=FN, line=1.0)
    txt(s, x + 0.24, 2.50, 1.9, 0.32, t, 14.5, True, INK, line=1.0)
    txt(s, x + 0.24, 2.94, 1.82, 1.60, d, 9, False, INK2, line=1.5)
    pill(s, x + 0.24, 4.62, 1.76, 0.32, tag, 8, TEAL_D, MINT)

# 底部：共享数据底座
base = rect(s, L, 5.58, 11.63, 0.86, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.14)
txt(s, L + 0.34, 5.72, 4.2, 0.3, "共享数据底座", 12, True, RGBColor(0x8F, 0xDC, 0xD2), line=1.0)
txt(s, L + 0.34, 6.04, 10.9, 0.28, "统一空间编码（A-108）· 统一事件编号 · 统一时钟 · SQLite 七张表（空间 / 设备 / 长者 / 事件 / 任务 / 时间线 / 风险统计）", 9.5, False, RGBColor(0xBF, 0xDD, 0xDA), line=1.0)
footer(s)
notes(s, "系统由五个子系统组成：现场硬件、数据中转、行为识别、3D 数字孪生、运营后台。它们不是五个孤岛，下面这条共享数据底座把空间编码、事件编号、时钟和数据库统一起来，同一件事在五个端看到的是同一条记录。")

# =========================================================
# 05 数据链路
# =========================================================
s = new(s)
content_header(s, "02 / DATA FLOW", "一次数据，从探测器到三维房间", "探测器只出开关量与模拟量，由采集模块与边缘网关转成 Socket 报文")

flow = [("现场探测器", "烟感 / 温感\n开关量·模拟量", "01"),
        ("采集模块", "ADAM-3520\nADAM-4017+", "02"),
        ("边缘网关", "N720\nSocket TCP", "03"),
        ("数据中转", "twin-1 统一帧\n认证·入库·转发", "04"),
        ("业务后端", "Flask + SQLite\nREST + WS", "05"),
        ("三维 / 后台", "5174 · 5175\n2 秒内可见", "06")]
for i, (t, d, n) in enumerate(flow):
    x = L + i * 1.95
    c = rect(s, x, 2.10, 1.80, 1.70, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
    soft_shadow(c, 12, 3, 8)
    rect(s, x + 0.22, 2.24, 0.26, 0.05, fill=TEAL if i < 5 else ORANGE)
    txt(s, x + 0.22, 2.34, 1.4, 0.30, t, 11.5, True, INK, line=1.0)
    tb, tf = textbox(s, x + 0.22, 2.68, 1.42, 0.72)
    for j, ln in enumerate(d.split("\n")):
        para(tf, ln, 8.5, False, GRAY, first=(j == 0), line=1.35)
    txt(s, x + 0.22, 3.46, 0.4, 0.24, n, 8, True, RGBColor(0xC8, 0xDD, 0xDA), font=FN, line=1.0)
    if i < 5:
        txt(s, x + 1.80, 2.86, 0.24, 0.24, "▶", 7, True, TEAL, line=1.0)

# 两条支路
txt(s, L, 4.06, 5.4, 0.28, "三条链路并行，互为兜底", 11, True, GRAY, line=1.0)
lanes = [("HTTP 轮询 2 秒", "主通道，链路短、易排查；失败保留上一次数据"),
         ("WebSocket 推送", "告警与遥测到达即推，断线指数退避重连并补拉"),
         ("TCP 8888 接入", "设备直连，按行分帧，兼容粘包半包与字段别名")]
for i, (k, v) in enumerate(lanes):
    x = L + i * 3.94
    c = rect(s, x, 4.40, 3.78, 1.06, fill=MINT2 if i != 1 else MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.08)
    txt(s, x + 0.26, 4.54, 3.2, 0.26, k, 10.5, True, TEAL_D, line=1.0)
    txt(s, x + 0.26, 4.84, 3.24, 0.52, v, 8.5, False, INK2, line=1.35)

txt(s, L, 5.72, 11.6, 0.3, "报文示例（告警）", 10, True, GRAY, line=1.0)
code = rect(s, L, 6.02, 11.63, 0.74, fill=RGBColor(0x0E, 0x2A, 0x33), shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
txt(s, L + 0.24, 6.14, 11.2, 0.54, '{"type":"alert","roomId":"A-108","alertType":"跌倒告警","level":"紧急","source":"A座卫生间毫米波雷达"}', 8.5, False, RGBColor(0x9F, 0xE0, 0xD6), font="Consolas", line=1.2)
footer(s)
notes(s, "这是数据链路。探测器本身不会上网，信号先进 ADAM 采集模块，再由 N720 边缘网关以 Socket 上报；中转枢纽统一成 twin-1 帧，认证、入库、再做格式转换送到业务后端；最后 3D 端和后台在 2 秒内看到。三条链路并行，轮询是主通道，WebSocket 管实时，TCP 管设备直连。")

# =========================================================
# 06 两类场景
# =========================================================
s = new(s)
content_header(s, "02 / TWO SCENARIOS", "机构做深度，居家做轻量", "同一套后端与事件模型，两种空间表达")

sc = [
    ("场景一", "集中式养老社区", "6 栋 · 278 间 · 344 人", [
        ("空间", "社区 → 楼栋 → 楼层 → 房间，四级三维下钻"),
        ("能力", "剖切看室内、传感器第一视角、七图层态势"),
        ("风险", "毫米波 / 摄像头识别跌倒，燃气与烟感直连告警"),
        ("闭环", "3D 弹窗定位 → 后台派单 → 待复核 → 已闭环"),
    ], TEAL),
    ("场景二", "独居家庭", "2D 户型 · 8 个点位", [
        ("空间", "SVG 户型图：厨房、卧室、客厅、卫生间、玄关"),
        ("能力", "点位与列表双向联动，在线 / 离线 / 告警三态"),
        ("风险", "燃气报警器告警时厨房区域与点位同时红色高亮"),
        ("闭环", "门磁离线显示最后上报时间，社区按点位上门"),
    ], ORANGE),
]
for i, (tag, name, sub, rows, col) in enumerate(sc):
    x = L + i * 5.92
    card = rect(s, x, 2.02, 5.71, 4.24, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.04)
    soft_shadow(card, 16, 4, 10)
    head = rect(s, x, 2.02, 5.71, 0.90, fill=col, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.09)
    rect(s, x, 2.58, 5.71, 0.34, fill=col)
    txt(s, x + 0.30, 2.12, 1.0, 0.24, tag, 10, True, WHITE, line=1.0)
    txt(s, x + 0.30, 2.34, 3.4, 0.36, name, 18, True, WHITE, line=1.05)
    txt(s, x + 3.60, 2.40, 1.85, 0.26, sub, 9, False, RGBColor(0xF2, 0xFF, 0xFD), align=PP_ALIGN.RIGHT, line=1.0)
    for j, (k, v) in enumerate(rows):
        ry = 3.12 + j * 0.78
        txt(s, x + 0.30, ry, 0.72, 0.3, k, 10, True, col, line=1.0)
        txt(s, x + 1.06, ry - 0.02, 4.40, 0.66, v, 9.5, False, INK2, line=1.45)
        if j < 3:
            rect(s, x + 0.30, ry + 0.64, 5.15, 0.008, fill=RGBColor(0xEC, 0xF2, 0xF2))

txt(s, L, 6.44, 11.6, 0.28, "两端共用同一套事件表：同一条告警在 3D 房间、后台工单与独居户型里是同一个 event_id。", 10, True, TEAL_D, line=1.0)
footer(s)
notes(s, "两类场景。机构场景做深度：三级下钻到房间、剖切、传感器视角；独居场景做轻量：一张 SVG 户型加 8 个点位，成本低、可复制。两边共用同一套事件表，同一条告警在三个界面是同一个 event_id。")

# =========================================================
# 07 数字孪生
# =========================================================
s = new(s)
content_header(s, "02 / DIGITAL TWIN", "数字孪生：从社区一路看到床头", "程序化建模，不依赖外部模型文件；场景数据与后端业务数据同源")

outer = rect(s, L, 2.02, 6.28, 4.24, fill=WHITE, line_color=RGBColor(0xD8, 0xE6, 0xE5), line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.04)
soft_shadow(outer, 14, 4, 8)
txt(s, L + 0.30, 2.16, 2.4, 0.26, "四级空间下钻", 12, True, INK, line=1.0)
lv = [("社区 · 6 栋", 1.15, 2.55, 5.55, 2.95, DEEP, 9),
      ("楼栋 · 6F", 1.50, 2.95, 4.85, 2.25, DEEP2, 10),
      ("楼层 · 16 间", 1.85, 3.35, 4.15, 1.55, TEAL_D, 12),
      ("房间 · 25㎡", 2.20, 3.75, 3.45, 0.85, TEAL, 22)]
for name, x, y, w, hh, col, op in lv:
    c = rect(s, x, y, w, hh, fill=None, line_color=col, line_w=1.3, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    if name.startswith("房间"):
        c.fill.solid(); c.fill.fore_color.rgb = MINT
    else:
        alpha_line(c, op + 30)
    txt(s, x + 0.16, y + 0.08, 1.6, 0.24, name, 9, True, col, line=1.0)
for i, (dx, dy) in enumerate([(0.35, 0.36), (1.05, 0.52), (1.75, 0.34), (2.45, 0.50), (2.95, 0.30)]):
    d = rect(s, 2.20 + dx, 3.75 + dy, 0.10, 0.10, fill=ORANGE, shape=MSO_SHAPE.OVAL)
    if i == 3:
        r2 = rect(s, 2.20 + dx - 0.13, 3.75 + dy - 0.13, 0.36, 0.36, fill=None, line_color=ORANGE, line_w=0.9, shape=MSO_SHAPE.OVAL)
        alpha_line(r2, 50)
txt(s, L + 0.30, 5.70, 5.6, 0.26, "镜头按缓动飞行 0.9–1.6 秒，绝不瞬移；进楼层隐藏上方楼层与屋顶，进房间切开外墙。", 8.5, False, GRAY, line=1.0)
txt(s, L + 0.30, 5.97, 5.6, 0.24, "房间内可切换独立传感器视角：空调、新风、门磁、温湿度、灯控落到具体位置。", 8.5, False, GRAY, line=1.0)

caps = [("紧急告警弹窗", "紧急级别全屏弹出，一键定位房间，10 秒同源去重"), ("七图层态势", "常态 / 风险 / 热力 / 设备 / 护理 / 能耗 / 人员"),
        ("风险热力图", "今日 / 近 7 天 / 近 30 天，按事件类型筛选"), ("事件时间线", "创建、派单、处理、复核、闭环逐步骤回放")]
txt(s, 7.48, 2.02, 4.6, 0.3, "三维端能做什么", 13, True, INK, line=1.0)
for i, (k, v) in enumerate(caps):
    y = 2.48 + i * 0.98
    c = rect(s, 7.48, y, 5.00, 0.82, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.08)
    soft_shadow(c, 10, 3, 6)
    rect(s, 7.48, y + 0.14, 0.05, 0.54, fill=TEAL)
    txt(s, 7.72, y + 0.12, 4.4, 0.26, k, 11, True, INK, line=1.0)
    txt(s, 7.72, y + 0.40, 4.6, 0.30, v, 8.5, False, GRAY, line=1.0)

txt(s, L, 6.44, 11.6, 0.28, "场景由 community.js 结构化数据在运行时生成：6 栋楼的楼层、房号规则、床位、住客、护理等级与初始告警。", 9, False, GRAY, line=1.0)
footer(s)
notes(s, "3D 数字孪生不是导入模型，而是用结构化数据在运行时生成，所以改一个房间只需要改一条数据。四级下钻用 0.9 到 1.6 秒的缓动飞行，进楼层隐藏上方楼层和屋顶，进房间切开外墙，室内还能切到传感器第一视角。")

# =========================================================
# 08 运营后台
# =========================================================
s = new(s)
content_header(s, "02 / DASHBOARD", "九个页面，把运营装进一块屏", "零依赖原生 SPA，图表全部 SVG 手绘，体积几乎为零、打印截图都清晰")

pages = [("仪表盘", "在住 / 入住率 / 开放告警 / 当班护理，12 个月趋势", "87% 入住"),
         ("实时告警", "工单表 2 秒刷新，五状态推进，闭环不可回退", "五状态"),
         ("楼栋房间", "278 间房台账，按楼栋楼层筛选，CO₂ 超 1000 标红", "278 间"),
         ("设备状态", "12 类设备在线率，先看短板再看全量", "97.5%"),
         ("健康档案", "344 位长者体征、慢病分布、今日用药执行", "974 人次"),
         ("生活服务", "供餐、活动、保洁、探访四类事务一屏", "598 份"),
         ("运营分析", "收入 128 万 / 成本 98 万 / 利润 30 万", "30 万"),
         ("风险热力", "SVG 平面散点 + 空间风险排行，与 3D 同源", "Top 12"),
         ("系统设置", "API 地址、刷新间隔、连接测试、接口清单", "2s / 5s")]
for i, (t, d, tag) in enumerate(pages):
    x = L + (i % 3) * 3.94
    y = 2.02 + (i // 3) * 1.54
    c = rect(s, x, y, 3.78, 1.38, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
    soft_shadow(c, 10, 3, 6)
    rect(s, x + 0.26, y + 0.16, 0.22, 0.22, fill=TEAL if i % 3 else DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25)
    txt(s, x + 0.58, y + 0.12, 2.0, 0.28, t, 11.5, True, INK, line=1.0)
    txt(s, x + 2.55, y + 0.16, 1.05, 0.24, tag, 8.5, True, TEAL_D, align=PP_ALIGN.RIGHT, line=1.0)
    txt(s, x + 0.26, y + 0.56, 3.28, 0.68, d, 8.8, False, GRAY, line=1.4)

txt(s, L, 6.62, 11.6, 0.28, "另有独居家庭 2D 页（home.html）：SVG 户型 + 8 个点位，厨房燃气告警时区域与点位同时红色高亮。", 9, False, GRAY, line=1.0)
footer(s)
notes(s, "运营后台九个页面：仪表盘、实时告警、楼栋房间、设备状态、健康档案、生活服务、运营分析、风险热力、系统设置。没有引入图表库，所有图表都是原生 SVG 画出来的，好处是体积几乎为零、截图打印都清晰。")

# =========================================================
# 09 七图层与热力
# =========================================================
s = new(s)
content_header(s, "02 / LAYERS", "七种看法，同一份现场数据", "图层切换只改配色与图例，不重建场景；热力按空间坐标聚合事件")

layers = [("常态", "在住 / 空置 / 告警", RGBColor(0x6F, 0xC7, 0xAE)),
          ("风险", "紧急红 / 重要橙", RGBColor(0xEF, 0x44, 0x44)),
          ("热力", "事件密度连续色带", RGBColor(0xFF, 0x8A, 0x3D)),
          ("设备", "在线绿 / 离线砖红", RGBColor(0xB0, 0x4A, 0x3C)),
          ("护理", "超时 / 处理中 / 待办", RGBColor(0xF5, 0xC2, 0x4C)),
          ("能耗", "高耗暖橙 / 正常青绿", RGBColor(0xE8, 0x8B, 0x4A)),
          ("人员", "在住青绿 / 空置浅灰", RGBColor(0x9A, 0xB8, 0xB6))]
for i, (t, d, c) in enumerate(layers):
    x = L + i * 1.62
    c1 = rect(s, x, 2.06, 1.50, 0.62, fill=c, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
    tf = c1.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, t, 10, True, WHITE if i not in (4, 6) else INK, PP_ALIGN.CENTER, first=True, line=1.0)
    txt(s, x, 2.76, 1.50, 0.44, d, 7.5, False, GRAY, align=PP_ALIGN.CENTER, line=1.3)

# 热力示意
hm = rect(s, L, 3.40, 6.28, 2.36, fill=WHITE, line_color=RGBColor(0xDD, 0xEA, 0xE9), line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.04)
soft_shadow(hm, 12, 3, 7)
txt(s, L + 0.26, 3.52, 3.0, 0.26, "风险热力（演示库快照）", 10, True, INK, line=1.0)
pts = [(2.10, 4.52, 0.62, 32), (2.95, 5.10, 0.86, 24), (3.95, 4.36, 0.44, 36), (4.85, 5.20, 0.66, 28),
       (5.55, 4.28, 0.34, 40), (6.30, 5.02, 0.52, 34), (1.55, 5.26, 0.30, 42), (4.05, 5.44, 0.26, 44)]
for cx, cy, r, op in pts:
    d = rect(s, cx - r / 2, cy - r / 2, r, r, fill=RGBColor(0xFF, 0x6B, 0x35), shape=MSO_SHAPE.OVAL)
    alpha_fill(d, op)
for i, t in enumerate(["今日", "7 天", "30 天"]):
    pill(s, L + 4.06 + i * 0.68, 3.48, 0.64, 0.26, t, 6.8, TEAL_D if i else WHITE, MINT if i else TEAL)
txt(s, L + 0.26, 5.94, 5.8, 0.26, "圆点半径与颜色随事件数变化：1 起绿、2 起橙、3 起及以上红", 8.5, False, GRAY, line=1.0)
txt(s, L + 0.26, 6.20, 5.8, 0.26, "3D 端用发光圆盘，后台用 SVG 散点，共用 /api/risk/heatmap", 8.5, False, GRAY, line=1.0)

# 右：护理任务与超时
txt(s, 7.48, 3.40, 4.6, 0.28, "护理任务空间化", 11.5, True, INK, line=1.0)
tasks = [("待处理", "29 条", RGBColor(0xF5, 0xC2, 0x4C)), ("处理中", "12 条", RGBColor(0xF2, 0x7A, 0x3C)),
         ("已完成", "7 条", RGBColor(0x2E, 0xA8, 0x8C)), ("超时", "红色高亮", RGBColor(0xEF, 0x44, 0x44))]
for i, (k, v, c) in enumerate(tasks):
    y = 3.76 + i * 0.54
    rect(s, 7.48, y + 0.04, 0.16, 0.16, fill=c, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.3)
    txt(s, 7.76, y - 0.02, 1.8, 0.26, k, 9.5, False, INK2, line=1.0)
    txt(s, 9.60, y - 0.02, 1.4, 0.26, v, 9.5, True, INK, line=1.0)
txt(s, 7.48, 6.02, 5.0, 0.26, "任务按 due_at 判超时，按 space_id 着色，悬浮窗显示任务摘要。", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "同一个场景可以切换七种图层：常态、风险、热力、设备、护理任务、能耗、人员。切图层只改配色和图例，不重建场景，所以切换是瞬时的。热力图把事件按空间坐标投到平面上，3D 端和后台共用同一个接口。")

# =========================================================
# 10 告警闭环
# =========================================================
s = new(s)
content_header(s, "03 / CLOSURE", "告警不是弹窗，是一条走完的流程", "五状态单向推进，每次推进都记录处理人与时间，已闭环不可回退")

states = ["待处置", "已派单", "处理中", "待复核", "已闭环"]
sw2 = 2.24
for i, t in enumerate(states):
    x = L + i * (sw2 + 0.085)
    col = DEEP if i == 0 else (TEAL_D if i < 4 else ORANGE)
    c = rect(s, x, 2.16, sw2, 0.86, fill=col, shape=MSO_SHAPE.PENTAGON if i == 0 else MSO_SHAPE.CHEVRON)
    tf = c.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, t, 12, True, WHITE, PP_ALIGN.CENTER, first=True, line=1.0)
for i, t in enumerate(["派单 / 指定责任人", "开始处理", "提交复核", "确认闭环 / 退回", "只读归档"]):
    txt(s, L + i * (sw2 + 0.085) + 0.10, 3.10, sw2 - 0.2, 0.26, t, 8, False, GRAY, align=PP_ALIGN.CENTER, line=1.0)

# 三段说明
row = [("两层去重", "TCP 侧按「房间 + 类型 + 级别」10 秒窗口去重；前端按「ID + 时间 + 来源 + 房间」会话去重", "同一条事件最多一条工单、一次弹窗"),
       ("时间线回放", "/api/events/{id}/timeline 按序返回创建、派单、处理、复核、闭环，可逐步骤回放", "复盘时镜头同步对准事件空间"),
       ("待复核环节", "处理人提交后不直接闭环，必须由负责人确认；退回则回到处理中", "防止「自己派单自己闭环」")]
for i, (k, v, tag) in enumerate(row):
    x = L + i * 3.94
    c = rect(s, x, 3.62, 3.78, 1.86, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(c, 12, 3, 8)
    txt(s, x + 0.28, 3.76, 3.2, 0.28, k, 12, True, TEAL_D, line=1.0)
    txt(s, x + 0.28, 4.10, 3.24, 0.90, v, 8.5, False, INK2, line=1.45)
    txt(s, x + 0.28, 5.10, 3.24, 0.26, "→ " + tag, 8, True, GRAY, line=1.0)

# 弹窗与联动
alert = rect(s, L, 5.72, 7.30, 0.86, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.12)
rect(s, L + 0.02, 5.74, 0.10, 0.82, fill=ORANGE)
txt(s, L + 0.34, 5.84, 2.6, 0.26, "紧急告警 · A-108 卫生间", 11, True, WHITE, line=1.0)
txt(s, L + 0.34, 6.14, 6.5, 0.30, "跌倒告警 · 毫米波雷达 · 09:41:22 　→　 点击定位房间，3D 镜头直接飞到床位", 8.5, False, RGBColor(0xBF, 0xDD, 0xDA), line=1.0)
txt(s, 8.36, 5.96, 4.1, 0.5, "同一条事件，在 3D 弹窗、后台工单、\n独居户型里是同一个 event_id。", 9.5, True, TEAL_D, line=1.3)
footer(s)
notes(s, "告警闭环是整套系统的价值落点。五个状态单向推进，每一步都记处理人和时间；处理完还要提交复核，负责人确认才算闭环。重复上报有两层去重：后端 TCP 10 秒窗口，前端按四元组去重，所以同一条事件最多一条工单、一次弹窗。")

# =========================================================
# 11 数据中转
# =========================================================
s = new(s)
content_header(s, "03 / DATA HUB", "数据中转：接得进、存得下、发得出、管得住", "Ubuntu 虚拟机 192.168.1.210，五个 systemd 服务常驻，全部 Socket TCP 长连接")

goals = [("接得进", "不同板块的硬件、App、传感器用同一种方式接入"), ("存得下", "InfluxDB 时序库 + JSONL 双写，每帧可追溯"),
         ("发得出", "格式 A / B 自动转换，只推变化、可限速"), ("管得住", "控制台 8090 上直接增删通道、改速度、断连接")]
for i, (k, v) in enumerate(goals):
    x = L + i * 2.94
    c = rect(s, x, 2.02, 2.80, 0.92, fill=MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
    txt(s, x + 0.22, 2.12, 2.4, 0.26, k, 11, True, TEAL_D, line=1.0)
    txt(s, x + 0.22, 2.40, 2.44, 0.44, v, 7.8, False, INK2, line=1.3)

# 服务表
sv = [("twin-tcp", "9000", "统一网关：认证 / ACK / 入库 / 广播"),
      ("twin-channels", "8888", "通道 B：多客户端接入、离线缓存"),
      ("twin-console", "8090", "浏览器控制台，动作经管理面下发"),
      ("twin-sensor-bridge", "出站", "只读采集上游传感器 192.168.1.3:8888"),
      ("twin-forwarder", "出站", "格式转换、限速、上行 192.168.1.102:8888")]
txt(s, L, 3.12, 4.0, 0.28, "五个常驻服务", 11, True, INK, line=1.0)
for i, (n, p, d) in enumerate(sv):
    y = 3.46 + i * 0.60
    txt(s, L + 0.02, y + 0.04, 0.16, 0.16, "●", 7, True, TEAL if i < 3 else ORANGE, line=1.0)
    txt(s, L + 0.26, y, 1.72, 0.26, n, 9, True, INK, font="Consolas", line=1.0)
    txt(s, L + 2.00, y, 0.62, 0.26, p, 9, True, TEAL_D, font=FN, line=1.0)
    txt(s, L + 2.62, y, 3.1, 0.26, d, 8, False, GRAY, line=1.0)

# 右：三项保护
txt(s, 6.62, 3.12, 4.0, 0.28, "链路保护", 11, True, INK, line=1.0)
prot = [("断网缓存", "队列持盘，后端下线期间持续落盘；实测重启后补发 7 条", "实测 7 条"),
        ("去重与抑制", "数值签名不变不重复推送；心跳保活证明链路存活", "不刷屏"),
        ("限速与溢出", "1 条/秒、3 条/秒实测生效；队列满可 KEEP / DROP", "可实时调"),
        ("认证剥离", "首帧 AUTH_KEY 认证，入库与广播前剥离密钥不落盘", "不落库")]
for i, (k, v, tag) in enumerate(prot):
    y = 3.44 + i * 0.82
    c = rect(s, 6.62, y, 5.86, 0.72, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.07)
    soft_shadow(c, 10, 3, 6)
    txt(s, 6.86, y + 0.08, 3.2, 0.26, k, 10, True, TEAL_D, line=1.0)
    txt(s, 6.86, y + 0.33, 4.30, 0.34, v, 8, False, GRAY, line=1.25)
    txt(s, 11.60, y + 0.10, 0.76, 0.24, tag, 7.5, True, ORANGE, align=PP_ALIGN.RIGHT, line=1.0)

txt(s, L, 6.74, 11.6, 0.26, "报文统一为 twin-1 帧：4 字节大端长度 + UTF-8 JSON，兼容一行 JSON + 换行；13 种帧类型覆盖 hello、telemetry、event、command。", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "数据中转这一层解决四件事：接得进、存得下、发得出、管得住。五个服务常驻在 Ubuntu 虚拟机上，所有板块用同一种 twin-1 帧接入。断网时队列落盘，实测重启后补发 7 条；上行可以限速到 1 条/秒，也可以实时改。")

# =========================================================
# 12 硬件接入
# =========================================================
s = new(s)
content_header(s, "03 / HARDWARE", "硬件接入：从探测器到网关", "探测器只输出开关量与模拟量，必须经采集模块转换后才能上网")

hw = [("前端探测器", "烟感 / 温感点型探测器，安装于弱电箱洞洞板；不同颜色导线区分信号与供电，端子统一压接。", "每只探测器都能在采集模块上找到对应通道"),
      ("采集模块", "研华 ADAM-3520 / ADAM-4017+，模拟量与数字量输入；通道编号与测点编号一一对齐。", "通道有稳定读数，无虚接、无错位"),
      ("边缘网关", "N720 边缘网关，OpenHarmonyOS，固件 V1.0.13，静态 IP 接入；通信方式统一选 Socket TCP。", "网关详情页可查 MAC、SN、时间与以太网状态")]
for i, (t, d, tag) in enumerate(hw):
    y = 2.02 + i * 1.48
    c = rect(s, L, y, 6.10, 1.32, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(c, 12, 3, 8)
    rect(s, L, y + 0.14, 0.05, 1.04, fill=TEAL if i < 2 else ORANGE)
    txt(s, L + 0.28, y + 0.14, 2.4, 0.28, t, 12, True, INK, line=1.0)
    txt(s, L + 0.28, y + 0.46, 5.5, 0.56, d, 8.5, False, INK2, line=1.4)
    txt(s, L + 0.28, y + 1.02, 5.5, 0.24, "✓ " + tag, 8, True, TEAL_D, line=1.0)

# 右：地址规划
txt(s, 7.30, 2.02, 4.6, 0.28, "网段 192.168.1.0/24 · 全部静态地址", 10.5, True, INK, line=1.0)
ips = [("192.168.1.1", "网关 / 路由", "局域网出口"), ("192.168.1.99", "Windows 宿主机", "远程与浏览器"),
       ("192.168.1.210", "Ubuntu 中转枢纽", "五个服务"), ("192.168.1.3:8888", "传感器控制台", "只读上游"),
       ("192.168.1.102:8888", "社区后端", "上行目标")]
for i, (ip, name, note) in enumerate(ips):
    y = 2.38 + i * 0.66
    bg = WHITE if i != 2 else MINT
    rect(s, 7.30, y, 5.18, 0.56, fill=bg, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
    txt(s, 7.46, y + 0.06, 1.72, 0.24, ip, 8.5, True, TEAL_D, font="Consolas", line=1.0)
    txt(s, 9.24, y + 0.06, 1.5, 0.24, name, 8.5, True, INK, line=1.0)
    txt(s, 10.74, y + 0.06, 1.6, 0.24, note, 7.5, False, GRAY, line=1.0)

txt(s, 7.30, 5.90, 5.2, 0.26, "为什么必须静态地址", 9.5, True, ORANGE, line=1.0)
txt(s, 7.30, 6.16, 5.2, 0.60, "原先 192.168.1.101 与宿主机无线网卡冲突，控制台时通时断；改静态 210 后所有硬件、App 与后端只记一个入口。", 8, False, GRAY, line=1.35)
footer(s)
notes(s, "硬件接入。探测器只出开关量和模拟量，要先进 ADAM 采集模块，再进 N720 边缘网关才能上网。这一层最容易出问题的是地址冲突——我们原来用 101，跟宿主机无线网卡撞了，控制台时通时断，后来全部改成静态 210。")

# =========================================================
# 13 安康守护 APP
# =========================================================
s = new(s)
content_header(s, "03 / APP", "安康守护：老人只按一个键", "适老化交互：大字体、高对比、大按钮；求助与日常服务同一入口")

fx, fy, fw, fh = 0.95, 1.98, 2.62, 4.48
frame = rect(s, fx, fy, fw, fh, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
soft_shadow(frame, 20, 8, 26)
scr = rect(s, fx + 0.09, fy + 0.09, fw - 0.18, fh - 0.18, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.07)
rect(s, fx + 0.95, fy + 0.16, 0.72, 0.10, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5)
txt(s, fx + 0.26, fy + 0.34, 2.2, 0.26, "您好，李奶奶", 10.5, True, INK, line=1.0)
txt(s, fx + 0.26, fy + 0.58, 2.2, 0.22, "今日一切安好", 8, False, TEAL_D, line=1.0)
btn = [("一键求助", RGBColor(0xF2, 0x5E, 0x43)), ("今日平安", TEAL), ("预约服务", BLUE), ("联系家人", RGBColor(0x5C, 0x77, 0x92))]
for i, (t, c) in enumerate(btn):
    x = fx + 0.24 + (i % 2) * 1.06
    y = fy + 0.94 + (i // 2) * 1.06
    b = rect(s, x, y, 0.96, 0.92, fill=c, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.12)
    tf = b.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, t, 9, True, WHITE, PP_ALIGN.CENTER, first=True, line=1.1)
rect(s, fx + 0.24, fy + 3.22, 2.14, 0.72, fill=MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
txt(s, fx + 0.36, fy + 3.34, 1.9, 0.24, "护理员小王 10:20 已探访", 7.5, False, TEAL_D, line=1.1)
txt(s, fx + 0.36, fy + 3.56, 1.9, 0.24, "家属已同步 · 点击查看", 7.5, False, TEAL_D, line=1.1)
for i in range(3):
    rect(s, fx + 0.52 + i * 0.56, fy + 4.12, 0.30, 0.26, fill=RGBColor(0xD5, 0xE4, 0xE3), shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.3)
txt(s, fx, fy + fh + 0.10, fw, 0.24, "四种模式 · 覆盖四类角色", 8.5, True, GRAY, align=PP_ALIGN.CENTER, line=1.0)

roles = [("自理老人", "平安确认、活动与服务预约、一键联系家属", TEAL),
         ("失能 / 半失能老人", "以实体按钮与护理员协助为主，减少操作步骤", ORANGE),
         ("家属", "授权范围内查看照护记录、事件进度并反馈", BLUE),
         ("护理员 / 社区人员", "接单、巡视、交接、记录处置结果与回执", TEAL_D)]
for i, (t, d, c) in enumerate(roles):
    y = 1.98 + i * 1.14
    card = rect(s, 3.92, y, 5.55, 1.00, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.08)
    soft_shadow(card, 10, 3, 6)
    rect(s, 3.92, y + 0.12, 0.05, 0.76, fill=c)
    txt(s, 4.18, y + 0.14, 2.6, 0.28, t, 11.5, True, INK, line=1.0)
    txt(s, 4.18, y + 0.46, 5.0, 0.42, d, 8.8, False, GRAY, line=1.3)

g = rect(s, 9.72, 1.98, 2.76, 4.42, fill=WHITE, line_color=RGBColor(0xDD, 0xEA, 0xE9), line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
txt(s, 9.96, 2.14, 2.3, 0.28, "适老化与安全", 11, True, INK, line=1.0)
items2 = ["大字体 · 高对比 · 大按钮", "实体按钮 + 软件入口双保险", "四类角色服务端鉴权", "授权可查看、可撤回", "越权访问一律拒绝", "操作留痕，可审计"]
for i, t in enumerate(items2):
    y = 2.56 + i * 0.62
    rect(s, 9.96, y + 0.05, 0.16, 0.16, fill=TEAL, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.3)
    txt(s, 10.24, y - 0.01, 2.1, 0.28, t, 8.5, False, INK2, line=1.15)

footer(s)
notes(s, "安康守护 App 面向四类角色：自理老人、失能老人、家属、护理员。老人的界面只有四个大按钮，求助是第一位的；失能老人主要用实体设备，由护理员协助。权限在服务端控制，授权可撤回、越权直接拒绝。")

# =========================================================
# 14 行为识别
# =========================================================
s = new(s)
content_header(s, "03 / VISION", "轻量姿态模型，识别六类异常", "YOLOv8n-pose ONNX · 17 关键点 · 普通 CPU 实时推理 · 只传结构化事件")

sk = rect(s, L, 2.02, 3.92, 3.25, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
soft_shadow(sk, 14, 4, 8)
txt(s, L + 0.26, 2.14, 3.0, 0.26, "人体 17 关键点", 11, True, INK, line=1.0)
bx, by, bw, bh = L + 0.62, 2.50, 1.55, 2.10
pts = {
    'nose': (0.50, 0.095), 'leye': (0.468, 0.060), 'reye': (0.532, 0.060), 'lear': (0.435, 0.085), 'rear': (0.565, 0.085),
    'lsho': (0.395, 0.19), 'rsho': (0.605, 0.19), 'lelb': (0.325, 0.33), 'relb': (0.675, 0.33),
    'lwri': (0.275, 0.46), 'rwri': (0.725, 0.46), 'lhip': (0.435, 0.55), 'rhip': (0.565, 0.55),
    'lkne': (0.415, 0.73), 'rkne': (0.585, 0.73), 'lank': (0.405, 0.91), 'rank': (0.595, 0.91),
}
bones = [('nose', 'neck'), ('neck', 'lsho'), ('neck', 'rsho'), ('lsho', 'lelb'), ('lelb', 'lwri'), ('rsho', 'relb'), ('relb', 'rwri'),
         ('lsho', 'lhip'), ('rsho', 'rhip'), ('lhip', 'rhip'), ('lhip', 'lkne'), ('lkne', 'lank'), ('rhip', 'rkne'), ('rkne', 'rank')]
from pptx.enum.shapes import MSO_CONNECTOR
pts['neck'] = (0.50, 0.163)
hd = rect(s, bx + 0.5 * bw - 0.07 * bw, by + 0.005 * bh, 0.14 * bw, 0.14 * bh, fill=None, line_color=RGBColor(0x5E, 0x8E, 0x93), line_w=1.0, shape=MSO_SHAPE.OVAL)
for a, b in bones:
    x1, y1 = pts[a]; x2, y2 = pts[b]
    ln = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(bx + x1 * bw), Inches(by + y1 * bh), Inches(bx + x2 * bw), Inches(by + y2 * bh))
    ln.line.color.rgb = RGBColor(0x5E, 0x8E, 0x93)
    ln.line.width = Pt(1.6)
for k, (px, py) in pts.items():
    if k == 'neck':
        continue
    d = rect(s, bx + px * bw - 0.035, by + py * bh - 0.035, 0.07, 0.07, fill=TEAL, shape=MSO_SHAPE.OVAL)
txt(s, L + 0.26, 4.72, 3.4, 0.26, "角度 · 重心 · 下降速度 · 倒地时长", 8.5, False, GRAY, line=1.0)
txt(s, L + 0.26, 4.96, 3.4, 0.24, "置信度默认 0.4，与训练特征提取对齐", 8.5, False, GRAY, line=1.0)

# 六类
txt(s, 5.02, 2.02, 4.0, 0.28, "六类上报事件", 11, True, INK, line=1.0)
cls = [("跌倒", "fall", "状态机：疑似失衡 → 疑似跌倒 → 倒地持续", TEAL_D),
       ("争执 / 打斗", "fight", "未倒地邻近人员之间的双向肢体对抗", TEAL_D),
       ("推搡", "push", "持续推搡，或 10 秒内再次发生的短推搡", ORANGE),
       ("长时间静止", "inactive", "区域内有人员但长时间无有效活动", TEAL_D),
       ("久坐", "sit", "同一座位区域持续坐姿超阈值", TEAL_D),
       ("区域徘徊", "wander", "同一区域反复往返、路径异常", TEAL_D)]
for i, (t, en, d, c) in enumerate(cls):
    x = 5.02 + (i % 2) * 3.88
    y = 2.40 + (i // 2) * 0.98
    card = rect(s, x, y, 3.74, 0.86, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.08)
    soft_shadow(card, 8, 2, 5)
    txt(s, x + 0.22, y + 0.10, 2.4, 0.26, t, 10.5, True, INK, line=1.0)
    txt(s, x + 3.02, y + 0.12, 0.56, 0.22, en, 7.5, False, GRAY, align=PP_ALIGN.RIGHT, font=FN, line=1.0)
    txt(s, x + 0.22, y + 0.42, 3.34, 0.38, d, 7.8, False, GRAY, line=1.3)

txt(s, L, 5.44, 5.4, 0.28, "两条不做的事", 10, True, GRAY, line=1.0)
for i, t in enumerate(["不把挥手、起身等干扰动作纳入上报，避免无效告警", "不上传原始视频，只上报事件文本与来源编号"]):
    rect(s, L, 5.80 + i * 0.42, 0.14, 0.14, fill=ORANGE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25)
    txt(s, L + 0.28, 5.74 + i * 0.42, 5.2, 0.28, t, 9, False, INK2, line=1.0)
txt(s, 6.10, 5.44, 5.9, 0.26, "输出：kind · detail · label · screen · ts（Format A JSON，逐行发送）", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "行为识别这一块，用的是 yolov8n-pose，17 个关键点，普通 CPU 就能跑。识别六类：跌倒、争执、推搡、长时间静止、久坐、徘徊。挥手这类干扰动作已经移出上报范围。最关键的是只上报结构化事件，不上传原始视频。")

# =========================================================
# 15 算法性能
# =========================================================
s = new(s)
content_header(s, "04 / PERFORMANCE", "在 3144 个标注样本上，准确率 96.77%", "2500 正样本 + 644 负样本 · 27 个视频源 · 5 种子交叉验证均值")

mets = [("96.77", "%", "分类准确率", "Accuracy"), ("99.05", "%", "精确率", "Precision"),
        ("96.86", "%", "召回率", "Recall"), ("97.95", "%", "F1 值", "F1-score")]
for i, (n, u, l, en) in enumerate(mets):
    x = L + i * 2.94
    c = rect(s, x, 2.02, 2.80, 1.30, fill=WHITE if i else DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
    soft_shadow(c, 10, 3, 7)
    big_num(s, x + 0.24, 2.14, n, u, w=2.3, h=0.52, size=25, unit_size=10, color=TEAL_D if i else WHITE)
    txt(s, x + 0.24, 2.68, 2.3, 0.24, l, 9.5, True, WHITE if i == 0 else INK, line=1.0)
    txt(s, x + 0.24, 2.94, 2.3, 0.22, en, 7.5, False, RGBColor(0x9A, 0xC8, 0xC6) if i == 0 else GRAY, font=FN, line=1.0)

# 分类召回条
txt(s, L, 3.56, 4.6, 0.28, "分类别召回率", 11, True, INK, line=1.0)
bars = [("跌倒 fall", 96.58, TEAL), ("争执 fight", 99.30, TEAL_D), ("推搡 push", 92.06, ORANGE), ("静止 inactive", 99.52, TEAL)]
for i, (k, v, c) in enumerate(bars):
    y = 3.96 + i * 0.56
    txt(s, L, y + 0.04, 1.30, 0.26, k, 8.5, False, INK2, line=1.0)
    rect(s, L + 1.40, y + 0.05, 3.60, 0.24, fill=RGBColor(0xEC, 0xF3, 0xF2), shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.4)
    rect(s, L + 1.40, y + 0.05, 3.60 * v / 100.0, 0.24, fill=c, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.4)
    txt(s, L + 5.14, y + 0.02, 0.70, 0.26, "%.2f%%" % v, 8.5, True, c, font=FN, line=1.0)

# 右：数据集
txt(s, 6.72, 3.56, 4.0, 0.28, "数据集与评估口径", 11, True, INK, line=1.0)
info = [("3144", "标注样本（2500 正 / 644 负）"), ("27", "视频源，全部达到 100% 特征覆盖"),
        ("5080", "标注池窗口，61 个源"), ("5", "种子交叉验证，组内三折")]
for i, (n, d) in enumerate(info):
    y = 3.96 + i * 0.56
    txt(s, 6.72, y - 0.02, 0.95, 0.30, n, 14, True, TEAL_D, font=FN, line=1.0)
    txt(s, 7.72, y + 0.03, 4.4, 0.26, d, 8.5, False, INK2, line=1.0)

# 误报
w = rect(s, L, 6.14, 11.63, 0.64, fill=MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.14)
txt(s, L + 0.30, 6.28, 2.4, 0.26, "误报 19–30 窗", 10.5, True, TEAL_D, line=1.0)
txt(s, L + 3.10, 6.29, 8.2, 0.26, "占全部 3144 样本的 0.60%–0.95%，达成「误报低于 1%」目标；本地模拟后端联调 4/4 条告警成功送达。", 9, False, INK2, line=1.0)
footer(s)
notes(s, "性能上，3144 个标注样本、27 个视频源、5 种子交叉验证：准确率 96.77%、精确率 99.05%、召回率 96.86%、F1 97.95%，误报 19 到 30 个窗口，占 0.6% 到 0.95%。分类别看，争执和静止最稳，推搡 92.06% 是短板，后面会讲原因。")

# =========================================================
# 16 模型与门控
# =========================================================
s = new(s)
content_header(s, "04 / MODEL", "双模型 AND 投票 + 四道物理门控", "每源本地校准，两个模型同时判正才触发；门控负责把「像」和「是」分开")

# 左：AND 结构
lb = rect(s, L, 2.02, 5.70, 2.08, fill=WHITE, line_color=RGBColor(0xDD, 0xEA, 0xE9), line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
txt(s, L + 0.28, 2.14, 3.4, 0.26, "每源双模型 AND 投票", 11, True, INK, line=1.0)
m1 = rect(s, L + 0.30, 2.54, 2.26, 0.84, fill=BLUE_L, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
txt(s, L + 0.44, 2.62, 2.0, 0.24, "逻辑回归", 10, True, BLUE, line=1.0)
txt(s, L + 0.44, 2.88, 2.0, 0.44, "C=10　阈值 0.9\n37 维姿态特征", 7.8, False, INK2, line=1.25)
txt(s, L + 2.60, 2.54, 0.44, 0.84, "＋", 18, True, GRAY, anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER, line=1.0)
m3 = rect(s, L + 3.06, 2.54, 2.26, 0.84, fill=MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
txt(s, L + 3.20, 2.62, 2.0, 0.24, "梯度提升树", 10, True, TEAL_D, line=1.0)
txt(s, L + 3.20, 2.88, 2.0, 0.44, "50 树 / 7 叶　阈值 0.85\n按源独立校准", 7.8, False, INK2, line=1.25)
txt(s, L + 0.30, 3.54, 5.10, 0.44, "两个模型同时判正 → 触发；任一判负 → 不报。同源划分、组内三折，避免数据串扰。", 8.2, False, GRAY, line=1.25)

# 右：四道门控
txt(s, 6.98, 2.02, 5.2, 0.28, "四道物理门控 + 分级投票", 11, True, INK, line=1.0)
gates = [("姿态门控", "关键点置信度不足、遮挡严重时不下结论"),
         ("空间门控", "按空间槽位投票，同一区域多人时分辨主体"),
         ("时间门控", "要求持续帧数，单帧抖动不触发"),
         ("交互门控", "成对交互模型判断是否双向肢体对抗")]
for i, (k, v) in enumerate(gates):
    y = 2.42 + i * 0.74
    c = rect(s, 6.98, y, 5.50, 0.66, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.12)
    soft_shadow(c, 8, 2, 5)
    txt(s, 7.16, y + 0.08, 1.20, 0.26, k, 9, True, TEAL_D, line=1.0)
    txt(s, 8.46, y + 0.09, 3.88, 0.26, v, 8, False, GRAY, line=1.0)

txt(s, 6.98, 5.52, 5.4, 0.26, "为什么用 AND 而不是加权平均", 9.5, True, ORANGE, line=1.0)
txt(s, 6.98, 5.80, 5.50, 0.80, "养老场景里「漏报」比「多报一次人工确认」代价更高，但频繁误报会让值班人员关掉提醒。AND 把精确率顶到 99%，再用门控守住召回，比单纯调阈值稳定。", 8.2, False, GRAY, line=1.4)

# 左下：选型过程
sel = rect(s, L, 4.26, 5.70, 2.04, fill=RGBColor(0xF3, 0xF8, 0xF8), shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
txt(s, L + 0.26, 4.40, 5.0, 0.26, "选型过程与工程取舍", 9.5, True, INK, line=1.0)
sel_rows = ["姿态置信度 0.4 时 12/13 命中、0/7 误报；调到 0.5 反而降到 8/13。",
            "冲突判定用成对线性模型 fight_pair.npz 替换早期神经网络，召回与可解释性更好。",
            "推理走 ONNX Runtime CPU，无 GPU 依赖；三条通道可插拔、与判定逻辑解耦。"]
for i, t in enumerate(sel_rows):
    y = 4.74 + i * 0.50
    rect(s, L + 0.26, y + 0.06, 0.10, 0.10, fill=TEAL, shape=MSO_SHAPE.OVAL)
    txt(s, L + 0.50, y - 0.03, 4.95, 0.44, t, 8, False, INK2, line=1.3)
footer(s)
notes(s, "模型不是单模型阈值，而是每个视频源本地训练两个模型：逻辑回归和梯度提升树，两个同时判正才报警。外面再套四道物理门控——姿态、空间、时间、交互。这样精确率能到 99%，同时不会把真实跌倒漏掉。")

# =========================================================
# 17 口径边界
# =========================================================
s = new(s)
content_header(s, "04 / SCOPE", "三个必须说清楚的口径边界", "指标真实，但成立条件必须讲明白——这比数字本身更重要")

bounds = [("01", "「同源自适应」口径", "当前高指标是在有标注、同源划分的条件下取得的，不是开集泛化。", "新视频源接入需先标注约 70% 的窗口做本地校准，再上线。", "→ 接入流程必须固化"),
          ("02", "误报率的分母", "0.60%–0.95% 的分母是全部 3144 个样本，包含 2500 个正样本。", "若按负样本（644 个）计算，误报率约为 3%–4.7%。", "→ 汇报时两个数都给"),
          ("03", "推搡类的短板", "推搡召回 92.06%，短板来自一个远景低质量新闻素材源。", "已通过调阈值、补标注、换时序范式三条路径验证为数据上限，非算法缺陷。", "→ 从数据端补近景素材")]
for i, (n, t, d1, d2, tag) in enumerate(bounds):
    x = L + i * 3.94
    c = rect(s, x, 2.02, 3.78, 3.52, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(c, 14, 4, 9)
    rect(s, x, 2.02, 3.78, 0.06, fill=ORANGE if i == 1 else TEAL)
    txt(s, x + 0.30, 2.24, 0.6, 0.3, n, 10, True, TEAL, font=FN, line=1.0)
    txt(s, x + 0.30, 2.56, 3.2, 0.34, t, 13, True, INK, line=1.1)
    txt(s, x + 0.30, 3.00, 3.22, 0.86, d1, 9, False, INK2, line=1.5)
    rect(s, x + 0.30, 3.92, 3.14, 0.01, fill=LINE)
    txt(s, x + 0.30, 4.04, 3.22, 0.86, d2, 8.8, False, GRAY, line=1.45)
    pill(s, x + 0.30, 5.02, 2.30, 0.34, tag, 8, TEAL_D if i != 1 else ORANGE, MINT if i != 1 else ORANGE_L)

rect(s, L, 5.78, 11.63, 0.90, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
txt(s, L + 0.34, 5.92, 2.6, 0.28, "为什么要主动说明", 11, True, RGBColor(0x8F, 0xDC, 0xD2), line=1.0)
txt(s, L + 0.34, 6.22, 11.0, 0.30, "评委最关心的不是 96.77 这个数，而是这个数在什么条件下成立、换一个场景还成不成立。把边界讲清楚，指标才可信。", 9, False, RGBColor(0xBF, 0xDD, 0xDA), line=1.0)
footer(s)
notes(s, "这一页是我们主动交代的口径边界。第一，高指标是有标注、同源条件下的结果，新视频源要先标注约 70% 窗口做校准。第二，误报率的分母是全部 3144 个样本，如果只算负样本大概是 3% 到 4.7%。第三，推搡 92.06% 是素材质量导致的数据上限，不是算法缺陷。")

# =========================================================
# 18 运行指标
# =========================================================
s = new(s)
content_header(s, "04 / OPERATION", "系统跑起来是什么样", "演示库快照（2026-12-09），所有数字由后端 /api/kpi 实时计算，两端一致")

km = [("344", "位", "在住长者", "房间住客去重计数"), ("396", "张", "床位总数", "入住率 87%"),
      ("278", "间", "纳管房间", "6 栋 · 21 个楼层"), ("1790", "台", "接入设备", "在线 1655 / 离线 135"),
      ("97.5", "%", "设备在线率", "后台 12 类聚合口径"), ("2", "秒", "两端同步延迟", "轮询 2s + WS 2s"),
      ("312", "个", "统一空间编码", "楼栋 / 楼层 / 房间 / 公共区"), ("5", "态", "告警状态", "待处置 → 已闭环")]
cw, ch = 2.73, 1.98
for i, (n, u, l, d) in enumerate(km):
    x = L + (i % 4) * (cw + 0.24)
    y = 2.02 + (i // 4) * (ch + 0.20)
    c = rect(s, x, y, cw, ch, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
    soft_shadow(c, 12, 3, 8)
    rect(s, x + 0.26, y + 0.30, 0.28, 0.05, fill=ORANGE if i in (1, 5) else TEAL)
    big_num(s, x + 0.24, y + 0.44, n, u, w=cw - 0.4, h=0.74, size=36, unit_size=11, color=INK)
    txt(s, x + 0.26, y + 1.22, cw - 0.45, 0.26, l, 10.5, True, TEAL_D, line=1.0)
    txt(s, x + 0.26, y + 1.52, cw - 0.45, 0.24, d, 8.3, False, GRAY, line=1.0)

txt(s, L, 6.34, 11.6, 0.30, "说明：设备页沿用安全模块 12 类聚合（1363 台），3D 设备图层与 /api/devices 读取 devices 表 1790 台，两者统计范围不同，不是数据矛盾。", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "系统实际跑起来的状态：344 位在住长者、396 张床、入住率 87%、278 间房、1790 台设备、在线率 97.5%，两端同步延迟 2 秒。有一处口径要说明：设备页 1363 台是 12 类聚合口径，3D 图层是 1790 台，统计范围不同。")

# =========================================================
# 19 验证清单
# =========================================================
s = new(s)
content_header(s, "04 / VERIFICATION", "验收不是演示一遍，是逐项有记录", "六个子系统各有关键验收项，失败原因单独记录")

rows = [("数据链路", "真实客户端接入 8888，控制台看到 peer / 字节 / 帧", "页面显示真实连接，可下发指令", "通过"),
        ("断网补发", "断开后端，持续上报后再恢复", "队列持盘，重启后补发 7 条", "通过"),
        ("并发与限速", "超过 max_conn 再连；限速改 1 条/秒、3 条/秒", "超额被拒绝并计数，限速生效", "通过"),
        ("告警送达", "本地模拟后端，四类事件各发一条", "4/4 送达，关键词全部命中", "通过"),
        ("算法指标", "3144 样本 × 5 种子交叉验证", "准确率 96.77%，误报 < 1%", "通过"),
        ("两端一致", "同一条告警在 3D、后台、独居页查看", "同一 event_id，状态同步", "通过")]
ty = 2.10
rect(s, L, ty, 11.63, 0.48, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
heads = [("验证项", 0.28, 1.55), ("方法", 1.95, 4.35), ("通过标准", 6.45, 4.10), ("结果", 10.72, 0.70)]
for t, x, w in heads:
    txt(s, L + x, ty + 0.13, w, 0.26, t, 9.5, True, RGBColor(0xC9, 0xE9, 0xE4), line=1.0)
for i, (k, m, s2, r) in enumerate(rows):
    y = ty + 0.56 + i * 0.68
    bg = WHITE if i % 2 == 0 else RGBColor(0xF3, 0xF8, 0xF8)
    rect(s, L, y, 11.63, 0.62, fill=bg, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
    txt(s, L + 0.28, y + 0.18, 1.55, 0.26, k, 9.5, True, INK, line=1.0)
    txt(s, L + 1.95, y + 0.18, 4.45, 0.26, m, 8.2, False, INK2, line=1.0)
    txt(s, L + 6.45, y + 0.18, 4.20, 0.26, s2, 8.2, False, GRAY, line=1.0)
    txt(s, L + 10.72, y + 0.16, 0.70, 0.26, "✓ " + r, 8.5, True, TEAL, line=1.0)

txt(s, L, 6.54, 11.6, 0.30, "另有部署自检六步：/api/health → /api/kpi → /api/ingest/status → 3D 连接状态 → 后台连接状态 → 发一条测试告警看两端是否同时出现。", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "验收我们列了六项：数据链路、断网补发、并发限速、告警送达、算法指标、两端一致。每一项都有方法和通过标准，失败原因单独记录。比如断网补发是实测 7 条，告警送达是 4/4。")

# =========================================================
# 20 团队分工
# =========================================================
s = new(s)
content_header(s, "05 / TEAM", "四名学生，四个子系统，一套接口", "各自可独立启动、独立演示，通过统一空间编码与报文对接")

rows = [("学生一", "安康守护 APP\n与主动关怀", "适老化交互、四角色权限、平安确认、服务预约、家属协同与护理交接",
         "页面流程 · 权限矩阵 · 回执测试"),
        ("学生二", "数字孪生\n与运营后台", "四级下钻与剖切、七图层、风险热力、九页后台、事件时间线与持久化",
         "空间编码表 · 九页台账 · 接口"),
        ("学生三", "硬件接入\n与数据中转", "探测器与采集模块、N720 网关、局域网与静态 IP、五个中转服务、断网补发",
         "硬件清单 · 测点图 · 链路验证"),
        ("学生四", "行为识别\n与多源算法", "姿态模型与六类行为、双模型 AND 投票、四道门控、指标复算与误报分析",
         "模型报告 · 融合规则 · 误报分析")]
ty = 2.02
rect(s, L, ty, 11.63, 0.50, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
heads = [("岗位", 0.30, 1.30), ("负责子系统", 1.75, 2.05), ("主要职责与交付", 4.00, 5.55), ("可验证交付物", 9.70, 2.60)]
for t, x, w in heads:
    txt(s, L + x, ty + 0.14, w, 0.26, t, 10, True, RGBColor(0xC9, 0xE9, 0xE4), line=1.0)

for i, (who, mod, duty, out) in enumerate(rows):
    y = ty + 0.54 + i * 0.99
    bg = WHITE if i % 2 == 0 else RGBColor(0xF3, 0xF8, 0xF8)
    c = rect(s, L, y, 11.63, 0.91, fill=bg, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
    if i % 2 == 0:
        soft_shadow(c, 8, 2, 5)
    rect(s, L, y + 0.08, 0.05, 0.75, fill=TEAL if i % 2 == 0 else ORANGE)
    txt(s, L + 0.28, y + 0.28, 1.2, 0.30, who, 12, True, INK, line=1.0)
    tb, tf = textbox(s, L + 1.75, y + 0.13, 2.05, 0.70)
    for j, ln in enumerate(mod.split("\n")):
        para(tf, ln, 9, True, TEAL_D, first=(j == 0), line=1.15)
    txt(s, L + 4.00, y + 0.13, 5.45, 0.70, duty, 8.8, False, INK2, line=1.35)
    txt(s, L + 9.70, y + 0.16, 1.85, 0.66, out, 8.2, False, GRAY, line=1.35)

txt(s, L, 6.66, 11.63, 0.28, "接口约定：硬件只提供真实报文，中转只做转发与储存，后端维护统一编码与事件，算法只输出类型/置信度/证据，前端只消费接口。", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "四个人四个子系统：App、孪生与后台、硬件与中转、算法。边界很清楚：硬件只给真实报文，中转只做转发和储存，后端维护统一编码，算法只输出类型和置信度，前端只消费接口。所以任何一个人不在，其他部分都能独立演示。")

# =========================================================
# 21 演示脚本
# =========================================================
s = new(s)
content_header(s, "05 / DEMO", "现场演示：三条线，八分钟", "真设备触发为主，算法识别与平台联动为辅；每一步都能在界面上指给评委看")

demos = [("场景一", "机构跌倒闭环", TEAL,
          ["TCP 上报 A-108 跌倒告警", "3D 全屏弹窗并一键定位", "后台派单 → 处理中 → 待复核", "负责人确认闭环，时间线留存"]),
         ("场景二", "独居家庭燃气", ORANGE,
          ["厨房燃气报警器触发告警", "2D 户型厨房与点位红色高亮", "门磁离线显示最后上报时间", "社区按点位上门并回执"]),
         ("场景三", "中转断网补发", RGBColor(0x2C, 0x6F, 0x9E),
          ["控制台实时数据流可见真实帧", "断开后端，队列持续落盘", "恢复后自动补发并去重", "后台只新增一条工单"])]
for i, (tag, name, col, steps3) in enumerate(demos):
    x = L + i * 3.94
    card = rect(s, x, 2.02, 3.78, 4.28, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(card, 14, 4, 9)
    rect(s, x + 0.30, 2.22, 0.44, 0.05, fill=col)
    txt(s, x + 0.30, 2.34, 2.0, 0.24, tag, 9.5, True, col, line=1.0)
    txt(s, x + 0.30, 2.60, 3.2, 0.30, name, 13.5, True, INK, line=1.1)
    for j, t in enumerate(steps3):
        y = 3.10 + j * 0.76
        circ = rect(s, x + 0.32, y + 0.02, 0.30, 0.30, fill=col, shape=MSO_SHAPE.OVAL)
        tf = circ.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        para(tf, str(j + 1), 8, True, WHITE, PP_ALIGN.CENTER, first=True, line=1.0)
        txt(s, x + 0.74, y - 0.01, 2.85, 0.55, t, 8.8, False, INK2, line=1.35)
    txt(s, x + 0.30, 5.90, 3.2, 0.26, "可指给评委看：全链路可追溯", 8, True, GRAY, line=1.0)

txt(s, L, 6.44, 11.6, 0.30, "时间分配：背景 1 分钟 · 系统组成 2 分钟 · 三个演示 4 分钟 · 指标与团队 1 分钟；备用素材：九页后台截图、模型混淆矩阵、控制台报文对照。", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "现场演示三条线，八分钟。第一条机构跌倒：TCP 上报、3D 弹窗定位、后台派单到闭环。第二条独居家庭燃气：2D 户型高亮、门磁离线、社区上门。第三条中转断网补发：断开后端队列落盘，恢复自动补发，后台只多一条工单。")

# =========================================================
# 22 结尾
# =========================================================
s = prs.slides.add_slide(prs.slide_layouts[6])
gradient_bg(s, RGBColor(0x08, 0x2B, 0x37), RGBColor(0x0E, 0x5A, 0x63), 40)
for i, (cx, cy, d, op) in enumerate([(1.4, 6.6, 5.6, 8), (12.2, 0.8, 6.0, 9), (12.2, 0.8, 3.6, 14)]):
    c = rect(s, cx - d / 2, cy - d / 2, d, d, fill=None, line_color=RGBColor(0x7F, 0xE2, 0xD5), line_w=0.9, shape=MSO_SHAPE.OVAL)
    alpha_line(c, op)

rect(s, 5.96, 1.55, 1.42, 0.05, fill=ORANGE)
txt(s, 0.95, 2.00, 11.4, 0.7, "现场看得见，运营算得清，风险管得住", 36, True, WHITE, align=PP_ALIGN.CENTER, line=1.2)
txt(s, 0.95, 2.86, 11.4, 0.4, "从设备报文到处置回执，一条链路走完", 13, False, RGBColor(0xA8, 0xD8, 0xD3), align=PP_ALIGN.CENTER, line=1.2)

for i, t in enumerate(["真硬件", "真报文", "可复算", "可追溯"]):
    p = pill(s, 3.02 + i * 1.86, 3.80, 1.66, 0.44, t, 10, RGBColor(0xCF, 0xEE, 0xE9), RGBColor(0x1B, 0x5B, 0x63))

txt(s, 0.95, 5.06, 11.4, 0.4, "感谢各位评委老师聆听，恳请批评指正", 16, False, RGBColor(0xC9, 0xE9, 0xE4), align=PP_ALIGN.CENTER, line=1.2)
rect(s, 5.66, 6.30, 2.0, 0.012, fill=RGBColor(0x3D, 0x6C, 0x74))
txt(s, 0.95, 6.48, 11.4, 0.3, "馨福颐养 · 智慧养老社区数字孪生系统", 10, False, RGBColor(0x7E, 0xAB, 0xB1), align=PP_ALIGN.CENTER, line=1.0)
notes(s, "一句话总结：现场看得见、运营算得清、风险管得住。我们不是三个演示拼在一起，而是一条真实的链路——设备产生报文，中转存下来，后端统一编码，3D 和后台同时看见，处置结果再写回时间线。汇报完毕，请评委老师指正。")

out = r"D:\ylsq\馨福颐养_技能大赛汇报.pptx"
prs.save(out)
print("saved", out)
