// The simplified map's lakes and rivers (issue #136): each at its own level, read from the elevation model (which lays
// a lake or river flat at its surface), and the ground under all water carved into a bed. No IO.
// Pixels are those of the picture of kinds (one to a unit, the board's corner at (S.x0, S.z0)).
import { distanceIn } from './land.js'

// The inland water's surface (units) at each of its pixels, NaN elsewhere: the lowest ground at the pixel (the model's
// water surface, not a bank the map's outline takes in), then evened out over the water nearby, `passes` times.
// mask: { w, h, water, sea }; heightAt(x, z): the model's ground in units.
export function waterLevels(S, mask, heightAt, passes = 6) {
  const { w, h, water, sea } = mask, out = new Float32Array(w * h).fill(NaN)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i
    if (!water[k] || sea[k]) continue
    const x = S.x0 + i + .5, z = S.z0 + j + .5
    out[k] = Math.min(heightAt(x, z), heightAt(x - .5, z), heightAt(x + .5, z), heightAt(x, z - .5), heightAt(x, z + .5))
  }
  const tmp = new Float32Array(w * h)
  for (let p = 0; p < passes; p++) {
    tmp.set(out)
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const k = j * w + i
      if (Number.isNaN(tmp[k])) continue
      let s = tmp[k] * 2, n = 2
      for (const o of [-1, 1, -w, w]) if (!Number.isNaN(tmp[k + o])) { s += tmp[k + o]; n++ }
      out[k] = s / n
    }
  }
  return out
}

// The level of the water nearest each pixel, up to `reach` pixels from it (the sea at 0), NaN further off: so the land
// along a shore knows how high the water beside it lies.
export function levelNear(mask, levels, reach = 3) {
  const { w, h, water, sea } = mask, out = new Float32Array(w * h).fill(NaN)
  let front = []
  for (let k = 0; k < w * h; k++) if (sea[k]) { out[k] = 0; front.push(k) } else if (water[k] && !Number.isNaN(levels[k])) { out[k] = levels[k]; front.push(k) }
  for (let r = 0; r < reach; r++) {
    const next = []
    for (const k of front) {
      const i = k % w
      for (const o of [-1, 1, -w, w]) {
        const kk = k + o
        if (kk < 0 || kk >= w * h || (o === -1 && i === 0) || (o === 1 && i === w - 1) || !Number.isNaN(out[kk])) continue
        out[kk] = out[k]; next.push(kk)
      }
    }
    front = next
  }
  return out
}

// How far each pixel is inside the water (positive, the edge half way between a water pixel and a land one) or out of
// it (negative), in units, blurred `passes` times so the shore read between pixels runs smooth, not in steps (each pixel keeping
// its side of the shore).
export function waterSdf(mask, passes = 2) {
  const { w, h, water } = mask, din = distanceIn(water, w, h), dout = distanceIn(water.map(v => 1 - v), w, h), out = new Float32Array(w * h)
  for (let k = 0; k < w * h; k++) out[k] = water[k] ? din[k] - .5 : -(dout[k] - .5)
  const tmp = new Float32Array(w * h)
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const r = j * w; tmp[r + i] = (out[r + Math.max(0, i - 1)] + out[r + i] + out[r + Math.min(w - 1, i + 1)]) / 3 }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[j * w + i] = (tmp[Math.max(0, j - 1) * w + i] + tmp[j * w + i] + tmp[Math.min(h - 1, j + 1) * w + i]) / 3
  }
  // (a narrow river stays water, and a narrow spit land, however the blur leaves them)
  for (let k = 0; k < w * h; k++) out[k] = water[k] ? Math.max(out[k], .2) : Math.min(out[k], -.2)
  return out
}

// a field of pixels read between them (bilinear), NaN where any of the four is NaN
export function sampler(S, f, w, h) {
  return (x, z) => {
    const fx = Math.min(w - 1.001, Math.max(0, x - S.x0 - .5)), fz = Math.min(h - 1.001, Math.max(0, z - S.z0 - .5))
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * w + i
    return (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) + (f[k + w] * (1 - u) + f[k + w + 1] * u) * v
  }
}
