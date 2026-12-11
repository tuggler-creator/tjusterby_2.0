// The ground under the game's places on the simplified map (src/simple/level.js): each place's footprint levelled flat,
// cut into a slope rather than built up on it, the shore left as it is.
import { test, expect, describe } from 'bun:test'
import { levelPads, padsOf, padBlend, PAD_GROUP } from '../src/simple/level.js'

describe('levelling the places', () => {
  // (a slope rising 1 in 4 along x)
  const slope = (x, z) => x / 4
  test('a place on a slope stands on flat ground, cut in low, easing back to the slope beyond', () => {
    const { height, pads } = levelPads(slope, [{ x: 0, z: 0, r: 20, key: 'a' }])
    const h = pads[0].h
    for (const [u, v] of [[-19, 0], [19, 0], [0, 19], [10, -10], [0, 0]]) expect(height(u, v)).toBeCloseTo(h, 6)
    // (low on its ground: below the middle's, never under the lowest)
    expect(h).toBeLessThan(slope(0, 0))
    expect(h).toBeGreaterThanOrEqual(slope(-20, 0))
    // (beyond its blend the slope as it was)
    const far = 20 + padBlend(20) + .1
    expect(height(far, 0)).toBe(slope(far, 0))
    expect(height(-far, 0)).toBe(slope(-far, 0))
  })
  test("a place's parts share one height", () => {
    const { height } = levelPads(slope, [{ x: 0, z: 0, r: 8, key: 'bar' }, { x: 30, z: 0, r: 5, key: 'bar' }])
    expect(height(0, 0)).toBeCloseTo(height(30, 0), 6)
    expect(PAD_GROUP.barScreen).toBe('bar')
  })
  test('water keeps its own ground and counts for nothing', () => {
    const water = x => x > 10
    const { height, pads } = levelPads(slope, [{ x: 0, z: 0, r: 20, key: 'a' }], { water })
    expect(height(15, 0)).toBe(slope(15, 0))
    // (the height from the dry part alone)
    expect(pads[0].h).toBeLessThanOrEqual(slope(10, 0))
  })
  test('the pads for the places: each part of each place, the empty ones left out', () => {
    const game = { snigel: [10, 20], football: [[0, 0], [5, 30]], barScreen: [40, 40], tj: [0, 0], air: [1, 1] }
    const pads = padsOf(game, { snigel: 24, football: 22, tj: 0 })
    expect(pads.map(p => p.key)).toEqual(['snigel', 'football', 'football', 'bar'])
    expect(pads[0]).toMatchObject({ x: 10, z: 20, r: 24 })
  })
})
