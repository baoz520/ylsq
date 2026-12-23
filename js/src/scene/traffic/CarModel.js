import * as THREE from 'three'

// V3.1.2 动态展示车辆：几何体与材质按参数共享，5 辆车复用同一批资源。
// 车头朝局部 +Z，与 TrafficSystem 的 yaw = atan2(direction.x, direction.z) 一致。
const geometryCache = new Map()
const materialCache = new Map()

function geometry(key, create) {
  if (!geometryCache.has(key)) geometryCache.set(key, create())
  return geometryCache.get(key)
}

function material(color, options = {}) {
  const key = color + '|' + JSON.stringify(options)
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.18, ...options }))
  }
  return materialCache.get(key)
}

function box(parent, w, h, d, color, x, y, z, options = {}) {
  const mesh = new THREE.Mesh(
    geometry(`box|${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)),
    material(color, options),
  )
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.raycast = () => {}
  parent.add(mesh)
  return mesh
}

const WHEEL_RADIUS = 0.31

function wheel(parent, x, z) {
  const group = new THREE.Group()
  group.position.set(x, WHEEL_RADIUS, z)

  const tire = new THREE.Mesh(
    geometry('tire', () => {
      const g = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.19, 18)
      g.rotateZ(Math.PI / 2)
      return g
    }),
    material('#20242c', { roughness: 0.92 }),
  )
  tire.castShadow = true
  tire.raycast = () => {}
  group.add(tire)

  const hub = new THREE.Mesh(
    geometry('hub', () => {
      const g = new THREE.CylinderGeometry(0.16, 0.16, 0.2, 12)
      g.rotateZ(Math.PI / 2)
      return g
    }),
    material('#a9b4bd', { metalness: 0.65, roughness: 0.35 }),
  )
  hub.raycast = () => {}
  group.add(hub)

  parent.add(group)
  return group
}

/**
 * 创建一辆小汽车。
 * @returns {{root: THREE.Group, wheels: THREE.Group[], headlights: THREE.Mesh[], length: number, width: number}}
 */
export function createCar(options = {}) {
  const {
    body = '#e9edf2',
    roof = '#dfe6ee',
    length = 4.5,
    width = 1.85,
    height = 1.42,
    glass = '#7c9ab0',
    accent = '#3b4b60',
    bus = false,
  } = options

  const root = new THREE.Group()
  root.name = options.name || 'campus-car'
  root.userData.decorative = true

  const halfL = length / 2
  const halfW = width / 2

  // 车身（底盘 + 上部）
  box(root, width, 0.52, length, body, 0, 0.62, 0)
  box(root, width - 0.06, 0.16, length - 0.24, accent, 0, 0.32, 0)

  // 车顶
  const roofLength = bus ? length - 1.0 : length * 0.52
  box(root, width - 0.22, 0.1, roofLength, roof, 0, height, bus ? -0.1 : -0.18)

  // 前后挡风玻璃
  const windshield = box(root, width - 0.24, bus ? 0.62 : 0.5, 0.07, glass,
    0, bus ? 1.06 : 1.12, bus ? roofLength / 2 - 0.1 : roofLength / 2 - 0.18,
    { metalness: 0.35, roughness: 0.18 })
  windshield.rotation.x = bus ? 0.08 : -0.34
  const rearGlass = box(root, width - 0.24, bus ? 0.62 : 0.44, 0.07, glass,
    0, bus ? 1.06 : 1.1, bus ? -roofLength / 2 + 0.1 : -roofLength / 2 - 0.18,
    { metalness: 0.35, roughness: 0.18 })
  rearGlass.rotation.x = bus ? -0.08 : 0.3

  // 侧窗（左右各两片）
  for (const side of [-1, 1]) {
    const sideWindow = box(root, 0.055, bus ? 0.56 : 0.42, roofLength - 0.3, glass,
      side * (halfW - 0.11), bus ? 1.08 : 1.16, bus ? -0.1 : -0.18,
      { metalness: 0.35, roughness: 0.18 })
    sideWindow.castShadow = false
  }

  // 车轮与轮毂
  const wheels = []
  const axleZ = bus ? halfL - 1.15 : halfL - 1.05
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      wheels.push(wheel(root, sx * (halfW - 0.03), sz * axleZ))
    }
  }

  // 车灯与尾灯
  const headlights = []
  for (const sx of [-1, 1]) {
    headlights.push(box(root, 0.3, 0.16, 0.08, '#fff3d0', sx * (halfW - 0.32), 0.72, halfL + 0.01,
      { emissive: '#ffd27a', emissiveIntensity: 0.9, roughness: 0.3 }))
    box(root, 0.28, 0.14, 0.08, '#d85a4a', sx * (halfW - 0.32), 0.72, -halfL - 0.01,
      { emissive: '#a3281a', emissiveIntensity: 0.7, roughness: 0.35 })
  }

  // 后视镜
  for (const sx of [-1, 1]) {
    box(root, 0.22, 0.12, 0.14, accent, sx * (halfW + 0.08), 1.06, bus ? halfL - 0.7 : halfL * 0.32)
  }

  // 园区接送车额外标识带
  if (bus) {
    box(root, width + 0.01, 0.1, length - 0.5, '#5b9fc9', 0, 0.92, 0, { emissive: '#1a4c6e', emissiveIntensity: 0.25 })
  }

  return { root, wheels, headlights, length, width }
}

export function disposeCarResources() {
  for (const g of geometryCache.values()) g.dispose()
  for (const m of materialCache.values()) m.dispose()
  geometryCache.clear()
  materialCache.clear()
}

export { WHEEL_RADIUS }
