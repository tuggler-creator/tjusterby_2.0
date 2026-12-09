// The shape of the land: distance fields, heights, fields and sites. No three.js here.
// buildLand(M) works on a map definition: MAIN (Tjusterby, Borgå and Sköldvik, below) or LOVISA (src/data-lovisa.js).
// Both are boards of the same size (BOARD), each in its own frame.
import { WATER, FARM, RIVER_DEFS, RAIL, E18, ROADS, BORGA, REF, AIR, SOUNDS, KREPPELBY, SIGNS, LABELS, KULLO_RAMPS, KUNGSPORTEN_RAMPS } from '../data.js'
import { BOARD, rng, makeNoise, clamp, lerp, smooth, sampleCurve, clipToBoard, inPoly, crossings, dLine } from './geo.js'
import { shapeRoads, levelRoads } from './roadnet.js'

// ---------- sites (map units) ----------
export const DC_SPOTS = [[385, 95, .3], [350, 50, -.2], [372, 2, .5], [105, 375, .1], [120, 585, -.4], [40, 520, .2], [758, 116, -.1], [930, 250, .4], [780, 420, -.3]]
// TJ: the middle of Tjusterby (bales, tractors, press beacons)
export const TJ = [296, 204]
export const SITES = {
  station: [282, 246], depot: [212, 455],
  // Box Schakt: the excavators' yard and gravel pit in Box, by the E18 towards Helsingfors
  schakt: [-44, 470],
  // where Box Schakt's dump trucks turn round: the old Helsingfors road by Tjusterby C (a point on r0, not a pad)
  dumpSite: [331, 265],
  // Strömsbergs kraftverk in Saxby, on the east bank of Borgå å: the fish ladder (p_strom)
  strom: [512, -16], rink: [262, 182], party: [268, 214], swim: [684, 128],
  busA: [322, 182], busB: [614, 110], townhall: [600, 66], cathedral: [626, 80], manor: [288, 158],
  // Borgå station on Östbanan; its building faces the town to the north
  borgaSt: [700, 150],
  // the big SKÖLDVIK OLJERAFFINADERI sign by the Sköldvik road, across it from the tip
  refSign: [240, 510],
  // the bar at the end of the road into Hammars, facing barFace (where the road ends), and its big screen on the shore,
  // facing the bar (sites.js; both go under with Hammars, see flood.js)
  bar: [551.5, 287.3], barFace: [557.2, 281.4], barScreen: [564, 277],
  // Kungsporten (Kuninkaanportti): the shopping area where the E18 meets Kungsvägen, west of Borgå
  // (kungsA: its angle, the stores at the back and the car park towards the E18)
  kungsporten: [443.6, 153.6], kungsA: .697,
  // the Snigel petrol station between Mäntsälävägen and the E18, north-east of the big Kungsporten roundabout, its
  // forecourt facing Mäntsälävägen (snigelFace: its angle), its road (r23) in off the roundabout
  snigel: [494.92, 93.62], snigelFace: -2.157,
  // Hax Bil & Plåt, the car workshop at the end of the Hax road (r12), facing back along it (haxGarageA): no use but for
  // the road cars that drive in to have their cars seen to (HAX_GARAGE)
  haxGarage: [352.2, 27.65], haxGarageA: -.197,
  // Biltema (p_biltema), just west of Kungsporten and turned as it is (biltemaA), its car park towards the E18: the
  // dump truck drivers' coffee break
  biltema: [407.9, 173.5], biltemaA: .697,
  // the Benkku statue (p_benkku) in Vårberga
  benkku: [716, 130],
  // Borgå busstation, where the buses turn round: a lot beside Lovisavägen (r4) just out of town (BUS_ST)
  busSt: [671.6, 54.1],
  // Teleberget, Hammars' highest point (MAIN.hills): Radio Gupi's mast on top (p_gupi). It stands above the sea when
  // Hammars sinks (flood.js), an island with a mast on it
  tele: [537, 251],
  // Radio Gupi's hut, down on the flat at Teleberget's north foot by the Gammelbacka road (a cable up to the mast),
  // its front towards the junction (gupiHutA)
  gupiHut: [531, 228], gupiHutA: -2.84,
  // the Laxfest in Saxby, by Borgå å below Strömsberg; and Googol's dam across the river there (p_damm)
  laxfest: [531, -6], damm: [489, -16],
  // Kreppelby station on Östbanan, south of the line (Jackarbyvägen runs close by on the north side)
  krepSt: [1025, 28],
  // Tolkis bollplan: two football pitches sharing a sideline west of Tolkisvägen, north of the reedy ponds (as in real
  // life), their goal ends towards and away from the road (footballA). Always there; people play on them on summer days
  football: [[425, 321.5], [414, 340.5]], footballMid: [419.5, 331], footballA: 1.05 + Math.PI / 2,
}
// Kullo åkeri's lot, east of the depot: sites.js draws it, infra.js parks each tanker in a bay of its own. In the
// depot's frame (DEPOT_A, as the building is turned; depotAt gives the world point): `bays` drive-through bays side
// by side down z, `w` apart from z0, nose east (x from x[0] to x[1]). A tanker comes in from the Sköldvik road up the
// rear aisle (x = rear), pulls forward into its bay, and leaves by the front aisle (front), back along the south one
// (z = south) and out at x = out. slab: the asphalt [x0, x1, z0, z1]
export const DEPOT_A = -.4
export const DEPOT_LOT = { bays: 14, w: 3.6, z0: 18.1, x: [19.5, 31.5], rear: 15.5, front: 35.5, south: 23.5, out: 20.5, slab: [12, 39.5, -31.5, 26.5] }
export const depotAt = (lx, lz) => {
  const [x, z] = SITES.depot, c = Math.cos(DEPOT_A), s = Math.sin(DEPOT_A)
  return [x + lx * c + lz * s, z - lx * s + lz * c]
}
// the Snigel petrol station (sites.js snigel(), turned snigelFace; snigelAt gives the world point), in its own frame: the
// shop at the back (-z), the canopy in the middle, r23 coming in at the front (+z). The tankers that deliver there
// (infra.js routes.lastbil) come in off r23 along the front (lane `inZ`) and down beside the forecourt to park at `park`,
// facing -z, beside the tank lids (`lids`); after unloading they drive on forward round a wide loop on the lot to the west
// (`round`: its middle and radius, away from the lids; the trailer follows the tractor round it), back along the front
// (lane `outZ`) and out the way they came. lot: the one lot round the forecourt, west of it and along its front
// (short of the off-ramp from Borgå, ramp7, along its -z side) [x0, x1, z0, z1]; vents: where the tanks' vent pipes stand. The raggare's meetups (SNIGEL_MEET) park along the
// lot's west edge
export const SNIGEL_TANK = {
  park: [-17, 0], lids: [[-13.6, 1], [-13.6, 2.3]], vents: [-14.7, -4], round: { c: [-27.5, .4], r: 10.5 }, inZ: 17, outZ: 14,
  lot: [-50, 14, -11.5, 20],
}
// The bus stop in Tjusterby on Kungsvägen: the road a little wider for a stretch on either side (a map's `stops`:
// [road, a point by it]), a bay for each way with a shelter behind it. The buses pull into the bay, stand there off the
// road while the cars go by, and pull out again. buildLand shapes it (L.stops), sites.js lays its asphalt and shelters
export const BUS_STOP = { busA: ['r1', [336, 205]] }
// Borgå busstation (SITES.busSt, turned BUS_ST_A; busStAt gives the world point), in its own frame: x along Lovisavägen
// (r4) to the north-east, z out towards it (its middle at z = road). The buses (infra.js routes.buss) turn left off r4
// into the lot (`inn`), stop at the platform (`stop`, facing +x, the platform on their right), then drive on past it and
// round to the right, out by the lot's far end (`outt`) and right onto r4. slab: the asphalt [x0, x1, z0, z1]; platform: [x0, x1, z0, z1]
export const BUS_ST_A = .976
export const BUS_ST = {
  road: 14, slab: [-28, 22, -8, 11.5], platform: [-6, 10, 1.9, 4.6],
  inn: [[-21, 14], [-18, 12.4], [-15, 8.5], [-12, 4], [-9, 1], [-5, 0], [5, 0]],
  // out: on from the stop past the platform's end and round to the right, out by the lot's far end onto Lovisavägen
  stop: [5, 0],
  outt: [[5, 0], [9, 0], [12.5, .1], [15.6, 1], [17.9, 3], [19, 5.6], [19, 8.2], [17.9, 10.6], [15.6, 12.2], [12.5, 12.8], [9, 12.9]],
}
export const busStAt = (lx, lz) => {
  const [x, z] = SITES.busSt, c = Math.cos(BUS_ST_A), s = Math.sin(BUS_ST_A)
  return [x + lx * c + lz * s, z - lx * s + lz * c]
}
// the bay: BAY_W wider than the road for BAY_L either side of the stop, tapering back to the road's edge over BAY_T
// more; the buses keep BAY_LANE out from the road's middle in it, and stop BAY_AT past the stop's middle
export const BAY = { W: 3.6, L: 9, T: 9, LANE: 4.4, AT: 2 }
export const snigelAt = (lx, lz) => {
  const [x, z] = SITES.snigel, c = Math.cos(SITES.snigelFace), s = Math.sin(SITES.snigelFace)
  return [x + lx * c + lz * s, z - lx * s + lz * c]
}
// Box Schakt's yard (sites.js schakt(), turned SCHAKT_A; schaktAt gives the world point), in its own frame: r0 runs along
// z = 34. slab: the gravel [x0, x1, z0, z1]. The dump trucks' home is the loading spot (home), where the loader (at
// `loader`, digging from the heap at `heap`) fills each one; they come in and out by the gate (x = gate) and queue
// inside it. When the drivers have had enough (dumpState 'tired') each parks in a bay of its own on the east side: from
// home along z = cross to the aisle (x = aisle), down it and nose east into the bay (to x = bayX), `bays` of them `w`
// apart down z from z0
export const SCHAKT_A = .5
export const SCHAKT_YARD = { slab: [-17, 29.5, -13, 22.5], home: [2, 6], gate: 2, loader: [-7.5, 4], heap: [-13.5, 5], cross: 10.5, aisle: 14.5, bayX: 22.5, bays: 10, w: 3.3, z0: 19, dock: [[9.5, 14.5], 20] }
export const schaktAt = (lx, lz) => {
  const [x, z] = SITES.schakt, c = Math.cos(SCHAKT_A), s = Math.sin(SCHAKT_A)
  return [x + lx * c + lz * s, z - lx * s + lz * c]
}
// The dump trucks' haul tracks off the road to the big building sites (infra.js routes.jobs): from where they leave the
// road to HAUL_SHORT short of the site, for each project with one. A dirt road is laid along each once its project is
// bought (infra.haulRoads); the forest keeps clear of them from the start (L.haulD)
export const HAUL_SHORT = 14
const AIR_OFF = [176, 87], DC_OFF = [368, 139]
export const HAULS = {
  p_air1: [AIR_OFF, [AIR.x, AIR.y]], p_air2: [AIR_OFF, [AIR.x, AIR.y]], p_air3: [AIR_OFF, [AIR.x, AIR.y - 58]], p_air4: [AIR_OFF, [AIR.x + 58, AIR.y - 64]],
  p_kylning: [DC_OFF, DC_SPOTS[0]],
}
// Where the dump trucks tip when they drive out without a building site to go to (infra.js routes.dumpers): from a point
// on the road along a dirt spur to its end, where they turn round and tip onto the pile TIP_PILE further on (sites.js
// tipPiles: brown earth, grey gravel while a väglag's order is being driven)
export const TIP_PILE = 6.5
// TIP_SPEC: [road, a point by it, a point on the side the spur goes off to, the spur's length with the pile]. The spur
// leaves the road at a right angle from its edge: TIPS[k] = [where it leaves the road, the far end], worked out from the
// shaped road (tipsOn, in buildLand); until then from the road as drawn in data.js, near enough for keeping it clear.
// Borgå's off r0, Tjusterby's off Kungsvägen past the bus stop, Sköldvik's off the Sköldvik road, Hindhår's off
// Hindhårsvägen (r10) west of the village, into the wood north of it
export const TIP_SPEC = {
  borga: ['r0', [590, 128.8], [589, 114], 15], tjusterby: ['r1', [331, 181], [348, 183], 17],
  skoldvik: ['r2', [224, 499], [205, 498], 18], hindhar: ['r10', [143, 105], [143, 90], 16],
}
const spurOn = (line, w, [, at, to, len]) => {
  let best = null
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], c = line[i + 1], dx = c[0] - a[0], dz = c[1] - a[1], l2 = dx * dx + dz * dz || 1
    const t = clamp(((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / l2, 0, 1), q = [a[0] + dx * t, a[1] + dz * t], d = Math.hypot(at[0] - q[0], at[1] - q[1])
    if (!best || d < best.d) best = { d, q, t: [dx / Math.sqrt(l2), dz / Math.sqrt(l2)] }
  }
  const { q, t } = best, side = Math.sign((to[0] - q[0]) * -t[1] + (to[1] - q[1]) * t[0]) || 1, n = [-t[1] * side, t[0] * side]
  const A = [q[0] + n[0] * w / 2, q[1] + n[1] * w / 2]
  return [A, [A[0] + n[0] * len, A[1] + n[1] * len]]
}
export const TIPS = Object.fromEntries(Object.entries(TIP_SPEC).map(([k, sp]) => [k, spurOn(ROADS[sp[0]], 5, sp)]))
const tipsOn = roads => { for (const [k, sp] of Object.entries(TIP_SPEC)) { const r = roads.find(q => q.id === sp[0]); if (r) TIPS[k] = spurOn(r.line, r.w, sp) } }
export const tipEnd = ([a, b]) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [lerp(b[0], a[0], TIP_PILE / d), lerp(b[1], a[1], TIP_PILE / d)] }
export const haulEnd = ([a, b]) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [lerp(b[0], a[0], HAUL_SHORT / d), lerp(b[1], a[1], HAUL_SHORT / d)] }
const AR = -AIR.a * Math.PI / 180
export const runwayLocal = (x, z) => {
  const c = Math.cos(AR), s = Math.sin(AR), dx = x - AIR.x, dz = z - AIR.y
  return [dx * c - dz * s, dx * s + dz * c]
}
export const fromRunway = (u, v) => {
  const c = Math.cos(-AR), s = Math.sin(-AR)
  return [AIR.x + u * c - v * s, AIR.y + u * s + v * c]
}

