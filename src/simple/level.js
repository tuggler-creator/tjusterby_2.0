// The ground under the game's places on the simplified map: each place's footprint (game.js gameFootprints: a circle
// round each part) levelled flat, as the board's pads are (land.js MAIN.pads), so the stores, the stations, the pitches
// and the rest stand on level ground and not half sunk into a slope. No DOM, no three.js.
import { gameFootprints } from './game.js'

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t

// parts of one place, levelled together at one height (the bar and its screen and front; Radio Gupi's mast and hut)
export const PAD_GROUP = { barFace: 'bar', barScreen: 'bar', gupiHut: 'tele' }
// how far out from a pad's flat part the ground eases back to its own (by the pad's radius)
export const padBlend = r => Math.min(20, Math.max(8, r * .5))

// The pads for the game's places (places.json game and rooms, as the game has them now: its fitted places moved):
// [{ x, z, r, key }]
export function padsOf(game, rooms, { skip = ['air', 'tj', 'damm'] } = {}) {
  const out = []
  for (const k of Object.keys(game)) {
    if (skip.includes(k)) continue
    for (const f of gameFootprints({ [k]: game[k] }, rooms, [])) out.push({ ...f, key: PAD_GROUP[k] ?? k })
  }
  return out
}

// natural(x, z): the ground before; pads: padsOf's. Each group of pads gets one height, low on the ground over its
// footprints (its 'low' quantile: a place on a slope is cut into it rather than built up on a bank, which would stand
// out as a shelf), flat over them and easing back to the ground over padBlend(r). Water (water(x, z)) keeps its own
// ground, and counts for nothing: a place by the shore is levelled on its dry part. Returns { height(x, z), pads: [{ …, h }] }.
export function levelPads(natural, pads, { step = 3, water = () => false, low = .3 } = {}) {
  const ys = new Map()
  for (const p of pads) {
    const l = ys.get(p.key) ?? []
    for (let u = -p.r; u <= p.r; u += step) for (let v = -p.r; v <= p.r; v += step) if (u * u + v * v <= p.r * p.r && !water(p.x + u, p.z + v)) l.push(natural(p.x + u, p.z + v))
    ys.set(p.key, l)
  }
  const at = new Map([...ys].map(([k, l]) => { l.sort((a, b) => a - b); return [k, l.length ? l[Math.min(l.length - 1, Math.floor(l.length * low))] : null] }))
  const out = pads.map(p => ({ ...p, h: at.get(p.key) ?? natural(p.x, p.z), b: padBlend(p.r) }))
  // (a grid of the pads near each cell, so the ground's height asks only those)
  const C = 64, grid = new Map(), key = (i, j) => i * 65536 + j
  for (const p of out) {
    const R = p.r + p.b
    for (let i = Math.floor((p.x - R) / C); i <= Math.floor((p.x + R) / C); i++) for (let j = Math.floor((p.z - R) / C); j <= Math.floor((p.z + R) / C); j++) {
      const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p)
    }
  }
  const height = (x, z) => {
    let h = natural(x, z)
    if (water(x, z)) return h
    const near = grid.get(key(Math.floor(x / C), Math.floor(z / C)))
    if (near) for (const p of near) {
      const d = Math.hypot(x - p.x, z - p.z) - p.r
      if (d < p.b) h = lerp(h, p.h, 1 - smooth(0, p.b, d))
    }
    return h
  }
  return { height, pads: out }
}
