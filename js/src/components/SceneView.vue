<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { buildings, buildingSummary, campus, roomMap } from '../data/community'
import { useTwin } from '../composables/useTwin'
import { buildFloorDetail, createCommunity, getRoomColor, enhanceFloorDetail, enhanceRoomMaterial } from '../scene/communityScene'
import { DebugInspector } from '../scene/core/DebugInspector.js'
import { disposeCarResources } from '../scene/traffic/CarModel.js'

const { state, selectedBuilding, floorRooms, alertRoomIds, deviceStatusByRoom, taskStatusByRoom, heatByRoom, reloadHeat, selectBuilding, selectFloorOf, selectRoom, clear, setLayer, openRoomView, refreshFromAPI, openAlerts } = useTwin()

const host = ref(null)
const labels = ref([])
const roomInfoList = ref([])
const roomInfoOn = ref(true)
const hoverLabelId = ref('')
const hoverRoomId = ref('')

let scene, camera, renderer, controls, world, raycaster, pointer, detailGroup
let debugInspector = null
let bgTexture = null
let frameId = 0
let observer
let downPoint = null
let dragOrigin = null
let interacted = false
let lastHover = 0
let labelTimer = 0
let roomInfoTimer = 0
let debugTimer = 0
let disposed = false
// 性能：阴影贴图降频刷新（平行光阴影不依赖视角相机，仅人物/车辆移动时需要更新）
let shadowTimer = 0
const SHADOW_INTERVAL = 1 / 12
// 性能：高 DPI 屏幕自适应渲染分辨率（只降不升，最低降到 1x，避免画面发虚）
let perfAccum = 0
let perfFrames = 0
let perfWarmup = 1.5
let perfRatioIndex = 0
let perfRatios = [1]
// 标签投影用的宿主矩形缓存，避免每 50~120ms 触发一次强制回流
let hostRect = null
let hostRectAt = 0
let labelSig = ''
let roomInfoSig = ''
function getHostRect() {
  const now = performance.now()
  if (!hostRect || now - hostRectAt > 1000) {
    hostRect = host.value.getBoundingClientRect()
    hostRectAt = now
  }
  return hostRect
}
let hoverGroup = null
let hoverKey = ''
let flying = false
let lastClickRoom = ''
let lastClickTime = 0
let cartGroup = null
let cartData = null
let heatGroup = null
let pointerDown = false
const HOVER_COLOR = '#22d3ee'
const DRAG_THRESHOLD = 6

// 镜头飞行结束后的自动旋转策略：仅在社区全景（未进入楼栋/楼层/房间）时缓慢环绕
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
function allowAutoRotate() {
  return !reducedMotion.matches && !state.buildingId && !state.floor && !state.roomId
}

const fly = { pos: new THREE.Vector3(140, 135, 175), target: new THREE.Vector3(0, 0, -4) }
const clock = new THREE.Clock()

const layerOptions = [
  { id: 'normal', name: '常态' },
  { id: 'alerts', name: '风险' },
  { id: 'heat', name: '热力' },
  { id: 'device', name: '设备' },
  { id: 'task', name: '护理任务' },
  { id: 'energy', name: '能耗' },
  { id: 'people', name: '人员' },
]

const heatPeriods = [
  { id: 'today', name: '今日' },
  { id: '7d', name: '近7天' },
  { id: '30d', name: '近30天' },
]
const heatTypes = [
  { id: '', name: '全部类型' },
  { id: 'fall', name: '跌倒' },
  { id: 'sos', name: 'SOS' },
  { id: 'smoke', name: '烟感' },
  { id: 'fire', name: '火警' },
  { id: 'sensor', name: '传感器' },
  { id: 'security', name: '安全' },
  { id: 'other', name: '其他' },
]
function setHeatPeriod(id) { state.heatPeriod = id; reloadHeat() }
function setHeatType(id) { state.heatType = id; reloadHeat() }

// 当前图层的颜色图例（帮助客户理解红/绿/黄含义）
const legendItems = computed(() => {
  switch (state.layer) {
    case 'alerts':
      return [{ c: '#e05656', t: '紧急告警' }, { c: '#e0a077', t: '重要告警' }, { c: '#dfe7e2', t: '无告警' }]
    case 'device':
      return [{ c: '#6fc98d', t: '全部在线' }, { c: '#e0745c', t: '有设备离线' }, { c: '#dfe7e2', t: '无数据' }]
    case 'task':
      return [{ c: '#e05a5a', t: '超时' }, { c: '#e0a040', t: '处理中' }, { c: '#e8d18a', t: '待处理' }, { c: '#6fc98d', t: '已完成' }, { c: '#dfe7e2', t: '无数据' }]
    case 'energy':
      return [{ c: '#e3b47a', t: '高能耗' }, { c: '#9dc4bc', t: '正常' }]
    case 'people':
      return [{ c: '#8fbdb0', t: '在住' }, { c: '#dde6e0', t: '空置' }]
    case 'heat':
      return null // 热力自带图例
    default:
      return [{ c: '#cfe3da', t: '在住' }, { c: '#e8eee9', t: '空置' }, { c: '#e8b28a', t: '有告警' }]
  }
})

// 风险图层：每个有告警房间的风险等级（critical/important），供 3D 着色
const alertLevelByRoom = computed(() => {
  const m = new Map()
  for (const a of openAlerts.value) {
    const lv = a.level === '紧急' ? 'critical' : 'important'
    if (m.get(a.roomId) !== 'critical') m.set(a.roomId, lv)
  }
  return m
})

const caption = computed(() => {
  if (state.roomId) return '房间剖切 · 点击房间查看老人与设备'
  if (state.floor) return `${state.floor}F 楼层剖切 · 点击房间进入`
  if (state.buildingId) return '楼栋分层 · 点击楼层进入'
  return '社区全景 · 点击楼栋进入'
})

function findMeta(object) {
  let node = object
  while (node) {
    if (node.userData && node.userData.kind) return node.userData
    node = node.parent
  }
  return null
}

function isVisibleChain(object) {
  let node = object
  while (node) {
    if (node.visible === false) return false
    node = node.parent
  }
  return true
}

// -------------------------------------------------- 悬停高亮
function disposeHighlight(group) {
  group.traverse((node) => {
    if (node.isMesh || node.isLineSegments) node.geometry?.dispose()
    if (node.material && !Array.isArray(node.material)) node.material.dispose()
  })
}

function clearHover() {
  if (hoverGroup) {
    hoverGroup.parent?.remove(hoverGroup)
    disposeHighlight(hoverGroup)
    hoverGroup = null
  }
  hoverKey = ''
}

