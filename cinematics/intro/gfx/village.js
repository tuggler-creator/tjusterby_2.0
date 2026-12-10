// What people have put in the landscape: farmhouses with lit windows and smoking chimneys, a barn and a sauna, the
// signs, the snow poles along the road and the power line across the field.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng, noise2, smooth, mix } from '../lib/rand.js'
import { roadY, LANE } from '../lib/road.js'
import { carS, FLASH_AT, flash } from '../lib/timeline.js'
import { groundH } from './terrain.js'
import { FARMS, birches } from './forest.js'
import { boardsTexture, speedSign, elkSign, glowTexture } from './textures.js'

// a part: geometry placed, then merged per material
function put(g, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  g = g.index ? g.toNonIndexed() : g
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)))
}
const place = (o, p, r) => { o.position.set(...p); if (r) o.rotation.set(...r); return o }
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0)
const mergeOf = list => { list.forEach(g => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k) }); return mergeGeometries(list) }
function prism(w, d, h, over = 0) {
  // a gable roof's solid, ridge along x
  const W = w / 2 + over, D = d / 2 + over, s = new THREE.Shape()
  s.moveTo(-D, 0); s.lineTo(0, h); s.lineTo(D, 0); s.lineTo(-D, 0)
  const g = new THREE.ExtrudeGeometry(s, { depth: 2 * W, bevelEnabled: false })
  return g.translate(0, 0, -W).rotateY(Math.PI / 2)
}
// two roof slabs over a gable of wall depth d and ridge height rise, overhanging by over
function roofSlabs(w, d, rise, over, thick) {
  const a = Math.atan2(rise, d / 2), D = d / 2 + over, yE = -over * Math.tan(a), L = Math.hypot(D, rise - yE)
  return [1, -1].map(sd => put(new THREE.BoxGeometry(w + 2 * over, thick, L), { y: (rise + yE) / 2 + thick / 2 / Math.cos(a), z: sd * D / 2, rx: sd * a }))
}

const M = {}
function mats(env) {
  if (M.ready) return M
  M.ready = true
  M.red = new THREE.MeshStandardMaterial({ map: boardsTexture([138, 34, 28]), roughness: .85, envMap: env, envMapIntensity: .15 })
  M.yellow = new THREE.MeshStandardMaterial({ map: boardsTexture([206, 168, 82]), roughness: .85, envMap: env, envMapIntensity: .15 })
  M.log = new THREE.MeshStandardMaterial({ map: boardsTexture([74, 52, 38]), roughness: .9 })
  M.white = new THREE.MeshStandardMaterial({ color: 0xece8e0, roughness: .7 })
  M.roof = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: .6, metalness: .2 })
  M.snow = new THREE.MeshStandardMaterial({ color: 0xf2f6fc, roughness: .8 })
  M.brick = new THREE.MeshStandardMaterial({ color: 0x8c4436, roughness: .9 })
  M.window = new THREE.MeshStandardMaterial({ color: 0x1a1c22, emissive: 0xffb760, emissiveIntensity: 0, roughness: .2, metalness: .3 })
  M.dark = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: .8 })
  M.wood = new THREE.MeshStandardMaterial({ color: 0x5a4434, roughness: .9 })
  M.metal = new THREE.MeshStandardMaterial({ color: 0x9aa2aa, roughness: .35, metalness: .8 })
  return M
}

