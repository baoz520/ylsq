import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const materials = new Map()

// ── 静态合批（性能优化，不改变外观）──
// 把同一 Group 下「同材质」的直属 Mesh 合并成一个 Mesh：
// 几何体、变换矩阵、材质、投影/接收阴影属性全部原样保留，只是把几十次 draw call 合成 1 次。
// 只合并直属子 Mesh，不跨越子 Group（如廊架里的长椅 Group、树的 Trunk/Branches/Crown/Roots），
// 因此按名称/引用查找子节点的逻辑（getTreeCrownRadius、座椅绑定、位置登记等）不受影响。
function mergeDirectMeshes(group) {
  const buckets = new Map()
  for (const child of group.children) {
    if (!child.isMesh || Array.isArray(child.material)) continue
    if (!buckets.has(child.material)) buckets.set(child.material, [])
    buckets.get(child.material).push(child)
  }
  for (const [material, meshes] of buckets) {
    if (meshes.length < 2) continue
    const parts = []
    let castShadow = false
    let receiveShadow = false
    let raycast = null
    for (const mesh of meshes) {
      mesh.updateMatrix()
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
      // 统一属性集合（position/normal/uv），避免 mergeGeometries 因属性不一致返回 null
      for (const name of Object.keys(geo.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name)
      }
      if (!geo.attributes.normal) geo.computeVertexNormals()
      if (!geo.attributes.uv) {
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2))
      }
      geo.applyMatrix4(mesh.matrix)
      parts.push(geo)
      if (mesh.castShadow) castShadow = true
      if (mesh.receiveShadow) receiveShadow = true
      if (!raycast && mesh.raycast !== THREE.Mesh.prototype.raycast) raycast = mesh.raycast
    }
    const merged = mergeGeometries(parts, false)
    for (const geo of parts) geo.dispose()
    if (!merged) continue
    for (const mesh of meshes) {
      group.remove(mesh)
      mesh.geometry.dispose()
    }
    const batch = new THREE.Mesh(merged, material)
    batch.castShadow = castShadow
    batch.receiveShadow = receiveShadow
    if (raycast) batch.raycast = raycast
    group.add(batch)
  }
}

function mat(color) {
  if (!materials.has(color)) {
    materials.set(
      color,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.86
      })
    )
  }

  return materials.get(color)
}

function add(group, geometry, color, x, y, z) {
  const mesh = new THREE.Mesh(geometry, mat(color))

  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true

  group.add(mesh)

  return mesh
}

function box(group, w, h, d, color, x, y, z) {
  return add(
    group,
    new THREE.BoxGeometry(w, h, d),
    color,
    x, y, z
  )
}

function branch(group, start, end, radius, color) {
  const dir = end.clone().sub(start)

  const mesh = add(
    group,
    new THREE.CylinderGeometry(
      radius * 0.55,
      radius,
      dir.length(),
      9
    ),
    color,
    0, 0, 0
  )

  mesh.position.copy(start).lerp(end, 0.5)

  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  )

  return mesh
}

function seededRandom(seed) {
  let value = seed >>> 0

  return () => {
    value =
      (Math.imul(1664525, value) + 1013904223) >>> 0

    return value / 4294967296
  }
}

// 高细节程序化景观树
// V3.1.2：统一根节点结构 TreeRoot / Trunk / Branches / Crown / Roots，
// 树干、树枝、树叶、树冠全部挂在同一个根节点下，移动 TreeRoot 时整棵树一起移动；
// 'Crown' 供 getTreeCrownRadius() 计算真实树冠覆盖半径。
export function createLandscapeTree(seed = 1) {
  const group = new THREE.Group()
  group.name = 'TreeRoot'

  const trunkGroup = new THREE.Group()
  trunkGroup.name = 'Trunk'
  const branchGroup = new THREE.Group()
  branchGroup.name = 'Branches'
  const crownGroup = new THREE.Group()
  crownGroup.name = 'Crown'
  const rootGroup = new THREE.Group()
  rootGroup.name = 'Roots'
  group.add(trunkGroup, branchGroup, crownGroup, rootGroup)

  const random = seededRandom(seed)

  const leaves = [
    '#315f36',
    '#42743e',
    '#53884c',
    '#66964f',
    '#709d58',
    '#4c8040'
  ]

  const trunkHeight = 2.8 + random() * 0.8

  const root = new THREE.Vector3(0, 0, 0)

  const top = new THREE.Vector3(
    0.09,
    trunkHeight,
    0.04
  )

  branch(trunkGroup, root, top, 0.185, '#715037')

  // 树根
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5

    branch(
      rootGroup,
      new THREE.Vector3(0, 0.27, 0),
      new THREE.Vector3(
        Math.cos(angle) * 0.39,
        0.015,
        Math.sin(angle) * 0.39
      ),
      0.09,
      '#72533b'
    )
  }

  // 一级树枝和二级树枝
  for (let i = 0; i < 8; i++) {
    const angle =
      i * Math.PI * 2 / 8 + random() * 0.38

    const length = 0.72 + random() * 0.74

    const start = new THREE.Vector3(
      0,
      1.3 + random() * 1.15,
      0
    )

    const end = new THREE.Vector3(
      Math.cos(angle) * length,
      trunkHeight + random() * 0.97,
      Math.sin(angle) * length
    )

    branch(branchGroup, start, end, 0.078, '#76583c')

    for (let j = 0; j < 3; j++) {
      const tip = end.clone().add(
        new THREE.Vector3(
          (random() - 0.5) * 0.93,
          0.25 + random() * 0.57,
          (random() - 0.5) * 0.93
        )
      )

      branch(branchGroup, end, tip, 0.032, '#806145')

      const geometry =
        new THREE.IcosahedronGeometry(1, 1)

      const position = geometry.attributes.position

      for (let k = 0; k < position.count; k++) {
        const x = position.getX(k)
        const y = position.getY(k)
        const z = position.getZ(k)

        const distortion =
          1 + Math.sin(x * 7 + y * 4 + z * 5) * 0.095

        position.setXYZ(
          k,
          x * distortion,
          y * distortion,
          z * distortion
        )
      }

      position.needsUpdate = true
      geometry.computeVertexNormals()

      const crown = add(
        crownGroup,
        geometry,
        leaves[Math.floor(random() * leaves.length)],
        tip.x, tip.y, tip.z
      )

      crown.scale.set(
        0.53 + random() * 0.48,
        0.5 + random() * 0.42,
        0.53 + random() * 0.48
      )

      crown.rotation.y = random() * Math.PI
    }
  }

  mergeDirectMeshes(trunkGroup)
  mergeDirectMeshes(branchGroup)
  mergeDirectMeshes(crownGroup)
  mergeDirectMeshes(rootGroup)

  return group
}

