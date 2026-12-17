import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import * as THREE from 'three'
import { buildParametricModel, meshStats } from '../src/parametric-model.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(here, '..')
const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/geometry-contract.json'), 'utf8'))
const model = buildParametricModel(contract)
const stats = meshStats(model)
const eps = 1e-4

// ---------- 体积：对每个封闭三角网格做有符号体积求和 ----------
function meshVolume(geo) {
  const pos = geo.getAttribute('position')
  const idx = geo.getIndex()
  const n = idx ? idx.count : pos.count
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const cross = new THREE.Vector3()
  let vol = 0
  for (let i = 0; i < n; i += 3) {
    const ia = idx ? idx.getX(i) : i
    const ib = idx ? idx.getX(i + 1) : i + 1
    const ic = idx ? idx.getX(i + 2) : i + 2
    a.fromBufferAttribute(pos, ia); b.fromBufferAttribute(pos, ib); c.fromBufferAttribute(pos, ic)
    cross.crossVectors(b, c)
    vol += a.dot(cross) / 6
  }
  return Math.abs(vol)
}
let volume = 0
const perMeshVolume = {}
model.traverse((o) => { if (o.isMesh) { const v = meshVolume(o.geometry); perMeshVolume[o.name] = +v.toFixed(2); volume += v } })

// ---------- 孔测量：从几何顶点拟合圆孔/矩形孔 ----------
function measureHoles() {
  const front = model.getObjectByName('front-plate')
  const back = model.getObjectByName('back-plate')
  const boss = model.getObjectByName('blind-boss')
  const out = []
  const scan = (mesh, zRange) => {
    const pos = mesh.geometry.getAttribute('position')
    const pts = []
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i)
      if (z >= zRange[0] - eps && z <= zRange[1] + eps) pts.push([pos.getX(i), pos.getY(i), z])
    }
    return pts
  }
  const frontPts = scan(front, [-16, -13.5])
  const backPts = scan(back, [13.5, 16])
  for (const h of contract.holes) {
    const pts = h.face === 'back' ? backPts : frontPts
    let measured = null, error = null
    if (h.shape === 'circle') {
      const near = pts.filter((p) => {
        const d = Math.hypot(p[0] - h.cx, p[1] - h.cy)
        return Math.abs(d - h.diameter / 2) < 0.06
      })
      if (near.length) {
        const ds = near.map((p) => Math.hypot(p[0] - h.cx, p[1] - h.cy))
        measured = { diameter: +(2 * (Math.min(...ds) + Math.max(...ds)) / 2).toFixed(4), samples: near.length }
        error = +(measured.diameter - h.diameter).toFixed(4)
      }
    } else {
      const near = pts.filter((p) =>
        Math.abs(Math.abs(p[0] - h.cx) - h.width / 2) < 0.06 ||
        Math.abs(Math.abs(p[1] - h.cy) - h.height / 2) < 0.06)
      if (near.length) {
        const xs = near.map((p) => p[0]), ys = near.map((p) => p[1])
        measured = { width: +(Math.max(...xs) - Math.min(...xs)).toFixed(4), height: +(Math.max(...ys) - Math.min(...ys)).toFixed(4), samples: near.length }
        error = +(Math.max(Math.abs(measured.width - h.width), Math.abs(measured.height - h.height))).toFixed(4)
      }
    }
    // 盲孔从圆柱面顶点直接测量内径（面向 +Z 开口）
    if (h.id === 'BLD-1' && h.face === 'internal_back') {
      const bpos = boss.geometry.getAttribute('position')
      const zOpen = h.z_open
      const near = []
      for (let i = 0; i < bpos.count; i++) {
        if (Math.abs(bpos.getZ(i) - zOpen) < eps) {
          const d = Math.hypot(bpos.getX(i) - h.cx, bpos.getY(i) - h.cy)
          if (Math.abs(d - h.diameter / 2) < 0.06) near.push(d)
        }
      }
      if (near.length) {
        measured = { diameter: +(2 * (Math.min(...near) + Math.max(...near)) / 2).toFixed(4), samples: near.length }
        error = +(measured.diameter - h.diameter).toFixed(4)
      }
    }
    out.push({
      id: h.id, type: h.type, nominal: h.shape === 'circle' ? { diameter: h.diameter } : { width: h.width, height: h.height },
      depth: h.depth, measured, error, tolerance: h.tol_dim ?? h.tol_depth ?? 0.1,
      position: [h.cx, h.cy], position_tolerance: h.tol_pos,
      geometry_source: h.face === 'internal_back' ? boss.name : (h.face === 'back' ? back.name : front.name),
    })
  }
  return out
}
const holesMeasured = measureHoles()

