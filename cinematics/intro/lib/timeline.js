// The cinematic's clock: when each shot starts, how the car moves, its engine and gears, the driver's gestures, the
// time of day. All pure functions of t (seconds from the start), shared by the picture and the sound.
import { clamp, smooth } from './rand.js'

export const T = {
  shotA: 0, // the road at dusk, the car coming
  shotB: 9.4, // inside, behind the driver's shoulder
  phoneUp: 10.6, // he reaches for the phone in its clip on the dash
  appSwitch: 13.5, // he leaves the game for the music player
  tap: 14.8, // he taps play: the song starts and he smiles
  floor: 15.2, // he floors it, the song already playing
  phoneDown: 18.0, // the phone goes back into the clip; his hand to the shifter
  shotC: 21.8, // outside again: the car drives off, the camera tilts up
  tilt: 24.1, // the tilt to the sky begins
  titleIn: 29.1, // the first card, "Gupi Games Studio presents": 14.3 s after the song starts, as in the first cut
  titleOut: 40.3, // it stays through the star trails, catching their light
  studioIn: 43.3, // the second card, the game's name, fades in over the racing day clouds, after the stars

  lapse: 33.4, // the time-lapse, once round: evening, a clear night with the stars wheeling, the next morning; it
  // begins while the title is still fading
  lapseEnd: 49.6, // the clouds keep racing into the fade
  end: 49.6,
}
// the speed camera by the road fires as the car, far over the limit, races past it
export const FLASH_AT = 23.2
export function flash(t) {
  const k = t - FLASH_AT
  if (k < -.05) return 0
  return Math.exp(-((k / .025) ** 2)) + (k > 0 ? .35 * Math.exp(-k / .09) : 0)
}
export const FPS = 30
export const FRAMES = Math.round(T.end * FPS)

// the drivetrain: a big-block V8 with a three-speed automatic
export const DRIVE = {
  tyreR: .34,
  final: 3.08, // a long-legged highway axle: low revs
  gears: [2.48, 1.48, 1.0],
  idle: 680,
  redline: 5000,
  shiftUp: 4300,
}
const RPM_PER_MS = 60 * DRIVE.final / (2 * Math.PI * DRIVE.tyreR) // engine rpm per m/s in direct drive

export const CRUISE = 20 // m/s: 72 km/h, under the 80 sign
export const S0 = 290 // arc length at t = 0

// throttle position 0..1
export function throttle(t) {
  if (t < T.floor) return .22 + .03 * Math.sin(t * 1.3)
  return .22 + .78 * smooth(T.floor, T.floor + .35, t) - .55 * smooth(T.lapse - 4, T.lapse - 2, t)
}

// integrate the car once: speed, distance, gear and engine speed on a fine fixed step
const DT = 1 / 600
const N = Math.ceil((T.end + 1) / DT) + 1
const tab = { s: new Float64Array(N), v: new Float64Array(N), rpm: new Float64Array(N), gear: new Uint8Array(N), acc: new Float64Array(N) }
{
  let s = S0, v = CRUISE, gear = 2, rpm = v * RPM_PER_MS, shiftT = -1, kicked = false
  for (let i = 0; i < N; i++) {
    const t = i * DT, th = throttle(t)
    // kickdown when floored, upshift near the shift point
    if (!kicked && th > .6) { kicked = true; gear = 1; shiftT = t }
    if (gear < 2 && rpm > DRIVE.shiftUp) { gear++; shiftT = t }
    const ratio = DRIVE.gears[gear]
    // the torque converter lets the engine flare above the wheels' speed under load
    const slip = th * 380 * Math.exp(-v / 30) + th * 90
    const target = Math.max(DRIVE.idle, v * RPM_PER_MS * ratio + slip)
    const tau = t - shiftT < .35 ? .12 : .09
    rpm += (target - rpm) * (1 - Math.exp(-DT / tau))
    // thrust: torque curve over rpm, through the gear, minus drag; the snowy road limits the grip
    const torque = 0.6 + 0.4 * Math.sin(Math.PI * clamp((rpm - 800) / 4600)) // 0..1: a big-block's flat, low torque
    const shifting = t - shiftT < .25 && shiftT > 0 ? .45 : 1
    let a = th * torque * ratio * 4.1 * shifting - .0022 * v * v - .15
    if (t < T.floor) a = 0 // cruising: held steady
    a = Math.min(a, 6.2)
    v = Math.max(0, v + a * DT)
    s += v * DT
    tab.s[i] = s; tab.v[i] = v; tab.rpm[i] = rpm; tab.gear[i] = gear; tab.acc[i] = a
  }
}
const sample = (arr, t) => {
  const f = clamp(t / DT, 0, N - 1.001), i = Math.floor(f), k = f - i
  return arr[i] + (arr[i + 1] - arr[i]) * k
}
export const carS = t => sample(tab.s, t)
export const carV = t => sample(tab.v, t)
export const rpm = t => sample(tab.rpm, t)
export const accel = t => sample(tab.acc, t)
export const gear = t => tab.gear[Math.round(clamp(t / DT, 0, N - 1))]

