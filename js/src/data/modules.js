// 业务模块数据层：健康监测 / 安全守护 / 生活服务 / 运营分析
// 优先从后端 /api/modules/* 拉取；后端不可用时使用内置推导数据兜底。

import { reactive } from 'vue'
import { alerts, buildingSummary, buildings, kpi, rooms } from './community'
import { api } from './api'

const hash = (text) => {
  let h = 0
  for (const ch of String(text)) h = (h * 131 + ch.charCodeAt(0)) % 999983
  return h
}

const pad = (n) => String(n).padStart(2, '0')
const dayLabel = (offset) => {
  const d = new Date(Date.now() - offset * 86400000)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function allResidents() {
  return rooms.flatMap((room) =>
    room.residents.map((r) => ({
      ...r,
      roomId: room.id,
      roomNumber: room.number,
      buildingId: room.buildingId,
      buildingName: room.buildingName,
      roomType: room.type,
    })),
  )
}

// ---------------------------------------------------------------- 健康监测兜底
function healthFallback() {
  const residents = allResidents()
  const records = residents.map((r) => {
    const h = hash(r.id)
    const hr = 62 + (h % 26)
    const spo2 = 94 + (h % 6)
    const sbp = 112 + (h % 34)
    const dbp = 68 + (h % 18)
    const abnormal = hr > 100 || spo2 < 94 || sbp > 150
    const risk = abnormal && (r.care === '全护理' || r.care === '认知照护') ? 'high'
      : abnormal || r.care === '全护理' || r.care === '认知照护' ? 'medium' : 'low'
    return {
      id: r.id, name: r.name, age: r.age, gender: r.gender, care: r.care,
      roomId: r.roomId, buildingName: r.buildingName, tags: r.tags,
      hr, spo2, sbp, dbp,
      temp: Number((36.2 + (h % 9) / 10).toFixed(1)),
      sleep: Number((5.2 + (h % 32) / 10).toFixed(1)),
      steps: 700 + (h % 4300),
      adherence: 70 + (h % 31),
      abnormal, risk,
    }
  })
  const rank = { high: 0, medium: 1, low: 2 }
  records.sort((a, b) => rank[a.risk] - rank[b.risk] || b.age - a.age)

  const conditions = {}
  for (const r of residents) for (const t of r.tags) conditions[t] = (conditions[t] || 0) + 1

  const trend = Array.from({ length: 7 }, (_, i) => {
    const seed = hash(dayLabel(6 - i))
    return {
      date: dayLabel(6 - i),
      hr: 72 + (seed % 8),
      spo2: 95 + (seed % 3),
      sleep: Number((6.1 + (seed % 17) / 10).toFixed(1)),
      abnormal: seed % 7,
    }
  })

  const total = Math.max(1, records.length)
  return {
    updatedAt: '--:--',
    summary: {
      monitored: records.length,
      avgHr: Math.round(records.reduce((s, x) => s + x.hr, 0) / total),
      avgSpo2: Number((records.reduce((s, x) => s + x.spo2, 0) / total).toFixed(1)),
      abnormal: records.filter((x) => x.abnormal).length,
      avgSleep: Number((records.reduce((s, x) => s + x.sleep, 0) / total).toFixed(1)),
      avgSteps: Math.round(records.reduce((s, x) => s + x.steps, 0) / total),
      adherence: Math.round(records.reduce((s, x) => s + x.adherence, 0) / total),
    },
    vitals: records.slice(0, 40),
    conditions: Object.entries(conditions)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count })),
    trend,
    meds: [
      { time: '08:00', name: '晨间用药', total: records.length, done: Math.max(0, records.length - 6) },
      { time: '12:30', name: '午间用药', total: records.length, done: Math.max(0, records.length - 14) },
      { time: '18:30', name: '晚间用药', total: records.length, done: Math.max(0, records.length - 38) },
    ],
  }
}

