// Things that appear as the game goes on: data centres, the airport, Tjusterby C, the depot,
// the hockey rink, the swimming hall, bus stops, protesters, sausage parties, envelopes, golden bales.
import * as THREE from 'three'
import { AIR, KREPPELBY } from '../data.js'
import { rng, clamp, smooth, lerp, dLine } from './geo.js'
import { derbyCanvas } from './badges.js'
import { part, merge, box, cyl, cone, gable, MAT, mesh, instanced, signMesh, signTexture, twoSided, NIGHT_MATS, lotMesh } from './kit.js'
import { BAY, DC_SPOTS, SITES, fromRunway, DEPOT_LOT, DEPOT_A, depotAt, SCHAKT_A, SCHAKT_YARD, schaktAt, SNIGEL_TANK, SNIGEL_PUMPS, SNIGEL_MEET, HAX_GARAGE, snigelAt, BUS_ST, BUS_ST_A, busStAt, ROAD_UP } from './land.js'
import { planeGeo, MODELS, BIG_SIZE } from './vehicles.js'

const easeOutBack = t => { const c = 1.7; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2 }

// a thing that rises out of the ground when built
function riser(obj, dur = 2.2) {
  obj.userData.rise = { t: 0, dur }
  obj.scale.set(1, .001, 1)
  return obj
}
function updateRisers(list, dt) {
  for (const o of list) {
    const r = o.userData.rise
    if (!r || r.t >= r.dur) continue
    r.t = Math.min(r.dur, r.t + dt)
    const k = r.t / r.dur
    o.scale.set(1, Math.max(.001, easeOutBack(k)), 1)
  }
}

// ---------- data centre ----------
const ledMat2 = new THREE.MeshStandardMaterial({ color: 0x0f2030, emissive: 0x59b8ff, emissiveIntensity: 1.5 })
// GOOGOL on the side of every data centre: letters that stand a little out from the wall, each in its own colour
// (blue, red, yellow, blue, green, red). Drawn from arcs and bars, 2 units high (y −1…1), extruded `depth` along +z.
const dcLogoGeo = (() => {
  const ring = (a0, a1, R = 1, r = .58) => {
    const s = new THREE.Shape()
    s.absarc(0, 0, R, a0, a1, false)
    s.absarc(0, 0, r, a1, a0, true)
    return s
  }
  const rect = (x0, y0, x1, y1) => new THREE.Shape([new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)])
  // each letter: its shapes (x from 0) and width
  const O = { shapes: [ring(0, Math.PI * 2)], w: 2 }
  const G = { shapes: [ring(.75, Math.PI * 2), rect(.1, -.2, 1, .2)], w: 2 }
  const L = { shapes: [rect(-1, -1, -.58, 1), rect(-1, -1, .3, -.6)], w: 1.3, x: 1 }
  const letters = [[G, 0x4285f4], [O, 0xea4335], [O, 0xfbbc05], [G, 0x4285f4], [O, 0x34a853], [L, 0xea4335]]
  const gap = .3, depth = .35, width = letters.reduce((w, [l]) => w + l.w, 0) + gap * (letters.length - 1)
  const parts = []
  let x = -width / 2
  for (const [l, color] of letters) {
    const geo = new THREE.ExtrudeGeometry(l.shapes, { depth, bevelEnabled: false, curveSegments: 10 })
    parts.push(part(geo, color, { x: x + (l.x ?? l.w / 2) }))
    x += l.w + gap
  }
  return merge(parts)
})()
// Microslop's logo: four raised squares (red, green, blue, yellow) and the name painted on the wall beside them
const msSquares = merge([[0xf25022, -1, 1], [0x7fba00, 1, 1], [0x00a4ef, -1, -1], [0xffb900, 1, -1]].map(([c, sx, sy]) =>
  part(new THREE.BoxGeometry(.95, .95, .35), c, { x: sx * .525, y: sy * .525, z: .175 })))
// drawn on first use, when Rubik has long since loaded
let msNameTex = null
const msName = () => msNameTex ??= (() => {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128
  const g = cv.getContext('2d')
  g.fillStyle = '#5e6266'; g.font = '600 92px Rubik, sans-serif'; g.textBaseline = 'middle'
  g.fillText('Microslop', 8, 68)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
})()
// brand: 'googol' or 'microslop' (the sign on the front; the building is the same)
function dataCentre(brand = 'googol') {
  const g = new THREE.Group()
  const wall = 0xd9dee2, dark = 0x8a949b, roof = 0xb8c0c5
  const body = [
    part(box(32, 7.5, 16), wall, { z: 5, y: -1 }), part(box(32.1, 1.6, 16.1), dark, { z: 5, y: -1 }),
    part(box(32.4, .5, 16.4), roof, { z: 5, y: 6.5 }),
    part(box(24, 6, 12), 0xcfd6db, { z: -11, x: 3, y: -1 }), part(box(24.4, .5, 12.4), roof, { z: -11, x: 3, y: 5 }),
    part(box(6, 3, 5), 0xe7eaec, { x: 13, y: 7, z: 9 }),
    ...[-9, -3, 3, 9].flatMap(x => [-1, 1].map(s => part(box(4.6, 1.6, 3.2), 0xaeb6bb, { x, y: 7, z: 5 + s * 4 }))),
    ...[-6, 0, 6, 12].map(x => part(box(4, 1.4, 3), 0xaeb6bb, { x: x - 1, y: 5.5, z: -11 })),
    // generators and a substation
    ...[0, 1, 2].map(k => part(box(5, 2.6, 2.6), 0x51606b, { x: -21, y: -.4, z: -8 + k * 4 })),
    ...[0, 1, 2].map(k => part(cyl(.25, .25, 2.5, 6), 0x333333, { x: -22.4, y: 2, z: -8 + k * 4 })),
    part(box(9, .4, 7), 0x9a9a95, { x: 19, y: -.2, z: -8 }),
    part(box(2.4, 3, 2.4), 0x6f7a80, { x: 17, y: 0, z: -9 }), part(box(2.4, 3, 2.4), 0x6f7a80, { x: 21, y: 0, z: -9 }),
    part(box(.25, 7, .25), 0x8d9396, { x: 16, y: 0, z: -5 }), part(box(.25, 7, .25), 0x8d9396, { x: 22, y: 0, z: -5 }), part(box(6.3, .25, .25), 0x8d9396, { x: 19, y: 6.8, z: -5 }),
  ]
  g.add(mesh(merge(body), MAT.vc))
  const fanGeo = merge([part(box(3.2, .12, .5), 0x2a2e31), part(box(.5, .12, 3.2), 0x2a2e31)])
  const fans = []
  for (const x of [-9, -3, 3, 9]) for (const s of [-1, 1]) {
    const f = new THREE.Mesh(fanGeo, MAT.vc)
    f.position.set(x, 8.75, 5 + s * 4)
    g.add(f); fans.push(f)
  }
  const led2 = new THREE.Mesh(new THREE.BoxGeometry(20, .3, .12), ledMat2); led2.position.set(3, 1.6, -4.94)
  g.add(led2)
  if (brand === 'microslop') {
    const sq = mesh(msSquares, MAT.vcShiny)
    sq.scale.setScalar(1.1)
    sq.position.set(-12, 4.4, 13.02)
    const name = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 2.4), new THREE.MeshStandardMaterial({ map: msName(), transparent: true, roughness: .6 }))
    name.position.set(-5.4, 4.35, 13.04)
    g.add(sq, name)
  } else {
    const logo = mesh(dcLogoGeo, MAT.vcShiny)
    logo.scale.setScalar(1.1)
    logo.position.set(-6, 4.4, 13.02)
    g.add(logo)
  }
  g.userData.fans = fans
  return g
}

