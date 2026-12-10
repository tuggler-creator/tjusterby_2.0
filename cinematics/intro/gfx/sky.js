// The sky: a gradient dome coloured by the sun's height (pastel dusk, pale winter day, ink-blue night), drifting
// clouds, a faint Milky Way, and the stars, drawn as ribbons so that in the time-lapse they draw circles round the
// pole like a long exposure. A star's trail is as bright as the sky was dark when the sky stood at that angle.
import * as THREE from 'three'
import { sunAltAz, dirFromAltAz, sidereal, POLE, EQ, WEST, LAT, DECL } from '../lib/astro.js'
import { rng, smooth, mix } from '../lib/rand.js'

const D2R = Math.PI / 180
const C = h => new THREE.Color(h)
// key colours by the sun's altitude in degrees: [alt, zenith, horizon (away), horizon (towards the sun), sun glow]
const KEYS = [
  [-18, C(0x02040c), C(0x060b1e), C(0x081028), C(0x000000)],
  [-10, C(0x0a1236), C(0x1f2456), C(0x2a2a62), C(0x1a1030)],
  [-5, C(0x1d2c68), C(0x6a5a9a), C(0xd2708a), C(0x8a3050)],
  [-1, C(0x34529a), C(0xb88ab8), C(0xffa070), C(0xff6a3a)],
  [3, C(0x4a74b6), C(0xd8c4d0), C(0xffcc8a), C(0xffb060)],
  [10, C(0x4f86c6), C(0xc8dcef), C(0xf4e6cc), C(0xfff0d0)],
  [30, C(0x3f7cc8), C(0xbcd6f0), C(0xe8eef4), C(0xffffff)],
]
export function palette(altDeg) {
  let i = 0
  while (i < KEYS.length - 2 && altDeg > KEYS[i + 1][0]) i++
  const a = KEYS[i], b = KEYS[i + 1], k = Math.min(1, Math.max(0, (altDeg - a[0]) / (b[0] - a[0])))
  const l = j => a[j].clone().lerp(b[j], k)
  return { zenith: l(1), horizon: l(2), sunward: l(3), glow: l(4) }
}

