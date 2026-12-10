// The intro cinematic: builds the scene, then plays it live (with sound) or, with ?render, renders it frame by frame
// for render.js, which turns the frames and the soundtrack into a video.
import '@fontsource/alfa-slab-one'
import '@fontsource/rubik/400.css'
import '@fontsource/rubik/600.css'
import '@fontsource/rubik/500.css'
import * as THREE from 'three'
import { makeRoad } from './lib/road.js'
import { T, FPS, carV, rpm, hour, snowfall, clouds, fade, titleAlpha, studioAlpha, studioScale, trailHours, trailStart, throttle, accel } from './lib/timeline.js'
import { carPose, camera as shotCam } from './lib/shots.js'
import { smooth, mix, clamp, noise1 } from './lib/rand.js'
import { buildTerrain } from './gfx/terrain.js'
import { buildVillage } from './gfx/village.js'
import { buildForest } from './gfx/forest.js'
import { buildCar } from './gfx/car.js'
import { buildDriver } from './gfx/driver.js'
import { buildSky, buildStars, skyAt } from './gfx/sky.js'
import { buildSnow } from './gfx/snow.js'
import { buildPost, titleTexture } from './gfx/post.js'
import { glowTexture } from './gfx/textures.js'
import { buildGraph, engineBuffer, renderOffline } from './audio.js'

const Q = new URLSearchParams(location.search)
const RENDER = Q.has('render')
const W = +(Q.get('w') ?? 1920), H = +(Q.get('h') ?? 1080)
// in a render, a crash in the page is reported to the renderer, which stops, instead of waiting for frames forever
if (new URLSearchParams(location.search).has('render')) {
  const fail = m => fetch('/__fail', { method: 'POST', body: String(m) }).catch(() => { })
  addEventListener('error', e => fail(e.error?.stack || e.message))
  addEventListener('unhandledrejection', e => fail(e.reason?.stack || e.reason))
}
const status = m => { const s = document.getElementById('status'); if (s) s.textContent = m; if (RENDER && /^Fel/.test(m)) fetch('/__fail', { method: 'POST', body: m }).catch(() => { }); if (RENDER) fetch('/__log', { method: 'POST', body: m }).catch(() => { }) }

