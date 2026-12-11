// The board's car parks on the simplified map (issue #152): Kungsporten's lot, Snigel's pumps and Hax Bil & Plåt's
// yard, which the road cars, the commuters and the raggare drive into (world/traffic.js parks). On the board each hangs
// off the dead end of a short road of its own (data.js r14, r23, r12); here each gets that road again, from its lot's
// way in out to the nearest real street, so the board's lots (land.js KUNGS_LOT, …) work on this map unchanged, only
// on the new road. No DOM, no three.js.
import { KUNGS_LOT, KUNGS_MEET, SNIGEL_PUMPS, SNIGEL_MEET, SNIGEL_TANK, HAX_GARAGE, SITES, along } from '../world/land.js'
import { buildRoad, nearestOn, TYPES, dist, unit, segsAt } from '../world/roadgraph.js'

// each lot's road: its name (Swedish: the street's name in the hover tips), the lots on it, its dead end and a point
// further out along it in the lot's frame (as the board's road runs: r14, r23, r12), and its type (roadgraph TYPES).
// site, face, rect: the place (land.js SITES) that fitSite may move and turn to fit its lot (rect: [x0, x1, z0, z1] in its
// frame) on this map's streets (Kungsporten stays with its stores, which the import placed). ring: its road is a new arm of
// the roundabout nearest it (fitRing), out of the ring's widest gap between the arms there, as Snigel's on K194
export const SPURS = [
  { name: 'Kungsportens parkering', lots: [KUNGS_LOT, KUNGS_MEET], at: (x, z) => KUNGS_LOT.at(x, z), end: [17.04, 8], out: [27.67, 3.08], type: 'vag' },
  { name: 'Snigels infart', lots: [SNIGEL_PUMPS, SNIGEL_MEET], at: (x, z) => SNIGEL_PUMPS.at(x, z), end: [9.29, 2.24], out: [15.14, .78], type: 'vag', ring: true, site: 'snigel', face: 'snigelFace', rect: [SNIGEL_TANK.lot[0], SNIGEL_TANK.lot[1], SNIGEL_TANK.lot[2], SNIGEL_TANK.lot[3]] },
  // (Biltema: no lot for the road cars, only its own road in, the dump trucks' coffee stop. Its car park, sites.js
  // biltema, runs over the end of the road, from -15 to 18 across and -12 to 20 deep, the shed at the back)
  { name: 'Biltemas infart', lots: [], at: (x, z) => along(SITES.biltema, SITES.biltemaA, x, z), end: [-1, 18], out: [-1, 30], type: 'vag', site: 'biltema', face: 'biltemaA', rect: [-15, 18.2, -12, 20] },
  { name: 'Hax gård', lots: [HAX_GARAGE], at: (x, z) => HAX_GARAGE.at(x, z), end: [12.03, 0], out: [32.43, 0], type: 'grus', site: 'haxGarage', face: 'haxGarageA', rect: [-13, 13, -9.5, 9.5] },
]
// how far out a road may run to meet a street, and how long it runs straight out of its lot before it bends
const REACH = 140, STRAIGHT = 12
// how far a fitted site's road keeps from the streets' ends (junctions, roundabouts: their ring runs out to about 10)
export const JUNCTION_CLEAR = 18

// the nearest point on a street (not the motorway nor a ramp) to p: { seg, at, d }
function streetNear(N, p, skip = new Set()) {
  let best = null
  for (const s of Object.values(N.segs)) {
    if (TYPES[s.type]?.kind !== 'road' || skip.has(s.id)) continue
    const n = nearestOn(s.pts, p)
    if (!best || n.d < best.d) best = { seg: s.id, at: n.q, d: n.d }
  }
  return best
}

