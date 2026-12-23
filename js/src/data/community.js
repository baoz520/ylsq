// 智慧养老社区 · 数据层
// 默认使用内置模拟数据；可通过 loadFromAPI() 从后端获取真实数据。
// 后端 API 默认运行在 http://127.0.0.1:5000

import { reactive } from 'vue'
import { api } from './api.js'

// ---------------------------------------------------------------- 内置随机数据（作为后端不可用时的降级）
const rand = (() => {
  let seed = 20261106
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
})()
const pick = (list) => list[Math.floor(rand() * list.length)]
const between = (min, max) => min + rand() * (max - min)
const pad = (n) => String(n).padStart(2, '0')

export const campus = {
  id: 'XFYC',
  name: '馨福颐养社区',
  shortName: '馨福',
  subtitle: '数字孪生运营中心',
  address: '示例市 康宁区 颐养路 1 号',
  floorHeight: 3.4,
  corridor: 3.2,
  coordinateSystem: 'LOCAL_METERS_Y_UP',
  bounds: { width: 210, depth: 190 },
  updatedAt: '09:30',
  notice: '模拟数据 · 仅用于演示',
}

// ---------------------------------------------------------------- 楼栋定义（内置模版）
const buildingDefs = [
  {
    id: 'A', name: '自理颐养公寓 A 座', short: '自理 A 座', type: 'apartment',
    careCategory: 'self', careCategoryLabel: '可自理',
    x: -50, z: -46, width: 62, depth: 18, floors: 6, perSide: 8,
    color: '#f3eee2', roofColor: '#77867e', balcony: true,
    plan: [
      { type: '适老单人间', beds: 1, kind: 'resident' },
      { type: '适老双人间', beds: 2, kind: 'resident' },
      { type: '适老双人间', beds: 2, kind: 'resident' },
      { type: '自理套房', beds: 1, kind: 'resident' },
    ],
  },
  {
    id: 'B', name: '自理颐养公寓 B 座', short: '自理 B 座', type: 'apartment',
    careCategory: 'self', careCategoryLabel: '可自理',
    x: 50, z: -46, width: 62, depth: 18, floors: 6, perSide: 8,
    color: '#f3eee2', roofColor: '#77867e', balcony: true,
    plan: [
      { type: '适老单人间', beds: 1, kind: 'resident' },
      { type: '适老双人间', beds: 2, kind: 'resident' },
      { type: '适老双人间', beds: 2, kind: 'resident' },
      { type: '自理套房', beds: 1, kind: 'resident' },
    ],
  },
  {
    id: 'C', name: '医疗护理中心', short: '护理中心', type: 'care',
    careCategory: 'dependent', careCategoryLabel: '不可自理',
    x: -70, z: 68, width: 34, depth: 18, floors: 3, perSide: 5,
    color: '#eef1ec', roofColor: '#6b7d7f', balcony: false,
    plan: [
      { type: '医疗护理病房', beds: 2, kind: 'resident' },
      { type: '康复训练室', beds: 0, kind: 'public' },
      { type: '医务室', beds: 0, kind: 'public' },
      { type: '治疗室', beds: 0, kind: 'public' },
    ],
  },
  {
    id: 'D', name: '综合服务中心', short: '服务中心', type: 'service',
    careCategory: 'public', careCategoryLabel: '公共服务',
    x: 60, z: -12, width: 56, depth: 22, floors: 2, perSide: 6,
    color: '#f3eee3', roofColor: '#8a8272', balcony: false,
    plan: [
      { type: '餐厅', beds: 0, weight: 3, kind: 'public' },
      { type: '多功能厅', beds: 0, weight: 2, kind: 'public' },
      { type: '书画室', beds: 0, weight: 2, kind: 'public' },
      { type: '接待大厅', beds: 0, weight: 1, kind: 'public' },
      { type: '员工办公', beds: 0, weight: 2, kind: 'public' },
    ],
  },
  {
    id: 'E', name: '康复活动中心', short: '活动中心', type: 'activity',
    careCategory: 'public', careCategoryLabel: '公共服务',
    x: 44, z: 23, width: 30, depth: 18, floors: 1, perSide: 4,
    color: '#eef0e7', roofColor: '#c4ccc4', balcony: false, glassy: true,
    plan: [
      { type: '健身房', beds: 0, weight: 2, kind: 'public' },
      { type: '棋牌室', beds: 0, weight: 2, kind: 'public' },
      { type: '手工坊', beds: 0, weight: 2, kind: 'public' },
      { type: '阅览室', beds: 0, weight: 1, kind: 'public' },
    ],
  },
  {
    id: 'F', name: '认知症照护单元', short: '认知照护', type: 'memory',
    careCategory: 'dependent', careCategoryLabel: '不可自理',
    x: -28, z: 68, width: 30, depth: 16, floors: 3, perSide: 4,
    labelOffsetX: 45,
    color: '#f4efe6', roofColor: '#7d7a6f', balcony: false,
    plan: [
      { type: '认知照护单间', beds: 1, kind: 'resident' },
      { type: '认知照护单间', beds: 1, kind: 'resident' },
      { type: '认知活动室', beds: 0, kind: 'public' },
    ],
  },
  {
    id: 'G', name: '全护理中心', short: '全护理中心', type: 'nursing',
    careCategory: 'dependent', careCategoryLabel: '不可自理',
    x: -70, z: -10, width: 30, depth: 16, floors: 3, perSide: 4,
    color: '#f1ece3', roofColor: '#8a7d72', balcony: false,
    plan: [
      { type: '全护理单间', beds: 1, kind: 'resident' },
      { type: '全护理双人间', beds: 2, kind: 'resident' },
      { type: '全护理双人间', beds: 2, kind: 'resident' },
      { type: '护理站', beds: 0, kind: 'public' },
    ],
  },
]

