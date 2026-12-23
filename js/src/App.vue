<script setup>
import { computed, onBeforeUnmount, onMounted, watch, ref } from 'vue'
import SceneView from './components/SceneView.vue'
import SpaceTree from './components/SpaceTree.vue'
import DetailPanel from './components/DetailPanel.vue'
import HealthPanel from './components/HealthPanel.vue'
import SafetyPanel from './components/SafetyPanel.vue'
import ServicePanel from './components/ServicePanel.vue'
import AnalysisPanel from './components/AnalysisPanel.vue'
import RoomSensorView from './components/RoomSensorView.vue'
import BackendSettings from './components/BackendSettings.vue'
import { buildings, campus, kpi, roofInfos, roomMap } from './data/community'
import { api, login as apiLogin, fetchMe, logout as apiLogout, getToken, clearToken } from './data/api'
import { useTwin, startTwin, stopTwin } from './composables/useTwin'

const { state, setModule, openAlerts, notify, closeTcpPopup, openRoofInfo, closeRoofInfo, selectRoom } = useTwin()

// ── 账号密码登录（数字孪生系统）──
const authReady = ref(false)
const authenticated = ref(false)
const loginUsername = ref('twin')
const loginPassword = ref('')
const loginError = ref('')
const loginBusy = ref(false)
const currentUser = ref(null)

// ── 后端发送设置（点击数据转发至另一台设备）──
const showSettings = ref(false)
const outboundEnabled = ref(false)

async function refreshOutboundFlag() {
  try {
    const data = await api.getOutboundConfig()
    outboundEnabled.value = Boolean(data?.config?.enabled)
  } catch (_) { /* 后端未连接时保持关闭状态 */ }
}

function onOutboundSaved(config) {
  outboundEnabled.value = Boolean(config?.enabled)
}

async function handleLogin() {
  if (loginBusy.value) return
  loginError.value = ''
  const username = loginUsername.value.trim()
  if (!username || !loginPassword.value) {
    loginError.value = '请输入账号和密码'
    return
  }
  loginBusy.value = true
  try {
    currentUser.value = await apiLogin(username, loginPassword.value)
    authenticated.value = true
    loginPassword.value = ''
    await startTwin()
    refreshOutboundFlag()
  } catch (err) {
    loginError.value = err.message || '登录失败'
  } finally {
    loginBusy.value = false
  }
}

async function handleLogout() {
  await apiLogout()
  // 整页重载，确保轮询、WebSocket 与本地状态一并复位
  window.location.reload()
}

function onAuthExpired() {
  // 令牌失效后整页回到登录页
  window.location.reload()
}

const modules = [
  { id: 'overview', name: '全域态势', ready: true },
  { id: 'health', name: '健康监测', ready: true },
  { id: 'safety', name: '安全守护', ready: true },
  { id: 'service', name: '生活服务', ready: true },
  { id: 'analysis', name: '运营分析', ready: true },
]

const moduleComponents = {
  health: HealthPanel,
  safety: SafetyPanel,
  service: ServicePanel,
  analysis: AnalysisPanel,
}

// KPI 数字滚动动效
const aResidents = ref(0)
const aOccupancy = ref(0)
const aAlerts = ref(0)
const aStaff = ref(0)
const aTemp = ref(0)
const aSelf = ref(0)
const aSelfOcc = ref(0)
const aDependent = ref(0)
const aDependentOcc = ref(0)
function tween(refv, to, decimals = 0) {
  const from = Number(refv.value) || 0
  const target = Number(to) || 0
  const t0 = performance.now()
  const dur = 700
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / dur)
    const e = 1 - Math.pow(1 - k, 3)
    const v = from + (target - from) * e
    refv.value = decimals ? Number(v.toFixed(decimals)) : Math.round(v)
    if (k < 1) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
watch(() => kpi.residents, (v) => tween(aResidents, v), { immediate: true })
watch(() => kpi.occupancy, (v) => tween(aOccupancy, v), { immediate: true })
watch(() => openAlerts.value.length, (v) => tween(aAlerts, v), { immediate: true })
watch(() => kpi.staffOnDuty, (v) => tween(aStaff, v), { immediate: true })
watch(() => kpi.avgTemp, (v) => tween(aTemp, v, 1), { immediate: true })
watch(() => kpi.careCategory?.self?.residents, (v) => tween(aSelf, v), { immediate: true })
watch(() => kpi.careCategory?.self?.occupancy, (v) => tween(aSelfOcc, v), { immediate: true })
watch(() => kpi.careCategory?.dependent?.residents, (v) => tween(aDependent, v), { immediate: true })
watch(() => kpi.careCategory?.dependent?.occupancy, (v) => tween(aDependentOcc, v), { immediate: true })