// ---------- airport ----------
function runwayTexture() {
  const W = 2048, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d'), r = rng(4)
  g.fillStyle = '#45494d'; g.fillRect(0, 0, W, H)
  for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(${r() < .5 ? '255,255,255' : '0,0,0'},${r.range(.02, .07)})`; g.fillRect(r() * W, r() * H, 3, 3) }
  g.fillStyle = 'rgba(0,0,0,.25)'
  for (let i = 0; i < 40; i++) g.fillRect(r.range(60, 400), H / 2 - 30 + r.range(-10, 10), r.range(30, 120), 6)
  g.fillStyle = '#f4f4ee'
  g.fillRect(0, 10, W, 5); g.fillRect(0, H - 15, W, 5)
  for (let x = 240; x < W - 240; x += 90) g.fillRect(x, H / 2 - 3, 50, 6)
  for (const x0 of [24, W - 84]) for (let k = 0; k < 8; k++) g.fillRect(x0, 30 + k * 26, 60, 12)
  g.font = '700 80px Rubik, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.save(); g.translate(150, H / 2); g.rotate(Math.PI / 2); g.fillText('08', 0, 0); g.restore()
  g.save(); g.translate(W - 150, H / 2); g.rotate(-Math.PI / 2); g.fillText('26', 0, 0); g.restore()
  for (const x0 of [300, W - 360]) { g.fillRect(x0, 70, 60, 22); g.fillRect(x0, H - 92, 60, 22) }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
function airport(L) {
  const g = new THREE.Group()
  const len = AIR.len, y0 = L.airH
  g.position.set(AIR.x, y0, AIR.y)
  g.rotation.y = -AIR.a * Math.PI / 180
  const flat = (w, d, mat, x, z, y = .1) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat)
    m.position.set(x, y, z); m.receiveShadow = true
    return m
  }
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb9bab4, roughness: .9, polygonOffset: true, polygonOffsetFactor: -1 })
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x55595c, roughness: .9, polygonOffset: true, polygonOffsetFactor: -1 })
  const dirt = flat(len + 40, 112, new THREE.MeshStandardMaterial({ color: 0x9c7b52, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }), 0, -28, .05)
  const runwayMat = new THREE.MeshStandardMaterial({ map: runwayTexture(), roughness: .85, polygonOffset: true, polygonOffsetFactor: -2 })
  const runway = flat(len, 22, runwayMat, 0, 0, .16)
  const done = new THREE.Group()
  const lawn = flat(len + 24, 104, new THREE.MeshStandardMaterial({ color: 0x9ec46e, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }), 0, -28, .06)
  const apron = new THREE.Group()
  apron.add(flat(150, 8, asphalt, -15, -24, .14), flat(8, 24, asphalt, -88, -12, .14), flat(8, 24, asphalt, 50, -12, .14))
  apron.add(flat(110, 18, concrete, 0, -40, .15))
  done.add(lawn, apron)
  // terminal
  const term = new THREE.Group()
  term.add(mesh(merge([
    part(box(92, 2, 16), 0x76797b, { y: 0 }),
    part(box(92, 7, 15), 0xeef1f3, { y: 2, z: -.5 }),
    part(box(94, .8, 17.6), 0xdfe3e6, { y: 9 }),
    part(box(92.2, 1, 15.2), 0x2f6fb3, { y: 7.6, z: -.5 }),
    part(box(8, 10, 8), 0xeef1f3, { x: -50, y: 0, z: -2 }),
    part(cyl(.6, .6, 5, 6), 0x9aa0a3, { x: -12, y: 0, z: 9.5 }), part(box(4, 3, 8), 0xdfe3e6, { x: -12, y: 4, z: 12 }),
    part(cyl(.6, .6, 5, 6), 0x9aa0a3, { x: 16, y: 0, z: 9.5 }), part(box(4, 3, 8), 0xdfe3e6, { x: 16, y: 4, z: 12 }),
  ])))
  const glass = new THREE.Mesh(new THREE.BoxGeometry(88, 4.6, .3).translate(0, 2.3, 0), MAT.glass)
  glass.position.set(0, 2.4, 7.1)
  term.add(glass)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(56, 3.2), new THREE.MeshStandardMaterial({ map: signTexture('HELSINGFORS–TJUSTERBY FLYGPLATS', { w: 1024, h: 64, bg: '#2f6fb3', fg: '#fff', font: '700 40px Rubik, sans-serif' }) }))
  sign.position.set(0, 8.1, 7.42)
  term.add(sign)
  term.position.set(2, 0, -58)
  done.add(term)
  // tower and hangar
  const tower = mesh(merge([
    part(cyl(1.8, 2.4, 24, 12), 0xe6e9eb), part(cyl(4.4, 3.4, 1.4, 12), 0xdfe3e6, { y: 24 }),
    part(cyl(4.2, 4.2, 3.6, 12), 0x5aa9d6, { y: 25.4 }), part(cyl(4.8, 4.6, 1, 12), 0xdfe3e6, { y: 29 }),
    part(cyl(.15, .15, 4, 4), 0x555555, { y: 30 }),
  ]))
  tower.position.set(58, 0, -64)
  done.add(tower)
  const hangar = mesh(merge([
    part(new THREE.CylinderGeometry(11, 11, 30, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), 0xb8c0c5, { y: 0 }),
    part(box(22, 10.5, .4), 0x8a949b, { z: 15 }),
  ]))
  hangar.position.set(-78, 0, -62); hangar.rotation.y = Math.PI / 2
  done.add(hangar)
  // parked planes at the gates
  const pg = planeGeo(), parked = new THREE.Group()
  for (const [x, z] of [[-14, -38], [18, -38]]) {
    const p = mesh(pg, MAT.vcShiny); p.position.set(x, 2.35, z); p.rotation.y = Math.PI / 2; p.scale.setScalar(.85)
    parked.add(p)
  }
  done.add(parked)
  // runway edge lights and windsock
  const lights = []
  for (let u = -len / 2; u <= len / 2; u += 8) for (const v of [-11.5, 11.5]) lights.push({ x: u, y: .1, z: v })
  const lightMesh = instanced(box(.5, .4, .5), MAT.lamp, lights, { shadow: false })
  done.add(lightMesh)
  const sock = mesh(merge([part(cyl(.15, .15, 7, 5), 0xdddddd), part(cone(.8, 4, 8).rotateZ(-Math.PI / 2), 0xff7a2a, { y: 6.5, x: 0 })]))
  sock.position.set(60, 0, 18)
  done.add(sock)
  // construction kit
  const build = new THREE.Group()
  build.add(dirt)
  const cranes = []
  for (const [x, z] of [[30, -44], [-40, -66]]) {
    const c = crane(); c.position.set(x, 0, z); build.add(c); cranes.push(c)
  }
  for (const [x, z, a] of [[-60, 8, .6], [10, 14, 2.2], [70, -30, -1]]) { const e = excavator(); e.position.set(x, 0, z); e.rotation.y = a; build.add(e) }
  g.add(build, runway, done)
  return {
    group: g, runway, done, build, term, cranes, sock,
    // the airport is built in stages; x runs from 0 (nothing) to 5 (open): 1 the earthworks, 2 the runway,
    // 3 the terminal, 4 the tower and hangar, 5 the first flight (lawn, parked planes, windsock, no more cranes)
    setLevel(x) {
      g.visible = x > 0
      build.visible = x > 0 && x < 5
      const k = clamp(x - 1, 0, 1)
      runway.visible = k > 0; runway.scale.x = Math.max(.001, k); runway.position.x = -len / 2 * (1 - k)
      lightMesh.visible = x >= 2
      apron.visible = x >= 2.4
      term.visible = x > 2; term.scale.y = Math.max(.001, smooth(0, 1, x - 2))
      tower.visible = hangar.visible = x > 3; tower.scale.y = hangar.scale.y = Math.max(.001, smooth(0, 1, x - 3))
      lawn.visible = parked.visible = sock.visible = x >= 5
    },
    // stage 0: nothing, 1: building (p: 0…1 of the whole thing), 2: open
    setStage(stage, p = 1) { this.setLevel(stage === 0 ? 0 : stage === 2 ? 5 : 5 * p) },
  }
}
function crane() {
  const g = new THREE.Group()
  g.add(mesh(merge([part(box(1.4, 34, 1.4), 0xf2c230), part(box(4, 1, 4), 0x777777)])))
  const jib = mesh(merge([part(box(34, 1, 1.2), 0xf2c230, { x: 8, y: 34 }), part(box(5, 2.2, 2.2), 0x666666, { x: -8, y: 33 }), part(box(2.4, 2.4, 2), 0xf2c230, { x: 0, y: 35 }), part(box(.15, 12, .15), 0x333333, { x: 18, y: 22 }), part(box(1.6, 1, 1.6), 0xd63f2e, { x: 18, y: 21.5 })]))
  g.add(jib)
  g.userData.jib = jib
  return g
}
function excavator() {
  return mesh(merge([
    part(box(5, 1.2, 3.4), 0x2b2b2b), part(box(4.2, 2.2, 3), 0xf2b630, { y: 1.2 }), part(box(1.8, 1.8, 1.6), 0x9fd3ea, { x: 1.1, y: 3.4, z: .6 }),
    part(box(5, .6, .6), 0xf2b630, { x: 4, y: 4.2, rz: .5 }), part(box(4, .5, .5), 0xf2b630, { x: 7.4, y: 3.2, rz: -1 }), part(box(1.4, 1.2, 1.6), 0x444444, { x: 8.4, y: .6 }),
  ]))
}

// ---------- Kreppelby's skyscrapers (the side quest) ----------
// glass that lights up at night (registered with the day cycle through NIGHT_MATS)
const towerGlass = new THREE.MeshStandardMaterial({ color: 0x7fa6c2, metalness: .45, roughness: .18, emissive: 0xffd58a, emissiveIntensity: 0 })
NIGHT_MATS.push([towerGlass, 0, .55])
// a block of glass with white floor bands every 3.2 units, standing on y = 0 at (x, z)
function slab(w, d, h, { x = 0, y = 0, z = 0, band = 0xf2f2ee } = {}) {
  const parts = [part(box(w + .3, .6, d + .3), band, { x, y, z })]
  for (let f = 3.2; f < h - .5; f += 3.2) parts.push(part(box(w + .2, .35, d + .2), band, { x, y: y + f, z }))
  parts.push(part(box(w + .5, .8, d + .5), band, { x, y: y + h, z }))
  return parts
}
const glass = (w, d, h, x = 0, z = 0, y = 0) => { const m = new THREE.Mesh(box(w, h, d), towerGlass); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m }
function towerModel(k) {
  const g = new THREE.Group(), lamp = (h, x = 0) => { const l = new THREE.Mesh(new THREE.BoxGeometry(.8, .8, .8), MAT.red); l.position.set(x, h, 0); g.add(l) }
  if (k === 0) {
    // Kreppelby Tower: a plain glass box, 22 floors
    g.add(glass(9, 9, 70), mesh(merge([...slab(9, 9, 70), part(box(4, 3, 4), 0x9aa3a8, { y: 70.8 })])))
    lamp(74.5)
  } else if (k === 1) {
    // Jackarby Trade Center: two towers
    for (const x of [-6.5, 6.5]) g.add(glass(8, 8, 84, x), mesh(merge(slab(8, 8, 84, { x }))))
    g.add(mesh(merge([part(box(.3, 9, .3), 0x777777, { x: -6.5, y: 84.8 })])))
    lamp(94.2, -6.5) // on top of the antenna, which stands on the west tower
  } else if (k === 2) {
    // Kreppelby Heights: stepped, with a golden crown
    g.add(glass(12, 10, 52), glass(9, 8, 26, 0, 0, 52), mesh(merge([...slab(12, 10, 52, { band: 0xe9dcc4 }), ...slab(9, 8, 26, { y: 52, band: 0xe9dcc4 }), part(cone(4.6, 9, 4), 0xe4b45c, { y: 78.8, ry: Math.PI / 4 })])))
    lamp(88.5)
  } else {
    // Burj Kreppelby: tapering tiers and a spire, the tallest thing on the board
    const tiers = [[13, 40], [10, 34], [7.5, 28], [5, 20], [3, 14]]
    let y = 0
    const parts = []
    for (const [w, h] of tiers) { g.add(glass(w, w, h, 0, 0, y)); parts.push(...slab(w, w, h, { y })); y += h }
    parts.push(part(cyl(.25, 1, 26, 8), 0xdfe4e6, { y }))
    g.add(mesh(merge(parts)))
    lamp(y + 26.5)
  }
  return g
}

// ---------- stations on Östbanan (Tjusterby C, Borgå) ----------
export function station(L, rail, site, name, wall) {
  // nearest point on the rail line
  let best = 0, bd = 1e9
  rail.S.forEach((p, i) => { const d = Math.hypot(p.x - site[0], p.z - site[1]); if (d < bd) { bd = d; best = i } })
  const p = rail.S[best], s = p.s
  const g = new THREE.Group()
  g.position.set(p.x, p.y - .55, p.z)
  // the building (local +z) goes on the side of the line the site is on
  const flip = (site[0] - p.x) * p.rx + (site[1] - p.z) * p.rz < 0 ? Math.PI : 0
  g.rotation.y = -Math.atan2(-p.rx, p.rz) + flip
  const parts = [
    part(box(56, 1.1, 3), 0xbdb8ac, { y: 0, z: 5.7 }), part(box(56, 1.1, 3), 0xbdb8ac, { y: 0, z: -5.7 }),
    part(box(56, .12, .35), 0xf2d64a, { y: 1.1, z: 4.4 }), part(box(56, .12, .35), 0xf2d64a, { y: 1.1, z: -4.4 }),
    // canopies
    ...[-1, 1].flatMap(sd => [part(box(30, .4, 3.6), 0x7a2f2a, { y: 4.6, z: sd * 5.9 }), ...[-12, -4, 4, 12].map(x => part(box(.3, 3.6, .3), 0x5d6468, { x, y: 1.1, z: sd * 6.2 }))]),
    // footbridge
    part(box(3, .6, 22), 0x9aa0a3, { x: 22, y: 8.4 }), part(box(3.2, 1.2, .2), 0x9aa0a3, { x: 22, y: 9, z: 11 }),
    part(box(3, 9, 3), 0xbdb8ac, { x: 22, y: 0, z: 9.8 }), part(box(3, 9, 3), 0xbdb8ac, { x: 22, y: 0, z: -9.8 }),
    // station building on the south side
    part(box(16, 5.5, 8), wall, { y: 0, z: 13.5 }),
    part(box(.5, 5.5, 8.2), 0xfbf8ef, { x: -8, y: 0, z: 13.5 }), part(box(.5, 5.5, 8.2), 0xfbf8ef, { x: 8, y: 0, z: 13.5 }),
    part(gable(16, 8, 3.6, .8), 0x7a2f2a, { y: 5.5, z: 13.5 }),
    part(box(3, 3, 3), wall, { y: 8, z: 13.5 }), part(cone(2.4, 3.2, 4), 0x7a2f2a, { y: 11, z: 13.5, ry: Math.PI / 4 }),
    ...[-5, -1.8, 1.8, 5].map(x => part(box(1.4, 2.2, .2), 0x3b4a55, { x, y: 1.6, z: 9.4 })),
    part(box(2, 3, .2), 0x6a5040, { x: 0, y: 0, z: 17.6 }),
  ]
  g.add(mesh(merge(parts)))
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.1, 20), new THREE.MeshStandardMaterial({ map: signTexture('🕓', { w: 64, h: 64, bg: '#fff', font: '48px sans-serif' }) }))
  clock.position.set(0, 9.6, 11.95)
  const s1 = signMesh(name, 10, 1.6, { w: 512, h: 80, bg: '#1d5fa8', fg: '#fff', font: '700 52px Rubik, sans-serif', double: true })
  s1.position.set(0, 7, 9.35)
  const s2 = s1.clone(); s2.position.set(-14, 3.2, -6.2)
  const s3 = s1.clone(); s3.position.set(-14, 3.2, 6.2)
  g.add(clock, s1, s2, s3)
  return { group: g, s }
}

// Kullo åkeri: the blue shed, and its lot to the east (DEPOT_LOT in land.js): a bay for each tanker, which the tankers
// themselves park in (infra.routes.lastbil, vehicles.js), white lines between the bays, arrows down the aisles, a
// diesel pump by the way out and a driveway down to the Sköldvik road
// asphalt laid over the ground in the depot's frame, from (x0, z0) to (x1, z1) in steps of st: each vertex `lift` over
// the ground as drawn (L.groundY: the terrain mesh, straight between its points, can stand above L.height in a hollow
// such as the ditch by a road; the higher of the two). It runs up to the roads' edges and never over them: a cell
// wholly on a road is left out, and a vertex on one is slid off it, down the distance to the road, to EDGE from its
// edge, so the asphalt's edge follows the road's
const EDGE = .3
// shape(x, z), if given: a shape that isn't a rectangle, by how far outside it a point is (less than 0 inside). Only the
// cells with a corner inside are laid, their corners outside it slid onto its edge
// flat: a car park on a flat pad (land.js MAIN.pads, rect): its top lies flat, lift over the pad (at's height), right to
// its edges; else, where it meets a road, it comes up level with the road's surface (a driveway onto it), just under it.
// skirt: a concrete skirt round its outer edge (false: none, a kerb has its own)
function drape(L, [x0, x1, z0, z1], color, st = .5, lift = .14, [toW, at] = [depotAt, SITES.depot], shape = null, flat = false, skirt = true) {
  const y0 = L.height(...at), nx = Math.ceil((x1 - x0) / st), nz = Math.ceil((z1 - z0) / st), pos = []
  const gy = (x, z) => Math.max(L.height(x, z), L.groundY ? L.groundY(x, z) : -Infinity)
  const rd = (lx, lz) => L.roadD(...toW(lx, lz))
  // (a flat car park lies over the end of a road that runs into it, and stops short of any that passes it by: it is laid
  // where no road passes; anything else tucks in just under the road's edge, level with it)
  const ED = flat ? -Infinity : -.25
  const on = [], off = [], V = [], sh = (lx, lz) => shape(...toW(lx, lz))
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    let lx = lerp(x0, x1, i / nx), lz = lerp(z0, z1, j / nz)
    on.push(rd(lx, lz) < ED)
    off.push(!!shape && sh(lx, lz) > 0)
    for (let k = 0, d; shape && k < 4 && (d = sh(lx, lz)) > .02; k++) {
      const gx = sh(lx + .2, lz) - sh(lx - .2, lz), gz = sh(lx, lz + .2) - sh(lx, lz - .2), g = Math.hypot(gx, gz) || 1
      lx -= d * gx / g; lz -= d * gz / g
    }
    for (let k = 0, d; k < 4 && (d = rd(lx, lz)) < ED; k++) {
      const gx = rd(lx + .2, lz) - rd(lx - .2, lz), gz = rd(lx, lz + .2) - rd(lx, lz - .2), g = Math.hypot(gx, gz) || 1
      lx += (ED - d) * gx / g; lz += (ED - d) * gz / g
    }
    const w = toW(lx, lz), g0 = gy(...w), T = !flat && L.roadD(...w) < 1.5 && L.roadTop?.(...w)
    const top = flat ? y0 + lift : T ? lerp(T[0] - .03, Math.max(g0 + lift, T[0] - .03), smooth(.3, 1.5, L.roadD(...w))) : g0 + lift
    V.push([lx, top - y0, lz, Math.min(g0, top) - y0, lx !== lerp(x0, x1, i / nx) || lz !== lerp(z0, z1, j / nz)])
  }
  const at_ = (i, j) => i * (nz + 1) + j
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const k = [at_(i, j), at_(i, j + 1), at_(i + 1, j), at_(i + 1, j + 1)]
    if (k.every(q => on[q])) continue
    if (k.every(q => off[q])) continue
    const [a, b, c, d] = k.map(q => V[q].slice(0, 3))
    pos.push(...a, ...b, ...c, ...c, ...b, ...d)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.computeVertexNormals()
  if (shape || !skirt) return part(geo, color)
  // a concrete skirt round its outer edge, from the asphalt's edge down into the ground (none along a road's edge)
  const sk = [], edge = [...Array.from({ length: nx + 1 }, (_, i) => at_(i, 0)), ...Array.from({ length: nz }, (_, j) => at_(nx, j + 1)),
    ...Array.from({ length: nx }, (_, i) => at_(nx - 1 - i, nz)), ...Array.from({ length: nz }, (_, j) => at_(0, nz - 1 - j))]
  for (let e = 1; e < edge.length; e++) {
    const p = V[edge[e - 1]], q = V[edge[e]]
    // (not where its edge has been slid along a road's, unless it lies flat: the road's own edge is there). It goes on
    // a little way under the ground before it ends
    if (on[edge[e - 1]] || on[edge[e]] || (!flat && (p[4] || q[4]))) continue
    const top = [p[0], p[1] - .01, p[2]], top2 = [q[0], q[1] - .01, q[2]], bot = [p[0], p[3] - .6, p[2]], bot2 = [q[0], q[3] - .6, q[2]]
    // (both ways round: seen from outside whichever way the edge runs)
    sk.push(...top, ...bot, ...top2, ...top2, ...bot, ...bot2, ...top, ...top2, ...bot, ...top2, ...bot2, ...bot)
  }
  if (!sk.length) return part(geo, color)
  const sg = new THREE.BufferGeometry()
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sk, 3))
  sg.computeVertexNormals()
  return merge([part(geo, color), part(sg, 0xa9a69c)])
}

function depot(L) {
  const g = new THREE.Group(), D = DEPOT_LOT, [x0, x1, z0, z1] = D.slab, ASPH = 0x55595b, LINE = 0xeeeeee
  const bx = (D.x[0] + D.x[1]) / 2, bl = D.x[1] - D.x[0]
  // an arrow painted on the asphalt at (x, z), pointing along a (rotation.y)
  const arrow = (x, z, a) => {
    const tx = x + Math.cos(a) * 1.4, tz = z - Math.sin(a) * 1.4
    return [part(box(2.8, .05, .4), LINE, { x, y: .21, z, ry: a }),
      ...[a + 2.4, a - 2.4].map(b => part(box(1.4, .05, .4), LINE, { x: tx + Math.cos(b) * .6, y: .21, z: tz - Math.sin(b) * .6, ry: b }))]
  }
  g.add(mesh(merge([
    part(box(26, 8, 15), 0x2f6fb3), part(gable(26, 15, 2.4, .4), 0x5d6468, { y: 8 }),
    ...[-8, 0, 8].map(x => part(box(6, 5.6, .2), 0x9aa3a8, { x, y: 0, z: 7.55 })),
    // the lot (on its pad, level with the shed), the forecourt in front of the doors and the driveway down to the road:
    // the lot flat on its pad, the rest laid on the ground as it is, up to the roads' edges and level with them there
    drape(L, D.slab, ASPH, .5, .2, undefined, null, true),
    drape(L, [-13, x0 + .5, 7.4, 19], ASPH, .5),
    drape(L, [D.rear - 3.5, D.out + 3.5, z1 - .5, z1 + 9], ASPH),
    // the bays: lines between them, and a stop line at each end
    ...Array.from({ length: D.bays + 1 }, (_, k) => part(box(bl, .05, .2), LINE, { x: bx, y: .21, z: D.z0 + D.w / 2 - k * D.w })),
    ...D.x.map(x => part(box(.2, .05, D.bays * D.w), LINE, { x, y: .21, z: D.z0 + D.w / 2 - D.bays * D.w / 2 })),
    // one way round: up the rear aisle, out along the front one and back along the south
    ...arrow(D.rear, 12, Math.PI / 2), ...arrow(D.rear, -14, Math.PI / 2), ...arrow(D.front, -14, -Math.PI / 2), ...arrow(D.front, 12, -Math.PI / 2), ...arrow(28, D.south, Math.PI),
    // the diesel pump by the way out, and the lamp posts
    part(box(1.4, .3, 3), 0x9aa3a8, { x: D.front + 2.6, y: .2, z: 16 }), part(box(.9, 2.2, 1.4), 0xe4b45c, { x: D.front + 2.6, y: .5, z: 16 }),
    ...[[x0 + .6, z0 + .6], [x1 - .6, z0 + .6], [x1 - .6, z1 - .6], [x0 + .6, -2]].flatMap(([x, z]) => [part(box(.3, 7, .3), 0x777777, { x, z }), part(box(1.4, .3, .5), 0x777777, { x, y: 7, z })]),
  ])))
  const sign = signMesh('KULLO ÅKERI', 12, 2, { w: 512, h: 80, bg: '#fff', fg: '#2f6fb3', font: '800 56px Rubik, sans-serif' })
  sign.position.set(0, 9.2, 7.65)
  g.add(sign)
  return g
}

// Box Schakt: a gravel yard with heaps, a site hut and room for SCHAKT_MAX excavators (shown: one per machine bought);
// with the rock crusher (p_kross) a crusher and its conveyor stand at the back. The first machine is the loader by the
// loading spot (SCHAKT_YARD): it fills each dump truck that comes home (update, from vehicles.dumpers.loading()), and
// the trucks park in the bays on the east side when the drivers have had enough
const SCHAKT_MAX = 6
// the loader: tracks, and an upper part that slews (upper), with a boom, a stick and a bucket on hinges; reach(yaw, d, h,
// curl) puts the bucket's lip d out and h up from the boom's foot, towards yaw (rotation.y), tipped by curl
function loader() {
  const g = new THREE.Group(), Y = 0xf2b630, L1 = 5.4, L2 = 4.4
  g.add(mesh(merge([part(box(5, 1.1, 3.8), 0x2b2b2b), ...[-1.5, 1.5].map(z => part(box(5.4, .5, .9), 0x3a3a3a, { y: .1, z }))])))
  const upper = new THREE.Group(); upper.position.y = 1.1; g.add(upper)
  upper.add(mesh(merge([
    part(box(4.6, 2, 3.2), Y, { x: -.5 }), part(box(1.4, 1.6, 3.2), 0x5d6468, { x: -2.8, y: .2 }),
    part(box(1.8, 1.9, 1.5), 0x9fd3ea, { x: .9, y: 2, z: .7 }), part(box(1.9, .2, 1.6), Y, { x: .9, y: 3.9, z: .7 }),
  ])))
  const boom = new THREE.Group(); boom.position.set(1.6, 1.4, -.6); upper.add(boom)
  boom.add(mesh(merge([part(box(L1, .7, .7), Y, { x: L1 / 2, y: -.35 })])))
  const stick = new THREE.Group(); stick.position.x = L1; boom.add(stick)
  stick.add(mesh(merge([part(box(L2, .55, .55), Y, { x: L2 / 2, y: -.28 })])))
  const bucket = new THREE.Group(); bucket.position.x = L2; stick.add(bucket)
  bucket.add(mesh(merge([part(box(1.5, 1.2, 1.8), 0x444444, { x: .4, y: -1.2 }), part(box(.25, .3, 1.8), 0x777777, { x: 1.2, y: -1.3 })])))
  const lump = mesh(merge([part(cone(.95, .8, 7), 0x9a8a6a, { x: .4, y: -.1 })])); bucket.add(lump)
  const pivot = new THREE.Vector3(1.6, 2.5, -.6)
  return {
    g, lump, pivot,
    reach(yaw, d, h, curl) {
      upper.rotation.y = yaw
      const r = clamp(Math.hypot(d, h), L1 - L2 + .3, L1 + L2 - .1), phi = Math.atan2(h, d)
      const a1 = phi + Math.acos(clamp((L1 * L1 + r * r - L2 * L2) / (2 * L1 * r), -1, 1))
      const a2 = -(Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - r * r) / (2 * L1 * L2), -1, 1)))
      boom.rotation.z = a1; stick.rotation.z = a2; bucket.rotation.z = -(a1 + a2) + curl
    },
    lip(v) { return bucket.localToWorld(v.set(.6, -1, 0)) },
  }
}
function schakt(L) {
  const g = new THREE.Group(), Y = SCHAKT_YARD, [x0, x1, z0, z1] = Y.slab, GRAV = 0xb59a6a, FENCE = 0xd9573f
  const fr = [schaktAt, SITES.schakt], y0 = L.height(...SITES.schakt), gy = (x, z) => L.height(...schaktAt(x, z)) - y0
  const bz = Array.from({ length: Y.bays }, (_, i) => Y.z0 - i * Y.w)
  const fence = (ax, az, bx, bz_) => { const l = Math.hypot(bx - ax, bz_ - az); return part(box(l, 1.4, .3), FENCE, { x: (ax + bx) / 2, y: gy((ax + bx) / 2, (az + bz_) / 2), z: (az + bz_) / 2, ry: -Math.atan2(bz_ - az, bx - ax) }) }
  g.add(mesh(merge([
    // the gravel, and the drive out to r0 (both on the ground, clear of the road)
    drape(L, Y.slab, GRAV, .5, .12, fr), drape(L, [Y.gate - 4.5, Y.gate + 4.5, z1 - .5, 34], GRAV, .5, .12, fr),
    // heaps, the site hut by the gate and the fence round the yard, open at the gate
    part(cone(5, 4.5, 9), 0xa08960, { x: -11, z: -8 }), part(cone(3.6, 3.2, 8), 0x8f8a7a, { x: -4, z: -10 }),
    part(cone(4.4, 4, 9), 0xa08960, { x: Y.heap[0], z: Y.heap[1] }),
    part(box(7, 3, 3.4), 0xf2b630, { x: -11, z: 17 }), part(box(7.4, .3, 3.8), 0x5d6468, { x: -11, y: 3, z: 17 }),
    fence(x0, z0, x1, z0), fence(x0, z0, x0, z1), fence(x1, z0, x1, z1), fence(x0, z1, Y.gate - 5, z1), fence(Y.gate + 5, z1, x1, z1),
    // the parking bays: a concrete strip with a white line between each two
    part(box(x1 - Y.aisle - 2.5, .1, Y.w * Y.bays), 0x9c9a92, { x: (Y.aisle + 2 + x1 - .5) / 2, y: gy(Y.bayX, 4) + .1, z: Y.z0 + Y.w / 2 - Y.w * Y.bays / 2 }),
    ...[...bz.map(z => z + Y.w / 2), bz.at(-1) - Y.w / 2].map(z => part(box(x1 - Y.aisle - 3, .05, .25), 0xeeeeee, { x: (Y.aisle + 2.5 + x1 - .5) / 2, y: gy(Y.bayX, z) + .2, z })),
  ])))
  const sign = signMesh('BOX SCHAKT', 10, 1.7, { w: 512, h: 80, bg: '#f2b630', fg: '#2b2b2b', font: '800 54px Rubik, sans-serif', double: true })
  sign.position.set(-11, 4.6, 18.8)
  g.add(sign)
  const ld = loader(); ld.g.position.set(Y.loader[0], gy(...Y.loader) + .1, Y.loader[1]); g.add(ld.g)
  const machines = [ld.g, ...[[11.5, 6, 2.15], [6.5, -3.5, .15], [-12, 12.5, .3], [-6, -5, -2.2], [-15, -3, 1.4]].map(([x, z, a]) => {
    const e = excavator(); e.position.set(x, gy(x, z) + .2, z); e.rotation.y = a; e.scale.setScalar(.8 * BIG_SIZE); g.add(e); return e
  })]
  machines.forEach(m => { m.visible = false })
  let shown = 0, away = false
  const crusher = mesh(merge([
    part(box(6, 5, 5), 0x5d6468, { x: 2, z: -8 }), part(cone(3, 3, 4), 0x777777, { x: 2, y: 5, z: -8, ry: Math.PI / 4 }),
    part(box(12, .5, 1.4), 0x333333, { x: -6, y: 4, z: -8, rz: -.35 }), part(cone(4, 3.6, 9), 0x9a9a92, { x: -12, z: -1 }),
  ]))
  crusher.visible = false
  g.add(crusher)
  // the loader's two poses: at the heap (its near side, a little up it) and over a truck's bed; f runs through one
  // bucketful while a truck is loaded (vehicles.js LOADING): swing over (to .3), tip (.3 to .55), swing back (to .85), dig
  const toHeap = [Y.heap[0] - Y.loader[0], Y.heap[1] - Y.loader[1]], heapD = Math.hypot(...toHeap)
  const heapPose = { yaw: Math.atan2(-toHeap[1], toHeap[0]), d: heapD - 3.4 - ld.pivot.x, h: -.9 }
  const cur = { yaw: heapPose.yaw, d: heapPose.d, h: heapPose.h + 1.5, curl: .3 }
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _box = new THREE.Box3()
  let tipped = false
  return {
    group: g,
    // n machines (the loader first), and with away one of the others is out at a building site (vehicles.dumpers' kit)
    set(n, kross) { shown = n; machines.forEach((m, i) => { m.visible = i < n && !(away && i === n - 1 && n > 1) }); crusher.visible = !!kross },
    away(on) { if (!!on !== away) { away = !!on; this.set(shown, crusher.visible) } },
    update(dt, load, emit, calm) {
      if (!ld.g.visible || !dt) return
      let want = { ...heapPose, h: heapPose.h + 1.6, curl: .3 }, lump = true
      if (load) {
        // the bed, in the loader's frame
        _box.setFromObject(load.obj.userData.load).getCenter(_v); ld.g.updateWorldMatrix(true, false); ld.g.worldToLocal(_v)
        const dx = _v.x, dz = _v.z, over = { yaw: Math.atan2(-dz, dx), d: Math.hypot(dx, dz) - ld.pivot.x + .4, h: _v.y - ld.pivot.y + 2.4 }
        const f = load.f, sm = (a, b) => smooth(a, b, f)
        const mix = (A, B, k) => ({ yaw: A.yaw + Math.atan2(Math.sin(B.yaw - A.yaw), Math.cos(B.yaw - A.yaw)) * k, d: lerp(A.d, B.d, k), h: lerp(A.h, B.h, k) })
        if (f < .3) want = { ...mix(want, over, sm(.02, .3)), curl: .3 }
        else if (f < .55) { want = { ...over, curl: .3 - 1.9 * Math.sin(Math.PI * sm(.3, .55)) }; lump = f < .4 }
        else if (f < .85) { want = { ...mix(over, heapPose, sm(.55, .85)), curl: .2 }; lump = false }
        else { want = { ...heapPose, h: heapPose.h + Math.sin(Math.PI * sm(.85, 1)) * -.4, curl: .2 + sm(.88, 1) * .3 }; lump = f > .95 }
        if (f >= .38 && f < .55 && !tipped) { tipped = true; if (!calm) { ld.lip(_w); emit.burst(_w.x, _w.y - 1, _w.z, 12, { color: 0x9a8a6a, size: 1.4, grow: 3, life: 1, rise: 2, speed: 4, alpha: .8 }) } }
        if (f > .6) tipped = false
      }
      const k = 1 - Math.exp(-dt * 9)
      cur.yaw += Math.atan2(Math.sin(want.yaw - cur.yaw), Math.cos(want.yaw - cur.yaw)) * k
      cur.d = lerp(cur.d, want.d, k); cur.h = lerp(cur.h, want.h, k); cur.curl = lerp(cur.curl, want.curl, k)
      ld.reach(cur.yaw, cur.d, cur.h, cur.curl)
      ld.lump.visible = lump
    },
  }
}

// Biltema by Kungsporten (p_biltema): a big blue shed with a car park in front (local +z), where the dump trucks park
// for their coffee break (vehicles.dumpers, infra.routes.coffee). The shed is a group of its own (userData.shed), standing on
// y = 0, so it can rise out of the ground while it is built (a crane beside it: userData.crane)
function biltema() {
  const g = new THREE.Group()
  // the car park, ploughed in winter like Kungsporten's (towns.js: the same asphalt and paint)
  // (drawn over the end of its road, which runs on into it just under its top: kit.js MAT.lot)
  const lot = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  lot.userData.noSnow = true
  g.add(lotMesh(merge([
    // reaching east past the shed for the last bays
    part(box(33.2, .2, 32), 0x55595c, { x: 1.6, y: ROAD_UP - .2, z: 4 }),
    // ten bays (infra.routes.coffee), and the lane in front of them, which Biltema's road (r13) comes up into from the east
    ...Array.from({ length: 11 }, (_, k) => part(box(.2, .06, 9), 0xe8e6df, { x: -14.2 + k * 3.2, y: ROAD_UP - .03, z: 5.5 })),
  ]), lot, { shadow: false }))
  const shed = new THREE.Group()
  shed.add(mesh(merge([
    part(box(24, 7, 11), 0x1f5fae, { z: -6 }), part(box(24.4, .4, 11.4), 0x7c7f80, { y: 7, z: -6 }),
    part(box(6, 3.2, .2), 0x9fc3dc, { y: .2, z: -.45 }),
  ])))
  const sign = signMesh('BILTEMA', 12, 2.2, { w: 512, h: 96, bg: '#1f5fae', fg: '#ffffff', font: '800 66px Rubik, sans-serif' })
  sign.position.set(0, 5.2, -.38)
  shed.add(sign)
  g.add(shed)
  const c = crane()
  c.scale.setScalar(.55); c.position.set(15, 0, -14); c.visible = false
  g.add(c)
  g.userData.shed = shed; g.userData.crane = c
  return g
}

// the Snigel petrol station by the E18 (always there): a forecourt with a canopy over two pump islands, a shop at the
// back and a tall price sign towards the motorway; beside it the apron where the tankers deliver (SNIGEL_TANK): the
// underground tanks' lids at its edge and their vent pipes. Its logo is a yellow snail shell with a red rim (snigelLogo)
function snigelLogo(w = 256, h = 256, word = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h
  const g = cv.getContext('2d')
  g.fillStyle = '#ffd21f'; g.fillRect(0, 0, w, h)
  const s = Math.min(w, word ? h * .62 : h) / 256, cx = w / 2 + 6 * s, cy = (word ? h * .36 : h / 2) + 4 * s
  // the snail: a long red foot with two stalks, under a spiral shell
  g.fillStyle = '#e1251b'
  g.beginPath(); g.ellipse(cx - 10 * s, cy + 62 * s, 96 * s, 16 * s, 0, 0, Math.PI * 2); g.fill()
  g.lineWidth = 7 * s; g.strokeStyle = '#e1251b'; g.lineCap = 'round'
  for (const dx of [-8, 8]) { g.beginPath(); g.moveTo(cx - 88 * s, cy + 52 * s); g.lineTo(cx - 108 * s + dx * s, cy - 6 * s); g.stroke(); g.beginPath(); g.arc(cx - 108 * s + dx * s, cy - 8 * s, 6 * s, 0, Math.PI * 2); g.fill() }
  g.fillStyle = '#ffe680'; g.beginPath(); g.arc(cx + 10 * s, cy, 64 * s, 0, Math.PI * 2); g.fill()
  g.lineWidth = 9 * s; g.stroke()
  g.beginPath()
  for (let t = 0; t < Math.PI * 5.2; t += .05) { const r = 58 * s * (1 - t / (Math.PI * 5.6)); g.lineTo(cx + 10 * s + Math.cos(t) * r, cy + Math.sin(t) * r) }
  g.stroke()
  if (word) {
    g.fillStyle = '#e1251b'; g.font = `900 ${Math.round(h * .2)}px Rubik, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText('SNIGEL', w / 2, h * .84)
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
// the price sign: behind the shop, beside its +x end
const SIGN = [10.2, -10.2]
function snigel(L) {
  const g = new THREE.Group()
  const Y = 0xffd21f, R = 0xe1251b, T = SNIGEL_TANK
  // the lot west of the forecourt and the strip along its front, and the forecourt itself (drawn over the end of r23,
  // which runs on into it just under its top: MAT.lot)
  g.add(lotMesh(merge([
    drape(L, T.lot, 0x8c8e8d, .5, ROAD_UP, [snigelAt, SITES.snigel], null, true),
    // (and on it, so they show over it: the pump islands, the raggare's meet bays, the tanks' lids in their yellow box)
    ...SNIGEL_PUMPS.ISLANDS.map(z => part(box(6.4, .3, 1.3), 0xb9b6ad, { z })),
    // the raggare's meet bays along the lot's west edge (SNIGEL_MEET): white lines between them
    ...[...SNIGEL_MEET.Z.map(z => z - 1.4), SNIGEL_MEET.Z.at(-1) + 1.4].map(z => part(box(5, .03, .12), 0xf2f2ee, { x: -47, y: ROAD_UP, z })),
    part(box(.1, .03, 2.9), Y, { x: T.lids[0][0] - .75, y: ROAD_UP, z: (T.lids[0][1] + T.lids[1][1]) / 2 }), part(box(.1, .03, 2.9), Y, { x: T.lids[0][0] + .75, y: ROAD_UP, z: (T.lids[0][1] + T.lids[1][1]) / 2 }),
    ...T.lids.map(([x, z]) => part(cyl(.42, .42, .08, 14), 0x3b3d3e, { x, y: ROAD_UP - .05, z })),
  ]), MAT.lot))
  g.add(mesh(merge([
    // the tanks' vent pipes at the back
    ...[-.5, .5].flatMap(dz => [part(cyl(.09, .09, 4.4, 8), 0x9aa0a3, { x: T.vents[0], z: T.vents[1] + dz }), part(cyl(.16, .16, .3, 8), 0x5d6468, { x: T.vents[0], y: 4.4, z: T.vents[1] + dz })]),
    // the shop at the forecourt's back (local -z)
    part(box(14, 4.2, 6), 0xf4f2ec, { z: -8.5 }), part(box(14.4, .7, 6.4), R, { y: 4.2, z: -8.5 }), part(box(14.1, .15, 6.1), 0x7c7f80, { y: 4.85, z: -8.5 }),
    part(box(10, 2.6, .12), 0x9fc3dc, { y: .45, z: -5.45 }), part(box(1.6, 2.4, .14), 0x5b6d78, { x: 5, y: .3, z: -5.44 }),
    // the canopy on four posts, white with a yellow and red edge, over two pump islands along the way in (SNIGEL_PUMPS:
    // the cars fill up in the lanes either side of them)
    ...[[-6.5, 0], [6.5, 0], [-6.5, 6], [6.5, 6]].map(([x, z]) => part(box(.5, 5, .5), 0xe9e9e4, { x, z })),
    part(box(17, .7, 11), 0xf4f4f0, { y: 5, z: 3 }), part(box(17.2, .45, 11.2), Y, { y: 5.05, z: 3 }), part(box(17.3, .16, 11.3), R, { y: 5.5, z: 3 }),
    ...SNIGEL_PUMPS.ISLANDS.flatMap(z => [
      // (each pump: a red body, a dark display on each side, a yellow cap on top of it)
      ...[-1.7, 1.7].flatMap(x => [part(box(.6, 1.3, .9), R, { x, y: .3, z }), part(box(.66, .5, .96), Y, { x, y: 1.6, z }),
        part(box(.4, .45, .04), 0x1d2226, { x, y: 1.05, z: z + .47 }), part(box(.4, .45, .04), 0x1d2226, { x, y: 1.05, z: z - .47 })])]),
    // the price sign behind the shop beside its +x end (SIGN; clear of where the tankers turn)
    // (on two legs either side of the boards, along them: local x turned -45°)
    ...[-2.55, 2.55].map(d => part(box(.4, 14.6, .4), 0x7c7f80, { x: SIGN[0] + d * Math.SQRT1_2, z: SIGN[1] + d * Math.SQRT1_2, ry: -Math.PI / 4 })),
    part(box(5.5, .3, .5), 0x7c7f80, { x: SIGN[0], y: 14.6, z: SIGN[1], ry: -Math.PI / 4 }),
  ])))
  const logo = snigelLogo()
  // the logo on the canopy's front and back, on the shop, and at the top of the price sign
  // (the canopy's on a panel standing just clear of its rim, which reaches 8.65 and -2.65; the shop's beside its window)
  const logoMat = new THREE.MeshStandardMaterial({ map: logo, roughness: .5 })
  for (const [x, y, z, ry, s, panel] of [[0, 5.35, 8.8, 0, 2.2, true], [0, 5.35, -2.8, Math.PI, 2.2, true], [-6, 3.1, -5.34, 0, 1.5, false]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), logoMat)
    m.position.set(x, y, z); m.rotation.y = ry; g.add(m)
    if (panel) { const b = mesh(merge([part(box(s + .1, s + .1, .1), Y, { y: -(s + .1) / 2, z: -.06 })])); b.position.copy(m.position); b.rotation.y = ry; g.add(b) }
  }
  const word = signMesh('SNIGEL', 6, 1.1, { w: 384, h: 72, bg: '#ffd21f', fg: '#e1251b', font: '900 56px Rubik, sans-serif' })
  word.position.set(0, 3.62, -5.34); g.add(word)
  const top = new THREE.Mesh(twoSided(4.4, 4.4), new THREE.MeshStandardMaterial({ map: logo, roughness: .5 }))
  top.position.set(SIGN[0], 12.3, SIGN[1]); top.rotation.y = -Math.PI / 4; g.add(top)
  const prices = signMesh('95 E10   2,19\nDIESEL   1,99\nKORV   3,50', 4.4, 3, { w: 256, h: 176, bg: '#1b1b1b', fg: '#ffd21f', font: '700 30px Rubik, sans-serif', double: true })
  prices.position.set(SIGN[0], 8.4, SIGN[1]); prices.rotation.y = -Math.PI / 4; g.add(prices)
  return g
}

