<script setup>
import { computed, ref, watch, nextTick, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { roomMap } from '../data/community'
import { api } from '../data/api'
import { useTwin } from '../composables/useTwin'
import { createPremiumBed } from '../scene/interior/PremiumBed.js'
import {
  createIndoorPlant, createReadingLamp, createWaterCup, createBooks,
  createCurtain, createWallArt,
} from '../scene/interior/RoomDecoration.js'
import { RoomWalkController } from '../scene/interior/RoomWalkController.js'

const { state, closeRoomView } = useTwin()
const host = ref(null)
const selectedSensor = ref('')
const viewMode = ref('overview')

let scene, camera, renderer, controls, frameId, raycaster, pointer, sensorMeshes = []
let clock = new THREE.Clock()
let walkController = null
let pollTimer = null
let disposed = false
const OVERVIEW_POS = new THREE.Vector3(-2.5, 2.35, 3.45)
const OVERVIEW_TARGET = new THREE.Vector3(0.9, 0.8, -0.6)
let cameraTween = null // { fromPos, toPos, fromTarget, toTarget, t, duration }

// 房间边界 + 家具硬碰撞（W=6 D=8，墙体内缩 0.32m）
function canWalkTo(next) {
  if (next.x < -2.68 || next.x > 2.68 || next.z < -3.68 || next.z > 3.68) return false
  const blocks = [
    [1.78, 2.92, -3.3, -1.1], [1.78, 2.92, 1.1, 3.3], // 两张护理床
    [-2.95, -1.6, -3.75, -3.05],                        // 衣柜
    [-2.1, -1.1, -0.45, 0.65],                          // 圆桌
  ]
  return !blocks.some(([x1, x2, z1, z2]) => next.x > x1 && next.x < x2 && next.z > z1 && next.z < z2)
}

const room = computed(() => roomMap.get(state.roomViewId))

const telemetry = computed(() => {
  const r = room.value
  if (!r) return {}
  const tel = r.telemetry || {}
  return {
    temp: tel.temp != null ? `${tel.temp}°C` : '--',
    humidity: tel.humidity != null ? `${tel.humidity}%` : '--',
    co2: tel.co2 != null ? `${tel.co2} ppm` : '--',
    power: tel.power != null ? `${tel.power} kW` : '--',
  }
})

const sensorDefs = [
  { id: 'temp', label: '温湿度计', color: '#22d3ee',  getValue: (t) => `${t.temp} / ${t.humidity}`, getDetail: (t) => `温度 ${t.temp} · 湿度 ${t.humidity}` },
  { id: 'co2', label: 'CO₂ 监测',   color: '#a78bfa', getValue: (t) => t.co2, getDetail: (t) => `CO₂ 浓度 ${t.co2}${parseFloat(t.co2) > 800 ? ' · 偏高' : ' · 正常'}` },
  { id: 'power', label: '能耗监测',  color: '#fbbf24', getValue: (t) => t.power, getDetail: (t) => `当前功率 ${t.power}` },
  { id: 'radar', label: '跌倒雷达',  color: '#f87171', getValue: () => '在线', getDetail: () => '毫米波雷达 · 实时监测 · 正常' },
  { id: 'door', label: '门磁',       color: '#4ade80', getValue: () => '关闭', getDetail: () => '门磁状态 · 正常' },
  { id: 'call', label: '紧急呼叫',   color: '#ef4444', getValue: () => '待命', getDetail: () => '床头呼叫器 · 就绪' },
  { id: 'ac', label: '智能空调',     color: '#38bdf8', getValue: (t) => t.temp, getDetail: (t) => `设定 ${t.temp} · 运行中` },
  { id: 'light', label: '智能灯控',  color: '#facc15', getValue: () => '开启', getDetail: () => '主灯 · 亮度 80%' },
]

function buildRoom() {
  scene = new THREE.Scene()
  scene.background = new THREE.Color('#0b1120')
  scene.fog = new THREE.Fog('#0b1120', 8, 22)

  // 灯光
  scene.add(new THREE.AmbientLight('#ffffff', 0.62))
  scene.add(new THREE.HemisphereLight('#ffffff', '#3a3020', 0.75))
  const sun = new THREE.DirectionalLight('#fff4e0', 1.9)
  sun.position.set(3.5, 6, 4)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, {
    left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 25,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.012
  scene.add(sun)
  const fill = new THREE.DirectionalLight('#dfe6f0', 0.55)
  fill.position.set(-4, 2.4, -3)
  scene.add(fill)
  // 吊灯点光源
  const ceilingLight = new THREE.PointLight('#ffe8cc', 1.5, 9)
  ceilingLight.position.set(0, 2.82, 0)
  scene.add(ceilingLight)

  const root = new THREE.Group()
  scene.add(root)

  const W = 6, D = 8, H = 3

  // ── 地板：木纹色 + 踢脚线 ──
  const floorGeo = new THREE.PlaneGeometry(W, D)
  const floorMesh = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ color: '#4a3b28', roughness: 0.5, metalness: 0.02 }))
  floorMesh.rotation.x = -Math.PI / 2
  floorMesh.receiveShadow = true
  root.add(floorMesh)

  // 木地板纹路
  for (let i = -D / 2 + 0.5; i < D / 2; i += 0.35) {
    const plank = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, 0.28), new THREE.MeshStandardMaterial({ color: i % 0.7 < 0.35 ? '#55452d' : '#463623', roughness: 0.46 }))
    plank.rotation.x = -Math.PI / 2
    plank.position.set((i * 3) % 0.12 - 0.06, 0.004, i)
    plank.receiveShadow = true
    root.add(plank)
  }

  // 踢脚线
  function baseboard(x, z, ry, len) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.04), new THREE.MeshStandardMaterial({ color: '#3d3028', roughness: 0.4 }))
    b.position.set(x, 0.05, z)
    b.rotation.y = ry
    root.add(b)
  }
  baseboard(0, -D / 2, 0, W)
  baseboard(0, D / 2, 0, W)
  baseboard(-W / 2, 0, Math.PI / 2, D)
  baseboard(W / 2, 0, Math.PI / 2, D)

  // ── 天花板 ──
  const ceilGeo = new THREE.PlaneGeometry(W, D)
  const ceilMesh = new THREE.Mesh(ceilGeo, new THREE.MeshStandardMaterial({ color: '#f7f3ec', roughness: 0.9, emissive: '#4a4238', emissiveIntensity: 0.55 }))
  ceilMesh.rotation.x = Math.PI / 2
  ceilMesh.position.y = H
  root.add(ceilMesh)

  // 天花板装饰线
  const crownGeo = new THREE.BoxGeometry(W - 0.3, 0.06, D - 0.3)
  const crownRing = new THREE.Mesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#e8e0d4', roughness: 0.5 }))
  crownRing.position.y = H - 0.04
  root.add(crownRing)

  // ── 墙面：暖米色 ──
  const wallColor = '#f2ede4'
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.82, metalness: 0.01, side: THREE.DoubleSide })
  function wall(w, px, pz, ry) {
    const geo = new THREE.PlaneGeometry(w, H)
    const m = new THREE.Mesh(geo, wallMat)
    m.position.set(px, H / 2, pz)
    m.rotation.y = ry
    m.receiveShadow = true
    root.add(m)
  }
  wall(W, 0, -D / 2, 0)
  wall(W, 0, D / 2, 0)
  wall(D, -W / 2, 0, Math.PI / 2)
  wall(D, W / 2, 0, Math.PI / 2)

  // ── 窗户（北墙） ──
  const winGroup = new THREE.Group()
  // 窗洞底色
  const winHole = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.5), new THREE.MeshStandardMaterial({ color: '#6688bb', roughness: 0.2, emissive: '#334466', emissiveIntensity: 0.4 }))
  winHole.position.set(0, 1.9, -D / 2 + 0.02)
  root.add(winHole)
  // 窗框
  function winBar(x, y, w, h) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w || 0.06, h || 0.06, 0.08), new THREE.MeshStandardMaterial({ color: '#d4ccc0', roughness: 0.35 }))
    bar.position.set(x, y, -D / 2 + 0.06)
    root.add(bar)
  }
  // 四边独立窗框，避免整块不透明盒子挡住窗洞
  winBar(-1.03, 1.9, 0.06, 1.62)  // 左框
  winBar(1.03, 1.9, 0.06, 1.62)   // 右框
  winBar(0, 2.68, 2.12, 0.06)     // 上框
  winBar(0, 1.12, 2.12, 0.06)     // 下框
  winBar(0, 1.9, 0.045, 1.5)      // 中竖分隔
  winBar(0, 2.28, 2.0, 0.035)     // 中横分隔
  // 窗外柔和天光
  winHole.material.color.set('#91b8ce')
  winHole.material.emissive.set('#648faa')
  winHole.material.emissiveIntensity = 0.55
  winHole.material.roughness = 0.18
  // 窗台
  const sill = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.06, 0.25), new THREE.MeshStandardMaterial({ color: '#d4ccc0', roughness: 0.3 }))
  sill.position.set(0, 1.08, -D / 2 + 0.15)
  root.add(sill)
  // 双层褶皱窗帘（V3.1）
  for (const x of [-0.76, 0.76]) {
    const curtain = createCurtain(1.02, 1.86)
    curtain.position.set(x, 0.85, -D / 2 + 0.26)
    curtain.rotation.x = -0.04
    root.add(curtain)
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.4, 8), new THREE.MeshStandardMaterial({ color: '#8a8070', roughness: 0.3 }))
  rod.rotation.z = Math.PI / 2
  rod.position.set(0, 2.85, -D / 2 + 0.28)
  root.add(rod)

  // ── 门（南墙） ──
  const doorGroup = new THREE.Group()
  // 门板
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.1, 0.06), new THREE.MeshStandardMaterial({ color: '#c4b8a8', roughness: 0.4 }))
  doorPanel.position.y = 1.05
  doorGroup.add(doorPanel)
  // 门板嵌板
  const doorInset = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.2), new THREE.MeshStandardMaterial({ color: '#b8a894', roughness: 0.45, side: THREE.DoubleSide }))
  doorInset.position.set(0, 1.12, 0.04)
  doorGroup.add(doorInset)
  // 门把手
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 12), new THREE.MeshStandardMaterial({ color: '#b8b0a0', roughness: 0.2, metalness: 0.9 }))
  handle.rotation.x = Math.PI / 2
  handle.position.set(0.25, 1.0, 0.06)
  doorGroup.add(handle)
  doorGroup.position.set(0, 0, D / 2 - 0.03)
  root.add(doorGroup)

  // 门套
  function doorCasing(x, y, w, h, d) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: '#e8e0d4', roughness: 0.35 }))
    c.position.set(x, y, D / 2 - 0.02)
    root.add(c)
  }
  doorCasing(0, 2.1, 1.06, 0.08, 0.14)
  doorCasing(-0.51, 1.05, 0.08, 2.1, 0.14)
  doorCasing(0.51, 1.05, 0.08, 2.1, 0.14)

  // ── 家具 ──
  function meshBox(w, h, d, px, py, pz, color, opts = {}) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...opts }))
    m.position.set(px, py, pz)
    m.castShadow = true
    m.receiveShadow = true
    return m
  }
  const railMat = new THREE.MeshStandardMaterial({ color: '#e8e0d4', roughness: 0.45, metalness: 0.05 })

  // 护理床（V3.1 多层被褥 + 床轮 + 护栏；床头朝北墙 z=-D/2）
  const bedA = createPremiumBed({ fabric: '#e9e7dc', blanket: '#9ebbb7' })
  bedA.position.set(W / 2 - 0.62, 0, -2.15)
  root.add(bedA)
  const bedB = createPremiumBed({ fabric: '#e2e8e4', blanket: '#b8c7c0' })
  bedB.position.set(W / 2 - 0.62, 0, 2.15)
  root.add(bedB)

  // 床头柜（V3.1：木质柜 + 抽屉拉手 + 独立阅读灯 + 水杯）
  function nightstand(x, z) {
    const g = new THREE.Group()
    g.add(meshBox(0.46, 0.56, 0.46, 0, 0.28, 0, '#bfa888'))
    g.add(meshBox(0.38, 0.02, 0.38, 0, 0.37, 0.02, '#aa9878'))
    g.add(meshBox(0.30, 0.16, 0.02, 0, 0.44, 0.24, '#c9b49a'))
    g.add(meshBox(0.14, 0.02, 0.02, 0, 0.44, 0.255, '#8d806f'))
    const lamp = createReadingLamp()
    lamp.position.set(-0.08, 0.57, -0.05)
    g.add(lamp)
    const lampLight = new THREE.PointLight('#ffdb9e', 0.42, 2.4)
    lampLight.position.set(-0.08, 0.94, -0.05)
    g.add(lampLight)
    const cup = createWaterCup()
    cup.position.set(0.13, 0.57, 0.1)
    g.add(cup)
    g.position.set(x, 0, z)
    root.add(g)
  }
  nightstand(1.15, -2.15)
  nightstand(1.15, 2.15)

  // ── 室内软装：绿植 / 书本 / 挂画 ──
  const plant = createIndoorPlant()
  plant.position.set(-2.45, 0, 2.75)
  root.add(plant)
  const books = createBooks()
  books.position.set(-1.6, 0.78, 0.1)
  root.add(books)
  const art = createWallArt()
  art.position.set(-W / 2 + 0.06, 1.78, 1.05)
  art.rotation.y = Math.PI / 2
  root.add(art)

  // 圆桌（房间中央偏西）
  const tableGrp = new THREE.Group()
  tableGrp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.04, 24), new THREE.MeshStandardMaterial({ color: '#ede4d6', roughness: 0.38 })))
  tableGrp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.76, 12), new THREE.MeshStandardMaterial({ color: '#b89870', roughness: 0.32 })))
  tableGrp.children[1].position.y = -0.38
  tableGrp.position.set(-1.6, 0.76, 0.1)
  root.add(tableGrp)

  function chair(x, z, ry) {
    const g = new THREE.Group()
    g.add(meshBox(0.42, 0.06, 0.42, 0, 0.46, 0, '#b89870'))
    g.add(meshBox(0.38, 0.54, 0.05, 0, 0.72, 0.2, '#b89870'))
    ;[[-0.17,-0.17],[0.17,-0.17],[-0.17,0.17],[0.17,0.17]].forEach(([lx,lz]) => {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.018, 0.44, 12),
        new THREE.MeshStandardMaterial({ color: '#9a8068', roughness: 0.48 }),
      )
      leg.position.set(lx, 0.22, lz)
      leg.castShadow = true
      g.add(leg)
    })
    g.position.set(x, 0, z)
    g.rotation.y = ry
    root.add(g)
  }
  chair(-1.15, -0.25, -0.8)
  chair(-2.05, 0.45, 0.7)

  // 衣柜（西南角）
  const wardrobe = new THREE.Group()
  wardrobe.add(meshBox(1.25, 2.15, 0.58, 0, 1.08, 0, '#cfc0ae'))
  wardrobe.add(meshBox(0.56, 1.25, 0.02, -0.33, 1.1, 0.32, '#bfb098'))
  wardrobe.add(meshBox(0.56, 1.25, 0.02, 0.33, 1.1, 0.32, '#bfb098'))
  const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 8), new THREE.MeshStandardMaterial({ color: '#b0a898', roughness: 0.2, metalness: 0.9 }))
  wh.rotation.x = Math.PI / 2; wh.position.set(-0.33, 0.92, 0.32); wardrobe.add(wh)
  const wh2 = wh.clone(); wh2.position.set(0.33, 0.92, 0.32); wardrobe.add(wh2)
  wardrobe.position.set(-W / 2 + 0.7, 0, -D / 2 + 0.6)
  root.add(wardrobe)

  // ── 天花板吸顶灯 ──
  const ceilLamp = new THREE.Group()
  ceilLamp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.06, 24), new THREE.MeshStandardMaterial({ color: '#e8e0d4', roughness: 0.3, emissive: '#ffe8cc', emissiveIntensity: 0.6 })))
  ceilLamp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 12), new THREE.MeshStandardMaterial({ color: '#b8b0a8', roughness: 0.3, metalness: 0.5 })))
  ceilLamp.children[1].position.y = 0.1
  ceilLamp.position.set(0, H - 0.03, 0)
  root.add(ceilLamp)

  // ── 传感器（各自独立造型） ──
  sensorMeshes = []
  function addSensor(id, objRoot, hitR = 0.28) {
    objRoot.userData = { sensorId: id }
    objRoot.add(new THREE.Mesh(
      new THREE.SphereGeometry(hitR, 16, 16),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    ))
    root.add(objRoot)
    sensorMeshes.push(objRoot)
  }

  // 1. 温湿度计 — 北墙窗边矩形面板带 LCD 屏
  {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.04), new THREE.MeshStandardMaterial({ color: '#f0ebe0', roughness: 0.5 })))
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.2), new THREE.MeshStandardMaterial({ color: '#1a2a1a', roughness: 0.2, emissive: '#112211', emissiveIntensity: 0.5 }))
    screen.position.z = 0.022
    g.add(screen)
    g.position.set(-1.4, 1.85, -D / 2 + 0.03)
    g.rotation.x = -0.03
    addSensor('temp', g)
  }

  // 2. CO₂ — 天花板圆形通风口格栅（平贴天花板）
  {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.04, 20), new THREE.MeshStandardMaterial({ color: '#e0d8cc', roughness: 0.5 })))
    for (let i = -0.1; i <= 0.1; i += 0.04) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.008, 0.008), new THREE.MeshStandardMaterial({ color: '#b0a898', roughness: 0.4 }))
      slat.position.set(i, 0.02, 0)
      g.add(slat)
    }
    g.position.set(0.5, H - 0.02, -1.8)
    addSensor('co2', g, 0.35)
  }

  // 3. 能耗监测 — 南墙门旁电表盒（朝北，面向房间内）
  {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.06), new THREE.MeshStandardMaterial({ color: '#f5f0e8', roughness: 0.5 })))
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.16), new THREE.MeshStandardMaterial({ color: '#1a2222', roughness: 0.2, emissive: '#0a1a1a', emissiveIntensity: 0.4 }))
    m.position.z = 0.032
    g.add(m)
    g.position.set(-1.2, 1.5, D / 2 - 0.03)
    g.rotation.y = Math.PI  // 朝北
    addSensor('power', g)
  }

  // 4. 跌倒雷达 — 天花板角半球形（朝下）
  {
    const g = new THREE.Group()
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f87171', roughness: 0.2, emissive: '#991111', emissiveIntensity: 0.5, metalness: 0.3 }))
    dome.rotation.x = Math.PI  // 装天花板需朝下，避免半球藏进天花板
    g.add(dome)
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.03, 16), new THREE.MeshStandardMaterial({ color: '#c0b8b0', roughness: 0.3 }))
    base.position.y = 0.015
    g.add(base)
    g.position.set(W / 2 - 0.35, H - 0.02, -D / 2 + 0.35)
    addSensor('radar', g, 0.32)
  }

  // 5. 门磁 — 门框顶部长方形感应器
  {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.02), new THREE.MeshStandardMaterial({ color: '#f0ebe0', roughness: 0.4 })))
    const magnet = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.02), new THREE.MeshStandardMaterial({ color: '#d4c8b4', roughness: 0.4 }))
    magnet.position.x = 0.055
    g.add(magnet)
    g.position.set(0.22, 2.14, D / 2 - 0.04)
    addSensor('door', g, 0.24)
  }

  // 6. 紧急呼叫 — 东墙床头圆形红按钮（朝西，面向房间内）
  {
    const g = new THREE.Group()
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.02, 20), new THREE.MeshStandardMaterial({ color: '#f0ebe0', roughness: 0.4 }))
    disc.rotation.z = Math.PI / 2  // 扁面平贴墙
    g.add(disc)
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.025, 16), new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.2, emissive: '#660000', emissiveIntensity: 0.4, metalness: 0.1 }))
    btn.rotation.z = Math.PI / 2
    btn.position.x = -0.012
    g.add(btn)
    g.position.set(W / 2 - 0.02, 0.95, -1.6)
    g.rotation.y = -Math.PI / 2  // 朝西
    addSensor('call', g)
  }

  // 7. 智能空调 — 西墙高处挂机（朝东，面向房间内）
  {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.26, 0.15), new THREE.MeshStandardMaterial({ color: '#f5f0e8', roughness: 0.45 })))
    const vent = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.16), new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.4 }))
    vent.position.y = -0.02; vent.position.z = 0.077
    g.add(vent)
    for (let i = -0.28; i <= 0.28; i += 0.09) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.005, 0.14), new THREE.MeshStandardMaterial({ color: '#d4ccc0', roughness: 0.3 }))
      fin.position.set(i, -0.02, 0.14)
      fin.rotation.x = -0.45
      g.add(fin)
    }
    g.position.set(-W / 2 + 0.08, 2.55, 0.5)
    g.rotation.y = -Math.PI / 2  // 朝东
    addSensor('ac', g, 0.42)
  }

  // 8. 智能灯控 — 南墙门边开关面板（朝北，面向房间内）
  {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.015), new THREE.MeshStandardMaterial({ color: '#f0ebe0', roughness: 0.5 })))
    const btn1 = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.04, 0.006), new THREE.MeshStandardMaterial({ color: '#c8c0b4', roughness: 0.3 }))
    btn1.position.set(0, 0.02, 0.01)
    g.add(btn1)
    const btn2 = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.04, 0.006), new THREE.MeshStandardMaterial({ color: '#c8c0b4', roughness: 0.3 }))
    btn2.position.set(0, -0.03, 0.01)
    g.add(btn2)
    g.position.set(-0.8, 1.3, D / 2 - 0.01)
    g.rotation.y = Math.PI  // 朝北
    addSensor('light', g, 0.2)
  }

  return root
}