// The main map. A map definition holds its geography (WATER, FARM, RIVER_DEFS, E18, ROADS, RAIL, SOUNDS, SIGNS,
// LABELS) and what the builders need to know about it:
//   oneRoad: pairs of roads that are one road in two pieces (they run straight through their junction)
//   overCross: the roads the E18 goes over on a viaduct of its own
//   pads: [x, z, radius, blend, { at, y, nolift, station, keep }?] flattened for things built on them (at height y, or at the height at
//     `at`, default the middle; nolift: no lift for rail crossings inside it; station: a station's, where the railway
//     stays level; rect: [half width, half depth, angle], a rectangle flattened instead of the circle (radius unused);
//     keep: [half width, half depth, angle], the rectangle trees and houses keep out of (default rect, or the circle)
//   air: the airport's runway (flattened), interchange: the E18's ramps (one or a list of { road, ramps, ... } or
//     { ring, ... }: see roadnet.js interchange), or none
//   built: { polys, circles: [x, z, r], rects: [x0, z0, x1, z1] } where no fields or forest go
//   paved: [polygon, fill] painted on the ground; plots: the polygon dotted with garden plots; greens: [x, z, rx, ry]
//   woods: [x, z, r] dense forest placed by hand; clear: [x, z, r] kept free of trees (big signs); home: [x, z] the
//     middle of things (tractors work near it)
//   plaque: [title, subtitle] on the frame's brass plaque; id: 'main' or 'lovisa'
//   roundabouts: { at: [x, z], ro, ri, arms, reach } drawn over a junction (infra.js); arms: the roads that meet there,
//     the cars on them go round it one way (right-hand traffic: anticlockwise seen from above); a road that is an arm
//     of two is a straight link between them; reach: how far out from the ring the arms turn in (roadnet ringArms)
//   lights: [[through road, other road]]: traffic lights at the junction where the two meet (lights.js)
// a point in the frame of something at p turned by a (as three.js's rotation.y), lx across and lz forward
export const along = (p, a, lx, lz) => [p[0] + lx * Math.cos(a) + lz * Math.sin(a), p[1] - lx * Math.sin(a) + lz * Math.cos(a)]
const barA = Math.atan2(SITES.barFace[0] - SITES.bar[0], SITES.barFace[1] - SITES.bar[1])
// Car parks the road cars drive into (the map's `parks`; traffic.js): each at the dead end of `road`, in a frame of its own
// (at(lx, lz): the world point), its way in along -x from `edge`. `free`: the bays the road cars use, plan(bay): their
// way, as poses [lx, lz, hx, hz] (where, and which way the car's nose points): `inn` to where it stops, `back` (or null)
// where it backs out to, `out` on to where it drives off; T: [shortest, longest] stay; trim: how far short of the road's
// end the way leaves the road. rowPlan: a row of bays beside an aisle along x (in at aisle - 1.25, out at aisle + 1.45),
// a car noses into the bay at bx (facing -z if nose is 1), backs out to the west and drives back east
export const rowPlan = ({ edge, aisle, row, nose, bx }) => ({
  inn: [[edge - 2, aisle - 1.25, -1, 0], [bx + 4.2, aisle - 1.25, -1, 0], [bx, row - nose * .2, 0, -nose]],
  back: [[bx - 3.6, aisle + 1.45, 1, 0]],
  out: [[edge - 2, aisle + 1.45, 1, 0]],
})
// Kungsporten's car park (towns.js draws it, in the site's frame: SITES.kungsporten turned kungsA): two rows of bays,
// [row centre, bays, which way a car nosed in faces], BAY wide and DEEP from x X0, the aisle between them (aisle: its
// middle) where the way in (r14) comes in. The back row's `free` bays are left empty for the road cars that come in
// to park (traffic.js; bays whose way out clears the lamp posts and the lot's end)
export const KUNGS_LOT = {
  BAY: 2.7, DEEP: 5, X0: -20, rows: [[-.1, 13, 1], [11.4, 11, -1]], free: [3, 5, 6, 9, 10], aisle: 5.65, edge: 17, road: 'r14', T: [15, 40],
  at: (lx, lz) => along(SITES.kungsporten, SITES.kungsA, lx, lz),
  plan: k => rowPlan({ edge: 17, aisle: 5.65, row: -.1, nose: 1, bx: -20 + (k + .5) * 2.7 }),
  // the front row's bays kept for the raggare's meetups (KUNGS_MEET; their way in and out clears the lamp posts)
  meet: [2, 3, 6, 7, 10],
}
// The raggare's meetups (vehicles.js): they park side by side in the front row's `meet` bays, nosed in towards the road,
// in from the aisle's near lane, back out across it and away along its far lane (traffic.js toLot)
export const KUNGS_MEET = {
  road: 'r14', at: KUNGS_LOT.at, bays: KUNGS_LOT.meet,
  plan: k => {
    const bx = KUNGS_LOT.X0 + (k + .5) * KUNGS_LOT.BAY, a = KUNGS_LOT.aisle, row = KUNGS_LOT.rows[1][0]
    return { inn: [[15, a - 1.25, -1, 0], [bx + 4.2, a - 1.25, -1, 0], [bx, row + .2, 0, 1]], back: [[bx - 3.6, a + 1.45, 1, 0]], out: [[15, a + 1.45, 1, 0]] }
  },
}
// The raggare's meetups at Snigel: side by side along the lot's west edge (SNIGEL_TANK.lot), nosed in to the west, in
// past the canopy and along behind it (lane z 10.5), down the aisle (x -43), and out backing towards the north, along the
// aisle and the front (the tankers' out lane) back to r23. bays: their middles along z
export const SNIGEL_MEET = {
  road: 'r23', trim: 6, at: (lx, lz) => snigelAt(lx, lz), bays: [0, 1, 2, 3, 4], Z: [-7.6, -4.8, -2, .8, 3.6],
  plan: k => {
    const bz = SNIGEL_MEET.Z[k]
    return {
      inn: [[7.6, 7.35, -1, 0], [-7.6, 7.35, -1, 0], [-12, 10.5, -1, 0], [-38, 10.5, -1, 0], [-43, bz + 4.6, 0, -1], [-47.2, bz, -1, 0]],
      back: [[-43, bz - 3.2, 0, 1]],
      out: [[-43, 10, 0, 1], [-38.5, 14, 1, 0], [4, 14, 1, 0]],
    }
  },
}
// Snigel's pumps (sites.js snigel(), its frame): two islands along x (at z ISLANDS), a pump at each end of each side, and
// three lanes past them (LANES); r23 comes in from +x level with them. A car leaves r23 short of its end, drives down its
// lane, stops at the pumps (x 0.6), drives on, round in front of the canopy and back out onto r23
export const SNIGEL_PUMPS = {
  ISLANDS: [.9, 5.1], LANES: [-1.35, 3, 7.35], road: 'r23', free: [0, 1, 2], trim: 6, T: [8, 18],
  at: (lx, lz) => snigelAt(lx, lz),
  plan: k => {
    const z = SNIGEL_PUMPS.LANES[k]
    return { inn: [[7.6, z, -1, 0], [.6, z, -1, 0]], back: null, out: [[-7.6, z, -1, 0], [-6, 9.4, 1, 0], [8.6, 9.4, 1, 0]] }
  },
}
// Hax Bil & Plåt (SITES.haxGarage, sites.js haxGarage()): the workshop along the back (z -9 to -3), three doors in it at
// DOORS, a car nosing in at each to be seen to; r12 comes in at x 12, z 0
export const HAX_GARAGE = {
  DOORS: [-6.5, -1.5, 3.5], road: 'r12', free: [0, 1, 2], T: [25, 60],
  at: (lx, lz) => along(SITES.haxGarage, SITES.haxGarageA, lx, lz),
  plan: k => rowPlan({ edge: 12, aisle: 2, row: -3.4, nose: 1, bx: HAX_GARAGE.DOORS[k] }),
}

