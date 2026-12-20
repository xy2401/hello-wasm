import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createKernels } from '../docs/.vitepress/theme/components/vector/kernels.mjs'
import { angleArc, normalize, projection } from '../docs/.vitepress/theme/components/vector/projection.mjs'
import { buildHnsw, compareSearch, findMiss, samplePoints } from '../docs/.vitepress/theme/components/vector/hnsw.mjs'

const moduleBytes = name => readFileSync(new URL('../docs/public/experiments/vector/' + name + '.wasm', import.meta.url))
const scalar = moduleBytes('metrics')
const simd = moduleBytes('simd')
const engine = await createKernels(scalar, simd)
function near(a, b, epsilon = 1e-8) {
  assert(Math.abs(a - b) <= epsilon, a + ' does not match ' + b)
}

test('compiled modules handle direction, scale, all three dimensions and zero vectors', () => {
  const a = [3, 4], b = [4, 3]
  const result = engine.describe(a, b)
  assert.equal(result.dot, 24)
  assert.equal(result.simdDot, 24)
  assert.equal(result.normA, 5)
  assert.equal(result.l1, 2)
  near(result.l2, Math.SQRT2)
  near(result.cosine, 0.96)
  near(engine.distance('cosine', a, b), 0.04)
  assert.equal(engine.describe([1, 2, 3], [3, 2, 1]).dot, 10)
  assert.equal(engine.describe(a, [-3, -4]).degrees, 180)
  assert.equal(engine.describe(a, [-4, 3]).degrees, 90)
  assert.equal(engine.describe(a, [6, 8]).degrees, 0)
  near(engine.describe(normalize(a), normalize([6, 8])).l2, 0)
  const zero = engine.describe(a, [0, 0])
  assert.equal(zero.degrees, null)
  assert.equal(zero.cosine, null)
  assert.equal(zero.l2, 5)
  assert.throws(() => engine.distance('cosine', a, [0, 0]))
  assert.throws(() => engine.distance('unknown', a, a))
  assert.equal(normalize([0, 0]), null)
})

test('SIMD reads complete groups and exactly the scalar tail, even at page boundaries', () => {
  assert.equal(engine.simd, true)
  for (const n of [1, 2, 3, 4, 5, 7, 8, 10, 17, 2048, 2051, 8192]) {
    const a = Float32Array.from({ length: n }, (_, i) => i % 19 - 9)
    const b = Float32Array.from({ length: n }, (_, i) => i % 7 - 3)
    const expected = a.reduce((sum, x, i) => sum + x * b[i], 0)
    const result = engine.describe(a, b)
    assert.equal(result.dot, expected)
    assert.equal(result.simdDot, expected)
    near(result.l1, a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0))
    near(result.l2, Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0)))
  }
  const a = Float32Array.from({ length: 2051 }, (_, i) => ((i % 9) + 1) / 10)
  const result = engine.describe(a, new Float32Array(2051).fill(1 / 3))
  assert.notEqual(result.dot, result.simdDot)
  near(result.dot, result.simdDot, 0.001)
})

test('out-of-bounds, malformed input, missing scalar and unsupported SIMD cannot fake a result', async () => {
  for (const v of [[Infinity], [NaN], [1e100], [], new Float32Array(8193)]) {
    assert.throws(() => engine.describe(v, v), RangeError)
  }
  assert.throws(() => engine.describe([1], [1, 2]), RangeError)
  const fallback = await createKernels(scalar, new Uint8Array([1, 2]))
  assert.equal(fallback.simd, false)
  assert.equal(fallback.describe([2], [4]).simdDot, null)
  assert.equal(fallback.describe([2], [4]).dot, 8)
  await assert.rejects(createKernels(new Uint8Array([1, 2]), simd))
})

test('screen drag round-trips to the same point at fixed height, including extreme viewing angles', () => {
  for (const spatial of [false, true]) for (const yaw of [-180, -90, 0, 32, 90, 180]) {
    for (const pitch of [15, 37, 80]) {
      const { project, inverse } = projection(spatial, yaw, pitch)
      for (const p of [[-5, 4, 5], [0, 0, 0], [3, -1, -4]]) {
        const xy = inverse(project(p), p[2])
        near(xy[0], p[0])
        near(xy[1], p[1])
      }
      assert.equal(angleArc([0, 0], [1, 0], project), '')
      assert.equal(angleArc([2, 0], [1, 0], project), '')
      assert.doesNotMatch(angleArc([0, 0, 1], [0, 0, -1], project), /NaN|Infinity/)
    }
  }
})

test('HNSW builds genuine layers and bounds edges, then exposes a reproducible missed neighbor', () => {
  const points = samplePoints()
  assert.deepEqual(points, samplePoints())
  const graph = buildHnsw(points, (a, b) => engine.distance('l2', a, b))
  assert(graph.height >= 2)
  for (const [id, levels] of graph.links.entries()) for (const [level, links] of levels.entries()) {
    assert(links.length <= (level ? graph.m : graph.m * 2))
    assert.equal(links.length, new Set(links).size)
    assert(!links.includes(id))
    assert(links.every(neighbor => graph.links[neighbor].length > level))
  }
  const point = findMiss(graph, 5)
  assert(point)
  const narrow = compareSearch(graph, point, 5, 5)
  const wide = compareSearch(graph, point, 5, 24)
  const target = points.map(([x, y], id) => ({ id, d: Math.hypot(x - point[0], y - point[1]) }))
    .sort((a, b) => a.d - b.d).slice(0, 5).map(p => p.id)
  assert.deepEqual(narrow.exact.map(p => p.id), target)
  assert(narrow.recall < 1)
  assert.deepEqual(wide.ranked.map(p => p.id), target)
  assert.equal(wide.recall, 1)
  assert(wide.evaluations > narrow.evaluations)
  assert.equal(narrow.steps[0].active, graph.entry)
  assert.equal(narrow.steps.at(-1).action, 'done')
  assert.equal(narrow.distinct, new Set(narrow.steps.flatMap(s => s.newIds)).size)
  assert.equal(narrow.evaluations, narrow.steps.flatMap(s => s.newIds).length)
  for (const [i, s] of narrow.steps.entries()) {
    if (i) assert(s.level <= narrow.steps[i - 1].level)
    assert(s.best.length <= (s.level === 0 ? 5 : 1))
    assert(s.best.every(item => s.seen.includes(item.id)))
  }
  assert.throws(() => compareSearch(graph, point, 5, 4))
})

test('each supported metric returns a unique, ordered result for the range of graph controls', () => {
  for (const type of ['l1', 'l2', 'cosine']) for (const m of [2, 3, 4, 5]) {
    const graph = buildHnsw(samplePoints(), (a, b) => engine.distance(type, a, b), m)
    for (const k of [1, 5, 8]) for (const ef of [k, 24]) {
      const { ranked, recall } = compareSearch(graph, [-1, 1], k, ef)
      assert.equal(new Set(ranked.map(p => p.id)).size, k)
      assert(recall >= 0 && recall <= 1)
      for (let i = 1; i < ranked.length; i++) assert(ranked[i - 1].distance <= ranked[i].distance)
    }
  }
})