// Lay each lot's road on N (before the streets are built from it): from the lot's way in straight out the way the
// board's road leaves it, on to the street it meets; or, when none lies that way (or that would not do: too sharp a
// corner), out STRAIGHT and round to the nearest street, or straight to it. env: roadgraph's (ground, water). Returns [{ name, lots, end: [x, z], line }] for the ones laid.
export function layLots(N, env = {}, spurs = SPURS) {
  const out = []
  for (const sp of spurs) {
    const E = sp.at(...sp.end), O = sp.at(...sp.out), d = unit(O[0] - E[0], O[1] - E[1])
    // (straight out: the first street within its half width of the way)
    let hit = null
    for (let t = 2; t <= REACH && !hit; t += 1) {
      const p = [E[0] + d[0] * t, E[1] + d[1] * t], s = streetNear(N, p)
      if (s && s.d < (TYPES[N.segs[s.seg].type]?.w ?? 5) / 2) hit = s
    }
    const tries = []
    if (hit) tries.push([{ seg: hit.seg, at: hit.at }, null])
    const near = streetNear(N, [E[0] + d[0] * STRAIGHT, E[1] + d[1] * STRAIGHT])
    if (near && dist(near.at, E) < REACH) tries.push([{ seg: near.seg, at: near.at }, [E[0] + d[0] * STRAIGHT * 1.5, E[1] + d[1] * STRAIGHT * 1.5]], [{ seg: near.seg, at: near.at }, null])
    for (const [a, via] of tries) {
      try {
        const res = buildRoad(N, sp.type, a, { at: E }, via, env, sp.name)
        out.push({ name: sp.name, lots: sp.lots, end: E, line: res.segs.flatMap(id => N.segs[id].pts.map(p => [p[0], p[1]])) })
        break
      } catch { /* (the next way, or none) */ }
    }
  }
  return out
}

// All of it, as the map is built (before its streets are): Snigel's and Hax's places fitted to the streets (each lot
// clear of them, on land inside the board, rect, its road straight out to one; SITES and game, places.json's, moved
// with them), then each lot on its own road, one by one, each fitted with the roads before it on the network. Returns
// layLots's list.
export function layAll(N, { rect, natural = () => 0, water = () => false, game = null, again = null }) {
  const on = (x, z) => x > rect.x0 + 4 && x < rect.x1 - 4 && z > rect.z0 + 4 && z < rect.z1 - 4 && !water(x, z), laid = []
  for (const sp of SPURS) {
    // (again: a first run's list, the places as it fitted them; each road laid the same way, nothing moved)
    const was = again?.find(l => l.name === sp.name)
    if (again) {
      const rb = was?.ring && ringNear(N, SITES[sp.site]), l = rb && layRingArm(N, sp, rb, { ground: natural })
      if (l) laid.push(l); else laid.push(...layLots(N, { ground: natural }, [sp]))
      continue
    }
    // (on a roundabout: fitted round its ring, its road laid out of the ring; else as below, when none near fits)
    const rb = sp.ring && sp.site && ringNear(N, SITES[sp.site])
    const fr = rb && fitRing({ rect: sp.rect, end: sp.end, out: sp.out }, rb, pointsOf(N), { ok: on, ground: natural })
    if (fr) {
      SITES[sp.site] = [fr.x, fr.z]; SITES[sp.face] = fr.a; if (game?.[sp.site]) game[sp.site] = [fr.x, fr.z]
      const l = layRingArm(N, sp, rb, { ground: natural })
      if (l) { laid.push(l); continue }
    }
    if (sp.site) {
      const f = fitSite({ x0: SITES[sp.site][0], z0: SITES[sp.site][1], a0: SITES[sp.face], rect: sp.rect, end: sp.end, out: sp.out }, pointsOf(N), { ok: on, ground: natural })
      if (f) { SITES[sp.site] = [f.x, f.z]; SITES[sp.face] = f.a; if (game?.[sp.site]) game[sp.site] = [f.x, f.z] }
    }
    laid.push(...layLots(N, { ground: natural }, [sp]))
  }
  return laid
}

