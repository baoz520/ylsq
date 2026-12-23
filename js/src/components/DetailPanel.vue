<script setup>
import { computed } from 'vue'
import { buildingSummary, campus, kpi } from '../data/community'
import { useTwin } from '../composables/useTwin'

const {
  state,
  selectedBuilding,
  selectedRoom,
  floorRooms,
  openAlerts,
  buildingAlerts,
  roomAlerts,
  advanceAlert,
  deleteAlert,
  sendCall,
  roomCalls,
  selectFloor,
  selectRoom,
  clear,
  notify,
  openRoofInfo,
} = useTwin()

const summary = computed(() => buildingSummary.find((b) => b.id === state.buildingId) || null)

// 固定展示顺序（由低到高护理强度）：后端 REST(jsonify 会按键名排序) 与 WebSocket(保持插入顺序)
// 返回的 careLoad 键顺序不一致，若直接 Object.entries，两次数据源交替覆盖时四行会反复换位跳动
const CARE_ORDER = ['自理', '半自理', '全护理', '认知照护']
const careLoad = computed(() => {
  const load = kpi.careLoad || {}
  const names = [
    ...CARE_ORDER.filter((name) => name in load),
    ...Object.keys(load).filter((name) => !CARE_ORDER.includes(name)),
  ]
  return names.map((name) => {
    const value = load[name]
    return { name, value, pct: Math.round((value / Math.max(1, kpi.residents)) * 100) }
  })
})

const careColor = { 自理: '#4ade80', 半自理: '#fbbf24', 全护理: '#fb923c', 认知照护: '#818cf8' }
const categoryLabel = { self: '可自理', dependent: '不可自理', public: '公共服务' }

function floorStats(floor) {
  const list = floorRooms.value.filter((r) => r.floor === floor)
  const occupied = list.filter((r) => r.residents.length).length
  return { total: list.length, occupied }
}

function closeRoom() {
  state.roomId = ''
}

async function handleDeleteAlert(id) {
  await deleteAlert(id)
}
</script>

