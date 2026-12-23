import * as THREE from 'three'

function mesh(parent, geometry, color, x, y, z) {
  const object = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.82
    })
  )

  object.position.set(x, y, z)
  object.castShadow = true
  object.receiveShadow = true

  parent.add(object)

  return object
}

export function createIndoorPlant() {
  const group = new THREE.Group()

  // 陶瓷花盆
  mesh(
    group,
    new THREE.CylinderGeometry(
      0.185, 0.135, 0.31, 28
    ),
    '#d5d0c6',
    0, 0.155, 0
  )

  // 土壤
  mesh(
    group,
    new THREE.CylinderGeometry(
      0.169, 0.169, 0.018, 28
    ),
    '#59483b',
    0, 0.315, 0
  )

  const colors = [
    '#386c42',
    '#4b8650',
    '#65965b',
    '#79a66b'
  ]

  for (let i = 0; i < 15; i++) {
    const angle = i * 2.39996
    const height = 0.25 + (i % 5) * 0.062
    const radius = 0.06 + (i % 4) * 0.055

    const end = new THREE.Vector3(
      Math.cos(angle) * radius,
      0.32 + height,
      Math.sin(angle) * radius
    )

    const start = new THREE.Vector3(0, 0.31, 0)

    const direction = end.clone().sub(start)

    const stem = mesh(
      group,
      new THREE.CylinderGeometry(
        0.005, 0.009, direction.length(), 6
      ),
      '#527b45',
      0, 0, 0
    )

    stem.position.copy(start).lerp(end, 0.5)

    stem.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction.normalize()
    )

    const leaf = mesh(
      group,
      new THREE.SphereGeometry(1, 12, 8),
      colors[i % colors.length],
      end.x, end.y, end.z
    )

    leaf.scale.set(0.064, 0.14, 0.025)
    leaf.rotation.y = -angle
    leaf.rotation.z = -0.62
  }

  return group
}

export function createReadingLamp() {
  const group = new THREE.Group()

  mesh(
    group,
    new THREE.CylinderGeometry(
      0.095, 0.115, 0.027, 24
    ),
    '#a39173',
    0, 0.014, 0
  )

  mesh(
    group,
    new THREE.CylinderGeometry(
      0.012, 0.015, 0.29, 12
    ),
    '#a88d65',
    0, 0.16, 0
  )

  const shade = mesh(
    group,
    new THREE.CylinderGeometry(
      0.085, 0.145, 0.17, 28,
      1, true
    ),
    '#fff0cd',
    0, 0.347, 0
  )

  shade.material.side = THREE.DoubleSide
  shade.material.emissive.set('#ffcf8c')
  shade.material.emissiveIntensity = 0.22

  return group
}

export function createWaterCup() {
  const group = new THREE.Group()

  const cup = mesh(
    group,
    new THREE.CylinderGeometry(
      0.042, 0.034, 0.106, 20
    ),
    '#e1e8e7',
    0, 0.053, 0
  )

  cup.material.roughness = 0.32

  mesh(
    group,
    new THREE.CylinderGeometry(
      0.035, 0.035, 0.003, 20
    ),
    '#a89a80',
    0, 0.107, 0
  )

  const handle = mesh(
    group,
    new THREE.TorusGeometry(
      0.026, 0.006, 8, 20
    ),
    '#e1e8e7',
    0.042, 0.058, 0
  )

  handle.scale.y = 1.18

  return group
}

export function createBooks() {
  const group = new THREE.Group()

  const colors = [
    '#8399ac',
    '#b77d61',
    '#79917e'
  ]

  for (let i = 0; i < 3; i++) {
    const book = new THREE.Group()

    mesh(
      book,
      new THREE.BoxGeometry(0.17, 0.025, 0.23),
      colors[i],
      0, 0.0125, 0
    )

    mesh(
      book,
      new THREE.BoxGeometry(0.164, 0.017, 0.225),
      '#f2e9d6',
      0.005, 0.0125, 0
    )

    book.position.y = i * 0.027
    book.rotation.y = i * 0.12

    group.add(book)
  }

  return group
}

export function createCurtain(width = 1.3, height = 2.35) {
  const group = new THREE.Group()

  const geometry = new THREE.PlaneGeometry(
    width,
    height,
    64,
    20
  )

  const positions = geometry.attributes.position

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i)
    const y = positions.getY(i)

    const fold =
      Math.sin(x * 27) * 0.047 +
      Math.sin(x * 13) * 0.018

    positions.setZ(i, fold)

    if (y < -height / 2 + 0.01) {
      positions.setY(
        i,
        y + Math.cos(x * 25) * 0.016
      )
    }
  }

  positions.needsUpdate = true
  geometry.computeVertexNormals()

  const curtain = mesh(
    group,
    geometry,
    '#c7bba7',
    0, height / 2, 0
  )

  curtain.material.side = THREE.DoubleSide

  return group
}

export function createWallArt() {
  const group = new THREE.Group()

  // 木质画框
  mesh(
    group,
    new THREE.BoxGeometry(0.92, 0.65, 0.048),
    '#967653',
    0, 0, 0
  )

  // 白色装裱边框
  mesh(
    group,
    new THREE.BoxGeometry(0.87, 0.60, 0.012),
    '#f1ede2',
    0, 0, 0.028
  )

  // 抽象山景背景
  mesh(
    group,
    new THREE.BoxGeometry(0.76, 0.49, 0.008),
    '#b7cac3',
    0, 0, 0.038
  )

  for (let i = 0; i < 3; i++) {
    const mountain = mesh(
      group,
      new THREE.CircleGeometry(0.19, 32),
      ['#819e8d', '#638676', '#456f63'][i],
      -0.18 + i * 0.18,
      -0.09,
      0.046 + i * 0.002
    )

    mountain.scale.y = 0.72
  }

  mesh(
    group,
    new THREE.CircleGeometry(0.052, 24),
    '#e6c691',
    0.19, 0.135, 0.05
  )

  return group
}
