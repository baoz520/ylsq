import * as THREE from 'three'
import { buildFacadeV3 } from '../../src/scene/architecture/facadeV3.js'

const b = {
  id: 'A', name: '自理颐养公寓 A 座', short: '自理 A 座',
  width: 62, depth: 18, floors: 6, perSide: 8, balcony: true,
}
const parent = new THREE.Group()
buildFacadeV3(parent, b, 2, 3.4)

const summary = {}
let total = 0
parent.traverse((o) => {
  if (!o.isInstancedMesh) return
  const color = o.material.color.getHexString()
  summary[color] = (summary[color] || 0) + o.count
  total += o.count
  const m = new THREE.Matrix4()
  for (let i = 0; i < o.count; i++) {
    o.getMatrixAt(i, m)
    if (Math.abs(m.determinant()) < 1e-9) throw new Error(`degenerate instance ${color}#${i}`)
  }
})

console.log(JSON.stringify({
  meshes: parent.children.length,
  instances: total,
  byColor: summary,
  hasBalconyGlass: (summary['95bdc7'] || 0) > 0,
  hasAirConditionerDark: (summary['344651'] || 0) > 0,
  hasWarmGlass: (summary['ad9d80'] || 0) > 0,
}, null, 2))
