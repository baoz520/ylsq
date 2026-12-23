// ------------------------------------------------------------------
// realismDetails.js
// 高精度场景细节（纯叠加增强，依据技能包：程序化建模工作流 /
// Three.js 3D网页 / Three.js高性能3D / 资产优化与游戏就绪 / Blender灯光设计）
//
// 【功能保护契约】—— 这是本模块的硬约束
// 1. 不删除、不移动、不缩放、不重命名任何原有 mesh。
// 2. 不修改原有 mesh 的 userData（拾取链 findMeta 依赖它）。
// 3. 所有新增构件 raycast 置空，完全不参与拾取 → 命中行为与增强前一致。
// 4. 不触碰 createCommunity 的返回结构：{ root, entries, labels, walkers }。
// 5. 不改动 buildFloorDetail / getRoomColor 的房间图层着色逻辑；
//    detailGroup 不在 root 内，房间动态色不受影响。
// 6. 材质替换仅针对程序化固定色表面，保留原 emissive / transparent / side /
//    opacity，玻璃发光、水景透明、屋顶双面等视觉语义不丢失。
// 7. 全部几何带可复现种子；Node 端（无 DOM）材质自动降级为纯色，不抛错。
// ------------------------------------------------------------------
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { surface, makeRng, hashSeed, materialStats, applySurfaceToMaterial } from './realismMaterials.js'

export { materialStats }

// 新增构件一律不参与射线拾取，保持原有命中链
const NO_PICK = () => {}
// 共享几何：降低几何内存与 draw call（资产优化技能：重复几何复用）
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1)
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 12)
const UNIT_ICO = new THREE.IcosahedronGeometry(0.5, 1) // 20*4=80 面，兼顾叶簇轮廓与面数预算

function addMesh(parent, geo, material, x, y, z, opts = {}) {
  const m = new THREE.Mesh(geo, material)
  m.position.set(x, y, z)
  if (opts.rot) m.rotation.set(opts.rot[0] || 0, opts.rot[1] || 0, opts.rot[2] || 0)
  if (opts.scale) m.scale.set(opts.scale[0], opts.scale[1], opts.scale[2])
  m.castShadow = opts.castShadow !== false
  m.receiveShadow = opts.receiveShadow !== false
  m.raycast = NO_PICK
  m.__ylsqDeco = true // 标记为可合批的纯装饰构件（绝不触及 userData）
  parent.add(m)
  return m
}
function dBox(parent, w, h, d, x, y, z, material, opts) {
  return addMesh(parent, UNIT_BOX, material, x, y, z, { ...opts, scale: [w, h, d] })
}
function dCyl(parent, r, h, x, y, z, material, opts) {
  return addMesh(parent, UNIT_CYL, material, x, y, z, { ...opts, scale: [r * 2, h, r * 2] })
}
function dIco(parent, r, x, y, z, material, opts) {
  return addMesh(parent, UNIT_ICO, material, x, y, z, { ...opts, scale: [r * 2, r * 2, r * 2] })
}

// 半透明接触阴影贴片（提升「落地感」，不参与拾取、不投影）
const SHADOW_MAT = new THREE.MeshBasicMaterial({
  color: '#080e1c', transparent: true, opacity: 0.2, depthWrite: false,
})
function groundShadow(parent, x, z, rx, rz, y = 0.075) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 20), SHADOW_MAT)
  m.rotation.x = -Math.PI / 2
  m.scale.set(rx, rz, 1)
  m.position.set(x, y, z)
  m.raycast = NO_PICK
  m.castShadow = false
  m.receiveShadow = false
  m.__ylsqDeco = true
  parent.add(m)
}

// -------------------------------------------------- 1) 表面材质升级
// 按原有固定色映射到 PBR 表面；灰度贴图与 color 相乘，完整保留既有配色。
const COLOR_KIND = {
  '#313f57': 'concrete', '#3a4160': 'concrete', '#2f3550': 'concrete',
  '#343a58': 'concrete', '#454d6e': 'concrete', '#2a3454': 'concrete',
  '#3b4772': 'wall', '#37426a': 'wall', '#3a4770': 'wall',
  '#3c4263': 'stone', '#514a7b': 'stone', '#373c5c': 'pave',
  '#384e49': 'grass', '#314f4b': 'grass', '#2d4f43': 'grass',
  '#365b4c': 'grass', '#1d3b34': 'grass', '#33624f': 'grass',
  '#3d4a66': 'road', '#2b3550': 'road',
  '#4f4a79': 'pave',
  '#2f7488': 'water', '#4b5375': 'stone',
  '#2c5a47': 'foliage', '#2e6b56': 'foliage', '#316653': 'foliage',
  '#337862': 'foliage', '#2b6350': 'foliage', '#3f8a6b': 'foliage',
  '#3b7a63': 'foliage', '#377b60': 'foliage',
  '#4b3c2c': 'wood', '#6d5236': 'wood', '#7a5c3d': 'wood',
  '#5a4228': 'wood', '#5c4630': 'wood', '#6b5236': 'wood',
  '#26344a': 'roof', '#4a4f6b': 'roof', '#6d7c78': 'roof',
  '#a9b6ae': 'stone', '#eae3d5': 'stone', '#ded7c8': 'wall',
  '#ffd79e': 'glass',
  '#a9784f': 'wood', '#f4e6c8': 'glass',
}

