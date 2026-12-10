// The simplified map's roads (issue #136): the import's road network (public/map/simple-<board>/roads.json) is the
// game's own (src/world/roadgraph.js), drawn by the game's own road layer (roadmesh.js) on a land made for this map.
// Drawn, each segment and node's meshes are merged by material into a few meshes per area of the board, as the board
// has far more roads than the old one.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { streets } from '../world/roadgraph.js'
import { createRoadLayer } from '../world/roadmesh.js'
import { roadLand } from './land.js'

const AREA = 384 // the merged meshes' squares, units

// each mesh's geometry in world space and without an index, merged with the others of its material and attributes in
// its square of the board; instanced meshes are kept as they are
export function bake(group) {
  const parts = new Map(), keep = []
  group.updateMatrixWorld(true)
  group.traverse(o => {
    if (!o.isMesh) return
    if (o.isInstancedMesh || !o.visible) { if (o.isInstancedMesh) keep.push(o); return }
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
    g.applyMatrix4(o.matrixWorld)
    if (!g.attributes.normal) g.computeVertexNormals()
    g.computeBoundingBox()
    const c = g.boundingBox.getCenter(new THREE.Vector3())
    const names = Object.keys(g.attributes).sort().join(',')
    for (const n of Object.keys(g.morphAttributes)) delete g.morphAttributes[n]
    const k = o.material.uuid + '|' + names + '|' + Math.floor(c.x / AREA) + ',' + Math.floor(c.z / AREA) + '|' + (o.castShadow ? 1 : 0)
    if (!parts.has(k)) parts.set(k, { mat: o.material, cast: o.castShadow, list: [] })
    parts.get(k).list.push(g)
  })
  const out = new THREE.Group()
  out.name = 'roads'
  for (const { mat, cast, list } of parts.values()) {
    const g = mergeGeometries(list)
    for (const q of list) q.dispose()
    if (!g) continue
    const m = new THREE.Mesh(g, mat)
    m.receiveShadow = true; m.castShadow = cast
    out.add(m)
  }
  for (const m of keep) { m.updateMatrixWorld(true); out.attach(m) }
  return out
}

// N: the network; ground: { at(x, z) natural ground }, water(x, z). Returns { L, group }
export function buildRoads(scene, N, { natural, water, wet }) {
  const list = streets(N)
  const L = roadLand(N, list, { natural, water, wet })
  const tmp = new THREE.Group()
  createRoadLayer(L, tmp)
  const group = bake(tmp)
  tmp.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.geometry.dispose() })
  scene.add(group)
  return { L, group }
}
