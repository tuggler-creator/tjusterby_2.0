// Forests, rocks, boats and gulls.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BOARD, rng, smooth, clamp, inPoly } from './geo.js'
import { part, merge, box, cyl, cone, MAT, mesh, instanced } from './kit.js'

export const wind = { value: 0 }
function swaying(mat) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = wind
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  float ph = instanceMatrix[3].x * .071 + instanceMatrix[3].z * .053;
  float k = max(position.y - 1.2, 0.0);
  transformed.x += sin(uTime * 1.3 + ph) * .05 * k;
  transformed.z += cos(uTime * 1.05 + ph * 1.3) * .035 * k;
#endif`)
  }
  return mat
}

// no two trees closer than TREE_GAP, trunk to trunk: room(x, z) tests a spot against those taken, take(t) takes one
export const TREE_GAP = 3
function spacing(gap = TREE_GAP) {
  const grid = new Map(), key = (i, j) => i * 100003 + j
  return {
    room(x, z) {
      const i = Math.floor(x / gap), j = Math.floor(z / gap)
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const t of grid.get(key(a, b)) ?? []) if (Math.hypot(t.x - x, t.z - z) < gap) return false
      return true
    },
    take(t) { const k = key(Math.floor(t.x / gap), Math.floor(t.z / gap)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); return t },
  }
}

// Where the forests are (also used to darken the ground under them)
export function planTrees(L) {
  const r = rng(17), trees = [], clusters = [], gap = spacing()
  // the signs stay in view: [x, z, radius] with no trees
  const clear = [...L.signs.map(g => [g.x, g.z, 10]), ...L.map.clear]
  const ok = (x, z) => x > BOARD.x0 + 3 && x < BOARD.x1 - 3 && z > BOARD.z0 + 3 && z < BOARD.z1 - 3 &&
    L.sdf(x, z) > 3 && L.riverD(x, z) > 8 && !L.builtUp(x, z) && L.roadD(x, z) > 2.5 && L.railD(x, z) > 9 && !L.nearSite(x, z, 4) && !L.inField(x, z, 2)
  const add = (x, z, isl) => {
    const t = r()
    const kind = isl ? (t < .6 ? 1 : 0) : t < .52 ? 0 : t < .74 ? 1 : 2 // 0 spruce, 1 pine, 2 birch
    const s = r.range(.75, 1.3), a = r() * 6.28
    // not in front of a sign (checked after the dice, so the rest of the forest stays where it was)
    if (!clear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr) && !(L.haulD(x, z) < 9) && gap.room(x, z)) trees.push(gap.take({ x, z, kind, s, a }))
  }
  // forest wherever the real map has no farmland (and on the islands)
  for (let i = 0; i < 900; i++) {
    const cx = r.range(BOARD.x0, BOARD.x1), cz = r.range(BOARD.z0, BOARD.z1), rad = r.range(14, 40), n = Math.round(rad * r.range(.7, 1.2))
    if (!ok(cx, cz) || L.farm(cx, cz)) continue
    clusters.push([cx, cz, rad])
    for (let j = 0; j < n; j++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d
      if (ok(x, z) && !L.farm(x, z)) add(x, z, L.sdf(x, z) < 30 && r() < .5)
    }
  }
  // lone trees in the meadows and along field edges
  for (let i = 0; i < 1000; i++) {
    const x = r.range(BOARD.x0, BOARD.x1), z = r.range(BOARD.z0, BOARD.z1)
    if (ok(x, z)) add(x, z)
  }
  // hand-placed woods (the map's `woods`: [x, z, radius]), denser than the random forest. Planted last, so the
  // forest elsewhere stays where it was
  for (const [cx, cz, rad] of L.map.woods || []) {
    clusters.push([cx, cz, rad])
    for (let j = 0, n = Math.round(rad * 2.6); j < n; j++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d
      if (ok(x, z)) add(x, z)
    }
  }
  return { trees, clusters }
}

const _o = new THREE.Object3D(), _c = new THREE.Color()
const treeGeos = () => [
  mergeGeometries([cone(2.7, 4.6, 8).translate(0, 1.1, 0), cone(2.1, 3.9, 8).translate(0, 3.2, 0), cone(1.35, 3.2, 8).translate(0, 5.3, 0)]),
  mergeGeometries([new THREE.IcosahedronGeometry(2.3, 0).scale(1, .62, 1).translate(0, 6.6, 0), new THREE.IcosahedronGeometry(1.6, 0).scale(1, .6, 1).translate(.9, 7.6, .4)]),
  new THREE.IcosahedronGeometry(2.2, 1).scale(1, 1.3, 1).translate(0, 5, 0),
]