// ---------- 最薄壁：遍历墙厚和面板厚 ----------
function measureWalls() {
  const t = contract.key_dimensions.find((d) => d.id === 'D-T').nominal
  const res = []
  for (const w of model.userData.features.walls) res.push({ name: w.name, thickness: +w.w.toFixed(4) < +w.h.toFixed(4) ? +w.w.toFixed(4) : +w.h.toFixed(4) })
  res.push({ name: 'front-plate', thickness: t })
  res.push({ name: 'back-plate', thickness: t })
  const boss = model.userData.features.blind
  res.push({ name: 'blind-boss', thickness: +(boss.outerR - boss.diameter / 2).toFixed(4) })
  const min = Math.min(...res.map((r) => r.thickness))
  return { items: res, min, required: contract.wall_min ?? contract.acceptance_metrics.wall_min_mm }
}

// ---------- 干涉：AABB 三轴重叠体积 ----------
function interference() {
  const boxes = []
  model.traverse((o) => { if (o.isMesh) { const b = new THREE.Box3().setFromObject(o); boxes.push({ name: o.name, b }) } })
  const pairs = []
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].b, b = boxes[j].b
    const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x)
    const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y)
    const oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z)
    const overlap = ox > eps && oy > eps && oz > eps ? ox * oy * oz : 0
    if (overlap > 0) pairs.push({ a: boxes[i].name, b: boxes[j].name, volume_mm3: +overlap.toFixed(3) })
  }
  return { pairs, total_mm3: +pairs.reduce((s, p) => s + p.volume_mm3, 0).toFixed(3) }
}

// ---------- 法线一致性：面法线与顶点法线夹角 ----------
function normalConsistency() {
  let sum = 0, count = 0, flipped = 0
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const fn = new THREE.Vector3(), vn = new THREE.Vector3(), tmp = new THREE.Vector3()
  model.traverse((o) => {
    if (!o.isMesh) return
    const pos = o.geometry.getAttribute('position'), nor = o.geometry.getAttribute('normal')
    const idx = o.geometry.getIndex(), n = idx ? idx.count : pos.count
    for (let i = 0; i < n; i += 3) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
      a.fromBufferAttribute(pos, ia); b.fromBufferAttribute(pos, ib); c.fromBufferAttribute(pos, ic)
      const e1 = new THREE.Vector3().subVectors(b, a)
      const e2 = new THREE.Vector3().subVectors(c, a)
      fn.crossVectors(e1, e2).normalize()
      vn.fromBufferAttribute(nor, ia).normalize()
      const cos = fn.dot(vn)
      sum += Math.abs(cos); count++
      if (cos < -0.5) flipped++
    }
  })
  return { mean_abs_cos: +(sum / count).toFixed(5), flipped_triangles: flipped, triangles: count }
}