function dynamicRepeat(geo) {
  const p = geo.parameters || {}
  if (geo.type !== 'PlaneGeometry') return null
  const w = p.width || 10, h = p.height || 10
  if (w < 20 && h < 20) return null
  const c = (v) => Math.max(1, Math.min(20, Math.round(v / 14)))
  return [c(w), c(h)]
}

function applySurfaceMaterials(root, buildings) {
  const wallColors = new Set(buildings.map((b) => (b.color || '').toLowerCase()))
  const roofColors = new Set(buildings.map((b) => (b.roofColor || '').toLowerCase()))
  let changed = 0
  const targets = []
  root.traverse((o) => { if (o.isMesh && o.material && o.material.color) targets.push(o) })
  for (const mesh of targets) {
    const hex = '#' + mesh.material.color.getHexString().toLowerCase()
    let kind = COLOR_KIND[hex]
    if (!kind && wallColors.has(hex)) kind = 'wall'
    if (!kind && roofColors.has(hex)) kind = 'roof'
    if (!kind) continue

    const old = mesh.material
    const repeat = dynamicRepeat(mesh.geometry) || undefined
    const opts = {}
    if (repeat) opts.repeat = repeat
    // 保留原视觉语义（发光/透明/双面/不透明度）
    if (old.emissive && old.emissive.getHex() !== 0) {
      opts.emissive = '#' + old.emissive.getHexString()
      opts.emissiveIntensity = old.emissiveIntensity ?? 0.3
    }
    if (old.transparent) {
      opts.transparent = true
      opts.opacity = old.opacity ?? 1
    }
    if (old.side != null && old.side !== THREE.FrontSide) opts.side = old.side
    if (old.roughness != null && kind === 'water') opts.roughness = old.roughness
    if (old.metalness != null && kind === 'water') opts.metalness = old.metalness

    mesh.material = surface(kind, hex, opts)
    changed++
  }
  return changed
}

