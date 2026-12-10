// The road network's layer (roadmesh.js) with its signs, cones and vehicle routes; Östbanan (double track, built progressively), bridges, catenary, signs, routes.
import * as THREE from 'three'
import { AIR } from '../data.js'
import { BOARD, rng, sampleCurve, clipToBoard, slicePolyline, meet, Path, dLine, lerp, smooth, clamp } from './geo.js'
import { part, merge, box, cyl, cone, MAT, mesh, instanced, signMesh } from './kit.js'
import { createRoadLayer, samplesOf, extrude, runsOf, clear, bridges, trimToBoard, bridgeMaterial } from './roadmesh.js'
import { BAY, SITES, DC_SPOTS, DEPOT_LOT, depotAt, SCHAKT_YARD, SCHAKT_A, schaktAt, SNIGEL_TANK, snigelAt, BUS_ST, busStAt, HAULS, HAUL_ROOM, haulEnd, TIPS, tipEnd, ROAD_UP } from './land.js'

function ballastTexture() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128
  const g = cv.getContext('2d'), r = rng(12)
  g.fillStyle = '#8a8378'; g.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 1600; i++) { g.fillStyle = r.pick(['#6f695f', '#a19a8e', '#7d766b', '#5f5a52', '#b0a99c']); g.fillRect(r() * 128, r() * 128, r.range(1, 3), r.range(1, 3)) }
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function buildRoads(L, scene) {
  // the road network itself, drawn segment by segment and node by node (roadmesh.js)
  const group = new THREE.Group()
  const layer = createRoadLayer(L, group)
  // each street's line as far as the board's edge: what the vehicle routes follow
  const out = {}
  // (a map street the player has cut: the whole of it, as it was, L.net.street; the vehicles are not drawn on the gaps)
  const lines = () => { for (const k in out) delete out[k]; for (const r of L.roads) out[r.id] = clipToBoard(r.line, .2); for (const id of L.net.cut ?? []) out[id] = clipToBoard(L.net.street(id).line, .2) }
  lines()
  scene.add(group)

  // where a road is cut off (Borgnäsvägen for the airport, the road into Hammars when it floods): traffic cones across
  // the end of what is left (the stub's end where the cut-off part began), and a barrier
  const cones = {}
  for (const [id, gone] of [['r19', 'r20'], ['r21', 'r22']]) {
    const S = L.net.street(id)?.line, G = L.net.street(gone)?.line
    if (!S || !G) continue
    // from the stub's end where the cut-off part began, inwards
    const dEnd = p => Math.min(...[G[0], G.at(-1)].map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))
    const P = dEnd(S[0]) <= dEnd(S.at(-1)) ? S : [...S].reverse()
    const grp = new THREE.Group()
    const [a, b] = [P[0], P[2] ?? P[1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-d[1], d[0]]
    const at = (along, across) => [a[0] + d[0] * along + n[0] * across, a[1] + d[1] * along + n[1] * across]
    const coneGeo = merge([part(cone(.45, 1.1, 10), 0xff6a1a), part(cyl(.47, .47, .18, 10), 0xf4f4f2, { y: .45 }), part(box(1.1, .12, 1.1), 0x222222)])
    const items = []
    for (const k of [-2.6, -1.3, 0, 1.3, 2.6]) { const [x, z] = at(3 + Math.abs(k) * .4, k); items.push({ x, y: L.roadY(x, z, id) + .05, z }) }
    grp.add(instanced(coneGeo, MAT.vc, items))
    const [bx, bz] = at(1.2, 0), ry = -Math.atan2(n[1], n[0])
    const barrier = mesh(merge([part(box(.2, 1.1, .2), 0x777777, { x: -2.6 }), part(box(.2, 1.1, .2), 0x777777, { x: 2.6 }),
      ...[-2.25, -1.35, -.45, .45, 1.35, 2.25].map((x, i) => part(box(.9, .45, .12), i % 2 ? 0xffffff : 0xd63f2e, { x, y: .9 }))]))
    barrier.position.set(bx, L.roadY(bx, bz, id), bz); barrier.rotation.y = ry
    grp.add(barrier)
    grp.visible = false
    scene.add(grp)
    cones[id] = grp
  }

  // road signs
  const sign = (text, x, z, a, opts, w = 8, h = 4) => {
    const g = new THREE.Group()
    const s = signMesh(text, w, h, { w: 256, h: 128, double: true, ...opts })
    s.position.y = 4.4
    g.add(s, mesh(merge([part(box(.35, 4.4, .35), 0x777777, { x: -w / 2 + 1 }), part(box(.35, 4.4, .35), 0x777777, { x: w / 2 - 1 })])))
    g.position.set(x, L.height(x, z), z); g.rotation.y = a
    scene.add(g)
  }
  const shield = { bg: '#127a3e', fg: '#fff', font: '700 64px Rubik, sans-serif', border: '#fff' }
  const place = { bg: '#1d5fa8', fg: '#fff', font: '700 42px Rubik, sans-serif', border: '#fff' }
  for (const s of L.signs) {
    if (s.kind === 'e18') sign(s.text, s.x, s.z, s.a, shield, 6, 3.4)
    else sign(s.text, s.x, s.z, s.a, place)
  }

  // vehicle routes
  const routes = {}
  const track = (a, b) => {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4))
    return Array.from({ length: n + 1 }, (_, i) => [lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)])
  }
  // The join of two road pieces in a route (pts from j on are the second's): where it turns by more than a little, the
  // points within FILLET of the corner either side (no more than half of either piece) give way to a curve through it,
  // a quadratic Bézier with the corner as its control point. Only between roads, ramps and haul tracks (ROUND): the E18's lanes are
  // laid out already, and rings and lots have their own shapes
  const FILLET = 6, ROUND = new Set([...Object.keys(out).filter(id => id !== 'e18'), 'field'])
  const fillet = (pts, lane, ids, j) => {
    const C = pts[j - 1], N = pts[j]
    if (Math.hypot(N[0] - C[0], N[1] - C[1]) > 4) return
    // back along the first piece, on along the second, each as far as r (and the index there)
    const walk = (from, step, stop, r) => {
      let d = 0, i = from
      while (i + step !== stop && pts[i + step] && ids[i + step] === ids[from] && d + Math.hypot(pts[i + step][0] - pts[i][0], pts[i + step][1] - pts[i][1]) <= r) { d += Math.hypot(pts[i + step][0] - pts[i][0], pts[i + step][1] - pts[i][1]); i += step }
      return [i, d]
    }
    const lenOf = (from, step) => { let d = 0, i = from; while (pts[i + step] && ids[i + step] === ids[from]) { d += Math.hypot(pts[i + step][0] - pts[i][0], pts[i + step][1] - pts[i][1]); i += step } return d }
    // (wider round a sharp turn: by up to half again as it turns back on itself, so the truck keeps to its lane through it)
    const turnCos = (() => { const P0 = pts[Math.max(0, j - 3)], P2 = pts[Math.min(pts.length - 1, j + 2)], ux = C[0] - P0[0], uz = C[1] - P0[1], vx = P2[0] - N[0], vz = P2[1] - N[1]; return (ux * vx + uz * vz) / ((Math.hypot(ux, uz) * Math.hypot(vx, vz)) || 1) })()
    const r = Math.min(FILLET * (1 + .5 * Math.max(0, -turnCos)), lenOf(j - 1, -1) / 2, lenOf(j, 1) / 2)
    if (r < 1.5) return
    const [a] = walk(j - 1, -1, -1, r), [b] = walk(j, 1, pts.length, r)
    const A = pts[a], B = pts[b]
    const u = [C[0] - A[0], C[1] - A[1]], v = [B[0] - C[0], B[1] - C[1]], lu = Math.hypot(...u), lv = Math.hypot(...v)
    const cos = (u[0] * v[0] + u[1] * v[1]) / (lu * lv)
    if (lu < .5 || lv < .5 || cos > .985) return
    // (round a hairpin, or a short tight curve, the lane closes in towards the middle at its apex: offset further than
    // the curve's radius there, it would loop)
    // (only past 120°: at an ordinary sharp corner it keeps its lane, not swinging in across the middle of the road)
    const rho = Math.min(lu, lv) * (1 + cos) * .5, keep = Math.min(clamp((cos + 1) / .5, 0, 1), rho / (Math.max(Math.abs(lane[a]), Math.abs(lane[b])) + .4))
    const m = Math.max(3, Math.ceil((lu + lv) / 1)), arc = [], aLane = [], aIds = []
    for (let i = 1; i < m; i++) {
      const t = i / m, w0 = (1 - t) * (1 - t), w1 = 2 * t * (1 - t), w2 = t * t
      arc.push([w0 * A[0] + w1 * C[0] + w2 * B[0], w0 * A[1] + w1 * C[1] + w2 * B[1]])
      aLane.push(lerp(lane[a], lane[b], t) * (1 - (1 - keep) * Math.sin(Math.PI * t))); aIds.push(t < .5 ? ids[a] : ids[b])
    }
    pts.splice(a + 1, b - a - 1, ...arc); lane.splice(a + 1, b - a - 1, ...aLane); ids.splice(a + 1, b - a - 1, ...aIds)
  }
  const LAID = new Set(['e18', 'ring'])
  const laneOf = (P, lane) => s => {
    const i = P.index(s), j = Math.min(i + 1, P.n - 1), d = P.s[j] - P.s[i]
    return d > 0 ? lerp(lane[i], lane[j], clamp((s - P.s[i]) / d, 0, 1)) : lane[i]
  }
  // the lane a road's traffic keeps to (roadgraph.js TYPES: the cars drive it in traffic.js): a piece given the ordinary
  // road lane (ROAD_LANE) drives its own road's, so the fleets share one line with the cars wherever they go
  const ROAD_LANE = 1.3, laneOn = (id, ln) => ln === ROAD_LANE ? L.net?.graph?.roads?.[id]?.lane ?? ln : ln
  const route = (pieces) => {
    const pts = [], lane = [], ids = []
    // ln: the lane offset (or a function of the point: the buses into a stop's bay and out); from / to: a lane to ease in
    // from at the piece's start, or out to at its end
    for (const [id, a, b, ln0, from, to] of pieces) {
      const ln = id === 'e18' ? ln0 : laneOn(id, ln0)
      // 'field': a straight haul track from a to b, off the roads (to a building site)
      // a.pts: explicit points
      let P = a?.pts ?? (id === 'field' ? track(a, b) : a ? slicePolyline(out[id], a, b) : out[id])
      // where one road's piece runs on past the start of the next (into a junction, beyond the other road's middle),
      // cut it back, and the next's start likewise, so the turn doesn't double back on itself in a little loop
      if (pts.length > 1 && P.length > 1) {
        const back = (p, q, r) => (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1]) < 0
        while (pts.length > 2 && back(pts.at(-2), pts.at(-1), P[0])) { pts.pop(); lane.pop(); ids.pop() }
        let k = 0
        while (k < P.length - 2 && back(pts.at(-1), P[k], P[k + 1])) k++
        if (k) P = P.slice(k)
      }
      const n = P.length
      const lanes = P.map((p, i) => {
        let v = typeof ln === 'function' ? ln(p) : ln
        if (from != null) v = lerp(from, v, smooth(0, 14, i))
        if (to != null) v = lerp(to, v, smooth(0, 14, n - 1 - i))
        return v
      })
      // (on the E18 the lane counts from its middle, out to a ramp's merge lane: laid out in it here, so a ramp's end
      // joins it where it is, not by way of the middle, a jump back and forth the truck would loop round)
      if (id === 'e18') P = P.map((p, i) => {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, v = lanes[i]
        const q = [p[0] - (b[1] - a[1]) / l * v, p[1] + (b[0] - a[0]) / l * v]
        if (p.y != null) q.y = p.y
        return q
      })
      // (a turn from one road onto another: rounded, so the truck swings round a curve, not about a corner)
      const j0 = pts.length
      P.forEach((p, i) => { pts.push(p); lane.push(id === 'e18' ? 0 : lanes[i]); ids.push(id) })
      if (j0 > 1 && ROUND.has(ids[j0 - 1]) && ROUND.has(id)) fillet(pts, lane, ids, j0)
    }
    // smooth lane changes at the joins, but not into or out of the E18 or a roundabout (LAID): their lanes are laid out in
    // the points already (lane 0), so blending them with a road's would swing a truck across the carriageway
    const sm = lane.map((_, i) => {
      let s = 0, n = 0
      for (let k = -6; k <= 6; k++) { const v = lane[i + k]; if (v !== undefined && (ids[i + k] === ids[i] || (!LAID.has(ids[i]) && !LAID.has(ids[i + k])))) { s += v; n++ } }
      return s / n
    })
    // each piece at its own road's height (the trucks climb the ramp onto the E18 viaduct at Kullo)
    const path = new Path(pts, null)
    for (let i = 0; i < pts.length; i++) path.y[i] = ids[i] === 'field' ? L.height(pts[i][0], pts[i][1]) + .1 : pts[i].y ?? L.roadY(pts[i][0], pts[i][1], ids[i])
    // ('lot': on the asphalt of a car park, pts carry their y)
    path.lane = sm
    // (the lane drawn straight from one point's to the next's: where a road's lane meets a roundabout's laid-out way, no
    // step sideways)
    path.laneAt = laneOf(path, sm)
    path.ids = ids
    return path
  }
  // Roundabouts: a road that ends in one, cut where it reaches the ring (`in`: running towards the ring; `out`: away)
  const toRing = (rb, id) => {
    const [cx, cz] = rb.at, d = p => Math.hypot(p[0] - cx, p[1] - cz), P = d(out[id][0]) < d(out[id].at(-1)) ? out[id].slice().reverse() : out[id]
    const k = P.findIndex(p => d(p) < rb.ro + 1.5)
    return k < 0 ? P : P.slice(0, Math.max(1, k))
  }
  // (the background traffic drives on L.net.graph: traffic.js)
  // Turning loops off the road (L.loops: Lovisa's rubbish trucks at Valkom): the way into one from its
  // road to its stop, and out from the stop back to the road (pieces for route: 'loopin', 'loopout'), on the ground, or
  // the road's height where they are on it. And for the paths that use them: P.blink, where a vehicle shows its indicators
  // ([s0, s1, side], -1 left, 1 right: into a loop on the left a left turn, out of it a right; the other way round for one
  // on the right), P.giveWay, where they give way (vehicles.js: turning out of a loop onto the road, and across it into
  // one on the left), and P.cost (slowIn): slower in the loops
  const loopY = (lp, P) => P.map(p => {
    const g = Math.max(L.height(p[0], p[1]), L.groundY ? L.groundY(p[0], p[1]) : -Infinity) + .2
    return Object.assign([p[0], p[1]], { y: L.roadD(p[0], p[1]) < .3 ? Math.max(L.roadY(p[0], p[1], lp.id), g - .05) : g })
  })
  const loopIn = lp => ['loopin', { pts: loopY(lp, lp.inn) }, null, 1.3], loopOut = lp => ['loopout', { pts: loopY(lp, lp.out) }, null, 1.3]
  const loopWays = (P, from, to) => {
    const o1 = from ? P.s[P.ids.lastIndexOf('loopout')] : null, i0 = to ? P.s[P.ids.indexOf('loopin')] : null
    P.blink = [...(from ? [[o1 - 14, o1 + 6, from.left ? 1 : -1]] : []), ...(to ? [[i0 - 26, i0 + 9, to.left ? -1 : 1]] : [])]
    P.giveWay = [...(from ? [[o1 - 10, ...from.Q]] : []), ...(to?.left ? [[i0 - 1, ...to.Q]] : [])]
    return slowIn(P, 3)
  }
  // slow in the loops: there they cover a unit of the way in k times as long (P.cost: the clock's length of the way,
  // and inv: how far along it is at a clock length), easing to and from that over 14 units
  const slowIn = (P, k) => {
    const at = []; for (let i = 0; i < P.n; i++) if (P.ids[i] === 'loopin' || P.ids[i] === 'loopout') at.push(P.s[i])
    if (!at.length) return P
    const c = new Float32Array(P.n)
    for (let i = 1, j = 0; i < P.n; i++) {
      while (j < at.length - 1 && at[j + 1] <= P.s[i]) j++
      const d = Math.min(...[at[j], at[j + 1]].filter(q => q != null).map(q => Math.abs(q - P.s[i])))
      c[i] = c[i - 1] + (P.s[i] - P.s[i - 1]) * (1 + (k - 1) * (1 - smooth(0, 14, d)))
    }
    P.cost = {
      len: c[P.n - 1],
      inv: x => { let lo = 0, hi = P.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= x) lo = m; else hi = m } return P.s[lo] + (P.s[hi] - P.s[lo]) * clamp((x - c[lo]) / ((c[hi] - c[lo]) || 1), 0, 1) },
    }
    return P
  }
  // a bus line's stops (at: the points on the road it stops beside, in order): P.stops, where it stands and for how long
  // (BUS_DWELL seconds), slower for BUS_SLOW units either side, and slow in a car park ('lot') and round a roundabout;
  // P.blink, its indicators (right into the bay, left out of it); and P.pull, where it pulls out of a bay (with its
  // indicator on: the cars coming up behind it stop and let it out, vehicles.js)
  const BUS_DWELL = 5, BUS_SLOW = 26, BUS_V = 20
  const busWays = (P, at) => {
    const near = q => { let bi = 0, bd = 1e9; for (let i = 0; i < P.n; i++) { const d = Math.hypot(P.x[i] - q[0], P.z[i] - q[1]); if (d < bd) { bd = d; bi = i } } return P.s[bi] }
    const ss = at.map(near), span = BAY.L + BAY.T
    P.blink = ss.flatMap(s => [[s - span - 6, s - .3, 1], [s + .01, s + span - 4, -1]])
    P.pull = ss.map(s => [s, s + span - 4])
    // the clock: slower near each stop and in a car park (k times as long a unit, easing over BUS_SLOW), and standing at it
    const slow = []; for (let i = 0; i < P.n; i++) if (P.ids[i] === 'lot') slow.push(P.s[i])
    const c = new Float32Array(P.n), k = 3.5
    for (let i = 1; i < P.n; i++) {
      const d = P.ids[i] === 'ring' ? 10 : Math.min(...ss.map(s => Math.abs(s - P.s[i])), ...slow.map(s => Math.abs(s - P.s[i])))
      c[i] = c[i - 1] + (P.s[i] - P.s[i - 1]) * (1 + (k - 1) * (1 - smooth(0, BUS_SLOW, d)))
    }
    const base = x => { let lo = 0, hi = P.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= x) lo = m; else hi = m } return P.s[lo] + (P.s[hi] - P.s[lo]) * clamp((x - c[lo]) / ((c[hi] - c[lo]) || 1), 0, 1) }
    const cAt = s => { let i = 0; while (i < P.n - 1 && P.s[i + 1] <= s) i++; return c[i] + (c[Math.min(P.n - 1, i + 1)] - c[i]) * clamp((s - P.s[i]) / ((P.s[i + 1] - P.s[i]) || 1), 0, 1) }
    const D = BUS_DWELL * BUS_V, starts = ss.map((s, j) => cAt(s) + j * D)
    P.stops = ss
    P.cost = {
      len: c[P.n - 1] + ss.length * D,
      inv: x => { for (let j = 0; j < ss.length; j++) { if (x < starts[j]) return base(x - j * D); if (x <= starts[j] + D) return ss[j] } return base(x - ss.length * D) },
      // seconds left standing at a stop, at clock x (0 when not at one), and which stop
      left: x => { for (let j = 0; j < ss.length; j++) if (x >= starts[j] && x <= starts[j] + D) return [(starts[j] + D - x) / BUS_V, j]; return null },
    }
    return P
  }
  const LP = L.loops
  // Lovisa's rubbish trucks (vehicles.sopbil): onto the board from Borgå at the west end of Stora Strandvägen (r0), down
  // Valkomvägen (r2) and round the loop at Valkom to tip beside the heaps (`unload`), and back off the board the same way
  if (LP.valkom && out.r0 && out.r2) {
    const r0r2 = meet(out.r0, out.r2), west = out.r0[0][0] < out.r0.at(-1)[0] ? out.r0[0] : out.r0.at(-1)
    routes.sopbil = Object.assign(loopWays(route([['r0', west, r0r2, 1.3], ['r2', r0r2, LP.valkom.road, 1.3], loopIn(LP.valkom)]), null, LP.valkom), { edgeIn: true })
    routes.sopbilHem = Object.assign(loopWays(route([loopOut(LP.valkom), ['r2', LP.valkom.road, r0r2, 1.3], ['r0', r0r2, west, 1.3]]), LP.valkom, null), { edgeOut: true, unload: 8 })
  }
  // the rest only drives on the main map; L.map.routes, if a map has it, adds its own (from the route builder)
  if (L.map.id !== 'main') { Object.assign(routes, L.map.routes?.(route, out) ?? {}); return { routes, pave() {}, haulRoads() {}, tips() {} } }
  // trucks: from the depot up the Sköldvik road and along the E18 past Borgå; buses: Tjusterby to Borgå on the old road
  const r1Jn = meet(out.r1, out.r0)
  // out by the on-ramp towards Borgå, home by the off-ramp for traffic from Borgå (under the viaduct to the depot)
  const R = Object.fromEntries(L.ramps.map(r => [r.id, r]))
  const RAMP_END = L.rampEnd // where a ramp's merge lane ends, out from the E18's middle
  // they leave the board where the E18 does, to the north-east, and come back on there (edgeOut / edgeIn: vehicles.js
  // shrinks them out of sight at the edge)
  const ne = out.e18[0]
  // Kullo åkeri's lot (DEPOT_LOT): one way in and one way out for each bay, a tanker to a bay (vehicles.js shuttle). In
  // from the Sköldvik road up the rear aisle and forward into the bay; out by the front aisle and the south one
  const D = DEPOT_LOT, lotY = L.height(...SITES.depot) + .2
  const lot = corners => ({ pts: corners.slice(1).flatMap((q, k) => track(depotAt(...corners[k]), depotAt(...q)).slice(k ? 1 : 0)).map(p => Object.assign(p, { y: lotY })) })
  const lotIn = depotAt(D.rear, D.slab[3] + 7), lotOut = depotAt(D.out, D.slab[3] + 7), bx = (D.x[0] + D.x[1]) / 2
  const bays = Array.from({ length: D.bays }, (_, i) => D.z0 - i * D.w)
  const fromBay = bz => ['lot', lot([[bx, bz], [D.front, bz], [D.front, D.south], [D.out, D.south], [D.out, D.slab[3] + 2]]), null, 0]
  const toBay = bz => ['lot', lot([[D.rear, D.slab[3] + 2], [D.rear, bz], [bx, bz]]), null, 0]
  // round a roundabout's ring (rb) from road a's end to road b's, anticlockwise seen from above (the angle falls), as the
  // cars go: a piece for route. From a road's end back to the same one: all the way round, to turn back
  const LANE = 1.3
  const ringWay = rb => {
    const [cx, cz] = rb.at, rl = (rb.ro + rb.ri) / 2, ang = p => Math.atan2(p[1] - cz, p[0] - cx), ry = rb.y ?? L.height(cx, cz)
    return (a, b) => {
      // (a and b, where the roads meet the ring, are on their middles: in and out in the lane on the right, LANE out
      // from it, so the way in and the way out of an arm keep apart, and the roads' own lanes run straight on into them)
      const side = (p, dx, dz) => { const l = Math.hypot(dx, dz) || 1; return [p[0] - dz / l * LANE, p[1] + dx / l * LANE] }
      a = side(a, cx - a[0], cz - a[1]); b = side(b, b[0] - cx, b[1] - cz)
      const aIn = ang(a), aOut = ang(b)
      let span = (aIn - aOut) % (Math.PI * 2); if (span < 0) span += Math.PI * 2; if (span < .5) span += Math.PI * 2
      const n = Math.ceil(span * 3), arc = Array.from({ length: n + 1 }, (_, i) => { const t = aIn - .3 - (span - .6) * i / n; return [cx + Math.cos(t) * rl, cz + Math.sin(t) * rl] })
      return ['ring', { pts: sampleCurve([a, ...arc, b], 1).map(p => Object.assign(p, { y: ry })) }, null, 0]
    }
  }
  // Kungsporten's roundabout (the one with Kungsvägen, r1, among its arms). kp.at(id): where road id meets the ring,
  // kp.far(id): its far end; kp.ringB(a, b): round the ring from one road's end to another's; kp.to(id) and kp.from(id):
  // from Kungsvägen round the ring onto road id, and back
  const kp = (() => {
    const rb = L.roundabouts.find(q => q.arms.includes('r1'))
    if (!rb) return null
    const at = id => toRing(rb, id).at(-1), ringB = ringWay(rb), r1Ring = at('r1')
    return {
      r1Ring,
      to: id => [ringB(r1Ring, at(id))],
      from: id => [ringB(at(id), r1Ring)],
      at, far: id => toRing(rb, id)[0], ringB, rb,
    }
  })()
  // every other tanker (the first one bought among them) delivers to the Snigel petrol station: by the old Helsinki
  // road (r0) and Kungsvägen (r1) round the Kungsporten roundabout (kp) and in by r23 to the apron beside the
  // forecourt (SNIGEL_TANK), where it unloads and turns round (vehicles.js shuttle: unload; one at a time, zone to
  // zoneEnd), and home the same way. The rest take the E18 off the board to the north-east and come back on it
  // how far along P its point nearest q is
  const nearS = (P, q) => { let bi = 0, bd = 1e9; for (let i = 0; i < P.n; i++) { const d = Math.hypot(P.x[i] - q[0], P.z[i] - q[1]); if (d < bd) { bd = d; bi = i } } return P.s[bi] }
  const snigel = (() => {
    const r0r2 = meet(out.r0, out.r2)
    if (!kp || !out.r23) return null
    const r1Ring = kp.r1Ring, r23Ring = kp.at('r23'), r23End = kp.far('r23')
    // on the forecourt and the apron (a smooth line through local points): on the forecourt's top, or the apron's
    const [sx, sz] = SITES.snigel, y0 = L.height(sx, sz) + ROAD_UP
    const yard = lps => ['lot', { pts: sampleCurve(lps.map(([x, z]) => snigelAt(x, z)), 1).map(p => {
      const [lx, lz] = [p[0] - sx, p[1] - sz], c = Math.cos(SITES.snigelFace), s = Math.sin(SITES.snigelFace), u = lx * c - lz * s, w = lx * s + lz * c
      return Object.assign(p, { y: u > -50 && u < 14 && w > -13 && w < 20 ? y0 : L.height(p[0], p[1]) + ROAD_UP })
    }) }, null, 0]
    const T = SNIGEL_TANK, toL = ([x, z]) => { const c = Math.cos(SITES.snigelFace), s = Math.sin(SITES.snigelFace); return [(x - sx) * c - (z - sz) * s, (x - sx) * s + (z - sz) * c] }
    // r23 comes in beside the canopy, level with the pumps: the tankers leave it a little short of its end, in their lane,
    // and go round the front of the canopy to the apron, clear of the pump islands and the posts (and back the same way)
    // (7 along r23 from its end, or less on a short one)
    const endL = toL(r23End), r23Line = toRing(kp.rb, 'r23'), r23Len = r23Line.reduce((l, p, i) => i ? l + Math.hypot(p[0] - r23Line[i - 1][0], p[1] - r23Line[i - 1][1]) : 0, 0)
    const r23Off = (() => { let d = Math.min(7, r23Len * .45); for (let i = 1; i < r23Line.length; i++) { const a = r23Line[i - 1], b = r23Line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l >= d) return [lerp(a[0], b[0], d / l), lerp(a[1], b[1], d / l)]; d -= l } return r23Line.at(-1) })(), offL = toL(r23Off)
    const dL = [endL[0] - offL[0], endL[1] - offL[1]], dn = Math.hypot(...dL) || 1, nL = [-dL[1] / dn * 1.3, dL[0] / dn * 1.3]
    const inL = [offL[0] + nL[0], offL[1] + nL[1]], outL = [offL[0] - nL[0], offL[1] - nL[1]]
    // (in along the front's far lane and down beside the forecourt to the lids; out forward round the loop on the lot to
    // the west, SNIGEL_TANK.round, and back along the front's near lane)
    const { c: [cx, cz], r: rr } = T.round, arc = Array.from({ length: 17 }, (_, i) => [cx + Math.cos(-Math.PI * i / 16) * rr, cz + Math.sin(-Math.PI * i / 16) * rr])
    const inn = yard([inL, [inL[0] + dL[0] / dn * 2.5, inL[1] + dL[1] / dn * 2.5 + .8], [11.6, 8], [9.4, 13.4], [4, T.inZ], [T.wait, T.inZ], [-13.6, 15.4], [-16.4, 11], [T.park[0], 5], T.park])
    const outt = yard([T.park, ...arc.slice(1), [cx - rr, 7.5], [cx - rr + 2, 12], [cx - rr + 6.5, T.outZ], [4, T.outZ], [9.8, 12.6], [12.6, 6.6], [outL[0] + dL[0] / dn * 2.5, outL[1] + dL[1] / dn * 2.5 + .6], outL])
    const there = bz => {
      const P = route([fromBay(bz), ['r2', lotOut, r0r2, 1.3], ['r0', r0r2, r1Jn, 1.3], ['r1', r1Jn, r1Ring, 1.3], ...kp.to('r23'), ['r23', r23Ring, r23Off, 1.3], inn])
      // (the next waits in Snigel's lot, on the front's far lane, not out on the roundabout)
      P.zone = nearS(P, snigelAt(T.wait, T.inZ))
      return P
    }
    const back = bz => {
      const B = route([outt, ['r23', r23Off, r23Ring, 1.3], ...kp.from('r23'), ['r1', r1Ring, r1Jn, 1.3], ['r0', r1Jn, r0r2, 1.3], ['r2', r0r2, lotIn, 1.3], toBay(bz)])
      // (out of the way once back along the front past where the next waits)
      B.zoneEnd = nearS(B, snigelAt(T.wait + 4, T.outZ)); B.unload = 10
      return B
    }
    return { there, back }
  })()
  if (R.ramp1 && R.ramp3) {
    const far = bz => Object.assign(route([fromBay(bz), ['r2', lotOut, R.ramp1.A, 1.3], ['ramp1', null, null, 0], ['e18', R.ramp1.B, ne, 4, RAMP_END]]), { e18: true, edgeOut: true })
    const farHem = bz => Object.assign(route([['e18', ne, R.ramp3.B, 4, null, RAMP_END], ['ramp3', R.ramp3.B, R.ramp3.A, 0], ['r2', R.ramp3.A, lotIn, 1.3], toBay(bz)]), { e18: true, edgeIn: true })
    routes.lastbil = bays.map((bz, i) => snigel && i % 2 === 0 ? snigel.there(bz) : far(bz))
    routes.lastbilHem = bays.map((bz, i) => snigel && i % 2 === 0 ? snigel.back(bz) : farHem(bz))
  } else routes.lastbil = bays.map(bz => Object.assign(route([fromBay(bz), ['r2', lotOut, meet(out.r2, out.e18), 1.3], ['e18', meet(out.r2, out.e18), ne, 4]]), { e18: true, edgeOut: true }))
  // buses (L.stops, BUS_ST): lines from Borgå busstation, each out to a road that leaves the board and back (a bus to a
  // line, in the order bought; vehicles.js shuttle). They leave the station right onto Lovisavägen (r4) into town, on to
  // the old Helsinki road (r0), and come back the same way, left into the station to its platform, where they stand
  // before the next trip. The lines (as Borgå's real ones run, roughly):
  //   Hagalund: by the old road to Tjusterby, Tjusterbyvägen (r1) past the stop at Tyysteri, Hindhårsvägen (r10) west
  //   Helsingfors: the express, along Västra Mannerheimleden (r9) round Kungsporten's big roundabout and on to the E18
  //     by ramp8, off the board to the west; home off it by ramp6
  //   Mäntsälä: r9 round the big roundabout and up Mäntsälävägen (r6) to the north
  //   Pellinge: Pellingevägen (r3) to the east
  //   Kotka: r9 and on to the E18 by ramp5, off to the north-east; home off it by ramp7 and round the big roundabout
  //   Emsalö: Tolkisvägen (r7) south, over the bridge
  //   Box: the old Helsinki road (r0) all the way west
  //   Seitlax: r3, the 1541 (r16) and the Seitlax road (r18) to the east
  const ST = L.stops
  if (ST.busA && kp && out.r4) {
    const r0r4 = meet(out.r0, out.r4), r0r9 = meet(out.r0, out.r9), r0r3 = meet(out.r0, out.r3), r0r7 = meet(out.r0, out.r7)
    const r1r10 = meet(out.r1, out.r10), r3r16 = meet(out.r3, out.r16), r16r18 = meet(out.r16, out.r18)
    const sw = out.e18.at(-1), big = kp.at, ringB = kp.ringB
    // (a road's end at the edge of the board)
    const edgeOf = id => { const P = out[id], d = p => Math.min(p[0] - BOARD.x0, BOARD.x1 - p[0], p[1] - BOARD.z0, BOARD.z1 - p[1]); return d(P[0]) < d(P.at(-1)) ? P[0] : P.at(-1) }
    // the stop on the way from `from` to `to`: the road up to its bay, into the bay and out, and on (pieces, and the
    // point the bus stops beside)
    const span = BAY.L + BAY.T + 6, sa = ST.busA
    const busStop = (from, to) => {
      const dir = Math.sign((to[0] - from[0]) * sa.t[0] + (to[1] - from[1]) * sa.t[1]) || 1
      const a = sa.at(-dir * span), b = sa.at(dir * span), [qx, qz] = sa.Q
      const lane = p => { const u = dir * ((p[0] - qx) * sa.t[0] + (p[1] - qz) * sa.t[1]); return 1.3 + (BAY.LANE - 1.3) * (1 - smooth(BAY.L - 2, BAY.L + BAY.T - 1, Math.abs(u - BAY.AT))) }
      return { pieces: [[sa.id, from, a, 1.3], [sa.id, a, b, lane], [sa.id, b, to, 1.3]], at: sa.at(dir * BAY.AT) }
    }
    // in the station: a smooth line through its own points, on the ground (or the road where it is on it)
    const lot = lps => ['lot', { pts: loopY({ id: 'r4' }, sampleCurve(lps.map(p => busStAt(...p)), 1)) }, null, 0]
    const inRoad = busStAt(...BUS_ST.inn[0]), outRoad = busStAt(...BUS_ST.outt.at(-1))
    const toTown = [lot(BUS_ST.outt), ['r4', outRoad, r0r4, 1.3]], fromTown = [['r4', r0r4, inRoad, 1.3], lot(BUS_ST.inn)]
    const A1 = busStop(r1Jn, r1r10), A2 = busStop(r1r10, r1Jn)
    const e18 = { e18: true }
    // each line: [the way out from r0r4 (pieces), the way back to r0r4, the stops on each, flags]
    const LINES = [
      [[['r0', r0r4, r1Jn, 1.3], ...A1.pieces, ['r10', r1r10, edgeOf('r10'), 1.3]], [['r10', edgeOf('r10'), r1r10, 1.3], ...A2.pieces, ['r0', r1Jn, r0r4, 1.3]], [A1.at], [A2.at]],
      [[['r0', r0r4, r0r9, 1.3], ['r9', r0r9, R.ramp8.A, 1.3], ['ramp8', R.ramp8.A, R.ramp8.B, 0], ['e18', R.ramp8.B, sw, 4, RAMP_END]],
        [['e18', sw, R.ramp6.B, 4, null, RAMP_END], ['ramp6', R.ramp6.B, R.ramp6.A, 0], ['r9', R.ramp6.A, r0r9, 1.3], ['r0', r0r9, r0r4, 1.3]], [], [], e18],
      [[['r0', r0r4, r0r9, 1.3], ['r9', r0r9, big('r9'), 1.3], ringB(big('r9'), big('r6')), ['r6', big('r6'), edgeOf('r6'), 1.3]],
        [['r6', edgeOf('r6'), big('r6'), 1.3], ringB(big('r6'), big('r9')), ['r9', big('r9'), r0r9, 1.3], ['r0', r0r9, r0r4, 1.3]]],
      [[['r0', r0r4, r0r3, 1.3], ['r3', r0r3, edgeOf('r3'), 1.3]], [['r3', edgeOf('r3'), r0r3, 1.3], ['r0', r0r3, r0r4, 1.3]]],
      [[['r0', r0r4, r0r9, 1.3], ['r9', r0r9, R.ramp5.A, 1.3], ['ramp5', R.ramp5.A, R.ramp5.B, 0], ['e18', R.ramp5.B, ne, 4, RAMP_END]],
        [['e18', ne, R.ramp7.B, 4, null, RAMP_END], ['ramp7', R.ramp7.B, R.ramp7.A, 0], ['r9', R.ramp7.A, r0r9, 1.3], ['r0', r0r9, r0r4, 1.3]], [], [], e18],
      [[['r0', r0r4, r0r7, 1.3], ['r7', r0r7, edgeOf('r7'), 1.3]], [['r7', edgeOf('r7'), r0r7, 1.3], ['r0', r0r7, r0r4, 1.3]]],
      [[['r0', r0r4, edgeOf('r0'), 1.3]], [['r0', edgeOf('r0'), r0r4, 1.3]]],
      [[['r0', r0r4, r0r3, 1.3], ['r3', r0r3, r3r16, 1.3], ['r16', r3r16, r16r18, 1.3], ['r18', r16r18, edgeOf('r18'), 1.3]],
        [['r18', edgeOf('r18'), r16r18, 1.3], ['r16', r16r18, r3r16, 1.3], ['r3', r3r16, r0r3, 1.3], ['r0', r0r3, r0r4, 1.3]]],
    ]
    // indicators: right off each roundabout, left into the station, right out of it onto Lovisavägen; giving way
    // across the road on the way in and to the traffic on the way out; two at a time at the platform (zone, zoneEnd, zoneRoom:
    // the second pulls up behind the one at the stop; the next waits in the station's entrance until one has pulled away
    // past the platform's end)
    const ringBlink = P => P.ids.forEach((id, i) => { if (id === 'ring' && P.ids[i + 1] !== 'ring') P.blink.push([P.s[i] - 6, P.s[i] + 2, 1]) })
    routes.buss = []; routes.bussHem = []
    for (const [there, back, stA = [], stB = [], flags = {}] of LINES) {
      const P = Object.assign(busWays(route([...toTown, ...there]), stA), flags, { edgeOut: true })
      const B = Object.assign(busWays(route([...back, ...fromTown]), stB), flags, { edgeIn: true })
      const lotOut = P.s[P.ids.lastIndexOf('lot')], lotIn = B.s[B.ids.indexOf('lot')]
      ringBlink(P); ringBlink(B)
      P.blink.push([lotOut - 16, lotOut + 3, 1])
      B.blink.push([lotIn - 30, lotIn + 8, -1])
      P.giveWay = [[lotOut - 5, ...outRoad]]
      B.giveWay = [[lotIn - 1, ...inRoad]]
      B.zone = B.len - 14; B.zoneRoom = 2
      P.zoneEnd = 12
      routes.buss.push(P); routes.bussHem.push(B)
    }
  } else routes.buss = route([['r1', SITES.busA, r1Jn, 1.3], ['r0', r1Jn, SITES.busB, 1.3]])
  // Ville's taxi to Gupittaa (vehicles.ville): from Tjusterby by the old road (r0) to the Sköldvik road, on the E18 at Kullo
  // by ramp4 and off the board to the west; home off it by ramp2, the same way back
  if (R.ramp4 && R.ramp2) {
    const west = out.e18[0][0] < out.e18.at(-1)[0] ? out.e18[0] : out.e18.at(-1), r0r2 = meet(out.r0, out.r2)
    routes.ville = {
      out: route([['r1', SITES.busA, r1Jn, 1.3], ['r0', r1Jn, r0r2, 1.3], ['r2', r0r2, R.ramp4.A, 1.3], ['ramp4', null, null, 0], ['e18', R.ramp4.B, west, 4, RAMP_END]]),
      back: route([['e18', west, R.ramp2.B, 4, null, RAMP_END], ['ramp2', R.ramp2.B, R.ramp2.A, 0], ['r2', R.ramp2.A, r0r2, 1.3], ['r0', r0r2, r1Jn, 1.3], ['r1', r1Jn, SITES.busA, 1.3]]),
    }
  }
  // dump trucks: out from Box Schakt along the old Helsingfors road (r0), each trip to one of these, and back
  const r0r2 = meet(out.r0, out.r2)
  // the point d units before p along road id, coming from `from` (they tip their load short of the bus stops)
  const before = (id, from, p, d) => {
    const P = out[id], near = q => P.reduce((bi, r, i) => Math.hypot(r[0] - q[0], r[1] - q[1]) < Math.hypot(P[bi][0] - q[0], P[bi][1] - q[1]) ? i : bi, 0)
    let i = near(p); const step = Math.sign(near(from) - i) || -1
    for (let k = 0; i + step >= 0 && i + step < P.length && k < d; i += step) k += Math.hypot(P[i + step][0] - P[i][0], P[i + step][1] - P[i][1])
    return P[i]
  }
  // every trip starts at the loading spot in Box Schakt's yard (SCHAKT_YARD): out through the gate onto r0. In the yard
  // they drive on the gravel ('field' pieces with points of their own, a unit apart), in the middle at the loading spot
  // and easing out to their lane by the dock's turn-off, where the ones coming home queue
  const Y = SCHAKT_YARD
  const yardPts = corners => {
    const pts = []
    for (let k = 1; k < corners.length; k++) {
      const [a, b] = [corners[k - 1], corners[k]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
      for (let i = k > 1 ? 1 : 0; i <= n; i++) pts.push(schaktAt(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)))
    }
    return pts
  }
  const gate = (() => { const g = schaktAt(Y.gate, 34); return out.r0.reduce((b, p) => Math.hypot(p[0] - g[0], p[1] - g[1]) < Math.hypot(b[0] - g[0], b[1] - g[1]) ? p : b) })()
  // (in the middle at the loading spot, out to its lane by the dock's turn-off, so one waiting there leaves room to pass)
  const yardZ = p => { const [ox, oz] = SITES.schakt, c = Math.cos(SCHAKT_A), s = Math.sin(SCHAKT_A); return (p[0] - ox) * s + (p[1] - oz) * c }
  const yardOut = ['field', { pts: yardPts([Y.home, [Y.gate, 28]]) }, null, p => 1.6 * smooth(Y.home[1], Y.home[1] + 6, yardZ(p))]
  const fromYard = to => [yardOut, ['r0', gate, to, 1.3]]
  // (each off the road along a dirt spur to its tip, TIPS in land.js), each truck to one tip only (vehicles.js roam),
  // and each tip by a way of its own, so they don't all crowd the old road:
  //   Sköldvik: the old Helsinki road (r0) to Kullo and down the Sköldvik road (r2)
  //   Tjusterby: r0 on to Tjusterby and up Kungsvägen (r1) past the bus stop
  //   Borgå: r0 east to r15 and on to the Emsalö road (r7), south of town, away from the lights in Borgå
  //   Hindhår: on to the E18 at Kullo (ramp1), off it at Kungsporten (ramp6), round both roundabouts on to Kungsvägen (r1) and Hindhårsvägen (r10); home
  //     the same way back to the E18 and Kullo
  // The ramps are one way, so that one has a way home of their own (P.hem): the trip home built as it is driven, then
  // turned to run from home to the tip like the way out (vehicles.js drives it backwards)
  const tipWay = k => ['field', TIPS[k][0], tipEnd(TIPS[k]), 0], tipBack = k => ['field', tipEnd(TIPS[k]), TIPS[k][0], 0]
  const yardIn = ['field', { pts: yardPts([[Y.gate, 28], Y.home]) }, null, yardOut[3]]
  const reversed = Q => {
    const pts = []; for (let i = Q.n - 1; i >= 0; i--) pts.push([Q.x[i], Q.z[i]])
    const P = new Path(pts, null), lane = Array.from(Q.lane).reverse()
    for (let i = 0; i < Q.n; i++) P.y[i] = Q.y[Q.n - 1 - i]
    P.lane = lane; P.laneAt = laneOf(P, lane); P.ids = [...Q.ids].reverse()
    return P
  }
  const r1r10 = meet(out.r1, out.r10)
  routes.dumpers = {
    skoldvik: route([...fromYard(r0r2), ['r2', r0r2, TIPS.skoldvik[0], 1.3], tipWay('skoldvik')]),
    tjusterby: route([...fromYard(r1Jn), ['r1', r1Jn, TIPS.tjusterby[0], 1.3], tipWay('tjusterby')]),
  }
  // Borgå's tip is south of town on Emsalövägen: along r0 to r15 (an unlit junction), r15 to r7, and back the same way,
  // clear of the lights at Kungsporten and in Borgå
  if (out.r15 && out.r7) {
    const r0r15 = meet(out.r0, out.r15), r15r7 = meet(out.r15, out.r7)
    routes.dumpers.borga = route([...fromYard(r0r15), ['r15', r0r15, r15r7, 1.3], ['r7', r15r7, TIPS.borga[0], 1.3], tipWay('borga')])
  }
  if (R.ramp1 && R.ramp3 && R.ramp6 && R.ramp8 && kp) {
    const r0r9 = meet(out.r0, out.r9), big = kp.at
    const onE18 = [...fromYard(r0r2), ['r2', r0r2, R.ramp1.A, 1.3], ['ramp1', R.ramp1.A, R.ramp1.B, 0], ['e18', R.ramp1.B, R.ramp6.B, 4, RAMP_END, RAMP_END], ['ramp6', R.ramp6.B, R.ramp6.A, 0]]
    const offE18 = [['r9', big('r9'), R.ramp8.A, 1.3], ['ramp8', R.ramp8.A, R.ramp8.B, 0], ['e18', R.ramp8.B, R.ramp3.B, 4, RAMP_END, RAMP_END], ['ramp3', R.ramp3.B, R.ramp3.A, 0], ['r2', R.ramp3.A, r0r2, 1.3], ['r0', r0r2, gate, 1.3], yardIn]
    const way = (there, back) => Object.assign(route(there), { e18: true, hem: Object.assign(reversed(route(back)), { e18: true }) })
    routes.dumpers.hindhar = way(
      [...onE18, ['r9', R.ramp6.A, big('r9'), 1.3], ...kp.from('r9'), ['r1', kp.r1Ring, r1r10, 1.3], ['r10', r1r10, TIPS.hindhar[0], 1.3], tipWay('hindhar')],
      [tipBack('hindhar'), ['r10', TIPS.hindhar[0], r1r10, 1.3], ['r1', r1r10, kp.r1Ring, 1.3], ...kp.to('r9'), ...offE18])
  } else {
    routes.dumpers.hindhar = route([...fromYard(r1Jn), ['r1', r1Jn, r1r10, 1.3], ['r10', r1r10, TIPS.hindhar[0], 1.3], tipWay('hindhar')])
  }
  // the drivers' rest without coffee (dumpState 'tired'): each parks in a bay of its own in the yard
  routes.yard = Array.from({ length: Y.bays }, (_, i) => {
    const bz = Y.z0 - i * Y.w
    return Object.assign(route([['field', { pts: yardPts([Y.home, [Y.home[0], Y.cross], [Y.aisle, Y.cross], [Y.aisle, bz], [Y.bayX, bz]].filter((p, k, a) => !k || Math.hypot(p[0] - a[k - 1][0], p[1] - a[k - 1][1]) > .5)) }, null, 0]]), { rest: true, yard: true })
  })
  routes.loadAt = schaktAt(...Y.home)
  // coming home the trucks turn off to the right at the dock (Y.dock: that far along the way in from the loading spot)
  // and reverse from there under the loader (vehicles.js roam's dock); the next one waits there, the one after it at the
  // turn-off. at: where one stands in the dock, facing dir
  const d0 = schaktAt(0, 0), d1 = schaktAt(1, 0)
  routes.dock = { s: Y.dock[1] - Y.home[1], at: schaktAt(...Y.dock[0]), dir: [d1[0] - d0[0], d1[1] - d0[1]] }
  // and after a big project is bought, to its building site for a while (vehicles.dumpers.job)
  const toR1 = fromYard(r1Jn)
  // (to the airport by r10, to the data centre along r1; off the road along their haul tracks, HAULS in land.js)
  // (a job's path: P.job, and P.room, how many trucks the site has room for at once: HAUL_ROOM, else two where its
  // track off the road is long enough for one to wait its turn on it, short of the one being loaded)
  const jobWay = (id, pieces) => Object.assign(route(pieces), { job: true, room: HAUL_ROOM[id] ?? (Math.hypot(...[0, 1].map(i => haulEnd(HAULS[id])[i] - HAULS[id][0][i])) >= 45 ? 2 : 1) })
  const haulWay = id => ['field', HAULS[id][0], haulEnd(HAULS[id]), 0]
  const airAt = id => jobWay(id, [...toR1, ['r1', r1Jn, r1r10, 1.3], ['r10', r1r10, HAULS[id][0], 1.3], haulWay(id)])
  const railWorks = jobWay('p_station', [...fromYard(HAULS.p_station[0]), haulWay('p_station')])
  routes.jobs = {
    p_ostbanan: railWorks, p_station: railWorks, p_dubbel: railWorks,
    p_air1: airAt('p_air1'), p_air2: airAt('p_air2'), p_air3: airAt('p_air3'), p_air4: airAt('p_air4'),
    p_kylning: jobWay('p_kylning', [...toR1, ['r1', r1Jn, HAULS.p_kylning[0], 1.3], haulWay('p_kylning')]),
  }
  // their haul tracks off the road ('field' pieces): a dirt road laid on the ground from where it leaves the road to the
  // site, with two ruts (shown from when its project is bought: haulRoads)
  const dirtMat = new THREE.MeshStandardMaterial({ color: 0x8b7553, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const rutMat = new THREE.MeshStandardMaterial({ color: 0x6c5a3f, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
  // (the ground's highest round (x, z): the terrain's triangles lie over the heights between its vertices, so a thing laid
  // on the ground at a point's own height dips under it nearby)
  const gndMax = (x, z, d = .8) => Math.max(...[[0, 0], [d, 0], [-d, 0], [0, d], [0, -d], [d * .7, d * .7], [-d * .7, -d * .7], [d * .7, -d * .7], [-d * .7, d * .7]].map(([u, v]) => Math.max(L.height(x + u, z + v), L.groundY ? L.groundY(x + u, z + v) : -Infinity)))
  const dirtRoad = (a, b) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2), pts = Array.from({ length: n + 1 }, (_, i) => [lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)]).filter(p => L.roadD(p[0], p[1]) > -1), g = new THREE.Group()
    if (pts.length < 2) return g
    // (across it in a few strips, each vertex over the ground's highest near it)
    const band = (v0, v1, lift, mat) => {
      const pos = [], idx = [], cols = Math.max(1, Math.ceil((v1 - v0) / 1.3)), W = cols + 1
      pts.forEach((p, i) => {
        const q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)], l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, r = [-(q[1] - o[1]) / l, (q[0] - o[0]) / l]
        for (let c = 0; c <= cols; c++) {
          const v = lerp(v0, v1, c / cols), x = p[0] + r[0] * v, z = p[1] + r[1] * v
          pos.push(x, gndMax(x, z, .6) + lift, z)
        }
        if (i) for (let c = 0; c < cols; c++) { const k = W * i + c, j = k - W; idx.push(j, j + 1, k, k, j + 1, k + 1) }
      })
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true
      return m
    }
    g.add(band(-2.6, 2.6, .07, dirtMat), band(-1.35, -.8, .09, rutMat), band(.8, 1.35, .09, rutMat))
    // (and at its end the dig: a patch of bare earth where the trucks turn round and are loaded, the excavator beside)
    {
      const [ex, ez] = pts.at(-1), R = 11, N = 28, pos = [ex, L.height(ex, ez) + .06, ez], idx = []
      for (let k = 0; k <= N; k++) {
        const a = k / N * Math.PI * 2, rr = R * (1 + .12 * Math.sin(a * 3 + 1.3)), x = ex + Math.cos(a) * rr, z = ez + Math.sin(a) * rr
        pos.push(x, Math.max(L.height(x, z), L.groundY ? L.groundY(x, z) : -Infinity) + .06, z)
        if (k) idx.push(0, k + 1, k)
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, dirtMat); m.receiveShadow = true; g.add(m)
    }
    g.visible = false; group.add(g)
    return g
  }
  // (one dirt road for the projects that share a track: shown once any of them is bought)
  const haulG = new Map(), hauls = Object.fromEntries(Object.entries(HAULS).map(([id, h]) => {
    const key = JSON.stringify(h)
    if (!haulG.has(key)) haulG.set(key, dirtRoad(h[0], haulEnd(h)))
    return [id, haulG.get(key)]
  }))
  // the tip sites (TIPS): a dirt spur to a turning patch, and the pile beyond it, brown earth, or grey gravel while a
  // väglag's order is being driven (tips)
  const earthMat = new THREE.MeshStandardMaterial({ color: 0x7a6448, roughness: 1, flatShading: true })
  const gravelMat = new THREE.MeshStandardMaterial({ color: 0x9a9894, roughness: 1, flatShading: true })
  const piles = Object.values(TIPS).map(([a, b]) => {
    const g = dirtRoad(a, tipEnd([a, b])), d = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
    g.visible = true
    // the turning patch: a round of dirt where the spur ends (threePoint swings about 3 either side)
    // (in rings, laid over the ground like the spur)
    const e = tipEnd([a, b]), pc = [e[0] + u[0] * 2, e[1] + u[1] * 2], pg = new THREE.BufferGeometry()
    {
      const pos = [], idx = [], RINGS = 5, SEG = 28
      pos.push(pc[0], gndMax(pc[0], pc[1], .6) + .06, pc[1])
      for (let k = 1; k <= RINGS; k++) for (let j = 0; j < SEG; j++) {
        const t = j / SEG * Math.PI * 2, x = pc[0] + Math.cos(t) * 6 * k / RINGS, z = pc[1] + Math.sin(t) * 6 * k / RINGS
        pos.push(x, gndMax(x, z, .6) + .06, z)
      }
      for (let j = 0; j < SEG; j++) idx.push(0, 1 + (j + 1) % SEG, 1 + j)
      for (let k = 1; k < RINGS; k++) for (let j = 0; j < SEG; j++) {
        const a0 = 1 + (k - 1) * SEG + j, a1 = 1 + (k - 1) * SEG + (j + 1) % SEG, b0 = a0 + SEG, b1 = a1 + SEG
        idx.push(a0, a1, b0, a1, b1, b0)
      }
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pg.setIndex(idx); pg.computeVertexNormals()
      // (facing up whichever way round the triangles came out)
      if (pg.attributes.normal.getY(0) < 0) { const ix = pg.index.array; for (let t = 0; t < ix.length; t += 3) [ix[t + 1], ix[t + 2]] = [ix[t + 2], ix[t + 1]]; pg.computeVertexNormals() }
    }
    const patch = new THREE.Mesh(pg, dirtMat); patch.receiveShadow = true; g.add(patch)
    // the pile: a lumpy flattened mound and two smaller beside it
    const pile = new THREE.Group()
    for (const [ox, oz, r, h] of [[0, 0, 3, 1.7], [1.8, -1.6, 1.8, 1], [-1.9, 1.2, 1.6, .8]]) {
      const geo = new THREE.SphereGeometry(r, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), pos = geo.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const k = 1 + .12 * Math.sin(pos.getX(i) * 2.1 + pos.getZ(i) * 1.7)
        pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * h / r * k, pos.getZ(i) * k)
      }
      geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, earthMat); m.position.set(ox, 0, oz); m.castShadow = m.receiveShadow = true; pile.add(m)
    }
    pile.position.set(b[0], Math.min(...[[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([x, z]) => L.height(b[0] + x, b[1] + z))) - .15, b[1]); pile.rotation.y = Math.atan2(u[0], u[1])
    g.add(pile)
    return pile
  })
  // the coffee break at Biltema: along Kungsvägen (r1) to the Kungsporten roundabout, round it (as the cars go) and out
  // on the way in to Kungsporten's car park (r14), off that down Biltema's road (r13) into the lane in front of the bays,
  // then nose in to one, facing the store (one path per bay, vehicles.dumpers; the bays are drawn in sites.js)
  const r14r13 = meet(out.r14, out.r13), bilIn = out.r13.at(-1)
  const bilAt = (lx, lz) => { const [ox, oz] = SITES.biltema, a = SITES.biltemaA, c = Math.cos(a), s = Math.sin(a); return [ox + lx * c + lz * s, oz - lx * s + lz * c] }
  // (on the car park: at its top, the pad's height plus ROAD_UP, sites.js biltema)
  const bilY = L.height(...SITES.biltema) + ROAD_UP
  routes.coffee = Array.from({ length: 10 }, (_, i) => {
    const bx = -12.6 + i * 3.2, onLot = [...track(bilIn, bilAt(bx, 15)), ...track(bilAt(bx, 15), bilAt(bx, 7)).slice(1)].map(p => Object.assign(p, { y: bilY }))
    // (in forward along the lane in front of the bays and into its own; out it reverses round to the left, to backOut.via
    // in the lane, and drives on forward from there onto its way out at backOut.s: roam's turn)
    const R = route([...toR1, ['r1', r1Jn, kp.r1Ring, 1.3], ...kp.to('r14'), ['r14', kp.at('r14'), r14r13, 1.3], ['r13', r14r13, bilIn, 1.3], ['lot', { pts: onLot }, null, 0]])
    return Object.assign(R, { coffee: true, rest: true, backOut: { via: bilAt(Math.max(bx - 2, -11), 17.2), s: R.len - 12.5 } })
  })
  // the gravel run to Hax: from the start of Mäntsälävägen (r6) up to the Hax road and along it into Hax
  const r6r12 = meet(out.r6, out.r12)
  const r6Start = L.roundabouts.find(rb => rb.arms.includes('r6')) ? toRing(L.roundabouts.find(rb => rb.arms.includes('r6')), 'r6').at(-1) : out.r6[0]
  routes.hax = route([['r6', r6Start, r6r12, 1.3], ['r12', r6r12, [364, 30], 1.3]])
  // Kreppelby's night cruise: a closed loop on Jackarbyvägen past the towers, out on the right-hand lane, round a wide
  // U-turn at each end and back on the other. Two laps one after the other, so a car anywhere on the first lap
  // (cruiseLap long) can be posed with room on both sides (see vehicles.cruise)
  {
    const base = slicePolyline(out.r11, [864, 135], [1066, -6]), lane = 1.3, ring = []
    const side = (P, sgn) => P.map((p, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return [p[0] - (b[1] - a[1]) / l * lane * sgn, p[1] + (b[0] - a[0]) / l * lane * sgn] // sgn 1: right of travel, as Path.side
    })
    const turn = (P) => {
      const c = P.at(-1), a = P.at(-2), l = Math.hypot(c[0] - a[0], c[1] - a[1]), d = [(c[0] - a[0]) / l, (c[1] - a[1]) / l], n = [-d[1], d[0]]
      return Array.from({ length: 11 }, (_, k) => { const f = Math.PI * (k + .5) / 11; return [c[0] + n[0] * lane * Math.cos(f) + d[0] * 6 * Math.sin(f), c[1] + n[1] * lane * Math.cos(f) + d[1] * 6 * Math.sin(f)] })
    }
    const back = [...base].reverse()
    ring.push(...side(base, 1), ...turn(base), ...side(back, 1), ...turn(back))
    const P = new Path([...ring, ...ring, ring[0]], (x, z) => L.roadY(x, z, 'r11'))
    P.lap = P.s[ring.length]
    routes.cruise = P
  }
  // what each route is for (P.goal; P.goalBack for one driven back along itself): debug mode shows a vehicle's goal
  // (and an id, P.routeId, for debug mode's log: TANK:snigel-1, BUS:Pellinge, BUS:Pellinge:hem, DUMP:hindhar, …)
  const goal = (P, g, back, id) => { if (!P) return; P.goal ??= g; if (back) P.goalBack ??= back; if (id) P.routeId ??= id }
  ;[routes.lastbil ?? []].flat().forEach((P, i) => goal(P, P.edgeOut ? 'E18 mot Kotka, av kartan' : 'Snigel: lossar bränsle', 'Hem till Kullo åkeri', `TANK:${P.edgeOut ? 'e18' : 'snigel'}-${i + 1}`))
  ;[routes.lastbilHem ?? []].flat().forEach((P, i) => goal(P, 'Hem till Kullo åkeri', null, `TANK:hem-${i + 1}`))
  const LINE_NAMES = ['Hagalund', 'Helsingfors', 'Mäntsälä', 'Pellinge', 'Kotka', 'Emsalö', 'Box', 'Seitlax']
  ;[routes.buss ?? []].flat().forEach((P, i) => goal(P, `Linje ${LINE_NAMES[i] ?? i + 1}, av kartan`, 'Borgå busstation', `BUS:${LINE_NAMES[i] ?? i + 1}`))
  ;[routes.bussHem ?? []].flat().forEach((P, i) => goal(P, 'Borgå busstation', null, `BUS:${LINE_NAMES[i] ?? i + 1}:hem`))
  goal(routes.sopbil, 'Valkom: tömmer soporna', null, 'SOP:valkom'); goal(routes.sopbilHem, 'Av kartan mot Borgå', null, 'SOP:valkom:hem')
  const TIP_NAMES = { skoldvik: 'Sköldvik', tjusterby: 'Tjusterby', borga: 'Borgå', hindhar: 'Hindhår' }
  for (const [k, P] of Object.entries(routes.dumpers ?? {})) { goal(P, `Tippar i ${TIP_NAMES[k] ?? k}`, 'Hem till Box Schakt, lastar', `DUMP:${k}`); goal(P.hem, 'Hem till Box Schakt, lastar', null, `DUMP:${k}:hem`) }
  routes.coffee?.forEach((P, i) => goal(P, 'Fika på Biltema', 'Från fikat', `DUMP:fika-${i + 1}`))
  routes.yard?.forEach((P, i) => goal(P, 'Vilar på gården', 'Från gården', `DUMP:gård-${i + 1}`))
  // the roads closed to traffic (traffic.js drives round them; vehicles.js fades out the cars on them), and a counter
  // that moves on each change
  const closed = new Set()
  closed.gen = 0
  const close = (id, on) => { if (on === closed.has(id)) return; on ? closed.add(id) : closed.delete(id); closed.gen++ }
  return {
    group, routes, closed,
    layer,
    // the Hax road (r12) is a gravel road until it is paved (p_haxvag): its map segments become a country road then
    // (and gravel again if the game is started over). Returns the segments changed (the road tool redraws them)
    pave(on) {
      const N = L.net.N, changed = []
      for (const seg of Object.values(N.segs)) {
        if (seg.street !== 'r12' || !seg.base) continue
        if (on && seg.type === 'grus') { seg.type = 'vag'; seg.paved = true; changed.push(seg.id) }
        else if (!on && seg.paved) { seg.type = 'grus'; delete seg.paved; changed.push(seg.id) }
      }
      if (changed.length) layer.update({ changed })
      return changed
    },
    // after the road network changed (the road tool): the streets' lines again (routes keep theirs: a street of theirs
    // torn down is driven as it was whole, the vehicles hidden over the gap: vehicles.js)
    refresh(change) { layer.update(change); lines() },
    // cut a road off: the far part (gone) and its traffic go, cones close the stub: Borgnäsvägen (r19 + r20) for the
    // airport's earthworks, the road into Hammars (r21 + r22) when Hammars floods. The stub stays open as far as the
    // cones (vehicles turn round at a road's dead end). sink: the far part's meshes stay for something else to take
    // away (Hammars' flood sinks them under the waves)
    cutRoad(stub, gone, on, sink = false) {
      if (sink) close(gone, !!on); else this.showRoad(gone, !on)
      close(stub, !!on)
      if (cones[stub]) cones[stub].visible = !!on
    },
    // the haul tracks to the building sites of the projects bought (done: their ids)
    tips(grey) { for (const p of piles) p.traverse(m => { if (m.isMesh) m.material = grey ? gravelMat : earthMat }) },
    haulRoads(done) { for (const g of haulG.values()) g.visible = false; for (const [id, g] of Object.entries(hauls)) if (done.includes(id)) g.visible = true },
    meshesOf(id) { return layer.meshesOf(id) },
    showRoad(id, on) {
      layer.setVisible(id, on)
      close(id, !on)
    },
  }
}

