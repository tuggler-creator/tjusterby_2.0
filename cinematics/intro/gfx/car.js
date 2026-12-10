// The car: a late-sixties American fastback coupe, modelled for this film alone. The body is lofted from
// cross-sections (hood, coke-bottle hips, wheel arches, twin stripes), the greenhouse from its own sections with the
// glass cut out of it, and the cabin is fully furnished, since the camera sits in the back seat.
//
// Car space: x forward, y up, z to the right; the origin is on the ground, midway between the axles.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { smooth, mix, clamp } from '../lib/rand.js'
import { grilleTexture, plateTexture, gaugeTexture, pleatTexture, treadTexture, glowTexture, beamTexture } from './textures.js'

const place = (o, p, r) => { o.position.set(...p); if (r) o.rotation.set(...r); return o }
const FRONT = 2.36, REAR = -2.36, XF = 1.37, XR = -1.37, WY = .34, TRACK = .76
const PAINT = new THREE.Color(0xe2561c), STRIPE = new THREE.Color(0xf6f3ea), UNDER = new THREE.Color(0x141414)
const GRIME = new THREE.Color(0x5a5048)

// the body's half width over its length: rounded corners in plan, hips over the rear wheels
function hw(x) {
  let w = .935
  if (x > 1.95) w -= .2 * ((x - 1.95) / (FRONT - 1.95)) ** 2.2
  if (x < -2.0) w -= .13 * ((-2.0 - x) / (-2.0 - REAR)) ** 2
  w += .028 * Math.exp(-(((x + 1.3) / .45) ** 2)) // the hip
  w -= .008 * Math.exp(-(((x + .15) / .5) ** 2))
  return w
}
// the top of the body: hood sloping to the nose, the cowl, the deck with its little lip
function top(x) {
  if (x > .55) return mix(1.0, .84, smooth(.55, FRONT, x)) - .03 * smooth(2.2, FRONT, x)
  if (x > -1.55) return 1.0
  return mix(1.0, .975, smooth(-1.55, -2.2, x)) + .022 * smooth(-2.18, -2.32, x) - .05 * smooth(-2.3, REAR, x)
}
const ARCH_R = .43
function archK(x) {
  const d = Math.min(Math.abs(x - XF), Math.abs(x - XR))
  return d < ARCH_R ? Math.sqrt(1 - (d / ARCH_R) ** 2) : 0
}
function bottom(x) {
  let b = .25 + .08 * smooth(1.95, FRONT, x) + .1 * smooth(-2.05, REAR, x)
  const a = archK(x)
  if (a > 0) b = Math.max(b, WY + ARCH_R * a + .02)
  return b
}

// one cross-section: points (z, y) round the body, right side bottom-centre to top-centre, then the left back down
function section(x) {
  const w = hw(x), t = top(x), yb = bottom(x), a = archK(x) > 0 ? 1 : 0
  const crease = t - .13
  const lowY = Math.min(yb, crease - .06)
  const R = [
    [0, .25 + .08 * smooth(1.95, FRONT, x) + .1 * smooth(-2.05, REAR, x)],
    [w - .1 - .3 * a * smooth(0, .2, archK(x)), lowY],
    [w - .02, Math.min(lowY + .05, crease - .05)],
    [w, Math.min(lowY + .15, crease - .04)],
    [w + .012, Math.min(mix(lowY + .15, crease, .55), crease - .02)],
    [w + .004, crease - .015],
    [w - .012, crease + .01],
    [w - .05, t - .028],
    [w - .13, t - .006],
    [.31, t + .01], [.29, t + .012], [.13, t + .017], [.11, t + .018], [0, t + .02],
  ]
  // the crown of the hood and deck
  const out = R.map(([z, y]) => [z, y])
  const L = R.slice(1).reverse().map(([z, y]) => [-z, y])
  return out.concat(L.slice(1))
}

