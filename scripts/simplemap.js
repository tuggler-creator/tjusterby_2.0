#!/usr/bin/env bun
// Build the simplified map (issue #136): the real place at 1:6, its prominent roads as one network of the game's own
// road types, real heights, and the ground's colours.
//
//   bun scripts/simplemap.js [main|lovisa]
//
// Reads the OpenStreetMap elements and the tiles the realistic-scale import wrote (scripts/.osm-cache/<board>/ and
// public/map/<board>/: run `bun scripts/osm-import.js <board>` first), fetches the National Land Survey's 10 m
// elevation model (cached in scripts/.dem-cache/, git-ignored), and writes public/map/simple-<board>/: meta.json,
// roads.json (the road network, src/world/roadgraph.js), height.bin (the height grid) and ground.png (the ground's
// colours and kinds, a pixel to a unit). The build copies them as they are: the game makes no outside requests.
// Map data © OpenStreetMap contributors, ODbL. Elevation model © National Land Survey of Finland, CC BY 4.0.
import { mkdirSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { SIMPLE, K, project, unproject, hUnits } from '../src/simple/frame.js'
import { decodeTile } from '../src/map/tilefmt.js'
import { setBoard } from '../src/world/geo.js'
import { makeGrid, packHeights } from '../src/simple/ground.js'
import { toTM35, fromTM35 } from './mapimport/tm35.js'
import { sheets2For, sheet2Url, fillFromSheet } from './simplemap/dem.js'
import { waterLevels, levelNear, waterSdf, sampler } from './simplemap/water.js'
import { cachedElements, roadWays } from './simplemap/osm.js'
import { buildNetwork, edgesAt } from './simplemap/roads.js'
import { writeNet } from './simplemap/net.js'
import { paintGround, finishGround, waterOf, shapeHeights, distanceIn } from './simplemap/land.js'
import { KINDS } from '../src/simple/paint.js'
import { pickHouses, roadIndex } from './simplemap/houses.js'
import { placeLabels, centreOf, refineryTanks } from './simplemap/places.js'
import { encodePNG } from './simplemap/png.js'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const id = process.argv.slice(2).find(a => !a.startsWith('-')) || 'main'
const S = SIMPLE[id]
if (!S) { console.error(`unknown board ${id}`); process.exit(1) }
const OUT = join(ROOT, 'public', 'map', 'simple-' + id), DEM = join(ROOT, 'scripts', '.dem-cache')
mkdirSync(OUT, { recursive: true }); mkdirSync(DEM, { recursive: true })
setBoard(S)
const t0 = performance.now(), took = () => ((performance.now() - t0) / 1000).toFixed(1) + 's'

// ---------- the elevation model ----------
// The 2 m model, sampled every STEP units (5 m: a 2 m sample is a quarter of a car at this scale, so finer would not
// show), each sample the weighted mean of the 3 x 3 pixels round it.
const STEP = .625
async function dem() {
  const { fromFile } = await import('geotiff')
  const toTM = (x, z) => toTM35(...unproject(S, x, z))
  const corners = [[S.x0, S.z0], [S.x1, S.z0], [S.x0, S.z1], [S.x1, S.z1]].map(([x, z]) => toTM(x, z))
  const box = [0, 1].map(k => [Math.min(...corners.map(c => c[k])), Math.max(...corners.map(c => c[k]))])
  const w = Math.ceil((S.x1 - S.x0) / STEP) + 1, d = Math.ceil((S.z1 - S.z0) / STEP) + 1
  const grid = { x0: S.x0, z0: S.z0, step: STEP, w, d, data: new Float32Array(w * d).fill(NaN) }
  const dir = join(DEM, '2m'), used = []
  mkdirSync(dir, { recursive: true })
  for (const sh of sheets2For(box[0][0], box[1][0], box[0][1], box[1][1])) {
    const file = join(dir, sh.name + '.tif')
    if (!existsSync(file)) {
      console.log('fetching', sh.name)
      const res = await fetch(sheet2Url(sh.name))
      // (open sea: no sheet)
      if (res.status === 404) continue
      if (!res.ok) throw new Error(`${sh.name}: ${res.status}`)
      writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    }
    const img = await (await fromFile(file)).getImage(), [e0, n0, e1, n1] = img.getBoundingBox()
    const sheet = { e0, n1, dx: img.getResolution()[0], w: img.getWidth(), d: img.getHeight(), nodata: img.getGDALNoData(), g: (await img.readRasters({ samples: [0] }))[0] }
    // (the grid points the sheet covers: its corners on the board, a little wider)
    const cs = [[e0, n0], [e1, n0], [e0, n1], [e1, n1]].map(([E, N]) => project(S, ...fromTM35(E, N)))
    const bx = [Math.floor((Math.min(...cs.map(c => c[0])) - S.x0) / STEP) - 2, Math.floor((Math.min(...cs.map(c => c[1])) - S.z0) / STEP) - 2, Math.ceil((Math.max(...cs.map(c => c[0])) - S.x0) / STEP) + 2, Math.ceil((Math.max(...cs.map(c => c[1])) - S.z0) / STEP) + 2]
    fillFromSheet(grid, sheet, toTM, bx)
    used.push(sh.name)
  }
  let empty = 0
  for (let k = 0; k < w * d; k++) if (Number.isNaN(grid.data[k])) { grid.data[k] = -1; empty++ }
  console.log(`heights: ${w} x ${d} from the 2 m model, ${used.length} sheets (${(empty / (w * d) * 100).toFixed(1)}% open sea) (${took()})`)
  return grid
}

// ---------- the realistic-scale map's tiles (areas) ----------
const TILES = join(ROOT, 'public', 'map', id)
const tiles = readdirSync(TILES).filter(f => /^t_.*\.json$/.test(f)).map(f => decodeTile(JSON.parse(readFileSync(join(TILES, f), 'utf8'))))
const tmeta = JSON.parse(readFileSync(join(TILES, 'meta.json'), 'utf8'))
// (open sea tiles have no file: painted as sea)
for (const k of tmeta.sea ?? []) { const [ix, iz] = k.split('_').map(Number), X = ix * 1000, Z = iz * 1000; tiles.push({ ix, iz, roads: [], buildings: [], lines: {}, areas: { sea: [[[[X, Z], [X + 1000, Z], [X + 1000, Z + 1000], [X, Z + 1000]]]] } }) }

const grid = await dem()
const demAt = makeGrid(grid, grid.data).at
const pic = paintGround(S, tiles)
const mask = waterOf(S, pic, tiles, demAt)
// the lakes and rivers at their own levels; the sea at 0
const levels = waterLevels(S, mask, (x, z) => hUnits(Math.max(0, demAt(x, z))))
const near = levelNear(mask, levels), nearAt = sampler(S, near, mask.w, mask.h)
const heights = shapeHeights(S, grid, mask, { sdf: sampler(S, waterSdf(mask), mask.w, mask.h), near: nearAt })
finishGround(pic, mask, distanceIn(mask.sea.map(v => 1 - v), mask.w, mask.h))
const ground = makeGrid(grid, heights)
console.log(`ground and water (${took()})`)

// ---------- the roads ----------
const KEEP = { main: ['Jackarbyvägen', 'Haxvägen', 'Hindhårsvägen', 'Snäckviksvägen', 'Gammelbackavägen', 'Hamnvägen'], lovisa: [] }[id] ?? []
const elements = cachedElements(join(ROOT, 'scripts', '.osm-cache', id)), proj = (la, lo) => project(S, la, lo)
const ways = roadWays(elements, proj)
const G = buildNetwork(ways, S, { keep: KEEP })
const cellOf = (x, z) => { const i = Math.floor(x - S.x0), j = Math.floor(z - S.z0); return i >= 0 && j >= 0 && i < mask.w && j < mask.h ? j * mask.w + i : -1 }
// (a road's ground over water is the water's level, not its bed: it crosses on a bridge over the water)
const inWater = (x, z) => { const k = cellOf(x, z); return k >= 0 && mask.water[k] === 1 }
const levelAt = (x, z) => { const k = cellOf(x, z), v = k >= 0 ? near[k] : NaN; return Number.isFinite(v) ? v : 0 }
const env = { ground: (x, z) => inWater(x, z) ? Math.max(ground.at(x, z), levelAt(x, z)) : ground.at(x, z), water: inWater, waterY: levelAt }
const { N, ramps, refused } = writeNet(G, id, env)
const at = edgesAt(G)
console.log(`roads: ${Object.keys(N.nodes).length} nodes, ${Object.keys(N.segs).length} segments, ${ramps} ramps (${refused.length} refused: ${[...new Set(refused)].join('; ')}) (${took()})`)

// ---------- the places ----------
const inBoard = (x, z) => x > S.x0 + 4 && z > S.z0 + 4 && x < S.x1 - 4 && z < S.z1 - 4
const RI = roadIndex(N), labels = placeLabels(elements, proj, inBoard)
// the landmarks: where they stand, and which way they face (towards the nearest road)
const facing = p => { const n = RI.nearest(p[0], p[1], 200); return n.at ? +Math.atan2(n.at[0] - p[0], n.at[1] - p[1]).toFixed(3) : 0 }
const site = (name, back = 0) => { const p = centreOf(elements, name, proj); if (!p) { console.log(`no ${name}`); return null } const a = facing(p); return [+(p[0] - Math.sin(a) * back).toFixed(2), +(p[1] - Math.cos(a) * back).toFixed(2), a] }
const sites = { cathedral: site('Borgå domkyrka'), kungsporten: site('Biltema', 6), refinery: site('Jalostamo') }
const allBuildings = tiles.flatMap(t => t.buildings)
const tanks = refineryTanks(allBuildings, { inBoard, ok: (x, z) => !env.water(x, z) && RI.nearest(x, z, 30).e > 7 && (!sites.refinery || Math.hypot(x - sites.refinery[0], z - sites.refinery[1]) > 30) })
const keep = [[sites.cathedral, 16], [sites.kungsporten, 34], [sites.refinery, 30]].filter(k => k[0]).map(([p, r]) => [p[0], p[1], r]).concat(tanks.map(t => [t.x, t.z, t.r + 2]))
console.log(`places: ${labels.length} labels, ${tanks.length} tanks, sites ${Object.keys(sites).filter(k => sites[k]).join(' ')} (${took()})`)

// ---------- the houses ----------
const townNear = (x, z, r = 5) => { for (let j = Math.floor(z - S.z0 - r); j <= z - S.z0 + r; j++) for (let i = Math.floor(x - S.x0 - r); i <= x - S.x0 + r; i++) if (i >= 0 && j >= 0 && i < pic.w && j < pic.h && pic.town[j * pic.w + i]) return true; return false }
const houses = pickHouses(allBuildings, { roads: RI, water: env.water, rural: (x, z) => !townNear(x, z), inBoard, free: (x, z, rad) => !keep.some(k => Math.hypot(k[0] - x, k[1] - z) < k[2] + rad) })
const kinds = {}
for (const h of houses) kinds[h.kind] = (kinds[h.kind] || 0) + 1
console.log(`houses: ${houses.length} ${JSON.stringify(kinds)} (${took()})`)

// ---------- write ----------
writeFileSync(join(OUT, 'places.json'), JSON.stringify({ labels, sites, tanks }))
writeFileSync(join(OUT, 'houses.json'), JSON.stringify(houses.map(h => [h.kind, h.x, h.z, +h.w.toFixed(2), +h.d.toFixed(2), +h.h.toFixed(2), h.a, h.wall, h.roof ?? -1, h.rh ?? -1])))
writeFileSync(join(OUT, 'roads.json'), JSON.stringify(N))
const packed = packHeights(heights, grid.w, grid.d), hz = deflateSync(Buffer.from(packed.buffer), { level: 9 })
writeFileSync(join(OUT, 'height.bin'), hz)
// the lakes' and rivers' levels, a pixel to a unit (Int16 hundredths of a unit; -32768 where there is none): the
// water and a pixel round it, so its surface reaches under the banks
const wl = new Int16Array(mask.w * mask.h).fill(-32768)
for (let k = 0; k < wl.length; k++) if (!mask.sea[k] && Number.isFinite(near[k]) && near[k] > 0) {
  const i = k % mask.w, j = (k - i) / mask.w
  let wet = mask.water[k]
  for (let b = -1; b <= 1 && !wet; b++) for (let a = -1; a <= 1 && !wet; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < mask.w && jj < mask.h && mask.water[jj * mask.w + ii] && !mask.sea[jj * mask.w + ii]) wet = 1 }
  if (wet) wl[k] = Math.round(near[k] * 100)
}
const wz = deflateSync(Buffer.from(wl.buffer), { level: 9 })
writeFileSync(join(OUT, 'water.bin'), wz)
// (the kinds in the red channel: paint.js KINDS)
const kpx = new Uint8Array(pic.w * pic.h * 4)
for (let k = 0; k < pic.w * pic.h; k++) { kpx[k * 4] = pic.idx[k]; kpx[k * 4 + 3] = 255 }
writeFileSync(join(OUT, 'ground.png'), encodePNG(kpx, pic.w, pic.h))
const meta = {
  v: 1, board: id, rect: { x0: S.x0, z0: S.z0, x1: S.x1, z1: S.z1 }, k: K,
  height: { file: 'height.bin', x0: grid.x0, z0: grid.z0, step: grid.step, w: grid.w, d: grid.d, deflated: true },
  water: { file: 'water.bin', x0: S.x0, z0: S.z0, w: mask.w, h: mask.h, deflated: true },
  ground: { file: 'ground.png', x0: S.x0, z0: S.z0, w: pic.w, h: pic.h, kinds: KINDS },
  roads: 'roads.json', houses: 'houses.json', places: 'places.json',
  attribution: 'Kartdata © OpenStreetMap-bidragsgivare (ODbL). Höjddata © Lantmäteriverket i Finland (CC BY 4.0).',
}
writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta))
console.log(`wrote ${OUT}: roads ${(JSON.stringify(N).length / 1e6).toFixed(2)} MB, heights ${(hz.length / 1e6).toFixed(2)} MB, water ${(wz.length / 1e6).toFixed(2)} MB (${took()})`)
