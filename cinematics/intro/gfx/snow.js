// Falling snow round the camera: flakes wrap in a box that travels with it, each a pure function of time. They catch
// the headlights' beams and the tail lights, and none fall inside the car.
import * as THREE from 'three'
import { rng } from '../lib/rand.js'

export function buildSnow(count = 34000) {
  const r = rng(424), seed = new Float32Array(count * 4)
  for (let i = 0; i < count * 4; i++) seed[i] = r()
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
  const uniforms = {
    uTime: { value: 0 }, uBox: { value: new THREE.Vector3(70, 34, 70) }, uAmount: { value: 1 },
    uCarInv: { value: new THREE.Matrix4() }, uHL0: { value: new THREE.Vector3() }, uHL1: { value: new THREE.Vector3() }, uHLDir: { value: new THREE.Vector3(1, 0, 0) },
    uTail: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Color(.6, .62, .7) }, uPx: { value: 1080 }, uWind: { value: new THREE.Vector3(.6, 0, -.9) },
  }
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aSeed;
      uniform float uTime, uAmount, uPx; uniform vec3 uBox, uHL0, uHL1, uHLDir, uTail, uAmb, uWind; uniform mat4 uCarInv;
      varying vec3 vCol; varying float vA;
      float beam(vec3 p, vec3 hl){
        vec3 v = p - hl; float d = length(v);
        float c = dot(v / d, uHLDir);
        return smoothstep(.86, .96, c) * 26. / (1. + d * d * .06) * step(.4, d);
      }
      void main(){
        float fall = .75 + aSeed.w * .6;
        vec3 p = aSeed.xyz * uBox + uWind * uTime * (.6 + aSeed.y * .5) - vec3(0., fall * uTime, 0.);
        // flutter
        p.x += sin(uTime * (1.3 + aSeed.x * 2.) + aSeed.z * 30.) * .35;
        p.z += cos(uTime * (1.1 + aSeed.z * 2.) + aSeed.x * 30.) * .35;
        vec3 rel = mod(p - cameraPosition + uBox * .5, uBox) - uBox * .5;
        vec3 w = cameraPosition + rel;
        vec3 lc = (uCarInv * vec4(w, 1.)).xyz;
        float inside = step(abs(lc.x), 2.5) * step(lc.y, 1.45) * step(abs(lc.z), 1.05);
        float show = step(aSeed.w, uAmount) * (1. - inside);
        vec4 mv = viewMatrix * vec4(w, 1.);
        gl_Position = projectionMatrix * mv;
        float size = (.016 + aSeed.y * .014);
        float px = size * projectionMatrix[1][1] * uPx * .5 / max(.05, -mv.z);
        gl_PointSize = max(1.5, px) * show;
        vA = show * min(1., px / 1.5) * smoothstep(34., 20., length(rel)) * smoothstep(.15, .5, -mv.z);
        float b = beam(w, uHL0) + beam(w, uHL1);
        float tl = 2. / (1. + dot(w - uTail, w - uTail) * 1.5);
        vCol = uAmb * 1.25 + vec3(1., .95, .85) * b + vec3(1., .1, .05) * tl;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vCol; varying float vA;
      void main(){
        #include <logdepthbuf_fragment>
        vec2 c = gl_PointCoord - .5; float d = dot(c, c);
        float a = smoothstep(.25, .0, d) * vA;
        if (a < .01) discard;
        gl_FragColor = vec4(vCol, a * .9);
      }`,
  })
  const pts = new THREE.Points(g, mat)
  pts.frustumCulled = false
  pts.renderOrder = 5
  return { mesh: pts, uniforms }
}