// 分区元数据：配色沿用现有告警色（可自理=正常绿，不可自理=告警橙红，公共=中性灰）
export const careCategories = [
  { id: 'self', label: '可自理', color: '#10b981', desc: '自理 / 半自理' },
  { id: 'dependent', label: '不可自理', color: '#ef4444', desc: '全护理 / 认知照护' },
  { id: 'public', label: '公共服务', color: '#9ca3af', desc: '配套与非居住空间' },
]

const surnames = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '马', '朱', '胡', '郭', '何', '林', '罗', '高']
const givenNames = ['秀兰', '桂英', '玉梅', '建国', '志强', '淑珍', '凤英', '德明', '秀英', '文华', '雅琴', '国强', '月华', '金凤', '振华', '兰英', '明德', '慧芳', '国庆', '美玲']
const careLevels = {
  self: ['自理', '半自理'],
  dependent: ['全护理', '认知照护'],
}
const healthTags = ['高血压', '糖尿病', '冠心病', '关节炎', '失眠', '骨质疏松', '白内障']

export function careCategoryOf(care) {
  if (care === '自理' || care === '半自理') return 'self'
  if (care === '全护理' || care === '认知照护') return 'dependent'
  return 'public'
}

function makeResident(room, indexOfBed) {
  const gender = rand() > 0.45 ? '女' : '男'
  const care = room.careCategory === 'dependent'
    ? (room.type === '认知照护单间' ? '认知照护' : '全护理')
    : pick(careLevels.self)
  return {
    id: `${room.id}-R${indexOfBed}`,
    name: pick(surnames) + pick(givenNames),
    gender,
    age: Math.round(between(72, 94)),
    care,
    careCategory: careCategoryOf(care),
    bed: `${indexOfBed + 1} 号床`,
    moveIn: `202${Math.floor(between(1, 6))}-${pad(Math.floor(between(1, 13)))}`,
    tags: [pick(healthTags), pick(healthTags)].filter((v, i, a) => a.indexOf(v) === i),
    contact: `138****${Math.floor(between(1000, 9999))}`,
  }
}

function planFor(def) {
  const total = def.plan.reduce((sum, p) => sum + p.weight, 0)
  let r = rand() * total
  for (const p of def.plan) {
    r -= p.weight
    if (r <= 0) return p
  }
  return def.plan[0]
}

function devicesFor(type, kind) {
  const base = ['紧急呼叫按钮', '门磁传感器', '智能空调', '新风系统', '温湿度计']
  if (kind === 'resident') return [...base, '护理床', '跌倒雷达', '智能灯控']
  if (type.includes('餐厅')) return [...base, '燃气报警', '明厨监控', '客流计数']
  if (type.includes('康复') || type.includes('健身')) return [...base, '运动心率带', '空气监测']
  return [...base, '烟感探测器']
}