// the rear end steps out a little on the snow when he floors it, and is caught
export function fishtail(t) {
  const k = t - T.floor - .25
  if (k < 0) return 0
  return .055 * Math.sin(k * 5.2) * Math.exp(-k * 1.25) * smooth(0, .2, k)
}

// the driver's gestures, each 0..1
const tapAt = [T.phoneUp + 2.0, T.phoneUp + 2.45] // two taps in the game before he leaves it
export const DRIVER = {
  // the right hand leaves the wheel for the phone in its clip
  reach: t => smooth(T.phoneUp, T.phoneUp + .7, t),
  // the phone, in his hand, from the clip up to where he can see it, and back into the clip later
  lift: t => smooth(T.phoneUp + .75, T.phoneUp + 1.6, t) * (1 - smooth(T.phoneDown, T.phoneDown + .9, t)),
  // then his hand settles on the shifter: one hand on the wheel, cruising
  cruise: t => smooth(T.phoneDown + .95, T.phoneDown + 1.7, t),
  look: t => smooth(T.phoneUp + .5, T.phoneUp + 1.4, t) * (1 - smooth(T.tap + .5, T.tap + 1.1, t)), // eyes on the phone
  // the thumb taps the game twice, swipes to the player, and presses play
  thumb: t => {
    let k = 0
    for (const a of [...tapAt, T.tap]) k = Math.max(k, smooth(a - .3, a - .05, t) * (1 - smooth(a + .05, a + .3, t)))
    const swipe = smooth(T.appSwitch - .35, T.appSwitch - .1, t) * (1 - smooth(T.appSwitch + .1, T.appSwitch + .35, t))
    return Math.max(k, swipe * .6)
  },
  taps: [...tapAt, T.tap],
  smile: t => smooth(T.tap, T.tap + .7, t),
  // the phone's screen: 0 the game, 1 the player, 2 playing
  screen: t => t < T.appSwitch ? 0 : t < T.tap ? 1 : 2,
}

// sun-time: hours (local solar time) through the cinematic; the time-lapse runs one day round in a few seconds
export const HOUR0 = 16.55
export const HOUR1 = 16.55 + 24 - 5.5 // ends at eleven the next morning
// the time-lapse's pace by the hour: the night goes by a little quicker, so the stars and the racing day clouds
// get about the same time on screen
const pace = h => (1 - .89 * smooth(19, 20.5, h) * (1 - smooth(28.5, 30, h))) * (1 - .45 * (1 - smooth(17.5, 19, h))) // dusk goes quickly too, to reach the stars soon
const H0 = HOUR0 + T.lapse * .0012 // where the drive's own slow clock has got to when the lapse begins
const STEPS = 2000, cost = new Float64Array(STEPS + 1)
const hAt = i => H0 + (HOUR1 - H0) * i / STEPS
for (let i = 1; i <= STEPS; i++) cost[i] = cost[i - 1] + pace(hAt(i - .5))
function hourOfCost(c) {
  let lo = 0, hi = STEPS
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cost[m] < c) lo = m; else hi = m }
  return hAt(lo + (c - cost[lo]) / Math.max(1e-9, cost[hi] - cost[lo]))
}
export function hour(t) {
  if (t < T.lapse) return HOUR0 + t * .0012
  const u = clamp((t - T.lapse) / (T.lapseEnd - T.lapse))
  // ease in, then full speed to the end: the clouds are still racing as the picture fades
  const e = (u < .08 ? u * u / .16 : u - .04) / .96
  return hourOfCost(e * cost[STEPS])
}

// how hard it snows (0..1): light snow through the drive, stopping as the time-lapse begins
export const snowfall = t => .65 * (1 - smooth(T.lapse - 1, T.lapse + 2, t))

// cloud cover 0..1: overcast with snow through the drive, clearing for the night's stars, a few clouds next morning
export function clouds(t) {
  if (t < T.lapse) return .63
  const h = hour(t)
  return .05 + .58 * (1 - smooth(T.lapse, T.lapse + 1.2, t)) + .45 * smooth(30, 31.5, h)
}

// the picture's fades: black at both ends; at the end the picture and the sound fade out together
export const FADE_OUT = 3
export function fade(t) {
  return smooth(0, 2, t) * (1 - smooth(T.end - FADE_OUT, T.end - .1, t))
}
// the second card (the game's name): fades in over the racing clouds, fades out just before the picture does
export function studioAlpha(t) { return smooth(T.studioIn, T.studioIn + 1.3, t) * (1 - smooth(T.end - 2.6, T.end - 1.2, t)) }
export function studioScale(t) { return 0.96 + .06 * smooth(T.studioIn, T.end, t) }
export function titleAlpha(t) { return smooth(T.titleIn, T.titleIn + 1.2, t) * (1 - smooth(T.titleOut, T.titleOut + 1.4, t)) }
// star trails: how many hours of rotation the "exposure" holds, and from when (the evening)
export const trailHours = t => t < T.lapse ? 0 : 9
export const TRAIL_FROM = HOUR0
export const trailStart = () => TRAIL_FROM
