// The forest: snow-laden spruces in tiers, tall pines on the cliff's lip, bare birches by the houses. Instanced; the
// far rows use a plain model, and a dark band behind them closes every gap, so nothing shows through.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng, noise2, smooth } from '../lib/rand.js'
import { groundH, plateauH } from './terrain.js'

const NEEDLE = new THREE.Color(0x1f3a2c), NEEDLE_DK = new THREE.Color(0x13261d), SNOWC = new THREE.Color(0xf2f6fb)
const BARK = new THREE.Color(0x4a3a30)

function colorize(g, f) {
  const p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3), col = new THREE.Color()
  for (let i = 0; i < p.count; i++) { f(col, p.getX(i), p.getY(i), p.getZ(i), n.getY(i), i); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  return g
}

// a spruce one unit tall: a trunk and tiers of drooping, jagged branches with snow on their tops
export function spruceGeometry(detail = 1, seed = 1) {
  const r = rng(seed), parts = []
  const tiers = detail ? 10 : 3, seg = detail ? 11 : 7
  const trunk = new THREE.CylinderGeometry(.012, .026, .25, 6).translate(0, .125, 0)
  parts.push(colorize(trunk.toNonIndexed(), c => c.copy(BARK)))
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers
    const y0 = .08 + f * .8, h = (1 - f) * .2 + .09, rad = (1 - f) ** .95 * .3 + .025
    // displace the indexed cone, so neighbouring faces keep sharing their corners, then split it
    const g0 = new THREE.ConeGeometry(rad, h, seg, 2, true)
    const p = g0.attributes.position, ph = r() * 7, sag = .9 + .3 * r()
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v), rr = Math.hypot(x, z)
      if (rr > rad * .3) {
        // the rim's tips droop: alternate long and short branches, from the angle alone
        const a = Math.atan2(z, x), w = rr / rad
        const k = 1 + (.2 * Math.sin(a * seg * .5 + ph) + .08 * Math.sin(a * 3 + ph * 2)) * w
        p.setXYZ(v, x * k, y - .05 * rad * sag * w * w * 4 * (k - .75), z * k)
      }
    }
    g0.translate(0, y0 + h / 2, 0)
    g0.computeVertexNormals()
    const g = g0.toNonIndexed()
    const tint = .5 * r(), snowy = .3 + .4 * r()
    parts.push(colorize(g, (c, x, y, z, ny) => {
      // the upper side of each tier holds snow, thinner towards the tips
      const up = smooth(.45, .85, ny)
      c.copy(NEEDLE).lerp(NEEDLE_DK, tint).lerp(SNOWC, up * snowy * (.7 + .3 * Math.sin(x * 40 + z * 33)))
    }))
  }
  // a little leader at the top
  parts.push(colorize(new THREE.ConeGeometry(.02, .08, 5).translate(0, .96, 0).toNonIndexed(), c => c.copy(NEEDLE_DK)))
  const g = mergeAll(parts)
  return g
}

// a Scots pine: a long orange-grey trunk and a crown of clumps at the top
export function pineGeometry(seed = 2) {
  const r = rng(seed), parts = []
  const trunk = new THREE.CylinderGeometry(.012, .022, .78, 7).translate(0, .39, 0).toNonIndexed()
  parts.push(colorize(trunk, (c, x, y) => c.copy(BARK).lerp(new THREE.Color(0xa0603a), smooth(.3, .7, y))))
  for (let i = 0; i < 9; i++) {
    const a = r() * 7, rr = .04 + r() * .1, y = .7 + r() * .22
    const b = new THREE.IcosahedronGeometry(.07 + r() * .04, 1).toNonIndexed()
    b.scale(1.3, .62, 1.1).translate(Math.cos(a) * rr, y, Math.sin(a) * rr)
    parts.push(colorize(b, (c, x, yy, z, ny) => c.copy(NEEDLE).lerp(SNOWC, smooth(.25, .75, ny) * .85)))
    // a branch out to the clump
    const br = new THREE.CylinderGeometry(.004, .006, rr + .02, 4).rotateZ(Math.PI / 2).translate(rr / 2, 0, 0).rotateY(-a).translate(0, y - .02, 0).toNonIndexed()
    parts.push(colorize(br, c => c.copy(BARK)))
  }
  return mergeAll(parts)
}

// a bare birch: white bark with black marks, branching thin twigs, a few metres of crown
export function birchGeometry(seed = 3) {
  const r = rng(seed), parts = []
  const WHITE = new THREE.Color(0xe8e6e0), MARK = new THREE.Color(0x24201e), TWIG = new THREE.Color(0x5a3c34)
  const limb = (from, dir, len, rad, depth) => {
    const to = from.clone().addScaledVector(dir, len)
    const g = new THREE.CylinderGeometry(rad * .7, rad, len, depth > 1 ? 6 : 4).toNonIndexed()
    g.translate(0, len / 2, 0)
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)))
    g.translate(from.x, from.y, from.z)
    parts.push(colorize(g, (c, x, y) => depth > 2 ? c.copy(WHITE).lerp(MARK, (Math.sin(y * 90 + x * 30) > .82) ? .9 : 0) : c.copy(TWIG).lerp(WHITE, depth * .3)))
    if (depth > 0) {
      const n = depth > 2 ? 4 : 3
      for (let i = 0; i < n; i++) {
        const d = dir.clone().add(new THREE.Vector3(r() - .5, r() * .3, r() - .5).multiplyScalar(1.4)).normalize()
        const at = from.clone().lerp(to, .45 + r() * .55)
        limb(at, d, len * (.45 + r() * .2), rad * .55, depth - 1)
      }
    }
  }
  limb(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), .5, .022, 3)
  return mergeAll(parts)
}