function init3D() {
  if (!host.value || renderer) return
  const w = host.value.clientWidth
  const h = host.value.clientHeight || 400

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(w, h)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.outputColorSpace = THREE.SRGBColorSpace
  host.value.appendChild(renderer.domElement)

  camera = new THREE.PerspectiveCamera(68, w / Math.max(h, 1), 0.1, 50)
  camera.position.set(-2.5, 2.35, 3.45)
  camera.lookAt(0.9, 0.8, -0.7)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.copy(OVERVIEW_TARGET)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.minDistance = 0.8
  controls.maxDistance = 6.2
  controls.enablePan = false
  controls.maxPolarAngle = Math.PI * 0.86
  controls.update()

  walkController = new RoomWalkController(camera, renderer.domElement, canWalkTo)
  raycaster = new THREE.Raycaster()
  pointer = new THREE.Vector2()

  renderer.domElement.addEventListener('click', onSensorClick)
  renderer.domElement.addEventListener('pointermove', onSensorHover)
  window.addEventListener('resize', onResize)
  window.addEventListener('keydown', onViewKeyDown)

  buildRoom()

  animate()
}

function animate() {
  if (disposed) return
  frameId = requestAnimationFrame(animate)
  const dt = Math.min(0.05, clock.getDelta())
  if (cameraTween) {
    cameraTween.t = Math.min(1, cameraTween.t + dt / cameraTween.duration)
    const k = cameraTween.t * cameraTween.t * (3 - 2 * cameraTween.t)
    camera.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, k)
    controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, k)
    camera.lookAt(controls.target)
    if (cameraTween.t >= 1) cameraTween = null
  }
  if (walkController?.enabled) {
    walkController.update(dt)
  } else {
    controls.update()
    // 限制相机始终在房间内部，避免穿墙看到外表面
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -2.7, 2.7)
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -3.6, 3.6)
    camera.position.y = THREE.MathUtils.clamp(camera.position.y, 0.55, 2.75)
  }
  renderer.render(scene, camera)
}

