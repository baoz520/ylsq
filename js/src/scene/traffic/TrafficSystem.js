import * as THREE from 'three'

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function moveTowards(current, target, amount) {
  if (current < target) {
    return Math.min(current + amount, target)
  }

  return Math.max(current - amount, target)
}

export class TrafficSystem {
  constructor(parent, groundSystem) {
    this.parent = parent

    this.groundSystem = groundSystem

    this.group = new THREE.Group()

    this.group.name = 'campus-traffic'

    parent.add(this.group)

    this.routes = new Map()

    this.vehicles = []

    this.enabled = true

    this.pedestrians = []

    this.canOccupy = null

    this.tempMatrix = new THREE.Matrix4()
    this.tempQuaternion = new THREE.Quaternion()
    this.parentQuaternion = new THREE.Quaternion()
    this.upAxis = new THREE.Vector3(0, 1, 0)
    this.pedestrianPoints = []
  }

  // 传入真实车道的世界坐标闭合路径。
  addRoute(id, points, options = {}) {
    if (!points || points.length < 4) {
      throw new Error('车辆闭合路线控制点不足')
    }

    const positions = points.map(point =>
      point.isVector3
        ? point.clone()
        : new THREE.Vector3(...point)
    )

    if (
      positions[0].distanceToSquared(
        positions[positions.length - 1]
      ) < 0.000001
    ) {
      positions.pop()
    }

    if (positions.length < 4) {
      throw new Error('车辆路线缺少有效控制点')
    }

    const curve = new THREE.CatmullRomCurve3(
      positions,
      true,
      'centripetal'
    )

    curve.arcLengthDivisions = 1000

    const length = curve.getLength()

    if (length <= 1) {
      throw new Error('车辆路线长度异常')
    }

    const route = {
      id,
      curve,
      length,

      speedLimit: options.speedLimit ?? 3.5,

      vehicles: []
    }

    this.routes.set(id, route)

    return route
  }

  addVehicle(model, routeId, options = {}) {
    const route = this.routes.get(routeId)

    if (!route) {
      throw new Error(`车辆路线不存在 ${routeId}`)
    }

    const progress = clamp(
      options.progress ?? 0,
      0,
      0.999999
    )

    const vehicle = {
      root: model,

      route,

      distance: progress * route.length,

      speed: 0,

      maxSpeed: options.maxSpeed ?? 3.6,

      acceleration: options.acceleration ?? 1.2,

      braking: options.braking ?? 3.5,

      length: options.length ?? 4.5,

      width: options.width ?? 1.85,

      minGap: options.minGap ?? 3,

      groundOffset: options.groundOffset ?? 0,

      wheelRadius: options.wheelRadius ?? 0.31,

      wheels: options.wheels ?? [],

      yawOffset: options.yawOffset ?? 0,

      grounded: false
    }

    model.visible = false

    model.userData.decorative = true

    this.group.add(model)

    route.vehicles.push(vehicle)

    this.vehicles.push(vehicle)

    return vehicle
  }

  setPedestrians(objects) {
    this.pedestrians = objects ?? []
  }

  setOccupancyValidator(callback) {
    this.canOccupy = callback
  }

  getPoint(route, distance) {
    const wrapped =
      ((distance % route.length) + route.length) %
      route.length

    return route.curve.getPointAt(
      wrapped / route.length
    )
  }

  getFrontGap(vehicle) {
    let gap = Infinity

    for (const other of vehicle.route.vehicles) {
      if (vehicle === other) continue

      let distance =
        other.distance - vehicle.distance

      if (distance < 0) {
        distance += vehicle.route.length
      }

      const freeDistance =
        distance -
        (vehicle.length + other.length) / 2

      gap = Math.min(gap, freeDistance)
    }

    return gap
  }

  hasPedestrianAhead(vehicle) {
    const route = vehicle.route

    const stoppingDistance =
      vehicle.length / 2 +
      2 +
      vehicle.speed * 0.6 +
      vehicle.speed * vehicle.speed /
      (2 * vehicle.braking)

    const points = this.pedestrianPoints

    if (!points.length) return false

    // 判定条件与原先等价（任一可见行人与车前方路径采样点距离过近即让行），
    // 只是把路径采样放到人物循环外：每辆车每帧只算约 20 次曲线点，而不是 20×人数次
    for (
      let offset = 0;
      offset <= stoppingDistance;
      offset += 0.5
    ) {
      const pathPoint = this.getPoint(
        route,
        vehicle.distance + offset
      )

      for (let i = 0; i < points.length; i++) {
        const point = points[i]

        const distance = Math.hypot(
          point.x - pathPoint.x,
          point.z - pathPoint.z
        )

        if (
          distance < vehicle.width / 2 + 0.6 &&
          Math.abs(point.y - pathPoint.y) < 2
        ) {
          return true
        }
      }
    }

    return false
  }

