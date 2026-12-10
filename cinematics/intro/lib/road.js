// The winding road: a Catmull-Rom curve through hand-placed points, resampled by arc length. World axes: +x is north,
// y up, so east is +z. "side" is the signed distance from the centre line, positive to the left of the direction of
// travel (the field and the houses), negative to the right (the cliff). Finland drives on the right: the car's lane
// centre is at side = -LANE.
import { noise1 } from './rand.js'

export const ROAD_POINTS = [
  [-900, -40], [-650, 20], [-420, 80], [-220, 40], [-60, -40], [120, -60], [300, 0], [470, 70], [640, 50],
  [820, -30], [1050, -60], [1300, -20], [1600, 40],
]
export const LANE = 1.75 // a lane's centre from the centre line
export const HALF = 3.7 // half the paved width, edge lines included

function catmull(p0, p1, p2, p3, u) {
  const u2 = u * u, u3 = u2 * u
  const f = (a, b, c, d) => .5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3)
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]
}

// the road's height above the field's datum at arc length s: gentle rises and dips
export const roadY = s => 2.4 * Math.sin(s * .0061 + 1) + 1.1 * Math.sin(s * .0163 + 2) + .5

export function makeRoad(pts = ROAD_POINTS, step = .5) {
  const raw = [[...pts[0]]]
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]
    for (let k = 1; k <= 64; k++) raw.push(catmull(p0, p1, p2, p3, k / 64))
  }
  const cum = [0]
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]))
  const length = cum[cum.length - 1], n = Math.floor(length / step) + 1
  const xs = new Float64Array(n), zs = new Float64Array(n)
  for (let i = 0, j = 0; i < n; i++) {
    const s = i * step
    while (j < cum.length - 2 && cum[j + 1] < s) j++
    const f = (s - cum[j]) / (cum[j + 1] - cum[j] || 1)
    xs[i] = raw[j][0] + (raw[j + 1][0] - raw[j][0]) * f
    zs[i] = raw[j][1] + (raw[j + 1][1] - raw[j][1]) * f
  }
  // unit tangents and curvature (1/m, positive turning left), smoothed over a few metres
  const tx = new Float64Array(n), tz = new Float64Array(n), ang = new Float64Array(n), curv = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), dx = xs[b] - xs[a], dz = zs[b] - zs[a], l = Math.hypot(dx, dz)
    tx[i] = dx / l; tz[i] = dz / l; ang[i] = Math.atan2(tz[i], tx[i])
  }
  const W = 8
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - W), b = Math.min(n - 1, i + W)
    let d = ang[b] - ang[a]
    while (d > Math.PI) d -= 2 * Math.PI
    while (d < -Math.PI) d += 2 * Math.PI
    curv[i] = -d / ((b - a) * step) // atan2(z, x) grows turning right (towards +z, east): left turns are positive
  }

  const idx = s => Math.min(n - 1.0001, Math.max(0, s / step))
  const lin = (arr, s) => { const f = idx(s), i = Math.floor(f), t = f - i; return arr[i] + (arr[i + 1] - arr[i]) * t }
  function at(s) {
    const x = lin(xs, s), z = lin(zs, s)
    let hx = lin(tx, s), hz = lin(tz, s)
    const l = Math.hypot(hx, hz); hx /= l; hz /= l
    // left normal of heading (hx, hz) with y up is (hz, -hx)
    return { x, z, y: roadY(s), hx, hz, lx: hz, lz: -hx, curv: lin(curv, s), s }
  }
  // world position at arc length s and side offset (left positive), on the road surface's height
  function point(s, side, lift = 0) {
    const p = at(s)
    return [p.x + p.lx * side, p.y + lift, p.z + p.lz * side]
  }
  // nearest arc length and signed side for a world point (x, z): a coarse scan, then a local refinement
  const COARSE = Math.max(1, Math.round(4 / step))
  function nearest(x, z, hint = -1) {
    let bi = 0, bd = Infinity
    const lo = hint >= 0 ? Math.max(0, hint - 400) : 0, hi = hint >= 0 ? Math.min(n, hint + 400) : n
    for (let i = lo; i < hi; i += COARSE) { const d = (xs[i] - x) ** 2 + (zs[i] - z) ** 2; if (d < bd) { bd = d; bi = i } }
    for (let i = Math.max(0, bi - COARSE); i < Math.min(n, bi + COARSE + 1); i++) {
      const d = (xs[i] - x) ** 2 + (zs[i] - z) ** 2
      if (d < bd) { bd = d; bi = i }
    }
    const side = (x - xs[bi]) * tz[bi] - (z - zs[bi]) * tx[bi]
    return { s: bi * step, side, i: bi, dist: Math.sqrt(bd) }
  }
  return { length, step, n, xs, zs, at, point, nearest }
}

// how high the cliff on the right stands above the road at arc length s
export const cliffH = s => 11 + 5 * noise1(s / 90, 3) + 2.5 * noise1(s / 31, 4)
// the field's own height (left side, far from the road): long, low swells
export const fieldY = (x, z) => .9 * Math.sin(x * .011 + z * .004) + .6 * Math.sin(z * .017 - x * .006) - .4
