# 从各页面真实 CSS 的 :root 解析 tokens [AI自建基准来源]，按页面族生成基准骨架。
import re, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROJ = os.path.dirname(os.path.dirname(ROOT)) + '/..'  # workspace root (D:/ylsq)
JS = os.path.dirname(os.path.dirname(ROOT))  # js/


def parse_vars(path):
    s = open(path, encoding='utf8', errors='ignore').read()
    block = re.search(r':root\s*\{([^}]*)\}', s)
    if not block: return {}
    out = {}
    for k, v in re.findall(r'(--[\w-]+)\s*:\s*([^;]+);', block.group(1)):
        out[k] = v.strip()
    return out


def hx(s):
    m = re.search(r'#([0-9a-fA-F]{6})', s or '')
    if not m: return None
    return m.group(1)


def palette_for(page_id):
    if page_id.startswith('admin-'):
        v = parse_vars(os.path.join(PROJ, 'web', 'assets', 'styles.css'))
        return {
            'family': 'admin-light',
            'bg': hx(v.get('--color-mist')), 'surface': hx(v.get('--color-card-white')),
            'sidebar': hx(v.get('--color-near-black')), 'canvas': hx(v.get('--color-mist')),
            'border': hx(v.get('--border-strong')), 'accent': hx(v.get('--color-indigo')),
            'muted': hx(v.get('--text-muted')), 'text': hx(v.get('--text-primary')),
            'railW': 240, 'topH': 64,
        }
    if page_id == 'lab':
        v = parse_vars(os.path.join(os.path.dirname(ROOT), 'styles.css'))
        return {
            'family': 'lab-dark',
            'bg': hx(v.get('--color-bg')), 'surface': hx(v.get('--color-surface')),
            'sidebar': hx(v.get('--color-surface-alt')), 'canvas': hx(v.get('--color-canvas')),
            'border': hx(v.get('--color-border')), 'accent': hx(v.get('--color-accent')),
            'muted': hx(v.get('--color-text-muted')), 'text': hx(v.get('--color-text')),
            'railW': 380, 'topH': 56,
        }
    if page_id == 'twin3d':
        v = parse_vars(os.path.join(JS, 'src', 'style.css'))
        return {
            'family': 'twin-dark',
            'bg': hx(v.get('--bg') or v.get('--color-bg')) or '0f172a',
            'surface': hx(v.get('--surface') or v.get('--color-surface')) or '1e293b',
            'sidebar': hx(v.get('--panel') or v.get('--color-surface-alt')) or '16203a',
            'canvas': hx(v.get('--canvas') or v.get('--color-canvas')) or '0b1220',
            'border': hx(v.get('--border') or v.get('--color-border')) or '334155',
            'accent': hx(v.get('--accent') or v.get('--color-accent')) or '38bdf8',
            'muted': hx(v.get('--text-muted') or v.get('--color-text-muted')) or '94a3b8',
            'text': hx(v.get('--text') or v.get('--color-text')) or 'e2e8f0',
            'railW': 300, 'topH': 64,
        }
    if page_id == 'home':
        return {
            'family': 'home-light',
            'bg': 'f9fafb', 'surface': 'ffffff', 'sidebar': 'f3f4f6',
            'canvas': 'f9fafb', 'border': 'e5e7eb', 'accent': '6366f1',
            'muted': '9ca3af', 'text': '111827', 'railW': 0, 'topH': 60,
        }
    return {'family': 'generic', 'bg': '0f172a', 'surface': '1e293b', 'sidebar': '273449',
            'canvas': '111c30', 'border': '334155', 'accent': '38bdf8', 'muted': '94a3b8',
            'text': 'e2e8f0', 'railW': 240, 'topH': 56}
