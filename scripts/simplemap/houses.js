// The simplified map's houses (issue #136): a few of the real buildings, each drawn as one of the game's own houses
// (src/assets/buildings/house.js) at the game's size, so far fewer fit. The bigger buildings are kept first, then the
// rest by chance, each only where it has room: off the roads, out of the water, apart from the others, within a short
// drive of a road. No IO.
import { rng } from '../../src/world/geo.js'
import { TYPES } from '../../src/world/roadgraph.js'
import { K } from '../../src/simple/frame.js'
import { pieceGrid, pieceDist } from './geom.js'

// buildings too small or too odd to stand for a house
const SKIP = new Set(['shed', 'garage', 'garages', 'carport', 'canopy', 'roof', 'storage_tank', 'greenhouse', 'construction', 'service', 'tower', 'silo', 'hut', 'bunker', 'transformer_tower', 'ruins', 'church', 'chapel', 'cathedral'])
const BIG = new Set(['industrial', 'commercial', 'retail', 'warehouse', 'school', 'kindergarten', 'fire_station', 'office', 'hospital', 'public', 'supermarket', 'sports_hall'])
const FARM = new Set(['farm_auxiliary', 'barn', 'stable', 'cowshed'])
export const MIN_AREA = 60 // m²
// how far a house may stand from a road's edge, and how close (units)
export const REACH = 22, CLEAR = 1.6
// room kept between two houses' footprints (units)
export const GAP = 4

// a building's footprint in metres → { x, z (units), area (m²), a (its long side's angle, as rotation.y) }
export function footprint(pts) {
  let A = 0, cx = 0, cz = 0, best = 0, ang = 0
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], c = p[0] * q[1] - q[0] * p[1]
    A += c; cx += (p[0] + q[0]) * c; cz += (p[1] + q[1]) * c
    const l = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (l > best) { best = l; ang = -Math.atan2(q[1] - p[1], q[0] - p[0]) }
  }
  if (Math.abs(A) < 1e-9) return null
  return { x: cx / (3 * A) / K, z: cz / (3 * A) / K, area: Math.abs(A) / 2, a: ang }
}

// what the game draws for a real building: its kind and size (units) and colours, by what the building is and how big
export function houseFor(b, fp, r) {
  const levels = b.levels || 0, A = fp.area
  if (BIG.has(b.kind) || (A > 1400 && b.kind !== 'apartments')) {
    const w = Math.min(28, Math.max(12, Math.sqrt(A) / K * 2.6))
    return { kind: 'block', w, d: w * r.range(.55, .75), h: r.range(4.5, 6.5), wall: r.pick([0xd9d2c4, 0xcfd6da, 0xbfc7c9, 0xe0d8c8, 0xa9b4bb]) }
  }
  if (b.kind === 'apartments' || levels >= 3) return { kind: 'block', w: r.range(11, 15), d: r.range(7, 8.5), h: Math.min(13, Math.max(7, levels * 2.3 || r.range(7, 10))), wall: r.pick([0xe9e4da, 0xd9d2c4, 0xcfd6da, 0xe6d3b8, 0xbfc7c9]) }
  if (FARM.has(b.kind) && A > 120) return { kind: 'barn', w: r.range(9.5, 11.5), d: r.range(5.8, 6.6), h: r.range(3.8, 4.6), wall: 0xffffff, roof: r.pick([0x3f4446, 0x5d6468, 0x7c7f80]), rh: 3.8 }
  if (b.rural && r() < .55) return { kind: 'red', w: r.range(6.5, 7.8), d: r.range(4.6, 5.2), h: r.range(3, 3.5), wall: 0xffffff, roof: r.pick([0x2f2b2a, 0x3d2622, 0x4a4645]) }
  return { kind: 'house', w: r.range(5.8, 7), d: r.range(4.4, 5), h: r.range(3, 3.6), wall: r.pick([0xf1d36a, 0xd9573f, 0x7fa7c9, 0xe8b04f, 0xf4efe2, 0xe9a8a0, 0xefe6d2, 0xe8d9b0, 0xc7d3d8, 0xb8c9a8]), roof: r.pick([0x5b3a30, 0x3f4446, 0x6e3326, 0x8c3b2a, 0x6b6f73]) }
}