// -------------------------------------------------- 2) 建筑外观细节
function addBuildingDetails(entry, b, campus, rng) {
  const { group, floorGroups, roof } = entry
  const fh = campus.floorHeight || 3.4
  const H = b.floors * fh

  // V3.1.1：整栋级外观装饰统一挂到 exterior 组，进入楼层剖切时整体隐藏。
  // 通高构件（H = b.floors * fh）一律不再生成到 group 上，
  // 分层角柱由 facadeV3.js 的 buildFacadeV3 在各 FloorGroup 内生成。
  const exterior = new THREE.Group()
  exterior.name = `building-${b.id}-exterior`
  exterior.userData = { kind: 'building', id: b.id, structureType: 'exterior' }
  group.add(exterior)
  const wallH = fh - 0.4
  const glassY = wallH * 0.58 + 0.32
  const count = Math.max(3, Math.round(b.width / 3.4))

  const frameMat = surface('wall', '#e6dfd0', { repeat: [1, 1] })
  const glassMat = surface('glass', '#ffd79e', {
    emissive: '#ffb45c', emissiveIntensity: 0.26, metalness: 0.26, roughness: 0.24,
  })
  const innerMat = surface('concrete', '#8e846f', { emissive: '#3a2c14', emissiveIntensity: 0.12 })
  const trimMat = surface('stone', '#cfc7b6')
  const metalMat = surface('concrete', '#8f98aa', { metalness: 0.55, roughness: 0.48 })
  const darkMat = surface('concrete', '#3a4160')
  const woodMat = surface('wood', '#6d5236')

  // —— 每层：分格窗（横梃 + 窗台 + 每格内暖光分块）、侧面同理 ——
  for (const fg of floorGroups) {
    const layer = fg.group
    for (const s of [-1, 1]) {
      const zf = s * (b.depth / 2 + 0.31)
      const zs = s * (b.width / 2 + 0.31)
      // 水平窗梃：把原有整条玻璃带分成上下两格
      dBox(layer, b.width - 1.2, 0.09, 0.1, 0, glassY, zf, frameMat)
      // 窗台
      dBox(layer, b.width - 0.9, 0.12, 0.26, 0, glassY - wallH * 0.25 - 0.06, zf, trimMat)
      // 窗顶压条
      dBox(layer, b.width - 0.9, 0.1, 0.22, 0, glassY + wallH * 0.25 + 0.04, zf, trimMat)
      // 每格内暖光分块（室内纵深错觉）
      for (let i = 0; i < count; i++) {
        const x = -b.width / 2 + (b.width / count) * i + b.width / count / 2
        const gw = b.width / count - 0.42
        dBox(layer, gw, wallH * 0.2, 0.04, x, glassY + wallH * 0.13, zf + s * 0.015, glassMat, { castShadow: false })
        dBox(layer, gw, wallH * 0.18, 0.03, x, glassY - wallH * 0.13, zf + s * 0.012, innerMat, { castShadow: false })
      }
      // 侧面窗：横梃 + 竖梃
      dBox(layer, 0.1, 0.09, b.depth - 1.6, zs, glassY, 0, frameMat)
      dBox(layer, 0.2, 0.12, b.depth - 1.2, zs, glassY - wallH * 0.21, 0, trimMat)
      for (let i = 1; i < 3; i++) {
        dBox(layer, 0.09, wallH * 0.42, 0.1, zs, glassY, -b.depth / 2 + (b.depth / 3) * i, frameMat)
      }
    }
    // 层间腰线（外挑细线，增强楼层可读性）
    dBox(layer, b.width + 0.5, 0.1, b.depth + 0.5, 0, 0.34, 0, trimMat, { castShadow: false })
  }

  // —— 勒脚（整栋级，非通高）——
  // V3.1.1 修复：原「四角壁柱」是 0.6×H×0.6 的通高柱，挂在 buildingGroup 上，
  // 楼层剖切时 FloorGroup 隐藏而它仍可见，形成用户反馈的「四根残留高柱」。
  // facadeV3.js 已按楼层生成 0.48×fh×0.48 的分层角柱，故此处删除重复通高柱。
  // 同理删除通高雨水管（H - 0.5），V3 立面已有竖向装饰翼墙。
  dBox(exterior, b.width + 1.0, 0.36, b.depth + 1.0, 0, 0.42, 0, darkMat, { castShadow: false })

  // —— 空调外机（侧面，带格栅）：按楼层分段，挂到对应 FloorGroup ——
  for (let f = 1; f <= Math.min(b.floors, 3); f++) {
    const layer = floorGroups[f - 1]?.group
    if (!layer) continue
    const y = 1.55
    for (const sx of [-1, 1]) {
      const x = sx * (b.width / 2 + 0.5)
      const z = f % 2 ? -b.depth / 4 : b.depth / 4
      dBox(layer, 0.42, 0.62, 0.9, x, y, z, metalMat)
      for (let k = 0; k < 4; k++) {
        dBox(layer, 0.03, 0.42, 0.06, x + sx * 0.22, y, z - 0.3 + k * 0.2, darkMat, { castShadow: false })
      }
    }
  }

  // —— 屋顶：女儿墙压顶 + 设备机房 + 排风管 + 太阳能板 ——
  const roofY = H + 0.3
  for (const s of [-1, 1]) {
    dBox(roof, b.width + 2.8, 0.28, 0.24, 0, 0.42, s * (b.depth / 2 + 1.25), trimMat)
    dBox(roof, 0.24, 0.28, b.depth + 2.8, s * (b.width / 2 + 1.25), 0.42, 0, trimMat)
  }
  dBox(roof, 4.2, 1.5, 3.0, -b.width / 4, 1.15, -b.depth / 5, metalMat)
  dBox(roof, 4.4, 0.16, 3.2, -b.width / 4, 1.96, -b.depth / 5, darkMat)
  for (let i = 0; i < 2; i++) {
    dCyl(roof, 0.32, 1.0, b.width / 4 + i * 1.5, 0.8, -b.depth / 5, metalMat)
    dBox(roof, 0.9, 0.14, 0.9, b.width / 4 + i * 1.5, 1.34, -b.depth / 5, darkMat)
  }
  if (b.floors >= 2) {
    for (let i = 0; i < 3; i++) {
      dBox(roof, 2.6, 0.08, 1.5, -b.width / 5 + i * 2.8, 0.62, b.depth / 3,
        surface('glass', '#2b3f63', { metalness: 0.6, roughness: 0.22 }),
        { rot: [-0.28, 0, 0] })
    }
  }

  // —— 入口：门扇分格、门楣灯、台阶、无障碍扶手、门牌边框 ——
  const ez = b.depth / 2
  dBox(exterior, 6.2, 2.7, 0.12, 0, 1.35, ez + 0.2, glassMat)
  for (const x of [-3.1, 0, 3.1]) dBox(exterior, 0.12, 2.7, 0.16, x, 1.35, ez + 0.27, frameMat)
  dBox(exterior, 6.3, 0.14, 0.18, 0, 2.72, ez + 0.27, trimMat)
  dBox(exterior, 1.0, 0.12, 0.12, 0, 2.45, ez + 0.34,
    surface('glass', '#fff0c8', { emissive: '#ffd88a', emissiveIntensity: 0.85 }), { castShadow: false })
  for (let k = 0; k < 3; k++) {
    dBox(exterior, 8.4 - k * 0.6, 0.14, 0.5 + k * 0.42, 0, 0.12 + k * 0.06, ez + 2.0 + k * 0.42, trimMat)
  }
  for (const sx of [-1, 1]) {
    dCyl(exterior, 0.045, 0.95, sx * 4.4, 0.6, ez + 1.9, metalMat)
    dCyl(exterior, 0.045, 0.95, sx * 4.4, 0.6, ez + 3.1, metalMat)
    dBox(exterior, 0.06, 0.06, 1.25, sx * 4.4, 1.06, ez + 2.5, metalMat)
  }
  dBox(exterior, 4.0, 0.94, 0.06, 0, 4.15, ez + 0.28, darkMat, { castShadow: false })
  dBox(exterior, 3.7, 0.74, 0.07, 0, 4.15, ez + 0.32, frameMat, { castShadow: false })
  groundShadow(exterior, 0, ez + 2.4, 6.2, 2.6, 0.078)

  return exterior
}

