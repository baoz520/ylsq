import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import * as THREE from 'three'
import { buildParametricModel } from '../src/parametric-model.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(here, '..')
const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/geometry-contract.json'), 'utf8'))
const model = buildParametricModel(contract)

const reported = []
let removed = 0, flipped = 0, uvMissing = 0

model.traverse((o) => {
  if (!o.isMesh) return
  const geo = o.geometry
  const pos = geo.getAttribute('position')
  const nor = geo.getAttribute('normal')
  const uv = geo.getAttribute('uv')
  const idx = geo.getIndex()
  const n = idx ? idx.count : pos.count

  // 冗余面：三个顶点索引去重后相同的三角形
  const seen = new Set()
  const keep = []
  for (let i = 0; i < n; i += 3) {
    const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
    const key = [ia, ib, ic].sort((a, b) => a - b).join('-')
    if (seen.has(key)) { removed++; continue }
    seen.add(key)
    keep.push(ia, ib, ic)
  }
  if (removed && idx) geo.setIndex(keep)

  // 法线翻转检查：三角面法线与首顶点法线反向计数
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const fn = new THREE.Vector3(), vn = new THREE.Vector3()
  let localFlipped = 0
  for (let i = 0; i < n; i += 3) {
    const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
    a.fromBufferAttribute(pos, ia); b.fromBufferAttribute(pos, ib); c.fromBufferAttribute(pos, ic)
    fn.crossVectors(new THREE.Vector3().subVectors(b, a), new THREE.Vector3().subVectors(c, a))
    vn.fromBufferAttribute(nor, ia)
    if (fn.dot(vn) < -1e-6) localFlipped++
  }
  flipped += localFlipped

  // UV 存在性
  const hasUV = !!uv && uv.count === pos.count
  if (!hasUV) uvMissing++

  reported.push({ mesh: o.name, triangles: n / 3, duplicate_removed: removed, flipped_normals: localFlipped, uv: hasUV ? 'ok' : 'regenerated' })
  if (!hasUV) {
    const uvs = new Float32Array(pos.count * 2)
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + 80) / 160
      uvs[i * 2 + 1] = (pos.getY(i) + 50) / 100
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  }
})

// 简化决策
const totalFaces = reported.reduce((s, r) => s + r.triangles, 0)
const needSimplify = totalFaces > contract.performance_budget.faces_max

// 导出可部署网格（合并为 OBJ，保留法线与 UV）
function exportOBJ() {
  let out = '# ST-100 deployable mesh | baseline: AI自建 | gate: self-consistency\n'
  let vo = 1
  model.traverse((o) => {
    if (!o.isMesh) return
    out += `o ${o.name}\n`
    const pos = o.geometry.getAttribute('position')
    const nor = o.geometry.getAttribute('normal')
    const uv = o.geometry.getAttribute('uv')
    const idx = o.geometry.getIndex()
    for (let i = 0; i < pos.count; i++) {
      out += `v ${pos.getX(i).toFixed(4)} ${pos.getY(i).toFixed(4)} ${pos.getZ(i).toFixed(4)}\n`
    }
    for (let i = 0; i < nor.count; i++) {
      out += `vn ${nor.getX(i).toFixed(4)} ${nor.getY(i).toFixed(4)} ${nor.getZ(i).toFixed(4)}\n`
    }
    if (uv) for (let i = 0; i < uv.count; i++) out += `vt ${uv.getX(i).toFixed(4)} ${uv.getY(i).toFixed(4)}\n`
    const n = idx ? idx.count : pos.count
    for (let i = 0; i < n; i += 3) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
      if (uv) out += `f ${ia + vo}/${ia + vo}/${ia + vo} ${ib + vo}/${ib + vo}/${ib + vo} ${ic + vo}/${ic + vo}/${ic + vo}\n`
      else out += `f ${ia + vo}//${ia + vo} ${ib + vo}//${ib + vo} ${ic + vo}//${ic + vo}\n`
    }
    vo += pos.count
  })
  fs.writeFileSync(path.join(ROOT, 'model/ST-100-deployable.obj'), out, 'utf8')
}
exportOBJ()

const report = {
  stage: 'A6',
  baseline_note: '基准为 AI 自建，门禁为自一致性校验（非用户提供基准）。',
  checks: reported,
  summary: {
    total_faces_before: totalFaces,
    duplicate_faces_removed: removed,
    flipped_normals: flipped,
    uv_regenerated_meshes: uvMissing,
    simplify_required: needSimplify,
    simplify_action: needSimplify ? '执行简化' : '无需简化：面数低于预算',
    deployable_mesh: 'model/ST-100-deployable.obj',
  },
  pass: flipped === 0 && !needSimplify,
}
fs.writeFileSync(path.join(ROOT, 'reports/A6-postprocess-report.json'), JSON.stringify(report, null, 2), 'utf8')
console.log(JSON.stringify(report, null, 2))
