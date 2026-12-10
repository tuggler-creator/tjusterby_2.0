// The intro cinematic's logic: the road, the car's drive, the cameras, the sky and the engine sound.
import { test, expect, describe } from 'bun:test'
import { makeRoad, LANE } from '../lib/road.js'
import { T, carS, carV, rpm, gear, hour, DRIVE, CRUISE, snowfall, titleAlpha, studioAlpha, studioScale, fade, DRIVER, throttle, clouds, trailStart, FLASH_AT, flash } from '../lib/timeline.js'
import { carPose, camera, listener, CAR } from '../lib/shots.js'
import { sunAltAz, starDir, darkness, LAT } from '../lib/astro.js'
import { synth, rms } from '../lib/v8.js'
import { sceneSound, sfxEvents } from '../lib/soundscape.js'
import { renderSfx } from '../lib/sfx.js'

const road = makeRoad()

describe('road', () => {
  test('no bend is tighter than a country road allows', () => {
    for (let s = 40; s < road.length - 40; s += 2) expect(Math.abs(road.at(s).curv)).toBeLessThan(1 / 140)
  })
  test('side is positive to the left of travel (the field) and negative on the cliff side', () => {
    const s = 500, [lx, , lz] = road.point(s, 20), [rx, , rz] = road.point(s, -20)
    expect(road.nearest(lx, lz).side).toBeCloseTo(20, 0)
    expect(road.nearest(rx, rz).side).toBeCloseTo(-20, 0)
    expect(Math.abs(road.nearest(lx, lz).s - s)).toBeLessThan(2)
  })
})

describe('the drive', () => {
  test('he cruises under the 80 sign until after he taps play', () => {
    for (let t = 0; t < T.floor; t += .25) expect(carV(t)).toBeCloseTo(CRUISE, 5)
    expect(CRUISE * 3.6).toBeLessThan(80)
  })
  test('flooring it kicks down a gear, winds the engine up and the car pulls away', () => {
    expect(gear(T.floor - .05)).toBe(2)
    expect(gear(T.floor + .3)).toBe(1)
    expect(rpm(T.floor + 1)).toBeGreaterThan(rpm(T.floor - .1) + 900)
    expect(carV(T.floor + 4)).toBeGreaterThan(CRUISE * 1.3)
    // it shifts up again before the redline
    let top = 0
    for (let t = 0; t < T.end; t += .01) top = Math.max(top, rpm(t))
    expect(top).toBeLessThan(DRIVE.redline)
    expect(gear(T.shotC)).toBe(2)
  })
  test('the car stays in its lane and on the road', () => {
    for (let t = 0; t < T.lapse; t += .25) {
      const p = carPose(road, t), n = road.nearest(p.pos[0], p.pos[2])
      expect(Math.abs(n.side + LANE)).toBeLessThan(.4)
      expect(carS(t)).toBeLessThan(road.length - 50)
    }
  })
})

describe('the cameras', () => {
  test('the opening shot sees the car pass close by, from off the road', () => {
    let closest = Infinity
    for (let t = 0; t < T.shotB; t += .05) {
      const c = camera(road, t), p = carPose(road, t).pos
      closest = Math.min(closest, Math.hypot(c.pos[0] - p[0], c.pos[2] - p[2]))
      expect(road.nearest(c.pos[0], c.pos[2]).side).toBeGreaterThan(5) // never on the tarmac
    }
    expect(closest).toBeLessThan(14)
  })
  test('the interior shot stays inside the car', () => {
    for (let t = T.shotB; t < T.shotC; t += .1) {
      const c = camera(road, t)
      expect(c.local).toBe(true)
      expect(Math.abs(c.pos[0])).toBeLessThan(1.6)
      expect(Math.abs(c.pos[2])).toBeLessThan(CAR.width / 2 - .2)
      expect(c.pos[1]).toBeLessThan(1.28)
    }
  })
  test('the last shot ends looking up at the northern sky', () => {
    const c = camera(road, T.end), d = [c.look[0] - c.pos[0], c.look[1] - c.pos[1], c.look[2] - c.pos[2]]
    const l = Math.hypot(...d)
    expect(Math.asin(d[1] / l) * 180 / Math.PI).toBeGreaterThan(20) // looking up
    expect(d[0] / l).toBeGreaterThan(.5) // and north
  })
})

