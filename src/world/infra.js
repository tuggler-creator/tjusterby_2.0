// Roads, the E18, Östbanan (double track, built progressively), bridges, catenary, signs, routes.
import * as THREE from 'three'
import { AIR } from '../data.js'
import { BOARD, rng, sampleCurve, clipToBoard, slicePolyline, meet, Path, dLine, lerp, smooth, clamp } from './geo.js'
import { part, merge, box, cyl, cone, MAT, mesh, instanced, signMesh, clipRing } from './kit.js'
import { BAY, SITES, DC_SPOTS, DEPOT_LOT, depotAt, SCHAKT_YARD, SCHAKT_A, schaktAt, SNIGEL_TANK, snigelAt, BUS_ST, busStAt, HAULS, haulEnd, TIPS, tipEnd, ROAD_UP } from './land.js'

// samples along a 2D line with heights and right vectors (a road's points carry their own height, p.y)
function samplesOf(line, yAt) {
  const out = []
  let s = 0
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], p = line[i]
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1
    if (i) s += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1])
    out.push({ x: p[0], z: p[1], y: p.y ?? yAt(p[0], p[1]), rx: -dz / l, rz: dx / l, s, edge: p.edge })
  }
  return out
}
// a road's rows: each sample's left and right edge [x, y, z], flat across at the sample's height, or the edges the
// road network laid down for it (p.edge: an arm's last row along the through road's edge, a merge lane's taper)
const rowsOf = (S, half) => S.map(p => p.edge ? p.edge.map(([x, z, y]) => [x, y, z]) : [[p.x - p.rx * half, p.y, p.z - p.rz * half], [p.x + p.rx * half, p.y, p.z + p.rz * half]])
// the road's surface between its rows
function ribbon(S, rows, vRepeat) {
  const pos = new Float32Array(S.length * 6), uv = new Float32Array(S.length * 4), idx = []
  rows.forEach(([l, r], i) => {
    pos.set(l, i * 6); pos.set(r, i * 6 + 3)
    uv.set([0, S[i].s / vRepeat, 1, S[i].s / vRepeat], i * 4)
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// ---------- painted lines ----------
// Ranges of arc length [[s0, s1], ...]: what is left of `on` once [a, b] is taken out, and dashes over [a, b]
const without = (on, a, b) => on.flatMap(([s0, s1]) => s1 <= a || s0 >= b ? [[s0, s1]] : [...(s0 < a ? [[s0, a]] : []), ...(s1 > b ? [[b, s1]] : [])])
const dashes = (a, b, len, gap) => { const out = []; for (let s = Math.ceil(a / (len + gap)) * (len + gap); s < b; s += len + gap) out.push([s, Math.min(b, s + len)]); return out }
// One mesh per colour: quads lying on the road. A line runs along the rows `inset` in from the left edge (side -1), the
// right edge (1) or on the middle (0), over the ranges given.
function painter(color) {
  const pos = [], idx = []
  const quadStrip = pts => {
    // pts: [[x, y, z, nx, nz, half], ...] along the line, with the sideways direction and half width at each
    for (let i = 0; i < pts.length; i++) {
      const [x, y, z, nx, nz, h] = pts[i], n = pos.length / 3
      pos.push(x - nx * h, y + .015, z - nz * h, x + nx * h, y + .015, z + nz * h)
      if (i) idx.push(n - 2, n - 1, n, n - 1, n + 1, n)
    }
  }
  return {
    along(S, rows, side, inset, wd, ranges) {
      const at = (i, f) => {
        const [l, r] = rows[i], ux = r[0] - l[0], uz = r[2] - l[2], w = Math.hypot(ux, uz) || 1, o = side < 0 ? inset : side > 0 ? w - inset : w / 2
        return [l[0] + ux / w * o, lerp(l[1], r[1], o / w), l[2] + uz / w * o, ux / w, uz / w]
      }
      const point = s => {
        let i = 0
        while (i < S.length - 2 && S[i + 1].s < s) i++
        const f = clamp((s - S[i].s) / ((S[i + 1].s - S[i].s) || 1), 0, 1), a = at(i, f), b = at(i + 1, f)
        return [0, 1, 2, 3, 4].map(k => lerp(a[k], b[k], f))
      }
      for (const [s0, s1] of ranges) {
        if (s1 - s0 < .05) continue
        const pts = [point(s0)]
        for (let i = 0; i < S.length; i++) if (S[i].s > s0 && S[i].s < s1) pts.push(at(i))
        pts.push(point(s1))
        quadStrip(pts.map(p => [...p.slice(0, 5), wd / 2]))
      }
    },
    // a line through given points [x, z, y]
    through(P, wd) {
      quadStrip(P.map((p, i) => {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        return [p[0], p[2], p[1], -(b[1] - a[1]) / d, (b[0] - a[0]) / d, wd / 2]
      }))
    },
    mesh() {
      if (this.m) return this.m
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setIndex(idx)
      g.computeVertexNormals()
      // drawn over the road it lies on (the normals may point down where a strip ran the other way: both sides lit alike)
      const m = new THREE.Mesh(g, clear(new THREE.MeshStandardMaterial({ color, roughness: .75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })))
      m.receiveShadow = true
      return (this.m = m)
    },
  }
}
// sweep a cross-section profile [[offsetRight, dy], ...] along the samples (dyAt(p, o): more height at offset o)
function extrude(S, profile, vRepeat = 10, dyAt = null) {
  const np = profile.length, ns = S.length
  const pos = new Float32Array(ns * np * 3), uv = new Float32Array(ns * np * 2)
  const pu = [0]
  for (let k = 1; k < np; k++) pu.push(pu[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]))
  for (let i = 0; i < ns; i++) {
    const p = S[i]
    for (let k = 0; k < np; k++) {
      const [o, dy] = profile[k], j = i * np + k
      pos[j * 3] = p.x + p.rx * o; pos[j * 3 + 1] = p.y + dy + (dyAt ? dyAt(p, o) : 0); pos[j * 3 + 2] = p.z + p.rz * o
      uv[j * 2] = pu[k] / pu[np - 1]; uv[j * 2 + 1] = p.s / vRepeat
    }
  }
  const idx = []
  for (let i = 0; i < ns - 1; i++) for (let k = 0; k < np - 1; k++) {
    const a = i * np + k, b = a + 1, c = a + np, d = c + 1
    idx.push(a, b, c, b, d, c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  g.userData.perSample = (np - 1) * 6
  return g
}

// asphalt; the E18's has its median and lane lines (plain: none)
function roadTexture(kind, plain = false) {
  const W = 128, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d'), r = rng(kind === 'e18' ? 2 : 3)
  g.fillStyle = kind === 'e18' ? '#4d5054' : '#585a5c'; g.fillRect(0, 0, W, H)
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${r() < .5 ? '255,255,255' : '0,0,0'},${r.range(.03, .09)})`; g.fillRect(r() * W, r() * H, 2, 2) }
  const line = (u, w, color, dash) => {
    g.fillStyle = color
    if (!dash) g.fillRect(u * W - w / 2, 0, w, H)
    else for (let y = 0; y < H; y += dash * 2) g.fillRect(u * W - w / 2, y, w, dash)
  }
  // the edge and centre lines are painted on separately (painter), so they can break where roads join; the E18 keeps
  // its median and lanes here
  if (kind === 'e18' && !plain) {
    g.fillStyle = '#6d7a5a'; g.fillRect(W * .47, 0, W * .06, H)
    line(.25, 2.5, '#f4f4ee', 64); line(.75, 2.5, '#f4f4ee', 64)
    line(.455, 2.5, '#f4f4ee'); line(.545, 2.5, '#f4f4ee')
    g.fillStyle = '#c9cdcf'; g.fillRect(W * .495, 0, W * .01, H)
  }
  const t = new THREE.CanvasTexture(cv)
  t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
// Haxvägen before it is paved: packed gravel, loose stones, two worn wheel tracks and muddy potholes
function gravelTexture() {
  const W = 128, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d'), r = rng(44)
  g.fillStyle = '#9c8a6a'; g.fillRect(0, 0, W, H)
  for (let i = 0; i < 2600; i++) { g.fillStyle = r.pick(['#8a7a5c', '#a99878', '#b3a487', '#7c6d52', '#c2b597']); g.fillRect(r() * W, r() * H, r.range(1, 3.5), r.range(1, 3.5)) }
  // the wheel tracks, darker and smoother
  for (const u of [.3, .7]) { g.fillStyle = 'rgba(92,78,56,.35)'; g.fillRect(u * W - 9, 0, 18, H) }
  // potholes: dark puddly patches with a lighter rim
  for (let i = 0; i < 9; i++) {
    const x = r.range(.15, .85) * W, y = r() * H, rx = r.range(6, 14), ry = r.range(8, 20)
    g.fillStyle = 'rgba(205,190,160,.5)'; g.beginPath(); g.ellipse(x, y, rx + 3, ry + 3, 0, 0, Math.PI * 2); g.fill()
    g.fillStyle = 'rgba(70,58,42,.85)'; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill()
    g.fillStyle = 'rgba(120,130,135,.45)'; g.beginPath(); g.ellipse(x - rx * .2, y - ry * .2, rx * .5, ry * .45, 0, 0, Math.PI * 2); g.fill()
  }
  const t = new THREE.CanvasTexture(cv)
  t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
// how far Haxvägen's gravel rises (humps) or sinks (potholes) at arc length s, offset o from the middle
export function haxBump(s, o) {
  const hump = .16 * Math.sin(s * .9 + Math.sin(s * .23) * 2) * Math.sin(s * .37 + 1.3) + .06 * Math.sin(s * 2.3 + o * 1.7)
  // a pothole every 7 units or so, now in one wheel track, now in the other
  const k = Math.round(s / 7), c = k * 7 + Math.sin(k * 12.9898) * 2.2, side = Math.sin(k * 78.233) > 0 ? 1.2 : -1.2
  const d = Math.hypot((s - c) / 1.3, (o - side) / .9)
  return hump - (d < 1 ? .24 * (1 - d * d) : 0)
}
function ballastTexture() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128
  const g = cv.getContext('2d'), r = rng(12)
  g.fillStyle = '#8a8378'; g.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 1600; i++) { g.fillStyle = r.pick(['#6f695f', '#a19a8e', '#7d766b', '#5f5a52', '#b0a99c']); g.fillRect(r() * 128, r() * 128, r.range(1, 3), r.range(1, 3)) }
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace
  return t
}

// ploughed: roads and rail take no snow in winter (see winter.js)
const clear = m => { m.userData.noSnow = true; return m }
const roadMat = kind => clear(new THREE.MeshStandardMaterial({ map: roadTexture(kind), roughness: .88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xb9b6ad, roughness: .8, side: THREE.DoubleSide })
// the asphalt's edge, down into the ground beside every road (no snow on it, as on the roads)
// the asphalt's skirt down its edges into the ground (roads, roundabouts, turning circles, junction corners): the road's colour
const lipMat = new THREE.MeshStandardMaterial({ color: 0x585a5c, roughness: .95, side: THREE.DoubleSide })
lipMat.userData.noSnow = true
const lipE18 = lipMat.clone(); lipE18.color.set(0x4d5054); lipE18.userData.noSnow = true
// the asphalt where an arm meets the through road: drawn under both roads (it fills the rounded corners, and the seam)
const mouthMat = () => clear(new THREE.MeshStandardMaterial({ map: roadTexture('road', true), roughness: .88, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))

// does (x, z) lie beside one of the Kullo ramps?
const nearRamp = (L, x, z) => L.ramps.some(r => r.line.some(p => Math.abs(p[0] - x) < 9 && Math.hypot(p[0] - x, p[1] - z) < 9))
// would a road pier at sample p (as wide as the road) stand on Östbanan, or on another road that runs underneath?
function pierInTheWay(L, p, half, id) {
  return [-1, 0, 1].some(k => {
    const x = p.x + p.rx * half * .8 * k, z = p.z + p.rz * half * .8 * k
    return L.railD(x, z) < 6.5 || L.roads.some(r => r.id !== id && r.line.some(([px, pz]) => Math.abs(px - x) < 12 && Math.hypot(px - x, pz - z) < r.w / 2 + 2.5) &&
      L.roadY(x, z, r.id) < p.y - 1.3)
  })
}
// does another road than `id` run within `reach` of (x, z) at about height y, so it joins this one there?
function joins(L, x, z, y, id, reach) {
  return L.roads.some(r => r.id !== id && r.line.some(([px, pz]) => Math.abs(px - x) < reach + r.w / 2 && Math.hypot(px - x, pz - z) < reach + r.w / 2) &&
    Math.abs(L.roadY(x, z, r.id) - y) < 1.5)
}
// runs of samples in [a, b) where ok(k) holds: [[from, to], ...] with `to` exclusive
function runsOf(a, b, ok) {
  const out = []
  for (let k = a; k < b; k++) { if (!ok(k)) continue; let j = k; while (j < b && ok(j)) j++; out.push([k, j]); k = j }
  return out
}

// deck, parapets and piers wherever the line runs above the ground; id: a road's own id (none for Östbanan), so its
// piers keep off the other roads and the rail, and its parapets open where another road joins it
function bridges(L, S, half, group, id) {
  const up = S.map(p => p.y - L.height(p.x, p.z) > 1.4)
  let i = 0
  while (i < S.length) {
    if (!up[i]) { i++; continue }
    let j = i
    while (j < S.length && up[j]) j++
    // carry the deck 3 samples on into the bank, but not into a junction, where it would stick out as a square slab
    const inJunction = k => id && joins(L, S[k].x, S[k].z, S[k].y, id, half)
    let a = i, b = j
    while (a > 0 && i - a < 3 && !inJunction(a - 1)) a--
    while (b < S.length && b - j < 3 && !inJunction(b)) b++
    const run = S.slice(a, b)
    if (run.length > 2) {
      const slab = new THREE.Mesh(extrude(run, [[half + .6, -.15], [half + .6, -1.3], [-half - .6, -1.3], [-half - .6, -.15], [half + .6, -.15]]), bridgeMat)
      slab.castShadow = slab.receiveShadow = true
      group.add(slab)
      // a parapet each side, open where another road joins (at about the same height, or at a T junction), on the
      // E18 where a Kullo ramp runs alongside, and on a ramp on the side towards the E18
      const branches = id ? L.junctions.flatMap(J => J.branches.filter(b => b.id === id)) : []
      for (const side of [1, -1]) {
        const o = side * (half + .4)
        const at = p => [p.x + p.rx * o, p.z + p.rz * o]
        const open = run.map(p => !!id && (joins(L, ...at(p), p.y, id, 1) ||
          branches.some(b => b.side === side && Math.hypot(p.x - b.x, p.z - b.z) < b.w / 2 + 1.2) ||
          (id === 'e18' && nearRamp(L, ...at(p))) || (id.startsWith('ramp') && dLine(...at(p), L.e18Line) < 9)))
        for (const [k, j] of runsOf(0, run.length, k => !open[k])) {
          if (j - k < 2) continue
          const wall = new THREE.Mesh(extrude(run.slice(k, j), [[o + .2, 1.1], [o + .2, -.15], [o - .2, -.15], [o - .2, 1.1], [o + .2, 1.1]]), bridgeMat)
          wall.castShadow = wall.receiveShadow = true
          group.add(wall)
        }
      }
      const piers = []
      for (let k = 0; k < run.length; k += 8) {
        const p = run[k], g = L.height(p.x, p.z), hgt = p.y - 1.3 - g
        // (none under a road's bridge over another, the Sköldvik road's over the E18 at Kullo: a ramp loops under it)
        if (hgt < 2 || (id && pierInTheWay(L, p, half, id)) || (id && L.map.roadOver?.some(o => o.id === id))) continue
        piers.push({ x: p.x, y: g - 1, z: p.z, ry: Math.atan2(p.rx, p.rz), sx: 1.6, sy: hgt + 1, sz: half * 2 * .8 })
      }
      // the railway's bridges over a road at Gammelbacka and Vårberga (L.map.railEndPiers) rest on their two end piers
      // only: one in the middle would stand in the road
      if (!id && piers.length > 2 && L.map.railEndPiers?.some(([x, z]) => run.some(p => Math.hypot(p.x - x, p.z - z) < 8))) piers.splice(1, piers.length - 2)
      if (piers.length) group.add(instanced(box(1, 1, 1), bridgeMat, piers))
      // at each end the outermost pier is carried back under the deck to where it meets the ground: a solid abutment,
      // so no gap opens between the deck and the ground at the foot of the ramp. It stops short of anything it would
      // stand on (another road, the railway, water)
      // (a road's bridge over another, with no piers, the Sköldvik road's at Kullo: from its two ends in, as far as is free)
      const over = id && L.map.roadOver?.some(o => o.id === id)
      if (piers.length || over) {
        const idxOf = q => run.findIndex(p => p.x === q.x && p.z === q.z)
        const w = half * .8
        let k0 = piers.length ? idxOf(piers[0]) : -1, k1 = piers.length ? idxOf(piers[piers.length - 1]) : -1
        const free = p => !(id && pierInTheWay(L, p, half, id)) && !(!id && L.roadD(p.x, p.z) < 2) && !L.isWater(p.x, p.z) && L.riverD(p.x, p.z) > 6
        if (!piers.length) {
          // the last free sample in from each end
          let a = 0; while (a + 1 < run.length && free(run[a + 1])) a++
          let b = run.length - 1; while (b - 1 > a && free(run[b - 1])) b--
          k0 = a > 0 ? a : -1; k1 = b < run.length - 1 ? b : -1
          // and alike at both ends: each reaches in from its end only as far as the shorter of the two can (at Kullo a
          // ramp loops under the north end)
          if (k0 >= 0 && k1 >= 0) {
            const d = Math.min(run[k0].s - run[0].s, run.at(-1).s - run[k1].s)
            while (k0 > 0 && run[k0].s - run[0].s > d + .01) k0--
            while (k1 < run.length - 1 && run.at(-1).s - run[k1].s > d + .01) k1++
          }
        }
        for (const [from, to, step] of [[k0, 0, -1], [k1, run.length - 1, 1]]) {
          if (from < 0) continue
          const seg = [run[from]]
          for (let k = from + step; step < 0 ? k >= to : k <= to; k += step) {
            if (!free(run[k])) break
            seg.push(run[k])
            if (run[k].y - 1.3 - L.height(run[k].x, run[k].z) < .05) break
          }
          if (seg.length < 2) continue
          if (step < 0) seg.reverse()
          // a box section: top under the deck, bottom (the profile's inner points) down in the ground
          const ab = new THREE.Mesh(extrude(seg, [[w, -1.3], [w - .001, -1.3], [-w + .001, -1.3], [-w, -1.3], [w, -1.3]], 10,
            (p, o) => Math.abs(o) < w - .0005 ? L.height(p.x, p.z) - 1 - (p.y - 1.3) : 0), bridgeMat)
          ab.castShadow = ab.receiveShadow = true
          group.add(ab)
          // and closed at both ends: a slab across the section at each
          for (const p of [seg[0], seg[seg.length - 1]]) {
            const top = p.y - 1.3, bot = L.height(p.x, p.z) - 1, at = o => [p.x + p.rx * o, p.z + p.rz * o]
            const v = [[...at(w), top], [...at(-w), top], [...at(-w), bot], [...at(w), bot]].map(([x, z, y]) => [x, y, z])
            const g = new THREE.BufferGeometry()
            g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals()
            const cap = new THREE.Mesh(g, bridgeMat); cap.castShadow = cap.receiveShadow = true
            group.add(cap)
          }
        }
      }
    }
    i = j
  }
}

// Cut what a group holds flush with the board's edge: each triangle that crosses it is clipped against the edge (every
// attribute carried along), and those wholly outside go. A road meeting the edge at a slant no longer hangs out over
// the frame. Only meshes drawn in the group's own frame, which is the world's: the roads, their bridges, rails, lines
function trimToBoard(group) {
  const { x0, x1, z0, z1 } = BOARD
  const planes = [[0, 1, -x0], [0, -1, x1], [2, 1, -z0], [2, -1, z1]] // [axis, sign, offset]: inside where sign * v + offset >= 0
  for (const m of group.children) {
    if (!m.isMesh || m.isInstancedMesh || !m.position.equals(_zero) || m.rotation.x || m.rotation.y || m.rotation.z || m.scale.x !== 1) continue
    const pos = m.geometry.attributes.position
    if (!pos) continue
    let any = false
    for (let i = 0; i < pos.count && !any; i++) any = pos.getX(i) < x0 || pos.getX(i) > x1 || pos.getZ(i) < z0 || pos.getZ(i) > z1
    if (!any) continue
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, names = Object.keys(g.attributes), A = names.map(n => g.attributes[n])
    const out = names.map(() => [])
    // a vertex: every attribute's values in a row, position first
    const vert = i => A.map(a => Array.from({ length: a.itemSize }, (_, c) => a.array[i * a.itemSize + c]))
    const mix = (a, b, f) => a.map((v, k) => v.map((x, c) => x + (b[k][c] - x) * f))
    for (let t = 0; t < g.attributes.position.count; t += 3) {
      let poly = [vert(t), vert(t + 1), vert(t + 2)]
      for (const [ax, sg, off] of planes) {
        const d = v => sg * v[0][ax] + off, next = []
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k], b = poly[(k + 1) % poly.length], da = d(a), db = d(b)
          if (da >= 0) next.push(a)
          if ((da >= 0) !== (db >= 0)) next.push(mix(a, b, da / (da - db)))
        }
        poly = next
        if (poly.length < 3) break
      }
      for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) v.forEach((vals, n) => out[n].push(...vals))
    }
    const geo = new THREE.BufferGeometry()
    names.forEach((n, k) => geo.setAttribute(n, new THREE.Float32BufferAttribute(out[k], A[k].itemSize)))
    geo.computeBoundingSphere()
    m.geometry = geo
  }
}
const _zero = new THREE.Vector3()

export function buildRoads(L, scene) {
  const group = new THREE.Group()
  const mats = { e18: roadMat('e18'), road: roadMat('road'), ramp: roadMat('ramp') }
  // the Hax road (r12) is bumpy gravel full of potholes until it is paved (p_haxvag, pave): a rutted, humped
  // gravel mesh and loose stones, swapped for an ordinary smooth road once paved (haxPaved; haxSwap: the junction's
  // corners, which only change material)
  const gravel = clear(new THREE.MeshStandardMaterial({ map: gravelTexture(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
  const haxMeshes = [], haxPaved = [], haxSwap = []
  const out = {}
  // the painted lines: white edge lines (the E18's wider), yellow centre dashes. A road that can come and go (showRoad,
  // cutRoad) and the Hax road (lines only once it is paved) have painters of their own, so its lines go with it
  const OWN = ['r12', 'r13', 'r20', 'r22']
  const white = painter(0xefefe6), yellow = painter(0xe9c444)
  const own = Object.fromEntries(OWN.map(id => [id, { white: painter(0xefefe6), yellow: painter(0xe9c444) }]))
  const paintOf = id => own[id] ?? { white, yellow }
  const breaks = L.net.breaks
  // where p lies along samples S: its arc length, and how far off the line it is
  const sOf = (S, [x, z]) => {
    let bs = 0, bd = 1e18
    for (let i = 0; i < S.length - 1; i++) {
      const a = S[i], b = S[i + 1], dx = b.x - a.x, dz = b.z - a.z, ll = dx * dx + dz * dz
      const u = ll ? clamp(((x - a.x) * dx + (z - a.z) * dz) / ll, 0, 1) : 0, d = (x - a.x - u * dx) ** 2 + (z - a.z - u * dz) ** 2
      if (d < bd) { bd = d; bs = lerp(a.s, b.s, u) }
    }
    return { s: bs, d: Math.sqrt(bd) }
  }
  // each road's meshes (and its junctions' corners), so a road can be shown or hidden (showRoad): Biltema's road until
  // Biltema is built, the far part of Borgnäsvägen once the airport takes it
  const roadMeshes = {}
  for (const r of L.roads) {
    const n0 = group.children.length
    // an end at the board's edge runs straight on past it, level, and trimToBoard cuts it flush with the edge
    const base = clipToBoard(r.line, .2), line = [...base]
    const pastEdge = (p, q) => {
      if (Math.min(p[0] - BOARD.x0, BOARD.x1 - p[0], p[1] - BOARD.z0, BOARD.z1 - p[1]) > 3) return null
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, e = Object.assign([p[0] + (p[0] - q[0]) / d * (r.w + 4), p[1] + (p[1] - q[1]) / d * (r.w + 4)], { y: p.y })
      return e
    }
    if (line.length > 2) {
      const a = pastEdge(line[0], line[1]), b = pastEdge(line.at(-1), line.at(-2))
      if (a) line.unshift(a)
      if (b) line.push(b)
    }
    // drawn in pieces: a point marked .gap (a road crossing at a T junction) ends one
    const runs = [[]]
    for (const p of line) { runs[runs.length - 1].push(p); if (p.gap) runs.push([]) }
    let S = []
    for (let run of runs) {
      if (run.length < 2) continue
      S = samplesOf(run, (x, z) => L.roadY(x, z, r.id))
      const rows = rowsOf(S, r.w / 2), len = S[S.length - 1].s
      if (r.id === 'r12') {
        // finely sampled, so the humps and potholes show; a crown in the middle and two sunken wheel tracks
        // where it meets a paved road (Mäntsälävägen): on a little into it, and tucked under its asphalt there, so the
        // gravel reaches the road's edge all along it, whatever the angle it meets it at, and never shows over it
        const meets = L.roads.filter(q => q !== r && q.kind === 'road' && [run[0], run.at(-1)].some(e => dLine(e[0], e[1], q.line) < q.w / 2 + 1)).map(q => ({ q, line: q.line.filter(p => [run[0], run.at(-1)].some(e => Math.hypot(p[0] - e[0], p[1] - e[1]) < 30)) }))
        const intoRoad = (e, f) => { const d = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1; return [e[0] + (e[0] - f[0]) / d * 2, e[1] + (e[1] - f[1]) / d * 2] }
        run = [...run]
        if (meets.some(({ q }) => dLine(run[0][0], run[0][1], q.line) < q.w / 2 + 1)) run.unshift(intoRoad(run[0], run[1]))
        if (meets.some(({ q }) => dLine(run.at(-1)[0], run.at(-1)[1], q.line) < q.w / 2 + 1)) run.push(intoRoad(run.at(-1), run.at(-2)))
        const under = (x, z) => { for (const { q, line } of meets) if (line.length > 1 && dLine(x, z, line) < q.w / 2 + .25) return L.roadY(x, z, q.id) - .05; return Infinity }
        const fine = []
        run.forEach((p, i) => { if (i) { const q = run[i - 1], n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / .5); for (let k = 1; k < n; k++) fine.push([lerp(q[0], p[0], k / n), lerp(q[1], p[1], k / n)]) } fine.push(p) })
        const F = samplesOf(fine, (x, z) => L.roadY(x, z, r.id)), h = r.w / 2
        const prof = [[-h - .4, -.14], [-h, .02], [-1.75, -.06], [-.75, -.06], [-.3, .05], [0, .07], [.3, .05], [.75, -.06], [1.75, -.06], [h, .02], [h + .4, -.14]]
        // (never down into the ground: a hump's trough and a pothole in it stop well over it, the verges just over it. The
        // ground is the highest of a few points round each vertex: the terrain's triangles lie over the height between them)
        const dyOf = new Map(prof.map(([o, dy]) => [o, dy]))
        const gnd = (x, z) => Math.max(...[[0, 0], [.6, 0], [-.6, 0], [0, .6], [0, -.6]].map(([u, v]) => Math.max(L.height(x + u, z + v), L.groundY ? L.groundY(x + u, z + v) : -Infinity)))
        const bumpy = new THREE.Mesh(extrude(F, prof, 24, (p, o) => {
          const dy = dyOf.get(o), y = p.y + dy + haxBump(p.s, o) + .06, x = p.x + p.rx * o, z = p.z + p.rz * o
          return Math.min(Math.max(y, gnd(x, z) + (Math.abs(o) > h ? .04 : .16)), under(x, z)) - p.y - dy
        }), gravel)
        bumpy.receiveShadow = bumpy.castShadow = true
        group.add(bumpy); haxMeshes.push(bumpy)
        // loose stones along the verges and in the middle
        const rs = rng(45), stones = []
        for (const p of F) if (rs() < .22) {
          const o = rs.pick([-h - .2, -h + .3, 0, h - .3, h + .2]) + rs.range(-.3, .3), sz = rs.range(.18, .42)
          if (under(p.x + p.rx * o, p.z + p.rz * o) < Infinity) continue
          stones.push({ x: p.x + p.rx * o, y: p.y + haxBump(p.s, o) + .05, z: p.z + p.rz * o, sx: sz, sy: sz * .6, sz: sz * rs.range(.8, 1.3), ry: rs() * 3, color: rs.pick([0x8f8a82, 0x77726b, 0xa7a196, 0x6b655d]) })
        }
        const st = instanced(new THREE.DodecahedronGeometry(.6, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), stones)
        group.add(st); haxMeshes.push(st)
      }
      const m = new THREE.Mesh(ribbon(S, rows, r.kind === 'e18' ? 40 : 24), mats[r.kind] || mats.road)
      if (r.id === 'r12') { haxPaved.push(m); m.visible = false }
      m.receiveShadow = true
      group.add(m)
      // (the Kullo ramps always run on an embankment: no bridge)
      if (r.kind !== 'ramp') bridges(L, S, r.w / 2, group, r.id)
      // the lines, broken where the network says (junction mouths, merge lanes)
      const edge = { [-1]: [[0, len]], 1: [[0, len]] }, dashed = { [-1]: [], 1: [] }
      let centre = r.kind === 'road' ? dashes(0, len, 2.25, 2.25) : []
      for (const b of breaks) {
        if (b.id !== r.id) continue
        const A = sOf(S, b.from), B = sOf(S, b.to)
        // (loose: a mouth across the place where two roads meet end to end, each taking its own part of it)
        if (b.loose ? Math.min(A.d, B.d) > r.w : A.d > r.w * 1.5 || B.d > r.w * 1.5) continue
        const a = Math.min(A.s, B.s), c = Math.max(A.s, B.s)
        if (b.what === 'centre') { centre = without(centre, a, c); continue }
        const k = S.reduce((bi, p, i) => Math.hypot(p.x - b.ref[0], p.z - b.ref[1]) < Math.hypot(S[bi].x - b.ref[0], S[bi].z - b.ref[1]) ? i : bi, 0)
        const side = (b.ref[0] - S[k].x) * S[k].rx + (b.ref[1] - S[k].z) * S[k].rz > 0 ? 1 : -1
        edge[side] = without(edge[side], a, c)
        if (b.what === 'dash') dashed[side].push(...dashes(a, c, 1.5, 1.5))
      }
      // a skirt down each edge, the asphalt's colour, from the edge on down into the ground wherever the road stands
      // on it or a little above it (at the foot of a bridge's ramp): no gap shows under the asphalt's edge, and it ends
      // under the ground, never in the air. Where the road is up on a bridge (bridges(): more than 1.4 over the ground)
      // only down to the deck's underside, which takes over. None where the edge is open (a junction's mouth, a merge
      // lane's inner edge: edge and dashed, worked out above) and the road lies on the ground, as the asphalt goes on there
      const sides = [-1, 1]
      for (const side of [0, 1]) {
        // (has: whether the edge is lined there, closed: not open to another road's asphalt)
        const lined = [...edge[sides[side]], ...dashed[sides[side]]], has = s => lined.some(([a, c]) => s >= a - .6 && s <= c + .6)
        const lp = [], idx = []
        rows.forEach((row, i) => {
          const [x, y, z] = row[side], h = L.height(x, z), up = y - h
          const bot = up > 1.4 ? y - 1.3 : !has(S[i].s) && up < .5 ? y - .02 : Math.min(y - .45, h - .4)
          lp.push(x, y - .02, z, x, bot, z)
          if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
        })
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); g.setIndex(idx); g.computeVertexNormals()
        const sk = new THREE.Mesh(g, r.kind === 'e18' ? lipE18 : lipMat); sk.receiveShadow = true
        group.add(sk)
      }
      const { white: wp, yellow: yp } = paintOf(r.id)
      const inset = r.kind === 'e18' ? .44 : .3, wd = r.kind === 'e18' ? .26 : .16
      for (const side of [-1, 1]) wp.along(S, rows, side, inset, wd, [...edge[side], ...dashed[side]])
      yp.along(S, rows, 0, 0, .16, centre)
    }
    roadMeshes[r.id] = group.children.slice(n0)
    // guard rails along the motorway
    if (r.kind === 'e18') {
      const posts = [], railMat = new THREE.MeshStandardMaterial({ color: 0xc7cbcd, metalness: .6, roughness: .35, side: THREE.DoubleSide })
      for (const side of [-1, 1]) {
        const o = side * (r.w / 2 + .5)
        // no guard rail across a road that joins the motorway, nor where a Kullo ramp runs alongside and joins it
        const open = S.map(p => joins(L, p.x + p.rx * o, p.z + p.rz * o, p.y, r.id, 1.5) || nearRamp(L, p.x + p.rx * o, p.z + p.rz * o))
        for (let k = 0; k < S.length; k += 3) {
          const p = S[k]
          const x = p.x + p.rx * o, z = p.z + p.rz * o
          if (!open[k] && x > BOARD.x0 + .2 && x < BOARD.x1 - .2 && z > BOARD.z0 + .2 && z < BOARD.z1 - .2) posts.push({ x, y: p.y - .3, z, sx: .2, sy: 1.3, sz: .2 })
        }
        for (const [k, j] of runsOf(0, S.length, k => !open[k])) {
          if (j - k > 1) group.add(new THREE.Mesh(extrude(S.slice(k, j), [[side * (r.w / 2 + .45), .7], [side * (r.w / 2 + .45), 1.05]], 10), railMat))
        }
      }
      group.add(instanced(box(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x9aa0a3, metalness: .5, roughness: .4 }), posts, { shadow: false }))
    }
    out[r.id] = base
  }
  // junction mouths: the asphalt in the rounded corners (a little under the roads that meet there), with the edge
  // lines painted round them
  const mm = mouthMat()
  for (const { b, fans, lines } of L.net.mouths) {
    const pos = [], uv = [], idx = []
    for (const F of fans) {
      const o = pos.length / 3
      for (const [x, z, y] of F) { pos.push(x, y - .02, z); uv.push(x / 5, z / 24) }
      for (let k = 1; k < F.length - 1; k++) idx.push(o, o + k, o + k + 1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    // every triangle facing up
    for (let t = 0; t < idx.length; t += 3) {
      const [a, c, d] = [idx[t], idx[t + 1], idx[t + 2]].map(i => [pos[i * 3], pos[i * 3 + 2]])
      if ((c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]) > 0) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]]
    }
    // lit as the roads round it are (a fan this small twists a little between them: its own normals would show it)
    g.setIndex(idx); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3))
    const hax = b.arm === 'r12', m = new THREE.Mesh(g, hax ? gravel : mm)
    if (hax) { m.userData.paved = mm; haxSwap.push(m) }
    m.receiveShadow = true
    group.add(m)
    for (const P of lines) paintOf(b.arm).white.through(P, .16)
    // and the asphalt's lip down into the ground round each corner's curve, as along the roads
    const lp = [], li = []
    for (const F of fans) {
      const arcPts = F.slice(1), o = lp.length / 3
      arcPts.forEach(([x, z, y], k) => {
        lp.push(x, y - .03, z, x, Math.min(y - .45, L.height(x, z) - .1), z)
        if (k) { const a = o + (k - 1) * 2; li.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
      })
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setIndex(li); lg.computeVertexNormals()
    const lm = new THREE.Mesh(lg, lipMat); lm.receiveShadow = true; group.add(lm)
    if (b.arm) (roadMeshes[b.arm] ??= []).push(m, lm)
  }
  const haxLines = [own.r12.white.mesh(), own.r12.yellow.mesh()]
  for (const m of haxLines) m.visible = false
  group.add(white.mesh(), yellow.mesh(), ...Object.values(own).flatMap(o => [o.white.mesh(), o.yellow.mesh()]))
  // a road's own lines go with its meshes: hidden with it (showRoad), and sunk with it (Hammars' flood, meshesOf)
  for (const [id, o] of Object.entries(own)) if (id !== 'r12') (roadMeshes[id] ??= []).push(o.white.mesh(), o.yellow.mesh())
  trimToBoard(group)
  scene.add(group)

  // where a road is cut off (Borgnäsvägen for the airport, the road into Hammars when it floods): traffic cones across
  // the end of what is left (the stub's end where the cut-off part began), and a barrier
  const cones = {}
  for (const [id, gone] of [['r19', 'r20'], ['r21', 'r22']]) {
    const S = L.roads.find(r => r.id === id)?.line, G = L.roads.find(r => r.id === gone)?.line
    if (!S || !G) continue
    // from the stub's end where the cut-off part began, inwards
    const dEnd = p => Math.min(...[G[0], G.at(-1)].map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))
    const P = dEnd(S[0]) <= dEnd(S.at(-1)) ? S : [...S].reverse()
    const grp = new THREE.Group()
    const [a, b] = [P[0], P[2] ?? P[1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-d[1], d[0]]
    const at = (along, across) => [a[0] + d[0] * along + n[0] * across, a[1] + d[1] * along + n[1] * across]
    const coneGeo = merge([part(cone(.45, 1.1, 10), 0xff6a1a), part(cyl(.47, .47, .18, 10), 0xf4f4f2, { y: .45 }), part(box(1.1, .12, 1.1), 0x222222)])
    const items = []
    for (const k of [-2.6, -1.3, 0, 1.3, 2.6]) { const [x, z] = at(3 + Math.abs(k) * .4, k); items.push({ x, y: L.roadY(x, z, id) + .05, z }) }
    grp.add(instanced(coneGeo, MAT.vc, items))
    const [bx, bz] = at(1.2, 0), ry = -Math.atan2(n[1], n[0])
    const barrier = mesh(merge([part(box(.2, 1.1, .2), 0x777777, { x: -2.6 }), part(box(.2, 1.1, .2), 0x777777, { x: 2.6 }),
      ...[-2.25, -1.35, -.45, .45, 1.35, 2.25].map((x, i) => part(box(.9, .45, .12), i % 2 ? 0xffffff : 0xd63f2e, { x, y: .9 }))]))
    barrier.position.set(bx, L.roadY(bx, bz, id), bz); barrier.rotation.y = ry
    grp.add(barrier)
    grp.visible = false
    scene.add(grp)
    cones[id] = grp
  }

  // road signs
  const sign = (text, x, z, a, opts, w = 8, h = 4) => {
    const g = new THREE.Group()
    const s = signMesh(text, w, h, { w: 256, h: 128, double: true, ...opts })
    s.position.y = 4.4
    g.add(s, mesh(merge([part(box(.35, 4.4, .35), 0x777777, { x: -w / 2 + 1 }), part(box(.35, 4.4, .35), 0x777777, { x: w / 2 - 1 })])))
    g.position.set(x, L.height(x, z), z); g.rotation.y = a
    scene.add(g)
  }
  const shield = { bg: '#127a3e', fg: '#fff', font: '700 64px Rubik, sans-serif', border: '#fff' }
  const place = { bg: '#1d5fa8', fg: '#fff', font: '700 42px Rubik, sans-serif', border: '#fff' }
  for (const s of L.signs) {
    if (s.kind === 'e18') sign(s.text, s.x, s.z, s.a, shield, 6, 3.4)
    else sign(s.text, s.x, s.z, s.a, place)
  }

  // painted arrows on the Kullo ramps, so it reads which way each one goes (on-ramps up to the E18, off-ramps down)
  {
    const sh = new THREE.Shape([[-1.7, -.22], [.3, -.22], [.3, -.7], [1.7, 0], [.3, .7], [.3, .22], [-1.7, .22]].map(([a, b]) => new THREE.Vector2(a, b)))
    const arrow = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2)
    const mat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: .8, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })
    for (const r of L.ramps) for (const f of [.3, .62]) {
      const k = r.s.findIndex(v => v >= f * r.s[r.s.length - 1]), a = r.line[k - 1], b = r.line[k + 1]
      const d = r.on ? 1 : -1, m = new THREE.Mesh(arrow, mat)
      m.position.set(r.line[k][0], L.roadY(r.line[k][0], r.line[k][1], r.id) + .03, r.line[k][1])
      m.rotation.y = -Math.atan2((b[1] - a[1]) * d, (b[0] - a[0]) * d)
      m.receiveShadow = true
      group.add(m)
    }
  }

  // roundabouts (L.roundabouts): a ring of asphalt over the junction, a dashed give-way line where each road comes in,
  // a solid line round the island, and the island itself, kerbed and grassed with a few shrubs
  const ringFills = {}
  for (const rb of L.roundabouts) {
    const [cx, cz] = rb.at, armId = rb.arms[0], yAt = (x, z) => L.roadY(x, z, armId)
    // the ring's surface at its middle: where the cars on it drive (ringWay below, traffic.js)
    rb.y = yAt(cx, cz) + .02
    const ring = (r0, r1, dy, mat, seg = 72) => {
      const g = new THREE.RingGeometry(r0, r1, seg, 1).rotateX(-Math.PI / 2), pos = g.attributes.position
      for (let i = 0; i < pos.count; i++) { const x = cx + pos.getX(i), z = cz + pos.getZ(i); pos.setXYZ(i, x, yAt(x, z) + dy, z) }
      g.computeVertexNormals()
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m); return m
    }
    // (the roads under it aren't drawn inside it, kit.js clipRing: so it needs only a road's offset, and the cars on it
    // show far off)
    const ringMat = clear(new THREE.MeshStandardMaterial({ map: roadTexture('road', true), roughness: .88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
    ringMat.userData.noLotClip = true
    ring(rb.ri - .2, rb.ro, .02, ringMat)
    clipRing(cx, cz, rb.ro, yAt(cx, cz))
    // the asphalt's lip down into the ground round its outer edge
    const rl = new THREE.Mesh(new THREE.CylinderGeometry(rb.ro, rb.ro, 1.2, 72, 1, true), lipMat)
    rl.position.set(cx, yAt(cx, cz) - .62, cz); rl.receiveShadow = true; group.add(rl)
    const paint = clear(new THREE.MeshStandardMaterial({ color: 0xefefe6, roughness: .8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }))
    paint.userData.noLotClip = true
    // the line round the island, and the outer edge, dashed where the roads come in (they give way there)
    ring(rb.ri + .35, rb.ri + .55, .03, paint)
    const outer = rb.ro - .45, dashes = [], fills = {}
    // the arm a point of the ring's edge (at angle a) is where a road comes in, if any
    const inArm = a => rb.arms.find(id => {
      const P = out[id]; if (!P) return false
      return P.some(([x, z]) => Math.abs(Math.hypot(x - cx, z - cz) - rb.ro) < 2.5 && Math.abs(Math.atan2(Math.sin(Math.atan2(z - cz, x - cx) - a), Math.cos(Math.atan2(z - cz, x - cx) - a))) < 3.2 / rb.ro)
    })
    for (let k = 0; k < 96; k++) {
      // (a ring's angle a lies at -a round the middle once it is laid flat: rotateX turns its y into -z)
      const a0 = k / 96 * Math.PI * 2, a1 = (k + 1) / 96 * Math.PI * 2, am = (a0 + a1) / 2, arm = inArm(-am)
      // (a road that comes and goes, Biltema's: the gaps in its dashes filled while it is away, showRoad)
      if (arm && k % 2 && !OWN.includes(arm)) continue
      const g = new THREE.RingGeometry(outer - .1, outer + .1, 2, 1, a0, a1 - a0).rotateX(-Math.PI / 2), pos = g.attributes.position
      for (let i = 0; i < pos.count; i++) { const x = cx + pos.getX(i), z = cz + pos.getZ(i); pos.setXYZ(i, x, yAt(x, z) + .03, z) }
      if (arm && k % 2) (fills[arm] ??= []).push(g); else dashes.push(g)
    }
    const dm = new THREE.Mesh(merge(dashes.map(g => g.toNonIndexed())), paint); group.add(dm)
    for (const [id, gs] of Object.entries(fills)) { const m = new THREE.Mesh(merge(gs.map(g => g.toNonIndexed())), paint); group.add(m); (ringFills[id] ??= []).push(m) }
    // the island: a kerb and a grassy top, a little raised, with shrubs
    const y0 = yAt(cx, cz)
    const kerb = new THREE.Mesh(new THREE.CylinderGeometry(rb.ri - .2, rb.ri - .1, .45, 48), new THREE.MeshStandardMaterial({ color: 0xc9c6bd, roughness: .9 }))
    kerb.position.set(cx, y0 + .2, cz); kerb.castShadow = kerb.receiveShadow = true; group.add(kerb)
    const grass = new THREE.Mesh(new THREE.CylinderGeometry(rb.ri - .45, rb.ri - .45, .5, 48), new THREE.MeshStandardMaterial({ color: 0x7fae55, roughness: 1 }))
    grass.position.set(cx, y0 + .24, cz); grass.receiveShadow = true; group.add(grass)
    const rs = rng(77), shrubs = []
    for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2 + rs() * .4, d = k ? rs.range(1.3, rb.ri - 1.2) : 0, sz = k ? rs.range(.6, 1) : 1.4; shrubs.push({ x: cx + Math.cos(a) * d, y: y0 + .45 + sz * .4, z: cz + Math.sin(a) * d, s: sz, color: rs.pick([0x3f7a3a, 0x4f8a43, 0x5c9a4a, 0xc7a23b]) }) }
    group.add(instanced(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), shrubs))
  }

  // turning circles at roads' dead ends (L.turnarounds): a round of asphalt the road runs into, a white line round its
  // edge (open where the road comes in) and the asphalt's lip down into the ground
  for (const t of L.turnarounds ?? []) {
    const [cx, cz] = t.at, y = t.y
    const disc = new THREE.Mesh(new THREE.CircleGeometry(t.r, 48).rotateX(-Math.PI / 2), clear(new THREE.MeshStandardMaterial({ map: roadTexture('road', true), roughness: .88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })))
    disc.position.set(cx, y, cz); disc.receiveShadow = true; group.add(disc)
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r, 1.2, 48, 1, true), lipMat)
    lip.position.set(cx, y - .62, cz); lip.receiveShadow = true; group.add(lip)
    // the line: short pieces round the edge, none across the mouth (back along the road, -dir)
    const back = Math.atan2(-t.dir[1], -t.dir[0]), open = Math.asin(Math.min(1, 2.9 / (t.r - .3))), pos = [], R0 = t.r - .38, R1 = t.r - .22
    for (let k = 0; k < 64; k++) {
      const a0 = k / 64 * Math.PI * 2, a1 = (k + 1) / 64 * Math.PI * 2, am = (a0 + a1) / 2
      if (Math.abs(Math.atan2(Math.sin(am - back), Math.cos(am - back))) < open) continue
      const P = (a, r) => [cx + Math.cos(a) * r, y + .015, cz + Math.sin(a) * r]
      pos.push(...P(a0, R0), ...P(a0, R1), ...P(a1, R1), ...P(a0, R0), ...P(a1, R1), ...P(a1, R0))
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.computeVertexNormals()
    group.add(new THREE.Mesh(lg, clear(new THREE.MeshStandardMaterial({ color: 0xefefe6, roughness: .8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }))))
  }

  // vehicle routes
  const routes = {}
  const track = (a, b) => {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4))
    return Array.from({ length: n + 1 }, (_, i) => [lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)])
  }
  const route = (pieces) => {
    const pts = [], lane = [], ids = []
    // ln: the lane offset (or a function of the point: the buses into a stop's bay and out); from / to: a lane to ease in
    // from at the piece's start, or out to at its end
    for (const [id, a, b, ln, from, to] of pieces) {
      // 'field': a straight haul track from a to b, off the roads (to a building site)
      // a.pts: explicit points
      let P = a?.pts ?? (id === 'field' ? track(a, b) : a ? slicePolyline(out[id], a, b) : out[id])
      // where one road's piece runs on past the start of the next (into a junction, beyond the other road's middle),
      // cut it back, and the next's start likewise, so the turn doesn't double back on itself in a little loop
      if (pts.length > 1 && P.length > 1) {
        const back = (p, q, r) => (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1]) < 0
        while (pts.length > 2 && back(pts.at(-2), pts.at(-1), P[0])) { pts.pop(); lane.pop(); ids.pop() }
        let k = 0
        while (k < P.length - 2 && back(pts.at(-1), P[k], P[k + 1])) k++
        if (k) P = P.slice(k)
      }
      const n = P.length
      P.forEach((p, i) => {
        let v = typeof ln === 'function' ? ln(p) : ln
        if (from != null) v = lerp(from, v, smooth(0, 14, i))
        if (to != null) v = lerp(to, v, smooth(0, 14, n - 1 - i))
        pts.push(p); lane.push(v); ids.push(id)
      })
    }
    // smooth lane changes at the joins, but not into or out of the E18: lanes there count from its middle, so
    // blending them with a ramp's would swing a truck across the carriageway
    const sm = lane.map((_, i) => {
      let s = 0, n = 0
      for (let k = -6; k <= 6; k++) { const v = lane[i + k]; if (v !== undefined && (ids[i + k] === ids[i] || (ids[i] !== 'e18' && ids[i + k] !== 'e18'))) { s += v; n++ } }
      return s / n
    })
    // each piece at its own road's height (the trucks climb the ramp onto the E18 viaduct at Kullo)
    const path = new Path(pts, null)
    for (let i = 0; i < pts.length; i++) path.y[i] = ids[i] === 'field' ? L.height(pts[i][0], pts[i][1]) + .1 : pts[i].y ?? L.roadY(pts[i][0], pts[i][1], ids[i])
    // ('lot': on the asphalt of a car park, pts carry their y)
    path.lane = sm
    path.laneAt = s => sm[path.index(s)]
    path.ids = ids
    return path
  }
  // Roundabouts: a road that ends in one, cut where it reaches the ring (`in`: running towards the ring; `out`: away)
  const toRing = (rb, id) => {
    const [cx, cz] = rb.at, d = p => Math.hypot(p[0] - cx, p[1] - cz), P = d(out[id][0]) < d(out[id].at(-1)) ? out[id].slice().reverse() : out[id]
    const k = P.findIndex(p => d(p) < rb.ro + 1.5)
    return k < 0 ? P : P.slice(0, Math.max(1, k))
  }
  // (the background traffic drives on L.net.graph: traffic.js)
  // Turning loops off the road (L.loops: Lovisa's rubbish trucks at Valkom): the way into one from its
  // road to its stop, and out from the stop back to the road (pieces for route: 'loopin', 'loopout'), on the ground, or
  // the road's height where they are on it. And for the paths that use them: P.blink, where a vehicle shows its indicators
  // ([s0, s1, side], -1 left, 1 right: into a loop on the left a left turn, out of it a right; the other way round for one
  // on the right), P.giveWay, where they give way (vehicles.js: turning out of a loop onto the road, and across it into
  // one on the left), and P.cost (slowIn): slower in the loops
  const loopY = (lp, P) => P.map(p => {
    const g = Math.max(L.height(p[0], p[1]), L.groundY ? L.groundY(p[0], p[1]) : -Infinity) + .2
    return Object.assign([p[0], p[1]], { y: L.roadD(p[0], p[1]) < .3 ? Math.max(L.roadY(p[0], p[1], lp.id), g - .05) : g })
  })
  const loopIn = lp => ['loopin', { pts: loopY(lp, lp.inn) }, null, 1.3], loopOut = lp => ['loopout', { pts: loopY(lp, lp.out) }, null, 1.3]
  const loopWays = (P, from, to) => {
    const o1 = from ? P.s[P.ids.lastIndexOf('loopout')] : null, i0 = to ? P.s[P.ids.indexOf('loopin')] : null
    P.blink = [...(from ? [[o1 - 14, o1 + 6, from.left ? 1 : -1]] : []), ...(to ? [[i0 - 26, i0 + 9, to.left ? -1 : 1]] : [])]
    P.giveWay = [...(from ? [[o1 - 10, ...from.Q]] : []), ...(to?.left ? [[i0 - 1, ...to.Q]] : [])]
    return slowIn(P, 3)
  }
  // slow in the loops: there they cover a unit of the way in k times as long (P.cost: the clock's length of the way,
  // and inv: how far along it is at a clock length), easing to and from that over 14 units
  const slowIn = (P, k) => {
    const at = []; for (let i = 0; i < P.n; i++) if (P.ids[i] === 'loopin' || P.ids[i] === 'loopout') at.push(P.s[i])
    if (!at.length) return P
    const c = new Float32Array(P.n)
    for (let i = 1, j = 0; i < P.n; i++) {
      while (j < at.length - 1 && at[j + 1] <= P.s[i]) j++
      const d = Math.min(...[at[j], at[j + 1]].filter(q => q != null).map(q => Math.abs(q - P.s[i])))
      c[i] = c[i - 1] + (P.s[i] - P.s[i - 1]) * (1 + (k - 1) * (1 - smooth(0, 14, d)))
    }
    P.cost = {
      len: c[P.n - 1],
      inv: x => { let lo = 0, hi = P.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= x) lo = m; else hi = m } return P.s[lo] + (P.s[hi] - P.s[lo]) * clamp((x - c[lo]) / ((c[hi] - c[lo]) || 1), 0, 1) },
    }
    return P
  }
  // a bus line's stops (at: the points on the road it stops beside, in order): P.stops, where it stands and for how long
  // (BUS_DWELL seconds), slower for BUS_SLOW units either side, and slow in a car park ('lot') and round a roundabout;
  // P.blink, its indicators (right into the bay, left out of it); and P.pull, where it pulls out of a bay (with its
  // indicator on: the cars coming up behind it stop and let it out, vehicles.js)
  const BUS_DWELL = 5, BUS_SLOW = 26, BUS_V = 20
  const busWays = (P, at) => {
    const near = q => { let bi = 0, bd = 1e9; for (let i = 0; i < P.n; i++) { const d = Math.hypot(P.x[i] - q[0], P.z[i] - q[1]); if (d < bd) { bd = d; bi = i } } return P.s[bi] }
    const ss = at.map(near), span = BAY.L + BAY.T
    P.blink = ss.flatMap(s => [[s - span - 6, s - .3, 1], [s + .01, s + span - 4, -1]])
    P.pull = ss.map(s => [s, s + span - 4])
    // the clock: slower near each stop and in a car park (k times as long a unit, easing over BUS_SLOW), and standing at it
    const slow = []; for (let i = 0; i < P.n; i++) if (P.ids[i] === 'lot') slow.push(P.s[i])
    const c = new Float32Array(P.n), k = 3.5
    for (let i = 1; i < P.n; i++) {
      const d = P.ids[i] === 'ring' ? 10 : Math.min(...ss.map(s => Math.abs(s - P.s[i])), ...slow.map(s => Math.abs(s - P.s[i])))
      c[i] = c[i - 1] + (P.s[i] - P.s[i - 1]) * (1 + (k - 1) * (1 - smooth(0, BUS_SLOW, d)))
    }
    const base = x => { let lo = 0, hi = P.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= x) lo = m; else hi = m } return P.s[lo] + (P.s[hi] - P.s[lo]) * clamp((x - c[lo]) / ((c[hi] - c[lo]) || 1), 0, 1) }
    const cAt = s => { let i = 0; while (i < P.n - 1 && P.s[i + 1] <= s) i++; return c[i] + (c[Math.min(P.n - 1, i + 1)] - c[i]) * clamp((s - P.s[i]) / ((P.s[i + 1] - P.s[i]) || 1), 0, 1) }
    const D = BUS_DWELL * BUS_V, starts = ss.map((s, j) => cAt(s) + j * D)
    P.stops = ss
    P.cost = {
      len: c[P.n - 1] + ss.length * D,
      inv: x => { for (let j = 0; j < ss.length; j++) { if (x < starts[j]) return base(x - j * D); if (x <= starts[j] + D) return ss[j] } return base(x - ss.length * D) },
      // seconds left standing at a stop, at clock x (0 when not at one), and which stop
      left: x => { for (let j = 0; j < ss.length; j++) if (x >= starts[j] && x <= starts[j] + D) return [(starts[j] + D - x) / BUS_V, j]; return null },
    }
    return P
  }
  const LP = L.loops
  // Lovisa's rubbish trucks (vehicles.sopbil): onto the board from Borgå at the west end of Stora Strandvägen (r0), down
  // Valkomvägen (r2) and round the loop at Valkom to tip beside the heaps (`unload`), and back off the board the same way
  if (LP.valkom && out.r0 && out.r2) {
    const r0r2 = meet(out.r0, out.r2), west = out.r0[0][0] < out.r0.at(-1)[0] ? out.r0[0] : out.r0.at(-1)
    routes.sopbil = Object.assign(loopWays(route([['r0', west, r0r2, 1.3], ['r2', r0r2, LP.valkom.road, 1.3], loopIn(LP.valkom)]), null, LP.valkom), { edgeIn: true })
    routes.sopbilHem = Object.assign(loopWays(route([loopOut(LP.valkom), ['r2', LP.valkom.road, r0r2, 1.3], ['r0', r0r2, west, 1.3]]), LP.valkom, null), { edgeOut: true, unload: 8 })
  }
  // the rest only drives on the main map; L.map.routes, if a map has it, adds its own (from the route builder)
  if (L.map.id !== 'main') { Object.assign(routes, L.map.routes?.(route, out) ?? {}); return { routes, pave() {}, haulRoads() {}, tips() {} } }
  // trucks: from the depot up the Sköldvik road and along the E18 past Borgå; buses: Tjusterby to Borgå on the old road
  const r1Jn = meet(out.r1, out.r0)
  // out by the on-ramp towards Borgå, home by the off-ramp for traffic from Borgå (under the viaduct to the depot)
  const R = Object.fromEntries(L.ramps.map(r => [r.id, r]))
  const RAMP_END = L.rampEnd // where a ramp's merge lane ends, out from the E18's middle
  // they leave the board where the E18 does, to the north-east, and come back on there (edgeOut / edgeIn: vehicles.js
  // shrinks them out of sight at the edge)
  const ne = out.e18[0]
  // Kullo åkeri's lot (DEPOT_LOT): one way in and one way out for each bay, a tanker to a bay (vehicles.js shuttle). In
  // from the Sköldvik road up the rear aisle and forward into the bay; out by the front aisle and the south one
  const D = DEPOT_LOT, lotY = L.height(...SITES.depot) + .2
  const lot = corners => ({ pts: corners.slice(1).flatMap((q, k) => track(depotAt(...corners[k]), depotAt(...q)).slice(k ? 1 : 0)).map(p => Object.assign(p, { y: lotY })) })
  const lotIn = depotAt(D.rear, D.slab[3] + 7), lotOut = depotAt(D.out, D.slab[3] + 7), bx = (D.x[0] + D.x[1]) / 2
  const bays = Array.from({ length: D.bays }, (_, i) => D.z0 - i * D.w)
  const fromBay = bz => ['lot', lot([[bx, bz], [D.front, bz], [D.front, D.south], [D.out, D.south], [D.out, D.slab[3] + 2]]), null, 0]
  const toBay = bz => ['lot', lot([[D.rear, D.slab[3] + 2], [D.rear, bz], [bx, bz]]), null, 0]
  // round a roundabout's ring (rb) from road a's end to road b's, anticlockwise seen from above (the angle falls), as the
  // cars go: a piece for route. From a road's end back to the same one: all the way round, to turn back
  const ringWay = rb => {
    const [cx, cz] = rb.at, rl = (rb.ro + rb.ri) / 2, ang = p => Math.atan2(p[1] - cz, p[0] - cx), ry = rb.y ?? L.height(cx, cz)
    return (a, b) => {
      const aIn = ang(a), aOut = ang(b)
      let span = (aIn - aOut) % (Math.PI * 2); if (span < 0) span += Math.PI * 2; if (span < .5) span += Math.PI * 2
      const n = Math.ceil(span * 3), arc = Array.from({ length: n + 1 }, (_, i) => { const t = aIn - .3 - (span - .6) * i / n; return [cx + Math.cos(t) * rl, cz + Math.sin(t) * rl] })
      return ['ring', { pts: sampleCurve([a, ...arc, b], 1).map(p => Object.assign(p, { y: ry })) }, null, 0]
    }
  }
  // Kungsporten's two roundabouts: the small one at the end of Kungsvägen (r1) and the big one, the link (r24) between
  // them. kp.to and kp.from: pieces from Kungsvägen's end round the small ring, along the link and round the big ring
  // onto road id (or all the way round it, to turn back: id 'r24'), and back
  const kp = (() => {
    const sm = L.roundabouts.find(q => q.arms.includes('r1') && q.arms.includes('r24')), bg = sm && L.roundabouts.find(q => q !== sm && q.arms.includes('r24'))
    if (!sm || !bg || !out.r24) return null
    const r1Ring = toRing(sm, 'r1').at(-1), s24 = toRing(sm, 'r24').at(-1), b24 = toRing(bg, 'r24').at(-1), ringS = ringWay(sm), ringB = ringWay(bg)
    const at = id => toRing(bg, id).at(-1)
    return {
      r1Ring, toK: toRing(sm, 'r1'),
      to: id => [ringS(r1Ring, s24), ['r24', s24, b24, 1.3], ringB(b24, at(id))],
      from: id => [ringB(at(id), b24), ['r24', b24, s24, 1.3], ringS(s24, r1Ring)],
      at, far: id => toRing(bg, id)[0], ringB,
    }
  })()
  // every other tanker (the first one bought among them) delivers to the Snigel petrol station: by the old Helsinki
  // road (r0) and Kungsvägen (r1) round both Kungsporten roundabouts (kp) and in by r23 to the apron beside the
  // forecourt (SNIGEL_TANK), where it unloads and turns round (vehicles.js shuttle: unload; one at a time, zone to
  // zoneEnd), and home the same way. The rest take the E18 off the board to the north-east and come back on it
  const snigel = (() => {
    const r0r2 = meet(out.r0, out.r2)
    if (!kp || !out.r23) return null
    const r1Ring = kp.r1Ring, r23Ring = kp.at('r23'), r23End = kp.far('r23')
    // on the forecourt and the apron (a smooth line through local points): on the forecourt's top, or the apron's
    const [sx, sz] = SITES.snigel, y0 = L.height(sx, sz) + ROAD_UP
    const yard = lps => ['lot', { pts: sampleCurve(lps.map(([x, z]) => snigelAt(x, z)), 1).map(p => {
      const [lx, lz] = [p[0] - sx, p[1] - sz], c = Math.cos(SITES.snigelFace), s = Math.sin(SITES.snigelFace), u = lx * c - lz * s, w = lx * s + lz * c
      return Object.assign(p, { y: u > -50 && u < 14 && w > -13 && w < 20 ? y0 : L.height(p[0], p[1]) + ROAD_UP })
    }) }, null, 0]
    const T = SNIGEL_TANK, toL = ([x, z]) => { const c = Math.cos(SITES.snigelFace), s = Math.sin(SITES.snigelFace); return [(x - sx) * c - (z - sz) * s, (x - sx) * s + (z - sz) * c] }
    // r23 comes in beside the canopy, level with the pumps: the tankers leave it a little short of its end, in their lane,
    // and go round the front of the canopy to the apron, clear of the pump islands and the posts (and back the same way)
    const endL = toL(r23End), k = Math.min(.45, 7 / Math.hypot(r23Ring[0] - r23End[0], r23Ring[1] - r23End[1]))
    const r23Off = [lerp(r23End[0], r23Ring[0], k), lerp(r23End[1], r23Ring[1], k)], offL = toL(r23Off)
    const dL = [endL[0] - offL[0], endL[1] - offL[1]], dn = Math.hypot(...dL) || 1, nL = [-dL[1] / dn * 1.3, dL[0] / dn * 1.3]
    const inL = [offL[0] + nL[0], offL[1] + nL[1]], outL = [offL[0] - nL[0], offL[1] - nL[1]]
    // (in along the front's far lane and down beside the forecourt to the lids; out forward round the loop on the lot to
    // the west, SNIGEL_TANK.round, and back along the front's near lane)
    const { c: [cx, cz], r: rr } = T.round, arc = Array.from({ length: 17 }, (_, i) => [cx + Math.cos(-Math.PI * i / 16) * rr, cz + Math.sin(-Math.PI * i / 16) * rr])
    const inn = yard([inL, [inL[0] + dL[0] / dn * 2.5, inL[1] + dL[1] / dn * 2.5 + .8], [11.6, 8], [9.4, 13.4], [4, T.inZ], [-8, T.inZ], [-13.6, 15.4], [-16.4, 11], [T.park[0], 5], T.park])
    const outt = yard([T.park, ...arc.slice(1), [cx - rr, 7.5], [cx - rr + 2, 12], [cx - rr + 6.5, T.outZ], [4, T.outZ], [9.8, 12.6], [12.6, 6.6], [outL[0] + dL[0] / dn * 2.5, outL[1] + dL[1] / dn * 2.5 + .6], outL])
    const there = bz => {
      const P = route([fromBay(bz), ['r2', lotOut, r0r2, 1.3], ['r0', r0r2, r1Jn, 1.3], ['r1', r1Jn, r1Ring, 1.3], ...kp.to('r23'), ['r23', r23Ring, r23Off, 1.3], inn])
      P.zone = P.s[P.ids.indexOf('r23')] - 6
      return P
    }
    const back = bz => {
      const B = route([outt, ['r23', r23Off, r23Ring, 1.3], ...kp.from('r23'), ['r1', r1Ring, r1Jn, 1.3], ['r0', r1Jn, r0r2, 1.3], ['r2', r0r2, lotIn, 1.3], toBay(bz)])
      B.zoneEnd = B.s[B.ids.lastIndexOf('r23')] + 4; B.unload = 10
      return B
    }
    return { there, back }
  })()
  if (R.ramp1 && R.ramp3) {
    const far = bz => Object.assign(route([fromBay(bz), ['r2', lotOut, R.ramp1.A, 1.3], ['ramp1', null, null, 0], ['e18', R.ramp1.B, ne, 4, RAMP_END]]), { e18: true, edgeOut: true })
    const farHem = bz => Object.assign(route([['e18', ne, R.ramp3.B, 4, null, RAMP_END], ['ramp3', R.ramp3.B, R.ramp3.A, 0], ['r2', R.ramp3.A, lotIn, 1.3], toBay(bz)]), { e18: true, edgeIn: true })
    routes.lastbil = bays.map((bz, i) => snigel && i % 2 === 0 ? snigel.there(bz) : far(bz))
    routes.lastbilHem = bays.map((bz, i) => snigel && i % 2 === 0 ? snigel.back(bz) : farHem(bz))
  } else routes.lastbil = bays.map(bz => Object.assign(route([fromBay(bz), ['r2', lotOut, meet(out.r2, out.e18), 1.3], ['e18', meet(out.r2, out.e18), ne, 4]]), { e18: true, edgeOut: true }))
  // buses (L.stops, BUS_ST): lines from Borgå busstation, each out to a road that leaves the board and back (a bus to a
  // line, in the order bought; vehicles.js shuttle). They leave the station right onto Lovisavägen (r4) into town, on to
  // the old Helsinki road (r0), and come back the same way, left into the station to its platform, where they stand
  // before the next trip. The lines (as Borgå's real ones run, roughly):
  //   Hagalund: by the old road to Tjusterby, Tjusterbyvägen (r1) past the stop at Tyysteri, Hindhårsvägen (r10) west
  //   Helsingfors: the express, along Västra Mannerheimleden (r9) round Kungsporten's big roundabout and on to the E18
  //     by ramp8, off the board to the west; home off it by ramp6
  //   Mäntsälä: r9 round the big roundabout and up Mäntsälävägen (r6) to the north
  //   Pellinge: Pellingevägen (r3) to the east
  //   Kotka: r9 and on to the E18 by ramp5, off to the north-east; home off it by ramp7 and round the big roundabout
  //   Emsalö: Tolkisvägen (r7) south, over the bridge
  //   Box: the old Helsinki road (r0) all the way west
  //   Seitlax: r3, the 1541 (r16) and the Seitlax road (r18) to the east
  const ST = L.stops
  if (ST.busA && kp && out.r4) {
    const r0r4 = meet(out.r0, out.r4), r0r9 = meet(out.r0, out.r9), r0r3 = meet(out.r0, out.r3), r0r7 = meet(out.r0, out.r7)
    const r1r10 = meet(out.r1, out.r10), r3r16 = meet(out.r3, out.r16), r16r18 = meet(out.r16, out.r18)
    const sw = out.e18.at(-1), big = kp.at, ringB = kp.ringB
    // (a road's end at the edge of the board)
    const edgeOf = id => { const P = out[id], d = p => Math.min(p[0] - BOARD.x0, BOARD.x1 - p[0], p[1] - BOARD.z0, BOARD.z1 - p[1]); return d(P[0]) < d(P.at(-1)) ? P[0] : P.at(-1) }
    // the stop on the way from `from` to `to`: the road up to its bay, into the bay and out, and on (pieces, and the
    // point the bus stops beside)
    const span = BAY.L + BAY.T + 6, sa = ST.busA
    const busStop = (from, to) => {
      const dir = Math.sign((to[0] - from[0]) * sa.t[0] + (to[1] - from[1]) * sa.t[1]) || 1
      const a = sa.at(-dir * span), b = sa.at(dir * span), [qx, qz] = sa.Q
      const lane = p => { const u = dir * ((p[0] - qx) * sa.t[0] + (p[1] - qz) * sa.t[1]); return 1.3 + (BAY.LANE - 1.3) * (1 - smooth(BAY.L - 2, BAY.L + BAY.T - 1, Math.abs(u - BAY.AT))) }
      return { pieces: [[sa.id, from, a, 1.3], [sa.id, a, b, lane], [sa.id, b, to, 1.3]], at: sa.at(dir * BAY.AT) }
    }
    // in the station: a smooth line through its own points, on the ground (or the road where it is on it)
    const lot = lps => ['lot', { pts: loopY({ id: 'r4' }, sampleCurve(lps.map(p => busStAt(...p)), 1)) }, null, 0]
    const inRoad = busStAt(...BUS_ST.inn[0]), outRoad = busStAt(...BUS_ST.outt.at(-1))
    const toTown = [lot(BUS_ST.outt), ['r4', outRoad, r0r4, 1.3]], fromTown = [['r4', r0r4, inRoad, 1.3], lot(BUS_ST.inn)]
    const A1 = busStop(r1Jn, r1r10), A2 = busStop(r1r10, r1Jn)
    const e18 = { e18: true }
    // each line: [the way out from r0r4 (pieces), the way back to r0r4, the stops on each, flags]
    const LINES = [
      [[['r0', r0r4, r1Jn, 1.3], ...A1.pieces, ['r10', r1r10, edgeOf('r10'), 1.3]], [['r10', edgeOf('r10'), r1r10, 1.3], ...A2.pieces, ['r0', r1Jn, r0r4, 1.3]], [A1.at], [A2.at]],
      [[['r0', r0r4, r0r9, 1.3], ['r9', r0r9, big('r9'), 1.3], ringB(big('r9'), big('ramp8')), ['ramp8', R.ramp8.A, R.ramp8.B, 0], ['e18', R.ramp8.B, sw, 4, RAMP_END]],
        [['e18', sw, R.ramp6.B, 4, null, RAMP_END], ['ramp6', R.ramp6.B, R.ramp6.A, 0], ['r9', R.ramp6.A, r0r9, 1.3], ['r0', r0r9, r0r4, 1.3]], [], [], e18],
      [[['r0', r0r4, r0r9, 1.3], ['r9', r0r9, big('r9'), 1.3], ringB(big('r9'), big('r6')), ['r6', big('r6'), edgeOf('r6'), 1.3]],
        [['r6', edgeOf('r6'), big('r6'), 1.3], ringB(big('r6'), big('r9')), ['r9', big('r9'), r0r9, 1.3], ['r0', r0r9, r0r4, 1.3]]],
      [[['r0', r0r4, r0r3, 1.3], ['r3', r0r3, edgeOf('r3'), 1.3]], [['r3', edgeOf('r3'), r0r3, 1.3], ['r0', r0r3, r0r4, 1.3]]],
      [[['r0', r0r4, r0r9, 1.3], ['r9', r0r9, R.ramp5.A, 1.3], ['ramp5', R.ramp5.A, R.ramp5.B, 0], ['e18', R.ramp5.B, ne, 4, RAMP_END]],
        [['e18', ne, R.ramp7.B, 4, null, RAMP_END], ['ramp7', R.ramp7.B, R.ramp7.A, 0], ringB(big('ramp7'), big('r9')), ['r9', big('r9'), r0r9, 1.3], ['r0', r0r9, r0r4, 1.3]], [], [], e18],
      [[['r0', r0r4, r0r7, 1.3], ['r7', r0r7, edgeOf('r7'), 1.3]], [['r7', edgeOf('r7'), r0r7, 1.3], ['r0', r0r7, r0r4, 1.3]]],
      [[['r0', r0r4, edgeOf('r0'), 1.3]], [['r0', edgeOf('r0'), r0r4, 1.3]]],
      [[['r0', r0r4, r0r3, 1.3], ['r3', r0r3, r3r16, 1.3], ['r16', r3r16, r16r18, 1.3], ['r18', r16r18, edgeOf('r18'), 1.3]],
        [['r18', edgeOf('r18'), r16r18, 1.3], ['r16', r16r18, r3r16, 1.3], ['r3', r3r16, r0r3, 1.3], ['r0', r0r3, r0r4, 1.3]]],
    ]
    // indicators: right off each roundabout, left into the station, right out of it onto Lovisavägen; giving way
    // across the road on the way in and to the traffic on the way out; one at a time at the platform (zone, zoneEnd: the
    // next bus waits in the station's entrance, a bus length short of the platform, until the one there has pulled away
    // past the platform's end)
    const ringBlink = P => P.ids.forEach((id, i) => { if (id === 'ring' && P.ids[i + 1] !== 'ring') P.blink.push([P.s[i] - 6, P.s[i] + 2, 1]) })
    routes.buss = []; routes.bussHem = []
    for (const [there, back, stA = [], stB = [], flags = {}] of LINES) {
      const P = Object.assign(busWays(route([...toTown, ...there]), stA), flags, { edgeOut: true })
      const B = Object.assign(busWays(route([...back, ...fromTown]), stB), flags, { edgeIn: true })
      const lotOut = P.s[P.ids.lastIndexOf('lot')], lotIn = B.s[B.ids.indexOf('lot')]
      ringBlink(P); ringBlink(B)
      P.blink.push([lotOut - 16, lotOut + 3, 1])
      B.blink.push([lotIn - 30, lotIn + 8, -1])
      P.giveWay = [[lotOut - 5, ...outRoad]]
      B.giveWay = [[lotIn - 1, ...inRoad]]
      B.zone = B.len - 14
      P.zoneEnd = 12
      routes.buss.push(P); routes.bussHem.push(B)
    }
  } else routes.buss = route([['r1', SITES.busA, r1Jn, 1.3], ['r0', r1Jn, SITES.busB, 1.3]])
  // Ville's taxi to Gupittaa (vehicles.ville): from Tjusterby by the old road (r0) to the Sköldvik road, on the E18 at Kullo
  // by ramp4 and off the board to the west; home off it by ramp2, the same way back
  if (R.ramp4 && R.ramp2) {
    const west = out.e18[0][0] < out.e18.at(-1)[0] ? out.e18[0] : out.e18.at(-1), r0r2 = meet(out.r0, out.r2)
    routes.ville = {
      out: route([['r1', SITES.busA, r1Jn, 1.3], ['r0', r1Jn, r0r2, 1.3], ['r2', r0r2, R.ramp4.A, 1.3], ['ramp4', null, null, 0], ['e18', R.ramp4.B, west, 4, RAMP_END]]),
      back: route([['e18', west, R.ramp2.B, 4, null, RAMP_END], ['ramp2', R.ramp2.B, R.ramp2.A, 0], ['r2', R.ramp2.A, r0r2, 1.3], ['r0', r0r2, r1Jn, 1.3], ['r1', r1Jn, SITES.busA, 1.3]]),
    }
  }
  // dump trucks: out from Box Schakt along the old Helsingfors road (r0), each trip to one of these, and back
  const r0r2 = meet(out.r0, out.r2)
  // the point d units before p along road id, coming from `from` (they tip their load short of the bus stops)
  const before = (id, from, p, d) => {
    const P = out[id], near = q => P.reduce((bi, r, i) => Math.hypot(r[0] - q[0], r[1] - q[1]) < Math.hypot(P[bi][0] - q[0], P[bi][1] - q[1]) ? i : bi, 0)
    let i = near(p); const step = Math.sign(near(from) - i) || -1
    for (let k = 0; i + step >= 0 && i + step < P.length && k < d; i += step) k += Math.hypot(P[i + step][0] - P[i][0], P[i + step][1] - P[i][1])
    return P[i]
  }
  // every trip starts at the loading spot in Box Schakt's yard (SCHAKT_YARD): out through the gate onto r0. In the yard
  // they drive on the gravel ('field' pieces with points of their own, a unit apart), in the middle at the loading spot
  // and easing out to their lane by the dock's turn-off, where the ones coming home queue
  const Y = SCHAKT_YARD
  const yardPts = corners => {
    const pts = []
    for (let k = 1; k < corners.length; k++) {
      const [a, b] = [corners[k - 1], corners[k]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
      for (let i = k > 1 ? 1 : 0; i <= n; i++) pts.push(schaktAt(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)))
    }
    return pts
  }
  const gate = (() => { const g = schaktAt(Y.gate, 34); return out.r0.reduce((b, p) => Math.hypot(p[0] - g[0], p[1] - g[1]) < Math.hypot(b[0] - g[0], b[1] - g[1]) ? p : b) })()
  // (in the middle at the loading spot, out to its lane by the dock's turn-off, so one waiting there leaves room to pass)
  const yardZ = p => { const [ox, oz] = SITES.schakt, c = Math.cos(SCHAKT_A), s = Math.sin(SCHAKT_A); return (p[0] - ox) * s + (p[1] - oz) * c }
  const yardOut = ['field', { pts: yardPts([Y.home, [Y.gate, 28]]) }, null, p => 1.6 * smooth(Y.home[1], Y.home[1] + 6, yardZ(p))]
  const fromYard = to => [yardOut, ['r0', gate, to, 1.3]]
  // (each off the road along a dirt spur to its tip, TIPS in land.js), each truck to one tip only (vehicles.js roam),
  // and each tip by a way of its own, so they don't all crowd the old road:
  //   Sköldvik: the old Helsinki road (r0) to Kullo and down the Sköldvik road (r2)
  //   Tjusterby: r0 on to Tjusterby and up Kungsvägen (r1) past the bus stop
  //   Borgå: on to the E18 at Kullo (ramp1), off it at Kungsporten (ramp6), Västra Mannerheimleden (r9) and r0 into Borgå;
  //     home round Kungsporten's big roundabout, on to the E18 (ramp8) and off it at Kullo (ramp3)
  //   Hindhår: the E18 likewise to Kungsporten, round both roundabouts on to Kungsvägen (r1) and Hindhårsvägen (r10); home
  //     the same way back to the E18 and Kullo
  // The ramps are one way, so those two have a way home of their own (P.hem): the trip home built as it is driven, then
  // turned to run from home to the tip like the way out (vehicles.js drives it backwards)
  const tipWay = k => ['field', TIPS[k][0], tipEnd(TIPS[k]), 0], tipBack = k => ['field', tipEnd(TIPS[k]), TIPS[k][0], 0]
  const yardIn = ['field', { pts: yardPts([[Y.gate, 28], Y.home]) }, null, yardOut[3]]
  const reversed = Q => {
    const pts = []; for (let i = Q.n - 1; i >= 0; i--) pts.push([Q.x[i], Q.z[i]])
    const P = new Path(pts, null), lane = Array.from(Q.lane).reverse()
    for (let i = 0; i < Q.n; i++) P.y[i] = Q.y[Q.n - 1 - i]
    P.lane = lane; P.laneAt = s => lane[P.index(s)]; P.ids = [...Q.ids].reverse()
    return P
  }
  const r1r10 = meet(out.r1, out.r10)
  routes.dumpers = {
    skoldvik: route([...fromYard(r0r2), ['r2', r0r2, TIPS.skoldvik[0], 1.3], tipWay('skoldvik')]),
    tjusterby: route([...fromYard(r1Jn), ['r1', r1Jn, TIPS.tjusterby[0], 1.3], tipWay('tjusterby')]),
  }
  if (R.ramp1 && R.ramp3 && R.ramp6 && R.ramp8 && kp) {
    const r0r9 = meet(out.r0, out.r9), big = kp.at
    const onE18 = [...fromYard(r0r2), ['r2', r0r2, R.ramp1.A, 1.3], ['ramp1', R.ramp1.A, R.ramp1.B, 0], ['e18', R.ramp1.B, R.ramp6.B, 4, RAMP_END, RAMP_END], ['ramp6', R.ramp6.B, R.ramp6.A, 0]]
    const offE18 = [['ramp8', R.ramp8.A, R.ramp8.B, 0], ['e18', R.ramp8.B, R.ramp3.B, 4, RAMP_END, RAMP_END], ['ramp3', R.ramp3.B, R.ramp3.A, 0], ['r2', R.ramp3.A, r0r2, 1.3], ['r0', r0r2, gate, 1.3], yardIn]
    const way = (there, back) => Object.assign(route(there), { e18: true, hem: Object.assign(reversed(route(back)), { e18: true }) })
    routes.dumpers.borga = way(
      [...onE18, ['r9', R.ramp6.A, r0r9, 1.3], ['r0', r0r9, TIPS.borga[0], 1.3], tipWay('borga')],
      [tipBack('borga'), ['r0', TIPS.borga[0], r0r9, 1.3], ['r9', r0r9, big('r9'), 1.3], kp.ringB(big('r9'), big('ramp8')), ...offE18])
    routes.dumpers.hindhar = way(
      [...onE18, ['r9', R.ramp6.A, big('r9'), 1.3], ...kp.from('r9'), ['r1', kp.r1Ring, r1r10, 1.3], ['r10', r1r10, TIPS.hindhar[0], 1.3], tipWay('hindhar')],
      [tipBack('hindhar'), ['r10', TIPS.hindhar[0], r1r10, 1.3], ['r1', r1r10, kp.r1Ring, 1.3], ...kp.to('ramp8'), ...offE18])
  } else {
    routes.dumpers.borga = route([...fromYard(TIPS.borga[0]), tipWay('borga')])
    routes.dumpers.hindhar = route([...fromYard(r1Jn), ['r1', r1Jn, r1r10, 1.3], ['r10', r1r10, TIPS.hindhar[0], 1.3], tipWay('hindhar')])
  }
  // the drivers' rest without coffee (dumpState 'tired'): each parks in a bay of its own in the yard
  routes.yard = Array.from({ length: Y.bays }, (_, i) => {
    const bz = Y.z0 - i * Y.w
    return Object.assign(route([['field', { pts: yardPts([Y.home, [Y.home[0], Y.cross], [Y.aisle, Y.cross], [Y.aisle, bz], [Y.bayX, bz]].filter((p, k, a) => !k || Math.hypot(p[0] - a[k - 1][0], p[1] - a[k - 1][1]) > .5)) }, null, 0]]), { rest: true, yard: true })
  })
  routes.loadAt = schaktAt(...Y.home)
  // coming home the trucks turn off to the right at the dock (Y.dock: that far along the way in from the loading spot)
  // and reverse from there under the loader (vehicles.js roam's dock); the next one waits there, the one after it at the
  // turn-off. at: where one stands in the dock, facing dir
  const d0 = schaktAt(0, 0), d1 = schaktAt(1, 0)
  routes.dock = { s: Y.dock[1] - Y.home[1], at: schaktAt(...Y.dock[0]), dir: [d1[0] - d0[0], d1[1] - d0[1]] }
  // and after a big project is bought, to its building site for a while (vehicles.dumpers.job)
  const toR1 = fromYard(r1Jn)
  // (to the airport by r10, to the data centre along r1; off the road along their haul tracks, HAULS in land.js)
  const airAt = id => { const [off] = HAULS[id]; return route([...toR1, ['r1', r1Jn, r1r10, 1.3], ['r10', r1r10, off, 1.3], ['field', off, haulEnd(HAULS[id]), 0]]) }
  const tjC = route(fromYard(SITES.dumpSite))
  routes.jobs = {
    p_ostbanan: route(fromYard([358, 241])),
    p_station: tjC, p_dubbel: tjC,
    p_air1: airAt('p_air1'), p_air2: airAt('p_air2'), p_air3: airAt('p_air3'), p_air4: airAt('p_air4'),
    p_kylning: route([...toR1, ['r1', r1Jn, HAULS.p_kylning[0], 1.3], ['field', HAULS.p_kylning[0], haulEnd(HAULS.p_kylning), 0]]),
  }
  // their haul tracks off the road ('field' pieces): a dirt road laid on the ground from where it leaves the road to the
  // site, with two ruts (shown from when its project is bought: haulRoads)
  const dirtMat = new THREE.MeshStandardMaterial({ color: 0x8b7553, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const rutMat = new THREE.MeshStandardMaterial({ color: 0x6c5a3f, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
  // (the ground's highest round (x, z): the terrain's triangles lie over the heights between its vertices, so a thing laid
  // on the ground at a point's own height dips under it nearby)
  const gndMax = (x, z, d = .8) => Math.max(...[[0, 0], [d, 0], [-d, 0], [0, d], [0, -d], [d * .7, d * .7], [-d * .7, -d * .7], [d * .7, -d * .7], [-d * .7, d * .7]].map(([u, v]) => Math.max(L.height(x + u, z + v), L.groundY ? L.groundY(x + u, z + v) : -Infinity)))
  const dirtRoad = (a, b) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2), pts = Array.from({ length: n + 1 }, (_, i) => [lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)]).filter(p => L.roadD(p[0], p[1]) > -1), g = new THREE.Group()
    if (pts.length < 2) return g
    // (across it in a few strips, each vertex over the ground's highest near it)
    const band = (v0, v1, lift, mat) => {
      const pos = [], idx = [], cols = Math.max(1, Math.ceil((v1 - v0) / 1.3)), W = cols + 1
      pts.forEach((p, i) => {
        const q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)], l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, r = [-(q[1] - o[1]) / l, (q[0] - o[0]) / l]
        for (let c = 0; c <= cols; c++) {
          const v = lerp(v0, v1, c / cols), x = p[0] + r[0] * v, z = p[1] + r[1] * v
          pos.push(x, gndMax(x, z, .6) + lift, z)
        }
        if (i) for (let c = 0; c < cols; c++) { const k = W * i + c, j = k - W; idx.push(j, j + 1, k, k, j + 1, k + 1) }
      })
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true
      return m
    }
    g.add(band(-2.6, 2.6, .07, dirtMat), band(-1.35, -.8, .09, rutMat), band(.8, 1.35, .09, rutMat))
    g.visible = false; group.add(g)
    return g
  }
  const hauls = Object.fromEntries(Object.entries(HAULS).map(([id, h]) => [id, dirtRoad(h[0], haulEnd(h))]))
  // the tip sites (TIPS): a dirt spur to a turning patch, and the pile beyond it, brown earth, or grey gravel while a
  // väglag's order is being driven (tips)
  const earthMat = new THREE.MeshStandardMaterial({ color: 0x7a6448, roughness: 1, flatShading: true })
  const gravelMat = new THREE.MeshStandardMaterial({ color: 0x9a9894, roughness: 1, flatShading: true })
  const piles = Object.values(TIPS).map(([a, b]) => {
    const g = dirtRoad(a, tipEnd([a, b])), d = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
    g.visible = true
    // the turning patch: a round of dirt where the spur ends (threePoint swings about 3 either side)
    // (in rings, laid over the ground like the spur)
    const e = tipEnd([a, b]), pc = [e[0] + u[0] * 2, e[1] + u[1] * 2], pg = new THREE.BufferGeometry()
    {
      const pos = [], idx = [], RINGS = 5, SEG = 28
      pos.push(pc[0], gndMax(pc[0], pc[1], .6) + .06, pc[1])
      for (let k = 1; k <= RINGS; k++) for (let j = 0; j < SEG; j++) {
        const t = j / SEG * Math.PI * 2, x = pc[0] + Math.cos(t) * 6 * k / RINGS, z = pc[1] + Math.sin(t) * 6 * k / RINGS
        pos.push(x, gndMax(x, z, .6) + .06, z)
      }
      for (let j = 0; j < SEG; j++) idx.push(0, 1 + (j + 1) % SEG, 1 + j)
      for (let k = 1; k < RINGS; k++) for (let j = 0; j < SEG; j++) {
        const a0 = 1 + (k - 1) * SEG + j, a1 = 1 + (k - 1) * SEG + (j + 1) % SEG, b0 = a0 + SEG, b1 = a1 + SEG
        idx.push(a0, a1, b0, a1, b1, b0)
      }
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pg.setIndex(idx); pg.computeVertexNormals()
      // (facing up whichever way round the triangles came out)
      if (pg.attributes.normal.getY(0) < 0) { const ix = pg.index.array; for (let t = 0; t < ix.length; t += 3) [ix[t + 1], ix[t + 2]] = [ix[t + 2], ix[t + 1]]; pg.computeVertexNormals() }
    }
    const patch = new THREE.Mesh(pg, dirtMat); patch.receiveShadow = true; g.add(patch)
    // the pile: a lumpy flattened mound and two smaller beside it
    const pile = new THREE.Group()
    for (const [ox, oz, r, h] of [[0, 0, 3, 1.7], [1.8, -1.6, 1.8, 1], [-1.9, 1.2, 1.6, .8]]) {
      const geo = new THREE.SphereGeometry(r, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), pos = geo.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const k = 1 + .12 * Math.sin(pos.getX(i) * 2.1 + pos.getZ(i) * 1.7)
        pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * h / r * k, pos.getZ(i) * k)
      }
      geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, earthMat); m.position.set(ox, 0, oz); m.castShadow = m.receiveShadow = true; pile.add(m)
    }
    pile.position.set(b[0], Math.min(...[[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([x, z]) => L.height(b[0] + x, b[1] + z))) - .15, b[1]); pile.rotation.y = Math.atan2(u[0], u[1])
    g.add(pile)
    return pile
  })
  // the coffee break at Biltema: along Kungsvägen (r1) to the small Kungsporten roundabout, round it (anticlockwise
  // seen from above, as the cars go: the angle falls) and out down Biltema's road (r13) into the lane in front of the
  // bays, then nose in to one, facing the store (one path per bay, vehicles.dumpers; the bays are drawn in sites.js)
  const small = L.roundabouts.find(rb => rb.arms.includes('r13'))
  const r1End = toRing(small, 'r1').at(-1), r13Start = toRing(small, 'r13').at(-1), bilIn = out.r13.at(-1)
  const ringArc = (rb, a, b) => {
    const [cx, cz] = rb.at, ang = q => Math.atan2(q[1] - cz, q[0] - cx), aIn = ang(a), rl = (rb.ro + rb.ri) / 2
    let span = (aIn - ang(b)) % (Math.PI * 2)
    if (span < 0) span += Math.PI * 2
    const n = Math.max(2, Math.ceil(span * rl / 1.2))
    return Array.from({ length: n + 1 }, (_, i) => { const t = aIn - span * i / n; return [cx + Math.cos(t) * rl, cz + Math.sin(t) * rl] })
  }
  const bilAt = (lx, lz) => { const [ox, oz] = SITES.biltema, a = SITES.biltemaA, c = Math.cos(a), s = Math.sin(a); return [ox + lx * c + lz * s, oz - lx * s + lz * c] }
  // (on the car park: at its top, the pad's height plus ROAD_UP, sites.js biltema)
  const bilY = L.height(...SITES.biltema) + ROAD_UP
  routes.coffee = Array.from({ length: 10 }, (_, i) => {
    const bx = -12.6 + i * 3.2, onLot = [...track(bilIn, bilAt(bx, 15)), ...track(bilAt(bx, 15), bilAt(bx, 7)).slice(1)].map(p => Object.assign(p, { y: bilY }))
    return Object.assign(route([...toR1, ['r1', r1Jn, r1End, 1.3], ['r1', { pts: ringArc(small, r1End, r13Start) }, null, 0], ['r13', r13Start, bilIn, 1.3], ['lot', { pts: onLot }, null, 0]]), { coffee: true, rest: true })
  })
  // the gravel run to Hax: from the start of Mäntsälävägen (r6) up to the Hax road and along it into Hax
  const r6r12 = meet(out.r6, out.r12)
  const r6Start = L.roundabouts.find(rb => rb.arms.includes('r6')) ? toRing(L.roundabouts.find(rb => rb.arms.includes('r6')), 'r6').at(-1) : out.r6[0]
  routes.hax = route([['r6', r6Start, r6r12, 1.3], ['r12', r6r12, [364, 30], 1.3]])
  // Kreppelby's night cruise: a closed loop on Jackarbyvägen past the towers, out on the right-hand lane, round a wide
  // U-turn at each end and back on the other. Two laps one after the other, so a car anywhere on the first lap
  // (cruiseLap long) can be posed with room on both sides (see vehicles.cruise)
  {
    const base = slicePolyline(out.r11, [864, 135], [1066, -6]), lane = 1.3, ring = []
    const side = (P, sgn) => P.map((p, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return [p[0] - (b[1] - a[1]) / l * lane * sgn, p[1] + (b[0] - a[0]) / l * lane * sgn] // sgn 1: right of travel, as Path.side
    })
    const turn = (P) => {
      const c = P.at(-1), a = P.at(-2), l = Math.hypot(c[0] - a[0], c[1] - a[1]), d = [(c[0] - a[0]) / l, (c[1] - a[1]) / l], n = [-d[1], d[0]]
      return Array.from({ length: 11 }, (_, k) => { const f = Math.PI * (k + .5) / 11; return [c[0] + n[0] * lane * Math.cos(f) + d[0] * 6 * Math.sin(f), c[1] + n[1] * lane * Math.cos(f) + d[1] * 6 * Math.sin(f)] })
    }
    const back = [...base].reverse()
    ring.push(...side(base, 1), ...turn(base), ...side(back, 1), ...turn(back))
    const P = new Path([...ring, ...ring, ring[0]], (x, z) => L.roadY(x, z, 'r11'))
    P.lap = P.s[ring.length]
    routes.cruise = P
  }
  // the roads closed to traffic (traffic.js drives round them; vehicles.js fades out the cars on them), and a counter
  // that moves on each change
  const closed = new Set()
  closed.gen = 0
  const close = (id, on) => { if (on === closed.has(id)) return; on ? closed.add(id) : closed.delete(id); closed.gen++ }
  return {
    group, routes, closed,
    pave(on) {
      for (const m of haxMeshes) m.visible = !on
      for (const m of haxPaved) m.visible = !!on
      for (const m of haxSwap) m.material = on ? m.userData.paved : gravel
      for (const m of haxLines) m.visible = !!on
    },
    // cut a road off: the far part (gone) and its traffic go, cones close the stub: Borgnäsvägen (r19 + r20) for the
    // airport's earthworks, the road into Hammars (r21 + r22) when Hammars floods. The stub stays open as far as the
    // cones (vehicles turn round at a road's dead end). sink: the far part's meshes stay for something else to take
    // away (Hammars' flood sinks them under the waves)
    cutRoad(stub, gone, on, sink = false) {
      if (sink) close(gone, !!on); else this.showRoad(gone, !on)
      close(stub, !!on)
      if (cones[stub]) cones[stub].visible = !!on
    },
    // the haul tracks to the building sites of the projects bought (done: their ids)
    tips(grey) { for (const p of piles) p.traverse(m => { if (m.isMesh) m.material = grey ? gravelMat : earthMat }) },
    haulRoads(done) { for (const [id, g] of Object.entries(hauls)) g.visible = done.includes(id) },
    meshesOf(id) { return roadMeshes[id] ?? [] },
    showRoad(id, on) {
      for (const m of roadMeshes[id] ?? []) m.visible = !!on
      for (const m of ringFills[id] ?? []) m.visible = !on
      close(id, !on)
    },
  }
}

// ---------- Östbanan ----------
export function buildRail(L, scene) {
  const line = clipToBoard(sampleCurve(L.map.RAIL, 1.5), 0)
  const S = samplesOf(line, L.railY)
  const group = new THREE.Group()
  group.visible = false
  const parts = []
  const ballast = new THREE.Mesh(extrude(S, [[-5.6, -.6], [-4.3, 0], [4.3, 0], [5.6, -.6]], 8), clear(new THREE.MeshStandardMaterial({ map: ballastTexture(), roughness: 1 })))
  ballast.receiveShadow = true
  parts.push(ballast)
  const steel = clear(new THREE.MeshStandardMaterial({ color: 0x8a8f93, metalness: .8, roughness: .3 }))
  for (const t of [-2.4, 2.4]) for (const o of [-.8, .8]) {
    const m = new THREE.Mesh(extrude(S, [[t + o - .13, .2], [t + o - .13, .5], [t + o + .13, .5], [t + o + .13, .2]]), steel)
    parts.push(m)
  }
  // a grassy shoulder down to the ground where the track runs a little above it (up to where it climbs onto a viaduct)
  const ground = (p, o) => L.height(p.x + p.rx * o, p.z + p.rz * o)
  const shoulder = new THREE.Mesh(extrude(S, [[-5.6, -.6], [-8.5, 0], [8.5, 0], [5.6, -.6]], 8,
    (p, o) => Math.abs(o) < 6 ? 0 : p.y - L.height(p.x, p.z) > 1.7 ? -.6 : Math.min(-.6, ground(p, o) - .25 - p.y)), clear(new THREE.MeshStandardMaterial({ color: 0x93ad62, roughness: 1 })))
  shoulder.receiveShadow = true
  // none beside a viaduct's deck, nor down in a cutting or the tunnel: there it is folded away to nothing
  {
    const P = shoulder.geometry.attributes.position, np = 4
    const off = S.map(p => p.y - L.height(p.x, p.z) > 1.4 || (L.tunnelAt && (() => { const t = L.tunnelAt(p.x, p.z); return !!t && t.d < 3 && L.tunnelDrop(t.s) > .3 })()))
    S.forEach((p, i) => {
      if (!off.slice(Math.max(0, i - 3), i + 4).some(Boolean)) return
      for (const [a, b] of [[1, 0], [2, 3]]) P.setXYZ(i * np + a, P.getX(i * np + b), P.getY(i * np + b), P.getZ(i * np + b))
    })
    P.needsUpdate = true
    shoulder.geometry.computeVertexNormals()
  }
  parts.push(shoulder)
  parts.forEach(p => group.add(p))
  bridges(L, S, 5.2, group)
  // sleepers
  const sl = []
  for (let k = 0; k < S.length; k++) for (const t of [-2.4, 2.4]) {
    const p = S[k]
    sl.push({ x: p.x + p.rx * t, y: p.y + .02, z: p.z + p.rz * t, ry: -Math.atan2(p.rz, p.rx), sx: 2.6, sy: .22, sz: .55 })
  }
  const sleepers = instanced(box(1, 1, 1), clear(new THREE.MeshStandardMaterial({ color: 0x5b4a3c, roughness: 1 })), sl, { shadow: false })
  group.add(sleepers)
  // catenary masts with cantilevers over both tracks
  const mastGeo = merge([
    part(box(.4, 9, .4), 0x8d9396, { z: 6.4 }), part(box(.3, .3, 10.6), 0x8d9396, { y: 8.4, z: 1.2 }),
    part(box(.18, 1, .18), 0x5a5f62, { y: 7.6, z: -2.4 }), part(box(.18, 1, .18), 0x5a5f62, { y: 7.6, z: 2.4 }),
  ])
  const masts = [], mastIdx = []
  for (let k = 6; k < S.length; k += 17) {
    const p = S[k]
    // no mast on a road, under a bridge or in the way of one: the wires run on under the bridge on their own
    if ([-6.4, -3.2, 0, 3.2, 6.4].some(o => L.roadD(p.x + p.rx * o, p.z + p.rz * o) < 6)) continue
    // nor up on a viaduct, where its foot would hang beside the deck, nor down a cutting or in the tunnel
    if (p.y - L.height(p.x, p.z) > 1.4 || p.y < L.height(p.x, p.z) - 1.5) continue
    masts.push({ x: p.x, y: p.y - .6, z: p.z, ry: -Math.atan2(-p.rx, p.rz) })
    mastIdx.push(k)
  }
  const mastMesh = instanced(mastGeo, MAT.vc, masts)
  group.add(mastMesh)
  const wires = []
  for (const t of [-2.4, 2.4]) {
    // (down the cuttings to the tunnel's mouths, where they go into the headwall, and none in the tunnel)
    const vis = S.map(p => { const t = L.tunnelAt?.(p.x, p.z); return !(t && t.d < 2 && L.inTunnel(t.s)) }), pts = [], segK = []
    for (let k = 1; k < S.length; k++) if (vis[k - 1] || vis[k]) {
      for (const p of [S[k - 1], S[k]]) pts.push(new THREE.Vector3(p.x + p.rx * t, p.y + 7.15, p.z + p.rz * t))
      segK.push(k)
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts)
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x2a2d2f }))
    l.userData.count = n => { let c = 0; while (c < segK.length && segK[c] <= n) c++; return c * 2 }
    group.add(l); wires.push(l)
  }
  // tunnel portals at both board edges
  const portalGeo = merge([
    part(box(18, 11, 2.4), 0x8d8a82, { y: -1 }),
    part(box(4.6, 6.4, 2.6), 0x1b1a19, { x: -2.4, y: -.6 }), part(box(4.6, 6.4, 2.6), 0x1b1a19, { x: 2.4, y: -.6 }),
    part(box(19, 1, 3), 0x77736b, { y: 10 }),
  ])
  const portals = []
  for (const end of [0, 1]) {
    const k = end ? S.length - 1 - 11 : 11, p = S[k], e = S[end ? S.length - 1 : 0]
    const g = new THREE.Group()
    const face = mesh(portalGeo); face.rotation.y = Math.PI / 2
    const hillLen = Math.hypot(e.x - p.x, e.z - p.z) + 1
    const hill = mesh(merge([part(box(hillLen, 12, 20), 0x6f9a48, { x: (end ? 1 : -1) * hillLen / 2, y: -2 }), part(box(hillLen, 1, 21), 0x7aa552, { x: (end ? 1 : -1) * hillLen / 2, y: 9.6 })]))
    g.add(face, hill)
    g.position.set(p.x, p.y - .4, p.z)
    g.rotation.y = -Math.atan2(-p.rx, p.rz)
    portals.push(g)
    scene.add(g)
  }
  portals.forEach(p => { p.visible = false })
  // the tunnel between Tjusterby C and Gammelbacka (L.tunnel): at each mouth a concrete headwall with two black holes,
  // at the end of a cutting between two concrete retaining walls. The terrain isn't dug: once Östbanan is built its
  // shader leaves a hole over each cutting (attachTerrain), and the walls and a floor close it
  const tun = L.tunnel ? S.map(p => { const t = L.tunnelAt(p.x, p.z); return t && t.d < 2 ? t : null }) : []
  const cutting = k => !!tun[k] && !L.inTunnel(tun[k].s) && L.tunnelDrop(tun[k].s) > .02
  const CW = 6 // the walls' inner faces, out from the middle
  const runsK = runsOf(0, S.length, cutting).map(([a, b]) => [Math.max(0, a - 1), Math.min(S.length, b + 1)])
  const groundAt = (p, o) => L.height(p.x + p.rx * o, p.z + p.rz * o)
  for (const [a, b] of runsK) {
    const R = S.slice(a, b)
    // each wall: inner face from below the floor up to a little over the ground, a coping, and an outer face back down
    for (const side of [-1, 1]) {
      const pos = [], idx = []
      R.forEach((p, i) => {
        const top = Math.max(...[CW, CW + .6, CW + 1.2].map(o => groundAt(p, side * o))) + .25, bot = p.y - .9
        for (const [o, y] of [[CW, bot], [CW, top], [CW + .7, top], [CW + .7, Math.min(bot, top - 2)]]) pos.push(p.x + p.rx * side * o, y, p.z + p.rz * side * o)
        if (i) for (let k = 0; k < 3; k++) { const q = (i - 1) * 4 + k, r = i * 4 + k; idx.push(q, r, q + 1, q + 1, r, r + 1) }
      })
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xaaa69d, roughness: .85, side: THREE.DoubleSide }))
      m.castShadow = m.receiveShadow = true
      group.add(m)
    }
    // the floor between the walls, under the ballast
    const floor = new THREE.Mesh(extrude(R, [[-CW - .05, -.62], [CW + .05, -.62]]), new THREE.MeshStandardMaterial({ color: 0x8f877a, roughness: 1, side: THREE.DoubleSide }))
    floor.receiveShadow = true
    group.add(floor)
  }
  if (L.tunnel) for (const [k, back] of [[tun.findIndex(t => t && L.inTunnel(t.s)), 1], [tun.findLastIndex(t => t && L.inTunnel(t.s)), -1]]) {
    if (k < 0) continue
    const p = S[k], y0 = p.y - 1.4, H = Math.max(groundAt(p, 0), groundAt(p, CW + .7), groundAt(p, -CW - .7)) + .6 - y0
    const W = (CW + .7) * 2
    const g = mesh(merge([
      part(box(W, H, 1.8), 0xa9a59c),
      part(box(W + .6, .5, 2.2), 0x8d8a82, { y: H }),
      part(box(4.6, 6.6, .3), 0x161514, { x: -2.4, y: .8, z: back * 1 }), part(box(4.6, 6.6, .3), 0x161514, { x: 2.4, y: .8, z: back * 1 }),
    ]))
    g.position.set(p.x, y0, p.z); g.rotation.y = Math.atan2(-p.rz, p.rx)
    group.add(g)
  }
  // the terrain: a hole over each cutting (oriented rectangles, a few per cutting so they follow its curve)
  let dig = null, dug = false
  const attachTerrain = terrain => {
    if (!L.tunnel) return
    const rects = []
    for (const [a, b] of runsK) {
      // on to the mouth's middle (runsK: one sample further each way): the headwall closes the end
      for (let i = a; i < b - 1; i += 6) {
        const j = Math.min(b - 1, i + 7), A = S[i], B = S[j], l = Math.hypot(B.x - A.x, B.z - A.z)
        rects.push(new THREE.Vector4((A.x + B.x) / 2, (A.z + B.z) / 2, (B.x - A.x) / l, (B.z - A.z) / l), new THREE.Vector4(l / 2, CW + .05, 0, 0))
      }
    }
    const N = rects.length / 2, uCut = { value: 0 }
    const m = terrain.material, prev = m.onBeforeCompile, key = m.customProgramCacheKey()
    m.customProgramCacheKey = () => key + '|cut' + N
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r)
      sh.uniforms.uCut = uCut
      sh.uniforms.uCutR = { value: rects }
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCutW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCutW;\nuniform float uCut;\nuniform vec4 uCutR[${N * 2}];`)
        .replace('void main() {', `void main() {
  if (uCut > .5) for (int i = 0; i < ${N}; i++) {
    vec4 a = uCutR[i * 2], b = uCutR[i * 2 + 1];
    vec2 d = vCutW.xz - a.xy;
    if (abs(dot(d, a.zw)) < b.x && abs(dot(d, vec2(-a.w, a.z))) < b.y) discard;
  }`)
    }
    m.needsUpdate = true
    // the cuttings go down below the sea's level: a mask over them, drawn after everything solid and before the water
    // (and the ice in winter), keeps the sea sheet out of them (it writes depth only)
    const mask = new THREE.Group()
    for (const [a, b] of runsK) {
      const R = S.slice(a, b).filter(p => p.y - 1 < 2)
      if (R.length < 2) continue
      const mm = new THREE.Mesh(extrude(R.map(p => ({ ...p, y: .12 })), [[-CW - .8, 0], [CW + .8, 0]]), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }))
      mm.renderOrder = .9
      mask.add(mm)
    }
    mask.visible = false
    terrain.parent.add(mask)
    dig = on => { if (on === dug) return; dug = on; mask.visible = on; uCut.value = on ? 1 : 0 }
    dig(progress >= 1)
  }
  // survey stakes before it is built
  const stakes = []
  for (let k = 0; k < S.length; k += 12) { const p = S[k]; stakes.push({ x: p.x, y: L.height(p.x, p.z), z: p.z }) }
  const stakeMesh = instanced(merge([part(box(.4, 2.6, .4), 0xf4f1ea), part(box(.45, .6, .45), 0xd63f2e, { y: 2.2 })]), MAT.vc, stakes, { shadow: false })
  stakeMesh.visible = false
  scene.add(stakeMesh)
  scene.add(group)

  const path = new Path(line, L.railY)
  const portalS = S[11].s
  let progress = 0
  const setProgress = p => {
    progress = p
    const n = Math.floor(p * (S.length - 1))
    for (const m of parts) m.geometry.setDrawRange(0, n * m.geometry.userData.perSample)
    sleepers.count = Math.min(sl.length, n * 2)
    mastMesh.count = mastIdx.filter(k => k <= n).length
    for (const w of wires) w.geometry.setDrawRange(0, w.userData.count(n))
    group.children.forEach(c => { if (!parts.includes(c) && c !== sleepers && c !== mastMesh && !wires.includes(c)) c.visible = p >= 1 })
    portals.forEach((g, i) => { g.visible = i === 0 ? p > .02 : p >= 1 })
  }
  return {
    path, portalS, S,
    plan(on) { stakeMesh.visible = on && progress === 0 },
    show(p) { group.visible = p > 0; setProgress(p); if (p > 0) stakeMesh.visible = false; dig?.(p >= 1) },
    attachTerrain,
    frontAt(p) { return S[Math.floor(p * (S.length - 1))] },
  }
}

