import * as THREE from 'three'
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

function tree(parent, x, z, size = 1) {
  cyl(parent, 0.26 * size, 3.2 * size, x, 1.6 * size, z, '#4b3c2c')
  const crownColor = ['#337862', '#2b6350', '#3f8a6b'][Math.floor((x * 7 + z * 3) % 3 + 3) % 3]
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1 * size, 1), mat(crownColor))
  crown.position.set(x, 4.1 * size, z)
  crown.scale.set(1, 1.15, 1)
  crown.castShadow = true
  parent.add(crown)
  const crown2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5 * size, 1), mat(crownColor))
  crown2.position.set(x + 0.9 * size, 3.2 * size, z - 0.6 * size)
  crown2.castShadow = true
  parent.add(crown2)
}

function shrub(parent, x, z, r = 0.8, color = '#316653') {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(color))
  m.position.set(x, r * 0.75, z)
  m.scale.y = 0.75
  m.castShadow = true
  parent.add(m)
  return m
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
}

function lamp(parent, x, z) {
  cyl(parent, 0.09, 4.2, x, 2.1, z, '#5a6478')
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mat('#f4e6c8', { emissive: '#f4e6c8', emissiveIntensity: 0.6 }))
  head.position.set(x, 4.35, z)
  parent.add(head)
}

// 风雨连廊（沿 Z 轴）
function pergola(parent, cx, cz, length) {
  const width = 5
  const height = 3.0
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
    bench(parent, cx - 1.4, cz + i, Math.PI / 2)
  }
}

// -------------------------------------------------- 场地
function buildSite(root) {
  const ground = plate(root, 320, 300, 0, -0.06, 4, '#313f57')
  ground.receiveShadow = true
  plate(root, 244, 224, 0, 0, 4, '#384e49')

  // 环路
  for (const [w, d, x, z] of [[196, 7, 0, -80], [196, 7, 0, 88], [7, 168, -98, 4], [7, 168, 98, 4]]) {
    plate(root, w, d, x, 0.02, z, '#3d4a66')
  }
  // 中轴步道（避开中央疗愈花园）
  plate(root, 7, 50, 0, 0.035, -13, '#4f4a79')
  plate(root, 7, 34, 0, 0.035, 69, '#4f4a79')
  // 东西向连接步道
  plate(root, 150, 4, 0, 0.035, -30, '#4f4a79')
  plate(root, 150, 4, 0, 0.035, 8, '#4f4a79')

  // 风雨连廊：服务中心 ↔ 花园 ↔ 大门
  pergola(root, 0, -26, 34)
  pergola(root, 0, 66, 26)

  // 中央疗愈花园（环形步道）
  const ring = new THREE.Mesh(new THREE.RingGeometry(13, 16.2, 56), mat('#4f4a79'))
  ring.rotation.x = -Math.PI / 2
  ring.position.set(0, 0.04, 32)
  ring.receiveShadow = true
  root.add(ring)
  plate(root, 26, 26, 0, 0.045, 32, '#314f4b')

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

  // 花园长椅与花境
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    bench(root, Math.cos(a) * 14.6, 32 + Math.sin(a) * 14.6, -a + Math.PI / 2)
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3
    shrub(root, Math.cos(a) * 18.2, 32 + Math.sin(a) * 18.2, 0.75, i % 2 ? '#316653' : '#3b7a63')
  }
  // 花坛
  for (const [x, z] of [[-12, 32], [5, 22], [12.5, 30], [-2, 44]]) {
    box(root, 3.2, 0.35, 3.2, x, 0.18, z, '#3c4263')
    box(root, 2.8, 0.2, 2.8, x, 0.36, z, '#1d3b34')
    for (let k = 0; k < 4; k++) {
      const flower = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), mat(['#e7a1a1', '#e8c98c', '#c8a9d6'][k % 3]))
      flower.position.set(x - 0.9 + (k % 2) * 1.8, 0.5, z - 0.9 + Math.floor(k / 2) * 1.8)
      root.add(flower)
    }
  }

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

  // 绿化
  for (let x = -96; x <= 96; x += 11) {
    tree(root, x, -88, 1.0)
    if (x < -14 || x > 14) tree(root, x, 92, 0.95)
  }
  for (let z = -70; z <= 70; z += 12) {
    tree(root, -95, z, 0.85)
    tree(root, 95, z, 0.85)
  }
  for (const [x, z, s] of [
    [-25, -32, 0.9], [25, -32, 0.9], [-25, -3, 0.9], [25, -3, 0.9],
    [-33, 10, 0.8], [33, 10, 0.8], [-33, 46, 0.8], [33, 46, 0.8],
    [-14, 52, 0.85], [14, 52, 0.85], [-68, 12, 0.85], [68, 12, 0.85],
    [-64, 84, 0.8], [64, 66, 0.8], [-38, 82, 0.8], [24, 68, 0.8],
    [0, 16, 0.75], [0, 48, 0.75],
  ]) tree(root, x, z, s)

  // 绿篱
  for (const [w, d, x, z] of [[40, 1.2, -50, 4], [40, 1.2, 50, 4], [34, 1.2, -50, 48], [34, 1.2, 50, 48]]) {
    box(root, w, 1.0, d, x, 0.5, z, '#2c5a47')
  }

  // 社区里的人
  const people = [
    [0, 58, '#8a9aa8'], [0, 46, '#c08f8a'], [-2, 20, '#8a9aa8'], [3, 26, '#b0946f'],
    [-33, 4, '#8a9aa8'], [33, 4, '#9a8fae'], [-50, 42, '#c08f8a'], [50, 42, '#8a9aa8'],
    [8, 70, '#9a8fae'], [-8, 74, '#b0946f'], [12, 32, '#8a9aa8'], [-4, 34, '#c08f8a'],
    [46, 48, '#8a9aa8'], [-46, 48, '#9a8fae'], [70, 60, '#b0946f'], [-70, 60, '#8a9aa8'],
  ]
  for (const [x, z, c] of people) person(root, x, z, c)
}

