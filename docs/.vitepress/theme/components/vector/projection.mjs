export const axes = ['X', 'Y', 'Z']
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
export const round = (value, digits = 3) => value === null ? '未定义' : String(Number(value.toFixed(digits)))
export const normalize = v => {
  const norm = Math.hypot(...v)
  return norm > 0 ? v.map(x => x / norm) : null
}

// Orthographic projection. To drag in 3D, intersect the cursor ray with the
// plane at the endpoint's current height. A non-zero pitch keeps it invertible.
export function projection(spatial, yaw, pitch, maxZ = 5) {
  const a = spatial ? yaw * Math.PI / 180 : 0
  const b = spatial ? pitch * Math.PI / 180 : Math.PI / 2
  const c = Math.cos(a), s = Math.sin(a), h = Math.sin(b), zScale = spatial ? Math.cos(b) : 0
  const extent = 5 * (Math.abs(c) + Math.abs(s)) * h + maxZ * zScale
  const scale = spatial ? Math.min(28, 165 / extent) : 32
  const project = ([x, y, z = 0]) => [
    280 + scale * (c * x - s * y),
    195 - scale * (h * (s * x + c * y) + zScale * z),
  ]
  const inverse = ([x, y], z = 0) => {
    const u = (x - 280) / scale
    const v = ((195 - y) / scale - zScale * z) / h
    return [c * u + s * v, -s * u + c * v]
  }
  return { project, inverse }
}

export function pointerPosition(svg, event) {
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse())
  return [point.x, point.y]
}

// Sample the great-circle arc in the plane spanned by the two vectors.
export function angleArc(u, v, project) {
  const a = normalize([...u, 0].slice(0, 3)), b = normalize([...v, 0].slice(0, 3))
  if (!a || !b) return ''
  const dot = clamp(a.reduce((sum, x, i) => sum + x * b[i], 0), -1, 1)
  if (dot > 1 - 1e-12) return ''
  const other = b.map((x, i) => x - dot * a[i])
  const tangent = Math.hypot(...other) > 1e-9 ? normalize(other) : normalize([-a[1], a[0], 0]) ?? [1, 0, 0]
  const angle = Math.acos(dot)
  const points = Array.from({ length: 33 }, (_, i) => {
    const t = angle * i / 32
    return project(a.map((x, j) => 1.35 * (Math.cos(t) * x + Math.sin(t) * tangent[j])))
  })
  return 'M280 195 L' + points.join(' L') + ' Z'
}
