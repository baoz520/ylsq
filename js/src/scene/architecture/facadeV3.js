import * as THREE from 'three'

// 馨福颐养 V3.0 建筑立面系统
// 所有构件均使用楼层局部坐标。

const materials = new Map()

function material(color, options = {}) {
  const key = JSON.stringify([color, options])

  if (!materials.has(key)) {
    materials.set(key, new THREE.MeshStandardMaterial({
      color,
      roughness: 0.72,
      metalness: 0.04,
      ...options,
    }))
  }

  return materials.get(key)
}

const palette = {
  stone: '#ded8cc',
  white: '#f0eee7',
  concrete: '#bcbab3',
  aluminum: '#58636b',
  bronze: '#977654',
  wood: '#a67c54',
  dark: '#344651',
  glass: '#638fa0',
  green: '#507c51',
  soil: '#564333',
}

// 按楼层及材质合并重复构件，减少绘制调用。
class FloorBatch {
  constructor(parent, building, floor) {
    this.parent = parent
    this.building = building
    this.floor = floor
    this.batches = new Map()
    this.temp = new THREE.Object3D()
  }

  add(w, h, d, x, y, z, mat, rotationY = 0) {
    if (![w, h, d, x, y, z, rotationY].every(Number.isFinite)) return
    if (w <= 0 || h <= 0 || d <= 0) return

    if (!this.batches.has(mat)) {
      this.batches.set(mat, [])
    }

    this.temp.position.set(x, y, z)
    this.temp.rotation.set(0, rotationY, 0)
    this.temp.scale.set(w, h, d)
    this.temp.updateMatrix()

    this.batches.get(mat).push(this.temp.matrix.clone())
  }

  finish() {
    for (const [mat, matrices] of this.batches) {
      if (!matrices.length) continue

      const mesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        mat,
        matrices.length,
      )

      matrices.forEach((matrix, index) => {
        mesh.setMatrixAt(index, matrix)
      })

      mesh.instanceMatrix.needsUpdate = true
      mesh.castShadow = !mat.transparent
      mesh.receiveShadow = true
      mesh.name = 'v3-building-facade'
      mesh.userData = {
        kind: 'floor',
        id: this.building.id,
        floor: this.floor,
      }

      mesh.computeBoundingSphere()
      this.parent.add(mesh)
    }

    this.batches.clear()
  }
}

function buildingStyle(b) {
  const name = `${b.name || ''}${b.short || ''}`

  if (/医疗|医院|医护/.test(name)) {
    return {
      wall: '#e8edeb',
      accent: '#719a9e',
      glass: '#648d9d',
      fins: true,
      curtain: true,
    }
  }

  if (/认知|记忆/.test(name)) {
    return {
      wall: '#e8dfca',
      accent: '#a67d52',
      glass: '#779797',
      fins: true,
      curtain: false,
    }
  }

  if (/活动|康复|服务/.test(name)) {
    return {
      wall: '#e2ded3',
      accent: '#886d53',
      glass: '#4d788a',
      fins: true,
      curtain: true,
    }
  }

  if (/护理|照护/.test(name)) {
    return {
      wall: '#e5e2d9',
      accent: '#818f83',
      glass: '#7499a1',
      fins: false,
      curtain: false,
    }
  }

  return {
    wall: '#e9e2d5',
    accent: '#a37c57',
    glass: '#7396a2',
    fins: false,
    curtain: false,
  }
}

