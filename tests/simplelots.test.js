// The board's car parks on the simplified map (issue #152, src/simple/lots.js): a place fitted to the streets round it,
// each lot's road laid from its way in out to a street, and the road cars, the commuters and the raggare finding their
// way into the lots on the main map's own network.
import { test, expect, describe, beforeAll, afterAll } from 'bun:test'
import { readFileSync } from 'node:fs'
import { SPURS, fitSite, fitRing, tuckRingArms, RING_IN, layAll, JUNCTION_CLEAR, parksOn, onLots, lotPoints } from '../src/simple/lots.js'
import { useGamePlaces } from '../src/simple/game.js'
import { SIMPLE } from '../src/simple/frame.js'
import { SITES, DC_SPOTS, TJ, OLD_AT, KUNGS_LOT, along } from '../src/world/land.js'
import { AIR, KREPPELBY } from '../src/data.js'
import { setBoard, rng, BOARD } from '../src/world/geo.js'
import { streets, streetNet, nearestOn, TYPES } from '../src/world/roadgraph.js'
import { traffic } from '../src/world/traffic.js'

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

describe('fitting a place to the streets', () => {
  // a street along z = 0, and a lot 40 by 20 round its site, its road out along +x from (22, 0)
  const street = []
  for (let x = -300; x <= 300; x += 2) street.push([x, 0, 2.5, 'road', 's1', Math.min(x + 300, 300 - x)])
  const lot = { rect: [-20, 20, -10, 10], end: [22, 0], out: [30, 0] }
  test('a site on the street moves off it, its road meeting the street square on', () => {
    const f = fitSite({ x0: 0, z0: 5, a0: 0, ...lot }, street)
    expect(f).not.toBe(null)
    // (the lot clear of the street by 3 units)
    for (const [u, v] of [[-20, -10], [20, -10], [-20, 10], [20, 10], [0, 0]]) expect(Math.abs(along([f.x, f.z], f.a, u, v)[1])).toBeGreaterThan(2.5 + 3 - .01)
    // (its road straight out, across the street: its way out along ±z)
    const E = along([f.x, f.z], f.a, ...lot.end), O = along([f.x, f.z], f.a, ...lot.out)
    expect(Math.abs(O[1] - E[1]) / Math.hypot(O[0] - E[0], O[1] - E[1])).toBeGreaterThan(.6)
    expect(Math.abs(E[1])).toBeGreaterThan(8 + 2.5 - .01)
    expect(Math.abs(E[1])).toBeLessThan(50 + 2.5)
    expect(Math.hypot(f.x, f.z - 5)).toBeLessThan(60)
  })
  test('one that fits stays as it is', () => {
    const f = fitSite({ x0: 0, z0: -40, a0: -Math.PI / 2, ...lot }, street)
    expect(f).toMatchObject({ x: 0, z: -40, a: -Math.PI / 2 })
  })
  test('none where nothing near fits', () => {
    expect(fitSite({ x0: 0, z0: 5, a0: 0, ...lot }, street, { ok: () => false })).toBe(null)
    expect(fitSite({ x0: 0, z0: 500, a0: 0, ...lot }, street, { search: 20 })).toBe(null)
  })
  test('nor with its road meeting the street at a junction', () => {
    // (a cross street at x = 0: the road may not meet the main street within 12 of it)
    const cross = [...street.map(p => [...p.slice(0, 5), Math.min(Math.abs(p[0]), 300 - Math.abs(p[0]))])]
    const f = fitSite({ x0: 0, z0: 30, a0: -Math.PI / 2, ...lot }, cross, { search: 0 })
    expect(f === null || Math.abs(along([f.x, f.z], f.a, ...lot.end)[0]) >= 12).toBe(true)
  })
  test('nor with its road running past a roundabout to the street beyond', () => {
    // (a roundabout at (0, 0): arms east and south ending 9 out, its ring not among the points, so its middle looks
    // clear; a street north-south at x = 40. A site west of the ring, facing east, would run its road 6 from the ring's
    // middle to that street, as Snigel's ran through K194's)
    const arm = (dx, dz, id) => { const out = []; for (let t = 9; t <= 200; t += 2) out.push([dx * t, dz * t, 2.5, 'road', id, t - 9]); return out }
    const net = [...arm(1, 0, 'e'), ...arm(0, -1, 's')]
    for (let z = -200; z <= 200; z += 2) net.push([40, z, 2.5, 'road', 'x', Math.min(z + 200, 200 - z)])
    const crosses = f => {
      const E = along([f.x, f.z], f.a, ...lot.end), O = along([f.x, f.z], f.a, ...lot.out), l = Math.hypot(O[0] - E[0], O[1] - E[1])
      for (let t = 0; t <= 90; t++) if (Math.hypot(E[0] + (O[0] - E[0]) / l * t, E[1] + (O[1] - E[1]) / l * t) < JUNCTION_CLEAR - .01) return true
      return false
    }
    const site = { x0: -62, z0: 6, a0: 0, ...lot }
    // (without the gap it stays as it stands, its road past the ring)
    expect(fitSite(site, net, { gap: 0, search: 0, reach: [8, 90] })).toMatchObject({ x: -62, z: 6, a: 0 })
    expect(crosses({ x: -62, z: 6, a: 0 })).toBe(true)
    const f = fitSite(site, net, { reach: [8, 90] })
    expect(f).not.toBe(null)
    expect(crosses(f)).toBe(false)
  })
})

