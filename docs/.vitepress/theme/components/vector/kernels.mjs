// Both modules read the same binary32 data. The scalar reference sums in
// binary64, whereas SIMD uses binary32 for products, accumulation and tails.
export async function createKernels(scalarBytes, simdBytes) {
  const { instance } = await WebAssembly.instantiate(scalarBytes)
  const scalar = instance.exports
  const memory = scalar.memory
  const simd = simdBytes && WebAssembly.validate(simdBytes)
    ? (await WebAssembly.instantiate(simdBytes, { env: { memory } })).instance.exports
    : null
  const buffer = new Float32Array(memory.buffer)
  const half = buffer.length / 2
  const offset = half * Float32Array.BYTES_PER_ELEMENT

  function write(a, b) {
    if (!a.length || a.length !== b.length || a.length > half) throw new RangeError('向量长度不一致或超出内存范围')
    buffer.set(a, 0)
    buffer.set(b, half)
    for (let i = 0; i < a.length; i++) {
      if (!Number.isFinite(buffer[i]) || !Number.isFinite(buffer[half + i])) {
        throw new RangeError('坐标必须能表示为有限的 float32')
      }
    }
    return a.length
  }

  function angle(n, dot) {
    const length = Math.sqrt(scalar.dot(0, 0, n) * scalar.dot(offset, offset, n))
    return length ? Math.max(-1, Math.min(1, dot / length)) : null
  }

  return {
    simd: Boolean(simd),
    describe(a, b) {
      const n = write(a, b)
      const dot = scalar.dot(0, offset, n)
      const cosine = angle(n, dot)
      return {
        dot, cosine, simdDot: simd?.dot(0, offset, n) ?? null,
        degrees: cosine === null ? null : Math.acos(cosine) * 180 / Math.PI,
        l1: scalar.l1(0, offset, n), l2: scalar.l2(0, offset, n),
        normA: Math.sqrt(scalar.dot(0, 0, n)), normB: Math.sqrt(scalar.dot(offset, offset, n)),
      }
    },
    distance(metric, a, b) {
      const n = write(a, b)
      if (metric === 'l1' || metric === 'l2') return scalar[metric](0, offset, n)
      if (metric !== 'cosine') throw new RangeError('未知度量')
      const cosine = angle(n, scalar.dot(0, offset, n))
      if (cosine === null) throw new RangeError('零向量没有方向')
      return 1 - cosine
    },
  }
}

export async function loadKernels(base, signal) {
  async function fetchModule(name) {
    const response = await fetch(base + name + '.wasm', { signal })
    if (!response.ok) throw new Error(name + ' HTTP ' + response.status)
    return response.arrayBuffer()
  }
  const [scalar, simd] = await Promise.all([fetchModule('metrics'), fetchModule('simd')])
  return createKernels(scalar, simd)
}