// -------------------------------------------------- 楼栋
function buildBuilding(b, campus) {
  const group = new THREE.Group()
  group.position.set(b.x, 0, b.z)
  // 注意：这里只放 id，不放 kind。构件通过父级继承楼层信息，避免整栋楼“吃掉”楼层命中。
  group.userData = { id: b.id }

  const fh = campus.floorHeight
  const floorGroups = []
  // 暮色场景下用暖色玻璃表现室内灯光，避免整栋楼像一块冷白体块
  const glassColor = '#ffd79e'
  const glassOpts = { metalness: 0.2, roughness: 0.32, emissive: '#ffb45c', emissiveIntensity: 0.32 }

  // 基座（属于楼栋，不属于任何楼层）
  // 基座必须低于 1F 房间地板（顶面 0.5），否则剖切时会盖住地板、产生穿模
  box(group, b.width + 3.2, 0.26, b.depth + 3.2, 0, 0.13, 0, '#2f3550').userData = { kind: 'building', id: b.id }
  box(group, b.width + 1.2, 0.1, b.depth + 1.2, 0, 0.31, 0, '#3a4160').userData = { kind: 'building', id: b.id }

  const tag = (mesh, floor) => {
    mesh.userData = { kind: 'floor', id: b.id, floor }
    return mesh
  }

  for (let f = 1; f <= b.floors; f++) {
    const fg = new THREE.Group()
    fg.position.y = (f - 1) * fh
    // 整层所有构件（楼板、墙、玻璃、阳台、花箱…）默认继承楼层信息
    fg.userData = { kind: 'floor', id: b.id, floor: f }
    group.add(fg)
    floorGroups.push({ index: f, group: fg, baseY: (f - 1) * fh })

    // 楼板（可点击进入楼层）
    tag(box(fg, b.width, 0.32, b.depth, 0, 0.16, 0, '#eae3d5'), f)

    const wallH = fh - 0.4
    for (const s of [-1, 1]) {
      // 前后立面
      tag(box(fg, b.width, wallH, 0.34, 0, wallH / 2 + 0.32, s * b.depth / 2, b.color), f)
      box(fg, b.width - 1.4, wallH * 0.5, 0.1, 0, wallH * 0.58 + 0.32, s * (b.depth / 2 + 0.2), glassColor, glassOpts)
      const count = Math.max(3, Math.round(b.width / 3.4))
      for (let i = 0; i <= count; i++) {
        const x = -b.width / 2 + (b.width / count) * i
        box(fg, 0.15, wallH * 0.62, 0.16, x, wallH * 0.58 + 0.32, s * (b.depth / 2 + 0.26), '#ded7c8')
      }
      // 侧面
      tag(box(fg, 0.34, wallH, b.depth, s * b.width / 2, wallH / 2 + 0.32, 0, b.color), f)
      box(fg, 0.1, wallH * 0.42, b.depth - 1.6, s * (b.width / 2 + 0.2), wallH * 0.62 + 0.32, 0, glassColor, glassOpts)
    }

    // 阳台（公寓南立面，每间一个）
    if (b.balcony) {
      const usable = b.width - 8
      const roomW = usable / b.perSide
      for (let i = 0; i < b.perSide; i++) {
        const x = -usable / 2 + roomW / 2 + i * roomW
        const z = b.depth / 2 + 0.9
        box(fg, roomW - 1.1, 0.14, 1.6, x, 0.45, z, '#3a4160')
        box(fg, roomW - 1.1, 0.08, 0.08, x, 1.12, z + 0.78, '#7a5a3e')
        box(fg, roomW - 1.1, 0.08, 0.08, x, 1.42, z + 0.78, '#7a5a3e')
        for (let k = 0; k < 4; k++) {
          const px = x - (roomW - 1.1) / 2 + 0.2 + k * ((roomW - 1.5) / 3)
          box(fg, 0.06, 1.0, 0.06, px, 0.95, z + 0.78, '#6d5236')
        }
        box(fg, 0.5, 0.4, 0.5, x + (roomW - 1.6) / 2, 0.75, z + 0.4, '#7a5a3e')
        shrub(fg, x + (roomW - 1.6) / 2, z + 0.4, 0.32, '#2e6b56')
      }
    }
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

  return { group, floorGroups, roof, height: H, center: new THREE.Vector3(b.x, 0, b.z) }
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

  buildSite(root)

  const entries = new Map()
  for (const b of data.buildings) {
    const entry = buildBuilding(b, data.campus)
    root.add(entry.group)
    entries.set(b.id, entry)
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

  // 小人活动：园区内缓缓行走
  const walkers = []
  const walkerSpecs = [
    { cx: 0, cz: -30, r: 20, speed: 0.7, phase: 0.0, dir: 1, color: '#8a9aa8' },
    { cx: 0, cz: -30, r: 12, speed: 0.45, phase: 2.2, dir: -1, color: '#c08f8a' },
    { cx: -42, cz: 34, r: 16, speed: 0.65, phase: 4.2, dir: 1, color: '#8a9aa8' },
    { cx: 42, cz: 34, r: 16, speed: 0.6, phase: 1.4, dir: -1, color: '#b0946f' },
    { cx: -20, cz: 62, r: 11, speed: 0.5, phase: 3.4, dir: 1, color: '#9a8fae' },
  ]
  for (const s of walkerSpecs) {
    const wg = new THREE.Group()
    const personGroup = person(wg, 0, 0, s.color)
    wg.userData = { kind: 'person' }
    wg.position.set(s.cx, 0, s.cz)
    root.add(wg)
    walkers.push({ g: wg, person: personGroup, spec: s })
  }

  const world = { root, entries, labels, walkers }
  // 纯叠加真实度增强（PBR 材质 + 高精度细节）；不改 world 既有字段与拾取链
  try { world.__realism = enhanceCommunity(world, data) } catch (e) { console.warn('[realism] skipped:', e) }
  return world
}