export function buildSky() {
  const uniforms = {
    uSun: { value: new THREE.Vector3(0, -1, 0) },
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunward: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uClouds: { value: .5 }, uCloudT: { value: 0 }, uCrisp: { value: 0 }, uDark: { value: 0 }, uOvercast: { value: new THREE.Color(0x8a8aa8) },
    uEq: { value: new THREE.Matrix3() }, uExposure: { value: 1 },
  }
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uSun, uZenith, uHorizon, uSunward, uGlow, uOvercast;
      uniform float uClouds, uCloudT, uDark, uExposure, uCrisp;
      uniform mat3 uEq;
      float h3(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
        return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p){ float s = 0., a = .5; for(int i = 0; i < 5; i++){ s += a * n3(p); p = p * 2.03 + 1.7; a *= .5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float y = max(d.y, -0.05);
        // the gradient, warmer towards the sun along the horizon
        vec3 sunH = normalize(vec3(uSun.x, 0., uSun.z) + 1e-5);
        float toward = pow(max(0., dot(normalize(vec3(d.x, 0., d.z)), sunH)) , 2.0);
        vec3 hor = mix(uHorizon, uSunward, toward);
        float g = pow(clamp(y, 0., 1.), .45);
        vec3 col = mix(hor, uZenith, g);
        // the glow round the sun, and a band of haze on the horizon
        float cs = max(0., dot(d, uSun));
        col += uGlow * (pow(cs, 9.0) * .55 + pow(cs, 90.0) * 1.2);
        col += uGlow * pow(cs, 2400.0) * 18.0 * step(-0.02, uSun.y);
        col = mix(col, hor * 1.05, exp(-max(y, 0.) * 18.) * .5);
        // the Milky Way: a soft, mottled band along the galactic plane, only in the dark
        vec3 e = uEq * d;
        vec3 gp = vec3(-0.8676, -0.1981, 0.4560); // the galactic pole in this equatorial frame
        float band = exp(-pow(dot(e, gp), 2.) / .018);
        float mw = band * (.45 + .9 * fbm(e * 7.)) * smoothstep(.0, .25, y);
        col += vec3(.55, .6, .85) * mw * .05 * uDark * (1. - uClouds);
        // clouds: fbm on a plane overhead, moving with the hours
        if (d.y > 0.) {
          vec2 uv = d.xz / (d.y + .12) * 1.6;
          vec3 q = vec3(uv + vec2(uCloudT * .9, uCloudT * .35), uCloudT * .15);
          float c = fbm(q * 1.3) * .75 + fbm(q * 4.1) * .35;
          float cov = smoothstep(1. - uClouds * 1.15, 1.25 - uClouds * .9, c);
          // the time-lapse's day: crisp-edged heaps, bright on top and grey underneath, that read as they race by
          float lo = 1.12 - uClouds * 1.05;
          cov = mix(cov, smoothstep(lo, lo + .14, c), uCrisp);
          float belly = smoothstep(lo + .05, lo + .55, c);
          // lit from the sun's side, dark at night
          vec3 lit = mix(uOvercast, uGlow * .8 + hor * .6, .35 * toward) ;
          lit = mix(lit, hor * .8, .35);
          lit = mix(lit, mix(vec3(.9, .89, .88), vec3(.5, .54, .63), belly * .8), uCrisp);
          col = mix(col, lit, cov * smoothstep(0., .08, d.y) * mix(.92, .97, uCrisp));
        }
        gl_FragColor = vec4(col * uExposure, 1.);
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 64, 32), mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return { mesh, uniforms }
}

// ---- the stars
const NAMED = [ // [ra deg, dec deg, magnitude, colour index: 0 blue-white .. 1 orange]
  [37.95, 89.26, 2.0, .6], // Polaris
  [165.93, 61.75, 1.8, .8], [165.46, 56.38, 2.4, .1], [178.46, 53.69, 2.4, .1], [183.86, 57.03, 3.3, .1], [193.51, 55.96, 1.8, .1], [200.98, 54.93, 2.2, .15], [206.89, 49.31, 1.9, .05], // the Plough
  [10.13, 56.54, 2.2, .85], [2.29, 59.15, 2.3, .3], [14.18, 60.72, 2.2, .05], [21.45, 60.24, 2.7, .2], [28.6, 63.67, 3.4, .1], // Cassiopeia
  [79.17, 46.0, .08, .55], [279.23, 38.78, .03, .05], [310.36, 45.28, 1.25, .1], [297.7, 8.87, .77, .2], [88.79, 7.41, .5, 1], [78.63, -8.2, .13, .0], [101.29, -16.72, -1.4, .05], [116.33, 28.03, 1.14, .8], [113.65, 31.89, 1.6, .2], [68.98, 16.51, .85, 1], [51.08, 49.86, 1.8, .45], [30.97, 42.33, 2.1, .9], [2.1, 29.09, 2.1, .1],
  [213.92, 19.18, -.05, .9], [152.09, 11.97, 1.35, .05], [263.73, 12.56, 2.1, .2], [247.35, -26.43, 1.0, 1], [56.87, 24.1, 2.9, .05], [56.22, 24.11, 3.7, .05], [57.29, 24.05, 3.9, .05],
]
export function starCatalog(n = 2600, seed = 7) {
  const r = rng(seed), out = NAMED.map(([ra, dec, m, c]) => ({ ra: ra * D2R, dec: dec * D2R, mag: m, ci: c }))
  while (out.length < n) {
    const z = r() * 2 - 1, dec = Math.asin(z)
    if (dec < -40 * D2R) continue
    // many faint, few bright; a little denser along the galactic band
    const mag = 6.6 - 5.2 * Math.pow(r(), 2.6)
    out.push({ ra: r() * Math.PI * 2, dec, mag, ci: Math.pow(r(), 1.6) })
  }
  return out
}

export function buildStars(cat = starCatalog()) {
  const SEG = 48, n = cat.length, verts = n * (SEG + 1) * 2
  const aStar = new Float32Array(verts * 4), aU = new Float32Array(verts * 2), idx = []
  let v = 0
  for (let i = 0; i < n; i++) {
    const s = cat[i]
    for (let k = 0; k <= SEG; k++) for (const side of [-1, 1]) {
      aStar.set([s.dec, s.ra, s.mag, s.ci], v * 4)
      aU.set([k / SEG, side], v * 2)
      v++
    }
    const base = i * (SEG + 1) * 2
    for (let k = 0; k < SEG; k++) { const a = base + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3))
  g.setAttribute('aStar', new THREE.BufferAttribute(aStar, 4))
  g.setAttribute('aU', new THREE.BufferAttribute(aU, 2))
  g.setIndex(idx)
  const uniforms = {
    uP: { value: new THREE.Vector3(...POLE) }, uQ: { value: new THREE.Vector3(...EQ) }, uW: { value: new THREE.Vector3(...WEST) },
    uLST: { value: 0 }, uHour: { value: 16 }, uTrailH: { value: 0 }, uStartH: { value: 0 }, uRes: { value: new THREE.Vector2(1920, 1080) },
    uLat: { value: LAT }, uDecl: { value: DECL }, uVis: { value: 1 }, uScale: { value: 1 },
  }
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aStar; attribute vec2 aU;
      uniform vec3 uP, uQ, uW; uniform float uLST, uHour, uTrailH, uStartH, uLat, uDecl, uVis, uScale; uniform vec2 uRes;
      varying float vA; varying float vSide; varying vec3 vCol;
      vec3 dirAt(float H){ float cd = cos(aStar.x); return sin(aStar.x) * uP + cd * (cos(H) * uQ + sin(H) * uW); }
      float darkAt(float h){
        float H = (h - 12.) * 0.2617994;
        float s = sin(uLat) * sin(uDecl) + cos(uLat) * cos(uDecl) * cos(H);
        float alt = degrees(asin(s));
        return clamp((-alt - 3.) / 11., 0., 1.);
      }
      void main(){
        float u = aU.x, side = aU.y;
        float trail = uTrailH * 0.2625162; // hours to radians of sky
        float H = uLST - aStar.y - u * trail;
        vec3 d = dirAt(H), d2 = dirAt(H + 0.0005);
        vec4 c1 = projectionMatrix * viewMatrix * vec4(cameraPosition + d * 2500., 1.);
        vec4 c2 = projectionMatrix * viewMatrix * vec4(cameraPosition + d2 * 2500., 1.);
        vec2 s1 = c1.xy / c1.w * uRes, s2 = c2.xy / c2.w * uRes;
        vec2 t = normalize(s2 - s1 + 1e-6), nrm = vec2(-t.y, t.x);
        // brightness from magnitude; the widths in pixels
        float b = pow(2.512, -(aStar.z - 1.0));
        float w = clamp(.9 + 1.3 * sqrt(b), .9, 3.6) * uScale;
        vec2 off = nrm * side * w;
        // round caps: push the head forward and the tail back by the width
        if (u < 1e-4) off += t * w * .8;
        if (u > .9999) off -= t * w * .8;
        if (uTrailH < 1e-3) off += t * w * (u < .5 ? 1. : -1.) * .2;
        c1.xy += off / uRes * c1.w;
        gl_Position = c1;
        #include <logdepthbuf_vertex>
        float pastH = uHour - u * uTrailH;
        float exposed = uTrailH < 1e-3 ? 1. : step(uStartH, pastH) * darkAt(pastH);
        // the newest part of the trail is a touch brighter, like the end of an exposure
        float head = uTrailH < 1e-3 ? 1. : mix(.62, 1., smoothstep(.08, 0., u));
        float alt = d.y;
        vA = min(b, 3.5) * exposed * head * smoothstep(-.01, .06, alt) * uVis * mix(1., .55, step(1e-3, uTrailH)) ;
        vSide = side;
        vCol = mix(vec3(.75, .85, 1.), vec3(1., .78, .55), aStar.w);
      }`,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying float vA; varying float vSide; varying vec3 vCol;
      void main(){
        #include <logdepthbuf_fragment>
        float k = exp(-vSide * vSide * 3.2);
        gl_FragColor = vec4(vCol * vA * k * .9, 1.);
      }`,
  })
  const mesh = new THREE.Mesh(g, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -9
  return { mesh, uniforms }
}

