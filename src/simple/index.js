// The simplified map (issue #136): the real place at about 1:6, so the roads, houses, trees and cars on it stand about
// six times as big as they would at true scale, built by scripts/simplemap.js into public/map/simple-main/. Shown
// instead of the old board with ?map=ny while it is built; it answers the same calls as src/world/index.js
// (createWorld's API), the ones it has no answer to yet doing nothing.
import * as THREE from 'three'
import { MapControls } from 'three/addons/controls/MapControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { setBoard } from '../world/geo.js'
import { SIMPLE, project } from './frame.js'
import { makeGrid, unpackHeights, wetness, fieldAt } from './ground.js'
import { createTerrain } from './terrain.js'
import { buildWater } from './water.js'
import { buildRoads } from './roads.js'
import { createForest, buildHouses } from './nature.js'
import { plantChunk, houseGrid } from './forest.js'
import { buildPlaces } from './places.js'
import { buildOverlay } from '../world/overlay.js'
import { paintColours, KIND_ALPHA } from './paint.js'
import { ALPHA } from '../map/style.js'

const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
const clamp = (v, a, b) => v < a ? a : v > b ? b : v

async function inflate(buf) {
  const ds = new DecompressionStream('deflate'), out = new Response(new Blob([buf]).stream().pipeThrough(ds))
  return await out.arrayBuffer()
}
function loadImage(url) {
  return new Promise((ok, fail) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => fail(new Error('could not load ' + url)); im.src = url })
}