function setHover(meta) {
  const key = meta ? `${meta.kind}:${meta.id}:${meta.floor || ''}` : ''
  if (key === hoverKey) return
  clearHover()
  hoverKey = key
  if (!meta) return

  // 房间用房间号，楼层/楼栋直接用楼栋号
  const room = meta.kind === 'room' ? roomMap.get(meta.id) : null
  const buildingId = room ? room.buildingId : meta.id
  const entry = world?.entries.get(buildingId)
  const b = buildings.find((x) => x.id === buildingId)
  if (!entry || !b) return

  const group = new THREE.Group()
  group.renderOrder = 5

  if (meta.kind === 'floor') {
    const fg = entry.floorGroups.find((f) => f.index === meta.floor)
    if (!fg) return
    // 高亮框架包在整层外侧（避开阳台），确保任何角度都能看见
    const padX = 1.5
    const padZ = 2.0
    const boxW = b.width + padX * 2
    const boxD = b.depth + padZ * 2
    const floorH = 3.0
    const rimMat = new THREE.MeshBasicMaterial({ color: HOVER_COLOR })
    const bandH = 0.38
    const bandT = 0.45
    for (const s of [-1, 1]) {
      for (const level of [0.32, 0.32 + floorH]) {
        const long = new THREE.Mesh(new THREE.BoxGeometry(boxW, bandH, bandT), rimMat)
        long.position.set(0, level, s * boxD / 2)
        group.add(long)
        const short = new THREE.Mesh(new THREE.BoxGeometry(bandT, bandH, boxD), rimMat)
        short.position.set(s * boxW / 2, level, 0)
        group.add(short)
      }
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, floorH, 0.16), rimMat)
        post.position.set(sx * boxW / 2, 0.32 + floorH / 2, s * boxD / 2)
        group.add(post)
      }
    }
    // 顶/底两块半透明面，明确“这一整层被选中”
    const plateMat = new THREE.MeshBasicMaterial({
      color: HOVER_COLOR,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    for (const level of [0.34, 0.3 + floorH]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(boxW, boxD), plateMat)
      plate.rotation.x = -Math.PI / 2
      plate.position.y = level
      group.add(plate)
    }
    // 内部半透明体，强化“整层被选中”的观感
    const fill = new THREE.Mesh(
      new THREE.BoxGeometry(boxW - 0.2, floorH, boxD - 0.2),
      new THREE.MeshBasicMaterial({ color: HOVER_COLOR, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.BackSide }),
    )
    fill.position.y = 0.32 + floorH / 2
    group.add(fill)
    fg.group.add(group)
  } else if (meta.kind === 'building') {
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(b.width + 1.6, b.height + 0.6, b.depth + 1.6)),
      new THREE.LineBasicMaterial({ color: HOVER_COLOR, transparent: true, opacity: 0.75 }),
    )
    edges.position.y = (b.height + 0.6) / 2
    group.add(edges)
    entry.group.add(group)
  } else if (meta.kind === 'room' && detailGroup && room) {
    const r = room
    const x = r.x - b.x
    const z = r.z - b.z
    const fill = new THREE.Mesh(
      new THREE.BoxGeometry(r.width - 0.2, 0.05, r.depth - 0.2),
      new THREE.MeshBasicMaterial({ color: HOVER_COLOR, transparent: true, opacity: 0.5, depthWrite: false }),
    )
    fill.position.set(x, 0.52, z)
    group.add(fill)
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(r.width - 0.3, 1.1, r.depth - 0.3),
      new THREE.MeshBasicMaterial({ color: HOVER_COLOR, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.BackSide }),
    )
    body.position.set(x, 1.0, z)
    group.add(body)
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(r.width - 0.15, 1.1, r.depth - 0.15)),
      new THREE.LineBasicMaterial({ color: HOVER_COLOR }),
    )
    edges.position.set(x, 1.0, z)
    group.add(edges)
    detailGroup.add(group)
  }

  hoverGroup = group
}

function flyTo(pos, target) {
  fly.pos.copy(pos)
  fly.target.copy(target)
  // 清掉上一次拖拽/平移残留的阻尼惯性，否则飞行途中会被旋转量拽偏、注视点被推走。
  // 先存住当前画面再恢复，避免残留量被一次性兑现成起跳瞬间的跳变。
  if (controls) {
    const keepPos = camera.position.clone()
    const keepTarget = controls.target.clone()
    controls.enableDamping = false
    controls.update()
    controls.enableDamping = true
    camera.position.copy(keepPos)
    controls.target.copy(keepTarget)
    camera.lookAt(controls.target)
    controls.autoRotate = false
  }
  flying = true
}

// 用户真正开始操作相机时交还控制权：同步飞行目标，避免松手后相机回弹
function cancelFlight() {
  if (!flying) return
  flying = false
  fly.pos.copy(camera.position)
  fly.target.copy(controls.target)
}

function focusCampus() {
  flyTo(new THREE.Vector3(140, 135, 175), new THREE.Vector3(0, 0, -4))
}

function focusBuilding(b) {
  const span = Math.max(b.width, b.depth, b.height)
  const d = span * 1.5 + 42
  flyTo(
    new THREE.Vector3(b.x + d * 0.62, b.height + d * 0.52, b.z + d * 0.85),
    new THREE.Vector3(b.x, b.height * 0.32, b.z),
  )
}

function focusFloor(b, floor) {
  const y = (floor - 1) * campus.floorHeight
  const d = Math.max(b.width, b.depth) * 1.0 + 18
  flyTo(
    new THREE.Vector3(b.x + d * 0.45, y + d * 0.75, b.z + d * 0.95),
    new THREE.Vector3(b.x, y + 1.5, b.z),
  )
}

function focusRoom(room) {
  const b = selectedBuilding.value
  const y = (room.floor - 1) * campus.floorHeight
  // 从房间所在的外侧立面斜看进去：房间分南北两排，若固定从 +z 看，
  // 北排房间会被整层楼板和对面房间挡住，镜头看起来就像“飞到了别处”。
  const dz = room.z - (b ? b.z : room.z)
  const side = dz < 0 ? -1 : 1
  const dx = room.x - (b ? b.x : room.x)
  const lateral = dx < 0 ? 6 : -6
  flyTo(
    new THREE.Vector3(room.x + lateral, y + 10.5, room.z + side * 20),
    new THREE.Vector3(room.x, y + 1.4, room.z),
  )
}

