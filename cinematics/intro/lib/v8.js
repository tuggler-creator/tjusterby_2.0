// The soundtrack under the song, synthesised sample by sample: a cross-plane V8's burble, the tyres and the wind. Pure and deterministic: synth(sampleRate, seconds, scene) returns the same stereo buffers every
// time, so the live player and the offline render sound alike.
//
// A cross-plane V8 fires every 90° of crank, but each bank's exhaust gets its pulses at uneven intervals (firing order
// 1-8-4-3-6-5-7-2, odd cylinders on the left bank): that unevenness is the burble. Each pulse is a short decaying
// kick fed through the pipe's resonances, roughened with a little noise and soft-clipped harder under load.
import { rng } from './rand.js'

const BANK = [0, 1, 1, 0, 1, 0, 0, 1] // which bank fires in each of the cycle's eight slots

// a state-variable filter (Chamberlin), good enough for resonances below a quarter of the sample rate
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
const onePole = () => { let y = 0; return (x, f, sr) => { y += (1 - Math.exp(-2 * Math.PI * f / sr)) * (x - y); return y } }

// scene(t) -> { rpm, throttle, speed, gain, pan, doppler, cutoff, inside, wind }
export function synth(sr, seconds, scene) {
  const n = Math.ceil(sr * seconds), L = new Float32Array(n), R = new Float32Array(n)
  const rand = rng(1969)
  const noise = () => rand() * 2 - 1
  const res1 = svf(), res2 = svf(), res3 = svf(), rasp = svf(), intake = svf()
  const cabin = onePole(), cabinBoom = svf(), air = onePole(), air2 = onePole()
  const road1 = onePole(), road2 = onePole(), windA = onePole(), windB = svf(), windC = onePole()
  const slushF = svf(), dcL = onePole(), dcR = onePole()
  let cyc = 0, slot = 0, kick = [0, 0], kickAmp = [0, 0], hiss = 0, brown = 0
  // control values change slowly: read them every 64 samples and glide between
  const BLOCK = 64
  let cur = scene(0), nxt = cur
  const lerpKeys = ['rpm', 'throttle', 'speed', 'gain', 'pan', 'doppler', 'cutoff', 'inside', 'wind']
  const c = { ...cur }
  // the cabin's own short reflections: a tiny comb, only heard inside
  const dl = new Float32Array(2048); let dp = 0

  for (let i = 0; i < n; i++) {
    if (i % BLOCK === 0) { cur = nxt; nxt = scene((i + BLOCK) / sr) }
    const k = (i % BLOCK) / BLOCK
    for (const key of lerpKeys) c[key] = cur[key] + (nxt[key] - cur[key]) * k
    const t = i / sr

    // ---- the engine
    const rpm = c.rpm * c.doppler, load = c.throttle
    cyc += rpm / 120 / sr // engine cycles (two turns of the crank)
    const sNow = Math.floor(cyc * 8)
    if (sNow !== slot) {
      slot = sNow
      const b = BANK[((slot % 8) + 8) % 8]
      // pulse strength varies a little from fire to fire, more at idle-ish loads
      kickAmp[b] = (.55 + .45 * load) * (1 + (rand() - .5) * (.22 - .12 * load))
      kick[b] = 1
    }
    const decay = Math.exp(-1 / (sr * (.0028 + .0016 * (1 - load))))
    let ex = 0
    for (let b = 0; b < 2; b++) { ex += kick[b] * kickAmp[b] * (b ? .93 : 1); kick[b] *= decay }
    hiss = hiss * .985 + ex * .015
    // the pipes: a low body resonance, a mid bark that opens up with load, a muffler honk
    const fFire = rpm / 15 // firing frequency
    const body = res1(ex, Math.max(55, fFire * .5 + 38), .55, sr).lp
    const bark = res2(ex, 180 + 520 * load + fFire * .6, .9 - .4 * load, sr).bp
    const honk = res3(ex, 620 + 300 * load, 1.2, sr).bp
    const r = rasp(noise() * hiss * (1.2 + 3 * load), 2200 + 1200 * load, .7, sr).bp
    const ind = intake(noise() * (load * load) * (rpm / 5000) * (.6 + ex * .8), 420 + rpm * .12, .5, sr).bp
    let eng = body * 1.6 + bark * (.55 + .9 * load) + honk * .18 + r * .25 + ind * .35
    eng = Math.tanh(eng * (1.1 + 1.6 * load)) * (.55 + .5 * load)
    // a faint mechanical whine from the gearbox and the fan belt
    eng += .012 * Math.sin(2 * Math.PI * ((cyc * 2 * 3.1) % 1)) * (rpm / 3000)

    // what the listener hears of it: the cabin walls, or distance and air
    const inside = c.inside
    const muffled = cabin(eng, c.cutoff, sr)
    const boom = cabinBoom(eng, 72, .7, sr).bp * .6
    const far = air2(air(eng, c.cutoff, sr), c.cutoff * 1.4, sr)
    let e = inside * (muffled * 1.25 + boom) + (1 - inside) * far
    e *= c.gain

    // ---- tyres on packed snow: brown noise growing with speed; mostly heard inside
    brown = brown * .995 + noise() * .03
    const tyre = road2(road1(brown, 140 + c.speed * 9, sr), 600, sr) * (c.speed / 30) * .5 * inside
    // outside: the hiss of tyres through slush, swelling as the car passes the microphone
    const slush = slushF(noise(), 2600, .9, sr).bp * (c.speed / 30) * c.gain * .22 * (1 - inside)

    // ---- the wind: gusting hiss outside, a roar round the windscreen inside at speed
    const gust = .6 + .4 * Math.sin(t * .37) * Math.sin(t * .23 + 1)
    const wOut = windB(noise(), 380 + 220 * gust, .9, sr).bp * .05 * gust * c.wind
    const wIn = windA(noise(), 900, sr) * .04 * (c.speed / 35) ** 2 * inside
    const wLow = windC(noise(), 160, sr) * .25 * c.wind

    // the cabin's reflections thicken it a little
    const dry = e + tyre + wIn
    dl[dp] = dry
    const wet = dl[(dp + 2048 - 37) % 2048] * .22 + dl[(dp + 2048 - 83) % 2048] * .14
    dp = (dp + 1) % 2048
    const mono = dry + wet * inside
    const pl = Math.cos((c.pan + 1) * Math.PI / 4), pr = Math.sin((c.pan + 1) * Math.PI / 4)
    let l = mono * pl * 1.41 + wOut + wLow + slush * pl
    let rr = mono * pr * 1.41 + wOut * .9 + wLow + slush * pr
    // no DC: the kicks are one-sided
    l -= dcL(l, 12, sr); rr -= dcR(rr, 12, sr)
    L[i] = Math.tanh(l * .9); R[i] = Math.tanh(rr * .9)
  }
  return [L, R]
}

// loudness over a window, for tests and levels
export function rms(buf, from, to) {
  let s = 0
  for (let i = from; i < to; i++) s += buf[i] * buf[i]
  return Math.sqrt(s / Math.max(1, to - from))
}
