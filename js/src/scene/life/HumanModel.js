import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const materialCache = new Map()
const geometryCache = new Map()
// 合批后的人物几何体（每人独立），随场景销毁统一释放
const mergedGeometries = new Set()

// 性能优化（不改变外观）：同一个关节组内刚性连接的同材质小部件（如躯干的上衣+衣领+纽扣、
// 头部的脸+耳朵+鼻子+头发）合并成一个 Mesh。关节 Group 结构、动画与材质全部保留，
// 只是把每个人 36 个 draw call 降到约 22 个。
function mergeJointMeshes(group) {
  const buckets = new Map()
  for (const child of group.children) {
    if (!child.isMesh || Array.isArray(child.material)) continue
    if (!buckets.has(child.material)) buckets.set(child.material, [])
    buckets.get(child.material).push(child)
  }
  for (const [mat, meshes] of buckets) {
    if (meshes.length < 2) continue
    const parts = []
    for (const mesh of meshes) {
      mesh.updateMatrix()
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
      geo.applyMatrix4(mesh.matrix)
      parts.push(geo)
    }
    const merged = mergeGeometries(parts, false)
    for (const geo of parts) geo.dispose()
    if (!merged) continue
    for (const mesh of meshes) group.remove(mesh)
    mergedGeometries.add(merged)
    const batch = new THREE.Mesh(merged, mat)
    batch.castShadow = true
    batch.receiveShadow = true
    group.add(batch)
  }
}

function material(color) {
  if (!materialCache.has(color)) {
    materialCache.set(
      color,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.82,
        metalness: 0.01
      })
    )
  }

  return materialCache.get(color)
}

function geometry(type) {
  if (!geometryCache.has(type)) {
    if (type === 'sphere') {
      geometryCache.set(
        type,
        new THREE.SphereGeometry(1, 16, 12)
      )
    }

    if (type === 'box') {
      geometryCache.set(
        type,
        new THREE.BoxGeometry(1, 1, 1)
      )
    }

    if (type === 'limb') {
      geometryCache.set(
        type,
        new THREE.CylinderGeometry(0.85, 1, 1, 12)
      )
    }
  }

  return geometryCache.get(type)
}

function part(parent, type, color, size, position) {
  const mesh = new THREE.Mesh(
    geometry(type),
    material(color)
  )

  mesh.scale.set(...size)
  mesh.position.set(...position)

  mesh.castShadow = true
  mesh.receiveShadow = true

  parent.add(mesh)

  return mesh
}

function joint(parent, x, y, z) {
  const group = new THREE.Group()

  group.position.set(x, y, z)
  parent.add(group)

  return group
}