export const MAIN = {
  // car parks the road cars drive into and park in (traffic.js)
  parks: [KUNGS_LOT, SNIGEL_PUMPS, HAX_GARAGE],
  id: 'main', WATER, FARM, RIVER_DEFS, E18, ROADS, RAIL, SOUNDS, SIGNS, LABELS,
  oneRoad: [['r1', 'r10'], ['r19', 'r20'], ['r21', 'r22']],
  overCross: ['r0', 'r4', 'r9'],
  overShort: { r9: { h: 4.5, r0: 10, r1: 40 } },
  // Östbanan goes into a tunnel just past Tjusterby C and comes back up before its bridge at Gammelbacka: x of where
  // it starts down its cutting, the two mouths, and where it is back on the ground; depth at the mouths
  tunnel: { x: [300, 330, 436, 466], depth: 9 },
  // its bridges over the road at Gammelbacka (r7) and at Vårberga (r3): piers at their two ends only
  railEndPiers: [[532, 201], [649, 162]],
  // hills of the map's own, [x, z, radius, height] (on top of the terrain's): Kokonbacken, between Östbanan and the
  // water south of Borgå
  hills: [[612, 205, 30, 12], [...SITES.tele, 19, 14]],
  // the Sköldvik road crosses the E18 at Kullo on a bridge, the E18 on the ground (see the interchange)
  roadOver: [{ id: 'r2', under: 'e18', h: 5.2, r0: 10.5, r1: 17.5 }],
  // the roads that would cross over Östbanan (none: it goes over every road on a viaduct of its own, by Ölstens over
  // the E18, its bridge over the old Helsinki road, the old road, Svartsån and the 1541 in one)
  railUnder: [],
  // roads drawn from a map over what the simplified coast has as water: the ground under them is land
  onLand: ['r16', 'r17', 'r18'],
  // Kungsporten: the big roundabout (Mäntsälävägen, Västra Mannerheimleden, the way in to Snigel and the link) and,
  // west of it, the small one (the link, Kungsvägen, the way in to the car park and Biltema's road)
  // a turning circle at the end of the Sköldvik road, by the refinery's gate
  turnarounds: [{ id: 'r2', r: 6 }],
  roundabouts: [
    { at: [480, 122], ro: 9.5, ri: 4.4, arms: ['r6', 'r9', 'r23', 'r24'] },
    { at: [470.6, 141.3], ro: 6, ri: 2.4, reach: 7, arms: ['r24', 'r1', 'r14', 'r13'] },
  ],
  stops: BUS_STOP,
  // traffic lights (lights.js) at the big junctions, each [the road through it, the other road]: the old Helsinki road
  // where Kungsvägen (r1), the Sköldvik road (r2), Västra Mannerheimleden (r9), r7 and r3 meet it, and Kungsvägen where
  // r10 leaves it
  lights: [['r0', 'r1'], ['r0', 'r2'], ['r0', 'r9'], ['r0', 'r7'], ['r0', 'r3'], ['r1', 'r10']],
  pads: [
    // the Kullo interchange, flat all round so the ramps meet the Sköldvik road on level ground (before the depot's
    // pad, which wins where they overlap)
    [179, 421, 58, 30, { nolift: true }],
    [480, 122, 12, 10], [470.6, 141.3, 8, 8],
    // the bar in Hammars and the small car park in front of it, as big as the bar (sites.js), all flat; its screen
    [...along(SITES.bar, barA, 0, 3.75), 6, 6, { at: SITES.bar, rect: [5.6, 7.9, barA] }], [...SITES.barScreen, 5, 4],
    ...DC_SPOTS.map(([x, z]) => [x, z, 22, 24]),
    ...['station', 'borgaSt', 'krepSt'].map(k => [...SITES[k], 16, 18, { station: true }]),
    ...['depot', 'rink', 'party', 'swim'].map(k => [...SITES[k], 16, 18]),
    // Box Schakt's yard and its parking bays (SCHAKT_YARD), level with the yard's middle
    [...schaktAt(6.2, 4.7), 27, 8, { at: SITES.schakt, keep: [24, 18.5, SCHAKT_A] }],
    [...SITES.strom, 9, 8],
    // Kullo åkeri's shed and lot, all flat and level with the depot (DEPOT_LOT)
    [...depotAt(13, -2), 33, 10, { at: SITES.depot, rect: [27.5, 31.5, DEPOT_A] }],
    // the big stores and their car parks, flat all over (rect, turned with them): Biltema's (33 by 32), as high as the
    // E18's side of its car park (y), and with no lift for the E18's crossing over Östbanan to the south; Kungsporten's
    // stores and car park; Snigel's forecourt (28 by 24)
    [...along(SITES.kungsporten, SITES.kungsA, -1.25, .45), 23, 10, { at: SITES.kungsporten, rect: [19.25, 14.45, SITES.kungsA] }],
    // (after Kungsporten: where the two meet, Biltema's thin car park keeps its ground flat and Kungsporten's deep one
    // shows its side)
    [...along(SITES.biltema, SITES.biltemaA, 1.6, 4), 25, 8, { y: 4.8, nolift: true, rect: [17.6, 17, SITES.biltemaA] }],
    // (Snigel's forecourt and the lot west of it and along its front, SNIGEL_TANK, level with the forecourt)
    [...snigelAt(-18, 4.25), 17, 10, { at: SITES.snigel, rect: [33, 15.75, SITES.snigelFace] }],
    // Hax Bil & Plåt's yard
    [...SITES.haxGarage, 15, 8, { rect: [14, 10, SITES.haxGarageA] }],
    [...SITES.benkku, 7, 8],
    // the dump trucks' tip sites: kept clear, spur and pile (TIPS)
    ...Object.values(TIPS).map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, 0, { keep: [Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + 4, 7, Math.atan2(a[1] - b[1], b[0] - a[0])] }]),
    // Borgå busstation: not flattened (its lot lies on the gentle slope), only kept clear
    [...busStAt(-3, 1.75), 0, 0, { keep: [25, 10.5, BUS_ST_A] }],
    // the top of Teleberget, flat for Radio Gupi's mast, and the flat at its foot for the station's hut
    [...SITES.tele, 4.5, 10, { keep: [6, 6, 0] }],
    [...SITES.gupiHut, 5, 5, { rect: [5.5, 3.8, SITES.gupiHutA] }],
    // one pad under both pitches, so they lie level with each other on the slope
    [...SITES.footballMid, 29, 10, { keep: [19, 27, SITES.footballA] }],
    // Kreppelby's skyscrapers
    [...KREPPELBY, 24, 14],
    // the Laxfest in Saxby
    [...SITES.laxfest, 8, 8],
  ],
  air: AIR,
  interchange: [
    { road: 'r2', ramps: KULLO_RAMPS, order: ['ramp1', 'ramp2', 'ramp4', 'ramp3'] },
    { road: 'r9', ramps: KUNGSPORTEN_RAMPS.east, on: ['ramp5'], taper: 16, along: 6 },
    { ring: 0, from: 'r9', ramps: KUNGSPORTEN_RAMPS.west, on: ['ramp8'], taper: 16, along: 6, clear: 3 },
  ],
  built: { polys: [BORGA, REF], circles: [[...KREPPELBY, 30]], rects: [[TJ[0] - 50, TJ[1] - 54, TJ[0] + 40, TJ[1] + 36]] },
  paved: [[BORGA, 'rgba(206,199,180,.92)'], [REF, 'rgba(196,200,193,.95)']], plots: BORGA,
  // Tjusterby's village green and yards
  greens: [[TJ[0] + 4, TJ[1], 46, 30]],
  // the forest west of Tolkis bollplan, between the pitches and Borgå å
  woods: [[394, 318, 16], [390, 338, 18], [400, 356, 14], [408, 300, 14]],
  clear: [[...SITES.refSign, 14]], home: TJ,
  plaque: ['TJUSTERBY TYCOON', 'Skala 1:35 000'],
}