function flyTo(position, target, duration = 0.85) {
  cameraTween = {
    fromPos: camera.position.clone(), toPos: position.clone(),
    fromTarget: controls.target.clone(), toTarget: target.clone(),
    t: 0, duration,
  }
}

function setViewMode(mode) {
  if (!camera || !renderer || disposed) return
  viewMode.value = mode
  if (mode === 'walk') {
    controls.enabled = false
    walkController.enter(new THREE.Vector3(-1.9, 1.55, 2.9), new THREE.Vector3(1.2, 0.9, -1.4))
    return
  }
  if (walkController?.enabled) walkController.exit()
  controls.enabled = true
  const views = {
    overview: [OVERVIEW_POS, OVERVIEW_TARGET],
    bed: [new THREE.Vector3(-0.2, 1.85, -1.4), new THREE.Vector3(2.1, 0.7, -2.0)],
    leisure: [new THREE.Vector3(0.6, 1.95, 2.6), new THREE.Vector3(-1.7, 0.75, 0.1)],
    device: [new THREE.Vector3(-1.2, 1.75, 1.5), new THREE.Vector3(-2.7, 2.4, -3.7)],
  }
  const v = views[mode] || views.overview
  flyTo(v[0], v[1])
}

function onViewKeyDown(event) {
  if (!walkController?.enabled) return
  if (event.code === 'Escape') {
    event.preventDefault()
    setViewMode('overview')
  }
}

