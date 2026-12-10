// Where the simplified map's trees stand (issue #136): planted chunk by chunk as the camera comes near, each chunk the
// same every time (its own seeded dice), dense where the ground picture is forest, a lone tree now and then in the
// open, none on the roads, in the water or on a house. No DOM, no three.js.
import { rng } from '../world/geo.js'
import { CHUNK } from './lod.js'

export const ALPHA_FOREST = 125, ALPHA_OPEN = 190
// a tree to every CELL by CELL square at most, jittered; how many of them grow in the forest and in the open
export const CELL = 4.2, IN_FOREST = .82, IN_OPEN = .012
// each kind's crown radius at scale 1 (tree.js crownGeos: spruce, pine, birch): a tree stands its crown and a little
// more off a road's edge, a bridge's too, so no branch reaches over the road
export const CROWN = [2.7, 2.3, 2.2]

// the houses as a lookup: free(x, z, r) is false where a tree of crown radius r would touch one
export function houseGrid(houses, C = 24) {
  const cells = new Map(), k = (i, j) => i * 100003 + j
  for (const h of houses) {
    const rad = Math.hypot(h.w, h.d) / 2, key = k(Math.floor(h.x / C), Math.floor(h.z / C))
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push([h.x, h.z, rad])
  }
  return {
    free(x, z, r) {
      for (let i = Math.floor(x / C) - 1; i <= Math.floor(x / C) + 1; i++) for (let j = Math.floor(z / C) - 1; j <= Math.floor(z / C) + 1; j++)
        for (const [hx, hz, hr] of cells.get(k(i, j)) ?? []) if (Math.hypot(hx - x, hz - z) < hr + r) return false
      return true
    },
  }
}

// The trees of chunk (ci, cj): [{ x, z, kind (0 spruce, 1 pine, 2 birch), s, a }]. kindAt(x, z): the ground picture's
// alpha there; roadD(x, z): how far off a road's edge; water(x, z); houses: houseGrid; rect: the board.
export function plantChunk(ci, cj, { kindAt, roadD, water, houses, rect }) {
  const r = rng(1 + ((ci * 7919 + cj * 104729) >>> 0) % 2147483000), out = []
  const n = Math.round(CHUNK / CELL)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ci * CHUNK + (i + .5 + r.range(-.4, .4)) * CELL, z = cj * CHUNK + (j + .5 + r.range(-.4, .4)) * CELL
    const t = r(), k = r(), s = r.range(.75, 1.3), a = r() * 6.28
    if (x < rect.x0 + 2 || z < rect.z0 + 2 || x > rect.x1 - 2 || z > rect.z1 - 2) continue
    const g = kindAt(x, z)
    if (g === ALPHA_FOREST ? t > IN_FOREST : g === ALPHA_OPEN ? t > IN_OPEN : true) continue
    const kind = k < .52 ? 0 : k < .74 ? 1 : 2
    if (roadD(x, z) < CROWN[kind] * s + 1 || water(x, z) || !houses.free(x, z, 3)) continue
    out.push({ x, z, kind, s, a })
  }
  return out
}