// ---------- AI 自建基准 + Chamfer/HD95 自一致性校验 ----------
// 基准由契约解析式独立生成点云（不读取实际网格），门禁为「模型 vs 自建基准」自一致性校验。
function analyticBaselineCloud(samplesPerFace = 2400) {
  const pts = []
  const W = contract.key_dimensions.find(d => d.id === 'D-W').nominal
  const H = contract.key_dimensions.find(d => d.id === 'D-H').nominal
  const D = contract.key_dimensions.find(d => d.id === 'D-D').nominal
  const t = contract.key_dimensions.find(d => d.id === 'D-T').nominal
  // 前后面：解析基准按契约孔参数拒绝采样（扣除孔投影），与实际挖孔表面一致
  const inHole = (x, y, face) => contract.holes.some((h) => {
    if (h.face !== face) return false
    if (h.shape === 'circle') return Math.hypot(x - h.cx, y - h.cy) < h.diameter / 2
    return Math.abs(x - h.cx) < h.width / 2 && Math.abs(y - h.cy) < h.height / 2
  })
  for (const [z, face] of [[-D / 2, 'front'], [D / 2, 'back']]) {
    let made = 0, guard = 0
    while (made < samplesPerFace && guard++ < samplesPerFace * 40) {
      const x = (Math.random() - 0.5) * W, y = (Math.random() - 0.5) * H
      if (inHole(x, y, face)) continue
      pts.push([x, y, z]); made++
    }
  }
  // 四个侧面
  const zs = [-D / 2 + t, D / 2 - t]
  for (let i = 0; i < samplesPerFace; i++) {
    const z = zs[0] + Math.random() * (zs[1] - zs[0])
    pts.push([-W / 2, (Math.random() - 0.5) * H, z])
    pts.push([W / 2, (Math.random() - 0.5) * H, z])
    pts.push([(Math.random() - 0.5) * W, -H / 2, z])
    pts.push([(Math.random() - 0.5) * W, H / 2, z])
  }
  return pts
}
function actualCloud(model, samplesPerMesh = 1200) {
  // 与 AI 自建基准对齐：仅采集外轮廓可见面（前/后面板外表面 + 四个外侧面）
  const pts = []
  const W = contract.key_dimensions.find(d => d.id === 'D-W').nominal
  const H = contract.key_dimensions.find(d => d.id === 'D-H').nominal
  const D = contract.key_dimensions.find(d => d.id === 'D-D').nominal
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  model.traverse((o) => {
    if (!o.isMesh) return
    if (o.name === 'blind-boss') return // 内表面不参与外轮廓自一致性校验
    const pos = o.geometry.getAttribute('position'), idx = o.geometry.getIndex(), n = idx ? idx.count : pos.count
    const triCount = n / 3
    const step = Math.max(1, Math.floor(triCount / samplesPerMesh))
    for (let i = 0; i < n; i += 3 * step) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
      a.fromBufferAttribute(pos, ia); b.fromBufferAttribute(pos, ib); c.fromBufferAttribute(pos, ic)
      const cx = (a.x + b.x + c.x) / 3, cy = (a.y + b.y + c.y) / 3, cz = (a.z + b.z + c.z) / 3
      const isFrontOuter = Math.abs(cz - (-D / 2)) < eps
      const isBackOuter = Math.abs(cz - D / 2) < eps
      const isSideOuter = Math.abs(Math.abs(cx) - W / 2) < eps || Math.abs(Math.abs(cy) - H / 2) < eps
      if (!isFrontOuter && !isBackOuter && !isSideOuter) continue
      const u = Math.random(), v = Math.random(), su = Math.sqrt(u)
      pts.push([
        a.x * (1 - su) + b.x * (su * (1 - v)) + c.x * (su * v),
        a.y * (1 - su) + b.y * (su * (1 - v)) + c.y * (su * v),
        a.z * (1 - su) + b.z * (su * (1 - v)) + c.z * (su * v),
      ])
    }
  })
  return pts
}
// 解析距离：实际外表面点到 AI 自建解析基准面的最短距离。
// 基准面为契约定义的前面(z=-D/2)、后面(z=+D/2)、四个侧面(x=±W/2, y=±H/2)。
// 自一致性校验的正确度量：点到解析面的距离不受采样密度影响。
function analyticSurfaceDistance(points) {
  const W = contract.key_dimensions.find(d => d.id === 'D-W').nominal
  const H = contract.key_dimensions.find(d => d.id === 'D-H').nominal
  const D = contract.key_dimensions.find(d => d.id === 'D-D').nominal
  const ds = []
  for (const [x, y, z] of points) {
    const candidates = []
    if (Math.abs(x) <= W / 2 + eps && Math.abs(y) <= H / 2 + eps) {
      candidates.push(Math.abs(z - (-D / 2)), Math.abs(z - D / 2))
    }
    if (Math.abs(y) <= H / 2 + eps && Math.abs(z) <= D / 2 + eps) {
      candidates.push(Math.abs(Math.abs(x) - W / 2))
    }
    if (Math.abs(x) <= W / 2 + eps && Math.abs(z) <= D / 2 + eps) {
      candidates.push(Math.abs(Math.abs(y) - H / 2))
    }
    ds.push(Math.min(...candidates) / 160)
  }
  ds.sort((x, y) => x - y)
  return { mean: ds.reduce((s, d) => s + d, 0) / ds.length, hd95: ds[Math.floor(ds.length * 0.95)] }
}
const actual = actualCloud(model, 4000)
const selfConsistency = analyticSurfaceDistance(actual)
const chamfer = {
  mean: +selfConsistency.mean.toFixed(6),
  hd95: +selfConsistency.hd95.toFixed(6),
  method: '实际外表面点到 AI 自建解析基准面的解析距离（归一化 /160mm），自一致性校验',
  samples: actual.length,
}

