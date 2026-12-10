// The film's look, after the scene: bloom, ACES, then a pass that remembers the CD-ROM era: a lens flare with
// coloured ghosts and an anamorphic streak, slight colour fringing at the edges, grain, a vignette, a 4x4 Bayer dither
// down to 64 levels a channel, letterbox bars, the matte title cards, and the fades.
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

const Retro = {
  uniforms: {
    tDiffuse: { value: null }, tTitle: { value: null },
    uTime: { value: 0 }, uFade: { value: 1 }, uTitleA: { value: 0 }, uTitleS: { value: 1 }, uShine: { value: -1 }, uAspect: { value: 16 / 9 },
    uBar: { value: .1 }, uFlare: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uRes: { value: new THREE.Vector2(1920, 1080) },
    uGrain: { value: .035 }, uTitleAspect: { value: 2.4 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse, tTitle;
    uniform float uTime, uFade, uTitleA, uTitleS, uShine, uAspect, uBar, uGrain, uTitleAspect;
    uniform vec3 uFlare[2];
    uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float bayer(vec2 p){
      int x = int(mod(p.x, 4.)), y = int(mod(p.y, 4.));
      int i = x + y * 4;
      int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
      return (float(m[i]) + .5) / 16.;
    }
    vec3 flare(vec2 uv){
      vec3 acc = vec3(0.);
      vec2 a = vec2(uAspect, 1.);
      for (int i = 0; i < 2; i++) {
        vec3 f = uFlare[i];
        if (f.z <= 0.) continue;
        vec2 p = f.xy;
        // the anamorphic streak and a soft halo
        vec2 d = (uv - p) * a;
        acc += vec3(.55, .7, 1.) * f.z * exp(-abs(d.y) * 260.) * exp(-abs(d.x) * 2.2) * .5;
        acc += vec3(1., .9, .8) * f.z * exp(-length(d) * 22.) * .25;
        // ghosts along the line through the middle, in candy colours
        vec2 c = vec2(.5);
        for (int k = 0; k < 5; k++) {
          float s = float[5](-.55, -.25, .35, .7, -1.1)[k];
          float r = float[5](.05, .022, .035, .07, .09)[k];
          vec3 col = vec3[5](vec3(.4, 1., .6), vec3(1., .4, .8), vec3(.4, .6, 1.), vec3(1., .8, .3), vec3(.6, .4, 1.))[k];
          vec2 g = c + (p - c) * s;
          float dist = length((uv - g) * a);
          // a hexagon-ish disc with a brighter rim
          float ang = atan(uv.y - g.y, (uv.x - g.x) * uAspect);
          float hex = r * (.92 + .08 * cos(6. * ang));
          float disc = smoothstep(hex, hex * .85, dist);
          float rim = smoothstep(hex * .8, hex, dist) * disc;
          acc += col * f.z * (disc * .05 + rim * .08);
        }
      }
      return acc;
    }
    void main(){
      vec2 uv = vUv;
      vec2 cc = uv - .5;
      float r2 = dot(cc, cc);
      // colour fringing grows towards the corners
      vec2 off = cc * r2 * .006;
      vec3 col = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      col += flare(uv);
      // the title card, centred: dark matte letters with a soft bevel whose edges catch the light of the picture
      // around them (the star trails, the racing clouds), a soft shadow and a faint, slow light sweep
      float tw = uRes.x * .42 * uTitleS * uTitleAspect / uAspect; // the card's width on screen, in pixels
      float lod = max(0., log2(3000. / tw)); // one mip level, chosen here: no seams where the card's area begins
      vec2 tuv = (uv - .5) * vec2(uAspect / uTitleAspect, 1.) / (.42 * uTitleS) + .5;
      if (uTitleA > 0. && all(greaterThan(tuv, vec2(0.))) && all(lessThan(tuv, vec2(1.)))) {
        vec2 px = vec2(1.5 / 3000., 1.5 / 1000.) * exp2(lod);
        vec4 T = textureLod(tTitle, tuv, lod);
        float m = T.g, h = T.r;
        // the soft shadow, a little below
        float sh = 0.;
        for (int i = 0; i < 9; i++) {
          vec2 o = vec2(float(i % 3) - 1., float(i / 3) - 1.) * px * 6.;
          sh += textureLod(tTitle, tuv + vec2(-.002, .01) + o, lod + 1.).g;
        }
        col *= 1. - .55 * (sh / 9.) * uTitleA;
        if (m > .001) {
          float hx = textureLod(tTitle, tuv + vec2(px.x, 0.), lod).r - textureLod(tTitle, tuv - vec2(px.x, 0.), lod).r;
          float hy = textureLod(tTitle, tuv + vec2(0., px.y), lod).r - textureLod(tTitle, tuv - vec2(0., px.y), lod).r;
          vec3 n = normalize(vec3(-hx * 5., -hy * 5. * 3000. / 1000. / uTitleAspect, 1.));
          vec3 v = vec3(0., 0., 1.);
          // the light around: the picture, softly, as the bevel faces it
          vec3 around = vec3(0.);
          for (int i = 0; i < 6; i++) {
            float a = float(i) * 1.0472;
            around += texture2D(tDiffuse, clamp(uv + n.xy * .12 + vec2(cos(a), sin(a)) * .025, vec2(.001), vec2(.999))).rgb;
          }
          around /= 6.;
          vec3 behind = texture2D(tDiffuse, clamp(uv + n.xy * .06 + vec2(0., .04), vec2(.001), vec2(.999))).rgb;
          float lumA = dot(around, vec3(.3, .55, .15));
          // matte: a warm off-white face, lit from above and tinted by the sky it stands in; barely a mirror
          vec3 face = vec3(.17, .18, .21) * (.6 + .4 * clamp(n.y * .5 + .75, 0., 1.)); // dark graphite
          vec3 silver = face * mix(vec3(1.), around * 1.8 + .5, .45) + behind * .05;
          // glints: a soft key from the upper left, and the bright things around (stars, sunlit cloud) catching the edges
          vec3 L1 = normalize(vec3(-.45, .6, .65));
          float edge = 1. - smoothstep(.0, .5, h);
          silver += vec3(1., .97, .92) * pow(max(dot(reflect(-L1, n), v), 0.), 7.) * .2; // a broad, soft sheen, not a glint
          silver += (around * (1.1 + 2.4 * lumA) + vec3(.1, .11, .13)) * edge; // the light around catching the bevelled edges
          // under a dark sky, a cool moonlit rim and a little lift, so the dark letters still stand out from the night
          float night = 1. - smoothstep(.04, .25, lumA);
          silver += night * (vec3(.36, .4, .5) * edge + vec3(.07, .08, .1) * (1. - edge));
                    float band = exp(-pow((tuv.x - tuv.y * .3 - uShine) * 7., 2.));
          silver += band * vec3(1., .98, .94) * .1;
          col = mix(col, silver, m * uTitleA);
        }
      }
      // vignette and grain
      col *= 1. - r2 * .55;
      float n = hash(uv * uRes + fract(uTime) * 91.7) - .5;
      col += n * uGrain * (.6 + .4 * (1. - dot(col, vec3(.33))));
      col *= uFade;
      // 64 levels a channel through an ordered dither
      col = floor(col * 63. + bayer(gl_FragCoord.xy)) / 63.;
      // letterbox
      if (uv.y < uBar || uv.y > 1. - uBar) col = vec3(0.);
      gl_FragColor = vec4(col, 1.);
    }`,
}

export function buildPost(renderer, scene, camera, w, h) {
  const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 })
  const composer = new EffectComposer(renderer, target)
  composer.setPixelRatio(1)
  composer.setSize(w, h)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), .55, .55, .82)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const retro = new ShaderPass(Retro)
  composer.addPass(retro)
  retro.uniforms.uRes.value.set(w, h)
  retro.uniforms.uAspect.value = w / h
  return { composer, retro, bloom, setSize(W, H) { composer.setSize(W, H); retro.uniforms.uRes.value.set(W, H); retro.uniforms.uAspect.value = W / H } }
}

// The title cards, in Rubik, wide-spaced capitals: painted once on a canvas (after the fonts load) as masks that the post
// pass turns into matte letters that catch the light around them
export function titleTexture(lines = [['TJUSTERBY', 520, 330, 52], ['TYCOON', 790, 170, 128]]) {
  // three masks in one texture: red, the bevel's height (0 at the edge, rising to a flat face); green, the letters;
  // blue, the letters grown a little. Lines are [text, baseline y, size in px, letter spacing in px]
  const W = 3000, H = 1000
  const layer = (stroke, blur) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const g = c.getContext('2d')
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H)
    if (blur) g.filter = `blur(${blur}px)`
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = stroke
    for (const [text, y, px, track = 0] of lines) {
      g.font = `500 ${px}px "Rubik"`
      g.letterSpacing = `${track}px`
      // letter spacing also trails the last letter: shift by half of it to stay centred
      g.fillText(text, W / 2 + track / 2, y)
      if (stroke) g.strokeText(text, W / 2 + track / 2, y)
    }
    return g.getImageData(0, 0, W, H).data
  }
  const mask = layer(0, 0), outline = layer(6, 0), b1 = layer(0, 5), b2 = layer(0, 12)
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d'), img = g.createImageData(W, H), d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const m = mask[i] / 255
    // inside the letters the blur grows from .5 at the edge towards 1: remap that into a bevel ramp
    const near = Math.min(1, Math.max(0, (b1[i] / 255 - .5) * 2.4)), far = Math.min(1, Math.max(0, (b2[i] / 255 - .5) * 2))
    const h = m * (.75 * near + .25 * far)
    d[i] = h * 255; d[i + 1] = mask[i]; d[i + 2] = outline[i]; d[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace // data, not colour
  t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8
  return { tex: t, aspect: W / H }
}
