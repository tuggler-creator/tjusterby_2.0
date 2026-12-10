// The simplified map's landmarks drawn (issue #136): the game's own models (src/assets/buildings/) where the import
// found the real ones (places.json: sites, tanks). The place names are drawn by the old board's overlay (overlay.js).
import * as THREE from 'three'
import { cathedral } from '../assets/buildings/cathedral.js'
import { kungsportenStores } from '../assets/buildings/kungsporten.js'
import { tankGeo, tankMat, lidGeo, lidMat, TANK_WHITES, processUnits, flareStack, flame, FLARE_H, chimney } from '../assets/buildings/refinery.js'
import { instanced } from '../world/kit.js'
import { ROAD_UP } from './ground.js'

// sites: { name: [x, z, a] } (a: rotation.y, its front towards the nearest road); tanks: [{ x, z, r, h }]
export function buildPlaces(scene, { sites, tanks }, yAt) {
  const g = new THREE.Group()
  g.name = 'places'
  const put = (m, [x, z, a]) => { m.position.set(x, yAt(x, z), z); m.rotation.y = a; g.add(m); return m }
  if (sites.cathedral) put(cathedral(), sites.cathedral)
  if (sites.kungsporten) put(kungsportenStores({ ground: ROAD_UP }), sites.kungsporten)
  if (sites.refinery) {
    const [x, z, a] = sites.refinery, c = Math.cos(a), s = Math.sin(a), at = (u, v) => [x + u * c + v * s, z - u * s + v * c, a]
    put(processUnits(), sites.refinery)
    const f = put(flareStack(), at(-34, 6)), { outer, inner } = flame()
    outer.position.copy(f.position).y += FLARE_H; inner.position.copy(outer.position)
    g.add(outer, inner)
    put(chimney(), at(26, -8))
  }
  const T = tanks.map((t, i) => ({ ...t, y: yAt(t.x, t.z), color: TANK_WHITES[i % TANK_WHITES.length] }))
  g.add(instanced(tankGeo(), tankMat(), T.map(t => ({ x: t.x, y: t.y - .5, z: t.z, sx: t.r, sz: t.r, sy: t.h + .5, color: t.color }))))
  g.add(instanced(lidGeo(), lidMat(), T.map(t => ({ x: t.x, y: t.y + t.h, z: t.z, sx: t.r * 1.02, sz: t.r * 1.02, sy: .6, color: 0xc7cdd1 }))))
  scene.add(g)
  return g
}