// a house: walls w (along its ridge) x d, wall height h, roof pitch rise, a material for the cladding
function house({ w = 11, d = 7, h = 3, rise = 2.6, clad = 'red', storeys = 1, chimney = true, porch = true, seed = 1 }, env) {
  const m = mats(env), r = rng(seed), g = new THREE.Group()
  const H = h * storeys
  const walls = new THREE.Mesh(mergeOf([put(box(w, H, d)), put(prism(w, d, rise), { y: H })]), m[clad])
  walls.material = m[clad].clone(); walls.material.map = m[clad].map.clone(); walls.material.map.repeat.set(w / 2, H / 2); walls.material.map.needsUpdate = true
  // the boards' texture runs along u: rotate it so the boards stand
  walls.material.map.rotation = 0
  g.add(walls)
  // white corner boards, eaves and window frames; the windows' panes glow
  const white = [], panes = [], dark = []
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) white.push(put(box(.2, H, .2), { x: sx * (w / 2 + .02), z: sz * (d / 2 + .02) }))
  white.push(put(new THREE.BoxGeometry(w + .3, .18, .14), { y: H - .1, z: d / 2 + .06 }), put(new THREE.BoxGeometry(w + .3, .18, .14), { y: H - .1, z: -d / 2 - .06 }))
  const nWin = Math.max(2, Math.floor(w / 2.6))
  for (let st = 0; st < storeys; st++) for (const sz of [1, -1]) for (let i = 0; i < nWin; i++) {
    const x = -w / 2 + (i + .5) * w / nWin, y = st * h + 1.0, z = sz * (d / 2 + .04)
    if (st === 0 && i === Math.floor(nWin / 2) && sz === 1 && porch) continue // the door's place
    white.push(put(new THREE.BoxGeometry(1.12, 1.42, .1), { x, y: y + .7, z }))
    panes.push({ x, y: y + .7, z: z + sz * .03, lit: r() < .62, ry: sz > 0 ? 0 : Math.PI })
    // the cross bars
    white.push(put(new THREE.BoxGeometry(.06, 1.2, .14), { x, y: y + .7, z: z + sz * .02 }), put(new THREE.BoxGeometry(.92, .06, .14), { x, y: y + .85, z: z + sz * .02 }))
  }
  // gable-end windows in the attic
  for (const sx of [1, -1]) { white.push(put(new THREE.BoxGeometry(.1, .9, .8), { x: sx * (w / 2 + .04), y: H + .9 })); panes.push({ x: sx * (w / 2 + .07), y: H + .9, z: 0, lit: r() < .4, ry: sx * Math.PI / 2, small: true }) }
  g.add(new THREE.Mesh(mergeOf(white), m.white))
  for (const p of panes) {
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(p.small ? .62 : .96, p.small ? .7 : 1.26), p.lit ? m.window : m.dark)
    pm.position.set(p.x, p.y, p.z); pm.rotation.y = p.ry
    g.add(pm)
  }
  // the roof: sheet metal slabs under a thick layer of snow, its edge rounded over the eaves
  const slabs = roofSlabs(w, d, rise, .45, .08)
  g.add(Object.assign(new THREE.Mesh(mergeOf(slabs.map(s => s.translate(0, H, 0))), m.roof), { castShadow: true }))
  const snow = roofSlabs(w - .1, d, rise, .42, .32).map(s => s.translate(0, H + .12, 0))
  const sn = new THREE.Mesh(mergeOf(snow), m.snow); sn.castShadow = true; g.add(sn)
  if (chimney) {
    const cx = (r() - .5) * w * .4, cz = d * .12
    g.add(new THREE.Mesh(mergeOf([put(box(.7, rise + 1.4, .7), { x: cx, y: H + .2, z: cz })]), m.brick))
    g.add(new THREE.Mesh(mergeOf([put(box(.86, .22, .86), { x: cx, y: H + rise + 1.6, z: cz })]), m.snow))
    g.userData.chimney = new THREE.Vector3(cx, H + rise + 1.9, cz)
  }
  if (porch) {
    const parts = [put(box(2.2, .5, 1.4), { y: 0, z: d / 2 + .7 }), put(box(.12, 2.4, .12), { x: -1, z: d / 2 + 1.3 }), put(box(.12, 2.4, .12), { x: 1, z: d / 2 + 1.3 })]
    g.add(new THREE.Mesh(mergeOf(parts), m.white))
    g.add(new THREE.Mesh(mergeOf([put(prism(2.4, 1.6, .7, .1), { y: 2.4, z: d / 2 + .7 })]), m.roof))
    g.add(new THREE.Mesh(mergeOf([put(prism(2.4, 1.6, .72, .12), { y: 2.55, z: d / 2 + .7 })]), m.snow))
    g.add(place(new THREE.Mesh(new THREE.PlaneGeometry(1, 2), m.wood), [0, 1.5, d / 2 + .03]))
    // the lamp over the door
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(.1, 8, 6), m.window)
    lamp.position.set(.7, 2.25, d / 2 + .15); g.add(lamp)
    g.userData.lamp = lamp.position.clone()
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
  return g
}