// ---------- an old single track (Lovisa's freight line to Lahti and the harbour): no wires, always there ----------
export function buildTrack(L, scene, line) {
  const S = samplesOf(line, L.railY)
  const group = new THREE.Group()
  const ballast = new THREE.Mesh(extrude(S, [[-3.2, -.6], [-2.2, 0], [2.2, 0], [3.2, -.6]], 8), clear(new THREE.MeshStandardMaterial({ map: ballastTexture(), roughness: 1, color: 0xb8ac98 })))
  ballast.receiveShadow = true
  group.add(ballast)
  const steel = clear(new THREE.MeshStandardMaterial({ color: 0x7a6f66, metalness: .6, roughness: .5 }))
  for (const o of [-.8, .8]) group.add(new THREE.Mesh(extrude(S, [[o - .13, .2], [o - .13, .5], [o + .13, .5], [o + .13, .2]]), steel))
  bridges(L, S, 3, group)
  const sl = S.map(p => ({ x: p.x, y: p.y + .02, z: p.z, ry: -Math.atan2(p.rz, p.rx), sx: 2.6, sy: .22, sz: .55 }))
  group.add(instanced(box(1, 1, 1), clear(new THREE.MeshStandardMaterial({ color: 0x4f4034, roughness: 1 })), sl, { shadow: false }))
  scene.add(group)
  return { path: new Path(line, L.railY), group }
}
