// The 3D world: builds the diorama and exposes a small API to the game UI.
import * as THREE from 'three'
import { MapControls } from 'three/addons/controls/MapControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { AIR, KREPPELBY, HINDHAR_FOREST } from '../data.js'
import { BOARD, BW, BD, clamp, lerp, smooth, rng, inPoly } from './geo.js'
import { buildLand, SITES, DC_SPOTS, TJ, runwayLocal, fromRunway } from './land.js'
import { buildListener } from './listen.js'
import { buildTerrain, waterTime, waterSky } from './terrain.js'
import { buildTabletop } from './tabletop.js'
import { planTrees, buildTrees, buildAirForest, buildBoats, buildGulls, wind } from './nature.js'
import { buildFishing } from './fishing.js'
import { FISH_SPOT } from './fishspot.js'
import { buildTowns, buildBales, windowMats } from './towns.js'
import { buildRoads, buildRail } from './infra.js'
import { buildVehicles } from './vehicles.js'
import { debugView } from './debugview.js'
import { DAY_T, NIGHT_T, TIME_MODES, stepTod, SEASONS, winterAt } from './daytime.js'
import { nameNodes, nearestNode, jamLog, exportLog } from '../debuglog.js'
import { REASONS, settleRows } from '../debug.js'
import { buildSites } from './sites.js'
import { buildWatcher } from './watcher.js'
import { buildParticles } from './particles.js'
import { buildOverlay } from './overlay.js'
import { buildGem, gemifyScene, inGem, STAGE_VIEW } from './gem.js'
import { NIGHT_MATS, clipUnderLots, updateLotClips } from './kit.js'
import { buildWinter, snowifyScene, snowSpot } from './winter.js'
import { buildFlood, HAMMARS } from './flood.js'
import { createRoadTool } from './roadtool.js'
import { setRoadActions } from './roadgraph.js'
import { viewWindow, easeCover, sameCover } from './view.js'

const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
// how long (s) the dump trucks drive to a big project's building site after it is bought, before going back to the towns
const JOB_TIME = 480
// how long (s) an airport stage takes to go up (sites.airLevel)
const AIR_ANIM = 6

