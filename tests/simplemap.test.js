// The simplified map at 1:6 (issue #136): its frame, the elevation model's sheets, the road builder, the ground under
// the roads, the houses, trees and landmarks it picks, and the network it wrote for the main board.
import { test, expect, describe } from 'bun:test'
import { readFileSync, existsSync } from 'node:fs'
import { K, RATIO, SIMPLE, project, unproject, hUnits, hMetres } from '../src/simple/frame.js'
import { toTM35, fromTM35 } from '../scripts/mapimport/tm35.js'
import { sheetOf, sheetsFor, sheetUrl } from '../scripts/simplemap/dem.js'
import { buildNetwork, edgesAt } from '../scripts/simplemap/roads.js'
import { makeGrid, packHeights, unpackHeights, roadBeds, groundY, groundAt, wetness, fieldAt, ROAD_UP, FILL } from '../src/simple/ground.js'
import { groundOf } from '../src/simple/land.js'
import { chunkLod } from '../src/simple/lod.js'
import { footprint, pickHouses, roadIndex } from '../scripts/simplemap/houses.js'
import { plantChunk, houseGrid, ALPHA_FOREST, ALPHA_OPEN, CROWN } from '../src/simple/forest.js'
import { refineryTanks } from '../scripts/simplemap/places.js'
import { distanceIn } from '../scripts/simplemap/land.js'
import { TYPES, streets } from '../src/world/roadgraph.js'

// (roadgraph.js planRoad: the sharpest angle two roads may meet at)
const MIN_ANGLE = .45

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

describe('frame', () => {
  test('the models stand about six times bigger than at true scale', () => {
    expect(RATIO).toBeGreaterThan(5.5)
    expect(RATIO).toBeLessThan(6.5)
  })
  test('project and unproject are each other\'s inverse', () => {
    const S = SIMPLE.main, [x, z] = project(S, 60.38, 25.6), [la, lo] = unproject(S, x, z)
    expect(la).toBeCloseTo(60.38, 6)
    expect(lo).toBeCloseTo(25.6, 6)
    // a kilometre east is 1000 / K units
    const [x2] = project(S, 60.38, 25.6 + 1000 / (111320 * Math.cos(60.38 * Math.PI / 180)))
    expect(x2 - x).toBeCloseTo(1000 / K, 0)
  })
  test('heights go to units and back', () => {
    expect(hMetres(hUnits(37))).toBeCloseTo(37, 9)
  })
})

describe('elevation model', () => {
  test('TM35FIN round trip', () => {
    const [E, N] = toTM35(60.4, 25.6), [la, lo] = fromTM35(E, N)
    expect(la).toBeCloseTo(60.4, 7)
    expect(lo).toBeCloseTo(25.6, 7)
    // 27° E is the zone's middle: E = 500 000
    expect(toTM35(60, 27)[0]).toBeCloseTo(500000, 3)
  })
  test('the map sheets are named as the National Land Survey names them', () => {
    // (L4111's south-west corner is at E 308 000, N 6 666 000; a 10 m sheet is 24 by 12 km)
    expect(sheetOf(308001, 6666001).name).toBe('L4111')
    expect(sheetOf(308001 + 24000, 6666001).name).toBe('L4111'.slice(0, 4) + '3')
    expect(sheetOf(308001, 6666001 + 12000).name).toBe('L4112')
    expect(sheetsFor(308001, 6666001, 308001 + 30000, 6666001 + 5000).map(s => s.name).sort()).toEqual(['L4111', 'L4113'])
    expect(sheetUrl('L4312')).toBe('https://kartat.kapsi.fi/files/korkeusmalli/hila_10m/etrs-tm35fin-n2000/L4/L43/L4312.tif')
  })
})

// ---------- the road builder on made-up ways ----------
let wid = 0
const way = (pts, tags, ids) => ({ id: ++wid, nodes: ids ?? pts.map((_, i) => wid * 1000 + i), pts, tags })
const line = (a, b, n = 20) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n])
const rect = { x0: -500, z0: -500, x1: 1500, z1: 1500 }

