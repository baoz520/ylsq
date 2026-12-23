import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const t = world.traffic

for (let step = 0; step < 2000; step++) { t.update(0.05); world.peopleSystem.update(0.05) }

const info = t.vehicles.map((v) => {
  const gap = t.getFrontGap(v)
  const available = Math.max(0, gap - v.minGap)
  const p = t.getPoint(v.route, v.distance)
  const ahead = t.getPoint(v.route, v.distance + 0.65)
  const dir = ahead.clone().sub(p); dir.y = 0; dir.normalize()
  const yaw = Math.atan2(dir.x, dir.z)
  return {
    route: v.route.id,
    distance: +v.distance.toFixed(2),
    speed: +v.speed.toFixed(3),
    getTurnSpeed: +t.getTurnSpeed(v).toFixed(3),
    frontGap: +gap.toFixed(2),
    availableDistance: +available.toFixed(2),
    safeSpeed: +Math.sqrt(2 * v.braking * available).toFixed(3),
    pedestrianAhead: t.hasPedestrianAhead(v),
    directionLen: +dir.length().toFixed(3),
    canOccupy: t.canOccupy(v, p, yaw),
    grounded: v.grounded,
    visible: v.root.visible,
  }
})
console.log(JSON.stringify(info, null, 2))

// 再手动推进 20 步，观察卡住车辆是否恢复
const before = t.vehicles.map(v => v.distance)
for (let i = 0; i < 20; i++) t.update(0.05)
console.log('delta after 20 steps:', JSON.stringify(t.vehicles.map((v, i) => +(v.distance - before[i]).toFixed(3))))