// The forest round Hindhår, and on the airport plot (where L.builtUp keeps the ordinary forest out) standing until
// the first airport step (p_air0) fells it. setCut(p): p from 0 (standing) to 1 (all felled), each tree in turn tips over and
// is gone, leaving a stump; the stumps and log piles stay until the earthworks (hide()).
// polys: the whole forest round Hindhår; only the trees on the plot (plot.local gives runway coordinates) are felled.
// others: the trees already planted round it, to keep clear of
export function buildAirForest(L, scene, plot, polys, others = []) {
  const r = rng(61), trees = [], gap = spacing()
  for (const t of others) gap.take(t)
  const onPlot = (x, z) => { const [u, v] = plot.local(x, z); return u >= plot.u0 && u <= plot.u1 && v >= plot.v0 && v <= plot.v1 }
  const xs = polys.flat().map(p => p[0]), zs = polys.flat().map(p => p[1])
  for (let x0 = Math.min(...xs); x0 <= Math.max(...xs); x0 += 5.2) for (let z0 = Math.min(...zs); z0 <= Math.max(...zs); z0 += 5.2) {
    const x = x0 + r.range(-2, 2), z = z0 + r.range(-2, 2), p = onPlot(x, z)
    if (!(p || polys.some(P => inPoly(x, z, P)))) continue
    if (L.roadD(x, z) < 4 || L.isWater(x, z) || r() < .1 || x < BOARD.x0 + 3 || z < BOARD.z0 + 3 || (!p && L.haulD(x, z) < 9)) continue
    if (!p && (L.inField(x, z) || L.keepOut(x, z, 3) || L.railD(x, z) < 9 || L.riverD(x, z) < 8 || (L.builtUp(x, z) && !L.nearSite(x, z)))) continue
    const t = r(), kind = t < .55 ? 0 : t < .8 ? 1 : 2, [u] = plot.local(x, z)
    // order: when in the felling it falls (west to east across the plot); the rest never does
    const t2 = { x, z, kind, s: r.range(.75, 1.25), a: r() * 6.3, fall: r() * 6.3, order: p ? (u - plot.u0) / (plot.u1 - plot.u0) * .7 + r() * .3 : 9, y: L.height(x, z) - .2 }
    if (gap.room(x, z)) trees.push(gap.take(t2))
  }
  const geos = treeGeos(), pal = [[0x2c5a34, 0x24502d, 0x356a3c], [0x3b6b3a, 0x46773f, 0x355f33], [0x7fae4f, 0x8fbb5a, 0x6f9f45]]
  const trunkH = [1.6, 6.2, 3.8], trunkR = [.36, .3, .24]
  const g = new THREE.Group(), byKind = [[], [], []]
  for (const t of trees) byKind[t.kind].push(t)
  const ims = byKind.map((list, k) => {
    const im = new THREE.InstancedMesh(geos[k], swaying(new THREE.MeshStandardMaterial({ roughness: .9, flatShading: true })), Math.max(1, list.length))
    list.forEach((t, i) => im.setColorAt(i, _c.setHex(r.pick(pal[k]))))
    im.castShadow = im.receiveShadow = true; g.add(im); return im
  })
  const trunks = new THREE.InstancedMesh(cyl(.7, 1, 1, 6), new THREE.MeshStandardMaterial({ roughness: 1 }), trees.length)
  trees.forEach((t, i) => trunks.setColorAt(i, _c.setHex(t.kind === 2 ? 0xe8e6de : t.kind === 1 ? 0x8a5a3a : 0x5b4330)))
  trunks.castShadow = true; g.add(trunks)
  // stumps, and log piles here and there
  const stumps = [], logs = []
  for (const t of trees) if (t.order < 9) stumps.push({ x: t.x, y: t.y + .1, z: t.z, sx: trunkR[t.kind] * t.s * 1.3, sy: .7, sz: trunkR[t.kind] * t.s * 1.3, color: 0xb08a5c })
  for (let i = 0; i < 14; i++) {
    const [x, z] = plot.at(r.range(plot.u0 + 10, plot.u1 - 10), r.range(plot.v0 + 10, plot.v1 - 10)), y = L.height(x, z), a = r() * 3
    for (let k = 0; k < 6; k++) logs.push({ x: x + Math.cos(a + 1.57) * ((k % 3) - 1) * .9, y: y + .45 + Math.floor(k / 3) * .8, z: z + Math.sin(a + 1.57) * ((k % 3) - 1) * .9, rx: Math.PI / 2, rz: -a + Math.PI / 2, sx: .45, sy: 7, sz: .45, color: r.pick([0x8a6a48, 0x9b7650, 0x7a5c3e]) })
  }
  const rest = new THREE.Group()
  rest.add(instanced(cyl(1, 1, 1, 7), new THREE.MeshStandardMaterial({ roughness: 1 }), stumps), instanced(new THREE.CylinderGeometry(1, 1, 1, 7), new THREE.MeshStandardMaterial({ roughness: 1 }), logs))
  rest.visible = false
  scene.add(g, rest)
  const idx = byKind.map(list => list.map(t => trees.indexOf(t)))
  let cut = -1
  function setCut(p) {
    if (p === cut) return
    cut = p
    byKind.forEach((list, k) => list.forEach((t, i) => {
      // this tree's own fall: it tips over in the felling direction, then lies there a moment and is gone
      const f = clamp((p - t.order * .85) / .15, 0, 1), tip = smooth(0, .6, f) * 1.5, gone = f >= 1
      _o.position.set(t.x, t.y, t.z)
      _o.rotation.set(Math.sin(t.fall) * tip, t.a, Math.cos(t.fall) * tip)
      const s = gone ? 0 : t.s
      _o.scale.set(s, s, s); _o.updateMatrix(); ims[k].setMatrixAt(i, _o.matrix)
      const j = idx[k][i]
      _o.position.set(t.x, t.y - .1, t.z)
      _o.scale.set(gone ? 0 : trunkR[k] * t.s, trunkH[k] * t.s + .3, gone ? 0 : trunkR[k] * t.s); _o.updateMatrix(); trunks.setMatrixAt(j, _o.matrix)
    }))
    ims.forEach(im => { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere() })
    trunks.instanceMatrix.needsUpdate = true; trunks.computeBoundingSphere()
    rest.visible = p > 0
  }
  setCut(0)
  // hide: the earthworks have begun (the felled trees are long gone, the stumps and log piles too)
  return { trees, setCut, hide(on) { rest.visible = !on && cut > 0 }, get cut() { return cut } }
}