describe('road builder', () => {
  test('a divided road becomes one two-way road on the line between its carriageways', () => {
    // two one-way carriageways 5 units apart running opposite ways, meeting a two-way road at each end
    const A = 900001, B = 900002
    const east = line([0, 0], [400, 0]), west = line([400, 5], [0, 5])
    const ways = [
      way(east, { highway: 'primary', name: 'Storvägen', oneway: 'yes' }, [A, ...east.slice(1, -1).map((_, i) => 800000 + i), B]),
      way(west, { highway: 'primary', name: 'Storvägen', oneway: 'yes' }, [B, ...west.slice(1, -1).map((_, i) => 810000 + i), A]),
      way([[-300, 2], [0, 0]], { highway: 'primary', name: 'Storvägen' }, [700001, A]),
      way([[400, 0], [700, 3]], { highway: 'primary', name: 'Storvägen' }, [B, 700002]),
    ]
    const G = buildNetwork(ways, rect)
    const E = [...G.edges.values()]
    expect(E.every(e => !e.oneway)).toBe(true)
    // one road from end to end, along the middle
    const mids = E.flatMap(e => e.pts).filter(p => p[0] > 50 && p[0] < 350)
    expect(mids.length).toBeGreaterThan(0)
    for (const p of mids) expect(Math.abs(p[1] - 2.5)).toBeLessThan(1.2)
    const total = E.reduce((s, e) => s + e.pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - e.pts[i][0], p[1] - e.pts[i][1]), 0), 0)
    expect(total).toBeLessThan(1100)
  })
  test('a roundabout becomes one ring node with its roads joined to it', () => {
    const c = [500, 500], R = 6, ring = Array.from({ length: 13 }, (_, i) => [c[0] + R * Math.cos(i / 12 * 6.283), c[1] + R * Math.sin(i / 12 * 6.283)])
    const rid = ring.map((_, i) => i === 12 ? 600000 : 600000 + i)
    const arms = [0, 3, 6, 9].map(k => way([[c[0] + 200 * Math.cos(k / 12 * 6.283), c[1] + 200 * Math.sin(k / 12 * 6.283)], ring[k]], { highway: 'secondary', name: 'Arm' + k }, [610000 + k, rid[k]]))
    const G = buildNetwork([way(ring, { highway: 'secondary', junction: 'roundabout' }, rid), ...arms], rect)
    const rings = [...G.nodes.values()].filter(n => n.kind === 'ring')
    expect(rings.length).toBe(1)
    expect(Math.hypot(rings[0].x - c[0], rings[0].z - c[1])).toBeLessThan(1)
    expect(edgesAt(G).get(rings[0].id).length).toBe(4)
  })
  test('small roads are left out, short spurs pruned', () => {
    const G = buildNetwork([
      way(line([0, 0], [600, 0]), { highway: 'secondary', name: 'Huvudvägen' }),
      way(line([300, 0], [300, 20], 4), { highway: 'tertiary', name: 'Stumpen' }, [wid * 1000 + 1000 + 10, 1, 2, 3, 4]),
      way(line([100, 50], [400, 50]), { highway: 'service' }),
      way(line([100, 80], [140, 80]), { highway: 'residential', name: 'Kortgatan' }),
    ], rect)
    const names = new Set([...G.edges.values()].map(e => e.name))
    expect(names.has('Huvudvägen')).toBe(true)
    expect(names.has('Kortgatan')).toBe(false)
    expect([...G.edges.values()].some(e => e.cls === 'service')).toBe(false)
    expect(names.has('Stumpen')).toBe(false)
  })
  test('a road leaving the board ends at its edge', () => {
    const G = buildNetwork([way(line([0, 0], [2000, 0], 40), { highway: 'primary', name: 'Ut' })], rect)
    const edge = [...G.nodes.values()].filter(n => n.kind === 'edge')
    expect(edge.length).toBe(1)
    expect(edge[0].x).toBeCloseTo(rect.x1, 3)
  })
})

