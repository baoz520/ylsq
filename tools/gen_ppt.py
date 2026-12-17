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


# ---------------- 建 Präsentation ----------------
prs = Presentation()
prs.slide_width = Inches(W)
prs.slide_height = Inches(H)

# =========================================================
# 01 封面
# =========================================================
s = prs.slides.add_slide(prs.slide_layouts[6])
gradient_bg(s, RGBColor(0x08, 0x2B, 0x37), RGBColor(0x0E, 0x5A, 0x63), 40)

# 装饰：同心圆环 + 网格
for i, (cx, cy, d, op) in enumerate([(11.9, 1.1, 6.6, 9), (11.9, 1.1, 4.6, 13), (11.9, 1.1, 2.8, 20)]):
    c = rect(s, cx - d / 2, cy - d / 2, d, d, fill=None,
             line_color=RGBColor(0x7F, 0xE2, 0xD5), line_w=0.9, shape=MSO_SHAPE.OVAL)
    alpha_line(c, op)

for i in range(11):
    for j in range(4):
        d = rect(s, 9.35 + i * 0.34, 4.62 + j * 0.30, 0.045, 0.045, fill=RGBColor(0x7F, 0xE2, 0xD5), shape=MSO_SHAPE.OVAL)
        alpha_fill(d, 26)

# 顶部标识
rect(s, 0.95, 1.02, 0.34, 0.075, fill=ORANGE)
txt(s, 1.42, 0.88, 8.4, 0.34, "2026 年职业院校技能大赛　·　人工智能赛道　·　高职组", 11.5, False, RGBColor(0x9A, 0xD8, 0xD0))

txt(s, 0.93, 1.52, 9.2, 0.95, "智慧养老社区", 54, True, WHITE, line=1.05)
tb, tf = textbox(s, 0.95, 2.68, 8.6, 1.5)
para(tf, "多源感知与数字孪生", 29, False, RGBColor(0xC7, 0xEC, 0xE6), first=True, line=1.32)
para(tf, "赋能智慧康养数智化应用", 29, False, RGBColor(0xC7, 0xEC, 0xE6), line=1.32)

rect(s, 0.95, 4.62, 1.55, 0.05, fill=ORANGE)
txt(s, 2.72, 4.50, 6.4, 0.3, "智慧康养数智化应用方向 / 项目方案汇报", 11.5, False, RGBColor(0x8F, 0xC9, 0xC2))

for i, t in enumerate(["多源感知", "数字孪生", "主动关怀", "闭环处置"]):
    p = pill(s, 0.95 + i * 1.32, 5.12, 1.16, 0.40, t, 9.5, RGBColor(0xCF, 0xEE, 0xE9), RGBColor(0x1B, 0x5B, 0x63))
    alpha_fill(p, 100)

rect(s, 0.95, 6.42, 11.4, 0.012, fill=RGBColor(0x3D, 0x6C, 0x74))
txt(s, 0.95, 6.62, 11.4, 0.3, "参赛团队：＿＿＿＿＿＿　　指导教师：＿＿＿＿＿＿　　汇报时间：2026 年 12 月", 11, False, RGBColor(0x88, 0xB6, 0xBC))
notes(s, "各位评委老师好，我们汇报的项目是《智慧养老社区——多源感知与数字孪生赋能智慧康养数智化应用》。项目面向集中式养老社区和普通社区独居老人两类场景，用物联网感知、可解释算法和数字孪生，把'被动报警'升级为'主动关怀+风险防控'的完整闭环。")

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
txt(s, 0.9, 3.45, 2.9, 2.2, "五个部分\n讲清一个\n可落地的方案", 13, False, RGBColor(0x9A, 0xC8, 0xC6), line=1.7)
txt(s, 0.9, 6.35, 2.9, 0.3, "2026 技能大赛 · 项目汇报", 9.5, False, RGBColor(0x6E, 0x9A, 0xA0))

items = [
    ("01", "背景与痛点", "老龄化现实 · 四类刚性痛点"),
    ("02", "方案总览", "项目定位 · 四层架构 · 双场景"),
    ("03", "核心能力", "求助闭环 · 数字孪生 · 智能研判 · 适老化"),
    ("04", "团队与实施", "四岗分工 · 五阶段推进 · 验收体系"),
    ("05", "成果与展望", "现有基础 · 演示场景 · 应用价值"),
]
y0 = 1.30
for i, (n, t, d) in enumerate(items):
    y = y0 + i * 1.10
    tb2, tf2 = textbox(s, 4.62, y - 0.12, 1.0, 0.48, anchor=MSO_ANCHOR.MIDDLE)
    para(tf2, n, 26, True, RGBColor(0xC8, 0xDD, 0xDA), first=True, line=1.0, font=FN)
    txt(s, 5.62, y - 0.10, 3.2, 0.42, t, 19, True, INK, line=1.1)
    txt(s, 5.62, y + 0.31, 6.2, 0.3, d, 11, False, GRAY, line=1.1)
    rect(s, 4.62, y + 0.76, 7.55, 0.01, fill=LINE)
footer(s, label="")
notes(s, "汇报分五个部分：为什么做、怎么做、核心技术、谁来做怎么落地、做出了什么。")

# =========================================================
# 03 背景
# =========================================================
s = new(s)
content_header(s, "01 / BACKGROUND", "老龄化加速，养老照护正在被重新定义", "数据来源：国家统计局《2024 年国民经济和社会发展统计公报》")

stats = [("3.1", "亿", "60 岁及以上人口", "占总人口 22.0%"),
         ("22.0", "%", "老年人口占比", "已进入中度老龄化"),
         ("15.6", "%", "65 岁及以上占比", "约 2.2 亿人"),
         ("90", "%", "选择居家养老", "社区与家庭是主战场")]
