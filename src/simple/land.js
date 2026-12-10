// The land of the simplified map (issue #136) as the game's road code asks for it (roadmesh.js: L.height, L.net,
// L.roads, L.roadD, L.isWater, …): the ground as drawn (the natural ground cut and filled to the roads) and the road
// network read into streets. No DOM, no three.js.
import { streetNet, TYPES } from '../world/roadgraph.js'
import { shapesOf } from '../world/roadgeom.js'
import { roadBeds, groundAt } from './ground.js'

// N: the network; list: its streets (roadgraph.js streets); natural(x, z): the ground's height before any road; water(x, z);
// wet(x, z): how wet the ground is there, 0 on land to 1 in water, smooth across the shore (ground.js wetness)
export function roadLand(N, list, { natural, water, wet = () => 0 }) {
  const { beds, height, roadD } = groundOf(list, { natural, wet })
  const net = Object.assign(streetNet(N, list), { N, shapes: shapesOf(N) })
  // the motorway's line (the bridges' code asks how far a ramp is from it)
  const e18 = list.filter(s => TYPES[N.segs[s.segs[0]]?.type]?.kind === 'e18').sort((a, b) => b.line.length - a.line.length)[0]?.line ?? [[1e9, 1e9], [1e9 + 1, 1e9]]
  return {
    map: { id: N.board, roadOver: [], railEndPiers: [] },
    net, roads: list, e18Line: e18, beds,
    height, groundY: height, natural,
    // how far (x, z) is from the nearest road's edge (within 12 units; further is 99)
    roadD,
    isWater: water,
    riverD: () => 99,
    railD: () => 99,
  }
}

// The ground by the roads (list: streets, as above): height(x, z) as drawn, roadD(x, z) how far off a road's edge (12 or
// more: 99), beds (ground.js roadBeds, decks left out).
export function groundOf(list, { natural, wet = () => 0 }) {
  // (the ground is shaped to the roads on it, not to bridges' decks; how far a road is counts every road, decks too)
  const beds = roadBeds(list, 12, natural), all = roadBeds(list, 12)
  // (in a lake or river the ground is not raised: under a bridge the water runs on, beside a road its bank stays; eased
  // over the shore)
  const height = (x, z) => { const nat = natural(x, z), h = groundAt(nat, beds.all(x, z)); return h > nat ? h - (h - nat) * Math.min(1, wet(x, z) * 2.5) : h }
  const roadD = (x, z) => { const b = all.near(x, z); return b ? Math.max(0, b.d - b.w / 2) : 99 }
  return { beds, height, roadD }
}
