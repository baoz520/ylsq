import * as THREE from 'three'

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

// 计算一个点到道路中心线段的水平距离。
export function pointSegmentDistanceXZ(point, a, b) {
  const dx = b.x - a.x
  const dz = b.z - a.z

  const lengthSq = dx * dx + dz * dz

  if (lengthSq < 0.000001) {
    return Math.hypot(
      point.x - a.x,
      point.z - a.z
    )
  }

  const t = clamp(
    (
      (point.x - a.x) * dx +
      (point.z - a.z) * dz
    ) / lengthSq,
    0,
    1
  )

  const closestX = a.x + dx * t
  const closestZ = a.z + dz * t

  return Math.hypot(
    point.x - closestX,
    point.z - closestZ
  )
}

// 圆形树冠与旋转矩形区域碰撞检测。
function circleIntersectsRect(point, radius, rect) {
  const dx = point.x - rect.x
  const dz = point.z - rect.z

  const cos = Math.cos(rect.rotationY)
  const sin = Math.sin(rect.rotationY)

  const localX = dx * cos - dz * sin
  const localZ = dx * sin + dz * cos

  const closestX = clamp(
    localX,
    -rect.width / 2,
    rect.width / 2
  )

  const closestZ = clamp(
    localZ,
    -rect.depth / 2,
    rect.depth / 2
  )

  return Math.hypot(
    localX - closestX,
    localZ - closestZ
  ) < radius
}

function pointInPolygon(point, polygon) {
  let inside = false

  for (
    let i = 0, j = polygon.length - 1;
    i < polygon.length;
    j = i++
  ) {
    const a = polygon[i]
    const b = polygon[j]

    const cross =
      (a.z > point.z) !== (b.z > point.z) &&
      point.x <
        (b.x - a.x) *
        (point.z - a.z) /
        (b.z - a.z) +
        a.x

    if (cross) inside = !inside
  }

  return inside
}

function polygonEdgeDistance(point, polygon) {
  let minDistance = Infinity

  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]

    minDistance = Math.min(
      minDistance,
      pointSegmentDistanceXZ(point, a, b)
    )
  }

  return minDistance
}

export class VegetationGuard {
  constructor() {
    this.roads = []
    this.rectangles = []
    this.circles = []
    this.polygons = []
    this.grassAreas = []
    this.trees = []
  }

  // 注册机动车道路和人行道路。
  addRoad(points, width, options = {}) {
    if (!points || points.length < 2) return

    this.roads.push({
      points,
      width,
      type: options.type ?? 'road',
      clearance: options.clearance ?? 0.5,
      useCrown: options.useCrown ?? true
    })
  }

  // 注册运动场、建筑、停车位等。
  addRectangle(options) {
    this.rectangles.push({
      x: options.x,
      z: options.z,
      width: options.width,
      depth: options.depth,
      rotationY: options.rotationY ?? 0,
      type: options.type ?? 'rectangle',
      clearance: options.clearance ?? 0.5,
      useCrown: options.useCrown ?? true
    })
  }

  // 注册圆形花坛、水池等。
  addCircle(options) {
    this.circles.push({
      x: options.x,
      z: options.z,
      radius: options.radius,
      type: options.type ?? 'circle',
      clearance: options.clearance ?? 0.5,
      useCrown: options.useCrown ?? true
    })
  }

  // 注册异形区域。
  addPolygon(points, options = {}) {
    if (!points || points.length < 3) return

    this.polygons.push({
      points,
      type: options.type ?? 'polygon',
      clearance: options.clearance ?? 0.5,
      useCrown: options.useCrown ?? true
    })
  }

  // 允许种植的草坪范围。
  addGrassArea(points) {
    if (points?.length >= 3) {
      this.grassAreas.push(points)
    }
  }