cw = 2.73
for i, (num, unit, label, note) in enumerate(stats):
    x = L + i * (cw + 0.24)
    c = rect(s, x, 2.02, cw, 1.42, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
    soft_shadow(c, 14, 4, 10)
    big_num(s, x + 0.26, 2.14, num, unit, w=cw - 0.5, h=0.62, size=34, unit_size=12, color=TEAL_D)
    txt(s, x + 0.26, 2.82, cw - 0.45, 0.26, label, 11, True, INK, line=1.0)
    txt(s, x + 0.26, 3.08, cw - 0.45, 0.24, note, 9.5, False, GRAY, line=1.0)

cols = [
    ("政策驱动", "「十四五」老龄事业与养老服务体系规划明确发展智慧养老；智慧健康养老产业行动持续推进，社区居家养老成为重点方向。"),
    ("技术成熟", "物联网模组与网关成本下降，姿态估计可工程化，轻量三维引擎具备落地条件。"),
    ("需求升级", "老人需要「够得着」的求助方式，家属需要「看得见」的照护过程，机构需要「管得住」的处置。"),
]
for i, (t, d) in enumerate(cols):
    x = L + i * 3.94
    rect(s, x, 3.72, 0.28, 0.045, fill=ORANGE if i == 2 else TEAL)
    txt(s, x, 3.86, 3.5, 0.34, t, 15, True, INK, line=1.1)
    txt(s, x, 4.26, 3.52, 1.5, d, 10.5, False, INK2, line=1.62)

rect(s, L, 5.80, 11.63, 0.86, fill=MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
txt(s, L + 0.34, 5.96, 0.34, 0.4, "“", 26, True, TEAL, font=FN, line=1.0)
txt(s, L + 0.78, 6.02, 10.4, 0.44, "机会不在「多装几个传感器」，而在把分散的感知、研判、处置、回执串成一条可验证的闭环。", 13, True, TEAL_D, line=1.0)
footer(s)
notes(s, "先看背景。我国60岁以上人口已达3.1亿、占22%，90%的老人选择居家或社区养老。政策、技术、需求三条线同时成熟，但真正的机会不是多装设备，而是把感知到处置串成闭环。")

# =========================================================
# 04 痛点
# =========================================================
s = new(s)
content_header(s, "01 / PAIN POINTS", "四类痛点，指向同一个缺口", "来自集中式养老社区与独居老人家庭的真实场景调研")

pains = [
    ("01", "求助不便", "跌倒、突发不适或行动受限时，老人可能无法取用手机、完成复杂操作；独居环境无人即时发现。", "单靠软件按钮，覆盖不了紧急情形"),
    ("02", "照护被动", "健康与环境信息分散，缺少平安确认、服务预约、异常跟进、护理交接与家属协同机制。", "难以形成连续照护，只能事后补救"),
    ("03", "告警脱节", "多设备对同一异常重复上报，报警难以对应楼栋、房间、设备和服务对象；事件、工单、通知分散。", "责任人与处置过程不清晰"),
    ("04", "隐私冲突", "单一传感器难区分正常活动与异常；视频监控涉及隐私；家庭网络与设备条件差异大。", "不敢装、装不准、用不久"),
]
for i, (n, t, d, tag) in enumerate(pains):
    x = L + (i % 2) * 5.86
    y = 2.02 + (i // 2) * 2.12
    c = rect(s, x, y, 5.77, 1.98, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(c, 12, 3, 8)
    rect(s, x, y + 0.20, 0.055, 1.58, fill=ORANGE if i % 2 else TEAL)
    txt(s, x + 0.34, y + 0.22, 0.6, 0.3, n, 11, True, ORANGE if i % 2 else TEAL, font=FN, line=1.0)
    txt(s, x + 0.92, y + 0.17, 3.0, 0.36, t, 16.5, True, INK, line=1.05)
    txt(s, x + 0.34, y + 0.66, 5.05, 0.78, d, 10, False, INK2, line=1.55)
    pill(s, x + 0.34, y + 1.52, 2.55, 0.30, "→ " + tag, 8.8, GRAY, RGBColor(0xF2, 0xF6, 0xF6))

rect(s, L, 6.34, 11.63, 0.56, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.16)
txt(s, L + 0.34, 6.47, 11.0, 0.32, "四类痛点共同指向：缺少「感知—研判—定位—处置—回执」的完整闭环", 12.5, True, RGBColor(0xC9, 0xE9, 0xE4), line=1.0)
footer(s)
notes(s, "四类痛点：求助不便、照护被动、告警脱节、隐私冲突。它们不是四个独立问题，而是同一条链路上缺了环节——感知到了没人研判，研判了没定位，定位了没派单，派单了没回执。")

# =========================================================
# 05 项目定位
# =========================================================
s = new(s)
content_header(s, "02 / POSITIONING", "一个底座，两类场景，六步闭环", "面向自理、半失能、失能老人与独居老人，服务家属、护理人员与社区管理者")

objs = [
    ("集中式养老社区", "自理 / 半失能 / 失能老人", "生活居住区 · 娱乐活动区 · 护理照护区；实体求助 + 环境监测 + 授权视觉"),
    ("普通社区独居老人", "独居、空巢家庭", "以家庭为感知单元，社区服务站、家属与应急联系人协同；二维户型定位"),
    ("四类角色协同", "家属 · 护理员 · 管理者", "老人与家属看服务、护理员看任务、管理者看全局，服务端统一鉴权"),
]
for i, (t, sub, d) in enumerate(objs):
    x = L + i * 3.94
    c = rect(s, x, 2.00, 3.78, 1.66, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(c, 12, 3, 8)
    rect(s, x + 0.26, 2.16, 0.20, 0.20, fill=TEAL, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.3)
    txt(s, x + 0.58, 2.12, 3.0, 0.30, t, 14, True, INK, line=1.0)
    txt(s, x + 0.26, 2.50, 3.3, 0.26, sub, 10, True, TEAL_D, line=1.0)
    txt(s, x + 0.26, 2.82, 3.30, 0.72, d, 9.5, False, INK2, line=1.45)

txt(s, L, 3.92, 1.6, 0.3, "服务闭环", 11, True, GRAY, line=1.0)
steps = ["日常关怀", "异常发现", "风险研判", "空间定位", "协同处置", "复核回执"]
sw = 1.88
for i, t in enumerate(steps):
    x = L + i * (sw + 0.055)
    shp = MSO_SHAPE.PENTAGON if i == 0 else MSO_SHAPE.CHEVRON
    c = rect(s, x, 4.24, sw, 0.86, fill=TEAL if i % 2 == 0 else TEAL_D, shape=shp)
    tf = c.text_frame
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, t, 11.5, True, WHITE, PP_ALIGN.CENTER, first=True, line=1.0)

# 转变
row = rect(s, L, 5.42, 11.63, 0.92, fill=MINT, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
txt(s, L + 0.34, 5.58, 5.2, 0.6, "从「单一报警」", 15, True, GRAY, line=1.2)
txt(s, L + 3.05, 5.56, 0.6, 0.6, "→", 20, True, TEAL, line=1.0)
txt(s, L + 3.62, 5.52, 7.7, 0.72, "主动照护 ＋ 生活服务 ＋ 风险防控", 19, True, TEAL_D, line=1.2)

txt(s, L, 6.52, 11.6, 0.3, "现有基础：四种模式 37 个页面的手机应用 · 社区四级空间下钻三维后台 · 网关采集与断网补发链路 · 人体关键点与行为判定算法（四套可运行原型）", 9.5, False, GRAY, line=1.0)
footer(s)
notes(s, "项目定位一句话：一个数据底座，两类部署场景，六步服务闭环。我们不是从零开始，已有四套可运行原型：37页手机应用、三级下钻三维后台、网关采集链路和关键点算法。")

# =========================================================
# 06 四层架构
# =========================================================
s = new(s)
content_header(s, "02 / ARCHITECTURE", "四层架构：从设备到服务的完整链路", "统一编号体系贯穿四层——设备编号 · 空间编号 · 服务对象编号 · 采集时间 · 事件编号")

layers = [
    ("感知层", "SENSING", "烟雾·温度探测器", "摄像头与采集模块", "边缘网关", "低压一键求助按钮", "手环/门磁/毫米波（扩展）"),
    ("通信层", "NETWORK", "统一数据帧 TCP", "WebSocket 实时推送", "MQTT 扩展适配", "统一编号体系", "心跳·离线·去重补发"),
    ("平台层", "PLATFORM", "老人档案与授权", "监测数据与告警", "ML + 规则风险分级", "事件合并与派单", "工单与处置记录"),
    ("应用层", "APPLICATION", "适老化 APP（四角色）", "数字孪生指挥中心", "四级空间下钻", "二维家庭户型", "统计分析与回执"),
]
for i, (name, en, *chips) in enumerate(layers):
    y = 2.02 + i * 1.19
    band = rect(s, L, y, 11.63, 1.02, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.07)
    soft_shadow(band, 12, 3, 7)
    lb = rect(s, L + 0.06, y + 0.06, 1.50, 0.90, fill=DEEP if i % 2 == 0 else DEEP2, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.14)
    tf = lb.text_frame
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, name, 15, True, WHITE, PP_ALIGN.CENTER, first=True, line=1.0)
    para(tf, en, 6.5, True, RGBColor(0x7F, 0xC9, 0xC2), PP_ALIGN.CENTER, line=1.0, space_before=2, font=FN, spc=0.6)
    for j, c in enumerate(chips):
        x = L + 1.72 + j * 1.97
        ch = rect(s, x, y + 0.24, 1.86, 0.54, fill=MINT2 if i % 2 == 0 else BLUE_L, line_color=RGBColor(0xE3, 0xEF, 0xEE), line_w=0.75,
                  shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.16)
        tf = ch.text_frame
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        para(tf, c, 9, False, INK2, PP_ALIGN.CENTER, first=True, line=1.0)

txt(s, L, 6.70, 11.6, 0.24, "视频优先本地处理，默认只上传结构化事件；卫生间等私密区域不部署摄像头。", 9, False, GRAY, line=1.0)
footer(s)
notes(s, "四层架构。最关键是统一编号：设备、空间、服务对象、时间、事件五个编号贯穿四层，这样一条告警才能精确落到'哪栋楼、哪个房间、哪位老人、哪台设备'。")

# =========================================================
# 07 双场景
# =========================================================
s = new(s)
content_header(s, "02 / TWO SCENARIOS", "同一套平台，两种部署形态", "集中式养老社区做「三维精细化」，独居家庭做「轻量化可复制」")

sc = [
    ("场景一", "集中式养老社区", "机构 / 社区托养", [
        ("感知", "烟雾、温度、摄像头、边缘网关、实体求助按钮"),
        ("定位", "社区 → 楼栋 → 楼层 → 房间，四级三维下钻"),
        ("响应", "护理员接单巡视，管理者看板调度，家属同步进度"),
        ("隐私", "授权后部署视觉设备，私密区域不设摄像头"),
    ], TEAL),
    ("场景二", "普通社区独居老人", "居家 / 社区服务站", [
        ("感知", "烟雾、温度、实体求助、定时平安确认"),
        ("定位", "社区点位 + 二维户型，不要求完整三维建模"),
        ("响应", "按服务覆盖范围上门核查，家属与应急联系人同步"),
        ("隐私", "未授权家庭仅用非视觉设备 + 人工电话联系"),
    ], ORANGE),
]
for i, (tag, name, sub, rows, col) in enumerate(sc):
    x = L + i * 5.92
    card = rect(s, x, 2.02, 5.71, 4.44, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.04)
    soft_shadow(card, 16, 4, 10)
    head = rect(s, x, 2.02, 5.71, 0.94, fill=col, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.09)
    rect(s, x, 2.62, 5.71, 0.34, fill=col)
    txt(s, x + 0.30, 2.14, 1.0, 0.24, tag, 10, True, RGBColor(0xFF, 0xFF, 0xFF), line=1.0)
    txt(s, x + 0.30, 2.38, 3.6, 0.36, name, 18, True, WHITE, line=1.05)
    txt(s, x + 3.85, 2.42, 1.6, 0.26, sub, 9, False, RGBColor(0xF2, 0xFF, 0xFD), align=PP_ALIGN.RIGHT, line=1.0)
    for j, (k, v) in enumerate(rows):
        ry = 3.16 + j * 0.82
        txt(s, x + 0.30, ry, 0.72, 0.3, k, 10, True, col, line=1.0)
        txt(s, x + 1.06, ry - 0.02, 4.40, 0.70, v, 10, False, INK2, line=1.45)
        if j < 3:
            rect(s, x + 0.30, ry + 0.66, 5.15, 0.008, fill=RGBColor(0xEC, 0xF2, 0xF2))

txt(s, L, 6.62, 11.6, 0.28, "共用同一套业务数据与事件状态：后台与手机端双向联动，事件编号全程唯一。", 10.5, True, TEAL_D, line=1.0)
footer(s)
notes(s, "两种部署形态。机构场景做三维精细化，四级下钻到房间；独居家庭做轻量化，用二维户型和社区点位，不追求完整建模，保证可复制、可负担。")

# =========================================================
# 08 一键求助
# =========================================================
s = new(s)
content_header(s, "03 / CAPABILITY 01", "实体一键求助：让求助「够得着」", "低压供电 · 长按约 2 秒触发并消抖 · 声光本地反馈 · 服务器送达确认")

# 左：设备
card = rect(s, L, 2.02, 3.62, 4.40, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
soft_shadow(card, 14, 4, 9)
txt(s, L + 0.28, 2.18, 3.0, 0.3, "设备与触发", 13, True, INK, line=1.0)
specs = [("低压供电", "安全电压，可壁挂/床头"), ("长按 2 秒", "消抖处理，防误触"), ("声光反馈", "指示灯 + 蜂鸣器"), ("送达确认", "服务器持久化后返回")]
for i, (k, v) in enumerate(specs):
    y = 2.62 + i * 0.92
    rect(s, L + 0.28, y, 0.045, 0.62, fill=TEAL)
    txt(s, L + 0.50, y - 0.02, 2.9, 0.28, k, 11.5, True, TEAL_D, line=1.0)
    txt(s, L + 0.50, y + 0.26, 2.9, 0.26, v, 9, False, GRAY, line=1.0)

# 中：流程
txt(s, 4.86, 2.02, 4.0, 0.3, "从触发到闭环", 13, True, INK, line=1.0)
flow = [("① 按下求助", "本地声光立即响应"), ("② 上报事件", "携带设备/空间/对象编号"), ("③ 平台建单", "去重 · 合并 · 定级"), ("④ 分级派单", "护理员 / 家属 / 社区"), ("⑤ 处置回执", "核查结果与时间线归档")]
for i, (a, b) in enumerate(flow):
    y = 2.44 + i * 0.80
    c = rect(s, 4.86, y, 4.30, 0.66, fill=MINT2 if i % 2 == 0 else WHITE, line_color=RGBColor(0xDD, 0xEA, 0xE9), line_w=0.8, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.14)
    txt(s, 5.04, y + 0.09, 1.7, 0.26, a, 10.5, True, INK, line=1.0)
    txt(s, 6.55, y + 0.10, 2.5, 0.26, b, 8.5, False, GRAY, line=1.0)
    if i < 4:
        txt(s, 6.80, y + 0.62, 0.4, 0.2, "▼", 7, True, TEAL, line=0.6)

# 右：验收
right = rect(s, 9.48, 2.02, 3.0, 4.40, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
txt(s, 9.72, 2.18, 2.5, 0.28, "验收与兜底", 12, True, RGBColor(0x8F, 0xDC, 0xD2), line=1.0)
acc = [("20 次", "连续独立触发与重传，无异常重复建单"), ("断网", "本地缓存，恢复后补发并去重"), ("四态", "待接单 / 处理中 / 已处置 / 已复核"), ("兜底", "紧急情况保留人工呼救与现场应急")]
for i, (k, v) in enumerate(acc):
    y = 2.62 + i * 0.95
    txt(s, 9.72, y, 2.5, 0.28, k, 12, True, WHITE, line=1.0)
    txt(s, 9.72, y + 0.26, 2.52, 0.62, v, 8.8, False, RGBColor(0xB6, 0xD5, 0xD3), line=1.35)

txt(s, L, 6.56, 11.6, 0.28, "关键认知：送达 ≠ 接单 ≠ 救助完成。系统分别展示四种状态，避免「已送达」被误读为「已处置」。", 10, True, ORANGE, line=1.0)
footer(s)
notes(s, "第一个能力：实体一键求助。为什么要实体按钮？老人跌倒时可能拿不到手机。设备长按2秒、消抖、声光反馈，服务器持久化后才算送达。这里有一个关键认知：送达不等于接单，更不等于救助完成，所以APP分四种状态展示。")

# =========================================================
# 09 数字孪生
# =========================================================
s = new(s)
content_header(s, "03 / CAPABILITY 02", "数字孪生：让每一条告警落到房间", "设备点位、摄像头覆盖、老人档案与空间编码关联，告警可点击定位、可回看时间线")

# 左：四级下钻
outer = rect(s, L, 2.02, 6.28, 4.24, fill=WHITE, line_color=RGBColor(0xD8, 0xE6, 0xE5), line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.04)
soft_shadow(outer, 14, 4, 8)
txt(s, L + 0.30, 2.16, 2.4, 0.26, "四级空间下钻", 12, True, INK, line=1.0)
lv = [("社区", 1.15, 2.55, 5.55, 2.95, DEEP, 9),
      ("楼栋", 1.50, 2.95, 4.85, 2.25, DEEP2, 10),
      ("楼层", 1.85, 3.35, 4.15, 1.55, TEAL_D, 12),
      ("房间", 2.20, 3.75, 3.45, 0.85, TEAL, 22)]
for name, x, y, w, hh, col, op in lv:
    c = rect(s, x, y, w, hh, fill=None, line_color=col, line_w=1.3, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    if name == "房间":
        c.fill.solid(); c.fill.fore_color.rgb = MINT
    else:
        alpha_line(c, op + 30)
    txt(s, x + 0.16, y + 0.08, 1.2, 0.24, name, 9, True, col, line=1.0)
# 房间内点位
for i, (dx, dy) in enumerate([(0.35, 0.36), (1.05, 0.52), (1.75, 0.34), (2.45, 0.50), (2.95, 0.30)]):
    d = rect(s, 2.20 + dx, 3.75 + dy, 0.10, 0.10, fill=ORANGE, shape=MSO_SHAPE.OVAL)
    if i == 3:
        r2 = rect(s, 2.20 + dx - 0.13, 3.75 + dy - 0.13, 0.36, 0.36, fill=None, line_color=ORANGE, line_w=0.9, shape=MSO_SHAPE.OVAL)
        alpha_line(r2, 50)
txt(s, L + 0.30, 5.70, 5.6, 0.26, "点击告警 → 高亮房间 → 查看设备、证据、责任人与工单状态", 9, False, GRAY, line=1.0)
txt(s, L + 0.30, 5.97, 5.6, 0.24, "独居家庭：社区点位 + 二维家庭户型，不要求完整三维建模", 9, False, GRAY, line=1.0)

# 右：能力
caps = [("设备与风险图层", "烟雾、温度、在线状态与事件等级分层叠加"), ("风险热力图", "今日 / 近 7 天 / 近 30 天筛选与类型分布"), ("事件证据链", "视频结构化事件、求助记录、环境曲线"), ("工单时间线", "接单、到场、处置、复核全程留痕")]
txt(s, 7.48, 2.02, 4.6, 0.3, "指挥中心看到什么", 13, True, INK, line=1.0)
for i, (k, v) in enumerate(caps):
    y = 2.48 + i * 0.98
    c = rect(s, 7.48, y, 5.00, 0.82, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.08)
    soft_shadow(c, 10, 3, 6)
    rect(s, 7.48, y + 0.14, 0.05, 0.54, fill=TEAL)
    txt(s, 7.72, y + 0.12, 4.4, 0.26, k, 11, True, INK, line=1.0)
    txt(s, 7.72, y + 0.40, 4.5, 0.30, v, 9, False, GRAY, line=1.0)

txt(s, L, 6.42, 11.6, 0.28, "统计口径提醒：事件频次不等于风险概率，热力图用于资源投放参考，不作为个体风险结论。", 9.5, True, GRAY, line=1.0)
footer(s)
notes(s, "第二，数字孪生指挥中心。社区、楼栋、楼层、房间四级下钻，点一条告警就能定位到房间，看到设备、证据、责任人和工单状态。独居家庭用二维户型和社区点位替代，成本可接受。")

# =========================================================
# 10 跌倒识别
# =========================================================
s = new(s)
content_header(s, "03 / CAPABILITY 03", "可解释研判：17 个关键点 + 状态机", "不只给结论，还给依据——置信度、持续时间、所在区域与判定原因")

# 左：骨架
sk = rect(s, L, 2.02, 3.92, 3.05, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
soft_shadow(sk, 14, 4, 8)
txt(s, L + 0.26, 2.14, 3.0, 0.26, "人体 17 关键点", 11, True, INK, line=1.0)
bx, by, bw, bh = L + 0.62, 2.46, 1.60, 2.10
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
    if k in ('lwri', 'rhip', 'lank'):
        rr = rect(s, bx + px * bw - 0.10, by + py * bh - 0.10, 0.20, 0.20, fill=None, line_color=ORANGE, line_w=1)
        alpha_line(rr, 40)
txt(s, L + 0.26, 4.62, 3.4, 0.26, "角度 · 重心 · 下降速度 · 倒地时长", 8.5, False, GRAY, line=1.0)

# 中：依据
mid = rect(s, 5.02, 2.02, 3.92, 3.05, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
soft_shadow(mid, 14, 4, 8)
txt(s, 5.28, 2.14, 3.0, 0.26, "判定依据", 11, True, INK, line=1.0)
ev = [("身体角度", "躯干倾角超出个体基线"), ("重心变化", "支撑面外偏移与下坠加速度"), ("持续时间", "倒地姿态持续超过阈值"), ("场景区分", "区分坐下、弯腰、躺卧与跌倒")]
for i, (k, v) in enumerate(ev):
    y = 2.52 + i * 0.60
    rect(s, 5.28, y + 0.04, 0.18, 0.18, fill=TEAL, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.3)
    txt(s, 5.58, y - 0.01, 1.2, 0.24, k, 9.5, True, INK, line=1.0)
    txt(s, 5.58, y + 0.22, 3.05, 0.24, v, 8.5, False, GRAY, line=1.0)

# 右：指标
mets = [("85", "%", "跌倒事件召回率"), ("90", "%", "精确率"), ("87", "条", "独立测试集基线复算")]
for i, (n, u, l) in enumerate(mets):
    y = 2.02 + i * 1.06
    c = rect(s, 9.22, y, 3.26, 0.96, fill=DEEP if i == 0 else WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.08)
    if i > 0:
        soft_shadow(c, 10, 3, 6)
    col = WHITE if i == 0 else TEAL_D
    big_num(s, 9.42, y + 0.10, n, u, w=2.8, h=0.52, size=26, unit_size=10, color=col)
    txt(s, 9.42, y + 0.62, 2.7, 0.24, l, 8.5, False, RGBColor(0xB9, 0xD8, 0xD5) if i == 0 else GRAY, line=1.0)

# 下：状态机
txt(s, L, 5.28, 3.0, 0.26, "跌倒识别状态机", 10, True, GRAY, line=1.0)
states = ["正常", "疑似失衡", "疑似跌倒", "倒地持续", "告警"]
sw2 = 2.24
for i, t in enumerate(states):
    x = L + i * (sw2 + 0.085)
    c = rect(s, x, 5.60, sw2, 0.62, fill=RGBColor(0xE9, 0xF2, 0xF1) if i < 4 else ORANGE, shape=MSO_SHAPE.PENTAGON if i == 0 else MSO_SHAPE.CHEVRON)
    tf = c.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, t, 10.5, True, INK2 if i < 4 else WHITE, PP_ALIGN.CENTER, first=True, line=1.0)
txt(s, L, 6.34, 11.6, 0.42, "输出置信度与判定依据；缺失数据标记为「未知」，绝不视为「正常」。算法只做风险辅助研判，不替代医疗诊断与人工核查。", 9.5, False, GRAY, line=1.3)
footer(s)
notes(s, "第三个能力是跌倒识别。17个关键点提取身体角度、重心和下降速度，用状态机走'正常—疑似—确认—持续—告警'五步，能区分坐下、弯腰、躺卧。测试集87条，召回85%、精确90%，但算法只做辅助研判，缺失数据标记为未知，不能当成正常。")

# =========================================================
# 11 适老化 APP
# =========================================================
s = new(s)
content_header(s, "03 / CAPABILITY 04", "适老化 APP：四类角色，一个入口", "在现有四种模式、37 个页面基础上升级，大字体、高对比、大按钮、简化步骤")

# 手机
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
txt(s, fx, fy + fh + 0.10, fw, 0.24, "四种模式 · 37 个页面", 8.5, True, GRAY, align=PP_ALIGN.CENTER, line=1.0)

roles = [
    ("自理老人", "平安确认、查看活动、预约课程与服务、联系家人", TEAL),
    ("失能 / 半失能老人", "以实体设备为主，由授权护理人员协助操作", ORANGE),
    ("家属", "查看授权范围内的照护记录、事件进度并反馈", BLUE),
    ("工作人员", "接单、巡视、交接、记录处置结果与回执", TEAL_D),
]
for i, (t, d, c) in enumerate(roles):
    y = 1.98 + i * 1.14
    card = rect(s, 3.92, y, 5.55, 1.00, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.08)
    soft_shadow(card, 10, 3, 6)
    rect(s, 3.92, y + 0.12, 0.05, 0.76, fill=c)
    txt(s, 4.18, y + 0.14, 2.2, 0.28, t, 11.5, True, INK, line=1.0)
    txt(s, 4.18, y + 0.46, 5.0, 0.42, d, 8.8, False, GRAY, line=1.3)

# 右：保障
g = rect(s, 9.72, 1.98, 2.76, 4.42, fill=WHITE, line_color=RGBColor(0xDD, 0xEA, 0xE9), line_w=1, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06)
txt(s, 9.96, 2.14, 2.3, 0.28, "适老化与安全", 11, True, INK, line=1.0)
items2 = ["大字体 · 高对比 · 大按钮", "四类角色服务端鉴权", "授权可查看、可撤回", "越权访问一律拒绝", "操作留痕，可审计", "未确认先提醒再核查"]
for i, t in enumerate(items2):
    y = 2.56 + i * 0.62
    rect(s, 9.96, y + 0.05, 0.16, 0.16, fill=TEAL, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.3)
    txt(s, 10.24, y - 0.01, 2.1, 0.28, t, 8.5, False, INK2, line=1.15)

footer(s)
notes(s, "第四个能力是适老化APP。保留现有四种模式37个页面，按自理老人、失能老人、家属、护理员四类角色做服务端鉴权。核心原则：授权可查看、可撤回，越权访问要能被拒绝，这是验收项。")

# =========================================================
# 12 指标
# =========================================================
s = new(s)
content_header(s, "03 / METRICS", "六个可验证的关键指标", "所有指标可复算、可追溯，最终以实测结果为准")

km = [("85", "%", "跌倒召回率", "87 条独立测试集基线复算"),
      ("90", "%", "跌倒精确率", "同步记录误报率与检测延迟"),
      ("20", "次", "连续触发测试", "无异常重复建单，断网可补发"),
      ("37", "个", "APP 页面", "四种模式，覆盖四类角色"),
      ("31", "项", "最低验收用例", "四模块 × 五阶段推进"),
      ("4", "套", "可运行原型", "应用 / 孪生 / 网关 / 算法")]
cw, ch = 3.72, 2.02
for i, (n, u, l, d) in enumerate(km):
    x = L + (i % 3) * (cw + 0.24)
    y = 2.02 + (i // 3) * (ch + 0.22)
    c = rect(s, x, y, cw, ch, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(c, 14, 4, 9)
    rect(s, x + 0.30, y + 0.34, 0.30, 0.05, fill=ORANGE if i in (1, 4) else TEAL)
    big_num(s, x + 0.28, y + 0.50, n, u, w=cw - 0.5, h=0.80, size=46, unit_size=13, color=INK)
    txt(s, x + 0.30, y + 1.36, cw - 0.55, 0.26, l, 11, True, TEAL_D, line=1.0)
    txt(s, x + 0.30, y + 1.64, cw - 0.55, 0.26, d, 8.5, False, GRAY, line=1.0)

txt(s, L, 6.48, 11.6, 0.30, "验收口径：预期结果、实测结果、失败原因三项记录齐全，方视为通过。", 9.5, False, GRAY, line=1.0)
footer(s)
notes(s, "六个关键指标：85%召回、90%精确、20次连续触发零重复建单、37个页面、31项验收用例、4套可运行原型。每一个指标都要求可复算，记录预期、实测、失败原因。")

# =========================================================
# 13 闭环流程
# =========================================================
s = new(s)
content_header(s, "03 / CLOSED LOOP", "一条事件链，贯穿设备到家属", "原始记录保留来源编号，平台关联同一事件编号，派单与状态以服务端为准")

steps2 = [("设备采集", "实体求助 / 视觉识别 / 关怀超时"),
          ("上报编号", "来源编号 / 送达确认"),
          ("平台研判", "关联生成 / 统一事件"),
          ("空间定位", "房间高亮 / 证据归集"),
          ("分级派单", "按职责通知 / 超时升级"),
          ("现场处置", "核查 / 处置 / 反馈"),
          ("家属同步", "进度可见 / 双向沟通"),
          ("复核归档", "留痕 / 统计 / 复盘")]
rect(s, 1.40, 2.62, 10.36, 0.03, fill=RGBColor(0xD5, 0xE4, 0xE3))
for i, (t, d) in enumerate(steps2):
    cx = 1.40 + i * 1.48
    col = DEEP if i == 0 else (ORANGE if i == 7 else (TEAL_D if i % 2 == 0 else TEAL))
    circ = rect(s, cx - 0.23, 2.39, 0.46, 0.46, fill=col, shape=MSO_SHAPE.OVAL)
    tf = circ.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, "%02d" % (i + 1), 9, True, WHITE, PP_ALIGN.CENTER, first=True, line=1.0, font=FN)
    txt(s, cx - 0.72, 2.98, 1.44, 0.26, t, 10.5, True, INK, align=PP_ALIGN.CENTER, line=1.0)
    txt(s, cx - 0.72, 3.26, 1.44, 0.52, d, 7.8, False, GRAY, align=PP_ALIGN.CENTER, line=1.35)

# 三个关键约束
cons = [("同一事件编号", "后台与手机端贯通，避免重复建单与信息割裂"),
        ("送达 ≠ 完成", "送达、接单、处置、复核四态分别可见"),
        ("断网可补发", "本地缓存、恢复补发、去重与离线监测")]
for i, (k, v) in enumerate(cons):
    x = L + i * 3.94
    c = rect(s, x, 4.16, 3.78, 1.18, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.07)
    soft_shadow(c, 10, 3, 6)
    txt(s, x + 0.28, 4.28, 3.2, 0.28, k, 12, True, TEAL_D, line=1.0)
    txt(s, x + 0.28, 4.62, 3.24, 0.62, v, 9, False, INK2, line=1.4)

# 双入口
txt(s, L, 5.58, 3.4, 0.28, "两类入口，同一条链路", 11, True, GRAY, line=1.0)
for i, (a, b) in enumerate([("异常事件", "设备触发 / 算法识别 / 关怀超时"), ("日常服务", "活动预约 / 护理任务 / 探访交接")]):
    x = L + i * 5.90
    c = rect(s, x, 5.92, 5.66, 0.68, fill=MINT if i == 0 else ORANGE_L, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.12)
    txt(s, x + 0.26, 6.10, 1.5, 0.26, a, 10, True, TEAL_D if i == 0 else ORANGE, line=1.0)
    txt(s, x + 1.55, 6.11, 3.9, 0.26, b, 9, False, INK2, line=1.0)
footer(s)
notes(s, "这条链路是整个方案的骨架：采集→上报→研判→定位→派单→处置→同步→归档。三个硬约束：同一事件编号贯通、送达不等于完成、断网能补发去重。日常服务也走同一条链路，只是入口不同。")

# =========================================================
# 14 团队分工
# =========================================================
s = new(s)
content_header(s, "04 / TEAM", "四名学生，四个岗位，一套接口", "保留原有分岗，以统一数据结构、事件接口与两类养老场景协同")

rows = [
    ("学生一", "手机应用\n与主动关怀", "适老化 APP、活动与服务预约、今日关怀与平安确认、家属协同、护理任务交接、四角色权限",
     "页面流程 · 权限矩阵 · 工单交互与回执测试"),
    ("学生二", "数字孪生\n风险指挥中心", "空间统一编码、三维社区与二维户型、实时设备与风险图层、事件定位、工单时间线与公共后端",
     "空间编码表 · 孪生组件 · 接口与统计口径"),
    ("学生三", "物联网硬件\n与数据中转", "探测器、采集模块与网关链路，低压求助按钮样机，统一报文、心跳、送达确认、断网补发去重",
     "硬件清单 · 测点图 · 联动测试"),
    ("学生四", "智能视觉与\n多源风险算法", "独立测试集基线复算、姿态估计与跌倒状态机、环境与关怀规则、多源融合、风险分级与证据输出",
     "模型测试报告 · 融合规则表 · 误报分析"),
]
ty = 2.02
rect(s, L, ty, 11.63, 0.50, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
heads = [("岗位", 0.30, 1.30), ("负责模块", 1.75, 2.05), ("主要职责与交付", 4.00, 5.55), ("可验证交付物", 9.70, 2.60)]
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
    txt(s, L + 4.00, y + 0.11, 5.45, 0.72, duty, 8.8, False, INK2, line=1.35)
    txt(s, L + 9.70, y + 0.16, 1.85, 0.66, out, 8.5, False, GRAY, line=1.35)

txt(s, L, 6.66, 11.63, 0.28, "接口约定：硬件给原始采样与状态，算法给类型/置信度/证据/建议等级，指挥中心维护空间编码与工单，手机端负责通知、处置与回执。", 8.5, False, GRAY, line=1.0)
footer(s)
notes(s, "团队四个岗位：应用、孪生、硬件、算法。分工的关键不是各做一块，而是接口约定：硬件给原始采样，算法给类型和证据，指挥中心维护空间编码和工单，手机端负责处置回执。")

# =========================================================
# 15 实施路径
# =========================================================
s = new(s)
content_header(s, "04 / ROADMAP", "五阶段推进，31 项用例兜底", "四个模块各五阶段，单模块自测 → 统一接口联调 → 场景演练 → 故障与权限测试 → 成果固化")

phases = [("阶段一", "单模块自测", "各模块按验收用例自测，暴露边界问题"),
          ("阶段二", "统一接口联调", "数据结构、事件编号、空间编码对齐"),
          ("阶段三", "完整场景演练", "两类场景端到端跑通，记录时延"),
          ("阶段四", "故障与权限测试", "断网、离线、越权、撤回逐项验证"),
          ("阶段五", "成果固化", "文档、演示、指标复算与归档")]
# 时间轴
rect(s, L + 0.2, 3.18, 11.2, 0.045, fill=RGBColor(0xD5, 0xE4, 0xE3))
for i, (tag, t, d) in enumerate(phases):
    x = L + i * 2.36
    circ = rect(s, x + 0.86, 3.02, 0.36, 0.36, fill=TEAL if i < 4 else ORANGE, shape=MSO_SHAPE.OVAL)
    rect(s, x + 0.86 + 0.10, 3.12, 0.16, 0.16, fill=WHITE, shape=MSO_SHAPE.OVAL)
    txt(s, x + 0.06, 2.50, 1.95, 0.24, tag, 9, True, TEAL_D, align=PP_ALIGN.CENTER, line=1.0)
    txt(s, x + 0.06, 2.74, 1.95, 0.26, t, 12, True, INK, align=PP_ALIGN.CENTER, line=1.0)
    txt(s, x - 0.06, 3.58, 2.12, 0.72, d, 8.8, False, GRAY, align=PP_ALIGN.CENTER, line=1.35)

# 重点验证
card = rect(s, L, 4.46, 11.63, 1.72, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
soft_shadow(card, 12, 3, 7)
txt(s, L + 0.30, 4.60, 4.0, 0.26, "重点验证清单", 11, True, INK, line=1.0)
checks = ["真实设备触发", "断网补发去重", "重启后工单不丢", "坐下不误判跌倒", "求助不受视觉漏检影响", "授权撤回即停止采集", "平安确认超时升级", "同一事件编号贯通两端"]
for i, t in enumerate(checks):
    x = L + 0.30 + (i % 4) * 2.85
    y = 4.98 + (i // 4) * 0.52
    rect(s, x, y + 0.03, 0.15, 0.15, fill=TEAL, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25)
    txt(s, x + 0.26, y - 0.02, 2.55, 0.28, t, 8.5, False, INK2, line=1.0)

txt(s, L, 6.42, 11.6, 0.30, "推进原则：先能跑通，再谈指标；先保兜底，再求智能。", 10, True, TEAL_D, line=1.0)
footer(s)
notes(s, "实施按五阶段走，四个模块各五阶段、合计31项最低验收用例。重点验证八件事，都是容易被忽略但会翻车的地方：断网补发、重启丢单、坐下误判、授权撤回。")

# =========================================================
# 16 成果
# =========================================================
s = new(s)
content_header(s, "05 / RESULTS", "已有四套原型，本轮补齐两类场景", "现有能力逐项核验，新增能力形成可演示、可验收的交付")

panels = [
    ("现有基础 · 四套可运行原型", TEAL, ["四种模式 37 个页面的手机应用", "社区四级空间下钻三维后台", "网关采集与断网补发链路", "人体关键点与行为判定算法", "设备数据统一帧与 WebSocket 推送"]),
    ("本轮升级 · 两套部署方案", ORANGE, ["集中式社区与独居家庭两套方案", "生活服务、护理协同与主动关怀", "四角色权限、空间编码与事件映射", "实体求助样机与设备状态监测", "跌倒状态机与多源融合规则"]),
]
for i, (title, col, items3) in enumerate(panels):
    x = L + i * 5.92
    card = rect(s, x, 2.02, 5.71, 3.42, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(card, 14, 4, 9)
    rect(s, x, 2.02, 5.71, 0.62, fill=col, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.10)
    rect(s, x, 2.40, 5.71, 0.24, fill=col)
    txt(s, x + 0.30, 2.20, 5.0, 0.28, title, 12.5, True, WHITE, line=1.0)
    for j, t in enumerate(items3):
        y = 2.84 + j * 0.50
        rect(s, x + 0.32, y + 0.06, 0.15, 0.15, fill=col, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25)
        txt(s, x + 0.62, y, 4.85, 0.30, t, 9.5, False, INK2, line=1.0)

# 五真
txt(s, L, 5.62, 4.0, 0.28, "形成「五真」工程规范", 11, True, GRAY, line=1.0)
five = ["真设备触发", "真数据可辨", "指标可复算", "处置可追溯", "授权可留痕"]
for i, t in enumerate(five):
    x = L + i * 2.34
    c = rect(s, x, 5.94, 2.24, 0.66, fill=DEEP, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.14)
    tf = c.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, t, 10.5, True, RGBColor(0xCB, 0xEA, 0xE5), PP_ALIGN.CENTER, first=True, line=1.0)
footer(s)
notes(s, "成果分两块：现有四套原型和本轮升级。我们把它沉淀成'五真'规范——真设备触发、真数据可辨、指标可复算、处置可追溯、授权可留痕。这也是评委最容易追问的点，我们都有对应证据。")

# =========================================================
# 17 演示场景
# =========================================================
s = new(s)
content_header(s, "05 / DEMO", "三个演示场景，覆盖两类风险", "现场演示以真设备触发为主，算法识别与平台联动为辅")

demos = [("场景一", "机构内疑似跌倒", TEAL,
          ["授权摄像头识别疑似跌倒", "数字孪生定位到护理房间", "护理员手机接单并现场核查", "家属同步查看处置状态"]),
         ("场景二", "独居老人求助", ORANGE,
          ["实体按钮触发或平安确认超时", "平台按事件等级分级通知", "二维户型定位并派单上门", "社区与家属双线回执"]),
         ("场景三", "烟雾高优先级告警", RGBColor(0xC0, 0x45, 0x3C),
          ["烟雾探测器触发告警", "平台显示对应设备与空间", "按应急流程核查处置", "全过程留痕并复盘"])]
for i, (tag, name, col, steps3) in enumerate(demos):
    x = L + i * 3.94
    card = rect(s, x, 2.02, 3.78, 4.42, fill=WHITE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.05)
    soft_shadow(card, 14, 4, 9)
    rect(s, x + 0.30, 2.22, 0.44, 0.05, fill=col)
    txt(s, x + 0.30, 2.34, 2.0, 0.24, tag, 9.5, True, col, line=1.0)
    txt(s, x + 0.30, 2.60, 3.2, 0.30, name, 13.5, True, INK, line=1.1)
    for j, t in enumerate(steps3):
        y = 3.10 + j * 0.78
        circ = rect(s, x + 0.32, y + 0.02, 0.30, 0.30, fill=col, shape=MSO_SHAPE.OVAL)
        tf = circ.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        para(tf, str(j + 1), 8, True, WHITE, PP_ALIGN.CENTER, first=True, line=1.0)
        txt(s, x + 0.74, y - 0.01, 2.85, 0.55, t, 9, False, INK2, line=1.35)
    txt(s, x + 0.30, 6.02, 3.2, 0.26, "演示重点：全链路可追溯", 8.5, True, GRAY, line=1.0)

footer(s)
notes(s, "演示三个场景：机构跌倒、独居求助、烟雾告警。三个场景覆盖了视觉、实体设备、环境三类感知，也覆盖了不同的响应路径，但走的是同一条事件链。")

# =========================================================
# 18 结尾
# =========================================================
s = prs.slides.add_slide(prs.slide_layouts[6])
gradient_bg(s, RGBColor(0x08, 0x2B, 0x37), RGBColor(0x0E, 0x5A, 0x63), 40)
for i, (cx, cy, d, op) in enumerate([(1.4, 6.6, 5.6, 8), (12.2, 0.8, 6.0, 9), (12.2, 0.8, 3.6, 14)]):
    c = rect(s, cx - d / 2, cy - d / 2, d, d, fill=None, line_color=RGBColor(0x7F, 0xE2, 0xD5), line_w=0.9, shape=MSO_SHAPE.OVAL)
    alpha_line(c, op)

rect(s, 5.96, 1.55, 1.42, 0.05, fill=ORANGE)
txt(s, 0.95, 2.05, 11.4, 0.7, "让养老从「被动报警」走向「主动关怀」", 38, True, WHITE, align=PP_ALIGN.CENTER, line=1.2)
txt(s, 0.95, 2.92, 11.4, 0.4, "多源感知　　数字孪生　　可解释研判　　协同处置", 13, False, RGBColor(0xA8, 0xD8, 0xD3), align=PP_ALIGN.CENTER, line=1.2)

for i, t in enumerate(["真设备", "真数据", "可复算", "可追溯"]):
    p = pill(s, 3.02 + i * 1.86, 3.86, 1.66, 0.44, t, 10, RGBColor(0xCF, 0xEE, 0xE9), RGBColor(0x1B, 0x5B, 0x63))

txt(s, 0.95, 5.10, 11.4, 0.4, "感谢各位评委老师聆听，恳请批评指正", 16, False, RGBColor(0xC9, 0xE9, 0xE4), align=PP_ALIGN.CENTER, line=1.2)
rect(s, 5.66, 6.30, 2.0, 0.012, fill=RGBColor(0x3D, 0x6C, 0x74))
txt(s, 0.95, 6.48, 11.4, 0.3, "智慧养老社区 · 多源感知与数字孪生赋能智慧康养数智化应用", 10, False, RGBColor(0x7E, 0xAB, 0xB1), align=PP_ALIGN.CENTER, line=1.0)
notes(s, "最后一句话：让养老从被动报警走向主动关怀。我们的底气是四套能跑的原型、两类真实场景和一套可验证的验收口径。汇报完毕，请评委老师指正。")

out = r"D:\ylsq\智慧养老社区_技能大赛汇报.pptx"
prs.save(out)
print("saved", out, len(prs.slides.__iter__.__self__._sldIdLst))
