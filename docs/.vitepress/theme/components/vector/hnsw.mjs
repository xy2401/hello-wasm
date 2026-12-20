// Small deterministic HNSW demonstration. The bounded candidate and result
// queues are sorted arrays so that every step can be inspected. Connect to the
// nearest M neighbors on insertion (no diversity heuristic or quantization).
function randomSource(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function samplePoints(seed = 21) {
  const random = randomSource(seed)
  const points = []
  while (points.length < 48) {
    const point = [(random() - 0.5) * 12, (random() - 0.5) * 8]
    if (Math.hypot(...point) < 0.35) continue
    if (points.some(([x, y]) => Math.hypot(x - point[0], y - point[1]) < 0.69)) continue
    points.push(point.map(n => Number(n.toFixed(2))))
  }
  return points
}

const byDistance = (a, b) => a.distance - b.distance || a.id - b.id
const ids = items => items.map(item => item.id)

function searchLayer(graph, query, entries, level, ef, record) {
  const { points, links, distance } = graph
  const visited = new Set(entries)
  const rank = id => ({ id, distance: distance(query, points[id]) })
  const queue = entries.map(rank).sort(byDistance)
  const best = queue.slice(0, ef)
  function emit(action, active, newIds) {
    if (record) record({ action, active, level, seen: [...visited], newIds, best: best.slice(), queue: ids(queue) })
  }
  emit('enter', best[0].id, [...entries])
  while (queue.length) {
    const next = queue.shift()
    if (best.length === ef && next.distance > best.at(-1).distance) break
    const added = []
    for (const id of links[next.id][level]) {
      if (visited.has(id)) continue
      visited.add(id)
      added.push(id)
      const hit = rank(id)
      if (best.length < ef || byDistance(hit, best.at(-1)) < 0) {
        queue.push(hit)
        best.push(hit)
        best.sort(byDistance)
        if (best.length > ef) best.pop()
      }
    }
    queue.sort(byDistance)
    emit('expand', next.id, added)
  }
  return best
}

export function buildHnsw(points, distance, m = 3, seed = 12) {
  if (!points.length || !Number.isInteger(m) || m < 2) throw new RangeError('图参数无效')
  const random = randomSource(seed)
  const graph = { points, distance, m, links: [], entry: -1, height: -1 }
  const { links } = graph
  for (const [id, point] of points.entries()) {
    const height = Math.min(4, Math.floor(-Math.log(1 - random()) / Math.log(m)))
    links.push(Array.from({ length: height + 1 }, () => []))
    let entries = [graph.entry]
    for (let level = graph.height; level > height; level--) {
      entries = ids(searchLayer(graph, point, entries, level, 1))
    }
    for (let level = Math.min(height, graph.height); level >= 0; level--) {
      const best = searchLayer(graph, point, entries, level, 18)
      links[id][level] = ids(best.slice(0, m))
      const limit = level === 0 ? 2 * m : m
      for (const neighbor of links[id][level]) {
        const back = links[neighbor][level]
        back.push(id)
        if (back.length <= limit) continue
        const d = j => distance(points[neighbor], points[j])
        back.sort((a, b) => d(a) - d(b) || a - b)
        back.length = limit
      }
      entries = ids(best)
    }
    if (height > graph.height) {
      graph.entry = id
      graph.height = height
    }
  }
  return graph
}

export function compareSearch(graph, query, k, ef) {
  const { points, distance, entry, height } = graph
  if (!Number.isInteger(k) || !Number.isInteger(ef) || k < 1 || k > points.length || ef < k) {
    throw new RangeError('ef 必须大于或等于 K')
  }
  const exact = points.map((point, id) => ({ id, distance: distance(query, point) }))
    .sort(byDistance).slice(0, k)
  const target = new Set(ids(exact))
  const steps = [], visited = new Set()
  let evaluations = 0
  const record = step => {
    for (const id of step.newIds) visited.add(id)
    evaluations += step.newIds.length
    steps.push({ ...step, distinct: visited.size, evaluations })
  }
  let entries = [entry]
  for (let level = height; level > 0; level--) {
    entries = ids(searchLayer(graph, query, entries, level, 1, record))
  }
  const ranked = searchLayer(graph, query, entries, 0, ef, record).slice(0, k)
  const recall = ranked.filter(hit => target.has(hit.id)).length / k
  steps.push({ ...steps.at(-1), best: ranked, action: 'done', active: null, queue: [], newIds: [] })
  return { steps, exact, ranked, recall, evaluations, distinct: visited.size }
}

// Search a grid for a real failure of narrow search. No answer or chosen ID
// is hard-coded, and the comparison repeats against the same graph.
export function findMiss(graph, k) {
  let example = null
  for (let x = -5; x <= 5; x++) {
    for (let y = -3; y <= 3; y++) {
      const point = [x + 0.3, y + 0.2]
      if (compareSearch(graph, point, k, k).recall < 1 &&
          compareSearch(graph, point, k, 24).recall === 1) {
        // Prefer an example whose query marker does not hide a neighbor.
        if (graph.points.every(([px, py]) => Math.hypot(px - point[0], py - point[1]) > 0.55)) return point
        example ??= point
      }
    }
  }
  return example
}