// The road network's pieces for distance tests: { near(x, z, r) → [{ d, half, dir }] } (d from the road's middle)
export function roadIndex(N) {
  const grid = pieceGrid(16), segs = Object.values(N.segs), rings = Object.values(N.nodes).filter(n => n.kind === 'ring')
  for (const s of segs) grid.add(s.id, s.pts)
  const byId = new Map(segs.map(s => [s.id, s]))
  return {
    // the nearest road's edge distance from (x, z) (negative on the road), its direction there and its nearest point
    nearest(x, z, r = REACH + 20) {
      let best = { e: Infinity, dir: null }
      for (const [id, i] of grid.near(x, z, r)) {
        const s = byId.get(id), a = s.pts[i], b = s.pts[i + 1], { d, u } = pieceDist([x, z], a, b), e = d - TYPES[s.type].w / 2
        if (e < best.e) best = { e, dir: [b[0] - a[0], b[1] - a[1]], at: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] }
      }
      for (const n of rings) { const e = Math.hypot(n.x - x, n.z - z) - 12; if (e < best.e) best = { e, dir: [-(n.z - z), n.x - x], at: [n.x, n.z] } }
      return best
    },
  }
}

// The houses kept: [{ kind, x, z, w, d, h, a, wall, roof?, rh? }]. buildings: the tiles' buildings (metres), roads:
// roadIndex(N), water(x, z), rural(x, z) (no town round it), inBoard(x, z), free(x, z, rad) (no landmark there), seed.
export function pickHouses(buildings, { roads, water, rural = () => false, inBoard = () => true, free = () => true, seed = 11 }) {
  const r = rng(seed), cand = []
  for (const b of buildings) {
    if (SKIP.has(b.kind)) continue
    const fp = footprint(b.pts)
    if (!fp || fp.area < MIN_AREA || !inBoard(fp.x, fp.z)) continue
    // (bigger first, but not strictly: chance mixes the sizes)
    cand.push({ b, fp, key: Math.log(fp.area) + r() * 2.2 })
  }
  cand.sort((p, q) => q.key - p.key)
  const out = [], cells = new Map(), C = 24, ck = (i, j) => i * 100003 + j
  const room = (x, z, rad) => {
    for (let i = Math.floor((x - rad - 20) / C); i <= Math.floor((x + rad + 20) / C); i++) for (let j = Math.floor((z - rad - 20) / C); j <= Math.floor((z + rad + 20) / C); j++)
      for (const o of cells.get(ck(i, j)) ?? []) if (Math.hypot(o.x - x, o.z - z) < o.rad + rad + GAP) return false
    return true
  }
  for (const { b, fp } of cand) {
    const near = roads.nearest(fp.x, fp.z)
    if (near.e > REACH) continue
    const h = houseFor({ ...b, rural: rural(fp.x, fp.z) }, fp, r), rad = Math.hypot(h.w, h.d) / 2
    if (!room(fp.x, fp.z, rad) || !free(fp.x, fp.z, rad)) continue
    // facing the road: its long side along it (when the road is near), else as the real one stands
    let a = fp.a
    if (near.dir && near.e < 12) a = -Math.atan2(near.dir[1], near.dir[0])
    const c = Math.cos(a), s = Math.sin(a)
    let ok = true
    for (let i = 0; i <= 3 && ok; i++) for (let j = 0; j <= 3 && ok; j++) {
      const u = (i / 3 - .5) * h.w, v = (j / 3 - .5) * h.d, px = fp.x + u * c + v * s, pz = fp.z - u * s + v * c
      if (!inBoard(px, pz) || water(px, pz) || roads.nearest(px, pz, 30).e < CLEAR) ok = false
    }
    if (!ok) continue
    const o = { ...h, x: +fp.x.toFixed(2), z: +fp.z.toFixed(2), a: +a.toFixed(3), rad }
    out.push(o)
    const k = ck(Math.floor(o.x / C), Math.floor(o.z / C))
    if (!cells.has(k)) cells.set(k, [])
    cells.get(k).push(o)
  }
  return out.map(({ rad, ...o }) => o)
}
