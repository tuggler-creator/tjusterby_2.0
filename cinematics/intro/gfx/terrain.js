// The land: a wide grid for the field, the far hills and the plateau above the cliff; a fine ribbon along the road
// for its banks, ditches and the cliff; the road itself.
import * as THREE from 'three'
import { roadY, cliffH, fieldY, HALF } from '../lib/road.js'
import { noise1, noise2, noise3, fbm2, smooth, mix } from '../lib/rand.js'
import { roadTexture, roadBump, snowNoise } from './textures.js'

// Snow that glitters: a few cells catch the light as the view moves, like real crust at dusk
export function sparkle(mat, strength = 1) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uSparkle = { value: strength }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSpW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpW;\nuniform float uSparkle;\nfloat spH(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        {
          vec3 V = normalize(cameraPosition - vSpW);
          vec3 cell = floor(vSpW * 16.0);
          float h = spH(cell + floor(V * 7.0) * 17.0);
          float d = length(cameraPosition - vSpW);
          float g = step(.9988, h) * smoothstep(35.0, 3.0, d) * uSparkle;
          gl_FragColor.rgb += g * (.6 + gl_FragColor.rgb * 3.0) * vec3(.85, .92, 1.0);
        }`)
  }
  return mat
}

const SNOW = new THREE.Color(0xf1f5fb), SNOW_SH = new THREE.Color(0xd8e2f0), ROCK = new THREE.Color(0x6f5f5c)
const ROCK_DK = new THREE.Color(0x3c3434), ROCK_PINK = new THREE.Color(0x8a6c64), ICE = new THREE.Color(0xa9d6ea)
const FIELD_GREY = new THREE.Color(0xe4ebf4)

// height of the land at a point, given its nearest road arc length and side (left +). Under the ribbons it sinks out
// of sight; everywhere else it is the field, the far hills, or the plateau above the cliff
export function groundH(x, z, s, side) {
  if (side >= 0) {
    if (side < 21) return roadY(s) - 3
    const hills = smooth(330, 820, side) * (16 + 9 * noise2(x / 260, z / 260, 5))
    return mix(roadY(s), fieldY(x, z), smooth(6, 30, side)) + hills + .25 * fbm2(x / 30, z / 30, 3, 6)
  }
  const d = -side
  if (d < 58) return roadY(s) - 4
  return plateauH(x, z, s, d) - .25
}
export function plateauH(x, z, s, d) {
  return roadY(s) + cliffH(s) + smooth(14, 300, d) * (6 + 14 * noise2(x / 200, z / 200, 11)) + .7 * fbm2(x / 18, z / 18, 3, 12)
}
// the ribbon's height relative to the road, left side (the field side)
function leftProfile(x, z, s, side) {
  const P = [[3.7, 0], [4.3, .05], [4.8, .42], [5.5, .5], [6.1, .08], [6.9, -.55], [7.7, -.62], [8.7, -.28], [10.2, -.04]]
  if (side <= 10.2) {
    for (let i = 1; i < P.length; i++) if (side <= P[i][0]) { const k = (side - P[i - 1][0]) / (P[i][0] - P[i - 1][0]); return roadY(s) + mix(P[i - 1][1], P[i][1], k) }
  }
  const k = smooth(10.2, 30, side)
  return mix(roadY(s) - .04, fieldY(x, z), k) + .25 * fbm2(x / 30, z / 30, 3, 6) * smooth(10.2, 20, side)
}

export function buildTerrain(road, { env } = {}) {
  const group = new THREE.Group()
  const snowMat = sparkle(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .78, metalness: 0, envMap: env, envMapIntensity: .35, bumpMap: snowNoise(), bumpScale: .4 }))
  snowMat.bumpMap.repeat.set(1, 1)

  // ---- the wide grid
  {
    const X0 = -1300, X1 = 2100, Z0 = -1500, Z1 = 1100, STEP = 6
    const nx = Math.round((X1 - X0) / STEP) + 1, nz = Math.round((Z1 - Z0) / STEP) + 1
    const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2)
    const c = new THREE.Color()
    for (let j = 0; j < nz; j++) {
      let hint = -1
      for (let i = 0; i < nx; i++) {
        const x = X0 + i * STEP, z = Z0 + j * STEP, nr = road.nearest(x, z, hint)
        hint = nr.i
        const y = groundH(x, z, nr.s, nr.side), o = (j * nx + i) * 3
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z
        c.copy(FIELD_GREY).lerp(SNOW, .5 + .5 * noise2(x / 40, z / 40, 1))
        // wind-blown drifts leave faint bluish hollows
        c.lerp(SNOW_SH, .35 * Math.max(0, noise2(x / 13, z / 22, 2)))
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b
        uv[(j * nx + i) * 2] = x / 9; uv[(j * nx + i) * 2 + 1] = z / 9
      }
    }
    const idx = []
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1
      idx.push(a, d, b, b, d, e)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setIndex(idx); g.computeVertexNormals()
    const m = new THREE.Mesh(g, snowMat)
    m.receiveShadow = true
    group.add(m)
  }

  // ---- the road-side ribbon: field side, then the cliff side's banks and plateau
  const S_STEP = 1.2, rows = Math.floor(road.length / S_STEP)
  const ribbon = (sides, heightAt, colorAt, mat, { flat = false, jitter = null, rightward = sides[1] < sides[0] } = {}) => {
    const cols = sides.length, pos = [], col = [], uv = []
    const c = new THREE.Color()
    for (let r = 0; r <= rows; r++) {
      const s = r * S_STEP, p = road.at(s)
      for (let k = 0; k < cols; k++) {
        let side = sides[k]
        const jt = jitter ? jitter(s, k) : [0, 0]
        side += jt[0]
        const x = p.x + p.lx * side, z = p.z + p.lz * side
        const y = heightAt(x, z, s, side, k) + jt[1]
        pos.push(x, y, z)
        colorAt(c, x, y, z, s, side, k)
        col.push(c.r, c.g, c.b)
        uv.push(x / 9, z / 9)
      }
    }
    const idx = []
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols - 1; k++) {
      const a = r * cols + k, b = a + 1, d = a + cols, e = d + 1
      // keep the winding facing up (or, on the cliff, towards the road) whichever way the columns run
      if (rightward) idx.push(a, b, d, b, e, d)
      else idx.push(a, d, b, b, d, e)
    }
    let g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    if (flat) g = g.toNonIndexed()
    g.computeVertexNormals()
    const m = new THREE.Mesh(g, mat)
    m.receiveShadow = true; m.castShadow = flat
    return m
  }
  const snowCol = (c, x, y, z, s, side) => {
    c.copy(SNOW).lerp(SNOW_SH, .3 + .3 * noise2(x / 6, z / 6, 3))
    // plough spray: greyer close to the road
    const a = Math.abs(side)
    c.lerp(new THREE.Color(0xb8c0ca), .45 * smooth(6, 3.8, a))
  }
  const left = [3.6, 4.3, 4.8, 5.5, 6.1, 6.9, 7.7, 8.7, 10.2, 12.5, 15, 18, 21.5, 25, 30]
  group.add(ribbon(left, (x, z, s, side) => leftProfile(x, z, s, side), snowCol, snowMat))

  // right side: banks and ditch, then the cliff face, then the plateau
  const rightBank = [-3.6, -4.3, -4.8, -5.5, -6.1, -6.7, -7.3, -7.75]
  const RB = [0, .05, .42, .5, .08, -.5, -.42, -.05]
  group.add(ribbon(rightBank, (x, z, s, side, k) => roadY(s) + RB[k], snowCol, snowMat))

  // the cliff face: rows from its foot to its lip, faceted granite with snow on the ledges and ice in the gullies
  const FACE = 18
  const faceSides = Array.from({ length: FACE + 1 }, (_, k) => k)
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, flatShading: true, envMap: env, envMapIntensity: .25 })
  const faceAt = (s, k) => {
    const f = k / FACE, H = cliffH(s)
    // a stepped profile: steep pitches and narrow ledges, leaning back as it rises
    const bell = Math.sin(Math.PI * f) // the foot and the lip stay put; the face between them is free
    const step = f + (.045 * Math.sin(f * 21 + s * .05) + .03 * Math.sin(f * 47 + s * .11)) * bell
    const back = 7.75 + f * 2.45 + (1.1 * noise2(s / 9, f * 3, 7) + .5 * noise2(s / 3, f * 8, 8)) * bell
    return { side: -back, h: H * Math.max(0, Math.min(1, step)) }
  }
  const cliffCol = (c, x, y, z, s, side, k) => {
    const f = k / FACE, n = noise3(x / 4, y / 3, z / 4, 9)
    c.copy(ROCK).lerp(ROCK_PINK, .5 + .5 * noise2(s / 40, f * 2, 10)).lerp(ROCK_DK, Math.max(0, n) * .7)
    // banded strata
    c.multiplyScalar(.88 + .12 * Math.sin(y * 2.3 + noise1(s / 20, 11) * 3))
    // frozen seeps: ice curtains down some gullies
    const iceK = smooth(.45, .7, noise1(s / 17, 12)) * (1 - f * .4)
    c.lerp(ICE, iceK * .85)
    if (k === 0) c.copy(SNOW_SH)
  }
  const face = ribbon(faceSides, (x, z, s, side, k) => roadY(s) + faceAt(s, k).h, cliffCol, rockMat, {
    flat: true, rightward: true,
    jitter: (s, k) => [faceAt(s, k).side - k, 0],
  })
  {
    // snow settles on what faces up
    const pos = face.geometry.attributes.position, nrm = face.geometry.attributes.normal, col = face.geometry.attributes.color
    for (let i = 0; i < pos.count; i += 3) {
      const ny = (nrm.getY(i) + nrm.getY(i + 1) + nrm.getY(i + 2)) / 3
      if (ny > .5) {
        const k = smooth(.5, .75, ny)
        for (let v = 0; v < 3; v++) col.setXYZ(i + v, mix(col.getX(i + v), SNOW.r, k), mix(col.getY(i + v), SNOW.g, k), mix(col.getZ(i + v), SNOW.b, k))
      }
    }
  }
  face.castShadow = true
  group.add(face)

  // the plateau above: from the lip back into the forest
  const plateau = [-10.2, -10.9, -12, -14, -17, -21, -27, -34, -42, -52, -64]
  group.add(ribbon(plateau, (x, z, s, side, k) => {
    const d = -side
    if (k === 0) return roadY(s) + cliffH(s)
    return plateauH(x, z, s, d)
  }, snowCol, snowMat))

  // ---- the road
  {
    const pos = [], uv = [], idx = [], ACROSS = 8
    for (let r = 0; r <= rows; r++) {
      const s = r * S_STEP, p = road.at(s)
      for (let k = 0; k <= ACROSS; k++) {
        const side = -HALF + 2 * HALF * k / ACROSS
        // a slight crown so the light rolls across it
        const crown = .06 * (1 - (side / HALF) ** 2)
        pos.push(p.x + p.lx * side, roadY(s) + .02 + crown, p.z + p.lz * side)
        uv.push(1 - k / ACROSS, s / 12)
      }
    }
    for (let r = 0; r < rows; r++) for (let k = 0; k < ACROSS; k++) {
      const a = r * (ACROSS + 1) + k, b = a + 1, d = a + ACROSS + 1, e = d + 1
      idx.push(a, d, b, b, d, e)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx); g.computeVertexNormals()
    const map = roadTexture(), bump = roadBump()
    const mat = sparkle(new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: .6, roughness: .62, metalness: .0, envMap: env, envMapIntensity: .5 }), .6)
    const m = new THREE.Mesh(g, mat)
    m.receiveShadow = true
    group.add(m)
  }
  return group
}
