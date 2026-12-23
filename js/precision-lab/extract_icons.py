"""纯标准库从 EXE/.ico 提取图标，输出 PNG 到 docs/icons/。

策略：
1) 若目标是 .ico，直接解析 ICO 目录；
2) 若是 EXE，扫描文件里的 PNG 签名（多数现代 EXE 资源段含 PNG 图标）；
3) 否则解析 ICO 目录中的 BMP DIB 并转 PNG。
"""
import os
import struct
import zlib

OUT = r"D:\ylsq\docs\icons"
os.makedirs(OUT, exist_ok=True)

TARGETS = [
    ("vscode",     r"D:\Microsoft VS Code\Code.exe",                              "Visual Studio Code"),
    ("pycharm",    r"D:\IDE\PyCharm Community Edition 2023.1\bin\pycharm.ico",    "PyCharm Community 2023.1"),
    ("opencode",   r"C:\Users\Baoz\AppData\Local\Programs\ai.opencode.desktop\OpenCode.exe", "OpenCode"),
    ("python",     r"C:\Users\Baoz\AppData\Local\Python\pythoncore-3.14-64\python.exe", "Python 3.14"),
    ("idle",       r"C:\Users\Baoz\AppData\Local\Python\pythoncore-3.14-64\Lib\idlelib\Icons\idle.ico", "IDLE (Python)"),
    ("arduino",    r"D:\ylsq\终端\esp32-s3\ArduinoIDE\Arduino IDE.exe",            "Arduino IDE"),
    ("gitbash",    r"C:\Program Files\Git\git-bash.exe",                          "Git Bash"),
    ("git",        r"C:\Program Files\Git\ucrt64\share\git\git-for-windows.ico",  "Git for Windows"),
    ("powershell", r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",  "Windows PowerShell"),
    ("node",       r"D:\ylsq\js\.tools\node\node.exe",                            "Node.js (portable)"),
]

PNG_SIG = b'\x89PNG\r\n\x1a\n'


def parse_ico(data):
    """返回 ICO 内所有图像帧 bytes。"""
    if len(data) < 6 or struct.unpack_from('<H', data, 0)[0] != 0 or struct.unpack_from('<H', data, 2)[0] != 1:
        return []
    count = struct.unpack_from('<H', data, 4)[0]
    frames = []
    for i in range(count):
        e = 6 + 16 * i
        w = struct.unpack_from('<B', data, e)[0] or 256
        h = struct.unpack_from('<B', data, e + 1)[0] or 256
        size = struct.unpack_from('<I', data, e + 8)[0]
        off = struct.unpack_from('<I', data, e + 12)[0]
        frames.append((w, h, data[off:off + size]))
    return frames


def png_size(png):
    if len(png) < 24 or png[:8] != PNG_SIG:
        return (0, 0)
    return struct.unpack_from('>II', png, 16)


def bmp_to_png(frame, w, h):
    """ICO 内 BMP DIB -> PNG。"""
    try:
        if frame[:8] == PNG_SIG:
            return frame
        hsize, bw, bh, planes, bpp, comp = struct.unpack_from('<IiiHHI', frame, 0)
        if hsize != 40 or comp != 0 or bpp not in (24, 32):
            return None
        bh = abs(bh) // 2
        row = ((bw * bpp + 31) // 32) * 4
        raw = bytearray()
        for y in range(bh - 1, -1, -1):
            line = bytearray()
            src = frame[hsize + y * row: hsize + (y + 1) * row]
            for x in range(bw):
                if bpp == 32:
                    b, g, r, a = src[x * 4], src[x * 4 + 1], src[x * 4 + 2], src[x * 4 + 3]
                else:
                    b, g, r, a = src[x * 3], src[x * 3 + 1], src[x * 3 + 2], 255
                line += bytes((r, g, b, a))
            raw += b'\x00' + line
        def chunk(tag, payload):
            return (struct.pack('>I', len(payload)) + tag + payload +
                    struct.pack('>I', zlib.crc32(tag + payload) & 0xffffffff))
        png = PNG_SIG
        png += chunk(b'IHDR', struct.pack('>IIBBBBB', bw, bh, 8, 6, 0, 0, 0))
        png += chunk(b'IDAT', zlib.compress(bytes(raw), 9))
        png += chunk(b'IEND', b'')
        return png
    except Exception:
        return None


def scan_pngs(data):
    """扫描二进制里的 PNG 图像，返回按面积排序的列表。"""
    out = []
    start = 0
    while True:
        i = data.find(PNG_SIG, start)
        if i < 0:
            break
        w, h = png_size(data[i:i + 26])
        if 16 <= w <= 512 and 16 <= h <= 512:
            # 找 IEND 结束
            j = data.find(b'IEND', i)
            if j > 0:
                end = j + 8
                out.append((w * h, data[i:end]))
                start = end
                continue
        start = i + 8
    out.sort(key=lambda x: x[0], reverse=True)
    return [p for _, p in out]


def extract(path):
    data = open(path, 'rb').read()
    cands = []  # (priority, area, bytes)

    # 1) ICO 目录
    for w, h, f in parse_ico(data):
        png = bmp_to_png(f, w, h)
        if png:
            pw, ph = png_size(png)
            cands.append((0, pw * ph, png))  # ICO 优先

    # 2) EXE 内嵌 PNG
    for png in scan_pngs(data)[:6]:
        pw, ph = png_size(png)
        cands.append((1, pw * ph, png))

    if not cands:
        return None
    cands.sort(key=lambda x: (x[0], -x[1]))  # 来源优先、面积最大
    return cands[0][2]


results = []
for name, path, desc in TARGETS:
    if not os.path.exists(path):
        results.append((name, desc, 'MISSING', path, 0))
        continue
    try:
        png = extract(path)
        if png:
            out = os.path.join(OUT, name + '.png')
            open(out, 'wb').write(png)
            results.append((name, desc, 'OK', path, len(png), png_size(png)))
        else:
            results.append((name, desc, 'NO-ICON', path, 0))
    except Exception as e:
        results.append((name, desc, 'ERR:' + str(e)[:40], path, 0))

for r in results:
    print(r)