describe('sky and time', () => {
  test('the sun stands due south at noon, low in a Finnish February', () => {
    const { alt, az } = sunAltAz(12)
    expect(az * 180 / Math.PI).toBeCloseTo(180, 0)
    expect(alt * 180 / Math.PI).toBeGreaterThan(10)
    expect(alt * 180 / Math.PI).toBeLessThan(22)
  })
  test('it is dusk at the start, and the time-lapse goes round once: night, then the next morning', () => {
    const a0 = sunAltAz(hour(0)).alt * 180 / Math.PI
    expect(a0).toBeLessThan(0); expect(a0).toBeGreaterThan(-6)
    let sawDay = false, sawNight = false
    for (let t = T.lapse; t < T.end; t += .1) { if (darkness(hour(t)) === 0) sawDay = true; if (darkness(hour(t)) === 1) sawNight = true }
    expect(sawDay && sawNight).toBe(true)
    expect(darkness(hour(T.end))).toBe(0)
    for (let t = 0; t < T.end; t += .1) expect(hour(t + .1)).toBeGreaterThanOrEqual(hour(t))
    // one day only: the sun rises once in the time-lapse
    let rises = 0
    for (let t = T.lapse; t < T.end; t += .02) if (sunAltAz(hour(t)).alt <= 0 && sunAltAz(hour(t + .02)).alt > 0) rises++
    expect(rises).toBe(1)
    expect(hour(T.end) - hour(0)).toBeLessThan(30)
  })
  test('the night is clear for the star trails, the day is cloudy, and they get about the same time', () => {
    let dark = 0, day = 0
    for (let t = T.lapse; t < T.end; t += .05) {
      const k = darkness(hour(t))
      if (k > .9) { expect(clouds(t)).toBeLessThan(.1); dark += .05 }
      if (k < .05 && hour(t) > 30 && fade(t) > .5) day += .05
    }
    expect(dark).toBeGreaterThan(3); expect(dark).toBeLessThan(5)
    expect(Math.abs(day - dark)).toBeLessThan(1.2)
    expect(clouds(T.end - 1)).toBeGreaterThan(.4) // more than the .3 of the earlier cut: crisp heaps racing by
    expect(hour(T.end) - hour(T.end - 1)).toBeGreaterThan(.2) // the clouds still racing as it fades
    expect(trailStart()).toBeLessThanOrEqual(hour(T.lapse))
  })
  test('the pole star stands at the latitude, and the stars turn round it', () => {
    const p = starDir(89.26 * Math.PI / 180, .66, 20)
    expect(Math.asin(p[1])).toBeCloseTo(LAT, 1)
    const a = starDir(.9, 1, 20), b = starDir(.9, 1, 23)
    expect(Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeGreaterThan(.1)
  })
  test('snow clears for the stars; the title shows and goes; the film fades in and out', () => {
    expect(snowfall(5)).toBeGreaterThan(.5)
    expect(snowfall(T.end - 1)).toBe(0)
    expect(titleAlpha((T.titleIn + T.titleOut) / 2 + .5)).toBe(1)
    expect(titleAlpha(T.titleOut + 1.45)).toBe(0)
    expect(fade(0)).toBe(0); expect(fade(10)).toBe(1); expect(fade(T.end)).toBeLessThan(.01)
  })
  test('he smiles only once the song starts, and taps play at that moment', () => {
    expect(DRIVER.smile(T.tap - .1)).toBe(0)
    expect(DRIVER.smile(T.tap + 1)).toBe(1)
    expect(DRIVER.thumb(T.tap - .1)).toBeGreaterThan(.8)
    expect(DRIVER.screen(T.tap - .1)).toBe(1)
    expect(DRIVER.screen(T.tap + .1)).toBe(2)
  })
  test('the song plays for about 0.4 s before he floors it', () => {
    expect(T.floor - T.tap).toBeCloseTo(.4, 5)
    expect(throttle(T.floor - .01)).toBeLessThan(.3)
    expect(throttle(T.floor + .4)).toBeGreaterThan(.9)
  })
  test('the phone screen shows the game first, then the player', () => {
    expect(DRIVER.screen(T.phoneUp + 1)).toBe(0)
    expect(DRIVER.screen(T.appSwitch + .1)).toBe(1)
    expect(T.phoneUp < T.appSwitch && T.appSwitch < T.tap).toBe(true)
  })
  test('he reaches for the phone before it moves, and after it, one hand on the wheel, the other on the shifter', () => {
    expect(DRIVER.lift(T.phoneUp + .6)).toBe(0) // still in its clip while his hand gets there
    expect(DRIVER.reach(T.phoneUp + .7)).toBe(1)
    expect(DRIVER.cruise(T.phoneDown + .5)).toBe(0)
    expect(DRIVER.cruise(T.shotC)).toBe(1)
  })
  test('the stars come soon after the title, and the studio card pops up over the day clouds after them', () => {
    let stars = 0, day = 0
    for (let t = T.lapse; t < T.end; t += .05) { const k = darkness(hour(t)); if (!stars && k > .9) stars = t; if (stars && !day && k < .05) day = t }
    // the stars wheel while the title is still up, so the chrome mirrors them
    expect(titleAlpha(stars + 1)).toBe(1)
    expect(T.studioIn).toBeGreaterThan(day)
    expect(clouds(T.studioIn)).toBeGreaterThan(.3)
    // it fades in and out, without a jump
    expect(studioAlpha(T.studioIn - .1)).toBe(0); expect(studioAlpha(T.studioIn + 1.5)).toBe(1); expect(studioAlpha(T.end - 1)).toBe(0)
    for (let t = T.studioIn; t < T.end; t += .05) expect(Math.abs(studioScale(t + .05) - studioScale(t))).toBeLessThan(.005)
    expect(titleAlpha(T.studioIn)).toBe(0)
  })
  test('the speed camera fires as the car races past it, far over the limit, while the shot still looks down the road', () => {
    expect(carV(FLASH_AT) * 3.6).toBeGreaterThan(110)
    expect(FLASH_AT).toBeGreaterThan(T.shotC); expect(FLASH_AT).toBeLessThan(T.tilt)
    expect(flash(FLASH_AT)).toBeCloseTo(1, 5); expect(flash(FLASH_AT - .2)).toBe(0); expect(flash(FLASH_AT + 1)).toBeLessThan(.001)
    expect(sfxEvents().some(e => e.kind === 'shutter' && e.t === FLASH_AT)).toBe(true)
  })
  test('the film is shorter than the first cut, but the title comes as long after the song starts', () => {
    expect(T.end).toBeLessThan(50)
    expect(T.titleIn - T.tap).toBeCloseTo(14.3, 5)
  })
})

describe('the engine sound', () => {
  const SR = 8000
  const scene = sceneSound(road)
  const [L] = synth(SR, T.shotC + 1, scene)
  const win = (a, b) => rms(L, Math.round(a * SR), Math.round(b * SR))
  test('the V8 grows louder as the car comes, but stays moderate', () => {
    expect(win(8, 9.3)).toBeGreaterThan(win(1, 2.5) * 1.4)
    let peak = 0
    for (let i = 0; i < T.shotB * SR; i++) peak = Math.max(peak, Math.abs(L[i]))
    expect(peak).toBeLessThan(.8)
  })
  test('it roars when he floors it', () => {
    expect(win(T.floor + .8, T.floor + 3)).toBeGreaterThan(win(T.tap - 3, T.tap - .2) * 1.5)
  })
  test('the microphone hears the car coming (Doppler up) and going (down)', () => {
    expect(listener(road, 6).doppler).toBeGreaterThan(1)
    expect(listener(road, T.shotC + 3).doppler).toBeLessThan(1)
  })
  test('the sound effects come at their moments and stay quiet', () => {
    const ev = sfxEvents()
    expect(ev.filter(e => e.kind === 'tap').length).toBe(3)
    expect(ev.some(e => e.kind === 'clunk' && Math.abs(e.t - T.floor - .1) < .01)).toBe(true)
    const [sl] = renderSfx(SR, T.end, ev)
    let peak = 0
    for (const x of sl) peak = Math.max(peak, Math.abs(x))
    expect(peak).toBeGreaterThan(.005); expect(peak).toBeLessThan(.4)
  })
  test('the synth is deterministic', () => {
    const [a] = synth(SR, 1, scene), [b] = synth(SR, 1, scene)
    expect(a).toEqual(b)
  })
})
