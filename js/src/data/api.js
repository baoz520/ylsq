// API 层：封装 fetch 调用，供前端从后端获取数据
// 后端默认运行在 http://127.0.0.1:5000

// Vite 环境下可用 import.meta.env，Node 直接运行时回退默认值
const envBase = typeof import.meta.env !== 'undefined' && import.meta.env.VITE_API_BASE
const API_BASE = envBase || 'http://127.0.0.1:5000'
const TOKEN_KEY = 'xfyy-twin-token'

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch (_) { return '' }
}

export function setToken(token) {
  try { localStorage.setItem(TOKEN_KEY, token) } catch (_) { /* 隐私模式忽略 */ }
}

export function clearToken() {
  try { localStorage.removeItem(TOKEN_KEY) } catch (_) { /* 隐私模式忽略 */ }
}

function authHeaders() {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function errorMessage(res, fallback) {
  try {
    const data = await res.clone().json()
    return data.message || data.error || fallback
  } catch (_) {
    return fallback
  }
}

async function fetchJson(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...authHeaders(),
    ...(options.headers || {}),
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })
  if (res.status === 401) {
    clearToken()
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('twin-auth-expired'))
  }
  if (!res.ok) {
    const err = new Error(await errorMessage(res, `API ${path} 失败：${res.status}`))
    err.status = res.status
    throw err
  }
  return res.json()
}

// 数字孪生系统登录：账号由后端按 system=twin 校验
export async function login(username, password) {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, system: 'twin' }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.message || data.error || '登录失败')
    err.status = res.status
    err.retryAfter = data.retryAfter
    throw err
  }
  setToken(data.token)
  return data.user
}

export async function fetchMe() {
  const data = await fetchJson('/api/auth/me')
  return data.user
}

export async function logout() {
  try { await fetchJson('/api/auth/logout', { method: 'POST' }) } catch (_) { /* 令牌过期也继续退出 */ }
  clearToken()
}

export { API_BASE }

export const api = {
  getCampus: () => fetchJson('/api/campus'),
  getBuildings: () => fetchJson('/api/buildings'),
  getBuilding: (id) => fetchJson(`/api/buildings/${id}`),
  getBuildingSummary: () => fetchJson('/api/buildings/summary'),
  getRooms: (params) => {
    const qs = new URLSearchParams(params).toString()
    return fetchJson(`/api/rooms?${qs}`)
  },
  getRoom: (id) => fetchJson(`/api/rooms/${id}`),
  getKpi: () => fetchJson('/api/kpi'),
  getAlerts: () => fetchJson('/api/alerts'),
  updateAlertStatus: (id, status, handler = '') =>
    fetchJson(`/api/alerts/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, handler }),
    }),
  deleteAlert: (id) =>
    fetchJson(`/api/alerts/${id}`, { method: 'DELETE' }),
  sendCall: (roomId) =>
    fetchJson('/api/call', {
      method: 'POST',
      body: JSON.stringify({ roomId }),
    }),
  createAlert: (alertData) =>
    fetchJson('/api/alerts', {
      method: 'POST',
      body: JSON.stringify(alertData),
    }),
  getRoofInfos: () => fetchJson('/api/roofinfos'),
  getRoofInfo: (id) => fetchJson(`/api/roofinfos/${id}`),
  getFloors: () => fetchJson('/api/floors'),
  getHealthModule: () => fetchJson('/api/modules/health'),
  getSafetyModule: () => fetchJson('/api/modules/safety'),
  getServicesModule: () => fetchJson('/api/modules/services'),
  getAnalysisModule: () => fetchJson('/api/modules/analysis'),
  updateRoomTelemetry: (id, telemetry) =>
    fetchJson(`/api/rooms/${id}/telemetry`, {
      method: 'POST',
      body: JSON.stringify(telemetry),
    }),
  // 风险指挥中心：空间/设备/事件/任务/热力图
  getSpaces: (params = {}) => {
    const qs = new URLSearchParams(params).toString()
    return fetchJson(`/api/spaces${qs ? '?' + qs : ''}`)
  },
  getDevices: (params = {}) => {
    const qs = new URLSearchParams(params).toString()
    return fetchJson(`/api/devices${qs ? '?' + qs : ''}`)
  },
  updateDeviceStatus: (id, body) =>
    fetchJson(`/api/devices/${id}/status`, { method: 'POST', body: JSON.stringify(body) }),
  getEvents: (params = {}) => {
    const qs = new URLSearchParams(params).toString()
    return fetchJson(`/api/events${qs ? '?' + qs : ''}`)
  },
  createEvent: (body) =>
    fetchJson('/api/events', { method: 'POST', body: JSON.stringify(body) }),
  updateEvent: (id, body) =>
    fetchJson(`/api/events/${id}`, { method: 'POST', body: JSON.stringify(body) }),
  getEventTimeline: (id) => fetchJson(`/api/events/${id}/timeline`),
  getTasks: (params = {}) => {
    const qs = new URLSearchParams(params).toString()
    return fetchJson(`/api/tasks${qs ? '?' + qs : ''}`)
  },
  createTask: (body) =>
    fetchJson('/api/tasks', { method: 'POST', body: JSON.stringify(body) }),
  updateTask: (id, body) =>
    fetchJson(`/api/tasks/${id}`, { method: 'POST', body: JSON.stringify(body) }),
  getRiskHeatmap: (params = {}) => {
    const qs = new URLSearchParams(params).toString()
    return fetchJson(`/api/risk/heatmap${qs ? '?' + qs : ''}`)
  },
}