// how far under a roundabout's ring its arms run (as roadnet.js's RING_IN on the board)
export const RING_IN = 1.5
// Every road into a roundabout on N run on in under its ring to RING_IN inside its edge, as the board's are (roadnet.js
// ringArms): the map's import stops them at the edge, which left a sliver of ground between road and ring. In place.
export function tuckRingArms(N, under = RING_IN) {
  for (const sg of Object.values(N.segs)) for (const end of [0, 1]) {
    const n = N.nodes[end ? sg.b : sg.a]
    if (n?.kind !== 'ring') continue
    const P = sg.pts, q = end ? P[P.length - 1] : P[0], d = Math.hypot(q[0] - n.x, q[1] - n.z), r = n.ring.ro - under
    if (d <= r + .05) continue
    const p = [n.x + (q[0] - n.x) / d * r, n.z + (q[1] - n.z) / d * r, q[2]]
    if (end) P.push(p); else P.unshift(p)
  }
  return N
}
// the roundabout (N's ring node) within reach of p: { id, at, ro, arms: [the way each arm leaves the ring, radians] }
export function ringNear(N, p, reach = 120) {
  let best = null
  for (const n of Object.values(N.nodes)) {
    if (n.kind !== 'ring') continue
    const d = Math.hypot(n.x - p[0], n.z - p[1])
    if (d > reach || (best && d >= best.d)) continue
    const arms = segsAt(N, n.id).map(sg => {
      const P = sg.a === n.id ? sg.pts : sg.pts.slice().reverse(), q = P.find(q => Math.hypot(q[0] - n.x, q[1] - n.z) > n.ring.ro + 3) ?? P[P.length - 1]
      return Math.atan2(q[1] - n.z, q[0] - n.x)
    })
    best = { id: n.id, at: [n.x, n.z], ro: n.ring.ro, arms, d }
  }
  return best
}
const angGap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

// A pose for a site whose road is a new arm of roundabout rb (ringNear's): { x, z, a, dir, len } where its lot lies on no
// street, water nor slope (as fitSite), its road runs straight out of the ring at angle dir, at least 'apart' from every
// other arm, len from the ring's middle to its end, clear of every street on the way. The way out nearest the middle of
// the widest gap between the arms wins, then the shortest road; null when none fits.
export function fitRing({ rect, end, out }, rb, roads, { ok = () => true, ground = () => 0, clear = 3, slope = 4, apart = Math.PI / 4, len = [16, 40], step = Math.PI / 36 } = {}) {
  const fits = lotFits(rect, roads, { ok, ground, clear, slope })
  // (the widest gap: its middle)
  const arms = rb.arms.slice().sort((a, b) => a - b)
  let mid = 0, wide = -1
  arms.forEach((a, i) => { const b = i + 1 < arms.length ? arms[i + 1] : arms[0] + Math.PI * 2; if (b - a > wide) { wide = b - a; mid = (a + b) / 2 } })
  if (!arms.length) wide = Math.PI * 2
  const ls = [end[0], end[1]], lo = [out[0] - end[0], out[1] - end[1]], la = Math.atan2(lo[1], lo[0])
  for (let k = 0; k * step <= Math.PI; k++) for (const dir of k ? [mid + k * step, mid - k * step] : [mid]) {
    if (arms.some(a => angGap(a, dir) < apart)) continue
    const u = [Math.cos(dir), Math.sin(dir)]
    for (let L = len[0]; L <= len[1]; L += 2) {
      // (its way out, end to out, points back at the ring: along turns (lx, lz) by -a)
      const a = la - Math.atan2(-u[1], -u[0]), E = [rb.at[0] + u[0] * L, rb.at[1] + u[1] * L]
      const c = Math.cos(a), sn = Math.sin(a), x = E[0] - (ls[0] * c + ls[1] * sn), z = E[1] - (-ls[0] * sn + ls[1] * c)
      if (!fits.lot(x, z, a)) continue
      // (the road: clear of every street between the ring's edge and its end)
      let clearWay = true
      for (let t = rb.ro + 2; t <= L && clearWay; t += 1) { const px = rb.at[0] + u[0] * t, pz = rb.at[1] + u[1] * t; if (fits.roadAt(px, pz, 1) >= 0 || !ok(px, pz)) clearWay = false }
      if (clearWay) return { x, z, a, dir, len: L }
    }
  }
  return null
}

// Lay sp's road (on a ring: fitRing has put its site) from roundabout rb's middle out to its lot's way in, its first
// points cut back to RING_IN under the ring as the other arms'. Returns layLots's entry, or null when it can't be laid.
export function layRingArm(N, sp, rb, env = {}) {
  const E = sp.at(...sp.end)
  try {
    const res = buildRoad(N, sp.type, { node: rb.id }, { at: E }, null, env, sp.name)
    for (const id of res.segs) {
      const sg = N.segs[id]
      if (sg.a !== rb.id && sg.b !== rb.id) continue
      const P = sg.a === rb.id ? sg.pts : sg.pts.slice().reverse(), r = rb.ro - RING_IN
      const k = P.findIndex(q => Math.hypot(q[0] - rb.at[0], q[1] - rb.at[1]) > r)
      if (k > 0) {
        const q = P[k], d = Math.hypot(q[0] - rb.at[0], q[1] - rb.at[1]), y = P[k][2]
        const cut = [[rb.at[0] + (q[0] - rb.at[0]) / d * r, rb.at[1] + (q[1] - rb.at[1]) / d * r, y], ...P.slice(k)]
        sg.pts = sg.a === rb.id ? cut : cut.reverse()
      }
    }
    return { name: sp.name, lots: sp.lots, end: E, ring: rb.id, line: res.segs.flatMap(id => N.segs[id].pts.map(p => [p[0], p[1]])) }
  } catch { return null }
}

