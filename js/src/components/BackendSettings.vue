<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { api } from '../data/api'

const emit = defineEmits(['close', 'saved'])

const loading = ref(true)
const saving = ref(false)
const testing = ref(false)
const loadError = ref('')
const notice = ref('')
const noticeType = ref('ok')
const logs = ref([])
const ingestClients = ref([])
const ingestInfo = ref({ host: '0.0.0.0', port: 8888, listening: false })

const ACTION_OPTIONS = [
  { id: 'building', label: '楼栋 / 楼层' },
  { id: 'room', label: '房间（含房间视图）' },
  { id: 'alert', label: '告警（流转 / 删除）' },
  { id: 'call', label: '一键呼叫' },
  { id: 'other', label: '图层 / 模块 / 屋顶等' },
]

const form = reactive({
  enabled: false,
  mode: 'connect',
  protocol: 'tcp',
  host: '',
  port: 9000,
  timeout: 2,
  targetPeer: '',
  actions: ACTION_OPTIONS.map((o) => o.id),
  forwardAlarms: true,
})

let logTimer = null

function applyConfig(cfg = {}) {
  form.enabled = Boolean(cfg.enabled)
  form.mode = cfg.mode === 'ingest' ? 'ingest' : 'connect'
  form.protocol = cfg.protocol === 'udp' ? 'udp' : 'tcp'
  form.host = cfg.host || ''
  form.port = Number(cfg.port) || 9000
  form.timeout = Number(cfg.timeout) || 2
  form.targetPeer = cfg.targetPeer || ''
  form.actions = Array.isArray(cfg.actions)
    ? cfg.actions.filter((a) => ACTION_OPTIONS.some((o) => o.id === a))
    : ACTION_OPTIONS.map((o) => o.id)
  form.forwardAlarms = cfg.forwardAlarms !== false
}

function applyState(data = {}) {
  if (data.config) applyConfig(data.config)
  if (data.ingest) {
    ingestInfo.value = {
      host: data.ingest.host || '0.0.0.0',
      port: data.ingest.port || 8888,
      listening: Boolean(data.ingest.listening),
    }
    ingestClients.value = Array.isArray(data.ingest.clients) ? data.ingest.clients : []
  }
  if (Array.isArray(data.logs)) logs.value = data.logs
}

function setNotice(text, type = 'ok') {
  notice.value = text
  noticeType.value = type
}

