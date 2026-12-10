// The driver: a slim young man with glasses, a grey hoodie and a red baseball cap; both hands on the wheel
// until he takes his phone from its clip, and one hand on the wheel once the music plays. His arms reach by two-bone IK; his face smiles when the song starts. And the phone, whose screen
// is painted on a canvas: the lock screen, the player, then the song playing.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { fleeceTexture } from './textures.js'
import { DRIVER, T, hour } from '../lib/timeline.js'
import { smooth, mix, clamp, noise1 } from '../lib/rand.js'

export const DRV = -.38
export const PHONE_AT = new THREE.Vector3(-.15, 1.03, -.2) // where he holds the phone up, in cabin space
const HOLDER = new THREE.Vector3(.36, .965, -.02) // the clip on the dash where the phone sits
export const SONG = { title: 'Easy Lover', artist: 'Philip Bailey & Phil Collins', length: 306 }

const SKIN = 0xd99a7c, SKIN_SH = 0xb87a62
function put(g, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  g = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k)
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)))
}
// merges mixed parts: all made non-indexed with only position, normal and uv, so mergeGeometries never refuses
const merge = l => mergeGeometries(l.map(g => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k); return g }))

// a limb segment: a capsule from the origin along +y, length l
const segment = (r0, r1, l) => {
  const g = new THREE.CylinderGeometry(r1, r0, l, 14, 3).translate(0, l / 2, 0)
  return merge([put(g), put(new THREE.SphereGeometry(r0, 14, 8)), put(new THREE.SphereGeometry(r1, 14, 8), { y: l })])
}
const UP = new THREE.Vector3(0, 1, 0)
function aim(obj, from, to) {
  obj.position.copy(from)
  obj.quaternion.setFromUnitVectors(UP, to.clone().sub(from).normalize())
}
// two bones from a to the target, the elbow bending towards pole
function ik(a, target, l1, l2, pole) {
  const d = target.clone().sub(a), dist = clamp(d.length(), .05, l1 + l2 - 1e-3)
  const dir = d.normalize()
  const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - x * x))
  const side = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize()
  return a.clone().addScaledVector(dir, x).addScaledVector(side, h)
}