// loft sections into a triangle soup with per-triangle colour
function loft(xs, sectionAt, colorTri, close = true, skip = null) {
  const pos = [], col = []
  const S = xs.map(x => sectionAt(x).map(([z, y]) => [x, y, z]))
  const tri = (a, b, c) => {
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3
    // the face normal, for undersides
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1
    if (skip && skip(cx, cy, cz, n[1] / l)) return
    pos.push(...a, ...b, ...c)
    const k = colorTri(cx, cy, cz, n[1] / l)
    for (const p of [a, b, c]) {
      const g = smooth(.5, .26, p[1]) * .3 // a little road grime low on the body
      col.push(mix(k.r, GRIME.r, g), mix(k.g, GRIME.g, g), mix(k.b, GRIME.b, g))
    }
  }
  for (let i = 0; i < S.length - 1; i++) {
    const A = S[i], B = S[i + 1], n = A.length
    for (let j = 0; j < (close ? n : n - 1); j++) {
      const j1 = (j + 1) % n
      tri(A[j], B[j], A[j1]); tri(A[j1], B[j], B[j1])
    }
  }
  // caps: fans from the section's centroid
  if (close) for (const [Sx, flip] of [[S[0], true], [S[S.length - 1], false]]) {
    const c = Sx.reduce((a, p) => [a[0] + p[0] / Sx.length, a[1] + p[1] / Sx.length, a[2] + p[2] / Sx.length], [0, 0, 0])
    for (let j = 0; j < Sx.length; j++) { const p = Sx[j], q = Sx[(j + 1) % Sx.length]; flip ? tri(c, p, q) : tri(c, q, p) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

const stripeAt = (z, ny) => ny > .55 && ((Math.abs(z) > .11 && Math.abs(z) < .29))
function bodyColor(x, y, z, ny) {
  if (ny < -.35) return UNDER
  // the inside of the wheel arches: dark
  if (archK(x) > 0 && Math.abs(z) < hw(x) - .025 && y < top(x) - .2) return UNDER
  if (stripeAt(z, ny) && (x > .62 || x < -1.6)) return STRIPE
  return PAINT
}

// ---- the greenhouse: windscreen, roof, rear window and the side glass, all from one set of sections
const WS_X = .55, ROOF_F = -.2, ROOF_R = -.93, RW_X = -1.55, BELT = 1.0
function roofY(x) {
  if (x >= ROOF_F) return mix(BELT, 1.305, smooth(WS_X, ROOF_F, x) ** .85)
  if (x >= ROOF_R) return 1.305 + .006 * Math.sin((x - ROOF_R) / (ROOF_F - ROOF_R) * Math.PI)
  return mix(1.305, BELT, ((ROOF_R - x) / (ROOF_R - RW_X)) ** 1.25)
}
function ghSection(x) {
  const y1 = roofY(x), wb = hw(x) - .07, wr = Math.min(wb, .7), h = y1 - BELT
  const R = [[wb, BELT], [mix(wb, wr, .34), BELT + h * .34], [mix(wb, wr, .7), BELT + h * .7], [wr, y1 - .03 * Math.min(1, h * 8)], [wr - .07, y1], [.32, y1 + .012], [0, y1 + .016]]
  const L = R.slice(0, -1).reverse().map(([z, y]) => [-z, y])
  return R.concat(L)
}
// which segment of the ring is which: 0-1 and 1-2 are side glass, 2-3 and 3-4 the drip rail, 4-6 the top
function ghKind(x, j) {
  const seg = j < 6 ? j : 11 - j // mirrored
  if (seg <= 1) return x < .5 && x > -1.2 ? 'glass' : 'paint'
  if (seg <= 3) return 'chrome'
  if (x > ROOF_F + .02) return 'glass'
  if (x > ROOF_R) return 'roof'
  return x > RW_X + .03 ? 'glass' : 'paint'
}
function greenhouse() {
  const xs = []
  for (let x = WS_X; x >= RW_X - 1e-6; x -= .025) xs.push(x)
  const S = xs.map(x => ghSection(x).map(([z, y]) => [x, y, z]))
  const buckets = { glass: [], paint: [], roof: [], chrome: [] }
  for (let i = 0; i < S.length - 1; i++) {
    const A = S[i], B = S[i + 1], xm = (xs[i] + xs[i + 1]) / 2
    for (let j = 0; j < A.length - 1; j++) {
      const k = ghKind(xm, j)
      // winding: outward
      buckets[k].push(...A[j], ...A[j + 1], ...B[j], ...A[j + 1], ...B[j + 1], ...B[j])
    }
  }
  const out = {}
  for (const k in buckets) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(buckets[k], 3))
    g.computeVertexNormals()
    out[k] = g
  }
  return out
}

function put(g, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, sx = s, sy = s, sz = s } = {}) {
  g = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k)
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz)))
}
const merge = l => mergeGeometries(l.flat().filter(Boolean))
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d)
const RB = (w, h, d, r = .03, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, r)
const CY = (r1, r2, h, n = 16) => new THREE.CylinderGeometry(r1, r2, h, n)

