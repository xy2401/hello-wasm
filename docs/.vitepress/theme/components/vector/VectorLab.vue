<script setup>
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { withBase } from 'vitepress'
import { loadKernels } from './kernels.mjs'
import GeometryLab from './GeometryLab.vue'
import SearchLab from './SearchLab.vue'
import SimdLab from './SimdLab.vue'
import './vector-lab.css'

const views = [
  { title: '向量与距离', component: GeometryLab },
  { title: 'Top-K 与 HNSW', component: SearchLab },
  { title: 'SIMD 点积', component: SimdLab },
]
const active = ref(0)
const engine = shallowRef(null)
const error = ref('')
let pending
async function start() {
  pending?.abort()
  const request = new AbortController()
  pending = request
  error.value = ''
  try {
    const modules = await loadKernels(withBase('/experiments/vector/'), request.signal)
    if (!request.signal.aborted) engine.value = modules
  } catch (reason) {
    if (!request.signal.aborted) error.value = String(reason.message || reason)
  }
}
onMounted(start)
onBeforeUnmount(() => pending?.abort())
</script>

<template>
  <section class="vector-lab" aria-label="向量实验台">
    <div v-if="error" class="vl-bar" role="alert">
      <span>计算模块加载失败。{{ error }}</span>
      <button type="button" @click="start">重新加载</button>
    </div>
    <div v-else-if="!engine" class="vl-bar" role="status">正在加载本地 WebAssembly 计算模块…</div>
    <template v-else>
      <div class="vl-bar">
        <div class="vl-switch" role="group" aria-label="实验类型">
          <button v-for="(view, i) in views" :key="view.title" type="button"
            :aria-pressed="active === i" @click="active = i">{{ view.title }}</button>
        </div>
        <span class="vl-runtime" role="status">Wasm · {{ engine.simd ? 'SIMD 可用' : '仅标量' }}</span>
      </div>
      <KeepAlive>
        <component :is="views[active].component" :engine="engine" />
      </KeepAlive>
    </template>
  </section>
</template>
