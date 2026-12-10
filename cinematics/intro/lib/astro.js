// The sun and the stars over Borgå in late winter. Directions are in world space: +x north, y up, +z east.
export const LAT = 60.4 * Math.PI / 180
export const DECL = -12.5 * Math.PI / 180 // the sun's declination in mid-February
const D2R = Math.PI / 180

export const N = [1, 0, 0], E = [0, 0, 1], UP = [0, 1, 0]

// the sun's altitude and azimuth (radians, azimuth from north towards east) at local solar hour h
export function sunAltAz(h, lat = LAT, dec = DECL) {
  const H = (h - 12) * 15 * D2R // hour angle, west positive
  const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H)
  const alt = Math.asin(sinAlt)
  const az = Math.atan2(-Math.cos(dec) * Math.sin(H), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H))
  return { alt, az: (az + 2 * Math.PI) % (2 * Math.PI) }
}

export function dirFromAltAz(alt, az) {
  const c = Math.cos(alt)
  return [c * Math.cos(az), Math.sin(alt), c * Math.sin(az)]
}
export const sunDir = h => { const { alt, az } = sunAltAz(h); return dirFromAltAz(alt, az) }

// the celestial frame: P the pole, Q the equator's highest point (south), W west. A star of declination d and hour
// angle H points along sin d P + cos d (cos H Q + sin H W)
export const POLE = [Math.cos(LAT), Math.sin(LAT), 0]
export const EQ = [-Math.sin(LAT), Math.cos(LAT), 0]
export const WEST = [0, 0, -1]
// local sidereal angle (radians) at solar hour h: the stars turn a little faster than the sun
export const sidereal = h => (h * 15 * 1.0027379 + 120) * D2R

export function starDir(dec, ra, h) {
  const H = sidereal(h) - ra, cd = Math.cos(dec), sd = Math.sin(dec)
  return [0, 1, 2].map(i => sd * POLE[i] + cd * (Math.cos(H) * EQ[i] + Math.sin(H) * WEST[i]))
}

// how dark the sky is, 0 day .. 1 full night (astronomical twilight)
export function darkness(h) {
  const a = sunAltAz(h).alt / D2R
  return Math.min(1, Math.max(0, (-a - 3) / 11))
}
