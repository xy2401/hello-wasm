<script setup>
import { computed, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { buildHnsw, compareSearch, findMiss, samplePoints } from './hnsw.mjs'
import { clamp, pointerPosition, round } from './projection.mjs'

const props = defineProps({ engine: { type: Object, required: true } })
const metrics = { l2: '欧氏距离', l1: '曼哈顿距离', cosine: '余弦距离' }
const metric = ref('l2')
const k = ref(5)
const width = ref(5)
const m = ref(3)
const point = ref([2.2, 3.1])
const time = ref(720)
const playing = ref(false)
const plot = ref()
const notice = ref('')
const points = samplePoints()
const graph = computed(() => {
  const type = metric.value
  return buildHnsw(points, (a, b) => props.engine.distance(type, a, b), m.value)
})
const invalid = computed(() => metric.value === 'cosine' && !Math.hypot(...point.value))
const result = computed(() => invalid.value ? null : compareSearch(graph.value, point.value, k.value, Math.max(k.value, width.value)))
const end = computed(() => (result.value?.steps.length ?? 1) - 1)
const index = ref(end.value)
const step = computed(() => result.value?.steps[Math.min(index.value, end.value)])
const level = computed(() => step.value?.level ?? 0)
const visible = computed(() => points.map((_, id) => id).filter(id => graph.value.links[id].length > level.value))
const edges = computed(() => {
  const paths = new Map()
  for (const id of visible.value) {
    for (const to of graph.value.links[id][level.value]) {
      const key = [Math.min(id, to), Math.max(id, to)].join('-')
      paths.set(key, 'M' + project(points[id]) + ' L' + project(points[to]))
    }
  }
  return [...paths.values()].join(' ')
})
const nearest = computed(() => step.value?.best.slice(0, k.value) ?? [])
const target = computed(() => new Set(result.value?.exact.map(p => p.id)))
const chosen = computed(() => new Set(nearest.value.map(p => p.id)))
const done = computed(() => step.value?.action === 'done')
const missed = computed(() => result.value?.exact.filter(p => !chosen.value.has(p.id)) ?? [])
const lists = computed(() => [
  { title: '全量扫描', items: result.value?.exact ?? [] },
  { title: done.value ? 'HNSW 结果' : '当前候选', items: nearest.value },
])
function title(id) { return 'P' + String(id + 1).padStart(2, '0') }
const frame = computed(() => {
  if (!step.value) return ''
  const { action, active, level, newIds } = step.value
  if (action === 'enter') return '进入第 ' + level + ' 层，从 ' + title(active) + ' 出发。'
  if (action === 'expand') return '展开 ' + title(active) + '，' +
    (newIds.length ? '新比较 ' + newIds.map(title).join('、') + '。' : '这一层没有未比较的邻居。')
  return missed.value.length ? '漏掉 ' + missed.value.map(p => title(p.id)).join('、') + '。可以增大 ef 再观察。'
    : '本次找全了前 ' + k.value + ' 个邻居。'
})

function project([x, y]) { return [280 + x * 41, 195 - y * 41] }
function color(id) {
  if (chosen.value.has(id)) return 'var(--vl-a)'
  if (step.value?.active === id) return 'var(--vl-query)'
  if (step.value?.seen.includes(id)) return 'var(--vl-b)'
  return 'var(--vp-c-text-3)'
}
let timer
function stop() {
  clearInterval(timer)
  playing.value = false
}
function play() {
  if (playing.value) return stop()
  if (done.value) index.value = 0
  playing.value = true
  timer = setInterval(() => {
    if (index.value < end.value) index.value++
    if (index.value >= end.value) stop()
  }, time.value)
}
function seek(to) {
  stop()
  index.value = clamp(to, 0, end.value)
}
function showMiss() {
  const example = findMiss(graph.value, k.value)
  if (!example) {
    notice.value = '网格中没有找到漏召回。试试把 M 调到 2、K 调到 5，再搜索一次。'
    return
  }
  width.value = k.value
  point.value = example
  notice.value = '当前 ef = K。点击“扩大到 24”可在同一张图上核对变化。'
}
watch(k, n => { width.value = Math.max(n, width.value) }, { flush: 'sync' })
watch(result, () => { stop(); index.value = end.value }, { flush: 'sync' })
watch(time, () => { if (playing.value) { stop(); play() } })
watch([metric, m, k, point, width], () => { notice.value = '' }, { flush: 'sync' })
onBeforeUnmount(stop)
onDeactivated(stop)

let dragging = null
function start(event) {
  if (event.button !== 0 || dragging !== null) return
  event.preventDefault()
  dragging = event.pointerId
  plot.value.setPointerCapture(dragging)
  move(event)
}
function move(event) {
  if (dragging !== event.pointerId) return
  const [x, y] = pointerPosition(plot.value, event)
  point.value = [clamp(Math.round((x - 280) / 4.1) / 10, -6, 6),
    clamp(Math.round((195 - y) / 4.1) / 10, -4, 4)]
}
function release(event) { if (dragging === event.pointerId) dragging = null }
</script>

<template>
  <div class="vl-body">
    <div class="vl-row">
      <select v-model="metric" aria-label="检索距离">
        <option v-for="(label, value) in metrics" :key="value" :value="value">{{ label }}</option>
      </select>
      <div class="vl-switch">
        <button type="button" @click="showMiss">找一次漏召回</button>
        <button type="button" :disabled="width === 24" @click="width = 24">扩大到 24</button>
      </div>
    </div>
    <div class="vl-split">
      <div class="vl-board">
        <svg ref="plot" class="search-map" viewBox="0 0 560 390" role="img" aria-label="当前层的近邻图，点击或拖动改变查询点"
          @pointerdown="start" @pointermove="move" @lostpointercapture="release" @pointerup="release" @pointercancel="release">
          <path d="M280 0 V390 M0 195 H560" stroke="var(--vl-grid)" fill="none" stroke-dasharray="5 5" />
          <path :d="edges" stroke="var(--vl-edge)" stroke-width="1.25" fill="none" />
          <g v-if="step && step.active !== null">
            <path v-for="to in step.newIds" :key="to" :d="'M' + project(points[step.active]) + ' L' + project(points[to])"
              stroke="var(--vl-b)" stroke-width="2.7" />
            <circle :cx="project(points[step.active])[0]" :cy="project(points[step.active])[1]"
              r="14" fill="none" stroke="var(--vl-query)" stroke-width="2.5" />
          </g>
          <path v-for="hit in nearest" :key="'q' + hit.id" :d="'M'+project(point)+' L'+project(points[hit.id])"
            stroke="var(--vl-a)" stroke-width="1.7" fill="none" stroke-dasharray="5 4" />
          <g v-for="id in visible" :key="id" :transform="'translate(' + project(points[id]) + ')'">
            <title>{{ title(id) }} ({{ points[id].join(', ') }})</title>
            <circle v-if="target.has(id)" r="10" stroke="var(--vl-a)" stroke-width="2" fill="none" />
            <circle :r="chosen.has(id) ? 6 : 4.5" :fill="color(id)" />
            <text v-if="chosen.has(id) || target.has(id) || step?.active === id" x="0" y="-14"
              class="point-id" text-anchor="middle">{{ title(id) }}</text>
          </g>
          <g :transform="'translate(' + project(point) + ')'">
            <path d="M0 -11 L11 0 L0 11 L-11 0 Z" fill="var(--vl-query)" stroke="var(--vp-c-bg)" stroke-width="2.5" />
          </g>
        </svg>
      </div>
      <div class="vl-params">
        <div>
          <div class="vl-tag">查询点 · 橙色菱形</div>
          <label v-for="(axis, i) in ['X', 'Y']" :key="axis" class="vl-range">
            {{ axis }}<input type="range" :value="point[i]" :min="i ? -4 : -6" :max="i ? 4 : 6" step="0.1"
              :aria-label="'查询点 ' + axis"
              @input="point = point.map((x, j) => i === j ? Number($event.target.value) : x)">
            <output>{{ point[i].toFixed(1) }}</output>
          </label>
        </div>
        <div>
          <div class="vl-tag">搜索与建图</div>
          <label class="vl-range">K<input v-model.number="k" type="range" min="1" max="8" aria-label="结果数 K"><output>{{ k }}</output></label>
          <label class="vl-range">ef<input v-model.number="width" type="range" :min="k" max="24" aria-label="搜索候选宽度 ef"><output>{{ width }}</output></label>
          <label class="vl-range">M<input v-model.number="m" type="range" min="2" max="5" aria-label="建图邻居数 M"><output>{{ m }}</output></label>
        </div>
        <p class="vl-note">点击图面改变查询。<span class="vl-a">绿圈</span>标出全量前 K 名，绿点是当前候选中的前 K 名，<span class="vl-b">紫点</span>已比较。调 M 会重新建图。</p>
      </div>
    </div>
    <p v-if="invalid" class="vl-note vl-notice" role="status">零向量没有方向，请移动查询点或改用 L1、L2。</p>
    <template v-else>
      <div class="vl-row">
        <div class="vl-switch">
          <button type="button" class="vl-primary" @click="play">{{ playing ? '暂停' : done ? '逐步演示' : '继续播放' }}</button>
          <button type="button" :disabled="index === 0" @click="seek(0)">回到入口</button>
          <button type="button" :disabled="index === 0" @click="seek(index - 1)">上一步</button>
          <button type="button" :disabled="done" @click="seek(index + 1)">下一步</button>
          <button type="button" :disabled="done" @click="seek(end)">看结果</button>
        </div>
        <select v-model.number="time" aria-label="播放速度">
          <option :value="1440">0.5 倍速</option><option :value="720">正常速度</option><option :value="360">2 倍速</option>
        </select>
      </div>
      <label class="step-range">第 {{ level }} 层
        <input type="range" :value="index" min="0" :max="end" aria-label="搜索步骤" @input="seek(Number($event.target.value))">
        {{ index + 1 }} / {{ end + 1 }}
      </label>
      <div class="vl-note" aria-live="polite">{{ frame }} {{ notice }}</div>
      <div class="vl-metrics">
        <div>访问点数<output>{{ step.distinct }} / {{ points.length }}</output></div>
        <div>距离计算<output>{{ step.evaluations }} 次</output></div>
        <div>Recall@{{ k }}<output>{{ done ? round(result.recall * 100, 1) + '%' : '搜索中' }}</output></div>
      </div>
      <div class="hit-lists">
        <div v-for="(list, i) in lists" :key="i">
          <div class="vl-tag">{{ list.title }}</div>
          <div v-for="(hit, rank) in list.items" :key="hit.id" class="hit-row"
            :class="{ different: done && !(i ? target : chosen).has(hit.id) }">
            <span>{{ rank + 1 }}</span><strong>{{ title(hit.id) }}</strong><span>{{ round(hit.distance, 4) }}</span>
          </div>
        </div>
      </div>
      <p class="vl-note">同一个点在不同层会重复计算。访问点数按 ID 去重，距离计算次数包括这些重复比较。全量对照固定为 48 次。</p>
    </template>
  </div>
</template>

<style scoped>
.search-map { touch-action: none; cursor: crosshair; }
.search-map .point-id {
  font-size: 13px;
  font-weight: 700;
  fill: var(--vp-c-text-1);
  stroke: var(--vp-c-bg-soft);
  stroke-width: 4;
  paint-order: stroke;
}
.step-range { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; }
.hit-lists { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.hit-row { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; padding: 5px; border-bottom: 1px solid var(--vp-c-divider); }
.hit-row > span:first-child { color: var(--vp-c-text-2); }
.different { color: var(--vl-query); background: color-mix(in srgb, var(--vl-query) 9%, transparent); }
@container (max-width: 420px) {
  .search-map .point-id { font-size: 19px; }
  .hit-lists { gap: 8px; font-size: 12px; }
  .hit-row { gap: 4px; }
}
</style>