// ---------------------------------------------------------------- 安全守护兜底
function safetyFallback() {
  const residents = allResidents()
  const open = alerts.filter((a) => a.status !== '已闭环')
  const careRank = { 认知照护: 0, 全护理: 1, 半自理: 2, 自理: 3 }
  const notes = ['夜间离床风险', '需 2 小时巡视', '跌倒高风险', '认知游走风险']
  const focus = [...residents]
    .sort((a, b) => (careRank[a.care] ?? 9) - (careRank[b.care] ?? 9) || b.age - a.age)
    .slice(0, 8)
    .map((r) => {
      const h = hash(r.id)
      return {
        id: r.id, name: r.name, age: r.age, care: r.care,
        roomId: r.roomId, roomNumber: r.roomNumber,
        note: notes[h % notes.length],
        lastSeen: `${Math.max(1, h % 12)} 分钟前`,
      }
    })

  const deviceTotals = {}
  for (const room of rooms) for (const d of room.devices) deviceTotals[d] = (deviceTotals[d] || 0) + 1
  const devices = Object.entries(deviceTotals)
    .sort((a, b) => b[1] - a[1])
    .map(([name, total]) => {
      const offline = hash(name) % 3
      return { name, total, online: Math.max(0, total - offline), status: offline ? '部分离线' : '正常' }
    })
  const totalDevices = devices.reduce((s, d) => s + d.total, 0)
  const onlineDevices = devices.reduce((s, d) => s + d.online, 0)

  return {
    updatedAt: '--:--',
    summary: {
      open: open.length,
      urgent: open.filter((a) => a.level === '紧急').length,
      closedToday: alerts.filter((a) => a.status === '已闭环').length,
      avgResponse: 2.4,
      onlineRate: Number((onlineDevices / Math.max(1, totalDevices) * 100).toFixed(1)),
      devices: totalDevices,
    },
    focus,
    devices,
    stream: [...alerts].sort((a, b) => b.time.localeCompare(a.time)),
    trend: Array.from({ length: 24 }, (_, hour) => {
      const seed = hash(`hour-${hour}`)
      return { hour: pad(hour), count: (hour >= 1 && hour <= 5 ? 0 : 1) + (seed % 3) }
    }),
  }
}

// ---------------------------------------------------------------- 生活服务兜底
function servicesFallback() {
  const h = hash(new Date().toDateString())
  const meals = kpi.residents - 18 + (h % 12)
  return {
    updatedAt: '--:--',
    summary: {
      meals,
      activities: 6,
      cleaning: 12,
      visits: 9 + (h % 8),
      satisfaction: Number((94 + (h % 40) / 10).toFixed(1)),
    },
    menu: [
      { meal: '早餐', dishes: '小米粥 · 鸡蛋羹 · 杂粮馒头', ordered: meals, calories: 420 },
      { meal: '午餐', dishes: '清蒸鲈鱼 · 西兰花 · 软米饭', ordered: meals - 5, calories: 680 },
      { meal: '晚餐', dishes: '山药排骨汤 · 时蔬 · 南瓜粥', ordered: meals - 12, calories: 560 },
    ],
    activities: [
      { time: '09:00', name: '晨间太极', place: '活动中心 1F', enrolled: 18, capacity: 24, tag: '康复' },
      { time: '10:30', name: '书画笔会', place: '服务中心 2F', enrolled: 12, capacity: 16, tag: '文娱' },
      { time: '14:00', name: '手工编织', place: '活动中心 1F', enrolled: 15, capacity: 20, tag: '手工' },
      { time: '15:30', name: '认知训练', place: '认知照护 2F', enrolled: 8, capacity: 10, tag: '照护' },
      { time: '16:30', name: '合唱排练', place: '多功能厅', enrolled: 22, capacity: 30, tag: '文娱' },
      { time: '18:30', name: '晚间散步', place: '园区步道', enrolled: 10, capacity: 20, tag: '康复' },
    ],
    cleaning: [
      { zone: 'A 座 1-3F', staff: '保洁组 · 王阿姨', progress: 100, status: '已完成' },
      { zone: 'A 座 4-6F', staff: '保洁组 · 刘阿姨', progress: 82, status: '进行中' },
      { zone: 'B 座 1-3F', staff: '保洁组 · 陈阿姨', progress: 100, status: '已完成' },
      { zone: 'B 座 4-6F', staff: '保洁组 · 周阿姨', progress: 64, status: '进行中' },
      { zone: '医疗护理中心', staff: '保洁组 · 赵师傅', progress: 100, status: '已完成' },
      { zone: '公共活动区', staff: '保洁组 · 孙师傅', progress: 48, status: '进行中' },
    ],
    visits: [
      { time: '09:20', name: '张女士', roomId: 'A-201', relation: '女儿', status: '已登记' },
      { time: '10:05', name: '李先生', roomId: 'B-304', relation: '儿子', status: '在园' },
      { time: '10:40', name: '王女士', roomId: 'C-105', relation: '侄女', status: '已登记' },
      { time: '13:15', name: '刘先生', roomId: 'F-203', relation: '儿子', status: '已离园' },
      { time: '14:30', name: '陈女士', roomId: 'A-405', relation: '女儿', status: '在园' },
    ],
  }
}