// -------------------------------------------------- 3) 场地细节
function dashedMarkings(root) {
  const mat = surface('pave', '#e3e8f2', { roughness: 0.9 })
  const items = []
  const push = (x, z, w, d, ry) => items.push([x, z, w, d, ry])
  // 环路中心虚线
  for (const z of [-80, 88]) for (let x = -90; x <= 90; x += 9) push(x, z, 4.2, 0.22, 0)
  for (const x of [-98, 98]) for (let z = -74; z <= 82; z += 9) push(x, z, 4.2, 0.22, Math.PI / 2)
  // 大门人行横道
  for (let i = -3; i <= 3; i++) push(i * 1.5, 82.5, 0.9, 3.4, 0)
  const im = new THREE.InstancedMesh(UNIT_BOX, mat, items.length)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3()
  const axis = new THREE.Vector3(0, 1, 0)
  items.forEach(([x, z, w, d, ry], i) => {
    q.setFromAxisAngle(axis, ry); v.set(x, 0.065, z); s.set(w, 0.02, d)
    m4.compose(v, q, s); im.setMatrixAt(i, m4)
  })
  im.instanceMatrix.needsUpdate = true
  im.castShadow = false
  im.receiveShadow = true
  im.raycast = NO_PICK
  root.add(im)

  // 路缘石（环路两侧）
  const curb = surface('stone', '#9aa3b5')
  for (const z of [-76.2, -83.8, 84.2, 91.8]) dBox(root, 196, 0.16, 0.34, 0, 0.09, z, curb, { castShadow: false })
  for (const x of [-101.8, -94.2, 94.2, 101.8]) dBox(root, 0.34, 0.16, 168, x, 0.09, 4, curb, { castShadow: false })
  return items.length
}

function enhanceTrees(root, rng) {
  const crowns = []
  root.traverse((o) => {
    if (!o.isMesh || o.geometry?.type !== 'IcosahedronGeometry') return
    const p = o.geometry.parameters || {}
    if (p.detail === 1 && p.radius > 1.4 && Math.abs(o.scale.y - 1.15) < 0.02) crowns.push(o)
  })
  const foliageColors = ['#2f6f57', '#35795f', '#2c6650', '#3c8468', '#317055']
  let n = 0
  for (const crown of crowns) {
    const parent = crown.parent
    const { x, z } = crown.position
    const size = crown.geometry.parameters.radius / 2.1
    const y = crown.position.y
    const fm = surface('foliage', foliageColors[Math.floor(rng() * foliageColors.length)], { repeat: [2, 2] })
    const trunkMat = surface('wood', '#4b3c2c')
    // 多层错落叶团，替代单一低模球
    dIco(parent, 1.55 * size, x - 1.15 * size, y + 0.55 * size, z + 0.5 * size, fm, { scale: undefined })
    dIco(parent, 1.35 * size, x + 1.25 * size, y + 0.35 * size, z - 0.45 * size, fm)
    dIco(parent, 1.1 * size, x + 0.15 * size, y + 1.5 * size, z - 0.2 * size, fm)
    // 分枝
    for (const [dx, dz, rot] of [[-0.8, 0.4, -0.5], [0.85, -0.35, 0.5]]) {
      dCyl(parent, 0.09 * size, 1.5 * size, x + dx * size, y - 1.0 * size, z + dz * size, trunkMat,
        { rot: [0, 0, rot] })
    }
    // 树池 + 接触阴影
    dCyl(parent, 0.95 * size, 0.12, x, 0.06, z, surface('stone', '#6c6a63'), { castShadow: false })
    groundShadow(parent, x, z, 2.5 * size, 2.1 * size, 0.078)
    n++
  }
  return n
}

