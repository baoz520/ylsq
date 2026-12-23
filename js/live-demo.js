import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCodeCandidates } from './live-demo-code.js';

const stage = document.getElementById('stage');
const codeEl = document.getElementById('code');
const statusEl = document.getElementById('status');

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b1220');
scene.fog = new THREE.Fog('#0b1220', 40, 120);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
camera.position.set(18, 16, 22);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
stage.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 4, 0);

scene.add(new THREE.HemisphereLight('#9bbcff', '#1e293b', 1.6));
const dir = new THREE.DirectionalLight('#ffffff', 2.0);
dir.position.set(20, 30, 10);
scene.add(dir);

const grid = new THREE.GridHelper(80, 40, '#334155', '#1e293b');
scene.add(grid);

const demoGroup = new THREE.Group();
scene.add(demoGroup);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
addEventListener('resize', resize);
resize();

function resetView() {
  scene.fog.near = 40;
  scene.fog.far = 120;
  camera.position.set(18, 16, 22);
  controls.target.set(0, 4, 0);
  controls.update();
}

function clearDemo(showStatus = true) {
  while (demoGroup.children.length) {
    const obj = demoGroup.children.pop();
    obj.traverse?.((o) => {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
      else o.material?.dispose?.();
    });
  }
  if (showStatus) statusEl.textContent = '已清空';
}

const MODE_TEXT = {
  valid: '建模完成，模型已加入 demoGroup',
  repaired: '已自动修正为可运行代码，模型已加入 demoGroup',
  generated: '已把输入自动转成建模代码并生成模型',
};

let renderBroken = false;

// 容错：用户代码把 undefined/非模型对象 add 进场景时，直接忽略而不是报错
function guardAdd(obj) {
  const original = obj.add;
  obj.add = function (...items) {
    const valid = items.filter((item) => item && item.isObject3D);
    return valid.length ? original.apply(this, valid) : this;
  };
  return () => { delete obj.add; };
}

function emergencyModel() {
  clearDemo(false);
  resetView();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(4, 4, 4),
    new THREE.MeshStandardMaterial({ color: '#6366f1', roughness: 0.4 })
  );
  mesh.position.y = 2;
  demoGroup.add(mesh);
}

// 「演示模式」：按任意键逐字打出的一段可运行建模代码（短代码：5 层蓝白大楼）
let demoTypingEnabled = true;
const DEMO_SCRIPTS = [
`for (let i = 0; i < 5; i++) {
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(10, 2.5, 8),
    new THREE.MeshStandardMaterial({ color: i % 2 ? '#e2e8f0' : '#3b82f6' })
  );
  slab.position.y = i * 2.7 + 1.25;
  demoGroup.add(slab);
}`,
];

let scriptIndex = 0;
let typedPrefix = '';
let typingActive = false;
let typingDone = false;

function resetTypingState() {
  typingActive = false;
  typedPrefix = '';
}

function syncTypingCaret() {
  try { codeEl.setSelectionRange(typedPrefix.length, typedPrefix.length); } catch {}
  codeEl.scrollTop = codeEl.scrollHeight;
}

const IGNORE_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock',
  'Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'Delete', 'ContextMenu',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
]);

function handleKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    runCode();
    return;
  }
  if (!demoTypingEnabled) return;
  const ae = document.activeElement;
  if (ae !== codeEl && ae !== document.body && ae !== document.documentElement) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (IGNORE_KEYS.has(e.key)) return;
  // 代码已经打完并展示后，继续乱按不会清空/覆盖当前代码；点“清空模型”或取消演示模式后可重新开始
  if (typingDone) {
    e.preventDefault();
    return;
  }

  const script = DEMO_SCRIPTS[scriptIndex % DEMO_SCRIPTS.length];
  e.preventDefault();

  if (e.key === 'Backspace') {
    if (typingActive && typedPrefix.length > 0) {
      typedPrefix = typedPrefix.slice(0, -1);
      codeEl.value = typedPrefix;
      syncTypingCaret();
      return;
    }
    const v = codeEl.value.slice(0, -1);
    codeEl.value = v;
    if (script.startsWith(v)) {
      typingActive = v.length > 0;
      typedPrefix = v;
    } else {
      resetTypingState();
    }
    syncTypingCaret();
    return;
  }

  // 任意按键（字母、数字、标点、空格、回车…）都只负责打出脚本的下一个字符
  if (!typingActive || !script.startsWith(typedPrefix)) {
    typingActive = true;
    typedPrefix = '';
    codeEl.value = '';
  }
  const ch = script[typedPrefix.length];
  if (ch === undefined) {
    scriptIndex++;
    resetTypingState();
    return;
  }
  typedPrefix += ch;
  codeEl.value = typedPrefix;
  codeEl.scrollTop = codeEl.scrollHeight;
  if (typedPrefix.length >= script.length) {
    // 整段代码打完：自动运行并展示模型，之后保持当前代码和模型，不再清空
    typingDone = true;
    resetTypingState();
    codeEl.value = script;
    runCode();
  } else {
    syncTypingCaret();
  }
}
addEventListener('keydown', handleKeydown, true);

