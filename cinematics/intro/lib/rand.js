// Seeded randomness and smooth noise: every frame of the cinematic is a pure function of its time, so nothing here
// reads Math.random.

export function rng(seed = 1) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// integer hash to [0, 1)
export function hash(...n) {
  let h = 0x811c9dc5
  for (const v of n) {
    h ^= (v | 0) + 0x9e3779b9 + (h << 6) + (h >>> 2)
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
    h ^= h >>> 16
  }
  return (h >>> 0) / 4294967296
}

const fade = t => t * t * t * (t * (t * 6 - 15) + 10)
const lerp = (a, b, t) => a + (b - a) * t

// value noise in [-1, 1]
export function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i
  return lerp(hash(i, seed), hash(i + 1, seed), fade(f)) * 2 - 1
}
export function noise2(x, y, seed = 0) {
  const i = Math.floor(x), j = Math.floor(y), fx = fade(x - i), fy = fade(y - j)
  const a = hash(i, j, seed), b = hash(i + 1, j, seed), c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed)
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy) * 2 - 1
}
export function noise3(x, y, z, seed = 0) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z)
  const fx = fade(x - i), fy = fade(y - j), fz = fade(z - k)
  const h = (a, b, c) => hash(i + a, j + b, k + c, seed)
  return lerp(
    lerp(lerp(h(0, 0, 0), h(1, 0, 0), fx), lerp(h(0, 1, 0), h(1, 1, 0), fx), fy),
    lerp(lerp(h(0, 0, 1), h(1, 0, 1), fx), lerp(h(0, 1, 1), h(1, 1, 1), fx), fy), fz) * 2 - 1
}
export function fbm2(x, y, oct = 4, seed = 0) {
  let s = 0, a = .5, f = 1
  for (let o = 0; o < oct; o++) { s += a * noise2(x * f, y * f, seed + o * 17); f *= 2.03; a *= .5 }
  return s
}

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
export const mix = lerp