// ---------- Östbanan ----------
export function buildRail(L, scene) {
  const line = clipToBoard(sampleCurve(L.map.RAIL, 1.5), 0)
  const S = samplesOf(line, L.railY)
  const group = new THREE.Group()
  group.visible = false
  const parts = []
  const ballast = new THREE.Mesh(extrude(S, [[-5.6, -.6], [-4.3, 0], [4.3, 0], [5.6, -.6]], 8), clear(new THREE.MeshStandardMaterial({ map: ballastTexture(), roughness: 1 })))
  ballast.receiveShadow = true
  parts.push(ballast)
  const steel = clear(new THREE.MeshStandardMaterial({ color: 0x8a8f93, metalness: .8, roughness: .3 }))
  for (const t of [-2.4, 2.4]) for (const o of [-.8, .8]) {
    const m = new THREE.Mesh(extrude(S, [[t + o - .13, .2], [t + o - .13, .5], [t + o + .13, .5], [t + o + .13, .2]]), steel)
    parts.push(m)
  }
  // a grassy shoulder down to the ground where the track runs a little above it (up to where it climbs onto a viaduct)
  const ground = (p, o) => L.height(p.x + p.rx * o, p.z + p.rz * o)
  const shoulder = new THREE.Mesh(extrude(S, [[-5.6, -.6], [-8.5, 0], [8.5, 0], [5.6, -.6]], 8,
    (p, o) => Math.abs(o) < 6 ? 0 : p.y - L.height(p.x, p.z) > 1.7 ? -.6 : Math.min(-.6, ground(p, o) - .25 - p.y)), clear(new THREE.MeshStandardMaterial({ color: 0x93ad62, roughness: 1 })))
  shoulder.receiveShadow = true
  // none beside a viaduct's deck, nor down in a cutting or the tunnel: there it is folded away to nothing
  {
    const P = shoulder.geometry.attributes.position, np = 4
    const off = S.map(p => p.y - L.height(p.x, p.z) > 1.4 || (L.tunnelAt && (() => { const t = L.tunnelAt(p.x, p.z); return !!t && t.d < 3 && L.tunnelDrop(t.s) > .3 })()))
    S.forEach((p, i) => {
      if (!off.slice(Math.max(0, i - 3), i + 4).some(Boolean)) return
      for (const [a, b] of [[1, 0], [2, 3]]) P.setXYZ(i * np + a, P.getX(i * np + b), P.getY(i * np + b), P.getZ(i * np + b))
    })
    P.needsUpdate = true
    shoulder.geometry.computeVertexNormals()
  }
  parts.push(shoulder)
  parts.forEach(p => group.add(p))
  bridges(L, S, 5.2, group)
  // sleepers
  const sl = []
  for (let k = 0; k < S.length; k++) for (const t of [-2.4, 2.4]) {
    const p = S[k]
    sl.push({ x: p.x + p.rx * t, y: p.y + .02, z: p.z + p.rz * t, ry: -Math.atan2(p.rz, p.rx), sx: 2.6, sy: .22, sz: .55 })
  }
  const sleepers = instanced(box(1, 1, 1), clear(new THREE.MeshStandardMaterial({ color: 0x5b4a3c, roughness: 1 })), sl, { shadow: false })
  group.add(sleepers)
  // catenary masts with cantilevers over both tracks
  const mastGeo = merge([
    part(box(.4, 9, .4), 0x8d9396, { z: 6.4 }), part(box(.3, .3, 10.6), 0x8d9396, { y: 8.4, z: 1.2 }),
    part(box(.18, 1, .18), 0x5a5f62, { y: 7.6, z: -2.4 }), part(box(.18, 1, .18), 0x5a5f62, { y: 7.6, z: 2.4 }),
  ])
  const masts = [], mastIdx = []
  for (let k = 6; k < S.length; k += 17) {
    const p = S[k]
    // no mast on a road, under a bridge or in the way of one: the wires run on under the bridge on their own
    if ([-6.4, -3.2, 0, 3.2, 6.4].some(o => L.roadD(p.x + p.rx * o, p.z + p.rz * o) < 6)) continue
    // nor up on a viaduct, where its foot would hang beside the deck, nor down a cutting or in the tunnel
    if (p.y - L.height(p.x, p.z) > 1.4 || p.y < L.height(p.x, p.z) - 1.5) continue
    masts.push({ x: p.x, y: p.y - .6, z: p.z, ry: -Math.atan2(-p.rx, p.rz) })
    mastIdx.push(k)
  }
  const mastMesh = instanced(mastGeo, MAT.vc, masts)
  group.add(mastMesh)
  const wires = []
  for (const t of [-2.4, 2.4]) {
    // (down the cuttings to the tunnel's mouths, where they go into the headwall, and none in the tunnel)
    const vis = S.map(p => { const t = L.tunnelAt?.(p.x, p.z); return !(t && t.d < 2 && L.inTunnel(t.s)) }), pts = [], segK = []
    for (let k = 1; k < S.length; k++) if (vis[k - 1] || vis[k]) {
      for (const p of [S[k - 1], S[k]]) pts.push(new THREE.Vector3(p.x + p.rx * t, p.y + 7.15, p.z + p.rz * t))
      segK.push(k)
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts)
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x2a2d2f }))
    l.userData.count = n => { let c = 0; while (c < segK.length && segK[c] <= n) c++; return c * 2 }
    group.add(l); wires.push(l)
  }
  // tunnel portals at both board edges
  const portalGeo = merge([
    part(box(18, 11, 2.4), 0x8d8a82, { y: -1 }),
    part(box(4.6, 6.4, 2.6), 0x1b1a19, { x: -2.4, y: -.6 }), part(box(4.6, 6.4, 2.6), 0x1b1a19, { x: 2.4, y: -.6 }),
    part(box(19, 1, 3), 0x77736b, { y: 10 }),
  ])
  const portals = []
  for (const end of [0, 1]) {
    const k = end ? S.length - 1 - 11 : 11, p = S[k], e = S[end ? S.length - 1 : 0]
    const g = new THREE.Group()
    const face = mesh(portalGeo); face.rotation.y = Math.PI / 2
    const hillLen = Math.hypot(e.x - p.x, e.z - p.z) + 1
    const hill = mesh(merge([part(box(hillLen, 12, 20), 0x6f9a48, { x: (end ? 1 : -1) * hillLen / 2, y: -2 }), part(box(hillLen, 1, 21), 0x7aa552, { x: (end ? 1 : -1) * hillLen / 2, y: 9.6 })]))
    g.add(face, hill)
    g.position.set(p.x, p.y - .4, p.z)
    g.rotation.y = -Math.atan2(-p.rx, p.rz)
    portals.push(g)
    scene.add(g)
  }
  portals.forEach(p => { p.visible = false })
  // the tunnel between Tjusterby C and Gammelbacka (L.tunnel): at each mouth a concrete headwall with two black holes,
  // at the end of a cutting between two concrete retaining walls. The terrain isn't dug: once Östbanan is built its
  // shader leaves a hole over each cutting (attachTerrain), and the walls and a floor close it
  const tun = L.tunnel ? S.map(p => { const t = L.tunnelAt(p.x, p.z); return t && t.d < 2 ? t : null }) : []
  const cutting = k => !!tun[k] && !L.inTunnel(tun[k].s) && L.tunnelDrop(tun[k].s) > .02
  const CW = 6 // the walls' inner faces, out from the middle
  const runsK = runsOf(0, S.length, cutting).map(([a, b]) => [Math.max(0, a - 1), Math.min(S.length, b + 1)])
  const groundAt = (p, o) => L.height(p.x + p.rx * o, p.z + p.rz * o)
  for (const [a, b] of runsK) {
    const R = S.slice(a, b)
    // each wall: inner face from below the floor up to a little over the ground, a coping, and an outer face back down
    for (const side of [-1, 1]) {
      const pos = [], idx = []
      R.forEach((p, i) => {
        const top = Math.max(...[CW, CW + .6, CW + 1.2].map(o => groundAt(p, side * o))) + .25, bot = p.y - .9
        for (const [o, y] of [[CW, bot], [CW, top], [CW + .7, top], [CW + .7, Math.min(bot, top - 2)]]) pos.push(p.x + p.rx * side * o, y, p.z + p.rz * side * o)
        if (i) for (let k = 0; k < 3; k++) { const q = (i - 1) * 4 + k, r = i * 4 + k; idx.push(q, r, q + 1, q + 1, r, r + 1) }
      })
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xaaa69d, roughness: .85, side: THREE.DoubleSide }))
      m.castShadow = m.receiveShadow = true
      group.add(m)
    }
    // the floor between the walls, under the ballast
    const floor = new THREE.Mesh(extrude(R, [[-CW - .05, -.62], [CW + .05, -.62]]), new THREE.MeshStandardMaterial({ color: 0x8f877a, roughness: 1, side: THREE.DoubleSide }))
    floor.receiveShadow = true
    group.add(floor)
  }
  if (L.tunnel) for (const [k, back] of [[tun.findIndex(t => t && L.inTunnel(t.s)), 1], [tun.findLastIndex(t => t && L.inTunnel(t.s)), -1]]) {
    if (k < 0) continue
    const p = S[k], y0 = p.y - 1.4, H = Math.max(groundAt(p, 0), groundAt(p, CW + .7), groundAt(p, -CW - .7)) + .6 - y0
    const W = (CW + .7) * 2
    const g = mesh(merge([
      part(box(W, H, 1.8), 0xa9a59c),
      part(box(W + .6, .5, 2.2), 0x8d8a82, { y: H }),
      part(box(4.6, 6.6, .3), 0x161514, { x: -2.4, y: .8, z: back * 1 }), part(box(4.6, 6.6, .3), 0x161514, { x: 2.4, y: .8, z: back * 1 }),
    ]))
    g.position.set(p.x, y0, p.z); g.rotation.y = Math.atan2(-p.rz, p.rx)
    group.add(g)
  }
  // the terrain: a hole over each cutting (oriented rectangles, a few per cutting so they follow its curve)
  let dig = null, dug = false
  const attachTerrain = terrain => {
    if (!L.tunnel) return
    const rects = []
    for (const [a, b] of runsK) {
      // on to the mouth's middle (runsK: one sample further each way): the headwall closes the end
      for (let i = a; i < b - 1; i += 6) {
        const j = Math.min(b - 1, i + 7), A = S[i], B = S[j], l = Math.hypot(B.x - A.x, B.z - A.z)
        rects.push(new THREE.Vector4((A.x + B.x) / 2, (A.z + B.z) / 2, (B.x - A.x) / l, (B.z - A.z) / l), new THREE.Vector4(l / 2, CW + .05, 0, 0))
      }
    }
    const N = rects.length / 2, uCut = { value: 0 }
    const m = terrain.material, prev = m.onBeforeCompile, key = m.customProgramCacheKey()
    m.customProgramCacheKey = () => key + '|cut' + N
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r)
      sh.uniforms.uCut = uCut
      sh.uniforms.uCutR = { value: rects }
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCutW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCutW;\nuniform float uCut;\nuniform vec4 uCutR[${N * 2}];`)
        .replace('void main() {', `void main() {
  if (uCut > .5) for (int i = 0; i < ${N}; i++) {
    vec4 a = uCutR[i * 2], b = uCutR[i * 2 + 1];
    vec2 d = vCutW.xz - a.xy;
    if (abs(dot(d, a.zw)) < b.x && abs(dot(d, vec2(-a.w, a.z))) < b.y) discard;
  }`)
    }
    m.needsUpdate = true
    // the cuttings go down below the sea's level: a mask over them, drawn after everything solid and before the water
    // (and the ice in winter), keeps the sea sheet out of them (it writes depth only)
    const mask = new THREE.Group()
    for (const [a, b] of runsK) {
      const R = S.slice(a, b).filter(p => p.y - 1 < 2)
      if (R.length < 2) continue
      const mm = new THREE.Mesh(extrude(R.map(p => ({ ...p, y: .12 })), [[-CW - .8, 0], [CW + .8, 0]]), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }))
      mm.renderOrder = .9
      mask.add(mm)
    }
    mask.visible = false
    terrain.parent.add(mask)
    dig = on => { if (on === dug) return; dug = on; mask.visible = on; uCut.value = on ? 1 : 0 }
    dig(progress >= 1)
  }
  // survey stakes before it is built
  const stakes = []
  for (let k = 0; k < S.length; k += 12) { const p = S[k]; stakes.push({ x: p.x, y: L.height(p.x, p.z), z: p.z }) }
  const stakeMesh = instanced(merge([part(box(.4, 2.6, .4), 0xf4f1ea), part(box(.45, .6, .45), 0xd63f2e, { y: 2.2 })]), MAT.vc, stakes, { shadow: false })
  stakeMesh.visible = false
  scene.add(stakeMesh)
  scene.add(group)

  const path = new Path(line, L.railY)
  const portalS = S[11].s
  let progress = 0
  const setProgress = p => {
    progress = p
    const n = Math.floor(p * (S.length - 1))
    for (const m of parts) m.geometry.setDrawRange(0, n * m.geometry.userData.perSample)
    sleepers.count = Math.min(sl.length, n * 2)
    mastMesh.count = mastIdx.filter(k => k <= n).length
    for (const w of wires) w.geometry.setDrawRange(0, w.userData.count(n))
    group.children.forEach(c => { if (!parts.includes(c) && c !== sleepers && c !== mastMesh && !wires.includes(c)) c.visible = p >= 1 })
    portals.forEach((g, i) => { g.visible = i === 0 ? p > .02 : p >= 1 })
  }
  return {
    path, portalS, S,
    plan(on) { stakeMesh.visible = on && progress === 0 },
    show(p) { group.visible = p > 0; setProgress(p); if (p > 0) stakeMesh.visible = false; dig?.(p >= 1) },
    attachTerrain,
    frontAt(p) { return S[Math.floor(p * (S.length - 1))] },
  }
}

// ---------- an old single track (Lovisa's freight line to Lahti and the harbour): no wires, always there ----------
export function buildTrack(L, scene, line) {
  const S = samplesOf(line, L.railY)
  const group = new THREE.Group()
  const ballast = new THREE.Mesh(extrude(S, [[-3.2, -.6], [-2.2, 0], [2.2, 0], [3.2, -.6]], 8), clear(new THREE.MeshStandardMaterial({ map: ballastTexture(), roughness: 1, color: 0xb8ac98 })))
  ballast.receiveShadow = true
  group.add(ballast)
  const steel = clear(new THREE.MeshStandardMaterial({ color: 0x7a6f66, metalness: .6, roughness: .5 }))
  for (const o of [-.8, .8]) group.add(new THREE.Mesh(extrude(S, [[o - .13, .2], [o - .13, .5], [o + .13, .5], [o + .13, .2]]), steel))
  bridges(L, S, 3, group)
  const sl = S.map(p => ({ x: p.x, y: p.y + .02, z: p.z, ry: -Math.atan2(p.rz, p.rx), sx: 2.6, sy: .22, sz: .55 }))
  group.add(instanced(box(1, 1, 1), clear(new THREE.MeshStandardMaterial({ color: 0x4f4034, roughness: 1 })), sl, { shadow: false }))
  scene.add(group)
  return { path: new Path(line, L.railY), group }
}