// chimney smoke: a column of soft puffs drifting with the wind, a pure function of time
function smoke(at, seed) {
  const n = 44, tex = glowTexture(128), r = rng(seed) // many overlapping puffs, so it reads as one soft plume
  const mat = new THREE.SpriteMaterial({ map: tex, color: 0xaab4c0, transparent: true, depthWrite: false, opacity: .15, fog: true })
  const g = new THREE.Group(), puffs = []
  for (let i = 0; i < n; i++) { const s = new THREE.Sprite(mat.clone()); g.add(s); puffs.push({ s, ph: i / n, w: r() }) }
  g.position.copy(at)
  g.userData.update = t => {
    for (const p of puffs) {
      const a = (t * .05 + p.ph) % 1
      p.s.position.set(a * 8 + Math.sin(a * 5 + p.w * 6) * .5 * a, .3 + a * 6, a * 3 + Math.cos(a * 4 + p.w * 5) * .4 * a)
      const sz = 1.4 + a * 5.5
      p.s.scale.set(sz, sz, 1)
      p.s.material.opacity = .13 * smooth(0, .12, a) * (1 - a) ** 1.3
    }
  }
  return g
}

export function buildVillage(road, { env, glow } = {}) {
  const m = mats(env), group = new THREE.Group(), updaters = []
  const at = (s, side) => { const p = road.at(s); const x = p.x + p.lx * side, z = p.z + p.lz * side; const nr = road.nearest(x, z); return { x, z, y: groundH(x, z, nr.s, nr.side), yaw: Math.atan2(p.hz, p.hx) } }
  const farmDefs = [
    { s: 330, side: 175, turn: .3, list: [{ w: 12, d: 7.5, clad: 'red', storeys: 1 }, { w: 16, d: 9, h: 4.6, rise: 3.6, clad: 'red', chimney: false, porch: false, dx: 24, dz: -14, turn: 1.4 }, { w: 4, d: 3.4, h: 2.3, rise: 1.4, clad: 'log', porch: false, dx: -18, dz: 16 }] },
    { s: 560, side: 290, turn: -.2, list: [{ w: 10, d: 8, clad: 'yellow', storeys: 2, h: 2.9 }, { w: 14, d: 8, h: 4, rise: 3.2, clad: 'red', chimney: false, porch: false, dx: -22, dz: 10, turn: 1.6 }] },
    { s: 205, side: 125, turn: .1, list: [{ w: 9, d: 7, clad: 'red' }, { w: 3.6, d: 3, h: 2.2, rise: 1.2, clad: 'log', porch: false, dx: 12, dz: 12 }] },
    { s: 800, side: 250, turn: .6, list: [{ w: 11, d: 7, clad: 'red' }, { w: 6, d: 4, h: 2.6, rise: 1.8, clad: 'red', porch: false, chimney: false, dx: -14, dz: -6, turn: 1.5 }] },
    { s: 1020, side: 360, turn: -.5, list: [{ w: 10, d: 8, clad: 'yellow', storeys: 2, h: 2.9 }] },
    { s: 70, side: 260, turn: .9, list: [{ w: 12, d: 7, clad: 'red' }] },
  ]
  const birchList = []
  const VIEW = (() => { const p = road.at(478); return { x: p.x + p.lx * 8, z: p.z + p.lz * 8 } })() // where the opening shot stands
  farmDefs.forEach((f, fi) => {
    const base = at(f.s, f.side), r = rng(100 + fi), spots = []
    FARMS.push({ x: base.x, z: base.z, clear: 55 })
    f.list.forEach((b, bi) => {
      const h = house({ ...b, seed: fi * 10 + bi }, env)
      const yaw = base.yaw + f.turn + (b.turn ?? 0)
      const lx = b.dx ?? 0, lz = b.dz ?? 0
      const x = base.x + lx * Math.cos(base.yaw) - lz * Math.sin(base.yaw), z = base.z + lx * Math.sin(base.yaw) + lz * Math.cos(base.yaw)
      const nr = road.nearest(x, z)
      h.position.set(x, groundH(x, z, nr.s, nr.side) - .1, z)
      h.rotation.y = -yaw
      group.add(h); spots.push([x, z])
      if (h.userData.chimney && b.w >= 6) { // smoke from the main houses only, not the little log cabins
        const sm = smoke(h.localToWorld(h.userData.chimney.clone()), fi * 7 + bi)
        group.add(sm); updaters.push(sm.userData.update)
      }
    })
    // birches round the yard, never right beside a house, where their bare crowns would seem to rise from its chimney
    for (let i = 0, tries = 0; i < 5 && tries < 60; tries++) {
      const a = r() * 7, d = 16 + r() * 22, x = base.x + Math.cos(a) * d, z = base.z + Math.sin(a) * d, nr = road.nearest(x, z)
      if (spots.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < 16)) continue
      // nor straight behind a house as the opening shot sees it, where it would stand out of the roof
      if (spots.some(([hx, hz]) => {
        const dh = Math.hypot(hx - VIEW.x, hz - VIEW.z), db = Math.hypot(x - VIEW.x, z - VIEW.z)
        let da = Math.atan2(z - VIEW.z, x - VIEW.x) - Math.atan2(hz - VIEW.z, hx - VIEW.x)
        da = Math.atan2(Math.sin(da), Math.cos(da))
        return db > dh && Math.abs(da) < Math.atan2(14, dh)
      })) continue
      i++
      birchList.push({ x, z, y: groundH(x, z, nr.s, nr.side), h: 9 + r() * 6, rot: r() * 7 })
    }
    // a yard light on a pole: a warm glow that blooms
    const lx = base.x + 8 * Math.cos(base.yaw + 1), lz = base.z + 8 * Math.sin(base.yaw + 1), nr = road.nearest(lx, lz), ly = groundH(lx, lz, nr.s, nr.side)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.07, .09, 6, 6).translate(0, 3, 0), m.wood)
    pole.position.set(lx, ly, lz); group.add(pole)
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffc27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 1 }))
    g.position.set(lx, ly + 6, lz); g.scale.set(3, 3, 1); g.userData.lamp = true
    group.add(g)
  })
  const birchGroup = birches(birchList, { env }); birchGroup.name = "birches"
  group.add(birchGroup)

  // ---- the road furniture: on the right of the driving direction, facing the traffic
  const signPost = (s, side, map, w, h, shape, onward = false) => {
    const p = at(s, side), y = roadY(s)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 2.6, 8).translate(0, 1.3, 0), m.metal)
    post.position.set(p.x, y + .3, p.z)
    const face = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: .5, roughness: .4, metalness: .1, envMap: env, envMapIntensity: .6 }))
    face.position.set(p.x, y + .3 + 2.3, p.z)
    face.rotation.y = -p.yaw - Math.PI / 2 + (onward ? Math.PI : 0) // faces the traffic it is for
    // the plate is bolted to the front of the post, not threaded on it
    const normal = new THREE.Vector3(Math.sin(face.rotation.y), 0, Math.cos(face.rotation.y))
    face.position.addScaledVector(normal, .055)
    const back = new THREE.Mesh(shape.clone(), new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: .7, roughness: .4 }))
    back.position.copy(face.position).addScaledVector(normal, -.008); back.rotation.y = face.rotation.y + Math.PI
    for (const o of [post, face, back]) { o.castShadow = true; group.add(o) }
  }
  // the 80 sign for the traffic coming the other way stands on the field side, in full view of the opening shot
  signPost(452, 5.4, speedSign(80), .8, .8, new THREE.CircleGeometry(.42, 40), true)
  signPost(420, -5.4, speedSign(80), .8, .8, new THREE.CircleGeometry(.42, 40))
  {
    const tri = new THREE.Shape(); tri.moveTo(-.5, -.43); tri.lineTo(.5, -.43); tri.lineTo(0, .45); tri.lineTo(-.5, -.43)
    const g = new THREE.ShapeGeometry(tri)
    // map the canvas to the triangle
    const uv = g.attributes.uv, p = g.attributes.position
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + .5, (p.getY(i) + .43) / .88 * .88 + .05)
    signPost(300, -5.4, elkSign(), 1, .9, g)
  }

  // snow poles: thin stakes with red and white bands, on both sides every 50 m
  {
    const stake = mergeOf([put(new THREE.CylinderGeometry(.018, .022, 2.2, 6).translate(0, 1.1, 0))])
    const list = []
    for (let s = 20; s < road.length - 20; s += 25) {
      const side = (Math.round(s / 25) % 2 ? 5.15 : -5.25)
      const p = at(s, side)
      list.push({ x: p.x, z: p.z, y: roadY(s) + .45, lean: (rng(Math.round(s))() - .5) * .08 })
    }
    const mat = new THREE.MeshStandardMaterial({ roughness: .5, onBeforeCompile: undefined })
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y;')
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;').replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4(mod(vH, .5) < .25 ? vec3(.75, .04, .03) : vec3(.92), opacity);')
    }
    const inst = new THREE.InstancedMesh(stake, mat, list.length), T = new THREE.Matrix4()
    list.forEach((o, i) => { T.compose(new THREE.Vector3(o.x, o.y, o.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.lean, 0, o.lean * .7)), new THREE.Vector3(1, 1, 1)); inst.setMatrixAt(i, T) })
    inst.castShadow = true; group.add(inst)
  }

  // the power line across the field: wooden poles with a cross-arm, three sagging wires
  {
    const poles = [], wires = []
    const PATH_S = [60, 900], SIDE = 34
    let prev = null
    for (let s = PATH_S[0]; s < PATH_S[1]; s += 52) {
      const p = at(s, SIDE + 6 * Math.sin(s / 140))
      poles.push(p)
      if (prev) {
        for (const off of [-.9, 0, .9]) {
          const pts = []
          const a = new THREE.Vector3(prev.x + Math.cos(prev.yaw + Math.PI / 2) * off, prev.y + 8.6, prev.z + Math.sin(prev.yaw + Math.PI / 2) * off)
          const b = new THREE.Vector3(p.x + Math.cos(p.yaw + Math.PI / 2) * off, p.y + 8.6, p.z + Math.sin(p.yaw + Math.PI / 2) * off)
          for (let i = 0; i <= 16; i++) { const k = i / 16, q = a.clone().lerp(b, k); q.y -= Math.sin(k * Math.PI) * 1.1; pts.push(q) }
          wires.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, .014, 4))
        }
      }
      prev = p
    }
    const poleGeo = mergeOf([put(new THREE.CylinderGeometry(.11, .15, 9, 7).translate(0, 4.5, 0)), put(new THREE.BoxGeometry(.12, .12, 2.3), { y: 8.4 })])
    const ins = mergeOf([-.9, 0, .9].map(z => put(new THREE.CylinderGeometry(.05, .06, .2, 6), { y: 8.55, z })))
    const pm = new THREE.InstancedMesh(poleGeo, m.wood, poles.length), im = new THREE.InstancedMesh(ins, new THREE.MeshStandardMaterial({ color: 0x9bb8a8, roughness: .2 }), poles.length), T = new THREE.Matrix4()
    poles.forEach((p, i) => { T.compose(new THREE.Vector3(p.x, p.y - .2, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -p.yaw, 0)), new THREE.Vector3(1, 1, 1)); pm.setMatrixAt(i, T); im.setMatrixAt(i, T) })
    pm.castShadow = true
    group.add(pm, im, new THREE.Mesh(mergeOf(wires), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: .6 })))
  }

  // a rural letterbox stand where the farm road meets the main road
  {
    const p = at(338, 5.6), parts = []
    parts.push(put(box(.1, 1.1, .1), { x: -.5 }), put(box(.1, 1.1, .1), { x: .5 }), put(box(1.3, .06, .34), { y: 1.1 }))
    const boxes = [0xd0c020, 0x2a5fb0, 0x2a8a4a].map((c, i) => {
      const b = new THREE.Mesh(mergeOf([put(box(.36, .3, .28), { x: -.42 + i * .42, y: 1.16 }), put(new THREE.CylinderGeometry(.14, .14, .36, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), { x: -.42 + i * .42, y: 1.46 })]), new THREE.MeshStandardMaterial({ color: c, roughness: .4, metalness: .3 }))
      return b
    })
    const stand = new THREE.Group()
    stand.add(new THREE.Mesh(mergeOf(parts), m.wood), ...boxes)
    stand.add(new THREE.Mesh(mergeOf([put(box(1.36, .12, .4), { y: 1.62 })]), m.snow))
    stand.position.set(p.x, roadY(338) + .4, p.z); stand.rotation.y = -p.yaw
    stand.traverse(o => { o.castShadow = true })
    group.add(stand)
  }

  // the speed camera: a grey roadside unit on a pole on the cliff side, facing the oncoming traffic, a little ahead of
  // where the car is when it fires
  const camS = carS(FLASH_AT) + 9
  const flashGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(128), color: 0xf4f8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
  const flashLight = new THREE.SpotLight(0xf0f4ff, 0, 25, .32, .5, 1.6)
  {
    const p = at(camS, -5.3), y = roadY(camS)
    const unit = new THREE.Group()
    const grey = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: .45, metalness: .5, envMap: env, envMapIntensity: .5 })
    unit.add(new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, 2.9, 12).translate(0, 1.45, 0), grey))
    unit.add(new THREE.Mesh(put(box(.48, .7, .42), { y: 2.75 }), grey))
    unit.add(new THREE.Mesh(put(box(.56, .05, .5), { y: 3.45 }), grey)) // the roof over it
    unit.add(new THREE.Mesh(put(box(.5, .06, .44), { y: 3.5 }), m.snow))
    // its face, towards the cars coming: the camera's dark lens, the flash window, a yellow-black band
    unit.add(new THREE.Mesh(put(new THREE.CircleGeometry(.08, 24), { x: -.245, y: 3.22, ry: -Math.PI / 2 }), new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: .05, metalness: .3 })))
    const fw = new THREE.MeshStandardMaterial({ color: 0xd8dce4, emissive: 0xf0f4ff, emissiveIntensity: 0, roughness: .2 })
    unit.add(new THREE.Mesh(put(new THREE.PlaneGeometry(.26, .12), { x: -.245, y: 2.98, ry: -Math.PI / 2 }), fw))
    for (let i = 0; i < 6; i++) unit.add(new THREE.Mesh(put(new THREE.PlaneGeometry(.07, .06), { x: -.244, y: 2.8, z: -.175 + i * .07, ry: -Math.PI / 2 }), i % 2 ? m.dark : new THREE.MeshStandardMaterial({ color: 0xe8b818, roughness: .6 })))
    unit.position.set(p.x, y + .2, p.z); unit.rotation.y = -p.yaw
    unit.traverse(o => { if (o.isMesh) o.castShadow = true })
    group.add(unit)
    unit.updateMatrixWorld(true)
    flashGlow.position.copy(unit.localToWorld(new THREE.Vector3(-.3, 2.98, 0)))
    flashGlow.scale.set(2.2, 2.2, 1)
    group.add(flashGlow)
    flashLight.position.copy(unit.localToWorld(new THREE.Vector3(-.3, 2.98, 0)))
    const tg = road.at(camS - 9) // aimed at the car as it fires
    flashLight.target.position.set(tg.x - tg.lx * LANE, roadY(camS - 9) + .6, tg.z - tg.lz * LANE)
    group.add(flashLight, flashLight.target)
    updaters.push(t => {
      const k = flash(t)
      fw.emissiveIntensity = 6 * k
      flashGlow.material.opacity = .85 * Math.min(1, k)
      flashLight.intensity = 180 * k
      flashLight.visible = k > .002
    })
  }

  // the light each frame: windows warm at dusk and night, dark by day
  group.userData.update = (t, night) => {
    m.window.emissiveIntensity = 2.6 * night
    for (const u of updaters) u(t)
    group.traverse(o => { if (o.userData.lamp && o.isSprite) o.material.opacity = night })
  }
  return group
}
