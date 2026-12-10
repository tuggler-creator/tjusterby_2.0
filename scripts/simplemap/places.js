// The simplified map's named places (issue #136): the old board's place names (src/data.js LABELS) found where they
// really are in OpenStreetMap, and the game's landmarks (the cathedral, Kungsporten's stores, Sköldvik's refinery) on
// their real spots. No IO.
import { LABELS } from '../../src/data.js'
import { rng } from '../../src/world/geo.js'
import { footprint } from './houses.js'

const nameOf = t => t?.['name:sv'] || t?.name
const centre = e => {
  if (e.type === 'node') return [e.lat, e.lon]
  const g = e.geometry?.filter(Boolean) ?? []
  if (!g.length) return e.bounds ? [(e.bounds.minlat + e.bounds.maxlat) / 2, (e.bounds.minlon + e.bounds.maxlon) / 2] : null
  return [g.reduce((s, p) => s + p.lat, 0) / g.length, g.reduce((s, p) => s + p.lon, 0) / g.length]
}

// The labels: [text, x, z, class, anchor] as overlay.js draws them (src/world/overlay.js: a 'sub' just under a 'big'
// one is its Finnish name). Each old label whose place OpenStreetMap knows (a place node, or an island or bay by
// name), at its real spot; the direction signs and those it does not know are left out.
export function placeLabels(elements, project, inBoard) {
  const byName = new Map()
  // (a place node first, then anything else of that name)
  for (const e of elements) {
    const n = nameOf(e.tags)
    if (!n || e.tags.highway) continue
    const rank = e.tags.place ? 0 : e.tags.natural || e.tags.landuse ? 1 : 2, had = byName.get(n)
    if (!had || rank < had.rank) byName.set(n, { e, rank })
  }
  const out = []
  for (const [text, , , cls, anchor] of LABELS) {
    if (cls === 'sub' || cls === 'dir') continue
    const hit = byName.get(text)
    if (!hit) continue
    const c = centre(hit.e)
    if (!c) continue
    const [x, z] = project(...c)
    if (!inBoard(x, z)) continue
    out.push([text, +x.toFixed(1), +z.toFixed(1), cls, 'middle'])
    // the Finnish name under the big ones
    const fi = hit.e.tags.name
    if (cls === 'big' && fi && fi !== text) out.push([fi, +x.toFixed(1), +(z + 12).toFixed(1), 'sub', 'middle'])
  }
  return out
}

// a named area's centre, in units (the first element with that name that has a shape), or null
export function centreOf(elements, name, project) {
  for (const e of elements) if (nameOf(e.tags) === name || e.tags?.name === name) { const c = centre(e); if (c) return project(...c) }
  return null
}

// The refinery's tanks: the real storage tanks (the tiles' buildings of kind storage_tank, metres) each as one of the
// game's (radius 4.2 to 6.6 units), those that would overlap a bigger one left out. [{ x, z, r, h }]
export function refineryTanks(buildings, { inBoard = () => true, ok = () => true, seed = 3 } = {}) {
  const r = rng(seed), out = []
  const cand = buildings.filter(b => b.kind === 'storage_tank').map(b => footprint(b.pts)).filter(f => f && f.area > 150 && inBoard(f.x, f.z) && ok(f.x, f.z))
  cand.sort((a, b) => b.area - a.area)
  for (const f of cand) {
    const rad = Math.min(6.6, Math.max(4.2, Math.sqrt(f.area / Math.PI) / 8 * 2.4))
    if (out.some(t => Math.hypot(t.x - f.x, t.z - f.z) < t.r + rad + 2)) continue
    out.push({ x: +f.x.toFixed(2), z: +f.z.toFixed(2), r: +rad.toFixed(2), h: +r.range(4.5, 7.5).toFixed(2) })
  }
  return out
}