export function buildTrees(L, plan, scene) {
  const spruce = mergeGeometries([cone(2.7, 4.6, 8).translate(0, 1.1, 0), cone(2.1, 3.9, 8).translate(0, 3.2, 0), cone(1.35, 3.2, 8).translate(0, 5.3, 0)])
  const pine = mergeGeometries([new THREE.IcosahedronGeometry(2.3, 0).scale(1, .62, 1).translate(0, 6.6, 0), new THREE.IcosahedronGeometry(1.6, 0).scale(1, .6, 1).translate(.9, 7.6, .4)])
  const birch = new THREE.IcosahedronGeometry(2.2, 1).scale(1, 1.3, 1).translate(0, 5, 0)
  const geos = [spruce, pine, birch]
  const pal = [[0x2c5a34, 0x24502d, 0x356a3c, 0x2f6038], [0x3b6b3a, 0x46773f, 0x355f33], [0x7fae4f, 0x8fbb5a, 0x6f9f45, 0x9cc062]]
  const trunkH = [1.6, 6.2, 3.8], trunkR = [.36, .3, .24]
  const r = rng(4)
  const byKind = [[], [], []]
  for (const t of plan.trees) byKind[t.kind].push(t)
  const out = []
  byKind.forEach((list, k) => {
    const mat = swaying(new THREE.MeshStandardMaterial({ roughness: .9, flatShading: true }))
    const im = new THREE.InstancedMesh(geos[k], mat, list.length)
    list.forEach((t, i) => {
      _o.position.set(t.x, L.height(t.x, t.z) - .2, t.z)
      _o.rotation.set(0, t.a, 0)
      t.sy = t.s * r.range(.85, 1.2)
      _o.scale.set(t.s * r.range(.9, 1.1), t.sy, t.s * r.range(.9, 1.1))
      _o.updateMatrix()
      im.setMatrixAt(i, _o.matrix)
      im.setColorAt(i, _c.setHex(r.pick(pal[k])).offsetHSL(0, 0, r.range(-.03, .03)))
    })
    im.castShadow = im.receiveShadow = true
    scene.add(im)
    out.push(im)
  })
  // trunks for every tree in one mesh
  const trunk = new THREE.InstancedMesh(cyl(.7, 1, 1, 6), new THREE.MeshStandardMaterial({ roughness: 1 }), plan.trees.length)
  plan.trees.forEach((t, i) => {
    _o.position.set(t.x, L.height(t.x, t.z) - .3, t.z)
    _o.rotation.set(0, 0, 0)
    _o.scale.set(trunkR[t.kind] * t.s, trunkH[t.kind] * t.sy + .3, trunkR[t.kind] * t.s)
    _o.updateMatrix()
    trunk.setMatrixAt(i, _o.matrix)
    trunk.setColorAt(i, _c.setHex(t.kind === 2 ? 0xe8e6de : t.kind === 1 ? 0x8a5a3a : 0x5b4330))
  })
  trunk.castShadow = true
  scene.add(trunk)

  // boulders along the shore and in the woods
  const rocks = [], rr = rng(31)
  for (let i = 0; i < 2600 && rocks.length < 260; i++) {
    const x = rr.range(BOARD.x0 + 4, BOARD.x1 - 4), z = rr.range(BOARD.z0 + 4, BOARD.z1 - 4), sd = L.sdf(x, z)
    const shore = sd > -3 && sd < 5, woods = sd > 8 && rr() < .1
    if (!(shore || woods) || L.roadD(x, z) < 3 || L.railD(x, z) < 8 || L.builtUp(x, z) || L.nearSite(x, z) || L.inField(x, z)) continue
    rocks.push({ x, z, s: rr.range(.6, shore ? 2.2 : 1.4), a: rr() * 6, sq: rr.range(.5, .8) })
  }
  const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x8d8e89, roughness: .95, flatShading: true }), rocks.length)
  rocks.forEach((k, i) => {
    _o.position.set(k.x, L.height(k.x, k.z) + k.s * .2, k.z)
    _o.rotation.set(k.a, k.a * 1.7, 0)
    _o.scale.set(k.s, k.s * k.sq, k.s * 1.1)
    _o.updateMatrix()
    rockMesh.setMatrixAt(i, _o.matrix)
    rockMesh.setColorAt(i, _c.setHex(rr.pick([0x8d8e89, 0x9a9690, 0x7d7f7c, 0xa39c8f])))
  })
  rockMesh.castShadow = rockMesh.receiveShadow = true
  scene.add(rockMesh)
  return out
}

