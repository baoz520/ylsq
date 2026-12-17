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
const plotW = W - PAD.left - PAD.right
const plotH = computed(() => props.height - PAD.top - PAD.bottom)
const max = computed(() => {
  const all = props.series.flatMap((s) => s.values || [])
  return Math.max(1, ...all)
})

const group = computed(() => plotW / Math.max(1, props.labels.length))
const barW = computed(() => Math.min(18, (group.value * 0.6) / Math.max(1, props.series.length)))

const bars = computed(() =>
  props.series.map((s, si) =>
    (s.values || []).map((v, i) => {
      const h = (v / max.value) * plotH.value
      const x = PAD.left + group.value * i + group.value / 2 - (barW.value * props.series.length) / 2 + si * barW.value
      return { x, y: PAD.top + plotH.value - h, h, color: s.color }
    }),
  ),
)

const grid = computed(() => [0, 1, 2, 3].map((i) => PAD.top + (plotH.value / 3) * i))
</script>

<template>
  <div class="bt">
    <div class="bt-legend">
      <span v-for="s in series" :key="s.name"><i :style="{ background: s.color }"></i>{{ s.name }}</span>
      <em v-if="unit">{{ unit }}</em>
    </div>
    <svg :viewBox="`0 0 ${W} ${height}`" class="bt-svg" role="img" aria-label="柱状图">
      <line
        v-for="(g, i) in grid"
        :key="`g${i}`"
        :x1="PAD.left"
        :x2="W - PAD.right"
        :y1="g"
        :y2="g"
        class="bt-grid"
      />
      <text :x="PAD.left - 6" :y="PAD.top + 3" class="bt-axis" text-anchor="end">{{ Math.round(max) }}</text>
      <template v-for="(groupBars, si) in bars" :key="si">
        <rect
          v-for="(b, i) in groupBars"
          :key="`b${si}-${i}`"
          :x="b.x"
          :y="b.y"
          :width="barW - 2"
          :height="Math.max(1, b.h)"
          rx="3"
          :fill="b.color"
          opacity="0.92"
        />
      </template>
      <text
        v-for="(l, i) in labels"
        :key="`l${i}`"
        :x="PAD.left + group * i + group / 2"
        :y="height - 6"
        class="bt-axis"
        text-anchor="middle"
      >{{ l }}</text>
    </svg>
  </div>
</template>

<style scoped>
.bt { width: 100%; }
.bt-legend { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 6px; font-size: 11px; color: rgba(255, 255, 255, 0.62); }
.bt-legend span { display: inline-flex; align-items: center; gap: 6px; }
.bt-legend i { width: 7px; height: 7px; border-radius: 2px; box-shadow: 0 0 8px currentColor; }
.bt-legend em { margin-left: auto; font-style: normal; color: rgba(255, 255, 255, 0.4); }
.bt-svg { display: block; width: 100%; height: auto; overflow: visible; }
.bt-grid { stroke: rgba(255, 255, 255, 0.09); stroke-width: 1; stroke-dasharray: 3 5; }
.bt-axis { fill: rgba(255, 255, 255, 0.45); font-size: 9px; font-family: inherit; }
</style>
