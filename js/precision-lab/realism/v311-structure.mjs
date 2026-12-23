import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)

const stats = {
  buildings: world.entries.size,
  structureManagers: world.structureManagers?.size || 0,
  groundSurfaces: world.groundSystem?.surfaces.get('outdoor')?.size || 0,
  placementEntries: world.placement?.entries.size || 0,
  placementConflicts: world.placementReport?.length || 0,
  exteriorGroups: 0,
  tallColumns: [],       // 通高柱残留（应为空）
  floorColumnGroups: 0,  // 分层角柱组
  people: world.peopleSystem?.people.length || 0,
  walkers: world.peopleSystem?.people.filter(p => p.walking).length || 0,
  seatedBound: 0,
  peopleOffGround: [],
  maxFloorBaseY: 0,
}

let floorColumnMeshes = 0
world.root.traverse((o) => {
  if (o.name?.endsWith('-exterior')) stats.exteriorGroups++
  if (o.name === 'floor-structural-columns') stats.floorColumnGroups++
  if (o.name?.startsWith('floor-') && o.name.includes('-column-')) floorColumnMeshes++
  if (o.isMesh && o.geometry?.type === 'BoxGeometry') {
    // 检测整栋通高柱：按世界包围盒，高度 > 单层高*1.5 且横截面很细
    const bb = new THREE.Box3().setFromObject(o)
    const sz = bb.getSize(new THREE.Vector3())
    if (sz.y > 5.5 && sz.x <= 0.85 && sz.z <= 0.85) {
      stats.tallColumns.push({ name: o.name || o.uuid, h: +sz.y.toFixed(2), w: +sz.x.toFixed(2), parent: o.parent?.name })
    }
  }
})

// facadeV3 分层角柱是 InstancedMesh，按名称统计
for (const entry of world.entries.values()) {
  for (const fg of entry.floorGroups) {
    stats.maxFloorBaseY = Math.max(stats.maxFloorBaseY, fg.baseY)
    fg.group.traverse((o) => {
      if (o.name === 'v3-building-facade') stats.floorColumnGroups++
    })
  }
}

// 绑定座椅的人物
stats.seatedBound = (world.seatedRoots || []).filter(r => r.userData.seatAnchorId).length

// 人物脚底与地面高度差
const gs = world.groundSystem
for (const p of world.peopleSystem.people) {
  const root = p.human.root
  root.updateWorldMatrix(true, false)
  const w = root.getWorldPosition(new THREE.Vector3())
  const h = gs.getHeight(w.x, w.z, { zone: 'outdoor', referenceY: 0 })
  if (h === null) { stats.peopleOffGround.push({ name: root.name, reason: 'no-ground', x: w.x, y: w.y, z: w.z }); continue }
  const diff = w.y - h
  // 坐姿人物绑在座椅锚点上，允许 0~0.6 的高度；站立/行走应贴近地面
  const limit = root.userData.seatAnchorId ? 0.6 : 0.15
  if (diff > limit || diff < -0.2) stats.peopleOffGround.push({ name: root.name, diff: +diff.toFixed(3), x: +w.x.toFixed(1), z: +w.z.toFixed(1) })
}

console.log(JSON.stringify(stats, null, 2))
if (world.placementReport?.length) {
  console.log('--- placement conflicts (first 30) ---')
  console.log(JSON.stringify(world.placementReport.slice(0, 30), null, 2))
}
