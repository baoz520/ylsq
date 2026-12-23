import * as THREE from 'three'
import { VegetationGuard, pointSegmentDistanceXZ } from './VegetationGuard.js'

// V3.1.2 园区空间规则单一数据源。
// 这里的所有坐标就是 buildSite 里实际生成地面/场地 Mesh 时使用的世界坐标（root 位于原点，未做平移），
// 道路中心线、宽度、运动场、建筑入口、草坪范围都从同一份布局派生，禁止在别处另编一套坐标。

// ── 机动车环路：四段闭合矩形，宽 7（双向车道各 3.5）──
export const ROADS = [
  { id: 'ring-north', a: [-98, -80], b: [98, -80], width: 7, y: 0.02, color: '#3d4a66' },
  { id: 'ring-south', a: [-98, 88], b: [98, 88], width: 7, y: 0.02, color: '#3d4a66' },
  { id: 'ring-west', a: [-98, -80], b: [-98, 88], width: 7, y: 0.02, color: '#3d4a66' },
  { id: 'ring-east', a: [98, -80], b: [98, 88], width: 7, y: 0.02, color: '#3d4a66' },
]

// ── 人行步道（树干约束，不约束树冠）──
export const WALKWAYS = [
  { id: 'axis-north', a: [0, -38], b: [0, 12], width: 7, y: 0.035, color: '#4f4a79' },
  { id: 'axis-south', a: [0, 52], b: [0, 86], width: 7, y: 0.035, color: '#4f4a79' },
  { id: 'link-west-east-1', a: [-75, -30], b: [75, -30], width: 4, y: 0.035, color: '#4f4a79' },
  { id: 'link-west-east-2', a: [-75, 8], b: [75, 8], width: 4, y: 0.035, color: '#4f4a79' },
]

// 中央疗愈花园环形步道（RingGeometry 13~16.2，中心 (0,32)，等效宽 3.2）
export const GARDEN_RING = { center: [0, 32], inner: 13, outer: 16.2 }

// ── 场地/设施禁种矩形，rotationY 与 buildSite 中实际 group 旋转一致 ──
export const RECT_ZONES = [
  { id: 'sports-gateball', x: 30, z: 66, width: 34, depth: 19, rotationY: 0, type: 'sports', clearance: 1, useCrown: true },
  { id: 'sports-gateball-buffer', x: 30, z: 66, width: 40, depth: 25, rotationY: 0, type: 'sports-buffer', clearance: 1, useCrown: true },
  { id: 'sports-gym', x: 46, z: 46, width: 28, depth: 17, rotationY: 0, type: 'sports', clearance: 1, useCrown: true },
  { id: 'horticulture-garden', x: -50, z: 20, width: 24, depth: 13, rotationY: 0, type: 'garden-bed', clearance: 0.5, useCrown: true },
  { id: 'parking', x: 76, z: 74, width: 40, depth: 17, rotationY: 0, type: 'parking', clearance: 0.5, useCrown: true },
  { id: 'pavilion', x: -6, z: 27, width: 5.4, depth: 5.4, rotationY: 0, type: 'pavilion', clearance: 0.5, useCrown: true },
  // 景观廊架在 buildSite 中 rotation.y = Math.PI/2，检测必须使用同样的旋转角
  { id: 'rest-pergola', x: -24, z: 32, width: 5.25, depth: 3.36, rotationY: Math.PI / 2, type: 'pergola', clearance: 0.5, useCrown: true },
  { id: 'corridor-south', x: 0, z: -26, width: 5, depth: 34, rotationY: 0, type: 'corridor', clearance: 0.5, useCrown: true },
  { id: 'corridor-north', x: 0, z: 66, width: 5, depth: 26, rotationY: 0, type: 'corridor', clearance: 0.5, useCrown: true },
  { id: 'garden-plate', x: 0, z: 32, width: 26, depth: 26, rotationY: 0, type: 'garden-plate', clearance: 0.2, useCrown: false },
]