function rebuildDetail() {
  clearHover()
  if (detailGroup) {
    // 摘下小车，避免随 detailGroup 一起销毁
    if (cartGroup && cartGroup.parent === detailGroup) {
      detailGroup.remove(cartGroup)
    }
    detailGroup.parent?.remove(detailGroup)
    detailGroup.traverse((o) => {
      if (o.isMesh) o.geometry?.dispose()
      // 房间独立材质由 updateRoomColors 创建，销毁时一并释放，避免长期运行显存累积
      if (o.userData?.__independentMaterial) o.material?.dispose()
    })
    detailGroup = null
  }
  const b = selectedBuilding.value
  if (!b || !state.floor) return
  const entry = world.entries.get(b.id)
  if (!entry) return
  detailGroup = buildFloorDetail(b, state.floor, floorRooms.value, {
    layer: state.layer,
    alertRoomIds: alertRoomIds.value,
    selectedRoomId: state.roomId,
    deviceStatusByRoom: deviceStatusByRoom.value,
    taskStatusByRoom: taskStatusByRoom.value,
    alertLevelByRoom: alertLevelByRoom.value,
    heatByRoom: heatByRoom.value,
  })
  entry.group.add(detailGroup)
  // 楼层内景运行时才创建，需单独叠加真实度增强（不改动上方任何原有建模与拾取逻辑）
  try { enhanceFloorDetail(detailGroup, b, floorRooms.value) } catch (e) { console.warn('[realism] floor skipped:', e) }

  // 创建或重新挂载楼层小车（切楼栋时路径尺寸重新算）
  const hw = b.width / 2 - 3.5
  if (!cartGroup || cartData?.buildingId !== b.id) {
    if (cartGroup) {
      cartGroup.removeFromParent()
      cartGroup.traverse((o) => { if (o.isMesh) o.geometry?.dispose() })
    }
    cartGroup = buildFloorCart()
    cartGroup.scale.setScalar(2.2)
    cartGroup.position.set(-hw, 0.28, 0)
    cartGroup.rotation.y = Math.PI / 2  // 默认朝 +X
    cartData = { buildingId: b.id, path: [{ x: -hw, z: 0 }, { x: hw, z: 0 }], idx: 0, speed: 0.8 + Math.random() * 0.4 }
  }
  detailGroup.add(cartGroup)

  // 进入楼层时立即同步一次房间颜色，确保初始显示就是最新遥测数据
  updateRoomColors()
}

// 根据后端最新遥测数据，更新 3D 场景里房间网格的材质颜色（实时同步，不重建模型）
function updateRoomColors() {
  if (!detailGroup) return
  detailGroup.traverse((node) => {
    if (!(node.isMesh && node.userData && node.userData.kind === 'room')) return
    const roomId = node.userData.id
    const room = roomMap.get(roomId)
    if (!room) return
    const color = getRoomColor(room, state.layer, alertRoomIds.value, state.roomId, {
      deviceStatusByRoom: deviceStatusByRoom.value,
      taskStatusByRoom: taskStatusByRoom.value,
      alertLevelByRoom: alertLevelByRoom.value,
      heatByRoom: heatByRoom.value,
    })
    // 给每个房间独立材质，避免共享材质导致多个房间一起变色
    // 只创建一次并复用，后续刷新仅改颜色属性，避免每 2 秒新建材质造成显存泄漏
    const isAlertRoom = state.layer === 'alerts' && alertRoomIds.value.has(roomId)
    if (!node.userData.__independentMaterial) {
      const material = new THREE.MeshStandardMaterial({
        color, roughness: 0.85, metalness: 0.04,
      })
      node.material = enhanceRoomMaterial(material) || material
      node.userData.__independentMaterial = true
    }
    const mat = node.material
    mat.color.set(color)
    mat.emissive.set(isAlertRoom ? color : '#000000')
    mat.emissiveIntensity = isAlertRoom ? 0.4 : 0
    // 标记告警房间，供动画循环做闪烁脉冲
    node.userData.__alertPulse = isAlertRoom
  })
}

function onPointerDown(event) {
  pointerDown = true
  dragOrigin = { x: event.clientX, y: event.clientY }
  interacted = false
  downPoint = event.button === 0 ? { x: event.clientX, y: event.clientY } : null
}

function onWheel() {
  interacted = true
  cancelFlight()
}

function pick(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)
  const hits = raycaster.intersectObjects(world.root.children, true)
  for (const hit of hits) {
    if (!isVisibleChain(hit.object)) continue
    const meta = findMeta(hit.object)
    if (!meta) continue
    // 楼层剖切时，正在向上飞出的“多余楼层”不参与拾取，避免挡住被查看楼层
    if (meta.kind === 'floor' && state.floor > 0 && state.buildingId === meta.id) {
      const fg = world?.entries.get(meta.id)?.floorGroups.find((f) => f.index === meta.floor)
      if (fg && fg.index > state.floor) continue
    }
    // 调试模式下显示对象名称、父级链、世界/局部坐标与包围盒
    if (debugInspector?.enabled) debugInspector.setHoverObject(hit.object, state)
    return meta
  }
  return null
}

function onPointerUp(event) {
  pointerDown = false
  dragOrigin = null
  if (interacted && renderer) renderer.domElement.style.cursor = 'default'
  if (!downPoint) return
  const moved = Math.hypot(event.clientX - downPoint.x, event.clientY - downPoint.y)
  downPoint = null
  if (moved > DRAG_THRESHOLD) return
  const meta = pick(event.clientX, event.clientY)
  if (!meta) {
    clear()
    return
  }
  if (meta.kind === 'room') {
    const now = Date.now()
    if (meta.id === lastClickRoom && now - lastClickTime < 400) {
      // 双击房间 → 进入房间视图
      openRoomView(meta.id)
      lastClickRoom = ''
      lastClickTime = 0
      return
    }
    lastClickRoom = meta.id
    lastClickTime = now
    selectRoom(meta.id)
  } else {
    lastClickRoom = ''
    if (meta.kind === 'floor') {
      // 首次点击楼栋先选中楼栋，再点楼层板才进入楼层
      if (state.buildingId !== meta.id) {
        selectBuilding(meta.id)
        return
      }
      selectFloorOf(meta.id, meta.floor)
    } else if (meta.kind === 'building') {
      selectBuilding(meta.id)
    }
  }
}

