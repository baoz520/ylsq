import * as THREE from 'three'
import { RoundedBoxGeometry } from
  'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const materialCache = new Map()

function mat(color, roughness = 0.85) {
  const key = `${color}-${roughness}`

  if (!materialCache.has(key)) {
    materialCache.set(
      key,
      new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness: 0.015
      })
    )
  }

  return materialCache.get(key)
}

function rounded(
  group,
  width,
  height,
  depth,
  radius,
  color,
  x,
  y,
  z
) {
  const geometry = new RoundedBoxGeometry(
    width,
    height,
    depth,
    3,
    radius
  )

  const mesh = new THREE.Mesh(
    geometry,
    mat(color)
  )

  mesh.position.set(x, y, z)

  mesh.castShadow = true
  mesh.receiveShadow = true

  group.add(mesh)

  return mesh
}

function createQuilt(group, color) {
  const geometry = new THREE.PlaneGeometry(
    1.04,
    1.48,
    32,
    44
  )

  geometry.rotateX(-Math.PI / 2)

  const position = geometry.attributes.position

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const z = position.getZ(i)

    const centerLift =
      0.047 * Math.exp(-x * x * 5)

    const wrinkle =
      Math.sin(x * 17 + z * 3) * 0.009 +
      Math.sin(x * 7 - z * 9) * 0.008 +
      Math.cos(z * 13) * 0.004

    const edgeDrop =
      Math.pow(Math.abs(x) / 0.52, 8) * 0.085

    position.setY(
      i,
      centerLift + wrinkle - edgeDrop
    )
  }

  position.needsUpdate = true

  geometry.computeVertexNormals()

  const quiltMaterial = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.97,
    side: THREE.DoubleSide
  })

  const quilt = new THREE.Mesh(
    geometry,
    quiltMaterial
  )

  quilt.position.set(0, 0.714, 0.22)

  quilt.castShadow = true
  quilt.receiveShadow = true

  group.add(quilt)
}

export function createPremiumBed(options = {}) {
  const group = new THREE.Group()

  group.name = 'premium-nursing-bed'

  const wood = options.wood ?? '#b99670'
  const fabric = options.fabric ?? '#e9e7dc'
  const blanket = options.blanket ?? '#9ebbb7'

  // 床脚与脚轮
  for (const x of [-0.41, 0.41]) {
    for (const z of [-0.83, 0.83]) {
      rounded(
        group,
        0.075, 0.23, 0.075, 0.012,
        '#676d70',
        x, 0.18, z
      )

      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(
          0.058,
          0.058,
          0.05,
          16
        ),
        mat('#353b40')
      )

      wheel.rotation.z = Math.PI / 2

      wheel.position.set(x, 0.058, z)

      wheel.castShadow = true

      group.add(wheel)
    }
  }

  // 床架
  rounded(
    group,
    1.05, 0.17, 2.07, 0.035,
    wood,
    0, 0.365, 0
  )

  // 床架下方金属支撑
  rounded(
    group,
    0.92, 0.065, 1.86, 0.018,
    '#747e82',
    0, 0.252, 0
  )

  // 床头板
  rounded(
    group,
    1.12, 0.94, 0.095, 0.042,
    wood,
    0, 0.65, -1.025
  )

  // 床头软包
  rounded(
    group,
    0.96, 0.39, 0.08, 0.035,
    '#d6c6ae',
    0, 0.895, -0.957
  )

  // 床尾板
  rounded(
    group,
    1.10, 0.42, 0.085, 0.035,
    wood,
    0, 0.46, 1.035
  )

  // 床垫
  rounded(
    group,
    1.01, 0.19, 1.98, 0.07,
    '#eeeae1',
    0, 0.545, 0
  )

  // 床单
  rounded(
    group,
    1.015, 0.055, 1.97, 0.026,
    '#fffdf7',
    0, 0.654, 0
  )

  // 蓬松枕头
  const pillow = rounded(
    group,
    0.77, 0.145, 0.39, 0.068,
    '#f9f8f1',
    0, 0.754, -0.73
  )

  pillow.rotation.x = -0.055

  // 有褶皱的被褥
  createQuilt(group, fabric)

  // 被子翻折边缘
  rounded(
    group,
    1.01, 0.082, 0.18, 0.04,
    '#fbfaf4',
    0, 0.768, -0.445
  )

  // 床尾装饰毯
  rounded(
    group,
    1.07, 0.065, 0.36, 0.03,
    blanket,
    0, 0.776, 0.715
  )

  // 床尾毯下垂部分
  for (const side of [-1, 1]) {
    rounded(
      group,
      0.035, 0.165, 0.36, 0.015,
      blanket,
      side * 0.526, 0.695, 0.715
    )
  }

  // 护理床侧面护栏
  for (const side of [-1, 1]) {
    const x = side * 0.548

    for (let i = 0; i < 4; i++) {
      rounded(
        group,
        0.026, 0.36, 0.026, 0.01,
        '#a7b1b3',
        x, 0.615, -0.73 + i * 0.245
      )
    }

    rounded(
      group,
      0.055, 0.055, 0.86, 0.025,
      '#ecede9',
      x, 0.805, -0.365
    )
  }

  return group
}

export function disposeBedMaterials() {
  for (const material of materialCache.values()) {
    material.dispose()
  }

  materialCache.clear()
}