function onSensorClick(event) {
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)
  const hits = raycaster.intersectObjects(sensorMeshes, true)
  if (hits.length) {
    let obj = hits[0].object
    while (obj && !obj.userData.sensorId) obj = obj.parent
    if (obj?.userData.sensorId) {
      const id = obj.userData.sensorId
      selectedSensor.value = selectedSensor.value === id ? '' : id
    }
  }
}

function onSensorHover(event) {
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)
  const hits = raycaster.intersectObjects(sensorMeshes, true)
  renderer.domElement.style.cursor = hits.length ? 'pointer' : 'grab'
}

function onResize() {
  if (!host.value || !renderer) return
  const w = host.value.clientWidth
  const h = host.value.clientHeight || 400
  renderer.setSize(w, h)
  camera.aspect = w / Math.max(h, 1)
  camera.updateProjectionMatrix()
}

function destroy3D() {
  disposed = true
  cancelAnimationFrame(frameId)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('keydown', onViewKeyDown)
  if (renderer) {
    renderer.domElement.removeEventListener('click', onSensorClick)
    renderer.domElement.removeEventListener('pointermove', onSensorHover)
    renderer.domElement.remove()
  }
  walkController?.dispose()
  walkController = null
  cameraTween = null
  controls?.dispose()
  // 释放室内自行创建的几何体与材质，避免反复进出房间累积显存
  if (scene) {
    const geometries = new Set()
    const materials = new Set()
    scene.traverse((node) => {
      if (node.geometry) geometries.add(node.geometry)
      if (node.material) {
        const list = Array.isArray(node.material) ? node.material : [node.material]
        list.forEach((m) => materials.add(m))
      }
    })
    geometries.forEach((g) => g.dispose())
    materials.forEach((m) => m.dispose())
  }
  renderer?.dispose()
  controls = null
  renderer = null
  camera = null
  scene = null
  sensorMeshes = []
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
}