// 木质休闲长椅
export function createGardenBench() {
  const group = new THREE.Group()

  const wood = '#a47a50'
  const metal = '#3f4a4c'

  for (const side of [-1, 1]) {
    for (const z of [-0.19, 0.19]) {
      box(
        group,
        0.067, 0.43, 0.067,
        metal,
        side * 0.69, 0.215, z
      )
    }

    box(
      group,
      0.065, 0.76, 0.065,
      metal,
      side * 0.69, 0.49, -0.23
    )

    box(
      group,
      0.068, 0.05, 0.52,
      metal,
      side * 0.78, 0.65, 0
    )

    box(
      group,
      0.055, 0.2, 0.055,
      metal,
      side * 0.78, 0.55, 0.19
    )
  }

  // 座椅木条
  for (let i = 0; i < 5; i++) {
    box(
      group,
      1.72, 0.05, 0.088,
      wood,
      0, 0.445, -0.2 + i * 0.1
    )
  }

  // 靠背木条
  for (let i = 0; i < 4; i++) {
    const plank = box(
      group,
      1.72, 0.086, 0.044,
      wood,
      0, 0.56 + i * 0.103,
      -0.249 - i * 0.012
    )

    plank.rotation.x = -0.1
  }

  mergeDirectMeshes(group)

  return group
}

// 木质景观廊架
export function createPergola() {
  const group = new THREE.Group()

  const wood = '#89623e'
  const beam = '#a17a52'

  for (const x of [-2.2, 0, 2.2]) {
    for (const z of [-1.35, 1.35]) {
      box(
        group,
        0.19, 2.65, 0.19,
        wood,
        x, 1.325, z
      )

      box(
        group,
        0.3, 0.24, 0.3,
        '#a5a29a',
        x, 0.12, z
      )
    }
  }

  for (const z of [-1.35, 1.35]) {
    box(
      group,
      5.25, 0.2, 0.18,
      wood,
      0, 2.63, z
    )
  }

  for (let i = 0; i < 15; i++) {
    box(
      group,
      0.115, 0.14, 3.36,
      beam,
      -2.45 + i * 0.35, 2.8, 0
    )
  }

  const benchA = createGardenBench()
  benchA.position.set(-1.1, 0, -0.93)

  const benchB = createGardenBench()
  benchB.position.set(1.1, 0, -0.93)

  group.add(benchA, benchB)

  mergeDirectMeshes(group)

  return group
}

// 景观花坛
export function createFlowerBed(seed = 1) {
  const group = new THREE.Group()
  const random = seededRandom(seed)

  add(
    group,
    new THREE.CylinderGeometry(
      1.48, 1.53, 0.32, 48
    ),
    '#b7ac97',
    0, 0.16, 0
  )

  add(
    group,
    new THREE.CylinderGeometry(
      1.4, 1.4, 0.05, 48
    ),
    '#654a35',
    0, 0.335, 0
  )

  const green = [
    '#3e763f',
    '#528945',
    '#759f51'
  ]

  const flowers = [
    '#e49489',
    '#f1d9a0',
    '#e7a4b1',
    '#e9e4d3'
  ]

  for (let i = 0; i < 65; i++) {
    const angle = random() * Math.PI * 2
    const radius = Math.sqrt(random()) * 1.28

    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius

    const bush = add(
      group,
      new THREE.IcosahedronGeometry(0.145, 1),
      green[i % green.length],
      x, 0.445, z
    )

    bush.scale.y = 0.8 + random() * 0.42

    if (i % 2 === 0) {
      add(
        group,
        new THREE.SphereGeometry(0.053, 8, 6),
        flowers[i % 4 + (i % 3 === 0 ? 1 : 0)],
        x, 0.585, z
      )
    }
  }

  mergeDirectMeshes(group)

  return group
}

export function disposeLandscapeMaterials() {
  for (const material of materials.values()) {
    material.dispose()
  }

  materials.clear()
}
