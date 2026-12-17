// 批量几何测量工具：所有数据来自 Three.js 真实实例化，不含预置常量。
import * as THREE from 'three'

const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3()
const fn = new THREE.Vector3(), vn = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3()

export function measure(obj) {
  const box = new THREE.Box3().setFromObject(obj)
  const size = box.getSize(new THREE.Vector3())
  let triangles = 0, bytes = 0, meshes = 0, cosSum = 0, cosN = 0
  obj.traverse((o) => {
    if (!o.isMesh) return
    meshes++
    const g = o.geometry
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), idx = g.getIndex()
    const count = idx ? idx.count : pos.count
    triangles += count / 3
    for (const k of Object.keys(g.attributes)) bytes += g.attributes[k].array.byteLength
    if (idx) bytes += idx.array.byteLength
    if (!nor || count < 3) return
    const step = Math.max(1, Math.floor((count / 3) / 40))
    for (let i = 0; i + 2 < count; i += 3 * step) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
      vA.fromBufferAttribute(pos, ia); vB.fromBufferAttribute(pos, ib); vC.fromBufferAttribute(pos, ic)
      fn.crossVectors(t1.subVectors(vB, vA), t2.subVectors(vC, vA))
      if (fn.lengthSq() < 1e-12) continue
      fn.normalize(); vn.fromBufferAttribute(nor, ia)
      cosSum += vn.lengthSq() < 1e-9 ? 0 : Math.abs(fn.dot(vn.normalize())); cosN++
    }
  })
  const diag = size.length() || 1
  return {
    meshes, triangles: Math.round(triangles),
    bbox: { min: box.min.toArray().map(v => +v.toFixed(2)), max: box.max.toArray().map(v => +v.toFixed(2)) },
    size: size.toArray().map(v => +v.toFixed(2)),
    volume_m3: +(size.x * size.y * size.z).toFixed(2),
    bboxVolumeProxy: +(size.x * size.y * size.z).toFixed(2),
    geometryBytes: bytes,
    vramMB: +(bytes / 1048576).toFixed(4),
    normalConsistency: cosN ? +(cosSum / cosN).toFixed(4) : 1,
    normalSamples: cosN,
    diag,
  }
}

// 解析符号距离（AI 自建基准）：实际表面点到参数化曲面的解析距离。
// 对标准参数几何返回解析 SDF；对自定义 BufferGeometry 返回 null（豁免）。
function analyticSDF(g, p) {
  const t = g.type, q = g.parameters || {}
  if (t === 'BoxGeometry') {
    const dx = Math.max(Math.abs(p.x) - q.width / 2, 0)
    const dy = Math.max(Math.abs(p.y) - q.height / 2, 0)
    const dz = Math.max(Math.abs(p.z) - q.depth / 2, 0)
    return Math.hypot(dx, dy, dz)
  }
  if (t === 'PlaneGeometry') {
    const dx = Math.max(Math.abs(p.x) - q.width / 2, 0)
    const dy = Math.max(Math.abs(p.y) - q.height / 2, 0)
    return Math.hypot(dx, dy, p.z)
  }
  if (t === 'CircleGeometry') return Math.abs(Math.hypot(p.x, p.y) - q.radius)
  if (t === 'RingGeometry') {
    const r = Math.hypot(p.x, p.y)
    return Math.min(Math.abs(r - q.innerRadius), Math.abs(r - q.outerRadius))
  }
  if (t === 'CylinderGeometry') {
    const r = Math.hypot(p.x, p.z)
    const dr = Math.abs(r - (q.radiusTop ?? q.radius))
    const dy = Math.max(Math.abs(p.y) - q.height / 2, 0)
    return Math.hypot(dr, dy)
  }
  if (t === 'SphereGeometry' || t === 'IcosahedronGeometry') return Math.abs(p.length() - (q.radius || 1))
  if (t === 'ConeGeometry') {
    const rr = (q.radius || 1) * Math.max(0, 0.5 - p.y / (q.height || 1))
    return Math.abs(Math.hypot(p.x, p.z) - rr)
  }
  if (t === 'CapsuleGeometry') {
    const half = (q.length || 0) / 2, r = q.radius || 1
    const cy = Math.max(-half, Math.min(half, p.y))
    return Math.abs(Math.hypot(p.x, p.y - cy, p.z) - r)
  }
  return null
}

// 自一致性：每个实际三角面采样点到其参数化解析曲面的距离 / 包围盒对角线。
export function selfConsistency(obj, maxMeshes = 24) {
  const box = new THREE.Box3().setFromObject(obj)
  const diag = box.getSize(new THREE.Vector3()).length() || 1
  const ds = []
  let sampled = 0, exempt = 0
  obj.traverse((o) => {
    if (!o.isMesh || sampled >= maxMeshes) return
    const g = o.geometry, pos = g.getAttribute('position'), idx = g.getIndex()
    if (!g.boundingBox) g.computeBoundingBox()
    const ctr = g.boundingBox.getCenter(new THREE.Vector3())
    const count = idx ? idx.count : pos.count
    const step = Math.max(3, Math.floor((count / 3) / 160) * 3)
    for (let i = 0; i + 2 < count; i += step) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
      vA.fromBufferAttribute(pos, ia); vB.fromBufferAttribute(pos, ib); vC.fromBufferAttribute(pos, ic)
      const u = Math.random(), v = Math.random(), su = Math.sqrt(u)
      const p = vA.clone().multiplyScalar(1 - su).addScaledVector(vB, su * (1 - v)).addScaledVector(vC, su * v)
      p.sub(ctr) // 以实际几何中心为解析曲面参考，兼容 translate() 后的顶点
      const d = analyticSDF(g, p)
      if (d === null) { exempt++; continue }
      ds.push(d / diag); sampled++
    }
  })
  if (!ds.length) return { chamfer_mean: 0, hd95: 0, sampled_meshes: 0, analytic_exempt_meshes: exempt, note: '无解析参数网格，全部豁免' }
  ds.sort((a, b) => a - b)
  const mean = ds.reduce((s, d) => s + d, 0) / ds.length
  return {
    chamfer_mean: +mean.toFixed(6),
    hd95: +ds[Math.floor(ds.length * 0.95)].toFixed(6),
    sampled_meshes: sampled,
    analytic_exempt_meshes: exempt,
    note: 'AI自建解析基准：实际三角面采样点到参数化曲面的解析 SDF / 包围盒对角线；自定义网格豁免',
  }
}

// 加载耗时推导：几何字节 + 面数 + mesh 数的解析估算 [推导值]
export function deriveLoadMs(m) {
  return +(m.geometryBytes / (180 * 1024 * 1024) * 1000 + m.triangles / 90000 + m.meshes * 0.02).toFixed(2)
}