// ── 圆形设施（水池、花坛、长椅、路灯）──
const FLOWER_BEDS = [[-12, 32], [5, 22], [12.5, 30], [-2, 44]]
const GARDEN_BENCHES = Array.from({ length: 8 }, (_, i) => {
  const a = i / 8 * Math.PI * 2
  return [Math.cos(a) * 14.6, 32 + Math.sin(a) * 14.6]
})
const LAMPS = []
for (let z = -36; z <= 60; z += 16) if (Math.abs(z - 32) > 18) LAMPS.push([5.2, z])
for (let x = -90; x <= 90; x += 22) LAMPS.push([x, 84])
for (let i = 0; i < 12; i++) {
  const a = i / 12 * Math.PI * 2
  LAMPS.push([Math.cos(a) * 18.8, 32 + Math.sin(a) * 18.8])
}

export const CIRCLE_ZONES = [
  { id: 'pond', x: 8.5, z: 38.5, radius: 5.9, type: 'pond', clearance: 0.8, useCrown: false },
  ...FLOWER_BEDS.map(([x, z], i) => ({ id: `flowerbed-${i}`, x, z, radius: 1.53, type: 'flowerbed', clearance: 0.5, useCrown: true })),
  ...GARDEN_BENCHES.map(([x, z], i) => ({ id: `bench-${i}`, x, z, radius: 1.2, type: 'bench', clearance: 0.6, useCrown: false })),
  ...LAMPS.map(([x, z], i) => ({ id: `lamp-${i}`, x, z, radius: 0.4, type: 'lamp', clearance: 0.4, useCrown: true })),
]

// ── 允许种植的草坪范围（从实际地形绿地 plate 244×224 / 中心 (0,4) 提取）──
export const GRASS_AREAS = [
  [[-95, -76], [95, -76], [95, 84], [-95, 84]],
  [[-100, -104], [100, -104], [100, -84], [-100, -84]],
]

export const ROAD_CORNERS = [
  [-98, -80], [98, -80], [98, 88], [-98, 88],
]

// 四个转角的路口加宽铺装（直角转弯时车身对角会扫出单条车道的外缘，
// 真实道路在路口加宽；这里把角部作为真实路面的一部分注册，车道中心线与宽度不变）
export const CORNER_PATCHES = ROAD_CORNERS.map(([x, z]) => ({ x, z, size: 10 }))

// 停车场内真实静态车辆位置（停车场中心 (76,74)，9 个车位里 i%3!==2 的 6 个有车）。
// 停车场铺装矩形与东侧机动车道存在既有重叠（x 56~96 与道路 94.5~101.5），
// 因此车辆碰撞检查针对这些真实车体，而不是整块铺装，否则车道上的车会被永久拦停。
export const STATIC_PARKED_CARS = Array.from({ length: 9 }, (_, i) => ({ x: 76 - 16 + i * 4, z: 74, i }))
  .filter((c) => c.i % 3 !== 2)

// 把一段中心线转换成实际 plate 参数（与 buildSite 原建模完全一致）
export function segmentPlate(seg, extendEnds = false) {
  const dx = seg.b[0] - seg.a[0]
  const dz = seg.b[1] - seg.a[1]
  const length = Math.hypot(dx, dz)
  // extendEnds：机动车环路两端各外延半个路宽，使四个转角完整闭合（转角处原本有缺角，
  // 车辆转弯时地面射线检测会落空）。与 ROAD_RECTS 判定矩形保持一致。
  const run = extendEnds ? length + seg.width : length
  const horizontal = Math.abs(dx) > Math.abs(dz)
  return {
    w: horizontal ? run : seg.width,
    d: horizontal ? seg.width : run,
    x: (seg.a[0] + seg.b[0]) / 2,
    z: (seg.a[1] + seg.b[1]) / 2,
    y: seg.y,
    color: seg.color,
  }
}

export const toVec2 = (p) => ({ x: p[0], z: p[1] })
export const roadPoints = (road) => [toVec2(road.a), toVec2(road.b)]

// 环道步道等效折线（16 边形闭合，宽度取环宽）
export function gardenRingPoints() {
  const points = []
  const r = (GARDEN_RING.inner + GARDEN_RING.outer) / 2
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2
    points.push({ x: GARDEN_RING.center[0] + Math.cos(a) * r, z: GARDEN_RING.center[1] + Math.sin(a) * r })
  }
  points.push({ ...points[0] })
  return points
}

/**
 * 建立完整的禁止种植区域，全部使用世界坐标。
 */
