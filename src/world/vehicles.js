// The systems that drive the vehicles: tractors, trucks, buses, trains, cars, the plane. The models are in src/assets/vehicles/.
import * as THREE from 'three'
import { AIR } from '../data.js'
import { rng, clamp, smooth, lerp } from './geo.js'
import { part, box, MAT } from './kit.js'
import { fromRunway, SITES, KUNGS_MEET, SNIGEL_MEET } from './land.js'
import { traffic } from './traffic.js'
import { MAP_CAP, STRESS_MAX } from '../caps.js'
import { buildLights } from './lights.js'
import { moverTakes, carTakes, oncomingMutual } from './signal.js'
import { TONE, OLD_SHARE, parkFade } from './beam.js'
import { MODELS as BASE_MODELS } from '../assets/vehicles/models.js'
import { lamps, vehicle } from '../assets/vehicles/parts.js'
import { KINGPIN, TRAILER_AXLE } from '../assets/vehicles/tanker.js'
import { sticker } from '../assets/vehicles/dumpTruck.js'
import { LOWBOY_DECK, LOWBOY_NOSE } from '../assets/vehicles/lowboy.js'
import { turnsCached, blinkSide } from './blinker.js'
import { amberGlow, redGlow, noPick, beamMat, beamsAt, lampMat, lampTone, headlights, beamPair, beamNight } from '../assets/vehicles/lights.js'
import { locoGeo, midGeo } from '../assets/vehicles/train.js'
import { freightLocoGeo, tankGeo } from '../assets/vehicles/freight.js'
import { carGeo, carLamps } from '../assets/vehicles/car.js'
import { cruiserBody, cruiserRoof, cruiserRest, CRUISER_PAINT, cruiserLamps, AMBER_AT, TAIL_AT, cruiserAmber, cruiserTail, CRUISER_BEAM } from '../assets/vehicles/cruiser.js'
import { raggCar } from '../assets/vehicles/raggare.js'
import { planeGeo } from '../assets/vehicles/plane.js'

// articulate(o, on): swing a semi-trailer (o.userData.trailer) after its tractor, o just posed. On a path (on: { P, s, dir, m },
// m: the lane it is in, as poseOnPath's offset is multiplied: -1 out in the other lane, overtaking;
// o posed at s) its axles run on the path TRAILER_AXLE behind the kingpin, so standing still on it the trailer lies along
// the road. Past a path's ends the axles are dragged by the kingpin (a tractrix). Off a path (on null: the three-point
// turn at Snigel, whose arcs are too tight for a semi) it stays straight behind the cab. Where o was put down somewhere
// new (bought, back on the board) the trailer starts straight behind it; it never folds past FOLD
const FOLD = 1.1, _ta = [0, 0, 0]
export function articulate(o, on = null) {
  const tr = o.userData.trailer
  if (!tr) return
  const k = o.base ?? 1, KP = KINGPIN * k, yaw = o.rotation.y, fx = Math.cos(yaw), fz = -Math.sin(yaw), L = -TRAILER_AXLE * k
  const hx = o.position.x + fx * KP, hz = o.position.z + fz * KP
  let A = tr.userData.axle
  const sa = on && on.s - on.dir * (L - KP)
  if (on && sa >= 0 && sa <= on.P.len) {
    // (out passing, on.m the lane factor: the axles follow the tractor's track, its lane factor where it was at sa)
    const mh = tr.userData.mh ??= []
    if (mh.P !== on.P || mh.dir !== on.dir) { mh.length = 0; mh.P = on.P; mh.dir = on.dir }
    const m = on.m ?? 1
    if (!mh.length || (on.s - mh[mh.length - 1][0]) * on.dir > .3) mh.push([on.s, m]); else mh[mh.length - 1][1] = m
    while (mh.length > 2 && (sa - mh[1][0]) * on.dir > 0) mh.shift()
    let ma = mh[0][1]
    for (let i = 0; i < mh.length - 1; i++) {
      const a = mh[i], b = mh[i + 1]
      if ((sa - a[0]) * on.dir >= 0 && (b[0] - sa) * on.dir >= 0) { ma = lerp(a[1], b[1], (sa - a[0]) / ((b[0] - a[0]) || 1)); break }
    }
    on.P.side(sa, on.P.laneAt(sa) * on.dir * ma, _ta)
    A = tr.userData.axle = [_ta[0], _ta[2]]
  } else if (!A || Math.abs(Math.hypot(hx - A[0], hz - A[1]) - L) > 2) A = tr.userData.axle = [hx - fx * L, hz - fz * L]
  const d = Math.hypot(hx - A[0], hz - A[1]) || 1
  let rel = Math.atan2(-(hz - A[1]) / d, (hx - A[0]) / d) - yaw
  rel = Math.atan2(Math.sin(rel), Math.cos(rel))
  if (!on) rel = 0
  if (Math.abs(rel) > FOLD) rel = Math.sign(rel) * FOLD
  const ty = yaw + rel
  A[0] = hx - Math.cos(ty) * L; A[1] = hz + Math.sin(ty) * L
  tr.rotation.y = rel
}
// the high beams flashed: on and off twice a second while v.flash counts down
export const flashOf = v => v.flash > 0 && (v.flash % .5) < .25 ? 1 : 0

// sizes on the board: the road cars (and Ville's) at CAR_SIZE, the trucks, dump trucks, buses, the low-loader, the
// excavator and the tractors at BIG_SIZE of the models' own. Each model is scaled as a whole (o.base, the scale it has when
// fully there: the fade in and out multiply it), so its own parts (trailer, tipper, lamps) keep their places on it
export const CAR_SIZE = .8, BIG_SIZE = .7
// a truck or bus waits at a red light this much further back than a car's stop line (lights.js stop, traffic.js BOX), so
// one turning in from the road across can swing round its front (they cut the corner more than a car). (Not the cars as
// well: stress-tested, their queues then spill back into the junctions behind on the old Helsinki road)
const LIGHT_BACK = 2.5
// the player's vehicles' collision boxes: [half length, half width] as the models are drawn (unscaled; all at BIG_SIZE
// on the map), the cab and body, not the mirrors (vehicles.js movers, pathClear, the cars)
const BOX = { lastbil: [6.05, 1.75], buss: [6.55, 1.45], dumper: [6.1, 1.75], sopbil: [6, 1.6], trailer: [5.6, 1.7], hax: [5.2, 1.5], ville: [1.93, .9] }
// a bus at a stop: how long it indicates before it leaves (s), and how far a car must reach past its tail to count as
// beside it rather than behind (see shuttle)
const BUS_BLINK = 1.3, BUS_BESIDE = 1.5
const sized = (o, k) => { o.base = k; o.scale.setScalar(k); return o }
// the models as sized on the board (the assets' own, BASE_MODELS, stay at their own size)
export const MODELS = { ...BASE_MODELS }
for (const k of ['traktor', 'lastbil', 'dumper', 'lowboy', 'digger', 'sopbil', 'buss']) { const f = MODELS[k]; MODELS[k] = (...a) => sized(f(...a), BIG_SIZE) }
{ const f = MODELS.ville; MODELS.ville = (...a) => sized(f(...a), CAR_SIZE) }
const baseOf = o => o.base ?? 1

// trapezoid speed profile: distance covered after time t over a leg of length D
function legTime(D, V, A) { const ta = V / A; return D > V * ta ? D / V + ta : 2 * Math.sqrt(D / A) }
function legPos(D, V, A, t) {
  const T = legTime(D, V, A), ta = Math.min(V / A, T / 2), vm = A * ta
  if (t <= 0) return 0
  if (t >= T) return D
  if (t < ta) return .5 * A * t * t
  if (t > T - ta) return D - .5 * A * (T - t) ** 2
  return .5 * A * ta * ta + vm * (t - ta)
}

const _p = [0, 0, 0], _q = [0, 0, 0]
// put obj between two points on a path at s±wb/2, offset sideways
export function poseOnPath(obj, path, s, off, wb, dir) {
  path.side(s - dir * wb / 2, off, _p); path.side(s + dir * wb / 2, off, _q)
  obj.position.set((_p[0] + _q[0]) / 2, (_p[1] + _q[1]) / 2, (_p[2] + _q[2]) / 2)
  const dx = _q[0] - _p[0], dy = _q[1] - _p[1], dz = _q[2] - _p[2]
  obj.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz)))
}

// A three-point turn from pose A to pose B ({ x, y, z, yaw }; B facing back the way A faces, somewhere beside it): forward
// round to one side, back, and forward round again to face the other way, each a circular arc (radii R1, R2, R3 solved
// for so it ends on B), with a pause at each change of gear. Returns { T, at(t) -> { x, z, yaw, f } } or null if B is
// not a turn round from A or the turn would take arcs too tight or too wide
const H1 = 1.05, H2 = 2, TP_V = 3.6, TP_PAUSE = .6
const D1 = [Math.sin(H1), 1 - Math.cos(H1)], D2 = [Math.sin(H1) - Math.sin(H2), Math.cos(H2) - Math.cos(H1)], D3 = [-Math.sin(H2), 1 + Math.cos(H2)]
export function threePoint(A, B) {
  if (Math.cos(B.yaw - A.yaw) > -.8) return null
  const fx = Math.cos(A.yaw), fz = -Math.sin(A.yaw), lx = -Math.sin(A.yaw), lz = -Math.cos(A.yaw) // forward, and left
  const dx = B.x - A.x, dz = B.z - A.z, X = dx * fx + dz * fz, Wl = dx * lx + dz * lz
  const sg = Wl < 0 ? -1 : 1, W = Math.abs(Wl) // (round to the right: mirrored)
  const det = D2[0] * D3[1] - D2[1] * D3[0]
  for (const R1 of [6, 5, 7, 4.5, 8, 4]) {
    const bx = X - R1 * D1[0], bz = W - R1 * D1[1]
    const R2 = (bx * D3[1] - bz * D3[0]) / det, R3 = (D2[0] * bz - D2[1] * bx) / det
    if (!(R2 > 3 && R3 > 3 && R2 < 16 && R3 < 16)) continue
    // each leg: its radius, the headings it turns between, which way it drives, and when it starts
    const legs = [[R1, 0, H1, 1], [R2, H1, H2, -1], [R3, H2, Math.PI, 1]], starts = [], P0 = [[0, 0]]
    let T = 0
    legs.forEach(([R, h0, h1, g], k) => {
      starts.push(T); T += R * (h1 - h0) / TP_V + (k < 2 ? TP_PAUSE : 0)
      const p = P0[k], d = [g * R * (Math.sin(h1) - Math.sin(h0)), g * R * (Math.cos(h0) - Math.cos(h1))]
      P0.push([p[0] + d[0], p[1] + d[1]])
    })
    const at = t => {
      let k = t >= starts[2] ? 2 : t >= starts[1] ? 1 : 0
      const [R, h0, h1, g] = legs[k], dur = R * (h1 - h0) / TP_V
      const u = smooth(0, 1, clamp((t - starts[k]) / dur, 0, 1)), h = h0 + (h1 - h0) * u
      const lxp = P0[k][0] + g * R * (Math.sin(h) - Math.sin(h0)), lzp = P0[k][1] + g * R * (Math.cos(h0) - Math.cos(h))
      return { x: A.x + lxp * fx + sg * lzp * lx, z: A.z + lxp * fz + sg * lzp * lz, yaw: A.yaw + sg * h, f: clamp(t / T, 0, 1), back: g < 0 }
    }
    return { T, at }
  }
  return null
}

// bendCost(P): slower round bends, by the clock (P.cost, as infra.js slowIn: the clock's length of the way, and inv: how far
// along it is at a clock length), for a shuttle's path that has no cost of its own: a unit of the way takes up to 2.5
// times as long where the road turns, easing in before the bend and out after it, so a long truck doesn't whip round a
// roundabout at full speed. rate(P, s), if given: the share of its speed it goes at s as well (vehicles' paceAt), which
// replaces any cost of the path's own but a bus line's
const _bc0 = [0, 0], _bc1 = [0, 0]
function bendCost(P, rate = null) {
  if (P.bent || P.cost?.left || (P.cost && !rate)) return P
  P.bent = true
  const n = P.n, k = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = P.dir(P.s[i] - 5, 3, _bc0), b = P.dir(P.s[i] + 5, 3, _bc1)
    k[i] = 1 / clamp(1 - Math.acos(clamp(a[0] * b[0] + a[1] * b[1], -1, 1)) * .5, .4, 1)
  }
  const c = new Float32Array(n)
  for (let i = 1, lo = 0, hi = 0; i < n; i++) {
    // (the slowest within 12 units, less so further off)
    while (P.s[i] - P.s[lo] > 12) lo++
    while (hi < n - 1 && P.s[hi + 1] - P.s[i] <= 12) hi++
    let m = 1
    for (let j = lo; j <= hi; j++) m = Math.max(m, 1 + (k[j] - 1) * (1 - Math.abs(P.s[j] - P.s[i]) / 16))
    c[i] = c[i - 1] + (P.s[i] - P.s[i - 1]) * m / (rate ? rate(P, (P.s[i] + P.s[i - 1]) / 2) : 1)
  }
  P.cost = {
    len: c[n - 1],
    inv: x => { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= x) lo = m; else hi = m } return P.s[lo] + (P.s[hi] - P.s[lo]) * clamp((x - c[lo]) / ((c[hi] - c[lo]) || 1), 0, 1) },
  }
  return P
}

// a single leg from pose A to pose B along a smooth curve (a cubic through their headings), forward or reversing (back):
// { T, at(t) } like threePoint's, for the dump trucks' dock at Box Schakt (roam's dock)
export function legTo(A, B, back = false) {
  const g = back ? -1 : 1, dA = [Math.cos(A.yaw) * g, -Math.sin(A.yaw) * g], dB = [Math.cos(B.yaw) * g, -Math.sin(B.yaw) * g]
  const k = Math.hypot(B.x - A.x, B.z - A.z) * .45, P1 = [A.x + dA[0] * k, A.z + dA[1] * k], P2 = [B.x - dB[0] * k, B.z - dB[1] * k]
  const N = 48, pts = [], len = [0]
  for (let i = 0; i <= N; i++) {
    const u = i / N, a = (1 - u) ** 3, b = 3 * u * (1 - u) ** 2, c = 3 * u * u * (1 - u), d = u ** 3
    pts.push([a * A.x + b * P1[0] + c * P2[0] + d * B.x, a * A.z + b * P1[1] + c * P2[1] + d * B.z])
    if (i) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  }
  const T = len[N] / TP_V + .4, yawAt = i => { const p = pts[Math.max(0, i - 1)], q = pts[Math.min(N, i + 1)]; return Math.atan2(-(q[1] - p[1]) * g, (q[0] - p[0]) * g) }
  const yaws = pts.map((_, i) => i === 0 ? A.yaw : i === N ? B.yaw : yawAt(i))
  for (let i = 1; i <= N; i++) yaws[i] = yaws[i - 1] + Math.atan2(Math.sin(yaws[i] - yaws[i - 1]), Math.cos(yaws[i] - yaws[i - 1]))
  return {
    T, back,
    at(t) {
      const want = smooth(0, 1, clamp(t / T, 0, 1)) * len[N]
      let i = 0; while (i < N - 1 && len[i + 1] < want) i++
      const f = clamp((want - len[i]) / ((len[i + 1] - len[i]) || 1), 0, 1)
      return { x: lerp(pts[i][0], pts[i + 1][0], f), z: lerp(pts[i][1], pts[i + 1][1], f), yaw: lerp(yaws[i], yaws[i + 1], f), f: clamp(t / T, 0, 1), back }
    },
  }
}