describe('a place on a roundabout', () => {
  // (a roundabout at (0, 0), ring 9 out, arms west, north and south: east is open)
  const rb = { id: 'n1', at: [0, 0], ro: 9, arms: [Math.PI, -Math.PI / 2, Math.PI / 2] }
  const arm = (dx, dz, id) => { const out = []; for (let t = 9; t <= 200; t += 2) out.push([dx * t, dz * t, 2.5, 'road', id, t - 9]); return out }
  const roads = [...arm(-1, 0, 'w'), ...arm(0, -1, 'n'), ...arm(0, 1, 's')]
  const lot = { rect: [-20, 20, -10, 10], end: [22, 0], out: [30, 0] }
  test('its road leaves the ring out of the open side, its lot clear of the other arms', () => {
    const f = fitRing(lot, rb, roads)
    expect(f).not.toBe(null)
    expect(Math.abs(f.dir)).toBeLessThan(.01)
    // (its way in at the road's end, the way out pointing back at the ring)
    const E = along([f.x, f.z], f.a, ...lot.end), O = along([f.x, f.z], f.a, ...lot.out)
    expect(Math.hypot(E[0] - f.len, E[1])).toBeLessThan(1e-6)
    expect(O[0]).toBeLessThan(E[0])
    for (const [u, v] of [[-20, -10], [20, -10], [-20, 10], [20, 10]]) {
      const p = along([f.x, f.z], f.a, u, v)
      for (const q of roads) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(2.5 + 3 - .01)
    }
  })
  test('none when every side is taken', () => {
    // (six arms, 60 degrees apart: no way out 45 from each)
    expect(fitRing(lot, { ...rb, arms: [0, 1, 2, 3, 4, 5].map(k => k * Math.PI / 3) }, roads)).toBe(null)
  })
  test("the roads into a ring run on under it", () => {
    const N = { nodes: { r: { id: 'r', x: 0, z: 0, kind: 'ring', ring: { ro: 9, ri: 4 } }, e: { id: 'e', x: 40, z: 0, kind: 'end' } },
      segs: { s: { id: 's', a: 'e', b: 'r', pts: [[40, 0, 1], [20, 0, 1], [9.2, 0, 1]] }, t: { id: 't', a: 'r', b: 'e', pts: [[0, 9.2, 2], [0, 40, 2]] } } }
    tuckRingArms(N)
    expect(N.segs.s.pts.at(-1)).toEqual([9 - RING_IN, 0, 1])
    expect(N.segs.t.pts[0]).toEqual([0, 9 - RING_IN, 2])
    // (once only)
    tuckRingArms(N)
    expect(N.segs.s.pts.length).toBe(4)
  })
})