// The lots on the streets as built (L.roads): each lot (a copy of the board's) on the road whose dead end is its
// road's end. Returns { parks: the map's car parks (with bays for the road cars), meets: [[place, lot]] for the raggare }
export function parksOn(roads, laid) {
  const parks = [], meets = []
  for (const l of laid) {
    const r = roads.find(q => [q.line[0], q.line[q.line.length - 1]].some(p => dist(p, l.end) < 1))
    if (!r) continue
    for (const lot of l.lots) {
      const L = { ...lot, road: r.id }
      if (lot.free) parks.push(L)
      if (lot.bays) meets.push([lot === KUNGS_MEET ? 'kungsporten' : 'snigel', L])
    }
  }
  return { parks, meets }
}

// For fitSite and fitRing: lot(x, z, a), whether a site's lot (rect, in its frame) at that pose lies on land (ok), clear
// of every street by 'clear' and no more than 'slope' up or down over it; roadAt(x, z, r), the street point nearest (x, z)
// within r past its half width (its index in roads, or -1)
function lotFits(rect, roads, { ok, ground, clear, slope }) {
  const C = 16, grid = new Map(), key = (i, j) => i * 65536 + j
  roads.forEach((p, k) => { const kk = key(Math.floor(p[0] / C), Math.floor(p[1] / C)); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(k) })
  const roadAt = (x, z, r) => {
    let best = -1, bd = Infinity
    for (let i = Math.floor((x - r - 8) / C); i <= Math.floor((x + r + 8) / C); i++) for (let j = Math.floor((z - r - 8) / C); j <= Math.floor((z + r + 8) / C); j++) {
      for (const k of grid.get(key(i, j)) ?? []) { const p = roads[k], d = Math.hypot(p[0] - x, p[1] - z) - p[2]; if (d < r && d < bd) { bd = d; best = k } }
    }
    return best
  }
  const [rx0, rx1, rz0, rz1] = rect, samples = []
  for (let u = rx0; u <= rx1 + .01; u += Math.min(4, (rx1 - rx0) / 2)) for (let v = rz0; v <= rz1 + .01; v += Math.min(4, (rz1 - rz0) / 2)) samples.push([u, v])
  const lot = (x, z, a) => {
    let lo = Infinity, hi = -Infinity
    for (const [u, v] of samples) {
      const p = along([x, z], a, u, v)
      if (!ok(p[0], p[1]) || roadAt(p[0], p[1], clear) >= 0) return false
      const y = ground(p[0], p[1]); lo = Math.min(lo, y); hi = Math.max(hi, y)
      if (hi - lo > slope) return false
    }
    return true
  }
  return { lot, roadAt }
}

