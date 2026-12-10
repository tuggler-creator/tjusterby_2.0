// ETRS-TM35FIN (EPSG:3067): transverse Mercator on GRS80, central meridian 27° E, scale 0.9996, false easting 500 km.
// The National Land Survey of Finland's elevation models are gridded in it. No DOM, no IO.
const a = 6378137, f = 1 / 298.257222101, k0 = .9996, E0 = 500000, L0 = 27 * Math.PI / 180
const n = f / (2 - f), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64)
const al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240]
const be = [n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480]
const de = [2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15]
const e2 = f * (2 - f), e = Math.sqrt(e2)

// latitude, longitude (degrees) to [easting, northing] in metres
export function toTM35(lat, lon) {
  const p = lat * Math.PI / 180, l = lon * Math.PI / 180 - L0
  const t = Math.sinh(Math.atanh(Math.sin(p)) - e * Math.atanh(e * Math.sin(p)))
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t))
  let x = xi, y = eta
  for (let j = 1; j <= 3; j++) { x += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); y += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta) }
  return [E0 + k0 * A * y, k0 * A * x]
}
// [easting, northing] to [latitude, longitude] in degrees
export function fromTM35(E, N) {
  const xi = N / (k0 * A), eta = (E - E0) / (k0 * A)
  let x = xi, y = eta
  for (let j = 1; j <= 3; j++) { x -= be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); y -= be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta) }
  const chi = Math.asin(Math.sin(x) / Math.cosh(y))
  let p = chi
  for (let j = 1; j <= 3; j++) p += de[j - 1] * Math.sin(2 * j * chi)
  return [p * 180 / Math.PI, (L0 + Math.atan2(Math.sinh(y), Math.cos(x))) * 180 / Math.PI]
}