const GOLD = .6180339887
export function buildVehicles(L, scene, infra, rail, emit, hooks) {
  const root = new THREE.Group()
  scene.add(root)
  const all = [] // pickable { obj, kind }
  const lights = buildLights(L, root)
  // the world clock (update's t): a vehicle grows in over its first moments after it is bought (userData.born)
  let worldT = 0
  // debug mode's stress test: the fleets drawn up to stress times their cap (MAP_CAP), and as many times the road cars
  let stress = 1
  // ----- keeping out of each other's way -----
  // movers: the player's vehicles on the roads this frame (where they were last drawn), for the cars and each other.
  // clearAhead(o, half, self): how much room there is in front of o (its half length half) before the nearest thing in
  // its way: one of those, or a car, going its way or across it (not coming the other way); and block: what that is
  const movers = []
  // the traffic lights' junction boxes (lights.js, signal.js): is anyone in light's box now (its all-red waits for the
  // box to clear), and is there room past it on P for something half long going dir (if not, it waits at the stop line
  // on green too, rather than stand in the box when the other way gets green)
  const inBox = (light, x, z) => Math.hypot(x - light.x, z - light.z) < light.stop - .5
  const lightLoad = []
  function boxBusy(light) {
    for (const m of movers) for (const k of [-.9, 0, .9]) if (inBox(light, m.x + m.hx * m.half * k, m.z + m.hz * m.half * k)) return true
    for (const c of cars) if (c.P && shown(c) && !(c.wait > 0) && !(c.ghost > 0) && (inBox(light, c.x, c.z) || inBox(light, c.x - c.hx * CAR_L / 2, c.z - c.hz * CAR_L / 2))) return true
    return false
  }
  // (roomBy: what takes the room, for debug mode. Only what goes its way, or across it, counts: signal.js moverTakes)
  let roomBy = null
  function roomPast(P, X, dir, half, self) {
    roomBy = null
    const s0 = X.s + dir * X.light.stop
    for (let u = 1; u <= 2 * half + 4; u += 2) {
      const s = s0 + dir * u
      if (s < 0 || s > P.len) break
      // (fx, fz: its way of travel there)
      const i = P.index(s), x = P.x[i], z = P.z[i]
      const j = Math.min(P.n - 1, Math.max(0, i + dir)), tl = Math.hypot(P.x[j] - x, P.z[j] - z) || 1, fx = (P.x[j] - x) / tl, fz = (P.z[j] - z) / tl
      for (const m of movers) if (m.ref !== self && moverTakes(x, z, fx, fz, m)) { roomBy = m.ref; return false }
      for (const c of cars) if (c.P && shown(c) && !(c.wait > 0) && !(c.ghost > 0) && c.v < 1.5 && carTakes(x, z, fx, fz, c, 1.8)) { roomBy = c; return false }
    }
    return true
  }
  // (debug mode's log, src/debuglog.js: who gave up waiting and drove through (ghost), who took the way (boss); index.js
  // drains it)
  const dbgEvents = []
  let dbgOn = false
  const dbgEv = (type, x) => { if (dbgOn && dbgEvents.length < 500) dbgEvents.push([type, x]) }
  let block = null
  const ahead = (x, y, z, fx, fz, half, px, py, pz, hx, hz, h, reach, lat = 2.3) => {
    const dx = px - x, dz = pz - z, along = dx * fx + dz * fz
    if (along <= 0 || along > reach + h + half || Math.abs(dx * fz - dz * fx) > lat || Math.abs(py - y) > 2.5 || hx * fx + hz * fz < -.3) return Infinity
    return along - h - half
  }
  // laneBusy(o, half, self, back, front): is anything going o's way beside it, within its lane or the next (a bus in a
  // bay: the lane it pulls out into), from back behind its middle to front ahead of it?
  const besideIn = (x, y, z, fx, fz, px, py, pz, hx, hz, back, front) => {
    const dx = px - x, dz = pz - z, along = dx * fx + dz * fz
    return along > -back && along < front && Math.abs(dx * fz - dz * fx) < 5.4 && Math.abs(py - y) < 2.5 && hx * fx + hz * fz > .5
  }
  function laneBusy(o, self, back, front) {
    const x = o.position.x, y = o.position.y, z = o.position.z, fx = Math.cos(o.rotation.y), fz = -Math.sin(o.rotation.y)
    for (const m of movers) if (m.ref !== self && besideIn(x, y, z, fx, fz, m.x, m.y, m.z, m.hx, m.hz, back + m.half, front + m.half)) return true
    for (const c of cars) if (c.P && c.wait <= 0 && !(c.ghost > 0) && shown(c) && besideIn(x, y, z, fx, fz, c.x, c.y, c.z, c.hx, c.hz, back + CAR_L / 2, front + CAR_L / 2)) return true
    return false
  }
  // how far (x, z) is from m's body: a line from its back to its front (half: its half length), a little in from each end
  // (rectD: from its collision box, the rectangle it covers, half long and hw wide either side, 0 inside it)
  const rectD = (x, z, m, half = m.half, hw = m.hw) => {
    const dx = x - m.x, dz = z - m.z, u = Math.abs(dx * m.hx + dz * m.hz) - half, w = Math.abs(-dx * m.hz + dz * m.hx) - hw
    return Math.hypot(Math.max(0, u), Math.max(0, w))
  }
  const bodyD = (x, z, mx, mz, hx, hz, half) => {
    const t = clamp((x - mx) * hx + (z - mz) * hz, -(half - .5), half - .5)
    return Math.hypot(x - mx - hx * t, z - mz - hz * t)
  }
  // two big ones meeting in a bend, each held up by the other (heldBy, last frame), coming towards each other (fx fz:
  // self's way there; oncomingMutual in signal.js): they are passing, not queueing, and only the corners of their long
  // boxes swing across the middle of the bend. Then only the other's middle line in self's lane holds it (bodyD), not
  // any corner of its box (without this both stood for good)
  const meets = (u, self, fx, fz) => !!self && oncomingMutual(self, u.ref, u.hx * fx + u.hz * fz)
  // the room ahead of a mover along its own way (P from s, dir its way, in its lane at m times the lane: overtaking, -1),
  // to anything whose body is on it: round a roundabout or a bend too, where clearAhead's straight look misses things.
  // Returns the gap; pathBy: what is there
  let pathBy = null
  const _pw = [0, 0]
  function pathClear(P, s, dir, half, self, reach = 24, m = 1) {
    let best = Infinity; pathBy = null
    const hw = self?.hw ?? 1.2
    for (let k = half + 1; k <= half + reach; k += 1.5) {
      const sk = s + dir * k
      if (sk < 0 || sk > P.len) break
      P.side(sk, P.laneAt(sk) * dir * m, _pc)
      const x = _pc[0], y = _pc[1], z = _pc[2], g = k - half - 1
      // (the way it goes there: something facing it counts only right in its lane, not one beside it, waiting by the lane
      // beside to come into a roundabout, unless it is out passing in this lane)
      const w = P.dir(sk, 2, _pw), wx = w[0] * dir, wz = w[1] * dir
      for (const u of movers) {
        if (u.ref === self || Math.abs(u.x - x) > u.half + 3 || Math.abs(u.z - z) > u.half + 3 || Math.abs(u.y - y) > 2.5) continue
        if (meets(u, self, wx, wz)) { if (bodyD(x, z, u.x, u.z, u.hx, u.hz, u.half) < hw + .2) { best = g; pathBy = u.ref; break } continue }
        // (its collision box against ours, a nose as wide as we are, hw; one in the lane beside, going our way or the
        // other, is just clear of it)
        const facing = u.hx * wx + u.hz * wz < -.3 && !(u.ref?.ov > .3)
        if (rectD(x, z, u) < hw + (facing ? -.15 : -.05)) { best = g; pathBy = u.ref; break }
      }
      if (best < Infinity) break
      for (const c of cars) {
        if (!c.P || c.wait > 0 || c.ghost > 0 || !shown(c) || Math.abs(c.x - x) > 5 || Math.abs(c.z - z) > 5 || Math.abs(c.y - y) > 2.5) continue
        if (rectD(x, z, c, CAR_L / 2, CAR_HW) < hw + (c.hx * wx + c.hz * wz < -.3 ? -.15 : -.05)) { best = g; pathBy = c; break }
      }
      if (best < Infinity) break
    }
    return best
  }
  // anything in the other lane ahead along P (s on, dir its way, for len), whichever way it goes: no overtaking then
  function otherLaneBusy(P, s, dir, len, self) {
    for (let k = 0; k <= len; k += 3) {
      const sk = s + dir * k
      if (sk < 0 || sk > P.len) break
      P.side(sk, -P.laneAt(sk) * dir, _pc)
      const x = _pc[0], z = _pc[2]
      for (const u of movers) if (u.ref !== self && Math.abs(u.x - x) < u.half + 3 && Math.abs(u.z - z) < u.half + 3 && bodyD(x, z, u.x, u.z, u.hx, u.hz, u.half) < 2.4) return true
      for (const c of cars) if (c.P && shown(c) && !(c.ghost > 0) && Math.abs(c.x - x) < 5 && Math.abs(c.z - z) < 5 && bodyD(x, z, c.x, c.z, c.hx, c.hz, CAR_L / 2) < 2.4) return true
    }
    return false
  }
  // how fast the player's trucks go at s along P, as a share of their speed (the E18's): a little slower on the other
  // roads, slow in car parks, across fields, in loops and round roundabouts, and near Kungsporten, Kullo åkeri, Box
  // Schakt, Biltema and Snigel (pacedAt: the same, smoothed over a few units either side)
  const SLOW_IDS = new Set(['lot', 'field', 'loopin', 'loopout', 'ring']), SLOW_NEAR = [[SITES.kungsporten, 45], [SITES.depot, 45], [SITES.schakt, 40], [SITES.biltema, 32], [SITES.snigel, 32]]
  const paceAt = (P, s) => {
    const id = P.ids?.[P.index(clamp(s, 0, P.len))] ?? ''
    let f = id === 'e18' || id.startsWith('ramp') ? 1 : SLOW_IDS.has(id) ? .45 : .8
    P.at(clamp(s, 0, P.len), _pc)
    for (const [[x, z], r] of SLOW_NEAR) { const d = Math.hypot(_pc[0] - x, _pc[2] - z); if (d < r) f = Math.min(f, lerp(.5, f, smooth(r * .4, r, d))) }
    return f
  }
  const pacedAt = (P, s) => (paceAt(P, s - 6) + paceAt(P, s) + paceAt(P, s + 6)) / 3
  function clearAhead(o, half, self, reach = 26) {
    const x = o.position.x, y = o.position.y, z = o.position.z, fx = Math.cos(o.rotation.y), fz = -Math.sin(o.rotation.y)
    let best = Infinity; block = null
    for (const m of movers) {
      // (nor one waiting for self: its straight look sees one pointed at it that its way out turns away from, as a tanker
      // leaving Snigel's lot at one waiting to turn in; pathClear still stops it for anything really on its way)
      if (m.ref === self || (self && m.ref?.heldBy === self)) continue
      // (a bus pulling out of a bay ahead, indicating: the trucks behind in the lane beside stop for it too)
      const lat = m.ref?.yieldOut ? 4.8 : 2.3
      // (its middle, and its back end: on a bend a long one's middle can be out of line while its back is right ahead)
      const g = Math.min(ahead(x, y, z, fx, fz, half, m.x, m.y, m.z, m.hx, m.hz, m.half, reach, lat),
        ahead(x, y, z, fx, fz, half, m.x - m.hx * (m.half - 1), m.y, m.z - m.hz * (m.half - 1), m.hx, m.hz, 1, reach, lat))
      if (g < best) { best = g; block = m.ref }
    }
    for (const c of cars) {
      if (!c.P || c.wait > 0 || c.ghost > 0 || !shown(c)) continue
      const g = ahead(x, y, z, fx, fz, half, c.x, c.y, c.z, c.hx, c.hz, CAR_L / 2, reach)
      if (g < best) { best = g; block = c }
    }
    return best
  }
  // ----- overtaking, and the high beams -----
  // A truck held up behind a car (a slow one, not one held for good reason) for LATE seconds, or behind its timetable
  // (late), flashes its high beams at it (v.flash) and, where the road ahead is its own (no E18, ramps, tracks, lights)
  // and about straight, with nothing coming the other way for PASS_LOOK, pulls out into the other lane and passes: v.ov
  // eases from 0 (its lane) to 1 (the other: passLane), and back once what it passed is behind it. Cars coming the other way
  // stop for one out in their lane (the movers in updateCars). Ville (reckless) goes at once, round bends, and looks less far.
  const LATE = 3, PASS_LOOK = 130, _pd0 = [0, 0], _pd1 = [0, 0], _pc = [0, 0, 0]
  let nightK = 0
  const isCar = b => !!b && b.kind != null && b.vf != null
  // what is coming the other way within reach, in either lane in front of o: [distance, the car or mover's ref]
  function oncoming(o, reach, self) {
    const x = o.position.x, y = o.position.y, z = o.position.z, fx = Math.cos(o.rotation.y), fz = -Math.sin(o.rotation.y)
    let best = Infinity, by = null
    const test = (px, py, pz, hx, hz, ref) => {
      const dx = px - x, dz = pz - z, along = dx * fx + dz * fz
      if (along > 0 && along < reach && along < best && Math.abs(dx * fz - dz * fx) < 5.5 && Math.abs(py - y) < 3 && hx * fx + hz * fz < -.5) { best = along; by = ref }
    }
    for (const m of movers) if (m.ref !== self) test(m.x, m.y, m.z, m.hx, m.hz, m.ref)
    for (const c of cars) if (c.P && shown(c) && !(c.ghost > 0)) test(c.x, c.y, c.z, c.hx, c.hz, c)
    return [best, by]
  }
  // is P, from s on for len (dir its way), an ordinary road of its own, about straight (bendy: any bend) and without lights?
  function passable(P, s, dir, len, bendy = false) {
    const id = P.ids?.[P.index(s)]
    if (!id || id === 'e18' || id === 'field' || id === 'lot' || id.startsWith('ramp') || Math.abs(P.laneAt(s)) > 2) return false
    for (let k = 4; k <= len; k += 4) { const sk = s + dir * k; if (sk < 0 || sk > P.len || P.ids[P.index(sk)] !== id) return false }
    if (!bendy) {
      const a = P.dir(s, 3, _pd0)
      for (const k of [len / 2, len]) { const b = P.dir(s + dir * k, 3, _pd1); if (a[0] * b[0] + a[1] * b[1] < .94) return false }
    }
    // (nor lights for a good way on: one out passing never comes to a red light in the other lane)
    for (const X of lights.onPath(P)) { const d = (X.s - s) * dir; if (d > -12 && d < len + 140) return false }
    return true
  }
  // each frame for vehicle v (object o on P at s going dir, half its half length), held back to follow (0..1) by `by`:
  // late, whether it is behind its timetable. Returns the follow to use (1 while it is out passing: the car it passes is
  // beside it, not in its way). hooks.onClose(v, other): Ville out passing with something coming close at him
  function passStep(v, o, P, s, dir, half, by, follow, dt, late = false, reckless = false) {
    const fx = Math.cos(o.rotation.y), fz = -Math.sin(o.rotation.y)
    if (v.flash > 0) v.flash -= dt
    if (v.ovOn) {
      const pb = v.ovBy, [on, who] = oncoming(o, 14 + half, v)
      if (reckless && on < 6 + half && !v.ovClose) { v.ovClose = true; onClose?.(v, who) }
      // past it (or it is gone): back into its lane, now clear ahead of what it passed
      const bp = pb?.obj ? pb.obj.position : pb, gone = !pb || (pb.obj ? !pb.obj.visible : !pb.P || !shown(pb))
      const behind = gone || (o.position.x - bp.x) * fx + (o.position.z - bp.z) * fz > half + (pb.obj ? 5.6 * BIG_SIZE : CAR_L / 2) + (reckless ? 1 : 3)
      // (not reckless: something coming in the other lane before it is alongside what it is passing: back in behind it)
      const back = !reckless && !gone && (o.position.x - bp.x) * fx + (o.position.z - bp.z) * fz < -(half + (pb.obj ? 5.6 : CAR_L / 2) - 1) && otherLaneBusy(P, s, dir, 45 + half, v)
      if (behind || back || (v.ovT += dt) > 10) { v.ovOn = false; v.ovBy = null }
      else {
        // (another car going its way, out in the lane it is in: behind that)
        return Math.min(1, clamp((clearAheadIn(o, half, v) - 3) / 8, 0, 1))
      }
    } else if ((isCar(by) || (reckless && by?.obj)) && follow < .9) {
      v.stuckT = (v.stuckT || 0) + dt
      const want = reckless ? v.stuckT > .4 : v.stuckT > LATE || (late && v.stuckT > 1)
      if (want && !(v.flash > 0) && !v.flashed) { v.flash = reckless ? 1 : 1.5; v.flashed = true }
      if (want && !(v.flash > 0) && passable(P, s, dir, reckless ? 30 : 60, reckless) && oncoming(o, reckless ? 45 : PASS_LOOK, v)[0] === Infinity && (reckless || !otherLaneBusy(P, s, dir, PASS_LOOK, v))) {
        Object.assign(v, { ovOn: true, ovBy: by, ovT: 0, ovClose: false, stuckT: 0, flashed: false })
        return 1
      }
    } else { v.stuckT = 0; v.flashed = false }
    return follow
  }
  // the room ahead of o in the lane it has pulled out into: only what is going its way there (the cars it passes are not)
  function clearAheadIn(o, half, self) {
    const x = o.position.x, y = o.position.y, z = o.position.z, fx = Math.cos(o.rotation.y), fz = -Math.sin(o.rotation.y)
    let best = Infinity
    for (const m of movers) if (m.ref !== self) best = Math.min(best, ahead(x, y, z, fx, fz, half, m.x, m.y, m.z, m.hx, m.hz, m.half, 20, 1.6))
    for (const c of cars) if (c.P && c.wait <= 0 && !(c.ghost > 0) && shown(c)) best = Math.min(best, ahead(x, y, z, fx, fz, half, c.x, c.y, c.z, c.hx, c.hz, CAR_L / 2, 20, 1.6))
    return best
  }
  // ease v.ov towards out (1) or in (0) over about a second and a half; the lane offset to pose it at is lane * passLane(v)
  const passLane = (v, dt) => { v.ov = clamp((v.ov || 0) + (v.ovOn ? 1 : -1) * dt / 1.4, 0, 1); return 1 - 2 * smooth(0, 1, v.ov) }
  let onClose = null
  // held for good reason (a red light, the blockade, a turn at Snigel to wait for, or behind one that is): nobody
  // gives up waiting behind it and drives through
  // Each keeps root (held itself for good reason) and heldBy (what it waits behind); legit follows heldBy to a root, so
  // a ring of vehicles each waiting behind the next (round a roundabout) never counts as held for good reason and
  // gives up in time
  const legit = b => { for (let i = 0; b && i < 12; i++) { if (b.root) return true; b = b.heldBy } return false }
  // Nobody drives through anybody to get on: a vehicle waits its turn in the queue. Only a true deadlock (stuck: a ring of
  // vehicles each waiting behind the next, back round to itself) is broken, by one of them driving through after PATIENT
  // seconds; any other wait that isn't for good reason (behind a car waiting for a junction) only after STUCK_LONG
  const PATIENT = 10, STUCK_LONG = 45
  const inCycle = x => { let b = x.heldBy; for (let i = 0; b && i < 16; i++) { if (b === x) return true; b = b.heldBy } return false }
  const givesUp = (x, t) => t > STUCK_LONG || (t > PATIENT && inCycle(x))
  // ----- roundabouts: give way to the traffic on the ring -----
  // The fleets' paths round a roundabout are their 'ring' pieces (infra.js ringWay). Before each (on its way in, either way
  // along the path) a vehicle stops at the give-way line, the ring's outer edge, while anything on the ring is coming up to
  // where it joins it, or is there (ringYield: the share of its speed it may run at)
  const RBS = (L.map.roundabouts ?? []).map(rb => ({ C: rb.at, ro: rb.ro, ri: rb.ri, rl: (rb.ro + rb.ri) / 2 }))
  function ringRuns(P) {
    if (P.rings) return P.rings
    P.rings = []
    if (!RBS.length || !P.ids) return P.rings
    const d = (i, rb) => Math.hypot(P.x[i] - rb.C[0], P.z[i] - rb.C[1])
    for (let i = 0; i < P.n; i++) {
      if (P.ids[i] !== 'ring' || (i > 0 && P.ids[i - 1] === 'ring')) continue
      let j = i; while (j < P.n - 1 && P.ids[j + 1] === 'ring') j++
      const rb = RBS.find(rb => d(i, rb) < rb.ro + 6)
      if (!rb) continue
      // (joining: where the way first reaches the ring's middle, and the stop line short of the ring's edge, each way)
      let eA = i; while (eA < j && Math.abs(d(eA, rb) - rb.rl) > .8) eA++
      let eB = j; while (eB > i && Math.abs(d(eB, rb) - rb.rl) > .8) eB--
      let sA = i; while (sA > 0 && d(sA, rb) < rb.ro + .5) sA--
      let sB = j; while (sB < P.n - 1 && d(sB, rb) < rb.ro + .5) sB++
      P.rings.push({ rb, A: { stop: P.s[sA], E: [P.x[eA], P.z[eA]] }, B: { stop: P.s[sB], E: [P.x[eB], P.z[eB]] } })
    }
    return P.rings
  }
  // is anything on rb's ring at E, or coming round to it?
  function ringBusy(rb, E, self) {
    const on = (x, z) => Math.abs(Math.hypot(x - rb.C[0], z - rb.C[1]) - rb.rl) < (rb.ro - rb.ri) / 2 + 1.2
    const near = (x, z, hx, hz, moving) => {
      const dx = E[0] - x, dz = E[1] - z, dE = Math.hypot(dx, dz)
      return dE < 4.5 || (moving && dE < 18 && dx * hx + dz * hz > .3 * dE)
    }
    for (const c of cars) if (c.P && c.wait <= 0 && !(c.ghost > 0) && shown(c) && on(c.x, c.z) && near(c.x, c.z, c.hx, c.hz, c.v > .5)) return true
    for (const u of movers) if (u.ref !== self && on(u.x, u.z) && near(u.x, u.z, u.hx, u.hz, true)) return true
    return false
  }
  function ringYield(P, s, dir, half, self) {
    let g = 1
    for (const R of ringRuns(P)) {
      const W = dir > 0 ? R.A : R.B, d = (W.stop - s) * dir - half
      if (d < -1.5 || d > 24) continue
      if (ringBusy(R.rb, W.E, self)) g = Math.min(g, clamp((d - .3) / 10, 0, 1))
    }
    return g
  }
  // ----- right of way at junctions and merges (road law) -----
  // The junctions (JN: the road graph's nodes, not roundabouts, where three or more ways meet; at traffic lights the
  // lights say who goes instead) have a main road, the
  // one running through (m.end null), and side roads ending at it. Whoever is on a side road gives way to the main
  // road's traffic coming up to it, and a car turning across the main road's other lane to the traffic coming the other
  // way; otherwise to whoever comes from the right. Buses always have right of way, and so does a big vehicle that has
  // waited long enough (BIG_PATIENT; jNext.go). A big vehicle coming up to a junction says so (v.jNext: the node, how far
  // off, d, whether it is on a side road, whether it goes now), for the cars. And off a ramp onto the E18 a big vehicle
  // slows down and waits for the E18's traffic to pass (mergeYield). Stuck for long (STALL) one goes anyway, for BOSS
  // seconds: through a red light if it must, the others giving way to it
  const G = L.net.graph, JN = new Set((G?.nodes ?? []).filter(N => !N.ring && N.m.reduce((a, m) => a + (m.end === null ? 2 : 1), 0) >= 3))
  const majorAt = (N, id) => { const m = N.m.find(q => q.id === id); return !m || m.end === null || !N.m.some(q => q.end === null) }
  const BIG_PATIENT = 6, STALL = 30, BOSS = 8
  // where P passes the junctions: { N, s, idB, idA: the road before it and after it along P }, cached on P
  function jPasses(P) {
    if (P.jp) return P.jp
    P.jp = []
    if (!P.ids) return P.jp
    for (const N of JN) {
      let bi = -1, bd = 4.5
      const flush = () => { if (bi < 0) return; const sJ = P.s[bi]; P.jp.push({ N, s: sJ, idB: P.ids[P.index(Math.max(0, sJ - 8))], idA: P.ids[P.index(Math.min(P.len, sJ + 8))] }); bi = -1; bd = 4.5 }
      for (let i = 0; i < P.n; i++) {
        const d = Math.hypot(P.x[i] - N.p[0], P.z[i] - N.p[1])
        if (d < bd) { bd = d; bi = i } else if (bi >= 0 && d > 10) flush()
      }
      flush()
    }
    return P.jp
  }
  // the road a car comes in to its pass J by
  const carIn = (c, J) => c.P.rid[c.P.index(Math.max(0, J.sIn - 2))]
  // a big vehicle v at s along P (dir its way, half its half length, spd its speed): how fast it may go for the junction
  // ahead (1: on), and v.jNext for the cars
  function junctionYield(v, P, s, dir, half, spd, dt) {
    let J = null, d = Infinity
    // (not at traffic lights: those say who goes)
    for (const X of jPasses(P)) { const e = (X.s - s) * dir - half; if (e > -2 * half - 6 && e < 26 && e < d && !lights.at(X.N)) { d = e; J = X } }
    if (!J) { v.jNext = null; v.jw = 0; return 1 }
    const bus = v.obj?.userData.kind === 'buss', minor = !majorAt(J.N, dir > 0 ? J.idB : J.idA)
    if (v.jNext?.N !== J.N) v.jw = 0
    const go = bus || v.boss > 0 || (v.jNext?.N === J.N && v.jNext.go) || d < 1
    let hold = false
    if (!go && d < 22) {
      // (a car in it, or one on the main road coming up to it when we are on a side road)
      const inIt = claims.get(J.N)
      if (inIt?.size) for (const [c] of inIt) if (c.v > .3 || minor) { hold = true; break }
      if (!hold && minor) for (const c of cars) {
        if (!c.P || c.wait > 0 || c.ghost > 0 || !shown(c)) continue
        const K = c.P.nodes[nextOpen(c)]
        if (K?.node !== J.N) continue
        const to = K.sIn - c.s
        if (to > 0 && to < 30 && to / Math.max(c.v, 2) < 3.2 && majorAt(J.N, carIn(c, K))) { hold = true; break }
      }
    }
    if (hold) v.jw = (v.jw || 0) + dt
    const goes = go || (!hold && d < 10) || v.jw > BIG_PATIENT
    v.jNext = { N: J.N, d, eta: Math.max(0, d) / Math.max(spd, 3), minor, bus, go: goes }
    return hold && !goes ? clamp((d - .3) / 10, 0, 1) : 1
  }
  // off a ramp onto the E18 (P's pieces, ramp to e18 the way it drives): slow down and wait while the E18's traffic is
  // coming up to where it joins (up to BIG_PATIENT; then it goes, and they make room)
  function mergeYield(v, P, s, dir, half, dt) {
    if (!P.ids || v.boss > 0) return 1
    if (!P.merges) {
      P.merges = []
      for (let i = 1; i < P.n; i++) {
        if (P.ids[i - 1].startsWith('ramp') && P.ids[i] === 'e18') P.merges.push({ s: P.s[i], dir: 1 })
        if (P.ids[i - 1] === 'e18' && P.ids[i].startsWith('ramp')) P.merges.push({ s: P.s[i - 1], dir: -1 })
      }
    }
    let g = 1
    for (const M of P.merges) {
      if (M.dir !== dir) continue
      const d = (M.s - s) * dir - half
      if (d < -1 || d > 30) continue
      const q = P.at(M.s), w = P.dir(M.s, 3, _pw), wx = w[0] * dir, wz = w[1] * dir
      const busy = cars.some(c => c.kind === 'e18' && c.P && c.wait <= 0 && !(c.ghost > 0) && shown(c) && c.v > 2 && c.hx * wx + c.hz * wz > .7 && (() => {
        const dx = q[0] - c.x, dz = q[2] - c.z, along = dx * c.hx + dz * c.hz
        return along > -5 && along < 34 && Math.abs(dx * c.hz - dz * c.hx) < 7 && Math.abs(q[1] - c.y) < 3
      })())
      if (busy) { v.mw = (v.mw || 0) + dt; if (v.mw < BIG_PATIENT) g = Math.min(g, clamp((d - .3) / 12, 0, 1)) } else v.mw = 0
    }
    return g
  }
  // stuck this long whatever the reason (f: how fast it may go): it goes anyway for BOSS seconds. Not at a traffic
  // light (rs 'light') or waiting for room past one ('box'): those clear by themselves, and a boss would run the red
  const stallStep = (v, f, dt, rs) => {
    if (v.boss > 0) { v.boss -= dt; return }
    if (rs === 'light' || rs === 'box') return
    v.stall = f < .05 ? (v.stall || 0) + dt : 0
    if (v.stall > STALL) { v.boss = BOSS; v.stall = 0; dbgEv('boss', v) }
  }
  // how far the player's vehicles stop short of the one in front, bumper to bumper
  const KEEP = 2.5
  // blocked(x, z): has this spot turned to paperclips? A vehicle that gets there is stuck for good, knocked askew
  let blocked = null, calm = false
  const stuckAt = (o, v) => {
    if (v.stuck || !blocked?.(o.position.x, o.position.z)) return !!v.stuck
    v.stuck = true
    o.rotation.x += (Math.random() - .5) * .9; o.rotation.z += (Math.random() - .5) * .7; o.rotation.y += (Math.random() - .5) * 1.4
    if (!calm) emit.burst(o.position.x, o.position.y + 2, o.position.z, 10, { color: 0xffe08a, size: 1.2, life: .7, rise: 6, speed: 10, bright: true, alpha: 1 })
    return true
  }

  // ----- the E18 blockade: traffic queues up behind it -----
  // gate: { x, z } of the blockade while it stands, else null. Every vehicle keeps a clock of its own (tc):
  // a held vehicle's clock stops, and once the road is open it runs a little fast until it is back on time,
  // so the queue spreads out again without anyone overtaking anyone.
  let gate = null
  const gateS = new Map()
  const sOnPath = path => {
    if (!gate || !path.e18) return null
    const key = path.id ?? path
    if (!gateS.has(key)) {
      let bi = 0, bd = 1e9
      for (let i = 0; i < path.n; i++) { const d = Math.hypot(path.x[i] - gate.x, path.z[i] - gate.z); if (d < bd) { bd = d; bi = i } }
      gateS.set(key, bd < 14 ? path.s[bi] : null)
    }
    return gateS.get(key)
  }
  // items: { s, sN, dir } now and where they would go this frame; sets hold on those that must wait
  function queue(path, items, stop, gap) {
    const sB = sOnPath(path)
    if (sB == null) return
    for (const dir of [1, -1]) {
      const q = items.filter(it => it.dir === dir && (sB - it.s) * dir > -1 && (sB - it.s) * dir < 700).sort((a, b) => (sB - a.s) * dir - (sB - b.s) * dir)
      let min = stop
      for (const it of q) {
        const d = (sB - it.s) * dir, dN = (sB - it.sN) * dir
        // one that was already past the stop line when the tractors came drives on
        if (dN < min && d >= min - 1.5) it.hold = true
        min = Math.max(stop, (it.hold ? d : dN) + gap)
      }
    }
  }
  // (a clock that has been held runs a little fast until it is back on time: at most 10 % over, so a truck after a red
  // light doesn't race off; it only shifts the timetable, the game's income doesn't come from the map)
  const catchUp = (tc, t, dt) => Math.min(t, tc + dt * (1 + clamp((t - tc) * .01, 0, .1)))

  // ----- road fleets that shuttle back and forth -----
  // back: a different way home (the trucks leave the E18 by an off-ramp); without it they drive back the same way
  // path and back may be lists, one for each vehicle in turn (Kullo åkeri's tankers: a bay each). park: how long each
  // stands at home (the start of path) before it sets off, if not dwell; half: half its length. A back path with
  // `unload` (seconds) starts where its path ends, turned round: there the vehicle unloads (its hose out, userData.hose)
  // and makes a three-point turn onto it. A path with `zone` (s) and its back with `zoneEnd` mark a place one vehicle at
  // a time (a petrol station's forecourt): the next waits at zone until the one in it has left by zoneEnd. zoneRoom (1 if
  // not given): how many may be in it at once (the next ones in follow the one ahead up to the stop).
  // Each keeps a clock of its own (see the blockade), which runs slow while it waits behind something in its way or at a
  // red light (lights.js), and fast again afterwards until it is back on time
  function turnRound(P, B, wb) {
    const pose = (Q, s) => { poseOnPath(dummyT, Q, s, Q.laneAt(s), wb, 1); return { x: dummyT.position.x, y: dummyT.position.y, z: dummyT.position.z, yaw: dummyT.rotation.y } }
    const A = pose(P, P.len), Bp = pose(B, 0), tp = threePoint(A, Bp)
    return tp && Object.assign(tp, { A, B: Bp })
  }
  const dummyT = new THREE.Object3D(); dummyT.rotation.order = 'YZX'
  // ease(v, f, dt): the clock rate (or speed factor) f a vehicle may run at, eased: it brakes quickly but not in a
  // single frame, and pulls away gently (v.fs), so it doesn't lurch when something comes into view or goes
  const easeF = (v, f, dt) => { const p = v.fs ?? f; return v.fs = f < p ? Math.max(f, p - dt * 5) : Math.min(f, p + dt * .8) }
  function shuttle(kind, path, make, { speed, dwell, wb, max, park = dwell, half = 5, pace = false }, back = null) {
    // (the models' lengths, at the size they are drawn at: all of them BIG_SIZE)
    wb *= BIG_SIZE; half = (BOX[kind]?.[0] ?? half) * BIG_SIZE
    const list = [], paths = [].concat(path).map(P => pace ? bendCost(P, pacedAt) : P), backs = back ? [].concat(back).map(P => pace ? bendCost(P, pacedAt) : P) : null
    let lastT = null
    const A = .08
    const ease = u => u < A ? u * u / (2 * A) / (1 - A) : u > 1 - A ? 1 - (1 - u) ** 2 / (2 * A) / (1 - A) : (u - A / 2) / (1 - A)
    // a path's length by the clock (P.cost: slower in places, as the rubbish trucks in their turning loop, or standing at a bus stop on the way), and where along it
    // a vehicle is u of the way through by the clock
    const vlen = Q => Q.cost?.len ?? Q.len, sOf = (Q, u) => Q.cost ? Q.cost.inv(u * Q.cost.len) : u * Q.len
    return {
      kind, list,
      set(n) {
        n = Math.min(n, max * stress)
        while (list.length < n) {
          const i = list.length, obj = make(i), P = bendCost(paths[i % paths.length]), B = backs && bendCost(backs[i % backs.length])
          // (the far end: dwell, or unloading and turning round)
          const tp = B?.unload ? turnRound(P, B, wb) : null, d1 = B?.unload ? B.unload + (tp?.T ?? 0) : dwell
          const T = vlen(P) / speed + park, T1 = B ? vlen(B) / speed + d1 : vlen(P) / speed + dwell
          Object.assign(obj.userData, { kind, born: worldT })
          root.add(obj); all.push(obj)
          list.push({ obj, P, B, T, T1, d1, tp, off: ((i * GOLD) % 1) * (T + T1), leg: -1, line: i % paths.length })
        }
        while (list.length > n) { const v = list.pop(); root.remove(v.obj); all.splice(all.indexOf(v.obj), 1) }
      },
      // (developer mode: back to the start of its round, standing at home, the depot or the bus station, as if its clock
      // had just come round; a bus on to the next line, newLine)
      sendHome(obj, newLine = false) {
        const v = list.find(u => u.obj === obj)
        if (!v || v.stuck) return false
        if (newLine && paths.length > 1) {
          v.line = (v.line + 1) % paths.length
          const P = bendCost(paths[v.line]), B = backs && bendCost(backs[v.line % backs.length])
          v.tp = B?.unload ? turnRound(P, B, wb) : null; v.d1 = B?.unload ? B.unload + (v.tp?.T ?? 0) : dwell
          Object.assign(v, { P, B, T: vlen(P) / speed + park, T1: B ? vlen(B) / speed + v.d1 : vlen(P) / speed + dwell })
        }
        const w = (v.T + v.T1) || 1
        v.tc ??= lastT ?? 0
        v.off = ((-v.tc % w) + w) % w
        Object.assign(v, { ghost: 2, slow: 0, ov: 0, ovOn: false, outOf: null, leg: -1, atStop: undefined, heldBy: null })
        return true
      },
      update(t, still) {
        const dt = Math.max(0, t - (lastT ?? t)); lastT = t
        // where v is at clock tc: { s, dir, leg, P, moving }, and while it is turning round at the far end, turn (seconds
        // into the turn), or unload (true while it unloads)
        const sAt = (v, tc) => {
          const { T, T1, P: path, B: back } = v, w = (T + T1) || 1
          const tau = still ? v.off : (tc + v.off) % w, leg = tau < T ? 0 : 1, tl = leg ? tau - T : tau, TL = leg ? T1 : T, d = leg ? v.d1 : park
          const u = ease(clamp((tl - d) / (TL - d), 0, 1)), moving = tl > d && tl < TL
          if (back) {
            if (leg && tl < v.d1 && back.unload) return tl < back.unload ? { s: path.len, dir: 1, leg: 0, P: path, unload: tl > .8 && tl < back.unload - .8 } : { s: 0, dir: 1, leg, P: back, turn: tl - back.unload }
            // (standing at a stop on the way, P.cost.left: the buses)
            const Q = leg ? back : path, at = tl >= d && Q.cost?.left?.(u * Q.cost.len)
            return { s: sOf(Q, u), dir: 1, leg, P: Q, moving, wait: tl < d ? d - tl : at ? at[0] : 0, stop: at ? at[1] : null }
          }
          return { s: sOf(path, leg ? 1 - u : u), dir: leg ? -1 : 1, leg, P: path, moving, wait: tl < d ? d - tl : 0 }
        }
        const items = []
        for (const v of list) {
          if (v.stuck) continue
          v.tc ??= t
          const tcN = catchUp(v.tc, t, dt), a = sAt(v, v.tc), b = sAt(v, tcN)
          v.cur = a
          items.push({ v, tcN, s: a.s, sN: a.P === b.P ? b.s : a.s, dir: a.dir, P: a.P, moving: a.moving, leg: a.leg, hold: false })
        }
        if (gate && !still) for (const P of new Set(items.map(it => it.P))) queue(P, items.filter(it => it.P === P), 16, wb + 4)
        // in a one-at-a-time place: on its way in past zone, or not yet out past zoneEnd on the way back
        const inZone = u => { const c = u.cur; return !!c && (c.P.zone != null && c.s >= c.P.zone || c.P.zoneEnd != null && c.s <= c.P.zoneEnd) }
        for (const it of items) {
          const v = it.v
          // how fast its clock may run: slower as it closes on something in its way, a red light or a place taken
          // (rs: why it is held, for debug mode: the reason codes in src/debug.js)
          let f = 1, why = false, by = null, rs = null
          if (!it.moving) v.jNext = null
          if (it.moving && !still) {
            // (out passing, it goes through rather than stop in the other lane: passable keeps that from happening)
            if (!(v.ov > .05) && !(v.boss > 0)) for (const X of lights.onPath(it.P)) {
              const d = (X.s - it.dir * (X.light.stop + LIGHT_BACK + half) - it.s) * it.dir
              if (d > -1 && d < 45 && lights.stop(X.light, X.phase(it.dir), d)) { const g = clamp((d - .3) / 16, 0, 1); if (g < f) { f = g; why = true; rs = 'light' } }
              else if (d > -1 && d < 30 && !roomPast(it.P, X, it.dir, half, v)) { const g = clamp((d - .3) / 16, 0, 1); if (g < f) { f = g; why = true; rs = 'box'; by = roomBy } }
            }
            // giving way (P.giveWay: [s, x, z], where they turn out of a loop or across the road into one): it
            // waits before s while a car is coming within 16 of (x, z), not one going its own way (behind it)
            const fx = Math.cos(v.obj.rotation.y), fz = -Math.sin(v.obj.rotation.y)
            for (const [gs, gx, gz] of it.P.giveWay ?? []) {
              const d = gs - it.s
              if (d > -1 && d < 18 && cars.some(c => c.P && shown(c) && !(c.ghost > 0) && c.v > .5 && c.hx * fx + c.hz * fz < .7 && Math.hypot(c.x - gx, c.z - gz) < 16 && (gx - c.x) * c.hx + (gz - c.z) * c.hz > -1)) { const g = clamp((d - .3) / 12, 0, 1); if (g < f) { f = g; why = true; rs = 'giveway' } }
            }
            if (it.P.zone != null) {
              const d = it.P.zone - it.s
              if (d > -1 && d < 40 && list.filter(u => u !== v && inZone(u)).length >= (it.P.zoneRoom ?? 1)) { const g = clamp((d - .3) / 14, 0, 1); if (g < f) { f = g; why = true; rs = 'zone' } }
            }
            // (at a roundabout: giving way to the ring; at a junction and off a ramp, to whoever has right of way)
            if (!(v.ov > .05)) { const g = ringYield(it.P, it.s, it.dir, half, v); if (g < f) { f = g; why = true; rs = 'ring' } }
            { const gj = junctionYield(v, it.P, it.s, it.dir, half, speed, dt), gm = mergeYield(v, it.P, it.s, it.dir, half, dt), g = Math.min(gj, gm); if (g < f) { f = g; why = true; rs = gm < gj ? 'merge' : 'junction' } }
            if (!(v.ghost > 0)) {
              const g = clamp((clearAhead(v.obj, half, v) - KEEP) / 10, 0, 1)
              if (g < f) { f = g; why = false; by = block; rs = 'ahead' }
              const g2 = clamp((pathClear(it.P, it.s, it.dir, half, v, 24, v.ov > .5 ? -1 : 1) - KEEP) / 10, 0, 1)
              if (g2 < f) { f = g2; why = false; by = pathBy; rs = 'path' }
            }
            // a bus at a stop pulls out only once the lane beside it and just ahead is clear (not what is behind it: the
            // traffic coming up stops for it, yieldOut, and so does the next bus pulling in), else it waits at the stop (v.outOf: the stop it has decided to leave; from
            // then on it has right of way, yieldOut, and the traffic further back stops for it). Pulling out it still
            // waits for anything right beside it. "Behind" is anything not overlapping it by BUS_BESIDE: a car that has
            // stopped behind it, its nose by its tail, waiting for it, never holds it (else each waits for the other).
            // It indicates BUS_BLINK seconds before it leaves
            const c = v.cur
            if (it.P.pull && c && !(v.ghost > 0)) {
              const key = c.stop != null ? c.leg * 10 + c.stop : null, pulling = it.P.pull.some(([a, b]) => c.s >= a && c.s <= b)
              if (key != null && c.wait > 0 && c.wait < BUS_BLINK && v.outOf !== key) {
                if (laneBusy(v.obj, v, half - BUS_BESIDE, half + 8)) { f = 0; why = true; rs = 'busout' } else v.outOf = key
              } else if (pulling && laneBusy(v.obj, v, half - BUS_BESIDE, half + 1.5)) { f = 0; rs = 'busout' }
              else if (key == null && !pulling) v.outOf = null
            }
          }
          // (stuck behind a slow car: the high beams, and past it where it can; late: behind its timetable)
          if (it.moving && !still && !why && !it.hold && !(v.ghost > 0) && v.cur && !it.P.pull) f = passStep(v, v.obj, it.P, it.s, it.dir, half, by, f, dt, t - v.tc > 2)
          v.root = it.hold || (f < .3 && why); v.heldBy = f < .3 && by ? by : null
          v.why = !it.moving || still ? null : it.hold ? 'queue' : f < .3 ? rs : null
          v.wt = v.why ? (v.wt || 0) + dt : 0
          v.legit = v.root || legit(v.heldBy)
          // (waiting behind something that isn't held for good reason: after a while, drive on through it)
          v.slow = f < .05 && !v.legit ? (v.slow || 0) + dt : 0
          if (givesUp(v, v.slow)) { v.ghost = 3; v.slow = 0; dbgEv('ghost', v) }
          if (v.ghost > 0) v.ghost -= dt
          if (it.moving && !still) stallStep(v, f, dt, rs)
          // (held up itself, at a red light or in a queue: the cars need not give way to it yet)
          if (v.jNext) v.jNext.held = !it.moving || f < .3
          if (!it.hold) v.tc += (it.tcN - v.tc) * easeF(v, f, still ? 0 : dt)
          const st = sAt(v, v.tc), { s, dir, leg, P } = st
          if (st.turn != null && v.tp) {
            const q = v.tp.at(st.turn), o = v.obj
            o.position.set(q.x, Math.max(lerp(v.tp.A.y, v.tp.B.y, q.f), L.height(q.x, q.z) + .1), q.z)
            o.rotation.set(0, q.yaw, 0)
          }
          const m = passLane(v, still ? 0 : dt)
          if (st.turn == null || !v.tp) poseOnPath(v.obj, P, s, P.laneAt(s) * dir * m, wb, dir)
          headlights(v.obj, nightK, flashOf(v))
          articulate(v.obj, st.turn != null && v.tp ? null : { P, s, dir, m })
          if (v.obj.userData.hose) v.obj.userData.hose.visible = !!st.unload
          if (v.obj.userData.shut) v.obj.userData.shut.visible = !st.unload
          // indicators (the buses): where the route says (P.blink), and left in the last moments at a stop, pulling out
          // A bus pulling out of a bay with its indicator on (the last moments at the stop, then P.pull) has right of way:
          // the cars and trucks coming up behind it stop and let it out (yieldOut; see the cars and the movers), from the
          // moment it indicates, so that in a queue a gap opens beside it as the one alongside moves on
          if (v.obj.userData.blink) {
            const atStop = st.stop != null && st.wait > 0
            let side = atStop && st.wait < BUS_BLINK ? -1 : 0
            if (!atStop) for (const [a, b, sd] of P.blink ?? []) if (s >= a && s <= b) side = sd
            v.obj.userData.blink(side, t); v.busSide = side
            v.yieldOut = atStop ? st.wait < BUS_BLINK : (P.pull ?? []).some(([a, b]) => s >= a && s <= b)
          }
          // the trucks' and buses' side marker lamps: amber, those on one side blinking coming up to a turn that way (blinker.js),
          // and where the route says (P.blink: into and out of the rubbish trucks' loops)
          if (v.obj.userData.markers) {
            // (a bus: its own indicators', as above)
            let side = v.obj.userData.blink ? v.busSide ?? 0 : 0
            if (st.turn == null && !v.obj.userData.blink) {
              if (dir > 0) for (const [a, b, sd] of P.blink ?? []) if (s >= a && s <= b) side = sd
              side ||= blinkSide(turnsCached(P), s, dir)
            }
            v.blinkSide = side; v.obj.userData.markers(side, t)
          }
          const age = t - v.obj.userData.born
          // (at the edge of the board, on the way off it or back on: out of sight)
          const edge = (P.edgeOut ? smooth(0, wb + 2, P.len - s) : 1) * (P.edgeIn ? smooth(0, wb + 2, s) : 1)
          v.obj.scale.setScalar((age < .6 ? smooth(0, .6, age) : 1) * edge * baseOf(v.obj))
          if (stuckAt(v.obj, v)) continue
          // (the money for a trip: where it turns round, or for a line with stops, at each stop and where it turns round)
          if (P.stops) { const k = st.stop != null ? leg * 10 + st.stop : st.unload != null || (leg === (P.edgeOut ? 0 : 1) && st.wait > 0 && st.s === 0) ? 99 : null; if (k != null && v.atStop !== k && v.atStop !== undefined && !still) hooks.onTrip(kind, v.obj.position); v.atStop = k }
          else if (v.leg !== -1 && v.leg !== leg && !still) hooks.onTrip(kind, v.obj.position)
          v.leg = leg
        }
      },
    }
  }
  // ----- a fleet that goes somewhere different every trip -----
  // paths: { name: Path } that all start at the same place (home). Each vehicle drives out along one, turns round at
  // the end (a loop over the verge), tips its load, drives back, loads up and picks another at random. It slows down near
  // either end, on bends and behind another one. Home holds one at a time (loading): the next waits HOLD out until it is
  // free. coffee: one path per parking bay at Biltema; in 'break' mode each drives there (turning back to where its way
  // branches off if it must) and parks, and back to work afterwards. yard: likewise, bays at home, for 'tired' (without
  // them they stop where they are); from those they go home to load up before they set off.
  // onHome(v): called each time one is home. loading(): the one being loaded, { obj, f } (f: 0 to 1 through LOADING)
  // (DH: a dump truck's half length as drawn; GAP: how far apart two of them stop, centre to centre, KEEP bumper to
  // bumper from anything else)
  const DH = BOX.dumper[0] * BIG_SIZE, PULL = 2.5, PULL_T = 2, TURN = 2.4, TIP = 3, LOADING = 3, GAP = 2 * DH + 4.4, HOLD = 19, TIPQ = 26, SITE_LOAD = 7
  function roam(kind, paths, make, { speed, dwell, wb, max, onHome, coffee = [], yard = [], kit: withKit = false, dock = null }) {
    wb *= BIG_SIZE
    const list = [], all_ = Object.values(paths)
    // the dock (Box Schakt's): coming home, a truck turns off to the right dock.s from home into the dock (dockStage 1),
    // stands there (2) until home is free, and reverses from it under the loader (3). One in the dock at a time: the next
    // waits at the turn-off
    const dockPose = dock && { x: dock.at[0], y: L.height(dock.at[0], dock.at[1]) + .1, z: dock.at[1], yaw: Math.atan2(-dock.dir[1], dock.dir[0]) }
    const poseOf = o => ({ x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y })
    // (home is taken: one being loaded, reversing in, or just leaving)
    const homeBusy = v => list.some(u => u !== v && !u.stuck && (u.dockStage === 3 || (!u.dockStage && !u.parked && !u.P.rest && (u.s === 0 || (u.dir > 0 && u.s < 13)))))
    let jobP = null, jobT = 0, mode = 'work', loading = null
    // one at a time at a tip (where a path ends): the next waits short of it (v.tipQ, at qOf(P).q) until none is
    // turning in, tipping, turning round or on its way out there, and queued ones go in the order they came (v.qAt).
    // Where the path ends along a short dirt spur off the road, they wait on the road before the turn-off, so one never
    // starts to turn in while another is in the spur (one lane), and one coming out must be clear of the turn-off
    const ends = new Map(), _e = [0, 0, 0], quays = new Map()
    let qN = 0
    const endOf = P => { if (!ends.has(P)) { P.side(P.len, 0, _e); ends.set(P, [_e[0], _e[2]]) } return ends.get(P) }
    const qOf = P => {
      if (!quays.has(P)) {
        let i = P.n - 1; while (i > 0 && P.ids[i - 1] === 'field') i--
        const spur = P.len - P.s[i], short = spur > .5 && spur < 40
        const q = short ? Math.min(P.len - TIPQ, P.s[i] - 12) : P.len - TIPQ
        quays.set(P, { q, inn: P.len - q, out: Math.max(18, short ? spur + DH + 3 : 0) })
      }
      return quays.get(P)
    }
    const tipBusy = v => {
      const e = endOf(v.P)
      return list.some(u => {
        if (u === v || u.stuck || u.parked || u.P.rest || u.P.coffee) return false
        const f = endOf(u.P), left = u.P.len - u.s, Q = qOf(u.P)
        if (Math.hypot(f[0] - e[0], f[1] - e[1]) > 20) return false
        if (u.tipQ) return u.qAt < (v.qAt ?? Infinity)
        return u.dir > 0 ? left < Q.inn + .5 : left < Q.out
      })
    }
    const restFor = m => m === 'break' ? coffee : m === 'tired' ? yard : null
    // each truck has a tip of its own (v.home, an index into paths: the one fewest have when it is bought) and drives
    // only there, but to a building site while there is a job and room there for one more (P.room: out to it or at it).
    // A path with a way home of its own (P.hem: on the E18 and its one-way ramps) is driven out and P.hem back; P.hem
    // runs from home to the same end, so the trip back along it (dir -1) is the way home the right way round
    const homeOf = () => { const n = all_.map((_, k) => list.filter(u => u.home === k).length); return n.indexOf(Math.min(...n)) }
    const atSite = (v, P) => list.filter(u => u !== v && !u.stuck && (u.P === P || u.pending === P) && (u.dir > 0 || P.len - u.s < 30)).length
    const pick = v => jobP && atSite(v, jobP) < (jobP.room ?? 2) ? jobP : all_[v?.home ?? 0]
    // how far two paths from home run together
    const shared = new Map()
    const prefix = (P, Q) => {
      if (P === Q) return P.len
      let m = shared.get(P); if (!m) shared.set(P, m = new Map())
      if (!m.has(Q)) {
        let s = 0
        for (let i = 0; i < Q.n && Q.s[i] <= P.len; i++) { P.at(Q.s[i], _p); if (Math.hypot(_p[0] - Q.x[i], _p[2] - Q.z[i]) > 2.5) break; s = Q.s[i] }
        m.set(Q, s)
      }
      return m.get(Q)
    }
    const dummy = new THREE.Object3D(); dummy.rotation.order = 'YZX'
    // Every path here is driven out and back the same way, but a roundabout only one way round: back (dir -1) over a
    // path's 'ring' pieces a truck goes on round the ring the same way, the rest of the way round from where it came
    // onto it out to where it left it (P.rback: each piece's s span, its ring, the angle at its far end, how far round
    // it goes out, span, and back; ringK: how much faster its clock runs there, so it keeps its pace)
    // (not a way home of its own, P.hem: that one is laid out the right way round for the trip back)
    for (const P of all_) if (P.hem) P.hem.isHem = true
    const rbacks = P => {
      if (P.rback) return P.rback
      P.rback = []
      if (P.isHem) return P.rback
      for (let i = 0; i < P.n; i++) {
        if (P.ids?.[i] !== 'ring' || (i > 0 && P.ids[i - 1] === 'ring')) continue
        let j = i; while (j < P.n - 1 && P.ids[j + 1] === 'ring') j++
        const rb = RBS.find(q => Math.hypot(P.x[i] - q.C[0], P.z[i] - q.C[1]) < q.ro + 6)
        if (!rb || j - i < 2) continue
        const ang = k => Math.atan2(P.z[k] - rb.C[1], P.x[k] - rb.C[0])
        // (how far round it goes out: summed, the way it goes)
        let span = 0
        for (let k = i + 1; k <= j; k++) span += Math.atan2(Math.sin(ang(k) - ang(k - 1)), Math.cos(ang(k) - ang(k - 1)))
        const way = Math.sign(span) || -1, back = Math.PI * 2 - Math.abs(span)
        P.rback.push({ a: P.s[i], b: P.s[j], rb, tB: ang(j), way, back, k: Math.abs(span) / back, y: P.y[i] })
      }
      return P.rback
    }
    const rbackAt = (P, s) => { for (const q of rbacks(P)) if (s > q.a && s < q.b) return q; return null }
    const ringK = (P, s, dir) => { if (dir > 0) return 1; const q = rbackAt(P, s); return q ? q.k : 1 }
    // (off: further out to the side of its lane than that, pulled over onto the verge)
    const target = (P, s, dir, m = 1, off = 0) => {
      const q = dir < 0 && rbackAt(P, s)
      if (q) {
        // (u: 1 at the piece's far end, where it comes back onto the ring, 0 where it leaves it)
        const u = (s - q.a) / (q.b - q.a), t = q.tB + q.way * q.back * (1 - u), r = q.rb.rl
        const vx = -Math.sin(t) * q.way, vz = Math.cos(t) * q.way
        dummy.position.set(q.rb.C[0] + Math.cos(t) * r, q.y, q.rb.C[1] + Math.sin(t) * r)
        dummy.rotation.set(0, Math.atan2(-vz, vx), 0)
        return dummy
      }
      poseOnPath(dummy, P, s, (P.laneAt(s) * m + off) * dir, wb, dir); return dummy
    }
    const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
    // a turn: from where it is now to (P2, s2, dir2): round to face the other way, a three-point turn (threePoint);
    // else (no room for one, or not that much of a turn) a swing round, or reversing out of a bay (back)
    function turn(v, P2, s2, dir2, back = false) {
      if (v.fresh) { v.P = P2; v.s = s2; v.dir = dir2; return } // not on the map yet: no turn to show
      const o = v.obj, B = target(P2, s2, dir2)
      const A = { x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y }
      // (out of a bay, P2.backOut: reversing round to the left into the lane in front of it, and forward from there onto
      // its way out)
      const bo = back && P2.backOut
      if (bo && s2 > bo.s) {
        const T = target(P2, bo.s, dir2), Bb = { x: T.position.x, y: T.position.y, z: T.position.z, yaw: T.rotation.y }
        const C = { x: bo.via[0], y: Bb.y, z: bo.via[1], yaw: Math.atan2(-(Bb.z - bo.via[1]), Bb.x - bo.via[0]) }
        const t1 = legTo(A, C, true), t2 = legTo(C, Bb), TT = t1.T + t2.T
        const tp = { T: TT, at: t => { const q = t < t1.T ? t1.at(t) : t2.at(t - t1.T); q.f = clamp(t / TT, 0, 1); return q } }
        v.turn = { A, B: Bb, t: 0, T: TT, tp }; v.P = P2; v.s = bo.s; v.dir = dir2
        return
      }
      const Bp = { x: B.position.x, y: B.position.y, z: B.position.z, yaw: B.rotation.y }
      const tp = !back && threePoint(A, Bp)
      if (tp) v.turn = { A, B: Bp, t: 0, T: tp.T, tp }
      else {
        const lx = -Math.sin(A.yaw), lz = -Math.cos(A.yaw) // the truck's left
        let d = wrap(B.rotation.y - A.yaw)
        const left = (B.position.x - A.x) * lx + (B.position.z - A.z) * lz >= 0
        if (Math.abs(d) > 2.6) d = left ? Math.abs(d) : -Math.abs(d) // a U-turn: round towards the other lane
        v.turn = { A, B: { ...Bp, yaw: A.yaw + d }, t: 0, T: TURN, bulge: (back ? -5 : 4) * Math.abs(d) / Math.PI }
      }
      v.P = P2; v.s = s2; v.dir = dir2
    }
    // send v along Q: straight on if it is on the part Q shares with its path, else back to where Q branches off
    function reroute(v, Q) {
      const sh = prefix(v.P, Q)
      v.parked = false; v.wait = 0; v.pending = null
      if (v.tip) { v.tip = false; v.obj.userData.bed.rotation.z = 0 }
      if (v.s <= sh + .5) { if (v.dir > 0) v.P = Q; else turn(v, Q, v.s, 1) }
      else { v.pending = Q; if (v.dir > 0 && !v.P.hem) turn(v, v.P, v.s, -1, !!v.P.rest) }
    }
    // home: where to next (the kit: home with it, or off with it to the site, or to fetch it)
    function homeNext(v) {
      let Q = v.pending || pick(v); v.pending = null
      if (kit?.v === v && kit.phase === 'home') endKit()
      else if (kit && !kit.v && mode === 'work' && !Q.rest) {
        if (kit.phase === 'wait' && Q === kit.P) Object.assign(kit, { v, phase: 'out', t: 0, born: worldT })
        else if (kit.phase === 'call') { Q = kit.P; Object.assign(kit, { v, phase: 'fetch', t: 0 }) }
      }
      return Q
    }
    // home (reversed in under the loader): tip what it brought from a building site onto the heap, then load up, unless
    // it is off to a building site next (v.empty: out empty, the excavator there loads it)
    function backHome(v) {
      onHome?.(v)
      const Q = homeNext(v)
      v.empty = !!Q.job; v.tip = v.obj.userData.load.visible
      v.wait = v.tip ? TIP : v.empty ? 1 : LOADING
      return Q
    }
    const bay = (v, R) => R.find(Q => !list.some(u => u !== v && (u.P === Q || u.pending === Q))) || R[0]
    // ----- the kit (withKit: Box Schakt's): an excavator on a low-loader for a building site -----
    // When a job starts (job), the first truck to set out for the site tows the low-loader with an excavator on it
    // ('out'). At the end of the way it drops the trailer beside it, swung round to face home ('drop'), and the excavator
    // drives off down the ramps to work beside the site ('unload', 'work'). When the job is over ('call') the next truck to
    // set out goes there ('fetch'); while it turns round and tips, the excavator drives back up onto the trailer ('load'),
    // and on its way home the truck stops in front of the trailer, hitches it ('hitch') and tows it home ('home'), where
    // the excavator is back in the yard (kitAway: one machine fewer there in the meantime)
    const HITCH = (4.7 + LOWBOY_NOSE - 1) * BIG_SIZE, KIT_WB = 7 * BIG_SIZE, PARK_OUT = 4.4, HITCH_T = 2.5, UNLOAD_T = 6, LOAD_T = 7
    let kit = null, trailer = null, dig = null
    const kitPose = o => ({ x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y, rz: o.rotation.z })
    const setPose = (o, q) => { o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.yaw, q.rz || 0) }
    const onPath = (P, s, off, dir) => { poseOnPath(dummy, P, clamp(s, 0, P.len), off, KIT_WB, dir); return kitPose(dummy) }
    // the trailer behind the truck towing it, going out (dir 1) or home (-1)
    const towed = (v, P) => v.dir > 0 ? onPath(P, v.s - HITCH, P.laneAt(Math.max(0, v.s - HITCH)), 1) : onPath(P, v.s + HITCH, -P.laneAt(Math.min(P.len, v.s + HITCH)), -1)
    const groundY = (x, z) => L.height(x, z) + .1
    const onDeck = () => { trailer.updateMatrixWorld(); const p = trailer.localToWorld(_kv.set(-.9, LOWBOY_DECK, 0)); return { x: p.x, y: p.y, z: p.z, yaw: trailer.rotation.y, rz: trailer.rotation.z } }
    const yawTo = (a, b) => Math.atan2(-(b.z - a.z), b.x - a.x)
    function startKit(P) {
      if (!withKit) return
      if (kit && kit.P === P && kit.phase !== 'wait') { kit.over = false; if (kit.phase === 'call') kit.phase = 'work'; return } // (the next stage at the same site)
      if (!trailer) { trailer = MODELS.lowboy(); dig = MODELS.digger(); root.add(trailer, dig) }
      trailer.visible = dig.visible = false
      // the trailer beside the way, on the side with room (no road, rail or water there), and the excavator further out
      const sPark = Math.max(HITCH + 2, P.len - 15), clear = q => L.railD(q.x, q.z) > 6 && L.roadD(q.x, q.z) > 1.2 && !L.isWater(q.x, q.z)
      const spots = side => ({ side, park: onPath(P, sPark, side * (P.laneAt(sPark) + PARK_OUT), -1), work: onPath(P, P.len - 3, side * (P.laneAt(P.len - 3) + PARK_OUT + 5), 1) })
      const at = [spots(1), spots(-1)].find(q => clear(q.park) && clear(q.work)) ?? spots(1)
      kit = { P, phase: 'wait', t: 0, sPark, sHitch: sPark - HITCH, ...at }
    }
    const endKit = () => { if (trailer) trailer.visible = dig.visible = false; kit = null }
    function kitStep(dt, t) {
      if (!kit || kit.phase === 'wait') return
      const K = kit, v = K.v
      // (its truck gone, or sent elsewhere while towing: the kit is back at the yard)
      if (v && (!list.includes(v) || v.stuck || ((K.phase === 'out' || K.phase === 'home') && v.P !== K.P && !v.turn))) { endKit(); return }
      K.t += dt
      // (out of the yard behind its truck: shown once there is room for it on the way)
      if (K.phase === 'out' && v.s < HITCH) { trailer.visible = dig.visible = false; K.born = t; return }
      trailer.visible = dig.visible = true
      trailer.scale.setScalar((K.phase === 'out' ? smooth(0, .6, t - K.born) : 1) * baseOf(trailer)); dig.scale.copy(trailer.scale)
      const ud = dig.userData, work = () => { ud.upper.rotation.y = Math.sin(t * .7) * .9; ud.boom.rotation.z = .2 + Math.sin(t * 1.7) * .3 }
      if (K.phase === 'out' || K.phase === 'home') setPose(trailer, towed(v, K.P))
      // (its side marker lamps: with its truck's while towed, else off)
      trailer.userData.markers?.(K.phase === 'out' || K.phase === 'home' ? v.blinkSide ?? 0 : null, t)
      if (K.phase === 'drop') {
        // swung round beside the way while the truck turns, nose towards its side and round
        const f = smooth(0, 1, K.t / K.T), A = K.from, B = K.park, c = Math.cos(Math.PI * f), sn = Math.sin(Math.PI * f)
        const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, x = mx + (A.x - mx) * c + Math.cos(A.yaw) * sn * 4, z = mz + (A.z - mz) * c - Math.sin(A.yaw) * sn * 4
        let d = wrap(B.yaw - A.yaw); if (Math.abs(d) > 2.6) d = -K.side * Math.abs(d)
        setPose(trailer, { x, y: Math.max(lerp(A.y, B.y, f), groundY(x, z)), z, yaw: A.yaw + d * f, rz: 0 })
        if (K.t >= K.T) { setPose(trailer, B); K.phase = 'unload'; K.t = 0; K.v = null; K.deck = onDeck(); trailer.updateMatrixWorld(); const r = trailer.localToWorld(_kv.set(-8.2, 0, 0)); K.ramp = { x: r.x, y: groundY(r.x, r.z), z: r.z } }
      }
      if (K.phase === 'out' || K.phase === 'drop' || K.phase === 'home' || K.phase === 'hitch' || K.phase === 'loaded') { setPose(dig, onDeck()); ud.upper.rotation.y = 0; ud.boom.rotation.z = .5 }
      else if (K.phase === 'unload' || K.phase === 'load') {
        // off the back of the trailer and to work beside the site, or back up onto it
        const D = K.deck, R = K.ramp, W = K.work, u = K.t, yRW = yawTo(R, W), yWR = yawTo(W, R)
        let q
        if (K.phase === 'unload') {
          if (u < 2.2) { const f = smooth(0, 1, u / 2.2); q = { x: lerp(D.x, R.x, f), y: lerp(D.y, R.y, f), z: lerp(D.z, R.z, f), yaw: D.yaw } }
          else if (u < 3.2) q = { ...R, yaw: D.yaw + wrap(yRW - D.yaw) * smooth(2.2, 3.2, u) }
          else { const f = smooth(3.2, UNLOAD_T, u), x = lerp(R.x, W.x, f), z = lerp(R.z, W.z, f); q = { x, y: groundY(x, z), z, yaw: yRW + wrap(W.yaw - yRW) * smooth(UNLOAD_T - .6, UNLOAD_T, u) } }
          if (u >= UNLOAD_T) { K.phase = 'work'; K.t = 0 }
        } else {
          if (u < 1) q = { ...W, y: groundY(W.x, W.z), yaw: W.yaw + wrap(yWR - W.yaw) * smooth(0, 1, u) }
          else if (u < 3.8) { const f = smooth(1, 3.8, u), x = lerp(W.x, R.x, f), z = lerp(W.z, R.z, f); q = { x, y: groundY(x, z), z, yaw: yWR } }
          else if (u < 4.8) q = { ...R, yaw: yWR + wrap(D.yaw - yWR) * smooth(3.8, 4.8, u) }
          else { const f = smooth(4.8, LOAD_T, u); q = { x: lerp(R.x, D.x, f), y: lerp(R.y, D.y, f), z: lerp(R.z, D.z, f), yaw: D.yaw } }
          if (u >= LOAD_T) { K.phase = 'loaded'; K.t = 0 }
        }
        setPose(dig, q); ud.upper.rotation.y *= .9; ud.boom.rotation.z = lerp(ud.boom.rotation.z, .5, .1)
      } else if (K.phase === 'work' || K.phase === 'call' || K.phase === 'fetch') {
        work()
        if (K.phase === 'work' && K.over) K.phase = 'call'
      }
      // the truck come to fetch it: it stops in front of the trailer on its way home (until the excavator is on), then
      // the trailer is hitched behind it
      if ((K.phase === 'load' || K.phase === 'loaded') && v && v.dir < 0 && !v.turn && v.s <= K.sHitch + .3) {
        v.s = K.sHitch; v.wait = Math.max(v.wait, .2)
        if (K.phase === 'loaded') { K.phase = 'hitch'; K.t = 0; v.wait = HITCH_T + .2 }
      }
      if (K.phase === 'hitch') {
        const A = K.park, B = towed(v, K.P), f = smooth(0, 1, K.t / HITCH_T)
        setPose(trailer, { x: lerp(A.x, B.x, f), y: lerp(A.y, B.y, f), z: lerp(A.z, B.z, f), yaw: A.yaw + wrap(B.yaw - A.yaw) * f, rz: B.rz * f })
        if (K.t >= HITCH_T) { K.phase = 'home'; K.t = 0 }
      }
    }
    return {
      kind, list,
      loading: () => loading,
      // job(P, secs): every trip goes along P for that long (a building site), then back to random ones
      job(P, secs) { jobP = P; jobT = secs; startKit(P) },
      // the excavator is away at a building site (Box Schakt's yard shows one machine fewer); the trailer, while out
      kitAway: () => !!kit && kit.phase !== 'wait',
      trailer: () => kit && kit.phase !== 'wait' && trailer?.visible ? trailer : null,
      // back to work: one at a time out of the car park, the bay nearest the road first
      mode(m) {
        const R = restFor(mode)
        if (m === 'work' && R) for (const v of list) v.leave = v.parked ? Math.max(0, R.indexOf(v.P)) * 2.5 : 0
        mode = m
      },
      // (developer mode: put it back on its way home, a little short of it (past the dock's turn-off, where there is
      // one), empty and done with whatever it was doing; it drives in and loads up as after any trip)
      sendHome(obj) {
        const v = list.find(u => u.obj === obj)
        if (!v || v.stuck) return false
        if (kit?.v === v) endKit()
        const P = all_[v.home] ?? all_[0], Q = P.hem ?? P
        if (v.tip) v.obj.userData.bed.rotation.z = 0
        v.obj.userData.load.visible = false
        Object.assign(v, {
          P: Q, dir: -1, s: Math.min(Q.len * .5, (dock ? dock.s : 0) + 16), turn: null, wait: 0, tip: false, tipQ: false, qAt: undefined,
          site: false, empty: false, parked: false, pending: null, dockStage: 0, leave: 0, ghost: 3, slow: 0, ov: 0, ovOn: false, heldBy: null, fresh: false,
        })
        return true
      },
      set(n) {
        n = Math.min(n, max * stress)
        while (list.length < n) {
          const obj = make(), home = homeOf(), P = jobP || all_[home], dir = Math.random() < .5 ? 1 : -1, Q = dir < 0 && P.hem ? P.hem : P
          Object.assign(obj.userData, { kind, born: worldT })
          root.add(obj); all.push(obj)
          list.push({ obj, P: Q, home, s: Math.random() * Q.len, dir, wait: 0, fresh: true })
        }
        while (list.length > n) { const v = list.pop(); root.remove(v.obj); all.splice(all.indexOf(v.obj), 1) }
      },
      update(t, still, dt) {
        // the job is over: back to the usual trips (the ones on their way to the site still go and get their load)
        if (jobP && !still && (jobT -= dt) <= 0) {
          jobP = null
          if (kit?.phase === 'wait') endKit(); else if (kit) kit.over = true
        }
        const k = 1 - Math.exp(-dt * 10)
        loading = null
        list.forEach(v => {
          if (v.stuck) return
          const o = v.obj, ud = o.userData
          const age = t - ud.born
          if (v.parked || v.turn || v.wait > 0) v.jNext = null
          o.scale.setScalar((age < .6 ? smooth(0, .6, age) : 1) * baseOf(o))
          const R = restFor(mode)
          if (!still && !(mode === 'tired' && !yard.length)) {
            // where to: coffee in the break (or a bay at home when tired), back to work after it
            if (!v.turn && !v.dockStage) {
              if (R?.length && !R.includes(v.P) && !R.includes(v.pending)) reroute(v, bay(v, R))
              else if (mode === 'work' && (v.P.rest || v.pending?.rest) && !((v.leave -= dt) > 0)) reroute(v, pick(v))
            }
            // at home and turning in to be loaded, or loading
            if (v.s === 0 && v.dir > 0 && !v.tip && !v.empty && (v.turn || v.wait > 0)) loading = { obj: o, f: v.turn ? 0 : clamp(1 - v.wait / LOADING, 0, 1) }
            if (v.dockStage === 3) loading = { obj: o, f: 0 }
            if (v.turn) {
              if ((v.turn.t += dt) >= v.turn.T) {
                v.turn = null
                if (v.dockStage === 1) v.dockStage = 2
                // (reversed in under the loader: home, loading)
                else if (v.dockStage === 3) { v.dockStage = 0; v.P = backHome(v); v.s = 0; v.dir = 1 }
              }
            } else if (v.dockStage === 2) {
              if (!homeBusy(v)) {
                const B = target(all_[0], 0, 1), Bp = { x: B.position.x, y: B.position.y, z: B.position.z, yaw: B.rotation.y }, tp = legTo(dockPose, Bp, true)
                v.turn = { A: dockPose, B: Bp, t: 0, T: tp.T, tp }; v.dockStage = 3
              }
            } else if (v.wait > 0) {
              v.wait -= dt
              if (v.tip) {
                const f = 1 - v.wait / TIP
                ud.bed.rotation.z = Math.sin(Math.PI * clamp(f, 0, 1)) * .8
                if (f > .4 && ud.load.visible) {
                  ud.load.visible = false
                  const bx = o.position.x - Math.cos(o.rotation.y) * 6, bz = o.position.z + Math.sin(o.rotation.y) * 6
                  if (!calm) emit.burst(bx, o.position.y + 1, bz, 14, { color: 0x9a8a6a, size: 1.6, grow: 3, life: 1.1, rise: 3, speed: 6, alpha: .85 })
                }
                if (v.wait <= 0) { v.tip = false; ud.bed.rotation.z = 0; if (v.s === 0 && v.dir > 0 && !v.empty) v.wait = LOADING }
              } else if (v.site) {
                // (at a building site: the excavator fills it, a bucketful at a time)
                if (v.wait < SITE_LOAD * .5 && !ud.load.visible) {
                  ud.load.visible = true
                  if (!calm) emit.burst(o.position.x - Math.cos(o.rotation.y) * 2, o.position.y + 3, o.position.z + Math.sin(o.rotation.y) * 2, 10, { color: 0x8a7556, size: 1.4, grow: 2.5, life: 1, rise: 2, speed: 4, alpha: .8 })
                }
                if (v.wait <= 0) v.site = false
              } else if (v.s === 0 && v.dir > 0 && !v.empty && v.wait < LOADING * .55) ud.load.visible = true
            } else if (!v.parked) {
              const P = v.P, ends = Math.min(v.s, P.len - v.s)
              // slower on bends: how much the road turns over the next 12 units
              const d0 = P.dir(v.s, 3, _d0), d1 = P.dir(v.s + v.dir * 12, 3, _d1)
              const bend = Math.acos(clamp(d0[0] * d1[0] + d0[1] * d1[1], -1, 1))
              // and behind another truck going the same way
              const fx = Math.cos(o.rotation.y), fz = -Math.sin(o.rotation.y)
              let follow = 1, why = false, by = null, rs = null
              for (const u of list) {
                if (u === v || u.parked) continue
                const dx = u.obj.position.x - o.position.x, dz = u.obj.position.z - o.position.z
                const along = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx)
                if (along > 0 && along < GAP + 8 && lat < 2.4 && Math.cos(u.obj.rotation.y - o.rotation.y) > .3) { const g = clamp((along - GAP) / 8, 0, 1); if (g < follow) { follow = g; why = false; by = u; rs = 'ahead' } }
              }
              // or anything else in its way (a car, a bus), and at a red light
              if (!(v.ghost > 0)) {
                const g = clamp((clearAhead(o, DH, v, 20) - KEEP) / 8, 0, 1); if (g < follow) { follow = g; why = false; by = block; rs = 'ahead' }
                const g2 = clamp((pathClear(P, v.s, v.dir, DH, v, 22, v.ov > .5 ? -1 : 1) - KEEP) / 8, 0, 1); if (g2 < follow) { follow = g2; why = false; by = pathBy; rs = 'path' }
              }
              // (out passing it goes through a red light rather than stop in the other lane)
              if (!(v.ov > .05) && !(v.boss > 0)) for (const X of lights.onPath(P)) {
                const d = (X.s - v.dir * (X.light.stop + LIGHT_BACK + DH) - v.s) * v.dir
                if (d > -1 && d < 40 && lights.stop(X.light, X.phase(v.dir), d)) { const g = clamp((d - .3) / 14, 0, 1); if (g < follow) { follow = g; why = true; rs = 'light' } }
                else if (d > -1 && d < 30 && !roomPast(P, X, v.dir, DH, v)) { const g = clamp((d - .3) / 14, 0, 1); if (g < follow) { follow = g; why = true; rs = 'box'; by = roomBy } }
              }
              { const g = ringYield(P, v.s, v.dir, DH, v); if (g < follow) { follow = g; why = true; rs = 'ring' } }
              { const gj = junctionYield(v, P, v.s, v.dir, DH, speed, dt), gm = mergeYield(v, P, v.s, v.dir, DH, dt), g = Math.min(gj, gm); if (g < follow) { follow = g; why = true; rs = gm < gj ? 'merge' : 'junction' } }
              if (!why && !(v.ghost > 0) && !P.rest && !P.coffee) follow = passStep(v, o, P, v.s, v.dir, DH, by, follow, dt)
              stallStep(v, follow, dt, rs)
              if (v.jNext) v.jNext.held = follow < .3
              v.root = follow < .3 && why; v.heldBy = follow < .3 && (!why || rs === 'box') ? by : null
              v.why = follow < .3 ? rs : null
              v.legit = v.root || legit(v.heldBy)
              v.slow = follow < .05 && !v.legit ? (v.slow || 0) + dt : 0
              if (givesUp(v, v.slow)) { v.ghost = 3; v.slow = 0; dbgEv('ghost', v) }
              if (v.ghost > 0) v.ghost -= dt
              // (a little quicker to and from the coffee, but never faster than the trucks on the E18; slow near the ends
              // of a trip, a building site or the yard, and in the places paceAt says)
              const hurry = mode === 'break' || P.coffee ? 1.25 : 1
              const ds = v.dir * speed * hurry * dt * ringK(P, v.s, v.dir) * clamp(ends / 26, .3, 1) * clamp(1 - bend * .45, .4, 1) * easeF(v, follow, dt) * pacedAt(P, v.s)
              // home is taken: wait HOLD out until it is free. With a dock: at its turn-off, turn into it if it is free,
              // else wait there
              const docks = dock && v.dir < 0 && !P.rest && !P.yard && kit?.v !== v
              if (docks && v.s > dock.s - .01 && v.s + ds <= dock.s) {
                v.s = dock.s
                if (!list.some(u => u !== v && (u.dockStage === 1 || u.dockStage === 2))) {
                  const A = poseOf(o), tp = legTo(A, dockPose)
                  v.turn = { A, B: dockPose, t: 0, T: tp.T, tp }; v.dockStage = 1
                }
              } else {
                const held = !docks && v.dir < 0 && v.s > HOLD - .01 && v.s + ds < HOLD && list.some(u => u !== v && !u.stuck && !u.parked && u.s < HOLD - 7)
                // (the tip is taken: wait short of it (qOf) with the hazards on until it is free)
                const qEnd = qOf(P).q
                v.tipQ = v.dir > 0 && !P.rest && !P.coffee && qEnd > 10 && v.s <= qEnd + .01 && v.s + ds > qEnd && tipBusy(v)
                if (v.tipQ) v.qAt ??= qN++; else if (v.s > qEnd + .01 || v.dir < 0) v.qAt = undefined
                v.s = held ? HOLD : v.tipQ ? qEnd : v.s + ds
                if (held) v.why = 'home'; else if (v.tipQ) v.why = 'tipq'
                v.wt = v.why ? (v.wt || 0) + dt : 0
                if (v.tipQ) { v.root = v.legit = true; v.slow = 0 }
              }
              // (from a bay at home back to work: on home first, to load up)
              if (v.pending && v.dir < 0 && !(P.yard && !v.pending.rest) && v.s <= prefix(P, v.pending)) { v.P = v.pending; v.pending = null; v.dir = 1 }
              else if (v.dir > 0 && v.s >= P.len) {
                v.s = P.len
                if (P.rest) v.parked = true
                else {
                  hooks.onTrip(kind, o.position); turn(v, P.hem ?? P, (P.hem ?? P).len, -1); v.wait = ud.load.visible ? TIP : dwell * .3; v.tip = ud.load.visible
                  // (at a building site, out empty: the excavator there loads it, once it is off its trailer)
                  if (P.job && !v.tip && !(kit?.v === v && kit.phase === 'fetch')) { v.site = true; v.wait = SITE_LOAD + (kit?.v === v && kit.phase === 'out' ? UNLOAD_T : 0) }
                  // (towing the kit: it drops the trailer as it turns; come to fetch it: the excavator drives on)
                  if (kit?.v === v && kit.phase === 'out') Object.assign(kit, { phase: 'drop', t: 0, T: v.turn?.T ?? TURN, from: kitPose(trailer) })
                  else if (kit?.v === v && kit.phase === 'fetch') Object.assign(kit, { phase: 'load', t: 0 })
                }
              } else if (v.dir < 0 && v.s <= 0) {
                turn(v, backHome(v), 0, 1)
              }
            }
          }
          // the pose: along a turn, else easing towards its place on the path
          const tn = v.turn
          if (tn?.tp) {
            const q = tn.tp.at(tn.t)
            o.position.set(q.x, Math.max(lerp(tn.A.y, tn.B.y, q.f), L.height(q.x, q.z) + .1), q.z)
            o.rotation.set(0, q.yaw, 0)
          } else if (tn) {
            const f = smooth(0, 1, tn.t / tn.T), c = Math.cos(Math.PI * f), sn = Math.sin(Math.PI * f)
            const mx = (tn.A.x + tn.B.x) / 2, mz = (tn.A.z + tn.B.z) / 2
            const fx = Math.cos(tn.A.yaw), fz = -Math.sin(tn.A.yaw)
            const x = mx + (tn.A.x - mx) * c + fx * sn * tn.bulge, z = mz + (tn.A.z - mz) * c + fz * sn * tn.bulge
            o.position.set(x, Math.max(lerp(tn.A.y, tn.B.y, f), L.height(x, z) + .1), z)
            o.rotation.set(0, tn.A.yaw + (tn.B.yaw - tn.A.yaw) * f, 0)
          } else if (v.dockStage === 2) {
            o.position.set(dockPose.x, dockPose.y, dockPose.z); o.rotation.set(0, dockPose.yaw, 0)
          } else {
            // (queued for a tip on the road: pulled over onto the verge, so the traffic behind it can get by)
            v.pull = clamp((v.pull || 0) + (v.tipQ && v.P.ids[v.P.index(v.s)] !== 'field' ? 1 : -1) * (still ? 1 : dt / PULL_T), 0, 1)
            const T = target(v.P, v.s, v.dir, passLane(v, still ? 0 : dt), PULL * smooth(0, 1, v.pull))
            if (v.fresh) { o.position.copy(T.position); o.rotation.copy(T.rotation); v.fresh = false }
            else {
              o.position.lerp(T.position, k)
              o.rotation.set(0, o.rotation.y + wrap(T.rotation.y - o.rotation.y) * k, lerp(o.rotation.z, T.rotation.z, k))
            }
          }
          headlights(o, nightK, flashOf(v))
          // (hazards on while it turns round at the tip loaded, and while it tips; its side markers blink with them, else
          // with its indicators coming up to a turn, and are off parked in the yard)
          const haz = !still && !!(v.tip || v.tipQ || (!!v.turn && ud.load.visible && v.s > 0))
          ud.hazard?.(haz, t)
          v.blinkSide = haz ? 2 : v.parked ? null : tn || v.dockStage || !v.P ? 0 : blinkSide(turnsCached(v.P), v.s, v.dir)
          ud.markers?.(v.blinkSide, t)
          stuckAt(o, v)
        })
        if (!still) kitStep(dt, t)
      },
    }
  }
  const _d0 = [0, 0], _d1 = [0, 0], _kv = new THREE.Vector3()
  // a fleet with no route on this map (Lovisa has no depot, Box Schakt or bus line): never drives
  const idle = kind => ({ kind, list: [], set() {}, update() {}, job() {}, mode() {}, loading: () => null, kitAway: () => false, trailer: () => null })
  const trucks = infra.routes.lastbil ? shuttle('lastbil', infra.routes.lastbil, i => MODELS.lastbil(i), { speed: 24, dwell: 3, park: 14, wb: 7, max: MAP_CAP.lastbil, pace: true }, infra.routes.lastbilHem) : idle('lastbil')
  // Box Schakt's dump trucks. jok: which of them (by purchase order) carry Jokerit's sticker; once Jokerit is bankrupt
  // (bust) they keep it until they are next back at the yard. destroy(i): Pedro sabotages truck i: it leaves the fleet
  // at once (game.js has already taken it off the count, and moved the later ones up), burns where it stands for
  // WRECK seconds and is gone.
  let jokBust = false
  const WRECK = 14, wrecks = []
  const dumpers = infra.routes.dumpers ? roam('dumper', infra.routes.dumpers, () => MODELS.dumper(), {
    speed: 20, dwell: 5, wb: 6, max: MAP_CAP.dumper, coffee: infra.routes.coffee, yard: infra.routes.yard, kit: true, dock: infra.routes.dock,
    // back at the yard: Jokerit's sticker comes off once the club is gone
    onHome(v) { if (jokBust && v.obj.userData.jokerit) v.obj.userData.setSponsor(false) },
  }) : idle('dumper')
  dumpers.sponsors = (jok, bust) => {
    jokBust = !!bust
    dumpers.list.forEach((v, i) => {
      const ud = v.obj.userData
      if (!v.sponsored) { v.sponsored = true; ud.setSponsor(jok.includes(i) && !bust) }
      else if (!bust && jok.includes(i) && !ud.jokerit) ud.setSponsor(true)
    })
  }
  const charred = new THREE.MeshStandardMaterial({ color: 0x2a2624, roughness: 1 })
  dumpers.destroy = i => {
    const v = dumpers.list[i]
    if (!v) return null
    dumpers.list.splice(i, 1); all.splice(all.indexOf(v.obj), 1)
    const o = v.obj
    // pushed onto the verge, out of the other trucks' way
    o.position.x += Math.sin(o.rotation.y) * 6; o.position.z += Math.cos(o.rotation.y) * 6; o.position.y -= .3
    const { x, y, z } = o.position
    if (o.userData.beam) { o.remove(...o.userData.beam, ...o.userData.flare); o.userData.beam = null } // (no lights on a wreck)
    o.traverse(m => { if (m.isMesh) m.material = charred })
    o.rotation.z += .12
    emit.burst(x, y + 2, z, 26, { color: 0xff8a2a, size: 2.4, grow: 5, life: 1.2, rise: 8, speed: 12, bright: true, alpha: 1 })
    const fire = emit.add({ x, y: y + 3, z, rate: 10, size: 2, grow: 3, life: .9, color: 0xff9a3a, rise: 6, drift: 1, alpha: .9, bright: true, on: true })
    const smoke = emit.add({ x, y: y + 4, z, rate: 6, size: 3, grow: 12, life: 3.5, color: 0x3a3532, rise: 5, drift: 2, alpha: .6, on: true })
    wrecks.push({ o, fire, smoke, t: 0 })
    return o
  }
  const updateWrecks = dt => {
    for (let k = wrecks.length - 1; k >= 0; k--) {
      const w = wrecks[k]
      w.t += dt
      if (w.t > WRECK * .6) w.fire.on = false
      if (w.t > WRECK) { emit.remove(w.fire); emit.remove(w.smoke); root.remove(w.o); wrecks.splice(k, 1) }
    }
  }
  // Lovisa's rubbish trucks: in from Borgå to tip at Valkom (infra.routes.sopbil); a while off the board between trips
  const sopbil = infra.routes.sopbil ? shuttle('sopbil', infra.routes.sopbil, () => MODELS.sopbil(), { speed: 20, dwell: 0, park: 12, wb: 6.6, max: MAP_CAP.sopbil }, infra.routes.sopbilHem) : idle('sopbil')
  const buses = infra.routes.buss ? shuttle('buss', infra.routes.buss, () => MODELS.buss(), { speed: 20, dwell: 3, park: 6, wb: 6.6, max: infra.routes.buss.length }, infra.routes.bussHem) : idle('buss')

  // ----- tractors working the fields around Tjusterby (or round the map's home) -----
  const [hx0, hz0] = L.map.home
  const fields = L.fields.filter(f => f.w > 28 && f.d > 20).sort((a, b) => Math.hypot(a.x - hx0, a.z - hz0) - Math.hypot(b.x - hx0, b.z - hz0))
  const tractors = []
  let turbo = false
  const tractorFleet = {
    set(n) {
      n = Math.min(n, MAP_CAP.traktor * stress, fields.length)
      while (tractors.length < n) {
        const i = tractors.length, f = fields[i], obj = MODELS.traktor()
        Object.assign(obj.userData, { kind: 'traktor', born: worldT })
        root.add(obj); all.push(obj)
        const a = f.w / 2 - 5, b = f.d / 2 - 4
        tractors.push({ obj, f, a, b, w: 3.2 / Math.sqrt((a * a + b * b) / 2), ph: i * 1.7, puff: 0 })
      }
      while (tractors.length > n) { const v = tractors.pop(); root.remove(v.obj); all.splice(all.indexOf(v.obj), 1) }
    },
    update(t, still, dt) {
      for (const v of tractors) {
        if (v.stuck) continue
        const th = v.ph + (still ? 0 : t * v.w), c = Math.cos(v.f.a), s = Math.sin(v.f.a)
        const u = Math.cos(th) * v.a, w = Math.sin(th) * v.b, du = -Math.sin(th) * v.a, dw = Math.cos(th) * v.b
        const x = v.f.x + u * c - w * s, z = v.f.z + u * s + w * c, dx = du * c - dw * s, dz = du * s + dw * c
        const l = Math.hypot(dx, dz), fx = dx / l * 1.6, fz = dz / l * 1.6
        const yf = L.height(x + fx, z + fz), yr = L.height(x - fx, z - fz)
        v.obj.position.set(x, (yf + yr) / 2, z)
        v.obj.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(yf - yr, 3.2))
        if (stuckAt(v.obj, v)) continue
        const age = t - v.obj.userData.born
        v.obj.scale.setScalar((age < .6 ? smooth(0, .6, age) : 1) * baseOf(v.obj))
        headlights(v.obj, nightK, 0)
        if (!still && (v.puff -= dt) < 0) {
          v.puff = turbo ? .25 : .9
          emit.puff(x + fx * .8, v.obj.position.y + 4.2, z + fz * .8, { size: turbo ? 2.4 : 1.4, grow: 5, life: 1.6, color: turbo ? 0x555555 : 0x9a9a9a, rise: 3 })
        }
      }
    },
    setTurbo(on) { turbo = on },
  }

  // ----- background traffic (instanced) -----
  // Each car drives a tour of its own (traffic.js): through the junctions, round at dead ends, and on and off the board
  // only at its edge. It keeps its distance from whatever is ahead of it in its lane (another car, the blockade), slows
  // for bends, and at night some of the cars are left out: they fade out, or in, where they are.
  const closed = infra.closed ?? new Set(), r = rng(99), cars = []
  // (the bays taken in a car park: by the cars bound for each or standing in it, not yet backing out)
  const taken = lot => {
    const m = new Map()
    for (const c of cars) { const pk = c.P?.park; if (pk?.lot === lot && c.parkP !== c.P) m.set(pk.bay, (m.get(pk.bay) ?? 0) + 1) }
    return m
  }
  let TR = traffic(L.net, closed, L.map.parks, taken, L.map.works ?? [])
  {
    const road = Object.values(L.net.graph.roads).filter(o => o.kind !== 'e18').reduce((a, o) => a + Math.ceil(Math.max(2, o.len / 200) / 2) * 2, 0)
    const e18 = L.net.graph.roads.e18 ? 14 : 0
    for (let i = 0; i < e18 + road; i++) cars.push({ kind: i < e18 ? 'e18' : 'road', vf: .9 + r() * .2, k: 0, v: 0, s: 0, P: null, fade: 0, on: false, x: 0, y: 0, z: 0, hx: 1, hz: 0, wait: 0, ghost: 0, ni: 0, mine: [], by: -1 })
  }
  // The raggare (RAGG_KINDS, a car each, main board only): idle until a meetup (meetStep), when each drives in from an
  // edge of the board to Kungsporten by the shortest way (TR.toLot), cruising slowly (vf), parks in a meet bay of its own
  // (KUNGS_MEET) for the meetup, and leaves the nearest way. They are cars like the others (out at night too, k 0), each
  // drawn as a model of its own (c.model, raggCar) in place of its instance
  const RAGG_KINDS = L.map.id === 'main' ? ['yank', 'golf', 'volvo', 'lada', 'corolla'] : []
  for (const kind of RAGG_KINDS) cars.push({ kind: 'road', ragg: kind, vf: .62 + r() * .1, k: 0, v: 0, s: 0, P: null, meetP: null, fade: 0, on: false, x: 0, y: 0, z: 0, hx: 1, hz: 0, wait: 0, ghost: 0, ni: 0, mine: [], by: -1 })
  // The commuters: a car for each staff bay of a car park (lot.staff, kept out of lot.free) and one more, each driving
  // in from home to work by day (TR.toLot, into a staff bay that is free), standing there WORK_T s and driving home
  // again, where it stays HOME_T s. Home is for now the nearest edge of the board (toLot's way out); once the map has
  // yards, see docs/architecture.md ("Commuters and yards"). They don't set off at night (nightK), and are out at night
  // too (k 0), so a car parked at work stays there.
  const WORK_T = [240, 480], HOME_T = [40, 120]
  const rc = rng(103)
  for (const lot of L.map.parks ?? []) for (let k = 0; k <= (lot.staff?.length ?? -1); k++) {
    cars.push({ kind: 'road', job: lot, vf: .9 + rc() * .2, k: 0, v: 0, s: 0, P: null, fade: 0, on: false, x: 0, y: 0, z: 0, hx: 1, hz: 0, wait: 2 + cars.length % 7 * 6 + rc() * 4, ghost: 0, ni: 0, mine: [], by: -1 })
  }
  // debug mode's stress test: STRESS_MAX - 1 more of each road car, each on the road only while stress is at least its
  // spare (2, 3, …); off the board otherwise
  {
    const base = cars.filter(c => !c.ragg && !c.job)
    for (let sp = 2; sp <= STRESS_MAX; sp++) for (const c of base) cars.push({ kind: c.kind, spare: sp, vf: .9 + rc() * .2, k: 0, v: 0, s: 0, P: null, fade: 0, on: false, x: 0, y: 0, z: 0, hx: 1, hz: 0, wait: 0, ghost: 0, ni: 0, mine: [], by: -1 })
  }
  // at night only the cars with k below the night's share drive (see updateCars)
  const rk = rng(101)
  for (const c of cars) c.k = c.ragg || c.job ? 0 : c.spare ? rc() : rk()
  // a share of them are old cars, with warm lamps (TONE); the raggare's are all old
  const ro = rng(102)
  for (const c of cars) c.old = !!c.ragg || (c.spare || c.job ? rc() : ro()) < OLD_SHARE
  const carMesh = new THREE.InstancedMesh(carGeo, MAT.vcShiny, cars.length)
  // the front lamps: the old cars' (warm) and the modern ones' (white), each car in one and hidden in the other
  // and each dimmed to parking lights (a car standing in its bay, c.pk past half: see beam.js PARK)
  const carLampMs = [false, true].flatMap(park => [false, true].map(old => new THREE.InstancedMesh(carLamps.front, lampMat(old, park), cars.length)))
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0)
  const carLampF = { setMatrixAt: (i, m) => { const c = cars[i], at = (c.pk > .5 ? 2 : 0) + (c.old ? 1 : 0); carLampMs.forEach((l, k) => l.setMatrixAt(i, k === at ? m : ZERO)) } }
  for (const l of carLampMs) { l.frustumCulled = false; l.userData.dynamic = true } // (each holds hidden instances at the origin)
  const carLampR = new THREE.InstancedMesh(carLamps.rear, MAT.red, cars.length)
  const carBeam = new THREE.InstancedMesh(beamPair(2.12, .65), beamMat(), cars.length); carBeam.raycast = noPick; carBeam.visible = false; carBeam.frustumCulled = false
  // a car's beam: its tone, put out as it parks (additive: darker is dimmer)
  const _tone = new THREE.Color(), beamTone = c => _tone.set(c.old ? TONE.old.beam : TONE.modern.beam).multiplyScalar(1 - (c.pk || 0))
  const palette = [0xc8312a, 0xf4f4f2, 0x2f6fb3, 0x1d1f21, 0x9aa3a8, 0xe4b45c, 0x3d7a4d, 0x7a2f5a, 0xdfe4e6]
  cars.forEach((c, i) => { carMesh.setColorAt(i, new THREE.Color((c.spare || c.job ? rc : r).pick(palette))); carBeam.setColorAt(i, beamTone(c)) })
  carMesh.castShadow = true
  // these move every frame: nothing else (the flood in Hammars) should touch their instances
  carMesh.userData.dynamic = carLampR.userData.dynamic = carBeam.userData.dynamic = true
  root.add(carMesh, ...carLampMs, carLampR, carBeam)
  for (const c of cars) if (c.ragg) { c.model = raggCar(c.ragg, r); c.model.visible = false; root.add(c.model) }
  const dummy = new THREE.Object3D(); dummy.rotation.order = 'YZX'
  const CAR_L = 4.6 * CAR_SIZE, CAR_HW = .95 * CAR_SIZE, CAR_ACC = 6, DEC = 14
  // a car on show, or coming: one that is going (at night) counts until it is half gone
  const shown = c => c.on || c.fade > .5
  // is anyone (shown or coming, or just anyone at all) within d of (x, z)?
  const crowded = (x, z, d, self, all = false) => cars.some(o => o !== self && o.P && !(o.wait > 0) && (all || o.fade > 0 || o.on) && Math.hypot(o.x - x, o.z - z) < d)
  // a commuter's way to work: by day, from an edge into a free staff bay of its car park for WORK_T s, and home again (null
  // at night, or with every staff bay taken: it waits at home)
  const toWork = c => {
    if (nightK > .4) return null
    const lot = c.job, busy = taken(lot), bay = lot.staff.find(b => !busy.get(b))
    if (bay == null) return null
    const P = TR.toLot(lot, bay, WORK_T[0] + r() * (WORK_T[1] - WORK_T[0]), r)
    if (P) P.job = true
    return P
  }
  // the board starts with the cars spread along the roads, none on top of another
  for (const c of cars) {
    if (c.ragg || c.job || c.spare) continue
    for (let k = 0; k < 12; k++) {
      c.P = TR.anywhere(c.kind, r) ?? TR.fromEdge(c.kind, r)
      if (!c.P) break
      const p = c.P.at(0)
      c.x = p[0]; c.y = p[1]; c.z = p[2]
      if (!crowded(c.x, c.z, 12, c, true)) break
    }
    c.v = c.P ? c.P.vcap[0] * c.vf : 0
  }
  // the blockade on a tour: how far along it the cars stop (on the E18 near the gate), cached per tour
  let gateGen = 0
  const gateOn = P => {
    if (P.gateGen === gateGen) return P.gateS
    P.gateGen = gateGen; P.gateS = null
    if (!gate) return null
    let bd = 14
    for (let i = 0; i < P.n; i++) if (P.onE18[i]) { const d = Math.hypot(P.x[i] - gate.x, P.z[i] - gate.z); if (d < bd) { bd = d; P.gateS = P.s[i] } }
    return P.gateS
  }
  const STOP = 15
  // Junctions: a car about to drive into one claims it, if nobody is in it who would get in its way (anyone, but for
  // cars going straight on along the same road), and otherwise waits short of it. It only claims it with nobody in its
  // lane between it and the junction (free: how far it can go), so one that has waits for nobody. Returns how far it
  // may go now. Cars not on show (at night) and ones driving through others (ghost) neither claim nor wait.
  // A car that has waited a while goes next: nobody else may claim the junction until it has (prio).
  const claims = new Map() // node -> the cars in it, each with its pass { thru }
  const prio = new Map() // node -> the car that has waited longest, once that is over PATIENCE
  const PATIENCE = 1.5, CAR_PATIENT = 10
  // (mine: the passes a car has claimed, in order; claims: node -> Map(car -> its pass there))
  const drop = (c, J) => { claims.get(J.node)?.delete(c); c.mine = c.mine.filter(K => K !== J) }
  const take = (c, J) => { if (!claims.has(J.node)) claims.set(J.node, new Map()); claims.get(J.node).set(c, J); c.mine.push(J) }
  const release = c => { for (const J of c.mine) claims.get(J.node)?.delete(c); c.mine = [] }
  // the next junction on c's tour it has not claimed (one it has may be followed by another close behind)
  const nextOpen = c => { const N = c.P.nodes; let k = c.ni; while (k < N.length && (c.s > N[k].sOut || c.mine.includes(N[k]))) k++; return k }
  // At a roundabout a car coming in (c, by pass J) gives way to every car that will pass its way in before leaving the
  // ring and would be there before c is well on to it (whether on the ring or still coming in itself), and to any
  // right at its way in; and to those going out by its own road, close by: they swing across its way in. The cars on
  // the ring keep their distance from each other as on any road.
  const TAU = Math.PI * 2, mod = a => ((a % TAU) + TAU) % TAU
  const ringClash = (c, J) => (o, K) => {
    const rb = J.node.ring, rl = (rb.ro + rb.ri) / 2, mine = Math.abs(mod(K.aOut - J.aIn + 1) - 1) < .7
    if (o.s > K.sB) return mine && o.s < K.sB + 7 // (on its way out)
    let d, reach // how far o has to go to c's way in, and whether it gets there
    if (o.s < K.sA) {
      const u = mod(K.aIn - J.aIn)
      if (u < .15) return false // (the same way in: behind or ahead of c in its lane)
      d = K.sA - o.s + Math.min(u, mod(K.aIn - K.aOut)) * rl; reach = u <= mod(K.aIn - K.aOut) || mine
    } else {
      const th = Math.atan2(o.z - rb.at[1], o.x - rb.at[0]), u = mod(th - J.aIn)
      if (u > TAU - .3) return true
      d = u * rl; reach = u <= mod(th - K.aOut) || (mine && u < 1.2)
    }
    return reach && d / Math.max(o.v, 5) < (J.sA - c.s) / Math.max(c.v, 3) + 2.2
  }
  const ringBlocked = (c, J) => [...(claims.get(J.node) ?? [])].some(([o, K]) => o !== c && ringClash(c, J)(o, K)) || (committed.get(J.node) ?? []).some(([o, K]) => o !== c && ringClash(c, J)(o, K))
  function junction(c, free, dt) {
    const N = c.P.nodes
    c.lit = false; c.jwhy = null
    while (c.ni < N.length && c.s > N[c.ni].sOut) { drop(c, N[c.ni]); c.ni++ }
    if (!shown(c) || c.ghost > 0) { release(c); return 1e9 }
    // a roundabout's way in, claimed, is looked at again until the car is over the give-way line: while it can still
    // stop there it gives way to anyone come since
    for (const K of c.mine) if (K.sL != null && c.s < K.sL && K.sL - c.s > c.v * c.v / (2 * DEC) + .5 && ringBlocked(c, K)) { drop(c, K); break }
    const k = nextOpen(c), J = N[k]
    if (!J) return 1e9
    // (at a roundabout it decides at its give-way line, as late as it can stop there)
    const to = (J.sL ?? J.sIn) - c.s
    if (to > (J.sL != null ? 3 : 10) + c.v * c.v / (2 * DEC * .6)) { c.jw = 0; return 1e9 }
    const inIt = claims.get(J.node) ?? new Map(), first = prio.get(J.node)
    // (already in it: on through, never stop there)
    if (to < 0) { take(c, J); return 1e9 }
    // traffic lights: stop at red (and at amber if it can), by the way it comes in (the road it is on short of it)
    const lt = lights.at(J.node)
    if (lt && lights.stop(lt, c.P.rid[c.P.index(Math.max(0, J.sIn - 2))] === lt.thru ? 0 : 1, to - c.v * c.v / (2 * DEC) + 7)) { c.lit = true; c.jw = 0; return to - 1.5 }
    // right of way (see junctionYield), at a junction that is not a roundabout, while it can still stop short of it:
    // a bus, a big vehicle that goes, or is in it, or is on the main road when this car is on a side road; then the
    // cars on the main road (from a side road), the ones coming the other way going straight on (turning across their
    // lane), and the ones from the right (up to CAR_PATIENT, then it goes); and no further than it can get out of it:
    // with room for it past it, never to stand in it
    if (J.aIn == null && JN.has(J.node) && to > c.v * c.v / (2 * DEC) + .3) {
      const waitHere = why => { c.jwhy = why; c.jw = (c.jw || 0) + dt; return to - 1.5 }
      const nx = J.node.p[0], nz = J.node.p[1], myMinor = !majorAt(J.node, carIn(c, J)), myD = Math.hypot(c.x - nx, c.z - nz)
      // (with traffic lights, the lights say who goes: only the room past it counts)
      if (!lt) for (const m of movers) {
        const jn = m.ref?.jNext
        if (!jn || jn.N !== J.node || jn.d > 22) continue
        // (not one behind it on its own road, going its way: that one waits for the car)
        if (m.hx * c.hx + m.hz * c.hz > .8 && Math.hypot(m.x - nx, m.z - nz) > myD) continue
        if (jn.d < 0 || (!jn.held && (jn.bus || (jn.go && jn.d < 12) || (myMinor && !jn.minor)))) return waitHere('big')
      }
      if (!lt && !(c.jw > CAR_PATIENT)) for (const o of cars) {
        if (o === c || !o.P || o.wait > 0 || o.ghost > 0 || !shown(o)) continue
        const K = o.P.nodes[nextOpen(o)]
        if (K?.node !== J.node) continue
        const oto = K.sIn - o.s
        if (oto <= 0 || oto > 30 || oto / Math.max(o.v, 2) > 3.2 || (J.thru && K.thru === J.thru)) continue
        const oMinor = !majorAt(J.node, carIn(o, K))
        if (myMinor && !oMinor) return waitHere('main')
        if (myMinor !== oMinor) continue
        if (o.hx * c.hx + o.hz * c.hz < -.7) { if (!J.thru && K.thru) return waitHere('oncoming'); continue }
        const right = (o.x - c.x) * -c.hz + (o.z - c.z) * c.hx
        if (right > 2 && Math.abs(o.hx * c.hx + o.hz * c.hz) < .6) return waitHere('right')
      }
      const k0 = Math.ceil(J.sOut - c.s), k1 = k0 + Math.ceil(CAR_L + 2)
      if (k0 > 0 && k1 <= AHEAD) for (let k = k0; k <= k1; k++) {
        const a = c.ahead, q = k * 3, x = a[q], z = a[q + 2]
        // (its way there, fx fz: one coming the other way is in the other lane and takes no room, signal.js carTakes)
        const nl = Math.hypot(a[q + 3] - x, a[q + 5] - z), fx = nl > 1e-3 ? (a[q + 3] - x) / nl : c.hx, fz = nl > 1e-3 ? (a[q + 5] - z) / nl : c.hz
        for (const o of cars) if (o !== c && o.P && o.wait <= 0 && !(o.ghost > 0) && shown(o) && o.v < 1.5 && carTakes(x, z, fx, fz, o, 1.6) && Math.abs(o.y - a[q + 1]) < 2) { c.jwhy = 'box'; return to - 1.5 }
        // (and at traffic lights a truck or a bus there, standing or not: the box must be clear when the light turns)
        if (lt) for (const m of movers) { if (moverTakes(x, z, fx, fz, m) && Math.abs(m.y - a[q + 1]) < 3) { c.jwhy = 'box'; return to - 1.5 } }
        for (const m of movers) if (Math.abs(m.x - x) < m.half + 2 && Math.abs(m.z - z) < m.half + 2 && rectD(x, z, m) < CAR_HW) { c.jwhy = 'box'; return to - 1.5 }
      }
    }
    // (debug mode: waiting here is for the ring, or for its turn in the junction)
    c.jwhy = J.aIn != null ? 'ring' : 'turn'
    // (the cars too close to it to stop count as in it)
    const clashes = J.aIn != null ? ringClash(c, J) : (o, K) => !(J.thru && K.thru === J.thru)
    const clash = [...inIt].some(([o, K]) => o !== c && clashes(o, K)) || (committed.get(J.node) ?? []).some(([o, K]) => o !== c && clashes(o, K))
    // (only with nobody in its lane before it: one in a queue waits behind the car ahead, claiming nothing; at a
    // roundabout's give-way line it may, since it is looked at again until it is over it)
    const clear = free > to - 1 || J.sL != null
    if (!clash && clear && (!first || first === c || first.P?.nodes[nextOpen(first)]?.node !== J.node)) {
      take(c, J); c.jw = 0
      prio.delete(J.node)
      return 1e9
    }
    // waiting (only one that is next in its lane counts)
    if (clear) {
      c.jw = (c.jw || 0) + dt
      if (c.jw > PATIENCE && (!first || first.P?.nodes[nextOpen(first)]?.node !== J.node || (first.jw || 0) < c.jw)) prio.set(J.node, c)
    }
    return to - 1.5
  }
  // share: how many of the cars are out (1 by day, fewer at night)
  const AHEAD = 40, _q = [0, 0, 0] // (further than a car on the motorway needs to stop)
  let clock = 0
  // the cars that could no longer stop short of the junction ahead of them, which they have not claimed: node -> [car, pass]
  const committed = new Map()
  // the raggare's meetups at Kungsporten or Snigel (MEETS, either at random), every MEET_EVERY s (once the last has gone
  // home): they set off from the edges of the board a few seconds apart and stand in the meet bays for MEET_T s
  // (hooks.onMeet(place): the news)
  const MEET_EVERY = [200, 420], MEET_T = [70, 110]
  let meetT = 60 + r() * 90
  let meetNews = null
  const MEETS = [['kungsporten', KUNGS_MEET], ['snigel', SNIGEL_MEET]]
  function meetStep(dt) {
    if (!RAGG_KINDS.length) return
    const rs = cars.filter(c => c.ragg)
    // (the news once the first of them has parked)
    if (meetNews && rs.some(c => c.P?.park && c.s > c.P.park.s - 1)) { hooks.onMeet?.(meetNews); meetNews = null }
    if ((meetT -= dt) > 0) return
    if (rs.some(c => c.P || c.meetP)) { meetT = 20; return }
    meetT = MEET_EVERY[0] + r() * (MEET_EVERY[1] - MEET_EVERY[0])
    const T = MEET_T[0] + r() * (MEET_T[1] - MEET_T[0])
    let n = 0
    const [place, M] = MEETS[Math.floor(r() * MEETS.length)]
    rs.forEach((c, k) => {
      const P = TR.toLot(M, M.bays[k % M.bays.length], T, r)
      if (P) { c.meetP = P; c.wait = .5 + k * 2.5 + r() * 2; c.on = true; n++ }
    })
    meetNews = n > 0 ? place : null
  }
  function updateCars(dt, share, still) {
    clock += dt
    if (!still) meetStep(dt)
    committed.clear()
    for (const c of cars) {
      if (!c.P || c.wait > 0 || c.stuck || c.ghost > 0 || !shown(c)) continue
      const J = c.P.nodes[nextOpen(c)], to = J && (J.sL ?? J.sIn) - c.s
      if (J && to >= 0 && to < c.v * c.v / (2 * DEC) + 1) { if (!committed.has(J.node)) committed.set(J.node, []); committed.get(J.node).push([c, J]) }
    }
    // roads closed or opened: a car whose tour runs on to a closed road turns off another way (from a straight stretch,
    // not in a junction; one already on a closed road fades out, below)
    for (const c of cars) {
      if (c.cgen === closed.gen || !c.P || c.wait > 0) continue
      const P = c.P, k = P.index(c.s), id = P.rid[k]
      let ahead = false
      for (let i = k; i < P.n && !ahead; i++) ahead = closed.has(P.rid[i])
      if (!ahead || closed.has(id)) { c.cgen = closed.gen; continue }
      if (P.nodes.some(J => c.s > J.sIn - 2 && c.s < J.sOut + 2)) continue
      const R = L.net.graph.roads[id], q = R && L.net.project(id, c.x, c.z)
      if (!q || q.d > 3) continue
      const t = [R.line[q.i + 1][0] - R.line[q.i][0], R.line[q.i + 1][1] - R.line[q.i][1]]
      const N = TR.from(id, R.s[q.i] + q.u * Math.hypot(...t), t[0] * c.hx + t[1] * c.hz > 0 ? 1 : -1, r)
      if (N) { release(c); c.P = N; c.s = 0; c.ni = 0 }
      c.cgen = closed.gen
    }
    // the way ahead of each car, a point every unit
    for (const c of cars) {
      if (!c.P || c.wait > 0) continue
      c.ahead ??= new Float32Array(AHEAD * 3 + 3)
      for (let k = 0; k <= AHEAD; k++) { c.P.at(c.s + k, _q); c.ahead[k * 3] = _q[0]; c.ahead[k * 3 + 1] = _q[1]; c.ahead[k * 3 + 2] = _q[2] }
    }
    // then how fast each may go: as fast as the road allows, and no faster than lets it stop behind whatever is in its
    // way ahead (another car on the stretch it is about to drive, unless coming the other way)
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]
      // (a wreck, after Ville: it stands where it was hit for a while, then is towed away)
      if (c.wreck > 0 && !still && (c.wreck -= dt) <= 0) { c.stuck = false; c.root = false; c.v = 0; release(c); c.wait = 1 + r(); c.fade = 0 }
      if (c.stuck || !c.P || c.wait > 0 || still) continue
      let free = 1e9, by = -1
      if (c.ghost > 0) c.ghost -= dt
      else for (let j = 0; j < cars.length; j++) {
        const o = cars[j]
        if (j === i || !o.P || !shown(o) || o.wait > 0) continue
        if (Math.abs(o.x - c.x) > AHEAD + 3 || Math.abs(o.z - c.z) > AHEAD + 3 || o.hx * c.hx + o.hz * c.hz < -.3) continue
        // (on the same level: not on a bridge over the way, or under it)
        let along = -1
        for (let k = 1; k <= AHEAD; k++) {
          const a = c.ahead, q = k * 3
          if (Math.hypot(a[q] - o.x, a[q + 2] - o.z) < 1.6 && Math.abs(a[q + 1] - o.y) < 2) { along = k; break }
        }
        if (along < 0) continue
        // two that would wait for each other (crossing paths): the one numbered first goes
        if (o.by === i && j > i) continue
        if (along - CAR_L < free) { free = along - CAR_L; by = j }
      }
      // the player's trucks, buses and taxis (movers), likewise
      let mb = null
      if (!(c.ghost > 0)) for (const m of movers) {
        // (one coming the other way out in this lane, passing: it stops for that too)
        if (Math.abs(m.x - c.x) > AHEAD + 8 || Math.abs(m.z - c.z) > AHEAD + 8 || (m.hx * c.hx + m.hz * c.hz < -.3 && !(m.ref?.ov > .3))) continue
        // (a bus pulling out of a bay ahead, indicating: a car behind it in the lane beside stops for it too)
        // (its collision box against the car's: a car as wide as it is, CAR_HW, just clear of it in the lane beside; a bus
        // pulling out of a bay takes the lane beside it too)
        const yieldTo = m.ref?.yieldOut && (m.x - c.x) * m.hx + (m.z - c.z) * m.hz > m.half + CAR_L / 2 - .5, reach = yieldTo ? 3.6 : CAR_HW + .05
        // (anywhere along its body, not just its middle: a long truck across the way, round a roundabout, at a tip)
        let along = -1
        for (let k = 1; k <= AHEAD; k++) {
          const a = c.ahead, q = k * 3
          if (Math.abs(a[q] - m.x) > m.half + reach + m.hw || Math.abs(a[q + 2] - m.z) > m.half + reach + m.hw || Math.abs(a[q + 1] - m.y) >= 2.5) continue
          if (rectD(a[q], a[q + 2], m) < reach) { along = k; break }
        }
        if (along >= 0 && along - CAR_L / 2 - 1 < free) { free = along - CAR_L / 2 - 1; by = -2; mb = m.ref }
      }
      const gs = gate && gateOn(c.P)
      // held up by the blockade, or by a car that is (so nobody in the queue gives up and drives through: see held)
      c.heldBy = by >= 0 ? cars[by] : by === -2 ? mb : null
      c.gated = legit(c.heldBy)
      let atGate = false
      if (gs != null && c.s < gs - STOP + 1.5 && gs - STOP - c.s < free) { free = gs - STOP - c.s; by = -1; c.gated = atGate = true; c.heldBy = null }
      const jf = junction(c, free, dt)
      if (jf < free) { free = jf; by = cars.length; c.heldBy = null } // (waiting for the junction)
      c.root = atGate || c.lit
      c.by = by
      // (why it is held, for debug mode: the reason codes in src/debug.js)
      c.why = atGate ? 'blockade' : by === cars.length ? (c.lit ? 'light' : 'j:' + (c.jwhy ?? 'turn')) : by >= 0 ? 'car' : by === -2 ? 'mover' : null
      // parking (a tour into a car park, P.park): it stops in its bay and stands there T seconds (c.pt), then backs out
      const pk = c.P.park
      if (pk && c.parkP !== c.P) {
        if (c.s < pk.s - 1) c.pt = 0
        else if (c.v < .4) { c.pt = (c.pt || 0) + dt; if (c.pt > pk.T) { c.parkP = c.P; c.pt = 0 } }
        free = Math.min(free, pk.s - c.s + .8)
        // (standing in its bay, or at the pumps, for good reason: those behind wait for it)
        if (c.s > pk.s - 1) { c.root = true; c.why = 'park' }
      }
      const k = c.P.index(c.s), want = Math.min(c.P.vcap[k] * c.vf, Math.sqrt(2 * DEC * .6 * Math.max(0, free - .8)), Math.max(0, free - .8) / .6)
      c.v = clamp(want, c.v - DEC * dt, c.v + CAR_ACC * dt)
      c.wt = c.v < .5 && c.why ? (c.wt || 0) + dt : 0
      // held up this long by someone (or for a junction), not the blockade: drive on through (nobody waits for ever)
      c.held = c.v < .3 && by !== -1 && !c.gated && !c.lit ? (c.held || 0) + dt : 0
      if (pk && c.parkP !== c.P && c.s > pk.s - 1) c.held = 0
      if (givesUp(c, c.held)) { c.ghost = 2; c.held = 0; dbgEv('ghost', c) }
    }
    const hide = (c, i) => { dummy.scale.setScalar(0); dummy.updateMatrix(); carMesh.setMatrixAt(i, dummy.matrix); carLampF.setMatrixAt(i, dummy.matrix); carLampR.setMatrixAt(i, dummy.matrix); carBeam.setMatrixAt(i, dummy.matrix); if (c.model) c.model.visible = false }
    cars.forEach((c, i) => {
      if (c.stuck) return
      if (!c.P && !c.meetP && !(c.wait > 0)) return hide(c, i)
      // off the board: a new car comes on at an edge, as soon as there is room (a raggare on its way to a meetup: its tour;
      // a commuter: to work, by day; a stress test's spare: only while the test wants it)
      if (c.wait > 0 && (c.wait -= dt) <= 0) {
        if (c.spare > stress) { c.wait = 0; c.P = null; return hide(c, i) }
        const P = c.meetP ?? (c.job ? toWork(c) : TR.fromEdge(c.kind, r)), p = P?.at(0)
        if (P && !crowded(p[0], p[2], 14, c)) { c.P = P; c.meetP = null; c.s = 0; c.ni = 0; c.v = P.vcap[0] * c.vf; c.x = p[0]; c.y = p[1]; c.z = p[2] }
        else c.wait = c.job && !P ? 5 : .5
      }
      if (!c.P) return hide(c, i)
      if (c.wait <= 0 && !still) {
        c.s += c.v * dt
        const P = c.P
        if (P.next && c.s > P.len - 2) { release(c); c.P = TR.next(P, r); c.s -= P.len - 4; c.ni = 0; if (!c.P) { c.P = P; c.fade = 0; c.wait = .5 + r() } }
        else if (!P.next && c.s >= P.len) { release(c); c.fade = 0; if (c.ragg) { c.P = null; c.wait = 0; return hide(c, i) } c.wait = P.job ? HOME_T[0] + r() * (HOME_T[1] - HOME_T[0]) : .2 + r() * 1.5 }
      }
      // day and night: a car comes or goes where it is, if there is room for it there (and not in a junction)
      const want = c.k < share && !(c.spare > stress)
      if (want !== c.on && (!want || still || (!crowded(c.x, c.z, 7, c) && !c.P.nodes.some(J => c.s > J.sIn - 3 && c.s < J.sOut + 3)))) c.on = want
      c.fade = still ? +c.on : clamp(c.fade + (c.on ? dt : -dt) * 2.5, 0, 1)
      if (c.wait > 0) c.fade = 0
      // (a spare the stress test no longer wants: gone once it has faded out)
      if (c.spare > stress && !c.on && c.fade === 0) { release(c); c.P = null; c.wait = 0; return hide(c, i) }
      const P = c.P, s = clamp(c.s, 0, P.len)
      // parking lights: dimmed while it stands in its bay (c.pk; its beam's tint follows it)
      const pkd = !!P.park && c.parkP !== P && c.s > P.park.s - 1 && c.v < .4, pk0 = c.pk || 0
      c.pk = still ? +pkd : parkFade(pk0, pkd, dt)
      if (c.pk !== pk0) { carBeam.setColorAt(i, beamTone(c)); carBeam.instanceColor.needsUpdate = true }
      let d
      if (P.rev && s > P.rev[0] - 3 && s < P.rev[1] + 3) {
        // in and out of a parking bay: it stops dead at each end of backing out (P.rev), where the way turns back on
        // itself, so its heading comes from its own stretch of the way (and turned round while it backs)
        const [a, b] = P.rev, back = s >= a && s <= b, lo = s < a ? -1e9 : back ? a : b, hi = s < a ? a : back ? b : 1e9
        d = P.dir(clamp(s, lo + 1.3, hi - 1.3), 1.2)
        if (back) { d[0] = -d[0]; d[1] = -d[1] }
        P.at(s, _q); dummy.position.set(_q[0], _q[1], _q[2]); dummy.rotation.set(0, Math.atan2(-d[1], d[0]), 0)
      } else { poseOnPath(dummy, P, s, 0, 2.6, 1); d = P.dir(s, 1.5) }
      c.x = dummy.position.x; c.y = dummy.position.y; c.z = dummy.position.z
      c.hx = d[0]; c.hz = d[1]
      // a road closed under it (cut off: infra.cutRoad): the car fades out where it is, and a new one comes on at an edge
      const ri = P.rid[P.index(s)]
      if (c.wait <= 0 && closed.has(ri)) { c.gone = (c.gone || 0) + dt * 2.5; if (c.gone >= 1) { release(c); c.wait = .5 + r() * 2; c.gone = 0 } }
      else c.gone = 0
      const size = (c.wait > 0 ? 0 : c.fade * (1 - (c.gone || 0))) * (P.edgeIn ? smooth(0, 6, s) : 1) * (P.edgeOut ? smooth(0, 6, P.len - s) : 1)
      dummy.scale.setScalar(size * CAR_SIZE)
      // rattling along the unpaved Hax road
      if (!hx.paved && ri === 'r12' && !still) { const w = clock + i * 1.7; dummy.position.y += Math.abs(Math.sin(w * 13)) * .22; dummy.rotation.z += Math.sin(w * 9) * .06; dummy.rotation.x += Math.sin(w * 11) * .04 }
      if (size > 0) stuckAt(dummy, c)
      // (a raggare: its own model where its instance would be)
      if (c.model) { const m = c.model; m.visible = size > 0; m.position.copy(dummy.position); m.rotation.copy(dummy.rotation); m.scale.copy(dummy.scale); dummy.scale.setScalar(0); headlights(m, nightK, 0, c.pk) }
      dummy.updateMatrix()
      carMesh.setMatrixAt(i, dummy.matrix); carLampF.setMatrixAt(i, dummy.matrix); carLampR.setMatrixAt(i, dummy.matrix); carBeam.setMatrixAt(i, dummy.matrix)
    })
    for (const l of carLampMs) l.instanceMatrix.needsUpdate = true
    carMesh.instanceMatrix.needsUpdate = carLampR.instanceMatrix.needsUpdate = carBeam.instanceMatrix.needsUpdate = true
    beamNight(carBeam, nightK)
  }

  // ----- trains on Östbanan -----
  const trains = []
  const CAR = 13.2, V = 38, ACC = 7, HID = 7
  let stops = [] // arc lengths of the platform centres: Borgå, and Tjusterby C once it exists
  let schedule = null
  function makeSchedule(nCars) {
    const P = rail.path, Lr = P.len, ps = rail.portalS, len = nCars * CAR
    const start = ps - HID - 1, end = Lr - ps + HID + len + 1
    const legs = [] // each { from, to, T } or { wait }
    const run = (a, b) => legs.push({ from: a, to: b, T: legTime(Math.abs(b - a), V, ACC) })
    const wait = (T, at, event) => legs.push({ wait: T, at, event })
    // eastbound, the front leads; arc length refers to the front of the train
    const east = stops.toSorted((a, b) => a - b)
    let at = start
    for (const s of east) { run(at, s + len / 2); wait(5, s + len / 2, 'station'); at = s + len / 2 }
    run(at, end)
    wait(2.5, end, 'east')
    // westbound
    const startW = Lr - start, endW = Lr - end
    at = startW
    for (const s of east.toReversed()) { run(at, s - len / 2); wait(5, s - len / 2, 'station'); at = s - len / 2 }
    run(at, endW)
    wait(2.5, endW, 'west')
    let T = 0
    for (const l of legs) { l.t0 = T; T += l.wait ?? l.T }
    return { legs, T, len, nCars, half: legs.length / 2 }
  }
  function trainState(tt) {
    const S = schedule, tau = ((tt % S.T) + S.T) % S.T
    for (let i = 0; i < S.legs.length; i++) {
      const l = S.legs[i]
      if (tau < l.t0 + (l.wait ?? l.T)) {
        const east = i < S.half
        if (l.wait !== undefined) return { s: l.at, east, leg: i }
        const d = legPos(Math.abs(l.to - l.from), V, ACC, tau - l.t0)
        return { s: l.from + Math.sign(l.to - l.from) * d, east, leg: i }
      }
    }
    return { s: 0, east: true, leg: 0 }
  }
  const trainFleet = {
    set(n, nCars = 3) {
      n = Math.min(n, MAP_CAP.tag)
      if (!schedule || schedule.nCars !== nCars) schedule = makeSchedule(nCars)
      while (trains.length < n) {
        const i = trains.length, cars = []
        for (let k = 0; k < nCars; k++) {
          const front = k === 0 || k === nCars - 1, o = MODELS.tagCar(front, k === 0)
          if (k === nCars - 1) o.children.forEach(c => { c.rotation.y = Math.PI })
          Object.assign(o.userData, { kind: 'tag', train: i })
          root.add(o); all.push(o); cars.push(o)
        }
        trains.push({ cars, off: ((i * GOLD) % 1) * schedule.T, leg: -1 })
      }
      while (trains.length > n) { const tr = trains.pop(); tr.cars.forEach(o => { root.remove(o); all.splice(all.indexOf(o), 1) }) }
    },
    // Neste's contracts: the first n trains run as freight (a diesel loco and tank wagons) on the same timetable
    setFreight(n) {
      trains.forEach((tr, i) => {
        const f = i < n
        if (!!tr.freight === f) return
        tr.freight = f
        tr.cars.forEach((o, k) => {
          const front = k === 0 || k === tr.cars.length - 1
          o.children[0].geometry = f ? (k === 0 ? freightLocoGeo : tankGeo) : front ? locoGeo : midGeo
          if (k === 0) beamsAt(o, f ? 6.35 : 7.95)
          if (front) lampTone(o, f) // (the old diesel's lamps are warm)
          o.userData.kind = f ? 'gods' : 'tag'
        })
      })
    },
    setStops(s) { if (s.join() === stops.join()) return; stops = s; if (schedule) schedule = makeSchedule(schedule.nCars) },
    update(t, still) {
      if (!schedule) return
      const P = rail.path, Lr = P.len, ps = rail.portalS
      for (const tr of trains) {
        if (tr.stuck) continue
        const st = trainState(still ? tr.off + 12 : t + tr.off)
        const dir = st.east ? 1 : -1, off = 2.4 * dir
        tr.cars.forEach((o, k) => {
          const sc = st.s - dir * (k + .5) * CAR
          o.visible = sc > ps - HID && sc < Lr - ps + HID
          if (o.visible) poseOnPath(o, P, sc, off, CAR * .68, dir)
          if (k === 0) headlights(o, nightK, 0)
        })
        // a train that runs into the paperclips derails: every car stays where it is, askew
        if (tr.cars.some(o => o.visible && blocked?.(o.position.x, o.position.z))) { tr.stuck = true; tr.cars.forEach(o => { if (o.visible) stuckAt(o, { stuck: false }) || (o.rotation.y += (Math.random() - .5) * .6) }); continue }
        if (tr.leg !== st.leg && tr.leg !== -1 && !still) {
          const l = schedule.legs[st.leg]
          if (l.wait !== undefined && l.event === 'station') hooks.onTrip('tag', tr.cars[1].position)
          else if (l.wait !== undefined) { const q = P.at(l.event === 'east' ? Lr - ps : ps); hooks.onTrip('tag', { x: q[0], y: q[1] + 6, z: q[2] }) }
        }
        tr.leg = st.leg
      }
    },
  }

  // ----- the plane -----
  let plane = null
  function buildPlaneRoute() {
    const g = L.airH + 2.3
    const R = (u, alt, v = 0) => { const [x, z] = fromRunway(u, v); return [x, g + alt, z] }
    const W = (x, alt, z) => [x, g + alt, z]
    // [point, speed]
    const K = [
      [R(-86, 0), 3], [R(-60, 0), 14], [R(0, 0), 34], [R(40, 0), 42], [R(90, 6), 46], [R(170, 22), 48],
      [W(500, 50, 70), 50], [W(660, 66, 220), 52], [W(720, 74, 420), 54], [W(600, 72, 650), 54], [W(380, 70, 760), 54],
      [W(140, 66, 700), 54], [W(-20, 60, 520), 52], [W(-90, 54, 260), 50], [R(-330, 44), 46], [R(-230, 26), 40], [R(-150, 10), 36],
      [R(-95, 1.5), 32], [R(-70, 0), 28], [R(-20, 0), 16], [R(30, 0), 8], [R(52, 0, -6), 6], [R(46, 0, -18), 6],
      [R(20, 0, -24), 7], [R(-60, 0, -24), 7], [R(-88, 0, -18), 5], [R(-96, 0, -6), 4],
    ].map(k => Array.isArray(k[0]) ? k : [k, 50])
    const curve = new THREE.CatmullRomCurve3(K.map(([p]) => new THREE.Vector3(...p)), true, 'centripetal')
    const N = 3000, pts = curve.getSpacedPoints(N)
    // speed per sample: from the nearest control point, smoothed
    const ctrlIdx = K.map(([p]) => { let bi = 0, bd = 1e18; pts.forEach((q, i) => { const d = q.distanceToSquared(new THREE.Vector3(...p)); if (d < bd) { bd = d; bi = i } }); return bi })
    const spd = new Float32Array(N + 1)
    for (let c = 0; c < K.length; c++) {
      const i0 = ctrlIdx[c], i1 = c + 1 < K.length ? ctrlIdx[c + 1] : N, v0 = K[c][1], v1 = K[(c + 1) % K.length][1]
      for (let i = i0; i <= i1 && i <= N; i++) spd[i] = lerp(v0, v1, i1 > i0 ? (i - i0) / (i1 - i0) : 0)
    }
    const time = new Float32Array(N + 1)
    for (let i = 1; i <= N; i++) time[i] = time[i - 1] + pts[i].distanceTo(pts[i - 1]) / Math.max(2, (spd[i] + spd[i - 1]) / 2)
    return { pts, time, T: time[N] + 3, N }
  }
  const planeFleet = {
    show(on) {
      if (on && !plane) {
        const obj = vehicle(planeGeo(), null)
        obj.userData = { kind: 'flyg' }
        const strobe = new THREE.Mesh(new THREE.SphereGeometry(.4, 6, 4), MAT.red)
        strobe.position.set(-14, 6, 0)
        obj.add(strobe)
        root.add(obj); all.push(obj)
        plane = { obj, route: buildPlaneRoute(), yaw: 0, t0: null }
      }
      if (!on && plane) { root.remove(plane.obj); all.splice(all.indexOf(plane.obj), 1); plane = null }
    },
    // seconds since the start of the current take-off roll
    update(t, still) {
      if (!plane) return
      const R = plane.route
      if (plane.t0 === null) plane.t0 = t
      let tau = still ? R.time[Math.floor(R.N * .3)] : (t - plane.t0) % R.T
      tau = Math.min(tau, R.time[R.N])
      let lo = 0, hi = R.N
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R.time[m] <= tau) lo = m; else hi = m }
      const a = R.pts[lo], b = R.pts[Math.min(R.N, lo + 1)], f = (tau - R.time[lo]) / Math.max(1e-6, R.time[hi] - R.time[lo])
      plane.obj.position.lerpVectors(a, b, clamp(f, 0, 1))
      const c = R.pts[Math.min(R.N, lo + 8)], d = R.pts[Math.max(0, lo - 8)]
      const dx = c.x - d.x, dy = c.y - d.y, dz = c.z - d.z
      const yaw = -Math.atan2(dz, dx)
      let dyaw = yaw - plane.yaw
      while (dyaw > Math.PI) dyaw -= Math.PI * 2
      while (dyaw < -Math.PI) dyaw += Math.PI * 2
      plane.yaw = yaw
      const air = plane.obj.position.y - (L.airH + 2.3) > 1
      plane.bank = lerp(plane.bank || 0, air ? clamp(-dyaw * 22, -.6, .6) : 0, .08)
      plane.obj.rotation.set(plane.bank, yaw, Math.atan2(dy, Math.hypot(dx, dz)))
    },
    get obj() { return plane?.obj },
  }

  // ----- the gravel run to Hax (go): one dump truck out along routes.hax and back in `dur` seconds, bouncing on the
  // unpaved Hax road (obj: the truck); break(): it breaks down where it is (returns its position), smokes, and is towed away (hidden) after BROKEN seconds
  const BROKEN = 20
  const hx = { obj: null, P: infra.routes.hax, t0: 0, dur: 0, broke: 0, smoke: null, paved: false }
  // where it breaks down: well along the Hax road itself, whatever the clock says
  const brokeS = hx.P ? (() => { const i = hx.P.ids.indexOf('r12'), s0 = i < 0 ? 0 : hx.P.s[i]; return s0 + (hx.P.len - s0) * .6 })() : 0
  const hax = {
    go(dur) {
      if (!hx.P) return
      if (!hx.obj) {
        hx.obj = MODELS.dumper(); hx.obj.userData.setSponsor?.(false)
        Object.assign(hx.obj.userData, { kind: 'dumper', born: -10 })
        root.add(hx.obj); all.push(hx.obj)
      }
      if (hx.smoke) { emit.remove(hx.smoke); hx.smoke = null }
      hx.obj.visible = true; hx.obj.userData.gapHid = false; hx.t0 = performance.now() / 1000; hx.dur = dur; hx.broke = 0
    },
    break() {
      if (!hx.obj || (!hx.obj.visible && !hx.obj.userData.gapHid) || hx.broke) return null
      hx.broke = BROKEN
      poseOnPath(hx.obj, hx.P, brokeS, hx.P.laneAt(brokeS), 6, 1)
      const { x, y, z } = hx.obj.position
      emit.burst(x, y + 1, z, 16, { color: 0x6a6158, size: 2, grow: 4, life: 1, rise: 4, speed: 8, alpha: .8 })
      hx.smoke = emit.add({ x, y: y + 3, z, rate: 5, size: 2.4, grow: 9, life: 3, color: 0x57524c, rise: 4, drift: 1.5, alpha: .55, on: true })
      hx.obj.rotation.z += .14; hx.obj.position.y -= .35
      return hx.obj.position
    },
    pave(on) { hx.paved = !!on },
    update(t, dt, still) {
      const o = hx.obj
      if (!o || (!o.visible && !o.userData.gapHid)) return
      if (hx.broke) {
        if (!still && (hx.broke -= dt) <= 0) { emit.remove(hx.smoke); hx.smoke = null; o.visible = false; o.userData.gapHid = false; hx.broke = 0; hx.dur = 0 }
        return
      }
      // timed by the clock, like the job itself in game.js, so a slow frame rate doesn't leave it behind
      const tt = performance.now() / 1000 - hx.t0
      if (tt >= hx.dur) { o.visible = false; o.userData.gapHid = false; hx.dur = 0; return }
      const half = hx.dur / 2, out = tt < half, u = out ? tt / half : (tt - half) / half
      const s = hx.P.len * (out ? smooth(0, 1, u) : 1 - smooth(0, 1, u)), dir = out ? 1 : -1
      poseOnPath(o, hx.P, s, hx.P.laneAt(s) * dir, 6, dir)
      headlights(o, nightK, 0)
      // the potholes
      if (!hx.paved && hx.P.ids[hx.P.index(s)] === 'r12') {
        o.position.y += Math.abs(Math.sin(t * 14)) * .4
        o.rotation.z += Math.sin(t * 9) * .08; o.rotation.x += Math.sin(t * 11.5) * .05
      }
    },
  }

  // ----- Ville's taxi to Gupittaa (set(left, total): seconds left of his trip, null when he is home): out along
  // routes.ville.out in the first VILLE_OUT of the trip and off the board on the E18 to the west, back in along
  // routes.ville.back in the last; in between he is in Gupittaa. Timed by its own clock, kept in step with the game's
  const VILLE_OUT = .3, VILLE_CATCH = 1.6
  const vl = { R: infra.routes.ville, obj: null, end: 0, total: 1 }
  const ville = {
    set(left, total) {
      if (!vl.R) return
      const now = performance.now() / 1000
      if (left == null) { vl.end = 0; return }
      if (!vl.obj) {
        vl.obj = MODELS.ville(); vl.obj.visible = false
        Object.assign(vl.obj.userData, { kind: 'ville', born: -10 })
        root.add(vl.obj); all.push(vl.obj)
      }
      if (!vl.end || Math.abs(vl.end - now - left) > 1) { vl.end = now + left; vl.total = total }
    },
    // driven, not posed: he keeps to the clock where the road is clear (sT) and is held up behind what is in his way, and
    // catches up after (at up to VILLE_CATCH times his usual speed); reckless, he flashes and overtakes at once (passStep),
    // and from the end of his leg's time drives on until he is off the board, or home
    update(still, dt) {
      const o = vl.obj
      if (!o) return
      const f = vl.end ? 1 - (vl.end - performance.now() / 1000) / vl.total : -1
      if (f >= 0 && f < VILLE_OUT && vl.leg !== 'out') Object.assign(vl, { leg: 'out', s: 0, crashed: false })
      else if (f > 1 - VILLE_OUT && f < 1 && vl.leg !== 'back') Object.assign(vl, { leg: 'back', s: 0, crashed: false })
      const out = vl.leg === 'out', P = out ? vl.R.out : vl.R.back
      if (vl.leg && vl.s >= P.len - .01 && (out ? f >= VILLE_OUT || f < 0 : f >= 1 || f < 0)) vl.leg = null
      o.visible = !!vl.leg
      if (!o.visible || still) return
      const u = clamp(out ? f / VILLE_OUT : (f - 1 + VILLE_OUT) / VILLE_OUT, 0, 1)
      // easing away from home and into it, steady at the edge of the board, where he shrinks out of sight
      const ease = x => (x < .2 ? x * x / .4 : x - .1) / .9 // from rest to steady speed over the first fifth
      const sT = f < 0 || (out ? f >= VILLE_OUT : f >= 1) ? P.len : P.len * (out ? ease(u) : 1 - ease(1 - u))
      let follow = 1, by = null
      if (vl.ghost > 0) vl.ghost -= dt
      else { follow = clamp((clearAhead(o, 2.4, vl, 18) - 1.5) / 7, 0, 1); by = block }
      follow = passStep(vl, o, P, vl.s, 1, 2.4, by, follow, dt, true, true)
      vl.slow = follow < .05 ? (vl.slow || 0) + dt : 0
      if (vl.slow > PATIENT) { vl.ghost = 3; vl.slow = 0 }
      vl.s = Math.min(sT, vl.s + VILLE_CATCH * P.len / (VILLE_OUT * vl.total) * dt * follow)
      poseOnPath(o, P, vl.s, P.laneAt(vl.s) * passLane(vl, dt), 3, 1)
      o.scale.setScalar(clamp((out ? P.len - vl.s : vl.s) / 8, 0, 1) * baseOf(o))
      headlights(o, nightK, flashOf(vl))
    },
  }
  // something coming close at Ville while he is out passing: now and then (VILLE_CRASH, once a leg at most) it is a car,
  // and it ends in the ditch. Not Ville: his Pösö is indestructible, and so is he (hooks.onVilleCrash: the game's toll)
  const VILLE_CRASH = .12
  onClose = (v, who) => {
    if (v !== vl || vl.crashed || !isCar(who) || Math.random() > VILLE_CRASH) return
    vl.crashed = true
    Object.assign(who, { stuck: true, wreck: 9, v: 0, root: true })
    const x = (who.x + vl.obj.position.x) / 2, y = who.y + 1, z = (who.z + vl.obj.position.z) / 2
    if (!calm) {
      emit.burst(x, y, z, 18, { color: 0xffe0a0, size: 1.2, life: .6, rise: 4, speed: 12, bright: true, alpha: 1 })
      emit.burst(who.x, y, who.z, 14, { color: 0x6b6b6b, size: 2.2, grow: 4, life: 2.4, rise: 4, speed: 3, alpha: .7 })
    }
    hooks.onVilleCrash?.(vl.obj.position)
  }

  // ----- Kreppelby's night cruise (go): a long chain of old cars nose to tail round routes.cruise for `dur` seconds,
  // amber flashers going, taking over Jackarbyvägen; some sit low and hop on their springs. Drawn as instanced meshes;
  // each car is an invisible box (kind 'cruise') that picking and following use, posed on the path, and the instances
  // copy its matrix. The flashers are glow sprites too, so they read from far away. Built on the first cruise.
  const CRUISE_GAP = 10, CRUISE_V = 7
  const cr = { P: infra.routes.cruise, list: [], t0: 0, dur: 0, meshes: [], glow: null, amber: null, red: null }
  const cruiseBuild = () => {
    const N = Math.floor(cr.P.lap / CRUISE_GAP)
    const proxyGeo = new THREE.BoxGeometry(5.6, 1.8, 2.2).translate(0, .9, 0), proxyMat = new THREE.MeshBasicMaterial({ visible: false })
    for (let i = 0; i < N; i++) {
      const o = new THREE.Mesh(proxyGeo, proxyMat); o.rotation.order = 'YZX'; o.scale.setScalar(CAR_SIZE)
      o.userData.kind = 'cruise'; o.visible = false
      root.add(o); all.push(o); cr.list.push(o)
    }
    cr.amber = [0, 1].map(() => new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xff8a00, emissiveIntensity: 0, roughness: .4 }))
    // the outer tail lights flash red (an old American car's rear indicators), so each beat has its own red
    cr.red = [0, 1].map(() => { const m = MAT.red.clone(); m.emissive.set(0xff0800); return m })
    const inst = (geo, mat, n, shadow) => {
      const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.castShadow = shadow; m.visible = false
      root.add(m); cr.meshes.push(m); return m
    }
    // (a roof in its own paint only if the model has one: cruiserRoof)
    const body = inst(cruiserBody, MAT.vcShiny, N, true), roof = cruiserRoof && inst(cruiserRoof, MAT.vcShiny, N, true)
    const c = new THREE.Color()
    for (let i = 0; i < N; i++) {
      const [b, r] = CRUISER_PAINT[(i * 7) % CRUISER_PAINT.length]
      body.setColorAt(i, c.set(b)); roof?.setColorAt(i, c.set(r))
    }
    // the flashers, amber in front and the outer tail lights behind: every other car on the other beat (the inner tail
    // lights stay lit)
    const half = k => k ? Math.floor(N / 2) : Math.ceil(N / 2)
    cr.parts = [body, roof, inst(cruiserRest, MAT.vcShiny, N, true), inst(cruiserLamps.front, MAT.lamp, N), inst(cruiserTail.steady, MAT.red, N),
      inst(cruiserAmber, cr.amber[0], half(0)), inst(cruiserAmber, cr.amber[1], half(1)),
      inst(cruiserTail.flash, cr.red[0], half(0)), inst(cruiserTail.flash, cr.red[1], half(1))]
    cr.beam = inst(beamPair(CRUISER_BEAM.front, CRUISER_BEAM.z), beamMat(TONE.old.beam), N); cr.beam.raycast = noPick; cr.parts.push(cr.beam)
    // the glow: a sprite at each side's flashers, amber in front (AMBER_AT) and red behind (TAIL_AT), additive, in two
    // sets a colour that blink in turn
    cr.glow = [[AMBER_AT, amberGlow()], [TAIL_AT, redGlow()]].flatMap(([at, tex]) => [0, 1].map(k => {
      const n = half(k) * at.length
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: tex, size: 5.5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }))
      pts.frustumCulled = false; pts.visible = false; pts.userData.noSnow = true; root.add(pts); cr.meshes.push(pts)
      return { at, k, pts, pos: geo.attributes.position }
    }))
  }
  const _v = new THREE.Vector3()
  const cruise = {
    list: cr.list,
    go(dur) {
      if (!cr.P) return
      if (!cr.list.length) cruiseBuild()
      cr.t0 = performance.now() / 1000; cr.dur = dur
      for (const o of [...cr.list, ...cr.meshes]) { o.visible = true; o.userData.gapHid = false }
    },
    get on() { return cr.dur > 0 },
    update(t, still) {
      if (!cr.dur) return
      const tt = performance.now() / 1000 - cr.t0
      if (tt >= cr.dur) { cr.dur = 0; for (const o of [...cr.list, ...cr.meshes]) { o.visible = false; o.userData.gapHid = false } return }
      const N = cr.list.length, [body, roof, rest, lf, lr, a0, a1, r0, r1, beam] = cr.parts
      const gaps = L.net.gaps?.length > 0
      cr.list.forEach((o, i) => {
        // the second lap of the doubled ring: room for the wheelbase on both sides (see routes.cruise)
        const s = 6 + ((i / N) * cr.P.lap + (still ? 0 : CRUISE_V * tt)) % cr.P.lap
        poseOnPath(o, cr.P, s, 0, 3.3, 1)
        if (i % 4 === 1 && !still) { const h = Math.max(0, Math.sin(t * 5 + i)); o.position.y += h * .45; o.rotation.z += h * .06 }
        const onGap = gaps && L.net.gapAt(o.position.x, o.position.z)
        o.scale.setScalar(onGap ? 0 : CAR_SIZE)
        o.updateMatrix()
        for (const m of [body, roof, rest, lf, lr, beam]) m?.setMatrixAt(i, o.matrix)
        const k = i % 2, j = i >> 1
        ;(k ? a1 : a0).setMatrixAt(j, o.matrix); (k ? r1 : r0).setMatrixAt(j, o.matrix)
        for (const g of cr.glow) if (g.k === k) g.at.forEach(([x, y, z], q) => {
          if (onGap) g.pos.setXYZ(j * g.at.length + q, 0, -999, 0)
          else { _v.set(x, y, z).applyMatrix4(o.matrix); g.pos.setXYZ(j * g.at.length + q, _v.x, _v.y, _v.z) }
        })
      })
      for (const m of cr.parts) if (m) m.instanceMatrix.needsUpdate = true
      beamNight(beam, nightK)
      for (const g of cr.glow) g.pos.needsUpdate = true
      // hazard flashers, about 1.5 a second, the two sets in turn; off, a tail light is just lit as at night (MAT.red)
      const on = still ? 1 : (Math.sin(tt * 9.4) > 0 ? 1 : 0), beat = [on, still ? 1 : 1 - on]
      beat.forEach((v, k) => { cr.amber[k].emissiveIntensity = v * 4; cr.red[k].emissiveIntensity = v ? 3.2 : MAT.red.emissiveIntensity })
      for (const g of cr.glow) g.pts.material.opacity = beat[g.k] * (g.at === TAIL_AT ? .8 : .95)
    },
  }

  // a road vehicle over a gap the player bulldozed out of a map street (L.net.gaps: its route still runs the street as it
  // was whole) is not drawn there, and is again once it is past it (or the gap is built over); trains and planes are not
  // on the roads
  function hideOnGaps() {
    const gaps = L.net.gaps?.length > 0
    for (const o of all) {
      const k = o.userData.kind
      if (k === 'tag' || k === 'flyg') continue
      const on = gaps && L.net.gapAt(o.position.x, o.position.z)
      if (on && o.visible) { o.visible = false; o.userData.gapHid = true }
      else if (!on && o.userData.gapHid) { o.visible = true; o.userData.gapHid = false }
    }
  }

  // the road network changed (the road tool): the traffic graph again, and each car whose tour runs on a street that
  // changed (gone: its ids) picks a new one from where it is, or fades out if its road is gone
  function retraffic(gone = []) {
    TR = traffic(L.net, closed, L.map.parks, taken, L.map.works ?? [])
    const G = new Set(gone)
    for (const c of cars) {
      if (!c.P || c.ragg || c.wait > 0 || !c.P.rid?.some(id => G.has(id) || !L.net.graph.roads[id])) continue
      const id = c.P.rid[c.P.index(c.s)], R = L.net.graph.roads[id], q = R && L.net.project(id, c.x, c.z)
      let N = null
      if (q && q.d < 3) {
        const t = [R.line[q.i + 1][0] - R.line[q.i][0], R.line[q.i + 1][1] - R.line[q.i][1]]
        N = TR.from(id, R.s[q.i] + q.u * Math.hypot(...t), t[0] * c.hx + t[1] * c.hz > 0 ? 1 : -1, r)
      }
      release(c)
      if (N) { c.P = N; c.s = 0; c.ni = 0 } else if (TR.fromEdge(c.kind, r)) { c.fade = 0; c.wait = .5 + r() * 2 } else { c.P = null; c.fade = 0 }
    }
  }

  // the collision boxes, for the developer mode (showBoxes): a rectangle each, its outline a little above the road
  const BOX_MAX = 400, boxPos = new Float32Array(BOX_MAX * 24), boxCol = new Float32Array(BOX_MAX * 24)
  const boxGeo = new THREE.BufferGeometry()
  boxGeo.setAttribute('position', new THREE.BufferAttribute(boxPos, 3)); boxGeo.setAttribute('color', new THREE.BufferAttribute(boxCol, 3))
  const boxLines = new THREE.LineSegments(boxGeo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }))
  boxLines.visible = false; boxLines.frustumCulled = false; boxLines.renderOrder = 10; boxLines.raycast = noPick
  root.add(boxLines)
  const _bc = new THREE.Color()
  function drawBoxes() {
    let n = 0
    const put = (x, y, z, hx, hz, half, hw, col) => {
      if (n >= BOX_MAX) return
      _bc.setHex(col)
      const ux = hx * half, uz = hz * half, wx = -hz * hw, wz = hx * hw
      const c = [[x + ux + wx, z + uz + wz], [x + ux - wx, z + uz - wz], [x - ux - wx, z - uz - wz], [x - ux + wx, z - uz + wz]]
      for (let e = 0; e < 4; e++) {
        const a = c[e], b = c[(e + 1) % 4], i = (n * 8 + e * 2) * 3
        boxPos.set([a[0], y + .25, a[1], b[0], y + .25, b[1]], i)
        boxCol.set([_bc.r, _bc.g, _bc.b, _bc.r, _bc.g, _bc.b], i)
      }
      n++
    }
    for (const m of movers) put(m.x, m.y, m.z, m.hx, m.hz, m.half, m.hw, m.ref?.ghost > 0 ? 0xff3030 : m.ref?.boss > 0 || (m.ref?.jNext && !m.ref.jNext.go && m.ref.jNext.d < 22) ? 0xff40ff : 0xffa020)
    for (const c of cars) if (c.P && c.wait <= 0 && shown(c)) put(c.x, c.y, c.z, c.hx, c.hz, CAR_L / 2, CAR_HW, c.ghost > 0 ? 0xff3030 : 0x30e0ff)
    boxGeo.setDrawRange(0, n * 8)
    boxGeo.attributes.position.needsUpdate = true; boxGeo.attributes.color.needsUpdate = true
  }
  // ---------- debug mode (src/debug.js; world index.js, debugview.js) ----------
  // what one vehicle is doing: one of the player's fleets (by its model) or a background car (by its stand-in in
  // index.js, userData.car). { kind, name, state, why, wt (s held), goal, roads (the roads ahead, in order), way: { P, s,
  // dir } (where it is on its path, for drawing the rest of it), ghost, boss }; null if it is not on the road
  const FLEETS = () => [trucks, buses, dumpers, sopbil].filter(F => F?.list)
  const roadsAhead = (P, s, dir, ids) => {
    const out = []
    if (!ids) return out
    for (let i = P.index(s); i >= 0 && i < P.n && out.length < 8; i += dir) {
      const id = ids[i]
      if (id && id !== out.at(-1) && /^(r\d|e18|ramp|ring)/.test(id)) out.push(id)
    }
    return out
  }
  function carGoal(c) {
    const P = c.P
    if (P.park) return `${c.ragg ? 'Raggarträff: ' : 'Parkerar: '}${P.park.lot?.name ?? 'en parkering'}`
    if (P.edgeOut) return `Av kartan via ${P.rid?.[P.n - 1] ?? 'kanten'}`
    return P.next ? `Vidare på ${P.next.id}` : 'Vänder'
  }
  // ids for the log and the readout: TANK-n, BUS-n, DUMP-n, SOP-n (the place in its fleet), BIL-n / RAGG-n (the place
  // in the car pool); anything else by its kind
  const PREFIX = { lastbil: 'TANK', buss: 'BUS', dumper: 'DUMP', sopbil: 'SOP' }
  function idOf(x) {
    if (!x) return null
    const ci = cars.indexOf(x)
    if (ci >= 0) return `${x.ragg ? 'RAGG' : 'BIL'}-${ci + 1}`
    for (const F of FLEETS()) { const i = F.list.indexOf(x); if (i >= 0) return `${PREFIX[F.kind] ?? F.kind}-${i + 1}` }
    return x.obj?.userData.kind ?? x.userData?.kind ?? null
  }
  function carInfo(c) {
    if (!c.P || c.wait > 0 || c.stuck || !shown(c)) return null
    const N = c.P.nodes?.[c.ni]
    return {
      id: idOf(c), kind: 'bil', name: c.ragg ? 'Raggarbil' : c.kind === 'e18' ? 'Bil på E18' : 'Bil', speed: c.v,
      state: c.P.park && c.s > c.P.park.s - 1 && c.v < .4 ? 'parked' : c.v < .5 ? 'held' : 'moving',
      why: c.v < .5 ? c.why : null, wt: c.wt || 0, goal: carGoal(c), roads: roadsAhead(c.P, c.s, 1, c.P.rid),
      route: c.P.tourId ? `TOUR-${c.P.tourId}` : null, next: N && N.sIn - c.s < 60 ? N.node : null, by: c.v < .5 ? idOf(c.heldBy) : null,
      x: c.x, y: c.y, z: c.z, way: { P: c.P, s: c.s, dir: 1 }, ghost: c.ghost > 0, boss: false,
    }
  }
  function fleetInfo(F, v) {
    const obj = v.obj, shuttle = !!v.cur, P = shuttle ? v.cur.P : v.P, s = shuttle ? v.cur.s : v.s, dir = shuttle ? v.cur.dir : v.dir
    if (!P) return null
    const state = v.stuck ? 'stuck' : shuttle
      ? v.cur.turn != null ? 'turn' : v.cur.unload ? 'unload' : !v.cur.moving ? (v.cur.stop != null ? 'stop' : 'dwell') : 'moving'
      : v.parked ? 'parked' : v.turn ? 'turn' : v.tip ? 'tip' : v.site ? 'site' : v.wait > 0 ? 'load' : 'moving'
    return {
      id: idOf(v), kind: F.kind, name: { lastbil: 'Tankbil', buss: 'Buss', dumper: obj.userData.jokerit ? 'Jokerits dumper' : 'Dumper', sopbil: 'Sopbil' }[F.kind] ?? F.kind,
      state, why: state === 'moving' ? v.why ?? null : null, wt: v.wt || 0,
      goal: (dir > 0 ? P.goal : P.goalBack ?? P.goal) ?? null, roads: roadsAhead(P, s, dir, P.ids),
      // (a path driven back along itself: the same route, ':tillbaka')
      route: P.routeId ? P.routeId + (dir < 0 ? ':tillbaka' : '') : null,
      next: v.jNext?.N ?? null, by: v.why ? idOf(v.heldBy) : null,
      x: obj.position.x, y: obj.position.y, z: obj.position.z, way: { P, s, dir }, ghost: v.ghost > 0, boss: v.boss > 0,
    }
  }
  function debugInfo(obj) {
    const c = obj?.userData.car
    if (c) return carInfo(c)
    for (const F of FLEETS()) {
      const v = F.list.find(v => v.obj === obj)
      if (v) return fleetInfo(F, v)
    }
    return obj?.userData.kind ? { id: obj.userData.kind, kind: obj.userData.kind, name: obj.userData.kind, state: 'moving', why: null, wt: 0, goal: null, roads: [], way: null } : null
  }
  // every vehicle held up right now, and why: [x, y, z, reason code, id, by (the id of what holds it up)] (the marks
  // over them in debug mode, after debug.js settleRows)
  function debugHeld() {
    const out = []
    for (const F of FLEETS()) for (const v of F.list) if (v.why && !v.stuck && v.obj.visible) out.push([v.obj.position.x, v.obj.position.y, v.obj.position.z, v.why, idOf(v), idOf(v.heldBy)])
    for (const c of cars) if (c.P && c.wait <= 0 && !c.stuck && shown(c) && c.v < .5 && c.why) out.push([c.x, c.y, c.z, c.why, idOf(c), idOf(c.heldBy)])
    return out
  }
  // every vehicle on the road (all: also those not held), as debugInfo says, without its way: for the log
  function debugList(all = false) {
    const out = []
    for (const F of FLEETS()) for (const v of F.list) if (!v.stuck && v.obj.visible && (all || v.why)) { const i = fleetInfo(F, v); if (i) out.push(i) }
    for (const c of cars) if (all || (c.v < .5 && c.why)) { const i = carInfo(c); if (i && (all || i.why)) out.push(i) }
    return out
  }
  // the log's events since last asked: [type, id, info]
  function debugEvents() {
    const out = dbgEvents.map(([type, x]) => {
      const i = cars.includes(x) ? carInfo(x) : (() => { for (const F of FLEETS()) if (F.list.includes(x)) return fleetInfo(F, x) })()
      return [type, idOf(x), i]
    })
    dbgEvents.length = 0
    return out
  }
  // the background cars on the road (for picking one in debug mode)
  const carsOn = () => cars.filter(c => c.P && c.wait <= 0 && !c.stuck && shown(c))
  return {
    retraffic,
    all, cars, trucks, buses, dumpers, sopbil, hax, cruise, ville, tractors: tractorFleet, trains: trainFleet, plane: planeFleet,
    debugInfo, debugHeld, debugList, debugEvents, carsOn, idOf,
    // (the traffic lights, for probing their clocks from a script: lights.js)
    debugLights: () => lights,
    lightsAt: node => !!lights.at(node),
    // a lit junction's lights now (debug mode): its through road, and the state of each phase ('g', 'y', 'r'), and how
    // long its all-red has been held for a busy box
    lightState(node) { const l = lights.at(node); return l ? { thru: l.thru, main: lights.state(l, 0), other: lights.state(l, 1), held: l.sig.held, want: l.group[0].want ?? null } : null },
    debugLog(on) { dbgOn = !!on; if (!on) dbgEvents.length = 0 },
    // debug mode's stress test: k times the fleets' caps and the road cars (1: as in normal play). The fleets take it at
    // their next set(n) (world.setStress draws the world again); the spare cars come on from the edges over a few seconds
    setStress(k) {
      stress = clamp(Math.round(k) || 1, 1, STRESS_MAX)
      for (const c of cars) if (c.spare && c.spare <= stress && !c.P && !(c.wait > 0)) c.wait = .5 + r() * 8
    },
    // developer mode (world index.js, shift-click): one of the player's trucks back to its depot, a bus to the bus station
    // and on to another line, to clear a jam. Returns what it did ('depot', 'station') or null
    sendHome(obj) {
      if (buses.sendHome?.(obj, true)) return 'station'
      for (const F of [trucks, dumpers, sopbil]) if (F.sendHome?.(obj)) return 'depot'
      return null
    },
    // blocked(x, z): where vehicles get stuck (the paperclip front), or null
    // night: 0 by day, 1 at night; it thins out the background traffic
    update(t, dt, still, blockedAt = null, night = 0) {
      blocked = blockedAt; calm = still; worldT = t
      // (where the player's vehicles were last drawn: for the cars and each other to keep clear of)
      movers.length = 0
      // (half: its model's half length, at the size it is drawn at, o.base)
      // (each one's collision box, BOX: its half length and half width as drawn, unscaled; ref.hw: its half width in the
      // world, for its own look ahead)
      const mover = (o, [half, hw], ref) => {
        if (!(o?.visible && o.scale.x > .5 * baseOf(o))) return
        const k = baseOf(o)
        if (ref) ref.hw = hw * k
        movers.push({ x: o.position.x, y: o.position.y, z: o.position.z, hx: Math.cos(o.rotation.y), hz: -Math.sin(o.rotation.y), half: half * k, hw: hw * k, ref })
      }
      for (const v of trucks.list) mover(v.obj, BOX.lastbil, v)
      for (const v of buses.list) mover(v.obj, BOX.buss, v)
      { const tr = dumpers.trailer(); if (tr) mover(tr, BOX.trailer, tr) }
      for (const v of sopbil.list) mover(v.obj, BOX.sopbil, v)
      for (const v of dumpers.list) mover(v.obj, BOX.dumper, v)
      mover(hx.obj, BOX.hax, hx); mover(vl.obj, BOX.ville, vl)
      // (the queues at the lights: the cars on the roads and the trucks and buses, which count double)
      lightLoad.length = 0
      for (const c of cars) if (c.P && shown(c)) lightLoad.push(c)
      for (const m of movers) lightLoad.push({ x: m.x, z: m.z, hx: m.hx, hz: m.hz, w: 2 })
      lights.update(still ? 0 : dt, boxBusy, lightLoad)
      nightK = night
      trucks.update(t, still); buses.update(t, still); sopbil.update(t, still); dumpers.update(t, still, dt); hax.update(t, dt, still); cruise.update(t, still); ville.update(still, dt); updateWrecks(dt); tractorFleet.update(t, still, dt); trainFleet.update(t, still)
      updateCars(dt, lerp(1, .3, night), still); planeFleet.update(t, still)
      hideOnGaps()
      if (boxLines.visible) drawBoxes()
    },
    // developer mode (world index.js, the B key): the collision boxes drawn on the road, the player's vehicles orange
    // (one going anyway, boss, or giving way at a junction, magenta), the cars cyan, anything driving through others red
    showBoxes(on) { boxLines.visible = on ?? !boxLines.visible; return boxLines.visible },
    // the E18 blockade: { x, z } while it stands, null when the road is open
    setGate(g) {
      if (g && gate && g.x === gate.x && g.z === gate.z) return
      gate = g; gateS.clear(); gateGen++
    },
    // a new game: everything drives again
    unstick() {
      for (const v of [...trucks.list, ...buses.list, ...sopbil.list, ...dumpers.list, ...tractors, ...cars, ...trains]) v.stuck = false
    },
  }
}