async function init() {
  await Promise.all(['400 40px "Alfa Slab One"', '400 40px "Rubik"', '600 40px "Rubik"', '500 40px "Rubik"'].map(f => document.fonts.load(f)))
  const renderer = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance', preserveDrawingBuffer: RENDER })
  renderer.setPixelRatio(1)
  renderer.setSize(W, H, false)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace
  document.body.prepend(renderer.domElement)

  const scene = new THREE.Scene()
  scene.fog = new THREE.FogExp2(0x6a5a8a, .0012)
  const cam = new THREE.PerspectiveCamera(45, W / H, .03, 6000)
  scene.add(cam)

  status('Bygger landskapet …')
  const road = makeRoad()
  // the sky and an environment map made from it, for the reflections
  const sky = buildSky(), stars = buildStars()
  scene.add(sky.mesh, stars.mesh)
  const envScene = new THREE.Scene(), envSky = buildSky()
  envScene.add(envSky.mesh)
  const ground = new THREE.Mesh(new THREE.CircleGeometry(2000, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9aa4b8 }))
  ground.position.y = -2; envScene.add(ground)
  const pmrem = new THREE.PMREMGenerator(renderer)
  let envRT = pmrem.fromScene(envScene, 0, .1, 3000)
  const env = envRT.texture
  // materials keep this texture object; refreshing copies the new map into it
  const refreshEnv = () => {
    const rt = pmrem.fromScene(envScene, 0, .1, 3000, { renderTarget: envRT })
    envRT = rt
  }

  const glow = glowTexture(128)
  scene.add(buildTerrain(road, { env }))
  const village = buildVillage(road, { env, glow })
  scene.add(village)
  scene.add(buildForest(road, { env }))
  const car = buildCar({ env })
  scene.add(car)
  const driver = buildDriver({ env })
  car.userData.cabin.add(driver)
  const snow = buildSnow()
  scene.add(snow.mesh)

  // light
  const hemi = new THREE.HemisphereLight(0x8a90c0, 0xd0d8ea, 1)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xffffff, 1)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 600 })
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .04
  scene.add(sun, sun.target)

  // exhaust vapour: puffs left behind in the cold air
  const puffs = []
  const puffMat = () => new THREE.SpriteMaterial({ map: glow, color: 0xc8ccd8, transparent: true, depthWrite: false, opacity: 0 })
  for (let i = 0; i < 60; i++) { const s = new THREE.Sprite(puffMat()); scene.add(s); puffs.push(s) }

  const post = buildPost(renderer, scene, cam, W, H)
  // checking shots: ?nobloom, ?hide=driver,cabin,glass,snow (render.js passes --q through)
  if (Q.has('nobloom')) post.bloom.enabled = false
  const hide = (Q.get('hide') ?? '').split(',')
  if (hide.includes('driver')) driver.visible = false
  if (hide.includes('cabin')) car.userData.cabin.visible = false
  if (hide.includes('snow')) snow.mesh.visible = false
  if (hide.includes('birches')) village.getObjectByName('birches').visible = false
  // first the studio presents, through the dusk and the star trails; then the game's name over the racing day clouds
  const studio = titleTexture([['GUPI GAMES STUDIO', 520, 215, 34], ['PRESENTS', 760, 130, 110]]), title = titleTexture()
  post.retro.uniforms.tTitle.value = studio.tex
  post.retro.uniforms.uTitleAspect.value = title.aspect

  const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2])
  let lastEnvH = -99
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3()

  function frame(t) {
    const pose = carPose(road, t)
    const c = shotCam(road, t)
    // the car first: the interior camera hangs from it
    car.userData.update(pose, { rpm: rpm(t), kmh: carV(t) * 3.6, camPos: c.local ? null : c.pos, hour: hour(t) })
    car.updateMatrixWorld(true)
    const kick = clamp(accel(t) / 6) * smooth(T.floor, T.floor + .4, t)
    driver.userData.update(t, { steerPivot: car.userData.steerPivot, accelKick: kick })
    // the dice swing with the car's motion
    car.userData.dice.rotation.z = .25 * noise1(t * 1.4, 2) - kick * .5
    car.userData.dice.rotation.x = .2 * noise1(t * 1.1, 3)

    if (c.local) {
      const cabin = car.userData.cabin
      cam.position.copy(cabin.localToWorld(v3(c.pos)))
      cam.up.set(0, 1, 0).applyQuaternion(cabin.getWorldQuaternion(new THREE.Quaternion()))
      cam.lookAt(cabin.localToWorld(v3(c.look)))
    } else {
      cam.position.set(...c.pos); cam.up.set(0, 1, 0); cam.lookAt(...c.look)
    }
    cam.fov = c.fov; cam.near = c.local ? .03 : .1; cam.updateProjectionMatrix()
    cam.updateMatrixWorld(true)

    sky.mesh.position.copy(cam.position)
    // the time of day
    const h = hour(t), cl = clouds(t)
    const S = skyAt(sky, stars, h, { clouds: cl, startH: trailStart(), trailH: trailHours(t), cloudT: h * .9, crisp: t > T.lapse ? smooth(30, 31.5, h) : 0 })
    stars.uniforms.uRes.value.set(W / 2, H / 2)
    const p = S.palette, alt = S.altD
    // the overcast dims the day; at dusk it all turns lavender and blue
    const day = smooth(-4, 10, alt)
    hemi.color.copy(p.zenith).lerp(p.horizon, .5).multiplyScalar(1.1)
    hemi.groundColor.copy(p.horizon).lerp(new THREE.Color(0xdde4f2), .4)
    hemi.intensity = .28 + 1.4 * day + .42 * (1 - S.dark)
    const moon = [Math.cos(.6) * Math.cos(2.6), Math.sin(.6), Math.cos(.6) * Math.sin(2.6)]
    const useSun = alt > -3.5
    const L = useSun ? S.sun : moon
    sun.intensity = useSun ? 2.4 * smooth(-3.5, 8, alt) * (1 - cl * .55) : .32 * smooth(-3.5, -9, alt)
    sun.color.copy(useSun ? p.glow.clone().lerp(new THREE.Color(0xffffff), smooth(2, 20, alt)) : new THREE.Color(0x9fb4ff))
    // the shadow follows what the camera looks at
    cam.getWorldDirection(tmp)
    const focus = tmp2.copy(cam.position).addScaledVector(tmp, 25)
    sun.target.position.copy(focus)
    sun.position.copy(focus).add(v3(L).multiplyScalar(250))
    scene.fog.color.copy(p.horizon).lerp(p.zenith, .25).multiplyScalar(.95)
    scene.fog.density = .00055 + .0011 * snowfall(t)
    renderer.toneMappingExposure = mix(1.0, .85, day) + .35 * S.dark
    village.userData.update(t, smooth(4, -4, alt))
    const lightsOn = 1
    for (const s of car.userData.spots) s.intensity = 140 * lightsOn

    // refresh the reflections when the sky has changed enough
    if (Math.abs(h - lastEnvH) > (RENDER ? .03 : .15)) {
      skyAt(envSky, stars, h, { clouds: cl, startH: trailStart(), trailH: trailHours(t), cloudT: h * .9, crisp: t > T.lapse ? smooth(30, 31.5, h) : 0 })
      envSky.uniforms.uExposure.value = 1
      refreshEnv()
      lastEnvH = h
      // stars uniforms were overwritten by the env call with the same values: harmless
    }

    // snow
    snow.uniforms.uTime.value = t
    snow.uniforms.uAmount.value = snowfall(t)
    snow.uniforms.uPx.value = H
    snow.uniforms.uCarInv.value.copy(car.userData.body.matrixWorld).invert()
    const spots = car.userData.spots
    snow.uniforms.uHL0.value.setFromMatrixPosition(spots[0].matrixWorld)
    snow.uniforms.uHL1.value.setFromMatrixPosition(spots[1].matrixWorld)
    snow.uniforms.uHLDir.value.set(Math.cos(pose.yaw), -.02, Math.sin(pose.yaw))
    snow.uniforms.uTail.value.copy(car.userData.body.localToWorld(v3([-2.6, .7, 0])))
    snow.uniforms.uAmb.value.copy(hemi.color).multiplyScalar(.35 + .3 * hemi.intensity)

    // exhaust puffs: one every 50 ms from alternate pipes, two and a half seconds of life
    const P = .05, life = 2.5, n0 = Math.floor(t / P)
    puffs.forEach((s, i) => {
      const te = (n0 - i) * P, age = t - te
      if (te < 0 || age > life || te > T.lapse) { s.material.opacity = 0; return }
      const pp = carPose(road, te)
      const side = i % 2 ? .52 : -.52
      const c0 = Math.cos(pp.yaw), s0 = Math.sin(pp.yaw)
      const x = pp.pos[0] + (-2.45) * c0 - side * s0, z = pp.pos[2] + (-2.45) * s0 + side * c0
      const push = 1.4 * (1 - Math.exp(-age * 2.5))
      s.position.set(x - c0 * push + noise1(i * 1.7 + age, 5) * .3 * age, pp.pos[1] + .26 + .45 * age, z - s0 * push + noise1(i * 2.3 + age, 6) * .3 * age)
      const sc = .25 + .9 * age
      s.scale.set(sc, sc, 1)
      s.material.opacity = .22 * (1 - age / life) ** 1.5 * (.6 + .6 * throttle(te)) * smooth(0, .1, age)
      s.material.color.copy(hemi.color).multiplyScalar(.9).lerp(new THREE.Color(1, .2, .15), .35 * Math.exp(-age * 2))
    })

    // the post: flare from the headlights when they face us, the title, fades, letterbox
    const R = post.retro.uniforms
    R.uTime.value = t
    R.uFade.value = fade(t)
    if (t < T.studioIn) {
      // the first card, "Gupi Games Studio presents"
      R.tTitle.value = studio.tex
      R.uTitleA.value = titleAlpha(t)
      R.uTitleS.value = mix(.94, 1.04, smooth(T.titleIn, T.titleOut + 1.6, t))
      R.uShine.value = mix(-.6, 1.6, smooth(T.titleIn + .6, T.titleIn + 2.6, t))
    } else {
      // the second card, the game's name: fades in and out, drifting a little closer
      R.tTitle.value = title.tex
      R.uTitleA.value = studioAlpha(t)
      R.uTitleS.value = studioScale(t)
      R.uShine.value = mix(-.6, 1.6, smooth(T.studioIn + .4, T.studioIn + 2.2, t))
    }
    R.uBar.value = .085
    const fl = R.uFlare.value
    for (let i = 0; i < 2; i++) {
      fl[i].set(0, 0, 0)
      if (c.local) continue
      const hp = tmp.setFromMatrixPosition(spots[i].matrixWorld)
      const toCam = tmp2.copy(cam.position).sub(hp).normalize()
      const face = clamp(toCam.dot(v3([Math.cos(pose.yaw), 0, Math.sin(pose.yaw)])) * 1.4 - .3)
      const d = cam.position.distanceTo(hp)
      const ndc = hp.clone().project(cam)
      if (ndc.z < 1 && Math.abs(ndc.x) < 1.2 && Math.abs(ndc.y) < 1.2) fl[i].set(ndc.x * .5 + .5, ndc.y * .5 + .5, face * clamp(40 / d, 0, 1.2) * .6)
    }
    post.composer.render()
  }

  return { frame, renderer, road }
}

