// Plane geometry for the simplified map's import (issue #136): lines as arrays of [x, z]. No IO.

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const lenOf = P => { let s = 0; for (let i = 1; i < P.length; i++) s += dist(P[i - 1], P[i]); return s }
export const mid = (a, b, t = .5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
export const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l] }

// the point at arc length s
export function pointAt(P, s) {
  if (s <= 0) return [...P[0]]
  let acc = 0
  for (let i = 1; i < P.length; i++) {
    const l = dist(P[i - 1], P[i])
    if (acc + l >= s) return mid(P[i - 1], P[i], l ? (s - acc) / l : 0)
    acc += l
  }
  return [...P[P.length - 1]]
}
// the direction of travel at arc length s (from about `span` either side)
export function dirAt(P, s, span = 1.5) {
  const L = lenOf(P), a = pointAt(P, Math.max(0, s - span)), b = pointAt(P, Math.min(L, s + span))
  return unit(b[0] - a[0], b[1] - a[1])
}
// points every `step` or a little less, the ends kept
export function resample(P, step) {
  const L = lenOf(P), n = Math.max(1, Math.ceil(L / step - 1e-9)), out = []
  for (let k = 0; k <= n; k++) out.push(pointAt(P, L * k / n))
  out[0] = [...P[0]]; out[n] = [...P[P.length - 1]]
  return out
}
// the nearest point of a line to p: { q, i (its piece's first point), u, d, s (arc length) }
export function nearestOn(P, p) {
  let best = null, s = 0
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, l = Math.sqrt(l2)
    const u = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0
    const q = [a[0] + dx * u, a[1] + dz * u], d = dist(p, q)
    if (!best || d < best.d) best = { q, i, u, d, s: s + l * u }
    s += l
  }
  return best ?? { q: [...P[0]], i: 0, u: 0, d: dist(p, P[0]), s: 0 }
}
// a line cut at arc length s: [up to s, from s]
export function cutAt(P, s) {
  let acc = 0
  for (let i = 1; i < P.length; i++) {
    const l = dist(P[i - 1], P[i])
    if (acc + l >= s) {
      const q = mid(P[i - 1], P[i], l ? (s - acc) / l : 0)
      const A = P.slice(0, i), B = P.slice(i)
      if (dist(A[A.length - 1], q) > 1e-6) A.push(q); else A[A.length - 1] = q
      if (dist(B[0], q) > 1e-6) B.unshift(q); else B[0] = q
      return [A, B]
    }
    acc += l
  }
  return [P.slice(), [P[P.length - 1]]]
}
// Douglas-Peucker
export function simplify(P, tol) {
  if (P.length < 3) return P.slice()
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1
  const stack = [[0, P.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop(), a = P[i], b = P[j], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz)
    let bi = -1, bd = tol
    for (let k = i + 1; k < j; k++) {
      const d = l ? Math.abs((P[k][0] - a[0]) * dz - (P[k][1] - a[1]) * dx) / l : dist(P[k], a)
      if (d > bd) { bd = d; bi = k }
    }
    if (bi > 0) { keep[bi] = 1; stack.push([i, bi], [bi, j]) }
  }
  return P.filter((_, k) => keep[k])
}
// Chaikin's corner cutting, the ends kept: each pass rounds every corner off a quarter of the way along its two sides
export function chaikin(P, passes = 3) {
  let Q = P
  for (let n = 0; n < passes && Q.length > 2; n++) {
    const out = [Q[0]]
    for (let i = 0; i < Q.length - 1; i++) {
      const a = Q[i], b = Q[i + 1]
      if (i > 0) out.push(mid(a, b, .25))
      if (i < Q.length - 2) out.push(mid(a, b, .75))
    }
    out.push(Q[Q.length - 1])
    Q = out
  }
  return Q
}
// where two pieces a-b and c-d cross: [t along a-b, u along c-d], or null
export function crossPieces(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx
  if (Math.abs(den) < 1e-12) return null
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null
}
// the angle between two directions, 0 to pi
export const angleBetween = (u, v) => Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])))

// A grid of pieces of lines for nearness queries: add(key, P) puts every piece of line P under key, near(x, z, r)
// gives the [key, i] of the pieces that may lie within r of (x, z)
export function pieceGrid(C = 8) {
  const cells = new Map(), k = (i, j) => i * 100003 + j
  return {
    add(key, P) {
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1]
        for (let cj = Math.floor(Math.min(a[1], b[1]) / C); cj <= Math.floor(Math.max(a[1], b[1]) / C); cj++)
          for (let ci = Math.floor(Math.min(a[0], b[0]) / C); ci <= Math.floor(Math.max(a[0], b[0]) / C); ci++) {
            const c = k(ci, cj)
            if (!cells.has(c)) cells.set(c, [])
            cells.get(c).push([key, i])
          }
      }
    },
    near(x, z, r) {
      const out = [], seen = new Set()
      for (let cj = Math.floor((z - r) / C); cj <= Math.floor((z + r) / C); cj++) for (let ci = Math.floor((x - r) / C); ci <= Math.floor((x + r) / C); ci++)
        for (const e of cells.get(k(ci, cj)) ?? []) { const s = e[0] + ':' + e[1]; if (!seen.has(s)) { seen.add(s); out.push(e) } }
      return out
    },
  }
}
// the distance from p to piece a-b, and the nearest point's place along it (0 to 1)
export function pieceDist(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz
  const u = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0
  return { d: Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dz * u), u }
}