export function createVegetationGuard(buildings = []) {
  const guard = new VegetationGuard()

  for (const road of ROADS) guard.addRoad(roadPoints(road), road.width, { type: 'road', clearance: 0.5, useCrown: true })
  for (const w of WALKWAYS) guard.addRoad([toVec2(w.a), toVec2(w.b)], w.width, { type: 'walkway', clearance: 0.6, useCrown: false })
  guard.addRoad(gardenRingPoints(), GARDEN_RING.outer - GARDEN_RING.inner, { type: 'walkway', clearance: 0.6, useCrown: false })

  for (const r of RECT_ZONES) guard.addRectangle(r)
  for (const c of CIRCLE_ZONES) guard.addCircle(c)

  for (const b of buildings) {
    guard.addRectangle({
      x: b.x, z: b.z, width: b.width + 3.2, depth: b.depth + 3.2, rotationY: 0,
      type: 'building', clearance: 0.5, useCrown: true,
    })
    // 入口保护：雨棚/台阶/入口广场，位于建筑 +Z 侧
    guard.addRectangle({
      x: b.x, z: b.z + b.depth / 2 + 5.5, width: 14, depth: 9, rotationY: 0,
      type: 'entrance', clearance: 1, useCrown: true,
    })
  }

  // 道路转折点、交叉路口、道路端点
  for (const [x, z] of ROAD_CORNERS) {
    guard.addRectangle({ x, z, width: 7, depth: 7, rotationY: 0, type: 'intersection', clearance: 0.5, useCrown: true })
  }

  for (const area of GRASS_AREAS) guard.addGrassArea(area.map(toVec2))

  return guard
}

/**
 * 按真实道路中心线 + 宽度生成行道树候选点。
 * 支持水平/垂直/斜向/折线路径：法线由切线方向计算，偏移 = 半宽 + 树冠半径 + 避让距离。
 */
export function roadsideTreeOrigins(roads, spacing = 11, crownRadius = 3.0, clearance = 0.5) {
  const origins = []
  for (const road of roads) {
    const a = toVec2(road.a), b = toVec2(road.b)
    const dx = b.x - a.x, dz = b.z - a.z
    const length = Math.hypot(dx, dz)
    if (length < 1) continue
    const dir = { x: dx / length, z: dz / length }
    const normals = [{ x: -dir.z, z: dir.x }, { x: dir.z, z: -dir.x }]
    const offset = road.width / 2 + crownRadius + clearance
    const count = Math.max(1, Math.floor(length / spacing))
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count * length
      const center = { x: a.x + dir.x * t, z: a.z + dir.z * t }
      for (const n of normals) {
        origins.push({ x: center.x + n.x * offset, z: center.z + n.z * offset, road: road.id })
      }
    }
  }
  return origins
}

/**
 * 从真实道路中心线派生闭合车道控制点。
 * offset 为车道中心相对道路中心线的偏移（内环 +width/4，外环 -width/4）。
 * 角点两侧各插入近角控制点，使 CatmullRom 的圆角内缩保持在路面半宽内。
 */
export function buildLanePoints(offset) {
  const x0 = -98 + offset, x1 = 98 - offset
  const z0 = -80 + offset, z1 = 88 - offset
  const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]
  const points = []
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4]
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const length = Math.hypot(dx, dz)
    const dir = [dx / length, dz / length]
    const push = (t) => points.push(new THREE.Vector3(a[0] + dir[0] * t, 0.02, a[1] + dir[1] * t))
    // 角点本身与近角控制点：把 CatmullRom 圆角内缩限制在车道半宽内，避免车身越出路缘
    push(0)
    push(0.9)
    push(2.6)
    push(6)
    for (let t = 20; t < length - 6; t += 20) push(t)
    push(length - 6)
    push(length - 2.6)
    push(length - 0.9)
  }
  return points
}

// ── 车辆占地区域检测辅助 ──
export function distanceToRoads(point, roads = ROADS) {
  let min = Infinity
  for (const road of roads) {
    min = Math.min(min, pointSegmentDistanceXZ(point, toVec2(road.a), toVec2(road.b)))
  }
  return min
}

function pointInRotatedRect(point, rect, pad = 0) {
  const dx = point.x - rect.x, dz = point.z - rect.z
  const cos = Math.cos(rect.rotationY || 0), sin = Math.sin(rect.rotationY || 0)
  const lx = dx * cos - dz * sin
  const lz = dx * sin + dz * cos
  return Math.abs(lx) <= rect.width / 2 + pad && Math.abs(lz) <= rect.depth / 2 + pad
}

