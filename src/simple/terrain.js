// The simplified map's ground (issue #136): the board in square chunks, each a mesh as fine as its distance from the
// camera needs (a unit between points close by, eight far off), cut and filled to the roads (ground.js), with the
// import's ground picture on it; and the sea, one sheet at y = 0.
import * as THREE from 'three'
import { chunkLod, CHUNK } from './lod.js'

// the mesh of chunk (ci, cj) with points `q` units apart: (CHUNK / q + 1)^2 points, and a skirt round its edge that hangs
// down so no gap shows against a coarser neighbour
function chunkGeometry(ci, cj, q, yAt, rect, tex) {
  const n = CHUNK / q + 1, pos = [], uv = [], idx = [], nor = []
  const X = i => Math.min(rect.x1, ci * CHUNK + i * q), Z = j => Math.min(rect.z1, cj * CHUNK + j * q)
  // (heights one point beyond the edge too, so the normals are the same on both sides of a seam)
  const m = n + 2, H = new Float32Array(m * m)
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) H[j * m + i] = yAt(ci * CHUNK + (i - 1) * q, cj * CHUNK + (j - 1) * q)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = X(i), z = Z(j), k = (j + 1) * m + i + 1
    pos.push(x, x === ci * CHUNK + i * q && z === cj * CHUNK + j * q ? H[k] : yAt(x, z), z); uv.push((x - tex.x0) / tex.w, 1 - (z - tex.z0) / tex.h)
    const nx = H[k - 1] - H[k + 1], nz = H[k - m] - H[k + m], l = Math.hypot(nx, 2 * q, nz)
    nor.push(nx / l, 2 * q / l, nz / l)
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1) }
  // the skirt: each edge's points again, lower
  const drop = 1.5 + q
  const edge = (ks) => {
    const o = pos.length / 3
    for (const k of ks) { pos.push(pos[k * 3], pos[k * 3 + 1] - drop, pos[k * 3 + 2]); uv.push(uv[k * 2], uv[k * 2 + 1]); nor.push(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]) }
    for (let m = 0; m < ks.length - 1; m++) idx.push(ks[m], o + m, ks[m + 1], ks[m + 1], o + m, o + m + 1)
  }
  const row = j => Array.from({ length: n }, (_, i) => j * n + i), col = i => Array.from({ length: n }, (_, j) => j * n + i)
  edge(row(0)); edge(row(n - 1).reverse()); edge(col(0).reverse()); edge(col(n - 1))
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setIndex(idx)
  return g
}

// a little noise in the ground's colour close up, so a pixel of the picture (a unit) does not show as a flat square
function detailed(mat, tex) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.uniforms.mapPx = { value: new THREE.Vector2(1 / tex.w, -1 / tex.h) }
    sh.fragmentShader = 'varying vec3 vW;\nuniform vec2 mapPx;\nfloat hh(vec2 p){ p = mod(p, 289.0); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }\n' +
      sh.fragmentShader.replace('#include <map_fragment>', `
      // (the picture looked up a little off its place, by noise, so the edges between kinds wander instead of stepping)
      vec2 wob = vec2(vn(vW.xz * .9) - .5, vn(vW.xz * .9 + 17.3) - .5) * 1.1 + vec2(vn(vW.xz * 2.3) - .5, vn(vW.xz * 2.3 + 5.7) - .5) * .25;
      vec4 sampledDiffuseColor = texture2D(map, vMapUv + wob * mapPx);
      diffuseColor *= sampledDiffuseColor;
      float nz = vn(vW.xz * 1.7) * .5 + vn(vW.xz * .43) * .35 + vn(vW.xz * .09) * .45;
      diffuseColor.rgb *= .86 + nz * .2;`)
  }
  return mat
}

// rect: the board; tex: { image, x0, z0, w, h } the ground picture; yAt(x, z): the ground as drawn
export function createTerrain(scene, { rect, tex, yAt, low = false }) {
  const t = new THREE.Texture(tex.image)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.needsUpdate = true
  const mat = detailed(new THREE.MeshStandardMaterial({ map: t, roughness: .96, metalness: 0 }), tex)
  const group = new THREE.Group()
  group.name = 'ground'
  scene.add(group)
  const ci0 = Math.floor(rect.x0 / CHUNK), cj0 = Math.floor(rect.z0 / CHUNK), ci1 = Math.ceil(rect.x1 / CHUNK) - 1, cj1 = Math.ceil(rect.z1 / CHUNK) - 1
  const chunks = new Map() // key -> { mesh, q }
  const geoms = new Map() // key:q -> geometry (kept for going back)
  let queue = []
  const geometryOf = (ci, cj, q) => {
    const k = ci + ',' + cj + ':' + q
    if (!geoms.has(k)) geoms.set(k, chunkGeometry(ci, cj, q, (x, z) => yAt(Math.max(rect.x0, x), Math.max(rect.z0, z)), rect, tex))
    return geoms.get(k)
  }
  function show(ci, cj, q) {
    const k = ci + ',' + cj, c = chunks.get(k)
    if (c && c.q === q) return
    const g = geometryOf(ci, cj, q)
    if (c) { c.mesh.geometry = g; c.q = q; return }
    const m = new THREE.Mesh(g, mat)
    m.receiveShadow = true
    m.name = 'chunk ' + k
    group.add(m)
    chunks.set(k, { mesh: m, q })
  }
  // the first view: everything coarse at once
  for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) show(ci, cj, 8)

  // the sea
  const water = new THREE.Mesh(new THREE.PlaneGeometry(rect.x1 - rect.x0, rect.z1 - rect.z0).rotateX(-Math.PI / 2).translate((rect.x0 + rect.x1) / 2, 0, (rect.z0 + rect.z1) / 2),
    new THREE.MeshStandardMaterial({ color: 0x2c86a0, roughness: .12, metalness: .05, transparent: true, opacity: .8 }))
  water.name = 'sea'
  water.receiveShadow = true
  scene.add(water)

  let last = null
  return {
    group, water, chunks,
    // call every frame with the camera's place: each chunk at the detail its distance asks for, a few rebuilt a frame
    update(cam) {
      if (!last || Math.hypot(cam.x - last.x, cam.y - last.y, cam.z - last.z) > 12) {
        last = { x: cam.x, y: cam.y, z: cam.z }
        queue = []
        for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
          const q = chunkLod(ci, cj, cam, low), c = chunks.get(ci + ',' + cj)
          if (!c || c.q !== q) queue.push({ ci, cj, q, d: Math.hypot((ci + .5) * CHUNK - cam.x, (cj + .5) * CHUNK - cam.z) })
        }
        queue.sort((a, b) => a.d - b.d)
        // (geometries far from use are let go)
        if (geoms.size > 900) for (const [k, g] of geoms) { const [cc, q] = k.split(':'); if (chunks.get(cc)?.q !== +q) { g.dispose(); geoms.delete(k) } }
      }
      for (let n = 0; n < 3 && queue.length; n++) { const { ci, cj, q } = queue.shift(); show(ci, cj, q) }
      return queue.length
    },
  }
}
