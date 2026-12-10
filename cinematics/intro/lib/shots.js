// Where the car is, where the camera is and what the ears hear, at every moment: pure math over the road and the
// timeline, no three.js. Vectors are [x, y, z] arrays in world space (+x north, y up, +z east).
import { T, carS, carV, accel, fishtail, DRIVER } from './timeline.js'
import { LANE, roadY } from './road.js'
import { clamp, smooth, mix, noise1 } from './rand.js'

export const CAR = { wheelbase: 2.74, track: 1.52, length: 4.72, width: 1.88, height: 1.3, tyreR: .34 }

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const len = a => Math.hypot(a[0], a[1], a[2])
const norm = a => scale(a, 1 / (len(a) || 1))
const lerp3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const V = { add, sub, scale, len, norm, lerp3, dot }

// the car's pose at time t: position of the ground point under its centre, its yaw (radians, from +x towards +z),
// pitch (nose up positive), roll (right side down positive), the front wheels' steering angle, and its wheels' turn
export function carPose(road, t) {
  const s = carS(t), v = carV(t), p = road.at(s)
  const wander = .12 * noise1(t * .23, 9)
  const pos = road.point(s, -LANE + wander)
  // the grade along the road, sampled over the wheelbase
  const grade = (roadY(s + 1.4) - roadY(s - 1.4)) / 2.8
  const ft = fishtail(t)
  const yaw = Math.atan2(p.hz, p.hx) + ft
  const pitch = Math.atan(grade) + clamp(accel(t), -3, 6) * .0075
  const roll = -v * v * p.curv * .0035 + ft * .25 // leans out of the bend
  const steer = Math.atan(CAR.wheelbase * p.curv) - ft * 2.2 // into the bend, and catching the slide
  return { pos, yaw, pitch, roll, steer, s, v, spin: s / CAR.tyreR }
}

// car-local to world: x forward, y up, z right
export function carToWorld(pose, l) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw)
  // ignore pitch and roll for the camera rig: the interior rig adds them itself
  return [pose.pos[0] + l[0] * c - l[2] * s, pose.pos[1] + l[1], pose.pos[2] + l[0] * s + l[2] * c]
}

const shake = (t, amp, f = 1) => [noise1(t * 2.1 * f, 31) * amp, noise1(t * 2.7 * f, 32) * amp, noise1(t * 1.9 * f, 33) * amp]

// The three shots and the time-lapse. Returns { pos, look, fov, roll } in world space, or for the interior shot
// { local: true, pos, look } in the car's own frame (the renderer parents the camera to the car body so it rocks with it)
export function camera(road, t) {
  if (t < T.shotB) return shotA(road, t)
  if (t < T.shotC) return shotB(t)
  return shotC(road, t)
}

const A_S = 478 // the opening shot stands by a bend on the field side
function shotA(road, t) {
  const k = smooth(0, T.shotB, t)
  // a crane: high over the bank, sinking to eye level as the car arrives
  const base = road.point(A_S + 4 * k, 8.6 - 1.2 * k)
  const pos = add(base, [0, mix(9.5, 1.5, smooth(0, T.shotB, t)), 0])
  const car = carPose(road, t), carP = add(car.pos, [0, .75, 0])
  // the shot opens on the land: the field, the houses and the glow over the forest, then finds the car
  const land = road.point(300, 34, 6)
  const follow = smooth(.8, 5.2, t)
  const look = add(lerp3(land, carP, follow), shake(t, .05))
  return { pos: add(pos, shake(t + 4, .04)), look, fov: mix(44, 38, k), roll: 0, shot: 'A' }
}

