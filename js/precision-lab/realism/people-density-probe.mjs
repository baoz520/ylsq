// 人物密度验收（V3.3）：统计人物数量/类型、贴地情况、设施间距、人物间距、路径与长椅/水池/花坛/廊柱净距
import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'
import { ROADS, RECT_ZONES, CIRCLE_ZONES } from '../../src/scene/core/SiteLayout.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const gs = world.groundSystem
const BODY_R = 0.28 // 人物半肩宽

const out = {
  total: world.peopleSystem.people.length,
  walkers: 0, seated: 0, standing: 0,
  placementEntries: world.placement.entries.size,
  placementConflicts: world.placementReport.length,
  offGround: [],
  nearFacility: [],
  tooClosePeople: [],
  staticNearWalkerPath: [],
  walkerPathIssues: [],
  walkerMinObstacleGap: null,
}

// ── 行走路径需要避让的实体障碍（矩形用局部坐标 + 旋转）──
const obstacles = []
const tmp = new THREE.Vector3()
for (const b of world.anchors.benches) {
  const p = b.getWorldPosition(tmp.set(0, 0, 0)).clone()
  obstacles.push({ id: b.name, kind: 'rect', x: p.x, z: p.z, rot: b.rotation.y, hw: 0.88, hd: 0.3 })
}
for (const b of world.anchors.corridorBenches || []) {
  const p = b.getWorldPosition(tmp.set(0, 0, 0)).clone()
  obstacles.push({ id: b.name, kind: 'rect', x: p.x, z: p.z, rot: b.rotation.y, hw: 1.1, hd: 0.35 })
}
for (const fb of world.anchors.flowerBeds) {
  const p = fb.getWorldPosition(tmp.set(0, 0, 0)).clone()
  obstacles.push({ id: fb.name, kind: 'circle', x: p.x, z: p.z, r: 1.53 })
}
obstacles.push({ id: 'pond', kind: 'circle', x: 8.5, z: 38.5, r: 5.9 })
obstacles.push({ id: 'pavilion', kind: 'rect', x: -6, z: 27, rot: 0, hw: 2.7, hd: 2.7 })
for (const x of [-2.15, 2.15]) {
  for (let z = -43; z <= 79; z += 3.4) {
    if ((z >= -43 && z <= -9) || (z >= 53 && z <= 79)) obstacles.push({ id: 'corridor-column', kind: 'circle', x, z: +z.toFixed(2), r: 0.16 })
  }
}
// 轮椅
{
  const p = world.root.getObjectByName('care-wheelchair')?.getWorldPosition(tmp.set(0, 0, 0)).clone()
  if (p) obstacles.push({ id: 'wheelchair', kind: 'circle', x: p.x, z: p.z, r: 0.42 })
}

function gapToObstacle(x, z, o) {
  if (o.kind === 'circle') return Math.hypot(x - o.x, z - o.z) - o.r
  const cos = Math.cos(o.rot || 0), sin = Math.sin(o.rot || 0)
  const dx = x - o.x, dz = z - o.z
  // three.js rotation.y：world = R_y(rot) * local → local = R_y(-rot) * world
  const lx = dx * cos - dz * sin
  const lz = dx * sin + dz * cos
  const qx = Math.max(Math.abs(lx) - o.hw, 0), qz = Math.max(Math.abs(lz) - o.hd, 0)
  return Math.hypot(qx, qz)
}