describe('ground under the roads', () => {
  test('heights pack into whole centi-units and back', () => {
    const w = 5, d = 4, f = Float32Array.from({ length: w * d }, (_, i) => Math.sin(i) * 9 - 2)
    const back = unpackHeights(packHeights(f, w, d), w, d)
    for (let i = 0; i < w * d; i++) expect(Math.abs(back[i] - f[i])).toBeLessThanOrEqual(.005 + 1e-6)
  })
  test('a grid is read bilinearly and held at its edges', () => {
    const g = makeGrid({ x0: 0, z0: 0, step: 2, w: 2, d: 2 }, Float32Array.from([0, 2, 4, 6]))
    expect(g.at(1, 1)).toBeCloseTo(3, 6)
    expect(g.at(-5, -5)).toBeCloseTo(0, 6)
    expect(g.at(9, 9)).toBeCloseTo(6, 2)
  })
  test('the ground lies just under a road\'s surface on it and eases back to its own height away from it', () => {
    const st = y => [{ w: 5, line: [Object.assign([0, 0], { y, w: 5 }), Object.assign([100, 0], { y, w: 5 })] }]
    const beds = roadBeds(st(3))
    const nat = () => 1
    expect(groundY(nat(), beds.near(50, 0))).toBeCloseTo(3 - ROAD_UP, 3)
    expect(groundY(nat(), beds.near(50, 30))).toBeCloseTo(1, 6)
    // (never raised more than FILL: higher, the road is on a bridge)
    const high = roadBeds(st(9))
    expect(groundY(nat(), high.near(50, 0))).toBeLessThanOrEqual(1 + FILL + 1e-6)
  })
  test('ground chunks get coarser with distance, sooner on low quality', () => {
    const cam = { x: 64, y: 50, z: 64 }
    const q = d => chunkLod(Math.floor((64 + d) / 128), 0, cam, false)
    expect(q(0)).toBe(.5)
    expect(q(3000)).toBe(8)
    for (let d = 0; d < 3000; d += 128) expect(q(d + 128)).toBeGreaterThanOrEqual(q(d))
    expect(chunkLod(4, 0, cam, true)).toBeGreaterThanOrEqual(chunkLod(4, 0, cam, false))
  })
  test('distances inside a mask', () => {
    const w = 7, on = new Uint8Array(w).fill(1)
    on[0] = 0
    const D = distanceIn(on, w, 1)
    expect([...D]).toEqual([0, 1, 2, 3, 4, 5, 6])
  })
})

// ---------- houses, trees, landmarks ----------
const N0 = {
  board: 't', nodes: { a: { id: 'a', x: 0, z: 0, kind: 'end' }, b: { id: 'b', x: 400, z: 0, kind: 'end' } },
  segs: { s1: { id: 's1', type: 'vag', a: 'a', b: 'b', pts: line([0, 0], [400, 0], 80).map(p => [...p, 0]) } },
}
// a square building `m` metres a side, its middle at (x, z) units
const bld = (x, z, m, kind = 'house') => ({ kind, levels: 0, pts: [[x * K - m / 2, z * K - m / 2], [x * K + m / 2, z * K - m / 2], [x * K + m / 2, z * K + m / 2], [x * K - m / 2, z * K + m / 2]] })