// Hax Bil & Plåt (SITES.haxGarage, HAX_GARAGE): a long low workshop along the back of a gravelled yard, its three doors open
// (dark inside) towards the yard, where the road cars nose in to be seen to; a sign on the roof, an old wreck and a pile of
// tyres by the end wall
function haxGarage(L) {
  const g = new THREE.Group(), toW = (lx, lz) => HAX_GARAGE.at(lx, lz)
  const wall = 0xd9cfbd, trim = 0x2f5f8f
  // the yard: flat on its pad right to its edges, over the end of the Hax road (kit.js lotMesh)
  g.add(lotMesh(drape(L, [-13, 13, -9.5, 9.5], 0x8f8a80, .5, ROAD_UP, [toW, SITES.haxGarage], null, true), MAT.lot))
  g.add(mesh(merge([
    part(box(22, 4.4, 6), wall, { x: -1.5, z: -6 }), part(box(22.4, .5, 6.6), 0x6b6f72, { x: -1.5, y: 4.4, z: -6 }),
    part(box(22.1, .6, .1), trim, { x: -1.5, y: 3.6, z: -2.95 }),
    // the open doors: dark inside, a frame round each
    ...HAX_GARAGE.DOORS.flatMap(x => [part(box(3.4, 3.2, .1), 0x24282b, { x, y: .2, z: -2.94 }), part(box(.2, 3.4, .14), trim, { x: x - 1.8, y: .2, z: -2.93 }), part(box(.2, 3.4, .14), trim, { x: x + 1.8, y: .2, z: -2.93 })]),
    // the tyres by the end wall, and a wreck waiting for parts
    ...[0, 1, 2, 3].map(i => part(cyl(.45, .45, .3, 10), 0x1d1f21, { x: 10.8, y: .2 + i * .3, z: -7.5 })),
    ...[0, 1, 2].map(i => part(cyl(.45, .45, .3, 10), 0x1d1f21, { x: 11.8, y: .2 + i * .3, z: -6.8 })),
    part(box(4, 1.1, 1.8), 0x8a5a3a, { x: -10.5, y: .4, z: 6.5, ry: .3 }), part(box(2, .8, 1.6), 0x7a4e33, { x: -10.8, y: 1.4, z: 6.4, ry: .3 }),
  ])))
  const sign = signMesh('HAX BIL & PLÅT', 9, 1.2, { w: 512, h: 72, bg: '#2f5f8f', fg: '#f4f1ea', font: '800 50px Rubik, sans-serif' })
  sign.position.set(-1.5, 5.3, -3.1); g.add(sign)
  return g
}

