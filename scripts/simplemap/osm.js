// OpenStreetMap for the simplified map (issue #136): the elements the realistic-scale import cached
// (scripts/.osm-cache/<board>/, fetched by `bun scripts/osm-import.js <board>`), read back without duplicates.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function cachedElements(dir) {
  if (!existsSync(dir) || !readdirSync(dir).some(f => f.endsWith('.json'))) throw new Error(`no OpenStreetMap cache in ${dir}: run bun scripts/osm-import.js first`)
  const seen = new Set(), out = []
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) for (const e of JSON.parse(readFileSync(join(dir, f), 'utf8')).elements) {
    const k = e.type[0] + e.id
    if (!seen.has(k)) { seen.add(k); out.push(e) }
  }
  return out
}
// the ways with highway tags as { id, nodes, pts, tags }, pts by project(lat, lon)
export function roadWays(elements, project) {
  return elements.filter(e => e.type === 'way' && e.tags?.highway && e.geometry?.length === e.nodes?.length && e.nodes.length > 1)
    .map(e => ({ id: e.id, nodes: e.nodes, tags: e.tags, pts: e.geometry.map(g => project(g.lat, g.lon)) }))
}
