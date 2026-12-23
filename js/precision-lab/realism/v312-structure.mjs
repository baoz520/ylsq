import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'
import { auditRoutes, distanceToRoads } from '../../src/scene/core/SiteLayout.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const guard = world.vegetationGuard
const traffic = world.traffic

const stats = {
  buildings: world.entries.size,
  groundSurfaces: world.groundSystem.surfaces.get('outdoor')?.size || 0,
  vehicleRoadSurfaces: world.groundSystem.surfaces.get('vehicle-road')?.size || 0,
  placementEntries: world.placement.entries.size,
  placementConflicts: world.placementReport.length,
  zones: world.vegetationReport.zones,
  treeCandidates: world.vegetationReport.candidates,
  treesPlaced: world.vegetationReport.placed,
  treesRelocated: world.vegetationReport.relocated,
  treesRemoved: world.vegetationReport.removed,
  maxCrownRadius: +world.vegetationReport.maxCrownRadius.toFixed(2),
  vegetationAudit: world.vegetationReport.audit,
  treeStructure: { treeRoots: 0, missingCrown: 0, missingTrunk: 0, missingBranches: 0, missingRoots: 0 },
  abnormalLeafTransforms: [],
  duplicateTrees: [],
  vehicles: traffic.vehicles.map(v => ({
    route: v.route.id, length: v.length, width: v.width,
    wheels: v.wheels.length, progress: +(v.distance / v.route.length).toFixed(3),
  })),
  routes: auditRoutes(traffic),
  routeOutOfBounds: world.trafficReport.routeOutOfBounds,
  treeTrunkOnRoad: [],
  treeCrownOnRoad: [],
  sportsIntrusions: [],
}

// 1) 树木根节点结构与变换异常检查
const seen = new Map()
world.root.traverse((o) => {
  if (o.name !== 'TreeRoot') return
  stats.treeStructure.treeRoots++
  const crown = o.getObjectByName('Crown')
  if (!crown) stats.treeStructure.missingCrown++
  if (!o.getObjectByName('Trunk')) stats.treeStructure.missingTrunk++
  if (!o.getObjectByName('Branches')) stats.treeStructure.missingBranches++
  if (!o.getObjectByName('Roots')) stats.treeStructure.missingRoots++
  const key = `${o.position.x.toFixed(3)},${o.position.z.toFixed(3)}`
  if (seen.has(key)) stats.duplicateTrees.push(key)
  seen.set(key, true)
  if (!crown) return
  crown.traverse((m) => {
    if (!m.isMesh) return
    const s = new THREE.Vector3(), q = new THREE.Quaternion(), p = new THREE.Vector3()
    m.matrixWorld.decompose(p, q, s)
    // 用局部上方向经四元数旋转后的倾角判断倾斜，避免欧拉角在绕 Y 轴 π 时的表示歧义
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
    const tilt = up.angleTo(new THREE.Vector3(0, 1, 0))
    if (!(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z))) {
      stats.abnormalLeafTransforms.push({ reason: 'non-finite-scale', name: o.name })
    } else if (s.x > 4 || s.z > 4 || s.x / s.y > 3.5 || s.z / s.y > 3.5 || tilt > 0.6) {
      stats.abnormalLeafTransforms.push({ reason: 'stretch-or-tilt', scale: [s.x, s.y, s.z].map(v => +v.toFixed(2)), tilt: +tilt.toFixed(2), name: o.name })
    }
  })
})

// 2) 树干 / 树冠 / 运动场专项冲突（用真实树冠半径复核）
for (const t of guard.trees) {
  const p = t.position
  const d = distanceToRoads(p)
  if (d < 3.5) stats.treeTrunkOnRoad.push({ x: +p.x.toFixed(2), z: +p.z.toFixed(2), d: +d.toFixed(2) })
  if (d < 3.5 + t.crownRadius) stats.treeCrownOnRoad.push({ x: +p.x.toFixed(2), z: +p.z.toFixed(2), d: +d.toFixed(2), r: +t.crownRadius.toFixed(2) })
  const inSports = guard.rectangles.some(r =>
    (r.type === 'sports' || r.type === 'sports-buffer') &&
    Math.abs(p.x - r.x) < r.width / 2 + t.crownRadius &&
    Math.abs(p.z - r.z) < r.depth / 2 + t.crownRadius
  )
  if (inSports) stats.sportsIntrusions.push({ x: +p.x.toFixed(2), z: +p.z.toFixed(2), r: +t.crownRadius.toFixed(2) })
}

// 3) 车辆路线密集采样：弯道是否越出道路边缘（含车身半宽）
stats.routeBodyOutOfBounds = []
for (const route of traffic.routes.values()) {
  let count = 0
  for (let i = 0; i < 2000; i++) {
    const p = traffic.getPoint(route, i / 2000 * route.length)
    const d = distanceToRoads(p)
    if (d + 1.03 > 3.5) count++
  }
  stats.routeBodyOutOfBounds.push({ id: route.id, count })
}

console.log(JSON.stringify(stats, null, 2))
