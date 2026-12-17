<script setup>
import { computed } from 'vue'
import { moduleData } from '../data/modules'
import { roomMap } from '../data/community'
import { useTwin } from '../composables/useTwin'
import LineTrend from './charts/LineTrend.vue'

const { setModule, selectRoom, notify } = useTwin()

const health = computed(() => moduleData.health)
const syncLabel = computed(() =>
  (moduleData.source === 'api' ? '📡 后端实时' : moduleData.source === 'stale' ? '⚠ 连接中断' : '💻 本地模拟')
  + (health.value.dataSource === 'simulated' ? ' · 🧪 模拟' : ''),
)

const stats = computed(() => {
  const s = health.value.summary
  return [
    { label: '监测人数', value: s.monitored, unit: '人', foot: '覆盖全部在住老人' },
    { label: '平均心率', value: s.avgHr, unit: 'bpm', foot: `睡眠 ${s.avgSleep} h` },
    { label: '平均血氧', value: s.avgSpo2, unit: '%', foot: `日均步数 ${s.avgSteps}` },
    { label: '异常体征', value: s.abnormal, unit: '人', foot: '需重点关注' },
    { label: '用药依从率', value: s.adherence, unit: '%', foot: '近 7 日平均' },
  ]
})

const labels = computed(() => health.value.trend.map((t) => t.date))
const hrSeries = computed(() => [
  { name: '静息心率 bpm', color: '#a78bfa', values: health.value.trend.map((t) => t.hr) },
])

const risky = computed(() =>
  health.value.vitals.filter((v) => v.abnormal || v.risk === 'high').slice(0, 8),
)

const maxCondition = computed(() => Math.max(1, ...health.value.conditions.map((c) => c.count)))

const riskText = { high: '高风险', medium: '关注', low: '平稳' }
const riskClass = { high: 'high', medium: 'medium', low: 'low' }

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
</script>

<template>
  <section class="mod-shell">
    <header class="mod-head mg-card">
      <div>
        <div class="mod-eyebrow"><i></i>HEALTH MONITOR · 实时体征</div>
        <h2>健康监测</h2>
        <p>体征趋势 · 异常预警 · 慢病分布 · 用药管理</p>
      </div>
      <div class="mod-head-actions">
        <span class="mod-live" :class="{ off: moduleData.source !== 'api' }"><i></i>{{ syncLabel }}</span>
        <span class="mod-sync">更新 {{ health.updatedAt }}</span>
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
          <h3>7 日心率趋势</h3>
          <span class="mod-hint">静息心率 · 血氧 {{ health.summary.avgSpo2 }}%</span>
        </div>
        <LineTrend :labels="labels" :series="hrSeries" :height="164" />
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>慢病分布</h3>
          <span class="mod-hint">按健康档案统计</span>
        </div>
        <div class="mod-bars">
          <div v-for="c in health.conditions" :key="c.name" class="mod-bar-row">
            <span>{{ c.name }}</span>
            <div class="mod-bar"><i :style="{ width: `${Math.round((c.count / maxCondition) * 100)}%` }"></i></div>
            <b>{{ c.count }}</b>
          </div>
        </div>
      </article>

      <article class="mod-card span-7">
        <div class="mod-card-head">
          <h3>异常体征名单</h3>
          <span class="mod-hint">点击定位三维房间</span>
        </div>
        <div class="mod-list">
          <div v-for="v in risky" :key="v.id" class="mod-row">
            <div class="mod-avatar">{{ v.name.slice(0, 1) }}</div>
            <div class="mod-row-main">
              <strong>{{ v.name }} · {{ v.age }} 岁</strong>
              <span>{{ v.buildingName }} {{ v.roomId }} · 心率 {{ v.hr }} · 血氧 {{ v.spo2 }}% · {{ v.sbp }}/{{ v.dbp }} mmHg</span>
            </div>
            <span class="mod-badge" :class="riskClass[v.risk]">{{ riskText[v.risk] }}</span>
            <button type="button" class="mod-btn" @click="locate(v.roomId)">定位</button>
          </div>
          <p v-if="!risky.length" class="mod-empty">当前无异常体征，全部老人状态平稳。</p>
        </div>
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>今日用药计划</h3>
          <span class="mod-hint">按餐次提醒</span>
        </div>
        <div class="mod-meds">
          <div v-for="m in health.meds" :key="m.time" class="mod-med">
            <div class="mod-med-top">
              <strong>{{ m.time }} · {{ m.name }}</strong>
              <span>{{ m.done }}/{{ m.total }}</span>
            </div>
            <div class="mod-bar"><i :style="{ width: `${Math.round((m.done / Math.max(1, m.total)) * 100)}%` }"></i></div>
          </div>
        </div>
        <p class="mod-footnote">数据来源：智能手环、护理床、体征监测垫 · 每 5 分钟同步</p>
      </article>
    </div>
  </section>
</template>
