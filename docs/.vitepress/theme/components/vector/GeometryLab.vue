<script setup>
import { computed, ref } from 'vue'
import { angleArc, axes, clamp, normalize, pointerPosition, projection, round } from './projection.mjs'

const props = defineProps({ engine: { type: Object, required: true } })
const examples = [
  { name: '初始值', pair: [[3, 4, 2], [4, 3, -1.5]] },
  { name: '同向', pair: [[1.5, 2, 1], [3, 4, 2]] },
  { name: '正交', pair: [[3, 4, 0], [-4, 3, 0]] },
  { name: '反向', pair: [[3, 4, 2], [-3, -4, -2]] },
  { name: '零向量', pair: [[0, 0, 0], [4, 3, 2]] },
]
const dimensions = ref(2)
const coords = ref(examples[0].pair.map(v => [...v]))
const yaw = ref(12)
const pitch = ref(37)
const unit = ref(false)
const board = ref()
const camera = computed(() => projection(dimensions.value === 3, yaw.value, pitch.value,
  unit.value ? 4 : Math.max(...coords.value.map(v => Math.abs(v[2])))))
const raw = computed(() => coords.value.map(v => v.slice(0, dimensions.value)))
const vectors = computed(() => raw.value.map(v => unit.value ? normalize(v) ?? v : v))
const stats = computed(() => props.engine.describe(...vectors.value))
const colors = ['var(--vl-a)', 'var(--vl-b)']
const names = ['A', 'B']
const project = point => camera.value.project(point)
const line = (a, b) => 'M' + project(a) + ' L' + project(b)
const grid = computed(() => {
  const paths = []
  for (let k = -5; k <= 5; k++) {
    if (k === 0) continue
    paths.push(line([k, -5], [k, 5]), line([-5, k], [5, k]))
  }
  return paths.join(' ')
})
const directions = computed(() => axes.slice(0, dimensions.value).map((axis, i) => {
  const dir = [0, 0, 0]
  dir[i] = 5.35
  return { axis, start: project(dir.map(x => -x)), end: project(dir), label: project(dir.map(x => 1.055 * x)) }
}))
const endpoints = computed(() => vectors.value.map((v, i) => {
  const point = v.map(x => x * (unit.value ? 4 : 1))
  const [x, y] = project(point)
  const dx = x - 280, dy = y - 195, size = Math.hypot(dx, dy)
  const angle = Math.atan2(dy, dx)
  const offset = i ? 1 : -1
  const labelX = x + 14 * Math.cos(angle) - offset * 20 * Math.sin(angle)
  const labelY = y + 14 * Math.sin(angle) + offset * 20 * Math.cos(angle)
  return { x, y, angle: angle * 180 / Math.PI, size, foot: project([point[0], point[1]]),
    labelX: clamp(labelX, 18, 542), labelY: clamp(labelY, 18, 377) }
}))
const arc = computed(() => angleArc(vectors.value[0], vectors.value[1], project))
const metrics = computed(() => [
  ['点积', stats.value.dot], ['余弦相似度', stats.value.cosine],
  ['夹角', stats.value.degrees, '°'], ['L2 距离', stats.value.l2],
  ['L1 距离', stats.value.l1], ['余弦距离', stats.value.cosine === null ? null : 1 - stats.value.cosine],
])
let drag = null
function start(event, id) {
  if (unit.value || event.button !== 0 || drag) return
  event.preventDefault()
  board.value.setPointerCapture(event.pointerId)
  drag = { pointer: event.pointerId, id }
}
function move(event) {
  if (!drag || drag.pointer !== event.pointerId) return
  const point = coords.value[drag.id]
  const [x, y] = camera.value.inverse(pointerPosition(board.value, event), point[2])
  point[0] = clamp(Math.round(x * 10) / 10, -5, 5)
  point[1] = clamp(Math.round(y * 10) / 10, -5, 5)
}
function end(event) {
  if (drag?.pointer === event.pointerId) drag = null
}
function preset(example) {
  unit.value = false
  coords.value = example.pair.map(v => [...v])
  if (example === examples[0]) { yaw.value = 12; pitch.value = 37 }
}
</script>