describe('houses', () => {
  test('a footprint\'s middle, area and long side', () => {
    const f = footprint([[0, 0], [40, 0], [40, 10], [0, 10]])
    expect(f.x).toBeCloseTo(20 / K, 6)
    expect(f.z).toBeCloseTo(5 / K, 6)
    expect(f.area).toBeCloseTo(400, 6)
    expect(Math.abs(Math.sin(f.a))).toBeCloseTo(0, 6)
  })
  test('far fewer houses than buildings, none on the road, in the water or on each other, all near a road', () => {
    const list = []
    for (let x = 10; x < 390; x += 3) for (const z of [8, 14, -9, 60]) list.push(bld(x, z, 11))
    list.push(bld(200, 0, 12)) // on the road
    list.push(bld(50, 11, 4)) // too small
    list.push(bld(120, 8, 12, 'shed'))
    const roads = roadIndex(N0), water = (x, z) => x > 300 && z > 0
    const H = pickHouses(list, { roads, water })
    expect(H.length).toBeGreaterThan(20)
    expect(H.length).toBeLessThan(list.length / 3)
    for (const h of H) {
      expect(roads.nearest(h.x, h.z).e).toBeGreaterThan(0)
      expect(roads.nearest(h.x, h.z).e).toBeLessThan(30)
      expect(water(h.x, h.z)).toBe(false)
      expect(Math.abs(h.z)).toBeGreaterThan(2.5)
    }
    for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) {
      const a = H[i], b = H[j]
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan((Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2)
    }
    // (beside the road, its long side along it)
    for (const h of H) if (Math.abs(h.z) < 12) expect(Math.abs(Math.sin(h.a))).toBeLessThan(.05)
    // the same every time
    expect(pickHouses(list, { roads, water })).toEqual(H)
  })
  test('the refinery\'s tanks are the real ones, none overlapping', () => {
    const list = [bld(10, 10, 40, 'storage_tank'), bld(12, 10, 30, 'storage_tank'), bld(60, 10, 30, 'storage_tank'), bld(90, 10, 8, 'storage_tank'), bld(200, 10, 30)]
    const T = refineryTanks(list)
    expect(T.length).toBe(2)
    for (const t of T) expect(t.r).toBeGreaterThanOrEqual(4.2)
    expect(Math.hypot(T[0].x - T[1].x, T[0].z - T[1].z)).toBeGreaterThan(T[0].r + T[1].r)
  })
})

describe('trees', () => {
  const env = (kind) => ({ kindAt: () => kind, roadD: (x, z) => Math.abs(z - 64), water: (x) => x > 100, houses: houseGrid([{ x: 40, z: 30, w: 8, d: 6 }]), rect: { x0: -999, z0: -999, x1: 999, z1: 999 } })
  test('dense in the forest, a tree now and then in the open, none on a road, in the water or on a house', () => {
    const forest = plantChunk(0, 0, env(ALPHA_FOREST)), open = plantChunk(0, 0, env(ALPHA_OPEN))
    expect(forest.length).toBeGreaterThan(500)
    expect(open.length).toBeLessThan(forest.length / 20)
    for (const t of forest) {
      // (its whole crown off the road)
      expect(Math.abs(t.z - 64)).toBeGreaterThan(CROWN[t.kind] * t.s)
      expect(t.x).toBeLessThanOrEqual(100)
      expect(Math.hypot(t.x - 40, t.z - 30)).toBeGreaterThan(5)
    }
  })
  test('each chunk the same every time', () => {
    expect(plantChunk(3, -2, env(ALPHA_FOREST))).toEqual(plantChunk(3, -2, env(ALPHA_FOREST)))
  })
})

// ---------- the network written for the main board ----------
const FILE = ROOT + '/public/map/simple-main/roads.json'
describe.skipIf(!existsSync(FILE))('the main board\'s network', () => {
  const N = JSON.parse(readFileSync(FILE, 'utf8')), segs = Object.values(N.segs), nodes = N.nodes
  test('every road is two-way, and every segment joins two nodes that exist', () => {
    for (const s of segs) {
      expect(nodes[s.a]).toBeDefined()
      expect(nodes[s.b]).toBeDefined()
      expect(TYPES[s.type]).toBeDefined()
      if (s.type !== 'ramp') expect(s.dir).toBeUndefined()
    }
  })
  test('segments start and end on their nodes', () => {
    for (const s of segs) {
      const a = nodes[s.a], b = nodes[s.b], p = s.pts[0], q = s.pts[s.pts.length - 1]
      // (a roundabout's roads stop at its edge)
      const tol = n => n.kind === 'ring' ? n.ring.ro + 2 : .05
      expect(Math.hypot(p[0] - a.x, p[1] - a.z)).toBeLessThanOrEqual(tol(a))
      expect(Math.hypot(q[0] - b.x, q[1] - b.z)).toBeLessThanOrEqual(tol(b))
    }
  })
  test('no two junctions on top of each other', () => {
    const J = Object.values(nodes)
    for (let i = 0; i < J.length; i++) for (let j = i + 1; j < J.length; j++) expect(Math.hypot(J[i].x - J[j].x, J[i].z - J[j].z)).toBeGreaterThan(2)
  })
  test('the roads meeting at a junction part at an angle the game can draw', () => {
    const arms = new Map()
    for (const s of segs) for (const [end, id] of [[0, s.a], [1, s.b]]) {
      if (s.type === 'ramp' || nodes[id].kind === 'ring') continue
      const P = end ? s.pts.slice().reverse() : s.pts
      let k = 1, d = 0
      while (k < P.length - 1 && d < 4) { d += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); k++ }
      if (!arms.has(id)) arms.set(id, [])
      arms.get(id).push(Math.atan2(P[k][1] - P[0][1], P[k][0] - P[0][0]))
    }
    let bad = 0
    for (const list of arms.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      let d = Math.abs(list[i] - list[j]) % (2 * Math.PI)
      if (d > Math.PI) d = 2 * Math.PI - d
      if (d < MIN_ANGLE * .8) bad++
    }
    expect(bad).toBe(0)
  })
  test('the game reads it into streets', () => {
    const list = streets(N)
    expect(list.length).toBeGreaterThan(50)
    // the motorway is there, all the way across
    const e18 = list.filter(s => s.kind === 'e18')
    expect(e18.length).toBeGreaterThan(0)
  })
})

