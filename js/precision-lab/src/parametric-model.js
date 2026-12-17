import * as THREE from 'three'

// A2：参数化模型。所有几何量由 A1 契约驱动，禁止硬编码未列入契约的尺寸。
export function buildParametricModel(contract) {
  const holes = contract.holes
  const byId = (id) => holes.find((h) => h.id === id)
  const t = contract.key_dimensions.find((d) => d.id === 'D-T').nominal
  const C = contract.key_dimensions.find((d) => d.id === 'D-C').nominal
  const W = contract.key_dimensions.find((d) => d.id === 'D-W').nominal
  const H = contract.key_dimensions.find((d) => d.id === 'D-H').nominal
  const D = contract.key_dimensions.find((d) => d.id === 'D-D').nominal

  const g = new THREE.Group()
  g.name = contract.object.id
  g.userData.contract = contract
  g.userData.features = {}

  // 外轮廓：四角 C 倒角的八边形（XY 平面）
  function outlineShape(w, h, chamfer) {
    const x = w / 2, y = h / 2, c = chamfer
    const s = new THREE.Shape()
    s.moveTo(-x + c, -y)
    s.lineTo(x - c, -y); s.lineTo(x, -y + c)
    s.lineTo(x, y - c); s.lineTo(x - c, y)
    s.lineTo(-x + c, y); s.lineTo(-x, y - c)
    s.lineTo(-x, -y + c); s.closePath()
    return s
  }

  function addHole(shape, h) {
    if (h.shape === 'circle') {
      const p = new THREE.Path()
      p.absarc(h.cx, h.cy, h.diameter / 2, 0, Math.PI * 2, true)
      shape.holes.push(p)
    } else {
      const p = new THREE.Path()
      const x = h.cx - h.width / 2, y = h.cy - h.height / 2
      p.moveTo(x, y); p.lineTo(x + h.width, y)
      p.lineTo(x + h.width, y + h.height); p.lineTo(x, y + h.height)
      p.closePath()
      shape.holes.push(p)
    }
  }

  function plate(zFront, thickness, faceName) {
    const shape = outlineShape(W, H, C)
    holes.filter((h) => h.face === faceName).forEach((h) => addHole(shape, h))
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness, bevelEnabled: false, curveSegments: 48, steps: 1,
    })
    geo.translate(0, 0, zFront)
    return geo
  }

  // 前面板 z=[-D/2, -D/2 + t]，后面板 z=[D/2 - t, D/2]
  const front = plate(-D / 2, t, 'front')
  const back = plate(D / 2 - t, t, 'back')
  const frontMesh = new THREE.Mesh(front, new THREE.MeshStandardMaterial({ color: 0xe8edf5, metalness: 0.1, roughness: 0.7 }))
  frontMesh.name = 'front-plate'
  const backMesh = new THREE.Mesh(back, new THREE.MeshStandardMaterial({ color: 0xc8d2e2, metalness: 0.1, roughness: 0.75 }))
  backMesh.name = 'back-plate'
  g.add(frontMesh, backMesh)
  g.userData.features.front = { zFront: -D / 2, thickness: t, holes: holes.filter((h) => h.face === 'front').map((h) => h.id) }
  g.userData.features.back = { zFront: D / 2 - t, thickness: t, holes: holes.filter((h) => h.face === 'back').map((h) => h.id) }

  // 四侧墙：z 从 front 内表面到 back 内表面，厚度 t
  const innerZ0 = -D / 2 + t
  const innerZ1 = D / 2 - t
  const wallLen = innerZ1 - innerZ0
  const wallCenterZ = (innerZ0 + innerZ1) / 2 // BoxGeometry 以中心为原点，必须平移到中点
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd6deec, metalness: 0.08, roughness: 0.72 })
  const walls = [
    { name: 'wall-left', x: -W / 2 + t / 2, y: 0, w: t, h: H - t * 2 },
    { name: 'wall-right', x: W / 2 - t / 2, y: 0, w: t, h: H - t * 2 },
    { name: 'wall-bottom', x: 0, y: -H / 2 + t / 2, w: W - t * 2, h: t },
    { name: 'wall-top', x: 0, y: H / 2 - t / 2, w: W - t * 2, h: t },
  ]
  for (const wdef of walls) {
    const geo = new THREE.BoxGeometry(wdef.w, wdef.h, wallLen)
    geo.translate(wdef.x, wdef.y, wallCenterZ)
    const m = new THREE.Mesh(geo, wallMat)
    m.name = wdef.name
    g.add(m)
  }
  g.userData.features.walls = walls.map((w) => ({ ...w, z0: innerZ0, z1: innerZ1 }))

  // 内背面盲孔柱：外 Ø14 内 Ø8（BLD-1.diameter），从 z_bottom 向 -Z 延伸到 z_open
  const bld = byId('BLD-1')
  const outerR = bld.diameter / 2 + t
  const bossShape = new THREE.Shape()
  bossShape.absarc(0, 0, outerR, 0, Math.PI * 2, false)
  const innerPath = new THREE.Path()
  innerPath.absarc(0, 0, bld.diameter / 2, 0, Math.PI * 2, true)
  bossShape.holes.push(innerPath)
  const bossGeo = new THREE.ExtrudeGeometry(bossShape, { depth: bld.depth, bevelEnabled: false, curveSegments: 48, steps: 1 })
  bossGeo.translate(bld.cx, bld.cy, bld.z_open)
  const boss = new THREE.Mesh(bossGeo, wallMat)
  boss.name = 'blind-boss'
  g.add(boss)
  g.userData.features.blind = {
    id: bld.id, diameter: bld.diameter, depth: bld.depth,
    z_open: bld.z_open, z_bottom: bld.z_bottom, cx: bld.cx, cy: bld.cy,
    outerR,
  }

  return g
}

// 计算面数（三角面）与包围盒
export function meshStats(group) {
  let triangles = 0
  const meshes = []
  group.traverse((o) => {
    if (!o.isMesh) return
    const pos = o.geometry.getAttribute('position')
    const idx = o.geometry.getIndex()
    const n = idx ? idx.count : pos.count
    triangles += n / 3
    meshes.push({ name: o.name, triangles: n / 3, vertices: pos.count })
  })
  const box = new THREE.Box3().setFromObject(group)
  const size = box.getSize(new THREE.Vector3())
  return { triangles, meshes, bbox: { min: box.min.toArray(), max: box.max.toArray(), size: size.toArray() } }
}