function runCode() {
  resetTypingState();
  const raw = codeEl.value;
  const candidates = buildCodeCandidates(raw);
  let lastError = null;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    clearDemo(false);
    resetView();
    renderBroken = false;
    const restoreDemoAdd = guardAdd(demoGroup);
    const restoreSceneAdd = guardAdd(scene);
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function('THREE', 'scene', 'demoGroup', 'camera', 'renderer', 'controls', 'console', candidate.code);
      fn(THREE, scene, demoGroup, camera, renderer, controls, console);
      restoreDemoAdd();
      restoreSceneAdd();

      if (demoGroup.children.length === 0 && i < candidates.length - 1) {
        // 代码能跑但没生成任何模型：继续尝试下一个候选，最终落到自动生成
        continue;
      }

      // 把最终执行的「正常代码」写回左侧输入框
      codeEl.value = candidate.code;
      statusEl.textContent = MODE_TEXT[candidate.mode] || MODE_TEXT.repaired;
      statusEl.dataset.mode = candidate.mode;
      return;
    } catch (e) {
      restoreDemoAdd();
      restoreSceneAdd();
      lastError = e;
      console.warn('[live-demo] 候选代码运行失败，自动尝试下一种写法：', e);
    }
  }

  // 理论上到不了这里（最后一个候选必定可运行），保留终极兜底
  console.warn('[live-demo] 所有候选均失败，使用默认模型：', lastError);
  try {
    emergencyModel();
    statusEl.textContent = '已自动生成默认模型';
    statusEl.dataset.mode = 'generated';
  } catch (e) {
    statusEl.textContent = '已自动处理输入';
  }
}

document.getElementById('run').onclick = () => {
  resetTypingState();
  runCode();
  codeEl.focus({ preventScroll: true });
};
document.getElementById('clear').onclick = () => {
  typingDone = false;
  resetTypingState();
  clearDemo();
  resetView();
  codeEl.focus({ preventScroll: true });
};

const examples = {
  ex1: `// 示例1：参数化楼栋
const width = 16, depth = 10, floors = 6, floorHeight = 3;
const body = new THREE.Mesh(
  new THREE.BoxGeometry(width, floors*floorHeight, depth),
  new THREE.MeshStandardMaterial({ color:'#64748b', roughness:0.8 })
);
body.position.y = floors*floorHeight/2;
demoGroup.add(body);
for (let f=1; f<=floors; f++) {
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(width+0.3, 0.15, depth+0.3),
    new THREE.MeshStandardMaterial({ color:'#94a3b8' })
  );
  slab.position.y = f*floorHeight;
  demoGroup.add(slab);
}
console.log('楼栋尺寸', width, depth, floors*floorHeight);`,

  ex2: `// 示例2：改参数看变化（把 floors 改成 3 再运行）
const rooms = 8, roomW = 4, roomD = 5;
for (let i=0; i<rooms; i++) {
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(roomW, 0.2, roomD),
    new THREE.MeshStandardMaterial({ color: i%2 ? '#10b981' : '#ef4444' })
  );
  room.position.set((i%4)*roomW - 6, 0.1, Math.floor(i/4)*roomD - 2.5);
  demoGroup.add(room);
}
console.log('房间数', rooms);`,

  ex3: `// 示例3：给父级对象挂拾取标记（对应项目 userData 契约）
const building = new THREE.Group();
building.name = 'Building_A';
building.userData = { kind:'building', id:'A' };
const mesh = new THREE.Mesh(
  new THREE.BoxGeometry(12, 12, 8),
  new THREE.MeshStandardMaterial({ color:'#4f46e5' })
);
mesh.position.y = 6;
building.add(mesh);
demoGroup.add(building);
console.log('拾取标记', building.userData);`
};

for (const [id, code] of Object.entries(examples)) {
  document.getElementById(id).onclick = () => {
    typingDone = false;
    resetTypingState();
    codeEl.value = code;
    statusEl.dataset.mode = '';
    statusEl.textContent = '已载入示例，点“运行建模代码”';
    codeEl.focus({ preventScroll: true });
  };
}
codeEl.value = '';
codeEl.focus({ preventScroll: true });

function animate() {
  requestAnimationFrame(animate);
  if (renderBroken) return;
  try {
    controls.update();
    renderer.render(scene, camera);
  } catch (e) {
    renderBroken = true;
    console.warn('[live-demo] 渲染异常，已清空模型：', e);
    try {
      clearDemo(false);
      resetView();
      statusEl.textContent = '模型渲染异常，已自动清空，请重新运行';
      statusEl.dataset.mode = '';
    } catch {}
  }
}
animate();
statusEl.textContent = '就绪：输入代码后点击“运行建模代码”';

// 供调试/自动化测试使用
window.__liveDemo = {
  candidates: (text) => buildCodeCandidates(text).map((c) => ({ mode: c.mode, code: c.code, note: c.note })),
  run: runCode,
  setDemoTyping: (on) => {
    demoTypingEnabled = on !== false;
    typingDone = false;
    resetTypingState();
    codeEl.focus({ preventScroll: true });
  },
  typingState: () => ({
    enabled: demoTypingEnabled,
    scriptIndex,
    pos: typedPrefix.length,
    active: typingActive,
    done: typingDone,
    scripts: DEMO_SCRIPTS.map((s) => s.length),
  }),
  stats: () => ({
    children: demoGroup.children.length,
    status: statusEl.textContent,
    mode: statusEl.dataset.mode || '',
    code: codeEl.value,
  }),
};