// ---------- the terrain from the 2 m model, the lakes and rivers ----------
import { sheet2Of, sheets2For, sheet2Url, fillFromSheet } from '../scripts/simplemap/dem.js'
import { waterLevels, levelNear, waterSdf, sampler } from '../scripts/simplemap/water.js'
import { shapeHeights, LAND, BANK, IN_SHELF } from '../scripts/simplemap/land.js'
import { waterSheet, NONE } from '../src/simple/water.js'
import { heightsOf } from '../src/world/roadgraph.js'

describe('2 m elevation model', () => {
  test('its sheets are the 10 m sheet\'s name and a letter, column by column from the west, south first', () => {
    // (as the National Land Survey publishes them: L4312A at E 404 000, N 6 678 000; L4312C east of it; L4312H the
    // north-east corner)
    expect(sheet2Of(404001, 6678001).name).toBe('L4312A')
    expect(sheet2Of(404001, 6684001).name).toBe('L4312B')
    expect(sheet2Of(410001, 6678001).name).toBe('L4312C')
    expect(sheet2Of(427999, 6689999).name).toBe('L4312H')
    expect(sheets2For(404001, 6678001, 415999, 6683999).map(s => s.name).sort()).toEqual(['L4312A', 'L4312C'])
    expect(sheet2Url('L4312A')).toBe('https://kartat.kapsi.fi/files/korkeusmalli/hila_2m/etrs-tm35fin-n2000/L4/L43/L4312A.tif')
  })
  test('a grid point takes the weighted mean of the pixels round it, leaving nodata out, and keeps what it has', () => {
    // a 4 by 4 sheet of 2 m pixels; grid points 2 m apart in a board whose TM35 is the same numbers
    const g = Float32Array.from({ length: 16 }, (_, k) => k), sheet = { e0: 0, n1: 8, dx: 2, w: 4, d: 4, nodata: -9999, g }
    g[5] = -9999
    const grid = { x0: 0, z0: 0, step: 2, w: 3, d: 3, data: new Float32Array(9).fill(NaN) }
    grid.data[8] = 77
    fillFromSheet(grid, sheet, (x, z) => [x + 1, 7 - z], [0, 0, 2, 2])
    // (point (0, 0) is pixel (0, 0): its neighbours 0, 1, 4 (and 5 left out), weighted 4, 2, 2)
    expect(grid.data[0]).toBeCloseTo((0 * 4 + 1 * 2 + 4 * 2) / 8, 5)
    expect(grid.data[8]).toBe(77)
    expect(Number.isNaN(grid.data[4])).toBe(false)
  })
})

