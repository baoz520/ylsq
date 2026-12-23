import * as THREE from 'three'
import { buildFacadeV3 } from './architecture/facadeV3.js'
// V3.1 生活场景：人物 / 景观，均不参与业务拾取（userData.decorative）
import { PeopleSystem } from './life/PeopleSystem.js'
import { createHuman } from './life/HumanModel.js'
import {
  createLandscapeTree, createGardenBench, createPergola, createFlowerBed,
} from './landscape/LifeLandscape.js'
// V3.1.1 场景结构修复：楼层归属 / 地面检测 / 空间占用 / 座椅锚点
import { GroundSystem } from './core/GroundSystem.js'
import { SpatialPlacement } from './core/SpatialPlacement.js'
import { FloorStructureManager } from './core/FloorStructureManager.js'
import { createSeatAnchor, bindHumanToSeat } from './core/SeatBinding.js'
// V3.1.2 园区空间冲突修复：禁种区域 / 树冠半径 / 真实车道 / 动态车辆
import { placeTreeSafely, getTreeCrownRadius } from './core/VegetationGuard.js'
import {
  ROADS, WALKWAYS, GARDEN_RING, RECT_ZONES, CIRCLE_ZONES, GRASS_AREAS, CORNER_PATCHES,
  segmentPlate, createVegetationGuard, roadsideTreeOrigins, buildLanePoints,
  makeOccupancyValidator, auditRoutes, auditVegetation,
} from './core/SiteLayout.js'
import { TrafficSystem } from './traffic/TrafficSystem.js'
import { createCar, WHEEL_RADIUS } from './traffic/CarModel.js'
// 真实度增强：纯叠加，不改动下方任何原有建模逻辑与返回契约
import { enhanceCommunity } from './realismDetails.js'
// 楼层内景由 SceneView 运行时创建，单独暴露增强入口（纯叠加，不改下方任何原有逻辑）
export { enhanceFloorDetail, enhanceRoomMaterial } from './realismDetails.js'

// -------------------------------------------------- 基础工具
const cache = new Map()
export function mat(color, opts = {}) {
  const key = color + '|' + JSON.stringify(opts)
  if (!cache.has(key)) {
    cache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.04, ...opts }))
  }
  return cache.get(key)
}

export function box(parent, w, h, d, x, y, z, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts))
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

export function cyl(parent, radius, height, x, y, z, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 12), mat(color, opts))
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

export function plate(parent, w, d, x, y, z, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(color, opts))
  m.rotation.x = -Math.PI / 2
  m.position.set(x, y, z)
  m.receiveShadow = true
  parent.add(m)
  return m
}

// 三角坡屋顶（人字顶），屋脊沿 X 轴
function gableRoof(parent, w, d, h, x, y, z, color) {
  const hw = w / 2
  const hd = d / 2
  const v = [
    // 南坡
    -hw, 0, hd, hw, 0, hd, hw, h, 0,
    -hw, 0, hd, hw, h, 0, -hw, h, 0,
    // 北坡
    -hw, 0, -hd, -hw, h, 0, hw, h, 0,
    -hw, 0, -hd, hw, h, 0, hw, 0, -hd,
    // 两侧山墙
    -hw, 0, hd, -hw, h, 0, -hw, 0, -hd,
    hw, 0, hd, hw, 0, -hd, hw, h, 0,
  ]
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, mat(color, { side: THREE.DoubleSide }))
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

// V3.1.2：旧低模树生成器已移除。全园区树木统一由 plantTree / plantVegetation 生成，
// 使用 createLandscapeTree 的 TreeRoot 结构，避免旧版树冠被 realismDetails 二次叠加出横向叶团。
// 每棵树先完成旋转与缩放，再计算真实树冠范围并进行合法位置检测。
function plantTree(parent, x, z, size, seed, guard, groundSystem, stats) {
  const g = createLandscapeTree(seed)
  g.position.set(x, 0, z)
  g.scale.setScalar(size)
  g.traverse((o) => { if (o.isMesh) o.raycast = () => {} })
  parent.add(g)
  g.updateWorldMatrix(true, true)

  const crownRadius = getTreeCrownRadius(g)
  const origin = g.getWorldPosition(new THREE.Vector3())

  if (!placeTreeSafely(g, guard, groundSystem, { zone: 'outdoor', referenceY: 0, maxDistance: 5 })) {
    parent.remove(g)
    stats.removed++
    return null
  }

  const placed = g.getWorldPosition(new THREE.Vector3())
  if (Math.hypot(placed.x - origin.x, placed.z - origin.z) > 0.05) stats.relocated++
  stats.placed++
  stats.maxCrownRadius = Math.max(stats.maxCrownRadius, crownRadius)
  return g
}

// 原有近景树位置（V3.1 的 18 棵高细节乔木），作为重新安置的起点
const LEGACY_TREE_SPOTS = [
  [-25, -32, 0.9], [25, -32, 0.9], [-25, -3, 0.9], [25, -3, 0.9],
  [-33, 10, 0.8], [33, 10, 0.8], [-33, 46, 0.8], [33, 46, 0.8],
  [-14, 52, 0.85], [14, 52, 0.85], [-68, 12, 0.85], [68, 12, 0.85],
  [-64, 84, 0.8], [64, 66, 0.8], [-38, 82, 0.8], [24, 68, 0.8],
  [0, 16, 0.75], [0, 48, 0.75],
]

function plantVegetation(parent, guard, groundSystem, anchors) {
  const stats = { placed: 0, relocated: 0, removed: 0, maxCrownRadius: 0, candidates: 0 }
  // 按真实道路中心线切线/法线生成两侧行道树候选（支持斜向与折线路径）
  const origins = roadsideTreeOrigins(ROADS, 11, 3.0, 0.5)
  const spots = [
    ...origins.map((o, i) => ({ x: o.x, z: o.z, size: 0.85, seed: 4100 + i, from: 'roadside' })),
    ...LEGACY_TREE_SPOTS.map(([x, z, size], i) => ({ x, z, size, seed: 2300 + i, from: 'legacy' })),
  ]
  stats.candidates = spots.length
  for (const s of spots) {
    const t = plantTree(parent, s.x, s.z, s.size, s.seed, guard, groundSystem, stats)
    if (!t) continue
    // 不覆盖 TreeRoot 名称：树干/树枝/树冠/树根保持同一个可识别的根节点
    t.userData.treeId = `landscape-tree-${anchors.trees.length}`
    anchors.trees.push(t)
  }
  return stats
}

function shrub(parent, x, z, r = 0.8, color = '#316653') {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(color))
  m.position.set(x, r * 0.75, z)
  m.scale.y = 0.75
  m.castShadow = true
  parent.add(m)
  return m
}

// ── V3.1 生活场景构件：与老生成器互斥，同一位置只保留一套 ──
// V3.1.2：树木生成统一到 plantTree()，此处只保留长椅 / 花坛等景观构件。
function lifeBench(parent, x, z, angle = 0) {
  const g = createGardenBench()
  g.rotation.y = angle
  g.position.set(x, 0, z)
  g.traverse((o) => { if (o.isMesh) o.raycast = () => {} })
  parent.add(g)
  return g
}

function lifeFlowerBed(parent, x, z, seed) {
  const g = createFlowerBed(seed)
  g.position.set(x, 0, z)
  g.traverse((o) => { if (o.isMesh) o.raycast = () => {} })
  parent.add(g)
  return g
}