export function createHuman(options = {}) {
  const {
    role = 'elder',
    height = 1.66,
    shirt = '#829d9a',
    pants = '#455565',
    skin = '#dba986',
    hair = '#b7b5af',
    seated = false
  } = options

  const root = new THREE.Group()

  root.name = `life-human-${role}`

  root.userData = {
    decorative: true,
    role
  }

  const uniform =
    role === 'nurse' ? '#85cbd0' : shirt

  const body = joint(root, 0, seated ? 0.51 : 0.88, 0)

  const torso = joint(body, 0, 0.04, 0)

  // 身体和上衣
  part(
    torso,
    'sphere',
    uniform,
    [0.213, 0.30, 0.14],
    [0, 0.245, 0]
  )

  part(
    torso,
    'limb',
    uniform,
    [0.185, 0.32, 0.132],
    [0, 0.17, 0]
  )

  // 衣领
  part(
    torso,
    'sphere',
    '#e7e5df',
    [0.108, 0.038, 0.10],
    [0, 0.49, 0]
  )

  // 衣服纽扣
  for (let i = 0; i < 3; i++) {
    part(
      torso,
      'sphere',
      '#e4e8e7',
      [0.012, 0.012, 0.009],
      [0, 0.22 + i * 0.075, 0.137]
    )
  }

  // 颈部
  part(
    torso,
    'limb',
    skin,
    [0.065, 0.09, 0.065],
    [0, 0.53, 0]
  )

  const head = joint(torso, 0, 0.67, 0.015)

  // 头部
  part(
    head,
    'sphere',
    skin,
    [0.119, 0.145, 0.116],
    [0, 0, 0]
  )

  // 头发
  part(
    head,
    'sphere',
    hair,
    [0.125, 0.086, 0.123],
    [0, 0.081, -0.018]
  )

  part(
    head,
    'sphere',
    hair,
    [0.118, 0.112, 0.071],
    [0, 0.023, -0.065]
  )

  // 耳朵、眼睛、眉毛
  for (const side of [-1, 1]) {
    part(
      head,
      'sphere',
      skin,
      [0.021, 0.031, 0.015],
      [side * 0.115, -0.009, 0]
    )

    part(
      head,
      'sphere',
      '#37312d',
      [0.009, 0.011, 0.007],
      [side * 0.044, 0.012, 0.108]
    )

    part(
      head,
      'box',
      hair,
      [0.038, 0.007, 0.008],
      [side * 0.045, 0.036, 0.106]
    )
  }

  // 鼻子
  part(
    head,
    'sphere',
    skin,
    [0.017, 0.023, 0.023],
    [0, -0.008, 0.112]
  )

  // 嘴部
  part(
    head,
    'sphere',
    '#a76e5b',
    [0.025, 0.005, 0.005],
    [0, -0.052, 0.106]
  )

  const arms = []
  const legs = []

  for (const side of [-1, 1]) {
    const shoulder = joint(
      torso,
      side * 0.219,
      0.418,
      0
    )

    // 肩部
    part(
      shoulder,
      'sphere',
      uniform,
      [0.078, 0.087, 0.081],
      [0, 0, 0]
    )

    // 上臂
    part(
      shoulder,
      'limb',
      uniform,
      [0.068, 0.255, 0.068],
      [0, -0.127, 0]
    )

    const elbow = joint(shoulder, 0, -0.255, 0)

    // 前臂
    part(
      elbow,
      'limb',
      uniform,
      [0.054, 0.225, 0.054],
      [0, -0.112, 0]
    )

    // 手掌
    part(
      elbow,
      'sphere',
      skin,
      [0.047, 0.075, 0.044],
      [0, -0.274, 0]
    )

    elbow.rotation.x = -0.23

    arms.push({
      shoulder,
      elbow,
      side
    })

    const hip = joint(body, side * 0.101, 0, 0)

    // 大腿
    part(
      hip,
      'limb',
      pants,
      [0.094, 0.4, 0.092],
      [0, -0.2, 0]
    )

    const knee = joint(hip, 0, -0.4, 0)

    // 膝盖
    part(
      knee,
      'sphere',
      pants,
      [0.078, 0.078, 0.078],
      [0, 0, 0]
    )

    // 小腿
    part(
      knee,
      'limb',
      pants,
      [0.07, 0.38, 0.07],
      [0, -0.19, 0]
    )

    // 鞋子
    part(
      knee,
      'sphere',
      '#363b40',
      [0.083, 0.058, 0.139],
      [0, -0.417, 0.043]
    )

    // 鞋底
    part(
      knee,
      'box',
      '#b5b3aa',
      [0.148, 0.025, 0.23],
      [0, -0.461, 0.043]
    )

    legs.push({
      hip,
      knee,
      side
    })
  }

  if (role === 'nurse') {
    // 护理人员胸牌
    part(
      torso,
      'box',
      '#f0f4f3',
      [0.085, 0.065, 0.012],
      [0.095, 0.34, 0.125]
    )
  }

  if (role === 'elder') {
    torso.rotation.x = 0.075
  }

  if (seated) {
    for (const leg of legs) {
      leg.hip.rotation.x = -Math.PI / 2
      leg.knee.rotation.x = Math.PI / 2
    }

    for (const arm of arms) {
      arm.shoulder.rotation.x = -0.18
      arm.elbow.rotation.x = -1.1
    }
  }

  // 合批：各关节组内的同材质刚性部件合并（保持原有 Group 层级与动画）
  mergeJointMeshes(torso)
  mergeJointMeshes(head)
  for (const arm of arms) {
    mergeJointMeshes(arm.shoulder)
    mergeJointMeshes(arm.elbow)
  }
  for (const leg of legs) {
    mergeJointMeshes(leg.hip)
    mergeJointMeshes(leg.knee)
  }

  root.scale.setScalar(height / 1.76)

  function update(time, walking = false) {
    const phase = time * 4.2

    if (!seated && walking) {
      for (const leg of legs) {
        const swing = Math.sin(phase) * leg.side

        leg.hip.rotation.x = swing * 0.31

        leg.knee.rotation.x =
          Math.max(0, -Math.cos(phase) * leg.side) * 0.38
      }

      for (const arm of arms) {
        arm.shoulder.rotation.x =
          -Math.sin(phase) * arm.side * 0.27
      }

      body.position.y =
        0.88 + Math.abs(Math.sin(phase)) * 0.018

      body.rotation.y =
        Math.sin(phase) * 0.043
    } else if (!seated) {
      body.position.y = 0.88
      body.rotation.y = 0

      for (const leg of legs) {
        leg.hip.rotation.x = 0
        leg.knee.rotation.x = 0
      }

      for (const arm of arms) {
        arm.shoulder.rotation.x = 0
      }
    }

    // 呼吸和轻微观察动作
    torso.scale.y = 1 + Math.sin(time * 1.65) * 0.008

    head.rotation.y =
      Math.sin(time * 0.65) * 0.085
  }

  return {
    root,
    update,
    body,
    head,
    arms,
    legs
  }
}

export function disposeHumanResources() {
  for (const geometry of mergedGeometries) {
    geometry.dispose()
  }
  mergedGeometries.clear()
  for (const geometry of geometryCache.values()) {
    geometry.dispose()
  }

  for (const material of materialCache.values()) {
    material.dispose()
  }

  geometryCache.clear()
  materialCache.clear()
}
