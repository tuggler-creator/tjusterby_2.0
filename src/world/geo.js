// Geometry helpers shared by the 3D world: map units are used directly as world units,
// map x -> world x, map y -> world z (north is -z), heights in world y.

export const BOARD = { x0: -80, x1: 1120, z0: -80, z1: 880 } // must match scripts/osm-import.py
// The simplified map (src/simple/, issue #136) is a bigger board drawn with the same road code: it sets the board's
// rectangle once, before anything is built (the old board's world is never built on the same page). BW, BD and CENTER
// below stay the old board's.
export function setBoard(r) { Object.assign(BOARD, { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 }) }
export const BW = BOARD.x1 - BOARD.x0, BD = BOARD.z1 - BOARD.z0
export const CENTER = [(BOARD.x0 + BOARD.x1) / 2, (BOARD.z0 + BOARD.z1) / 2]

export function rng(seed) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  const r = () => (s = s * 16807 % 2147483647) / 2147483647
  r.range = (a, b) => a + (b - a) * r()
  r.pick = a => a[Math.floor(r() * a.length)]
  r.int = (a, b) => Math.floor(a + (b - a + 1) * r())
  return r
}

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v
export const lerp = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

// ---------- 2D noise (Perlin) ----------
export function makeNoise(seed) {
  const r = rng(seed), p = new Uint8Array(512), perm = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1));[perm[i], perm[j]] = [perm[j], perm[i]] }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255]
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10)
  const grad = (h, x, y) => { const u = h & 1 ? x : -x, v = h & 2 ? y : -y; return h & 4 ? u + v * .5 : u * .5 + v }
  const noise = (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255
    const u = fade(xf), v = fade(yf)
    const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1]
    return lerp(lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u), lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u), v)
  }
  noise.fbm = (x, y, oct = 4) => {
    let a = 0, amp = .5, f = 1
    for (let i = 0; i < oct; i++) { a += noise(x * f, y * f) * amp; f *= 2.03; amp *= .5 }
    return a
  }
  return noise
}

// ---------- curves ----------
// Uniform Catmull-Rom through the points (same curve as the old SVG map), sampled about every `step` units.
export function sampleCurve(pts, step = 2, closed = false) {
  const n = pts.length, out = []
  const get = i => closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2)
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    const m = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step))
    for (let k = 0; k < m; k++) {
      const t = k / m, it = 1 - t
      const a = it * it * it, b = 3 * it * it * t, c = 3 * it * t * t, d = t * t * t
      out.push([a * p1[0] + b * c1[0] + c * c2[0] + d * p2[0], a * p1[1] + b * c1[1] + c * c2[1] + d * p2[1]])
    }
  }
  if (!closed) out.push([...pts[n - 1]])
  return out
}

// Keep the longest run of points that stays inside the board (with a margin).
export function clipToBoard(P, m = 1) {
  let best = [], cur = []
  const inside = ([x, z]) => x >= BOARD.x0 + m && x <= BOARD.x1 - m && z >= BOARD.z0 + m && z <= BOARD.z1 - m
  for (const p of P) {
    if (inside(p)) cur.push(p)
    else { if (cur.length > best.length) best = cur; cur = [] }
  }
  return cur.length > best.length ? cur : best
}

// Slice a sampled polyline between the samples nearest to a and b (reversed if needed).
export function slicePolyline(P, a, b) {
  const near = q => { let bi = 0, bd = 1e18; P.forEach((p, i) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d < bd) { bd = d; bi = i } }); return bi }
  const i = near(a), j = near(b)
  return i <= j ? P.slice(i, j + 1) : P.slice(j, i + 1).reverse()
}

// Points where two polylines cross.
export function crossings(A, B) {
  const out = []
  for (let i = 1; i < A.length; i++) {
    const [ax, az] = A[i - 1], [bx, bz] = A[i]
    for (let j = 1; j < B.length; j++) {
      const [cx, cz] = B[j - 1], [dx, dz] = B[j]
      const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx)
      if (!den) continue
      const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push([ax + t * (bx - ax), az + t * (bz - az)])
    }
  }
  return out
}
// Where two polylines meet: the midpoint of their closest pair of points.
export function meet(A, B) {
  let best = 1e18, p = A[0]
  for (const a of A) for (const b of B) {
    const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
    if (d < best) { best = d; p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
  }
  return p
}

// ---------- polygons and distances ----------
export function inPoly(x, y, P) {
  let c = false
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c
  }
  return c
}
export function dSeg(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy
  const t = clamp(l ? ((x - a[0]) * dx + (y - a[1]) * dy) / l : 0, 0, 1)
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)
}
export function dLine(x, y, P) { let m = 1e9; for (let i = 1; i < P.length; i++) m = Math.min(m, dSeg(x, y, P[i - 1], P[i])); return m }

// A 2D path with heights and arc length, for vehicles, ribbons and lines along it.
export class Path {
  constructor(P2, heightAt) {
    const n = P2.length
    this.n = n
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n); this.s = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      this.x[i] = P2[i][0]; this.z[i] = P2[i][1]; this.y[i] = heightAt ? heightAt(P2[i][0], P2[i][1]) : 0
      if (i) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1])
    }
    this.len = this.s[n - 1]
  }
  index(s) {
    let lo = 0, hi = this.n - 1
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m }
    return lo
  }
  // writes position into out (array [x,y,z]) for arc length s (clamped)
  at(s, out = [0, 0, 0]) {
    s = clamp(s, 0, this.len)
    const i = this.index(s), j = Math.min(i + 1, this.n - 1), d = this.s[j] - this.s[i], t = d > 0 ? (s - this.s[i]) / d : 0
    out[0] = lerp(this.x[i], this.x[j], t); out[1] = lerp(this.y[i], this.y[j], t); out[2] = lerp(this.z[i], this.z[j], t)
    return out
  }
  // unit direction (dx, dz) averaged over a window around s
  dir(s, w = 3, out = [0, 0]) {
    const a = this.at(s - w, _a), b = this.at(s + w, _b)
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1
    out[0] = dx / l; out[1] = dz / l
    return out
  }
  // point at s shifted sideways (to the right of travel direction) by off
  side(s, off, out = [0, 0, 0]) {
    this.at(s, out)
    const d = this.dir(s, 3, _d)
    out[0] += -d[1] * off; out[2] += d[0] * off
    return out
  }
}
const _a = [0, 0, 0], _b = [0, 0, 0], _d = [0, 0]