function enhancePeople(root, rng) {
  const people = []
  root.traverse((o) => { if (o.isGroup && Array.isArray(o.userData?.legs)) people.push(o) })
  let n = 0
  for (const g of people) {
    const scale = 1
    const cloth = surface('concrete', g.children[0]?.material?.color
      ? '#' + g.children[0].material.color.getHexString() : '#8a9aa8', { roughness: 0.85 })
    const hairMat = surface('concrete', rng() > 0.5 ? '#3a312c' : '#51443a', { roughness: 0.9 })
    const shoeMat = surface('concrete', '#2b2f38', { roughness: 0.8 })
    const skinMat = surface('concrete', '#e2c3a6', { roughness: 0.7 })
    // 头发（覆盖头顶，不改变原 head 的 userData 与位置）
    dIco(g, 0.205 * scale, 0, 1.43 * scale, 0, hairMat, { castShadow: false })
    // 领口 / 肩线
    dCyl(g, 0.155 * scale, 0.1, 0, 1.06 * scale, 0, cloth, { castShadow: false })
    // 双手
    for (const sx of [-1, 1]) dIco(g, 0.07 * scale, sx * 0.255 * scale, 0.72 * scale, 0, skinMat, { castShadow: false })
    // 鞋
    for (const sx of [-1, 1]) dBox(g, 0.16 * scale, 0.09, 0.26 * scale, sx * 0.12 * scale, 0.055, 0.06, shoeMat, { castShadow: false })
    // 脚下接触阴影
    groundShadow(g, 0, 0, 0.34, 0.24, 0.02)
    n++
  }
  return n
}

function enhanceCars(root) {
  const cars = []
  root.traverse((o) => {
    if (!o.isMesh || o.geometry?.type !== 'BoxGeometry') return
    const p = o.geometry.parameters || {}
    if (Math.abs(p.width - 1.75) < 0.01 && Math.abs(p.height - 0.75) < 0.01 && Math.abs(p.depth - 3.9) < 0.01) cars.push(o)
  })
  const glassMat = surface('glass', '#9fb6c9', { metalness: 0.4, roughness: 0.2 })
  const tireMat = surface('concrete', '#22262e', { roughness: 0.9 })
  const lampMat = surface('glass', '#fff2cf', { emissive: '#ffd27a', emissiveIntensity: 0.8 })
  const tailMat = surface('glass', '#e8705f', { emissive: '#c02b1e', emissiveIntensity: 0.7 })
  let n = 0
  for (const car of cars) {
    const parent = car.parent
    const { x, z } = car.position
    // 四轮
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      dCyl(parent, 0.28, 0.16, x + sx * 0.86, 0.3, z + sz * 1.25, tireMat, { rot: [Math.PI / 2, 0, 0] })
    }
    // 前后风挡与侧窗
    dBox(parent, 1.5, 0.42, 0.06, x, 1.22, z + 0.92, glassMat, { rot: [-0.32, 0, 0], castShadow: false })
    dBox(parent, 1.5, 0.42, 0.06, x, 1.22, z - 0.92, glassMat, { rot: [0.32, 0, 0], castShadow: false })
    for (const sx of [-1, 1]) dBox(parent, 0.05, 0.38, 1.6, x + sx * 0.8, 1.2, z - 0.05, glassMat, { castShadow: false })
    // 前后灯
    for (const sx of [-1, 1]) {
      dBox(parent, 0.3, 0.14, 0.06, x + sx * 0.6, 0.62, z + 1.96, lampMat, { castShadow: false })
      dBox(parent, 0.3, 0.14, 0.06, x + sx * 0.6, 0.62, z - 1.96, tailMat, { castShadow: false })
    }
    groundShadow(parent, x, z, 1.25, 2.3, 0.14)
    n++
  }
  return n
}

function enhanceLampsAndBenches(root) {
  // 灯罩与底座（识别原有球形灯头及其柱体）
  const heads = []
  root.traverse((o) => {
    if (o.isMesh && o.geometry?.type === 'SphereGeometry') {
      const p = o.geometry.parameters || {}
      if (Math.abs(p.radius - 0.32) < 0.01) heads.push(o)
    }
  })
  const shadeMat = surface('concrete', '#5a6478', { metalness: 0.4, roughness: 0.55 })
  const glowMat = surface('glass', '#fff0cc', { emissive: '#ffdca0', emissiveIntensity: 0.7 })
  for (const h of heads) {
    const p = h.parent
    dCyl(p, 0.42, 0.12, h.position.x, h.position.y + 0.26, h.position.z, shadeMat, { castShadow: false })
    dBox(p, 0.5, 0.1, 0.5, h.position.x, h.position.y - 0.34, h.position.z, glowMat, { castShadow: false })
    dCyl(p, 0.2, 0.22, h.position.x, 0.11, h.position.z, shadeMat, { castShadow: false })
  }
  // 长椅靠背木条（识别原有座面板）
  const seats = []
  root.traverse((o) => {
    if (!o.isMesh || o.geometry?.type !== 'BoxGeometry') return
    const p = o.geometry.parameters || {}
    if (Math.abs(p.width - 2.2) < 0.01 && Math.abs(p.height - 0.55) < 0.01 && Math.abs(p.depth - 0.1) < 0.01) seats.push(o)
  })
  const woodMat = surface('wood', '#6d5236')
  for (const s of seats) {
    const p = s.parent
    for (let k = 0; k < 3; k++) dBox(p, 2.1, 0.07, 0.06, 0, 0.55 + k * 0.14, s.position.z - 0.02, woodMat, { castShadow: false })
  }
  return { lamps: heads.length, benches: seats.length }
}