// the Benkku statue (p_benkku): a gold man on a stone plinth, arms out. fall(): pulled over onto its back (local -z)
function benkku() {
  const g = new THREE.Group()
  const gold = new THREE.MeshStandardMaterial({ color: 0xe2b43c, metalness: .85, roughness: .3 })
  g.add(mesh(merge([part(box(6, 1.6, 6), 0x8d8b84, { y: 0 }), part(box(4.6, .4, 4.6), 0xa9a69c, { y: 1.6 })])))
  const man = new THREE.Group()
  const p = (geo, x, y, z, rz = 0) => { const m = new THREE.Mesh(geo, gold); m.position.set(x, y, z); m.rotation.z = rz; m.castShadow = true; man.add(m) }
  p(box(.9, 3.4, .9), -.7, 1.7, 0); p(box(.9, 3.4, .9), .7, 1.7, 0) // legs
  p(box(2.6, 3.6, 1.4), 0, 5.2, 0) // body
  p(box(.8, 3, .8), -1.9, 6, 0, -.9); p(box(.8, 3, .8), 1.9, 6, 0, .9) // arms, raised
  p(new THREE.SphereGeometry(1, 14, 10), 0, 8, 0) // head
  man.position.y = 1.8
  // it falls about its base: a pivot at the back edge of the plinth
  const pivot = new THREE.Group(); pivot.position.set(0, 1.8, -1.2); man.position.set(0, 0, 1.2); pivot.add(man); g.add(pivot)
  let k = 0, target = 0
  return {
    group: g,
    // sync calls this on every change: only a change of state moves it (so a fall under way isn't cut short)
    set(down, animate) {
      if ((down ? 1 : 0) === target) return
      target = down ? 1 : 0; if (!animate) k = target; pivot.rotation.x = -(k * k) * Math.PI / 2
    },
    update(dt) { if (k === target) return; k = Math.min(target, k + dt / 1.4); pivot.rotation.x = -(k * k) * Math.PI / 2 },
  }
}

// Radio Gupi on Teleberget (p_gupi): a lattice mast, three legs painted red and white in bands, tapering to the top,
// with dishes on its sides, an aviation light at the top and half way up (lit at night, MAT.red), on a concrete footing.
// The station's hut stands down on the flat at the hill's foot (gupiHut, SITES.gupiHut), a cable up to the mast on poles
const GUPI_H = 30
function gupiMast() {
  const g = new THREE.Group(), mast = new THREE.Group(), parts = [], hut = [], RED = 0xd23b2c, WHITE = 0xf1efe8, STEEL = 0x8c9196
  // a bar of thickness t from p to q
  const bar = (p, q, t, color) => {
    const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), len = d.length()
    const geo = box(len, t, t)
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()))
    geo.translate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2)
    parts.push(part(geo, color))
  }
  const leg = (i, y) => { const r = lerp(2.6, .7, y / GUPI_H), a = i * Math.PI * 2 / 3 + .4; return [Math.cos(a) * r, y + .4, Math.sin(a) * r] }
  const N = 8, step = GUPI_H / N
  for (let k = 0; k < N; k++) {
    const y0 = k * step, y1 = y0 + step, c = k % 2 ? WHITE : RED
    for (let i = 0; i < 3; i++) {
      bar(leg(i, y0), leg(i, y1), .34, c)
      bar(leg(i, y1), leg((i + 1) % 3, y1), .14, STEEL)
      bar(leg(i, y0), leg((i + 1) % 3, y1), .1, STEEL)
    }
  }
  // the whip on top, the dishes, the concrete footing
  bar([0, GUPI_H + .4, 0], [0, GUPI_H + 6, 0], .22, RED)
  for (const [y, a] of [[17, .4], [22, 2.5], [12, 4.4]]) {
    const r = lerp(2.6, .7, y / GUPI_H) + .4, dish = new THREE.CylinderGeometry(1.1, .8, .35, 16).rotateZ(Math.PI / 2)
    dish.rotateY(-a); dish.translate(Math.cos(a) * r, y, Math.sin(a) * r); parts.push(part(dish, 0xe9e7e0))
  }
  hut.push(part(box(7, .6, 7), 0xa9a69c, { y: 0 }))
  mast.add(mesh(merge(parts))); g.add(mesh(merge(hut)), mast)
  // the aviation lights
  for (const y of [GUPI_H + 6.2, GUPI_H / 2]) { const l = new THREE.Mesh(new THREE.BoxGeometry(.7, .7, .7), MAT.red); l.position.set(0, y, 0); mast.add(l) }
  // mast: hidden while it is on its way (bought after Hammars sank: game.js GUPI_LATE)
  return { group: g, mast }
}
// the station's hut (white, a flat roof, a door, a sign on the roof edge, its front local +z) on a concrete slab, and
// the cable from its roof up the hill to the mast (at, its world position, 6 up its side) on wooden poles: all in world
// coordinates, one group (it sinks with Hammars: flood.js)
function gupiHut(L, at) {
  const g = new THREE.Group(), [hx, hz] = SITES.gupiHut, a = SITES.gupiHutA, hy = L.height(hx, hz)
  const hut = new THREE.Group()
  hut.add(mesh(merge([
    part(box(9.4, .4, 6), 0xa9a69c, { y: -.2 }),
    part(box(7.6, 3, 4), 0xf3f1ea), part(box(8, .3, 4.4), 0x4d5357, { y: 3 }), part(box(1.2, 2.1, .1), 0x2f6fb3, { x: -1.8, z: 2.05 }),
    // where the cable comes in: a box on the roof at the back
    part(box(.6, .5, .6), 0x6b7074, { x: 3, y: 3.3, z: -1.4 }),
  ])))
  const sign = signMesh('RADIO GUPI', 5.2, 1, { w: 512, h: 98, bg: '#d23b2c', fg: '#fff', font: '800 60px Rubik, sans-serif', double: true })
  sign.position.set(0, 3.75, 2.25); hut.add(sign)
  hut.position.set(hx, hy, hz); hut.rotation.y = a; g.add(hut)
  // the cable: from the roof box, over two poles, to the mast
  const c = Math.cos(a), sn = Math.sin(a), start = [hx + 3 * c - 1.4 * sn, hy + 3.6, hz - 3 * sn - 1.4 * c]
  const d = Math.hypot(at[0] - start[0], at[2] - start[2]), ux = (at[0] - start[0]) / d, uz = (at[2] - start[2]) / d
  const end = [at[0] - ux * 1.4, at[1], at[2] - uz * 1.4], pts = [start]
  const parts = []
  for (const f of [1 / 3, 2 / 3]) {
    const x = lerp(start[0], end[0], f), z = lerp(start[2], end[2], f)
    // (a pole's foot well into the ground, where the slope is lowest round it)
    // (cyl and box stand on y: the pole from a unit under the ground, the crossbar at its top, the cable on that)
    const y = Math.min(...[[0, 0], [.6, 0], [-.6, 0], [0, .6], [0, -.6]].map(([a, b]) => L.height(x + a, z + b))) - 1
    parts.push(part(cyl(.13, .16, 5.4, 8), 0x6b4f35, { x, y, z }), part(box(.9, .12, .12), 0x6b4f35, { x, y: y + 5.28, z, ry: Math.atan2(-uz, ux) + Math.PI / 2 }))
    pts.push([x, y + 5.42, z])
  }
  pts.push(end)
  // (each span sags a little in the middle)
  for (let i = 1; i < pts.length; i++) {
    const A = pts[i - 1], B = pts[i], n = 8, span = Math.hypot(B[0] - A[0], B[2] - A[2]), sag = span * .035
    for (let k = 0; k < n; k++) {
      const q = t => [lerp(A[0], B[0], t), lerp(A[1], B[1], t) - sag * 4 * t * (1 - t), lerp(A[2], B[2], t)]
      const p0 = q(k / n), p1 = q((k + 1) / n), dv = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), len = dv.length()
      const geo = box(len, .07, .07)
      geo.translate(0, -.035, 0)
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dv.normalize()))
      geo.translate((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2)
      parts.push(part(geo, 0x1d1f21))
    }
  }
  g.add(mesh(merge(parts)))
  return g
}