  getTurnSpeed(vehicle) {
    const route = vehicle.route

    const a = this.getPoint(route, vehicle.distance)

    const b = this.getPoint(
      route,
      vehicle.distance + 2.5
    )

    const c = this.getPoint(
      route,
      vehicle.distance + 5
    )

    const directionA =
      b.clone().sub(a).normalize()

    const directionB =
      c.clone().sub(b).normalize()

    const angle =
      directionA.angleTo(directionB)

    const factor = clamp(
      1 - angle * 1.4,
      0.35,
      1
    )

    return Math.min(
      vehicle.maxSpeed,
      route.speedLimit
    ) * factor
  }

  updateVehicle(vehicle, dt) {
    let targetSpeed = this.getTurnSpeed(vehicle)

    const gap = this.getFrontGap(vehicle)

    const availableDistance =
      Math.max(0, gap - vehicle.minGap)

    const safeSpeed = Math.sqrt(
      2 * vehicle.braking * availableDistance
    )

    targetSpeed = Math.min(
      targetSpeed,
      safeSpeed
    )

    if (this.hasPedestrianAhead(vehicle)) {
      targetSpeed = 0
    }

    const rate =
      targetSpeed > vehicle.speed
        ? vehicle.acceleration
        : vehicle.braking

    vehicle.speed = moveTowards(
      vehicle.speed,
      targetSpeed,
      rate * dt
    )

    const travel = Math.min(
      vehicle.speed * dt,
      availableDistance
    )

    const nextDistance =
      (vehicle.distance + travel) %
      vehicle.route.length

    const position = this.getPoint(
      vehicle.route,
      nextDistance
    )

    const ahead = this.getPoint(
      vehicle.route,
      nextDistance + 0.65
    )

    const direction =
      ahead.clone().sub(position)

    direction.y = 0

    if (direction.lengthSq() < 0.000001) {
      return
    }

    direction.normalize()

    const yaw =
      Math.atan2(direction.x, direction.z) +
      vehicle.yawOffset

    // 外部接入实际道路边界及车辆碰撞检测。
    if (
      typeof this.canOccupy !== 'function' ||
      !this.canOccupy(vehicle, position, yaw)
    ) {
      vehicle.speed = 0
      return
    }

    const grounded =
      this.groundSystem.placeAtWorldXZ(
        vehicle.root,
        position.x,
        position.z,
        {
          zone: 'vehicle-road',

          referenceY: position.y,

          maxRise: 1,

          maxDrop: 2,

          footOffset: vehicle.groundOffset
        }
      )

    if (!grounded) {
      vehicle.speed = 0

      if (!vehicle.grounded) {
        vehicle.root.visible = false
      }

      return
    }

    vehicle.distance = nextDistance

    vehicle.grounded = true

    vehicle.root.visible = true

    this.tempQuaternion.setFromAxisAngle(
      this.upAxis,
      yaw
    )

    this.group.getWorldQuaternion(
      this.parentQuaternion
    )

    this.tempQuaternion.premultiply(
      this.parentQuaternion.invert()
    )

    vehicle.root.quaternion.copy(
      this.tempQuaternion
    )

    const wheelRotation =
      travel / vehicle.wheelRadius

    for (const wheel of vehicle.wheels) {
      wheel.rotation.x += wheelRotation
    }
  }

  update(delta) {
    if (!this.enabled || !this.group.visible) {
      return
    }

    const dt = clamp(delta, 0, 0.05)

    // 每帧只取一次行人世界坐标，供所有车辆复用
    const points = this.pedestrianPoints
    points.length = 0
    for (const pedestrian of this.pedestrians) {
      if (!pedestrian?.visible) continue
      points.push(pedestrian.getWorldPosition(new THREE.Vector3()))
    }

    for (const vehicle of this.vehicles) {
      this.updateVehicle(vehicle, dt)
    }
  }

  setEnabled(enabled) {
    this.enabled = enabled

    this.group.visible = enabled
  }

  dispose() {
    this.parent.remove(this.group)

    this.group.clear()

    this.routes.clear()

    this.vehicles.length = 0

    this.pedestrians.length = 0
  }
}
