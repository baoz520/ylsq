import * as THREE from 'three'

export class FloorStructureManager {
  constructor(buildingGroup) {
    this.buildingGroup = buildingGroup

    this.floors = new Map()
    this.exteriorObjects = new Set()

    this.savedVisibility = new Map()

    this.activeFloor = null
  }

  registerFloor(index, group) {
    if (!group?.isObject3D) {
      throw new Error('无效的楼层对象')
    }

    const key = String(index)

    group.userData.floorIndex = index
    group.userData.structureType = 'floor'

    this.floors.set(key, {
      index,
      group,
      basePosition: group.position.clone(),
      baseRotation: group.rotation.clone(),
      baseScale: group.scale.clone()
    })
  }

  registerExterior(object) {
    if (!object?.isObject3D) return

    this.exteriorObjects.add(object)
  }

  addFloorObject(index, object) {
    const floor = this.floors.get(String(index))

    if (!floor || !object?.isObject3D) {
      return false
    }

    object.userData.floorIndex = index

    // 将已有对象转移到对应楼层，并尽量保持世界变换。
    // 父级含非均匀缩放时需在生成阶段直接使用局部坐标。
    if (object.parent) {
      floor.group.attach(object)
    } else {
      floor.group.add(object)
    }

    return true
  }

  createFloorColumns(index, options) {
    const floor = this.floors.get(String(index))

    if (!floor) {
      throw new Error(`楼层不存在：${index}`)
    }

    const {
      width,
      depth,
      floorHeight,
      columnWidth = 0.42,
      inset = 0,
      color = '#e6e2d9'
    } = options

    if (
      ![width, depth, floorHeight, columnWidth]
        .every(v => Number.isFinite(v) && v > 0)
    ) {
      throw new Error('建筑立柱尺寸不正确')
    }

    const existing = floor.group.children.find(
      object => object.name === 'floor-structural-columns'
    )

    if (existing) return existing

    const group = new THREE.Group()

    group.name = 'floor-structural-columns'

    group.userData = {
      ...floor.group.userData,
      floorIndex: index,
      structureType: 'columns'
    }

    const geometry = new THREE.BoxGeometry(
      columnWidth,
      floorHeight,
      columnWidth
    )

    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.82,
      metalness: 0.015
    })

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const column = new THREE.Mesh(
          geometry,
          material
        )

        column.name =
          `floor-${index}-column-${sx}-${sz}`

        column.position.set(
          sx * (width / 2 - inset),
          floorHeight / 2,
          sz * (depth / 2 - inset)
        )

        column.castShadow = true
        column.receiveShadow = true

        column.userData = {
          ...floor.group.userData,
          floorIndex: index,
          structureType: 'column'
        }

        group.add(column)
      }
    }

    floor.group.add(group)

    return group
  }

  saveVisibility(object) {
    if (!this.savedVisibility.has(object)) {
      this.savedVisibility.set(object, object.visible)
    }
  }

  showOnlyFloor(index) {
    const key = String(index)

    if (!this.floors.has(key)) {
      return false
    }

    this.activeFloor = key

    for (const [floorKey, floor] of this.floors) {
      this.saveVisibility(floor.group)

      floor.group.visible = floorKey === key
    }

    // 屋顶、整栋外立面、独立设备等统一隐藏。
    for (const object of this.exteriorObjects) {
      this.saveVisibility(object)
      object.visible = false
    }

    return true
  }

  expandFloors(distance = 3) {
    const floors = [...this.floors.values()]
      .sort((a, b) => Number(a.index) - Number(b.index))

    floors.forEach((floor, index) => {
      this.saveVisibility(floor.group)

      floor.group.visible = true

      floor.group.position.copy(
        floor.basePosition
      )

      floor.group.position.y += index * distance
    })

    for (const object of this.exteriorObjects) {
      this.saveVisibility(object)
      object.visible = false
    }
  }

  restore() {
    for (const floor of this.floors.values()) {
      floor.group.position.copy(
        floor.basePosition
      )

      floor.group.rotation.copy(
        floor.baseRotation
      )

      floor.group.scale.copy(
        floor.baseScale
      )
    }

    for (const [object, visible] of this.savedVisibility) {
      object.visible = visible
    }

    this.savedVisibility.clear()

    this.activeFloor = null
  }

  dispose() {
    this.restore()

    this.floors.clear()
    this.exteriorObjects.clear()
  }
}
