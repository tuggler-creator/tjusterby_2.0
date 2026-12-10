// The simplified map's frame (issue #136): the real map drawn small, so that the roads, houses, trees and cars on it look
// six times as big as they would at true scale. No DOM, no three.js: shared by the import (scripts/simplemap.js) and
// the game.
//
// The game's own models and road types are kept at the sizes they have on the old board (a lane about 2.6 units wide,
// a car about 3.5 units long: about 1.35 m of the real thing to a unit). The map under them is K metres to a unit,
// about six times that, so the land is compressed six-fold against what stands on it. Heights are drawn VZ times as
// high as that scale would make them, so the hills still read.
import { BOARDS, project as projectM, unproject as unprojectM } from '../map/frame.js'

export const K = 8 // metres of the real map to a unit
export const VZ = 2 // heights: metres * VZ / K units
export const OBJ = 1.35 // metres of a model to a unit (the old board's models, kept as they are)
export const RATIO = K / OBJ // how many times bigger than at true scale the models stand on the map (about 6)

// a board: the old board's area (the realistic-scale map's frame, src/map/frame.js), in units
const of = B => ({ id: B.id, B, x0: B.x0 / K, z0: B.z0 / K, x1: B.x1 / K, z1: B.z1 / K })
export const SIMPLE = { main: of(BOARDS.main), lovisa: of(BOARDS.lovisa) }

// latitude and longitude to a board's units, and back
export const project = (S, lat, lon) => { const [x, z] = projectM(S.B, lat, lon); return [x / K, z / K] }
export const unproject = (S, x, z) => unprojectM(S.B, x * K, z * K)
// a height in metres (above the sea) in units, and back
export const hUnits = m => m * VZ / K
export const hMetres = u => u * K / VZ
