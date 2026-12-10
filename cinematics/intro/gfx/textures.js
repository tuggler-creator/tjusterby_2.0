// Every texture is painted on a canvas here at start-up: nothing is loaded from outside.
import * as THREE from 'three'
import { rng, noise2, fbm2 } from '../lib/rand.js'

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')] }
function tex(c, { repeat = false, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = aniso
  return t
}
// per-pixel painter: f(x, y) -> [r, g, b, a?] in 0..255
function paint(c, g, f) {
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const o = (y * c.width + x) * 4, p = f(x, y, d[o], d[o + 1], d[o + 2])
    d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = p[3] ?? 255
  }
  g.putImageData(img, 0, 0)
}

// The road in winter: dark asphalt in the two wheel paths of each lane, packed snow between and at the edges, the
// yellow dashed centre line (3 m line, 9 m gap) and white edge lines half buried. One tile is 7.4 m wide (u) and 12 m
// long (v), drawn 512 x 1024; it tiles along v
export function roadTexture() {
  const W = 512, H = 1024, [c, g] = canvas(W, H)
  const sideAt = x => (x / W) * 7.4 - 3.7 // metres from the centre line, + to the left of travel
  const yM = y => (y / H) * 12
  const tracks = [-2.55, -.95, .95, 2.55]
  paint(c, g, (x, y) => {
    const s = sideAt(x), m = yM(y)
    // asphalt: dark, grainy
    const grain = noise2(x * .9, y * .9, 1) * 10 + noise2(x * .13, y * .13, 2) * 8
    let r = 44 + grain, gg = 46 + grain, b = 52 + grain
    // mostly bare, wet-dark asphalt: packed snow only in patches, along the edges and a little between the wheel
    // paths, broken up so it never forms long rails
    let cover = -.35 + .9 * fbm2(x * .018, y * .006, 4, 4) + .35 * fbm2(x * .07, y * .05, 3, 5)
    let between = 0
    for (const tr of tracks) between = Math.max(between, 1 - Math.abs(s - tr) / .34)
    cover -= between * .5 // the wheel paths are clear
    cover += .55 * Math.max(0, Math.abs(s) - 3.0) // the edges stay white
    cover = Math.max(0, Math.min(1, cover * 1.3))
    const snow = 196 + fbm2(x * .05, y * .05, 3, 9) * 30
    r = r + (snow - 6 - r) * cover; gg = gg + (snow - 2 - gg) * cover; b = b + (snow + 14 - b) * cover
    // slushy grey at the cover's edge
    const edge = cover * (1 - cover) * 4
    r -= edge * 30; gg -= edge * 28; b -= edge * 20
    // the centre line: yellow, dashed, peeking through
    if (Math.abs(s) < .06 && m % 12 < 3) { const k = .55 + .45 * (1 - cover); r = r + (225 - r) * k; gg = gg + (178 - gg) * k; b = b + (40 - b) * k }
    // edge lines
    if (Math.abs(Math.abs(s) - 3.45) < .06) { const k = .5 * (1 - cover * .6); r += (240 - r) * k; gg += (240 - gg) * k; b += (236 - b) * k }
    return [r, gg, b]
  })
  return tex(c, { repeat: true })
}

// the road's bump: a greyscale height (snow raised, ruts low) used as a bump map
export function roadBump() {
  const W = 256, H = 512, [c, g] = canvas(W, H)
  paint(c, g, (x, y) => { const v = 128 + fbm2(x * .08, y * .04, 4, 21) * 90; return [v, v, v] })
  return tex(c, { repeat: true, srgb: false })
}

// fine snow sparkle/roughness noise, tiling
export function snowNoise() {
  const S = 256, [c, g] = canvas(S, S)
  const per = (x, y, f, seed) => fbm2(x * f, y * f, 3, seed)
  paint(c, g, (x, y) => { const v = 128 + per(x, y, .06, 5) * 80 + noise2(x * .7, y * .7, 6) * 30; return [v, v, v] })
  return tex(c, { repeat: true, srgb: false })
}

// The Finnish speed limit sign: yellow field, red ring, black numerals
export function speedSign(n = 80) {
  const S = 512, [c, g] = canvas(S, S)
  g.clearRect(0, 0, S, S)
  g.fillStyle = '#e8eaec'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.fill()
  g.fillStyle = '#c8202a'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 14, 0, 7); g.fill()
  g.fillStyle = '#f4c518'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 70, 0, 7); g.fill()
  g.fillStyle = '#141414'; g.font = 'bold 210px "Rubik", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.save(); g.translate(S / 2, S / 2 + 10); g.scale(.86, 1); g.fillText(String(n), 0, 0); g.restore()
  // a dusting of snow on the top edge
  const r = rng(80)
  g.fillStyle = 'rgba(250,252,255,.9)'
  for (let i = 0; i < 90; i++) { const a = Math.PI * (1.15 + r() * .7), rr = S / 2 - 4 - r() * 26; g.beginPath(); g.arc(S / 2 + Math.cos(a) * rr, S / 2 + Math.sin(a) * rr, 3 + r() * 9, 0, 7); g.fill() }
  return tex(c)
}