// ---------------------------------------------------------------- 可变导出数据（可由 API 填充）
export const rooms = []
export const buildings = buildingDefs.map((def) => {
  const b = { ...def }
  b.height = def.floors * campus.floorHeight
  b.corridor = campus.corridor
  const usable = def.width - 8
  b.roomWidth = usable / def.perSide
  b.roomDepth = (def.depth - campus.corridor) / 2
  b.rooms = []

  for (let f = 1; f <= def.floors; f++) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < def.perSide; i++) {
        const slot = (side === -1 ? 0 : def.perSide) + i + 1
        const plan = def.plan[i % def.plan.length]
        const id = `${def.id}-${f}${pad(slot)}`
        const occupied = plan.kind === 'resident' && rand() < 0.85
        const room = {
          id,
          number: id,
          name: `${id} ${plan.type}`,
          buildingId: def.id,
          buildingName: def.name,
          careCategory: def.careCategory,
          careCategoryLabel: def.careCategoryLabel,
          floorId: `${def.id}-F${f}`,
          floor: f,
          side,
          type: plan.type,
          kind: plan.kind,
          beds: plan.beds,
          capacity: plan.kind === 'resident' ? plan.beds : Math.round(between(8, 24)),
          width: b.roomWidth,
          depth: b.roomDepth,
          area: Math.round(b.roomWidth * b.roomDepth),
          x: def.x - usable / 2 + b.roomWidth / 2 + i * b.roomWidth,
          z: def.z + side * (campus.corridor / 2 + b.roomDepth / 2),
          residents: [],
          telemetry: {
            temp: Number(between(22.5, 26.2).toFixed(1)),
            humidity: Math.round(between(42, 58)),
            co2: Math.round(between(420, 900)),
            power: Number(between(0.5, 2.4).toFixed(2)),
          },
          devices: devicesFor(plan.type, plan.kind),
          callRecords: [],
        }
        if (occupied) {
          for (let n = 0; n < plan.beds; n++) room.residents.push(makeResident(room, n))
        }
        rooms.push(room)
        b.rooms.push(room)
      }
    }
  }
  b.floorsList = Array.from({ length: def.floors }, (_, i) => i + 1)
  return b
})

export const roomMap = new Map(rooms.map((r) => [r.id, r]))

export const alerts = [
  { id: 'AL-2401', roomId: 'A-101', type: '跌倒告警', level: '紧急', time: '09:12', status: '待处置', source: '卫生间毫米波雷达', handler: '' },
  { id: 'AL-2402', roomId: 'A-205', type: '夜间离床未归', level: '重要', time: '08:47', status: '已派单', source: '床垫传感器', handler: '李护工' },
  { id: 'AL-2403', roomId: 'B-102', type: '心率异常', level: '重要', time: '08:20', status: '处理中', source: '智能手环', handler: '王护士' },
  { id: 'AL-2404', roomId: 'C-201', type: '心率异常', level: '重要', time: '07:55', status: '处理中', source: '智能手环', handler: '王护士' },
  { id: 'AL-2405', roomId: 'D-101', type: '燃气浓度偏高', level: '重要', time: '07:31', status: '已闭环', source: '后厨燃气报警', handler: '设备组' },
  { id: 'AL-2406', roomId: 'G-201', type: '跌倒告警', level: '紧急', time: '07:12', status: '待处置', source: '护理床压力雷达', handler: '' },
]

export const staff = { onDuty: 24, nurses: 6, caregivers: 15, security: 3 }

// ---------------------------------------------------------------- 统计（从内置 rooms/buildings 计算初始值）
// 按 85% 床位入住率精确收敛，避免随机波动导致指标偏离目标
const _allBeds = rooms.reduce((sum, r) => sum + (r.kind === 'resident' ? r.beds : 0), 0)
const _targetResidents = Math.round(_allBeds * 0.85)
let _currentResidents = rooms.reduce((sum, r) => sum + r.residents.length, 0)
while (_currentResidents > _targetResidents) {
  const occupiedRooms = rooms.filter((r) => r.residents.length > 0)
  if (!occupiedRooms.length) break
  occupiedRooms[Math.floor(rand() * occupiedRooms.length)].residents.pop()
  _currentResidents--
}
while (_currentResidents < _targetResidents) {
  const freeRooms = rooms.filter((r) => r.kind === 'resident' && r.residents.length < r.beds)
  if (!freeRooms.length) break
  const room = freeRooms[Math.floor(rand() * freeRooms.length)]
  room.residents.push(makeResident(room, room.residents.length))
  _currentResidents++
}