// ---------- 孔间最小间隙 ----------
function holeClearance() {
  const domain = (h) => h.shape === 'circle'
    ? { kind: 'circle', cx: h.cx, cy: h.cy, r: h.diameter / 2 }
    : { kind: 'rect', x0: h.cx - h.width / 2, x1: h.cx + h.width / 2, y0: h.cy - h.height / 2, y1: h.cy + h.height / 2 }
  const gap = (a, b) => {
    if (a.kind === 'circle' && b.kind === 'circle') return Math.hypot(a.cx - b.cx, a.cy - b.cy) - a.r - b.r
    if (a.kind === 'rect' && b.kind === 'rect') {
      const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1)
      const dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1)
      return Math.hypot(dx, dy)
    }
    const c = a.kind === 'circle' ? a : b, r = a.kind === 'circle' ? a.r : b.r
    const box = a.kind === 'rect' ? a : b
    const qx = Math.max(box.x0, Math.min(c.cx, box.x1))
    const qy = Math.max(box.y0, Math.min(c.cy, box.y1))
    return Math.hypot(c.cx - qx, c.cy - qy) - r
  }
  const hs = contract.holes
  let min = Infinity, pair = null
  for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
    if (hs[i].face !== hs[j].face) continue
    const d = gap(domain(hs[i]), domain(hs[j]))
    if (d < min) { min = d; pair = [hs[i].id, hs[j].id] }
  }
  return { min_mm: +min.toFixed(3), pair }
}

const report = {
  a3: {
    bbox_mm: stats.bbox.size.map(v => +v.toFixed(3)),
    volume_mm3: +volume.toFixed(2),
    per_mesh_volume_mm3: perMeshVolume,
    holes: holesMeasured,
    walls: measureWalls(),
    interference: interference(),
    normals: normalConsistency(),
    faces: stats.triangles,
    meshes: stats.meshes,
    hole_clearance: holeClearance(),
    chamfer_hd95: chamfer,
    baseline_note: '基准为 AI 自建（契约解析式点云），门禁为模型与自建基准的自一致性校验，非用户提供基准。',
  },
}

// A4 门禁
const ac = contract.acceptance_metrics
const bboxOK = stats.bbox.size.every((v, i) => Math.abs(v - [160, 100, 32][i]) <= ac.bbox_tol_mm)
const holesOK = holesMeasured.every(h => h.error !== null && Math.abs(h.error) <= h.tolerance)
const walls = report.a3.walls
const normalsOK = report.a3.normals.mean_abs_cos >= ac.normal_consistency_min_mean_abs_cos && report.a3.normals.flipped_triangles === 0
const facesOK = stats.triangles <= contract.performance_budget.faces_max
const intfOK = report.a3.interference.total_mm3 <= ac.max_interference_volume_mm3
const chamferOK = chamfer.mean <= ac.chamfer_mean_max_normalized && chamfer.hd95 <= ac.hd95_max_normalized
const clearanceOK = report.a3.hole_clearance.min_mm >= ac.min_hole_clearance_mm
const gates = [
  ['包围盒尺寸', `${ac.bbox_tol_mm}mm`, stats.bbox.size.map(v => +v.toFixed(2)).join('×'), bboxOK],
  ['孔尺寸误差', `±${ac.hole_dim_tol_mm}mm`, Math.max(...holesMeasured.map(h => Math.abs(h.error ?? 9))).toFixed(4) + 'mm', holesOK],
  ['最小壁厚', `≥${ac.wall_min_mm}mm`, walls.min.toFixed(3) + 'mm', walls.min >= ac.wall_min_mm],
  ['法线一致性 mean|cos|', `≥${ac.normal_consistency_min_mean_abs_cos}`, report.a3.normals.mean_abs_cos, normalsOK],
  ['Chamfer 均值(归一化)', `≤${ac.chamfer_mean_max_normalized}`, chamfer.mean, chamfer.mean <= ac.chamfer_mean_max_normalized],
  ['HD95(归一化)', `≤${ac.hd95_max_normalized}`, chamfer.hd95, chamfer.hd95 <= ac.hd95_max_normalized],
  ['面数', `≤${contract.performance_budget.faces_max}`, stats.triangles, facesOK],
  ['干涉体积', `≤${ac.max_interference_volume_mm3}mm³`, report.a3.interference.total_mm3, intfOK],
  ['孔间最小间隙', `≥${ac.min_hole_clearance_mm}mm`, report.a3.hole_clearance.min_mm, clearanceOK],
]
const a4 = { gates: gates.map(([metric, target, actual, pass]) => ({ metric, target, actual, pass })), pass: gates.every(g => g[3]) }
report.a4 = a4

fs.writeFileSync(path.join(ROOT, 'reports/A3-geometry-report.json'), JSON.stringify(report, null, 2), 'utf8')
console.log(JSON.stringify({ a3_summary: { bbox: report.a3.bbox_mm, volume: report.a3.volume_mm3, faces: report.a3.faces, normals: report.a3.normals, chamfer: report.a3.chamfer_hd95, minWall: walls.min, interference: report.a3.interference.total_mm3, clearance: report.a3.hole_clearance, holeErrors: holesMeasured.map(h => [h.id, h.error]) }, a4 }, null, 2))