// 静态轮椅：椅架 + 大轮 + 踏板，供护理人员推行的场景展示（装饰模型）
function wheelchair(parent, x, z, angle = 0) {
  const g = new THREE.Group()
  box(g, 0.56, 0.08, 0.56, 0, 0.52, 0, '#9aa6ad')
  box(g, 0.56, 0.5, 0.07, 0, 0.8, -0.27, '#87939b')
  for (const s of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.035, 8, 24), mat('#3d4449'))
    wheel.position.set(s * 0.33, 0.34, 0)
    g.add(wheel)
    box(g, 0.05, 0.42, 0.05, s * 0.3, 0.76, 0.2, '#87939b')
    box(g, 0.14, 0.04, 0.3, s * 0.14, 0.2, 0.42, '#6f7a80')
  }
  g.rotation.y = angle
  g.position.set(x, 0, z)
  g.traverse((o) => { if (o.isMesh) o.raycast = () => {} })
  parent.add(g)
  return g
}

function person(parent, x, z, color = '#7d8fa0', scale = 1) {
  const g = new THREE.Group()
  // 身體改用 Capsule，比圓柱過渡順滑
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14 * scale, 0.85 * scale, 6, 8), mat(color))
  body.position.y = 0.56 * scale
  body.castShadow = true
  g.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2 * scale, 10, 8), mat('#e2c3a6'))
  head.position.y = 1.32 * scale
  head.castShadow = true
  g.add(head)

  // 四肢關節：腿往下、手往上，之後用 rotation 做走路擺動
  const legL = new THREE.Group()
  legL.position.set(0.12 * scale, 0.52 * scale, 0)
  const legBodyL = new THREE.Mesh(new THREE.CapsuleGeometry(0.1 * scale, 0.55 * scale, 4, 6), mat(color))
  legBodyL.position.y = -0.38 * scale
  legBodyL.castShadow = true
  legL.add(legBodyL)
  g.add(legL)

  const legR = new THREE.Group()
  legR.position.set(-0.12 * scale, 0.52 * scale, 0)
  const legBodyR = new THREE.Mesh(new THREE.CapsuleGeometry(0.1 * scale, 0.55 * scale, 4, 6), mat(color))
  legBodyR.position.y = -0.38 * scale
  legBodyR.castShadow = true
  legR.add(legBodyR)
  g.add(legR)

  const armL = new THREE.Group()
  armL.position.set(0.2 * scale, 1.0 * scale, 0)
  const armBodyL = new THREE.Mesh(new THREE.CapsuleGeometry(0.075 * scale, 0.4 * scale, 4, 6), mat(color))
  armBodyL.position.y = 0.32 * scale
  armBodyL.castShadow = true
  armL.add(armBodyL)
  g.add(armL)

  const armR = new THREE.Group()
  armR.position.set(-0.2 * scale, 1.0 * scale, 0)
  const armBodyR = new THREE.Mesh(new THREE.CapsuleGeometry(0.075 * scale, 0.4 * scale, 4, 6), mat(color))
  armBodyR.position.y = 0.32 * scale
  armBodyR.castShadow = true
  armR.add(armBodyR)
  g.add(armR)

  g.userData = { legs: [legL, legR], arms: [armL, armR] }
  g.position.set(x, 0, z)
  parent.add(g)
  return g
}

function bench(parent, x, z, angle = 0) {
  const g = new THREE.Group()
  box(g, 2.2, 0.12, 0.6, 0, 0.45, 0, '#6d5236')
  box(g, 2.2, 0.55, 0.1, 0, 0.72, -0.3, '#6d5236')
  for (const s of [-0.85, 0.85]) box(g, 0.1, 0.45, 0.5, s, 0.22, 0, '#4a3a29')
  g.rotation.y = angle
  g.position.set(x, 0, z)
  parent.add(g)
  return g
}

function lamp(parent, x, z) {
  cyl(parent, 0.09, 4.2, x, 2.1, z, '#5a6478')
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mat('#f4e6c8', { emissive: '#f4e6c8', emissiveIntensity: 0.6 }))
  head.position.set(x, 4.35, z)
  parent.add(head)
}

// 风雨连廊（沿 Z 轴）；返回廊下长椅列表，供人物就座绑定
function pergola(parent, cx, cz, length) {
  const width = 5
  const height = 3.0
  const seats = []
  for (let i = -length / 2; i <= length / 2; i += 3.4) {
    for (const s of [-1, 1]) {
      cyl(parent, 0.15, height, cx + s * (width / 2 - 0.35), height / 2, cz + i, '#5c4630')
    }
    box(parent, width - 0.4, 0.1, 0.12, cx, height + 0.06, cz + i, '#6d5236')
  }
  box(parent, width, 0.12, length, cx, height, cz, '#6d5236')
  box(parent, width + 0.6, 0.1, length + 0.4, cx, height + 0.18, cz, '#7a5c3d')
  for (let i = -length / 2; i <= length / 2; i += 1.15) {
    box(parent, width + 0.2, 0.06, 0.09, cx, height + 0.26, cz + i, '#5a4228')
  }
  // 廊下座椅
  for (let i = -length / 2 + 4; i < length / 2; i += 10) {
    const seat = bench(parent, cx - 1.4, cz + i, Math.PI / 2)
    seat.name = `corridor-bench-${seats.length}`
    seats.push(seat)
  }
  return seats
}

// 花园环道弧线采样点：[半径, 起始角°, 终止角°] → [[x, z], ...]，角度以 (0,32) 为圆心、+x 为 0°、+z 为 90°
function ringArc(radius, fromDeg, toDeg, stepDeg = 10) {
  const points = []
  for (let a = fromDeg; a <= toDeg; a += stepDeg) {
    const rad = a * Math.PI / 180
    points.push([+(Math.cos(rad) * radius).toFixed(2), +(32 + Math.sin(rad) * radius).toFixed(2)])
  }
  return points
}