function enhanceWaterAndGarden(root, rng) {
  // 水景涟漪 + 睡莲
  const rippleMat = new THREE.MeshBasicMaterial({ color: '#bfe4ee', transparent: true, opacity: 0.24, depthWrite: false })
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.2 + i * 1.25, 1.32 + i * 1.25, 40), rippleMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(8.5, 0.085 + i * 0.002, 38.5)
    ring.raycast = NO_PICK
    root.add(ring)
  }
  const lilyMat = surface('foliage', '#3f7a5d')
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2, r = 1.4 + rng() * 3.2
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.32 + rng() * 0.18, 12), lilyMat)
    l.rotation.x = -Math.PI / 2
    l.position.set(8.5 + Math.cos(a) * r, 0.09, 38.5 + Math.sin(a) * r)
    l.raycast = NO_PICK
    root.add(l)
  }
  // 花坛增加花簇（保持原花坛位置，只补密度）
  const flowerColors = ['#e7a1a1', '#e8c98c', '#c8a9d6', '#f2c2cf', '#f5dfa0']
  let flowers = 0
  for (const [fx, fz] of [[-12, 32], [5, 22], [12.5, 30], [-2, 44]]) {
    for (let k = 0; k < 9; k++) {
      const c = flowerColors[Math.floor(rng() * flowerColors.length)]
      dIco(root, 0.16 + rng() * 0.08, fx - 1.2 + rng() * 2.4, 0.48 + rng() * 0.12, fz - 1.2 + rng() * 2.4,
        surface('foliage', c), { castShadow: false })
      flowers++
    }
  }
  // 围墙压顶
  const capMat = surface('stone', '#4c587f')
  for (const s of [-1, 1]) {
    dBox(root, 1.25, 0.16, 92, s * 101, 1.86, 44, capMat, { castShadow: false })
    dBox(root, 1.25, 0.16, 80, s * 101, 1.86, -42, capMat, { castShadow: false })
  }
  dBox(root, 82, 0.16, 1.25, -60, 1.86, 92, capMat, { castShadow: false })
  dBox(root, 82, 0.16, 1.25, 60, 1.86, 92, capMat, { castShadow: false })
  return { flowers, ripples: 3, lilies: 7 }
}

/**
 * 静态装饰合批：按 (父级 + 材质 + 投影状态) 分组，把局部变换烘焙进几何后合并。
 * 依据《Three.js 3D网页》《资产优化与游戏就绪》：静态几何合并降 draw call。
 * 只处理本模块新增的 __ylsqDeco 构件，原有 mesh 一个不动。
 */
function batchDecorations(root) {
  const groups = new Map()
  root.traverse((o) => {
    if (!o.isMesh || o.__ylsqDeco !== true || o.isInstancedMesh) return
    const key = [o.parent.uuid, o.material.uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0].join('|')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(o)
  })
  let merged = 0, removed = 0
  for (const meshes of groups.values()) {
    if (meshes.length < 3) continue
    const geos = []
    for (const m of meshes) {
      m.updateMatrix()
      let g = m.geometry.clone()
      if (g.getIndex()) g = g.toNonIndexed()
      g.applyMatrix4(m.matrix)
      geos.push(g)
    }
    let mergedGeo
    try { mergedGeo = mergeGeometries(geos, false) } catch (_) { continue }
    if (!mergedGeo) continue
    const parent = meshes[0].parent
    const nm = new THREE.Mesh(mergedGeo, meshes[0].material)
    nm.castShadow = meshes[0].castShadow
    nm.receiveShadow = meshes[0].receiveShadow
    nm.raycast = NO_PICK
    nm.__ylsqDeco = false // 已合批，不再参与后续合批
    for (const m of meshes) { parent.remove(m); removed++ }
    parent.add(nm)
    merged++
  }
  return { groups: merged, removed, created: merged }
}

function addSiteDetails(root) {
  const rng = makeRng(hashSeed('ylsq-site-realism-v1'))
  const markings = dashedMarkings(root)
  const trees = enhanceTrees(root, rng)
  const people = enhancePeople(root, rng)
  const cars = enhanceCars(root)
  const lb = enhanceLampsAndBenches(root)
  const wg = enhanceWaterAndGarden(root, rng)
  return { markings, trees, people, cars, ...lb, ...wg }
}

// -------------------------------------------------- 4) 唯一对外入口
/**
 * 对 createCommunity 的产物做「纯叠加」真实度增强。
 * 返回统计信息供验收报告使用；不改动 world 的任何既有字段。
 */
