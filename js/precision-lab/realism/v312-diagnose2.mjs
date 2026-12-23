import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const t = world.traffic
const gs = world.groundSystem

const events = { occupancyRejects: [], groundFails: [] }
const originalOccupy = t.canOccupy
t.canOccupy = (vehicle, position, yaw) => {
  const ok = originalOccupy(vehicle, position, yaw)
  if (!ok && events.occupancyRejects.length < 6) {
    events.occupancyRejects.push({
      route: vehicle.route.id,
      distance: +vehicle.distance.toFixed(2),
      x: +position.x.toFixed(3), z: +position.z.toFixed(3), yaw: +yaw.toFixed(3),
      speed: +vehicle.speed.toFixed(3),
    })
  }
  return ok
}
const originalPlace = gs.placeAtWorldXZ.bind(gs)
gs.placeAtWorldXZ = (object, x, z, options) => {
  const ok = originalPlace(object, x, z, options)
  if (!ok && events.groundFails.length < 6) {
    events.groundFails.push({ x: +x.toFixed(3), z: +z.toFixed(3), zone: options?.zone, referenceY: options?.referenceY })
  }
  return ok
}

for (let step = 0; step < 1200; step++) {
  t.update(0.05)
  world.peopleSystem.update(0.05)
}

console.log(JSON.stringify({
  events,
  vehicles: t.vehicles.map((v) => ({ route: v.route.id, distance: +v.distance.toFixed(1), speed: +v.speed.toFixed(2), visible: v.root.visible, grounded: v.grounded })),
}, null, 2))