// ---------- distance fields ----------
const G = 4, X0 = BOARD.x0 - 16, Z0 = BOARD.z0 - 16
// the roads and the ground beside them: a road's surface stands ROAD_UP over the ground it is levelled from (groundY);
// the ground under it and for ROAD_MARGIN units out from its edges lies ROAD_UNDER under its surface, easing back to
// the natural ground over the next ROAD_EASE units (height(); infra.js tucks a lip under each edge, down into it)
export const ROAD_UP = .14, ROAD_UNDER = .1, ROAD_MARGIN = 2, ROAD_EASE = 7
// a road into a car park: how far on past its edge it runs, and how far under its top it ends
const LOT_IN = 1.2, LOT_UNDER = 0
const GX = Math.ceil((BOARD.x1 - BOARD.x0 + 32) / G) + 1, GZ = Math.ceil((BOARD.z1 - BOARD.z0 + 32) / G) + 1

function field(init) { return new Float32Array(GX * GZ).fill(init) }
function stamp(F, pts, radius, offset = 0) {
  const rc = Math.ceil(radius / G)
  for (const [x, z] of pts) {
    const ci = Math.round((x - X0) / G), cj = Math.round((z - Z0) / G)
    for (let j = Math.max(0, cj - rc); j <= Math.min(GZ - 1, cj + rc); j++) {
      const dz = Z0 + j * G - z
      for (let i = Math.max(0, ci - rc); i <= Math.min(GX - 1, ci + rc); i++) {
        const d = Math.hypot(X0 + i * G - x, dz) - offset, k = j * GX + i
        if (d < F[k]) F[k] = d
      }
    }
  }
}
function sampleField(F, x, z) {
  const fx = clamp((x - X0) / G, 0, GX - 1.001), fz = clamp((z - Z0) / G, 0, GZ - 1.001)
  const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * GX + i
  return lerp(lerp(F[k], F[k + 1], tx), lerp(F[k + GX], F[k + GX + 1], tx), tz)
}
// densify a polyline so stamps are at most `step` apart
function dense(P, step = 1.5) {
  const out = []
  for (let i = 1; i < P.length; i++) {
    const [ax, az] = P[i - 1], [bx, bz] = P[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step))
    for (let k = 0; k < n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n])
  }
  out.push(P[P.length - 1])
  return out
}
// scanline fill of flat even-odd rings into a grid: calls hit(k) for every cell inside
function fillRings(rings, hit) {
  for (let j = 0; j < GZ; j++) {
    const z = Z0 + j * G, xs = []
    for (const R of rings) {
      const n = R.length / 2
      for (let a = 0, b = n - 1; a < n; b = a++) {
        const za = R[a * 2 + 1], zb = R[b * 2 + 1]
        if ((za > z) !== (zb > z)) xs.push(R[a * 2] + (z - za) / (zb - za) * (R[b * 2] - R[a * 2]))
      }
    }
    xs.sort((p, q) => p - q)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - X0) / G)), i1 = Math.min(GX - 1, Math.floor((xs[k + 1] - X0) / G))
      for (let i = i0; i <= i1; i++) hit(j * GX + i)
    }
  }
}
const ringPts = R => Array.from({ length: R.length / 2 + 1 }, (_, i) => [R[(i * 2) % R.length], R[(i * 2 + 1) % R.length]])