function onPointerMove(event) {
  // 只有真实拖拽/平移才打断相机飞行；单纯点击（选楼栋、选房间）不打断
  if (dragOrigin && !interacted && Math.hypot(event.clientX - dragOrigin.x, event.clientY - dragOrigin.y) > DRAG_THRESHOLD) {
    interacted = true
    cancelFlight()
  }
  // 拖拽期间跳过全场景射线拾取，避免旋转掉帧、高亮框乱闪
  if (dragOrigin && interacted) {
    clearHover()
    if (renderer) renderer.domElement.style.cursor = 'grabbing'
    return
  }

  const now = performance.now()
  if (now - lastHover < 50) return
  lastHover = now
  if (!world) return
  const meta = pick(event.clientX, event.clientY)
  let effective = meta
  const sameBuilding = meta && meta.id === state.buildingId
  if (state.floor > 0 && sameBuilding && meta.kind !== 'room') {
    // 楼层剖切时，只高亮房间；避免下层楼板的高亮框挡住剖切面
    effective = null
  } else if (meta && meta.kind === 'floor' && state.buildingId !== meta.id) {
    // 未进入楼栋时，悬停楼层按整栋高亮（与点击行为一致）
    effective = { kind: 'building', id: meta.id }
  } else if (meta && meta.kind === 'building' && state.buildingId === meta.id) {
    // 已在楼栋内部（分层展开）时，不再显示整栋外框，避免误判
    effective = null
  }
  setHover(effective)
  renderer.domElement.style.cursor = effective ? 'pointer' : 'default'
}

function onPointerLeave() {
  pointerDown = false
  clearHover()
  if (renderer && !(dragOrigin && interacted)) renderer.domElement.style.cursor = 'default'
}

function resize() {
  if (!host.value || !renderer) return
  const { clientWidth: w, clientHeight: h } = host.value
  if (!w || !h) return
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  renderer.setSize(w, h, false)
  hostRect = null
}

function updateLabels() {
  const b = selectedBuilding.value
  if (b) {
    labels.value = []
    return
  }
  const rect = getHostRect()
  // 楼栋徽标（未闭环告警数 / 未完成任务数）每次刷新只聚合一遍，避免每个标签各扫一遍全量数据
  const openByBuilding = {}
  for (const a of state.alerts) {
    if (a.status === '已闭环') continue
    const bid = String(a.roomId || '').split('-')[0]
    openByBuilding[bid] = (openByBuilding[bid] || 0) + 1
  }
  const taskByBuilding = {}
  for (const [rid, st] of Object.entries(state.taskByRoom)) {
    const bid = String(rid).split('-')[0]
    taskByBuilding[bid] = (taskByBuilding[bid] || 0) + (st.overdue || 0) + (st.processing || 0) + (st.pending || 0)
  }
  const list = []
  for (const item of world.labels) {
    const v = item.position.clone().project(camera)
    if (v.z > 1) continue
    const x = (v.x * 0.5 + 0.5) * rect.width
    const y = (-v.y * 0.5 + 0.5) * rect.height
    if (x < 20 || y < 20 || x > rect.width - 20 || y > rect.height - 20) continue
    // 楼栋标签叠加 实时告警数 + 未完成护理任务数
    const bid = item.id
    const openAlert = openByBuilding[bid] || 0
    const activeTask = taskByBuilding[bid] || 0
    let summary = item.summary || ''
    const badges = []
    if (openAlert) badges.push(`⚠${openAlert}`)
    if (activeTask) badges.push(`任务${activeTask}`)
    if (badges.length) summary = `${summary} · ${badges.join(' ')}`
    list.push({
      id: item.id, name: item.name, short: item.short, summary, careCategory: item.careCategory,
      x: Math.round((x + (item.labelOffsetX || 0)) * 10) / 10,
      y: Math.round(y * 10) / 10,
    })
  }
  // 位置/内容都没变时不写回响应式数据，避免每 120ms 触发一次 Vue 重渲染
  const sig = list.map((l) => `${l.id}|${l.x}|${l.y}|${l.summary}`).join(';')
  if (sig === labelSig) return
  labelSig = sig
  labels.value = list
}

// 社区全景风险热区：热力图层下，按房间坐标在地面叠加发光热区
function rebuildHeat() {
  if (heatGroup) {
    world?.root?.remove(heatGroup)
    heatGroup.traverse((o) => { if (o.isMesh) { o.geometry?.dispose(); o.material?.dispose() } })
    heatGroup = null
  }
  if (!world || state.layer !== 'heat' || state.buildingId) return
  const data = (state.heat || []).filter((h) => h.x != null && h.z != null && h.event_count > 0)
  if (!data.length) return
  heatGroup = new THREE.Group()
  for (const h of data) {
    const n = h.event_count
    const r = 4 + Math.min(n, 6) * 2.4
    const color = n >= 3 ? '#ff5a3c' : n === 2 ? '#ffb038' : '#37d6a8'
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(r, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }),
    )
    disc.rotation.x = -Math.PI / 2
    disc.position.set(h.x, 0.2, h.z)
    heatGroup.add(disc)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.88, r * 1.06, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(h.x, 0.22, h.z)
    heatGroup.add(ring)
  }
  world.root.add(heatGroup)
}

// 房间标签：三级展示（默认精简 / 悬浮简要 / 点击详情），带屏幕碰撞避让
const ROOM_INFO_MAX = 14
function roomInfoPriority(info) {
  if (info.alerts.some((a) => a.level === '紧急')) return 0
  if (info.alerts.length) return 1
  if (info.tasks.some((t) => t.overdue)) return 2
  if (info.off) return 3
  if (info.tasks.some((t) => ['processing', 'dispatched', 'reviewing'].includes(t.status))) return 4
  return info.count ? 5 : 6
}