// 所有住客姓名统一脱敏为 老人1、老人2……（按房间号 + 床位稳定编号，重启后不变）
let _nameSeq = 0
for (const r of [...rooms].sort((a, b) => a.id.localeCompare(b.id))) {
  for (const res of r.residents) res.name = `老人${++_nameSeq}`
}

const _residents = rooms.flatMap((r) => r.residents)
const _beds = rooms.reduce((sum, r) => sum + (r.kind === 'resident' ? r.beds : 0), 0)

// 必须是响应式对象：App.vue / DetailPanel.vue 用 watch(() => kpi.xxx) 监听，
// 普通对象经 Object.assign 赋值后不会触发视图更新（曾导致室内温度卡在静态 24.4）。
export const kpi = reactive({
  residents: _residents.length,
  beds: _beds,
  avgAge: Math.round(_residents.reduce((sum, r) => sum + r.age, 0) / Math.max(1, _residents.length)),
  occupancy: Math.round((_residents.length / _beds) * 100),
  openAlerts: alerts.filter((a) => a.status !== '已闭环').length,
  staffOnDuty: staff.onDuty,
  avgTemp: Number((rooms.reduce((s, r) => s + r.telemetry.temp, 0) / rooms.length).toFixed(1)),
  careLoad: {
    自理: _residents.filter((r) => r.care === '自理').length,
    半自理: _residents.filter((r) => r.care === '半自理').length,
    全护理: _residents.filter((r) => r.care === '全护理').length,
    认知照护: _residents.filter((r) => r.care === '认知照护').length,
  },
  careCategory: {
    self: { residents: 0, beds: 0, occupancy: 0, alerts: 0 },
    dependent: { residents: 0, beds: 0, occupancy: 0, alerts: 0 },
  },
})

for (const category of ['self', 'dependent']) {
  const list = _residents.filter((r) => r.careCategory === category)
  const beds = rooms.reduce((sum, r) => sum + (r.careCategory === category && r.kind === 'resident' ? r.beds : 0), 0)
  const open = alerts.filter((a) => a.status !== '已闭环' && getRoom(a.roomId)?.careCategory === category).length
  kpi.careCategory[category] = {
    residents: list.length,
    beds,
    occupancy: beds ? Math.round((list.length / beds) * 100) : 0,
    alerts: open,
  }
}

export const buildingSummary = buildings.map((b) => {
  const list = b.rooms
  const residentsIn = list.reduce((s, r) => s + r.residents.length, 0)
  const capacity = list.reduce((s, r) => s + (r.kind === 'resident' ? r.beds : 0), 0)
  return {
    id: b.id,
    name: b.name,
    type: b.type,
    careCategory: b.careCategory,
    careCategoryLabel: b.careCategoryLabel,
    floors: b.floors,
    rooms: list.length,
    residents: residentsIn,
    capacity,
    occupancy: capacity ? Math.round((residentsIn / capacity) * 100) : 0,
    alerts: alerts.filter((a) => a.roomId.startsWith(`${b.id}-`) && a.status !== '已闭环').length,
  }
})

export const floors = buildings.flatMap((b) =>
  b.floorsList.map((f) => ({ id: `${b.id}-F${f}`, buildingId: b.id, number: f, name: `${f}F` })),
)

export function getRoom(id) {
  return roomMap.get(id) || null
}

// ---------------------------------------------------------------- 房顶信息（预留接口）
export const roofInfos = {
  A: { buildingId: 'A', material: '多级坡瓦', area: 1232, maintain: '正常', lastInspect: '2026-11-08', nextInspect: '2026-12-08', note: '预留接入巡检/报修系统' },
  B: { buildingId: 'B', material: '多级坡瓦', area: 1232, maintain: '正常', lastInspect: '2026-11-08', nextInspect: '2026-12-08', note: '预留接入巡检/报修系统' },
  C: { buildingId: 'C', material: '平坡屋顶', area: 612, maintain: '正常', lastInspect: '2026-11-15', nextInspect: '2026-12-15', note: '预留接入巡检/报修系统' },
  D: { buildingId: 'D', material: '人字顶', area: 1058, maintain: '正常', lastInspect: '2026-11-12', nextInspect: '2026-12-12', note: '预留接入巡检/报修系统' },
  E: { buildingId: 'E', material: '浅坡+花园', area: 620, maintain: '正常', lastInspect: '2026-11-20', nextInspect: '2026-12-20', note: '预留接入巡检/报修系统' },
  F: { buildingId: 'F', material: '人字顶', area: 830, maintain: '正常', lastInspect: '2026-11-18', nextInspect: '2026-12-18', note: '预留接入巡检/报修系统' },
  G: { buildingId: 'G', material: '平坡屋顶', area: 820, maintain: '正常', lastInspect: '2026-11-22', nextInspect: '2026-12-22', note: '预留接入巡检/报修系统' },
}

