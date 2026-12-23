import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'
import { distanceToRoads } from '../../src/scene/core/SiteLayout.js'

// V3.1.2 车辆完整路线三圈运行验收（同步推进，不依赖浏览器帧率）
const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const traffic = world.traffic
const people = world.peopleSystem

const report = {
  dt: 0.05,
  simulatedSeconds: 0,
  laps: [],
  vehicleCollisions: 0,
  pedestrianCollisions: 0,
  roadOutOfBounds: 0,
  stoppedFrames: 0,
  turnFrames: 0,
  maxSpeed: 0,
  vehiclePairs: [],
}

const totals = traffic.vehicles.map(() => 0)
const stopCount = traffic.vehicles.map(() => 0)
const tmp = new THREE.Vector3()

// 至少 3 圈：取最长路线 740.8m，最慢车 3.0m/s → 3 圈需 741s，留余量到 820s
const steps = Math.ceil(820 / 0.05)
for (let step = 0; step < steps; step++) {
  traffic.update(0.05)
  people.update(0.05)
  report.simulatedSeconds += 0.05

  const positions = traffic.vehicles.map((v) => v.root.getWorldPosition(new THREE.Vector3()))
  for (let i = 0; i < traffic.vehicles.length; i++) {
    const v = traffic.vehicles[i]
    totals[i] += v.speed * 0.05
    report.maxSpeed = Math.max(report.maxSpeed, v.speed)
    if (v.speed < 0.05) { stopCount[i]++; report.stoppedFrames++ }
    if (distanceToRoads(positions[i]) > 3.5 - 0.12) report.roadOutOfBounds++
    if (!v.root.visible) continue
    const p = positions[i]
    // 车头朝向与前方路径夹角视为转弯
    const ahead = traffic.getPoint(v.route, v.distance + 5)
    const dir = ahead.clone().sub(p)
    dir.y = 0
    if (dir.lengthSq() > 0.0001) {
      dir.normalize()
      const yaw = new THREE.Euler().setFromQuaternion(v.root.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y
      if (Math.abs(Math.atan2(dir.x, dir.z) - yaw) > 0.12) report.turnFrames++
    }
  }
  // 车辆互相碰撞（不同路线/交叉路口）
  for (let i = 0; i < positions.length; i++) {
    for (let j = i + 1; j < positions.length; j++) {
      const vi = traffic.vehicles[i], vj = traffic.vehicles[j]
      if (!vi.root.visible || !vj.root.visible) continue
      const d = positions[i].distanceTo(positions[j])
      if (d < (vi.length + vj.length) / 2 * 0.6) {
        report.vehicleCollisions++
        if (report.vehiclePairs.length < 10) report.vehiclePairs.push({ i, j, d: +d.toFixed(2), step })
      }
    }
  }
  // 车辆与行人 / 轮椅
  for (const pedestrian of traffic.pedestrians) {
    if (!pedestrian?.visible) continue
    const q = pedestrian.getWorldPosition(tmp)
    for (let i = 0; i < positions.length; i++) {
      if (!traffic.vehicles[i].root.visible) continue
      if (Math.hypot(q.x - positions[i].x, q.z - positions[i].z) < traffic.vehicles[i].width / 2 + 0.4) {
        report.pedestrianCollisions++
      }
    }
  }
}

report.laps = traffic.vehicles.map((v, i) => ({
  route: v.route.id,
  totalDistance: +totals[i].toFixed(1),
  laps: +(totals[i] / v.route.length).toFixed(2),
  stoppedFrames: stopCount[i],
  visible: v.root.visible,
  speed: +v.speed.toFixed(2),
}))
report.successfulThreeLaps = report.laps.every(l => l.laps >= 3)

console.log(JSON.stringify(report, null, 2))