describe('lakes and rivers', () => {
  // a board 12 by 8 units: a river along z 3 to 4 (two pixels wide), its ground falling eastwards; sea at the east end
  const S = { x0: 0, z0: 0 }, w = 12, h = 8
  const water = new Uint8Array(w * h), sea = new Uint8Array(w * h)
  for (let i = 0; i < w; i++) for (const j of [3, 4]) { water[j * w + i] = 1; if (i >= 10) sea[j * w + i] = 1 }
  const mask = { w, h, water, sea }, ground = (x, z) => (12 - x) * .1 + (z < 3 || z > 5 ? 1 : 0)
  const levels = waterLevels(S, mask, ground)
  test('a river lies at its own level, falling along its valley, the sea at 0', () => {
    expect(Number.isNaN(levels[0])).toBe(true)
    expect(levels[3 * w + 2]).toBeGreaterThan(levels[3 * w + 8])
    expect(levels[3 * w + 2]).toBeCloseTo(ground(2.5, 3.5), 0)
    expect(Number.isNaN(levels[3 * w + 11])).toBe(true)
    const near = levelNear(mask, levels)
    expect(near[3 * w + 11]).toBe(0)
    expect(near[1 * w + 5]).toBeCloseTo(levels[3 * w + 5], 5)
    expect(Number.isNaN(near[7 * w + 5]) || near[7 * w + 5] === levels[4 * w + 5]).toBe(true)
  })
  test('the ground: a bed under the river below its level, banks above it', () => {
    const near = levelNear(mask, levels), sdf = sampler(S, waterSdf(mask), w, h), lv = sampler(S, near, w, h)
    expect(sdf(5.5, 4)).toBeGreaterThan(0)
    expect(sdf(5.5, .5)).toBeLessThan(0)
    const grid = { x0: 0, z0: 0, step: .5, w: 24, d: 16, data: new Float32Array(24 * 16).fill(2) }
    const H = shapeHeights(S, grid, mask, { sdf, near: lv }), at = (x, z) => H[Math.round(z / .5) * 24 + Math.round(x / .5)]
    expect(at(4, 4)).toBeLessThan(lv(4, 4) - IN_SHELF + 1e-6)
    expect(at(4, 1)).toBeGreaterThanOrEqual(Math.max(LAND, lv(4, 1) + BANK) - 1e-6)
    // (the sea's bed below 0)
    expect(at(11, 4)).toBeLessThan(0)
  })
  test('the water sheet covers each pixel with a level, its corners at the mean level round them', () => {
    const L = new Int16Array(6).fill(NONE)
    L[0] = 100; L[1] = 300
    const { pos, idx } = waterSheet(L, 3, 2, 10, 20)
    expect(idx.length).toBe(12)
    const ys = new Map()
    for (let k = 0; k < pos.length; k += 3) ys.set(pos[k] + ',' + pos[k + 2], pos[k + 1])
    expect(ys.get('10,20')).toBeCloseTo(1, 6)
    expect(ys.get('11,20')).toBeCloseTo(2, 6)
    expect(ys.get('12,21')).toBeCloseTo(3, 6)
  })
  test('a road over a river climbs over the river\'s own level', () => {
    const line = Array.from({ length: 41 }, (_, i) => [i, 0])
    const env = { ground: () => 5, water: x => x > 18 && x < 22, waterY: () => 4.8 }
    const y = heightsOf(line, env, 5, 5)
    expect(y[20]).toBeGreaterThan(4.8 + 3)
    // (one level for the whole board still works)
    expect(heightsOf(line, { ...env, waterY: 0 }, 5, 5)[20]).toBeGreaterThanOrEqual(5)
  })
  test('the ground is left alone under a bridge\'s deck, but follows a road on the ground', () => {
    const P = (x, y) => Object.assign([x, 0], { y, w: 5 })
    const deck = roadBeds([{ w: 5, line: [P(0, 9), P(100, 9)] }], 12, () => 1)
    expect(deck.near(50, 0)).toBeNull()
    expect(groundY(1, deck.near(50, 0))).toBe(1)
    const low = roadBeds([{ w: 5, line: [P(0, 2), P(100, 2)] }], 12, () => 1)
    expect(groundY(1, low.near(50, 0))).toBeCloseTo(2 - ROAD_UP, 5)
  })
})