// -------------------------------------------------- 场地
function buildSite(root, groundSystem, placement) {
  // V3.1.1：只注册「允许通行」的实际地面 Mesh，绝不注册整个 scene 或景观组，
  // 也不会把树冠、凉亭顶、花坛顶、桌面、建筑屋顶当作落脚面。
  const reg = (mesh) => {
    if (groundSystem) groundSystem.register(mesh, 'outdoor')
    return mesh
  }
  // V3.1.2：机动车道路面单独收集，稍后注册到 'vehicle-road' 供车辆地面检测使用
  const roadSurfaces = []

  const ground = plate(root, 320, 300, 0, -0.06, 4, '#313f57')
  ground.receiveShadow = true
  reg(plate(root, 244, 224, 0, 0, 4, '#384e49'))

  // 环路：plate 参数与 SiteLayout.ROADS 中心线/宽度完全同源
  for (const road of ROADS) {
    const p = segmentPlate(road, true)
    roadSurfaces.push(reg(plate(root, p.w, p.d, p.x, p.y, p.z, p.color)))
  }
  // V3.1.2：四个转角的路口加宽铺装，补齐直角转弯时车身对角扫过的可通行路面
  for (const patch of CORNER_PATCHES) {
    roadSurfaces.push(reg(plate(root, patch.size, patch.size, patch.x, 0.022, patch.z, '#3d4a66')))
  }
  // 中轴步道与东西向连接步道：与 SiteLayout.WALKWAYS 同源
  for (const w of WALKWAYS) {
    const p = segmentPlate(w)
    reg(plate(root, p.w, p.d, p.x, p.y, p.z, p.color))
  }

  // 风雨连廊：服务中心 ↔ 花园 ↔ 大门（廊下自带长椅，收集起来供坐姿人物绑定）
  const corridorBenches = [
    ...pergola(root, 0, -26, 34),
    ...pergola(root, 0, 66, 26),
  ]

  // 中央疗愈花园（环形步道）
  const ring = new THREE.Mesh(new THREE.RingGeometry(13, 16.2, 56), mat('#4f4a79'))
  ring.rotation.x = -Math.PI / 2
  ring.position.set(0, 0.04, 32)
  ring.receiveShadow = true
  root.add(ring)
  reg(ring)
  reg(plate(root, 26, 26, 0, 0.045, 32, '#314f4b'))

  // 水景
  const pond = new THREE.Mesh(new THREE.CircleGeometry(5.2, 40), mat('#2f7488', { roughness: 0.15, metalness: 0.35, transparent: true, opacity: 0.92 }))
  pond.rotation.x = -Math.PI / 2
  pond.position.set(8.5, 0.07, 38.5)
  root.add(pond)
  const pondRim = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.9, 40), mat('#4b5375'))
  pondRim.rotation.x = -Math.PI / 2
  pondRim.position.set(8.5, 0.06, 38.5)
  root.add(pondRim)

  // 凉亭
  const pav = new THREE.Group()
  pav.position.set(-6, 0, 27)
  box(pav, 5.4, 0.3, 5.4, 0, 0.15, 0, '#3c4263')
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(pav, 0.16, 3.0, sx * 2.1, 1.5, sz * 2.1, '#5b4632')
  const pavRoof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.2, 4), mat('#26344a', { side: THREE.DoubleSide }))
  pavRoof.rotation.y = Math.PI / 4
  pavRoof.position.y = 4.0
  pavRoof.castShadow = true
  pav.add(pavRoof)
  box(pav, 3.0, 0.12, 0.5, 0, 0.55, 1.6, '#6d5236')
  root.add(pav)

  // 花园长椅与花境（V3.1：旧低模长椅 → 木质休闲长椅）
  const anchors = { benches: [], flowerBeds: [], trees: [], pond, pavilion: pav, restPergola: null }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const b = lifeBench(root, Math.cos(a) * 14.6, 32 + Math.sin(a) * 14.6, -a + Math.PI / 2)
    b.name = `garden-bench-${i}`
    anchors.benches.push(b)
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3
    shrub(root, Math.cos(a) * 18.2, 32 + Math.sin(a) * 18.2, 0.75, i % 2 ? '#316653' : '#3b7a63')
  }
  // 花坛（V3.1：旧方块花坛 → 高密度景观花坛）
  ;[[-12, 32], [5, 22], [12.5, 30], [-2, 44]].forEach(([x, z], i) => {
    const fb = lifeFlowerBed(root, x, z, 101 + i)
    fb.name = `flower-bed-${i}`
    anchors.flowerBeds.push(fb)
  })

  // 景观廊架（近景，花园西侧休息区）
  const restPergola = createPergola()
  restPergola.name = 'garden-rest-pergola'
  restPergola.position.set(-24, 0, 32)
  restPergola.rotation.y = Math.PI / 2
  restPergola.traverse((o) => { if (o.isMesh) o.raycast = () => {} })
  root.add(restPergola)
  anchors.restPergola = restPergola

  // 门球场
  const field = new THREE.Group()
  field.position.set(30, 0, 66)
  box(field, 34, 0.2, 19, 0, 0.1, 0, '#2d4f43')
  box(field, 31, 0.06, 16, 0, 0.22, 0, '#365b4c')
  for (const s of [-1, 1]) { box(field, 31, 0.05, 0.16, 0, 0.26, s * 7.8, '#6f8fa8'); box(field, 0.16, 0.05, 15.6, s * 15.4, 0.26, 0, '#6f8fa8') }
  box(field, 0.16, 0.05, 15.6, 0, 0.26, 0, '#6f8fa8')
  for (const s of [-1, 1]) box(field, 0.5, 0.9, 2.4, s * 15.2, 0.5, 0, '#5b6f92')
  root.add(field)

  // 健身广场
  const gym = new THREE.Group()
  gym.position.set(46, 0, 46)
  box(gym, 28, 0.16, 17, 0, 0.08, 0, '#373c5c')
  for (const [x, z] of [[-8, 3], [-2.5, -3.5], [4, 3.5], [9, -2]]) {
    cyl(gym, 0.12, 2.2, x, 1.1, z, '#465776')
    cyl(gym, 0.12, 2.2, x + 1.1, 1.1, z, '#465776')
    box(gym, 1.3, 0.14, 0.14, x + 0.55, 2.1, z, '#7a5a74')
    box(gym, 1.0, 0.12, 0.5, x + 0.55, 0.5, z, '#5a4a5f')
  }
  root.add(gym)

  // 园艺疗愈园
  const garden = new THREE.Group()
  garden.position.set(-50, 0, 20)
  box(garden, 24, 0.15, 13, 0, 0.07, 0, '#314f4b')
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) {
      box(garden, 6.2, 0.55, 4.2, -7 + i * 7, 0.3, -3 + j * 6, '#514a7b')
      box(garden, 5.8, 0.2, 3.8, -7 + i * 7, 0.62, -3 + j * 6, '#33624f')
    }
  }
  root.add(garden)

  // 停车场
  const park = new THREE.Group()
  park.position.set(76, 0, 74)
  box(park, 40, 0.12, 17, 0, 0.06, 0, '#2b3550')
  for (let i = 0; i < 9; i++) {
    const x = -16 + i * 4
    box(park, 0.1, 0.05, 6, x - 2, 0.14, 0, '#5d6d99')
    if (i % 3 !== 2) {
      const color = ['#4c617f', '#657399', '#486a80'][i % 3]
      box(park, 1.75, 0.75, 3.9, x, 0.5, 0, color)
      box(park, 1.6, 0.55, 2.0, x, 1.15, -0.1, '#2c4460')
    }
  }
  root.add(park)

  // 围墙与大门
  const wallColor = '#37426a'
  for (const s of [-1, 1]) {
    box(root, 1.0, 1.8, 92, s * 101, 0.9, 44, wallColor)
    box(root, 1.0, 1.8, 80, s * 101, 0.9, -42, wallColor)
  }
  box(root, 82, 1.8, 1.0, -60, 0.9, 92, wallColor)
  box(root, 82, 1.8, 1.0, 60, 0.9, 92, wallColor)
  for (const s of [-1, 1]) {
    box(root, 2.2, 4.4, 2.2, s * 7, 2.2, 88, '#3b4772')
    box(root, 2.8, 0.3, 2.8, s * 7, 4.5, 88, '#2a3454')
  }
  box(root, 9, 0.9, 0.25, 0, 1.5, 88, '#3a4770')
  box(root, 7, 0.25, 0.2, 0, 2.0, 88, '#a9784f')
  // 门卫室
  box(root, 7, 3.4, 5, 14, 1.7, 84, '#313a5c')
  box(root, 8, 0.4, 6, 14, 3.6, 84, '#2a3454')
  box(root, 5, 1.6, 0.1, 14, 2.0, 86.6, '#2f5a6e')

  // 路灯
  for (let z = -36; z <= 60; z += 16) if (Math.abs(z - 32) > 18) lamp(root, 5.2, z)
  for (let x = -90; x <= 90; x += 22) lamp(root, x, 84)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    lamp(root, Math.cos(a) * 18.8, 32 + Math.sin(a) * 18.8)
  }

  // V3.1.2：旧外围两排低模树与 18 棵近景树已统一由 createCommunity 中的
  // plantVegetation() 按 VegetationGuard 规则生成，此处不再重复创建任何树木模型。

  // 绿篱
  for (const [w, d, x, z] of [[40, 1.2, -50, 4], [40, 1.2, 50, 4], [34, 1.2, -50, 48], [34, 1.2, 50, 48]]) {
    box(root, w, 1.0, d, x, 0.5, z, '#2c5a47')
  }

  // 人物由 createCommunity 中的 PeopleSystem 统一生成（沿真实步道，装饰模型，不冒充实时位置）
  anchors.roadSurfaces = roadSurfaces
  anchors.corridorBenches = corridorBenches
  return anchors
}

