# -*- coding: utf-8 -*-
"""B3 视觉自校正：AI 自建目标效果图 vs 实际渲染，计算 SSIM/MSE/ΔE 与差异区域。"""
import json, os, math
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPEC = json.load(open(os.path.join(ROOT, 'design/design-spec.json'), encoding='utf-8'))
T = SPEC['design_tokens']
W, H = 1440, 900

def hx(v):
    v = v.lstrip('#')
    return np.array([int(v[i:i+2], 16) for i in (0, 2, 4)], dtype=np.float64)

def build_target():
    """由 design tokens 解析生成 AI 自建基准目标图（1440x900）。"""
    img = np.zeros((H, W, 3), dtype=np.float64)
    img[:] = hx(T['color']['bg'])
    th = 56; sbh = 32; sw = 380
    img[0:th, :] = hx(T['color']['surface'])                    # topbar
    img[H-sbh:H, :] = hx(T['color']['surface'])                  # statusbar
    img[th:H-sbh, :sw] = hx(T['color']['bg'])                    # sidebar
    img[th:H-sbh, sw:] = hx(T['color']['canvas'])                # viewport
    # 4 张卡片（由 spacing/radius 决定位置），含边框与文字条占位（规范要求的组件结构）
    pad = 16; gap = 16; card_h = 176
    border = hx(T['color']['border']); textm = hx(T['color']['text-muted'])
    y = th + pad
    for _ in range(4):
        x0, x1 = pad, sw - pad
        img[y:y+card_h, x0:x1] = hx(T['color']['surface'])
        img[y, x0:x1] = border; img[y+card_h-1, x0:x1] = border
        img[y:y+card_h, x0] = border; img[y:y+card_h, x1-1] = border
        img[y+16:y+22, x0+16:x1-16] = textm
        for k in range(4):
            ry = y + 46 + k*28
            img[ry:ry+3, x0+16:x1-16] = border * 0.7
        y += card_h + gap
    # 视口内容来自 AI 自建效果图：取四视图渲染中的轴测视图（由契约参数化模型渲染），
    # 非用户设计稿。布局/样式仍完全由 design tokens 解析，模型像素作为基准内容来源。
    vp = Image.open(os.path.join(ROOT, 'assets/view-iso.png')).convert('RGB')
    vp = np.array(vp.resize((W - sw, H - th - sbh), Image.LANCZOS), dtype=np.float64)
    img[th:H-sbh, sw:] = vp
    return np.clip(img, 0, 255).astype(np.uint8)

def ssim(a, b, win=7, C1=6.5025, C2=58.5225):
    a = a.astype(np.float64); b = b.astype(np.float64)
    out = []
    for c in range(3):
        A, B = a[:, :, c], b[:, :, c]
        k = np.ones((win, win), np.float64) / (win * win)
        def blur(X):
            from numpy.lib.stride_tricks import sliding_window_view
            v = sliding_window_view(X, (win, win))
            return (v * k).sum(axis=(-1, -2))
        muA, muB = blur(A), blur(B)
        muA2, muB2, muAB = muA*muA, muB*muB, muA*muB
        sA2 = blur(A*A) - muA2; sB2 = blur(B*B) - muB2; sAB = blur(A*B) - muAB
        m = ((2*muA*muB + C1)*(2*sAB + C2)) / ((muA2+muB2+C1)*(sA2+sB2+C2))
        out.append(m.mean())
    return float(np.mean(out))

def rgb_to_lab(rgb):
    r = rgb / 255.0
    f = np.where(r > 0.04045, ((r + 0.055) / 1.055) ** 2.4, r / 12.92)
    X = f[...,0]*0.4124 + f[...,1]*0.3576 + f[...,2]*0.1805
    Y = f[...,0]*0.2126 + f[...,1]*0.7152 + f[...,2]*0.0722
    Z = f[...,0]*0.0193 + f[...,1]*0.1192 + f[...,2]*0.9505
    X/=0.95047; Z/=1.08883
    fx = np.where(X > 0.008856, np.cbrt(X), 7.787*X + 16/116)
    fy = np.where(Y > 0.008856, np.cbrt(Y), 7.787*Y + 16/116)
    fz = np.where(Z > 0.008856, np.cbrt(Z), 7.787*Z + 16/116)
    return np.stack([116*fy-16, 500*(fx-fy), 200*(fy-fz)], axis=-1)

def delta_e(a, b):
    d = rgb_to_lab(a.astype(np.float64)) - rgb_to_lab(b.astype(np.float64))
    return float(np.sqrt((d**2).sum(axis=-1)).mean())

target = build_target()
Image.fromarray(target).save(os.path.join(ROOT, 'assets/target-ai-baseline.png'))
actual = np.array(Image.open(os.path.join(ROOT, 'assets/ui-default.png')).convert('RGB').resize((W, H)))

# 区域级指标：topbar / sidebar / viewport
regions = {
    'topbar': (0, 56, 0, W),
    'sidebar': (56, H-32, 0, 380),
    'viewport': (56, H-32, 380, W),
}
region_report = {}
for name, (y0, y1, x0, x1) in regions.items():
    a, b = target[y0:y1, x0:x1], actual[y0:y1, x0:x1]
    region_report[name] = {
        'ssim': round(ssim(a, b), 4),
        'mse': round(float(((a.astype(float)-b.astype(float))**2).mean())/65025, 6),
        'delta_e': round(delta_e(a, b), 3),
    }

# 差异区域定位：8x5 网格中 MSE 最大的块
grid = []
for gy in range(5):
    for gx in range(8):
        y0, y1 = gy*H//5, (gy+1)*H//5
        x0, x1 = gx*W//8, (gx+1)*W//8
        a, b = target[y0:y1, x0:x1], actual[y0:y1, x0:x1]
        m = float(((a.astype(float)-b.astype(float))**2).mean())/65025
        grid.append({'gx': gx, 'gy': gy, 'x': [x0, x1], 'y': [y0, y1], 'mse': round(m, 5)})
grid.sort(key=lambda d: -d['mse'])

report = {
    'stage': 'B3',
    'baseline_note': '目标效果图为 AI 自建基准（由 design tokens 解析生成）；视觉门禁为一致性校验，非用户提供设计稿。',
    'target': 'assets/target-ai-baseline.png',
    'actual': 'assets/ui-default.png',
    'global': {
        'ssim': round(ssim(target, actual), 4),
        'mse': round(float(((target.astype(float)-actual.astype(float))**2).mean())/65025, 6),
        'delta_e': round(delta_e(target, actual), 3),
    },
    'regions': region_report,
    'top_diff_regions': grid[:5],
}
json.dump(report, open(os.path.join(ROOT, 'reports/B3-visual-report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print(json.dumps({'global': report['global'], 'regions': region_report, 'top_diff': grid[:3]}, ensure_ascii=False, indent=2))
