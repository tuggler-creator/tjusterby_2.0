// Short sound effects, synthesised: the thumb on the phone, the game's blips,
// the gearbox's clunks, the phone clicking into its clip, the whooshes at the cuts. Pure and deterministic, like the
// engine: renderSfx(sampleRate, seconds, events) returns stereo buffers.
import { rng } from './rand.js'

function svf() {
  let lp = 0, bp = 0
  return (x, f, q, sr) => {
    const F = 2 * Math.sin(Math.PI * Math.min(f, sr / 6) / sr)
    lp += F * bp
    const hp = x - lp - q * bp
    bp += F * hp
    return { lp, bp, hp }
  }
}
const env = (t, a, d) => t < 0 ? 0 : t < a ? t / a : Math.exp(-(t - a) / d)

// each voice: (t seconds since its start, noise source, its filters) -> sample; and how long it lasts
const VOICES = {
  // a fingertip on glass
  tap: { len: .05, make: () => { const f1 = svf(); return (t, n, sr) => f1(n, 3400, .5, sr).bp * env(t, .001, .005) + .3 * Math.sin(2 * Math.PI * 180 * t) * env(t, .001, .01) } },
  // the game's answer to a tap: two bright notes and a sparkle
  blip: { len: .3, make: () => (t, n) => {
    const f = t < .07 ? 988 : 1480
    const sq = Math.sign(Math.sin(2 * Math.PI * f * t)) * .35 + Math.sin(2 * Math.PI * f * t) * .65
    return sq * env(t % .07, .003, .04) * (t < .14 ? 1 : 0) + Math.sin(2 * Math.PI * 3951 * t) * env(t - .12, .002, .05) * .3
  } },
  // a swipe across the screen: a short rising hiss
  swipe: { len: .3, make: () => { const f1 = svf(); return (t, n, sr) => f1(n, 1200 + 5000 * t / .3, .7, sr).bp * Math.sin(Math.PI * Math.min(1, t / .3)) } },
  // the speed camera firing: a sharp electric snap with a faint whine as the flash discharges
  shutter: { len: .25, make: () => { const f1 = svf(); return (t, n, sr) => f1(n, 4200, .5, sr).bp * Math.exp(-t / .006) + Math.sin(2 * Math.PI * (5200 - 9000 * t) * t) * Math.exp(-t / .05) * .25 } },
  // the automatic's clunk as it changes gear
  clunk: { len: .3, make: () => { const f1 = svf(); return (t, n, sr) => Math.sin(2 * Math.PI * (70 - 30 * t) * t) * env(t, .004, .06) + f1(n, 900, .8, sr).bp * env(t, .001, .012) * .6 } },
  // the phone snapping into its clip on the dash
  clip: { len: .12, make: () => { const f1 = svf(); return (t, n, sr) => f1(n, 2200, .4, sr).bp * (env(t, .001, .006) + .7 * env(t - .045, .001, .005)) } },
  // air rushing past: the cuts and the start of the time-lapse
  whoosh: { len: 1.6, make: () => { const f1 = svf(); return (t, n, sr) => { const k = t / 1.6; return f1(n, 300 + 2600 * Math.sin(Math.PI * k), 1.1, sr).bp * Math.sin(Math.PI * k) ** 2 } } },
}

// events: [{ t, kind, gain, pan, far }]: far (0..1) dulls the sound with distance
export function renderSfx(sr, seconds, events) {
  const n = Math.ceil(sr * seconds), L = new Float32Array(n), R = new Float32Array(n)
  events.forEach((e, k) => {
    const v = VOICES[e.kind], play = v.make(), r = rng(1000 + k), lp = svf()
    const i0 = Math.round(e.t * sr), len = Math.ceil((v.len + .05) * sr)
    const pl = Math.cos(((e.pan ?? 0) + 1) * Math.PI / 4) * 1.41, pr = Math.sin(((e.pan ?? 0) + 1) * Math.PI / 4) * 1.41
    for (let j = 0; j < len && i0 + j < n; j++) {
      if (i0 + j < 0) continue
      let y = play(j / sr, r() * 2 - 1, sr) * (e.gain ?? .1)
      if (e.far) y = lp(y, 6000 - 5000 * e.far, .7, sr).lp
      L[i0 + j] += y * pl; R[i0 + j] += y * pr
    }
  })
  return [L, R]
}
export const SFX_KINDS = Object.keys(VOICES)
