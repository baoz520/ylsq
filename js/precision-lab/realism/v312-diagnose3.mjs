import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'
import { pointOnRoadNetwork, distanceToRoads } from '../../src/scene/core/SiteLayout.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const t = world.traffic
const guard = world.vegetationGuard

function pointInRotatedRect(point, rect, pad = 0) {
  const dx = point.x - rect.x, dz = point.z - rect.z
  const cos = Math.cos(rect.rotationY || 0), sin = Math.sin(rect.rotationY || 0)
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos
  return Math.abs(lx) <= rect.width / 2 + pad && Math.abs(lz) <= rect.depth / 2 + pad
}

function diagnose(vehicle, position, yaw) {
  const hw = vehicle.width / 2, hl = vehicle.length / 2
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  const local = [
    [0, 0], [hw, hl], [-hw, hl], [hw, -hl], [-hw, -hl],
    [0, hl], [0, -hl], [hw, 0], [-hw, 0], [0, hl + 2], [0, hl + 4],
  ]
  const reasons = []
  const center = { x: position.x, z: position.z }
  if (distanceToRoads(center) > 3.5 - 0.12) reasons.push('center-strict')
  local.forEach(([lx, lz], index) => {
    const p = { x: position.x + lx * cos + lz * sin, z: position.z - lx * sin + lz * cos }
    const braking = index >= 9
    if (braking) {
      for (const other of t.vehicles) {
        if (other === vehicle || !other.root.visible) continue
        const q = other.root.getWorldPosition(new THREE.Vector3())
        if (Math.hypot(q.x - p.x, q.z - p.z) < (vehicle.width + other.width) / 2 + 0.4) reasons.push(`braking-vehicle ${other.route.id} p${index}`)
      }
      for (const ped of t.pedestrians) {
        if (!ped.visible) continue
        const q = ped.getWorldPosition(new THREE.Vector3())
        if (Math.hypot(q.x - p.x, q.z - p.z) < vehicle.width / 2 + 0.55) reasons.push(`braking-ped p${index}`)
      }
      return
    }
    if (!pointOnRoadNetwork(p, -0.02)) reasons.push(`road-network p${index} (${p.x.toFixed(2)},${p.z.toFixed(2)})`)
    for (const rect of guard.rectangles) {
      if (['intersection', 'garden-plate', 'entrance', 'sports-buffer'].includes(rect.type)) continue
      if (pointInRotatedRect(p, rect, 0.25)) reasons.push(`rect ${rect.type} p${index}`)
    }
    for (const c of guard.circles) {
      if (Math.hypot(p.x - c.x, p.z - c.z) < c.radius + 0.35) reasons.push(`circle ${c.type}@${c.x},${c.z} p${index}`)
    }
    for (const tree of guard.trees) {
      if (Math.abs(tree.position.x - p.x) > 6 || Math.abs(tree.position.z - p.z) > 6) continue
      if (Math.hypot(p.x - tree.position.x, p.z - tree.position.z) < 0.85) reasons.push(`tree p${index}`)
    }
  })
  for (const other of t.vehicles) {
    if (other === vehicle || !other.root.visible) continue
    const q = other.root.getWorldPosition(new THREE.Vector3())
    const c = { x: (q.x - position.x) * cos - (q.z - position.z) * sin, z: (q.x - position.x) * sin + (q.z - position.z) * cos }
    const halfW = (vehicle.width + other.width) / 2 + 0.15
    const halfL = (vehicle.length + other.length) / 2 * 0.82
    if (Math.abs(c.x) < halfW && Math.abs(c.z) < halfL) reasons.push(`other-vehicle ${other.route.id} local(${c.x.toFixed(2)},${c.z.toFixed(2)})`)
  }
  for (const ped of t.pedestrians) {
    if (!ped.visible) continue
    const q = ped.getWorldPosition(new THREE.Vector3())
    if (Math.hypot(q.x - position.x, q.z - position.z) < vehicle.width / 2 + 0.55) reasons.push('pedestrian')
  }
  return reasons
}

const orig = t.canOccupy
let captured = null
t.canOccupy = (v, p, yaw) => {
  const ok = orig(v, p, yaw)
  if (!ok && !captured && (!process.env.ROUTE || v.route.id === process.env.ROUTE)) captured = { route: v.route.id, distance: +v.distance.toFixed(2), p: [p.x, p.z].map(n => +n.toFixed(2)), yaw: +yaw.toFixed(3), reasons: diagnose(v, p, yaw) }
  return ok
}
for (let step = 0; step < 2600; step++) { t.update(0.05); world.peopleSystem.update(0.05) }
console.log(JSON.stringify(captured, null, 2))