// the elk warning: a yellow triangle with a red border and a black elk
export function elkSign() {
  const S = 512, [c, g] = canvas(S, S)
  const tri = (inset) => { g.beginPath(); g.moveTo(S / 2, 20 + inset * 1.8); g.lineTo(S - 14 - inset * 1.5, S - 50 - inset * .8); g.lineTo(14 + inset * 1.5, S - 50 - inset * .8); g.closePath() }
  g.fillStyle = '#e8eaec'; tri(0); g.fill()
  g.fillStyle = '#c8202a'; tri(12); g.fill()
  g.fillStyle = '#f4c518'; tri(48); g.fill()
  g.fillStyle = '#111'
  g.save(); g.translate(S / 2 - 10, 330); g.scale(1.05, 1.05)
  g.beginPath()
  // body, legs, neck, head and antlers, freehand
  g.ellipse(0, 0, 78, 34, 0, 0, 7); g.fill()
  for (const [x, w] of [[-58, 10], [-40, 10], [44, 11], [60, 10]]) g.fillRect(x, 10, w, 66)
  g.beginPath(); g.moveTo(52, -22); g.lineTo(92, -58); g.lineTo(112, -46); g.lineTo(80, -6); g.fill()
  g.beginPath(); g.ellipse(112, -42, 26, 13, .5, 0, 7); g.fill()
  g.lineWidth = 7; g.strokeStyle = '#111'; g.lineCap = 'round'
  for (const [a, b] of [[[96, -60], [80, -92]], [[80, -92], [64, -96]], [[80, -92], [86, -112]], [[100, -60], [118, -94]], [[118, -94], [132, -100]], [[118, -94], [116, -116]]]) { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke() }
  g.beginPath(); g.moveTo(-74, -8); g.lineTo(-92, 18); g.stroke()
  g.restore()
  return tex(c)
}

// knitted wool: a ribbed beanie in red, white and navy with a Nordic band of little stars
export function knitTexture() {
  const W = 512, H = 256, [c, g] = canvas(W, H)
  const band = (y) => y < 48 ? 0 : y < 64 ? 1 : y < 112 ? 2 : y < 128 ? 1 : 3
  paint(c, g, (x, y) => {
    const rib = .78 + .22 * Math.abs(Math.sin(x * Math.PI / 6)) // a stitch every 6 px
    const loop = .9 + .1 * Math.sin(y * Math.PI / 4 + (Math.floor(x / 6) % 2) * Math.PI)
    let col
    const b = band(y)
    if (b === 0) col = [196, 30, 46]
    else if (b === 1) col = [236, 232, 222]
    else if (b === 2) {
      // eight-pointed stars on navy, every 48 px
      const cx = ((x % 48) - 24), cy = y - 88
      const star = (Math.abs(cx) < 3 && Math.abs(cy) < 18) || (Math.abs(cy) < 3 && Math.abs(cx) < 18) || (Math.abs(Math.abs(cx) - Math.abs(cy)) < 3 && Math.abs(cx) < 12)
      const dots = (x % 12 < 4 && (y - 70) % 30 < 3)
      col = star ? [236, 232, 222] : dots ? [244, 196, 48] : [24, 40, 92]
    } else col = [196, 30, 46]
    const k = rib * loop * (.92 + .08 * noise2(x * .5, y * .5, 3))
    return [col[0] * k, col[1] * k, col[2] * k]
  })
  return tex(c, { repeat: true })
}

// cotton fleece for a hoodie: a heathered grey with a fine knit
export function fleeceTexture(base = [128, 132, 140]) {
  const W = 256, H = 256, [c, g] = canvas(W, H)
  paint(c, g, (x, y) => {
    const knit = .93 + .07 * Math.abs(Math.sin(x * Math.PI / 3))
    const heather = .86 + .2 * noise2(x * .9, y * .25, 21) + .06 * noise2(x * .1, y * .1, 4)
    const k = knit * heather
    return [base[0] * k, base[1] * k, base[2] * k]
  })
  return tex(c, { repeat: true })
}

// a quilted puffer jacket: horizontal baffles with stitched seams and a sheen
export function quiltTexture(base = [34, 74, 66]) {
  const W = 256, H = 256, [c, g] = canvas(W, H)
  paint(c, g, (x, y) => {
    const v = (y % 42) / 42, puff = Math.sin(v * Math.PI) ** .6
    const seam = v < .04 || v > .96 ? .45 : 1
    const stitch = (v < .06 || v > .94) && x % 8 < 4 ? .7 : 1
    const k = (.55 + .55 * puff) * seam * stitch * (.96 + .04 * noise2(x * .3, y * .3, 9))
    return [base[0] * k, base[1] * k, base[2] * k]
  })
  return tex(c, { repeat: true })
}

