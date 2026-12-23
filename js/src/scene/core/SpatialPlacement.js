import * as THREE from 'three'

export class SpatialPlacement {
  constructor() {
    this.entries = new Map()
  }

  getBounds(object) {
    object.updateWorldMatrix(true, true)

    return new THREE.Box3()
      .setFromObject(object, true)
  }

  register(object, options = {}) {
    if (!object?.isObject3D) {
      return false
    }

    const bounds = options.bounds
      ? options.bounds.clone()
      : this.getBounds(object)

    if (bounds.isEmpty()) {
      return false
    }

    this.entries.set(object.uuid, {
      object,

      bounds,

      type: options.type ?? 'model',

      zone: options.zone ?? 'outdoor',

      clearance: options.clearance ?? 0,

      fixed: options.fixed ?? false
    })

    return true
  }

  unregister(object) {
    if (!object) return

    this.entries.delete(object.uuid)
  }

  update(object) {
    const entry = this.entries.get(object.uuid)

    if (!entry) return false

    entry.bounds = this.getBounds(object)

    return true
  }

  intersectsXZ(a, b, clearance = 0) {
    return (
      a.min.x < b.max.x + clearance &&
      a.max.x > b.min.x - clearance &&
      a.min.z < b.max.z + clearance &&
      a.max.z > b.min.z - clearance
    )
  }

  findConflicts(object, options = {}) {
    const {
      zone = 'outdoor',
      clearance = 0.1,
      ignore = [],
      useHeight = false
    } = options

    const bounds = this.getBounds(object)

    if (bounds.isEmpty()) return []

    const conflicts = []

    for (const entry of this.entries.values()) {
      if (entry.object === object) continue

      if (entry.zone !== zone) continue

      if (ignore.includes(entry.object)) continue

      const padding = Math.max(
        clearance,
        entry.clearance
      )

      if (!this.intersectsXZ(
        bounds,
        entry.bounds,
        padding
      )) {
        continue
      }

      if (useHeight) {
        const overlapsHeight =
          bounds.min.y < entry.bounds.max.y &&
          bounds.max.y > entry.bounds.min.y

        if (!overlapsHeight) continue
      }

      conflicts.push(entry)
    }

    return conflicts
  }

  tryPlace(object, positions, options = {}) {
    const original = object.position.clone()

    for (const candidate of positions) {
      object.position.copy(candidate)

      object.updateWorldMatrix(true, true)

      if (
        options.validate &&
        !options.validate(object)
      ) {
        continue
      }

      const conflicts = this.findConflicts(
        object,
        options
      )

      if (conflicts.length === 0) {
        this.register(object, options)

        return true
      }
    }

    object.position.copy(original)

    object.updateWorldMatrix(true, true)

    return false
  }

  audit() {
    const entries = [...this.entries.values()]

    const result = []

    for (let i = 0; i < entries.length; i++) {
      const a = entries[i]

      for (let j = i + 1; j < entries.length; j++) {
        const b = entries[j]

        if (a.zone !== b.zone) continue

        const clearance = Math.max(
          a.clearance,
          b.clearance
        )

        if (!this.intersectsXZ(
          a.bounds,
          b.bounds,
          clearance
        )) {
          continue
        }

        result.push({
          zone: a.zone,

          objectA: a.object.name || a.object.uuid,

          objectB: b.object.name || b.object.uuid,

          typeA: a.type,

          typeB: b.type
        })
      }
    }

    return result
  }

  clear(zone) {
    if (zone === undefined) {
      this.entries.clear()
      return
    }

    for (const [key, entry] of this.entries) {
      if (entry.zone === zone) {
        this.entries.delete(key)
      }
    }
  }
}
