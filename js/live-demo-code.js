// 现场敲代码建模演示台 · 输入容错与自动转代码
// 目标：无论用户输入什么（完整代码、半截代码、全角符号、中文描述、随手乱打），
// 都能得到一段可运行、会生成模型的 Three.js 代码。

const THREE_CLASSES = [
  'Mesh', 'Group', 'InstancedMesh', 'Object3D', 'Line', 'LineSegments', 'LineLoop', 'Points', 'Sprite',
  'BoxGeometry', 'SphereGeometry', 'CylinderGeometry', 'ConeGeometry', 'TorusGeometry', 'TorusKnotGeometry',
  'PlaneGeometry', 'CircleGeometry', 'RingGeometry', 'EdgesGeometry', 'BufferGeometry', 'ExtrudeGeometry',
  'ShapeGeometry', 'LatheGeometry', 'TubeGeometry', 'Shape', 'Path', 'CatmullRomCurve3',
  'MeshStandardMaterial', 'MeshBasicMaterial', 'MeshPhongMaterial', 'MeshLambertMaterial', 'MeshPhysicalMaterial',
  'MeshNormalMaterial', 'MeshToonMaterial', 'MeshDepthMaterial', 'LineBasicMaterial', 'LineDashedMaterial',
  'PointsMaterial', 'SpriteMaterial', 'CanvasTexture', 'TextureLoader',
  'Vector2', 'Vector3', 'Vector4', 'Euler', 'Quaternion', 'Matrix4', 'Color', 'Scene',
  'PerspectiveCamera', 'OrthographicCamera', 'DirectionalLight', 'AmbientLight', 'PointLight', 'SpotLight',
  'HemisphereLight', 'RectAreaLight', 'Fog', 'FogExp2', 'GridHelper', 'AxesHelper', 'Clock', 'Raycaster',
  'Box3', 'Sphere', 'MathUtils',
  'DoubleSide', 'FrontSide', 'BackSide', 'AdditiveBlending', 'SubtractiveBlending', 'MultiplyBlending',
  'SRGBColorSpace', 'ACESFilmicToneMapping', 'PCFSoftShadowMap',
];

const CLASS_CANON = new Map(THREE_CLASSES.map((name) => [name.toLowerCase(), name]));
const PREFIXED_CLASSES = new Set(THREE_CLASSES);
const NEEDS_NEW = new Set(
  THREE_CLASSES.filter((name) => !['DoubleSide', 'FrontSide', 'BackSide', 'AdditiveBlending', 'SubtractiveBlending', 'MultiplyBlending', 'SRGBColorSpace', 'ACESFilmicToneMapping', 'PCFSoftShadowMap', 'MathUtils'].includes(name))
);

const PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6'];

const COLOR_WORDS = [
  [/红|red|绯|朱|赤/i, '#ef4444'],
  [/橙|橘|orange/i, '#f97316'],
  [/黄|金|yellow|gold/i, '#f59e0b'],
  [/绿|green/i, '#22c55e'],
  [/青|cyan|teal/i, '#06b6d4'],
  [/蓝|blue/i, '#3b82f6'],
  [/紫|purple|violet/i, '#8b5cf6'],
  [/粉|pink|magenta/i, '#ec4899'],
  [/白|银|white|silver/i, '#e2e8f0'],
  [/黑|black|dark/i, '#334155'],
  [/棕|褐|咖啡|brown/i, '#92400e'],
  [/灰|gray|grey/i, '#64748b'],
];

const PUNCT_MAP = {
  '。': '.', '、': ',', '【': '[', '】': ']', '《': '<', '》': '>',
  '「': '"', '」': '"', '『': '"', '』': '"', '“': '"', '”': '"', '‘': "'", '’': "'",
  '…': '...', '—': '-', '–': '-', '·': '*', '×': '*', '÷': '/',
  '≤': '<=', '≥': '>=', '≠': '!=', '→': '->', '─': '-', '\u3000': ' ',
};

