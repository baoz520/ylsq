import * as THREE from 'three'

/**
 * V3.1.1 开发调试模式（仅开发环境、默认关闭）。
 *
 * 开启方式：dev server 下访问 ?debug=1，或控制台执行
 *   window.__YLSQ_DEBUG__.enable()
 * 关闭：window.__YLSQ_DEBUG__.disable()
 * 数据快照：window.__YLSQ_DEBUG__.snapshot()
 *
 * 不改动任何业务模型，辅助线全部挂在本模块自建的 debugGroup 上，
 * 关闭时整体从 scene 移除并释放几何体，不进入正式展示界面。
 */
export class DebugInspector {
  constructor(scene, world, options = {}) {
    this.scene = scene
    this.world = world
    this.camera = options.camera || null
    this.controls = options.controls || null
    this.enabled = false
    this.devOnly = options.devOnly !== false
    this.group = new THREE.Group()
    this.group.name = 'ylsq-debug-helpers'
    this.panel = null
    this.hoverObject = null
    this._helpers = []
  }

  get available() {
    return !this.devOnly || import.meta.env?.DEV === true
  }

  _addHelper(obj) {
    this.group.add(obj)
    this._helpers.push(obj)
  }

  _clearHelpers() {
    for (const h of this._helpers) {
      h.geometry?.dispose?.()
      if (h.material?.dispose) h.material.dispose()
      this.group.remove(h)
    }
    this._helpers.length = 0
  }

  _box(bounds, color) {
    const helper = new THREE.Box3Helper(bounds.clone(), color)
    helper.raycast = () => {}
    this._addHelper(helper)
  }