export async function createWorld(container, hooks, opts = {}) {
  const reduce = !!opts.reduceMotion
  // Lovisa (lovisa.js): built the first time the player goes there; where: the board on show, 'main' or 'lovisa'
  let lv = null, where = 'main'
  const quality = opts.quality === 'low' ? 'low' : 'high'
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 2 : 1))
  renderer.shadowMap.enabled = true
  // the Sköldvik tanker is cut off at the board's edge as it sails off it (tanker.js)
  renderer.localClippingEnabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.info.autoReset = false
  renderer.domElement.className = 'gl3d'
  renderer.domElement.tabIndex = 0
  renderer.domElement.setAttribute('aria-label', '3D-modell av Tjusterby, Borgå och Sköldvik. Dra för att panorera, högerklicka och dra för att vrida, scrolla för att zooma.')
  container.prepend(renderer.domElement)

  const scene = new THREE.Scene()
  const bg = new THREE.Color(0x15382b)
  scene.background = bg
  scene.fog = new THREE.Fog(bg, 2100, 5000)
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture
  scene.environmentIntensity = .5

  const camera = new THREE.PerspectiveCamera(36, 1, 3, 9000)
  const controls = new MapControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = .09
  controls.minDistance = 28
  controls.maxDistance = 1950
  controls.maxPolarAngle = 1.36
  controls.minPolarAngle = .1
  controls.zoomToCursor = true
  controls.zoomSpeed = 1.2
  controls.listenToKeyEvents(renderer.domElement)
  controls.keyPanSpeed = 22

  // lights
  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5d6b3a, .9)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xfff4e0, 3)
  sun.castShadow = true
  const sc = sun.shadow.camera
  sc.left = -780; sc.right = 780; sc.top = 780; sc.bottom = -780; sc.near = 50; sc.far = 2800
  sun.shadow.mapSize.set(quality === 'high' ? 4096 : 2048, quality === 'high' ? 4096 : 2048)
  sun.shadow.bias = -.0004
  sun.shadow.normalBias = .6
  const C = new THREE.Vector3(BOARD.x0 + BW / 2, 0, BOARD.z0 + BD / 2)
  sun.target.position.copy(C)
  scene.add(sun, sun.target)
  const moon = new THREE.DirectionalLight(0x8fb0ff, 0)
  moon.position.set(C.x - 400, 700, C.z + 300); moon.target.position.copy(C)
  scene.add(moon, moon.target)

  // ---------- build the world ----------
  const step = async () => new Promise(r => setTimeout(r, 0))
  const progress = opts.onProgress || (() => {})
  progress('Mäter upp landskapet…')
  await step()
  // what the player has done to the roads (main.js: S.roads, a list of actions by board; roadgraph.js): replayed on each
  // board's road network when it is built
  setRoadActions(opts.roads)
  const L = buildLand()
  const plan = planTrees(L)
  const listen = buildListener(L, plan.trees)
  progress('Målar åkrarna…')
  await step()
  const terrain = buildTerrain(L, scene, { clusters: plan.clusters }, { low: quality === 'low' })
  const emit = buildParticles(scene)
  // dice, play money, spare houses and the compass you can throw (tabletop.js)
  const tabletop = buildTabletop(L, scene, { renderer, emit, top: terrain.top, table: terrain.tableY, low: quality === 'low', reduce })
  tabletop.onHit = (k, kind) => hooks.onCompassHit?.(k, kind)
  progress('Planterar granskogen…')
  await step()
  // the forest round Hindhår is its own (buildAirForest): no scattered trees of the ordinary kind inside it
  if (L.map.air) plan.trees = plan.trees.filter(t => !HINDHAR_FOREST.some(P => inPoly(t.x, t.z, P)))
  buildTrees(L, plan, scene)
  // the forest round Hindhår; its part on the airport plot is felled by the first airport step (p_air0)
  const airForest = L.map.air ? buildAirForest(L, scene, { u0: -AIR.len / 2 - 10, u1: AIR.len / 2 + 10, v0: -82, v1: 22, local: runwayLocal, at: fromRunway }, HINDHAR_FOREST, plan.trees) : null
  let felling = null
  // some rare nights a man sits on a stool in the forest round Hindhår (watcher.js)
  const hindharMan = airForest ? buildWatcher(L, scene, airForest.trees) : null
  progress('Bygger Borgå…')
  await step()
  // (no building where a tree grows)
  const towns = buildTowns(L, scene, emit, [...plan.trees, ...(airForest?.trees ?? [])])
  const bales = buildBales(L, scene)
  const infra = buildRoads(L, scene)
  const rail = buildRail(L, scene)
  // its cuttings down to the tunnel are dug into the ground when it is built
  rail.attachTerrain(terrain.terrain)
  progress('Tankar traktorerna…')
  await step()
  const tripHooks = {
    onTrip: (kind, pos) => { const t = hooks.tripText?.(kind); if (t) overlay.pop(pos, t) },
    onVilleCrash: pos => hooks.onVilleCrash?.(pos),
    onMeet: place => hooks.onMeet?.(place),
  }
  const vehicles = buildVehicles(L, scene, infra, rail, emit, tripHooks)
  // debug mode (src/debug.js): the roads, routes and held-up marks (debugview.js), and a stand-in for a background car
  // being followed (it has no model of its own to follow: userData.car is the car, moved to it each frame)
  const dbg = debugView(scene, L, infra, vehicles), carProxy = new THREE.Object3D()
  carProxy.userData.kind = 'bil'; carProxy.visible = false
  scene.add(carProxy)
  // (and one for a junction followed: a click on its K label; userData.junction is the named junction, debuglog.js)
  const crossProxy = new THREE.Object3D()
  crossProxy.userData.kind = 'korsning'
  scene.add(crossProxy)
  let selInfo = null
  // debug mode's junction ids (src/debuglog.js nameNodes: K1…, by name, again when the network changes), labelled on the
  // map, and the traffic log it keeps while on (jamLog: fed twice a second, saved by main.js with world.debugLog())
  let named = [], nodeIds = new Map(), namedOf = null, logT = 0
  const tlog = jamLog()
  const junctionOf = (node, x, z) => (node && nodeIds.get(node)) ?? (x != null ? nearestNode(named, x, z) : null)
  const jName = n => n ? `${n.id} ${n.name}` : null
  function nameJunctions() {
    if (L.net.graph === namedOf) return
    for (const n of named) overlay.unlabel('dbg' + n.id)
    namedOf = L.net.graph
    named = nameNodes(L.net.graph.nodes, vehicles.lightsAt)
    nodeIds = new Map(named.map(n => [n.node, n]))
    if (dbg.on) for (const n of named) overlay.label('dbg' + n.id, n.id, n.x, n.z, 'dbgk')
  }
  // every route of the player's fleets, for the log: id, goal, the roads it takes, length
  function routeList() {
    const out = [], seen = new Set()
    const add = P => {
      if (!P?.len || seen.has(P)) return
      seen.add(P)
      const roads = []
      for (const id of P.ids ?? []) if (id && id !== roads.at(-1) && /^(r\d|e18|ramp|ring)/.test(id)) roads.push(id)
      if (P.routeId) out.push({ id: P.routeId, goal: P.goal ?? null, goalBack: P.goalBack ?? null, roads, len: Math.round(P.len) })
      if (P.hem) add(P.hem)
    }
    const walk = v => { if (v?.at && v.len != null) add(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk) }
    walk(infra.routes)
    return out
  }
  // debug mode, zoomed in (the camera within TAG_ZOOM of what it looks at): the ids of the vehicles within TAG_NEAR of it
  // (over the diamond a held one wears: debugview.js)
  const TAG_ZOOM = 170, TAG_NEAR = 130
  let tagT = 0, tagsOn = false
  function drawTags() {
    const tg = controls.target
    if (!dbg.on || where !== 'main' || camera.position.distanceTo(tg) > TAG_ZOOM) { if (tagsOn) { overlay.tags([]); tagsOn = false } return }
    const stuck = new Set(tlog.stuckNow().map(h => h.id)), out = []
    for (const i of vehicles.debugList(true)) {
      if (Math.abs(i.x - tg.x) > TAG_NEAR || Math.abs(i.z - tg.z) > TAG_NEAR || i.state === 'parked') continue
      out.push({ text: i.id, x: i.x, y: (i.y ?? L.height(i.x, i.z)) + (i.kind === 'bil' ? 9 : 10.5), z: i.z, cls: stuck.has(i.id) ? 'stuck' : i.why ? 'held' : '' })
    }
    overlay.tags(out); tagsOn = true
  }
  // a junction followed, for the readout (debug.js selLines) and the log: who waits there now (the log's last sample), its
  // lights if it has any
  const LIGHT_WORD = { g: 'grönt', y: 'gult', r: 'rött' }
  function crossInfo(n) {
    if (!n) return null
    const ls = vehicles.lightState(n.node), others = n.roads.filter(r => r !== ls?.thru).join('/')
    const lights = ls && `${ls.thru} ${LIGHT_WORD[ls.main]} · ${others} ${LIGHT_WORD[ls.other]}${ls.held > .5 ? ` · allrött hålls (${Math.round(ls.held)} s)` : ''}${ls.want ? ` · kö ${Math.round(ls.want[0])}/${Math.round(ls.want[1])}` : ''}`
    return { cross: true, id: n.id, name: n.name, kind: n.kind, x: n.x, z: n.z, lights, held: tlog.heldAt(n.id) }
  }
  const logItem = i => ({ id: i.id, kind: i.kind, why: i.why, node: junctionOf(i.next, i.x, i.z)?.id ?? null, x: i.x, z: i.z, by: i.by ?? null })
  const sites = buildSites(L, scene, rail, emit, vehicles)
  const boats = buildBoats(L, scene)
  const gulls = buildGulls(scene)
  // the fishing spot in the bay east of the Sköldvik berth: anglers in summer, ice fishers in winter
  const fishing = buildFishing(L, scene)
  const overlay = buildOverlay(container, L)
  const gem = buildGem(L, scene, emit, { low: quality === 'low' })
  const winter = buildWinter(scene, { water: terrain.water, boats: boats.objects, quality, reduce })
  // summer, winter or the cycle (daytime.js SEASONS), and how far into the cycle (s)
  let seasonMode = SEASONS.includes(opts.season) ? opts.season : opts.winter ? 'winter' : 'cycle', yearT = 0
  winter.set(winterAt(seasonMode, yearT), true)
  // after everything else is built: it collects what stands in Hammars
  const flood = buildFlood(L, scene, { terrain: terrain.terrain, groundCanvas: terrain.groundCanvas, groundTex: terrain.groundTex, texScale: terrain.texScale, board: BOARD, emit })
  // the bar, its screen and the road down to it go under the waves with Hammars
  for (const o of [sites.bar, sites.barScreen, ...(infra.meshesOf?.('r22') ?? [])]) if (o) flood.add(o)
  if (sites.gupiObj) flood.island(sites.gupiObj, 0)
  if (sites.gupiLow) flood.add(sites.gupiLow)
  // snow first: its patch has to sit inside gemify's (see winter.js)
  // the roads and their markings stop at a car park's edge (kit.js clipUnderLots): every material on them with an offset
  infra.group.traverse(o => { if (o.material?.polygonOffset) clipUnderLots(o.material) })
  updateLotClips()
  // the flat things drawn over the ground with a polygon offset: first the surfaces (roads, car parks, the airport's
  // apron; offset -1 or -2), then the paint on them (more), which writes no depth, so whatever stands on a road (a tyre)
  // is drawn over its markings however far off, and only the surface under them decides what hides them
  const layer = root => root.traverse(o => {
    const m = o.material
    if (!o.isMesh || !m || Array.isArray(m) || !m.polygonOffset || m.transparent) return
    if (m.polygonOffsetFactor <= -3) { o.renderOrder = -1; m.depthWrite = false } else o.renderOrder = -2
  })
  layer(scene)
  snowifyScene(scene); gemifyScene(scene)

  // ---------- size ----------
  // the map fills the window and the panel floats over it: `cover` is how many px of the canvas the UI covers on each
  // side (main.js, setCover), and the camera frames the part left free (view.js). It eases to `coverTo` as the panel slides.
  let W = 1, H = 1, pxScale = 1, cover = { ...opts.cover }, coverTo = { ...opts.cover }, free = { x: 0, y: 0, w: 1, h: 1 }
  function frameView() {
    const v = viewWindow(W, H, cover)
    free = v.free
    camera.aspect = v.aspect
    camera.setViewOffset(...v.view) // (updates the projection)
    pxScale = v.height * renderer.getPixelRatio() / (2 * Math.tan(camera.fov * Math.PI / 360))
    emit.setScale(pxScale)
    lv?.emit.setScale(pxScale)
  }
  function resize() {
    W = Math.max(1, container.clientWidth); H = Math.max(1, container.clientHeight)
    renderer.setSize(W, H, false)
    frameView()
  }
  new ResizeObserver(resize).observe(container)
  resize()

  // ---------- camera moves ----------
  const home = () => {
    const narrow = free.w / free.h < 1.1
    return narrow ? { target: [330, 0, 250], dist: 560, phi: .95, theta: 0 } : { target: [520, 0, 410], dist: 1620, phi: .8, theta: 0 }
  }
  function setView(v) {
    controls.target.set(...v.target)
    camera.position.setFromSpherical(new THREE.Spherical(v.dist, v.phi, v.theta)).add(controls.target)
    controls.update()
  }
  setView(home())
  let fly = null, follow = null, cine = null
  // map: the board the view is on; a flight meant for the main map does nothing while the player is in Lovisa
  function flyTo(v, dur = 2.4, map = 'main') {
    if (map !== where) return
    if (reduce) { setView(v); return }
    follow = null
    const off = new THREE.Vector3().subVectors(camera.position, controls.target)
    const sph = new THREE.Spherical().setFromVector3(off)
    let dTheta = v.theta - sph.theta
    while (dTheta > Math.PI) dTheta -= Math.PI * 2
    while (dTheta < -Math.PI) dTheta += Math.PI * 2
    fly = { t: 0, dur, from: { target: controls.target.clone(), dist: sph.radius, phi: sph.phi, theta: sph.theta }, to: { target: new THREE.Vector3(...v.target), dist: v.dist, phi: v.phi, theta: sph.theta + dTheta } }
  }
  // grabbing the map stops a flight. A followed vehicle stays followed whatever the camera does: while following, a
  // drag (the left button or one finger) turns the view round the vehicle instead of panning (orbitFollow, set each
  // frame), and the follow chip's ✕ (or Escape) lets it go
  controls.addEventListener('start', () => { if (fly?.then && !follow) hooks.onFollow?.(null); fly = null })
  const PAN = { left: controls.mouseButtons.LEFT, one: controls.touches.ONE }
  function orbitFollow(on) {
    controls.mouseButtons.LEFT = on ? THREE.MOUSE.ROTATE : PAN.left
    controls.touches.ONE = on ? THREE.TOUCH.ROTATE : PAN.one
  }
  // ---------- following ----------
  // The vehicles that can be followed, and the order the follow chip's arrows go through their types (followCycle):
  // IFK's and Jokerit's dump trucks count as two types. followTo(o) flies in close and then follows o; the flight keeps
  // aiming at o as it moves (fly.then). With autoFollow the camera does this by itself for a vehicle as it is bought,
  // if it is the first of its kind or a Jokerit truck, and for events: Jokerit's truck burning, the gravel run to Hax and
  // its breakdown, the night cruise. Without it events fly to a fixed view, as before.
  const FOLLOW_KINDS = ['lastbil', 'dumper', 'buss', 'tag', 'traktor', 'flyg', 'gods', 'bonde', 'lovisaGods', 'cruise', 'ville']
  const CYCLE = ['traktor', 'bonde', 'lastbil', 'dumper-ifk', 'dumper-jok', 'buss', 'tag', 'gods', 'lovisaGods', 'sopbil', 'flyg', 'cruise', 'ville']
  const followKey = o => o.userData.kind === 'dumper' ? (o.userData.jokerit ? 'dumper-jok' : 'dumper-ifk') : o.userData.kind
  let autoFollow = opts.autoFollow !== false
  function startFollow(o) { follow = o; fly = null; hooks.onFollow?.(o.userData.kind, o) }
  const _fp = new THREE.Vector3()
  function followTo(o, dist = 80) {
    if (!o?.parent || cine) return
    const sph = new THREE.Spherical().setFromVector3(_fp.subVectors(camera.position, controls.target))
    o.getWorldPosition(_fp)
    if (reduce) { setView(view(_fp.x, _fp.z, dist, .9, sph.theta)); startFollow(o); return }
    flyTo(view(_fp.x, _fp.z, dist, .9, sph.theta), 1.6, where)
    // the chip (and the radio) change at once, while the camera is on its way
    if (fly) { fly.then = o; hooks.onFollow?.(o.userData.kind, o) }
  }
  // an event on the main map: follow o, or (autoFollow off) fly to where it is
  function eventAt(o, dist = 90) {
    if (!o || where !== 'main') return
    if (autoFollow) followTo(o, dist)
    else if (!reduce) flyTo(view(o.position.x, o.position.z, dist, .9, .3), 2)
  }
  function followCycle(dir) {
    const objs = (where === 'lovisa' ? lv.pickables() : vehicles.all).filter(o => FOLLOW_KINDS.includes(o.userData.kind) && o.visible !== false && o.parent)
    const keys = CYCLE.filter(k => objs.some(o => followKey(o) === k))
    if (!keys.length) return
    // from the type followed now (or where it would be in the order, if none of it is left) to the next one there is
    const cur = follow ?? fly?.then, at = cur ? CYCLE.indexOf(followKey(cur)) : dir > 0 ? -1 : CYCLE.length
    const k = dir > 0 ? keys.find(k => CYCLE.indexOf(k) > at) ?? keys[0] : keys.findLast(k => CYCLE.indexOf(k) < at) ?? keys.at(-1)
    // the nearest of that type to where the camera looks
    const d = o => o.getWorldPosition(_fp).distanceToSquared(controls.target)
    const o = objs.filter(o => followKey(o) === k).sort((a, b) => d(a) - d(b))[0]
    const dist = clamp(camera.position.distanceTo(controls.target), 60, 170)
    followTo(o, dist)
  }
  const view = (x, z, dist = 260, phi = .9, theta = 0) => ({ target: [x, Math.max(0, (where === 'lovisa' ? lv.L : L).height(x, z)), z], dist, phi, theta })

  // ---------- day and night ----------
  // tod: .34 is midday, .85 midnight (daytime.js); timeMode: day, night or the cycle, the player's choice
  let timeMode = TIME_MODES.includes(opts.time) ? opts.time : opts.night ? 'night' : 'cycle'
  let tod = timeMode === 'night' ? NIGHT_T : DAY_T
  // a night cruise in Kreppelby makes it night until cruiseNight (seconds, performance clock), then back to the player's choice
  let cruiseNight = 0
  // deep: 0..1, how much darker than an ordinary night it is (the cruise's night has no moon to speak of)
  let deep = 0
  const sunCol = new THREE.Color(), tmp = new THREE.Color(), lightTint = new THREE.Color()
  const C_DAY = new THREE.Color(), C_NIGHT = new THREE.Color(), C_DUSK = new THREE.Color(), C_DEEP = new THREE.Color(0x03050a)
  // the colour theme (main.js) sets what surrounds the board: the sky by day, at night and at dusk, and the table.
  // OLED has no table at all, so the board stands in a black void (and no snow or paperclips land around it)
  const THEMES = {
    green: [0x15382b, 0x07140f, 0x3a2f2a, 0x173d2f],
    // Dimma: a misty blue-grey sky and table, to go with the light theme's glass
    light: [0xd9e2e6, 0x0b1519, 0x7f8890, 0xc3ced3],
    oled: [0x000000, 0x000000, 0x000000, null],
  }
  let themeTable = null
  function applyTable() {
    for (const t of [terrain, lv?.terrain]) if (t) { t.table.visible = themeTable != null; if (themeTable != null) t.table.material.color.set(themeTable) }
    tabletop.props.visible = themeTable != null
  }
  function setTheme(name) {
    const [d, n, k, tb] = THEMES[name] || THEMES.green
    C_DAY.set(d); C_NIGHT.set(n); C_DUSK.set(k)
    themeTable = tb
    applyTable()
  }
  setTheme(opts.theme)
  let night = 0, winterK = 0

  // stars: a dome of points that travels with the camera, so they sit at infinity; they fade in with the night
  // and are seen above the horizon behind the table, when the camera tilts up
  const stars = (() => {
    const n = quality === 'high' ? 1600 : 800, r = rng(77), R = 5000
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const y = r.range(-.04, 1), a = r() * Math.PI * 2, h = Math.sqrt(1 - y * y)
      pos.set([Math.cos(a) * h * R, y * R, Math.sin(a) * h * R], i * 3)
      // mostly faint, a few bright; a little warm or cool
      const b = .25 + .75 * r() ** 3, w = r.range(-.08, .08)
      col.set([b * (1 + w), b, b * (1 - w)], i * 3)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const cv = document.createElement('canvas'); cv.width = cv.height = 32
    const g = cv.getContext('2d'), grad = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    grad.addColorStop(0, '#fff'); grad.addColorStop(.35, 'rgba(255,255,255,.7)'); grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32)
    const mat = new THREE.PointsMaterial({
      size: 3.2 * renderer.getPixelRatio(), sizeAttenuation: false, map: new THREE.CanvasTexture(cv), vertexColors: true,
      transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false,
    })
    mat.userData.noGem = true
    const pts = new THREE.Points(geo, mat)
    pts.frustumCulled = false; pts.visible = false
    scene.add(pts)
    return pts
  })()

  function applyTime() {
    // the sun is up for ~70 % of the cycle
    const day = tod < .7, sa = day ? tod / .7 * Math.PI : Math.PI + (tod - .7) / .3 * Math.PI
    const sinE = day ? Math.sin(sa) * .82 + .1 : Math.sin(sa) * .5 + .1
    const e = Math.asin(clamp(sinE, -1, 1)), ce = Math.cos(Math.max(e, .1))
    const dir = new THREE.Vector3(Math.cos(sa) * ce, Math.max(Math.sin(e), .12), Math.abs(Math.sin(sa)) * ce * .9 + .25).normalize()
    sun.position.copy(C).addScaledVector(dir, 1400)
    const up = smooth(-.04, .16, sinE)
    night = 1 - smooth(-.1, .08, sinE)
    sunCol.set(0xffa860).lerp(tmp.set(0xfff3e2), smooth(.08, .5, sinE))
    sun.color.copy(sunCol)
    sun.intensity = 3.1 * up
    // the cruise's deep night: little moon, a dark sky, only the cars' lights and the windows
    const dn = deep * night
    moon.intensity = .7 * night * (1 - .85 * dn)
    hemi.color.set(0xcfe6ff).lerp(tmp.set(0x33457a), night)
    hemi.groundColor.set(0x5d6b3a).lerp(tmp.set(0xa9b4bf), winterK).lerp(tmp.set(0x0e1622), night)
    hemi.intensity = lerp(.95, .45, night) * (1 - .8 * dn)
    scene.environmentIntensity = lerp(.5, .14, night) * (1 - .85 * dn)
    if (lv) lv.scene.environmentIntensity = scene.environmentIntensity
    const dusk = (1 - Math.abs(smooth(-.1, .3, sinE) * 2 - 1)) * (1 - night * .6)
    bg.copy(C_DAY).lerp(C_NIGHT, night).lerp(C_DUSK, dusk * .35).lerp(C_DEEP, dn * .85)
    scene.fog.color.copy(bg)
    // what the water reflects at low angles: the sky, as bright as it is
    waterSky.value.copy(bg).lerp(hemi.color, .5).multiplyScalar(hemi.intensity * .9)
    stars.material.opacity = smooth(.3, 1, night)
    stars.visible = stars.material.opacity > .01
    for (const m of windowMats) m.emissiveIntensity = night * 1.15
    for (const [m, d, n] of NIGHT_MATS) m.emissiveIntensity = lerp(d, n, night)
    lightTint.setRGB(1, 1, 1).lerp(tmp.setRGB(.32, .38, .55), night).lerp(tmp.setRGB(.16, .19, .3), dn)
    emit.setLight(lightTint)
    lv?.emit.setLight(lightTint)
  }
  applyTime()

  // ---------- picking ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  // the road tools (roadtool.js), while they are open: they have the map's clicks
  let roadEd = null
  let hover = null, mouse = null, down = null, dev = false
  const pickables = () => where === 'lovisa' ? lv.pickables() : [bales.mesh, sites.golden, ...vehicles.all, ...sites.dcs, ...sites.towers, sites.hq, sites.depotObj, sites.schaktObj, sites.stromObj, sites.biltemaObj, sites.benkkuObj, sites.gupiObj, sites.gupiLow, sites.snigelObj, sites.rinkObj, sites.swimObj, sites.footballObj, sites.stationGroup, sites.borgaStGroup, sites.krepStGroup, sites.airport.sock.visible && sites.airport.group.visible ? sites.airport.done : null, towns.kungsObj].filter(o => o && o.visible !== false)
  function pick(x, y) {
    const r = renderer.domElement.getBoundingClientRect()
    ndc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1)
    ray.setFromCamera(ndc, camera)
    // the raycaster also hits hidden meshes (an unbuilt stage, a sunk house): take the nearest one that is shown
    const shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true }
    const hit = ray.intersectObjects(pickables(), true).find(h => shown(h.object))
    if (!hit) return null
    if (hit.object === bales.mesh) return { kind: 'bale', index: hit.instanceId, point: hit.point }
    let o = hit.object
    while (o && !o.userData.kind) o = o.parent
    if (!o) {
      if (sites.airport.sock.visible) { let p = hit.object; while (p) { if (p === sites.airport.done) return { kind: 'airport', obj: p, point: hit.point }; p = p.parent } }
      return null
    }
    return { kind: o.userData.kind, obj: o, point: hit.point }
  }
  // (debug mode: the background car whose middle is nearest the point on the screen, within 18 px)
  const _cp = new THREE.Vector3()
  function carNear(x, y) {
    const r = renderer.domElement.getBoundingClientRect()
    let best = null, bd = 18
    for (const c of vehicles.carsOn()) {
      _cp.set(c.x, c.y + 1, c.z).project(camera)
      if (_cp.z > 1) continue
      const d = Math.hypot(r.left + (_cp.x + 1) / 2 * r.width - x, r.top + (1 - _cp.y) / 2 * r.height - y)
      if (d < bd) { bd = d; best = c }
    }
    return best
  }
  // debug mode: the junction whose K label (or middle) is near the screen point (x, y), or null; label: only by its label
  function junctionNear(x, y, label = false) {
    const r = renderer.domElement.getBoundingClientRect()
    let best = null, bd = label ? 16 : 22
    for (const n of named) for (const dy of label ? [18] : [18, 0]) {
      _cp.set(n.x, Math.max(0, L.height(n.x, n.z)) + dy, n.z).project(camera)
      if (_cp.z > 1) continue
      // (the label stands just above the point: its middle about 8 px higher)
      const d = Math.hypot(r.left + (_cp.x + 1) / 2 * r.width - x, r.top + (1 - _cp.y) / 2 * r.height - (dy ? 8 : 0) - y)
      if (d < bd) { bd = d; best = n }
    }
    return best
  }
  function followJunction(n) {
    crossProxy.userData.junction = n
    crossProxy.position.set(n.x, Math.max(0, L.height(n.x, n.z)), n.z)
    startFollow(crossProxy)
  }
  // (the stand-in where its car is; hidden once the car has left the road, so following it ends)
  function moveProxy() {
    const c = carProxy.userData.car
    carProxy.visible = !!(c && dbg.on && vehicles.debugInfo(carProxy))
    if (carProxy.visible) carProxy.position.set(c.x, c.y, c.z)
  }
  for (const t of sites.towers) t.userData.kind = 'krep'
  for (const [obj, kind] of [[sites.depotObj, 'depot'], [sites.schaktObj, 'schakt'], [sites.stromObj, 'strom'], [sites.biltemaObj, 'biltema'], [sites.benkkuObj, 'benkku'], [sites.gupiObj, 'gupi'], [sites.gupiLow, 'gupi'], [sites.snigelObj, 'snigel'], [sites.rinkObj, 'rink'], [sites.swimObj, 'swim'], [sites.footballObj, 'football'], [sites.stationGroup, 'station'], [sites.borgaStGroup, 'borgaSt'], [sites.krepStGroup, 'krepSt'], [towns.kungsObj, 'kungsporten']]) obj.userData.kind = kind
  const el = renderer.domElement
  // (developer mode: B shows or hides the collision boxes, but not while typing in a field)
  addEventListener('keydown', e => { if (dev && (e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) vehicles.showBoxes() })
  el.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() } })
  el.addEventListener('pointermove', e => { mouse = { x: e.clientX, y: e.clientY }; overlay.moveTip(e.clientX, e.clientY) })
  el.addEventListener('pointerleave', () => { mouse = null; overlay.tip(null); el.style.cursor = '' })
  el.addEventListener('pointerup', e => {
    if (roadEd) return // the road editor has the clicks
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || performance.now() - down.t > 600 || e.button !== 0) return
    let h = pick(e.clientX, e.clientY)
    // (debug mode: a background car near the click, unless one of the player's vehicles was hit: follow it)
    // (or a junction: its K label first, then a car, then near the junction's middle: follow the junction)
    if (dbg.on && where === 'main' && !e.shiftKey && !FOLLOW_KINDS.includes(h?.kind)) {
      const j = junctionNear(e.clientX, e.clientY, true)
      if (j) { followJunction(j); return }
      const c = carNear(e.clientX, e.clientY)
      if (c) { carProxy.userData.car = c; moveProxy(); startFollow(carProxy); return }
      const j2 = !h && junctionNear(e.clientX, e.clientY)
      if (j2) { followJunction(j2); return }
    }
    if (!h) return
    // (developer mode: shift-click one of the player's trucks to send it back to its depot, a bus to the bus station
    // and on to another line, to clear a jam)
    if (dev && e.shiftKey && h.obj && where === 'main') {
      const did = vehicles.sendHome(h.obj)
      if (did) { const p = h.obj.position; overlay.pop({ x: p.x, y: p.y + 5, z: p.z }, did === 'station' ? 'Till busstationen' : 'Hem till depån'); return }
    }
    if (h.kind === 'bale') {
      bales.hit(h.index)
      const p = bales.spots[h.index]
      const text = hooks.onBale?.()
      if (text) overlay.pop({ x: p.x, y: p.y + 2, z: p.z }, text)
      emit.burst(p.x, p.y + 2.5, p.z, 6, { color: 0xd9c77b, size: 1, grow: 1, life: .8, rise: 4, speed: 5, alpha: .9 })
    } else if (h.kind === 'golden') {
      const pos = sites.takeGolden()
      const text = hooks.onGolden?.()
      if (pos && text) overlay.pop(pos, text, 'big gold')
    } else if (h.kind === 'borgaSt') {
      // Lovisa opens with p_lovisa (game.js lovisaOpen)
      if (lovisaOk()) travel('lovisa')
      else { const p = h.obj.position; overlay.pop({ x: p.x, y: p.y + 8, z: p.z }, 'Östbanan går inte till Lovisa än') }
    }
    else if (h.kind === 'lovisaSt') travel('main')
    else if (FOLLOW_KINDS.includes(h.kind)) startFollow(h.obj)
    else {
      const p = focusOf(h.obj)
      flyTo(view(p.x, p.z, 150, .85, 0), 2.4, where)
    }
  })
  // where a clicked place is: the middle of its shown meshes, not its own position (Tolkis bollplan, Gupi's hut and
  // Valkom's harbour and tip are groups at the origin with their parts placed on the map)
  const focusBox = new THREE.Box3(), partBox = new THREE.Box3()
  function focusOf(o) {
    focusBox.makeEmpty()
    o.updateWorldMatrix(true, true)
    o.traverseVisible(m => {
      if (!m.isMesh) return
      if (m.isInstancedMesh) { if (!m.count) return; m.computeBoundingBox(); partBox.copy(m.boundingBox) }
      else { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); partBox.copy(m.geometry.boundingBox) }
      focusBox.union(partBox.applyMatrix4(m.matrixWorld))
    })
    return focusBox.isEmpty() ? o.getWorldPosition(new THREE.Vector3()) : focusBox.getCenter(new THREE.Vector3())
  }
  el.addEventListener('dblclick', e => {
    const r = el.getBoundingClientRect()
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1)
    ray.setFromCamera(ndc, camera)
    const hit = ray.intersectObject((where === 'lovisa' ? lv.terrain : terrain).terrain)[0]
    if (hit) { const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)); flyTo({ target: hit.point.toArray(), dist: Math.max(70, sph.radius * .45), phi: sph.phi, theta: sph.theta }, 1.2, where) }
  })
  // the compass: grabbed before the map controls see the press (capture phase), dragged and thrown (tabletop.js)
  let tossing = null
  const tossRay = e => {
    const r = el.getBoundingClientRect()
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1)
    ray.setFromCamera(ndc, camera)
    return ray
  }
  container.addEventListener('pointerdown', e => {
    if (e.target !== el || e.button !== 0 || tossing != null || where !== 'main' || !tabletop.grab(tossRay(e))) return
    e.stopPropagation(); e.preventDefault()
    tossing = e.pointerId; down = null
    el.style.cursor = 'grabbing'; overlay.tip(null)
  }, true)
  addEventListener('pointermove', e => { if (e.pointerId === tossing) tabletop.drag(tossRay(e)) })
  const letGo = e => { if (e.pointerId !== tossing) return; tossing = null; tabletop.release(); el.style.cursor = '' }
  addEventListener('pointerup', letGo)
  addEventListener('pointercancel', letGo)
  function updateHover() {
    if (!mouse || tossing != null) return
    if (roadEd) { el.style.cursor = 'crosshair'; overlay.tip(null); return }
    {
      const r = el.getBoundingClientRect()
      ndc.set((mouse.x - r.left) / r.width * 2 - 1, -(mouse.y - r.top) / r.height * 2 + 1)
      ray.setFromCamera(ndc, camera)
      if (where === 'main' && tabletop.hit(ray)) { hover = 'kompass'; el.style.cursor = 'grab'; overlay.tip(hooks.tip?.('kompass') || null, mouse.x, mouse.y); return }
    }
    const h = pick(mouse.x, mouse.y)
    const key = h ? h.kind + (h.index ?? '') + (h.obj?.id ?? '') : null
    el.style.cursor = h ? 'pointer' : ''
    if (!h) { overlay.tip(null); hover = null; return }
    hover = key
    overlay.tip(hooks.tip?.(h.kind, h) || null, mouse.x, mouse.y)
  }

  // ---------- state sync ----------
  const state = { dc: 0, rail: false, railP: 0, station: false, air: null, end: null }
  let frozen = false, endAnim = null
  let railAnim = null
  const shown = {}
  function sync(G) {
    const had = new Set(vehicles.all)
    vehicles.tractors.set(G.traktor)
    vehicles.tractors.setTurbo(!!G.turbo)
    vehicles.trucks.set(G.lastbil)
    vehicles.hax.pave(G.haxPaved); infra.pave(G.haxPaved); infra.haulRoads(G.done || []); infra.tips(!!G.grus)
    vehicles.dumpers.set(G.dumper || 0); vehicles.dumpers.sponsors(G.jok || [], G.jokBust); vehicles.dumpers.mode(G.dumpMode || 'work')
    vehicles.buses.set(G.buss)
    vehicles.ville.set(G.ville, G.villeTrip)
    if (G.rail && !state.rail) {
      state.rail = true
      if (G.animate && !reduce) { railAnim = { t: 0, dur: 7 }; flyTo(view(520, 190, 820, .78, 0), 2.6) }
      else state.railP = 1
    }
    if (!G.rail) { state.rail = false; state.railP = 0 }
    vehicles.trains.set(state.railP >= 1 ? G.tag : 0, 3)
    vehicles.trains.setFreight(G.freight || 0)
    // a vehicle just bought: go and follow it, if it is the first of its kind on the map, or wears Jokerit's sticker
    if (G.animate && autoFollow && where === 'main') {
      const kinds = new Set([...had].map(o => o.userData.kind))
      const nu = vehicles.all.filter(o => !had.has(o) && FOLLOW_KINDS.includes(o.userData.kind))
      const o = nu.find(o => o.userData.jokerit) ?? nu.find(o => !kinds.has(o.userData.kind))
      if (o) followTo(o)
    }
    // the airport, stage by stage: go and watch each one being built
    if ((G.airLevel || 0) !== (state.airLevel || 0) && G.air !== 'done' && G.air !== 'building') {
      sites.airLevel(G.airLevel || 0, G.animate && !reduce, AIR_ANIM)
      if ((G.airLevel || 0) > (state.airLevel || 0) && G.animate && !reduce) flyTo(view(AIR.x, AIR.y - 20, 330, .88, 0), 2.4)
    }
    // the forest on the plot: felled tree by tree when the first step is bought, gone once the earthworks start
    if (airForest) {
      if (G.airCut && !state.airCut) {
        if (G.animate && !reduce) { felling = 0; flyTo(view(AIR.x, AIR.y - 20, 300, .88, 0), 2.4) } else airForest.setCut(1)
      }
      if (!G.airCut) { felling = null; airForest.setCut(0) }
      airForest.hide((G.airLevel || 0) >= 1 || G.air === 'done')
      infra.cutRoad?.('r19', 'r20', (G.airLevel || 0) >= 1 || G.air === 'done')
      // Biltema's own road (r13) only once Biltema is built
      infra.showRoad?.('r13', !!G.biltema)
      state.airCut = G.airCut
    }
    state.airLevel = G.airLevel || 0
    if (G.station && !state.station) overlay.label('station', 'Tjusterby C', SITES.station[0], SITES.station[1] + 14)
    if (!G.station) overlay.unlabel('station')
    if (!G.air) overlay.unlabel('air')
    state.station = G.station
    sites.sync({
      dc: G.dc, railProgress: state.railP, railPlan: G.railPlan, airPlan: G.airPlan, air: G.air, station: G.station && state.railP >= 1,
      depot: G.depot, flood: G.flood, grav: G.grav, kross: G.kross, strom: G.strom, biltema: G.biltema, benkku: G.benkku, gupi: G.gupi, lax: G.lax, damm: G.damm, schakt: G.grav > 0, rink: G.rink, swim: G.swim, busStops: G.busStops, krepSt: G.krepSt, ang: G.ang, blockade: G.blockade, police: G.police, krep: G.krep, hq: G.hq, animate: G.animate,
    })
    // the sea rises in Hammars; the first time, the camera goes to have a look
    // the road into Hammars goes under too: cut off at the Gammelbacka road, the rest gone
    infra.cutRoad?.('r21', 'r22', !!G.flood, true)
    if (!!G.flood !== flood.on) {
      flood.set(G.flood, !G.animate || reduce)
      if (G.flood && G.animate && !reduce) flyTo(view(HAMMARS[0], HAMMARS[1] + 6, 240, .8, 0), 2.6)
    }
    // the blockade: have a look when it starts
    if (G.blockade && !state.blockade && G.animate && !reduce) flyTo(view(268, 322, 170, .9, .35), 2.4)
    state.blockade = G.blockade
    if (G.police && !state.police && G.animate) flyTo(view(SITES.manor[0] - 6, SITES.manor[1] + 10, 120, .9, 0), 2.4)
    state.police = G.police
    // Kreppelby: go and watch each skyscraper go up; with all four it is a metropolis, and labelled like one
    if ((G.krep || 0) > (state.krep || 0) && G.animate && !reduce) { const v = view(KREPPELBY[0], KREPPELBY[1], 330, 1.08, 0); v.target[1] += 28; flyTo(v, 2.6) }
    if ((G.krep >= 4) !== (state.krep >= 4)) {
      if (G.krep >= 4) overlay.label('krepbig', 'Metropolen Kreppelby', KREPPELBY[0] - 10, KREPPELBY[1] + 44, 'big')
      else overlay.unlabel('krepbig')
    }
    state.krep = G.krep || 0
    if (G.hq && !state.hq && G.animate && !reduce) flyTo(view(KREPPELBY[0], KREPPELBY[1], 200, .9, 0), 2.4)
    state.hq = !!G.hq
    if (G.air === 'done' && state.air !== 'done') { sites.setAirport(2); vehicles.plane.show(true); overlay.label('air', 'Helsingfors-Tjusterby flygplats', AIR.x, AIR.y - 70, 'big') }
    if (!G.air && state.air) { sites.setAirport(0); vehicles.plane.show(false) }
    state.air = G.air
    for (const k of ['depot', 'schakt', 'biltema', 'rink', 'swim', 'station', 'busStops', 'krepSt']) {
      const on = k === 'schakt' ? G.grav > 0 : G[k]
      if (on && shown[k] === false && G.animate) {
        const p = { depot: SITES.depot, schakt: SITES.schakt, biltema: SITES.biltema, rink: SITES.rink, swim: SITES.swim, station: SITES.station, busStops: L.stops.busA?.Q ?? SITES.busA, krepSt: SITES.krepSt }[k]
        sites.beacon(p[0], p[1])
        if (!reduce) flyTo(view(p[0], p[1], 210, .88, 0), 2.2)
      }
      shown[k] = !!on
    }
    // GEM-1: the paperclip front, frozen traffic once the board is gone, the end
    const gst = G.gem ?? null
    if (gst !== gem.stage) {
      gem.set(gst, !G.animate || reduce)
      if (gst == null) vehicles.unstick()
      const v = gst === -1 ? [DC_SPOTS[0][0], DC_SPOTS[0][1] - 10, 330] : STAGE_VIEW[gst]
      if (v && G.animate && !reduce) flyTo(view(v[0], v[1], v[2], gst >= 4 ? .8 : .88, 0), 2.6)
    }
    frozen = gst != null && gst >= 5
    container.classList.toggle('gemworld', frozen)
    if (G.end === 'done') { gem.show(true); sites.sinkDCs(1) }
    if (!G.end && state.end) { gem.show(false); endAnim = null }
    state.end = G.end
    if (G.dc > state.dc && G.animate) { const [x, z] = DC_SPOTS[Math.min(G.dc, DC_SPOTS.length) - 1]; sites.beacon(x, z, 0x3ee08f) }
    state.dc = G.dc
    // Lovisa runs the same trains; without Östbanan (a new game) there is no way there, and the player comes home
    lastG = G
    lv?.sync(G, railDone())
    if (where === 'lovisa' && !lovisaOk()) travel('main', true)
  }

  // ---------- travel between the boards ----------
  // Lights, stars and the sky go with the player to the scene on show; the camera keeps a view for each board.
  let lastG = null, travelling = null
  const railDone = () => !!lastG?.rail && state.railP >= 1
  const lovisaOk = () => railDone() && !!lastG?.lovisa?.open
  const views = {}
  const fade = document.createElement('div')
  fade.className = 'mapfade'
  fade.innerHTML = '<p role="status"></p>'
  container.append(fade)
  // Lovisa from the town's side, the station across the tracks
  const lovisaView = () => view(600, 140, 330, .92, 0)
  function travel(to, now = false) {
    if (to === where) return Promise.resolve()
    if (travelling) return travelling
    travelling = (async () => {
      const say = t => { fade.firstChild.textContent = t }
      say(to === 'lovisa' ? 'Tåget går till Lovisa…' : 'Tåget går till Borgå…')
      if (!now) hooks.onTravel?.(to)
      fade.classList.add('on')
      if (!reduce && !now) await new Promise(r => setTimeout(r, 450))
      if (to === 'lovisa' && !lv) {
        const { buildLovisa } = await import('./lovisa.js')
        lv = await buildLovisa(container, { quality, reduce, winter: winter.on, step, progress: say, hooks })
        lv.scene.background = bg; lv.scene.fog = scene.fog; lv.scene.environment = scene.environment
        lv.emit.setScale(pxScale)
        applyTable()
        if (lastG) lv.sync(lastG, railDone())
      }
      views[where] = { target: controls.target.clone(), pos: camera.position.clone() }
      fly = cine = null
      if (follow) { follow = null; hooks.onFollow?.(null) }
      where = to
      const sc = to === 'lovisa' ? lv.scene : scene
      sc.add(hemi, sun, sun.target, moon, moon.target, stars)
      overlay.show(to === 'main'); lv?.overlay.show(to === 'lovisa')
      snowSpot(to === 'main')
      const v = views[to]
      if (v) { controls.target.copy(v.target); camera.position.copy(v.pos); controls.update() } else setView(lovisaView())
      hover = null
      hooks.onMap?.(to)
      fade.classList.remove('on')
      travelling = null
    })()
    return travelling
  }

  // ---------- loop ----------
  let last = performance.now(), t = 0, wt = 0, frames = 0, hoverAcc = 0, patchAcc = 0, fpsT = performance.now()
  function frame(now) {
    const dt = Math.min(.1, (now - last) / 1000)
    last = now
    t += dt
    if (!sameCover(cover, coverTo)) { cover = easeCover(cover, coverTo, dt, reduce).cover; frameView() }
    if (cruiseNight && performance.now() / 1000 > cruiseNight) cruiseNight = 0
    // (the clock stands still once everything has become paperclips)
    if (!frozen) tod = stepTod(tod, timeMode, dt, { cruise: !!cruiseNight, reduce }).tod
    // the seasons' cycle: the snow comes and goes (winter.js eases it)
    if (seasonMode === 'cycle' && !frozen) yearT += dt
    { const w = winterAt(seasonMode, yearT); if (w !== winter.on) { winter.set(w); lv?.winter.set(w) } }
    {
      const to = cruiseNight ? 1 : 0
      if (deep !== to) deep = reduce ? to : clamp(deep + Math.sign(to - deep) * dt * .35, 0, 1)
    }
    renderer.info.reset()
    applyTime()
    // world time stops when everything has become paperclips
    if (!frozen) wt += dt
    wind.value = wt
    patchAcc += dt
    updateLotClips()
    if (patchAcc > 1.5) { patchAcc = 0; layer(scene); snowifyScene(scene); gemifyScene(scene) }
    gem.update(dt, reduce)
    flood.update(wt, frozen ? 0 : dt, reduce, winterK > .5)
    if (endAnim) { endAnim.t += dt; sites.sinkDCs(smooth(.5, 3.5, endAnim.t)) }
    if (railAnim) {
      railAnim.t += dt
      state.railP = Math.min(1, railAnim.t / railAnim.dur)
      rail.show(state.railP)
      const f = rail.frontAt(state.railP)
      if (Math.random() < dt * 30) emit.puff(f.x, f.y + 1, f.z, { color: 0xa88a62, size: 4, grow: 10, life: 1.8, rise: 2, drift: 3 })
      if (state.railP >= 1) { railAnim = null; hooks.onRailDone?.() }
    }
    // only the board on show is animated: the fleets run on the world clock, so they are where they should be on the
    // way back, and the background traffic waits where it was. The main board's sites keep their timers (parties,
    // beacons) going while the player is away.
    // the ripples and foam on both boards' water
    if (!reduce && !frozen) waterTime.value = wt
    if (where === 'lovisa') lv.update(t, wt, frozen ? 0 : dt, night, reduce)
    else {
      vehicles.update(wt, frozen ? 0 : dt, reduce, gem.stage != null ? inGem : null, night)
      bales.update(dt)
      terrain.update(t)
      tabletop.setIce(winterK)
      tabletop.update(t)
      towns.ref.update(wt, night, gem.stage != null && gem.stage >= 3, reduce, winterK)
      if (!reduce && !frozen) { boats(wt, gem.stage != null ? inGem : null); gulls(wt) }
      fishing.update(wt, winterK, night, reduce || frozen, gem.stage != null && inGem(FISH_SPOT.x, FISH_SPOT.z))
      emit.update(dt, reduce)
    }
    sites.update(t, dt, night, reduce, winterK)
    // debug mode: the followed vehicle's state, its way ahead, the marks
    if (dbg.on) {
      if (carProxy.userData.car) moveProxy()
      selInfo = follow === crossProxy ? crossInfo(crossProxy.userData.junction) : follow && where === 'main' ? vehicles.debugInfo(follow) : null
      // (its reason as its queue's head has it: debug.js settle, from the log's last sample)
      if (selInfo?.why) { const h = tlog.heldNow.find(h => h.id === selInfo.id); if (h) selInfo = { ...selInfo, why: h.why, head: h.head ?? null, loop: !!h.loop } }
      dbg.update(dt, selInfo)
      // (zoomed in: every vehicle near what the camera looks at wears its id, red while held, magenta when stuck)
      if ((tagT += dt) >= .1) { tagT = 0; drawTags() }
      // the log, twice a second: who is held up where and why, and who drove through or took the way
      if ((logT += dt) >= .5 && !frozen) {
        nameJunctions()
        tlog.sample(t, logT, vehicles.debugList().map(logItem))
        for (const [type, id, i] of vehicles.debugEvents()) tlog.note(t, type, { id, kind: i?.kind ?? null, why: i?.why ?? null, node: i ? junctionOf(i.next, i.x, i.z)?.id ?? null : null, x: i ? Math.round(i.x) : null, z: i ? Math.round(i.z) : null })
        logT = 0
      }
    }
    hindharMan?.update(wt, night, reduce)
    if (felling != null && airForest) { felling = Math.min(1, felling + dt / 7); airForest.setCut(felling); if (felling >= 1) felling = null }
    // camera: a scripted camera (cinematic) overrides flights and following
    orbitFollow(!!(follow || fly?.then))
    if (cine) { fly = follow = null; setView(cine(dt)) } else if (fly) {
      fly.t += dt
      if (fly.then) fly.then.getWorldPosition(fly.to.target)
      const k = easeInOut(Math.min(1, fly.t / fly.dur))
      controls.target.lerpVectors(fly.from.target, fly.to.target, k)
      camera.position.setFromSpherical(new THREE.Spherical(lerp(fly.from.dist, fly.to.dist, k), lerp(fly.from.phi, fly.to.phi, k), lerp(fly.from.theta, fly.to.theta, k))).add(controls.target)
      if (fly.t >= fly.dur) { const o = fly.then; fly = null; if (o?.parent && o.visible !== false) startFollow(o) }
    } else if (follow) {
      if (!follow.parent || follow.visible === false && follow.userData.kind !== 'tag') { follow = null; hooks.onFollow?.(null) }
      else {
        const p = new THREE.Vector3(); follow.getWorldPosition(p)
        const d = p.sub(controls.target).multiplyScalar(Math.min(1, dt * 4))
        controls.target.add(d); camera.position.add(d)
      }
    }
    controls.target.x = clamp(controls.target.x, BOARD.x0 - 60, BOARD.x1 + 60)
    controls.target.z = clamp(controls.target.z, BOARD.z0 - 60, BOARD.z1 + 60)
    controls.update()
    // the camera shudders while the paperclip front spreads
    const quake = reduce ? 0 : gem.shake, shakeOff = new THREE.Vector3()
    if (quake > .02) {
      const k = quake * camera.position.distanceTo(controls.target) * .0035
      shakeOff.set((Math.random() - .5) * k, (Math.random() - .5) * k, (Math.random() - .5) * k)
      camera.position.add(shakeOff)
    }
    stars.position.copy(camera.position)
    // both boards' seasons ease along (they share the snow), the one on show last
    const camD = camera.position.distanceTo(controls.target)
    if (where === 'lovisa') { winter.update(dt, camera, camD, pxScale, night, gem.stage != null && gem.stage >= 4); winterK = lv.winter.update(dt, camera, camD, pxScale, night) }
    else { lv?.winter.update(dt, camera, camD, pxScale, night); winterK = winter.update(dt, camera, camD, pxScale, night, gem.stage != null && gem.stage >= 4) }
    // (api.noRender: the dev tools' fast-forward, the world updating without being drawn)
    if (!api.noRender) renderer.render(where === 'lovisa' ? lv.scene : scene, camera)
    camera.position.sub(shakeOff)
    ;(where === 'lovisa' ? lv.overlay : overlay).update(camera, W, H, dt)
    hoverAcc += dt
    if (hoverAcc > .08) { hoverAcc = 0; updateHover() }
    frames++
    if (now - fpsT > 2000) { api.fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)

  // ---------- the road tools ----------
  // the point on the board on show under the pointer: [x, z], or null off it
  const groundAt = (x, y) => {
    const r = el.getBoundingClientRect()
    ndc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1)
    ray.setFromCamera(ndc, camera)
    const hit = ray.intersectObject((where === 'lovisa' ? lv.terrain : terrain).terrain)[0]
    return hit ? [hit.point.x, hit.point.z] : null
  }
  // opens the tools on the board on show; on: roadtool.js's hooks (act: a change made, for main.js to save)
  function openRoads(on) {
    closeRoads()
    follow = null; fly = null; hooks.onFollow?.(null)
    const B = where === 'lovisa' ? { scene: lv.scene, L: lv.L, infra: lv.infra, vehicles: lv.vehicles, terrain: lv.terrain } : { scene, L, infra, vehicles, terrain }
    roadEd = createRoadTool({ scene: B.scene, camera, el, container, controls, ground: groundAt, board: B }, on)
    roadEd.board = B.L.map.id
    return roadEd
  }
  function closeRoads() { roadEd?.dispose(); roadEd = null }

  const api = {
    openRoads,
    closeRoads,
    get roadEditor() { return roadEd },
    debugRoutes: () => infra.routes,
    // the road network on the board on show (its land, and the road layer)
    debugRoads: () => where === 'lovisa' ? { L: lv.L, infra: lv.infra } : { L, infra },
    debugVehicles: () => vehicles,
    sync,
    setView,
    screen(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera), r = el.getBoundingClientRect(); return { x: r.left + (v.x * .5 + .5) * r.width, y: r.top + (-v.y * .5 + .5) * r.height } },
    debugBale(i) { const p = bales.spots[i]; return { x: p.x, y: p.y + 1.4, z: p.z } },
    debugVehicle(k) { const o = vehicles.all.find(o => o.userData.kind === k && o.visible); if (!o) return null; const p = new THREE.Vector3(); o.getWorldPosition(p); return { x: p.x, y: p.y + 1.5, z: p.z } },
    debugLoops() {
      const out = [], o = [0, 0, 0]
      const check = (name, P) => {
        if (!P?.side || !P.laneAt) return
        let prev = null, pd = null
        for (let s = 0; s <= P.len; s += .5) {
          P.side(s, P.laneAt(s), o); const q = [o[0], o[2]]
          if (prev) { const d = [q[0] - prev[0], q[1] - prev[1]], l = Math.hypot(...d); if (l > 1e-3) { if (pd && d[0] * pd[0] + d[1] * pd[1] < -.2 * l * Math.hypot(...pd)) out.push([name, Math.round(s), q.map(Math.round), P.ids?.[P.index(s)]]); pd = d } }
          prev = q
        }
      }
      for (const [k, v] of Object.entries(infra.routes)) {
        const list = Array.isArray(v) ? v : v?.len ? [v] : typeof v === 'object' && v ? Object.values(v) : []
        list.forEach((P, i) => check(k + i, P))
      }
      return out.slice(0, 60)
    },
    debugAll(k = 'dumper') { return vehicles.all.filter(o => o.userData.kind === k && o.visible).map(o => [Math.round(o.position.x), Math.round(o.position.z)]) },
    fps: 0,
    debug: import.meta.env.DEV ? { L, infra, terrain: terrain.terrain, THREE } : null,
    get info() { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures } },
    pop: (pos, text, cls) => overlay.pop(pos, text, cls),
    home: () => flyTo(home(), 1.8, where),
    // a place on the main map (a golden bale): from Lovisa the player is taken home first
    flyTo: async (x, z, dist, phi, theta) => { await travel('main'); flyTo(view(x, z, dist, phi, theta)) },
    // go to the other board: 'main' or 'lovisa'
    travel: to => travel(to),
    get where() { return where },
    // Pedro sabotages Jokerit's dump truck i (game.js decides it): it burns where it is, and the camera goes to look
    // a Laxfest in Saxby, by the rapids below Strömsberg
    laxfest() {
      sites.party(28, SITES.laxfest, 'lax')
      sites.beacon(...SITES.laxfest, 0xe9b8a8)
      if (!reduce) flyTo(view(SITES.laxfest[0] - 12, SITES.laxfest[1], 110, .85, .3), 2)
    },
    // Kreppelby's night cruise: night falls, and old cars cruise Jackarbyvägen past the towers for dur seconds
    cruise(dur) {
      vehicles.cruise.go(dur)
      cruiseNight = performance.now() / 1000 + dur
      sites.beacon(...KREPPELBY, 0xff5fa8)
      if (autoFollow) eventAt(vehicles.cruise.list[0], 70)
      else if (!reduce) flyTo(view(990, -6, 120, .95, .45), 2.5)
    },
    // Albert sabotages Lovisa's power station and the data centre: the camera goes to Lovisa to watch it burn
    async albert() {
      await travel('lovisa')
      lv.sync(lastG, railDone())
      flyTo(view(lv.SITES.dc[0] + 20, lv.SITES.dc[1] + 40, 260, .9, .5), 2.6, 'lovisa')
    },
    benkkuFall: () => { sites.benkkuFall(); if (!reduce) flyTo(view(SITES.benkku[0], SITES.benkku[1], 80, .85, .3), 2) },
    // a gravel run to Hax, and the truck breaking down on the way
    haxGo: dur => { vehicles.hax.go(dur); if (autoFollow) eventAt(vehicles.hax.obj) },
    haxBreak: () => { if (vehicles.hax.break()) eventAt(vehicles.hax.obj) },
    jokeritCrash: i => eventAt(vehicles.dumpers.destroy(i)),
    // the follow chip's arrows: the next (dir 1) or previous (-1) type of vehicle on this board
    followCycle,
    setAutoFollow(on) { autoFollow = !!on },
    stopFollow() { follow = null; if (fly) fly.then = null },
    // day, night or the cycle (daytime.js TIME_MODES)
    setTime(mode) { if (TIME_MODES.includes(mode)) timeMode = mode },
    // debug mode's stress test: k times the fleets' caps and the road cars (main.js draws the world again after)
    setStress(k) { vehicles.setStress(k) },
    // summer, winter or the cycle (daytime.js SEASONS)
    setSeason(mode) { if (!SEASONS.includes(mode)) return; seasonMode = mode; const w = winterAt(mode, yearT); winter.set(w); lv?.winter.set(w) },
    // where the compass is (for checking from the console)
    compassAt: () => tabletop.object.position.toArray().map(v => +v.toFixed(1)),
    dropCompass: (x, z) => tabletop.drop(x, z),
    setTheme,
    // the px of the canvas the UI covers on each side ({ left, top, right, bottom }): the camera eases to frame the rest,
    // or jumps there with `now` (the first layout)
    setCover(c, now = false) { coverTo = { ...c }; if (now) { cover = { ...c }; frameView() } },
    // graphics quality: resolution and shadows change now; terrain detail, snowfall and stars only on the next load
    // developer mode on or off (main.js DEV): shift-click sends a vehicle home, B shows the collision boxes
    setDev(on) { dev = !!on; if (!dev) vehicles.showBoxes(false) },
    // debug mode (main.js, src/debug.js): the collision boxes on while it is on
    setDebug(on) {
      vehicles.showBoxes(!!on); dbg.set(on); vehicles.debugLog(on)
      if (on && !dbg.logging) { dbg.logging = true; tlog.clear(); namedOf = null; nameJunctions() }
      if (!on) { dbg.logging = false; for (const n of named) overlay.unlabel('dbg' + n.id) }
      if (!on) { selInfo = null; carProxy.userData.car = null; carProxy.visible = false; overlay.tags([]); tagsOn = false; if (follow === carProxy || follow === crossProxy) { follow = null; hooks.onFollow?.(null) } }
    },
    // a snapshot for debug mode's readout (debugLines): the frame rate, the background cars on the road, and each of the
    // player's fleets on the road and how many of them have stood or crawled for more than `held` s
    debugStats(held = 10) {
      const fleet = F => {
        const on = (F?.list ?? []).filter(v => v.obj?.visible && !v.parked)
        return { n: on.length, held: on.filter(v => (v.slow || 0) > held).length }
      }
      return {
        fps: api.fps,
        cars: vehicles.cars.filter(c => c.on).length,
        fleets: { Tankbilar: fleet(vehicles.trucks), Bussar: fleet(vehicles.buses), Dumprar: fleet(vehicles.dumpers), Sopbilar: fleet(vehicles.sopbil) },
        // what the vehicles held up now are waiting for (reason code -> how many), and the one followed
        held: settleRows(vehicles.debugHeld()).reduce((a, h) => { a[h[3]] = (a[h[3]] || 0) + 1; return a }, {}),
        sel: selInfo?.cross ? selInfo : selInfo && { ...selInfo, way: undefined, next: undefined, junction: jName(junctionOf(selInfo.next, selInfo.state === 'moving' && !selInfo.why ? null : selInfo.x, selInfo.z)) },
        // the junctions with the most held near them since the log started, and how long it has run
        hot: tlog.hotspots(3).map(h => ({ ...h, name: named.find(n => n.id === h.node)?.name ?? '' })),
        span: tlog.span,
      }
    },
    // debug mode's traffic log as a file's contents (src/debuglog.js exportLog: readme, ids, hotspots, events, samples);
    // meta: anything to add to its meta (main.js: the game's state)
    // details: what the person saw, in their own words (main.js asks before saving)
    debugLog(meta = {}, details = null) {
      nameJunctions()
      const vs = vehicles.debugList(true).map(i => ({ id: i.id, kind: i.kind, state: i.state, why: i.why ?? null, for: Math.round(i.wt || 0), route: i.route ?? null, goal: i.goal ?? null, junction: junctionOf(i.next, null)?.id ?? null, x: Math.round(i.x), z: Math.round(i.z), roads: i.roads }))
      const count = k => vs.filter(v => v.kind === k).length
      const followedAt = selInfo && !selInfo.cross ? junctionOf(selInfo.next, selInfo.x, selInfo.z) : null
      const followed = !selInfo ? null : selInfo.cross
        ? { junction: selInfo.id, name: selInfo.name, kind: selInfo.kind, lights: selInfo.lights ?? null, held: selInfo.held }
        : { id: selInfo.id, name: selInfo.name, why: selInfo.why ?? null, route: selInfo.route ?? null, goal: selInfo.goal ?? null, junction: jName(followedAt), x: Math.round(selInfo.x), z: Math.round(selInfo.z) }
      return exportLog(tlog, {
        meta: { saved: new Date().toISOString(), board: where, cars: count('bil'), tankers: count('lastbil'), buses: count('buss'), dumpers: count('dumper'), rubbish: count('sopbil'), time: timeMode, tod: +tod.toFixed(3), season: seasonMode, winter: winter.on, ...meta },
        junctions: named, routes: routeList(), vehicles: vs, reasons: Object.fromEntries(Object.entries(REASONS).map(([k, [t]]) => [k, t])),
        details: details == null ? null : { text: details, followed, camera: controls.target.toArray().map(v => Math.round(v)) },
        // (only what is blocked goes in the file, and the junctions in focus: the one followed, or the one followed vehicle
        // is at, and the one the camera looks at)
        focus: [selInfo?.cross ? selInfo.id : followedAt?.id, nearestNode(named, controls.target.x, controls.target.z, 60)?.id].filter(Boolean),
      })
    },
    debugLogClear() { tlog.clear() },
    // (for scripts: the stress tests) every junction's numbers since the log started, with its name and kind, all the
    // events kept and the samples
    debugReport() {
      nameJunctions()
      return { span: tlog.span, nodes: tlog.hotspots(Infinity).map(h => ({ ...h, name: named.find(n => n.id === h.node)?.name ?? '', kind: named.find(n => n.id === h.node)?.kind ?? '' })), events: tlog.events, samples: tlog.samples, junctions: named.map(n => ({ id: n.id, name: n.name, kind: n.kind, x: Math.round(n.x), z: Math.round(n.z) })) }
    },
    // a picture of the map as it is on screen, for the traffic log (main.js saves it beside the log): the view rendered
    // now, with the labels over it (HTML: the vehicles' ids and the junctions' K tags in debug mode, the place names)
    // drawn in, at most maxW wide; a JPEG data URL
    debugShot(maxW = 1600) {
      const cv = renderer.domElement
      renderer.render(where === 'lovisa' ? lv.scene : scene, camera)
      const k = Math.min(1, maxW / cv.width), out = document.createElement('canvas')
      out.width = Math.round(cv.width * k); out.height = Math.round(cv.height * k)
      const g = out.getContext('2d')
      g.drawImage(cv, 0, 0, out.width, out.height)
      const r = cv.getBoundingClientRect(), sx = out.width / r.width, sy = out.height / r.height
      const box = b => [(b.left - r.left) * sx, (b.top - r.top) * sy, b.width * sx, b.height * sy]
      const range = document.createRange()
      for (const el of container.querySelectorAll('.ovl .lb3')) {
        const cs = getComputedStyle(el), b = el.getBoundingClientRect()
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .1 || b.right < r.left || b.left > r.right || b.bottom < r.top || b.top > r.bottom) continue
        g.globalAlpha = +cs.opacity
        // (a tag's box: its background, rounded)
        if (!/rgba\(.*, 0\)|transparent/.test(cs.backgroundColor)) {
          const [x, y, w, h] = box(b)
          g.fillStyle = cs.backgroundColor; g.beginPath(); g.roundRect(x, y, w, h, 3 * sy); g.fill()
        }
        // each piece of text where the page put it, in its element's font and colour, with a soft halo like its shadow
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          if (!t.textContent.trim()) continue
          range.selectNodeContents(t)
          const tb = range.getBoundingClientRect(), ts = getComputedStyle(t.parentElement), [x, y, w, h] = box(tb)
          g.font = `${ts.fontStyle} ${ts.fontWeight} ${parseFloat(ts.fontSize) * sy}px ${ts.fontFamily}`
          g.textBaseline = 'middle'; g.textAlign = 'left'
          const sh = ts.textShadow.match(/rgba?\([^)]*\)/)
          g.shadowColor = sh ? sh[0] : 'transparent'; g.shadowBlur = sh ? 4 * sy : 0
          g.fillStyle = ts.color; g.fillText(t.textContent.trim(), x + (w - g.measureText(t.textContent.trim()).width) / 2, y + h / 2)
          g.shadowBlur = 0; g.shadowColor = 'transparent'
        }
        g.globalAlpha = 1
      }
      return out.toDataURL('image/jpeg', .85)
    },
    showBoxes: on => vehicles.showBoxes(on),
    setQuality(q) {
      const hi = q === 'high', s = hi ? 4096 : 2048
      renderer.setPixelRatio(Math.min(devicePixelRatio, hi ? 2 : 1))
      resize()
      stars.material.size = 3.2 * renderer.getPixelRatio()
      if (sun.shadow.mapSize.x !== s) { sun.shadow.mapSize.set(s, s); sun.shadow.map?.dispose(); sun.shadow.map = null }
    },
    // what the camera hears (listen.js), with the eased night and winter so the sound crossfades with the light
    hear(dc) {
      const r = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), l = Math.hypot(r.x, r.z) || 1, p = camera.position
      const out = (where === 'lovisa' ? lv.listen : listen)(controls.target.x, controls.target.z, p.distanceTo(controls.target), r.x / l, r.z / l, [p.x, p.y, p.z], where === 'lovisa' ? 0 : dc)
      out.night = night; out.winter = winterK
      return out
    },
    // for scripted footage: fn(dt) returns a view { target, dist, phi, theta } every frame; null hands the camera back
    cinematic(fn) { cine = fn },
    setTimeOfDay(v) { tod = v },
    get night() { return night },
    async kuvert() {
      const p = await sites.envelope()
      return p
    },
    party() {
      sites.party()
      sites.beacon(...SITES.party, 0xff7a5c)
    },
    // a lobster dinner with the council at the town hall
    dinner() { sites.beacon(...SITES.townhall, 0xe4b45c) },
    spawnGolden() { return sites.spawnGolden() },
    get hasGolden() { return !!sites.golden },
    async buildAirport() {
      await travel('main', true)
      flyTo(view(AIR.x, AIR.y - 20, 330, .88, 0), 2.4)
      await sites.buildAirport(reduce ? .3 : 7)
      vehicles.plane.show(true)
      overlay.label('air', 'Helsingfors-Tjusterby flygplats', AIR.x, AIR.y - 70, 'big')
      state.air = 'done'
      if (!reduce) { follow = vehicles.plane.obj; hooks.onFollow?.('flyg') }
    },
    // the bad ending: the camera pulls back, the data centres sink and a giant paperclip rises
    async endGem() {
      await travel('main', true)
      follow = null; hooks.onFollow?.(null)
      flyTo(view(DC_SPOTS[0][0], DC_SPOTS[0][1] + 10, 520, .92, 0), 2.4)
      endAnim = { t: 0 }
      gem.rise(reduce ? .1 : 5.5)
      return new Promise(res => setTimeout(res, reduce ? 300 : 6500))
    },
    project(id) {
      const job = infra.routes.jobs[id]
      // once the terminal is going up, the airport needs no more gravel: the trucks drive there only while it is built
      if (job) vehicles.dumpers.job(job, id === 'p_air3' || id === 'p_air4' ? AIR_ANIM : JOB_TIME)
      if (id === 'p_ostbanan') return
      const at = {
        p_lastbil: SITES.depot, p_kross: SITES.schakt, p_strom: SITES.strom, p_biltema: SITES.biltema, p_benkku: SITES.benkku, p_gupi: SITES.tele, p_damm: SITES.damm, p_haxvag: [392, 34], p_hockey: SITES.rink, p_varme: SITES.swim, p_station: SITES.station, p_buss: SITES.busA, p_press: TJ, p_turbo: TJ,
        p_googol: DC_SPOTS[0], p_marbella: SITES.townhall, p_styrelse: SITES.townhall, p_lobby: SITES.townhall, p_pendel: SITES.station, p_kiosk: SITES.station, p_arskort: SITES.station,
        p_ensilage: TJ, p_plog: SITES.depot, p_nattbuss: SITES.busSt, p_godstag: SITES.station, p_dubbel: SITES.station, p_snabb: SITES.station,
        p_bastu: SITES.townhall, p_kylning: DC_SPOTS[0], p_val: SITES.townhall, p_hk: KREPPELBY, p_krepst: SITES.krepSt,
        p_air0: [AIR.x, AIR.y], p_air1: [AIR.x, AIR.y], p_air2: [AIR.x, AIR.y], p_air3: [AIR.x, AIR.y - 58], p_air4: [AIR.x + 58, AIR.y - 64],
      }[id]
      if (at) sites.beacon(at[0], at[1])
    },
  }
  return api
}
