import { computed, reactive } from 'vue'
import {
  alerts as rawAlerts,
  buildings,
  buildingSummary,
  campus,
  kpi,
  loadFromAPI,
  roofInfos,
  roomMap,
  rooms,
} from '../data/community'
import { api, API_BASE, getToken } from '../data/api'
import { loadModuleData, refreshModuleData } from '../data/modules'

const state = reactive({
  buildingId: '',
  floor: 0,
  roomId: '',
  roomViewId: '',
  layer: 'normal',
  module: 'overview',
  alerts: rawAlerts,
  toast: '',
  clock: '09:30:00',
  panelTab: 'info',
  calls: {},
  roofInfoId: '',
  apiReady: false,
  apiStatus: 'connecting',
  lastRefresh: '',
  emergencyAlert: null,
  // 风险指挥中心图层数据
  deviceByRoom: {}, // room_id -> { online, offline, total }
  taskByRoom: {},   // room_id -> { overdue, processing, done, pending }
  tasksByRoom: {},  // room_id -> [ {task_id, task_type, description, assignee_name, status, overdue} ]
  deviceDetailByRoom: {}, // room_id -> [ {name, device_type, online, last_seen} ]
  heat: [],         // [{space_id,name,x,z,event_count}]
  heatPeriod: 'today',
  heatType: '',
})

let toastTimer = null
let apiPollTimer = null
let modulePollTimer = null
let layerPollTimer = null
let wsSocket = null
let wsReconnectTimer = null
let wsStopped = false
let lastKpiHash = ''
let lastAlertsHash = ''
let bootstrapped = false
let bootImpl = null

// 登录成功后由 App.vue 调用，启动数据加载、轮询与 WebSocket
export async function startTwin() {
  if (bootImpl) await bootImpl()
}

// 退出登录或令牌失效时停止轮询与实时连接
export function stopTwin() {
  bootstrapped = false
  wsStopped = true
  if (apiPollTimer) { clearInterval(apiPollTimer); apiPollTimer = null }
  if (modulePollTimer) { clearInterval(modulePollTimer); modulePollTimer = null }
  if (layerPollTimer) { clearInterval(layerPollTimer); layerPollTimer = null }
  if (wsReconnectTimer) { clearInterval(wsReconnectTimer); wsReconnectTimer = null }
  if (wsSocket) {
    try { wsSocket.close() } catch (_) { /* ignore */ }
    wsSocket = null
  }
}

