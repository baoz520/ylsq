import * as THREE from 'three'

export class GroundSystem {
  constructor() {
    this.surfaces = new Map()

    this.raycaster = new THREE.Raycaster()

    this.down = new THREE.Vector3(0, -1, 0)

    this.origin = new THREE.Vector3()

    this.worldPosition = new THREE.Vector3()

    this.localPosition = new THREE.Vector3()
  }

  register(mesh, zone = 'outdoor') {
    if (!mesh?.isMesh) {
      throw new Error('地面检测必须注册实际地面Mesh')
    }

    if (!this.surfaces.has(zone)) {
      this.surfaces.set(zone, new Set())
    }

    this.surfaces.get(zone).add(mesh)

    return mesh
  }

  unregister(mesh, zone = 'outdoor') {
    this.surfaces.get(zone)?.delete(mesh)
  }

  isVisible(object) {
    let node = object

    while (node) {
      if (!node.visible) return false
      node = node.parent
    }

    return true
  }

  // 地面 Mesh 均为静态构件：世界包围盒只算一次并缓存，用来在射线检测前按 (x,z) 预筛，
  // 命中结果与对全部地面做射线检测完全一致，但每次只对 1~2 块地面真正求交
  getSurfaceBounds(surface) {
    let bounds = surface.userData.__groundBounds
    if (!bounds) {
      surface.updateWorldMatrix(true, false)
      bounds = new THREE.Box3().setFromObject(surface)
      surface.userData.__groundBounds = bounds
    }
    return bounds
  }

  getHeight(x, z, options = {}) {
    const {
      zone = 'outdoor',
      referenceY = 0,
      maxRise = 2,
      maxDrop = 5
    } = options

    const surfaces = this.surfaces.get(zone)

    if (!surfaces?.size) return null

    const candidates = []

    for (const surface of surfaces) {
      if (!this.isVisible(surface)) continue

      const bounds = this.getSurfaceBounds(surface)
      if (
        x < bounds.min.x - 0.01 || x > bounds.max.x + 0.01 ||
        z < bounds.min.z - 0.01 || z > bounds.max.z + 0.01
      ) {
        continue
      }

      surface.updateWorldMatrix(true, false)

      candidates.push(surface)
    }

    if (!candidates.length) return null

    this.origin.set(
      x,
      referenceY + maxRise,
      z
    )

    this.raycaster.set(
      this.origin,
      this.down
    )

    this.raycaster.near = 0

    this.raycaster.far =
      maxRise + maxDrop

    const hits = this.raycaster.intersectObjects(
      candidates,
      false
    )

    for (const hit of hits) {
      if (!hit.point) continue

      return hit.point.y
    }

    return null
  }

  placeAtWorldXZ(object, x, z, options = {}) {
    if (!object?.isObject3D) return false

    const {
      footOffset = 0,
      zone = 'outdoor',
      referenceY = 0,
      maxRise = 2,
      maxDrop = 5
    } = options

    const groundY = this.getHeight(x, z, {
      zone,
      referenceY,
      maxRise,
      maxDrop
    })

    if (groundY === null) {
      return false
    }

    this.localPosition.set(
      x,
      groundY + footOffset,
      z
    )

    if (object.parent) {
      object.parent.updateWorldMatrix(true, false)

      object.parent.worldToLocal(
        this.localPosition
      )
    }

    object.position.copy(this.localPosition)

    object.updateMatrixWorld(true)

    return true
  }

  snapToGround(object, options = {}) {
    if (!object?.isObject3D) return false

    object.updateWorldMatrix(true, true)

    object.getWorldPosition(
      this.worldPosition
    )

    return this.placeAtWorldXZ(
      object,
      this.worldPosition.x,
      this.worldPosition.z,
      options
    )
  }

  clear(zone) {
    if (zone !== undefined) {
      this.surfaces.delete(zone)
      return
    }

    this.surfaces.clear()
  }

  dispose() {
    this.clear()
  }
}