// 道路段的世界坐标旋转矩形（中心线长度 × 实际宽度），四段矩形的并集即真实路面。
// 转弯/交叉路口处两个矩形自然重叠，避免把角部车辆误判为越界。
const ROAD_RECTS = [
  ...ROADS.map((road) => {
  const dx = road.b[0] - road.a[0], dz = road.b[1] - road.a[1]
  return {
    x: (road.a[0] + road.b[0]) / 2,
    z: (road.a[1] + road.b[1]) / 2,
    // 判定用矩形沿中心线两端各外延半个路宽，使四段在角部形成完整的 7×7 交叉区域，
    // 否则路缘余量会在转角处留下小缺口，把正常转弯的车身角点误判为越界。
    width: Math.hypot(dx, dz) + road.width,
    depth: road.width,
    rotationY: Math.atan2(-dz, dx),
  }
  }),
  // 路口加宽区域：直角转弯时车身对角扫出车道外缘的部分仍属于可通行路面
  ...CORNER_PATCHES.map((p) => ({ x: p.x, z: p.z, width: p.size, depth: p.size, rotationY: 0 })),
]

export function pointOnRoadNetwork(point, margin = 0) {
  return ROAD_RECTS.some((rect) => pointInRotatedRect(point, rect, -margin))
}

function bodyPoints(vehicle, position, yaw) {
  const hw = vehicle.width / 2, hl = vehicle.length / 2
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  const local = [
    [0, 0], [hw, hl], [-hw, hl], [hw, -hl], [-hw, -hl],
    [0, hl], [0, -hl], [hw, 0], [-hw, 0],
    [0, hl + 2], [0, hl + 4], // 前方制动范围（只做障碍检查，不做路面边界检查）
  ]
  return local.map(([lx, lz], index) => ({
    x: position.x + lx * cos + lz * sin,
    z: position.z - lx * sin + lz * cos,
    braking: index >= 9,
  }))
}

/**
 * 车辆完整占地校验：车身中心/四角/前后/两侧/制动范围必须位于允许通行区域，
 * 且与建筑、运动场、树、固定设施、其他车辆、行人保持距离。
 */
export function makeOccupancyValidator(context) {
  const { guard, traffic, pedestrians = [], roadHalfWidthMargin = 0.12 } = context

  return (vehicle, position, yaw) => {
    const points = bodyPoints(vehicle, position, yaw)

    // 车辆中心必须严格位于道路半宽内（留路缘余量），车身角点允许进入角部交叉区域
    if (distanceToRoads(points[0]) > 7 / 2 - roadHalfWidthMargin) return false

    for (const p of points) {
      // 车身几何采样点必须落在真实机动车道路面内（道路矩形并集，含补齐后的角部交叉口）。
      // 前方制动范围点在弯道处会暂时指向路外或路侧设施，只参与动态障碍检查，
      // 不判固定设施/路面边界，否则车辆会因预测点压到停车场边界而永久停车。
      // -0.02 为浮点边界容差（2cm），不改变实际道路边界
      if (!p.braking && !pointOnRoadNetwork(p, -0.02)) return false
      if (p.braking) {
        // 前方制动范围：发现其他车辆 / 行人时提前停车等待
        for (const other of traffic.vehicles) {
          if (other === vehicle || !other.root.visible) continue
          const q = other.root.getWorldPosition(new THREE.Vector3())
          if (Math.hypot(q.x - p.x, q.z - p.z) < (vehicle.width + other.width) / 2 + 0.4) return false
        }
        for (const pedestrian of pedestrians) {
          if (!pedestrian?.visible) continue
          const q = pedestrian.getWorldPosition(new THREE.Vector3())
          if (Math.hypot(q.x - p.x, q.z - p.z) < vehicle.width / 2 + 0.55) return false
        }
        continue
      }

      for (const rect of guard.rectangles) {
        if (['intersection', 'garden-plate', 'entrance', 'sports-buffer', 'parking'].includes(rect.type)) continue
        if (pointInRotatedRect(p, rect, 0.25)) return false
      }
      for (const c of STATIC_PARKED_CARS) {
        if (Math.hypot(p.x - c.x, p.z - c.z) < 1.35) return false
      }
      for (const circle of guard.circles) {
        if (Math.hypot(p.x - circle.x, p.z - circle.z) < circle.radius + 0.35) return false
      }
      // 附近树木粗筛后精确检测（不做全园区遍历）
      for (const tree of guard.trees) {
        if (Math.abs(tree.position.x - p.x) > 6 || Math.abs(tree.position.z - p.z) > 6) continue
        if (Math.hypot(p.x - tree.position.x, p.z - tree.position.z) < 0.85) return false
      }
    }

    // 其他动态车辆：按旋转后的车身矩形（OBB 保守判定）检查。
    // 相邻两条车道在角部中心距约 3.3 米，用中心距圆判据会把正常并行的两车误判为撞车并造成死锁。
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const toLocal = (p) => ({
      x: (p.x - position.x) * cos - (p.z - position.z) * sin,
      z: (p.x - position.x) * sin + (p.z - position.z) * cos,
    })
    for (const other of traffic.vehicles) {
      if (other === vehicle || !other.root.visible) continue
      const q = other.root.getWorldPosition(new THREE.Vector3())
      const c = toLocal(q)
      const halfW = (vehicle.width + other.width) / 2 + 0.15
      const halfL = (vehicle.length + other.length) / 2 * 0.82
      if (Math.abs(c.x) < halfW && Math.abs(c.z) < halfL) {
        // 角部交叉口优先级：内环优先通行，外环短暂等待；优先车不受非优先车阻挡，避免互相等待
        const atCorner = ROAD_CORNERS.some(([x, z]) => Math.hypot(position.x - x, position.z - z) < 9)
        if (atCorner && vehicle.route.id === 'ring-inner' && other.route.id === 'ring-outer') continue
        return false
      }
    }

    // 行人 / 轮椅兜底（TrafficSystem.hasPedestrianAhead 已提前刹车）
    for (const pedestrian of pedestrians) {
      if (!pedestrian?.visible) continue
      const q = pedestrian.getWorldPosition(new THREE.Vector3())
      if (Math.hypot(q.x - position.x, q.z - position.z) < vehicle.width / 2 + 0.55) return false
    }

    return true
  }
}

