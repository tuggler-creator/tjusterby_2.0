// The simplified map's lakes and rivers drawn (issue #136): one sheet of water over every pixel the import gave a level
// (water.bin: the water and a pixel round it, Int16 hundredths of a unit, -32768 where there is none), each corner at
// the mean level of the pixels round it, so a river steps down its valley as the elevation model has it.
import * as THREE from 'three'

export const NONE = -32768

// the sheet's points and triangles: { pos: [x, y, z, …], idx: [...] } (no three.js in it)
export function waterSheet(levels, w, h, x0, z0) {
  const corner = new Map(), pos = [], idx = []
  const at = (i, j) => {
    const key = j * (w + 1) + i
    let v = corner.get(key)
    if (v !== undefined) return v
    let s = 0, n = 0
    for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) {
      if (a < 0 || b < 0 || a >= w || b >= h) continue
      const l = levels[b * w + a]
      if (l !== NONE) { s += l; n++ }
    }
    v = pos.length / 3
    pos.push(x0 + i, s / n / 100, z0 + j)
    corner.set(key, v)
    return v
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (levels[j * w + i] === NONE) continue
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1)
    idx.push(a, c, b, b, c, d)
  }
  return { pos, idx }
}

export function buildWater(scene, levels, { w, h, x0, z0 }, material) {
  const { pos, idx } = waterSheet(levels, w, h, x0, z0), g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, material)
  m.name = 'lakes and rivers'
  m.receiveShadow = true
  scene.add(m)
  return m
}
