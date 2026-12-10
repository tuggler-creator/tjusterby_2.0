// Binds the synth to the cinematic: what the engine does and where the microphone is, moment by moment, and when
// each sound effect plays.
import { T, rpm, throttle, carV, gear, DRIVER, FADE_OUT, FLASH_AT } from './timeline.js'
import { listener } from './shots.js'
import { smooth } from './rand.js'
import { synth } from './v8.js'
import { renderSfx } from './sfx.js'

export const ENGINE_LEVEL = .72 // the V8 under everything else

export function sceneSound(road) {
  return t => {
    const l = listener(road, t)
    // the engine fades from hearing as the time-lapse takes over
    const away = 1 - smooth(T.lapse - 3, T.lapse, t)
    return {
      rpm: rpm(t), throttle: throttle(t), speed: carV(t),
      gain: ENGINE_LEVEL * l.gain * away * (l.inside ? .58 + .5 * smooth(T.floor, T.floor + 1.2, t) : 1),
      pan: l.pan, doppler: l.doppler, cutoff: l.inside ? 520 + 800 * throttle(t) : l.cutoff, inside: l.inside,
      wind: l.inside ? 0 : 1,
    }
  }
}

// the effects, in film time
export function sfxEvents() {
  const ev = []
  // the phone: out of its clip, two taps in the game, the swipe, play; back into its clip
  ev.push({ t: T.phoneUp + .72, kind: 'clip', gain: .05 })
  for (const a of DRIVER.taps) ev.push({ t: a - .06, kind: 'tap', gain: .12, pan: -.1 })
  for (const a of DRIVER.taps.slice(0, -1)) ev.push({ t: a, kind: 'blip', gain: .035, pan: -.1 })
  ev.push({ t: T.appSwitch - .3, kind: 'swipe', gain: .05, pan: -.1 })
  ev.push({ t: T.phoneDown + .85, kind: 'clip', gain: .07, pan: .1 })
  // the gearbox: the kickdown as he floors it, and the upshift
  ev.push({ t: T.floor + .1, kind: 'clunk', gain: .16 })
  for (let t = T.floor + .5; t < T.shotC; t += .01) if (gear(t) > gear(t - .01)) { ev.push({ t, kind: 'clunk', gain: .1 }); break }
  // the speed camera, just ahead on the right
  ev.push({ t: FLASH_AT, kind: 'shutter', gain: .06, pan: .4, far: .2 })
  // the cuts: out of the car, and into the time-lapse
  ev.push({ t: T.shotC - .5, kind: 'whoosh', gain: .05 }, { t: T.lapse - .6, kind: 'whoosh', gain: .06 })
  return ev
}

export function renderSound(road, sr, seconds = T.end) {
  const [L, R] = synth(sr, seconds, sceneSound(road))
  const [sl, sr2] = renderSfx(sr, seconds, sfxEvents())
  for (let i = 0; i < L.length; i++) { L[i] += sl[i]; R[i] += sr2[i] }
  return [L, R]
}
export { FADE_OUT }