<template>
  <aside class="panel mg-panel detail-panel">
    <!-- 房间详情 -->
    <template v-if="selectedRoom">
      <div class="panel-title mg-card-sm">
        <h2>{{ selectedRoom.number }}</h2>
        <button class="link-btn mg-btn ghost" @click="closeRoom">返回楼层</button>
      </div>

      <div class="detail-body fade-in-down">
        <p class="room-sub">{{ selectedRoom.type }} · {{ selectedRoom.area }}㎡ · {{ selectedRoom.floor }}F · {{ selectedRoom.buildingName }}</p>

        <div v-if="selectedRoom.residents.length" class="resident-list">
          <div v-for="r in selectedRoom.residents" :key="r.id" class="resident-card mg-card-sm">
            <div class="avatar" :class="r.gender === '女' ? 'f' : 'm'">{{ r.name.slice(0, 1) }}</div>
            <div class="resident-main">
              <div class="resident-line">
                <strong>{{ r.name }}</strong>
                <span class="tag" :style="{ color: careColor[r.care], borderColor: careColor[r.care] + '40', background: careColor[r.care] + '15' }">{{ r.care }}</span>
                <span class="cat-tag" :class="`cat-${r.careCategory || 'self'}`">{{ categoryLabel[r.careCategory] || '可自理' }}</span>
              </div>
              <p>{{ r.age }} 岁 · {{ r.gender }} · {{ r.bed }}</p>
              <p class="muted">入住 {{ r.moveIn }} · 家属 {{ r.contact }}</p>
              <div class="tags">
                <span v-for="t in r.tags" :key="t" class="mini-tag">{{ t }}</span>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="empty-box mg-card-sm">
          <strong>房间空置</strong>
          <p>当前无入住老人，可用于新入住登记</p>
        </div>

        <div class="metric-grid">
          <div class="metric mg-card-sm"><span>温度</span><strong>{{ selectedRoom.telemetry.temp }}°C</strong></div>
          <div class="metric mg-card-sm"><span>湿度</span><strong>{{ selectedRoom.telemetry.humidity }}%</strong></div>
          <div class="metric mg-card-sm"><span>CO₂</span><strong>{{ selectedRoom.telemetry.co2 }}ppm</strong></div>
          <div class="metric mg-card-sm"><span>用电</span><strong>{{ selectedRoom.telemetry.power }}kW</strong></div>
        </div>
        <div class="data-source-badge" :class="{ real: selectedRoom.telemetryLive }">
          {{ selectedRoom.telemetryLive ? '📡 真实数据' : '💻 模拟数据' }}
          <span class="source-detail" v-if="selectedRoom.telemetryLive">来源: {{ selectedRoom.telemetrySource || 'TCP设备' }}</span>
          <span class="source-detail" v-else>更新于 {{ selectedRoom.telemetryUpdatedAt || '初始化' }}</span>
        </div>

        <div class="section">
          <h3>房间设备</h3>
          <div class="chips">
            <span v-for="d in selectedRoom.devices" :key="d" class="chip mg-card-sm">{{ d }}</span>
          </div>
        </div>

        <div class="section" v-if="roomAlerts(selectedRoom.id).length">
          <h3>关联告警</h3>
          <div v-for="a in roomAlerts(selectedRoom.id)" :key="a.id" class="alert-row mg-card-sm">
            <div class="alert-main">
              <span class="level" :class="a.level === '紧急' ? 'urgent' : 'warn'">{{ a.level }}</span>
              <strong>{{ a.type }}</strong>
              <span class="muted">{{ a.time }} · {{ a.source }}</span>
            </div>
            <div class="alert-foot">
              <span class="status">{{ a.status }}</span>
              <button v-if="a.status !== '已闭环'" class="mini-btn mg-btn ghost" @click="advanceAlert(a.id)">
                {{ a.status === '待处置' ? '派单' : a.status === '已派单' ? '开始处理' : a.status === '处理中' ? '提交复核' : '闭环' }}
              </button>
              <button class="mini-btn mg-btn ghost danger" @click="handleDeleteAlert(a.id)">删除</button>
            </div>
          </div>
        </div>

        <div class="section" v-if="roomCalls(selectedRoom.id).length">
          <h3>呼叫记录</h3>
          <div v-for="(c, i) in roomCalls(selectedRoom.id)" :key="i" class="call-row">
            <span>{{ c.time }}</span><span>{{ c.type }}</span><span class="ok">{{ c.status }}</span>
          </div>
        </div>

        <div class="actions">
          <button class="primary mg-btn" @click="sendCall(selectedRoom.id)">发起呼叫</button>
          <button class="ghost mg-btn ghost" @click="notify('护理记录模块已预留，接入护理系统后开放')">护理记录</button>
        </div>
      </div>
    </template>

    <!-- 楼层 -->
    <template v-else-if="selectedBuilding && state.floor">
      <div class="panel-title mg-card-sm">
        <h2>{{ selectedBuilding.short }} · {{ state.floor }}F</h2>
        <button class="link-btn mg-btn ghost" @click="selectFloor(state.floor)">返回楼栋</button>
      </div>
      <div class="detail-body fade-in-down">
        <p class="room-sub">{{ floorRooms.length }} 个房间 · 点击查看详情</p>
        <div class="floor-list">
          <button
            v-for="r in floorRooms"
            :key="r.id"
            class="floor-room mg-btn ghost"
            :class="{ alert: openAlerts.some((a) => a.roomId === r.id) }"
            @click="selectRoom(r.id)"
          >
            <span class="room-no">{{ r.number }}</span>
            <span class="room-type">{{ r.type }}</span>
            <span class="room-state" :class="{ on: r.residents.length }">{{ r.residents.length ? `${r.residents.length} 人` : '空置' }}</span>
          </button>
        </div>
      </div>
    </template>

    <!-- 楼栋 -->
    <template v-else-if="selectedBuilding">
      <div class="panel-title mg-card-sm">
        <h2>{{ selectedBuilding.name }}</h2>
        <button class="link-btn mg-btn ghost" @click="clear">返回社区</button>
      </div>
      <div class="detail-body fade-in-down">
        <div class="building-stats" v-if="summary">
          <div class="mg-card-sm"><strong>{{ summary.floors }}</strong><span>楼层</span></div>
          <div class="mg-card-sm"><strong>{{ summary.rooms }}</strong><span>房间</span></div>
          <div class="mg-card-sm"><strong>{{ summary.residents }}</strong><span>在住</span></div>
          <div class="mg-card-sm"><strong>{{ summary.occupancy }}%</strong><span>入住率</span></div>
        </div>

        <div class="section">
          <h3>选择楼层</h3>
          <div class="floor-grid">
            <button v-for="f in selectedBuilding.floorsList" :key="f" class="floor-btn mg-btn ghost" @click="selectFloor(f)">
              <strong>{{ f }}F</strong>
              <span>{{ selectedBuilding.rooms.filter((r) => r.floor === f).length }} 间</span>
            </button>
          </div>
        </div>

        <div class="section" v-if="buildingAlerts.length">
          <h3>楼栋告警</h3>
          <div v-for="a in buildingAlerts" :key="a.id" class="alert-row mg-card-sm">
            <div class="alert-main">
              <span class="level" :class="a.level === '紧急' ? 'urgent' : 'warn'">{{ a.level }}</span>
              <strong>{{ a.roomId }} · {{ a.type }}</strong>
            </div>
            <div class="alert-foot">
              <span class="status">{{ a.status }}</span>
              <button class="mini-btn mg-btn ghost" @click="selectRoom(a.roomId)">定位</button>
              <button class="mini-btn mg-btn ghost danger" @click="handleDeleteAlert(a.id)">删除</button>
            </div>
          </div>
        </div>

        <div class="actions">
          <button class="ghost mg-btn ghost" @click="notify('楼栋台账模块已预留')">楼栋台账</button>
          <button class="ghost mg-btn ghost" @click="notify('巡检计划模块已预留')">巡检计划</button>
          <button class="primary mg-btn" @click="openRoofInfo(selectedBuilding.id)">屋顶信息</button>
        </div>
      </div>
    </template>

    <!-- 社区概览 -->
    <template v-else>
      <div class="panel-title mg-card-sm">
        <h2>社区概览</h2>
        <span class="muted small">{{ campus.updatedAt }} 更新</span>
      </div>
      <div class="detail-body fade-in-down">
        <div class="overview-head">
          <h3>{{ campus.name }}</h3>
          <p class="muted">{{ campus.address }}</p>
        </div>

        <div class="building-stats">
          <div class="mg-card-sm"><strong>{{ buildingSummary.length }}</strong><span>楼栋</span></div>
          <div class="mg-card-sm"><strong>{{ kpi.beds }}</strong><span>床位</span></div>
          <div class="mg-card-sm"><strong>{{ kpi.residents }}</strong><span>在住</span></div>
          <div class="mg-card-sm"><strong>{{ kpi.occupancy }}%</strong><span>入住率</span></div>
        </div>

        <div class="section">
          <h3>护理等级分布</h3>
          <div v-for="c in careLoad" :key="c.name" class="bar-row">
            <span>{{ c.name }}</span>
            <div class="bar mg-card-sm"><i :style="{ width: `${c.pct}%`, background: careColor[c.name] }"></i></div>
            <span class="num">{{ c.value }}</span>
          </div>
        </div>

        <div class="section">
          <h3>待处置事件</h3>
          <div v-for="a in openAlerts" :key="a.id" class="alert-row mg-card-sm" @click="selectRoom(a.roomId)">
            <div class="alert-main">
              <span class="level" :class="a.level === '紧急' ? 'urgent' : 'warn'">{{ a.level }}</span>
              <strong>{{ a.roomId }} · {{ a.type }}</strong>
              <span class="muted">{{ a.time }}</span>
            </div>
            <div class="alert-foot">
              <span class="status">{{ a.status }}</span>
              <span class="link">定位</span>
            </div>
          </div>
        </div>

        <div class="section">
          <h3>快捷入口</h3>
          <div class="quick-grid">
            <button class="quick mg-btn ghost" @click="notify('健康监测模块已预留')">健康监测</button>
            <button class="quick mg-btn ghost" @click="notify('餐饮服务模块已预留')">餐饮服务</button>
            <button class="quick mg-btn ghost" @click="notify('活动排期模块已预留')">活动排期</button>
            <button class="quick mg-btn ghost" @click="notify('家属服务模块已预留')">家属服务</button>
          </div>
        </div>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.tree-body {
  flex: 1;
  overflow: auto;
  padding: 12px 12px 6px;
}