  check(position, options = {}) {
    const crownRadius = options.crownRadius ?? 1.8
    const trunkRadius = options.trunkRadius ?? 0.18

    const treeGap = options.treeGap ?? 0.15

    const conflicts = []

    // 树干必须处于合法绿化区域。
    if (this.grassAreas.length > 0) {
      const inGrass = this.grassAreas.some(area =>
        pointInPolygon(position, area) &&
        polygonEdgeDistance(position, area) >= trunkRadius
      )

      if (!inGrass) {
        conflicts.push('outside-grass')
      }
    }

    // 检查道路和完整树冠。
    for (const road of this.roads) {
      const radius = road.useCrown
        ? crownRadius
        : trunkRadius

      for (let i = 1; i < road.points.length; i++) {
        const distance = pointSegmentDistanceXZ(
          position,
          road.points[i - 1],
          road.points[i]
        )

        const minDistance =
          road.width / 2 +
          radius +
          road.clearance

        if (distance < minDistance) {
          conflicts.push(road.type)
          break
        }
      }
    }

    // 检查矩形区域，包括旋转后的网球场。
    for (const rect of this.rectangles) {
      const radius = rect.useCrown
        ? crownRadius
        : trunkRadius

      if (
        circleIntersectsRect(
          position,
          radius + rect.clearance,
          rect
        )
      ) {
        conflicts.push(rect.type)
      }
    }

    // 圆形水池及花坛检测。
    for (const circle of this.circles) {
      const radius = circle.useCrown
        ? crownRadius
        : trunkRadius

      const distance = Math.hypot(
        position.x - circle.x,
        position.z - circle.z
      )

      if (
        distance <
        radius +
        circle.radius +
        circle.clearance
      ) {
        conflicts.push(circle.type)
      }
    }

    // 异形建筑及入口广场。
    for (const polygon of this.polygons) {
      const radius = polygon.useCrown
        ? crownRadius
        : trunkRadius

      if (
        pointInPolygon(position, polygon.points) ||
        polygonEdgeDistance(
          position,
          polygon.points
        ) < radius + polygon.clearance
      ) {
        conflicts.push(polygon.type)
      }
    }

    // 树木之间的间距。
    for (const tree of this.trees) {
      if (tree.id === options.ignoreId) continue

      const distance = Math.hypot(
        position.x - tree.position.x,
        position.z - tree.position.z
      )

      const minDistance =
        (crownRadius + tree.crownRadius) * 0.85 +
        treeGap

      if (distance < minDistance) {
        conflicts.push('other-tree')
      }
    }

    return {
      valid: conflicts.length === 0,
      conflicts: [...new Set(conflicts)]
    }
  }

  findPosition(origin, options = {}) {
    if (this.grassAreas.length === 0) {
      return null
    }

    const step = options.step ?? 0.5

    const maxDistance =
      options.maxDistance ?? 5

    if (this.check(origin, options).valid) {
      return origin.clone()
    }

    // 按距离由近到远寻找合法位置。
    for (
      let distance = step;
      distance <= maxDistance;
      distance += step
    ) {
      const samples = Math.max(
        12,
        Math.ceil(2 * Math.PI * distance / step)
      )

      for (let i = 0; i < samples; i++) {
        const angle = i / samples * Math.PI * 2

        const candidate = new THREE.Vector3(
          origin.x + Math.cos(angle) * distance,
          origin.y,
          origin.z + Math.sin(angle) * distance
        )

        if (this.check(candidate, options).valid) {
          return candidate
        }
      }
    }

    return null
  }

  registerTree(id, position, crownRadius) {
    this.trees.push({
      id,
      position: position.clone(),
      crownRadius
    })
  }

  clear() {
    this.roads.length = 0
    this.rectangles.length = 0
    this.circles.length = 0
    this.polygons.length = 0
    this.grassAreas.length = 0
    this.trees.length = 0
  }
}

// 在生成后计算真实树冠半径。
export function getTreeCrownRadius(tree) {
  tree.updateWorldMatrix(true, true)

  const rootPosition =
    tree.getWorldPosition(new THREE.Vector3())

  const crown =
    tree.getObjectByName('Crown') ?? tree

  const bounds = new THREE.Box3()
    .setFromObject(crown, true)

  if (bounds.isEmpty()) return 0

  const dx = Math.max(
    Math.abs(bounds.min.x - rootPosition.x),
    Math.abs(bounds.max.x - rootPosition.x)
  )

  const dz = Math.max(
    Math.abs(bounds.min.z - rootPosition.z),
    Math.abs(bounds.max.z - rootPosition.z)
  )

  return Math.hypot(dx, dz)
}

// 树木放置接入函数。
export function placeTreeSafely(
  tree,
  vegetationGuard,
  groundSystem,
  options = {}
) {
  tree.updateWorldMatrix(true, true)

  const origin = tree.getWorldPosition(
    new THREE.Vector3()
  )

  const crownRadius = getTreeCrownRadius(tree)

  if (
    !Number.isFinite(crownRadius) ||
    crownRadius <= 0
  ) {
    return false
  }

  const candidate = vegetationGuard.findPosition(
    origin,
    {
      crownRadius,
      trunkRadius: options.trunkRadius ?? 0.18,
      maxDistance: options.maxDistance ?? 5,
      step: 0.4
    }
  )

  if (!candidate) {
    return false
  }

  const placed = groundSystem.placeAtWorldXZ(
    tree,
    candidate.x,
    candidate.z,
    {
      zone: options.zone ?? 'outdoor',
      referenceY: options.referenceY ?? origin.y,
      maxRise: 2,
      maxDrop: 5,
      footOffset: options.footOffset ?? 0
    }
  )

  if (!placed) return false

  vegetationGuard.registerTree(
    tree.uuid,
    candidate,
    crownRadius
  )

  return true
}