function createMaterials(style) {
  return {
    wall: material(style.wall),
    accent: material(style.accent),
    slab: material(palette.stone),
    white: material(palette.white),
    concrete: material(palette.concrete),
    frame: material(palette.aluminum, {
      metalness: 0.58,
      roughness: 0.34,
    }),
    glass: material(style.glass, {
      metalness: 0.28,
      roughness: 0.16,
      envMapIntensity: 1.15,
    }),
    warmGlass: material('#ad9d80', {
      metalness: 0.15,
      roughness: 0.24,
      emissive: '#ffc581',
      emissiveIntensity: 0.14,
    }),
    railing: material('#95bdc7', {
      transparent: true,
      opacity: 0.46,
      roughness: 0.13,
      metalness: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    wood: material(palette.wood),
    dark: material(palette.dark),
    green: material(palette.green),
    soil: material(palette.soil),
  }
}

// 正立面、背立面与侧立面共用同一套局部坐标。
function createFace(batch, angle, offset) {
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)

  return (w, h, d, x, y, z, mat) => {
    const depth = offset + z
    batch.add(
      w, h, d,
      x * cos + depth * sin,
      y,
      -x * sin + depth * cos,
      mat,
      angle,
    )
  }
}

function buildWindow(face, x, width, bottom, height, m, warm) {
  const center = bottom + height / 2
  const frame = 0.075

  // 玻璃内嵌在墙洞内。
  face(width, height, 0.055, x, center, -0.075,
    warm ? m.warmGlass : m.glass)

  // 上下框。
  for (const y of [bottom, bottom + height]) {
    face(width + 0.12, frame, 0.17, x, y, 0.015, m.frame)
  }

  // 左右框。
  for (const side of [-1, 1]) {
    face(frame, height, 0.17,
      x + side * width / 2, center, 0.015, m.frame)
  }

  // 中间分格。
  face(0.055, height, 0.12, x, center, 0.015, m.frame)

  // 上部气窗。
  face(width, 0.045, 0.12,
    x, bottom + height * 0.77, 0.015, m.frame)

  // 外挑窗台。
  face(width + 0.22, 0.09, 0.42,
    x, bottom - 0.05, 0.09, m.white)
}

function buildBalcony(face, x, bayWidth, m) {
  const width = bayWidth - 0.34
  if (width < 1.3) return

  const depth = 1.65

  // 悬挑楼板。
  face(width, 0.18, depth, x, 0.39, depth / 2, m.slab)
  face(width, 0.11, 0.12, x, 0.34, depth, m.accent)

  // 阳台地面。
  face(width - 0.12, 0.035, depth - 0.12,
    x, 0.495, depth / 2, m.concrete)

  // 正面玻璃护栏。
  face(width - 0.15, 0.91, 0.045,
    x, 1.025, depth - 0.04, m.railing)

  // 顶部扶手。
  face(width, 0.075, 0.095,
    x, 1.53, depth - 0.04, m.frame)

  // 不锈钢立柱及两侧护栏。
  for (const side of [-1, 1]) {
    const edge = x + side * (width / 2 - 0.055)

    face(0.075, 1.08, 0.075,
      edge, 1.01, depth - 0.04, m.frame)

    face(0.045, 0.91, depth - 0.18,
      edge, 1.025, depth / 2, m.railing)

    face(0.075, 0.075, depth,
      edge, 1.53, depth / 2, m.frame)
  }

  face(0.055, 1.08, 0.075,
    x, 1.01, depth - 0.04, m.frame)

  // 阳台花箱。
  const planterX = x + width / 2 - 0.44

  face(0.58, 0.32, 0.42,
    planterX, 0.675, 1.1, m.wood)
  face(0.51, 0.035, 0.35,
    planterX, 0.85, 1.1, m.soil)

  for (let i = 0; i < 3; i++) {
    face(0.18, 0.2 + i * 0.045, 0.25,
      planterX - 0.17 + i * 0.17,
      0.94 + i * 0.022, 1.1, m.green)
  }
}

function buildAirConditioner(face, x, y, m) {
  face(0.78, 0.48, 0.32, x, y, 0.21, m.white)
  face(0.62, 0.36, 0.035, x, y, 0.39, m.dark)

  for (let i = 0; i < 6; i++) {
    face(0.63, 0.018, 0.025,
      x, y - 0.145 + i * 0.058, 0.418, m.frame)
  }

  for (const side of [-1, 1]) {
    face(0.055, 0.055, 0.4,
      x + side * 0.28, y - 0.27, 0.22, m.frame)
  }
}

function buildFace(batch, b, floor, fh, width, offset,
  angle, style, m, front, sideFace) {
  const face = createFace(batch, angle, offset)
  const slabTop = 0.32
  const wallHeight = fh - slabTop

  const balcony = front && b.balcony && floor > 1
  const roomCount = Number(b.perSide)
  const useRooms = !sideFace && roomCount > 0 && width > 10
  const margin = useRooms ? 4 : 0
  const usable = width - margin * 2
  const count = useRooms
    ? Math.max(1, Math.floor(roomCount))
    : Math.max(2, Math.round(width / (style.curtain ? 3.2 : 4.2)))
  const bay = usable / count

  // 两侧实体核心筒。
  if (margin > 0) {
    for (const sign of [-1, 1]) {
      const x = sign * (width / 2 - margin / 2)
      face(margin, wallHeight, 0.32,
        x, slabTop + wallHeight / 2, 0, m.wall)

      face(0.42, wallHeight, 0.28,
        x + sign * 0.95, slabTop + wallHeight / 2,
        0.22, m.accent)

      face(0.86, wallHeight * 0.58, 0.085,
        x, slabTop + wallHeight * 0.56, 0.2, m.glass)
    }
  }

  for (let i = 0; i < count; i++) {
    const x = -usable / 2 + (i + 0.5) * bay
    const isEntrance = front && floor === 1 && Math.abs(x) < 3.2
    const fullGlass = isEntrance || style.curtain || balcony
    const opening = bay * (fullGlass ? 0.86 : 0.69)
    const pier = (bay - opening) / 2
    const bottom = fullGlass ? 0.52 : 1.02
    const top = fh - (fullGlass ? 0.28 : 0.43)
    const windowHeight = top - bottom

    // 窗洞左右实体墙。
    for (const sign of [-1, 1]) {
      face(pier, wallHeight, 0.32,
        x + sign * (opening / 2 + pier / 2),
        slabTop + wallHeight / 2, 0, m.wall)
    }

    // 窗下墙及窗上梁。
    face(opening, bottom - slabTop, 0.32,
      x, (slabTop + bottom) / 2, 0, m.wall)

    face(opening, fh - top, 0.32,
      x, (fh + top) / 2, 0, m.wall)

    const warm = (i * 13 + floor * 7 + b.name?.length) % 9 === 0

    buildWindow(face, x, opening, bottom, windowHeight, m, warm)

    // 遮阳构件。
    if (!balcony && !isEntrance) {
      face(opening + 0.28, 0.1, 0.63,
        x, top + 0.13, 0.21, m.white)
    }

    // 竖向装饰翼墙。
    if (style.fins || i % 3 === 0) {
      face(0.16, wallHeight, style.fins ? 0.68 : 0.4,
        x - bay / 2 + 0.09,
        slabTop + wallHeight / 2, 0.19, m.accent)
    }

    if (balcony) {
      buildBalcony(face, x, bay, m)
    }

    if (sideFace && floor > 1 && i % 2 === 0 && !style.curtain) {
      buildAirConditioner(face, x, 0.68, m)
    }
  }

  // 楼层水平腰线。
  face(width + 0.18, 0.14, 0.42,
    0, 0.25, 0.085, m.white)
}

export function buildFacadeV3(floorGroup, b, floor, floorHeight) {
  const fh = Number(floorHeight)

  if (!(fh > 1.8 && b.width > 0 && b.depth > 0)) {
    throw new Error(`楼栋尺寸异常：${b.id}`)
  }

  const style = buildingStyle(b)
  const m = createMaterials(style)
  const batch = new FloorBatch(floorGroup, b, floor)

  // 主体楼板。
  batch.add(b.width, 0.32, b.depth,
    0, 0.16, 0, m.slab)

  // 南侧主立面。
  buildFace(batch, b, floor, fh,
    b.width, b.depth / 2, 0,
    style, m, true, false)

  // 北侧背立面。
  buildFace(batch, b, floor, fh,
    b.width, b.depth / 2, Math.PI,
    style, m, false, false)

  // 东西侧立面。
  for (const sign of [-1, 1]) {
    buildFace(batch, b, floor, fh,
      b.depth, b.width / 2, sign * Math.PI / 2,
      style, m, false, true)
  }

  // 四角结构柱。
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      batch.add(0.48, fh, 0.48,
        sx * b.width / 2,
        fh / 2,
        sz * b.depth / 2,
        m.white)
    }
  }

  batch.finish()
}

// 整个三维场景彻底销毁后再调用。
export function disposeFacadeV3Materials() {
  for (const mat of materials.values()) mat.dispose()
  materials.clear()
}