<template>
  <div class="vl-body">
    <div class="vl-row">
      <div class="vl-switch" role="group" aria-label="坐标维度">
        <button v-for="d in [2, 3]" :key="d" type="button" :aria-pressed="dimensions === d"
          @click="dimensions = d">{{ d === 2 ? '二维' : '三维' }}</button>
      </div>
      <div class="vl-switch">
        <button v-for="example in examples" :key="example.name" type="button"
          @click="preset(example)">{{ example.name }}</button>
      </div>
    </div>
    <div class="vl-split">
      <div class="vl-board">
        <svg ref="board" class="geometry-map" viewBox="0 0 560 390" role="img" aria-label="向量 A 和 B 的坐标、方向与端点距离"
          @pointermove="move" @lostpointercapture="end" @pointerup="end" @pointercancel="end">
          <path :d="grid" fill="none" stroke="var(--vl-grid)" />
          <g v-for="dir in directions" :key="dir.axis">
            <path :d="'M'+ dir.start + ' L' + dir.end" stroke="var(--vl-edge)" stroke-width="1.8" />
            <text :x="dir.label[0]" :y="dir.label[1] + 5" text-anchor="middle">{{ dir.axis }}</text>
          </g>
          <template v-if="dimensions === 2">
            <g v-for="value in [-4, -2, 2, 4]" :key="value">
              <text :x="280 + 32 * value" y="213" text-anchor="middle">{{ unit ? value / 4 : value }}</text>
              <text x="271" :y="200 - 32 * value" text-anchor="end">{{ unit ? value / 4 : value }}</text>
            </g>
            <circle v-if="unit" cx="280" cy="195" r="128" stroke="var(--vl-edge)" stroke-dasharray="5 6" fill="none" />
          </template>
          <path v-if="arc" :d="arc" fill="var(--vp-c-brand-soft)" stroke="var(--vl-a)" stroke-width="1.5" />
          <line :x1="endpoints[0].x" :y1="endpoints[0].y" :x2="endpoints[1].x" :y2="endpoints[1].y"
            stroke="var(--vl-query)" stroke-dasharray="5 4" stroke-width="2.5" />
          <circle cx="280" cy="195" r="3" fill="var(--vp-c-text-2)" />
          <g v-for="(p, i) in endpoints" :key="i" :style="{ color: colors[i] }">
            <path v-if="dimensions === 3" :d="'M280 195 L' + p.foot + ' L' + p.x + ' ' + p.y"
              fill="none" stroke="currentColor" stroke-dasharray="4 5" stroke-opacity=".52" stroke-width="1.6" />
            <line x1="280" y1="195" :x2="p.x" :y2="p.y" stroke="currentColor" stroke-width="3.8" stroke-linecap="round" />
            <g :transform="'translate(' + p.x + ' ' + p.y + ') rotate(' + p.angle + ')'">
              <circle r="12" fill="currentColor" opacity=".12" />
              <path v-if="p.size > 6" d="M 3 0 L -13 -7 L -10 0 L -13 7 Z" fill="currentColor" />
              <circle v-else r="5" fill="currentColor" />
              <circle :class="{ 'vl-draggable': !unit }" :data-handle="names[i]" r="16"
                fill="transparent" @pointerdown="start($event, i)" />
            </g>
            <text :x="p.labelX" :y="p.labelY + 5" text-anchor="middle"
              style="fill: currentColor; font-size: 19px; font-weight: 700; pointer-events: none">{{ names[i] }}</text>
          </g>
        </svg>
      </div>
      <div class="vl-params">
        <div v-for="(name, i) in names" :key="name" :style="{ '--tone': colors[i] }">
          <div class="vl-row">
            <span class="vl-tag" :style="{ color: colors[i] }">向量 {{ name }}</span>
            <span>长度 {{ round(i ? stats.normB : stats.normA) }}</span>
          </div>
          <label v-for="(axis, j) in axes.slice(0, dimensions)" :key="axis" class="vl-range">
            {{ axis }}<input v-model.number="coords[i][j]" type="range" min="-5" max="5" step="0.1"
              :aria-label="name + ' ' + axis" style="accent-color: var(--tone)">
            <output>{{ coords[i][j].toFixed(1) }}</output>
          </label>
        </div>
        <div v-if="dimensions === 3">
          <div class="vl-tag">观察角度</div>
          <label class="vl-range">水平<input v-model.number="yaw" type="range" min="-180" max="180" aria-label="水平角"><output>{{ yaw }}°</output></label>
          <label class="vl-range">俯仰<input v-model.number="pitch" type="range" min="15" max="80" aria-label="俯仰角"><output>{{ pitch }}°</output></label>
        </div>
        <label><input v-model="unit" type="checkbox"> 先单位化非零向量</label>
      </div>
    </div>
    <div class="vl-metrics">
      <div v-for="[label, value, suffix] in metrics" :key="label">{{ label }}
        <output>{{ round(value) }}{{ value !== null ? suffix : '' }}</output>
      </div>
    </div>
    <p v-if="stats.cosine === null" class="vl-note vl-notice" role="status">
      零向量没有方向，夹角和余弦均未定义。L1、L2 距离仍可计算。
    </p>
    <p v-else class="vl-note">余弦 = {{ round(stats.dot) }} ÷ ({{ round(stats.normA) }} × {{ round(stats.normB) }}) ≈ {{ round(stats.cosine, 5) }}。
      橙色虚线连接两个端点，表示欧氏距离。</p>
    <p class="vl-note">{{ unit ? '图中按单位长度显示，滑块保留原始坐标。请用滑块改变方向。' :
      '拖动箭头端点改变 X、Y，或用滑块精调。' }}
      {{ dimensions === 3 ? '三维采用正交投影，拖动时 Z 保持不变。旋转视角不会改变实际距离。' : '' }}</p>
  </div>
</template>