export function enhanceCommunity(world, data) {
  const rng = makeRng(hashSeed('ylsq-building-realism-v1'))
  const materialsReplaced = applySurfaceMaterials(world.root, data.buildings)
  let buildingDetailMeshes = 0
  for (const b of data.buildings) {
    const entry = world.entries.get(b.id)
    if (!entry) continue
    const before = countMeshes(entry.group)
    const exterior = addBuildingDetails(entry, b, data.campus || { floorHeight: 3.4 }, rng)
    if (exterior) {
      entry.exterior = exterior
      world.structureManagers?.get(b.id)?.registerExterior(exterior)
    }
    buildingDetailMeshes += countMeshes(entry.group) - before
  }
  const site = addSiteDetails(world.root)
  const meshesBefore = countMeshes(world.root)
  const trisBefore = countTriangles(world.root)
  const batch = batchDecorations(world.root)
  const stats = {
    materialsReplaced,
    buildingDetailMeshes,
    site,
    batch: { ...batch, meshesBefore, meshesAfter: countMeshes(world.root), trianglesBefore: trisBefore, trianglesAfter: countTriangles(world.root) },
    textures: materialStats(),
    totalMeshes: countMeshes(world.root),
    totalTriangles: countTriangles(world.root),
  }
  return stats
}

function countMeshes(obj) {
  let n = 0
  obj.traverse((o) => { if (o.isMesh) n++ })
  return n
}
function countTriangles(obj) {
  let n = 0
  obj.traverse((o) => {
    if (!o.isMesh) return
    const geo = o.geometry
    if (!geo) return
    const idx = geo.getIndex()
    const per = idx ? idx.count / 3 : (geo.getAttribute('position')?.count || 0) / 3
    n += per * (o.isInstancedMesh ? o.count : 1)
  })
  return Math.round(n)
}

// -------------------------------------------------- 5) 楼层内景增强
// SceneView.rebuildDetail 是运行时才创建 detailGroup，createCommunity 阶段覆盖不到，
// 因此提供独立入口。纯叠加：不改任何原有 mesh 的几何/坐标/userData，新增构件不参与拾取。
// 楼层内景的固定色 → PBR 表面类型（房间地板为动态图层色，不在此表内）
const FLOOR_COLOR_KIND = {
  '#e7dfd0': 'pave', '#e9e2d4': 'pave', '#f2ede2': 'wall',
  '#e6ddcc': 'wood', '#d9d2c4': 'concrete', '#a9c6c0': 'concrete',
  '#c9b8a0': 'wood', '#c9a27a': 'wood', '#d6c6ae': 'wood',
  '#b7c6bd': 'concrete', '#b98f63': 'wood', '#8d9b96': 'concrete',
  '#e2c3a6': 'concrete', '#ffffff': 'stone', '#e74c3c': 'concrete',
}

// detailGroup 每次 rebuild 都会 dispose 自身 geometry，所以这里一律用独立几何，
// 不复用 UNIT_BOX 等共享几何；材质来自 surface 缓存，共享且不会被 dispose。
function floorBox(parent, w, h, d, x, y, z, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
  m.position.set(x, y, z)
  if (opts.rot) m.rotation.set(opts.rot[0] || 0, opts.rot[1] || 0, opts.rot[2] || 0)
  m.castShadow = opts.castShadow !== false
  m.receiveShadow = opts.receiveShadow !== false
  m.raycast = NO_PICK
  m.__ylsqDeco = true
  parent.add(m)
  return m
}

/** 给 updateRoomColors 动态创建的房间材质补表面质感（颜色/发光语义完全保留） */
export function enhanceRoomMaterial(material) {
  return applySurfaceToMaterial(material, 'pave', { repeat: [2, 2], bumpScale: 0.012 })
}

/**
 * 楼层剖切内景的真实度增强。
 * @param {THREE.Group} detailGroup buildFloorDetail 的返回值
 * @param {object} b 楼栋数据（含 width/depth/corridor/x/z）
 * @param {Array} rooms 本层房间数据
 */