describe('the lots on the main map', () => {
  const meta = JSON.parse(readFileSync(ROOT + 'public/map/simple-main/meta.json', 'utf8'))
  const N = JSON.parse(readFileSync(ROOT + 'public/map/simple-main/' + meta.roads, 'utf8'))
  const places = JSON.parse(readFileSync(ROOT + 'public/map/simple-main/places.json', 'utf8'))
  const S = SIMPLE.main
  // (the board's tables as they were, put back after: the other tests read them)
  const keep = { sites: structuredClone(SITES), dc: structuredClone(DC_SPOTS), tj: [...TJ], air: [AIR.x, AIR.y], krep: [...KREPPELBY], f: OLD_AT.f, board: { ...BOARD } }
  let laid = [], list, net, parks, meets
  beforeAll(() => {
    setBoard(S)
    useGamePlaces(S, places.game)
    SITES.kungsA = places.sites.kungsporten[2]
    // (as index.js does: each place fitted with the roads before it laid, then its own road)
    laid = layAll(N, { rect: S })
    list = streets(N); net = streetNet(N, list); ({ parks, meets } = parksOn(list, laid))
  })
  afterAll(() => {
    Object.assign(SITES, keep.sites); keep.dc.forEach((d, i) => { DC_SPOTS[i] = d }); TJ[0] = keep.tj[0]; TJ[1] = keep.tj[1]
    AIR.x = keep.air[0]; AIR.y = keep.air[1]; KREPPELBY[0] = keep.krep[0]; KREPPELBY[1] = keep.krep[1]; OLD_AT.f = keep.f
    setBoard(keep.board)
  })

  test('each lot has its road, from a street to a dead end at its way in', () => {
    expect(laid.map(l => l.name)).toEqual(SPURS.map(s => s.name))
    for (const l of laid) {
      const id = list.find(q => [q.line[0], q.line[q.line.length - 1]].some(p => Math.hypot(p[0] - l.end[0], p[1] - l.end[1]) < 1))?.id
      expect(id).toBe(l.name)
      const r = net.graph.roads[id]
      expect(r).toBeDefined()
      expect(r.ends).toContain('dead')
      expect(r.ends).toContain('node')
      const dead = r.ends[0] === 'dead' ? r.line[0] : r.line[r.line.length - 1]
      expect(Math.hypot(dead[0] - l.end[0], dead[1] - l.end[1])).toBeLessThan(1)
    }
  })
  test('the road cars park in all three, the raggare meet in two', () => {
    expect(parks.map(p => p.name)).toEqual(['Kungsportens parkering', 'Snigels pumpar', 'Hax garage'])
    expect(meets.map(m => m[0])).toEqual(['kungsporten', 'snigel'])
    // (the board's own lots stay on the board's roads)
    expect(KUNGS_LOT.road).toBe('r14')
  })
  test('a car finds its way into each lot and parks', () => {
    const TR = traffic(net, new Set(), parks)
    const r = rng(4)
    for (const lot of parks) {
      const P = TR.toLot(lot, lot.free[0], 20, r)
      expect(P).not.toBe(null)
      expect(P.park).toMatchObject({ lot, bay: lot.free[0] })
    }
    for (const [, M] of meets) {
      const P = TR.toLot(M, M.bays[0], 60, r)
      expect(P?.park?.lot).toBe(M)
    }
    // (the commuters: into Kungsporten's staff bays)
    const P = TR.toLot(parks[0], parks[0].staff[0], 300, r)
    expect(P?.park?.bay).toBe(parks[0].staff[0])
  })
  test('the fitted lots lie on no other street, and the houses and trees keep off them', () => {
    const ours = new Set(laid.flatMap(l => Object.values(N.segs).filter(s => s.street === l.name).map(s => s.id)))
    for (const sp of SPURS.filter(s => s.site)) {
      const [x0, x1, z0, z1] = sp.rect
      for (const u of [x0, (x0 + x1) / 2, x1]) for (const v of [z0, (z0 + z1) / 2, z1]) {
        const p = sp.at(u, v)
        for (const s of Object.values(N.segs)) {
          if (ours.has(s.id)) continue
          expect(nearestOn(s.pts, p).d).toBeGreaterThan((TYPES[s.type]?.w ?? 5) / 2 + 2.9)
        }
        expect(onLots(p[0], p[1], .1)).toBe(true)
      }
    }
    expect(onLots(SITES.snigel[0] + 400, SITES.snigel[1])).toBe(false)
    expect(lotPoints().length).toBeGreaterThan(20)
  })
  test('Snigel is an arm of the K194 roundabout, out of its open side, and cars get in and out round it', () => {
    const K = net.graph.nodes.find(n => n.ring && Math.hypot(n.p[0] - 1373, n.p[1] - 346) < 3)
    expect(K.m.map(m => m.id)).toContain('Snigels infart')
    expect(K.m.length).toBe(4)
    // (its road leaves the ring between the others, at least 45 degrees from each, and runs under the ring as theirs do)
    const r = net.graph.roads['Snigels infart'], P = r.ends[0] === 'node' ? r.line : r.line.slice().reverse()
    expect(Math.hypot(P[0][0] - K.p[0], P[0][1] - K.p[1])).toBeCloseTo(K.ring.ro - 1.5, 0)
    const dir = q => Math.atan2(q[1] - K.p[1], q[0] - K.p[0]), me = dir(P.at(-1))
    for (const id of K.m.map(m => m.id).filter(id => id !== 'Snigels infart')) {
      const o = net.graph.roads[id].line, q = Math.hypot(o[0][0] - K.p[0], o[0][1] - K.p[1]) < Math.hypot(o.at(-1)[0] - K.p[0], o.at(-1)[1] - K.p[1]) ? o[4] : o.at(-5)
      expect(Math.abs(Math.atan2(Math.sin(dir(q) - me), Math.cos(dir(q) - me)))).toBeGreaterThan(Math.PI / 4 - .05)
    }
    expect(Math.hypot(SITES.snigel[0] - K.p[0], SITES.snigel[1] - K.p[1])).toBeLessThan(60)
    // (a car from each other arm's far end into the pumps, and out again: no loop round the ring)
    const TR = traffic(net, new Set(), parks), lot = parks.find(p => p.name === 'Snigels pumpar')
    const P2 = TR.toLot(lot, lot.free[0], 40, rng(7))
    expect(P2?.park?.lot).toBe(lot)
  })
  test('no fitted lot road runs through or past a junction (K194: Snigel through the ring)', () => {
    for (const sp of SPURS.filter(s => s.site)) {
      const r = net.graph.roads[sp.name], start = r.ends[0] === 'node' ? r.line[0] : r.line[r.line.length - 1]
      for (const n of net.graph.nodes) {
        // (its own junction aside, a plain one or the roundabout it is an arm of: every other one, a roundabout's ring
        // with it, stays clear of its whole line)
        if (Math.hypot(n.p[0] - start[0], n.p[1] - start[1]) < 1 || n.m.some(m => m.id === sp.name)) continue
        expect(Math.min(...r.line.map(q => Math.hypot(q[0] - n.p[0], q[1] - n.p[1])))).toBeGreaterThan((n.ring?.ro ?? 0) + 4)
      }
    }
  })
})