const PUNCT_RE = /[。、【】《》「」『』“”‘’…—–·×÷≤≥≠→─\u3000]/g;

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function hashText(text) {
  let h = 2166136261;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ── 1. 清洗输入：全角符号、智能引号、Markdown 围栏、行号等 ──────────────

function sanitizeInput(raw) {
  let s = String(raw ?? '');
  s = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
  // 去掉 ``` 围栏行
  s = s.split('\n').filter((line) => !/^\s*```/.test(line)).join('\n');
  // 全角 ASCII（！＂＃…～）→ 半角
  s = s.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  // 中文标点 → 英文标点
  s = s.replace(PUNCT_RE, (ch) => PUNCT_MAP[ch] ?? ch);
  s = s.replace(/[\u00A0\u2000-\u200A\u202F\u205F]/g, ' ');
  // 去掉聊天/行号前缀
  const lines = s.split('\n').map((line) => {
    let t = line.replace(/\s+$/g, '');
    t = t.replace(/^\s*(?:>>>|\.\.\.|›)\s?/, '');
    t = t.replace(/^\s*>\s?/, '');
    t = t.replace(/^\s*\d+\s*:\s?/, '');
    t = t.replace(/^\s*\d+[.、]\s+/, '');
    return t;
  });
  // 去掉单独成行的语言标记
  const cleaned = lines.filter((line) => !/^\s*(?:js|javascript|ts|typescript|jsx|tsx|vue|html)\s*$/i.test(line));
  return cleaned.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function looksLikeCodeLine(line) {
  return /(?:\bTHREE\s*\.|\bnew\s+[A-Za-z_$]|\b(?:const|let|var)\s+[A-Za-z_$]|\bfunction\b|=>|\b(?:demoGroup|scene|camera|renderer|controls)\s*\.|\b(?:for|while|if|else|return)\s*[({]|\bconsole\s*\.\s*\w+\s*\(|[A-Za-z_$][\w$]*\s*\([^)]*\)\s*;|[{};])/.test(line);
}

function looksLikeCode(text) {
  return /(?:\bTHREE\s*\.|\bnew\s+[A-Za-z_$]|\b(?:const|let|var)\s+[A-Za-z_$]|\bfunction\b\s*[A-Za-z_$]*\s*\(|=>|\b(?:demoGroup|scene|camera|renderer|controls)\s*\.|\b(?:for|while)\s*\(|\bconsole\s*\.\s*\w+\s*\(|[A-Za-z_$][\w$]*\s*\([^)]*\)\s*;)/.test(text);
}

// ── 2. 代码修复：补 THREE.、补 new、补括号引号、去掉半截尾巴 ─────────────

function normalizeSyntax(code) {
  let s = code;
  // 去掉 import 行、export 关键字（在 new Function 里不能出现）
  s = s.replace(/^\s*import\s+[^\n]*$/gm, '');
  s = s.replace(/\bexport\s+(?:default\s+)?/g, '');
  // 首字母大写的语言关键字（自动首字母大写/输入法导致）
  s = s.replace(/\b(New|Const|Let|Var|Function|For|While|Return|If|Else|Switch|Case|Break|Continue|Class|Extends|This|True|False|Null|Undefined)\b/g, (m) => m.toLowerCase());
  // three. / Three. → THREE.
  s = s.replace(/(?<![\w$.])(?:three|Three)\s*\./g, 'THREE.');
  // new mesh(...) / new THREE.mesh(...) → new THREE.Mesh(...)
  s = s.replace(/\bnew\s+(?:THREE\s*\.\s*)?([A-Za-z_$][\w$]*)\s*\(/g, (match, name) => {
    const canon = CLASS_CANON.get(name.toLowerCase());
    return canon && NEEDS_NEW.has(canon) ? `new THREE.${canon}(` : match;
  });
  // THREE.Mesh(...) 忘了写 new → new THREE.Mesh(...)
  s = s.replace(/(?<![\w$.])THREE\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g, (match, name, offset, whole) => {
    const canon = CLASS_CANON.get(name.toLowerCase());
    if (!canon || !NEEDS_NEW.has(canon)) return match;
    const before = whole.slice(Math.max(0, offset - 24), offset);
    if (/\bnew\s+$/.test(before)) return match;
    return `new THREE.${canon}(`;
  });
  // 裸类名：Mesh(...) / new BoxGeometry(...) → THREE.Mesh(...) / new THREE.BoxGeometry(...)
  s = s.replace(/(?<![\w$.])([A-Z][A-Za-z0-9]*)\s*(?=[.(])/g, (match, name) => {
    if (!PREFIXED_CLASSES.has(name)) return match;
    return `THREE.${name}`;
  });
  return s;
}

function stripDanglingTail(text) {
  return text.replace(/[\s.,=+\-*&|?:<>!]+$/g, '');
}

function balance(code, { closeBeforeTrailingSemicolon = false } = {}) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const closers = new Set([')', ']', '}']);
  const stack = [];
  let out = '';
  let i = 0;
  const n = code.length;
  let state = 'code';
  let inRegexClass = false;

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line';
        out += '//';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block';
        out += '/*';
        i += 2;
        continue;
      }
      if (ch === "'") { state = 'sq'; out += ch; i++; continue; }
      if (ch === '"') { state = 'dq'; out += ch; i++; continue; }
      if (ch === '`') { state = 'tpl'; out += ch; i++; continue; }
      if (ch === '/') {
        const prev = out.replace(/\s+$/, '').slice(-1);
        if (!prev || '=(,:?[!&|;{}'.includes(prev)) {
          state = 'regex';
          inRegexClass = false;
          out += ch;
          i++;
          continue;
        }
      }
      if (pairs[ch]) { stack.push(ch); out += ch; i++; continue; }
      if (closers.has(ch)) {
        const want = ch === ')' ? '(' : ch === ']' ? '[' : '{';
        const idx = stack.lastIndexOf(want);
        if (idx === -1) {
          // 多余的右括号：直接丢掉
          i++;
          continue;
        }
        while (stack.length - 1 > idx) {
          const open = stack.pop();
          out += pairs[open];
        }
        stack.pop();
        out += ch;
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (state === 'sq' || state === 'dq') {
      const q = state === 'sq' ? "'" : '"';
      if (ch === '\\') { out += ch + (next ?? ''); i += 2; continue; }
      if (ch === q) { state = 'code'; out += ch; i++; continue; }
      if (ch === '\n') {
        // 行尾未闭合的字符串：自动补引号
        out += q + '\n';
        state = 'code';
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (state === 'tpl') {
      if (ch === '\\') { out += ch + (next ?? ''); i += 2; continue; }
      if (ch === '`') { state = 'code'; out += ch; i++; continue; }
      out += ch;
      i++;
      continue;
    }

    if (state === 'regex') {
      if (ch === '\\') { out += ch + (next ?? ''); i += 2; continue; }
      if (ch === '[') inRegexClass = true;
      else if (ch === ']') inRegexClass = false;
      else if (ch === '/' && !inRegexClass) state = 'code';
      else if (ch === '\n') state = 'code';
      out += ch;
      i++;
      continue;
    }

    if (state === 'line') {
      if (ch === '\n') state = 'code';
      out += ch;
      i++;
      continue;
    }

    if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out += '*/';
        i += 2;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
  }

  let suffix = '';
  if (state === 'sq') suffix = "'";
  else if (state === 'dq') suffix = '"';
  else if (state === 'tpl') suffix = '`';
  else if (state === 'block') suffix = '*/';
  else if (state === 'regex') suffix = '/';

  if (stack.length) {
    let closing = '';
    while (stack.length) closing += pairs[stack.pop()];
    const tailMatch = out.match(/(\s*);\s*$/);
    if (closeBeforeTrailingSemicolon && tailMatch) {
      out = out.slice(0, tailMatch.index) + suffix + closing + ';';
      suffix = '';
    } else {
      out += suffix + closing;
      suffix = '';
    }
  }
  return out + suffix;
}

function isParseable(code) {
  try {
    // eslint-disable-next-line no-new-func
    new Function('THREE', 'scene', 'demoGroup', 'camera', 'renderer', 'controls', 'console', code);
    return true;
  } catch {
    return false;
  }
}

function hasInfiniteLoop(code) {
  return /while\s*\(\s*(?:true|1)\s*\)|for\s*\(\s*;\s*;\s*\)|do\s*\{[\s\S]*\}\s*while\s*\(\s*(?:true|1)\s*\)/.test(code);
}

function collectModelNames(code) {
  const names = [];
  const re = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:new\s+)?(?:THREE\s*\.\s*)?(Mesh|Group|InstancedMesh|Line|LineSegments|LineLoop|Points|Sprite|Object3D)\b/g;
  let m;
  while ((m = re.exec(code))) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

// 把「创建了 Mesh 但忘记 add 到场景」的变量自动加入 demoGroup（已有 parent 的不动）
function attachUnparented(code) {
  // 已经在某处 .add(name) 过的变量不再追加辅助代码
  const names = collectModelNames(code).filter((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp(`\\.add\\s*\\(\\s*${escaped}\\b`).test(code);
  });
  if (!names.length) return code;
  const helper = [
    '',
    '// 自动把创建后忘记加入场景的模型放进 demoGroup',
    ...names.map((name) => `try { if (typeof ${name} !== 'undefined' && ${name} && ${name}.isObject3D && !${name}.parent) demoGroup.add(${name}); } catch (e) {}`),
  ].join('\n');
  return `${code}\n${helper}`;
}

// ── 3. 中文/自然语言描述 → 建模代码 ──────────────────────────────────────

const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function parseNumber(token) {
  if (/^\d+$/.test(token)) return parseInt(token, 10);
  let total = 0;
  let current = 0;
  for (const ch of token) {
    if (ch in CN_DIGITS) current = CN_DIGITS[ch];
    else if (ch === '十') { total += (current || 1) * 10; current = 0; }
    else if (ch === '百') { total += (current || 1) * 100; current = 0; }
    else return NaN;
  }
  return total + current;
}

function matchUnit(text, units) {
  const re = new RegExp('(\\d+|[零〇一二两三四五六七八九十百]+)\\s*(?:' + units + ')', 'i');
  const m = text.match(re);
  if (!m) return null;
  const value = parseNumber(m[1]);
  return Number.isFinite(value) ? value : null;
}

function extractColorStyle(text, seed, fallback = null) {
  const hex6 = text.match(/#[0-9a-fA-F]{6}\b/);
  if (hex6) return { rainbow: false, color: hex6[0] };
  const hex3 = text.match(/#[0-9a-fA-F]{3}\b/);
  if (hex3) return { rainbow: false, color: hex3[0] };
  for (const [re, color] of COLOR_WORDS) {
    if (re.test(text)) return { rainbow: false, color };
  }
  if (/彩虹|彩色|五颜六色|多彩|colorful|rainbow/i.test(text)) return { rainbow: true, color: null };
  return { rainbow: false, color: fallback ?? PALETTE[seed % PALETTE.length] };
}

function detectShape(text) {
  if (/球|sphere|ball/i.test(text)) return 'sphere';
  if (/圆环|甜甜圈|环|torus|donut|ring/i.test(text)) return 'torus';
  if (/圆锥|锥|cone/i.test(text)) return 'cone';
  if (/圆柱|柱|cylinder/i.test(text)) return 'cylinder';
  if (/方块|立方体|正方体|盒子|cube|box|block/i.test(text)) return 'cube';
  return null;
}

function commentLine(raw) {
  const one = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return one ? `// 由输入自动生成：${one}` : '// 自动生成的默认模型';
}

function buildingTemplate({ floors, count, colorStyle, raw }) {
  const colorsLine = colorStyle.rainbow
    ? "const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];"
    : `const colors = ['${colorStyle.color}'];`;
  return `${commentLine(raw)}
const floorCount = ${floors};
const buildCount = ${count};
const width = 16, depth = 10, floorHeight = 3;
${colorsLine}
const totalHeight = floorCount * floorHeight;
for (let b = 0; b < buildCount; b++) {
  const mainColor = colors[b % colors.length];
  const g = new THREE.Group();
  g.position.x = (b - (buildCount - 1) / 2) * (width + 6);
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(width, totalHeight, depth),
    new THREE.MeshStandardMaterial({ color: mainColor, roughness: 0.65, metalness: 0.15 })
  );
  body.position.y = totalHeight / 2;
  g.add(body);
  for (let f = 1; f <= floorCount; f++) {
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.6, 0.18, depth + 0.6),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.8 })
    );
    slab.position.y = f * floorHeight;
    g.add(slab);
  }
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(width + 1.2, 0.5, depth + 1.2),
    new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 })
  );
  roof.position.y = totalHeight + 0.35;
  g.add(roof);
  demoGroup.add(g);
}
// 自动调整镜头和雾效，让任意高度的楼都在画面内
const span = Math.max(totalHeight * 1.35, buildCount * (width + 6), 34);
controls.target.set(0, totalHeight / 2, 0);
camera.position.set(span * 0.55, totalHeight / 2 + span * 0.45, span * 0.85);
scene.fog.near = span * 1.6 + 20;
scene.fog.far = span * 3.2 + 80;`;
}

function roomsTemplate({ count, colorStyle, raw }) {
  const colorsLine = colorStyle.rainbow
    ? "const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];"
    : colorStyle.color
      ? `const colors = ['${colorStyle.color}', '#cbd5e1'];`
      : "const colors = ['#38bdf8', '#818cf8'];";
  return `${commentLine(raw)}
const rooms = ${count};
const roomW = 4, roomD = 5;
const cols = Math.min(rooms, 4);
${colorsLine}
for (let i = 0; i < rooms; i++) {
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(roomW - 0.25, 0.24, roomD - 0.25),
    new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.55, metalness: 0.1 })
  );
  const row = Math.floor(i / cols);
  room.position.set(
    (i % cols - (cols - 1) / 2) * roomW,
    0.12,
    (row - (Math.ceil(rooms / cols) - 1) / 2) * roomD
  );
  demoGroup.add(room);
}
const rows = Math.ceil(rooms / cols);
const span = Math.max(cols * roomW, rows * roomD, 10);
controls.target.set(0, 0, 0);
camera.position.set(span * 1.05 + 8, span * 0.9 + 10, span * 1.35 + 10);
scene.fog.near = span * 3 + 40;
scene.fog.far = span * 6 + 100;`;
}

const SHAPE_INFO = {
  sphere: { geo: 'new THREE.SphereGeometry(1.1, 32, 20)', y: 1.1, rot: '' },
  cube: { geo: 'new THREE.BoxGeometry(2, 2, 2)', y: 1, rot: '' },
  cylinder: { geo: 'new THREE.CylinderGeometry(0.9, 0.9, 2.4, 32)', y: 1.2, rot: '' },
  cone: { geo: 'new THREE.ConeGeometry(1.1, 2.4, 32)', y: 1.2, rot: '' },
  torus: { geo: 'new THREE.TorusGeometry(1, 0.38, 20, 48)', y: 0.45, rot: '\n  mesh.rotation.x = Math.PI / 2;' },
};

function shapesTemplate({ shape, count, colorStyle, raw }) {
  const info = SHAPE_INFO[shape] || SHAPE_INFO.cube;
  const colorsLine = colorStyle.rainbow
    ? "const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];"
    : `const colors = ['${colorStyle.color}'];`;
  return `${commentLine(raw)}
const shapeCount = ${count};
const cols = Math.min(shapeCount, 5);
${colorsLine}
for (let i = 0; i < shapeCount; i++) {
  const mesh = new THREE.Mesh(
    ${info.geo},
    new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.35, metalness: 0.25 })
  );
  mesh.position.set(
    (i % cols - (cols - 1) / 2) * 3.4,
    ${info.y},
    (Math.floor(i / cols) - (Math.ceil(shapeCount / cols) - 1) / 2) * 3.4
  );${info.rot}
  demoGroup.add(mesh);
}
const rows = Math.ceil(shapeCount / cols);
const span = Math.max((cols - 1) * 3.4, (rows - 1) * 3.4, 4);
controls.target.set(0, 1, 0);
camera.position.set(span * 0.8 + 6, span * 0.7 + 6, span * 1.0 + 6);
scene.fog.near = span * 3 + 40;
scene.fog.far = span * 6 + 100;`;
}

function treesTemplate({ count, colorStyle, raw }) {
  const leafLine = colorStyle.rainbow
    ? "const leafColors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];"
    : `const leafColors = ['${colorStyle.color || '#22c55e'}'];`;
  return `${commentLine(raw)}
const treeCount = ${count};
const cols = Math.min(treeCount, 4);
const rows = Math.ceil(treeCount / cols);
${leafLine}
const trunkMat = new THREE.MeshStandardMaterial({ color: '#8b5a2b', roughness: 0.9 });
for (let i = 0; i < treeCount; i++) {
  const tree = new THREE.Group();
  tree.position.set(
    (i % cols - (cols - 1) / 2) * 6,
    0,
    (Math.floor(i / cols) - (rows - 1) / 2) * 6
  );
  const crownMat = new THREE.MeshStandardMaterial({ color: leafColors[i % leafColors.length], roughness: 0.8 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.5, 3.2, 12), trunkMat);
  trunk.position.y = 1.6;
  tree.add(trunk);
  const crown1 = new THREE.Mesh(new THREE.ConeGeometry(2.1, 3.2, 16), crownMat);
  crown1.position.y = 4.3;
  tree.add(crown1);
  const crown2 = new THREE.Mesh(new THREE.ConeGeometry(1.55, 2.6, 16), crownMat);
  crown2.position.y = 6.0;
  tree.add(crown2);
  demoGroup.add(tree);
}
const span = Math.max(cols, rows) * 6;
controls.target.set(0, 3, 0);
camera.position.set(span * 1.05 + 8, Math.max(18, span * 0.75 + 8), span * 1.3 + 10);
scene.fog.near = span * 3 + 40;
scene.fog.far = span * 6 + 100;`;
}

function intentCode(raw) {
  const text = String(raw ?? '');
  const seed = hashText(text);

  const floors = matchUnit(text, '层(?:楼)?|楼(?:层)?|floors?|stories|storeys?');
  const countNum = matchUnit(text, '个|间|座|栋|幢|只|颗|块|棵|rooms?|boxes?|cubes?|spheres?|balls?|cones?|cylinders?|trees?|items?');
  const hasBuilding = /楼|建筑|房子|大楼|高楼|大厦|building|tower|house|skyscraper/i.test(text);
  const hasRoom = /房间|户型|room/i.test(text);
  const hasTree = /树|tree/i.test(text);
  const shape = detectShape(text);

  if (hasBuilding) {
    const f = clamp(floors ?? (3 + (seed % 6)), 1, 30);
    const c = clamp(countNum ?? 1, 1, 8);
    const colorStyle = extractColorStyle(text, seed);
    return buildingTemplate({ floors: f, count: c, colorStyle, raw });
  }
  if (hasRoom) {
    const c = clamp(countNum ?? 8, 1, 24);
    const colorStyle = extractColorStyle(text, seed, null);
    return roomsTemplate({ count: c, colorStyle, raw });
  }
  if (hasTree) {
    const c = clamp(countNum ?? 5, 1, 12);
    const colorStyle = extractColorStyle(text, seed, '#22c55e');
    return treesTemplate({ count: c, colorStyle, raw });
  }
  if (shape) {
    const c = clamp(countNum ?? 5, 1, 24);
    const colorStyle = extractColorStyle(text, seed);
    return shapesTemplate({ shape, count: c, colorStyle, raw });
  }
  if (countNum != null) {
    const types = ['sphere', 'cube', 'cylinder', 'cone', 'torus'];
    const picked = types[seed % types.length];
    const c = clamp(countNum, 1, 24);
    const colorStyle = extractColorStyle(text, seed);
    return shapesTemplate({ shape: picked, count: c, colorStyle, raw });
  }
  // 完全没识别出意图：按输入内容生成一栋稳定的随机小楼
  const f = 3 + (seed % 6);
  const colorStyle = extractColorStyle(text, seed);
  return buildingTemplate({ floors: f, count: 1, colorStyle, raw });
}

// ── 4. 对外接口：给任意输入，给出若干可直接运行的候选代码 ─────────────────

export function buildCodeCandidates(rawInput) {
  const raw = String(rawInput ?? '');
  const sanitized = sanitizeInput(raw);
  const candidates = [];

  if (sanitized && looksLikeCode(sanitized)) {
    const normalized = normalizeSyntax(sanitized);
    const forms = [];
    const seen = new Set();
    const addForm = (text, kind) => {
      const t = String(text ?? '').trim();
      if (!t || seen.has(t)) return;
      seen.add(t);
      forms.push({ text: t, kind });
    };

    addForm(normalized, 'original');
    addForm(balance(normalized), 'balanced');
    addForm(balance(normalized, { closeBeforeTrailingSemicolon: true }), 'balanced');
    addForm(balance(stripDanglingTail(normalized)), 'balanced');
    addForm(balance(stripDanglingTail(normalized), { closeBeforeTrailingSemicolon: true }), 'balanced');

    // 半截代码：从末尾逐行去掉，直到能解析
    const lines = normalized.split('\n');
    const maxTrim = Math.min(lines.length - 1, 80);
    for (let cut = 1; cut <= maxTrim; cut++) {
      const prefix = lines.slice(0, lines.length - cut).join('\n').trimEnd();
      if (!prefix) break;
      addForm(balance(prefix), 'balanced');
      addForm(balance(prefix, { closeBeforeTrailingSemicolon: true }), 'balanced');
      addForm(balance(stripDanglingTail(prefix)), 'balanced');
    }

    // 代码里混入说明文字：只保留像代码的行
    if (lines.length > 1) {
      const codeLines = lines.filter(looksLikeCodeLine);
      if (codeLines.length && codeLines.length < lines.length) {
        const extracted = codeLines.join('\n');
        addForm(extracted, 'balanced');
        addForm(balance(extracted), 'balanced');
        addForm(balance(extracted, { closeBeforeTrailingSemicolon: true }), 'balanced');
      }
    }

    let accepted = 0;
    for (const form of forms) {
      if (hasInfiniteLoop(form.text)) continue;
      if (!isParseable(form.text)) continue;
      const withHelper = attachUnparented(form.text);
      const unchanged = form.kind === 'original' && withHelper === form.text && form.text === raw.trim();
      candidates.push({
        code: withHelper,
        mode: unchanged ? 'valid' : 'repaired',
        note: unchanged ? '代码可直接运行' : '已自动修正为可运行代码',
      });
      accepted++;
      if (accepted >= 4) break;
    }
  }

  // 最终兜底：按文字描述/默认主题生成，保证一定可运行、一定有模型
  candidates.push({
    code: intentCode(raw),
    mode: 'generated',
    note: '已把输入自动转成建模代码',
  });
  return candidates;
}

// 供测试使用
export const __test__ = {
  sanitizeInput,
  normalizeSyntax,
  balance,
  stripDanglingTail,
  intentCode,
  attachUnparented,
  looksLikeCode,
  isParseable,
};