const categoryStats = computed(() => ({
  self: kpi.careCategory?.self || { residents: 0, beds: 0, occupancy: 0, alerts: 0 },
  dependent: kpi.careCategory?.dependent || { residents: 0, beds: 0, occupancy: 0, alerts: 0 },
}))

const showModulePanel = computed(() => state.module !== 'overview')

const roofInfo = computed(() => (state.roofInfoId ? roofInfos[state.roofInfoId] || null : null))
const roofBuilding = computed(() => (state.roofInfoId ? buildings.find((b) => b.id === state.roofInfoId) || null : null))

const today = new Date().toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', weekday: 'short' })
let timer = null
// 按告警 ID 记录已见过的告警，避免轮询与 WebSocket 交替替换数组时漏掉新告警
const seenAlertIds = new Set()
let alertsInitialized = false

// ── 紧急告警音：双音交替警笛，弹窗存在期间循环播放，可静音 ──
let audioCtx = null
let alarmTimer = null
let alarmStep = 0
const alarmMuted = ref(false)

function ensureAudioCtx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    audioCtx = new AC()
  }
  if (audioCtx.state === 'suspended') audioCtx.resume()
  return audioCtx
}

function alarmBeep(freq, dur, type = 'square', vol = 0.18, delay = 0, sweepTo = 0) {
  const ctx = ensureAudioCtx()
  if (!ctx) return
  const t = ctx.currentTime + delay
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  if (sweepTo) osc.frequency.exponentialRampToValueAtTime(sweepTo, t + dur)
  gain.gain.setValueAtTime(0.001, t)
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.008)
  gain.gain.setValueAtTime(vol, t + dur - 0.03)
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur)
  osc.connect(gain); gain.connect(ctx.destination)
  osc.start(t); osc.stop(t + dur + 0.02)
}

function stopAlarm() {
  if (alarmTimer) { clearInterval(alarmTimer); alarmTimer = null }
  alarmStep = 0
}

// 救护车式滑音：一个短促上扬扫频后快速回落（呜↑—↓），每轮一短
function alarmWail(low, high, dur, vol = 0.32) {
  const ctx = ensureAudioCtx()
  if (!ctx) return
  const t = ctx.currentTime
  // 主音 sine 圆润 + 副音 sawtooth 增加刺耳度，两者同步扫频：快速上扬 + 快速回落
  for (const [type, v] of [['sine', vol], ['sawtooth', vol * 0.35]]) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(low, t)
    osc.frequency.exponentialRampToValueAtTime(high, t + dur * 0.35)
    osc.frequency.exponentialRampToValueAtTime(low, t + dur)
    gain.gain.setValueAtTime(0.001, t)
    gain.gain.exponentialRampToValueAtTime(v, t + 0.015)
    gain.gain.setValueAtTime(v, t + dur - 0.03)
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur)
    osc.connect(gain); gain.connect(ctx.destination)
    osc.start(t); osc.stop(t + dur + 0.02)
  }
}

function playAlarm() {
  if (alarmMuted.value) return
  stopAlarm()
  // 救护车 wail：650↔1400Hz 来回滑音，每轮 0.55s 短促循环
  const pulse = () => {
    if (alarmMuted.value) return
    alarmWail(650, 1400, 0.55, 0.32)
    alarmStep++
  }
  pulse()
  alarmTimer = setInterval(pulse, 550)
}

function toggleAlarmMute() {
  alarmMuted.value = !alarmMuted.value
  if (alarmMuted.value) stopAlarm()
  else if (state.emergencyAlert) playAlarm()
}

// 监听新紧急告警（按 ID+时间+来源判断，兼容轮询/WS 替换数组和后端重启）
const alertKey = (a) => `${a?.id || ''}|${a?.time || ''}|${a?.source || ''}|${a?.roomId || ''}`

watch(
  () => (state.alerts || []).map(alertKey).join('|'),
  () => {
    const list = state.alerts || []
    if (!list.length) return

    // 首次加载只登记已有告警，不补弹历史告警
    if (!alertsInitialized) {
      list.forEach((a) => seenAlertIds.add(alertKey(a)))
      alertsInitialized = true
      return
    }

    const fresh = list.filter((a) => a && !seenAlertIds.has(alertKey(a)))
    list.forEach((a) => seenAlertIds.add(alertKey(a)))
    const urgent = fresh.filter((a) => a.level === '紧急')
    if (urgent.length) {
      state.emergencyAlert = { ...urgent[urgent.length - 1] }
      playAlarm()
    }
  },
)