/** 沿整条路线密集采样，统计弯道越出道路边缘的数量。 */
export function auditRoutes(traffic, vehicles = traffic.vehicles) {
  const result = []
  for (const route of traffic.routes.values()) {
    const samples = 1000
    let maxDistance = 0
    let outOfBounds = 0
    for (let i = 0; i < samples; i++) {
      const p = traffic.getPoint(route, i / samples * route.length)
      const d = distanceToRoads(p)
      maxDistance = Math.max(maxDistance, d)
      if (d > 7 / 2 - 0.12) outOfBounds++
    }
    result.push({
      id: route.id,
      length: +route.length.toFixed(1),
      vehicles: route.vehicles.length,
      maxCenterlineDistance: +maxDistance.toFixed(3),
      outOfBounds,
    })
  }
  return result
}

/** 对已登记树木逐棵复核禁种规则，按冲突类型统计。 */
export function auditVegetation(guard) {
  const counts = {
    road: 0, roadTrunk: 0, roadCrown: 0, sports: 0, building: 0,
    entrance: 0, parking: 0, pavilion: 0, pergola: 0, walkway: 0,
    otherTree: 0, outsideGrass: 0, other: 0,
  }
  const details = []
  for (const tree of guard.trees) {
    const result = guard.check(tree.position, {
      crownRadius: tree.crownRadius,
      trunkRadius: 0.18,
      ignoreId: tree.id,
    })
    for (const type of result.conflicts) {
      if (type === 'road') counts.roadCrown++
      else if (type === 'sports' || type === 'sports-buffer' || type === 'sports-gym') counts.sports++
      else if (type === 'building') counts.building++
      else if (type === 'entrance') counts.entrance++
      else if (type === 'parking') counts.parking++
      else if (type === 'pavilion') counts.pavilion++
      else if (type === 'pergola') counts.pergola++
      else if (type === 'walkway') counts.walkway++
      else if (type === 'other-tree') counts.otherTree++
      else if (type === 'outside-grass') counts.outsideGrass++
      else counts.other++
    }
    if (result.conflicts.length) details.push({ id: tree.id, x: +tree.position.x.toFixed(2), z: +tree.position.z.toFixed(2), crownRadius: +tree.crownRadius.toFixed(2), conflicts: result.conflicts })
  }
  counts.road = counts.roadCrown
  return { trees: guard.trees.length, counts, details }
}
