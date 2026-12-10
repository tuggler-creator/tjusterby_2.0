// The simplified map's ground colours (issue #136). The import writes the ground as a picture of kinds, one pixel to a
// unit (an index into KINDS in its red channel: small to keep and to send); the game colours it here, in the old
// board's colours (src/world/terrain.js): meadow greens with a little noise, the forest floor, each field its crop, pale
// built-up ground, sand on the shore and the sea's bed by its depth. No DOM, no three.js.
import { AREA_STYLE, ALPHA } from '../map/style.js'

const hex = c => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
export const PAL = {
  meadowA: hex(0x9ebe69), meadowB: hex(0x86aa55), meadowC: hex(0xb3c97a), sand: hex(0xe3d5a3),
  shallow: hex(0xbfc79a), mid: hex(0x3e8d8c), deep: hex(0x1d5268), forest: hex(0x5f7f45), forestB: hex(0x4f6e3a),
  lake: hex(0x3f8fa3),
  crops: [0xb9cf6c, 0xe0c46d, 0xd6c983, 0xc8d07c, 0xcdb98a, 0xa9c463, 0xe8d84a].map(hex),
}
// value noise, 0 to 1, on a unit grid
function noise2(seed) {
  const hh = (i, j) => { let h = (i * 374761393 + j * 668265263 + seed * 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
  return (x, z) => {
    const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
    return (hh(i, j) * (1 - a) + hh(i + 1, j) * a) * (1 - b) + (hh(i, j + 1) * (1 - a) + hh(i + 1, j + 1) * a) * b
  }
}
const N1 = noise2(1), N2 = noise2(2), N3 = noise2(3)
const meadow = (x, z) => mixc(mixc(PAL.meadowA, PAL.meadowB, N1(x * .012, z * .012)), PAL.meadowC, Math.min(.5, Math.max(0, (N2(x * .05, z * .05) - .45) * 1.4)))
const CROPS = PAL.crops.length
// each kind's colour at (x, z)
const COLOUR = {
  meadow, scrub: (x, z) => mixc(meadow(x, z), PAL.forest, .45),
  forest: (x, z) => mixc(PAL.forest, PAL.forestB, N3(x * .08, z * .08)),
  wetland: (x, z) => mixc(meadow(x, z), [118, 138, 96], .6),
  rock: (x, z) => mixc([168, 162, 146], meadow(x, z), N1(x * .3, z * .3) * .4),
  sand: () => PAL.sand, shore: () => PAL.sand,
  res: (x, z) => mixc(meadow(x, z), [196, 190, 160], .35),
  yard: (x, z) => mixc(meadow(x, z), [200, 190, 156], .5),
  ind: () => [200, 194, 178], com: () => [206, 198, 182], parking: () => [192, 188, 178], pier: () => [170, 156, 130],
  quarry: (x, z) => mixc([196, 180, 146], [170, 156, 126], N1(x * .2, z * .2)),
  cemetery: (x, z) => mixc(meadow(x, z), [120, 160, 96], .5), allot: (x, z) => mixc(meadow(x, z), [176, 190, 110], .5),
  park: (x, z) => mixc(meadow(x, z), [130, 176, 92], .5), golf: () => [150, 196, 104], pitch: () => [126, 182, 92],
  // (a lake's or river's bed, under its own water: src/simple/water.js)
  water: (x, z) => mixc(PAL.shallow, PAL.mid, .45 + N3(x * .1, z * .1) * .3),
  // (the sea's bed by its depth in units: sand, then shallow, then deep, seen through the sea's surface)
  sea: (x, z, depth) => depth < 1.2 ? mixc(PAL.sand, PAL.shallow, sm(.4, 1.2, depth)) : depth < 3.5 ? mixc(PAL.shallow, PAL.mid, sm(1.2, 3.5, depth)) : mixc(PAL.mid, PAL.deep, sm(3.5, 6, depth)),
}
for (let c = 0; c < CROPS; c++) COLOUR['farm' + c] = (x, z) => mixc(PAL.crops[c], PAL.meadowB, N3(x * .2, z * .2) * .18)

// The kinds, by index: the realistic-scale map's areas (style.js), the farmland one kind for each crop, and three of
// this map's own (the shore's sand strip, the lakes and rivers, the sea). Each kind's ground (style.js ALPHA).
const AREAS = AREA_STYLE.map(([k]) => k).filter(k => k !== 'meadow' && k !== 'farm' && !['marina', 'lake', 'tide', 'sea'].includes(k))
export const KINDS = ['meadow', ...Array.from({ length: CROPS }, (_, c) => 'farm' + c), ...AREAS, 'shore', 'water', 'sea']
export const KIND = Object.fromEntries(KINDS.map((k, i) => [k, i]))
const STYLE_ALPHA = Object.fromEntries(AREA_STYLE.map(([k, c]) => [k, c[3]]))
export const KIND_ALPHA = Uint8Array.from(KINDS, k => k === 'water' || k === 'sea' ? ALPHA.water : k.startsWith('farm') || k === 'shore' ? ALPHA.open : STYLE_ALPHA[k] ?? ALPHA.open)
// the kind a realistic-scale area is painted as (`seed` picks a field's crop)
export const kindOfArea = (area, seed = 0) => area === 'farm' ? KIND['farm' + seed % CROPS] : ['marina', 'lake', 'tide'].includes(area) ? KIND.water : area === 'sea' ? KIND.sea : KIND[area] ?? KIND.meadow

// The colours (RGBA, opaque) of the picture of kinds `idx` (w by h, its corner at (x0, z0) units), softened a little
// so its pixels do not show as squares. depthAt(x, z): the sea's depth there, in units.
export function paintColours(idx, w, h, x0, z0, depthAt) {
  const px = new Uint8Array(w * h * 4), fns = KINDS.map(k => COLOUR[k])
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) {
    const x = x0 + i + .5, z = z0 + j + .5, f = fns[idx[k]] ?? meadow, c = f(x, z, idx[k] === KIND.sea ? depthAt(x, z) : 0)
    px[k * 4] = c[0]; px[k * 4 + 1] = c[1]; px[k * 4 + 2] = c[2]; px[k * 4 + 3] = 255
  }
  // (a [1 2 1] blur across, then down, twice)
  const tmp = new Uint8Array(w * h * 4)
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) {
      const r = j * w
      tmp[(r + i) * 4 + c] = (px[(r + Math.max(0, i - 1)) * 4 + c] + 2 * px[(r + i) * 4 + c] + px[(r + Math.min(w - 1, i + 1)) * 4 + c]) >> 2
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++)
      px[(j * w + i) * 4 + c] = (tmp[(Math.max(0, j - 1) * w + i) * 4 + c] + 2 * tmp[(j * w + i) * 4 + c] + tmp[(Math.min(h - 1, j + 1) * w + i) * 4 + c]) >> 2
  }
  return px
}
