// The simplified map's trees and houses drawn (issue #136): the game's own models (src/assets/nature/tree.js,
// src/assets/buildings/house.js). The trees of the chunks round the point looked at only (forest.js plants them),
// each kind one instanced mesh refilled as the view moves; the houses all at once.
import * as THREE from 'three'
import { crownGeos, crownMat, LEAVES, trunkGeo, TRUNK_H, TRUNK_R, BARK } from '../assets/nature/tree.js'
import { houseMats, bodyGeo, bodyMats, roofGeo, roofMat, chimneyGeo, chimneyMat } from '../assets/buildings/house.js'
import { instanced } from '../world/kit.js'
import { CHUNK } from './lod.js'
import { plantChunk } from './forest.js'

const _o = new THREE.Object3D(), _c = new THREE.Color()
// trees are drawn this far round the point looked at (units, at most), and no more than MAX of them
const MAX = 60000

export function createForest(scene, { yAt, plant, low = false }) {
  const geos = crownGeos(), cap = low ? MAX / 2 : MAX
  const crowns = geos.map(g => { const im = new THREE.InstancedMesh(g, crownMat(), cap); im.count = 0; im.castShadow = im.receiveShadow = true; im.frustumCulled = false; scene.add(im); return im })
  const trunks = new THREE.InstancedMesh(trunkGeo(), new THREE.MeshStandardMaterial({ roughness: 1 }), cap)
  trunks.count = 0; trunks.castShadow = true; trunks.frustumCulled = false; scene.add(trunks)
  const plans = new Map()
  // a chunk's trees as matrices and colours, made once
  function planOf(ci, cj) {
    const key = ci + ',' + cj
    if (plans.has(key)) return plans.get(key)
    const trees = plant(ci, cj), p = trees.map((t, n) => {
      const y = yAt(t.x, t.z), sy = t.s * (.85 + ((n * 37) % 35) / 100)
      _o.position.set(t.x, y - .2, t.z); _o.rotation.set(0, t.a, 0); _o.scale.set(t.s, sy, t.s); _o.updateMatrix()
      const crown = _o.matrix.clone()
      _o.position.set(t.x, y - .3, t.z); _o.rotation.set(0, 0, 0); _o.scale.set(TRUNK_R[t.kind] * t.s, TRUNK_H[t.kind] * sy + .3, TRUNK_R[t.kind] * t.s); _o.updateMatrix()
      const pal = LEAVES[t.kind]
      return { kind: t.kind, crown, trunk: _o.matrix.clone(), leaf: pal[n % pal.length] }
    })
    plans.set(key, p)
    if (plans.size > 1500) plans.delete(plans.keys().next().value)
    return p
  }
  let last = null, shown = ''
  return {
    crowns, trunks,
    get count() { return trunks.count },
    // target: the point looked at, dist: the camera's distance from it
    update(target, dist) {
      const R = Math.min(low ? 420 : 700, 260 + dist * 1.1)
      if (last && Math.hypot(target.x - last.x, target.z - last.z) < 24 && Math.abs(R - last.R) < 40) return
      last = { x: target.x, z: target.z, R }
      const list = []
      for (let cj = Math.floor((target.z - R) / CHUNK); cj <= Math.floor((target.z + R) / CHUNK); cj++) for (let ci = Math.floor((target.x - R) / CHUNK); ci <= Math.floor((target.x + R) / CHUNK); ci++) {
        const d = Math.hypot((ci + .5) * CHUNK - target.x, (cj + .5) * CHUNK - target.z)
        if (d < R) list.push([d, ci, cj])
      }
      list.sort((a, b) => a[0] - b[0])
      const key = list.map(l => l[1] + ',' + l[2]).join(';')
      if (key === shown) return
      shown = key
      const n = [0, 0, 0]
      let m = 0
      for (const [, ci, cj] of list) for (const t of planOf(ci, cj)) {
        if (m >= cap) break
        const im = crowns[t.kind]
        im.setMatrixAt(n[t.kind], t.crown); im.setColorAt(n[t.kind], _c.setHex(t.leaf)); n[t.kind]++
        trunks.setMatrixAt(m, t.trunk); trunks.setColorAt(m, _c.setHex(BARK[t.kind])); m++
      }
      crowns.forEach((im, k) => { im.count = n[k]; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true })
      trunks.count = m; trunks.instanceMatrix.needsUpdate = true; if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true
    },
  }
}

// The houses ([{ kind, x, z, w, d, h, a, wall, roof, rh }], the import's houses.json): bodies by kind of wall, gable
// roofs on those with a roof colour, a chimney on some. Flat-roofed blocks have none.
export function buildHouses(scene, houses, yAt) {
  const { walls, flatRoof } = houseMats(), unit = bodyGeo(), g = new THREE.Group()
  g.name = 'houses'
  for (const h of houses) h.y = yAt(h.x, h.z)
  for (const [k, mat] of Object.entries(walls)) {
    const items = houses.filter(h => h.kind === k)
    if (items.length) g.add(instanced(unit, bodyMats(mat, flatRoof), items.map(h => ({ x: h.x, y: h.y - 1.4, z: h.z, ry: h.a, sx: h.w, sy: h.h + 1.4, sz: h.d, color: h.wall }))))
  }
  const roofed = houses.filter(h => h.roof >= 0)
  g.add(instanced(roofGeo(), roofMat(), roofed.map(h => ({ x: h.x, y: h.y + h.h, z: h.z, ry: h.a, sx: h.w, sy: h.rh > 0 ? h.rh : h.d * .55, sz: h.d, color: h.roof }))))
  const ch = roofed.filter((h, i) => h.kind !== 'barn' && i % 3 === 0)
  g.add(instanced(chimneyGeo(), chimneyMat(), ch.map(h => {
    const c = Math.cos(h.a), s = Math.sin(h.a), u = h.w * .25, v = h.d * .18
    return { x: h.x + u * c + v * s, y: h.y + h.h + .14, z: h.z - u * s + v * c, ry: h.a, sx: .63, sy: (h.rh > 0 ? h.rh : h.d * .55) * .9 + .42, sz: .63 }
  })))
  scene.add(g)
  return g
}
