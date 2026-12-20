<script setup>
import { computed, ref, watch } from 'vue'
import { round } from './projection.mjs'

const props = defineProps({ engine: { type: Object, required: true } })
const lengths = [3, 4, 5, 8, 10, 17, 2048, 2051]
const length = ref(10)
const decimals = ref(false)
const groups = computed(() => Math.floor(length.value / 4))
const group = ref(2)
watch(length, () => { group.value = Math.max(1, Math.min(2, groups.value)) })
const input = computed(() => {
  const a = Float32Array.from({ length: length.value }, (_, i) => decimals.value ? ((i % 9) + 1) / 10 : i + 1)
  const b = new Float32Array(length.value).fill(decimals.value ? 1 / 3 : 1)
  return { a, b, result: props.engine.describe(a, b) }
})

// Trace the four lane accumulators independently for display. Result values
// come from the two compiled modules, never from this JavaScript trace.
const lanes = computed(() => {
  const { a, b } = input.value
  const acc = new Float32Array(4)
  const snapshots = []
  for (let i = 0; i < groups.value * 4; i++) {
    const lane = i % 4, prev = acc[lane]
    const product = Math.fround(a[i] * b[i])
    acc[lane] = Math.fround(prev + product)
    if (Math.floor(i / 4) + 1 === group.value) {
      snapshots.push({ lane, i, a: a[i], b: b[i], prev, product, sum: acc[lane] })
    }
  }
  const reduction = Math.fround(Math.fround(acc[0] + acc[1]) + Math.fround(acc[2] + acc[3]))
  const tail = []
  let total = reduction
  for (let i = groups.value * 4; i < length.value; i++) {
    const product = Math.fround(a[i] * b[i])
    tail.push(product)
    total = Math.fround(total + product)
  }
  return { snapshots, reduction, total, tail, acc: Array.from(acc) }
})
const values = computed(() => input.value.result)
const format = x => round(x, 5)
</script>

<template>
  <div class="vl-body">
    <div class="vl-row">
      <label>维度
        <select v-model.number="length" aria-label="SIMD 维度">
          <option v-for="n in lengths" :key="n" :value="n">{{ n }}</option>
        </select>
      </label>
      <div class="vl-switch">
        <button type="button" :aria-pressed="!decimals" @click="decimals = false">连续整数</button>
        <button type="button" :aria-pressed="decimals" @click="decimals = true">小数舍入</button>
      </div>
    </div>
    <p class="vl-note">{{ decimals ? 'A 循环取 0.1 至 0.9，B 的每一项都是 1/3。两个输入都先存成 float32。' :
      'A 从 1 递增至所选维度，B 的每一项都是 1。点积等于 A 的各项之和。' }}</p>
    <div class="vl-row">
      <strong>{{ length }} 个坐标 = {{ groups }} 组 × 4 通道 + {{ length % 4 }} 个尾项</strong>
      <div v-if="groups > 1" class="vl-switch">
        <button type="button" :disabled="group <= 1" @click="group--">上一组</button>
        <button type="button" :disabled="group >= groups" @click="group++">下一组</button>
      </div>
    </div>
    <template v-if="groups">
      <label v-if="groups > 1" class="vl-range">查看第几组
        <input v-model.number="group" type="range" min="1" :max="groups" aria-label="选择 SIMD 分组">
        <output>{{ group }}</output>
      </label>
      <div class="simd-lanes">
        <div v-for="item in lanes.snapshots" :key="item.lane" class="lane">
          <strong>通道 {{ item.lane }}</strong><small>下标 {{ item.i }}</small>
          <div>{{ format(item.a) }} × {{ format(item.b) }}</div>
          <div>+ {{ format(item.prev) }}</div>
          <output>{{ format(item.sum) }}</output>
        </div>
      </div>
      <p class="vl-note">每个通道只累加相同位置的乘积。上面展示第 {{ group }} 组，下面将全部 {{ groups }} 组算完后再归约。</p>
    </template>
    <p v-else class="vl-note vl-notice">坐标不足四个，跳过整组读取。所有乘积都走标量尾部。</p>
    <div class="simd-total">
      <div>四通道归约　{{ lanes.acc.map(format).join(' + ') }} ≈ <strong>{{ format(lanes.reduction) }}</strong></div>
      <div v-if="lanes.tail.length">加上尾项　{{ format(lanes.reduction) }} + {{ lanes.tail.map(format).join(' + ') }} ≈ <strong>{{ format(lanes.total) }}</strong></div>
      <div v-else>没有剩余坐标。</div>
    </div>
    <div class="vl-metrics">
      <div>标量 f64 累加<output>{{ round(values.dot, 8) }}</output></div>
      <div>SIMD f32 累加<output>{{ values.simdDot === null ? '未执行' : round(values.simdDot, 8) }}</output></div>
      <div>绝对误差<output>{{ values.simdDot === null ? '—' : Number(Math.abs(values.dot - values.simdDot).toPrecision(4)) }}</output></div>
    </div>
    <p v-if="!engine.simd" class="vl-note vl-notice">此浏览器没有通过 SIMD 模块校验。上方通道只展示运算过程，实际只执行标量模块。</p>
    <p v-else-if="values.simdDot !== lanes.total" role="alert" class="vl-notice">通道推演与实际 SIMD 输出不一致。</p>
    <p v-else class="vl-note">通道推演与 Wasm SIMD 结果一致。两份模块共享输入，乘法精度与加法顺序不同，结果可能有微小差异。</p>
  </div>
</template>

<style scoped>
.simd-lanes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.lane { display: grid; gap: 4px; text-align: center; background: var(--vp-c-brand-soft); padding: 12px 5px; border-radius: 10px; }
.lane:nth-child(even) { background: color-mix(in srgb, var(--vl-b) 10%, transparent); }
.lane strong { color: var(--vl-a); }
.lane:nth-child(even) strong { color: var(--vl-b); }
.lane small { color: var(--vp-c-text-2); }
.lane output { border-top: 1px solid var(--vl-edge); padding-top: 5px; font-weight: 650; }
.simd-total { background: var(--vp-c-bg-soft); padding: 12px 14px; border-radius: 10px; overflow-wrap: anywhere; }
@container (max-width: 540px) {
  .simd-lanes { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