  _point(v, color, size = 0.14) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(size, 8, 6),
      new THREE.MeshBasicMaterial({ color, depthTest: false }),
    )
    m.position.copy(v)
    m.raycast = () => {}
    this._addHelper(m)
  }

  _line(points, color) {
    const g = new THREE.BufferGeometry().setFromPoints(points)
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false }))
    l.raycast = () => {}
    this._addHelper(l)
  }

  _buildHelpers(state = {}) {
    this._clearHelpers()
    const w = this.world

    // 空间占用包围盒
    for (const entry of w.placement?.entries.values() || []) {
      this._box(entry.bounds, entry.type === 'building' ? 0x38bdf8 : 0xfacc15)
    }
    // 冲突对象高亮
    for (const c of w.placementReport || []) {
      const a = w.placement.entries.get(c.objectA)
      if (a) this._box(a.bounds, 0xff4d5e)
    }
    // 人物脚底接触点、地面射线检测点、行走路径
    for (const p of w.peopleSystem?.people || []) {
      p.human.root.updateWorldMatrix(true, false)
      const foot = p.human.root.getWorldPosition(new THREE.Vector3())
      this._point(foot, p.walking ? 0x4ade80 : 0x22d3ee)
      const h = w.groundSystem?.getHeight(foot.x, foot.z, { zone: 'outdoor', referenceY: 0 })
      if (h !== null && h !== undefined) this._point(new THREE.Vector3(foot.x, h, foot.z), 0xfb923c, 0.1)
      if (p.walking && p.path) {
        const pts = []
        for (let i = 0; i <= 24; i++) pts.push(p.path.getPointAt(i / 24).clone())
        this._line(pts, 0x4ade80)
      }
    }
    // 当前选中楼层所属对象
    if (state.buildingId && state.floor) {
      const entry = w.entries.get(state.buildingId)
      const fg = entry?.floorGroups.find(f => f.index === state.floor)
      if (fg) this._box(new THREE.Box3().setFromObject(fg.group), 0xa78bfa)
    }

    // V3.1.2 专项约束可视化：机动车道边界 / 运动场禁种范围 / 树冠覆盖 / 车辆路线 / 车辆碰撞区域
    const layout = w.siteLayout
    const v3 = (x, y, z) => new THREE.Vector3(x, y, z)
    if (layout) {
      for (const road of layout.ROADS) {
        const dx = road.b[0] - road.a[0], dz = road.b[1] - road.a[1]
        const len = Math.hypot(dx, dz)
        const nx = -dz / len * road.width / 2, nz = dx / len * road.width / 2
        for (const s of [-1, 1]) {
          this._line([
            v3(road.a[0] + s * nx, 0.12, road.a[1] + s * nz),
            v3(road.b[0] + s * nx, 0.12, road.b[1] + s * nz),
          ], 0x38bdf8)
        }
      }
      for (const rect of layout.RECT_ZONES) {
        if (!rect.type.startsWith('sports')) continue
        this._rectOutline(rect, 0xf97316)
      }
      for (const area of layout.GRASS_AREAS) {
        const pts = area.map(([x, z]) => v3(x, 0.1, z))
        pts.push(pts[0].clone())
        this._line(pts, 0x22c55e)
      }
    }
    for (const tree of w.vegetationGuard?.trees || []) {
      const pts = []
      for (let i = 0; i <= 24; i++) {
        const a = i / 24 * Math.PI * 2
        pts.push(v3(tree.position.x + Math.cos(a) * tree.crownRadius, 0.14, tree.position.z + Math.sin(a) * tree.crownRadius))
      }
      this._line(pts, 0x4ade80)
    }
    for (const route of w.traffic?.routes.values() || []) {
      this._line(route.curve.getPoints(240).map((p) => v3(p.x, 0.18, p.z)), 0xfbbf24)
    }
    for (const vehicle of w.traffic?.vehicles || []) {
      if (!vehicle.root.visible) continue
      const p = vehicle.root.getWorldPosition(new THREE.Vector3())
      this._rectOutline({
        x: p.x, z: p.z, width: vehicle.width, depth: vehicle.length,
        rotationY: new THREE.Euler().setFromQuaternion(vehicle.root.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y,
      }, 0xff4d5e)
    }
  }

  _rectOutline(rect, color) {
    const cos = Math.cos(rect.rotationY || 0), sin = Math.sin(rect.rotationY || 0)
    const corners = [
      [-rect.width / 2, -rect.depth / 2], [rect.width / 2, -rect.depth / 2],
      [rect.width / 2, rect.depth / 2], [-rect.width / 2, rect.depth / 2],
    ].map(([lx, lz]) => new THREE.Vector3(
      rect.x + lx * cos + lz * sin, 0.16,
      rect.z - lx * sin + lz * cos,
    ))
    corners.push(corners[0].clone())
    this._line(corners, color)
  }

  _panelText(state = {}) {
    const w = this.world
    let meshes = 0, instanced = 0, instances = 0
    w.root.traverse((o) => {
      if (!o.isMesh) return
      meshes++
      if (o.isInstancedMesh) { instanced++; instances += o.count }
    })
    const o = this.hoverObject
    const wp = o ? o.getWorldPosition(new THREE.Vector3()) : null
    const chain = []
    if (o) {
      let n = o
      while (n && chain.length < 8) { chain.push(n.name || n.type); n = n.parent }
    }
    const bounds = o ? new THREE.Box3().setFromObject(o) : null
    return [
      'YLSQ DEBUG  (?debug=1)',
      `Mesh ${meshes} / InstancedMesh ${instanced} / 实例 ${instances}`,
      `楼层管理器 ${w.structureManagers?.size || 0} / 地面Mesh ${w.groundSystem?.surfaces.get('outdoor')?.size || 0}`,
      `空间登记 ${w.placement?.entries.size || 0} / 冲突 ${w.placementReport?.length || 0}`,
      `人物 ${w.peopleSystem?.people.length || 0} / 行走 ${w.peopleSystem?.people.filter(p => p.walking).length || 0}`,
      `禁种区 道路${w.vegetationGuard?.roads.length || 0} / 矩形${w.vegetationGuard?.rectangles.length || 0} / 圆${w.vegetationGuard?.circles.length || 0} / 草坪${w.vegetationGuard?.grassAreas.length || 0}`,
      `树木 ${w.vegetationGuard?.trees.length || 0} / 重安置 ${w.vegetationReport?.relocated || 0} / 移除 ${w.vegetationReport?.removed || 0}`,
      `禁种冲突 ${Object.values(w.vegetationReport?.audit?.counts || {}).reduce((a, b) => a + b, 0)}`,
      `车辆 ${w.traffic?.vehicles.length || 0} / 路线越界 ${w.trafficReport?.routeOutOfBounds || 0}`,
      `选中楼层 ${state.buildingId || '-'} / ${state.floor || 0}`,
      '',
      o ? `对象: ${o.name || o.uuid}` : '悬停对象: -',
      o ? `父级链: ${chain.join(' > ')}` : '',
      o ? `世界: ${wp.x.toFixed(2)}, ${wp.y.toFixed(2)}, ${wp.z.toFixed(2)}` : '',
      o ? `局部: ${o.position.x.toFixed(2)}, ${o.position.y.toFixed(2)}, ${o.position.z.toFixed(2)}` : '',
      bounds ? `包围盒: ${bounds.min.toArray().map(v => v.toFixed(1)).join(',')} ~ ${bounds.max.toArray().map(v => v.toFixed(1)).join(',')}` : '',
    ].filter(Boolean).join('\n')
  }

  enable(state = {}) {
    if (!this.available || this.enabled) return false
    this.enabled = true
    this._buildHelpers(state)
    this.scene.add(this.group)

    this.panel = document.createElement('pre')
    this.panel.className = 'ylsq-debug-panel'
    this.panel.setAttribute('data-debug', '1')
    Object.assign(this.panel.style, {
      position: 'fixed', right: '12px', bottom: '12px', zIndex: '9999',
      margin: '0', padding: '10px 12px', maxWidth: '380px',
      color: '#d7f5ff', background: 'rgba(6,20,32,.9)',
      border: '1px solid rgba(94,211,239,.45)', borderRadius: '10px',
      font: '11px/1.55 ui-monospace, Consolas, monospace',
      whiteSpace: 'pre-wrap', pointerEvents: 'none',
    })
    this.panel.textContent = this._panelText(state)
    document.body.appendChild(this.panel)
    return true
  }

  disable() {
    if (!this.enabled) return
    this.enabled = false
    this.scene.remove(this.group)
    this._clearHelpers()
    this.panel?.remove()
    this.panel = null
  }

  setHoverObject(o, state = {}) {
    this.hoverObject = o
    if (this.enabled && this.panel) this.panel.textContent = this._panelText(state)
  }

  refresh(state = {}) {
    if (!this.enabled) return
    this._buildHelpers(state)
    if (this.panel) this.panel.textContent = this._panelText(state)
  }

  /** 开发环境专用：把观察相机聚焦到指定世界坐标，用于核对接触点与路径。 */
  focus(x, y, z, distance = 7) {
    if (!this.camera || !this.controls) return false
    const target = new THREE.Vector3(x, y, z)
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()
    this.controls.target.copy(target)
    this.camera.position.copy(target).add(dir.multiplyScalar(distance))
    this.controls.update()
    return true
  }

  snapshot(state = {}) {
    let meshes = 0, instanced = 0, instances = 0
    this.world.root.traverse((o) => {
      if (!o.isMesh) return
      meshes++
      if (o.isInstancedMesh) { instanced++; instances += o.count }
    })
    const people = (this.world.peopleSystem?.people || []).map((p) => {
      const v = p.human.root.getWorldPosition(new THREE.Vector3())
      const h = this.world.groundSystem?.getHeight(v.x, v.z, { zone: 'outdoor', referenceY: 0 })
      return {
        name: p.human.root.name, walking: !!p.walking,
        x: +v.x.toFixed(2), y: +v.y.toFixed(2), z: +v.z.toFixed(2),
        groundY: h == null ? null : +h.toFixed(3),
        offGround: h == null ? null : +(v.y - h).toFixed(3),
        seatAnchorId: p.human.root.userData.seatAnchorId || null,
      }
    })
    // 通高细柱残留检测（整栋级、截面 <=0.85 且高度 > 5.5）
    const tallColumns = []
    this.world.root.traverse((o) => {
      if (!o.isMesh || o.geometry?.type !== 'BoxGeometry') return
      const bb = new THREE.Box3().setFromObject(o)
      const sz = bb.getSize(new THREE.Vector3())
      if (sz.y > 5.5 && sz.x <= 0.85 && sz.z <= 0.85) {
        tallColumns.push({ name: o.name || o.uuid, h: +sz.y.toFixed(2), parent: o.parent?.name || '' })
      }
    })
    // 楼层偏移（检测反复进入后高度累加）
    let maxFloorOffset = 0
    const floorOffsets = []
    for (const entry of this.world.entries.values()) {
      for (const fg of entry.floorGroups) {
        const d = fg.group.position.y - fg.baseY
        maxFloorOffset = Math.max(maxFloorOffset, Math.abs(d))
        // 正常楼层展开上限 (floors-1)*1.4 ≈ 7；超出 12 视为反复叠加高度
        if (Math.abs(d) > 12) floorOffsets.push({ id: entry.group.name, floor: fg.index, delta: +d.toFixed(2) })
      }
    }
    const exteriorVisible = [...this.world.entries.values()].filter(e => e.exterior?.visible).length
    const seatedVisible = (this.world.seatedRoots || []).filter(r => r.visible).length

    return {
      devOnly: this.devOnly, available: this.available, enabled: this.enabled,
      meshes, instanced, instances,
      buildings: this.world.entries.size,
      structureManagers: this.world.structureManagers?.size || 0,
      groundSurfaces: this.world.groundSystem?.surfaces.get('outdoor')?.size || 0,
      placementEntries: this.world.placement?.entries.size || 0,
      conflicts: this.world.placementReport || [],
      exteriorGroups: [...this.world.entries.values()].filter(e => e.exterior).length,
      exteriorVisible, seatedVisible,
      tallColumns, maxFloorOffset: +maxFloorOffset.toFixed(2), floorOffsets,
      people,
      vegetationReport: this.world.vegetationReport || null,
      trafficReport: this.world.trafficReport || null,
      vehicles: (this.world.traffic?.vehicles || []).map((v) => {
        const p = v.root.getWorldPosition(new THREE.Vector3())
        return {
          route: v.route.id,
          distance: +v.distance.toFixed(2),
          speed: +v.speed.toFixed(2),
          visible: v.root.visible,
          x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2),
        }
      }),
      trees: (this.world.vegetationGuard?.trees || []).map((t) => ({
        x: +t.position.x.toFixed(2), z: +t.position.z.toFixed(2), crownRadius: +t.crownRadius.toFixed(2),
      })),
      selectedBuilding: state.buildingId || null,
      selectedFloor: state.floor || 0,
    }
  }

  dispose() {
    this.disable()
    this.hoverObject = null
  }
}