// pleated vinyl for the seats: vertical rolls with a slight sheen
export function pleatTexture(base = [40, 30, 28]) {
  const W = 256, H = 64, [c, g] = canvas(W, H)
  paint(c, g, (x, y) => {
    const v = (x % 32) / 32, k = (.6 + .45 * Math.sin(v * Math.PI) ** .5) * (v < .05 || v > .95 ? .5 : 1) * (.95 + .05 * noise2(x * .4, y * .4, 2))
    return [base[0] * k, base[1] * k, base[2] * k]
  })
  return tex(c, { repeat: true })
}

// the grille: a black egg-crate behind chrome surround
export function grilleTexture() {
  const W = 512, H = 128, [c, g] = canvas(W, H)
  paint(c, g, (x, y) => {
    const bar = (x % 16 < 3) || (y % 12 < 3)
    const v = bar ? 92 + (x % 16 === 1 ? 50 : 0) : 10
    return [v, v, v + 4]
  })
  return tex(c, { repeat: true })
}

// a number plate: the old Finnish style, black with silver letters
export function plateTexture(text = 'TJU-69') {
  const W = 512, H = 128, [c, g] = canvas(W, H)
  g.fillStyle = '#16181c'; g.fillRect(0, 0, W, H)
  g.strokeStyle = '#c8ccd0'; g.lineWidth = 8; g.strokeRect(8, 8, W - 16, H - 16)
  g.fillStyle = '#d8dce0'; g.font = 'bold 92px "Rubik", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text, W / 2, H / 2 + 4)
  return tex(c)
}

// a gauge face: speedometer (km/h) or tachometer (rpm x 1000), white on black with a redline arc
export function gaugeTexture(kind) {
  const S = 512, [c, g] = canvas(S, S), cx = S / 2, cy = S / 2
  g.fillStyle = '#0b0d0e'; g.beginPath(); g.arc(cx, cy, S / 2, 0, 7); g.fill()
  const max = kind === 'tach' ? 8 : 220, step = kind === 'tach' ? 1 : 20, a0 = Math.PI * .75, a1 = Math.PI * 2.25
  const ang = v => a0 + (a1 - a0) * v / max
  if (kind === 'tach') { g.strokeStyle = '#d42a2a'; g.lineWidth = 22; g.beginPath(); g.arc(cx, cy, S / 2 - 40, ang(5.5), ang(8)); g.stroke() }
  g.strokeStyle = '#e8f6ee'; g.fillStyle = '#e8f6ee'
  for (let v = 0; v <= max; v += step / 2) {
    const a = ang(v), major = v % step === 0, r0 = S / 2 - (major ? 70 : 52), r1 = S / 2 - 30
    g.lineWidth = major ? 7 : 3
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke()
    if (major) {
      g.font = 'bold 40px "Rubik", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText(String(v), cx + Math.cos(a) * (S / 2 - 108), cy + Math.sin(a) * (S / 2 - 108))
    }
  }
  g.font = '28px "Rubik", Arial, sans-serif'; g.fillStyle = '#9fb8a8'
  g.fillText(kind === 'tach' ? 'RPM x1000' : 'km/h', cx, cy + 110)
  return tex(c)
}

// the white siding of window frames and corner boards is geometry; this is the red-ochre board cladding
export function boardsTexture(base = [142, 38, 30]) {
  const W = 256, H = 256, [c, g] = canvas(W, H)
  paint(c, g, (x, y) => {
    const v = (x % 32) / 32
    const k = (v < .06 ? .62 : 1) * (.9 + .1 * noise2(x * .05, y * .5, 4)) * (.94 + .06 * noise2(x * .6, y * .02, 8))
    return [base[0] * k, base[1] * k, base[2] * k]
  })
  return tex(c, { repeat: true })
}

// the tyre's sidewall and tread: rubber with blocks
export function treadTexture() {
  const W = 512, H = 64, [c, g] = canvas(W, H)
  paint(c, g, (x, y) => {
    const block = (x % 24 < 18) && Math.abs(y - 32 + ((Math.floor(x / 24) % 2) * 8 - 4)) < 24 && (y % 32 > 3)
    const v = block ? 34 : 18
    return [v, v, v + 2]
  })
  return tex(c, { repeat: true })
}

// a soft disc for glows and snowflakes
export function glowTexture(size = 128, hard = .0) {
  const [c, g] = canvas(size, size)
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(hard + .15, 'rgba(255,255,255,.55)'); gr.addColorStop(.5, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, size, size)
  return tex(c, { srgb: false })
}

// the low beam's pattern, projected by the headlights' spot lights: wide and even, a sharp upper cut-off that kicks up
// on the right (the verge side in right-hand traffic)
export function beamTexture() {
  const S = 256, [c, g] = canvas(S, S)
  paint(c, g, (x, y) => {
    const u = x / S * 2 - 1, v = 1 - y / S * 2 // v up
    const cut = (u > .05 ? Math.min(.18, (u - .05) * .5) : 0) + .02
    const below = 1 / (1 + Math.exp((v - cut) * 60))
    const r = Math.hypot(u * .62, (v + .25) * 1.25)
    const fall = Math.max(0, 1 - r) ** .7
    const k = Math.min(1, below * fall * 1.25 + fall * .05) * 255
    return [k, k * .97, k * .9]
  })
  return tex(c)
}