// A pose for a site that fits its lot on this map: { x, z, a } (a as rotation.y) near (x0, z0), the nearest of those
// where the lot (rect, in its frame, 'clear' units round it) lies on no street, water nor slope (ok(x, z): land; ground:
// the height; no more than 'slope' up or down over it), and its road, straight out from its end the way out points, meets
// a street (not the motorway) between reach[0] and reach[1] out, not at a slant nor within gap of a street's end (a junction, a roundabout) on the way. roads: [[x, z, half width, kind], …]
// (pointsOf). Keeps a's turn as it is where that fits; null when nothing near does.
export function fitSite({ x0, z0, a0, rect, end, out }, roads, { ok = () => true, ground = () => 0, clear = 3, slope = 4, reach = [8, 50], search = 90, step = 5, gap = JUNCTION_CLEAR } = {}) {
  const { lot, roadAt } = lotFits(rect, roads, { ok, ground, clear, slope })
  // (the streets' ends: junctions and roundabouts, whose rings are not among the points yet, and dead ends)
  const ends = roads.filter(p => p[5] === 0), nearEnd = (x, z) => ends.some(p => Math.hypot(p[0] - x, p[1] - z) < gap)
  const fits = (x, z, a) => {
    if (!lot(x, z, a)) return false
    // its road: straight out from its end, clear of every street until it meets one, square enough to it
    const E = along([x, z], a, ...end), O = along([x, z], a, ...out), l = Math.hypot(O[0] - E[0], O[1] - E[1]), d = [(O[0] - E[0]) / l, (O[1] - E[1]) / l]
    for (let t = 1; t <= reach[1]; t += 1) {
      const px = E[0] + d[0] * t, pz = E[1] + d[1] * t, k = roadAt(px, pz, 0)
      // (never through nor past a junction: a roundabout's ring is not in the points, so its middle looks clear)
      if (nearEnd(px, pz)) return false
      if (k < 0) { if (!ok(px, pz)) return false; continue }
      // (a street, not the motorway nor a ramp, met well clear of its junctions: roadgraph keeps them MIN_SEG apart)
      if (t < reach[0] || roads[k][3] !== 'road' || roads[k][5] < gap) return false
      // (the street's way there: from its neighbouring points)
      const q = roads[k], n = roads[k + 1]?.[4] === q[4] ? roads[k + 1] : roads[k - 1], tx = n[0] - q[0], tz = n[1] - q[1], tl = Math.hypot(tx, tz) || 1
      return Math.abs(d[0] * tz - d[1] * tx) / tl > .6
    }
    return false
  }
  let best = null
  for (let r = 0; r <= search; r += step) {
    const n = r ? Math.ceil(2 * Math.PI * r / step) : 1
    for (let k = 0; k < n; k++) {
      const x = x0 + r * Math.cos(2 * Math.PI * k / n), z = z0 + r * Math.sin(2 * Math.PI * k / n)
      for (let da = 0; da < Math.PI * 2; da += Math.PI / 24) {
        const a = a0 + da, cost = r + Math.min(da, 2 * Math.PI - da) * 10
        if (best && cost >= best.cost) continue
        if (fits(x, z, a)) best = { x, z, a, cost }
      }
    }
    if (best && best.cost <= r) break
  }
  return best && { x: best.x, z: best.z, a: best.a }
}
// the streets' points for fitSite, from N: [x, z, half width, kind, segment, how far along it from its nearer end]
export const pointsOf = N => Object.values(N.segs).flatMap(s => {
  const P = s.pts, acc = [0]
  for (let i = 1; i < P.length; i++) acc.push(acc[i - 1] + dist(P[i], P[i - 1]))
  const L = acc[acc.length - 1]
  return P.map((p, i) => [p[0], p[1], (TYPES[s.type]?.w ?? 5) / 2, TYPES[s.type]?.kind ?? 'road', s.id, Math.min(acc[i], L - acc[i])])
})

// is (x, z) within r of one of the lots' roads (laid: layLots's)? (the houses keep off them)
export const nearLots = (laid, x, z, r) => laid.some(l => nearestOn(l.line, [x, z]).d < r)

// is (x, z) on a fitted site's lot (rect, m units round it, at the site as it stands now: SITES)?
export const onLots = (x, z, m = 0, spurs = SPURS) => spurs.some(sp => {
  if (!sp.rect) return false
  // (the point in the site's frame: along's inverse, from its origin and a unit step along x)
  const o = sp.at(0, 0), ux = sp.at(1, 0), dx = ux[0] - o[0], dz = ux[1] - o[1], px = x - o[0], pz = z - o[1]
  const u = px * dx + pz * dz, v = -px * dz + pz * dx, [x0, x1, z0, z1] = sp.rect
  return u > x0 - m && u < x1 + m && v > z0 - m && v < z1 + m
})
// points over the fitted sites' lots, every 8 units (the trees keep off them)
export const lotPoints = (spurs = SPURS) => spurs.filter(sp => sp.rect).flatMap(sp => {
  const out = [], [x0, x1, z0, z1] = sp.rect
  for (let u = x0; u <= x1 + 4; u += 8) for (let v = z0; v <= z1 + 4; v += 8) { const [x, z] = sp.at(Math.min(u, x1), Math.min(v, z1)); out.push({ x, z, w: 12, d: 12 }) }
  return out
})