// Set the sky, the stars and the light for a solar hour; returns the colours the lights and fog take
export function skyAt(sky, stars, h, { clouds, startH, trailH, cloudT, crisp = 0 }) {
  const { alt, az } = sunAltAz(h)
  const sun = dirFromAltAz(alt, az), altD = alt / D2R
  const p = palette(altD)
  const U = sky.uniforms
  U.uSun.value.set(...sun)
  U.uZenith.value.copy(p.zenith); U.uHorizon.value.copy(p.horizon); U.uSunward.value.copy(p.sunward); U.uGlow.value.copy(p.glow)
  const dark = Math.min(1, Math.max(0, (-altD - 3) / 11))
  U.uDark.value = dark
  U.uClouds.value = clouds
  U.uCloudT.value = cloudT
  U.uCrisp.value = crisp
  // the overcast takes the sky's own light: lavender at dusk, grey by day, near black at night
  U.uOvercast.value.copy(p.horizon).lerp(p.zenith, .45).multiplyScalar(mix(.8, 1.0, smooth(-5, 10, altD)))
  // the equatorial frame turns with the sky
  const lst = sidereal(h)
  const P = new THREE.Vector3(...POLE), Q = new THREE.Vector3(...EQ), W = new THREE.Vector3(...WEST)
  // a world direction d = sin(dec) P + cos(dec)(cos H Q + sin H W), H = lst - ra: in equatorial x,y,z (RA 0 on x)
  // x = cos dec cos ra, y = cos dec sin ra, z = sin dec
  const Qr = Q.clone().multiplyScalar(Math.cos(lst)).add(W.clone().multiplyScalar(Math.sin(lst)))
  const Wr = Q.clone().multiplyScalar(Math.sin(lst)).sub(W.clone().multiplyScalar(Math.cos(lst)))
  U.uEq.value.set(Qr.x, Qr.y, Qr.z, Wr.x, Wr.y, Wr.z, P.x, P.y, P.z)
  const S = stars.uniforms
  S.uLST.value = lst; S.uHour.value = h; S.uTrailH.value = trailH; S.uStartH.value = startH
  S.uVis.value = smooth(.15, .7, dark) * (1 - clouds * .85)
  return { sun, altD, dark, palette: p }
}