onMounted(async () => {
  const tick = () => {
    state.clock = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  }
  tick()
  timer = setInterval(tick, 1000)

  // 有本地令牌时先向后端校验，校验通过才显示业务界面并加载数据
  if (getToken()) {
    try {
      currentUser.value = await fetchMe()
      authenticated.value = true
      await startTwin()
      refreshOutboundFlag()
    } catch (_) {
      clearToken()
      authenticated.value = false
    }
  }
  authReady.value = true
  window.addEventListener('twin-auth-expired', onAuthExpired)
})

onBeforeUnmount(() => {
  clearInterval(timer)
  stopAlarm()
  window.removeEventListener('twin-auth-expired', onAuthExpired)
  stopTwin()
})

function closeEmergency() {
  state.emergencyAlert = null
  stopAlarm()
}

function handleLocate(roomId) {
  if (!roomId) return
  closeEmergency()
  selectRoom(roomId)
}

const alertRoom = computed(() => {
  if (!state.emergencyAlert?.roomId) return null
  return roomMap.get(state.emergencyAlert.roomId) || null
})

const alertResidents = computed(() => {
  if (!alertRoom.value) return ''
  const names = (alertRoom.value.residents || []).map(r => r.name)
  return names.length ? names.join('、') : '暂无住客'
})
</script>