// Strömsbergs kraftverk by Borgå å in Saxby: a red-brick power station, always there; the fish ladder (p_strom)
// is a row of pools stepping down the bank to the river (local -x), each a little lower than the last
function strom() {
  const g = new THREE.Group()
  g.add(mesh(merge([
    part(box(12, 7, 8), 0x9b4a35, { x: 2 }), part(gable(12, 8, 2.6, .5), 0x3f4446, { x: 2, y: 7 }),
    ...[-1.5, 2, 5.5].map(x => part(box(1.4, 2.2, .2), 0x3b4a55, { x, y: 1.4, z: 4.05 })),
    part(box(1.2, 9, 1.2), 0x7a3b2b, { x: 6.5, z: -2.5 }),
  ])))
  const sign = signMesh('STRÖMSBERG', 7, 1.2, { w: 512, h: 80, bg: '#fbf8ef', fg: '#7a2f2a', font: '800 54px Rubik, sans-serif' })
  sign.position.set(2, 5.2, 4.15)
  g.add(sign)
  const water = new THREE.MeshStandardMaterial({ color: 0x5aa9d6, roughness: .2 })
  water.userData.noSnow = true
  const ladder = new THREE.Group()
  for (let i = 0; i < 6; i++) {
    const y = 1.6 - i * .28
    ladder.add(mesh(merge([part(box(2.4, .5, 3.2), 0x9a9a92, { x: -5 - i * 2.2, y: y - .5, z: 2 })])))
    const w = new THREE.Mesh(box(2, .12, 2.6), water); w.position.set(-5 - i * 2.2, y, 2); ladder.add(w)
  }
  ladder.visible = false
  g.add(ladder)
  return { group: g, set(on) { ladder.visible = !!on } }
}

function rink() {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256
  const c = cv.getContext('2d')
  c.fillStyle = '#eef6fa'; c.fillRect(0, 0, 512, 256)
  c.fillStyle = '#d63f2e'; c.fillRect(253, 0, 6, 256)
  c.fillStyle = '#2f6fb3'; c.fillRect(170, 0, 8, 256); c.fillRect(334, 0, 8, 256)
  c.strokeStyle = '#2f6fb3'; c.lineWidth = 3; c.beginPath(); c.arc(256, 128, 36, 0, 7); c.stroke()
  c.strokeStyle = '#d63f2e'; for (const [x, y] of [[90, 70], [90, 186], [422, 70], [422, 186]]) { c.beginPath(); c.arc(x, y, 26, 0, 7); c.stroke() }
  c.fillStyle = 'rgba(0,0,0,.6)'; c.font = '700 28px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText('TJUSTERBY HÖ', 256, 138)
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace
  const g = new THREE.Group()
  const ice = new THREE.Mesh(new THREE.PlaneGeometry(28, 14).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: .15, metalness: .1 }))
  ice.position.y = .3; ice.receiveShadow = true
  g.add(ice)
  const boards = []
  for (const s of [-1, 1]) { boards.push(part(box(28.4, 1.1, .3), 0xf4f4f2, { z: s * 7.1 }), part(box(.3, 1.1, 14.4), 0xf4f4f2, { x: s * 14.1 }), part(box(28.4, .2, .32), 0x2f6fb3, { z: s * 7.1, y: 1.1 }), part(box(.32, .2, 14.4), 0x2f6fb3, { x: s * 14.1, y: 1.1 })) }
  for (const [x, z] of [[-15, -8], [15, -8], [-15, 8], [15, 8]]) boards.push(part(box(.35, 11, .35), 0x777777, { x, z }), part(box(2, .8, .6), 0x444444, { x, z, y: 11 }))
  boards.push(part(box(16, 1.2, 3), 0x7a5a3a, { z: 10 }), part(box(16, 1.2, 1.5), 0x7a5a3a, { z: 11, y: 1.2 }))
  g.add(mesh(merge(boards)))
  const lampGeo = box(1.6, .4, .5)
  for (const [x, z] of [[-15, -8], [15, -8], [-15, 8], [15, 8]]) { const l = new THREE.Mesh(lampGeo, MAT.lamp); l.position.set(x, 11.6, z); g.add(l) }
  // a few players
  const players = []
  for (let k = 0; k < 6; k++) {
    const p = mesh(merge([part(cyl(.45, .5, 1.4, 6), k < 3 ? 0xd63f2e : 0x2f6fb3, { y: .2 }), part(new THREE.SphereGeometry(.38, 8, 6), 0xf4f4f2, { y: 1.9 }), part(box(.12, .1, 1.6), 0x333333, { x: .4, y: .2, z: .5, ry: .4 })]))
    p.position.y = .3
    g.add(p); players.push({ p, ph: k * 1.1, r: 3 + k % 3 * 2.2 })
  }
  g.userData.players = players
  return g
}

// Tolkis bollplan: grass with painted lines, two goals, and a summer game of eight players and a ball (see update).
const PITCH = [34, 22]
function pitch() {
  const [W, D] = PITCH, cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * D / W)
  const c = cv.getContext('2d'), H = cv.height, sx = 512 / W, sz = H / D
  for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? '#5e9a46' : '#66a34d'; c.fillRect(i * 512 / 12, 0, 512 / 12 + 1, H) }
  c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 3
  const x0 = sx, y0 = sz, x1 = 512 - x0, y1 = H - y0
  c.strokeRect(x0, y0, x1 - x0, y1 - y0)
  c.beginPath(); c.moveTo(256, y0); c.lineTo(256, y1); c.stroke()
  c.beginPath(); c.arc(256, H / 2, 2.6 * sx, 0, 7); c.stroke()
  for (const [a, d] of [[x0, 1], [x1, -1]]) {
    c.strokeRect(Math.min(a, a + d * 4.3 * sx), H / 2 - 5.4 * sz, 4.3 * sx, 10.8 * sz)
    c.strokeRect(Math.min(a, a + d * 1.5 * sx), H / 2 - 2.6 * sz, 1.5 * sx, 5.2 * sz)
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace
  const g = new THREE.Group()
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: .95 }))
  grass.position.y = .12; grass.receiveShadow = true
  g.add(grass)
  // the goals: white posts and crossbar, a see-through net sloping back from the bar to the ground
  const parts = [], net = []
  for (const s of [-1, 1]) {
    const x = s * (W / 2 - .1)
    parts.push(part(box(.18, 1.9, .18), 0xf4f4f2, { x, z: -2.1 }), part(box(.18, 1.9, .18), 0xf4f4f2, { x, z: 2.1 }),
      part(box(.18, .18, 4.4), 0xf4f4f2, { x, y: 1.75 }))
    const back = new THREE.PlaneGeometry(4.2, 2.1).rotateY(Math.PI / 2).rotateZ(s * .45)
    net.push(back.translate(x + s * .5, .95, 0))
    for (const z of [-2.1, 2.1]) net.push(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 1.9, z),
      new THREE.Vector3(x + s * .05, 1.9, z), new THREE.Vector3(x, 0, z), new THREE.Vector3(x + s * .05, 1.9, z), new THREE.Vector3(x + s * 1.3, 0, z)]))
  }
  g.add(mesh(merge(parts)))
  const netMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f0, transparent: true, opacity: .45, side: THREE.DoubleSide, depthWrite: false, roughness: 1 })
  for (const geo of net) { if (!geo.attributes.normal) geo.computeVertexNormals(); g.add(new THREE.Mesh(geo, netMat)) }
  const ball = mesh(new THREE.SphereGeometry(.3, 8, 6), new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: .6 }))
  ball.position.y = .4
  const team = new THREE.Group(), players = [], k0 = W / 22
  for (let k = 0; k < 8; k++) {
    // shirts orange and blue, the keepers in green and yellow; black shorts, white socks, arms in the shirt's colour.
    // box() stands on its base: each part's y is where it starts
    const keeper = k % 4 === 0, shirt = keeper ? (k < 4 ? 0x3d9a4a : 0xe6c13a) : k < 4 ? 0xd6862e : 0x3c5a99, sk = skin[k % 3]
    const p = mesh(merge([
      ...[-.12, .12].map(z => part(box(.16, .58, .16), 0xf4f4f2, { z })),
      part(box(.32, .3, .42), 0x222222, { y: .56 }),
      part(box(.3, .62, .46), shirt, { y: .84 }),
      ...[-.3, .3].map(z => part(box(.13, .56, .13), shirt, { y: .9, z })),
      part(new THREE.SphereGeometry(.2, 10, 8), sk, { y: 1.66 }),
      part(new THREE.SphereGeometry(.21, 10, 6, 0, 6.3, 0, 1.3), k % 3 ? 0x4a3322 : 0xd9c48a, { y: 1.69 }),
    ]))
    p.position.y = .12
    // the first of each side keeps goal; the others hold a home spot and run at the ball when it is near
    const side = k < 4 ? -1 : 1
    const home = keeper ? [side * (W / 2 - 2), 0] : [side * [0, 6, 3, 3][k % 4] * .9 * k0, [0, 0, -4.5, 4.5][k % 4]]
    team.add(p); players.push({ p, side, keeper, home, x: home[0], z: home[1], ph: k * 1.7 })
  }
  team.add(ball)
  g.add(team)
  g.userData.game = { team, ball, players }
  return g
}

function swimHall() {
  const g = new THREE.Group()
  g.add(mesh(merge([
    part(box(24, 6, 15), 0xe9e4da),
    part(new THREE.CylinderGeometry(9, 9, 24, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).rotateY(Math.PI / 2).scale(1, .45, .85), 0x6aa6c8, { y: 6 }),
  ])))
  const glass = new THREE.Mesh(new THREE.BoxGeometry(20, 3.6, .3).translate(0, 1.8, 0), MAT.glass)
  glass.position.set(0, 1, 7.6)
  g.add(glass)
  const sign = signMesh('SIMHALL 31°', 9, 1.6, { w: 512, h: 90, bg: '#2f8fae', fg: '#fff', font: '700 56px Rubik, sans-serif' })
  sign.position.set(0, 5.2, 7.62)
  g.add(sign)
  return g
}

// a bus stop's bays (an entry of L.stops): asphalt beside the road on each side, out to the bay's edge, and a kerb
// along the back of each, round the tapers
export function busBays(L, st) {
  const [cx, cz] = st.Q, y0 = L.height(cx, cz), g = new THREE.Group(), parts = [], span = BAY.L + BAY.T
  for (const b of st.bays) {
    parts.push(drape(L, [-span - 4, span + 4, -span - 4, span + 4], 0x55595b, .5, .24, [(x, z) => [cx + x, cz + z], st.Q], b.shape))
    // the kerb: one smooth piece along the bay's edge, round the tapers: its height eased along it (the ground's, a
    // running mean), and its foot reaching down into the ground
    // (the road's direction over a few units either side, and the line then eased: the road is a polyline, and its
    // corners would otherwise show as steps in the kerb where the road bends)
    const edge = u => { const w = st.hw + BAY.W * (1 - smooth(BAY.L, span, Math.abs(u))), p = st.at(u), a = st.at(u - 2.5), q = st.at(u + 2.5), l = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, r = [-(q[1] - a[1]) / l * b.side, (q[0] - a[0]) / l * b.side]; return [p[0] + r[0] * (w + .2), p[1] + r[1] * (w + .2)] }
    let E = [], ST = .5
    for (let u = -span; u <= span + 1e-6; u += ST) E.push(edge(u))
    for (let pass = 0; pass < 3; pass++) E = E.map((p, i) => { if (i < 2 || i > E.length - 3) return p; let x = 0, z = 0; for (let k = -2; k <= 2; k++) { x += E[i + k][0]; z += E[i + k][1] } return [x / 5, z / 5] })
    const gy = E.map(p => Math.max(L.height(...p), L.groundY ? L.groundY(...p) : -Infinity))
    const ys = gy.map((_, i) => { let t = 0, n = 0; for (let k = -4; k <= 4; k++) if (gy[i + k] !== undefined) { t += gy[i + k]; n++ } return Math.max(t / n, gy[i]) })
    const pos = [], idx = []
    E.forEach((p, i) => {
      const a = E[Math.max(0, i - 1)], c = E[Math.min(E.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1
      const nx = -(c[1] - a[1]) / l * .16, nz = (c[0] - a[0]) / l * .16, top = ys[i] + .42 - y0, foot = Math.min(gy[i], ys[i]) - .25 - y0
      for (const [sx, y] of [[-1, foot], [-1, top], [1, top], [1, foot]]) pos.push(p[0] + nx * sx - cx, y, p[1] + nz * sx - cz)
    })
    for (let i = 0; i + 1 < E.length; i++) for (let f = 0; f < 3; f++) {
      const a = i * 4 + f, b2 = a + 1, c = a + 4, d = a + 5
      idx.push(a, b2, c, b2, d, c, a, c, b2, b2, c, d)
    }
    // the ends closed
    for (const o of [0, (E.length - 1) * 4]) idx.push(o, o + 1, o + 2, o, o + 2, o + 3, o, o + 2, o + 1, o, o + 3, o + 2)
    // (each face both ways round, so whichever way the bay runs it is seen from outside; flat-shaded)
    let kg = new THREE.BufferGeometry(); kg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); kg.setIndex(idx)
    kg = kg.toNonIndexed(); kg.computeVertexNormals()
    parts.push(part(kg, 0xc9c6bd))
  }
  const m = mesh(merge(parts)); m.receiveShadow = true
  g.position.set(cx, y0, cz); g.add(m)
  return g
}

// Borgå busstation (BUS_ST in land.js): asphalt on the gentle slope beside Lovisavägen, up to its edge, a kerbed
// platform with a shelter on it, lamp posts and a sign by the road. Drawn turned BUS_ST_A at SITES.busSt
function busStation(L) {
  const B = BUS_ST, y0 = L.height(...SITES.busSt), parts = []
  const gy = (lx, lz) => { const p = busStAt(lx, lz); return Math.max(L.height(...p), L.groundY ? L.groundY(...p) : -Infinity) - y0 }
  parts.push(drape(L, B.slab, 0x55595b, .5, .2, [busStAt, SITES.busSt]))
  // the platform: its top a sheet on the ground, raised, with a kerb round it
  const [px0, px1, pz0, pz1] = B.platform
  parts.push(drape(L, B.platform, 0xb9b6ad, .5, .46, [busStAt, SITES.busSt], null, false, false))
  const kerb = (ax, az, bx, bz) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az)))
    for (let k = 0; k < n; k++) {
      const x = lerp(ax, bx, (k + .5) / n), z = lerp(az, bz, (k + .5) / n), l = Math.hypot(bx - ax, bz - az) / n
      const g = box(l + .05, .62, .3); g.rotateY(-Math.atan2(bz - az, bx - ax)); g.translate(x, gy(x, z) + .17, z)
      parts.push(part(g, 0xc9c6bd))
    }
  }
  kerb(px0, pz0, px1, pz0); kerb(px1, pz0, px1, pz1); kerb(px1, pz1, px0, pz1); kerb(px0, pz1, px0, pz0)
  // a painted line where the bus stops, and lamp posts
  parts.push(part(box(.3, .05, 3), 0xf2d04a, { x: B.stop[0] + 5.6, y: gy(B.stop[0] + 5.6, 0) + .26, z: 0 }))
  for (const [x, z] of [[px0 + 1, pz1 - .6], [px1 - 1, pz1 - .6], [B.slab[0] + 4, B.slab[2] + .8], [B.slab[1] - 1, B.slab[2] + .8]]) {
    const y = gy(x, z)
    parts.push(part(box(.3, 7, .3), 0x777777, { x, y, z }), part(box(.5, .3, 1.4), 0x777777, { x, y: y + 7, z: z + (z > 0 ? -.5 : .5) }))
  }
  // the sign's posts, by the way in
  for (const x of [-6.2, 1.2]) parts.push(part(box(.25, 4.2, .25), 0x777777, { x, y: gy(x, 10.2), z: 10.2 }))
  const g = new THREE.Group(), m = mesh(merge(parts)); m.receiveShadow = true; g.add(m)
  // the shelter on the platform, open towards the buses (-z)
  const sh = busStop(), sx = (px0 + px1) / 2 - 1, sz = (pz0 + pz1) / 2 + .2
  sh.position.set(sx, gy(sx, sz) + .46, sz); sh.rotation.y = Math.PI; g.add(sh)
  const sign = signMesh('BORGÅ BUSSTATION', 8, 1.3, { w: 512, h: 84, bg: '#1d5fa8', fg: '#fff', font: '800 50px Rubik, sans-serif', double: true })
  sign.position.set(-2.5, Math.max(gy(-6.2, 10.2), gy(1.2, 10.2)) + 4.2, 10.2); g.add(sign)
  return g
}