// behind the driver's right shoulder, from the back seat
function shotB(t) {
  const lift = DRIVER.lift(t), look = DRIVER.look(t)
  const push = smooth(T.phoneUp + .5, T.phoneUp + 2.0, t) * (1 - smooth(T.tap + .3, T.tap + 2.2, t))
  const kick = smooth(T.floor + .1, T.floor + .5, t) * Math.exp(-Math.max(0, t - T.floor - .5) * .9) // pressed back by the pull
  const hand = shake(t, .006, 1.6)
  const pos = add([mix(-1.08, -.72, push) - kick * .06, mix(1.11, 1.13, push), mix(-.02, -.1, push)], hand)
  const ahead = [3.2, .98, -.18], phone = [-.15, 1.03, -.2]
  const lk = lerp3(ahead, phone, push * .92 * Math.max(lift, look))
  // as the song starts the camera swings forward past his shoulder to catch the grin from the passenger's side, holds
  // while he floors it, and drifts back to the rear seat for the road
  const arc = smooth(T.tap + .1, T.tap + 1.4, t) * (1 - smooth(T.tap + 3.7, T.tap + 5.2, t))
  const facePos = [-.06, 1.12, .1], face = [-.38, 1.1, -.38]
  const p2 = lerp3(pos, add(facePos, hand), arc), l2 = lerp3(lk, face, arc)
  return { local: true, pos: p2, look: add(l2, [0, kick * .04, 0]), fov: mix(mix(62, 42, push), 46, arc), roll: 0, shot: 'B' }
}

// outside again: the camera falls behind the car, which pulls away, then tilts up to the northern sky
function shotC(road, t) {
  const t0 = T.shotC, u = t - t0, v0 = carV(t0), tau = 2.6
  const camS = carS(t0) - 5.6 + v0 * tau * (1 - Math.exp(-u / tau))
  const rise = smooth(T.tilt, T.tilt + 6, t)
  const pos = road.point(camS, mix(-1.2, 2.6, smooth(0, 4, u)), mix(1.25, 4.2, rise) + .6 * smooth(T.lapse, T.end, t))
  const car = carPose(road, t), carP = add(car.pos, [0, .7, 0])
  const toCar = norm(sub(carP, pos))
  // the northern sky: the pole stands high, the camera settles a little below it so the treetops frame the trails
  const alt = 31 * Math.PI / 180, az = -27 * Math.PI / 180
  const sky = [Math.cos(alt) * Math.cos(az), Math.sin(alt), Math.cos(alt) * Math.sin(az)]
  const k = smooth(T.tilt, T.tilt + 5, t)
  const dir = norm(lerp3(toCar, sky, k))
  const look = add(pos, scale(dir, 50))
  return { pos: add(pos, shake(t, .02 * (1 - k))), look, fov: mix(50, 64, smooth(T.tilt, T.lapse, t)), roll: 0, shot: 'C' }
}

// what the microphone hears of the engine: gain, stereo pan (-1 left .. 1 right), Doppler factor, the cut-off of a
// low-pass (distance, or the cabin's walls) and whether we are inside
export function listener(road, t) {
  const pose = carPose(road, t)
  if (t >= T.shotB && t < T.shotC) return { gain: .62, pan: .1, doppler: 1, cutoff: 900, inside: 1, dist: 1.5 }
  const cam = camera(road, t), src = add(pose.pos, [0, .5, 0])
  // the exhaust is at the back of the car
  const back = [-Math.cos(pose.yaw) * 2.2, 0, -Math.sin(pose.yaw) * 2.2]
  const ex = add(src, back), d = Math.max(3, len(sub(ex, cam.pos)))
  // compressed with distance: louder as it comes, never too loud
  const gain = 1.15 * (1 / (1 + d / 22)) ** .7
  // radial speed of the car towards the camera
  const dt = .05, p1 = carPose(road, t + dt), c1 = camera(road, t + dt)
  const d1 = len(sub(add(add(p1.pos, [0, .5, 0]), [-Math.cos(p1.yaw) * 2.2, 0, -Math.sin(p1.yaw) * 2.2]), c1.pos))
  const radial = (d - d1) / dt // positive when coming closer
  const doppler = clamp(343 / (343 - radial), .85, 1.18)
  // pan from the angle in the camera's view
  const f = norm(sub(cam.look, cam.pos)), right = norm([-f[2], 0, f[0]])
  const pan = clamp(dot(norm(sub(ex, cam.pos)), right) * .8, -.8, .8)
  const cutoff = clamp(16000 / (1 + d / 60), 900, 14000)
  return { gain, pan, doppler, cutoff, inside: 0, dist: d }
}