// -------------------------------------------------- 楼栋
function buildBuilding(b, campus) {
  const group = new THREE.Group()
  group.name = `building-${b.id}`
  group.position.set(b.x, 0, b.z)
  // 注意：这里只放 id，不放 kind。构件通过父级继承楼层信息，避免整栋楼“吃掉”楼层命中。
  group.userData = { id: b.id }

  // V3.1.1：每栋楼一个楼层归属管理器，所有楼层与整栋级外观统一登记
  const structureManager = new FloorStructureManager(group)
  const fh = campus.floorHeight
  const floorGroups = []
  // 暮色场景下用暖色玻璃表现室内灯光，避免整栋楼像一块冷白体块
  const glassColor = '#ffd79e'
  const glassOpts = { metalness: 0.2, roughness: 0.32, emissive: '#ffb45c', emissiveIntensity: 0.32 }

  // 基座（属于楼栋，不属于任何楼层）
  // 基座必须低于 1F 房间地板（顶面 0.5），否则剖切时会盖住地板、产生穿模
  box(group, b.width + 3.2, 0.26, b.depth + 3.2, 0, 0.13, 0, '#2f3550').userData = { kind: 'building', id: b.id }
  box(group, b.width + 1.2, 0.1, b.depth + 1.2, 0, 0.31, 0, '#3a4160').userData = { kind: 'building', id: b.id }

  // V3.0 独立楼层建筑生成系统
  for (let f = 1; f <= b.floors; f++) {
    const fg = new THREE.Group()

    fg.name = `building-${b.id}-floor-${f}`
    fg.position.y = (f - 1) * fh

    fg.userData = {
      kind: 'floor',
      id: b.id,
      floor: f,
    }

    group.add(fg)

    floorGroups.push({
      index: f,
      group: fg,
      baseY: (f - 1) * fh,
    })
    structureManager.registerFloor(f, fg)

    // facadeV3.js 已在各 FloorGroup 内生成分层角柱，
    // 因此不再调用 createFloorColumns，避免重复立柱。
    buildFacadeV3(fg, b, f, fh)
  }

  // 屋顶
  const H = b.floors * fh
  const roof = new THREE.Group()
  roof.position.y = H
  roof.userData = { kind: 'building', id: b.id }
  group.add(roof)

  box(roof, b.width + 2.6, 0.28, b.depth + 2.6, 0, 0.14, 0, '#4a4f6b')
  if (b.floors >= 2) {
    gableRoof(roof, b.width + 2.4, b.depth + 2.4, b.floors >= 5 ? 3.4 : 2.6, 0, 0.28, 0, b.roofColor)
    // 屋脊
    box(roof, b.width + 3.0, 0.18, 0.5, 0, b.floors >= 5 ? 3.6 : 2.8, 0, '#6d7c78')
  } else {
    box(roof, b.width + 1.6, 0.5, b.depth + 1.6, 0, 0.4, 0, b.roofColor)
    box(roof, b.width * 0.55, 0.22, 1.8, 0, 0.62, 0, glassColor, glassOpts)
    for (let i = 0; i < 3; i++) {
      box(roof, 3.2, 0.55, 2.0, -b.width / 3 + i * (b.width / 3), 0.82, b.depth / 3, '#a9b6ae')
    }
    // 屋顶花园（活动中心）
    for (let i = 0; i < 6; i++) shrub(roof, -b.width / 2 + 4 + i * (b.width / 6), b.depth / 3, 0.7, i % 2 ? '#2e6b56' : '#377b60')
  }

  // 入口雨棚 + 台阶 + 无障碍坡道
  const entry = new THREE.Group()
  entry.position.set(0, 0, b.depth / 2)
  entry.userData = { kind: 'building', id: b.id }
  group.add(entry)
  box(entry, 9, 0.3, 3.2, 0, 3.3, 1.4, '#343a58')
  for (const s of [-1, 1]) box(entry, 0.28, 3.3, 0.28, s * 4.1, 1.65, 2.7, '#454d6e')
  box(entry, 6, 2.6, 0.18, 0, 1.3, 0.12, glassColor, glassOpts)
  box(entry, 8, 0.18, 2.4, 0, 0.09, 1.6, '#3a4160')
  // 坡道
  const ramp = new THREE.Group()
  const rampLen = 6
  ramp.position.set(-6.6, 0, b.depth / 2 + 3.1)
  ramp.rotation.x = -Math.atan2(0.5, rampLen)
  ramp.userData = { kind: 'building', id: b.id }
  box(ramp, 2.4, 0.12, rampLen, 0, 0.25, 0, '#343a58')
  group.add(ramp)
  for (const s of [-1, 1]) {
    box(group, 0.08, 0.9, rampLen, -6.6 + s * 1.2, 0.85, b.depth / 2 + 3.1, '#4a5473').userData = { kind: 'building', id: b.id }
  }

  // 楼栋名（简易门牌）
  const plateMesh = box(entry, 3.6, 0.8, 0.12, 0, 4.15, 0.2, '#2f7d6f')
  plateMesh.castShadow = false

  // 屋顶属于整栋级外部构件，登记后可与楼层剖切统一处理
  structureManager.registerExterior(roof)

  return { group, floorGroups, roof, height: H, center: new THREE.Vector3(b.x, 0, b.z), structureManager }
}

// -------------------------------------------------- 房间颜色计算（供 buildFloorDetail 和实时更新复用）
export function getRoomColor(r, layer, alertRoomIds, selectedRoomId, extras = {}) {
  const { deviceStatusByRoom, taskStatusByRoom, alertLevelByRoom, heatByRoom } = extras
  let color = r.residents.length ? '#cfe3da' : '#e8eee9'
  if (layer === 'alerts') {
    if (!alertRoomIds.has(r.id)) color = '#dfe7e2'
    else color = alertLevelByRoom?.get(r.id) === 'critical' ? '#e05656' : '#e0a077'
  }
  if (layer === 'energy') color = r.telemetry.power > 1.7 ? '#e3b47a' : '#9dc4bc'
  if (layer === 'people') color = r.residents.length ? '#8fbdb0' : '#dde6e0'
  if (layer === 'device') {
    const st = deviceStatusByRoom?.get(r.id)
    if (!st || st.total === 0) color = '#dfe7e2'
    else if (st.offline > 0) color = '#e0745c'      // 有离线设备 → 红
    else color = '#6fc98d'                          // 全部在线 → 绿
  }
  if (layer === 'task') {
    const st = taskStatusByRoom?.get(r.id)
    if (!st) color = '#dfe7e2'
    else if (st.overdue > 0) color = '#e05a5a'      // 超时 → 红
    else if (st.processing > 0) color = '#e0a040'   // 处理中 → 橙
    else if (st.done > 0) color = '#6fc98d'         // 已完成 → 绿
    else color = '#e8d18a'                          // 待处理 → 黄
  }
  if (layer === 'heat') {
    const n = heatByRoom?.get(r.id) || 0
    if (n === 0) color = '#dbe4ea'
    else if (n === 1) color = '#57c7a8'   // 青绿
    else if (n <= 2) color = '#e8c15a'    // 黄
    else color = '#e0603c'                // 红
  }
  if (r.id === selectedRoomId) color = '#2f8c7c'
  else if (layer === 'normal' && alertRoomIds.has(r.id)) color = '#e8b28a' // 默认图层下，有告警的房间也用暖色标出
  return color
}