export function useTwin() {
  // 初始化实现需要用到本作用域内的加载、轮询与 WebSocket 函数
  if (!bootImpl) {
    bootImpl = async () => {
      // 多个组件都会调用 useTwin，只让第一个实例负责初始化和轮询，避免重复请求
      if (bootstrapped) return
      bootstrapped = true
      wsStopped = false

      try {
        await loadFromAPI()
        state.apiReady = true
        state.apiStatus = 'connected'
        state.lastRefresh = new Date().toLocaleTimeString('zh-CN', { hour12: false })
        // 保存初始哈希用于后续变化检测
        lastKpiHash = JSON.stringify(kpi)
        lastAlertsHash = JSON.stringify(state.alerts)
        console.log('[api] 后端已连接，状态：connected ✅')
      } catch (err) {
        state.apiStatus = 'disconnected'
        console.warn('[api] 后端连接失败，使用内置模拟数据 ⚠️', err.message)
      }

      // 加载四个业务模块的数据（失败时保留内置兜底数据）
      try {
        await loadModuleData()
        console.log('[modules] 业务模块数据已加载 ✅')
      } catch (err) {
        console.warn('[modules] 业务模块接口不可用，使用内置数据 ⚠️', err.message)
      }

      // 启动定时轮询（每 2 秒），WebSocket 断线时作为兜底
      apiPollTimer = setInterval(refreshFromAPI, 2000)
      // 业务模块数据每 5 秒刷新
      modulePollTimer = setInterval(refreshModuleData, 5000)
      // 设备/任务图层数据每 8 秒刷新
      await loadLayerData()
      layerPollTimer = setInterval(loadLayerData, 8000)

      // WebSocket 实时连接（优先于 HTTP 轮询）
      connectWS()
    }
  }

  // 加载设备在线状态与护理任务，聚合到房间维度，供 3D 设备/任务图层着色
  async function loadLayerData() {
    try {
      const [devices, tasks] = await Promise.all([api.getDevices(), api.getTasks()])
      const devMap = {}
      const devDetail = {}
      for (const d of devices) {
        const sid = d.space_id
        if (!sid) continue
        const cur = devMap[sid] || (devMap[sid] = { online: 0, offline: 0, total: 0 })
        cur.total += 1
        if (d.online_status === 'online') cur.online += 1
        else if (d.online_status === 'offline') cur.offline += 1
        ;(devDetail[sid] || (devDetail[sid] = [])).push({
          name: d.name || d.device_type,
          device_type: d.device_type,
          online: d.online_status,
          last_seen: d.last_seen || '',
        })
      }
      const taskMap = {}
      const taskDetail = {}
      const now = Date.now()
      for (const t of tasks) {
        const sid = t.space_id
        if (!sid) continue
        const cur = taskMap[sid] || (taskMap[sid] = { overdue: 0, processing: 0, done: 0, pending: 0 })
        const done = ['completed', 'done', 'closed'].includes(t.status)
        const dueTs = t.due_at ? new Date(String(t.due_at).replace(' ', 'T')).getTime() : 0
        const overdue = !done && dueTs > 0 && dueTs < now
        if (done) cur.done += 1
        else if (overdue) cur.overdue += 1
        else if (['processing', 'dispatched', 'reviewing'].includes(t.status)) cur.processing += 1
        else cur.pending += 1
        // 明细（供 3D 悬浮窗展示）
        ;(taskDetail[sid] || (taskDetail[sid] = [])).push({
          task_id: t.task_id,
          task_type: t.task_type || '',
          description: t.description || t.task_type || '',
          assignee_name: t.assignee_name || '',
          due_at: t.due_at || '',
          status: t.status,
          overdue,
        })
      }
      state.deviceByRoom = devMap
      state.deviceDetailByRoom = devDetail
      state.taskByRoom = taskMap
      state.tasksByRoom = taskDetail
      reloadHeat()
    } catch (err) {
      // 后端图层接口不可用时保留空数据，图层显示为无数据态
    }
  }

  // 加载风险热力图（按时段/类型筛选）
  async function reloadHeat() {
    try {
      const params = { period: state.heatPeriod }
      if (state.heatType) params.type = state.heatType
      const data = await api.getRiskHeatmap(params)
      state.heat = Array.isArray(data) ? data : []
    } catch (err) {
      state.heat = []
    }
  }

  function connectWS() {
    if (wsSocket) { try { wsSocket.close() } catch (_) { /* ignore */ } }
    const token = getToken()
    if (!token) return
    const wsBase = API_BASE.replace(/^http/, 'ws')
    const wsUrl = `${wsBase}/ws?token=${encodeURIComponent(token)}`
    try {
      wsSocket = new WebSocket(wsUrl)
    } catch (_) {
      scheduleWSReconnect()
      return
    }
    wsSocket.onopen = () => {
      state.apiStatus = 'connected'
      state.lastRefresh = new Date().toLocaleTimeString('zh-CN', { hour12: false })
      console.log('[ws] 实时推送已连接')
    }
    wsSocket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data)
        if (msg.type !== 'live') return
        if (msg.kpi) {
          Object.assign(kpi, msg.kpi)
          state.alerts = msg.alerts || state.alerts
          if (msg.time) state.lastRefresh = msg.time
        }
        state.apiStatus = 'connected'
      } catch (_) { /* ignore malformed */ }
    }
    wsSocket.onclose = () => {
      if (state.apiStatus === 'connected') state.apiStatus = 'disconnected'
      wsSocket = null
      if (!wsStopped) scheduleWSReconnect()
    }
    wsSocket.onerror = () => {
      wsSocket?.close()
    }
  }

  function scheduleWSReconnect() {
    if (wsStopped || !getToken() || wsReconnectTimer) return
    wsReconnectTimer = setInterval(() => {
      if (wsSocket && wsSocket.readyState === WebSocket.OPEN) {
        clearInterval(wsReconnectTimer)
        wsReconnectTimer = null
        return
      }
      connectWS()
    }, 5000)
  }

  const selectedBuilding = computed(() => buildings.find((b) => b.id === state.buildingId) || null)
  const selectedRoom = computed(() => (state.roomId ? roomMap.get(state.roomId) || null : null))
  const floorRooms = computed(() => {
    if (!state.buildingId) return []
    return rooms
      .filter((r) => r.buildingId === state.buildingId && r.floor === state.floor)
      .sort((a, b) => a.number.localeCompare(b.number))
  })
  const openAlerts = computed(() => state.alerts.filter((a) => a.status !== '已闭环'))
  const buildingAlerts = computed(() =>
    state.buildingId ? state.alerts.filter((a) => a.roomId.startsWith(`${state.buildingId}-`)) : [],
  )
  const alertRoomIds = computed(() => new Set(openAlerts.value.map((a) => a.roomId)))
  // 设备/任务图层的房间维度聚合（供 3D 着色）
  const deviceStatusByRoom = computed(() => new Map(Object.entries(state.deviceByRoom)))
  const taskStatusByRoom = computed(() => new Map(Object.entries(state.taskByRoom)))
  const heatByRoom = computed(() => {
    const m = new Map()
    for (const h of state.heat) m.set(h.space_id, h.event_count)
    return m
  })

  function notify(message) {
    state.toast = message
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (state.toast = ''), 2600)
  }

  // 预留：打开指定楼栋的房顶信息弹窗（数据接入后，这里直接把真实数据塞进 roofInfos）
  function openRoofInfo(id) {
    state.roofInfoId = id
  }

  function closeRoofInfo() {
    state.roofInfoId = ''
  }

  function selectBuilding(id) {
    if (state.buildingId === id) {
      if (state.floor || state.roomId) {
        state.floor = 0
        state.roomId = ''
        return
      }
      state.buildingId = ''
      state.floor = 0
      state.roomId = ''
      return
    }
    state.buildingId = id
    state.floor = 0
    state.roomId = ''
  }

  // 从空间树 / 三维楼层板直接进入某层，避免重复点击楼栋时被取消选中
  function selectFloorOf(buildingId, floor) {
    const same = state.buildingId === buildingId && state.floor === floor
    state.buildingId = buildingId
    state.floor = same ? 0 : floor
    state.roomId = ''
  }

  function selectFloor(floor) {
    state.floor = state.floor === floor ? 0 : floor
    state.roomId = ''
  }

  function selectRoom(id) {
    const room = roomMap.get(id)
    if (!room) return
    state.buildingId = room.buildingId
    state.floor = room.floor
    state.roomId = room.id
  }

  function clear() {
    state.buildingId = ''
    state.floor = 0
    state.roomId = ''
  }

  function openRoomView(id) {
    state.roomViewId = id
  }

  function closeRoomView() {
    state.roomViewId = ''
  }

  function setLayer(layer) {
    state.layer = layer
    // 进入热力图层时按需加载/刷新热力数据
    if (layer === 'heat') reloadHeat()
  }

  function setModule(module) {
    state.module = module
  }

  function roomAlerts(roomId) {
    return state.alerts.filter((a) => a.roomId === roomId)
  }

  // 告警流转：待处置 → 已派单 → 处理中 → 待复核 → 已闭环（优先写后端 API，再同步本地状态）
  const flow = { 待处置: '已派单', 已派单: '处理中', 处理中: '待复核', 待复核: '已闭环' }
  async function advanceAlert(id) {
    const alert = state.alerts.find((a) => a.id === id)
    if (!alert) return
    const next = flow[alert.status]
    if (!next) return

    // 尝试写后端 API
    try {
      await api.updateAlertStatus(id, next, alert.handler)
    } catch (err) {
      console.warn('[api] 更新告警状态失败，仅更新本地状态', err.message)
    }

    alert.status = next
    if (next === '已派单') alert.handler = '值班护工 · 李敏'
    if (next === '已闭环') alert.handler = alert.handler || '值班护工 · 李敏'
    notify(`${alert.id} 已更新为「${next}」`)
  }

  // 删除告警（内存 + 事件库），用于清理测试/无效告警
  async function deleteAlert(id) {
    const idx = state.alerts.findIndex((a) => a.id === id)
    try {
      await api.deleteAlert(id)
    } catch (err) {
      console.warn('[api] 删除告警失败', err.message)
      notify('删除失败，后端可能未连接')
      return false
    }
    if (idx >= 0) state.alerts.splice(idx, 1)
    notify(`告警 ${id} 已删除`)
    return true
  }

  // 创建新告警（用于模拟数据测试）
  async function createAlert(alertData) {
    try {
      const newAlert = await api.createAlert(alertData)
      // 直接插入到本地状态顶部，无需等待下一轮轮询
      state.alerts.unshift(newAlert)
      notify(`新告警：${newAlert.roomId} · ${newAlert.type}（${newAlert.level}）`)
      return newAlert
    } catch (err) {
      console.warn('[api] 创建告警失败', err.message)
      notify('创建告警失败，后端可能未连接')
      return null
    }
  }

  // 一键呼叫（优先写后端 API，再同步本地状态）
  async function sendCall(roomId) {
    const room = roomMap.get(roomId)
    if (!room) return

    // 尝试写后端 API
    try {
      const record = await api.sendCall(roomId)
      const log = state.calls[roomId] || (state.calls[roomId] = [])
      log.unshift({
        time: record.time || state.clock,
        type: record.type || '手动呼叫',
        status: record.status || '已响应',
      })
    } catch (err) {
      console.warn('[api] 发送呼叫失败，仅记录到本地', err.message)
      const log = state.calls[roomId] || (state.calls[roomId] = [])
      log.unshift({ time: state.clock, type: '手动呼叫', status: '已响应' })
    }

    notify(`${room.number} 呼叫已发送，护工将在 3 分钟内到达`)
  }

  // 从后端 API 刷新实时数据（KPI、告警、房间遥测、房顶信息）
  // 不重建空间树，避免丢失用户当前的楼层/房间选中状态
  async function refreshFromAPI() {
    try {
      const [kpiData, alertsData, roomsData, roofData] = await Promise.all([
        api.getKpi(),
        api.getAlerts(),
        api.getRooms(),
        api.getRoofInfos(),
      ])

      // 更新 KPI
      Object.assign(kpi, kpiData)

      // 更新告警
      state.alerts.length = 0
      state.alerts.push(...alertsData)

      // 更新房间遥测（只更新 telemetry，不改动房间结构/选中状态）
      const roomMapById = new Map(rooms.map((r) => [r.id, r]))
      for (const r of roomsData) {
        const local = roomMapById.get(r.id)
        if (local && r.telemetry) {
          Object.assign(local.telemetry, r.telemetry)
        }
      }

      // 更新房顶信息
      Object.assign(roofInfos, roofData)

      // 同步楼栋汇总，保证右侧社区概览与 KPI 一致
      buildingSummary.length = 0
      for (const b of buildings) {
        const list = b.rooms || []
        const residentsIn = list.reduce((s, r) => s + r.residents.length, 0)
        const capacity = list.reduce((s, r) => s + (r.kind === 'resident' ? r.beds : 0), 0)
        buildingSummary.push({
          id: b.id,
          name: b.name,
          type: b.type,
          careCategory: b.careCategory || b.care_category,
          careCategoryLabel: b.careCategoryLabel || b.care_category_label,
          floors: b.floors,
          rooms: list.length,
          residents: residentsIn,
          capacity,
          occupancy: capacity ? Math.round((residentsIn / capacity) * 100) : 0,
          alerts: alertsData.filter((a) => a.status !== '已闭环' && a.roomId.startsWith(`${b.id}-`)).length,
        })
      }

      state.apiStatus = 'connected'
      state.lastRefresh = new Date().toLocaleTimeString('zh-CN', { hour12: false })

      // 检测 KPI 变化
      const newKpiHash = JSON.stringify(kpiData)
      const kpiChanged = newKpiHash !== lastKpiHash
      lastKpiHash = newKpiHash

      // 检测告警变化
      const newAlertsHash = JSON.stringify(alertsData)
      const alertsChanged = newAlertsHash !== lastAlertsHash
      lastAlertsHash = newAlertsHash

      // 数据有变化时给出 toast 提示，让用户能明显感知到实时更新
      if (kpiChanged || alertsChanged) {
        const changed = []
        if (kpiChanged) changed.push('KPI')
        if (alertsChanged) changed.push('告警')
        notify(`后端数据已更新（${changed.join(' + ')}）`)
      }

      console.log('[api] 定时刷新数据完成 ✅', state.lastRefresh)
    } catch (err) {
      state.apiStatus = 'disconnected'
      console.warn('[api] 定时刷新失败，保留本地数据 ⚠️', err.message)
    }
  }

  function roomCalls(roomId) {
    return state.calls[roomId] || []
  }

  return {
    state,
    campus,
    kpi,
    buildings,
    selectedBuilding,
    selectedRoom,
    floorRooms,
    openAlerts,
    buildingAlerts,
    alertRoomIds,
    deviceStatusByRoom,
    taskStatusByRoom,
    heatByRoom,
    reloadHeat,
    notify,
    selectBuilding,
    selectFloor,
    selectFloorOf,
    selectRoom,
    clear,
    setLayer,
    setModule,
    roomAlerts,
    advanceAlert,
    deleteAlert,
    sendCall,
    createAlert,
    openRoofInfo,
    closeRoofInfo,
    roomCalls,
    openRoomView,
    closeRoomView,
    refreshFromAPI,
  }
}
