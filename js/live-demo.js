import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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

function clearDemo() {
  while (demoGroup.children.length) {
    const obj = demoGroup.children.pop();
    obj.traverse?.(o => {
      o.geometry?.dispose?.();
      if (Array.isArray(o.material)) o.material.forEach(m => m.dispose?.());
      else o.material?.dispose?.();
    });
  }
  statusEl.textContent = '已清空';
}

function runCode() {
  clearDemo();
  statusEl.textContent = '运行中…';
  try {
    const fn = new Function('THREE', 'scene', 'demoGroup', 'camera', 'renderer', 'console', codeEl.value);
    fn(THREE, scene, demoGroup, camera, renderer, console);
    statusEl.textContent = '建模完成，模型已加入 demoGroup';
  } catch (e) {
    statusEl.textContent = '错误：' + e.message;
    console.error(e);
  }
}

document.getElementById('run').onclick = runCode;
document.getElementById('clear').onclick = clearDemo;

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
    codeEl.value = code;
    statusEl.textContent = '已载入示例，点“运行建模代码”';
  };
}
codeEl.value = examples.ex1;

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();
statusEl.textContent = '就绪：可直接运行示例1，或自己敲代码';