// a wheel: tyre with a red line, the rally rim with its trim ring, cap and lug nuts. Axle along z, outer face +z
function wheel(mats) {
  const g = new THREE.Group()
  const prof = []
  const R = .34, W = .25
  for (let i = 0; i <= 20; i++) {
    const a = -Math.PI / 2 + Math.PI * i / 20
    prof.push(new THREE.Vector2(R - .085 + .085 * Math.cos(a) ** .55, W / 2 * Math.sin(a)))
  }
  const tyre = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p.x, p.y)), 48).rotateX(Math.PI / 2)
  g.add(new THREE.Mesh(tyre, mats.tyre))
  // the red line on the outer wall
  g.add(new THREE.Mesh(new THREE.TorusGeometry(.297, .006, 6, 48).translate(0, 0, W / 2 - .012), mats.red))
  // the rim: dish, trim ring, slots, cap
  const dish = new THREE.LatheGeometry([[.001, .085], [.07, .084], [.12, .07], [.19, .06], [.2, .07], [.235, .095], [.25, .11]].map(([r, y]) => new THREE.Vector2(r, y)), 40).rotateX(Math.PI / 2)
  g.add(new THREE.Mesh(dish, mats.rim))
  g.add(new THREE.Mesh(new THREE.TorusGeometry(.243, .016, 8, 48).translate(0, 0, .112), mats.chrome))
  const slots = [], lugs = []
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; slots.push(put(B(.055, .03, .02), { x: Math.cos(a) * .16, y: Math.sin(a) * .16, z: .067, rz: a })) }
  for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; lugs.push(put(CY(.011, .013, .03, 6).rotateX(Math.PI / 2), { x: Math.cos(a) * .075, y: Math.sin(a) * .075, z: .095 })) }
  g.add(new THREE.Mesh(merge(slots), mats.black))
  g.add(new THREE.Mesh(merge([lugs, put(new THREE.SphereGeometry(.05, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), { z: .09, sz: .5 })]), mats.chrome))
  // the brake drum behind
  g.add(new THREE.Mesh(put(CY(.16, .16, .1, 20).rotateX(Math.PI / 2), { z: -.02 }), mats.dark))
  g.traverse(o => { if (o.isMesh) o.castShadow = true })
  return g
}

