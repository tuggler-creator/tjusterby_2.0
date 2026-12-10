// The National Land Survey of Finland's elevation model (korkeusmalli, 10 m and 2 m grids, ETRS-TM35FIN, N2000 heights):
// which map sheets cover an area, and the ground's height sampled from them. The ground model is bare earth (no trees or
// houses on it), unlike the Copernicus surface model the realistic-scale map used. No IO here.
// Elevation model © National Land Survey of Finland, CC BY 4.0.

// The TM35 sheet grid: a 1:200 000 sheet is a letter (its row, 96 km of northing from K at 6 570 000) and a number
// (its column, 192 km of easting from 1 at -268 000: 4 is 308 000 to 500 000), and each smaller sheet a quarter of the
// one above it, numbered 1 south-west, 2 north-west, 3 south-east, 4 north-east. The 10 m model comes in 1:25 000
// sheets of 24 x 12 km, four digits down (L4312).
const ROWS = 'KLMNPQRSTUVWX'
export function sheetOf(E, N) {
  const r = Math.floor((N - 6570000) / 96000), c = Math.floor((E + 268000) / 192000) + 1
  let name = ROWS[r] + c, e0 = -268000 + (c - 1) * 192000, n0 = 6570000 + r * 96000, w = 192000, h = 96000
  for (let k = 0; k < 3; k++) {
    // (each level halves both sides)
    w /= 2; h /= 2
    const east = E >= e0 + w, north = N >= n0 + h
    name += east ? (north ? 4 : 3) : (north ? 2 : 1)
    if (east) e0 += w
    if (north) n0 += h
  }
  return { name, e0, n0, e1: e0 + w, n1: n0 + h }
}
// every sheet that an area [E0, N0]-[E1, N1] touches
export function sheetsFor(E0, N0, E1, N1) {
  const out = new Map()
  for (let N = N0; N < N1 + 12000; N += 6000) for (let E = E0; E < E1 + 24000; E += 12000) {
    const s = sheetOf(Math.min(E, E1), Math.min(N, N1))
    out.set(s.name, s)
  }
  return [...out.values()]
}
export const sheetUrl = name => `https://kartat.kapsi.fi/files/korkeusmalli/hila_10m/etrs-tm35fin-n2000/${name.slice(0, 2)}/${name.slice(0, 3)}/${name}.tif`

// ---------- the 2 m model ----------
// The 2 m model comes in 6 x 6 km sheets, eight to a 10 m sheet: its name and a letter, A to H, column by column from
// the west, south before north (L4312A south-west, L4312B north of it, … L4312H north-east). Sheets of open sea are
// not published.
export function sheet2Of(E, N) {
  const s = sheetOf(E, N), col = Math.min(3, Math.floor((E - s.e0) / 6000)), row = Math.min(1, Math.floor((N - s.n0) / 6000))
  const e0 = s.e0 + col * 6000, n0 = s.n0 + row * 6000
  return { name: s.name + 'ABCDEFGH'[col * 2 + row], e0, n0, e1: e0 + 6000, n1: n0 + 6000 }
}
export function sheets2For(E0, N0, E1, N1) {
  const out = new Map()
  for (let N = N0; N < N1 + 6000; N += 3000) for (let E = E0; E < E1 + 6000; E += 3000) {
    const s = sheet2Of(Math.min(E, E1), Math.min(N, N1))
    out.set(s.name, s)
  }
  return [...out.values()]
}
export const sheet2Url = name => `https://kartat.kapsi.fi/files/korkeusmalli/hila_2m/etrs-tm35fin-n2000/${name.slice(0, 2)}/${name.slice(0, 3)}/${name}.tif`

// One sheet's samples into a height grid (grid: { x0, z0, step, w, d, data }, data filled with NaN where nothing has
// been read yet): every grid point inside the sheet gets the average of the 3 x 3 pixels round it (weights 1 2 1, so a
// grid point stands for about as much ground as its spacing), leaving nodata out. toTM(x, z): a board point in TM35;
// box: the sheet's grid points [i0, j0, i1, j1] (from the sheet's corners, a little wider).
export function fillFromSheet(grid, sheet, toTM, box) {
  const { x0, z0, step, w, data } = grid, { e0, n1, dx, g, nodata } = sheet, sw = sheet.w, sd = sheet.d
  const ok = v => v !== nodata && v > -100 && Number.isFinite(v)
  const W = [1, 2, 1]
  for (let j = Math.max(0, box[1]); j <= Math.min(grid.d - 1, box[3]); j++) for (let i = Math.max(0, box[0]); i <= Math.min(w - 1, box[2]); i++) {
    const k = j * w + i
    if (!Number.isNaN(data[k])) continue
    const [E, N] = toTM(x0 + i * step, z0 + j * step), pi = Math.round((E - e0) / dx - .5), pj = Math.round((n1 - N) / dx - .5)
    if (pi < 0 || pj < 0 || pi >= sw || pj >= sd) continue
    let s = 0, n = 0
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = pi + a, jj = pj + b
      if (ii < 0 || jj < 0 || ii >= sw || jj >= sd) continue
      const v = g[jj * sw + ii]
      if (ok(v)) { const q = W[a + 1] * W[b + 1]; s += v * q; n += q }
    }
    if (n) data[k] = s / n
  }
}