<template>
  <div v-if="!authReady" class="auth-loading">
    <div class="auth-loading-card">
      <span class="auth-spinner"></span>
      正在校验登录状态…
    </div>
  </div>

  <div v-else-if="!authenticated" class="login-screen">
    <form class="login-card mg-card" @submit.prevent="handleLogin">
      <div class="login-brand">
        <div class="login-logo">
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
            <path d="M16 4c4.5 0 8 3.2 8 7.4 0 5.4-8 12.6-8 12.6S8 16.8 8 11.4C8 7.2 11.5 4 16 4z" fill="#8b5cf6" opacity=".18" />
            <path d="M16 5.5c3.6 0 6.4 2.6 6.4 5.9 0 4.3-6.4 10.2-6.4 10.2s-6.4-5.9-6.4-10.2c0-3.3 2.8-5.9 6.4-5.9z" fill="none" stroke="#8b5cf6" stroke-width="1.6" />
            <circle cx="16" cy="11.6" r="2.4" fill="#8b5cf6" />
          </svg>
        </div>
        <div>
          <strong>馨福颐养 · 数字孪生</strong>
          <small>DIGITAL TWIN · 账号登录</small>
        </div>
      </div>

      <label class="login-field">
        <span>账号</span>
        <input v-model="loginUsername" name="username" autocomplete="username" placeholder="请输入账号" required />
      </label>
      <label class="login-field">
        <span>密码</span>
        <input v-model="loginPassword" name="password" type="password" autocomplete="current-password" placeholder="请输入密码" required />
      </label>

      <p v-if="loginError" class="login-error">{{ loginError }}</p>

      <button class="login-submit" type="submit" :disabled="loginBusy">
        {{ loginBusy ? '登录中…' : '进入数字孪生' }}
      </button>
      <p class="login-hint">默认账号 <code>twin</code> · 初始密码 <code>12345</code>，可在启动脚本中修改</p>
    </form>
  </div>

  <div v-else class="app">
    <header class="topbar">
      <div class="brand">
        <div class="logo">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
            <path d="M16 4c4.5 0 8 3.2 8 7.4 0 5.4-8 12.6-8 12.6S8 16.8 8 11.4C8 7.2 11.5 4 16 4z" fill="#8b5cf6" opacity=".16" />
            <path d="M16 5.5c3.6 0 6.4 2.6 6.4 5.9 0 4.3-6.4 10.2-6.4 10.2s-6.4-5.9-6.4-10.2c0-3.3 2.8-5.9 6.4-5.9z" fill="none" stroke="#8b5cf6" stroke-width="1.6" />
            <circle cx="16" cy="11.6" r="2.4" fill="#8b5cf6" />
          </svg>
        </div>
        <div class="brand-text">
          <strong>{{ campus.name }}</strong>
          <span>{{ campus.subtitle }}</span>
        </div>
      </div>

      <nav class="tabs">
        <button
          v-for="m in modules"
          :key="m.id"
          class="tab"
          :class="{ active: state.module === m.id, pending: !m.ready }"
          @click="setModule(m.id)"
        >
          {{ m.name }}
          <i v-if="!m.ready" class="pending-dot" title="已预留"></i>
        </button>
      </nav>

      <div class="top-right">
        <div class="auth-user">
          <span class="auth-user-name">{{ currentUser?.displayName || currentUser?.username || '已登录' }}</span>
          <button class="auth-logout" type="button" @click="handleLogout">退出</button>
        </div>
        <div class="api-status">
          <span class="status-dot" :class="state.apiStatus"></span>
          <span>{{ state.apiStatus === 'connected' ? '后端已连接' : state.apiStatus === 'disconnected' ? '后端未连接' : '连接中…' }}</span>
          <span class="last-refresh" v-if="state.lastRefresh">{{ state.lastRefresh }}</span>
        </div>
        <div class="clock">
          <strong>{{ state.clock }}</strong>
          <span>{{ today }} · {{ state.apiReady ? '后端数据' : '模拟数据' }}</span>
        </div>
        <button class="alert-pill" @click="notify(`当前 ${openAlerts.length} 条待处置告警，右侧面板可定位`)">
          <span class="pulse"></span>
          待处置 {{ openAlerts.length }}
        </button>
        <button
          class="settings-btn"
          :class="{ on: outboundEnabled }"
          type="button"
          title="后端发送设置"
          aria-label="后端发送设置"
          @click="showSettings = true"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3.2" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.98 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.98a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.98 4.6h.08A1.7 1.7 0 0 0 10.1 3.04V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z" />
          </svg>
          <i v-if="outboundEnabled" class="settings-on-dot" aria-hidden="true"></i>
        </button>
      </div>
    </header>

    <section class="kpi-strip">
      <article class="kpi-card mg-card fade-in-down" style="--sk-delay:0ms">
        <div class="kpi-label">在住老人</div>
        <div class="kpi-value">{{ aResidents }}<span>人</span></div>
        <div class="kpi-foot">床位 {{ kpi.beds }} 张 · 平均年龄 {{ kpi.avgAge }}</div>
      </article>
      <article class="kpi-card mg-card fade-in-down" style="--sk-delay:80ms">
        <div class="kpi-label">床位使用率</div>
        <div class="kpi-value">{{ aOccupancy }}<span>%</span></div>
        <div class="kpi-foot">空余 {{ kpi.beds - kpi.residents }} 张床位</div>
      </article>
      <article class="kpi-card category-self mg-card fade-in-down" style="--sk-delay:140ms">
        <div class="kpi-label">可自理老人</div>
        <div class="kpi-value">{{ aSelf }}<span>人</span></div>
        <div class="kpi-foot">自理 / 半自理 · 入住率 {{ aSelfOcc }}% · 告警 {{ categoryStats.self.alerts }}</div>
      </article>
      <article class="kpi-card category-dependent mg-card fade-in-down" style="--sk-delay:180ms">
        <div class="kpi-label">不可自理老人</div>
        <div class="kpi-value">{{ aDependent }}<span>人</span></div>
        <div class="kpi-foot">全护理 / 认知照护 · 入住率 {{ aDependentOcc }}% · 告警 {{ categoryStats.dependent.alerts }}</div>
      </article>
      <article class="kpi-card mg-card warn fade-in-down" style="--sk-delay:160ms">
        <div class="kpi-label">待处置告警</div>
        <div class="kpi-value">{{ aAlerts }}<span>条</span></div>
        <div class="kpi-foot">跌倒/离床/体征异常</div>
      </article>
      <article class="kpi-card mg-card fade-in-down" style="--sk-delay:240ms">
        <div class="kpi-label">护理人员在岗</div>
        <div class="kpi-value">{{ aStaff }}<span>人</span></div>
        <div class="kpi-foot">护士 6 · 护理员 15 · 安保 3</div>
      </article>
      <article class="kpi-card mg-card fade-in-down" style="--sk-delay:320ms">
        <div class="kpi-label">室内平均温度</div>
        <div class="kpi-value">{{ aTemp }}<span>°C</span></div>
        <div class="kpi-foot">全社区 {{ campus.updatedAt }} 采集</div>
      </article>
    </section>

    <main class="workspace">
      <SpaceTree />

      <section class="stage-wrap mg-card" v-show="!showModulePanel">
        <SceneView />
      </section>

      <section v-if="showModulePanel" class="module-panel mg-card">
        <component :is="moduleComponents[state.module]" />
      </section>

      <DetailPanel />
    </main>

    <!-- 房顶信息弹窗（预留接口：数据接入后这里直接填入 roofInfos 真实数据） -->
    <div v-if="state.roofInfoId" class="modal-mask" @click="closeRoofInfo">
      <div class="modal-card mg-card" @click.stop>
        <div class="modal-head">
          <h3>{{ roofBuilding?.name }} · 屋顶信息</h3>
          <button class="link-btn" @click="closeRoofInfo">关闭</button>
        </div>
        <div v-if="roofInfo" class="roof-body">
          <div class="roof-row">
            <span>屋顶材料</span>
            <strong>{{ roofInfo.material || '—' }}</strong>
          </div>
          <div class="roof-row">
            <span>屋顶面积</span>
            <strong>{{ roofInfo.area ? `${roofInfo.area}㎡` : '—' }}</strong>
          </div>
          <div class="roof-row">
            <span>保养状态</span>
            <strong>{{ roofInfo.maintain || '—' }}</strong>
          </div>
          <div class="roof-row">
            <span>最近巡检</span>
            <strong>{{ roofInfo.lastInspect || '—' }}</strong>
          </div>
          <div class="roof-row">
            <span>下次巡检</span>
            <strong>{{ roofInfo.nextInspect || '—' }}</strong>
          </div>
          <p class="muted small">{{ roofInfo.note || '预留接入巡检/报修系统' }}</p>
        </div>
      </div>
    </div>

    <footer class="statusbar">
      <span>
        数据源：
        <span v-if="state.apiStatus === 'connected'" class="status-real">📡 后端实时</span>
        <span v-else class="status-sim">💻 本地模拟</span>
        <span v-if="state.lastRefresh"> · 更新 {{ state.lastRefresh }}</span>
      </span>
      <span>WebGL 渲染 · {{ campus.coordinateSystem }} · 单位：米</span>
    </footer>

    <transition name="toast">
      <div v-if="state.toast" class="toast mg-toast">{{ state.toast }}</div>
    </transition>

    <transition name="tcp-pop">
      <div v-if="state.tcpPopup" class="tcp-popup" :class="state.tcpPopup.kind === 'door' ? ('door-' + state.tcpPopup.doorState) : ''" role="status" aria-live="polite">
        <div class="tcp-popup-head">
          <span class="tcp-popup-title">{{ state.tcpPopup.kind === 'door' ? '🚪 门磁状态' : '📡 后端收到 TCP 消息' }}</span>
          <span class="tcp-popup-time">{{ state.tcpPopup.time }}</span>
          <button class="tcp-popup-close" @click="closeTcpPopup" aria-label="关闭">✕</button>
        </div>
        <div class="tcp-popup-body">{{ state.tcpPopup.text }}</div>
      </div>
    </transition>

    <RoomSensorView />

    <BackendSettings v-if="showSettings" @close="showSettings = false" @saved="onOutboundSaved" />

    <transition name="emergency-pop">
      <div v-if="state.emergencyAlert" class="emergency-backdrop" @click.self="closeEmergency">
        <div class="emergency-popup" role="alertdialog" aria-modal="true" aria-label="紧急告警">
          <!-- 顶部警报灯条 -->
          <div class="emergency-beacon">
            <span class="beacon-dot"></span>
            <span class="beacon-text">EMERGENCY · 紧急告警</span>
            <span class="beacon-dot"></span>
          </div>
          <!-- 主体 -->
          <div class="emergency-main">
            <div class="emergency-siren">
              <span class="siren-ring"></span>
              <span class="siren-ring siren-ring-2"></span>
              <span class="siren-core">🚨</span>
            </div>
            <div class="emergency-body">
              <div class="emergency-badge">一级 · 需立即处置</div>
              <strong class="emergency-title">{{ state.emergencyAlert.type }}</strong>
              <p class="emergency-source">{{ state.emergencyAlert.source }}</p>
              <div class="emergency-meta">
                <span class="meta-item">📍 {{ state.emergencyAlert.roomNumber || state.emergencyAlert.roomId }}</span>
                <span class="meta-item" v-if="alertResidents">👤 {{ alertResidents }}</span>
                <span class="meta-item">🕐 {{ state.emergencyAlert.time }}</span>
              </div>
            </div>
            <button class="emergency-close" @click="closeEmergency" aria-label="关闭">✕</button>
          </div>
          <!-- 底部操作 -->
          <div class="emergency-actions">
            <button class="emergency-btn ghost" @click="toggleAlarmMute">
              {{ alarmMuted ? '🔇 声音已关' : '🔊 警报音开' }}
            </button>
            <button class="emergency-btn primary" @click="handleLocate(state.emergencyAlert.roomId)">📍 立即定位</button>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>