// a turning loop off the road (an entry of L.loops): asphalt over the ground up to the road's edge, round a kerbed
// grass island with a few shrubs (Lovisa's, at Valkom)
export function turnLoop(L, lp, seed) {
  const [cx, cz] = lp.C, y0 = L.height(cx, cz), r = 14
  const shape = (x, z) => Math.min(...lp.drive.map(P => dLine(x, z, P))) - 2.4
  const g = new THREE.Group(); g.position.set(cx, y0, cz)
  const kerb = part(cyl(lp.R - .95, lp.R - .8, .5, 40), 0xc9c6bd, { y: .1 }), grass = part(cyl(lp.R - 1.2, lp.R - 1.2, .52, 40), 0x7fae55, { y: .12 })
  const rs = rng(seed), bush = []
  for (let i = 0; i < 4; i++) { const a = i / 4 * 6.28 + rs() * .6, d = i ? rs.range(1.2, lp.R - 2.6) : 0, sz = i ? rs.range(.6, .9) : 1.1; bush.push(part(new THREE.IcosahedronGeometry(sz, 0), rs.pick([0x3f7a3a, 0x4f8a43, 0x5c9a4a]), { x: Math.cos(a) * d, y: .5 + sz * .5, z: Math.sin(a) * d })) }
  // (the island: on the ground at its middle; the pad keeps that level)
  const loop = mesh(merge([drape(L, [-r, r, -r, r], 0x55595b, .5, .14, [(x, z) => [cx + x, cz + z], lp.C], shape), kerb, grass, ...bush]))
  loop.receiveShadow = true; g.add(loop)
  return g
}

function busStop() {
  const g = new THREE.Group()
  g.add(mesh(merge([
    part(box(5, .3, 2), 0x5d6468, { y: 3 }), part(box(.2, 3, 2), 0x5d6468, { x: -2.4 }), part(box(4.8, 3, .1), 0x9fd3ea, { z: -1 }),
    part(box(3, .4, .8), 0x7a5a3a, { y: .9, z: -.4 }), part(cyl(.1, .1, 4, 6), 0x777777, { x: 3.4 }),
    part(box(8, .3, 3.6), 0xb9b6ad, { y: -.05, z: .5 }), // the platform
  ])))
  const s = signMesh('🚌 BUSS', 1.6, 1.1, { w: 128, h: 88, bg: '#1d5fa8', fg: '#fff', font: '700 26px Rubik, sans-serif', double: true })
  s.position.set(3.4, 3.6, 0)
  g.add(s)
  return g
}

// ---------- people ----------
const SIGN_TEXTS = ['NEJ!', 'VÅR BY!', 'EI!', 'STOPP!', 'HÖ > MOLN', 'RÄDDA\nTJUSTERBY', 'BORT MED\nKUVERTEN', 'TYST!']
const signTex = SIGN_TEXTS.map(t => signTexture(t, { w: 128, h: 96, bg: '#fbfaf4', fg: '#c8312a', font: '800 30px Rubik, sans-serif', border: '#16221d' }))
const skin = [0xf0c6a4, 0xe0b08a, 0xf3d2b8]
const shirts = [0x3c5a99, 0xd6862e, 0x7b3f8f, 0x2f8a5a, 0xc8312a, 0xe4b45c, 0x2b2b2b]
function person(i, sign = true) {
  const g = new THREE.Group()
  const body = mesh(merge([
    part(cyl(.35, .45, 1.1, 6), 0x2b3a55, { y: 0 }),
    part(cyl(.55, .5, 1.6, 8), shirts[i % shirts.length], { y: 1.1 }),
    part(new THREE.SphereGeometry(.48, 10, 8), skin[i % 3], { y: 3.1 }),
    part(new THREE.SphereGeometry(.5, 10, 6, 0, 6.3, 0, 1.4), i % 2 ? 0x6b4a2a : 0xe9d9a0, { y: 3.15 }),
  ]))
  g.add(body)
  if (sign) {
    if (i % 4 === 3) {
      g.add(mesh(merge([part(cyl(.07, .07, 4, 4), 0x6b4a2a, { x: .7, y: .8 }), part(box(.8, .08, .08), 0x777777, { x: .7, y: 4.8 }), ...[-.3, 0, .3].map(x => part(box(.06, .8, .06), 0x777777, { x: .7 + x, y: 4.8 }))])))
    } else {
      const stick = mesh(part(cyl(.07, .07, 3.4, 4), 0x6b4a2a, { x: .7, y: 1.2 }))
      const plate = new THREE.Mesh(twoSided(2.4, 1.8), new THREE.MeshStandardMaterial({ map: signTex[i % signTex.length] }))
      plate.position.set(.7, 4.8, .05)
      plate.castShadow = true
      g.add(stick, plate)
    }
  }
  return g
}

// ---------- envelope ----------
function envelope() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 90
  const c = cv.getContext('2d')
  c.fillStyle = '#d9a95a'; c.fillRect(0, 0, 128, 90)
  c.strokeStyle = '#8a6420'; c.lineWidth = 4; c.beginPath(); c.moveTo(2, 4); c.lineTo(64, 52); c.lineTo(126, 4); c.stroke()
  c.fillStyle = '#b8862e'; c.fillRect(54, 44, 20, 14)
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace
  const m = new THREE.Mesh(new THREE.BoxGeometry(6, .3, 4.2), [
    new THREE.MeshStandardMaterial({ color: 0xc89a4c }), new THREE.MeshStandardMaterial({ color: 0xc89a4c }),
    new THREE.MeshStandardMaterial({ map: t }), new THREE.MeshStandardMaterial({ color: 0xc89a4c }),
    new THREE.MeshStandardMaterial({ color: 0xc89a4c }), new THREE.MeshStandardMaterial({ color: 0xc89a4c }),
  ])
  m.castShadow = true
  return m
}