function validate() {
  // 关闭转发时允许不填目标地址先保存；启用时必须填写
  if (form.enabled && form.mode === 'connect') {
    if (!String(form.host || '').trim()) return '请填写目标设备 IP 或主机名'
    const port = Number(form.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return '端口需为 1~65535 的整数'
  }
  return ''
}

async function refreshLogs() {
  try {
    const data = await api.getOutboundLogs()
    logs.value = Array.isArray(data.logs) ? data.logs : []
  } catch (_) { /* 静默失败，等待下一轮 */ }
}

async function refreshIngest() {
  try {
    const data = await api.getOutboundConfig()
    if (data.ingest) {
      ingestInfo.value = {
        host: data.ingest.host || '0.0.0.0',
        port: data.ingest.port || 8888,
        listening: Boolean(data.ingest.listening),
      }
      ingestClients.value = Array.isArray(data.ingest.clients) ? data.ingest.clients : []
    }
  } catch (_) { /* ignore */ }
}

async function handleSave() {
  if (saving.value || testing.value) return
  const err = validate()
  if (err) {
    setNotice(err, 'err')
    return
  }
  saving.value = true
  notice.value = ''
  try {
    const data = await api.saveOutboundConfig({
      enabled: form.enabled,
      mode: form.mode,
      protocol: form.protocol,
      host: form.host,
      port: Number(form.port),
      timeout: Number(form.timeout),
      targetPeer: form.targetPeer,
      actions: [...form.actions],
      forwardAlarms: form.forwardAlarms,
    })
    applyState(data)
    emit('saved', data.config)
    setNotice(
      form.enabled
        ? `设置已保存，点击转发已开启${form.mode === 'ingest' ? '（发送给已接入设备）' : `（${form.protocol.toUpperCase()} ${form.host}:${form.port}）`}`
        : '设置已保存，点击转发当前未启用',
      'ok',
    )
  } catch (e) {
    setNotice(e.message || '保存失败，请检查后端是否已连接', 'err')
  } finally {
    saving.value = false
  }
}

async function handleTest() {
  if (saving.value || testing.value) return
  const err = form.mode === 'connect'
    ? (!String(form.host || '').trim()
      ? '请填写目标设备 IP 或主机名'
      : (!Number.isInteger(Number(form.port)) || Number(form.port) < 1 || Number(form.port) > 65535
        ? '端口需为 1~65535 的整数'
        : ''))
    : ''
  if (err) {
    setNotice(err, 'err')
    return
  }
  testing.value = true
  notice.value = ''
  try {
    const data = await api.testOutbound({
      mode: form.mode,
      protocol: form.protocol,
      host: form.host,
      port: Number(form.port),
      timeout: Number(form.timeout),
      targetPeer: form.targetPeer,
    })
    if (data.sent || data.ok) {
      setNotice(`测试消息已发送到 ${data.target}（${data.latencyMs}ms），请查看接收设备是否收到`, 'ok')
    } else {
      setNotice(`测试发送失败：${data.error || '未知错误'}`, 'err')
    }
  } catch (e) {
    setNotice(`测试发送失败：${e.message || '后端未连接'}`, 'err')
  } finally {
    testing.value = false
    refreshLogs()
  }
}

onMounted(async () => {
  try {
    const data = await api.getOutboundConfig()
    applyState(data)
  } catch (e) {
    loadError.value = `读取发送设置失败：${e.message || '后端未连接'}`
  } finally {
    loading.value = false
  }
  logTimer = setInterval(() => {
    refreshLogs()
    refreshIngest()
  }, 3000)
})

onBeforeUnmount(() => {
  if (logTimer) clearInterval(logTimer)
})
</script>

<template>
  <div class="bs-mask" @click.self="emit('close')">
    <section class="bs-modal" role="dialog" aria-modal="true" aria-label="后端发送设置">
      <header class="bs-head">
        <div class="bs-title">
          <span class="bs-title-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.98 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.98a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.98 4.6h.08A1.7 1.7 0 0 0 10.1 3.04V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z" />
            </svg>
          </span>
          <div>
            <h3>后端发送设置</h3>
            <p>后端通过 TCP {{ ingestInfo.port }} 接收设备数据；这里配置它把你在数字孪生里点击的数据，以及收到的烟雾 / 火焰等告警，一并发送给另一台设备。</p>
          </div>
        </div>
        <button class="bs-close" type="button" aria-label="关闭" @click="emit('close')">✕</button>
      </header>

      <div v-if="loading" class="bs-loading">正在读取发送设置…</div>

      <div v-else class="bs-body">
        <div v-if="loadError" class="bs-notice err">{{ loadError }}</div>

        <label class="bs-switch-row">
          <div>
            <strong>启用点击数据转发</strong>
            <small>开启后，点击楼栋 / 楼层 / 房间 / 告警 / 呼叫等，会经后端发送到目标设备</small>
          </div>
          <input v-model="form.enabled" class="bs-switch" type="checkbox" />
        </label>

        <div class="bs-field">
          <span class="bs-label">发送方式</span>
          <div class="bs-mode-grid">
            <label class="bs-mode" :class="{ active: form.mode === 'connect' }">
              <input v-model="form.mode" type="radio" value="connect" />
              <div>
                <strong>主动连接目标设备</strong>
                <small>后端作为客户端连接目标 IP:端口（支持 TCP / UDP）</small>
              </div>
            </label>
            <label class="bs-mode" :class="{ active: form.mode === 'ingest' }">
              <input v-model="form.mode" type="radio" value="ingest" />
              <div>
                <strong>发给已接入后端的设备</strong>
                <small>接收设备先作为 TCP 客户端连到本机 {{ ingestInfo.port }} 端口</small>
              </div>
            </label>
          </div>
        </div>

        <div v-if="form.mode === 'connect'" class="bs-grid">
          <label class="bs-field">
            <span class="bs-label">协议</span>
            <select v-model="form.protocol" class="bs-input">
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
            </select>
          </label>
          <label class="bs-field bs-field-host">
            <span class="bs-label">目标设备 IP / 主机名</span>
            <input v-model.trim="form.host" class="bs-input" type="text" placeholder="例如 192.168.1.100" autocomplete="off" />
          </label>
          <label class="bs-field">
            <span class="bs-label">端口</span>
            <input v-model.number="form.port" class="bs-input" type="number" min="1" max="65535" />
          </label>
          <label class="bs-field">
            <span class="bs-label">超时（秒）</span>
            <input v-model.number="form.timeout" class="bs-input" type="number" min="0.2" max="10" step="0.2" />
          </label>
        </div>

        <div v-else class="bs-field">
          <span class="bs-label">目标设备</span>
          <select v-model="form.targetPeer" class="bs-input">
            <option value="">全部在线设备（{{ ingestClients.length }} 台）</option>
            <option v-for="c in ingestClients" :key="c.peer" :value="c.peer">
              {{ c.name || '未命名设备' }} · {{ c.peer }}
            </option>
          </select>
          <p class="bs-hint">
            当前有 {{ ingestClients.length }} 台设备接入 8888 端口。若列表为空，请先让接收设备作为 TCP 客户端连接本机 {{ ingestInfo.port }} 端口。
          </p>
        </div>

        <div class="bs-field">
          <span class="bs-label">转发哪些点击</span>
          <div class="bs-actions">
            <label v-for="opt in ACTION_OPTIONS" :key="opt.id" class="bs-check">
              <input v-model="form.actions" type="checkbox" :value="opt.id" />
              <span>{{ opt.label }}</span>
            </label>
          </div>
        </div>

        <label class="bs-alarm-row">
          <div>
            <strong>接收到的告警一并转发</strong>
            <small>后端从 {{ ingestInfo.port }} 端口收到的烟雾 / 火焰 / 跌倒 / 呼叫等告警实时转发，消息 type=alarm，含告警内容、房间快照与传感器原始位（hy / yw / jbd 等）</small>
          </div>
          <input v-model="form.forwardAlarms" class="bs-switch" type="checkbox" />
        </label>

        <div class="bs-preview">
          <span>发送格式</span>
          <code>一行 JSON（UTF-8 + 换行）· 点击：{"type":"click","action":"room","roomId":"A-201","room":{...}}</code>
          <code>告警：{"type":"alarm","alarmType":"烟雾告警","level":"紧急","roomId":"A-304","alert":{...},"sensor":{...}}</code>
        </div>

        <div v-if="notice" class="bs-notice" :class="noticeType">{{ notice }}</div>

        <div class="bs-btn-row">
          <button class="bs-btn ghost" type="button" :disabled="testing || saving" @click="handleTest">
            {{ testing ? '发送中…' : '测试发送' }}
          </button>
          <button class="bs-btn primary" type="button" :disabled="saving || testing" @click="handleSave">
            {{ saving ? '保存中…' : '保存设置' }}
          </button>
        </div>

        <div class="bs-logs">
          <div class="bs-logs-head">
            <span>最近发送记录</span>
            <button class="bs-link" type="button" @click="refreshLogs">刷新</button>
          </div>
          <div v-if="!logs.length" class="bs-empty">
            暂无发送记录。保存并开启后，在场景中点击楼栋 / 房间 / 告警等即可在这里看到发送结果。
          </div>
          <ul v-else class="bs-log-list">
            <li v-for="(log, i) in logs" :key="`${log.ts}-${i}`" class="bs-log" :class="log.ok ? 'ok' : 'fail'">
              <span class="bs-log-time">{{ log.time }}</span>
              <span class="bs-log-label">{{ log.label }}</span>
              <span class="bs-log-target">{{ log.target }}</span>
              <span class="bs-log-state">{{ log.ok ? `${log.latencyMs}ms` : (log.error || '失败') }}</span>
            </li>
          </ul>
        </div>
      </div>
    </section>
  </div>
</template>
