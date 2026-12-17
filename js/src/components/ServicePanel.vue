<script setup>
import { computed, reactive, ref } from 'vue'
import { moduleData } from '../data/modules'
import { roomMap } from '../data/community'
import { useTwin } from '../composables/useTwin'

const { setModule, selectRoom, notify } = useTwin()

const services = computed(() => moduleData.services)
const syncLabel = computed(() =>
  (moduleData.source === 'api' ? '📡 后端实时' : moduleData.source === 'stale' ? '⚠ 连接中断' : '💻 本地模拟')
  + (services.value.dataSource === 'simulated' ? ' · 🧪 模拟' : ''),
)

const extraOrders = reactive({})
const joined = reactive({})
const extraVisits = ref([])
let visitSeq = 0

const stats = computed(() => {
  const s = services.value.summary
  return [
    { label: '今日订餐', value: s.meals, unit: '份', foot: '午餐 / 晚餐已排餐' },
    { label: '今日活动', value: s.activities, unit: '场', foot: '康复 · 文娱 · 手工' },
    { label: '保洁任务', value: s.cleaning, unit: '项', foot: '公共区域循环保洁' },
    { label: '家属探视', value: s.visits, unit: '人次', foot: '已登记在园探视' },
    { label: '服务满意度', value: s.satisfaction, unit: '%', foot: '本周回访评分' },
  ]
})

function orderedCount(item) {
  return item.ordered + (extraOrders[item.meal] || 0)
}

function order(item) {
  extraOrders[item.meal] = (extraOrders[item.meal] || 0) + 1
  notify(`${item.meal}订餐 +1，已同步至餐饮中心`)
}

function activityCount(a) {
  return a.enrolled + (joined[a.name] ? 1 : 0)
}

function toggleActivity(a) {
  if (!joined[a.name] && activityCount(a) >= a.capacity) {
    notify(`${a.name} 名额已满，请选择其他活动`)
    return
  }
  joined[a.name] = !joined[a.name]
  notify(joined[a.name] ? `已为老人报名「${a.name}」` : `已取消「${a.name}」报名`)
}

const visits = computed(() => [...extraVisits.value, ...services.value.visits])

function addVisit() {
  visitSeq += 1
  const rooms = ['A-201', 'B-304', 'C-105', 'F-203']
  const roomId = rooms[visitSeq % rooms.length]
  const now = new Date()
  extraVisits.value.unshift({
    time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    name: `家属 ${String.fromCharCode(65 + (visitSeq % 26))} 女士`,
    roomId,
    relation: '家属',
    status: '已登记',
  })
  notify(`探视登记完成：${roomId}，请到前台领取访客证`)
}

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
        <div class="mod-eyebrow"><i></i>LIFE SERVICE · 生活服务</div>
        <h2>生活服务</h2>
        <p>餐饮订餐 · 活动排期 · 保洁任务 · 家属探视</p>
      </div>
      <div class="mod-head-actions">
        <span class="mod-live" :class="{ off: moduleData.source !== 'api' }"><i></i>{{ syncLabel }}</span>
        <span class="mod-sync">更新 {{ services.updatedAt }}</span>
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
          <h3>今日餐单与订餐</h3>
          <span class="mod-hint">营养师配餐 · 可加订</span>
        </div>
        <div class="mod-list">
          <div v-for="m in services.menu" :key="m.meal" class="mod-row">
            <span class="mod-badge info">{{ m.meal }}</span>
            <div class="mod-row-main">
              <strong>{{ m.dishes }}</strong>
              <span>{{ m.calories }} kcal · 少盐软食 · 已订 {{ orderedCount(m) }} 份</span>
            </div>
            <button type="button" class="mod-btn solid" @click="order(m)">订餐 +1</button>
          </div>
        </div>
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>活动排期</h3>
          <span class="mod-hint">今日 {{ services.activities.length }} 场</span>
        </div>
        <div class="mod-list">
          <div v-for="a in services.activities" :key="a.name" class="mod-row">
            <div class="mod-row-main">
              <strong>{{ a.time }} · {{ a.name }}</strong>
              <span>{{ a.place }} · {{ activityCount(a) }}/{{ a.capacity }} 人</span>
            </div>
            <span class="mod-badge info">{{ a.tag }}</span>
            <button
              type="button"
              class="mod-btn"
              :class="{ solid: joined[a.name] }"
              @click="toggleActivity(a)"
            >{{ joined[a.name] ? '已报名' : '报名' }}</button>
          </div>
        </div>
      </article>

      <article class="mod-card span-7">
        <div class="mod-card-head">
          <h3>保洁任务进度</h3>
          <span class="mod-hint">今日 {{ services.cleaning.length }} 个区域</span>
        </div>
        <div class="mod-bars">
          <div v-for="c in services.cleaning" :key="c.zone" class="mod-bar-row wide">
            <span>{{ c.zone }}</span>
            <div class="mod-bar"><i :style="{ width: `${c.progress}%` }"></i></div>
            <b>{{ c.progress }}%</b>
            <em class="mod-status" :class="{ done: c.status === '已完成' }">{{ c.status }}</em>
          </div>
        </div>
      </article>

      <article class="mod-card span-5">
        <div class="mod-card-head">
          <h3>家属探视登记</h3>
          <button type="button" class="mod-btn solid" @click="addVisit">登记探视</button>
        </div>
        <div class="mod-list">
          <div v-for="(v, i) in visits.slice(0, 6)" :key="`${v.name}-${i}`" class="mod-row">
            <div class="mod-row-main">
              <strong>{{ v.name }} · {{ v.relation }}</strong>
              <span>{{ v.time }} · 探视 {{ v.roomId }}</span>
            </div>
            <span class="mod-status" :class="{ done: v.status === '已离园' }">{{ v.status }}</span>
            <button type="button" class="mod-btn" @click="locate(v.roomId)">定位</button>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
