<script setup>
import { computed, ref } from 'vue'
import { buildings } from '../data/community'
import { useTwin } from '../composables/useTwin'

const { state, selectBuilding, selectFloorOf, selectRoom, clear, openAlerts } = useTwin()
const expanded = ref(new Set(['A']))
const categoryFilter = ref('all')

const categoryOptions = [
  { id: 'all', label: '全部' },
  { id: 'self', label: '可自理' },
  { id: 'dependent', label: '不可自理' },
  { id: 'public', label: '公共服务' },
]
const visibleBuildings = computed(() =>
  categoryFilter.value === 'all' ? buildings : buildings.filter((b) => b.careCategory === categoryFilter.value),
)
const alertRooms = computed(() => new Set(openAlerts.value.map((a) => a.roomId)))

function toggle(id) {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}

// 点击楼栋：展开/收起 + 选中
function handleBuilding(id) {
  toggle(id)
  selectBuilding(id)
}

// 点击楼层：自动展开楼栋
function handleFloor(bid, f) {
  const next = new Set(expanded.value)
  next.add(bid)
  expanded.value = next
  selectFloorOf(bid, f)
}

function isOpen(id) {
  return expanded.value.has(id)
}

function roomsOf(b, floor) {
  return b.rooms.filter((r) => r.floor === floor)
}
</script>

<template>
  <aside class="panel mg-panel space-tree">
    <div class="panel-title mg-card-sm">
      <h2>空间树</h2>
      <button class="link-btn mg-btn ghost" @click="clear">返回全景</button>
    </div>

    <div class="category-filter">
      <button
        v-for="opt in categoryOptions"
        :key="opt.id"
        class="filter-chip mg-btn ghost"
        :class="{ active: categoryFilter === opt.id }"
        @click="categoryFilter = opt.id"
      >{{ opt.label }}</button>
    </div>

    <div class="tree-body">
      <div v-for="b in visibleBuildings" :key="b.id" class="tree-building" :class="[`cat-${b.careCategory}`, { active: state.buildingId === b.id }]">
        <div class="tree-row mg-btn ghost" @click="handleBuilding(b.id)">
          <svg class="caret" :class="{ open: isOpen(b.id) }" viewBox="0 0 16 16" width="14" height="14"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span class="tree-name">{{ b.name }}</span>
          <span v-if="b.careCategoryLabel" class="tree-cat">{{ b.careCategoryLabel }}</span>
          <span class="tree-meta">{{ b.floors }}F · {{ b.rooms.length }}间</span>
        </div>

        <Transition name="floors">
          <div v-if="isOpen(b.id)" class="tree-floors">
            <div v-for="f in b.floorsList" :key="f" class="tree-floor">
              <button
                class="floor-row mg-btn ghost"
                :class="{ active: state.buildingId === b.id && state.floor === f }"
                @click="handleFloor(b.id, f)"
              >
                <span>{{ f }}F</span>
                <span class="tree-meta">{{ roomsOf(b, f).length }} 间</span>
              </button>

              <Transition name="rooms">
                <div v-if="state.buildingId === b.id && state.floor === f" class="room-grid">
                  <button
                    v-for="r in roomsOf(b, f)"
                    :key="r.id"
                    class="room-chip mg-btn ghost"
                    :class="{ active: state.roomId === r.id, occupied: r.residents.length, alert: alertRooms.has(r.id) }"
                    :title="`${r.number} ${r.type}`"
                    @click="selectRoom(r.id)"
                  >
                    {{ r.number.split('-')[1] }}
                  </button>
                </div>
              </Transition>
            </div>
          </div>
        </Transition>
      </div>
    </div>

    <div class="tree-legend mg-card-sm">
      <span><i class="dot occupied"></i>在住</span>
      <span><i class="dot"></i>空置</span>
      <span><i class="dot alert"></i>告警</span>
    </div>
  </aside>
</template>

<style scoped>
.category-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 12px 10px;
}
.filter-chip {
  padding: 4px 10px;
  font-size: 11px;
  border-radius: 999px;
}
.filter-chip.active {
  background: rgba(139, 92, 246, 0.28);
  border-color: rgba(139, 92, 246, 0.5);
}
.tree-cat {
  margin-left: 4px;
  padding: 1px 6px;
  border-radius: 8px;
  font-size: 10px;
  white-space: nowrap;
}
.cat-self .tree-cat { color: #6ee7b7; background: rgba(16, 185, 129, 0.14); }
.cat-dependent .tree-cat { color: #fca5a5; background: rgba(239, 68, 68, 0.14); }
.cat-public .tree-cat { color: #cbd5e1; background: rgba(148, 163, 184, 0.14); }
.floors-enter-active { animation: fade-in-down 0.25s cubic-bezier(0.16,1,0.3,1) both; }
.floors-leave-active { animation: fade-out-down 0.22s cubic-bezier(0.4,0,1,1) both; }
.rooms-enter-active { animation: fade-in-down 0.2s cubic-bezier(0.16,1,0.3,1) both; }
.rooms-leave-active { animation: fade-out-down 0.18s cubic-bezier(0.4,0,1,1) both; }
</style>