// the in-film clock, 24-hour, as the phone and the radio show it
const clock = t => { const h = hour(t) % 24; return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}` }

// ---- the phone and its screen
const PW = 512, PH = 1056
function screenPainter() {
  const c = document.createElement('canvas'); c.width = PW; c.height = PH
  const g = c.getContext('2d')
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
  const font = (w, px, f = 'Rubik') => `${w} ${px}px "${f}", Arial, sans-serif`
  let last = ''
  function art(x, y, s) {
    // a made-up cover: a striped sunset over a neon grid, nothing like the record's own
    const gr = g.createLinearGradient(0, y, 0, y + s)
    gr.addColorStop(0, '#2a0b5c'); gr.addColorStop(.45, '#e0307a'); gr.addColorStop(.62, '#ffb03a'); gr.addColorStop(1, '#14002a')
    g.fillStyle = gr; g.fillRect(x, y, s, s)
    g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip()
    g.fillStyle = '#ffe14a'; g.beginPath(); g.arc(x + s / 2, y + s * .58, s * .26, Math.PI, 0); g.fill()
    g.fillStyle = '#2a0b5c'
    for (let i = 0; i < 6; i++) g.fillRect(x, y + s * (.42 + i * .03), s, 3 + i * 1.3)
    g.strokeStyle = '#38f0ff'; g.lineWidth = 2
    for (let i = 0; i <= 10; i++) { g.beginPath(); g.moveTo(x + s / 2, y + s * .6); g.lineTo(x + i * s / 10 * 2 - s / 2, y + s); g.stroke() }
    for (let i = 0; i < 6; i++) { const yy = y + s * .6 + (s * .4) * (i / 6) ** 1.8; g.beginPath(); g.moveTo(x, yy); g.lineTo(x + s, yy); g.stroke() }
    g.restore()
  }
  // a made-up arena battle game, the kind with towers, a river, two bridges, little troops and a hand of cards
  function game(t) {
    const top = 80, ah = 760
    // the arena: grass in two tones, a stone border
    g.fillStyle = '#5b3c22'; g.fillRect(0, top, PW, ah)
    for (let r = 0; r < 16; r++) for (let c = 0; c < 8; c++) { g.fillStyle = (r + c) % 2 ? '#6fbf4a' : '#64b242'; g.fillRect(24 + c * 58, top + 20 + r * 45, 58, 45) }
    // the river and its bridges
    const ry = top + ah / 2
    g.fillStyle = '#3aa6e8'; g.fillRect(24, ry - 20, PW - 48, 40)
    g.fillStyle = '#9ad8ff'; for (let i = 0; i < 8; i++) g.fillRect(40 + ((i * 70 + t * 40) % (PW - 90)), ry - 4, 26, 4)
    g.fillStyle = '#a0703a'; for (const x of [110, PW - 160]) { g.fillRect(x, ry - 30, 50, 60); g.fillStyle = '#7a5228'; g.fillRect(x, ry - 30, 50, 6); g.fillRect(x, ry + 24, 50, 6); g.fillStyle = '#a0703a' }
    // towers: the enemy's red at the top, ours blue below; a crown on each king's tower
    const tower = (x, y, col, w, king) => {
      g.fillStyle = '#8a8a96'; g.fillRect(x - w / 2, y - w * .2, w, w * .9)
      g.fillStyle = col; g.fillRect(x - w / 2 + 6, y - w * .55, w - 12, w * .45)
      g.fillStyle = '#4a4a56'; for (let i = 0; i < 4; i++) g.fillRect(x - w / 2 + 6 + i * (w - 12) / 3.5, y - w * .65, (w - 12) / 7, 12)
      if (king) { g.fillStyle = '#ffd23a'; g.beginPath(); g.moveTo(x - 18, y - w * .7); g.lineTo(x - 18, y - w * .9); g.lineTo(x - 8, y - w * .8); g.lineTo(x, y - w * .95); g.lineTo(x + 8, y - w * .8); g.lineTo(x + 18, y - w * .9); g.lineTo(x + 18, y - w * .7); g.fill() }
      // its health bar
      g.fillStyle = '#222'; g.fillRect(x - w / 2, y + w * .75, w, 10); g.fillStyle = col; g.fillRect(x - w / 2 + 2, y + w * .75 + 2, (w - 4) * .8, 6)
    }
    tower(PW / 2, top + 95, '#e04848', 96, true); tower(135, top + 200, '#e04848', 70); tower(PW - 135, top + 200, '#e04848', 70)
    tower(PW / 2, top + ah - 110, '#3a7ae0', 96, true); tower(135, top + ah - 215, '#3a7ae0', 70); tower(PW - 135, top + ah - 215, '#3a7ae0', 70)
    // a few troops marching to the bridges
    for (const [x0, y0, col, dir] of [[150, 560, '#3a7ae0', -1], [380, 600, '#3a7ae0', -1], [140, 300, '#e04848', 1], [370, 330, '#e04848', 1]]) {
      const y = y0 + dir * ((t * 30) % 70)
      g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(x0, y + 14, 16, 6, 0, 0, 7); g.fill()
      g.fillStyle = col; g.beginPath(); g.arc(x0, y, 15, 0, 7); g.fill()
      g.fillStyle = '#f4d0a8'; g.beginPath(); g.arc(x0, y - 16, 9, 0, 7); g.fill()
    }
    // the hand of cards and the elixir bar
    g.fillStyle = '#2a1a4a'; g.fillRect(0, top + ah, PW, PH - top - ah)
    // four cards: a fireball, a knight, a goblin and a volley of arrows, each in a gold-trimmed frame with its picture,
    // a name strip and its cost in a purple drop
    const cards = [['#ffb04a', '#e8541a'], ['#6ac8ff', '#2a5ad0'], ['#a8ec5a', '#3a9a2a'], ['#6ad860', '#1f7a3a']]
    const pic = (i, cx, cy) => {
      g.save(); g.translate(cx, cy)
      if (i === 0) { // the fireball: a flaming ball with a tail
        g.fillStyle = '#ff6a1a'; g.beginPath(); g.moveTo(-30, -24); g.quadraticCurveTo(-4, -10, 14, -14); g.quadraticCurveTo(0, 0, 14, 14); g.quadraticCurveTo(-6, 10, -30, 24); g.quadraticCurveTo(-14, 0, -30, -24); g.fill()
        g.fillStyle = '#ffd23a'; g.beginPath(); g.arc(10, 0, 17, 0, 7); g.fill()
        g.fillStyle = '#fff6c0'; g.beginPath(); g.arc(14, -4, 8, 0, 7); g.fill()
      } else if (i === 1) { // the knight: a steel helmet with a visor and a red plume
        g.fillStyle = '#e04848'; g.beginPath(); g.ellipse(0, -30, 7, 14, 0, 0, 7); g.fill()
        g.fillStyle = '#c8ccd4'; roundRect(g, -22, -20, 44, 46, 16); g.fill()
        g.fillStyle = '#8a8e98'; g.fillRect(-22, 2, 44, 6)
        g.fillStyle = '#20242c'; g.fillRect(-16, -6, 32, 6); g.fillRect(-2, -6, 4, 22)
        g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(-16, -16, 6, 14)
      } else if (i === 2) { // the goblin: green face, pointy ears, a grin
        g.fillStyle = '#4ab83a'
        g.beginPath(); g.moveTo(-18, -6); g.lineTo(-36, -18); g.lineTo(-20, 6); g.fill()
        g.beginPath(); g.moveTo(18, -6); g.lineTo(36, -18); g.lineTo(20, 6); g.fill()
        g.beginPath(); g.arc(0, 2, 22, 0, 7); g.fill()
        g.fillStyle = '#fff'; g.beginPath(); g.arc(-8, -2, 6, 0, 7); g.arc(8, -2, 6, 0, 7); g.fill()
        g.fillStyle = '#111'; g.beginPath(); g.arc(-7, -1, 3, 0, 7); g.arc(9, -1, 3, 0, 7); g.fill()
        g.strokeStyle = '#1a3a12'; g.lineWidth = 3; g.beginPath(); g.arc(0, 8, 9, .2, Math.PI - .2); g.stroke()
        g.fillStyle = '#8a4a1a'; g.beginPath(); g.ellipse(0, -18, 16, 6, 0, Math.PI, 0); g.fill()
      } else { // the arrows: three shafts with fletching, flying up
        for (const dx of [-16, 0, 16]) {
          g.save(); g.translate(dx, 4); g.rotate(-.5)
          g.fillStyle = '#8a5a2a'; g.fillRect(-2, -26, 4, 46)
          g.fillStyle = '#d8dce4'; g.beginPath(); g.moveTo(0, -36); g.lineTo(-7, -24); g.lineTo(7, -24); g.fill()
          g.fillStyle = '#f4f0e8'; g.beginPath(); g.moveTo(-2, 14); g.lineTo(-8, 24); g.lineTo(-2, 22); g.moveTo(2, 14); g.lineTo(8, 24); g.lineTo(2, 22); g.fill()
          g.restore()
        }
      }
      g.restore()
    }
    const names = ['ELD', 'RIDDARE', 'GOBLIN', 'PILAR']
    cards.forEach(([a, b], i) => {
      const sel = i === 1 && DRIVER.thumb(t) > .5, lift = sel ? 14 : 0
      const x = 30 + i * 118, y = top + ah + 22 - lift
      g.fillStyle = '#1a0e30'; roundRect(g, x - 4, y - 4, 110, 138, 13); g.fill()
      g.fillStyle = '#e8b83a'; roundRect(g, x - 1, y - 1, 104, 132, 11); g.fill() // the gold trim
      const gr = g.createLinearGradient(0, y, 0, y + 130); gr.addColorStop(0, a); gr.addColorStop(1, b)
      g.fillStyle = gr; roundRect(g, x + 3, y + 3, 96, 124, 9); g.fill()
      g.fillStyle = 'rgba(255,255,255,.18)'; roundRect(g, x + 7, y + 7, 88, 36, 7); g.fill() // a sheen
      pic(i, x + 51, y + 58)
      g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x + 3, y + 104, 96, 20)
      g.fillStyle = '#fff'; g.font = font(700, 15); g.textAlign = 'center'; g.fillText(names[i], x + 51, y + 120)
      // the cost: a purple drop with a white number
      g.fillStyle = '#b02ad8'; g.beginPath(); g.moveTo(x + 14, y - 6); g.quadraticCurveTo(x + 30, y + 14, x + 14, y + 30); g.quadraticCurveTo(x - 2, y + 14, x + 14, y - 6); g.fill()
      g.strokeStyle = '#f4d8ff'; g.lineWidth = 2; g.stroke()
      g.fillStyle = '#fff'; g.font = font(800, 18); g.fillText(String([4, 3, 2, 3][i]), x + 14, y + 21)
      if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 4; roundRect(g, x - 4, y - 4, 110, 138, 13); g.stroke() }
    })
    const elixir = 5 + 3 * ((t * .3) % 1)
    g.fillStyle = '#120828'; roundRect(g, 30, PH - 44, PW - 60, 28, 14); g.fill()
    g.fillStyle = '#d040e8'; roundRect(g, 32, PH - 42, (PW - 64) * elixir / 10, 24, 12); g.fill()
    g.fillStyle = '#fff'; g.font = font(700, 22); g.textAlign = 'center'; g.fillText(String(Math.floor(elixir)), 50, PH - 23)
    // the timer and crowns at the top
    g.fillStyle = 'rgba(0,0,0,.55)'; roundRect(g, PW - 150, top + 8, 130, 44, 12); g.fill()
    g.fillStyle = '#fff'; g.font = font(700, 26); g.fillText('1:' + String(42 - Math.floor(t * 4) % 40).padStart(2, '0'), PW - 85, top + 40)
  }
  function draw(state, t) {
    const playing = state === 2, el = playing ? Math.max(0, t - T.tap) : 0
    const key = `${clock(t)}:${state}:${Math.floor((state === 0 ? t : el) * (state === 0 ? 10 : 4))}:${DRIVER.thumb(t) > .7 ? 1 : 0}`
    if (key === last) return
    last = key
    const bg = g.createLinearGradient(0, 0, PW, PH)
    if (state === 0) { bg.addColorStop(0, '#103a6a'); bg.addColorStop(1, '#3a0e4a') } else { bg.addColorStop(0, '#24123c'); bg.addColorStop(1, '#0a0a18') }
    g.fillStyle = bg; g.fillRect(0, 0, PW, PH)
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
    // the status bar
    g.font = font(500, 26); g.textAlign = 'left'; g.fillText(clock(t), 40, 52)
    g.textAlign = 'right'; g.fillText('4G  84 %', PW - 40, 52)
    g.textAlign = 'center'
    if (state === 0) { game(t)
    } else {
      g.font = font(500, 26); g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText(playing ? 'SPELAS NU' : 'SPELLISTA · BÄNGERIN', PW / 2, 110)
      art(56, 150, PW - 112)
      g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = font(700, 44); g.fillText(SONG.title, 56, 640)
      g.font = font(400, 28); g.fillStyle = 'rgba(255,255,255,.75)'; g.fillText(SONG.artist, 56, 684)
      // the progress bar
      const k = Math.min(1, el / SONG.length)
      g.fillStyle = 'rgba(255,255,255,.22)'; roundRect(g, 56, 740, PW - 112, 8, 4); g.fill()
      g.fillStyle = '#ff5fae'; roundRect(g, 56, 740, (PW - 112) * Math.max(.012, k), 8, 4); g.fill()
      g.beginPath(); g.arc(56 + (PW - 112) * k, 744, 13, 0, 7); g.fillStyle = '#fff'; g.fill()
      g.font = font(400, 22); g.fillStyle = 'rgba(255,255,255,.7)'
      const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
      g.fillText(mmss(el), 56, 784); g.textAlign = 'right'; g.fillText('-' + mmss(SONG.length - el), PW - 56, 784)
      // the controls: previous, play or pause, next
      const cy = 880, pressed = !playing && DRIVER.thumb(t) > .7
      g.fillStyle = '#fff'
      tri(g, 150, cy, -1); tri(g, 128, cy, -1); g.fillRect(104, cy - 22, 6, 44)
      tri(g, PW - 150, cy, 1); tri(g, PW - 128, cy, 1); g.fillRect(PW - 110, cy - 22, 6, 44)
      g.beginPath(); g.arc(PW / 2, cy, pressed ? 56 : 62, 0, 7); g.fillStyle = pressed ? '#ffd0e8' : '#fff'; g.fill()
      g.fillStyle = '#24123c'
      if (playing) { g.fillRect(PW / 2 - 18, cy - 24, 12, 48); g.fillRect(PW / 2 + 6, cy - 24, 12, 48) }
      else { g.beginPath(); g.moveTo(PW / 2 - 14, cy - 26); g.lineTo(PW / 2 + 26, cy); g.lineTo(PW / 2 - 14, cy + 26); g.fill() }
      if (playing) {
        // a little equaliser dancing over the art
        for (let i = 0; i < 5; i++) { const h = 18 + 30 * Math.abs(Math.sin(el * (5 + i * 1.7) + i)); g.fillStyle = '#38f0ff'; g.fillRect(PW - 100 + i * 12, 600 - h, 8, h) }
      }
    }
    tex.needsUpdate = true
  }
  return { tex, draw }
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath() }
function tri(g, x, y, dir) { g.beginPath(); g.moveTo(x - dir * 14, y - 20); g.lineTo(x + dir * 14, y); g.lineTo(x - dir * 14, y + 20); g.fill() }

export function buildDriver({ env }) {
  const d = new THREE.Group()
  const fleece = fleeceTexture(); fleece.repeat.set(2, 2)
  const M = {
    jacket: new THREE.MeshStandardMaterial({ map: fleece, roughness: .92 }), // the hoodie
    cap: new THREE.MeshStandardMaterial({ color: 0xc41e2a, roughness: .75 }),
    capDark: new THREE.MeshStandardMaterial({ color: 0x8e141c, roughness: .8 }),
    cord: new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: .7 }),
    skin: new THREE.MeshStandardMaterial({ color: SKIN, roughness: .62 }),
    skinSh: new THREE.MeshStandardMaterial({ color: SKIN_SH, roughness: .7 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: .9 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x14110f, roughness: .5 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: .3 }),
    jeans: new THREE.MeshStandardMaterial({ color: 0x2c3a5a, roughness: .8 }),
    lip: new THREE.MeshStandardMaterial({ color: 0x8a3a34, roughness: .5 }),
    iris: new THREE.MeshStandardMaterial({ color: 0x2a4a6a, roughness: .2 }),
  }

  // torso: a slim young man in a grey hoodie, slightly slouched
  const torso = new THREE.Group()
  const body = new THREE.LatheGeometry([[0, -.02], [.12, 0], [.135, .12], [.14, .3], [.145, .42], [.125, .5], [.06, .55], [0, .56]].map(([r, y]) => new THREE.Vector2(r, y)), 28)
  torso.add(new THREE.Mesh(put(body, { sz: .68 }), M.jacket))
  torso.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.126, .124, .04, 28, 1, true), { y: .015, sz: .68 }), M.jacket)) // the ribbed hem
  // the hood, bunched round the back of the neck and lying on the shoulders
  torso.add(new THREE.Mesh(put(new THREE.TorusGeometry(.068, .03, 10, 28, Math.PI * 1.25), { y: .545, rx: Math.PI / 2, rz: Math.PI * .375, sy: .85 }), M.jacket))
  torso.add(new THREE.Mesh(put(new THREE.SphereGeometry(.085, 20, 14), { x: -.1, y: .5, sx: .45, sy: .75, sz: .95 }), M.jacket))
  // the drawstrings and the front pocket
  for (const sd of [-1, 1]) {
    torso.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.0035, .0035, .13, 6), { x: .095, y: .47, z: sd * .03, rz: .12 }), M.cord))
    torso.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.005, .005, .016, 8), { x: .087, y: .4, z: sd * .03, rz: .12 }), M.dark))
  }
  torso.add(new THREE.Mesh(put(new RoundedBoxGeometry(.012, .1, .17, 2, .005), { x: .132, y: .16 }), M.jacket))
  torso.position.set(-.46, .4, DRV)
  torso.rotation.z = .16 // leaning back
  d.add(torso)
  // thighs and shins, out of sight mostly
  for (const sd of [-1, 1]) {
    const th = new THREE.Mesh(segment(.06, .052, .42), M.jeans); aim(th, new THREE.Vector3(-.4, .46, DRV + sd * .09), new THREE.Vector3(.0, .5, DRV + sd * .11)); d.add(th)
    const sh = new THREE.Mesh(segment(.05, .042, .42), M.jeans); aim(sh, new THREE.Vector3(.0, .5, DRV + sd * .11), new THREE.Vector3(.25, .14, DRV + sd * .11)); d.add(sh)
  }

  // the head: kept simple. A rounded head, small nose, ears, eyes behind thin round glasses, a mouth that smiles,
  // fair hair showing under the hat
  const head = new THREE.Group(), face = new THREE.Group()
  head.add(face)
  face.add(new THREE.Mesh(put(new THREE.SphereGeometry(.095, 32, 24), { sy: 1.1, sz: .92 }), M.skin))
  face.add(new THREE.Mesh(put(new THREE.SphereGeometry(.016, 14, 10), { x: .094, y: -.016, sx: 1.2, sy: .9, sz: .85 }), M.skin)) // the nose
  for (const sd of [-1, 1]) {
    face.add(new THREE.Mesh(put(new THREE.SphereGeometry(.02, 14, 10), { x: -.008, y: -.01, z: sd * .088, sx: .75, sy: 1.25, sz: .3 }), M.skinSh)) // ears
    const eye = new THREE.Group()
    eye.add(new THREE.Mesh(put(new THREE.SphereGeometry(.013, 16, 12), { sx: .55 }), M.white))
    eye.add(new THREE.Mesh(put(new THREE.SphereGeometry(.0072, 12, 8), { x: .0055, sx: .5 }), M.iris))
    eye.position.set(.083, .008, sd * .034)
    face.add(eye)
  }
  // the glasses: two thin round rims, a bridge, the arms back to the ears
  const glasses = merge([
    ...[-1, 1].map(sd => put(new THREE.TorusGeometry(.021, .0023, 8, 32), { x: .1, y: .008, z: sd * .035, ry: Math.PI / 2 })),
    put(new THREE.CylinderGeometry(.0018, .0018, .028, 6), { x: .104, y: .012, rx: Math.PI / 2 }),
    ...[-1, 1].map(sd => put(new THREE.CylinderGeometry(.0018, .0018, .1, 6), { x: .05, y: .01, z: sd * .07, rz: Math.PI / 2, ry: sd * .32 })),
  ])
  face.add(new THREE.Mesh(glasses, M.dark))
  face.add(new THREE.Mesh(merge([-1, 1].map(sd => put(new THREE.CircleGeometry(.0205, 24), { x: .1, y: .008, z: sd * .035, ry: Math.PI / 2 }))), new THREE.MeshStandardMaterial({ color: 0xbfd8ff, transparent: true, opacity: .12, roughness: .05, metalness: .3, envMap: env, side: THREE.DoubleSide, depthWrite: false })))
  // fair hair under the hat: at the back and over the ears
  face.add(new THREE.Mesh(put(new THREE.SphereGeometry(.099, 24, 12, -Math.PI * .45, Math.PI * .9, Math.PI * .3, Math.PI * .26), { sy: 1.08 }), M.hair))
  for (const sd of [-1, 1]) face.add(new THREE.Mesh(put(new THREE.SphereGeometry(.03, 12, 8), { x: .005, y: .03, z: sd * .082, sx: 1.4, sy: .9, sz: .5 }), M.hair))
  // the mouth is rebuilt from the smile
  const mouth = new THREE.Mesh(new THREE.BufferGeometry(), M.lip)
  face.add(mouth)
  const curve = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 16, r, 6)
  let lastSmile = -1
  function setFace(smile) {
    if (Math.abs(smile - lastSmile) < .01) return
    lastSmile = smile
    const up = .011 * smile, wide = .005 * smile
    mouth.geometry.dispose()
    mouth.geometry = curve([[.078, -.042 + up, -.024 - wide], [.088, -.048 + up * .3, -.011], [.091, -.049 - .002 * smile, 0], [.088, -.048 + up * .3, .011], [.078, -.042 + up, .024 + wide]], .003)
  }
  setFace(0)
  // the cap: a red six-panel baseball cap with a button on top and a curved brim, worn forwards
  const hat = new THREE.Group()
  hat.add(new THREE.Mesh(put(new THREE.SphereGeometry(.101, 36, 16, 0, Math.PI * 2, 0, Math.PI / 2), { sy: .9 }), M.cap))
  // the crown's lower band comes down snug round the head, so no forehead shows between the cap and its brim
  hat.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.101, .099, .03, 36, 1, true), { y: -.015 }), M.cap))
  // the sweatband's dark edge, round the back and sides only: none of it shows above the brim
  hat.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.1, .099, .006, 36, 1, true, Math.PI / 2 + 1.05, Math.PI * 2 - 2.1), { y: -.031 }), M.capDark))
  // the panels' seams and the eyelets
  const seams = []
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + Math.PI / 6
    const pts = []
    for (let k = 0; k <= 12; k++) { const ph = k / 12 * Math.PI / 2; pts.push(new THREE.Vector3(Math.cos(a) * Math.cos(ph) * .1025, Math.sin(ph) * .0915, Math.sin(a) * Math.cos(ph) * .1025)) }
    seams.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, .0012, 4))
    seams.push(put(new THREE.CircleGeometry(.0028, 8), { x: Math.cos(a) * .076, y: .062, z: Math.sin(a) * .076, ry: -a + Math.PI / 2, rx: -.8 }))
  }
  hat.add(new THREE.Mesh(merge(seams), M.capDark))
  hat.add(new THREE.Mesh(put(new THREE.SphereGeometry(.009, 12, 8), { y: .091, sy: .6 }), M.cap)) // the button
  // the brim: a half-ellipse, curved down at the sides
  const brimShape = new THREE.Shape()
  brimShape.moveTo(0, -.092)
  brimShape.absellipse(0, 0, .085, .092, -Math.PI / 2, Math.PI / 2, false)
  brimShape.lineTo(0, -.092)
  const brimG = new THREE.ExtrudeGeometry(brimShape, { depth: .006, bevelEnabled: true, bevelThickness: .002, bevelSize: .002, bevelSegments: 2, curveSegments: 24 })
  brimG.rotateX(Math.PI / 2)
  const bp = brimG.attributes.position
  for (let i = 0; i < bp.count; i++) { const z = bp.getZ(i), x = bp.getX(i); bp.setY(i, bp.getY(i) - 2.2 * z * z * Math.min(1, x / .05)) } // curved down at the sides, but flush with the band where it joins
  brimG.computeVertexNormals()
  const brim = new THREE.Mesh(brimG, M.cap)
  brim.position.set(.05, -.024, 0); brim.rotation.z = -.08 // its root sunk into the band: no gap at the seam
  hat.add(brim)
  hat.position.set(-.004, .05, 0); hat.rotation.z = .1
  head.add(hat)
  // the neck under the collar
  const neck = new THREE.Mesh(put(new THREE.CylinderGeometry(.038, .042, .1, 16), {}), M.skin)
  d.add(neck)
  d.add(head)

  // arms: upper and lower segments in the jacket's sleeve, a hand at the end
  const UL = .3, LL = .29
  const mkArm = () => {
    const up = new THREE.Mesh(segment(.05, .042, UL), M.jacket), lo = new THREE.Mesh(segment(.042, .036, LL), M.jacket)
    const hand = new THREE.Group()
    hand.add(new THREE.Mesh(put(new RoundedBoxGeometry(.07, .025, .058, 3, .01), {}), M.skin))
    for (let i = 0; i < 4; i++) hand.add(new THREE.Mesh(put(new THREE.CapsuleGeometry(.0072, .034, 4, 8), { x: .042, y: -.005, z: -.021 + i * .014, rz: -Math.PI / 2 - .5 }), M.skin))
    const thumb = new THREE.Group(); thumb.position.set(.017, .004, .03)
    thumb.add(new THREE.Mesh(put(new THREE.CapsuleGeometry(.0085, .03, 4, 8), { x: .019, rz: -Math.PI / 2, ry: -.5 }), M.skin))
    hand.add(thumb)
    // the cuff of the sleeve
    hand.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.038, .038, .03, 14), { x: -.045, rz: Math.PI / 2 }), M.jacket))
    d.add(up, lo, hand)
    return { up, lo, hand, thumb }
  }
  const armL = mkArm(), armR = mkArm()

  // the phone
  const phone = new THREE.Group()
  const screen = screenPainter()
  phone.add(new THREE.Mesh(new RoundedBoxGeometry(.075, .155, .009, 4, .008), new THREE.MeshStandardMaterial({ color: 0x18181c, roughness: .25, metalness: .6, envMap: env })))
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(.069, .143), new THREE.MeshStandardMaterial({ map: screen.tex, emissiveMap: screen.tex, emissive: 0xffffff, emissiveIntensity: .8, roughness: .6, metalness: 0, color: 0x000000 }))
  scr.position.z = .0047
  phone.add(scr)
  // the back: a dark blue-grey gradient with a sheen, the maker's name running lengthwise near the edge, and the camera
  // module in the top corner
  {
    const bc = document.createElement('canvas'); bc.width = 300; bc.height = 620
    const g = bc.getContext('2d')
    const gr = g.createLinearGradient(0, 0, 300, 620); gr.addColorStop(0, '#2a3446'); gr.addColorStop(.55, '#161c28'); gr.addColorStop(1, '#232a3a')
    g.fillStyle = gr; g.fillRect(0, 0, 300, 620)
    const sheen = g.createLinearGradient(0, 0, 300, 160); sheen.addColorStop(0, 'rgba(255,255,255,0)'); sheen.addColorStop(.5, 'rgba(255,255,255,.07)'); sheen.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = sheen; g.fillRect(0, 0, 300, 620)
    // lengthwise along the long edge opposite the camera, about the middle, where the shots can see it
    g.save(); g.translate(256, 335); g.rotate(-Math.PI / 2)
    g.fillStyle = 'rgba(214,220,232,.9)'; g.textBaseline = 'middle'; g.textAlign = 'left'
    g.font = '500 40px "Rubik", Arial, sans-serif'; g.fillText('realme', 0, 0)
    g.font = '400 30px "Rubik", Arial, sans-serif'; g.fillText('C100', 150, 2)
    g.restore()
    const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 8
    const back = new THREE.Mesh(new THREE.PlaneGeometry(.069, .143), new THREE.MeshStandardMaterial({ map: bt, roughness: .35, metalness: .3, envMap: env, envMapIntensity: .5 }))
    back.position.z = -.0047; back.rotation.y = Math.PI
    phone.add(back)
    // the camera module: a raised rounded square with two lenses and a flash (on the back's top corner, seen from behind)
    const cam = new THREE.Group()
    cam.add(new THREE.Mesh(new RoundedBoxGeometry(.026, .03, .0022, 3, .0008), new THREE.MeshStandardMaterial({ color: 0x0c0f16, roughness: .2, metalness: .6, envMap: env })))
    const lensM = new THREE.MeshStandardMaterial({ color: 0x05060a, roughness: .05, metalness: .2, envMap: env, envMapIntensity: 1.2 })
    const ringM = new THREE.MeshStandardMaterial({ color: 0x9aa2b0, roughness: .3, metalness: .9, envMap: env })
    for (const y of [.0065, -.0055]) {
      cam.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.0052, .0052, .0012, 24).rotateX(Math.PI / 2), { y, z: -.0012 }), ringM))
      cam.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.004, .004, .0014, 24).rotateX(Math.PI / 2), { y, z: -.0014 }), lensM))
    }
    cam.add(new THREE.Mesh(put(new THREE.CylinderGeometry(.0016, .0016, .0012, 12).rotateX(Math.PI / 2), { x: .0085, y: .0118, z: -.0012 }), new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0x302a20, roughness: .4 })))
    cam.position.set(.02, .052, -.0058)
    phone.add(cam)
  }
  d.add(phone)
  // a small clip on the dash to hold it
  const clip = new THREE.Mesh(new RoundedBoxGeometry(.05, .03, .03, 2, .008), M.dark)
  clip.position.copy(HOLDER).add(new THREE.Vector3(.02, -.08, 0)); d.add(clip)

  const v = (x, y, z) => new THREE.Vector3(x, y, z)
  const tmp = new THREE.Vector3()
  // world-of-the-cabin anchors
  const shoulder = sd => torso.localToWorld(v(.02, .48, sd * .155))

  const KNOB = v(.07, .79, 0) // the shifter's handle, where his right hand rests once the music plays
  const SEAT = v(-.6, 1.05, -.2) // the clip holds the phone tilted towards the driver's seat
  const qClip = new THREE.Quaternion(), qHeld = new THREE.Quaternion(), m4 = new THREE.Matrix4()
  const faceQ = (from, to, out) => out.setFromRotationMatrix(m4.lookAt(to, from, v(0, 1, 0))) // +z towards to

  d.userData.update = (t, { steerPivot, accelKick }) => {
    d.updateMatrixWorld(true)
    const lift = DRIVER.lift(t), look = DRIVER.look(t), smile = DRIVER.smile(t), thumb = DRIVER.thumb(t), state = DRIVER.screen(t)
    const reach = DRIVER.reach(t), cruise = DRIVER.cruise(t)
    // breathing and the car's motion through the body
    torso.rotation.z = .16 + .012 * Math.sin(t * 1.6) + accelKick * .05
    torso.rotation.x = .02 * noise1(t * .5, 4)
    torso.updateMatrixWorld(true)
    const neckBase = d.worldToLocal(torso.localToWorld(v(0, .56, 0)))
    neck.position.copy(neckBase).add(v(.01, .04, 0)); neck.rotation.z = .1
    // the head: on the road, or turned down to the phone; nods along a little once the music plays
    const playing = t > T.tap ? smooth(T.tap + .6, T.tap + 1.6, t) : 0
    const nod = playing * .045 * Math.max(0, Math.sin((t - T.tap) * Math.PI * 2 * (118 / 60) / 2)) ** 2
    head.position.copy(neckBase).add(v(.03, .14, 0))
    head.rotation.set(0, 0, 0)
    head.rotation.order = 'YXZ'
    head.rotation.y = -.55 * look - .05 * Math.sin(t * .4) * (1 - look) + .1 * accelKick - .18 * smile * (1 - smooth(T.tap + 3.5, T.tap + 5, t))
    head.rotation.z = -.32 * look - nod + accelKick * .12 + .04
    head.rotation.x = .06 * look
    setFace(smile)
    head.updateMatrixWorld(true)

    // the phone sits in its clip until his hand takes it, rides in his hand while he uses it, and goes back
    const eyes = d.worldToLocal(head.localToWorld(v(.08, .01, 0)))
    const hold = PHONE_AT.clone().add(v(0, .005 * Math.sin(t * 2.1), .004 * Math.sin(t * 1.7)))
    faceQ(HOLDER, SEAT, qClip); faceQ(hold, eyes, qHeld)
    const k = smooth(0, 1, lift)
    phone.position.copy(HOLDER).lerp(hold, k).add(v(-.03, .05, 0).multiplyScalar(Math.sin(Math.PI * k)))
    phone.quaternion.copy(qClip).slerp(qHeld, k)
    phone.rotateZ(.08 * k)
    screen.draw(state, t)
    phone.updateMatrixWorld(true)

    // the hands: the left on the wheel (sliding up to the top once he cruises), the right from the wheel to the
    // phone and back to the shifter
    steerPivot.updateMatrixWorld(true)
    const wheelAt = a => d.worldToLocal(steerPivot.localToWorld(v(Math.cos(a) * .19, Math.sin(a) * .19, 0)))
    const handL = wheelAt(Math.PI * (.8 - .14 * cruise)), handRWheel = wheelAt(Math.PI * .2)
    const grip = d.worldToLocal(phone.localToWorld(v(.0, -.035, -.025)))
    const handR = t < T.phoneDown + .9 ? handRWheel.clone().lerp(grip, reach) : grip.clone().lerp(KNOB, cruise)
    const pose = (arm, sd, target, pole) => {
      const sh = d.worldToLocal(shoulder(sd))
      // a target past his reach: the hand stops where the straight arm ends, never apart from it
      const off = target.clone().sub(sh), reachMax = UL + LL - .004
      if (off.length() > reachMax) target = sh.clone().addScaledVector(off.normalize(), reachMax)
      const el = ik(sh, target, UL, LL, pole)
      aim(arm.up, sh, el); aim(arm.lo, el, target)
      arm.hand.position.copy(target)
      // the hand points along the forearm
      tmp.copy(target).sub(el).normalize()
      arm.hand.quaternion.setFromUnitVectors(v(1, 0, 0), tmp)
    }
    pose(armL, -1, handL, v(-.2, -1, -.6).normalize())
    pose(armR, 1, handR, v(-.2, -1, .6).normalize())
    armR.thumb.rotation.z = -.6 * thumb
    armR.thumb.rotation.y = .3 * thumb
  }
  d.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
  return d
}