export function buildLand(M = MAIN) {
  const noise = makeNoise(7), noise2 = makeNoise(23)

  // coast: signed distance, positive on land
  const coast = field(70)
  for (const R of M.WATER) stamp(coast, dense(ringPts(R)), 70)
  fillRings(M.WATER, k => { coast[k] *= -1 })
  for (const s of M.SOUNDS) stamp(coast, dense(sampleCurve(s.pts, 1.5)), s.w + 16, s.w)
  // islets: land within r of the centre, the sea round them shallow
  for (const [x, z, r] of M.ISLETS ?? []) {
    const rc = Math.ceil((r + 40) / G), ci = Math.round((x - X0) / G), cj = Math.round((z - Z0) / G)
    for (let j = Math.max(0, cj - rc); j <= Math.min(GZ - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(GX - 1, ci + rc); i++) {
      const k = j * GX + i
      coast[k] = Math.max(coast[k], r - Math.hypot(X0 + i * G - x, Z0 + j * G - z))
    }
  }
  // roads that run on land where the simplified coast has water (MAIN.onLand): dry ground along them
  for (const id of M.onLand ?? []) for (const [x, z] of dense(sampleCurve(M.ROADS[id], 1.5))) {
    const r = 8, rc = Math.ceil((r + 4) / G), ci = Math.round((x - X0) / G), cj = Math.round((z - Z0) / G)
    for (let j = Math.max(0, cj - rc); j <= Math.min(GZ - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(GX - 1, ci + rc); i++) {
      const k = j * GX + i
      coast[k] = Math.max(coast[k], r - Math.hypot(X0 + i * G - x, Z0 + j * G - z))
    }
  }
  // farmland: 1 inside
  const farmF = new Uint8Array(GX * GZ)
  fillRings(M.FARM, k => { farmF[k] = 1 })
  // rivers: distance to the centre line, plus how much narrower than the widest river it is
  const river = field(60)
  const riverLines = M.RIVER_DEFS.map(r => ({ ...r, line: sampleCurve(r.pts, 1.5) }))
  for (const r of riverLines) stamp(river, dense(r.line), 60, -r.narrow)

  // the roads: shaped into a network that meets cleanly (roadnet.js), levelled further down
  const net = shapeRoads(M), { roads, junctions, ramps, rampEnd, e18Line } = net
  if (M.id === 'main') tipsOn(roads)

  const roadF = field(40)
  for (const r of roads) stamp(roadF, dense(r.line), 30, r.w / 2)
  // and the asphalt in the junctions' rounded corners (roadnet.js: mouths), round its edge
  for (const { fans } of net.mouths) for (const F of fans) stamp(roadF, dense([...F, F[0]], 1), 30)
  // turning circles at roads' dead ends (M.turnarounds: { id, r }): a round of asphalt, radius r, that the road runs
  // into; at the height of the road's end (y, below). infra.js draws them
  const turnarounds = (M.turnarounds ?? []).map(({ id, r: R }) => {
    const l = roads.find(o => o.id === id).line, P = l[l.length - 1], Q = l[l.length - 4], d = Math.hypot(P[0] - Q[0], P[1] - Q[1])
    const dir = [(P[0] - Q[0]) / d, (P[1] - Q[1]) / d], at = [P[0] + dir[0] * (R - .6), P[1] + dir[1] * (R - .6)]
    return { id, r: R, at, dir, end: P }
  })
  for (const t of turnarounds) stamp(roadF, [t.at], 30, t.r)
  // (the cars turning round there go round it: traffic.js)
  net.turnarounds = turnarounds
  const railLine = clipToBoard(sampleCurve(M.RAIL, 1.5), -4)
  // Östbanan's tunnel (M.tunnel: x of where it starts down, its two mouths and where it is back up): s along the line
  const railS = railLine.reduce((a, p, i) => (a.push(i ? a[i - 1] + Math.hypot(p[0] - railLine[i - 1][0], p[1] - railLine[i - 1][1]) : 0), a), [])
  const tunnel = M.tunnel ? (() => {
    const at = X => railS[Math.max(0, railLine.findIndex(p => p[0] >= X))]
    const [s0, s1, s2, s3] = M.tunnel.x.map(at)
    const i0 = railS.findIndex(v => v >= s0 - 6), i3 = railS.findIndex(v => v >= s3 + 6)
    return { s0, s1, s2, s3, i0, i3, depth: M.tunnel.depth }
  })() : null
  // the nearest point on the line inside the tunnel's stretch: its s and distance (null outside it)
  const tunnelAt = (x, z) => {
    if (!tunnel) return null
    let bi = -1, bd = 1e9
    for (let i = tunnel.i0; i <= tunnel.i3; i++) { const d = (railLine[i][0] - x) ** 2 + (railLine[i][1] - z) ** 2; if (d < bd) { bd = d; bi = i } }
    return bi < 0 ? null : { s: railS[bi], d: Math.sqrt(bd) }
  }
  // how far down the track is at s: down a cutting to the first mouth, and up another from the second
  // (easing in from the ground and still going down at the mouth, so the track doesn't level off just before it)
  const easeIn = t => 1 - Math.cos(clamp(t, 0, 1) * Math.PI / 2)
  const tunnelDrop = s => !tunnel || s <= tunnel.s0 || s >= tunnel.s3 ? 0
    : tunnel.depth * (s < tunnel.s1 ? easeIn((s - tunnel.s0) / (tunnel.s1 - tunnel.s0)) : s > tunnel.s2 ? easeIn((tunnel.s3 - s) / (tunnel.s3 - tunnel.s2)) : 1)
  const inTunnel = s => !!tunnel && s > tunnel.s1 && s < tunnel.s2
  const railF = field(40)
  // (nothing is kept off the ground over the tunnel: trees and houses may stand on it)
  stamp(railF, dense(railLine.filter((p, i) => !tunnel || railS[i] < tunnel.s1 + 4 || railS[i] > tunnel.s2 - 4)), 30)
  // other railways (Lovisa's old freight line): kept clear like Östbanan, drawn by the map that has them
  const tracks = (M.TRACKS ?? []).map(T => clipToBoard(sampleCurve(T, 1.5), -4))
  for (const T of tracks) stamp(railF, dense(T), 30)

  const sdf = (x, z) => sampleField(coast, x, z)
  const riverD = (x, z) => sampleField(river, x, z)
  const roadD = (x, z) => sampleField(roadF, x, z)
  const railD = (x, z) => sampleField(railF, x, z)
  const farm = (x, z) => {
    const i = Math.round((x - X0) / G), j = Math.round((z - Z0) / G)
    return i >= 0 && j >= 0 && i < GX && j < GZ && farmF[j * GX + i] === 1
  }

  // ---------- heights ----------
  const hills = (x, z) => {
    const n = clamp(noise.fbm(x * .0042 + 11.3, z * .0042 - 4.1, 4) * .9 + .5, 0, 1)
    return 1.2 + 16 * n ** 1.7
  }
  const raw = (x, z) => {
    const sd = sdf(x, z)
    let h = hills(x, z) * lerp(.22, 1, smooth(8, 95, riverD(x, z)))
    if (sd >= 0) h = .7 + (h - .7) * smooth(0, 80, sd)
    else h = .7 - 2.4 * smooth(0, 3, -sd) - 1.6 * smooth(3, 14, -sd) - Math.min(9, -sd * .06)
    // the map's own hills (M.hills: [x, z, radius, height]): a rounded top, back down to the ground at the radius,
    // never at the shore, by a river or under the railway
    for (const [hx, hz, hr, hh] of M.hills ?? []) {
      const d = Math.hypot(x - hx, z - hz)
      if (d < hr) h += hh * (.5 + .5 * Math.cos(Math.PI * d / hr)) * smooth(0, 8, sd) * smooth(8, 16, riverD(x, z)) * smooth(8, 16, railD(x, z))
    }
    return h
  }
  // flat pads for things that get built later
  // (d: how far (x, z) is out from a pad's flat part: from its circle, or from its rectangle when it has one)
  const pads = M.pads.map(([x, z, r, blend, o = {}]) => {
    const p = { x, z, r, blend, h: o.y ?? raw(...(o.at || [x, z])), nolift: !!o.nolift, station: !!o.station, keep: o.keep ?? o.rect, rect: o.rect }
    if (o.rect) {
      const [hw, hd, a] = o.rect, c = Math.cos(a), s = Math.sin(a)
      p.d = (px, pz) => { const dx = px - x, dz = pz - z; return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - hw), Math.max(0, Math.abs(dx * s + dz * c) - hd)) }
    } else p.d = (px, pz) => Math.hypot(px - x, pz - z) - r
    return p
  })
  // the airport's runway and apron (only the main map has one)
  let airH = 0, airN = 0
  if (M.air) for (let u = -AIR.len / 2; u <= AIR.len / 2; u += 10) for (let v = -80; v <= 25; v += 10) { const [x, z] = fromRunway(u, v); airH += raw(x, z); airN++ }
  airH /= airN || 1
  const airW = (x, z) => {
    if (!M.air) return 0
    const [u, v] = runwayLocal(x, z)
    const du = Math.max(0, Math.abs(u) - AIR.len / 2 - 14), dv = Math.max(0, v - 26, -86 - v)
    return 1 - smooth(0, 40, Math.hypot(du, dv))
  }
  const padW = (x, z) => {
    let w = airW(x, z)
    for (const p of pads) { const d = p.d(x, z); if (d < p.blend) w = Math.max(w, 1 - smooth(0, p.blend, d)) }
    return w
  }
  const base = (x, z) => {
    let h = raw(x, z)
    const aw = airW(x, z)
    if (aw > 0) h = lerp(h, airH, aw)
    for (const p of pads) {
      const d = p.d(x, z)
      if (d < p.blend) h = lerp(h, p.h, 1 - smooth(0, p.blend, d))
    }
    return h
  }
  // Where a road crosses Östbanan: the roads in M.railUnder (the E18, and the roads crossing the railway right beside
  // it) climb over the railway, which runs under them as through a tunnel (railCross); every other road stays on the
  // ground and the railway goes over it on a bridge of its own (railOver: railLift; the ground stays as it is, the
  // railway climbs on a viaduct, see infra.js)
  const roadCross = [], railOver = []
  for (const r of roads) for (const p of crossings(r.line, railLine)) roadCross.push({ p, e18: r.id === 'e18', id: r.id })
  const railCross = [], near = (A, p, d) => A.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < d)
  const under = new Set(M.railUnder ?? [])
  for (const c of roadCross) if (under.has(c.id) && !near(railCross, c.p, 6)) railCross.push(c.p)
  // (the roads over the tunnel cross it on the ground)
  const overTunnel = p => { const t = tunnelAt(...p); return !!t && t.d < 4 && t.s > tunnel.s0 && t.s < tunnel.s3 }
  for (const c of roadCross) if (!under.has(c.id) && !near(railCross, c.p, 6) && !near(railOver, c.p, 6) && !overTunnel(c.p)) railOver.push(Object.assign([...c.p], { id: c.id }))
  // only the roads crossing at railCross climb (lift); the ground is raised beside them alone (liftD)
  const liftRoads = new Set(roadCross.filter(c => under.has(c.id)).map(c => c.id))
  const liftF = field(40)
  for (const r of roads) if (liftRoads.has(r.id)) stamp(liftF, dense(r.line), 30, r.w / 2)
  const liftD = (x, z) => sampleField(liftF, x, z)
  // how high the railway's deck goes over each road it crosses: 6.2 over the road's surface (more where the road
  // is itself up on a bridge, as the E18 over the old Helsinki road by Ölstens), worked out once roadY exists
  const RAIL_LIFT = 6.2
  let overH = null
  // full height for 12 units either side of the road, down to the ground further away; level at the stations' pads
  const railLift = (x, z) => {
    overH ??= railOver.map(c => Math.max(RAIL_LIFT, roadY(c[0], c[1], c.id) - (Math.max(base(c[0], c[1]), .9) + .55) + RAIL_LIFT))
    let h = 0
    // (a higher deck tapers off over a longer way: about 1 in 6)
    railOver.forEach(([cx, cz], i) => { const d = Math.hypot(x - cx, z - cz), f = 12 + overH[i] * 5.8; if (d < f) h = Math.max(h, overH[i] * (1 - smooth(12, f, d))) })
    if (h > 0) for (const p of pads) if (p.station) h *= smooth(0, p.blend, p.d(x, z))
    return h
  }
  const crossLift = railCross.map(([x, z]) => railLift(x, z))
  const lift = (x, z) => {
    let m = 0, k = 0
    railCross.forEach(([cx, cz], i) => { const d = Math.hypot(x - cx, z - cz), v = d < 80 ? 1 - smooth(20, 80, d) : 0; if (v > m) { m = v; k = i } })
    if (m > 0) for (const p of pads) if (p.nolift) m *= smooth(0, p.blend, p.d(x, z))
    // high enough that the deck clears Östbanan's overhead wires and masts (higher where the railway is already
    // climbing to a bridge of its own nearby)
    return (9.4 + crossLift[k]) * m
  }
  // Where the E18 crosses another road it goes over it on a viaduct of its own, as in reality (no embankment: the
  // terrain only follows lift): the old Helsinki road (r0, right where both climb over Östbanan and Svartsån),
  // Lovisavägen (r4), Västra Mannerheimleden (r9), and the Sköldvik road (r2) at Kullo, where the trucks have
  // their ramps (the interchange, in roadnet.js)
  // (and over the old railways: Lovisa's freight line runs under it)
  // (M.overShort: a shorter, lower viaduct over a road, { h, r0, r1 }: level for r0 units either side, back on the
  // ground r1 away; Kungsporten's, so its ramps meet the E18 near the ground)
  const OVER = { h: 6.6, r0: 20, r1: 75 }
  const overCross = [
    ...M.overCross.flatMap(id => crossings(e18Line, roads.find(r => r.id === id).line).map(p => ({ p, ...OVER, ...M.overShort?.[id] }))),
    ...tracks.flatMap(T => crossings(e18Line, T)).map(p => ({ p, ...OVER })),
  ]
  const over = (x, z) => {
    let h = 0
    for (const { p: [cx, cz], h: oh, r0, r1 } of overCross) { const d = Math.hypot(x - cx, z - cz); if (d < r1) h = Math.max(h, oh * (1 - smooth(r0, r1, d))) }
    return h
  }
  // id: the road's id; the E18 gets its viaduct
  // roads that cross another on a bridge of their own (M.roadOver: the Sköldvik road over the E18 at Kullo); the bridge
  // is level for r0 units either side and back on the ground r1 away
  const roadOver = (M.roadOver ?? []).map(o => ({ ...o, at: crossings(roads.find(r => r.id === o.id).line, roads.find(r => r.id === o.under).line) }))
  const overRoad = (x, z, id) => {
    let h = 0
    for (const o of roadOver) if (o.id === id) for (const [cx, cz] of o.at) { const d = Math.hypot(x - cx, z - cz); if (d < o.r1) h = Math.max(h, o.h * (1 - smooth(o.r0, o.r1, d))) }
    return h
  }
  // every road gets its heights along it (roadnet.js): on the ground, climbing over the railway (the roads in
  // M.railUnder), the E18 on its viaducts and a road on its bridge over another (roadOver); the ramps are levelled there
  // from the road they leave to the E18. roadY(x, z, id) is road id's surface there: what vehicles drive on
  const groundY = (x, z) => Math.max(base(x, z), .55) + ROAD_UP
  // a road that ends on a flat pad (into a car park) runs on a little way into it, LOT_IN, under the car park's top
  // (below), so its end never shows a gap at the car park's edge
  for (const r of net.roads) for (const end of [0, 1]) {
    const l = r.line, P = end ? l[l.length - 1] : l[0], Q = end ? l[l.length - 2] : l[1]
    if (!Q || !pads.some(p => p.rect && p.d(P[0], P[1]) < .5)) continue
    const d = Math.hypot(P[0] - Q[0], P[1] - Q[1]) || 1
    P[0] += (P[0] - Q[0]) / d * LOT_IN; P[1] += (P[1] - Q[1]) / d * LOT_IN
  }
  levelRoads(net, (x, z, r) => groundY(x, z) + (liftRoads.has(r.id) ? lift(x, z) : 0) + (r.kind === 'e18' ? over(x, z) : overRoad(x, z, r.id)))
  // and on the pad it lies level, LOT_UNDER under the car park's top (the pad's height plus ROAD_UP, the least any
  // store's model puts it at), its markings too; before the pad it slopes to that over 10 units
  for (const r of net.roads) for (const end of [0, 1]) {
    const l = r.line, P = end ? l[l.length - 1] : l[0], pad = pads.find(p => p.rect && p.d(P[0], P[1]) < .5)
    if (!pad) continue
    const y = pad.h + ROAD_UP - LOT_UNDER
    for (let k = 0, sl = -1; k < l.length && sl < 10; k++) {
      const i = end ? l.length - 1 - k : k, q = l[i]
      if (sl < 0 && pad.d(q[0], q[1]) > 0) sl = 0
      if (sl >= 0 && k) sl += Math.hypot(q[0] - l[end ? i + 1 : i - 1][0], q[1] - l[end ? i + 1 : i - 1][1])
      q.y = sl < 0 ? y : lerp(y, q.y, smooth(0, 10, sl))
    }
  }
  // (the junctions' corners on the roads' final heights)
  net.mouthHeights()
  const roadY = (x, z, id) => id ? net.yOn(id, x, z) : groundY(x, z) + lift(x, z)
  const railY = (x, z) => {
    const y = Math.max(base(x, z), .9) + .55 + railLift(x, z), t = tunnelAt(x, z)
    if (!t || t.d > 4) return y
    // under the ground in the tunnel, and well under the river beds on its way (Svartsån)
    if (!inTunnel(t.s)) return y - tunnelDrop(t.s)
    const deep = Math.min(clamp((t.s - tunnel.s1) / 20, 0, 1), clamp((tunnel.s2 - t.s) / 20, 0, 1))
    return Math.min(y - tunnel.depth, lerp(y - tunnel.depth, -11, deep))
  }

  // ---------- the road surface, so the ground never pokes up through a road ----------
  // each grid cell near a road keeps the height of its nearest road (topY) and how far out from that road's edge it is
  // (topE). Roads up on bridges and viaducts are left out: nothing follows them up. height() lays the ground under them.
  // A road climbing to its bridge over another (roadOver) runs on an embankment instead, however high (topEmb), up to
  // where the bridge spans what it crosses.
  // capY: the lowest of the roads over the cell (each road's height at its point nearest the cell; bridges included): the
  // ground under a road's footprint stays below it whichever road is nearest (an arm running in beside a higher one)
  // bankY: how high the ground may stand beside the roads: a road's surface plus half the distance out from its edge, for
  // the first few units, whichever road it is (height(): the terrain's 2.5-unit triangles would otherwise run from a high
  // bank, a higher road's embankment beside a lower road, across the lower road's edge above the asphalt)
  const topE = field(1e9), topY = field(1e9), topEmb = field(0), capY = field(1e9), bankY = field(1e9)
  // where a road leaves the ground for a bridge (or climbs towards one, and the Kullo ramps on their embankments): the
  // ground there stays as it was laid before (a little lower under the road, eased back over a wider way: see height())
  const climbs = []
  for (const r of roads) {
    const rad = r.w / 2 + 11, rc = Math.ceil(rad / G), l = r.line, near = new Map() // cell -> [distance, y] of this road's nearest point
    for (let s = 1; s < l.length; s++) {
      const a = l[s - 1], b = l[s], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
      if (a.gap) continue
      for (let q = 0; q < n; q++) {
        const x = lerp(a[0], b[0], q / n), z = lerp(a[1], b[1], q / n), y = lerp(a.y, b.y, q / n)
        // (over the ground as it is built up beside a road that climbs over the railway: see height())
        // (no embankments now: a road's bridge over another rests on abutments at its ends instead, infra.js)
        const emb = false
        // (nor does the ground follow a road's climb to its bridge over another: its abutments stand on flat ground)
        const rise = y - base(x, z) - lift(x, z) * smooth(6.5, 9.5, railD(x, z)), up = overRoad(x, z, r.id) > .05 || rise > 2.6
        if (q === 0 && (up || rise > .8 || r.kind === 'ramp')) climbs.push([x, z])
        const ci = Math.round((x - X0) / G), cj = Math.round((z - Z0) / G)
        for (let j = Math.max(0, cj - rc); j <= Math.min(GZ - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(GX - 1, ci + rc); i++) {
          const e = Math.hypot(X0 + i * G - x, Z0 + j * G - z) - r.w / 2, k = j * GX + i
          if (e < 2 && !(near.get(k)?.[0] <= e)) near.set(k, [e, y])
          if (!up && e < rad - r.w / 2 && e < topE[k]) { topE[k] = e; topY[k] = y; topEmb[k] = emb ? 1 : 0 }
          if (!up && e < 7) bankY[k] = Math.min(bankY[k], y - ROAD_UNDER + .5 * Math.max(0, e - ROAD_MARGIN))
        }
      }
    }
    for (const [k, [, y]] of near) capY[k] = Math.min(capY[k], y)
  }
  // and the turning circles, like roads
  for (const t of turnarounds) {
    t.y = t.end.y
    const [cx, cz] = t.at, rc = Math.ceil((t.r + 11) / G), ci = Math.round((cx - X0) / G), cj = Math.round((cz - Z0) / G)
    for (let j = Math.max(0, cj - rc); j <= Math.min(GZ - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(GX - 1, ci + rc); i++) {
      const e = Math.hypot(X0 + i * G - cx, Z0 + j * G - cz) - t.r, k = j * GX + i
      if (e < 11 && e < topE[k]) { topE[k] = e; topY[k] = t.y; topEmb[k] = 0 }
      if (e < 2) capY[k] = Math.min(capY[k], t.y)
      if (e < 7) bankY[k] = Math.min(bankY[k], t.y - ROAD_UNDER + .5 * Math.max(0, e - ROAD_MARGIN))
    }
  }
  const climbF = field(40)
  stamp(climbF, climbs, 30)
  // 1 by a bridge's ramps, easing to 0 further along the road
  const byBridge = (x, z) => 1 - smooth(10, 22, sampleField(climbF, x, z))
  // and the asphalt in the junctions' rounded corners (roadnet.js: mouths), every few tenths of a unit over each fan
  for (const { fans } of net.mouths) for (const F of fans) for (let t = 1; t < F.length - 1; t++) {
    const [a, b, c] = [F[0], F[t], F[t + 1]]
    for (let u = 0; u <= 1; u += .2) for (let v = 0; u + v <= 1.0001; v += .2) {
      const x = a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, z = a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v, y = a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v
      const i = Math.round((x - X0) / G), j = Math.round((z - Z0) / G)
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const k = (j + dj) * GX + i + di
        if (Math.hypot(X0 + (i + di) * G - x, Z0 + (j + dj) * G - z) < 2.5 && y < capY[k]) capY[k] = y
      }
    }
  }
  // (x, z)'s road: [height, distance out from its edge, on an embankment (0..1)], interpolated between the cells that
  // have one, or null
  const roadTop = (x, z) => {
    const fx = (x - X0) / G, fz = (z - Z0) / G, i = Math.floor(fx), j = Math.floor(fz)
    if (i < 0 || j < 0 || i >= GX - 1 || j >= GZ - 1) return null
    let y = 0, e = 0, emb = 0, w = 0
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const k = (j + dj) * GX + i + di
      if (topE[k] > 1e8) continue
      const wk = (di ? fx - i : 1 - fx + i) * (dj ? fz - j : 1 - fz + j) + 1e-4
      y += topY[k] * wk; e += topE[k] * wk; emb += topEmb[k] * wk; w += wk
    }
    return w ? [y / w, e / w, emb / w] : null
  }
  // the most the ground may stand beside the roads at (x, z) (bankY), interpolated between the cells that have it
  const roadBank = (x, z) => {
    const fx = (x - X0) / G, fz = (z - Z0) / G, i = Math.floor(fx), j = Math.floor(fz)
    if (i < 0 || j < 0 || i >= GX - 1 || j >= GZ - 1) return 1e9
    let y = 0, w = 0
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const k = (j + dj) * GX + i + di
      if (bankY[k] > 1e8) return 1e9
      const wk = (di ? fx - i : 1 - fx + i) * (dj ? fz - j : 1 - fz + j) + 1e-4
      y += bankY[k] * wk; w += wk
    }
    return y / w
  }
  // the lowest road over (x, z), interpolated between the cells that have one
  const roadCap = (x, z) => {
    const fx = (x - X0) / G, fz = (z - Z0) / G, i = Math.floor(fx), j = Math.floor(fz)
    if (i < 0 || j < 0 || i >= GX - 1 || j >= GZ - 1) return 1e9
    let y = 0, w = 0
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const k = (j + dj) * GX + i + di
      if (capY[k] > 1e8) continue
      const wk = (di ? fx - i : 1 - fx + i) * (dj ? fz - j : 1 - fz + j) + 1e-4
      y += capY[k] * wk; w += wk
    }
    return w ? y / w : 1e9
  }
  // under a bridge (a road up more than 1.4 over the ground, as infra.js's bridges()) the ground lies no higher than a
  // straight line between where the bridge leaves it at either end: flat at the foot of its ramps, no humps under it
  // (deckY: that line's height at the cell, deckE: how far out from the deck's edge it is)
  const deckY = field(1e9), deckE = field(1e9)
  for (const r of roads) {
    const P = dense(r.line.map(p => [p[0], p[1]]), 1.5).map(([x, z]) => [x, z, roadY(x, z, r.id)])
    const up = P.map(([x, z, y]) => y - groundY(x, z) > 1.4)
    for (let i = 0; i < P.length; i++) {
      if (!up[i]) continue
      let j = i
      while (j < P.length && up[j]) j++
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, j)], g0 = groundY(a[0], a[1]), g1 = groundY(b[0], b[1]), rad = r.w / 2 + 7, rc = Math.ceil(rad / G)
      for (let q = i; q < j; q++) {
        const [x, z] = P[q], y = lerp(g0, g1, (q - i + 1) / (j - i + 1)), ci = Math.round((x - X0) / G), cj = Math.round((z - Z0) / G)
        for (let jj = Math.max(0, cj - rc); jj <= Math.min(GZ - 1, cj + rc); jj++) for (let ii = Math.max(0, ci - rc); ii <= Math.min(GX - 1, ci + rc); ii++) {
          const e = Math.hypot(X0 + ii * G - x, Z0 + jj * G - z) - r.w / 2, k = jj * GX + ii
          if (e < rad - r.w / 2 && e < deckE[k]) { deckE[k] = e; deckY[k] = y }
        }
      }
      i = j
    }
  }
  const deckAt = (x, z) => {
    const fx = (x - X0) / G, fz = (z - Z0) / G, i = Math.floor(fx), j = Math.floor(fz)
    if (i < 0 || j < 0 || i >= GX - 1 || j >= GZ - 1) return null
    let y = 0, e = 0, w = 0
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const k = (j + dj) * GX + i + di
      if (deckE[k] > 1e8) continue
      const wk = (di ? fx - i : 1 - fx + i) * (dj ? fz - j : 1 - fz + j) + 1e-4
      y += deckY[k] * wk; e += deckE[k] * wk; w += wk
    }
    return w > .5 ? [y / w, e / w] : null
  }
  // where an embankment stops: short of what its bridge spans (the E18, and the ramp running under the bridge beside it)
  const embKeep = (x, z) => {
    const dl = dLine(x, z, e18Line), atBridge = roadOver.some(o => o.at.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 24))
    return atBridge ? smooth(13, 18, dl) : smooth(7, 9.5, dl)
  }

  const height = (x, z) => {
    const sd = sdf(x, z), b = base(x, z), re = roadD(x, z), rl = railD(x, z)
    let h = b
    const m = smooth(1, 10, Math.min(re, rl - 6.5)) * (sd > 0 ? smooth(0, 25, sd) : .5) * (1 - padW(x, z))
    h += noise2.fbm(x * .03, z * .03, 3) * 2.6 * m
    const L = lift(x, z)
    if (L > .05) h = Math.max(h, b + L * smooth(9, -.5, liftD(x, z)) * smooth(6.5, 9.5, rl) - .25)
    const rd = riverD(x, z)
    if (rd < 11) h = lerp(Math.min(h, -1.9), h, smooth(3.5, 11, rd))
    // under a road and just beside it the ground lies a little below the road surface: cut down where it is higher, and
    // built up where it is lower (on dry land, off the railway, and up to about 3 units: higher, it is a bridge; on a
    // bridge's embankment all the way), easing back to the natural ground from 2.5 to 10 units out from the edge (the
    // terrain's triangles reach 2.5 units: none bridges the edge)
    const T = re < 14 && roadTop(x, z), D = deckAt(x, z), old = re < 14 ? byBridge(x, z) : 0
    // (by a bridge, as it was: .28 under the road, easing back from 2.5 to 10 units out)
    const under = lerp(ROAD_UNDER, .28, old)
    if (T) {
      const flat = lerp(1 - smooth(ROAD_MARGIN, ROAD_MARGIN + ROAD_EASE, T[1]), 1 - smooth(2.5, 10, T[1]), old), target = T[0] - under
      if (h > target) h = lerp(h, target, flat)
      else {
        const low = 1 - smooth(2.4, 3.4, target - h), emb = T[2] > .01 ? T[2] * embKeep(x, z) : 0
        h = lerp(h, target, flat * smooth(6, 12, rd) * smooth(1, 6, sd) * smooth(6.5, 9.5, rl) * Math.max(low, emb))
      }
    }
    if (re < 6) h = Math.min(h, roadCap(x, z) - under)
    // and beside any road the ground climbs no steeper than 1 in 2 for the first few units (bankY), so it never pokes up
    // through a lower road's edge under a viaduct or beside a higher road's embankment
    if (re < 7) h = Math.min(h, roadBank(x, z))
    // and flat under the bridges (deckAt)
    // (but not under or beside a road on the ground there, a ramp leaving the bridge's road: that ground stays as laid)
    if (D) h = Math.min(h, lerp(D[0] - .1, h, Math.max(smooth(2, 7, D[1]), T ? 1 - smooth(3, 7, T[1]) : 0)))
    // and the big stores' car parks (pads with a rect) lie quite flat, whatever runs beside them
    // (outside them, never up through a road that passes close by)
    let inLot = false
    for (const p of pads) if (p.rect) { const d = p.d(x, z); if (d < 1.5) h = lerp(h, p.h, 1 - smooth(0, 1.5, d)); if (d <= 0) inLot = true }
    if (!inLot && re < 6) h = Math.min(h, roadCap(x, z) - under)
    return h
  }
  const isWater = (x, z) => sdf(x, z) < 0 || riverD(x, z) < 6
  const { polys = [], circles = [], rects = [] } = M.built
  const builtUp = (x, z) => circles.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r) || polys.some(P => inPoly(x, z, P)) ||
    rects.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1)
  // road signs, nudged off the carriageway and the rail (trees keep clear of them: see planTrees)
  const signs = M.SIGNS.map(([text, x, z, a, kind]) => {
    for (let k = 0; k < 40 && (roadD(x, z) < 2.5 || railD(x, z) < 9); k++) { x += Math.cos(k * 2.4) * k * .6; z += Math.sin(k * 2.4) * k * .6 }
    return { text, x, z, a, kind }
  })
  // the cuttings down to the tunnel's mouths (between retaining walls, infra.js): nothing stands on or beside them
  const cutW = () => 6.7
  const inCutting = (x, z, pad = 0) => {
    const t = tunnelAt(x, z)
    return !!t && !inTunnel(t.s) && tunnelDrop(t.s) > .05 && t.d < cutW(t.s) + 3 + pad
  }
  // the bus stops (M.stops: { name: [road, point] }): the road's middle at the stop (Q) and its way there (t, along the
  // road's own direction; r to the right of it), at(u): the road's middle u along it from Q, and a bay on each side
  // (side 1: on the right of t, for the buses going that way; -1 the other). For each bay: shape(x, z), how far
  // outside its asphalt a point is (less than 0 inside: the road's edge to the bay's, tapering at the ends), and the
  // shelter behind it (shelter, shelterA its angle, facing the road)
  const stops = Object.fromEntries(Object.entries(M.stops ?? {}).map(([k, [id, P0]]) => {
    const road = roads.find(q => q.id === id), line = road.line, hw = road.w / 2, d2 = p => (p[0] - P0[0]) ** 2 + (p[1] - P0[1]) ** 2
    const i = line.reduce((b, p, j) => d2(p) < d2(line[b]) ? j : b, 0), Q = line[i]
    const a = line[Math.max(0, i - 3)], b = line[Math.min(line.length - 1, i + 3)], tl = Math.hypot(b[0] - a[0], b[1] - a[1])
    const t = [(b[0] - a[0]) / tl, (b[1] - a[1]) / tl], r = [-t[1], t[0]]
    // the road's middle near the stop, each point with how far along it is from Q (u) and its own way (dir)
    const span = BAY.L + BAY.T + 14, near = []
    for (const step of [-1, 1]) for (let j = i, u = 0; j >= 0 && j < line.length && Math.abs(u) <= span; j += step) {
      if (j !== i || step < 0) {
        const p = line[j], q = line[Math.min(line.length - 1, j + 1)], o = line[Math.max(0, j - 1)], l = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1
        near.push({ p, u, dir: [(q[0] - o[0]) / l, (q[1] - o[1]) / l] })
      }
      const nx = line[j + step]; if (nx) u += step * Math.hypot(nx[0] - line[j][0], nx[1] - line[j][1])
    }
    near.sort((A, B) => A.u - B.u)
    const at = u => {
      const k = near.findIndex(n => n.u >= u)
      if (k <= 0) return near[k < 0 ? near.length - 1 : 0].p.slice(0, 2)
      const A = near[k - 1], B = near[k], f = (u - A.u) / ((B.u - A.u) || 1)
      return [lerp(A.p[0], B.p[0], f), lerp(A.p[1], B.p[1], f)]
    }
    // (x, z) in the stop's frame: how far along the road (u) and out to the right of it (v), from its nearest point
    // (from the nearest point on the line between the road's points, not the nearest point itself: that one jumps from
    // point to point where the road bends, and the bays' edges with it, in steps)
    const frame = (x, z) => {
      let best = null
      for (let k = 0; k + 1 < near.length; k++) {
        const A = near[k], B = near[k + 1], ex = B.p[0] - A.p[0], ez = B.p[1] - A.p[1], l2 = ex * ex + ez * ez || 1
        const t = clamp(((x - A.p[0]) * ex + (z - A.p[1]) * ez) / l2, 0, 1), qx = A.p[0] + ex * t, qz = A.p[1] + ez * t, d = (x - qx) ** 2 + (z - qz) ** 2
        if (!best || d < best.d) { const l = Math.sqrt(l2); best = { d, u: lerp(A.u, B.u, t), dir: [ex / l, ez / l], qx, qz, t, ex, ez, l2 } }
      }
      if (!best) { const n = near[0]; return [n.u + (x - n.p[0]) * n.dir[0] + (z - n.p[1]) * n.dir[1], (x - n.p[0]) * -n.dir[1] + (z - n.p[1]) * n.dir[0]] }
      // (off either end of the line: on along it)
      const dx = x - best.qx, dz = z - best.qz, along = dx * best.dir[0] + dz * best.dir[1]
      return [best.u + along, dx * -best.dir[1] + dz * best.dir[0]]
    }
    const width = u => hw + BAY.W * (1 - smooth(BAY.L, BAY.L + BAY.T, Math.abs(u)))
    const bays = [1, -1].map(side => {
      const shape = (x, z) => { const [u, v0] = frame(x, z), v = v0 * side; return Math.max(v - width(u), hw - .6 - v, Math.abs(u) - BAY.L - BAY.T) }
      const S = at(0), rr = side * (hw + BAY.W + 2.6), shelter = [S[0] + r[0] * rr, S[1] + r[1] * rr]
      return { side, shape, shelter, shelterA: Math.atan2(-r[0] * side, -r[1] * side), mid: [S[0] + r[0] * side * (hw + BAY.W / 2), S[1] + r[1] * side * (hw + BAY.W / 2)] }
    })
    // what keeps houses and trees off: the bays and the shelters behind them
    const near_ = (x, z, pad = 0) => { if (Math.hypot(x - Q[0], z - Q[1]) > span + 12) return false; const [u, v] = frame(x, z); return Math.abs(u) < BAY.L + BAY.T + 2 + pad && Math.abs(v) < hw + BAY.W + 5 + pad }
    return [k, { id, Q, t, r, hw, at, frame, bays, near: near_, C: Q }]
  }))

  // on one of the map's hills (no houses there: towns.js)
  const onHill = (x, z) => (M.hills ?? []).some(([hx, hz, hr]) => Math.hypot(x - hx, z - hz) < hr)
  // inside one of the pads' keep rectangles (the airport's own forest keeps out of them too: nature.js)
  const keepOut = (x, z, pad = 0) => pads.some(p => {
    if (!p.keep) return false
    const [hw, hd, a] = p.keep, dx = x - p.x, dz = z - p.z, c = Math.cos(a), s = Math.sin(a)
    return Math.abs(dx * c - dz * s) < hw + pad && Math.abs(dx * s + dz * c) < hd + pad
  })
  const nearSite = (x, z, pad = 0) => {
    if (airW(x, z) > .02 || inCutting(x, z, pad)) return true
    for (const st of Object.values(stops)) if (st.near(x, z, pad)) return true
    for (const p of pads) {
      if (p.keep) {
        // the rectangle's own axes, turned as a three.js object with rotation.y = angle
        const [hw, hd, a] = p.keep, dx = x - p.x, dz = z - p.z, c = Math.cos(a), s = Math.sin(a)
        if (Math.abs(dx * c - dz * s) < hw + pad && Math.abs(dx * s + dz * c) < hd + pad) return true
      } else if (Math.hypot(x - p.x, z - p.z) < p.r + 6 + pad) return true
    }
    return false
  }

  // ---------- fields (patchwork) on the real farmland ----------
  const r = rng(11)
  const fields = []
  const fieldOk = (x, z) => !isWater(x, z) && sdf(x, z) > 5 && riverD(x, z) > 9 && !builtUp(x, z) && roadD(x, z) > 2 && railD(x, z) > 9 && !nearSite(x, z) &&
    x > BOARD.x0 + 4 && x < BOARD.x1 - 4 && z > BOARD.z0 + 4 && z < BOARD.z1 - 4
  const overlaps = (x, z, rad) => fields.some(f => Math.hypot(f.x - x, f.z - z) < (rad + Math.hypot(f.w, f.d) / 2) * .62)
  for (let i = 0; i < 40000 && fields.length < 300; i++) {
    const x = r.range(BOARD.x0, BOARD.x1), z = r.range(BOARD.z0, BOARD.z1), w = r.range(20, 50), d = r.range(15, 32), a = r.range(-.5, .5)
    if (!farm(x, z) || overlaps(x, z, Math.hypot(w, d) / 2)) continue
    const c = Math.cos(a), s = Math.sin(a)
    const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [0, 0], [0, -d / 2], [0, d / 2], [-w / 2, 0], [w / 2, 0]].map(([u, v]) => [x + u * c - v * s, z + u * s + v * c])
    // mostly on farmland (the real fields are smaller than these), and never on roads, water or sites
    if (!corners.every(([px, pz]) => fieldOk(px, pz)) || corners.filter(([px, pz]) => farm(px, pz)).length < 6) continue
    fields.push({ x, z, w, d, a, crop: r.pick(['hay', 'hay', 'wheat', 'barley', 'rape', 'stubble', 'oats']), rows: r() < .7 })
  }
  const inField = (x, z, pad = 0) => fields.some(f => {
    const c = Math.cos(-f.a), s = Math.sin(-f.a), u = (x - f.x) * c - (z - f.z) * s, v = (x - f.x) * s + (z - f.z) * c
    return Math.abs(u) < f.w / 2 + pad && Math.abs(v) < f.d / 2 + pad
  })

  // turning loops off the road (M.loops: { name: [road, middle, stop, left] }: the rubbish trucks' at Valkom in Lovisa).
  // A truck (a bus, once) arrives along the road (t),
  // turns into a short stub (left across the road, or right), round the loop (its middle on the left: one way), stops at
  // the shelter, and back out of the stub onto the road the way it came. In the loop's frame (u from the road out to its
  // middle, v to the right of that) the lines below are the middle of the way (the buses keep 1.3 to its right): inn from
  // the road to the stop, out from the stop back to the road; the road's end of both is before the stub, the way the
  // buses come (c). drive: the lanes driven (for the asphalt)
  const loops = Object.fromEntries(Object.entries(M.loops ?? {}).map(([k, [id, C, stopDeg = 0, left = true]]) => {
    const line = roads.find(r => r.id === id).line, d2 = p => (p[0] - C[0]) ** 2 + (p[1] - C[1]) ** 2
    const i = line.reduce((b, p, j) => d2(p) < d2(line[b]) ? j : b, 0), Q = line[i]
    const a = line[Math.max(0, i - 2)], b = line[Math.min(line.length - 1, i + 2)], tl = Math.hypot(b[0] - a[0], b[1] - a[1])
    const Lc = Math.sqrt(d2(Q)), e = [(C[0] - Q[0]) / Lc, (C[1] - Q[1]) / Lc]
    let t = [(b[0] - a[0]) / tl, (b[1] - a[1]) / tl]
    if ((e[0] * t[1] - e[1] * t[0] < 0) === left) t = [-t[0], -t[1]] // (the loop on the left of t, or the right)
    const r = [-e[1], e[0]], c = left ? 1 : -1, W = (u, v) => [Q[0] + e[0] * u + r[0] * v, Q[1] + e[1] * u + r[1] * v]
    const R = 6.2, ring = th => W(Lc + R * Math.cos(th), R * Math.sin(th)), deg = Math.PI / 180
    // (round the ring from 120 to -120 degrees, split at the stop)
    const arc = [120, 90, 60, 30, 0, -30, -60, -90, -120], sd = clamp(stopDeg, -90, 90)
    const inn = sampleCurve([W(0, -6 * c), W(1.6, -2.4 * c), W(4, -.5 * c), W(6, .3), ...arc.filter(a => a > sd + 8).map(a => ring(a * deg)), ring(sd * deg)], 1)
    const out = sampleCurve([ring(sd * deg), ...arc.filter(a => a < sd - 8).map(a => ring(a * deg)), W(6, -.3), W(4, -.5 * c), W(1.6, -2.4 * c), W(0, -6 * c)], 1)
    // the lanes: 1.3 to the right of the way
    const lane = P => P.map((p, j) => { const q = P[Math.min(P.length - 1, j + 1)], o = P[Math.max(0, j - 1)], dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1; return [p[0] - dz / l * 1.3, p[1] + dx / l * 1.3] })
    // the shelter beyond the stop, facing the loop's middle
    const th = sd * deg, rad = [e[0] * Math.cos(th) + r[0] * Math.sin(th), e[1] * Math.cos(th) + r[1] * Math.sin(th)]
    const shelter = [C[0] + rad[0] * (R + 5.4), C[1] + rad[1] * (R + 5.4)]
    return [k, { id, C, Q, t, e, R, inn, out, drive: [lane(inn), lane(out)], road: W(0, -6 * c), left, shelter, shelterA: Math.atan2(-rad[0], -rad[1]) }]
  }))

  // how far (x, z) is from the nearest haul track (HAULS; the main map's)
  const hauls = M.id === 'main' ? [...Object.values(HAULS).map(h => [h[0], haulEnd(h)]), ...Object.values(TIPS)] : []
  const haulD = (x, z) => hauls.reduce((m, P) => Math.min(m, dLine(x, z, P)), Infinity)
  return {
    loops, stops, haulD,
    map: M, net, junctions, ramps, rampEnd, e18Line, roundabouts: net.roundabouts, turnarounds,
    sdf, riverD, roadD, railD, base, height, roadY, roadTop, railY, lift, railCross, railOver, railLift, isWater, builtUp, nearSite, keepOut, padW, airH, farm,
    fields, inField, roads, railLine, tracks, riverLines, noise, signs, onHill, tunnel, tunnelAt, tunnelDrop, inTunnel, cutW,
  }
}