// ---------- the whole set of sites ----------
export function buildSites(L, scene, rail, emit, vehicles) {
  const risers = [], anims = []
  const at = (obj, x, z, a = 0, dy = 0) => { obj.position.set(x, L.height(x, z) + dy, z); obj.rotation.y = a; scene.add(obj); return obj }
  const W = { dc: 0, rail: 0, station: false, air: null }

  // data centres
  const dcs = []
  const dcEmit = []
  function setDC(n) {
    n = Math.min(n, DC_SPOTS.length)
    while (dcs.length < n) {
      // every third one is Microslop's: Googol rents out the space it doesn't need
      const brand = dcs.length % 3 === 2 ? 'microslop' : 'googol'
      const [x, z, a] = DC_SPOTS[dcs.length], d = dataCentre(brand)
      d.userData.kind = 'dc'; d.userData.brand = brand
      at(d, x, z, a)
      if (W.ready) { riser(d); risers.push(d); emit.burst(x, L.height(x, z) + 2, z, 40, { color: 0xa88a62, size: 6, grow: 14, life: 2.4, rise: 2, speed: 14 }) }
      dcs.push(d)
      const c = Math.cos(a), s = Math.sin(a)
      dcEmit.push(emit.add({ x: x + 13 * c + 9 * s, y: L.height(x, z) + 10.5, z: z - 13 * s + 9 * c, rate: 1.6, size: 4, grow: 12, life: 3.5, color: 0xffffff, rise: 4, drift: 1.5, alpha: .6 }))
    }
    while (dcs.length > n) { scene.remove(dcs.pop()); emit.remove(dcEmit.pop()) }
  }

  // airport
  const air = airport(L)
  air.setStage(0)
  scene.add(air.group)
  const airStakes = instanced(merge([part(box(.4, 2.6, .4), 0xf4f1ea), part(box(.45, .6, .45), 0xd63f2e, { y: 2.2 })]), MAT.vc, (() => {
    const out = []
    for (let u = -AIR.len / 2 - 10; u <= AIR.len / 2 + 10; u += 12) for (const v of [-74, 22]) { const [x, z] = fromRunway(u, v); out.push({ x, y: L.height(x, z), z }) }
    for (let v = -74; v <= 22; v += 12) for (const u of [-AIR.len / 2 - 10, AIR.len / 2 + 10]) { const [x, z] = fromRunway(u, v); out.push({ x, y: L.height(x, z), z }) }
    return out
  })(), { shadow: false })
  airStakes.visible = false
  scene.add(airStakes)
  let airBuild = null, airLevel = 0

  // Tjusterby C is bought; Borgå station comes with the line
  const st = station(L, rail, SITES.station, 'TJUSTERBY C', 0xe5b94e)
  st.group.visible = false
  scene.add(st.group)
  const bst = station(L, rail, SITES.borgaSt, 'BORGÅ', 0xc96f4a)
  bst.group.visible = false
  scene.add(bst.group)
  // Kreppelby station: a side quest on Östbanan
  const kst = station(L, rail, SITES.krepSt, 'KREPPELBY', 0x8fa9bf)
  kst.group.visible = false
  scene.add(kst.group)

  // one-off sites
  const depotObj = at(depot(L), ...SITES.depot, DEPOT_A); depotObj.visible = false
  const rinkObj = at(rink(), ...SITES.rink, .1, .05); rinkObj.visible = false
  // both of Tolkis's pitches in one group, so they hover and pick as one place
  const footballObj = new THREE.Group(), pitches = SITES.football.map(([x, z], i) => {
    const p = pitch(); p.position.set(x, L.height(...SITES.footballMid), z); p.rotation.y = SITES.footballA; footballObj.add(p); return p
  })
  scene.add(footballObj)
  const yard = schakt(L), schaktObj = at(yard.group, ...SITES.schakt, SCHAKT_A); schaktObj.visible = false
  const plant = strom(), stromObj = at(plant.group, ...SITES.strom, -.15)
  const biltemaObj = at(biltema(), ...SITES.biltema, SITES.biltemaA); biltemaObj.visible = false
  const statue = benkku(), benkkuObj = at(statue.group, ...SITES.benkku, .4); benkkuObj.visible = false
  const gupi = gupiMast(), gupiObj = at(gupi.group, ...SITES.tele, 2.3); gupiObj.visible = false
  const gupiLow = gupiHut(L, [SITES.tele[0], gupiObj.position.y + 6, SITES.tele[1]]); gupiLow.visible = false; scene.add(gupiLow)
  const snigelObj = at(snigel(L), ...SITES.snigel, SITES.snigelFace)
  at(haxGarage(L), ...SITES.haxGarage, SITES.haxGarageA)
  // the salmon jumping in Borgå å below the fish ladder, while its upkeep is paid
  const salmon = emit.add({ x: 491, y: .2, z: -10, rate: 2.5, size: .9, grow: 0, life: .55, color: 0xe9b8a8, rise: 9, speed: 2.5, alpha: 1, on: false })
  // Googol's dam across Borgå å (p_damm), and Saxby protesting beside it
  const damm = new THREE.Group()
  damm.add(mesh(merge([part(box(26, 7, 3.4), 0xa7a7a0, { y: -3 }), part(box(26.4, .5, 3.8), 0x8a8a84, { y: 4 }), part(box(3, 9, 4.4), 0x95958e, { x: 0, y: -3 })])))
  const protest = new THREE.Group()
  for (let k = 0; k < 6; k++) { const p = person(k + 4, true); p.position.set(18 + (k % 3) * 2.4, 0, -6 + Math.floor(k / 3) * 2.6); p.rotation.y = -Math.PI / 2 + (k - 2.5) * .15; protest.add(p) }
  damm.add(protest)
  at(damm, ...SITES.damm, 0, 0); damm.visible = false
  const swimObj = at(swimHall(), ...SITES.swim, .3); swimObj.visible = false
  const swimSteam = emit.add({ x: SITES.swim[0], y: L.height(...SITES.swim) + 11, z: SITES.swim[1], rate: 1.4, size: 4, grow: 14, life: 4, color: 0xffffff, rise: 4, drift: 1.5, alpha: .55, on: false })
  // the bus stop in Tjusterby (L.stops): the road wider on either side for a stretch, a bay for each way (asphalt from
  // the road's edge out to the bay's, a kerb along its back) and a shelter behind each; and Borgå busstation (shown with
  // p_buss)
  const stops = []
  const stA = L.stops?.busA
  if (!stA) stops.push(at(busStop(), ...SITES.busA, Math.PI / 2 + .3))
  else {
    scene.add(busBays(L, stA))
    for (const b of stA.bays) stops.push(at(busStop(), ...b.shelter, b.shelterA, .1))
  }
  // and Borgå busstation, where they turn round
  stops.push(at(busStation(L), ...SITES.busSt, BUS_ST_A))
  stops.forEach(s => { s.visible = false })

  // protesters
  const SPOTS = [[262, 196], [272, 206], [258, 214], [316, 160], [310, 150], [324, 196], [270, 188], [304, 172], [252, 205], [318, 238], [276, 232], [248, 222], [328, 214], [266, 222]]
  const people = SPOTS.map(([x, z], i) => {
    for (let k = 0; k < 30 && (L.roadD(x, z) < 1.5 || L.railD(x, z) < 8); k++) { x += Math.cos(k) * 2; z += Math.sin(k) * 2 }
    const p = person(i)
    at(p, x, z, (Math.random() - .5) * .7)
    p.visible = false
    return { p, y: p.position.y, ph: i * .7 }
  })
  // E18 blockade: the villagers' tractors drive in from the fields and park across the E18 south-west of
  // Tjusterby (by the fields at Blinkon), more of them the angrier the village is. Traffic queues up behind them (vehicles.setGate).
  const block = new THREE.Group()
  const e18 = L.roads.find(r => r.id === 'e18').line
  const bi = e18.reduce((b, p, i) => Math.hypot(p[0] - 270, p[1] - 319) < Math.hypot(e18[b][0] - 270, e18[b][1] - 319) ? i : b, 0)
  const [bx, bz] = e18[bi]
  const ad = [e18[bi + 3][0] - e18[bi - 3][0], e18[bi + 3][1] - e18[bi - 3][1]], al = Math.hypot(...ad)
  const ux = ad[0] / al, uz = ad[1] / al, px = -uz, pz = ux // along the road, and across it
  const roadA = Math.atan2(uz, ux)
  const groundY = (x, z) => L.roadD(x, z) < 7 ? Math.max(L.roadY(x, z, 'e18'), L.height(x, z)) : L.height(x, z)
  // where each tractor parks: [along, across, twist]. Three herringbone across the road, then the verges
  // (all between the old Helsinki road, r0, a dozen units to the north, and the fields south: none on r0)
  const SLOTS = [[-1.6, -3.7, .65], [1.4, 0, -.65], [-1.6, 3.7, .65], [1.2, 8.2, -.3], [-9, -9.5, .9], [9, 9.5, -.8], [-17, -10.5, .4], [15, -10, -.5]]
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xff9a1a, emissive: 0xff8a00, emissiveIntensity: 0 })
  beaconMat.userData.noSnow = true
  const blockers = SLOTS.map(([a, c, tw], i) => {
    const t = MODELS.traktor()
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(.5, .35, .5), beaconMat)
    lamp.position.set(-.3, 3.85, 0)
    t.add(lamp)
    t.visible = false
    block.add(t)
    const x = bx + ux * a + px * c, z = bz + uz * a + pz * c
    // they come across the fields from either side of the road
    const side = c < 0 ? -1 : 1, fx = x + px * side * (48 + i * 6) - ux * (10 + i * 4), fz = z + pz * side * (48 + i * 6) - uz * (10 + i * 4)
    return { t, x, z, fx, fz, a: -(roadA + Math.PI / 2 * side) + tw, k: 0, delay: i * .7 }
  })
  const banner = signMesh('TJUSTERBY ÄR INTE\nTILL SALU!', 14, 4, { w: 512, h: 160, bg: '#fbfaf4', fg: '#c8312a', font: '800 52px Rubik, sans-serif', border: '#16221d', double: true, shadow: true })
  const bpx = bx - ux * 7 - px * 1, bpz = bz - uz * 7 - pz * 1
  banner.position.set(bpx, groundY(bpx, bpz) + 5, bpz); banner.rotation.y = -roadA + Math.PI / 2
  const poles = mesh(merge([part(cyl(.15, .15, 7, 5), 0x6b4a2a, { x: -7 }), part(cyl(.15, .15, 7, 5), 0x6b4a2a, { x: 7 })]))
  poles.position.set(bpx, groundY(bpx, bpz), bpz); poles.rotation.y = banner.rotation.y
  const pul = [bx - ux * 4 - px * 14, bz - uz * 4 - pz * 14]
  const pulla = mesh(merge([part(box(4, 1.8, 2), 0x8a5a3a), part(box(4.2, .1, 2.2), 0xf4f1ea, { y: 1.8 }), ...[-1.2, 0, 1.2].map(x => part(new THREE.SphereGeometry(.45, 8, 6), 0xc98a3c, { x, y: 2.1 }))]))
  pulla.position.set(pul[0], groundY(...pul), pul[1])
  // a few villagers with placards at the barricade, on the E18 (none out on the old Helsinki road north of it)
  const crowd = [[-6, -4], [-5, 0], [-6.5, 4]].map(([a, c], i) => {
    const p = person(i + 3), x = bx + ux * a + px * c, z = bz + uz * a + pz * c
    p.position.set(x, groundY(x, z), z); p.rotation.y = -roadA + Math.PI + (Math.random() - .5) * .6
    return p
  })
  const extras = new THREE.Group()
  extras.add(banner, poles, pulla, ...crowd)
  extras.visible = false
  block.add(extras)
  scene.add(block)
  let blockWant = 0, blockT = 0
  function updateBlock(t, dt, reduce) {
    blockT += dt
    let any = false
    blockers.forEach((b, i) => {
      const want = i < blockWant
      // the first ones set off one after another; later ones come as the anger grows
      if (want && b.k === 0 && b.start == null) b.start = blockT + (i < 4 ? i * .8 : 0)
      if (!want) b.start = null
      if (reduce) b.k = +want
      else if (want) { if (blockT >= b.start) b.k = Math.min(1, b.k + dt / 6.5) }
      else b.k = Math.max(0, b.k - dt / 5)
      b.t.visible = b.k > 0
      if (!b.t.visible) return
      any = true
      const e = b.k * b.k * (3 - 2 * b.k)
      const x = lerp(b.fx, b.x, e), z = lerp(b.fz, b.z, e)
      b.t.position.set(x, groundY(x, z), z)
      // drive to the road and turn across it; drive home again facing away
      const drive = -Math.atan2(b.z - b.fz, b.x - b.fx)
      b.t.rotation.set(0, !want ? drive + Math.PI : b.k < .85 ? drive : lerp(drive, b.a, smooth(.85, 1, b.k)), 0)
    })
    extras.visible = blockWant > 0 && blockers[0].k > .9
    beaconMat.emissiveIntensity = any ? (Math.sin(t * 9) > 0 ? 2.2 : .1) : 0
    vehicles.setGate(blockWant > 0 ? { x: bx, z: bz } : null)
  }

  // the police come for you: two cars with blue lights at the manor (the prison ending)
  const police = new THREE.Group()
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x2a6bff, emissive: 0x2a6bff, emissiveIntensity: 0 })
  blueMat.userData.noSnow = true
  for (const [dx, dz, a] of [[-12, 10, .6], [-4, 16, -.3]]) {
    const car = new THREE.Group()
    car.add(mesh(merge([
      part(box(5.2, 1.3, 2.3), 0xf4f4f2, { y: .5 }), part(box(3, 1, 2.1), 0xf4f4f2, { x: -.3, y: 1.8 }),
      part(box(3.1, .7, 2.15), 0x2d4656, { x: -.3, y: 2 }),
      part(box(5.25, .4, 2.35), 0x1d4fb3, { y: 1.05 }),
      ...[-1.7, 1.7].flatMap(x => [part(cyl(.5, .5, .4, 10).rotateX(Math.PI / 2), 0x1d1f21, { x, y: .5, z: 1.15 }), part(cyl(.5, .5, .4, 10).rotateX(Math.PI / 2), 0x1d1f21, { x, y: .5, z: -1.15 })]),
    ])))
    const bar = new THREE.Mesh(new THREE.BoxGeometry(.5, .3, 1.6), blueMat)
    bar.position.set(-.3, 2.95, 0)
    car.add(bar)
    const x = SITES.manor[0] + dx, z = SITES.manor[1] + dz
    car.position.set(x, L.height(x, z), z); car.rotation.y = a
    police.add(car)
  }
  police.visible = false
  scene.add(police)

  // Kreppelby: four skyscrapers, built one at a time with a crane and dust, like the airport
  const [kx, kz] = KREPPELBY, ky = L.height(kx, kz)
  const KSPOTS = [[-13, 9], [9, 12], [-10, -12], [11, -9]]
  const towers = KSPOTS.map(([dx, dz], k) => {
    const t = towerModel(k)
    t.position.set(kx + dx, ky - .3, kz + dz); t.rotation.y = .35
    // a diorama skyscraper: tall next to the farms, not taller than the board is wide
    t.scale.setScalar(.6); t.userData.s = .6
    t.visible = false
    scene.add(t)
    return t
  })
  // the headquarters that starts it all: a low glass office with the company's name, and a bale by the door
  const hq = new THREE.Group()
  hq.add(glass(12, 8, 9.6), mesh(merge([...slab(12, 8, 9.6), part(box(13, .5, 9), 0x9aa3a8, { y: 10.2 }),
    part(new THREE.CylinderGeometry(1.4, 1.4, 2, 16).rotateX(Math.PI / 2), 0xd8bf6a, { x: -3, y: 1.4, z: 6 })])))
  const hqSign = signMesh('TJUSTERBY HÖ', 10, 1.6, { w: 512, h: 80, bg: '#2f6b3a', fg: '#f4f1ea', font: '800 46px Rubik, sans-serif' })
  hqSign.position.set(0, 12, 0)
  hq.add(hqSign)
  hq.position.set(kx + 1, ky - .2, kz); hq.rotation.y = .35
  hq.visible = false
  hq.userData.kind = 'hq'
  scene.add(hq)
  let hqShown = false

  const kcrane = crane()
  kcrane.scale.setScalar(1.9)
  kcrane.visible = false
  scene.add(kcrane)
  let krepShown = 0, krepBuild = null
  function setKrep(n, animate, reduce) {
    if (n < krepShown || !animate) {
      towers.forEach((t, i) => { t.visible = i < n; t.scale.y = t.userData.s })
      krepShown = n; krepBuild = null; kcrane.visible = false
      return
    }
    if (n > krepShown && !krepBuild) {
      const i = krepShown, t = towers[i]
      t.visible = true; t.scale.y = .001
      kcrane.position.set(t.position.x + 9, ky, t.position.z - 7); kcrane.visible = true
      krepBuild = { i, t: 0, dur: reduce ? .3 : 8 }
    }
  }
  let krepWant = 0
  function updateKrep(t, dt, reduce) {
    if (!krepBuild) { if (krepWant > krepShown) setKrep(krepWant, true, reduce); return }
    const b = krepBuild, tw = towers[b.i]
    b.t += dt
    const p = Math.min(1, b.t / b.dur)
    tw.scale.y = Math.max(.001, smooth(0, 1, p) * tw.userData.s)
    kcrane.userData.jib.rotation.y = t * .5
    if (!reduce && Math.random() < dt * 12) emit.puff(tw.position.x + (Math.random() - .5) * 14, ky + 1, tw.position.z + (Math.random() - .5) * 14, { color: 0xa88a62, size: 5, grow: 12, life: 2, rise: 2, drift: 3 })
    if (p >= 1) {
      krepShown = b.i + 1; krepBuild = null; kcrane.visible = false
      if (!reduce) emit.burst(tw.position.x, ky + 20, tw.position.z, 40, { color: 0xffd35a, size: 2, grow: 1, life: 1.4, rise: 8, speed: 16, bright: true, alpha: 1 })
    }
  }

  // Biltema built like a skyscraper: the shed rises out of its pad beside a crane, in a cloud of dust
  let bilWant = false, bilShown = false, bilBuild = null
  const bilShed = biltemaObj.userData.shed, bilCrane = biltemaObj.userData.crane
  function setBiltema(on) {
    bilShown = on; bilBuild = null
    biltemaObj.visible = on; bilShed.scale.y = 1; bilCrane.visible = false
  }
  function updateBiltema(t, dt, reduce) {
    if (!bilBuild) {
      if (!bilWant || bilShown) return
      bilShown = true; biltemaObj.visible = true; bilShed.scale.y = .001; bilCrane.visible = true
      bilBuild = { t: 0, dur: reduce ? .3 : 6 }
    }
    const b = bilBuild, [bx, bz] = SITES.biltema, by = biltemaObj.position.y
    b.t += dt
    const p = Math.min(1, b.t / b.dur)
    bilShed.scale.y = Math.max(.001, smooth(0, 1, p))
    bilCrane.userData.jib.rotation.y = t * .5
    if (!reduce && Math.random() < dt * 10) emit.puff(bx + (Math.random() - .5) * 22, by + 1, bz + (Math.random() - .5) * 22, { color: 0xa88a62, size: 4, grow: 10, life: 2, rise: 2, drift: 3 })
    if (p >= 1) {
      bilBuild = null; bilCrane.visible = false
      if (!reduce) emit.burst(bx, by + 9, bz, 30, { color: 0xffd35a, size: 2, grow: 1, life: 1.4, rise: 8, speed: 14, bright: true, alpha: 1 })
    }
  }

  // sausage party
  const party = new THREE.Group()
  party.add(mesh(merge([
    part(cyl(1.3, 1.1, .8, 12), 0x222222, { y: 2.2 }), ...[0, 1, 2].map(k => part(cyl(.08, .08, 2.2, 4), 0x333333, { x: Math.cos(k * 2.1), z: Math.sin(k * 2.1) })),
    ...[-.6, -.2, .2, .6].map(z => part(cyl(.18, .18, 1.6, 6).rotateZ(Math.PI / 2), 0xb5452e, { y: 3.1, z })),
    part(box(6, .2, 2.4), 0xa87a4a, { x: 5, y: 2 }), part(box(.2, 2, 2), 0x7a5a3a, { x: 2.4 }), part(box(.2, 2, 2), 0x7a5a3a, { x: 7.6 }),
    part(cyl(.1, .1, 8, 4), 0xdddddd, { x: -4, z: -3 }),
  ])))
  // the flag: KORV at a sausage party, LAX at the Laxfest in Saxby
  const flagTex = { korv: signTexture('KORV', { w: 128, h: 80, bg: '#e4b45c', fg: '#6a2a10', font: '800 40px Rubik, sans-serif' }), lax: signTexture('LAX', { w: 128, h: 80, bg: '#f2a48c', fg: '#1f4a6e', font: '800 40px Rubik, sans-serif' }) }
  // (one flag each, shown in turn: swapping one flag's texture could leave KORV up at the Laxfest)
  const flags = Object.fromEntries(Object.entries(flagTex).map(([k, t]) => {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide }))
    f.position.set(-2.4, 7, -3); f.visible = k === 'korv'; party.add(f); return [k, f]
  }))
  const guests = []
  // in a ring round the grill (at 0, 0) and the table (x 2 to 8, z ±1.2)
  for (let k = 0; k < 8; k++) { const p = person(k + 2, false); const a = k / 8 * 6.28; p.position.set(Math.cos(a) * 7 + 3.5, 0, Math.sin(a) * 4); p.rotation.y = -a - Math.PI / 2; party.add(p); guests.push(p) }
  at(party, ...SITES.party, .2)
  party.visible = false
  const smoke = emit.add({ x: SITES.party[0], y: L.height(...SITES.party) + 4, z: SITES.party[1], rate: 4, size: 2.4, grow: 9, life: 3, color: 0xcfcfcf, rise: 3.5, drift: 1, on: false })
  let partyT = 0

  // envelopes in flight and golden bales
  const flights = []
  let golden = null
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: .9, roughness: .25, emissive: 0x7a5200, emissiveIntensity: .6 })

  // pulse rings that point at something new
  const rings = []
  function beacon(x, z, color = 0xe4b45c) {
    const m = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }))
    m.position.set(x, L.height(x, z) + 1.2, z)
    m.renderOrder = 4
    scene.add(m)
    rings.push({ m, t: 0 })
  }

  // ---------- the bar in Hammars, at the end of its road, and its big screen on the shore ----------
  // (they go under with the rest of Hammars: flood.js sinks them, see world/index.js)
  const bar = new THREE.Group(), barScreen = new THREE.Group()
  {
    // a low timber house with a flat roof, a door and two warm windows, and SEO in red neon above the door
    bar.add(mesh(merge([
      part(box(10, 4.2, 7.5), 0x5a3a2a, { y: -.6 }), part(box(10.6, .5, 8.1), 0x2b2b2b, { y: 3.6 }),
      part(box(1.4, 2.4, .2), 0x2b1a10, { z: 3.8 }), part(box(2.4, .3, 1.4), 0x7a5a3a, { z: 4.4, y: -.1 }),
      part(box(.12, 2.6, .12), 0x444444, { x: -1.6, y: 3.9, z: 3.2 }), part(box(.12, 2.6, .12), 0x444444, { x: 1.6, y: 3.9, z: 3.2 }),
    ])))
    // a small car park in front, as wide and as deep as the bar, with three bays each side of the door (its road, r22,
    // ends in it, under its top: the bar stands .1 up)
    bar.add(lotMesh(merge([
      part(box(10, .13, 7.5), 0x55595b, { y: -.1, z: 7.5 }),
      ...[-4.85, -3.25, -1.65, 1.65, 3.25, 4.85].map(x => part(box(.14, .03, 3), 0xeeeeee, { x, y: .03, z: 5.4 })),
    ]), MAT.lot))
    for (const x of [-3, 3]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.4), MAT.glass); w.position.set(x, 1.8, 3.77); bar.add(w) }
    const sign = signMesh('SEO', 4.4, 1.6, { w: 256, h: 96, bg: '#1b1214', fg: '#ff3b4e', font: '900 72px Rubik, sans-serif', border: '#ff3b4e', double: true })
    sign.position.set(0, 5.6, 3.25); bar.add(sign)
    const [x, z] = SITES.bar, [fx, fz] = SITES.barFace
    at(bar, x, z, Math.atan2(fx - x, fz - z), .1)
    // the screen: as wide as a house and as thin as a board, on two legs, facing the bar. Tonight it is the derby, IFK
    // against Jokerit (badges.js), stretched to fill the screen
    const tv = document.createElement('canvas'); tv.width = 512; tv.height = 288
    tv.getContext('2d').drawImage(derbyCanvas(), 0, 0, 512, 288)
    const tex = new THREE.CanvasTexture(tv); tex.colorSpace = THREE.SRGBColorSpace
    barScreen.add(mesh(merge([part(box(.5, 5, .5), 0x2b2b2b, { x: -4.4 }), part(box(.5, 5, .5), 0x2b2b2b, { x: 4.4 }), part(box(13, 7.6, .5), 0x111111, { y: 4.4 })])))
    const face = new THREE.Mesh(new THREE.PlaneGeometry(12.3, 6.9), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .55, roughness: .4 }))
    face.position.set(0, 8.2, .27); barScreen.add(face)
    const [sx, sz] = SITES.barScreen
    at(barScreen, sx, sz, Math.atan2(x - sx, z - sz), 0)
  }

  return {
    bar, barScreen,
    towers, hq, kreppelby: KREPPELBY, krepStGroup: kst.group,
    risers, dcs, depotObj, schaktObj, stromObj, biltemaObj, benkkuObj, gupiObj, gupiLow, snigelObj, rinkObj, swimObj, footballObj, stationGroup: st.group, borgaStGroup: bst.group,
    airport: air,
    station: st,
    sync(S) {
      setDC(S.dc)
      const rp = S.railProgress
      rail.show(rp)
      rail.plan(S.railPlan && rp === 0)
      airStakes.visible = !!S.airPlan && !S.air && airLevel === 0
      st.group.visible = !!S.station
      bst.group.visible = rp >= 1
      kst.group.visible = !!S.krepSt && rp >= 1
      vehicles.trains.setStops([bst.s, S.station ? st.s : null, S.krepSt ? kst.s : null].filter(s => s !== null))
      depotObj.visible = !!S.depot
      plant.set(S.strom)
      // Biltema: at once without the animation (a load, a new game), else built in update (updateBiltema)
      bilWant = !!S.biltema
      if (!S.animate || !bilWant) setBiltema(bilWant)
      benkkuObj.visible = !!S.benkku; statue.set(S.benkku === 'down', false)
      gupiObj.visible = !!S.gupi; gupi.mast.visible = S.gupi === 'mast'
      // (the hut down the hill goes under with Hammars: flood.js hides it once it has)
      if (!S.flood) gupiLow.visible = !!S.gupi
      salmon.on = !!S.lax && !S.damm
      damm.visible = !!S.damm
      schaktObj.visible = S.grav > 0; yard.set(Math.min(S.grav || 0, SCHAKT_MAX), S.kross)
      rinkObj.visible = !!S.rink
      swimObj.visible = !!S.swim; swimSteam.on = !!S.swim
      stops.forEach(s => { s.visible = !!S.busStops })
      const n = Math.min(people.length, Math.round(S.ang / 7))
      people.forEach((p, i) => { p.p.visible = i < n })
      // 3 tractors at the start of the blockade, one more for every 10 % of anger above it, up to 8
      blockWant = S.blockade ? Math.min(blockers.length, 3 + Math.floor(Math.max(0, S.ang - 30) / 10)) : 0
      police.visible = !!S.police
      if (!!S.hq !== hqShown) {
        hqShown = !!S.hq; hq.visible = hqShown
        if (hqShown && S.animate) { riser(hq, 2.4); risers.push(hq); emit.burst(kx, ky + 2, kz, 40, { color: 0xa88a62, size: 6, grow: 14, life: 2.4, rise: 2, speed: 14 }) }
        else hq.scale.set(1, 1, 1)
      }
      krepWant = S.krep || 0
      if (!S.animate || krepWant < krepShown) setKrep(krepWant, false)
      W.ready = true
    },
    // airport build animation to the end (the first flight); resolves when finished
    buildAirport(dur) {
      return new Promise(res => { airBuild = { t: 0, dur, from: airLevel, to: 5, res } })
    },
    setAirport(stage) { airBuild = null; airLevel = stage === 2 ? 5 : 0; air.setStage(stage) },
    // the airport's stages: level 0…4 as the stages are bought; animate: build up to it, else jump there
    airLevel(level, animate, dur = 6) {
      if (level === airLevel && !airBuild) return
      if (!animate || level < airLevel) { airBuild = null; airLevel = level; air.setLevel(level); return }
      airBuild = { t: 0, dur, from: airLevel, to: level }
    },
    // where: the school (a sausage party) by default, or the Laxfest in Saxby
    party(dur = 28, where = SITES.party, sign = 'korv') {
      for (const [k, f] of Object.entries(flags)) f.visible = k === (flags[sign] ? sign : 'korv')
      const [x, z] = where, y = L.height(x, z)
      party.position.set(x, y + .2, z); smoke.x = x; smoke.y = y + 4; smoke.z = z
      partyT = dur; party.visible = true; smoke.on = true
    },
    envelope(from = SITES.manor, to = SITES.townhall) {
      return new Promise(res => {
        const m = envelope(); scene.add(m)
        const a = new THREE.Vector3(from[0], L.height(...from) + 8, from[1]), b = new THREE.Vector3(to[0], L.height(...to) + 14, to[1])
        flights.push({ m, a, b, t: 0, dur: 2.4, res })
      })
    },
    spawnGolden() {
      const r = Math.random, cand = L.fields.filter(f => f.x > 40 && f.x < 960 && f.z > -20 && f.z < 700)
      const f = cand[Math.floor(r() * cand.length)]
      const g = new THREE.Group()
      const bale = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 4, 24).rotateX(Math.PI / 2), goldMat)
      bale.castShadow = true
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.6, 90, 16, 1, true).translate(0, 45, 0), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide }))
      g.add(bale, beam)
      g.position.set(f.x, L.height(f.x, f.z) + 3.6, f.z)
      g.userData.kind = 'golden'
      scene.add(g)
      golden = { g, bale, t: 0, life: 22 }
      return { x: f.x, z: f.z }
    },
    get golden() { return golden?.g },
    takeGolden() {
      if (!golden) return null
      const p = golden.g.position.clone()
      emit.burst(p.x, p.y, p.z, 50, { color: 0xffd35a, size: 2, grow: 1, life: 1.4, rise: 8, speed: 16, bright: true, alpha: 1 })
      scene.remove(golden.g); golden = null
      return p
    },
    beacon,
    // the end of the bad ending: the data centres sink into the ground (k: 0 … 1)
    sinkDCs(k) {
      for (const d of dcs) { d.scale.y = Math.max(.001, 1 - k); d.visible = k < 1 }
      for (const e of dcEmit) e.on = k < .2
    },
    // the villagers pull Benkku over (sync puts it straight on its back; this lets it fall)
    benkkuFall() {
      statue.set(true, true)
      const [x, z] = SITES.benkku
      emit.burst(x, L.height(x, z) + 1, z - 6, 30, { color: 0xc9b99a, size: 3, grow: 8, life: 2, rise: 3, speed: 10, alpha: .7 })
    },
    update(t, dt, night, still, winter = 0) {
      statue.update(dt)
      if (schaktObj.visible) { yard.away(vehicles.dumpers?.kitAway?.()); yard.update(dt, vehicles.dumpers?.loading?.(), emit, still) }
      updateRisers(risers, dt)
      updateBlock(t, dt, still)
      updateKrep(t, dt, still)
      updateBiltema(t, dt, still)
      if (police.visible) blueMat.emissiveIntensity = Math.sin(t * 12) > 0 ? 3 : .2
      for (const p of crowd) if (extras.visible && !still) p.position.y = groundY(p.position.x, p.position.z) + Math.max(0, Math.sin(t * 5 + p.id)) * .5
      for (const d of dcs) for (const f of d.userData.fans) f.rotation.y += dt * 9
      ledMat2.emissiveIntensity = 1.2 + Math.sin(t * 7 + 1) * .4 + night * 1.5
      for (const p of people) if (p.p.visible && !still) {
        p.p.position.y = p.y + Math.max(0, Math.sin(t * 6 + p.ph)) * .7
        p.p.rotation.z = Math.sin(t * 3 + p.ph) * .08
      }
      if (rinkObj.visible) for (const k of rinkObj.userData.players) {
        const a = t * .9 + k.ph
        k.p.position.set(Math.sin(a) * k.r * 1.6, .3, Math.sin(a * 2) * k.r * .5)
        k.p.rotation.y = -Math.atan2(Math.cos(a * 2) * k.r, Math.cos(a) * k.r * 1.6)
      }
      // the game on Tolkis bollplan: summer days only. The ball wanders, each player runs (at most `run` a second)
      // towards it if it is near their spot, else back home; the keepers follow it along their line
      pitches.forEach((pitch, i) => {
        const game = pitch.userData.game, t2 = t + i * 40
        game.team.visible = winter < .5 && night < .5
        if (!game.team.visible || still) return
        const [W, D] = PITCH, bx = Math.sin(t2 * .37) * (W / 2 - 3) + Math.sin(t2 * 1.3) * 1.5, bz = Math.sin(t2 * .53 + 1) * (D / 2 - 2.5)
        game.ball.position.set(bx, .4 + Math.abs(Math.sin(t2 * 3.1)) * .5, bz)
        for (const k of game.players) {
          let tx = k.home[0], tz = k.home[1]
          if (k.keeper) tz = clamp(bz * .4, -1.8, 1.8)
          else if (Math.hypot(bx - k.home[0], bz - k.home[1]) < 8) { tx = bx - k.side * .5 + Math.sin(t2 + k.ph) * .6; tz = bz + Math.cos(t2 * 1.3 + k.ph) * .8 }
          const dx = tx - k.x, dz = tz - k.z, d = Math.hypot(dx, dz), run = 4.5 * dt
          if (d > .05) { const s = Math.min(1, run / d); k.x += dx * s; k.z += dz * s }
          k.p.position.set(k.x, .12 + (d > .3 ? Math.abs(Math.sin(t2 * 9 + k.ph)) * .15 : 0), k.z)
          k.p.rotation.y = Math.atan2(-(bz - k.z), bx - k.x)
        }
      })
      if (partyT > 0) {
        partyT -= dt
        guests.forEach((g, i) => { g.position.y = Math.max(0, Math.sin(t * 5 + i)) * .3 })
        if (partyT <= 0) { party.visible = false; smoke.on = false }
      }
      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i]
        f.t += dt
        const k = Math.min(1, f.t / f.dur), e = k * k * (3 - 2 * k)
        f.m.position.lerpVectors(f.a, f.b, e)
        f.m.position.y += Math.sin(Math.PI * e) * 70
        f.m.rotation.set(Math.sin(t * 5) * .3, t * 6, Math.cos(t * 4) * .2)
        if (k >= 1) { scene.remove(f.m); emit.burst(f.b.x, f.b.y, f.b.z, 18, { color: 0xe4b45c, size: 1.6, life: 1.2, rise: 5, speed: 8, bright: true, alpha: 1 }); f.res(f.b); flights.splice(i, 1) }
      }
      if (golden) {
        golden.t += dt
        golden.bale.rotation.y = t * 1.6
        golden.bale.position.y = Math.sin(t * 2.5) * .6
        if (Math.random() < dt * 8) emit.puff(golden.g.position.x + (Math.random() - .5) * 5, golden.g.position.y + Math.random() * 3, golden.g.position.z + (Math.random() - .5) * 5, { color: 0xffe08a, size: 1.1, grow: 0, life: 1.2, rise: 4, bright: true, alpha: 1 })
        if (golden.t > golden.life) { scene.remove(golden.g); golden = null }
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]
        r.t += dt
        const k = (r.t % 1.2) / 1.2
        r.m.scale.setScalar(4 + k * 34)
        r.m.material.opacity = (1 - k) * .9
        if (r.t > 3.6) { scene.remove(r.m); rings.splice(i, 1) }
      }
      if (airBuild) {
        airBuild.t += dt
        const p = Math.min(1, airBuild.t / airBuild.dur), x = lerp(airBuild.from, airBuild.to, smooth(0, 1, p))
        air.setLevel(x); airLevel = x
        for (const c of air.cranes) c.userData.jib.rotation.y = t * .4
        if (!still && Math.random() < dt * 14) { const [px, pz] = fromRunway(-AIR.len / 2 + AIR.len * clamp(x - 1, 0, 1), (Math.random() - .5) * 20 - (x > 2 ? 50 : 0)); emit.puff(px, L.airH + 1, pz, { color: 0xa88a62, size: 5, grow: 12, life: 2, rise: 2, drift: 3 }) }
        if (p >= 1) { const r = airBuild.res; airBuild = null; r?.() }
      }
      if (air.done.visible) air.sock.rotation.y = Math.sin(t * .3) * .4
    },
  }
}