export async function createWorld(container, hooks, opts = {}) {
  const reduce = !!opts.reduceMotion
  const quality = opts.quality === 'low' ? 'low' : 'high'
  const progress = opts.onProgress || (() => {})
  const board = 'main', S = SIMPLE[board]
  setBoard(S)
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 2 : 1))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.localClippingEnabled = true
  renderer.domElement.className = 'gl3d'
  renderer.domElement.tabIndex = 0
  renderer.domElement.setAttribute('aria-label', '3D-karta över Tjusterby, Borgå och Sköldvik, förenklad. Dra för att panorera, högerklicka och dra för att vrida, scrolla för att zooma.')
  container.prepend(renderer.domElement)
  const el = renderer.domElement

  const scene = new THREE.Scene()
  const bg = new THREE.Color(0xa9c4d6)
  scene.background = bg
  scene.fog = new THREE.Fog(bg, 1500, 9000)
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture
  scene.environmentIntensity = .5

  const camera = new THREE.PerspectiveCamera(36, 1, .5, 20000)
  const controls = new MapControls(camera, el)
  controls.enableDamping = true
  controls.dampingFactor = .09
  controls.minDistance = 8
  controls.maxDistance = 6500
  controls.maxPolarAngle = 1.42
  controls.minPolarAngle = .1
  controls.zoomToCursor = true
  controls.zoomSpeed = 1.2
  controls.listenToKeyEvents(el)
  controls.keyPanSpeed = 22

  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5d6b3a, .9)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xfff4e0, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(quality === 'high' ? 4096 : 2048, quality === 'high' ? 4096 : 2048)
  sun.shadow.bias = -.0004
  sun.shadow.normalBias = .4
  scene.add(sun, sun.target)
  const SUN_DIR = new THREE.Vector3(.45, .78, .44).normalize()

  progress('Läser kartan…')
  const base = import.meta.env.BASE_URL + 'map/simple-' + board + '/'
  const meta = await (await fetch(base + 'meta.json')).json()
  const [N, hlist, places, hbuf, wbuf, image] = await Promise.all([
    fetch(base + meta.roads).then(r => r.json()),
    fetch(base + meta.houses).then(r => r.json()),
    fetch(base + meta.places).then(r => r.json()),
    fetch(base + meta.height.file).then(r => r.arrayBuffer()).then(b => meta.height.deflated ? inflate(b) : b),
    fetch(base + meta.water.file).then(r => r.arrayBuffer()).then(b => meta.water.deflated ? inflate(b) : b),
    loadImage(base + meta.ground.file),
  ])
  // (kept in hundredths of a unit: the grid is big)
  const H = meta.height, natural = makeGrid(H, unpackHeights(new Int16Array(hbuf), H.w, H.d, false), .01).at
  // the ground picture: its kinds (paint.js KINDS, in its red channel), then coloured here
  const G = meta.ground, cv = document.createElement('canvas')
  cv.width = G.w; cv.height = G.h
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(image, 0, 0)
  const raw = cx.getImageData(0, 0, G.w, G.h), idx = new Uint8Array(G.w * G.h)
  for (let k = 0; k < idx.length; k++) idx[k] = raw.data[k * 4]
  raw.data.set(paintColours(idx, G.w, G.h, G.x0, G.z0, (x, z) => Math.max(0, -natural(x, z))))
  cx.putImageData(raw, 0, 0)
  // what kind of ground (style.js ALPHA: water, forest, open, hard) is at (x, z)
  const kindAt = (x, z) => { const i = Math.floor(x - G.x0), j = Math.floor(z - G.z0); return i >= 0 && j >= 0 && i < G.w && j < G.h ? KIND_ALPHA[idx[j * G.w + i]] : 0 }
  const water = (x, z) => kindAt(x, z) === ALPHA.water
  const wet = fieldAt(wetness(k => KIND_ALPHA[idx[k]] === ALPHA.water, G.w, G.h), G.w, G.h, G.x0, G.z0, 1 / 255)

  progress('Lägger vägarna…')
  const roads = buildRoads(scene, N, { natural, water, wet })
  const L = roads.L
  progress('Formar landskapet…')
  const terrain = createTerrain(scene, { rect: S, tex: { image: cv, ...G }, yAt: L.height, low: quality === 'low' })
  buildWater(scene, new Int16Array(wbuf), meta.water, terrain.water.material)
  const groundAt = (x, z) => Math.max(0, L.height(x, z))
  progress('Bygger husen…')
  const houses = hlist.map(([kind, x, z, w, d, h, a, wall, roof, rh]) => ({ kind, x, z, w, d, h, a, wall, roof, rh }))
  const houseMesh = buildHouses(scene, houses, L.height)
  buildPlaces(scene, places, L.height)
  // (no tree on a house, a tank or a landmark)
  const SITE_R = { cathedral: 16, kungsporten: 34, refinery: 40 }
  const hg = houseGrid([...houses, ...places.tanks.map(t => ({ x: t.x, z: t.z, w: t.r * 1.5, d: t.r * 1.5 })),
    ...Object.entries(places.sites).filter(([, p]) => p).map(([k, p]) => ({ x: p[0], z: p[1], w: SITE_R[k] * 1.42, d: SITE_R[k] * 1.42 }))])
  const overlay = buildOverlay(container, { map: { LABELS: places.labels }, height: groundAt })
  const forest = createForest(scene, { yAt: L.height, low: quality === 'low', plant: (ci, cj) => plantChunk(ci, cj, { kindAt, roadD: L.roadD, water, houses: hg, rect: S }) })

  // ---------- the camera ----------
  const view = (x, z, dist = 260, phi = .9, theta = 0) => ({ target: [x, groundAt(x, z), z], dist, phi, theta })
  function setView(v) {
    controls.target.set(...v.target)
    camera.position.setFromSpherical(new THREE.Spherical(v.dist, v.phi, v.theta)).add(controls.target)
    controls.update()
  }
  let fly = null
  function flyTo(v, dur = 1.8) {
    if (reduce) { setView(v); return }
    const sph = new THREE.Spherical().setFromVector3(new THREE.Vector3().subVectors(camera.position, controls.target))
    let dTheta = v.theta - sph.theta
    while (dTheta > Math.PI) dTheta -= Math.PI * 2
    while (dTheta < -Math.PI) dTheta += Math.PI * 2
    fly = { t: 0, dur, from: { target: controls.target.clone(), dist: sph.radius, phi: sph.phi, theta: sph.theta }, to: { target: new THREE.Vector3(...v.target), dist: v.dist, phi: v.phi, theta: sph.theta + dTheta } }
  }
  controls.addEventListener('start', () => { fly = null })
  // (the camera starts over Tjusterby)
  const tj = places.labels.find(l => l[0] === 'Tjusterby') ?? [0, (S.x0 + S.x1) / 2, (S.z0 + S.z1) / 2]
  const home = () => view(tj[1], tj[2], 320, .95, .2)
  setView(home())

  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  new ResizeObserver(resize).observe(container)
  resize()

  // ---------- every frame ----------
  let last = performance.now(), frames = 0, fpsAt = last, waiting = 0
  const off = new THREE.Vector3()
  function frame(now) {
    requestAnimationFrame(frame)
    const dt = Math.min(.1, (now - last) / 1000)
    last = now
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / fly.dur)
      const k = easeInOut(fly.t), a = fly.from, b = fly.to
      controls.target.lerpVectors(a.target, b.target, k)
      const dist = Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * k)
      camera.position.setFromSpherical(new THREE.Spherical(dist, a.phi + (b.phi - a.phi) * k, a.theta + (b.theta - a.theta) * k)).add(controls.target)
      if (fly.t >= 1) fly = null
    }
    controls.update()
    // the point looked at rides on the ground
    const gy = groundAt(controls.target.x, controls.target.z)
    if (Math.abs(gy - controls.target.y) > .01) { const d = gy - controls.target.y; controls.target.y += d; camera.position.y += d }
    const dist = off.subVectors(camera.position, controls.target).length()
    camera.near = clamp(dist / 200, .3, 30); camera.far = dist * 6 + 9000
    camera.updateProjectionMatrix()
    scene.fog.near = dist * 2.5 + 900; scene.fog.far = dist * 7 + 7000
    const s = clamp(dist * .9, 60, 900), sc = sun.shadow.camera
    if (Math.abs(sc.right - s) > s * .15 || sun.target.position.distanceTo(controls.target) > s * .25) {
      sc.left = -s; sc.right = s; sc.top = s; sc.bottom = -s; sc.near = 10; sc.far = 3000
      sc.updateProjectionMatrix()
      sun.target.position.copy(controls.target)
      sun.position.copy(controls.target).addScaledVector(SUN_DIR, 1200)
    }
    waiting = terrain.update(camera.position)
    forest.update(controls.target, dist)
    overlay.update(camera, container.clientWidth, container.clientHeight, dt)
    renderer.render(scene, camera)
    frames++
    if (now - fpsAt > 1000) { api.fps = Math.round(frames * 1000 / (now - fpsAt)); frames = 0; fpsAt = now }
  }
  requestAnimationFrame(frame)

  const THEMES = { green: 0xa9c4d6, light: 0xd8dbcf, oled: 0x000000 }
  const noop = () => {}
  const api = {
    fps: 0,
    meta, N, L,
    get info() { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures, waiting, trees: forest.count } },
    debug: import.meta.env.DEV ? { scene, camera, controls, terrain, roads, forest, houses, houseMesh, THREE } : null,
    setView,
    home: () => flyTo(home()),
    flyTo: async (x, z, dist, phi, theta) => flyTo(view(x, z, dist, phi, theta)),
    // a place by latitude and longitude
    flyToLatLon: (lat, lon, dist = 200, phi = .9, theta = 0) => { const [x, z] = project(S, lat, lon); flyTo(view(x, z, dist, phi, theta)) },
    travel: async () => {},
    get where() { return 'main' },
    get hasGolden() { return false },
    get roadEditor() { return null },
    get night() { return 0 },
    hear: () => ({ near: 0, sea: 0, forest: 0, field: 0, road: 0, dc: 0, pan: { sea: 0, forest: 0, field: 0, road: 0, dc: 0 }, night: 0, winter: 0 }),
    setTheme(name) { bg.set(THEMES[name] ?? THEMES.green) },
    setQuality(q) { renderer.setPixelRatio(Math.min(devicePixelRatio, q === 'high' ? 2 : 1)); resize() },
    screen(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera), r = el.getBoundingClientRect(); return { x: r.left + (v.x * .5 + .5) * r.width, y: r.top + (-v.y * .5 + .5) * r.height } },
    label: (...a) => overlay.label(...a),
    unlabel: id => overlay.unlabel(id),
    tip: (...a) => overlay.tip(...a),
    kuvert: async () => null,
    spawnGolden: () => null,
    buildAirport: async () => {},
    endGem: async () => {},
  }
  api.setTheme(opts.theme)
  if (import.meta.env.DEV) window.__world = api
  return new Proxy(api, { get: (t, k) => k in t ? t[k] : typeof k === 'string' && k !== 'then' ? noop : undefined })
}