// ---------- boats ----------
function sailboat(color) {
  const g = merge([
    part(box(7, 1.3, 2.4), color, { y: -.3 }),
    part(cone(1.2, 2.4, 4), color, { x: 3.5, rz: -Math.PI / 2, y: .35, sz: .9 }),
    part(box(3, .8, 1.8), 0xf4f1ea, { x: -.6, y: 1 }),
    part(cyl(.1, .1, 11, 5), 0xdddddd, { x: .8, y: 1 }),
  ])
  const sail = new THREE.BufferGeometry()
  sail.setAttribute('position', new THREE.Float32BufferAttribute([.9, 1.8, 0, .9, 11.5, 0, -3, 1.8, 0, 1.1, 1.8, 0, 4.4, 1.6, 0, 1.1, 10.6, 0], 3))
  sail.computeVertexNormals()
  const grp = new THREE.Group()
  grp.add(mesh(g))
  const sm = new THREE.Mesh(sail, new THREE.MeshStandardMaterial({ color: 0xfbfaf4, side: THREE.DoubleSide, roughness: .8 }))
  sm.castShadow = true
  grp.add(sm)
  return grp
}
function motorboat() {
  return mesh(merge([
    part(box(6, 1.2, 2.4), 0xf4f4f2, { y: -.4 }),
    part(cone(1.2, 2, 4), 0xf4f4f2, { x: 3, rz: -Math.PI / 2, y: .2 }),
    part(box(2.2, 1.1, 1.9), 0x2b5d8a, { x: -.4, y: .8 }),
    part(box(1.4, .7, 1.7), 0x9fd3ea, { x: .4, y: 1.1 }),
  ]))
}
export function buildBoats(L, scene) {
  const r = rng(77), boats = []
  // find loops that stay in deep enough water
  // loops in open water: the fjords and the sea in the south
  const tries = []
  for (let i = 0; i < 600 && tries.length < 30; i++) {
    const x = r.range(BOARD.x0 + 40, BOARD.x1 - 40), z = r.range(200, BOARD.z1 - 30)
    if (L.sdf(x, z) < -20 && tries.every(([px, pz]) => Math.hypot(px - x, pz - z) > 70)) tries.push([x, z])
  }
  for (const [cx, cz] of tries) {
    if (boats.length >= 11) break
    const rx = r.range(18, 40), rz = r.range(10, 26), rot = r() * 3
    let ok = true
    for (let a = 0; a < 6.28; a += .3) {
      const x = cx + Math.cos(a) * rx * Math.cos(rot) - Math.sin(a) * rz * Math.sin(rot), z = cz + Math.cos(a) * rx * Math.sin(rot) + Math.sin(a) * rz * Math.cos(rot)
      if (L.sdf(x, z) > -8 || x < BOARD.x0 + 8 || x > BOARD.x1 - 8 || z > BOARD.z1 - 8) { ok = false; break }
    }
    if (!ok) continue
    const sail = boats.length % 3 !== 2
    const obj = sail ? sailboat(r.pick([0xf4f1ea, 0x2b5d8a, 0xc8312a, 0x1f3a2e])) : motorboat()
    scene.add(obj)
    boats.push({ obj, cx, cz, rx, rz, rot, w: r.range(.025, .05) * (r() < .5 ? -1 : 1), ph: r() * 6, sail })
  }
  // wake sprites are skipped; a gentle bob is enough at this scale
  const p = new THREE.Vector3()
  // blocked(x, z): paperclips; a boat that sails into them is stuck there, listing
  const update = (t, blocked = null) => {
    for (const b of boats) {
      if (!blocked) b.stuck = false
      if (b.stuck) continue
      if (blocked?.(b.obj.position.x, b.obj.position.z)) { b.stuck = true; b.obj.rotation.x += .35; b.obj.rotation.z += .2; continue }
      const a = b.ph + t * b.w, c = Math.cos(b.rot), s = Math.sin(b.rot)
      const u = Math.cos(a) * b.rx, v = Math.sin(a) * b.rz
      const du = -Math.sin(a) * b.rx * Math.sign(b.w), dv = Math.cos(a) * b.rz * Math.sign(b.w)
      p.set(b.cx + u * c - v * s, Math.sin(t * 1.3 + b.ph) * .15, b.cz + u * s + v * c)
      b.obj.position.copy(p)
      const dx = du * c - dv * s, dz = du * s + dv * c
      b.obj.rotation.set((b.sail ? .12 : 0) * Math.sign(b.w) + Math.sin(t * 1.1 + b.ph) * .04, -Math.atan2(dz, dx), Math.sin(t * .9 + b.ph) * .03, 'YXZ')
    }
  }
  update.objects = boats.map(b => b.obj)
  return update
}

