// The simplified map's land (issue #136): the ground's kinds painted from the realistic-scale map's tiles,
// the water, and the height grid shaped from the elevation model. No IO.
import { AREA_STYLE, ALPHA, SEA_KINDS } from '../../src/map/style.js'
import { KIND, KIND_ALPHA, kindOfArea } from '../../src/simple/paint.js'
import { scanRings, scanLine } from '../../src/map/raster.js'
import { K, hUnits } from '../../src/simple/frame.js'

// The picture of kinds, one pixel to a unit over the board S (src/simple/paint.js KINDS; the game colours it): the
// realistic-scale map's areas painted in order, later over earlier, each field its own crop; rivers as water at least 2
// units wide. Roads and buildings are not painted (the game draws its own). town: 1 where the ground is built up.
// finishGround() then marks the sea and the shore.
const TOWN = new Set(['res', 'yard', 'ind', 'com', 'parking'])
export function paintGround(S, tiles) {
  const w = Math.ceil(S.x1 - S.x0), h = Math.ceil(S.z1 - S.z0), idx = new Uint8Array(w * h).fill(KIND.meadow), town = new Uint8Array(w * h)
  // (the tiles are in metres: K to a pixel, from the board's corner in metres)
  const X0 = S.x0 * K, Z0 = S.z0 * K
  for (const [area] of AREA_STYLE) {
    const built = TOWN.has(area)
    for (const t of tiles) for (const rings of t.areas[area] || []) {
      const p = rings[0][0], kind = kindOfArea(area, Math.abs(Math.round(p[0] * 7 + p[1] * 13)))
      scanRings(rings, X0, Z0, K, w, h, (j, i0, i1) => { for (let i = i0; i <= i1; i++) { idx[j * w + i] = kind; if (built) town[j * w + i] = 1 } })
    }
  }
  for (const t of tiles) for (const l of t.lines.river || []) scanLine(l.pts, Math.max(l.width, 2 * K), X0, Z0, K, w, h, (i, j) => { idx[j * w + i] = KIND.water })
  return { w, h, idx, town }
}

// The sea and the shore, once the water is known (waterOf): the sea's own kind where it lies at sea level, and a sand
// strip SHORE units wide along it on land that is not built up or hard.
export const SHORE = 2.2
export function finishGround(pic, mask, dLand) {
  const { w, h, idx } = pic
  for (let k = 0; k < w * h; k++) {
    if (mask.sea[k]) idx[k] = KIND.sea
    else if (!mask.water[k] && dLand[k] < SHORE && KIND_ALPHA[idx[k]] !== ALPHA.hard) idx[k] = KIND.shore
  }
  return pic
}

// The water mask (1 where the picture is water) and the sea's own (water at sea level: the sea, river mouths and
// bays, the river up to where it climbs): the sea kinds' areas, and any water joined to them lying below `seaTop`
// metres in `dem(x, z)`.
export function waterOf(S, pic, tiles, dem, seaTop = 1.6) {
  const { w, h, idx } = pic, water = new Uint8Array(w * h), sea = new Uint8Array(w * h)
  for (let k = 0; k < w * h; k++) water[k] = KIND_ALPHA[idx[k]] === ALPHA.water ? 1 : 0
  const X0 = S.x0 * K, Z0 = S.z0 * K
  for (const kind of SEA_KINDS) for (const t of tiles) for (const rings of t.areas[kind] || []) scanRings(rings, X0, Z0, K, w, h, (j, a, b) => { for (let i = a; i <= b; i++) if (i >= 0 && i < w) sea[j * w + i] = 1 })
  // (spread through the water that lies low enough, from what is sea)
  const q = []
  for (let k = 0; k < w * h; k++) if (sea[k] && water[k]) q.push(k)
  while (q.length) {
    const k = q.pop(), i = k % w, j = (k - i) / w
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, jj = j + dj, kk = jj * w + ii
      if (ii < 0 || jj < 0 || ii >= w || jj >= h || sea[kk] || !water[kk]) continue
      if (dem(S.x0 + ii + .5, S.z0 + jj + .5) > seaTop) continue
      sea[kk] = 1; q.push(kk)
    }
  }
  return { w, h, water, sea }
}

// distance (units, by a two-pass chamfer) from every cell where on[k] is 1 to the nearest cell where it is 0
export function distanceIn(on, w, h) {
  const D = new Float32Array(w * h), BIG = 1e9, A = 1, B = Math.SQRT2
  for (let k = 0; k < w * h; k++) D[k] = on[k] ? BIG : 0
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i
    if (!D[k]) continue
    if (i) D[k] = Math.min(D[k], D[k - 1] + A)
    if (j) { D[k] = Math.min(D[k], D[k - w] + A); if (i) D[k] = Math.min(D[k], D[k - w - 1] + B); if (i < w - 1) D[k] = Math.min(D[k], D[k - w + 1] + B) }
  }
  for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
    const k = j * w + i
    if (!D[k]) continue
    if (i < w - 1) D[k] = Math.min(D[k], D[k + 1] + A)
    if (j < h - 1) { D[k] = Math.min(D[k], D[k + w] + A); if (i < w - 1) D[k] = Math.min(D[k], D[k + w + 1] + B); if (i) D[k] = Math.min(D[k], D[k + w - 1] + B) }
  }
  return D
}

// The height grid in units: the elevation model (metres, `grid` from dem.js, over the board) drawn at the map's height
// scale (frame.js hUnits), the land at least LAND over the sea and BANK over the lake or river beside it; under the
// water a bed sloping down from its shore: under the sea SHELF units down at the shore, deepening by SLOPE a unit out,
// to DEEP; under a lake or river from its own level (water.js waterLevels), IN_SHELF down, by IN_SLOPE, to IN_DEEP.
// water: { sdf, near } (water.js waterSdf, levelNear, read with sampler): how far inside the water a point is, and the
// level of the water nearest it.
export const LAND = .12, SHELF = .45, SLOPE = .3, DEEP = 6, BANK = .1, IN_SHELF = .25, IN_SLOPE = .35, IN_DEEP = 1.2
export function shapeHeights(S, grid, mask, { sdf, near }) {
  const { w, d, step, data } = grid, out = new Float32Array(w * d)
  const cell = (x, z) => { const i = Math.min(mask.w - 1, Math.max(0, Math.floor(x - S.x0))), j = Math.min(mask.h - 1, Math.max(0, Math.floor(z - S.z0))); return j * mask.w + i }
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) {
    const x = grid.x0 + i * step, z = grid.z0 + j * step, k = cell(x, z), m = data[j * w + i], s = sdf(x, z), lv = near(x, z)
    const land = Math.max(LAND, hUnits(Number.isFinite(m) ? Math.max(0, m) : 0))
    if (s > 0) {
      const sea = mask.sea[k] || !Number.isFinite(lv) || lv <= 0
      out[j * w + i] = sea ? -Math.min(DEEP, SHELF + s * SLOPE) : lv - Math.min(IN_DEEP, IN_SHELF + s * IN_SLOPE)
    } else out[j * w + i] = Number.isFinite(lv) ? Math.max(land, lv + BANK) : land
  }
  return out
}