// ---- live
async function live() {
  const msg = document.getElementById('msg'), btn = document.getElementById('play')
  const app = await init()
  let songBuf = null, songFile = null
  document.getElementById('song').addEventListener('change', e => {
    songFile = e.target.files[0]
    document.getElementById('songname').textContent = songFile ? songFile.name : ''
  })
  const start = +(Q.get('t') ?? 0)
  app.frame(start)
  msg.textContent = 'Klicka för att spela. Ljud på!'
  btn.disabled = false
  btn.onclick = async () => {
    document.getElementById('start').style.display = 'none'
    const ctx = new AudioContext({ sampleRate: 48000 })
    const eng = engineBuffer(ctx, app.road)
    if (songFile) songBuf = await ctx.decodeAudioData(await songFile.arrayBuffer())
    const t0 = ctx.currentTime + .15
    let graph = buildGraph(ctx, eng, songBuf, t0, start)
    const loop = () => {
      const t = start + ctx.currentTime - t0
      if (t > T.end) { graph.stop(); return }
      app.frame(Math.max(start, t))
      requestAnimationFrame(loop)
    }
    loop()
  }
}

// ---- render: the soundtrack, then every frame, posted to render.js
async function render() {
  const app = await init()
  const fps = +(Q.get('fps') ?? FPS), from = +(Q.get('from') ?? 0), to = +(Q.get('to') ?? Math.round(T.end * fps))
  if (!Q.has('noaudio')) {
    status('Ljudet …')
    const song = await fetch('/__song').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null)
    const wav = await renderOffline(app.road, song)
    await fetch('/__audio', { method: 'POST', body: wav })
  }
  const gl = app.renderer.getContext()
  const px = new Uint8Array(W * H * 4)
  if (Q.has('stills')) {
    for (const t of Q.get('stills').split(',').map(Number)) {
      app.frame(t)
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px)
      await fetch('/__frame?t=' + t, { method: 'POST', body: px })
    }
    return fetch('/__done', { method: 'POST' })
  }
  for (let i = from; i < to; i++) {
    app.frame(i / fps)
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px)
    await fetch('/__frame?i=' + i, { method: 'POST', body: px })
    if (i % 30 === 0) status(`bild ${i} / ${to}`)
  }
  await fetch('/__done', { method: 'POST' })
}

(RENDER ? render() : live()).catch(e => { console.error(e); status('Fel: ' + e.message) })