// ---------- gulls ----------
export function buildGulls(scene) {
  const wingGeo = new THREE.BufferGeometry()
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([.5, 0, 0, -.5, 0, 0, -.4, 0, 3], 3))
  wingGeo.computeVertexNormals()
  const mat = new THREE.MeshStandardMaterial({ color: 0xf5f5f2, side: THREE.DoubleSide, roughness: .8 })
  const r = rng(5), gulls = []
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group()
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.35, 1.4, 2, 6).rotateZ(Math.PI / 2), mat)
    const L = new THREE.Mesh(wingGeo, mat), R = new THREE.Mesh(wingGeo, mat)
    R.scale.z = -1
    g.add(body, L, R)
    g.scale.setScalar(1.1)
    scene.add(g)
    gulls.push({ g, L, R, cx: r.range(330, 1000), cz: r.range(380, 840), rad: r.range(30, 90), y: r.range(26, 60), w: r.range(.12, .25) * (r() < .5 ? -1 : 1), ph: r() * 6 })
  }
  return function update(t) {
    for (const k of gulls) {
      const a = k.ph + t * k.w
      k.g.position.set(k.cx + Math.cos(a) * k.rad, k.y + Math.sin(t * .5 + k.ph) * 3, k.cz + Math.sin(a) * k.rad)
      const s = Math.sign(k.w)
      k.g.rotation.set(s * .3, -Math.atan2(Math.cos(a) * s, -Math.sin(a) * s), 0, 'YXZ')
      const f = Math.sin(t * 7 + k.ph * 3) * .5
      k.L.rotation.x = f; k.R.rotation.x = -f
    }
  }
}