export function buildCar({ env }) {
  const car = new THREE.Group(), body = new THREE.Group()
  car.add(body)
  const mats = {
    paint: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .32, metalness: .15, clearcoat: 1, clearcoatRoughness: .06, envMap: env, envMapIntensity: 1.1 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd8dce2, metalness: 1, roughness: .1, envMap: env, envMapIntensity: 1.0 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x9ab4c4, metalness: 0, roughness: .03, transmission: 0, transparent: true, opacity: .22, envMap: env, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false }),
    roof: new THREE.MeshStandardMaterial({ color: 0x101012, roughness: .55, envMap: env, envMapIntensity: .5 }),
    head: new THREE.MeshStandardMaterial({ color: 0x2c2a28, roughness: .95, side: THREE.BackSide }),
    black: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: .6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x232325, roughness: .7, metalness: .3 }),
    tyre: new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: .9, map: treadTexture() }),
    rim: new THREE.MeshStandardMaterial({ color: 0x55595e, roughness: .35, metalness: .7, envMap: env }),
    red: new THREE.MeshStandardMaterial({ color: 0xb01818, roughness: .5 }),
    vinyl: new THREE.MeshStandardMaterial({ color: 0x1d1a19, roughness: .48, metalness: 0, envMap: env, envMapIntensity: .4 }),
    seat: new THREE.MeshStandardMaterial({ map: pleatTexture([46, 34, 30]), roughness: .45, envMap: env, envMapIntensity: .35 }),
    carpet: new THREE.MeshStandardMaterial({ color: 0x241c1a, roughness: 1 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6a3c1e, roughness: .35, metalness: 0, envMap: env, envMapIntensity: .6 }),
    head_l: new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1d0, emissiveIntensity: 3.2, roughness: .1 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x5a0606, emissive: 0xff1a10, emissiveIntensity: 1.6, roughness: .3 }),
    amber: new THREE.MeshStandardMaterial({ color: 0x8a4a06, emissive: 0xff8a10, emissiveIntensity: .5, roughness: .3 }),
    backup: new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: .2, emissive: 0x332a20, emissiveIntensity: .2 }),
  }
  car.userData.mats = mats

  // ---- the body
  const xs = []
  for (let x = REAR; x <= FRONT + 1e-6; x += .02) xs.push(x)
  // the cabin is open at the waist: no body top between the windscreen and the rear window
  const cabinHole = (x, y, z, ny) => x > RW_X + .02 && x < WS_X - .02 && ny > .4 && Math.abs(z) < hw(x) - .065
  const shell = new THREE.Mesh(loft(xs, section, bodyColor, true, cabinHole), mats.paint)
  shell.castShadow = true; shell.receiveShadow = true
  // seen from inside, the shell is dark trim: no gaps to the outside anywhere round the cabin
  body.add(new THREE.Mesh(shell.geometry, new THREE.MeshStandardMaterial({ color: 0x16141a, roughness: .8, side: THREE.BackSide })))
  body.add(shell)
  // the hood's raised cowl-induction bulge, carrying the stripes over it
  {
    const bx = []
    for (let x = .62; x <= 1.92; x += .02) bx.push(x)
    const bulge = x => { const k = smooth(.62, .8, x) * smooth(1.92, 1.6, x); return [[.34, top(x) + .005], [.31, top(x) + .045 * k + .016], [.29, top(x) + .055 * k + .018], [0, top(x) + .06 * k + .02], [-.29, top(x) + .055 * k + .018], [-.31, top(x) + .045 * k + .016], [-.34, top(x) + .005]] }
    const g = loft(bx, x => bulge(x).map(([z, y]) => [z, y]), (x, y, z, ny) => stripeAt(z, ny) || Math.abs(z) > .1 && Math.abs(z) < .3 ? STRIPE : PAINT, false)
    body.add(new THREE.Mesh(g, mats.paint))
  }
  // the inner wheel houses, so nothing shows through the arches
  for (const x of [XF, XR]) body.add(new THREE.Mesh(put(CY(.47, .47, 1.25, 20, 1, true).rotateX(Math.PI / 2), { x, y: WY }), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 1, side: THREE.BackSide })))

  // ---- the greenhouse
  const gh = greenhouse()
  const glass = new THREE.Mesh(gh.glass, mats.glass); glass.renderOrder = 10
  const roofM = new THREE.Mesh(gh.roof, mats.roof), pill = new THREE.Mesh(gh.paint, mats.paint), drip = new THREE.Mesh(gh.chrome, mats.chrome)
  // paint pillars need vertex colours: give them the paint's colour
  const pc = new Float32Array(gh.paint.attributes.position.count * 3)
  for (let i = 0; i < pc.length; i += 3) { pc[i] = PAINT.r; pc[i + 1] = PAINT.g; pc[i + 2] = PAINT.b }
  gh.paint.setAttribute('color', new THREE.BufferAttribute(pc, 3))
  for (const m of [roofM, pill, drip]) { m.castShadow = true; body.add(m) }
  body.add(glass)
  // the headliner and pillar trim inside, a hair inside the shell
  const lining = merge([gh.roof.clone(), gh.paint.clone(), gh.chrome.clone()].map(g => { g.deleteAttribute('color'); return g }))
  lining.translate(.0, -1.16, 0).scale(.985, .97, .975).translate(0, 1.16 - .012, 0)
  body.add(new THREE.Mesh(lining, mats.head))

  // ---- the front: grille, headlights, bumper, valance and the parking lamps
  const grilleTex = grilleTexture(); grilleTex.repeat.set(3, 1)
  const grille = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .27), new THREE.MeshStandardMaterial({ map: grilleTex, roughness: .5, metalness: .6, envMap: env }))
  grille.position.set(FRONT - .02, .7, 0); grille.rotation.y = Math.PI / 2
  body.add(grille)
  body.add(new THREE.Mesh(merge([
    put(B(.04, .025, 1.62), { x: FRONT - .015, y: .845 }), put(B(.04, .025, 1.62), { x: FRONT - .015, y: .555 }),
    put(B(.04, .3, .025), { x: FRONT - .015, y: .7, z: .8 }), put(B(.04, .3, .025), { x: FRONT - .015, y: .7, z: -.8 }),
    // the front bumper: a chrome blade that wraps round the corners
    put(RB(.13, .12, 1.7, .04), { x: FRONT + .03, y: .46 }),
    ...[1, -1].map(sd => put(RB(.32, .11, .12, .04), { x: FRONT - .1, y: .46, z: sd * .86, ry: sd * -.55 })),
  ]), mats.chrome))
  for (const sd of [1, -1]) {
    // headlights in the grille's ends: a chrome bezel and the lens
    const hl = new THREE.Group()
    hl.add(new THREE.Mesh(new THREE.TorusGeometry(.088, .016, 10, 32), mats.chrome))
    const lens = new THREE.Mesh(new THREE.SphereGeometry(.085, 24, 12, 0, Math.PI * 2, 0, Math.PI * .32), mats.head_l)
    lens.rotation.x = Math.PI / 2; lens.position.z = -.055
    hl.add(lens)
    hl.position.set(FRONT - .005, .7, sd * .64); hl.rotation.y = Math.PI / 2
    body.add(hl)
    // parking lamps under the bumper
    body.add(place(new THREE.Mesh(RB(.03, .05, .2, .01), mats.amber), [FRONT - .02, .33, sd * .5]))
    // side marker lamps on the fenders, amber in front, red at the back
    body.add(place(new THREE.Mesh(RB(.12, .04, .01, .008), mats.amber), [1.95, .66, sd * (hw(1.95) + .005)]))
    body.add(place(new THREE.Mesh(RB(.12, .04, .01, .008), mats.tail), [-2.0, .66, sd * (hw(-2.0) + .004)]))
  }
  // a black valance under the bumper
  body.add(new THREE.Mesh(put(RB(.1, .14, 1.6, .03), { x: FRONT - .07, y: .3 }), mats.black))

  // ---- the rear: tail panel, four lamps, the bumper, number plate and twin pipes
  body.add(new THREE.Mesh(put(B(.02, .2, 1.56), { x: REAR + .015, y: .7 }), mats.black))
  const tails = []
  for (const sd of [1, -1]) for (const k of [0, 1]) tails.push(put(RB(.03, .13, .29, .015), { x: REAR + .005, y: .7, z: sd * (.3 + k * .33) }))
  const tailM = new THREE.Mesh(merge(tails), mats.tail)
  body.add(tailM)
  // the chrome bezels, set back so the lenses stand proud of them
  body.add(new THREE.Mesh(merge([1, -1].flatMap(sd => [0, 1].map(k => put(B(.02, .15, .31), { x: REAR + .016, y: .7, z: sd * (.3 + k * .33) })))), mats.chrome))
  body.add(new THREE.Mesh(merge([
    put(RB(.13, .11, 1.74, .04), { x: REAR - .03, y: .47 }),
    ...[1, -1].map(sd => put(RB(.28, .1, .12, .04), { x: REAR + .1, y: .47, z: sd * .86, ry: sd * .55 })),
    // exhaust tips
    ...[1, -1].map(sd => put(CY(.035, .035, .16, 14).rotateZ(Math.PI / 2), { x: REAR - .02, y: .26, z: sd * .52 })),
  ]), mats.chrome))
  body.add(new THREE.Mesh(merge([1, -1].map(sd => put(CY(.026, .026, .17, 10).rotateZ(Math.PI / 2), { x: REAR - .025, y: .26, z: sd * .52 }))), mats.black))
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(.44, .11), new THREE.MeshStandardMaterial({ map: plateTexture('TJU-69'), roughness: .4, metalness: .3 }))
  plate.position.set(REAR - .095, .48, 0); plate.rotation.y = -Math.PI / 2
  body.add(plate)
  const fplate = plate.clone(); fplate.position.set(FRONT + .1, .45, 0); fplate.rotation.y = Math.PI / 2; body.add(fplate)

  // ---- trim: mirrors, handles, wipers, antenna, rocker moulding, the fuel filler
  body.add(new THREE.Mesh(merge([
    ...[1, -1].map(sd => [put(new THREE.SphereGeometry(.055, 16, 10), { x: .38, y: 1.08, z: sd * .98, sx: 1.7, sy: .9 }), put(CY(.012, .016, .1, 8), { x: .4, y: 1.0, z: sd * .95, rz: sd * .3 })]).flat(),
    ...[1, -1].map(sd => put(RB(.14, .025, .02, .008), { x: -.55, y: .9, z: sd * (hw(-.55) + .01) })),
    put(CY(.003, .005, .75, 5), { x: 1.85, y: 1.2, z: .74, rz: -.1 }),
    put(CY(.045, .045, .015, 18).rotateX(Math.PI / 2), { x: -1.55, y: .92, z: -(hw(-1.55) + .006) }),
  ]), mats.chrome))
  body.add(new THREE.Mesh(merge([1, -1].map(sd => put(B(.02, .012, .55), { x: .64, y: 1.012, z: sd * .3 - .05, ry: .12 }))), mats.black))

  // ---- the cabin
  const cabin = new THREE.Group()
  body.add(cabin)
  // floor, transmission tunnel, firewall, door and quarter trims, rear shelf
  cabin.add(new THREE.Mesh(merge([
    put(B(2.2, .02, 1.7), { x: -.4, y: .3 }),
    put(RB(1.9, .16, .3, .06), { x: -.2, y: .36 }),
    put(B(.03, .55, 1.7), { x: .85, y: .55, rz: -.5 }),
    put(B(.9, .06, 1.5), { x: -1.7, y: .96 }),
  ]), mats.carpet))
  const panels = []
  for (const sd of [1, -1]) {
    panels.push(put(B(2.2, .66, .03), { x: -.5, y: .65, z: sd * (hw(-.5) - .07) }))
    // the armrest and its pull
    panels.push(put(RB(.5, .07, .08, .02), { x: -.25, y: .72, z: sd * (hw(-.25) - .12) }))
  }
  for (const sd of [1, -1]) panels.push(put(B(.42, .6, .03), { x: .68, y: .3, z: sd * (hw(.68) - .07) }))
  cabin.add(new THREE.Mesh(merge(panels), mats.vinyl))
  cabin.add(new THREE.Mesh(merge([1, -1].flatMap(sd => [
    put(B(1.0, .012, .01), { x: -.25, y: .88, z: sd * (hw(-.25) - .085) }),
    put(CY(.008, .008, .07, 6).rotateX(Math.PI / 2), { x: .05, y: .6, z: sd * (hw(.05) - .1) }), // the window crank
    put(RB(.08, .02, .025, .006), { x: .05, y: .6, z: sd * (hw(.05) - .14) }),
    put(RB(.07, .03, .012, .006), { x: .12, y: .82, z: sd * (hw(.12) - .085) }), // the door handle
  ])), mats.chrome))

  // the dashboard: a padded top over a painted face, the gauge pod before the driver
  const dash = new THREE.Group()
  dash.add(new THREE.Mesh(merge([
    put(RB(.32, .2, 1.66, .06), { x: .62, y: .82 }),
    put(RB(.2, .08, 1.6, .035), { x: .52, y: .9 }),
    // the top of the dash runs right up to the foot of the windscreen: no gap down into the engine bay
    put(RB(.44, .06, 1.64, .02), { x: .63, y: .965 }),
  ].filter(Boolean)), mats.vinyl))
  cabin.add(dash)
  const DRV = -.38
  // gauge hoods and faces
  const speedoTex = gaugeTexture('speedo'), tachTex = gaugeTexture('tach')
  const gauges = []
  for (const [dz, tex, kind] of [[-.105, speedoTex, 'speedo'], [.105, tachTex, 'tach']]) {
    const g = new THREE.Group()
    g.add(new THREE.Mesh(CY(.075, .08, .07, 28, 1, true).rotateZ(Math.PI / 2), mats.vinyl))
    g.add(new THREE.Mesh(new THREE.TorusGeometry(.075, .006, 8, 32).rotateY(Math.PI / 2).translate(-.036, 0, 0), mats.chrome))
    const face = new THREE.Mesh(new THREE.CircleGeometry(.072, 40), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0x8fffe0, emissiveIntensity: .55, roughness: .3 }))
    face.rotation.y = -Math.PI / 2; face.position.x = .02
    g.add(face)
    const needle = new THREE.Group(), nm = new THREE.Mesh(put(B(.002, .058, .004), { y: .022 }), new THREE.MeshStandardMaterial({ color: 0xff5a20, emissive: 0xff4a10, emissiveIntensity: 1.6 }))
    needle.add(nm); needle.rotation.x = 0; needle.position.x = .012
    g.add(needle)
    g.add(place(new THREE.Mesh(CY(.008, .008, .01, 10).rotateZ(Math.PI / 2), mats.chrome), [.008, 0, 0]))
    // the gauges' glass
    const gl = new THREE.Mesh(new THREE.CircleGeometry(.075, 32), mats.glass); gl.rotation.y = -Math.PI / 2; gl.position.x = -.03; g.add(gl)
    g.position.set(.43, .86, DRV + dz); g.rotation.z = -.18
    cabin.add(g)
    gauges.push({ needle, kind })
  }
  // the radio in the middle of the dash: a chrome face with a dial and two knobs
  cabin.add(new THREE.Mesh(merge([put(RB(.03, .07, .22, .008), { x: .455, y: .76, z: 0 }), ...[-1, 1].map(sd => put(CY(.016, .016, .025, 14).rotateZ(Math.PI / 2), { x: .44, y: .76, z: sd * .13 }))]), mats.chrome))
  // its display: just the time, a 24-hour clock in amber digits
  const clockC = document.createElement('canvas'); clockC.width = 256; clockC.height = 64
  const clockTex = new THREE.CanvasTexture(clockC); clockTex.colorSpace = THREE.SRGBColorSpace
  let clockShown = ''
  const drawClock = hh => {
    const h = ((hh % 24) + 24) % 24, txt = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`
    if (txt === clockShown) return
    clockShown = txt
    const g = clockC.getContext('2d')
    g.fillStyle = '#1a0e04'; g.fillRect(0, 0, 256, 64)
    g.fillStyle = '#ffb040'; g.font = '700 48px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText(txt, 128, 34)
    clockTex.needsUpdate = true
  }
  drawClock(16.55)
  cabin.add(place(new THREE.Mesh(new THREE.PlaneGeometry(.14, .035), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: clockTex, emissiveIntensity: .9 })), [.438, .765, 0], [0, -Math.PI / 2, 0]))
  // the glovebox lid and the defroster slots
  cabin.add(new THREE.Mesh(merge([put(RB(.02, .12, .36, .01), { x: .455, y: .74, z: .42 }), ...[-1, 1].map(sd => put(B(.06, .004, .3), { x: .66, y: .997, z: sd * .4 }))]), mats.dark))

  // the steering column and wheel: wood rim, three brushed spokes, the horn button
  const steer = new THREE.Group()
  steer.add(new THREE.Mesh(new THREE.TorusGeometry(.19, .014, 12, 56), mats.wood))
  steer.add(new THREE.Mesh(merge([
    ...[0, 2 * Math.PI / 3 + Math.PI / 2, -2 * Math.PI / 3 - Math.PI / 2 + Math.PI * 2].map(a => put(B(.18, .022, .006), { x: Math.cos(a - Math.PI / 2) * .095, y: Math.sin(a - Math.PI / 2) * .095, rz: a - Math.PI / 2 })),
    put(CY(.045, .05, .03, 24).rotateX(Math.PI / 2), { z: -.01 }),
  ]), new THREE.MeshStandardMaterial({ color: 0x7c8088, metalness: .9, roughness: .38, envMap: env, envMapIntensity: .6 })))
  steer.add(place(new THREE.Mesh(CY(.03, .03, .008, 20).rotateX(Math.PI / 2), mats.black), [0, 0, .008]))
  const steerPivot = new THREE.Group()
  steerPivot.add(steer)
  steerPivot.position.set(.16, .9, DRV)
  steerPivot.rotation.set(0, -Math.PI / 2, 0, 'YXZ')
  steerPivot.rotateX(-.4) // tilted towards the driver
  cabin.add(steerPivot)
  cabin.add(new THREE.Mesh(put(CY(.03, .035, .36, 12).rotateZ(Math.PI / 2 - .4), { x: .33, y: .83, z: DRV }), mats.vinyl))

  // the console and the long shifter with its black ball knob
  cabin.add(new THREE.Mesh(put(RB(.7, .18, .2, .04), { x: -.05, y: .44 }), mats.vinyl))
  // a tall stick rising from the console
  cabin.add(new THREE.Mesh(merge([put(CY(.007, .009, .24, 8), { x: .085, y: .65, rz: .22 }), put(B(.2, .006, .05), { x: .05, y: .535 })]), mats.chrome))
  cabin.add(place(new THREE.Mesh(new THREE.SphereGeometry(.026, 18, 12), mats.black), [.058, .77, 0]))
  cabin.add(place(new THREE.Mesh(put(CY(.04, .05, .04, 14), {}), mats.vinyl), [.11, .55, 0])) // the boot

  // the seats: two buckets in pleated vinyl, the bench behind
  const seatGeo = merge([put(RB(.52, .14, .5, .05, 4), { y: .33 }), put(RB(.12, .6, .5, .05, 4), { x: -.3, y: .66, rz: .22 })])
  seatGeo.attributes.uv && seatGeo.deleteAttribute('uv')
  // planar uvs: the pleats run front to back on the cushion and up the back
  const sp = seatGeo.attributes.position, suv = new Float32Array(sp.count * 2)
  for (let i = 0; i < sp.count; i++) { suv[i * 2] = sp.getZ(i) * 2 + .5; suv[i * 2 + 1] = sp.getY(i) + sp.getX(i) }
  seatGeo.setAttribute('uv', new THREE.BufferAttribute(suv, 2))
  for (const z of [DRV, .38]) { const s = new THREE.Mesh(seatGeo, mats.seat); s.position.set(-.3, 0, z); s.castShadow = true; cabin.add(s) }
  cabin.add(new THREE.Mesh(merge([put(RB(.55, .16, 1.42, .05, 4), { x: -1.25, y: .4 }), put(RB(.14, .5, 1.42, .05, 4), { x: -1.52, y: .7, rz: .28 })]), mats.seat))

  // the rear-view mirror, sun visors, the dome light; fuzzy dice hang from the mirror
  cabin.add(new THREE.Mesh(merge([put(RB(.05, .06, .24, .015), { x: .12, y: 1.17, z: 0, ry: .14 }), put(CY(.008, .008, .07, 6), { x: .15, y: 1.22 })]), mats.dark))
  cabin.add(new THREE.Mesh(put(new THREE.PlaneGeometry(.22, .05), { x: .095, y: 1.17, z: .02, ry: -Math.PI / 2 + .14 }), new THREE.MeshStandardMaterial({ color: 0x40464c, metalness: 1, roughness: .12, envMap: env, envMapIntensity: .5 })))
  // the sun visors, folded up flat against the headliner on their hinge rods
  cabin.add(new THREE.Mesh(merge([1, -1].map(sd => put(RB(.17, .016, .38, .008), { x: -.3, y: 1.272, z: sd * .37, rz: .03 }))), mats.vinyl))
  cabin.add(new THREE.Mesh(merge([1, -1].map(sd => put(CY(.005, .005, .4, 6).rotateX(Math.PI / 2), { x: -.22, y: 1.272, z: sd * .37 }))), mats.chrome))
  const dice = new THREE.Group()
  const dieM = new THREE.MeshStandardMaterial({ color: 0xff5fae, roughness: 1 })
  for (const [dx, dy, r] of [[-.012, -.1, .2], [.015, -.13, -.5]]) {
    const d = new THREE.Mesh(RB(.045, .045, .045, .012, 2), dieM); d.position.set(dx, dy, 0); d.rotation.set(r, r * 2, .3); dice.add(d)
    const pip = new THREE.Mesh(new THREE.SphereGeometry(.005, 6, 4), new THREE.MeshStandardMaterial({ color: 0xffffff }))
    pip.position.set(dx - .024, dy, 0); dice.add(pip)
  }
  dice.add(new THREE.Mesh(put(CY(.0015, .0015, .1, 4), { y: -.05 }), new THREE.MeshStandardMaterial({ color: 0xffffff })))
  dice.position.set(.13, 1.14, .03)
  cabin.add(dice)

  // ---- the wheels
  const wheels = []
  for (const [x, front] of [[XF, true], [XR, false]]) for (const sd of [1, -1]) {
    const pivot = new THREE.Group(), w = wheel(mats)
    if (sd < 0) w.rotation.y = Math.PI // the outer face out on the left too
    const spin = new THREE.Group(); spin.add(w)
    pivot.add(spin)
    pivot.position.set(x, WY, sd * TRACK)
    car.add(pivot)
    wheels.push({ pivot, spin, front, sd })
  }

  // ---- the lights: the low beams (projected pattern), the tail glow, the glows that bloom
  const beam = beamTexture()
  const spots = []
  for (const sd of [1, -1]) {
    const s = new THREE.SpotLight(0xfff0d8, 120, 140, .5, .55, 1.5)
    s.map = beam
    s.position.set(FRONT + .05, .7, sd * .64)
    s.target.position.set(FRONT + 30, -.6, sd * .64 + .8)
    s.castShadow = false
    body.add(s, s.target)
    spots.push(s)
  }
  // no light for the gauges: they glow by themselves, and a lamp here glinted green in the windscreen

  const glow = glowTexture(128)
  const glowM = (c, o) => new THREE.SpriteMaterial({ map: glow, color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending })
  const flares = []
  for (const sd of [1, -1]) {
    const f = new THREE.Sprite(glowM(0xfff0d0, 1)); f.position.set(FRONT + .08, .7, sd * .64); f.scale.set(1.1, 1.1, 1); body.add(f); flares.push(f)
    for (const k of [0, 1]) { const tg = new THREE.Sprite(glowM(0xff2414, .75)); tg.position.set(REAR - .05, .7, sd * (.3 + k * .33)); tg.scale.set(.7, .4, 1); body.add(tg) }
  }

  // ---- animation: pose on the road, wheels, steering, gauges
  car.userData.update = (pose, { rpm, kmh, camPos, hour }) => {
    car.position.set(pose.pos[0], pose.pos[1], pose.pos[2])
    car.rotation.set(0, -pose.yaw, 0, 'YXZ')
    body.rotation.set(pose.roll * .9, 0, pose.pitch, 'YXZ')
    body.position.y = .0 + Math.abs(pose.pitch) * .0
    for (const w of wheels) {
      w.spin.rotation.z = -pose.spin
      w.pivot.rotation.y = w.front ? pose.steer : 0
    }
    steer.rotation.z = pose.steer * 14
    for (const g of gauges) {
      const v = g.kind === 'tach' ? rpm / 8000 : kmh / 220
      g.needle.rotation.x = Math.PI * .75 + Math.PI * 1.5 * clamp(v) + Math.PI / 2
    }
    // the headlights' glow shows when they face the camera
    if (!camPos) for (const f of flares) f.material.opacity = 0
    if (hour !== undefined) drawClock(hour)
    if (camPos) {
      const toCam = new THREE.Vector3(...camPos).sub(car.position).normalize()
      const fwd = new THREE.Vector3(Math.cos(pose.yaw), 0, Math.sin(pose.yaw))
      const k = clamp(toCam.dot(fwd) * 1.3 - .1)
      for (const f of flares) { f.material.opacity = k; const s = .4 + 1.6 * k; f.scale.set(s, s, 1) }
    }
  }
  car.userData.steerPivot = steerPivot
  car.userData.cabin = cabin
  car.userData.body = body
  car.userData.spots = spots
  car.userData.dice = dice
  car.traverse(o => { if (o.isMesh && o.material !== mats.glass) { o.castShadow = o.castShadow || false; o.receiveShadow = true } })
  return car
}

export const CAR_DIM = { FRONT, REAR, XF, XR, WY }