function updateRoomInfo() {
  const b = selectedBuilding.value
  // 关闭开关 / 非楼层视图 / 指针按下（拖拽旋转中）→ 清空，避免拖影与杂乱
  if (!roomInfoOn.value || !b || !state.floor || pointerDown) {
    if (roomInfoList.value.length) {
      roomInfoList.value = []
      roomInfoSig = ''
    }
    return
  }
  const rect = getHostRect()
  const fy = (state.floor - 1) * campus.floorHeight
  const raw = []
  for (const r of floorRooms.value) {
    const openAlerts = state.alerts.filter((a) => a.roomId === r.id && a.status !== '已闭环')
    const tasks = (state.tasksByRoom[r.id] || []).filter(
      (t) => !['completed', 'done', 'closed'].includes(t.status),
    )
    const off = (state.deviceByRoom[r.id]?.offline) || 0
    const v = new THREE.Vector3(r.x, fy + 1.7, r.z).project(camera)
    if (v.z > 1) continue
    const x = (v.x * 0.5 + 0.5) * rect.width
    const y = (-v.y * 0.5 + 0.5) * rect.height
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) continue
    const res = r.residents || []
    const offDev = (state.deviceDetailByRoom[r.id] || []).find((d) => d.online === 'offline')
    raw.push({
      id: r.id, number: r.number, alerts: openAlerts, tasks, off,
      x: THREE.MathUtils.clamp(x, 66, rect.width - 66),
      y: THREE.MathUtils.clamp(y, 34, rect.height - 16),
      count: res.length,
      resident: res.length ? `${res[0].name}${res.length > 1 ? ' 等' + res.length + '人' : ''}` : '',
      care: res.length ? res[0].care : '',
      offLast: offDev?.last_seen || '',
      live: !!r.telemetryLive,
    })
  }
  // 屏幕空间碰撞避让：高优先级先占位，重叠标签直接隐藏（告警优先显示）
  raw.sort((a, b2) => roomInfoPriority(a) - roomInfoPriority(b2))
  const placed = []
  const picked = []
  for (const info of raw) {
    if (picked.length >= ROOM_INFO_MAX) break
    const clash = placed.some((p) => Math.abs(p.x - info.x) < 104 && Math.abs(p.y - info.y) < 30)
    if (clash && !info.alerts.some((a) => a.level === '紧急')) continue
    placed.push(info)
    picked.push(info)
  }
  const sig = picked.map((c) => `${c.id}|${Math.round(c.x)}|${Math.round(c.y)}|${c.alerts.length}|${c.tasks.length}|${c.off}|${c.live ? 1 : 0}`).join(';')
  if (sig === roomInfoSig) return
  roomInfoSig = sig
  roomInfoList.value = picked
}

// 淡入淡出：为楼层/屋顶克隆独立材质（避免共享材质连带变透明），再按进度调透明度
function prepareFade(group) {
  group.traverse((node) => {
    if (!node.isMesh || !node.material || node.userData.__fadable) return
    const cloneMat = (m) => {
      const c = m.clone()
      c.transparent = true
      c.userData = c.userData || {}
      c.userData.__baseOpacity = m.opacity == null ? 1 : m.opacity
      return c
    }
    node.material = Array.isArray(node.material)
      ? node.material.map(cloneMat)
      : cloneMat(node.material)
    node.userData.__fadable = true
  })
}

function applyFade(group, f) {
  group.traverse((node) => {
    if (!node.isMesh || !node.userData.__fadable) return
    const set = (m) => {
      if (!m) return
      m.opacity = (m.userData && m.userData.__baseOpacity != null ? m.userData.__baseOpacity : 1) * f
      m.depthWrite = f > 0.99
    }
    if (Array.isArray(node.material)) node.material.forEach(set)
    else set(node.material)
  })
}