export function enhanceFloorDetail(detailGroup, b, rooms = []) {
  if (!detailGroup) return { materials: 0, meshes: 0 }
  let materials = 0
  const before = countMeshes(detailGroup)

  // 1) 固定色构件升级为 PBR 表面（跳过房间地板：它的颜色由图层着色控制）
  const targets = []
  detailGroup.traverse((o) => {
    if (o.isMesh && o.material?.color && o.userData?.kind !== 'room' && !o.__ylsqDeco) targets.push(o)
  })
  for (const mesh of targets) {
    const hex = '#' + mesh.material.color.getHexString().toLowerCase()
    const kind = FLOOR_COLOR_KIND[hex]
    if (!kind) continue
    const old = mesh.material
    const opts = {}
    if (old.transparent) { opts.transparent = true; opts.opacity = old.opacity ?? 1 }
    if (old.emissive && old.emissive.getHex() !== 0) {
      opts.emissive = '#' + old.emissive.getHexString()
      opts.emissiveIntensity = old.emissiveIntensity ?? 0.3
    }
    mesh.material = surface(kind, hex, opts)
    materials++
  }

  const lineMat = surface('stone', '#d8cfbc', { repeat: [1, 1] })
  const trimMat = surface('stone', '#cfc7b6', { repeat: [1, 1] })
  const woodMat = surface('wood', '#b08a5e', { repeat: [1, 1] })
  const glassMat = surface('glass', '#ffd79e', {
    emissive: '#ffb45c', emissiveIntensity: 0.22, metalness: 0.24, roughness: 0.26,
  })
  const lampMat = surface('glass', '#f4e6c8', {
    emissive: '#ffd9a0', emissiveIntensity: 0.55, roughness: 0.3,
  })
  const clothMat = surface('concrete', '#efe6d6', { roughness: 0.94 })
  const plantMat = surface('foliage', '#3f8a6b')

  // 2) 走廊：导向线、横向步道标线、天花灯带、端部绿植
  const cz = b.corridor / 2 - 0.22
  for (const s of [-1, 1]) {
    floorBox(detailGroup, b.width - 2.6, 0.014, 0.05, 0, 0.402, s * cz, lineMat, { castShadow: false })
  }
  for (let x = -b.width / 2 + 3; x < b.width / 2 - 2; x += 4.2) {
    floorBox(detailGroup, 0.06, 0.012, b.corridor * 0.42, x, 0.402, 0, lineMat, { castShadow: false })
  }
  for (let x = -b.width / 2 + 5; x < b.width / 2 - 3; x += 7) {
    floorBox(detailGroup, 2.6, 0.07, 0.22, x, 3.06, 0, lampMat, { castShadow: false })
  }
  for (const s of [-1, 1]) {
    floorBox(detailGroup, 0.05, 0.16, b.corridor - 0.3, s * (b.width / 2 - 1.15), 0.46, 0, trimMat, { castShadow: false })
  }

  // 3) 每个房间：门框/门楣、外侧窗、踢脚线、床品层次
  for (const r of rooms) {
    const x = r.x - b.x, z = r.z - b.z
    const side = r.side || 1
    const g = detailGroup.children.find((c) => c.isGroup && c.userData?.kind === 'room' && c.userData?.id === r.id)
    if (!g) continue
    const innerZ = z - side * (r.depth / 2 - 0.06)   // 走廊侧
    const outerZ = z + side * (r.depth / 2 - 0.06)   // 外墙侧

    // 走廊侧门框（留中间门洞）
    for (const s of [-1, 1]) {
      floorBox(g, 0.12, 1.25, 0.14, x + s * 0.62, 1.02, innerZ, woodMat)
    }
    floorBox(g, 1.36, 0.12, 0.14, x, 1.66, innerZ, woodMat)
    // 门牌底座（原有房间号地贴不动，这里只补一块门牌板）
    floorBox(g, 0.52, 0.2, 0.04, x + 0.95, 1.55, innerZ - side * 0.02, trimMat, { castShadow: false })
    // 踢脚线
    for (const s of [-1, 1]) {
      floorBox(g, 0.14, 0.09, r.depth - 0.24, x + s * (r.width / 2 - 0.06), 0.47, z, trimMat, { castShadow: false })
    }
    // 外墙窗（分格玻璃 + 窗台）
    floorBox(g, r.width * 0.56, 0.72, 0.05, x, 1.62, outerZ, glassMat, { castShadow: false })
    floorBox(g, r.width * 0.6, 0.09, 0.18, x, 1.22, outerZ, trimMat, { castShadow: false })
    floorBox(g, 0.07, 0.76, 0.08, x, 1.62, outerZ, trimMat, { castShadow: false })
    // 床品：定位既有床体（1.1 x 0.45 x 2.0）后叠加枕头与被褥折线
    const bed = g.children.find((c) => c.isMesh && c.geometry?.parameters &&
      Math.abs(c.geometry.parameters.width - 1.1) < 0.01 && Math.abs(c.geometry.parameters.depth - 2.0) < 0.01)
    if (bed) {
      const bx = bed.position.x, bz = bed.position.z
      floorBox(g, 0.9, 0.09, 0.42, bx, 0.945, bz - side * 0.62, clothMat, { castShadow: false })
      floorBox(g, 0.96, 0.05, 1.1, bx, 0.955, bz + side * 0.32, clothMat, { castShadow: false })
    }
  }

  // 4) 走廊端部绿植（小球冠 + 盆栽）
  for (const s of [-1, 1]) {
    const px = s * (b.width / 2 - 2.2), pz = s * (b.corridor / 2 - 0.6)
    floorBox(detailGroup, 0.42, 0.3, 0.42, px, 0.54, pz, woodMat)
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), plantMat)
    crown.position.set(px, 0.94, pz)
    crown.castShadow = true
    crown.raycast = NO_PICK
    crown.__ylsqDeco = true
    detailGroup.add(crown)
  }

  return { materials, meshes: countMeshes(detailGroup) - before }
}
