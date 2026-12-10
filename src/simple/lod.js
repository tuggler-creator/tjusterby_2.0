// How finely the simplified map's ground is drawn (issue #136): no DOM, no three.js.
export const CHUNK = 128 // a chunk's side, units
// the points' spacing in units for chunk (ci, cj) seen from cam ({ x, y, z }): a half close by (the height grid is 0.625
// apart; not on low quality), 1, 2, 4, then 8 far off
// (how far: from the camera to the chunk's nearest point, height included)
export function chunkLod(ci, cj, cam, low = false) {
  const x0 = ci * CHUNK, z0 = cj * CHUNK
  const dx = Math.max(x0 - cam.x, 0, cam.x - x0 - CHUNK), dz = Math.max(z0 - cam.z, 0, cam.z - z0 - CHUNK)
  const d = Math.hypot(dx, dz, Math.max(0, cam.y))
  const k = low ? .6 : 1
  return d < 70 && !low ? .5 : d < 160 * k ? 1 : d < 420 * k ? 2 : d < 1100 * k ? 4 : 8
}