.tree-building {
  border-radius: 20px;
  margin-bottom: 8px;
}

.tree-building.active {
  background: rgba(139, 92, 246, 0.15);
  border: 1px solid rgba(139, 92, 246, 0.3);
  box-shadow: 0 0 15px rgba(139, 92, 246, 0.15);
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 14px;
  cursor: pointer;
  transition: all 0.3s ease;
}

.tree-row:hover {
  background: rgba(255, 255, 255, 0.08);
  box-shadow: 0 0 10px rgba(139, 92, 246, 0.1);
}

.caret {
  width: 20px;
  height: 20px;
  border: 0;
  background: transparent;
  color: #94a3b8;
  display: grid;
  place-items: center;
  cursor: pointer;
  transform: rotate(0deg);
  transition: transform 0.2s ease;
  flex-shrink: 0;
}

.caret.open {
  transform: rotate(90deg);
}

.tree-name {
  font-size: 13.5px;
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #ffffff;
}

.tree-meta {
  font-size: 11px;
  color: #94a3b8;
  white-space: nowrap;
}

.tree-floors {
  padding: 0 0 8px 30px;
}

.tree-floor {
  margin-bottom: 5px;
}

.floor-row {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border: 0;
  background: transparent;
  padding: 8px 12px;
  border-radius: 12px;
  font-size: 13px;
  color: #cbd5e1;
  cursor: pointer;
  transition: all 0.3s ease;
}