// -------------------------------------------------- 楼层房间细节
export function buildFloorDetail(b, floor, rooms, options = {}) {
  const {
    layer = 'normal', alertRoomIds = new Set(), selectedRoomId = '',
    deviceStatusByRoom = null, taskStatusByRoom = null, alertLevelByRoom = null, heatByRoom = null,
  } = options
  const root = new THREE.Group()
  const fh = 3.4
  root.position.set(0, (floor - 1) * fh, 0)

  // 楼层底板
  box(root, b.width, 0.3, b.depth, 0, 0.15, 0, '#e7dfd0')

  // 走廊
  box(root, b.width - 2, 0.06, b.corridor, 0, 0.36, 0, '#e9e2d4')

  for (const r of rooms) {
    // 每个房间单独成组，房间内所有家具/隔墙自动带上房间信息，命中更准
    const g = new THREE.Group()
    g.userData = { kind: 'room', id: r.id }
    root.add(g)

    const color = getRoomColor(r, layer, alertRoomIds, selectedRoomId, { deviceStatusByRoom, taskStatusByRoom, alertLevelByRoom, heatByRoom })

    const x = r.x - b.x
    const z = r.z - b.z
    const floorMesh = box(g, r.width - 0.35, 0.14, r.depth - 0.35, x, 0.43, z, color)
    floorMesh.userData = { kind: 'room', id: r.id }

    // 隔墙（矮墙剖切效果）
    const wallColor = '#f2ede2'
    for (const s of [-1, 1]) {
      box(g, 0.12, 1.15, r.depth - 0.2, x + s * (r.width / 2 - 0.06), 1.0, z, wallColor)
    }
    box(g, r.width - 0.2, 1.15, 0.12, x, 1.0, z + r.side * (r.depth / 2 - 0.06), wallColor)

    if (r.kind === 'resident') {
      // 床
      const bedZ = z + r.side * (r.depth / 2 - 1.3)
      box(g, 1.1, 0.45, 2.0, x - r.width / 4, 0.68, bedZ, '#e6ddcc')
      box(g, 1.0, 0.18, 1.4, x - r.width / 4, 0.98, bedZ - r.side * 0.2, r.residents.length ? '#a9c6c0' : '#d9d2c4')
      box(g, 1.12, 0.5, 0.16, x - r.width / 4, 0.75, bedZ - r.side * 1.0, '#c9b8a0')
      // 床头柜
      box(g, 0.5, 0.5, 0.5, x + 0.1, 0.7, bedZ - r.side * 0.9, '#c9a27a')
      // 衣柜
      box(g, 0.7, 1.5, 1.4, x + r.width / 4, 1.05, z + r.side * (r.depth / 2 - 0.8), '#d6c6ae')
      // 沙发椅
      box(g, 0.8, 0.45, 0.8, x + r.width / 4, 0.68, z + r.side * 0.9, '#b7c6bd')
    } else {
      // 公共空间家具
      if (r.type.includes('餐厅')) {
        for (let k = 0; k < 4; k++) {
          box(g, 0.9, 0.55, 0.9, x - r.width / 3 + (k % 2) * 1.6, 0.72, z - r.depth / 4 + Math.floor(k / 2) * 1.8, '#c9a27a')
        }
      } else if (r.type.includes('书画') || r.type.includes('阅览') || r.type.includes('手工')) {
        box(g, r.width * 0.6, 0.65, 1.2, x, 0.78, z, '#b98f63')
        for (let k = 0; k < 3; k++) box(g, 0.7, 0.45, 0.7, x - 1.4 + k * 1.4, 0.68, z + r.side * 1.4, '#b7c6bd')
      } else if (r.type.includes('健身') || r.type.includes('康复')) {
        for (let k = 0; k < 2; k++) box(g, 1.4, 0.35, 0.6, x - 1 + k * 2.2, 0.65, z, '#8d9b96')
      } else {
        box(g, r.width * 0.4, 0.6, 0.8, x, 0.75, z, '#c9b8a0')
      }
    }

    // ── 跌倒小人（如果该房间有跌倒/冲突告警） ──
    const hasFall = options.fallRoomIds?.has(r.id)
    if (hasFall) {
      const fallPerson = new THREE.Group()
      // 身体（横躺）
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.6, 6, 8), mat('#e74c3c', { emissive: '#991111', emissiveIntensity: 0.4 }))
      torso.rotation.z = Math.PI / 2
      torso.position.set(0, 0.52, 0)
      fallPerson.add(torso)
      // 头
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), mat('#e2c3a6'))
      head.position.set(-0.35, 0.55, 0)
      fallPerson.add(head)
      // 手臂（张开）
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 6), mat('#e74c3c'))
      arm.rotation.z = Math.PI / 4
      arm.position.set(0.15, 0.65, 0.18)
      fallPerson.add(arm)
      // 腿
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 6), mat('#e74c3c'))
      leg.rotation.z = -Math.PI / 5
      leg.position.set(0.25, 0.42, -0.12)
      fallPerson.add(leg)
      // 警示环
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.03, 8, 16), mat('#ff4444', { emissive: '#ff0000', emissiveIntensity: 0.8 }))
      ring.rotation.x = Math.PI / 2
      ring.position.y = 0.49
      fallPerson.add(ring)
      fallPerson.position.set(x, 0.56, z)
      g.add(fallPerson)
    }

    // 房间号地贴
    const label = new THREE.Mesh(new THREE.CircleGeometry(0.6, 12), mat('#ffffff', { transparent: true, opacity: 0.18 }))
    label.rotation.x = -Math.PI / 2
    label.position.set(x, 0.51, z)
    g.add(label)

    // ── 智能设备标记 ──
    const devs = r.devices || []
    const tel = r.telemetry || {}
    const hasTel = tel.temp != null
    const sensorY = 2.4
    const wallOffset = r.side * (r.depth / 2 - 0.15)

    // 墙壁智能空调（有 telemetry 数据的房间一一对应）
    if (hasTel) {
      const ac = new THREE.Group()
      ac.add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.08), mat('#f0ebe0')))
      ac.add(new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.08), mat('#3a3a3a'))).position.z = 0.045
      // 温度状态色
      const t = Number(tel.temp)
      const tColor = t > 28 ? '#ef4444' : t > 25 ? '#f59e0b' : '#22c55e'
      ac.add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), mat(tColor, { emissive: tColor, emissiveIntensity: 0.6 }))).position.set(0.14, 0.06, 0.045)
      ac.position.set(x - r.width / 4, sensorY, z + wallOffset)
      ac.rotation.y = r.side > 0 ? Math.PI : 0
      g.add(ac)
    }

    // CO₂ 传感器小球（在天花板高度）
    if (hasTel && tel.co2 != null) {
      const co2Color = Number(tel.co2) > 800 ? '#ef4444' : '#22c55c'
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), mat(co2Color, { emissive: co2Color, emissiveIntensity: 0.7 }))
      s.position.set(x + r.width / 4, 2.7, z)
      g.add(s)
    }

    // 紧急呼叫按钮（床头位置）
    if (r.kind === 'resident') {
      const callBtn = new THREE.Group()
      callBtn.add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.015, 8), mat('#f0ebe0'))).rotation.x = Math.PI / 2
      callBtn.add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.018, 8), mat('#ef4444', { emissive: '#661111', emissiveIntensity: 0.6 }))).rotation.x = Math.PI / 2
      callBtn.children[1].position.x = 0.006
      callBtn.position.set(x - r.width / 3, 1.15, z + r.side * (r.depth / 2 - 0.8))
      if (r.side < 0) callBtn.rotation.z = Math.PI
      g.add(callBtn)
    }

    // 能耗指示（电表小方块）
    if (hasTel && tel.power != null) {
      const p = Number(tel.power)
      const pColor = p > 2 ? '#f59e0b' : '#22c55e'
      const pw = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.03), mat(pColor, { emissive: pColor, emissiveIntensity: 0.5 }))
      pw.position.set(x - r.width / 4 + 0.1, 1.8, z + wallOffset)
      g.add(pw)
    }
  }

  return root
}