function animate() {
  if (disposed) return
  frameId = requestAnimationFrame(animate)
  const dt = Math.min(clock.getDelta(), 0.05)

  // 相机飞行：只在切换视角时插值；用户一旦操作（拖拽/滚轮）立刻交还控制权
  if (flying) {
    // 减少动态效果偏好下直接定位，不做插值动画
    const k = reducedMotion.matches ? 1 : 1 - Math.pow(0.001, dt)
    camera.position.lerp(fly.pos, k)
    controls.target.lerp(fly.target, k)
    // 相机位置与注视点都收敛后才结束，避免末段硬切造成的视角跳变
    const positionReady = camera.position.distanceToSquared(fly.pos) < 0.64
    const targetReady = controls.target.distanceToSquared(fly.target) < 0.04
    if (positionReady && targetReady) {
      camera.position.copy(fly.pos)
      controls.target.copy(fly.target)
      flying = false
      // 进入楼栋/楼层/房间后停止环绕，保持视角稳定
      controls.autoRotate = allowAutoRotate()
    }
  }
  if (reducedMotion.matches) controls.autoRotate = false
  controls.update()

  // 楼层剖切：选中楼层以上及屋顶渐隐消失，退出时渐显恢复（不再瞬间隐藏）
  if (world) {
    for (const entry of world.entries.values()) {
      const active = state.buildingId === entry.group.userData.id
      const cut = active && state.floor > 0 ? state.floor : 0
      const wantCut = active && cut > 0
      // 首次进入剖切时为该楼楼层/屋顶准备可淡出的独立材质
      if (wantCut && !entry.__fadeReady) {
        for (const fg of entry.floorGroups) prepareFade(fg.group)
        prepareFade(entry.roof)
        entry.__fadeReady = true
      }
      for (const fg of entry.floorGroups) {
        const home = fg.baseY + (fg.index - 1) * 1.4
        const isSelected = wantCut && fg.index === cut
        let targetY, targetOp
        if (wantCut) {
          targetY = fg.baseY
          targetOp = fg.index < cut ? 1 : 0
        } else if (active) {
          // 进入楼栋但未选楼层：楼层轻微展开
          targetY = home
          targetOp = 1
        } else {
          // 未选中的楼栋：齐平堆叠（屋顶才能贴齐）
          targetY = fg.baseY
          targetOp = 1
        }
        fg.group.position.y += (targetY - fg.group.position.y) * Math.min(1, dt * 6)
        if (entry.__fadeReady) {
          const cur = fg._opacity == null ? 1 : fg._opacity
          let next = cur + (targetOp - cur) * Math.min(1, dt * 5)
          if (Math.abs(targetOp - next) < 0.004) next = targetOp
          // 只有透明度真的变化时才遍历材质；渐隐/渐显收敛后跳过，避免每帧扫整栋楼上千个 mesh
          if (next !== cur || fg._appliedOpacity === undefined) {
            fg._opacity = next
            applyFade(fg.group, next)
            fg._appliedOpacity = next
          }
          fg.group.visible = isSelected ? false : next > 0.02
        } else {
          fg.group.visible = true
        }
      }
      // V3.1.1：整栋级外观装饰（勒脚、入口门扇、门楣等）在楼层剖切时隐藏，
      // 返回园区后恢复。原四根通高壁柱已在 realismDetails.js 中删除，
      // 分层角柱由 facadeV3 挂在 FloorGroup 内，会随楼层一起隐藏/展开。
      if (entry.exterior) entry.exterior.visible = !wantCut

      const n = entry.floorGroups.length
      const topHome = entry.height + (n - 1) * 1.4
      const roofTarget = active ? topHome : entry.height
      entry.roof.position.y += (roofTarget - entry.roof.position.y) * Math.min(1, dt * 6)
      if (entry.__fadeReady) {
        const rcur = entry._opacity == null ? 1 : entry._opacity
        const rtgt = wantCut ? 0 : 1
        let rnext = rcur + (rtgt - rcur) * Math.min(1, dt * 5)
        if (Math.abs(rtgt - rnext) < 0.004) rnext = rtgt
        if (rnext !== rcur || entry._appliedOpacity === undefined) {
          entry._opacity = rnext
          applyFade(entry.roof, rnext)
          entry._appliedOpacity = rnext
        }
        entry.roof.visible = rnext > 0.02
      } else {
        entry.roof.visible = true
      }
    }
  }

  // V3.1 生活场景：人物沿真实步道行走 + 关节动作（地面约束）
  // V3.1.1：进入独立房间时隐藏室外装饰人物，退出后恢复（不重复创建/删除人物）
  const inRoom = !!state.roomViewId
  if (world.peopleSystem) {
    world.peopleSystem.setVisible(!inRoom)
    for (const r of world.seatedRoots || []) r.visible = !inRoom
    world.peopleSystem.update(dt)
  }

  // V3.1.2 动态车辆：加入原有渲染循环，不新建 requestAnimationFrame；
  // 进入独立室内场景后暂停室外车辆更新，返回园区恢复。
  if (world.traffic) {
    world.traffic.setEnabled(!inRoom)
    world.traffic.update(dt)
  }

  // ── 楼层小车自动驾驶 ──
  if (cartGroup && cartData) {
    const target = cartData.path[(cartData.idx + 1) % cartData.path.length]
    const dx = target.x - cartGroup.position.x
    const dz = target.z - cartGroup.position.z
    const dist = Math.sqrt(dx * dx + dz * dz)
    const step = cartData.speed * dt
    if (dist > 0.01) {
      cartGroup.rotation.y = Math.atan2(dx, dz)
    }
    if (dist < step) {
      cartGroup.position.set(target.x, 0.28, target.z)
      cartData.idx = (cartData.idx + 1) % cartData.path.length
    } else {
      cartGroup.position.x += (dx / dist) * step
      cartGroup.position.z += (dz / dist) * step
      cartGroup.position.y = 0.28
    }
    const lidar = cartGroup.getObjectByName('lidar')
    if (lidar) lidar.rotation.y += dt * 6
  }

  labelTimer += dt
  if (labelTimer > 0.12) {
    labelTimer = 0
    updateLabels()
  }

  roomInfoTimer += dt
  if (roomInfoTimer > 0.1) {
    roomInfoTimer = 0
    updateRoomInfo()
  }

  // 调试辅助线/面板低频刷新（仅开启时）
  if (debugInspector?.enabled) {
    debugTimer += dt
    if (debugTimer > 0.6) { debugTimer = 0; debugInspector.refresh(state) }
  }

  // 风险图层：告警房间发光脉冲（闪烁）
  if (state.layer === 'alerts' && detailGroup) {
    const pulse = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 4))
    detailGroup.traverse((node) => {
      if (node.isMesh && node.userData && node.userData.__alertPulse && node.material) {
        node.material.emissiveIntensity = pulse
      }
    })
  }

  // 阴影贴图降频更新：平行光阴影与视角相机无关，只在人物/车辆移动时需要刷新；
  // 12Hz 刷新既看不出延迟，又把阴影 pass 的 draw call 摊薄到每帧的 1/2~1/4
  shadowTimer += dt
  if (shadowTimer >= SHADOW_INTERVAL || flying) {
    shadowTimer = 0
    renderer.shadowMap.needsUpdate = true
  }

  // 高 DPI 屏幕自适应分辨率：帧率持续偏低时逐级降低渲染像素比（最低 1x），保证操作流畅
  if (perfRatios.length > 1) {
    if (perfWarmup > 0) {
      perfWarmup -= dt
    } else {
      perfAccum += dt
      perfFrames++
      if (perfAccum >= 1.2) {
        const fps = perfFrames / perfAccum
        perfAccum = 0
        perfFrames = 0
        if (fps < 40 && perfRatioIndex < perfRatios.length - 1) {
          perfRatioIndex++
          renderer.setPixelRatio(perfRatios[perfRatioIndex])
          renderer.setSize(host.value.clientWidth, host.value.clientHeight, false)
        }
      }
    }
  }

  renderer.render(scene, camera)
}