.floor-row:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #ffffff;
}

.floor-row.active {
  background: rgba(139, 92, 246, 0.15);
  color: #a78bfa;
  font-weight: 600;
  border: 1px solid rgba(139, 92, 246, 0.3);
}

.room-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
  padding: 8px 8px 10px;
}

.room-chip {
  border: 0;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 12px;
  padding: 8px 0;
  font-size: 11.5px;
  color: #cbd5e1;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.2);
  transition: all 0.3s ease;
}

.room-chip:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
  box-shadow: 0 0 10px rgba(139, 92, 246, 0.2);
}

.room-chip.occupied {
  color: #4ade80;
}

.room-chip.alert {
  color: #f87171;
}

.room-chip.active {
  background: linear-gradient(135deg, #8b5cf6 0%, #d946ef 100%);
  color: #fff;
  box-shadow: 0 8px 15px -3px rgba(139, 92, 246, 0.4);
}

.tree-legend {
  display: flex;
  gap: 16px;
  padding: 12px 20px;
  border-radius: 0 0 24px 24px;
  font-size: 11px;
  color: #94a3b8;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.03);
  backdrop-filter: blur(16px);
}

.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #94a3b8;
  margin-right: 5px;
  box-shadow: 0 0 8px currentColor;
}

.dot.occupied {
  background: #4ade80;
}

.dot.alert {
  background: #f87171;
}

.data-source-badge {
  font-size: 11px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(100,116,139,0.2);
  color: #94a3b8;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}
.data-source-badge.real {
  background: rgba(34,197,94,0.15);
  color: #4ade80;
}
.source-detail {
  opacity: .6;
  font-size: 10px;
}
</style>