describe('ground by the roads, under bridges and in the water', () => {
  const P = (x, z, y, w = 5) => Object.assign([x, z], { y, w })
  test('two roads side by side at different heights: the ground runs smooth, under both', () => {
    // (a slip road a metre and more under the road beside it, their edges overlapping, as by the E18; with one road at a
    // time the ground jumped by the difference between them, and the slope drawn across the jump covered the lower one)
    const beds = roadBeds([{ w: 11, line: [P(0, 0, 5, 11), P(200, 0, 5, 11)] }, { w: 5, line: [P(0, 7, 3.8), P(200, 7, 3.8)] }], 12)
    const nat = () => 4.5, h = z => groundAt(nat(), beds.all(100, z))
    let prev = h(-12)
    for (let z = -12; z <= 20; z += .05) {
      const y = h(z)
      expect(Math.abs(y - prev)).toBeLessThan(.2)
      prev = y
      if (Math.abs(z) <= 5.5) expect(y).toBeLessThanOrEqual(5 - ROAD_UP + 1e-9)
      if (Math.abs(z - 7) <= 2.5) expect(y).toBeLessThanOrEqual(3.8 - ROAD_UP + 1e-9)
    }
    // (far off, the natural ground)
    expect(h(30)).toBe(4.5)
  })
  test('one road alone: the same ground as before', () => {
    const one = roadBeds([{ w: 5, line: [P(0, 0, 2), P(100, 0, 2)] }], 12)
    for (const z of [0, 2, 3, 4, 6, 9]) for (const nat of [0, 1.5, 3.5]) expect(groundAt(nat, one.all(50, z))).toBeCloseTo(groundY(nat, one.near(50, z)), 9)
  })
  test('wetness runs smooth from land into the water', () => {
    const w = 10, h = 4, f = wetness(k => k % w >= 5, w, h), at = fieldAt(f, w, h, 0, 0, 1 / 255)
    expect(at(1, 2)).toBe(0)
    expect(at(9.5, 2)).toBe(1)
    let prev = 0
    for (let x = 0; x <= 10; x += .1) { const v = at(x, 2); expect(v).toBeGreaterThanOrEqual(prev - 1e-9); expect(v - prev).toBeLessThan(.1); prev = v }
  })
  test('a road on a bank beside a river leaves the river open; a bridge leaves the ground under it be; trees keep off both', () => {
    // a river along z 10 to 14 (natural bed at -1), land at 1; a road at 2 along z 6, a bridge at 7 across the river at x 50
    const water = (x, z) => z >= 10 && z < 14, natural = (x, z) => water(x, z) ? -1 : 1
    const pix = new Uint8Array(100 * 30).map((_, k) => water(k % 100, Math.floor(k / 100)) ? 1 : 0)
    const wet = fieldAt(wetness(k => pix[k], 100, 30), 100, 30, 0, 0, 1 / 255)
    const streets = [{ w: 5, line: [P(0, 6, 2), P(100, 6, 2)] }, { w: 5, line: [P(50, 0, 2), P(50, 8, 2.6), P(50, 9, 7), P(50, 15, 7), P(50, 16, 2.6), P(50, 24, 2)] }]
    const L = groundOf(streets, { natural, wet })
    // (the river's bed under the road's bank and under the bridge)
    for (const x of [20, 50, 80]) for (const z of [11, 12, 13]) expect(L.height(x, z)).toBeCloseTo(-1, 6)
    // (the road's own bed)
    expect(L.height(20, 6)).toBeCloseTo(2 - ROAD_UP, 6)
    // (how far from a road counts the bridge's deck)
    expect(L.roadD(50, 12)).toBe(0)
    const trees = plantChunk(0, 0, { kindAt: () => ALPHA_FOREST, roadD: L.roadD, water, houses: houseGrid([]), rect: { x0: -999, z0: -999, x1: 999, z1: 999 } })
    for (const t of trees) expect(L.roadD(t.x, t.z)).toBeGreaterThan(CROWN[t.kind] * t.s)
  })
})
