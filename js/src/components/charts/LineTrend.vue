<script setup>
import { computed } from 'vue'

const props = defineProps({
  labels: { type: Array, default: () => [] },
  series: { type: Array, default: () => [] },
  height: { type: Number, default: 150 },
  unit: { type: String, default: '' },
})

const W = 360
const PAD = { top: 12, right: 12, bottom: 22, left: 30 }
const uid = `lt-${Math.random().toString(36).slice(2, 8)}`

const values = computed(() => props.series.flatMap((s) => s.values || []))
const min = computed(() => (values.value.length ? Math.min(...values.value) : 0))
const max = computed(() => (values.value.length ? Math.max(...values.value) : 1))
const span = computed(() => Math.max(1e-6, max.value - min.value))
const plotW = computed(() => W - PAD.left - PAD.right)
const plotH = computed(() => props.height - PAD.top - PAD.bottom)

const x = (i) =>
  PAD.left + (props.labels.length <= 1 ? plotW.value / 2 : (i * plotW.value) / (props.labels.length - 1))
const y = (v) => PAD.top + plotH.value - ((v - min.value) / span.value) * plotH.value

const paths = computed(() =>
  props.series.map((s) => {
    const list = s.values || []
    const line = list.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
    const base = PAD.top + plotH.value
    const area = list.length
      ? `M${x(0).toFixed(1)},${base} ` +
        list.map((v, i) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ') +
        ` L${x(list.length - 1).toFixed(1)},${base} Z`
      : ''
    return { ...s, line, area, last: list.length ? { x: x(list.length - 1), y: y(list[list.length - 1]) } : null }
  }),
)

const grid = computed(() => [0, 1, 2, 3].map((i) => PAD.top + (plotH.value / 3) * i))
</script>

<template>
  <div class="lt">
    <div class="lt-legend">
      <span v-for="s in series" :key="s.name"><i :style="{ background: s.color }"></i>{{ s.name }}</span>
      <em v-if="unit">{{ unit }}</em>
    </div>
    <svg :viewBox="`0 0 ${W} ${height}`" class="lt-svg" role="img" aria-label="趋势图">
      <defs>
        <linearGradient :id="uid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" :stop-color="series[0]?.color || '#8b5cf6'" stop-opacity="0.35" />
          <stop offset="100%" :stop-color="series[0]?.color || '#8b5cf6'" stop-opacity="0" />
        </linearGradient>
      </defs>

      <line
        v-for="(g, i) in grid"
        :key="`g${i}`"
        :x1="PAD.left"
        :x2="W - PAD.right"
        :y1="g"
        :y2="g"
        class="lt-grid"
      />
      <text :x="PAD.left - 6" :y="grid[0] + 3" class="lt-axis" text-anchor="end">{{ Math.round(max) }}</text>
      <text :x="PAD.left - 6" :y="grid[3] + 3" class="lt-axis" text-anchor="end">{{ Math.round(min) }}</text>

      <template v-for="(p, i) in paths" :key="p.name">
        <path v-if="i === 0 && p.area" :d="p.area" :fill="`url(#${uid})`" />
        <path :d="p.line" fill="none" :stroke="p.color" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <circle v-if="p.last" :cx="p.last.x" :cy="p.last.y" r="3" :fill="p.color" class="lt-dot" />
      </template>

      <text
        v-for="(l, i) in labels"
        :key="`l${i}`"
        :x="x(i)"
        :y="height - 6"
        class="lt-axis"
        text-anchor="middle"
      >{{ l }}</text>
    </svg>
  </div>
</template>

<style scoped>
.lt { width: 100%; }
.lt-legend { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 6px; font-size: 11px; color: rgba(255, 255, 255, 0.62); }
.lt-legend span { display: inline-flex; align-items: center; gap: 6px; }
.lt-legend i { width: 7px; height: 7px; border-radius: 50%; box-shadow: 0 0 8px currentColor; }
.lt-legend em { margin-left: auto; font-style: normal; color: rgba(255, 255, 255, 0.4); }
.lt-svg { display: block; width: 100%; height: auto; overflow: visible; }
.lt-grid { stroke: rgba(255, 255, 255, 0.09); stroke-width: 1; stroke-dasharray: 3 5; }
.lt-axis { fill: rgba(255, 255, 255, 0.45); font-size: 9px; font-family: inherit; }
.lt-dot { filter: drop-shadow(0 0 4px currentColor); }
</style>