async function boot() {
  await nextTick()
  if (!host.value) {
    // 元素还没渲染出来，下一帧再试
    requestAnimationFrame(() => { if (host.value && !renderer) { init3D() } })
    return
  }
  init3D()
}

watch(() => state.roomViewId, async (id) => {
  destroy3D()
  if (!id) return
  disposed = false
  selectedSensor.value = ''
  viewMode.value = 'overview'
  clock = new THREE.Clock()
  await boot()

  pollTimer = setInterval(async () => {
    try {
      const data = await api.getRoom(id)
      if (data?.telemetry && room.value) room.value.telemetry = { ...data.telemetry }
    } catch (_) { /* ignore */ }
  }, 2000)
}, { immediate: true })

onBeforeUnmount(() => { destroy3D() })
</script>

<template>
  <div v-if="room" class="room-view-mask" @click.self="closeRoomView">
    <div class="room-view-card fade-in-down">
      <div class="rv-head">
        <div class="rv-head-left">
          <small class="rv-building">{{ room.buildingName }} · {{ room.floor }}F</small>
          <h2>{{ room.number }}</h2>
          <p>{{ room.type }} · {{ room.area || '--' }}㎡ · {{ room.residents?.length || 0 }} 人入住</p>
        </div>
        <button class="rv-close" @click="closeRoomView">✕ 返回社区</button>
      </div>

      <div v-if="room.residents?.length" class="rv-residents">
        <div v-for="r in room.residents" :key="r.id" class="rv-resident-tag">
          <span class="rv-avatar">{{ r.name.slice(0, 1) }}</span>
          <span class="rv-name">{{ r.name }}</span>
          <span class="rv-care">{{ r.care }}</span>
        </div>
      </div>

      <div ref="host" class="rv-3d"></div>

      <div class="rv-viewbar">
        <button v-for="v in [
          { id: 'overview', label: '房间总览' },
          { id: 'walk', label: '进入房间' },
          { id: 'bed', label: '床位视角' },
          { id: 'leisure', label: '休闲区视角' },
          { id: 'device', label: '设备视角' },
        ]" :key="v.id" :class="{ active: viewMode === v.id }" @click="setViewMode(v.id)">{{ v.label }}</button>
        <span v-if="viewMode === 'walk'" class="rv-walk-hint">WASD 移动 · 拖动观察 · Esc 返回</span>
      </div>

      <transition name="sensor-pop">
        <div v-if="selectedSensor" class="rv-sensor-pop">
          <template v-for="s in sensorDefs.filter(x => x.id === selectedSensor)" :key="s.id">
            <div class="rv-pop-head">
              <strong><span class="rv-dot" :style="{background:s.color}"></span>{{ s.label }}</strong>
              <span class="rv-pop-value mono">{{ s.getValue(telemetry) }}</span>
            </div>
            <p class="rv-pop-detail">{{ s.getDetail(telemetry) }}</p>
          </template>
        </div>
      </transition>

      <div class="rv-devices">
        <span class="rv-device" v-for="d in room.devices" :key="d">{{ d }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.room-view-mask {
  position: fixed; inset: 0; z-index: 100;
  background: rgba(2, 6, 23, 0.75); backdrop-filter: blur(12px);
  display: grid; place-items: center; padding: 20px;
}
.room-view-card {
  width: min(800px, 100%); max-height: 94vh; overflow-y: auto;
  background: rgba(15, 23, 42, 0.96); border: 1px solid rgba(255,255,255,0.15);
  border-radius: 28px; padding: 28px 28px 22px; backdrop-filter: blur(24px);
  box-shadow: 0 25px 50px -12px rgba(0,0,0,0.6), 0 0 60px rgba(139,92,246,0.1);
  scrollbar-width: thin; scrollbar-color: rgba(139,92,246,0.25) transparent;
}
.rv-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 12px; }
.rv-close {
  flex: 0 0 auto; align-self: flex-start; margin-left: auto;
  padding: 8px 16px; border-radius: 12px; font-size: 12.5px; font-weight: 500;
  color: rgba(255,255,255,0.88); white-space: nowrap; cursor: pointer;
  background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.18);
  transition: all 0.25s ease;
}
.rv-close:hover { background: rgba(255,255,255,0.16); border-color: rgba(139,92,246,0.5); color: #fff; }
.rv-close:active { transform: scale(0.96); }
.rv-building { font-size: 11px; color: #94a3b8; letter-spacing: 0.04em; }
.rv-head h2 { margin: 2px 0; font-size: 24px; font-weight: 700; color: #fff; }
.rv-head p { margin: 0; font-size: 13px; color: #94a3b8; }
.rv-residents { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.rv-resident-tag { display: flex; align-items: center; gap: 8px; padding: 5px 12px 5px 6px; border-radius: 10px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); }
.rv-avatar { width: 26px; height: 26px; border-radius: 50%; background: linear-gradient(135deg, #8b5cf6, #d946ef); display: grid; place-items: center; font-size: 12px; color: #fff; font-weight: 600; }
.rv-name { font-size: 12.5px; color: #fff; }
.rv-care { font-size: 10px; padding: 1px 8px; border-radius: 8px; background: rgba(139,92,246,0.12); color: #a78bfa; border: 1px solid rgba(139,92,246,0.2); }

.rv-3d { width: 100%; height: 420px; border-radius: 18px; overflow: hidden; margin-bottom: 8px; background: #0b1120; cursor: grab; }
.rv-3d canvas { display: block; }
.rv-viewbar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.rv-viewbar button {
  padding: 5px 11px; border-radius: 9px; font-size: 11.5px; cursor: pointer;
  color: #cbd5e1; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12);
  transition: all 0.2s ease;
}
.rv-viewbar button:hover { color: #fff; border-color: rgba(94,211,239,0.55); }
.rv-viewbar button.active { color: #fff; background: rgba(34,211,238,0.18); border-color: rgba(94,211,239,0.7); }
.rv-walk-hint { margin-left: auto; font-size: 11px; color: #7dd3fc; }

.rv-sensor-pop { padding: 14px 16px; border-radius: 14px; background: rgba(139,92,246,0.1); border: 1px solid rgba(139,92,246,0.25); margin-bottom: 14px; }
.rv-pop-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.rv-pop-head strong { font-size: 14px; color: #fff; display: flex; align-items: center; gap: 8px; }
.rv-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; box-shadow: 0 0 8px currentColor; }
.rv-pop-value { font-size: 18px; font-weight: 700; color: #a78bfa; white-space: nowrap; }
.rv-pop-detail { margin: 4px 0 0; font-size: 12px; color: #94a3b8; }

.sensor-pop-enter-active, .sensor-pop-leave-active { transition: all 0.25s ease; }
.sensor-pop-enter-from, .sensor-pop-leave-to { opacity: 0; transform: translateY(-8px); }

.rv-devices { display: flex; flex-wrap: wrap; gap: 8px; }
.rv-device { font-size: 11px; padding: 4px 12px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1); color: #94a3b8; }

.mono { font-family: 'JetBrains Mono', Consolas, monospace; font-variant-numeric: tabular-nums; }
</style>