function mergeAll(parts) {
  for (const p of parts) { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color'].includes(k)) p.deleteAttribute(k) }
  return mergeGeometries(parts)
}

// scatter instances over an area by jittered grid; keep(x, z) returns the ground height or null to skip
function scatter(x0, x1, z0, z1, gap, seed, keep) {
  const r = rng(seed), out = []
  for (let x = x0; x < x1; x += gap) for (let z = z0; z < z1; z += gap) {
    const px = x + (r() - .5) * gap * .9, pz = z + (r() - .5) * gap * .9
    const k = keep(px, pz, r)
    if (k) out.push({ x: px, z: pz, ...k })
  }
  return out
}

function instanced(geo, list, mat, shadow = false) {
  const m = new THREE.InstancedMesh(geo, mat, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color()
  list.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot ?? 0)
    s.set(t.h * (t.w ?? 1), t.h, t.h * (t.w ?? 1))
    M.compose(new THREE.Vector3(t.x, t.y - .3, t.z), q, s)
    m.setMatrixAt(i, M)
    c.setRGB(t.tint ?? 1, t.tint ?? 1, t.tint ?? 1)
    m.setColorAt(i, c)
  })
  m.castShadow = shadow; m.receiveShadow = true
  m.frustumCulled = false
  return m
}

export function buildForest(road, { env } = {}) {
  const group = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86, envMap: env, envMapIntensity: .2 })
  const near = [], far = [], pines = []
  const where = (x, z) => road.nearest(x, z)

  // the left: a wall of forest beyond the field, and copses on it
  const leftArea = scatter(-1250, 2050, -1450, 300, 5.2, 11, (x, z, r) => {
    const nr = where(x, z)
    if (nr.side < 0) return null
    const edge = 430 + 50 * noise2(x / 150, 0, 3)
    const copse = noise2(x / 70, z / 70, 4) > .55 && nr.side > 60 && nr.side < 400 && !nearHouse(x, z)
    if (nr.side < edge && !copse) return null
    const y = groundH(x, z, nr.s, nr.side)
    return { y, h: 14 + 11 * r() + 4 * noise2(x / 30, z / 30, 5), w: .85 + .3 * r(), rot: r() * 7, tint: .8 + .3 * r(), front: nr.side < edge + 45 || copse }
  })
  for (const t of leftArea) (t.front ? near : far).push(t)

  // the right: forest on the plateau above the cliff, pines along its lip
  const rightArea = scatter(-1250, 2050, -300, 1150, 5.2, 12, (x, z, r) => {
    const nr = where(x, z), d = -nr.side
    if (d < 12.5 || d > 420) return null
    const y = plateauH(x, z, nr.s, d)
    const t = { y, h: 13 + 10 * r() + 3 * noise2(x / 25, z / 25, 6), w: .85 + .3 * r(), rot: r() * 7, tint: .8 + .3 * r() }
    if (d < 24 && r() < .3) { pines.push({ ...t, h: t.h * 1.25, w: 1.1 }); return null }
    t.front = d < 75
    return t
  })
  for (const t of rightArea) (t.front ? near : far).push(t)

  const sp = [spruceGeometry(1, 5), spruceGeometry(1, 6), spruceGeometry(1, 7)]
  // split the near trees among three variants
  sp.forEach((g, k) => group.add(instanced(g, near.filter((_, i) => i % 3 === k), mat, true)))
  group.add(instanced(spruceGeometry(0, 8), far, mat))
  group.add(instanced(pineGeometry(9), pines, mat, true))

  // a dark band behind the far rows, so no sky shows through
  const band = []
  for (let s = -200; s < road.length + 200; s += 20) {
    const p = road.at(Math.max(0, Math.min(road.length, s))), side = 470 + 60 * noise2(s / 150, 0, 3)
    band.push([p.x + p.lx * side, p.z + p.lz * side])
  }
  const pos = [], idx = []
  band.forEach(([x, z], i) => {
    const nr = where(x, z), y = groundH(x, z, nr.s, nr.side)
    pos.push(x, y - 2, z, x, y + 15, z)
    if (i) idx.push((i - 1) * 2, i * 2, (i - 1) * 2 + 1, i * 2, i * 2 + 1, (i - 1) * 2 + 1)
  })
  const bg = new THREE.BufferGeometry()
  bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setIndex(idx); bg.computeVertexNormals()
  group.add(new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: 0x0c1712, roughness: 1, side: THREE.DoubleSide })))
  return group
}

// the farms, so the forest leaves their yards clear (filled in by houses.js)
export const FARMS = []
function nearHouse(x, z) { return FARMS.some(f => Math.hypot(f.x - x, f.z - z) < f.clear) }

export function birches(list, { env } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, envMap: env, envMapIntensity: .2 })
  const g = new THREE.Group()
  ;[birchGeometry(21), birchGeometry(22)].forEach((geo, k) => g.add(instanced(geo, list.filter((_, i) => i % 2 === k), mat, true)))
  return g
}