// ---------------------------------------------------------------- 从 API 加载数据
let loadedFromApi = false

async function _fillBuildings(data) {
  buildings.length = 0
  rooms.length = 0
  roomMap.clear()
  floors.length = 0

  for (const b of data) {
    // 后端可能给下划线或驼峰两种命名，统一成前端使用的驼峰字段
    b.careCategory = b.careCategory || b.care_category || (b.id === 'A' || b.id === 'B' ? 'self' : (b.id === 'C' || b.id === 'F' || b.id === 'G' ? 'dependent' : 'public'))
    b.careCategoryLabel = b.careCategoryLabel || b.care_category_label || ({ self: '可自理', dependent: '不可自理', public: '公共服务' }[b.careCategory] || '公共服务')
    // 后端只返回基础字段，这里补齐 3D 场景和镜头飞行需要的派生字段
    b.height = (b.floors || 1) * (campus.floorHeight || 3.4)
    b.corridor = campus.corridor || 3.2
    if (!b.roomWidth) b.roomWidth = (b.width - 8) / (b.perSide || 1)
    if (!b.roomDepth) b.roomDepth = (b.depth - b.corridor) / 2
    if (!b.roofColor) b.roofColor = b.kind === 'resident' ? '#77867e' : '#8a8272'
    if (!b.type) b.type = b.kind === 'resident' ? '居住楼' : '公共配套'

    buildings.push(b)
    for (const r of b.rooms || []) {
      rooms.push(r)
      roomMap.set(r.id, r)
    }
    for (const f of b.floorsList || []) {
      floors.push({ id: `${b.id}-F${f}`, buildingId: b.id, number: f, name: `${f}F` })
    }
  }
}

export async function loadFromAPI() {
  if (loadedFromApi) return
  try {
    const [campusData, buildingsData, alertsData, kpiData, roofData] = await Promise.all([
      api.getCampus(),
      api.getBuildings(),
      api.getAlerts(),
      api.getKpi(),
      api.getRoofInfos(),
    ])

    Object.assign(campus, campusData)
    await _fillBuildings(buildingsData)

    // 从返回的建筑数据重新计算 buildingSummary
    buildingSummary.length = 0
    for (const b of buildings) {
      const list = b.rooms || []
      const residentsIn = list.reduce((s, r) => s + r.residents.length, 0)
      const capacity = list.reduce((s, r) => s + (r.kind === 'resident' ? r.beds : 0), 0)
      buildingSummary.push({
        id: b.id,
        name: b.name,
        type: b.type,
        careCategory: b.careCategory,
        careCategoryLabel: b.careCategoryLabel,
        floors: b.floors,
        rooms: list.length,
        residents: residentsIn,
        capacity,
        occupancy: capacity ? Math.round((residentsIn / capacity) * 100) : 0,
        alerts: 0, // 将在下方按 alertsData 修正
      })
    }

    alerts.length = 0
    alerts.push(...alertsData)

    // 修正各楼栋待处置告警数
    const openByBuilding = {}
    for (const a of alertsData) {
      if (a.status !== '已闭环') {
        const bid = a.roomId.split('-')[0]
        openByBuilding[bid] = (openByBuilding[bid] || 0) + 1
      }
    }
    for (const s of buildingSummary) {
      s.alerts = openByBuilding[s.id] || 0
    }

    Object.assign(kpi, kpiData)

    Object.assign(roofInfos, roofData)

    loadedFromApi = true
    console.log('[data] 已从后端 API 加载数据 ✅')
  } catch (err) {
    console.warn('[data] 后端 API 不可用，使用内置模拟数据 ⚠️', err.message)
  }
}