// -------------------------------------------------- 组装
export function createCommunity(scene, data) {
  const root = new THREE.Group()
  root.name = 'community'
  scene.add(root)

  // V3.1.1 统一空间管理：地面检测 + 空间占用 + 每栋楼层归属
  const groundSystem = new GroundSystem()
  const placement = new SpatialPlacement()
  // V3.1.2 完整禁止种植区域（道路中心线、运动场、建筑、入口、停车、水池、草坪范围）
  const vegetationGuard = createVegetationGuard(data.buildings)
  const anchors = buildSite(root, groundSystem, placement)

  const entries = new Map()
  const structureManagers = new Map()
  for (const b of data.buildings) {
    const entry = buildBuilding(b, data.campus)
    root.add(entry.group)
    entries.set(b.id, entry)
    structureManagers.set(b.id, entry.structureManager)
    // 建筑占地用精确矩形（含基座外扩），不直接用整组包围盒以免屋顶/雨棚误判
    placement.register(entry.group, {
      type: 'building', zone: 'outdoor', clearance: 0.6, fixed: true,
      bounds: new THREE.Box3(
        new THREE.Vector3(b.x - b.width / 2 - 1.6, 0, b.z - b.depth / 2 - 1.6),
        new THREE.Vector3(b.x + b.width / 2 + 1.6, b.height || 20, b.z + b.depth / 2 + 1.6),
      ),
    })
  }

  const labels = data.buildings.map((b) => ({
    id: b.id,
    name: b.name,
    short: b.short,
    careCategory: b.careCategory,
    careCategoryLabel: b.careCategoryLabel,
    summary: b.careCategory && b.careCategory !== 'public' ? b.careCategoryLabel : '',
    labelOffsetX: b.labelOffsetX || 0,
    position: new THREE.Vector3(b.x, b.height + 7, b.z),
  }))

  // ── V3.1.2 统一植被入口：行道树按道路法线生成，旧位置自动重新安置，非法位置直接减少数量 ──
  const vegetationStats = plantVegetation(root, vegetationGuard, groundSystem, anchors)

  // ── V3.1 生活场景：人物沿真实步道中心线行走（装饰模型，不参与业务拾取）──
  // V3.1.1：人物移动统一走 GroundSystem 地面检测，禁止再直接覆盖路径 XYZ
  const peopleSystem = new PeopleSystem(root, groundSystem)
  peopleSystem.setVisible(true)

  // 行走人物：路径严格取自 SiteLayout 的真实步道；同一路段按左右分行（间距≥0.9m），
  // 避免对向行人穿模；startOffset 让同路多人错开起点，不再全部挤在路径端点。
  // 中轴步道（x=0，宽 7m）廊下净宽 x∈[-1.1, 2.0]（左侧 x=-1.4 为廊下长椅、右侧 x=±2.15 为廊柱），
  // 因此三条行道取 x=-0.35 / 0.35 / 1.25（或 -0.3 / 0.45 / 1.3）；x=-0.35 同时给廊下坐姿老人留出伸腿空间。
  const walkers = [
    // ── 中轴北段（z=-38~12）──
    { points: [[-0.3, -37], [-0.3, -30], [-0.3, -24], [-0.3, -18], [-0.3, -13]], options: { role: 'elder', shirt: '#87968e', pants: '#4c5964', hair: '#c9c5bd', height: 1.62, speed: 0.52 } },
    { points: [[0.45, -10], [0.45, 11.5]], options: { role: 'elder', shirt: '#7c8fa6', pants: '#3f4d5c', hair: '#c9c5bd', height: 1.64, speed: 0.56, startOffset: 0.15 } },
    { points: [[1.3, 11.5], [1.3, -10]], options: { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.7, speed: 0.68, startOffset: 0.55 } },
    // ── 中轴南段（z=52~86；南端止于 z=83，与 z=88 的机动车环路保持 1.5m 以上，避免触发车辆礼让刹车）──
    { points: [[0.35, 53], [0.35, 63], [0.35, 73], [0.35, 83]], options: { role: 'elder', shirt: '#9a8fae', pants: '#455565', hair: '#d6d0c6', height: 1.66, speed: 0.5 } },
    { points: [[-0.35, 83], [-0.35, 73], [-0.35, 63], [-0.35, 53]], options: { role: 'elder', shirt: '#a8899a', pants: '#4a4354', hair: '#b7b5af', height: 1.6, speed: 0.58, startOffset: 0.1 } },
    { points: [[1.25, 54], [1.25, 64], [1.25, 74], [1.25, 83]], options: { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.68, speed: 0.74, startOffset: 0.6 } },
    // ── 东西连接步道 1（z=-30±2，宽 4m，三条行道 z=-31.25 / -30 / -28.5）──
    // 廊下长椅 (-1.4,-29) 横跨 z∈[-30.1,-27.9]、x∈[-1.7,-1.1]，恰好压在连接步道与中轴交叉口，
    // 只有 z=-31.25 行道能从长椅南侧绕过；因此 z=-30 行道在长椅西侧 x=-4 折返、z=-28.5 行道在长椅东侧 x=2 折返，不穿椅。
    { points: [[-68, -30], [-36, -30], [-4, -30]], options: { role: 'elder', shirt: '#b58f88', pants: '#5b5060', hair: '#8d8378', height: 1.58, speed: 0.48 } },
    { points: [[-72, -31.25], [-30, -31.25], [10, -31.25], [60, -31.25]], options: { role: 'elder', shirt: '#8e9ab5', pants: '#465062', hair: '#c9c5bd', height: 1.62, speed: 0.5, startOffset: 0.25 } },
    { points: [[66, -28.5], [24, -28.5], [2.0, -28.5]], options: { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.7, speed: 0.7, startOffset: 0.45 } },
    // ── 东西连接步道 2（z=8±2，三条行道 z=9.2 / 8 / 6.8）──
    { points: [[-70, 8], [-30, 8], [10, 8], [50, 8]], options: { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.7, speed: 0.72 } },
    { points: [[-72, 9.2], [-20, 9.2], [30, 9.2], [72, 9.2]], options: { role: 'elder', shirt: '#a39a7c', pants: '#4b5560', hair: '#d6d0c6', height: 1.6, speed: 0.55, startOffset: 0.3 } },
    { points: [[70, 6.8], [10, 6.8], [-40, 6.8], [-72, 6.8]], options: { role: 'elder', shirt: '#8f9d8b', pants: '#44505c', hair: '#b7b5af', height: 1.57, speed: 0.66, startOffset: 0.15 } },
    // ── 花园环道（环宽 13~16.2）：长椅占 r≈14.35~14.85，花坛外缘最远 r≈14.2，水池占 18°~56° 扇区。
    //    旧版 r=14.6 整圈路径会穿过长椅与水池；现改为「外侧净道 r=15.65 走 65°~365°」+「内侧净道 r=13.6 走 195°~330°」，
    //    10° 细分折线（弦高仅 0.05~0.06m），保证不切入长椅/环道内缘 ──
    { points: ringArc(13.6, 195, 330, 10), options: { role: 'elder', shirt: '#7f8f9c', pants: '#4a5560', hair: '#b0aaa2', height: 1.64, speed: 0.52, startOffset: 0.2 } },
    { points: ringArc(15.65, 65, 365, 10), options: { role: 'elder', shirt: '#9d8fa8', pants: '#444f5e', hair: '#d6d0c6', height: 1.6, speed: 0.58, startOffset: 0.55 } },
    // ── 陪护：护理人员 + 轮椅（护理员站位随路径行走，轮椅为静态陪护点，避免穿墙）──
    { points: [[0, 26], [3, 30], [0, 36]], options: { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.68, speed: 0.62 } },
  ]
  for (const { points, options } of walkers) peopleSystem.addWalker(points, options)

  // V3.1.1：坐姿人物一律通过座椅锚点绑定，不再用两个无关坐标分别设置
  const seatedRoots = []
  // 原位置 (8.5, 35.5) 落在水池（中心 8.5,38.5 半径 5.2）内，
  // 由下方 SpatialPlacement.tryPlace 统一移到合法陆地，人物随锚点一起移动
  const chair = wheelchair(root, 8.5, 35.5, Math.PI * 0.25)
  chair.name = 'care-wheelchair'
  const chairAnchor = createSeatAnchor(chair, { x: 0, y: 0.56, z: 0 })
  const chairElder = createHuman({ role: 'elder', seated: true, shirt: '#b0946f', hair: '#b7b5af', height: 1.6 })
  bindHumanToSeat(chairElder, chairAnchor, { seatContactHeight: 0.09, forwardOffset: 0.02 })
  chairElder.root.userData.decorative = true
  peopleSystem.people.push({ human: chairElder, walking: false, clock: 0 })
  seatedRoots.push(chairElder.root)

  // 通用就座：锚点挂在座椅上，座椅被 tryPlace 挪位 / 旋转时人物自动跟随
  const seatOne = (seat, local, opts) => {
    if (!seat) return null
    const anchor = createSeatAnchor(seat, { x: local[0], y: local[1], z: local[2] ?? 0 })
    const human = createHuman({ ...opts, seated: true })
    bindHumanToSeat(human, anchor, { seatContactHeight: 0.09, forwardOffset: 0.025 })
    human.root.userData.decorative = true
    peopleSystem.people.push({ human, walking: false, clock: 0 })
    seatedRoots.push(human.root)
    return human
  }

  // 花园环道长椅（8 张，宽 1.72m，双人座局部 x=±0.35）：独坐与结伴闲聊混合分布
  // [长椅序号, 座位局部坐标, 人物参数]
  const gardenSeats = [
    [4, [-0.35, 0.47, 0], { role: 'elder', shirt: '#c08f8a', hair: '#cfc9bf', height: 1.6 }],
    [6, [-0.35, 0.47, 0], { role: 'elder', shirt: '#8a9aa8', hair: '#b7b5af', height: 1.64 }],
    [0, [-0.35, 0.47, 0], { role: 'elder', shirt: '#7f9e8f', pants: '#3f4d5c', hair: '#d6d0c6', height: 1.6 }],
    [0, [0.35, 0.47, 0], { role: 'elder', shirt: '#b0897d', pants: '#4d4457', hair: '#8d8378', height: 1.56 }],
    [1, [-0.35, 0.47, 0], { role: 'elder', shirt: '#8e9ab5', pants: '#465062', hair: '#c9c5bd', height: 1.64 }],
    [2, [0.35, 0.47, 0], { role: 'elder', shirt: '#a39a7c', pants: '#4b5560', hair: '#d6d0c6', height: 1.6 }],
    [3, [-0.35, 0.47, 0], { role: 'elder', shirt: '#9d8fa8', pants: '#444f5e', hair: '#b7b5af', height: 1.62 }],
    [3, [0.35, 0.47, 0], { role: 'elder', shirt: '#7d94a3', pants: '#3f4c59', hair: '#8d8378', height: 1.58 }],
    [5, [-0.35, 0.47, 0], { role: 'elder', shirt: '#b39b8c', pants: '#4a4f5a', hair: '#cfc9bf', height: 1.6 }],
    [7, [-0.35, 0.47, 0], { role: 'elder', shirt: '#8f9d8b', pants: '#44505c', hair: '#d6d0c6', height: 1.62 }],
    [7, [0.35, 0.47, 0], { role: 'elder', shirt: '#a78d9b', pants: '#4a4354', hair: '#b7b5af', height: 1.57 }],
  ]
  for (const [index, local, opts] of gardenSeats) seatOne(anchors.benches[index], local, opts)

  // 景观廊架自带 2 张长椅（createPergola 内部 Group，朝向随廊架）：护理员陪老人歇脚
  const pergolaBenches = anchors.restPergola ? anchors.restPergola.children.filter((c) => c.isGroup) : []
  seatOne(pergolaBenches[0], [-0.35, 0.47, 0], { role: 'elder', shirt: '#b0946f', hair: '#d6d0c6', height: 1.6 })
  seatOne(pergolaBenches[1], [-0.35, 0.47, 0], { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.66 })

  // 风雨连廊下的旧式长椅（宽 2.2m、座面高 0.51m，面向 +x，共 6 张：[-39,-29,-19] 与 [57,67,77]）：
  // 4 张有人歇脚（-29 位于连接步道交叉口、-39 在步道尽头外，留空）
  const corridorSeats = [
    [2, 0.45, { role: 'elder', shirt: '#9a8fae', pants: '#455565', hair: '#b7b5af', height: 1.6 }],
    [3, -0.45, { role: 'elder', shirt: '#87968e', pants: '#4c5964', hair: '#c9c5bd', height: 1.62 }],
    [4, 0.45, { role: 'elder', shirt: '#a8899a', pants: '#4a4354', hair: '#d6d0c6', height: 1.58 }],
    [5, -0.45, { role: 'elder', shirt: '#7f8f9c', pants: '#4a5560', hair: '#8d8378', height: 1.6 }],
  ]
  for (const [index, localX, opts] of corridorSeats) {
    seatOne(anchors.corridorBenches?.[index], [localX, 0.51, 0.02], opts)
  }

  // 站立人物：入口、亭边、水景、运动场边等社交节点（addStanding 内部已 snapToGround 贴地）
  // [位置, 朝向, 参数]
  const standing = [
    // 花园亭边闲聊（原有两位）
    [[-4, 0, 34], 0.6, { role: 'elder', shirt: '#9a8fae', hair: '#8d8378', height: 1.62 }],
    [[-2.4, 0, 35.2], -2.4, { role: 'elder', shirt: '#b0946f', hair: '#d6d0c6', height: 1.6 }],
    // 亭子东侧驻足（原 (-33,0,4) 站在绿篱箱体内部，已移到花园合法位置）
    [[-2.0, 0, 30.4], -1.2, { role: 'elder', shirt: '#8a9aa8', hair: '#b7b5af', height: 1.58 }],
    // 活动中心入口南侧：康复训练后歇脚（原 (46,0,48) 落在健身广场台面内，已移到台面外）
    [[41.3, 0, 35.9], 0.4, { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', height: 1.7 }],
    [[42.6, 0, 36.0], -1.9, { role: 'elder', shirt: '#7f9e8f', pants: '#3f4d5c', hair: '#c9c5bd', height: 1.6 }],
    // 中轴步道南端（近大门）：护理员陪同老人（离环路 2.5m，不触发车辆礼让刹车）
    [[2.5, 0, 82.0], -0.5, { role: 'elder', shirt: '#b39b8c', pants: '#4a4f5a', hair: '#cfc9bf', height: 1.6 }],
    [[2.9, 0, 80.9], 2.0, { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.66 }],
    // 门球场边观赛
    [[23.6, 0, 55.1], 0.5, { role: 'elder', shirt: '#8e9ab5', pants: '#465062', hair: '#c9c5bd', height: 1.64 }],
    [[24.8, 0, 55.3], 0.42, { role: 'elder', shirt: '#a39a7c', pants: '#4b5560', hair: '#d6d0c6', height: 1.6 }],
    // 水景边观鱼
    [[1.6, 0, 39.6], 1.73, { role: 'elder', shirt: '#9d8fa8', pants: '#444f5e', hair: '#b7b5af', height: 1.6 }],
    [[2.4, 0, 41.0], 1.4, { role: 'elder', shirt: '#7d94a3', pants: '#3f4c59', hair: '#8d8378', height: 1.58 }],
    // 园艺疗愈园南侧：护理员陪老人看花圃
    [[-53.4, 0, 27.3], Math.PI, { role: 'nurse', shirt: '#85cbd0', pants: '#3f5563', hair: '#3a312c', height: 1.68 }],
    [[-52.2, 0, 27.5], 2.6, { role: 'elder', shirt: '#b0897d', pants: '#4d4457', hair: '#d6d0c6', height: 1.58 }],
  ]
  for (const [position, rotation, options] of standing) peopleSystem.addStanding(position, rotation, options)

  // ── V3.1.1 统一空间占用管理：固定设施优先，可移动装饰通过候选位置避让 ──
  // 廊下长椅（旧式 2.2×0.6m，旋转 90° 后面宽沿 Z、进深沿 X）纳入占用登记，避免被后续装饰压占
  for (const b of anchors.corridorBenches || []) {
    placement.register(b, {
      type: 'bench', zone: 'outdoor', clearance: 0.2, fixed: true,
      bounds: new THREE.Box3(
        new THREE.Vector3(b.position.x - 0.35, 0, b.position.z - 1.1),
        new THREE.Vector3(b.position.x + 0.35, 1.0, b.position.z + 1.1),
      ),
    })
  }
  if (anchors.pond) placement.register(anchors.pond, { type: 'water', zone: 'outdoor', clearance: 0.35, fixed: true })
  if (anchors.pavilion) placement.register(anchors.pavilion, {
    type: 'pavilion', zone: 'outdoor', clearance: 0.3, fixed: true,
    bounds: new THREE.Box3(new THREE.Vector3(-8.7, 0, 24.3), new THREE.Vector3(-3.3, 4.5, 29.7)),
  })
  if (anchors.restPergola) placement.register(anchors.restPergola, {
    type: 'pergola', zone: 'outdoor', clearance: 0.3, fixed: true,
    bounds: new THREE.Box3(new THREE.Vector3(-25.8, 0, 29.3), new THREE.Vector3(-22.2, 3.2, 34.7)),
  })
  // 树木按树干/树池占地注册，不用整个树冠包围盒（避免误判）
  for (const t of anchors.trees) {
    const p = t.position
    placement.register(t, {
      type: 'tree', zone: 'outdoor', clearance: 0.2, fixed: true,
      bounds: new THREE.Box3(
        new THREE.Vector3(p.x - 0.45, 0, p.z - 0.45),
        new THREE.Vector3(p.x + 0.45, 3.2, p.z + 0.45),
      ),
    })
  }

  const offsets = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]
  const groundValidate = (o) => groundSystem.snapToGround(o, { zone: 'outdoor', referenceY: 0 })
  // 长椅限定在「中央疗愈花园环形步道休闲带」内：沿环道角度微调 + 半径外扩，
  // 保证既能避开水池/花坛/树，又不跑到消防通道或建筑用地上。
  const benchCandidates = (o) => {
    const dx = o.x, dz = o.z - 32
    const r = Math.hypot(dx, dz) || 14.6
    const a0 = Math.atan2(dz, dx)
    const out = []
    for (const da of [0, 0.12, -0.12, 0.24, -0.24, 0.36, -0.36, 0.5, -0.5, 0.7, -0.7, 0.9, -0.9]) {
      for (const rr of [r, r + 1.4, r + 2.6]) {
        out.push(new THREE.Vector3(rr * Math.cos(a0 + da), o.y, 32 + rr * Math.sin(a0 + da)))
      }
    }
    return out
  }
  for (const [list, type, clearance] of [
    [anchors.flowerBeds, 'flowerbed', 0.15],
    [anchors.benches, 'bench', 0.2],
  ]) {
    for (const obj of list) {
      const o = obj.position.clone()
      const candidates = type === 'bench'
        ? benchCandidates(o)
        : offsets.map(([dx, dz]) => new THREE.Vector3(o.x + dx, o.y, o.z + dz))
      const ok = placement.tryPlace(obj, candidates, {
        type, zone: 'outdoor', clearance, fixed: true, validate: groundValidate,
      })
      if (!ok) {
        // 不通过隐藏/删除异常模型掩盖问题：记录到冲突报告，保留原位
        console.warn(`[placement] ${type} 未找到无冲突位置，保留原位并记入报告：${obj.name}`)
        placement.register(obj, { type, zone: 'outdoor', clearance, fixed: true })
      }
    }
  }
  // 轮椅（含已绑定的坐姿老人）从水池内移到合法陆地，并纳入空间占用登记
  const chairCandidates = [
    [0, 33], [2, 30], [-2, 30], [0, 27], [3, 36], [-3, 36], [6, 26], [-6, 36],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z))
  if (!placement.tryPlace(chair, chairCandidates, {
    type: 'wheelchair', zone: 'outdoor', clearance: 0.3, fixed: true, validate: groundValidate,
  })) {
    console.warn('[placement] 轮椅未找到无冲突位置，保留原位并记入报告')
    placement.register(chair, { type: 'wheelchair', zone: 'outdoor', clearance: 0.3, fixed: true })
  }

  const placementReport = placement.audit()
  if (placementReport.length && import.meta.env?.DEV) console.table(placementReport)

  // ── V3.1.2 动态车辆：沿真实机动车道闭环行驶，复用原有渲染循环 ──
  const traffic = new TrafficSystem(root, groundSystem)
  for (const mesh of anchors.roadSurfaces) groundSystem.register(mesh, 'vehicle-road')
  traffic.addRoute('ring-inner', buildLanePoints(ROADS[0].width / 4), { speedLimit: 3.5 })
  // 外环车道中心相对中心线内收（1.365 而非 1.75），给角部转弯的车身四角留出路缘余量
  traffic.addRoute('ring-outer', buildLanePoints(-ROADS[0].width / 4 * 0.78), { speedLimit: 3.5 })

  const carSpecs = [
    { name: 'white-car-1', body: '#eef2f6', roof: '#dde6ee', route: 'ring-inner', progress: 0.08, maxSpeed: 3.2 },
    { name: 'silver-car', body: '#a9b5c1', roof: '#98a6b4', route: 'ring-inner', progress: 0.55, maxSpeed: 3.6 },
    { name: 'white-car-2', body: '#f2f4f7', roof: '#e3e9ef', route: 'ring-inner', progress: 0.82, maxSpeed: 3.3 },
    { name: 'dark-suv', body: '#2f3a48', roof: '#28313d', route: 'ring-outer', progress: 0.25, maxSpeed: 3.1, length: 4.8, width: 1.95 },
    { name: 'campus-shuttle', body: '#e8f1f5', roof: '#cfe2ee', route: 'ring-outer', progress: 0.72, maxSpeed: 3.0, bus: true, length: 5.4, width: 2.05 },
  ]
  const headlights = []
  for (const spec of carSpecs) {
    const car = createCar(spec)
    headlights.push(...car.headlights)
    traffic.addVehicle(car.root, spec.route, {
      progress: spec.progress,
      maxSpeed: spec.maxSpeed,
      length: car.length,
      width: car.width,
      wheels: car.wheels,
      wheelRadius: WHEEL_RADIUS,
      minGap: 3,
    })
  }

  const pedestrians = [...peopleSystem.people.map((p) => p.human.root), ...seatedRoots, chair]
  traffic.setPedestrians(pedestrians)
  traffic.setOccupancyValidator(makeOccupancyValidator({ guard: vegetationGuard, traffic, pedestrians }))

  const routeAudit = auditRoutes(traffic)
  const vegetationAudit = auditVegetation(vegetationGuard)
  const trafficReport = {
    vehicles: traffic.vehicles.length,
    routes: routeAudit,
    routeOutOfBounds: routeAudit.reduce((n, r) => n + r.outOfBounds, 0),
    vehicleCollisions: 0,
    pedestrianCollisions: 0,
    laps: 0,
  }
  const vegetationReport = {
    ...vegetationStats,
    audit: vegetationAudit,
    zones: {
      roads: vegetationGuard.roads.length,
      rectangles: vegetationGuard.rectangles.length,
      circles: vegetationGuard.circles.length,
      polygons: vegetationGuard.polygons.length,
      grassAreas: vegetationGuard.grassAreas.length,
    },
    abnormalLeafTransforms: 0,
    duplicateModels: 0,
  }

  const world = {
    root, entries, labels, walkers: [], peopleSystem,
    groundSystem, placement, structureManagers, anchors, placementReport, seatedRoots,
    vegetationGuard, vegetationReport, traffic, trafficReport, headlights,
    siteLayout: { ROADS, WALKWAYS, GARDEN_RING, RECT_ZONES, CIRCLE_ZONES, GRASS_AREAS },
  }
  // 纯叠加真实度增强（PBR 材质 + 高精度细节）；不改 world 既有字段与拾取链
  try { world.__realism = enhanceCommunity(world, data) } catch (e) { console.warn('[realism] skipped:', e) }
  return world
}
