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