onMounted(() => {
  const w = host.value.clientWidth
  const h = host.value.clientHeight

  scene = new THREE.Scene()
  // 蓝调傍晚渐变天空，与科技蓝指挥中心主题统一
  const bgCanvas = document.createElement('canvas')
  bgCanvas.width = 2
  bgCanvas.height = 256
  const bgCtx = bgCanvas.getContext('2d')
  const bgGradient = bgCtx.createLinearGradient(0, 0, 0, 256)
  bgGradient.addColorStop(0, '#173556')
  bgGradient.addColorStop(0.38, '#285578')
  bgGradient.addColorStop(0.72, '#173950')
  bgGradient.addColorStop(1, '#0b1b2c')
  bgCtx.fillStyle = bgGradient
  bgCtx.fillRect(0, 0, 2, 256)
  bgTexture = new THREE.CanvasTexture(bgCanvas)
  bgTexture.colorSpace = THREE.SRGBColorSpace
  scene.background = bgTexture
  // 雾色与地平线保持一致，远处地面会自然消融进背景，避免出现生硬的地平线
  scene.fog = new THREE.Fog('#244660', 185, 650)

  camera = new THREE.PerspectiveCamera(42, w / h, 1, 900)
  camera.position.set(140, 135, 175)

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  const baseRatio = Math.min(window.devicePixelRatio || 1, 2)
  perfRatios = [...new Set([baseRatio, 1.5, 1.25, 1].filter((r) => r <= baseRatio + 1e-6))].sort((a, b) => b - a)
  perfRatioIndex = 0
  renderer.setPixelRatio(perfRatios[0])
  renderer.setSize(w, h)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  // 阴影贴图改为按需刷新（animate 中 12Hz 触发一次），不再每帧重绘 7000+ 投影物体
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  host.value.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0, -4)
  controls.enableDamping = true
  controls.dampingFactor = 0.075
  controls.rotateSpeed = 0.72
  controls.zoomSpeed = 0.85
  controls.panSpeed = 0.75
  // 绕 Y 轴 360° 环绕；向上允许接近正俯视，向下最多压到地平线（不穿到地面以下）
  controls.minPolarAngle = 0.02
  controls.maxPolarAngle = Math.PI * 0.495
  controls.minDistance = 6
  controls.maxDistance = 460
  // 不操作时镜头自动缓慢旋转（仅在社区全景）
  controls.autoRotate = allowAutoRotate()
  controls.autoRotateSpeed = 0.32
  controls.addEventListener('start', () => {
    controls.autoRotate = false
  })

  // 自然环境光（冷色天空 + 中性地面）
  const skyLight = new THREE.HemisphereLight('#d7edff', '#687d88', 1.15)
  scene.add(skyLight)
  // 环境补光
  const ambient = new THREE.AmbientLight('#daeaff', 0.32)
  scene.add(ambient)
  // 暖色太阳光
  const sun = new THREE.DirectionalLight('#fff1d6', 2.05)
  sun.position.set(105, 165, 80)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const d = 175
  Object.assign(sun.shadow.camera, {
    left: -d, right: d, top: d, bottom: -d, near: 10, far: 500,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.00035
  sun.shadow.normalBias = 0.035
  scene.add(sun)
  // 冷色侧逆光，提升建筑轮廓辨识度
  const rimLight = new THREE.DirectionalLight('#a5d8ff', 0.65)
  rimLight.position.set(-100, 65, -85)
  scene.add(rimLight)

  world = createCommunity(scene, { campus, buildings })
  for (const item of world.labels) {
    const s = buildingSummary.find((x) => x.id === item.id)
    if (!s) continue
    item.summary = s.capacity
      ? `${s.floors}F · 入住 ${s.occupancy}%`
      : `${s.floors}F · ${s.rooms} 个空间`
  }

  // V3.1.1 开发调试模式：仅 dev + ?debug=1 开启，默认关闭辅助线
  debugInspector = new DebugInspector(scene, world, { camera, controls })
  window.__YLSQ_DEBUG__ = {
    renderer, scene, camera, controls,
    enable: () => debugInspector?.enable(state),
    disable: () => debugInspector?.disable(),
    refresh: () => debugInspector?.refresh(state),
    snapshot: () => debugInspector?.snapshot(state),
    focus: (x, y, z, d) => debugInspector?.focus(x, y, z, d),
    // V3.1.2 验收专用：在原有渲染循环之外同步推进车辆/人物若干秒（不新建 rAF 循环）
    advance: (seconds) => {
      const steps = Math.min(20000, Math.ceil((seconds || 0) / 0.05))
      for (let i = 0; i < steps; i++) {
        world.traffic?.update(0.05)
        world.peopleSystem?.update(0.05)
      }
      return debugInspector?.snapshot(state)
    },
    inspector: debugInspector,
  }
  if (new URLSearchParams(location.search).get('debug') === '1') debugInspector.enable(state)

  raycaster = new THREE.Raycaster()
  pointer = new THREE.Vector2()

  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerleave', onPointerLeave)
  renderer.domElement.addEventListener('wheel', onWheel, { passive: true })

  observer = new ResizeObserver(resize)
  observer.observe(host.value)

  animate()
})

watch(
  () => [state.buildingId, state.floor, state.layer, state.roomId, state.alerts.map((a) => a.status).join('')],
  () => {
    rebuildDetail()
    rebuildHeat()
  },
)

// 热力数据变化时重建地面热区，并在楼层视图下刷新房间着色
watch(
  () => state.heat,
  () => {
    rebuildHeat()
    if (state.layer === 'heat') updateRoomColors()
  },
  { deep: true },
)

// 后端数据每 5 秒自动刷新（refreshFromAPI），检测到 lastRefresh 变化时同步更新 3D 房间颜色
watch(
  () => state.lastRefresh,
  () => {
    updateRoomColors()
  },
)

// 设备/任务图层数据异步到达后，重新着色房间
watch(
  () => [state.deviceByRoom, state.taskByRoom],
  () => {
    if (state.layer === 'device' || state.layer === 'task') updateRoomColors()
  },
  { deep: true },
)

watch(selectedBuilding, (b) => {
  if (!b) {
    focusCampus()
    rebuildDetail()
    return
  }
  if (state.floor) focusFloor(b, state.floor)
  else focusBuilding(b)
})

watch(
  () => state.floor,
  (floor) => {
    const b = selectedBuilding.value
    if (!b) return
    if (floor) {
      focusFloor(b, floor)
    } else {
      // 离开楼层视图时销毁小车
      if (cartGroup) {
        cartGroup.removeFromParent()
        cartGroup.traverse((o) => { if (o.isMesh) o.geometry?.dispose() })
        cartGroup = null
        cartData = null
      }
      focusBuilding(b)
    }
  },
)

watch(
  () => state.roomId,
  (id) => {
    if (id) {
      const room = floorRooms.value.find((r) => r.id === id)
      if (room) focusRoom(room)
    } else if (state.floor) {
      const b = selectedBuilding.value
      if (b) focusFloor(b, state.floor)
    }
  },
)

function resetView() {
  clear()
  focusCampus()
}

function toggleRoomInfo() {
  roomInfoOn.value = !roomInfoOn.value
  if (!roomInfoOn.value) roomInfoList.value = []
}

function buildFloorCart() {
  const cart = new THREE.Group()
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.7), new THREE.MeshStandardMaterial({ color: '#f8f6f0', roughness: 0.3 }))
  body.position.y = 0.28
  cart.add(body)
  // Indigo 腰线
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.04, 0.72), new THREE.MeshStandardMaterial({ color: '#6366f1', roughness: 0.3, emissive: '#312e81', emissiveIntensity: 0.3 }))
  belt.position.y = 0.35
  cart.add(belt)
  // 前灯条
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.025, 0.02), new THREE.MeshStandardMaterial({ color: '#a5f3fc', roughness: 0.1, emissive: '#22d3ee', emissiveIntensity: 0.8 }))
  head.position.set(0, 0.30, 0.36)
  cart.add(head)
  // 尾灯条
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.025, 0.02), new THREE.MeshStandardMaterial({ color: '#fca5a5', roughness: 0.1, emissive: '#ef4444', emissiveIntensity: 0.5 }))
  tail.position.set(0, 0.30, -0.36)
  cart.add(tail)
  // LiDAR dome
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshStandardMaterial({ color: '#c7d2fe', roughness: 0.1, metalness: 0.5 }))
  dome.position.set(0, 0.44, -0.05)
  dome.name = 'lidar'
  cart.add(dome)

  // 4 个厚胎轮子（俯视清晰可见）
  const wheels = []
  const tMat = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.5 })
  for (const [wx, wz] of [[-0.24, 0.32], [0.24, 0.32], [-0.24, -0.32], [0.24, -0.32]]) {
    const tire = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.12), tMat)
    tire.position.set(wx, 0.03, wz)
    cart.add(tire)
    wheels.push(tire)
  }
  cart.userData = { wheels }
  return cart
}

onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(frameId)
  observer?.disconnect()
  renderer?.domElement.removeEventListener('pointerdown', onPointerDown)
  renderer?.domElement.removeEventListener('pointerup', onPointerUp)
  renderer?.domElement.removeEventListener('pointermove', onPointerMove)
  renderer?.domElement.removeEventListener('pointerleave', onPointerLeave)
  renderer?.domElement.removeEventListener('wheel', onWheel)
  clearHover()
  bgTexture?.dispose()
  bgTexture = null
  controls?.dispose()
  // V3.1.1：场景销毁时释放统一管理器，避免残留引用与重复显存占用
  debugInspector?.dispose()
  debugInspector = null
  delete window.__YLSQ_DEBUG__
  if (world) {
    world.peopleSystem?.dispose()
    world.traffic?.dispose()
    world.vegetationGuard?.clear()
    world.groundSystem?.dispose()
    world.placement?.clear()
    for (const m of world.structureManagers?.values() || []) m.dispose()
    world = null
  }
  disposeCarResources()
  renderer?.dispose()
  renderer?.domElement.remove()
})
</script>

<template>
  <div class="stage-view" ref="host">
    <div class="stage-vignette"></div>
    <TransitionGroup name="lb-fade" tag="div" class="labels">
      <button
        v-for="l in labels"
        :key="l.id"
        class="scene-label mg-card-sm"
        :class="[`cat-${l.careCategory || 'public'}`, { dimmed: hoverLabelId && hoverLabelId !== l.id }]"
        :style="{ left: `${l.x}px`, top: `${l.y}px` }"
        @mouseenter="hoverLabelId = l.id"
        @mouseleave="hoverLabelId = ''"
        @click.stop="selectBuilding(l.id)"
      >
        <strong>{{ l.short }}</strong>
        <span>{{ l.summary }}</span>
      </button>
    </TransitionGroup>

    <TransitionGroup name="ri-fade" tag="div" class="room-infos">
      <button
        v-for="c in roomInfoList"
        :key="c.id"
        class="room-info room-marker"
        :class="{
          dimmed: hoverRoomId && hoverRoomId !== c.id,
          'is-alarm': c.alerts.some(a => a.level === '紧急'),
          'is-warning': c.alerts.length > 0 && !c.alerts.some(a => a.level === '紧急'),
          'is-offline': !c.alerts.length && c.off > 0,
          'is-selected': state.roomId === c.id,
          expanded: hoverRoomId === c.id,
        }"
        :style="{ '--x': `${c.x}px`, '--y': `${c.y}px` }"
        @mouseenter="hoverRoomId = c.id"
        @mouseleave="hoverRoomId = ''"
        @click.stop="selectRoom(c.id)"
      >
        <div class="ri-head">
          <span class="room-marker__dot"></span>
          <span class="ri-num room-marker__number">{{ c.number }}</span>
          <span class="room-marker__count">{{ c.count }}人</span>
          <span class="ri-src" :class="{ real: c.live }" :title="c.live ? '真实数据' : '模拟数据'">{{ c.live ? '📡' : '💻' }}</span>
          <span v-if="c.alerts.length" class="ri-badge alert">⚠{{ c.alerts.length }}</span>
        </div>
        <div v-if="hoverRoomId === c.id" class="ri-detail">
          <div v-if="c.resident" class="ri-line res">👤 {{ c.resident }}<em v-if="c.care"> · {{ c.care }}</em></div>
          <div v-for="a in c.alerts.slice(0, 1)" :key="a.id" class="ri-line alert">{{ a.level === '紧急' ? '🔴' : '🟠' }} {{ a.type }}</div>
          <div v-for="t in c.tasks.slice(0, 2)" :key="t.task_id" class="ri-line" :class="t.overdue ? 'overdue' : 'task'">
            {{ t.overdue ? '⏰ 超时' : '•' }} {{ t.description || t.task_type }}<em v-if="t.assignee_name">· {{ t.assignee_name }}</em>
          </div>
          <div v-if="c.off" class="ri-line off">📴 {{ c.off }} 台设备离线<em v-if="c.offLast"> · 最后上报 {{ c.offLast.slice(11,19) || c.offLast }}</em></div>
          <div class="ri-hint">点击查看完整详情</div>
        </div>
      </button>
    </TransitionGroup>

    <div class="stage-toolbar">
      <button
        v-for="opt in layerOptions"
        :key="opt.id"
        class="tool-btn mg-btn ghost"
        :class="{ active: state.layer === opt.id }"
        @click="setLayer(opt.id)"
      >
        {{ opt.name }}
      </button>
    </div>

    <div v-if="legendItems" class="layer-legend">
      <span v-for="it in legendItems" :key="it.t">
        <i :style="{ background: it.c }"></i>{{ it.t }}
      </span>
    </div>

    <div v-if="state.layer === 'heat'" class="heat-filter mg-card-sm">
      <div class="hf-row">
        <span class="hf-label">时段</span>
        <button
          v-for="p in heatPeriods" :key="p.id"
          class="hf-chip" :class="{ active: state.heatPeriod === p.id }"
          @click="setHeatPeriod(p.id)"
        >{{ p.name }}</button>
      </div>
      <div class="hf-row">
        <span class="hf-label">类型</span>
        <button
          v-for="t in heatTypes" :key="t.id"
          class="hf-chip" :class="{ active: state.heatType === t.id }"
          @click="setHeatType(t.id)"
        >{{ t.name }}</button>
      </div>
      <div class="hf-legend">
        <span><i style="background:#37d6a8"></i>低</span>
        <span><i style="background:#ffb038"></i>中</span>
        <span><i style="background:#ff5a3c"></i>高</span>
        <span class="hf-count">共 {{ state.heat.length }} 个风险空间</span>
      </div>
    </div>

    <button class="stage-toggle mg-btn ghost" :class="{ active: roomInfoOn }" @click="toggleRoomInfo">
      信息窗 {{ roomInfoOn ? '开' : '关' }}
    </button>
    <button class="reset-btn mg-btn ghost" @click="resetView">重置视角</button>

    <div class="stage-caption mg-card-sm">{{ caption }}</div>
    <div class="stage-source mg-card-sm" :class="{ real: state.apiStatus === 'connected' }">
      {{ state.apiStatus === 'connected' ? '📡 后端实时数据' : '💻 本地模拟数据' }}
    </div>
    <div class="stage-hint mg-card-sm">左键拖动旋转 · 滚轮缩放 · 右键平移</div>
  </div>
</template>
