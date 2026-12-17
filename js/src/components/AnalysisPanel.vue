<script setup>
import { computed } from 'vue'
import { moduleData } from '../data/modules'
import { useTwin } from '../composables/useTwin'
import LineTrend from './charts/LineTrend.vue'
import BarTrend from './charts/BarTrend.vue'

const { setModule, selectBuilding, notify } = useTwin()

const analysis = computed(() => moduleData.analysis)
const syncLabel = computed(() =>
  (moduleData.source === 'api' ? '📡 后端实时' : moduleData.source === 'stale' ? '⚠ 连接中断' : '💻 本地模拟')
  + (analysis.value.dataSource === 'simulated' ? ' · 🧪 模拟' : ''),
)

const money = (v) => `${(v / 10000).toFixed(1)}万`

const stats = computed(() => {
  const s = analysis.value.summary
  return [
    { label: '整体入住率', value: s.occupancy, unit: '%', foot: '床位使用效率' },
    { label: '本月营收', value: money(s.revenueMonth), unit: '', foot: '床位 + 护理 + 餐饮' },
    { label: '本月成本', value: money(s.costMonth), unit: '', foot: '人力 + 能耗 + 物资' },
    { label: '本月毛利', value: money(s.profitMonth), unit: '', foot: '毛利率约 38%' },
    { label: '人力照护比', value: s.residentsPerStaff, unit: ':1', foot: '在住 / 在岗人员' },
  ]
})

const occLabels = computed(() => analysis.value.occupancyTrend.map((t) => t.month))
const occSeries = computed(() => [
  { name: '入住率 %', color: '#a78bfa', values: analysis.value.occupancyTrend.map((t) => t.rate) },
])

const energyLabels = computed(() => analysis.value.energy.map((e) => e.day))
const energySeries = computed(() => [
  { name: '用电 kWh', color: '#f59e0b', values: analysis.value.energy.map((e) => e.power) },
])

const avgWater = computed(() =>
  Math.round(analysis.value.energy.reduce((s, e) => s + e.water, 0) / Math.max(1, analysis.value.energy.length)),
)

const donutColors = ['#8b5cf6', '#22d3ee', '#f472b6', '#f59e0b']
const donutGradient = computed(() => {
  let acc = 0
  const segments = analysis.value.revenueSplit.map((p, i) => {
    const start = acc
    acc += p.value
    return `${donutColors[i % donutColors.length]} ${start}% ${acc}%`
  })
  return `conic-gradient(${segments.join(', ')})`
})

const maxStaffLoad = computed(() => Math.max(1, ...analysis.value.staffLoad.map((s) => s.load)))

function openBuilding(id) {
  selectBuilding(id)
  setModule('overview')
  notify(`已定位到 ${id} 座，可查看楼层与房间`)
}
</script>

<template>
  <section class="mod-shell">
    <header class="mod-head mg-card">
      <div>
        <div class="mod-eyebrow"><i></i>OPERATION ANALYTICS · 运营分析</div>
        <h2>运营分析</h2>
        <p>入住趋势 · 收入结构 · 楼栋效率 · 能耗与人力</p>
      </div>
      <div class="mod-head-actions">
        <span class="mod-live" :class="{ off: moduleData.source !== 'api' }"><i></i>{{ syncLabel }}</span>
        <span class="mod-sync">更新 {{ analysis.updatedAt }}</span>
        <button type="button" class="mod-close" @click="setModule('overview')">返回 3D</button>
      </div>
    </header>

    <div class="mod-stats">
      <article v-for="s in stats" :key="s.label" class="mod-stat">
        <span>{{ s.label }}</span>
        <strong>{{ s.value }}<em v-if="s.unit">{{ s.unit }}</em></strong>
        <small>{{ s.foot }}</small>
      </article>
    </div>

    <div class="mod-grid">
      <article class="mod-card span-7">
        <div class="mod-card-head">
          <h3>12 个月入住率趋势</h3>
          <span class="mod-hint">当前 {{ analysis.summary.occupancy }}%</span>
        </div>
        <LineTrend :labels="occLabels" :series="occSeries" :height="164" />
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>收入结构</h3>
          <span class="mod-hint">本月 {{ money(analysis.summary.revenueMonth) }}</span>
        </div>
        <div class="mod-donut-wrap">
          <div class="mod-donut" :style="{ background: donutGradient }">
            <div>
              <strong>{{ analysis.summary.occupancy }}%</strong>
              <span>入住率</span>
            </div>
          </div>
          <div class="mod-legend">
            <div v-for="(r, i) in analysis.revenueSplit" :key="r.name" class="mod-legend-row">
              <i :style="{ background: donutColors[i % donutColors.length] }"></i>
              <span>{{ r.name }}</span>
              <b>{{ r.value }}%</b>
            </div>
          </div>
        </div>
      </article>

      <article class="mod-card span-7">
        <div class="mod-card-head">
          <h3>各楼栋入住率</h3>
          <span class="mod-hint">点击楼栋定位到 3D</span>
        </div>
        <div class="mod-bars">
          <div v-for="b in analysis.buildings" :key="b.id" class="mod-bar-row wide clickable" @click="openBuilding(b.id)">
            <span>{{ b.name }}</span>
            <div class="mod-bar"><i v-if="b.capacity" :style="{ width: `${b.occupancy}%` }"></i></div>
            <b>{{ b.capacity ? `${b.occupancy}%` : '—' }}</b>
            <em class="mod-sub">{{ b.capacity ? `${b.residents}/${b.capacity}` : '公共配套' }}</em>
          </div>
        </div>
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>护理人力负荷</h3>
          <span class="mod-hint">按岗位统计</span>
        </div>
        <div class="mod-bars">
          <div v-for="s in analysis.staffLoad" :key="s.role" class="mod-bar-row">
            <span>{{ s.role }} {{ s.count }}人</span>
            <div class="mod-bar"><i :style="{ width: `${Math.round((s.load / maxStaffLoad) * 100)}%` }"></i></div>
            <b>{{ s.load }}%</b>
          </div>
        </div>
      </article>

      <article class="mod-card span-12">
        <div class="mod-card-head">
          <h3>近 7 日能耗</h3>
          <span class="mod-hint">日均用水 {{ avgWater }} 吨 · 本月能耗成本已计入</span>
        </div>
        <BarTrend :labels="energyLabels" :series="energySeries" :height="150" unit="kWh" />
      </article>
    </div>
  </section>
</template>