// ---------------------------------------------------------------- 运营分析兜底
function analysisFallback() {
  const h = hash(new Date().toDateString())
  const occupancy = kpi.occupancy
  const revenue = kpi.residents * 5200
  const cost = Math.round(revenue * (0.58 + (h % 10) / 100))
  return {
    updatedAt: '--:--',
    summary: {
      occupancy,
      revenueMonth: revenue,
      costMonth: cost,
      profitMonth: revenue - cost,
      energyMonth: 36800 + (h % 6200),
      residentsPerStaff: Number((kpi.residents / Math.max(1, kpi.staffOnDuty)).toFixed(1)),
    },
    occupancyTrend: Array.from({ length: 12 }, (_, i) => {
      const d = new Date()
      d.setMonth(d.getMonth() - (11 - i))
      const seed = hash(`${d.getFullYear()}-${d.getMonth()}`)
      const base = Math.max(55, occupancy - 12)
      const step = Math.round(((occupancy - base) * (11 - i)) / 11)
      return { month: `${pad(d.getMonth() + 1)}月`, rate: Math.max(50, Math.min(96, base + step + (seed % 3) - 1)) }
    }),
    buildings: buildingSummary.map((b) => ({
      id: b.id, name: b.name, occupancy: b.occupancy, residents: b.residents, capacity: b.capacity,
    })),
    energy: Array.from({ length: 7 }, (_, i) => {
      const seed = hash(dayLabel(6 - i))
      return { day: dayLabel(6 - i), power: 1180 + (seed % 260), water: 168 + (seed % 42) }
    }),
    staffLoad: [
      { role: '护士', count: 6, load: 78 },
      { role: '护理员', count: 15, load: 86 },
      { role: '安保', count: 3, load: 54 },
      { role: '餐饮', count: 8, load: 72 },
      { role: '保洁', count: 6, load: 68 },
    ],
    revenueSplit: [
      { name: '床位费', value: 46 },
      { name: '护理费', value: 32 },
      { name: '餐饮费', value: 12 },
      { name: '其他收入', value: 10 },
    ],
  }
}

export const moduleData = reactive({
  health: healthFallback(),
  safety: safetyFallback(),
  services: servicesFallback(),
  analysis: analysisFallback(),
  lastSync: '',
  source: 'local',
})

export async function loadModuleData() {
  const [health, safety, services, analysis] = await Promise.all([
    api.getHealthModule(),
    api.getSafetyModule(),
    api.getServicesModule(),
    api.getAnalysisModule(),
  ])
  moduleData.health = health
  moduleData.safety = safety
  moduleData.services = services
  moduleData.analysis = analysis
  moduleData.lastSync = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  moduleData.source = 'api'
  return moduleData
}

export async function refreshModuleData() {
  try {
    await loadModuleData()
    return true
  } catch (err) {
    moduleData.source = moduleData.source === 'api' ? 'stale' : 'local'
    console.warn('[modules] 业务模块数据刷新失败，保留现有数据', err.message)
    return false
  }
}

// 楼栋/房间查找（供模块内定位使用）
export const buildingById = new Map(buildings.map((b) => [b.id, b]))