const statics = []
for (const p of world.peopleSystem.people) {
  const root = p.human.root
  root.updateWorldMatrix(true, false)
  const w = root.getWorldPosition(new THREE.Vector3())
  const h = gs.getHeight(w.x, w.z, { zone: 'outdoor', referenceY: 0 })
  const seatedBound = !!root.userData.seatAnchorId
  const kind = p.walking ? 'walker' : (seatedBound ? 'seated' : 'standing')
  out[kind === 'walker' ? 'walkers' : kind === 'seated' ? 'seated' : 'standing']++
  const rec = { kind, name: root.name, x: +w.x.toFixed(2), y: +w.y.toFixed(2), z: +w.z.toFixed(2), ground: h === null ? null : +h.toFixed(2) }
  if (h === null) { out.offGround.push({ ...rec, reason: 'no-ground' }); continue }
  const diff = w.y - h
  const limit = seatedBound ? 0.6 : 0.15
  if (diff > limit || diff < -0.2) out.offGround.push({ ...rec, diff: +diff.toFixed(3) })

  if (p.walking) continue
  statics.push({ ...rec, w, seatedBound })
  if (seatedBound) continue // 坐姿人物随座椅，另由长椅本身校验

  for (const c of CIRCLE_ZONES) {
    const d = Math.hypot(w.x - c.x, w.z - c.z) - c.radius
    if (d < 0.25) out.nearFacility.push({ ...rec, facility: c.id, gap: +d.toFixed(2) })
  }
  for (const r of RECT_ZONES) {
    if (['garden-plate', 'corridor', 'sports-buffer'].includes(r.type)) continue
    const cos = Math.cos(r.rotationY || 0), sin = Math.sin(r.rotationY || 0)
    const dx = w.x - r.x, dz = w.z - r.z
    const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos
    const gap = Math.max(Math.abs(lx) - r.width / 2, Math.abs(lz) - r.depth / 2)
    if (gap < 0.25) out.nearFacility.push({ ...rec, facility: r.id, gap: +gap.toFixed(2) })
  }
  for (const road of ROADS) {
    const d = distSeg(w.x, w.z, road.a, road.b) - road.width / 2
    if (d < 1.2) out.nearFacility.push({ ...rec, facility: road.id, gap: +d.toFixed(2) })
  }
  for (const [bw, bd, bx, bz] of [[40, 1.2, -50, 4], [40, 1.2, 50, 4], [34, 1.2, -50, 48], [34, 1.2, 50, 48]]) {
    const gap = Math.max(Math.abs(w.x - bx) - bw / 2, Math.abs(w.z - bz) - bd / 2)
    if (gap < 0.25) out.nearFacility.push({ ...rec, facility: `hedge@${bx},${bz}`, gap: +gap.toFixed(2) })
  }
  for (const t of world.vegetationGuard.trees) {
    const d = Math.hypot(w.x - t.position.x, w.z - t.position.z) - 0.45
    if (d < 0.3) out.nearFacility.push({ ...rec, facility: 'tree', gap: +d.toFixed(2) })
  }
  for (const o of obstacles) {
    const g = gapToObstacle(w.x, w.z, o) - BODY_R
    if (g < 0.2) out.nearFacility.push({ ...rec, facility: o.id, gap: +g.toFixed(2) })
  }
}

// 静态人物之间的最小间距
for (let i = 0; i < statics.length; i++) {
  for (let j = i + 1; j < statics.length; j++) {
    const a = statics[i], b = statics[j]
    if (a.seatedBound && b.seatedBound) continue
    const d = Math.hypot(a.x - b.x, a.z - b.z)
    if (d < 0.55) out.tooClosePeople.push({ a: [a.x, a.z], b: [b.x, b.z], d: +d.toFixed(2) })
  }
}

// 行走路径全程采样：贴地、与障碍净距、与道路净距；站立人物与行走路径净距
let minGap = Infinity
const samples = []
for (const p of world.peopleSystem.people) {
  if (!p.walking) continue
  let offPath = 0
  for (let i = 0; i <= 240; i++) {
    const pt = p.path.getPointAt(i / 240)
    samples.push({ name: p.human.root.name, x: pt.x, z: pt.z })
    const y = gs.getHeight(pt.x, pt.z, { zone: 'outdoor', referenceY: 0 })
    if (y === null) offPath++
    for (const o of obstacles) {
      const gap = gapToObstacle(pt.x, pt.z, o) - BODY_R
      minGap = Math.min(minGap, gap)
      if (gap < 0.15) out.walkerPathIssues.push({ name: p.human.root.name, obstacle: o.id, gap: +gap.toFixed(2), at: [+pt.x.toFixed(1), +pt.z.toFixed(1)] })
    }
    for (const road of ROADS) {
      const d = distSeg(pt.x, pt.z, road.a, road.b) - road.width / 2
      if (d < 0.6) out.walkerPathIssues.push({ name: p.human.root.name, obstacle: road.id, gap: +d.toFixed(2) })
    }
  }
  if (offPath) out.offGround.push({ name: p.human.root.name, reason: 'path-off-ground', samples: offPath })
}
for (const s of statics) {
  if (s.seatedBound) continue
  let min = Infinity
  for (const q of samples) min = Math.min(min, Math.hypot(s.x - q.x, s.z - q.z))
  if (min < 0.9) out.staticNearWalkerPath.push({ at: [s.x, s.z], minDistanceToPath: +min.toFixed(2) })
}
out.walkerMinObstacleGap = +minGap.toFixed(3)
out.walkerPathIssues = out.walkerPathIssues.slice(0, 15)

console.log(JSON.stringify(out, null, 2))

function distSeg(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1]
  const l2 = dx * dx + dz * dz
  let t = l2 ? ((px - a[0]) * dx + (pz - a[1]) * dz) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t))
}
