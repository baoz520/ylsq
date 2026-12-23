import * as THREE from 'three'
import { createHuman } from './HumanModel.js'

export class PeopleSystem {
  constructor(parent, groundSystem) {
    this.parent = parent

    this.groundSystem = groundSystem

    this.people = []

    this.time = 0

    this.group = new THREE.Group()

    this.group.name = 'community-life-people'

    parent.add(this.group)
  }

  addWalker(points, options = {}) {
    if (!Array.isArray(points) || points.length < 2) {
      return null
    }

    // 路径控制点：[x, z] 为园区地面水平坐标（本项目 buildSite 的步道中心线），
    // 或 THREE.Vector3 / [x, y, z]。y 一律交给 GroundSystem 检测，
    // 禁止把二元点误当成 XY 平面坐标（旧版正是此处导致人物在空中行走）。
    const positions = points.map(point =>
      point.isVector3
        ? point.clone()
        : point.length === 2
          ? new THREE.Vector3(point[0], 0, point[1])
          : new THREE.Vector3(...point)
    )

    const path = new THREE.CurvePath()

    for (let i = 1; i < positions.length; i++) {
      path.add(
        new THREE.LineCurve3(
          positions[i - 1],
          positions[i]
        )
      )
    }

    const length = path.getLength()

    if (length < 0.01) return null

    const human = createHuman(options)

    // 首次地面检测前不显示，避免加载瞬间出现在半空中
    human.root.visible = false

    this.group.add(human.root)

    // startOffset：初始位置占全程的比例（0~1），用于同一条步道多人错开起点；
    // direction：初始行进方向（1 沿路径正向，-1 反向）。
    const startOffset = THREE.MathUtils.clamp(options.startOffset ?? 0, 0, 1)

    const person = {
      human,
      path,
      length,
      speed: options.speed ?? 0.68,
      distance: startOffset * length,
      direction: options.direction === -1 ? -1 : 1,
      wait: 0,
      walking: true,
      clock: 0,
      footOffset: options.footOffset ?? 0,
      groundReferenceY: options.groundReferenceY ?? 0,
      groundZone: options.groundZone ?? 'outdoor',
      grounded: false,
      pathSpace: options.pathSpace ?? 'local'
    }

    human.root.position.copy(positions[0])

    this.people.push(person)

    return person
  }

  addSeated(position, rotation = 0, options = {}) {
    const human = createHuman({
      ...options,
      seated: true
    })

    human.root.position.set(...position)
    human.root.rotation.y = rotation

    this.group.add(human.root)

    this.people.push({
      human,
      walking: false,
      clock: 0
    })

    return human
  }

  addStanding(position, rotation = 0, options = {}) {
    const human = createHuman(options)

    human.root.position.set(...position)
    human.root.rotation.y = rotation

    this.group.add(human.root)

    // 站立人物添加后立即做一次地面检测，禁止统一写死 position.y = 0
    const placed = this.groundSystem?.snapToGround(
      human.root,
      {
        zone: options.groundZone ?? 'outdoor',
        referenceY: options.groundReferenceY ?? 0,
        footOffset: options.footOffset ?? 0
      }
    )

    human.root.visible = placed !== false

    this.people.push({
      human,
      walking: false,
      clock: 0
    })

    return human
  }

  update(delta) {
    const dt = Math.min(
      Math.max(delta, 0),
      0.05
    )

    this.time += dt

    if (!this.group.visible) return

    for (const person of this.people) {
      person.clock += dt

      if (!person.walking) {
        person.human.update(
          person.clock,
          false
        )

        continue
      }

      if (person.wait > 0) {
        person.wait -= dt

        person.human.update(
          person.clock,
          false
        )

        continue
      }

      const previousDistance = person.distance

      person.distance +=
        dt * person.speed * person.direction

      if (person.distance >= person.length) {
        person.distance = person.length

        person.direction = -1

        person.wait = 2
      }

      if (person.distance <= 0) {
        person.distance = 0

        person.direction = 1

        person.wait = 1.5
      }

      const progress = THREE.MathUtils.clamp(
        person.distance / person.length,
        0,
        1
      )

      const pathPoint =
        person.path.getPointAt(progress)

      const tangent =
        person.path.getTangentAt(progress)

      tangent.multiplyScalar(person.direction)

      const worldPoint = pathPoint.clone()

      if (person.pathSpace !== 'world') {
        this.group.localToWorld(worldPoint)
      }

      const root = person.human.root

      const placed =
        this.groundSystem?.placeAtWorldXZ(
          root,
          worldPoint.x,
          worldPoint.z,
          {
            zone: person.groundZone,

            referenceY:
              person.groundReferenceY,

            maxRise: person.grounded ? 0.35 : 2,

            maxDrop: person.grounded ? 0.5 : 5,

            footOffset: person.footOffset
          }
        )

      // 找不到地面时不继续前进。
      if (!placed) {
        person.distance = previousDistance

        person.direction *= -1

        person.wait = 1.5

        if (!person.grounded) {
          root.visible = false
        }

        person.human.update(
          person.clock,
          false
        )

        continue
      }

      root.visible = true

      person.grounded = true

      const worldPosition =
        root.getWorldPosition(
          new THREE.Vector3()
        )

      person.groundReferenceY =
        worldPosition.y - person.footOffset

      // 世界路径切换到人物父级的局部方向。
      if (person.pathSpace === 'world') {
        const parentQuaternion =
          this.group.getWorldQuaternion(
            new THREE.Quaternion()
          )

        tangent.applyQuaternion(
          parentQuaternion.invert()
        )
      }

      root.rotation.y = Math.atan2(
        tangent.x,
        tangent.z
      )

      person.human.update(
        person.clock * person.speed / 0.68,
        true
      )
    }
  }

  setVisible(visible) {
    this.group.visible = visible
  }

  dispose() {
    this.parent.remove(this.group)
    this.group.clear()
    this.people.length = 0
  }
}
