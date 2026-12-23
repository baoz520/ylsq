import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'
import { pointOnRoadNetwork, distanceToRoads } from '../../src/scene/core/SiteLayout.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const t = world.traffic
const v = t.vehicles[0]

let firstStop = null
for (let step = 0; step < 1800; step++) {
  t.update(0.05)
  world.peopleSystem.update(0.05)
  if (!firstStop && v.speed < 0.02) {
    const p = v.root.getWorldPosition(new THREE.Vector3())
    const yaw = new THREE.Euler().setFromQuaternion(v.root.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y
    const ahead = t.getPoint(v.route, v.distance + 0.65)
    const dir = ahead.clone().sub(p); dir.y = 0; dir.normalize()
    const yawAhead = Math.atan2(dir.x, dir.z)
    const sample = t.getPoint(v.route, v.distance + Math.min(0.05, v.speed * 0.05) || v.distance + 0.001)
    firstStop = {
      step,
      distance: +v.distance.toFixed(2),
      position: [p.x, p.y, p.z].map(n => +n.toFixed(2)),
      yaw: +yaw.toFixed(3), yawAhead: +yawAhead.toFixed(3),
      speed: +v.speed.toFixed(3),
      getTurnSpeed: +t.getTurnSpeed(v).toFixed(3),
      frontGap: +t.getFrontGap(v).toFixed(2),
      pedestrianAhead: t.hasPedestrianAhead(v),
      canOccupy: t.canOccupy(v, sample, yawAhead),
      onRoadNetwork: pointOnRoadNetwork(sample, 0.12),
      distanceToRoads: +distanceToRoads(sample).toFixed(3),
      pedestrianPositions: t.pedestrians.filter(p => p.visible).map(p => {
        const q = p.getWorldPosition(new THREE.Vector3())
        return [q.x, q.z].map(n => +n.toFixed(1))
      }),
    }
    break
  }
}
console.log(JSON.stringify(firstStop, null, 2))
