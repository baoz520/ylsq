<script setup>
import { computed } from 'vue'
import { moduleData } from '../data/modules'
import { roomMap } from '../data/community'
import { useTwin } from '../composables/useTwin'
import BarTrend from './charts/BarTrend.vue'

const { setModule, selectRoom, notify, advanceAlert, deleteAlert } = useTwin()

const safety = computed(() => moduleData.safety)
const syncLabel = computed(() =>
  (moduleData.source === 'api' ? '📡 后端实时' : moduleData.source === 'stale' ? '⚠ 连接中断' : '💻 本地模拟')
  + (safety.value.dataSource === 'simulated' ? ' · 🧪 模拟' : ''),
)

const stats = computed(() => {
  const s = safety.value.summary
  return [
    { label: '待处置告警', value: s.open, unit: '条', foot: '需要护理人员响应' },
    { label: '紧急告警', value: s.urgent, unit: '条', foot: '跌倒 / 紧急呼叫' },
    { label: '今日已闭环', value: s.closedToday, unit: '条', foot: '平均响应 2 分钟' },
    { label: '平均响应', value: s.avgResponse, unit: 'min', foot: '从触发到到场' },
    { label: '设备在线率', value: s.onlineRate, unit: '%', foot: `在线设备 ${s.devices} 台` },
  ]
})

const labels = computed(() => (safety.value.trend || []).map((t, i) => (i % 4 === 0 ? t.hour : '')))
const heatSeries = computed(() => [
  { name: '告警数量', color: '#f472b6', values: (safety.value.trend || []).map((t) => t.count) },
])

const stream = computed(() => (safety.value.stream || []).slice(0, 8))
const devices = computed(() => (safety.value.devices || []).slice(0, 6))

const levelClass = (level) => (level === '紧急' ? 'high' : 'medium')
const nextLabel = (status) =>
  status === '待处置' ? '派单' : status === '已派单' ? '处理' : status === '处理中' ? '提交复核' : status === '待复核' ? '闭环' : '已完成'

function locate(roomId) {
  const room = roomMap.get(roomId)
  if (!room) {
    notify('未找到对应房间')
    return
  }
  selectRoom(roomId)
  setModule('overview')
  notify(`已定位到 ${room.number} · ${room.type}`)
}

async function handleAdvance(alert) {
  await advanceAlert(alert.id)
}

async function handleDelete(alert) {
  await deleteAlert(alert.id)
}
</script>

<template>
  <section class="mod-shell">
    <header class="mod-head mg-card">
      <div>
        <div class="mod-eyebrow"><i></i>SAFETY GUARD · 安全守护</div>
        <h2>安全守护</h2>
        <p>实时告警流 · 处置闭环 · 重点关怀 · 设备在线</p>
      </div>
      <div class="mod-head-actions">
        <span class="mod-live" :class="{ off: moduleData.source !== 'api' }"><i></i>{{ syncLabel }}</span>
        <span class="mod-sync">更新 {{ safety.updatedAt }}</span>
        <button type="button" class="mod-close" @click="setModule('overview')">返回 3D</button>
      </div>
    </header>

    <div class="mod-stats">
      <article v-for="s in stats" :key="s.label" class="mod-stat">
        <span>{{ s.label }}</span>
        <strong>{{ s.value }}<em>{{ s.unit }}</em></strong>
        <small>{{ s.foot }}</small>
      </article>
    </div>

    <div class="mod-grid">
      <article class="mod-card span-7">
        <div class="mod-card-head">
          <h3>24 小时告警分布</h3>
          <span class="mod-hint">按小时统计</span>
        </div>
        <BarTrend :labels="labels" :series="heatSeries" :height="158" unit="条 / 小时" />
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>设备在线状态</h3>
          <span class="mod-hint">在线率 {{ safety.summary.onlineRate }}%</span>
        </div>
        <div class="mod-bars">
          <div v-for="d in devices" :key="d.name" class="mod-bar-row">
            <span>{{ d.name }}</span>
            <div class="mod-bar"><i :style="{ width: `${Math.round((d.online / Math.max(1, d.total)) * 100)}%` }"></i></div>
            <b>{{ d.online }}/{{ d.total }}</b>
          </div>
        </div>
      </article>

      <article class="mod-card span-7">
        <div class="mod-card-head">
          <h3>实时告警流</h3>
          <span class="mod-hint">可在此直接流转处置</span>
        </div>
        <div class="mod-list">
          <div v-for="a in stream" :key="a.id" class="mod-row">
            <span class="mod-badge" :class="levelClass(a.level)">{{ a.level }}</span>
            <div class="mod-row-main">
              <strong>{{ a.type }} · {{ a.roomId }}</strong>
              <span>{{ a.time }} · {{ a.source }} · {{ a.handler || '待分派' }}</span>
            </div>
            <span class="mod-status" :class="{ done: a.status === '已闭环' }">{{ a.status }}</span>
            <button
              v-if="a.status !== '已闭环'"
              type="button"
              class="mod-btn solid"
              @click="handleAdvance(a)"
            >{{ nextLabel(a.status) }}</button>
            <button type="button" class="mod-btn" @click="locate(a.roomId)">定位</button>
            <button type="button" class="mod-btn danger" @click="handleDelete(a)">删除</button>
          </div>
        </div>
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>重点关怀名单</h3>
          <span class="mod-hint">按护理等级排序</span>
        </div>
        <div class="mod-list">
          <div v-for="f in safety.focus" :key="f.id" class="mod-row">
            <div class="mod-avatar">{{ f.name.slice(0, 1) }}</div>
            <div class="mod-row-main">
              <strong>{{ f.name }} · {{ f.age }} 岁</strong>
              <span>{{ f.roomNumber }} · {{ f.care }} · {{ f.note }}</span>
            </div>
            <span class="mod-badge info">{{ f.lastSeen }}</span>
            <button type="button" class="mod-btn" @click="locate(f.roomId)">定位</button>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
