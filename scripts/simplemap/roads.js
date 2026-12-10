// The simplified map's roads (issue #136): OpenStreetMap's ways -> one clean network of two-way roads, in the game's
// own road system (src/world/roadgraph.js: nodes and segments, each segment a road type). No IO.
//
// The steps, in order (buildNetwork):
//  1. pick the prominent roads (pickWays): motorway to tertiary, the longer named roads, the game's own roads
//  2. read them into a graph (graphOf): the ways cut where they share a node and where they leave the board
//  3. roundabouts become one node each (rings)
//  4. divided roads (two one-way carriageways side by side) are pulled onto their middle (collapseDivided)
//  5. nodes close together become one (clusterNodes), a node lying on a road splits it there (snapNodes), and two
//     roads that now run the same way between the same nodes become one (dedupe)
//  6. short dead ends go (pruneSpurs), so do minor roads that run alongside others (thin)
//  7. junctions close together become one (mergeJunctions), a road leaving another at a shallow angle is joined to it
//     further on (spreadArms), and what is left between junctions becomes one segment (contract)
//  8. each segment smoothed, and the network written out (toNet), every road two-way
import { dist, lenOf, pointAt, dirAt, resample, nearestOn, cutAt, simplify, chaikin, unit, angleBetween, pieceGrid, pieceDist, mid } from './geom.js'

// ---------- 1. which ways ----------
export const PRIO = { motorway: 8, trunk: 7, primary: 6, secondary: 5, tertiary: 4, unclassified: 2, residential: 1, living_street: 1, service: 0, track: 0 }
const UNPAVED = new Set(['unpaved', 'gravel', 'dirt', 'ground', 'compacted', 'fine_gravel', 'sand', 'earth', 'grass', 'mud', 'pebblestone'])
const COBBLE = new Set(['sett', 'cobblestone', 'unhewn_cobblestone'])
const yes = v => v === 'yes' || v === 'true' || v === '1'
export const nameOf = t => t['name:sv'] || t.name || ''

// a way's road attributes, or null for what is no road of ours
export function roadOf(t) {
  let cls = t.highway, link = false
  if (!cls || t.area === 'yes') return null
  if (cls.endsWith('_link')) { cls = cls.slice(0, -5); link = true }
  if (!(cls in PRIO)) return null
  // (of the links only the motorway's ramps: the others are slip lanes at a junction)
  if (link && cls !== 'motorway' && cls !== 'trunk') return null
  if ((t.access === 'no' || t.access === 'private') && PRIO[cls] < 4) return null
  const round = t.junction === 'roundabout' || t.junction === 'circular'
  const oneway = t.oneway === '-1' || t.oneway === 'reverse' ? -1 : yes(t.oneway) || round || ((cls === 'motorway' || link) && t.oneway !== 'no') ? 1 : 0
  return {
    cls, link, round, oneway, name: nameOf(t), ref: t.ref || '',
    bridge: !!t.bridge && t.bridge !== 'no', tunnel: !!t.tunnel && t.tunnel !== 'no', layer: parseInt(t.layer) || 0,
    surface: COBBLE.has(t.surface) ? 'cobble' : UNPAVED.has(t.surface) || (cls === 'track' && !t.surface) ? 'unpaved' : 'paved',
  }
}

// The ways to draw: every motorway, trunk, primary, secondary and tertiary road (and the motorway's ramps), and the
// lesser roads whose name runs for at least `minNamed` units on the board, or that `keep` names (the game's own
// roads). `inBoard(p)`; ways come as { id, nodes, pts, tags } with pts in units.
export function pickWays(ways, inBoard, { minNamed = 190, keep = [] } = {}) {
  const keepSet = new Set(keep), lengthOf = new Map(), out = []
  const road = ways.map(w => ({ w, r: roadOf(w.tags || {}) })).filter(o => o.r)
  for (const { w, r } of road) if (r.name) {
    let s = 0
    for (let i = 1; i < w.pts.length; i++) if (inBoard(w.pts[i]) || inBoard(w.pts[i - 1])) s += dist(w.pts[i], w.pts[i - 1])
    lengthOf.set(r.name, (lengthOf.get(r.name) ?? 0) + s)
  }
  for (const { w, r } of road) {
    const major = PRIO[r.cls] >= 4
    if (major || keepSet.has(r.name) || keepSet.has(String(w.id)) || (r.name && PRIO[r.cls] >= 1 && (lengthOf.get(r.name) ?? 0) >= minNamed)) out.push({ ...w, road: r })
  }
  return out
}

// ---------- 2. the graph ----------
// nodes: Map id -> { id, x, z, kind: 'plain' | 'edge' | 'ring', lvl } (lvl 'M' where a motorway runs: nothing else
// joins one there but its ramps); edges: Map id -> { id, a, b, pts, ...road, prio }, pts from a's place to b's
export function graphOf(ways, rect) {
  const G = { nodes: new Map(), edges: new Map(), seq: 0 }
  const inside = p => p[0] >= rect.x0 && p[0] <= rect.x1 && p[1] >= rect.z0 && p[1] <= rect.z1
  const uses = new Map()
  for (const w of ways) for (let i = 0; i < w.nodes.length; i++) if (inside(w.pts[i])) uses.set(w.nodes[i], (uses.get(w.nodes[i]) ?? 0) + 1)
  const node = (id, p, kind = 'plain') => {
    if (!G.nodes.has(id)) G.nodes.set(id, { id, x: p[0], z: p[1], kind })
    return id
  }
  // where piece a-b crosses the board's edge
  const exit = (a, b) => {
    let t = 1
    for (const [k, lo, hi] of [[0, rect.x0, rect.x1], [1, rect.z0, rect.z1]]) {
      const d = b[k] - a[k]
      if (d && b[k] < lo) t = Math.min(t, (lo - a[k]) / d)
      if (d && b[k] > hi) t = Math.min(t, (hi - a[k]) / d)
    }
    return mid(a, b, Math.max(0, t))
  }
  for (const w of ways) {
    let run = null
    const end = b => { run.b = b; if (run.pts.length > 1 && lenOf(run.pts) > 1e-6) addEdge(G, run.a, run.b, run.pts, w.road); run = null }
    for (let i = 0; i < w.pts.length; i++) {
      const p = w.pts[i], id = 'o' + w.nodes[i]
      if (!inside(p)) {
        // leaving the board: the run ends at its edge
        if (run) { const q = exit(w.pts[i - 1], p); run.pts.push(q); end(node(`e${w.id}_${i}`, q, 'edge')) }
        continue
      }
      if (!run) {
        // the way's start, or coming onto the board
        if (i > 0) { const q = exit(p, w.pts[i - 1]); run = { a: node(`e${w.id}_${i}b`, q, 'edge'), pts: [q, p] } }
        else run = { a: node(id, p), pts: [p] }
      } else run.pts.push(p)
      const last = i === w.pts.length - 1
      if (run.pts.length > 1 && ((uses.get(w.nodes[i]) ?? 0) > 1 || last)) {
        end(node(id, p))
        if (!last) run = { a: id, pts: [p] }
      }
    }
  }
  levels(G)
  return G
}
let eseq = 0
export function addEdge(G, a, b, pts, road) {
  const id = 'w' + ++eseq
  // (a piece of a way may come back to where it started: a loop)
  G.edges.set(id, { ...road, id, a, b, pts: pts.map(p => [p[0], p[1]]), prio: PRIO[road.cls] + (road.link ? -1 : 0) })
  return G.edges.get(id)
}
export const edgesAt = G => {
  const at = new Map()
  for (const n of G.nodes.keys()) at.set(n, [])
  for (const e of G.edges.values()) { at.get(e.a)?.push(e); if (e.b !== e.a) at.get(e.b)?.push(e) }
  return at
}
// which level a node is on: 'M' where a motorway runs through or ends (only its own carriageways and ramps meet
// there), else 'R'
function levels(G) {
  for (const n of G.nodes.values()) n.lvl = 'R'
  for (const e of G.edges.values()) if (e.cls === 'motorway' && !e.link) { G.nodes.get(e.a).lvl = 'M'; G.nodes.get(e.b).lvl = 'M' }
}
const edgeLvl = e => e.cls === 'motorway' && !e.link ? 'M' : e.link ? 'L' : 'R'
// drop nodes no edge uses
function tidy(G) {
  const used = new Set()
  for (const e of G.edges.values()) { used.add(e.a); used.add(e.b) }
  for (const id of [...G.nodes.keys()]) if (!used.has(id)) G.nodes.delete(id)
}
// move node id to p, carrying the ends of its edges along (the first `taper` units of each eased)
function moveNode(G, id, p, at, taper = 4) {
  const n = G.nodes.get(id), dx = p[0] - n.x, dz = p[1] - n.z
  n.x = p[0]; n.z = p[1]
  if (!dx && !dz) return
  for (const e of at.get(id) ?? []) for (const end of [0, 1]) {
    if ((end ? e.b : e.a) !== id) continue
    const P = end ? e.pts.slice().reverse() : e.pts
    let s = 0
    for (let i = 0; i < P.length; i++) {
      if (i) s += dist(P[i], P[i - 1])
      const k = i === 0 ? 1 : Math.max(0, 1 - s / taper)
      if (!k) break
      P[i] = [P[i][0] + dx * k, P[i][1] + dz * k]
    }
    e.pts = end ? P.reverse() : P
  }
}
// replace node `from` by node `to` in every edge (their ends moved to its place)
function renameNode(G, from, to) {
  const t = G.nodes.get(to)
  for (const e of G.edges.values()) {
    if (e.a === from) { e.a = to; e.pts[0] = [t.x, t.z] }
    if (e.b === from) { e.b = to; e.pts[e.pts.length - 1] = [t.x, t.z] }
  }
  G.nodes.delete(from)
}

// ---------- 3. roundabouts ----------
// each ring of roundabout edges -> one node (kind 'ring') at its middle, ring { ro, ri }; a ring left with two roads is a
// plain node they pass through
export function collapseRoundabouts(G, { ro = 9, ri = 4.2 } = {}) {
  const parent = new Map(), find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x) } return x }
  const round = [...G.edges.values()].filter(e => e.round)
  for (const e of round) for (const n of [e.a, e.b]) if (!parent.has(n)) parent.set(n, n)
  for (const e of round) parent.set(find(e.a), find(e.b))
  const groups = new Map()
  for (const n of parent.keys()) { const r = find(n); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(n) }
  for (const e of round) G.edges.delete(e.id)
  for (const [root, members] of groups) {
    const pts = round.filter(e => find(e.a) === root).flatMap(e => e.pts)
    const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
    const id = 'ring' + root, set = new Set(members)
    G.nodes.set(id, { id, x: c[0], z: c[1], kind: 'ring', lvl: 'R', ring: { ro, ri } })
    for (const e of G.edges.values()) {
      if (set.has(e.a)) { e.a = id; e.pts.unshift(c) }
      if (set.has(e.b)) { e.b = id; e.pts.push(c) }
    }
    for (const m of members) G.nodes.delete(m)
  }
  tidy(G)
}

// ---------- 4. divided roads ----------
// Two one-way carriageways of one road (the same ref or name, or both the motorway) running opposite ways within
// `sep` units of each other are pulled onto the line between them: each point moves half way to the nearest point of
// the other. Where they part (a junction's islands, a split before a bridge) they stay as they are. The nodes on them
// move too, and with them the ends of the roads that join there.
export function collapseDivided(G, { sep = 5.5, sepMotorway = 8 } = {}) {
  const key = e => e.cls === 'motorway' && !e.link ? 'MW' : (e.ref || e.name) ? e.cls + ':' + (e.ref || e.name) : null
  const cands = [...G.edges.values()].filter(e => e.oneway && !e.round && !e.link && key(e))
  for (const e of cands) e.pts = resample(e.pts, 1)
  const grid = pieceGrid(8), byId = new Map(cands.map(e => [e.id, e]))
  for (const e of cands) grid.add(e.id, e.pts)
  const travel = (e, P, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = unit(b[0] - a[0], b[1] - a[1]); return [d[0] * e.oneway, d[1] * e.oneway] }
  const moved = new Map() // edge id -> new points
  const nodeAt = new Map() // node id -> [sum x, sum z, n]
  for (const e of cands) {
    const P = e.pts, k = key(e), r = e.cls === 'motorway' ? sepMotorway : sep, Q = []
    let paired = 0
    for (let i = 0; i < P.length; i++) {
      const p = P[i], t = travel(e, P, i)
      let best = null
      for (const [fid, j] of grid.near(p[0], p[1], r)) {
        if (fid === e.id) continue
        const f = byId.get(fid)
        if (key(f) !== k) continue
        const { d, u } = pieceDist(p, f.pts[j], f.pts[j + 1])
        if (d > r || (best && d >= best.d)) continue
        const fd = unit(f.pts[j + 1][0] - f.pts[j][0], f.pts[j + 1][1] - f.pts[j][1])
        if ((fd[0] * t[0] + fd[1] * t[1]) * f.oneway > -.6) continue
        best = { d, q: mid(f.pts[j], f.pts[j + 1], u) }
      }
      if (best) { Q.push(mid(p, best.q)); paired++ } else Q.push(p)
    }
    if (!paired) continue
    moved.set(e.id, Q)
    for (const [end, nid] of [[0, e.a], [1, e.b]]) {
      const q = end ? Q[Q.length - 1] : Q[0], s = nodeAt.get(nid) ?? [0, 0, 0]
      nodeAt.set(nid, [s[0] + q[0], s[1] + q[1], s[2] + 1])
    }
  }
  for (const [id, Q] of moved) G.edges.get(id).pts = Q
  const at = edgesAt(G)
  for (const [nid, [sx, sz, n]] of nodeAt) {
    const p = [sx / n, sz / n], nd = G.nodes.get(nid), dx = p[0] - nd.x, dz = p[1] - nd.z
    // (the collapsed edges' own ends are there already; the others' are carried along)
    for (const e of at.get(nid)) if (!moved.has(e.id)) {
      const end = e.a === nid ? 0 : 1, P = end ? e.pts.slice().reverse() : e.pts
      let s = 0
      for (let i = 0; i < P.length; i++) { if (i) s += dist(P[i], P[i - 1]); const k = i ? Math.max(0, 1 - s / 5) : 1; if (!k) break; P[i] = [P[i][0] + dx * k, P[i][1] + dz * k] }
      e.pts = end ? P.reverse() : P
    }
    nd.x = p[0]; nd.z = p[1]
    for (const e of at.get(nid)) { if (e.a === nid) e.pts[0] = p; if (e.b === nid) e.pts[e.pts.length - 1] = p }
  }
  // every road two-way from here on
  for (const e of G.edges.values()) e.oneway = 0
}

// The motorway's ramps, taken out of the graph: the game builds its own (roadgraph.js buildRoad, a ramp with a merge
// lane beside the motorway) where they were. Each is { pts: from the motorway to the road it leads to, onto: whether
// the traffic goes onto the motorway along it }, the runs of ramps between a motorway node and a node of another road.
export function takeLinks(G) {
  const at = edgesAt(G), links = [...G.edges.values()].filter(e => e.link), out = []
  const isLink = e => e.link
  for (const e of links) G.edges.delete(e.id)
  // from each motorway node with a ramp, walk the ramps out to a node of another road
  const walk = (start, first) => {
    const pts = [], seen = new Set()
    let cur = start, e = first, onto = 0
    for (let k = 0; k < 20 && e; k++) {
      seen.add(e.id)
      const rev = e.b === cur
      onto += (rev ? -1 : 1) * e.oneway
      for (const p of rev ? e.pts.slice().reverse() : e.pts) if (!pts.length || dist(pts[pts.length - 1], p) > 1e-6) pts.push(p)
      cur = rev ? e.a : e.b
      const n = G.nodes.get(cur)
      if (!n || n.lvl === 'M' || at.get(cur).some(f => !isLink(f))) return { pts, end: cur, onto: onto < 0 }
      e = at.get(cur).find(f => isLink(f) && !seen.has(f.id))
    }
    return null
  }
  for (const [id, list] of at) {
    if (G.nodes.get(id)?.lvl !== 'M') continue
    for (const e of list) if (isLink(e)) { const r = walk(id, e); if (r && G.nodes.get(r.end)?.lvl !== 'M' && lenOf(r.pts) > 4) out.push({ pts: r.pts, onto: r.onto }) }
  }
  tidy(G)
  return out
}

// ---------- 5. nodes together, nodes on roads, duplicates ----------
// nodes within r of each other (on the same level) become one, at their middle (a ring or a board edge keeps its place)
export function clusterNodes(G, r = 2.5) {
  const ids = [...G.nodes.keys()], parent = new Map(ids.map(i => [i, i]))
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x) } return x }
  const cells = new Map(), C = r
  for (const id of ids) { const n = G.nodes.get(id), k = Math.floor(n.x / C) + ',' + Math.floor(n.z / C); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(id) }
  for (const id of ids) {
    const n = G.nodes.get(id), ci = Math.floor(n.x / C), cj = Math.floor(n.z / C)
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const o of cells.get(i + ',' + j) ?? []) {
      if (o <= id) continue
      const m = G.nodes.get(o)
      if (m.lvl !== n.lvl || (n.kind === 'edge') !== (m.kind === 'edge') || (n.kind === 'ring' && m.kind === 'ring')) continue
      if (Math.hypot(n.x - m.x, n.z - m.z) <= r) parent.set(find(o), find(id))
    }
  }
  const groups = new Map()
  for (const id of ids) { const g = find(id); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(id) }
  for (const members of groups.values()) {
    if (members.length < 2) continue
    const fixed = members.find(m => G.nodes.get(m).kind !== 'plain')
    const keep = fixed ?? members[0], kn = G.nodes.get(keep)
    if (!fixed) { kn.x = members.reduce((a, m) => a + G.nodes.get(m).x, 0) / members.length; kn.z = members.reduce((a, m) => a + G.nodes.get(m).z, 0) / members.length }
    for (const m of members) if (m !== keep) renameNode(G, m, keep)
    for (const e of G.edges.values()) { if (e.a === keep) e.pts[0] = [kn.x, kn.z]; if (e.b === keep) e.pts[e.pts.length - 1] = [kn.x, kn.z] }
  }
  dropLoops(G)
}
// edges from a node back to itself that are short (what is left of a junction's islands) go
function dropLoops(G, min = 20) {
  for (const e of [...G.edges.values()]) if (e.a === e.b && lenOf(e.pts) < min) G.edges.delete(e.id)
  for (const e of [...G.edges.values()]) if (lenOf(e.pts) < 1e-3) G.edges.delete(e.id)
}
// A node lying within r of a road it is not on (and on its level, off bridges) splits that road there and joins it:
// the other carriageway's junction, a side road that stops just short.
export function snapNodes(G, r = 2) {
  for (let pass = 0; pass < 4; pass++) {
    const grid = pieceGrid(8)
    for (const e of G.edges.values()) grid.add(e.id, e.pts)
    let changed = 0
    for (const n of [...G.nodes.values()]) {
      if (n.kind === 'ring' || !G.nodes.has(n.id)) continue
      let best = null
      for (const [eid, i] of grid.near(n.x, n.z, r)) {
        const e = G.edges.get(eid)
        if (!e || e.a === n.id || e.b === n.id || e.bridge || e.tunnel || i >= e.pts.length - 1) continue
        if (edgeLvl(e) !== (n.lvl === 'M' ? 'M' : 'R')) continue
        const { d } = pieceDist([n.x, n.z], e.pts[i], e.pts[i + 1])
        if (d <= r && (!best || d < best.d)) best = { e, d }
      }
      if (!best) continue
      const { e } = best, o = nearestOn(e.pts, [n.x, n.z]), L = lenOf(e.pts)
      // (at the edge's very end it is a node-to-node join: the clustering's work)
      if (o.s < .5 || o.s > L - .5) continue
      const [A, B] = cutAt(e.pts, o.s)
      A[A.length - 1] = [n.x, n.z]; B[0] = [n.x, n.z]
      G.edges.delete(e.id)
      addEdge(G, e.a, n.id, A, e); addEdge(G, n.id, e.b, B, e)
      changed++
    }
    if (!changed) break
  }
}

// chains: the runs of edges between nodes that are not simple joins of two (junctions, dead ends, rings, the board's
// edge): [{ nodes: [u, ..., v], edges: [{ e, rev }], pts }]
export function chains(G) {
  const at = edgesAt(G), out = [], used = new Set()
  const isStop = id => { const n = G.nodes.get(id); return n.kind !== 'plain' || at.get(id).length !== 2 || at.get(id).some(e => e.a === e.b) }
  const walk = (start, e0) => {
    const ch = { nodes: [start], edges: [] }
    let cur = start, e = e0
    for (;;) {
      used.add(e.id)
      const rev = e.b === cur && e.a !== cur
      ch.edges.push({ e, rev })
      cur = rev ? e.a : e.b
      ch.nodes.push(cur)
      if (isStop(cur) || cur === start) break
      const next = at.get(cur).find(f => f !== e && !used.has(f.id))
      if (!next) break
      e = next
    }
    ch.pts = []
    for (const { e: f, rev } of ch.edges) { const P = rev ? f.pts.slice().reverse() : f.pts; for (const p of P) if (!ch.pts.length || dist(ch.pts[ch.pts.length - 1], p) > 1e-6) ch.pts.push(p) }
    if (ch.pts.length < 2) ch.pts = [[G.nodes.get(start).x, G.nodes.get(start).z], [G.nodes.get(cur).x, G.nodes.get(cur).z]]
    ch.prio = Math.max(...ch.edges.map(c => c.e.prio))
    return ch
  }
  for (const id of G.nodes.keys()) if (isStop(id)) for (const e of at.get(id)) if (!used.has(e.id)) out.push(walk(id, e))
  // (loops of joins only, with no stop on them)
  for (const e of G.edges.values()) if (!used.has(e.id)) out.push(walk(e.a, e))
  return out
}
// remove a chain: its edges, and the joins inside it
function dropChain(G, ch) {
  for (const { e } of ch.edges) G.edges.delete(e.id)
  for (const id of ch.nodes.slice(1, -1)) G.nodes.delete(id)
}
// the mean distance from points of A to line B
function meanDist(A, B) { const S = resample(A, Math.max(1, lenOf(A) / 12)); return S.reduce((a, p) => a + nearestOn(B, p).d, 0) / S.length }

// Two chains between the same two nodes that run within `tol` of each other are one road: the more important keeps
// its name, and the line runs between the two.
export function dedupe(G, tol = 3.5) {
  for (let pass = 0; pass < 6; pass++) {
    const byEnds = new Map()
    for (const ch of chains(G)) {
      const [u, v] = [ch.nodes[0], ch.nodes[ch.nodes.length - 1]]
      if (u === v) continue
      const k = u < v ? u + '|' + v : v + '|' + u
      if (!byEnds.has(k)) byEnds.set(k, [])
      byEnds.get(k).push(ch)
    }
    let changed = 0
    for (const list of byEnds.values()) {
      if (list.length < 2) continue
      list.sort((a, b) => b.prio - a.prio || lenOf(b.pts) - lenOf(a.pts))
      const keep = list[0]
      for (const other of list.slice(1)) {
        if (!G.edges.has(other.edges[0].e.id) || Math.max(meanDist(other.pts, keep.pts), meanDist(keep.pts, other.pts)) > tol) continue
        // the kept line moved half way to the other
        const O = other.nodes[0] === keep.nodes[0] ? other.pts : other.pts.slice().reverse()
        const K = resample(keep.pts, 1), LO = lenOf(O), LK = lenOf(K)
        const avg = K.map((p, i) => mid(p, pointAt(O, LO * (i / (K.length - 1))), .5))
        avg[0] = keep.pts[0]; avg[avg.length - 1] = keep.pts[keep.pts.length - 1]
        dropChain(G, other)
        // (the kept chain's edges get the averaged line, split by their own lengths)
        let s0 = 0
        for (const { e, rev } of keep.edges) {
          const l = lenOf(e.pts), a = s0 / LK, b = (s0 + l) / LK, P = []
          for (let i = 0; i < avg.length; i++) { const t = i / (avg.length - 1); if (t >= a - 1e-9 && t <= b + 1e-9) P.push(avg[i]) }
          const first = rev ? e.pts[e.pts.length - 1] : e.pts[0], last = rev ? e.pts[0] : e.pts[e.pts.length - 1]
          const line = [first, ...P.slice(1, -1), last]
          e.pts = rev ? line.reverse() : line
          s0 += l
        }
        changed++
      }
    }
    tidy(G)
    if (!changed) break
  }
}

// ---------- 6. thinning ----------
// Dead ends shorter than `min` go, again and again (a spur that leaves another behind), unless `keep(chain)`.
export function pruneSpurs(G, min = 25, keep = () => false) {
  for (let pass = 0; pass < 10; pass++) {
    const at = edgesAt(G)
    let changed = 0
    for (const ch of chains(G)) {
      const u = ch.nodes[0], v = ch.nodes[ch.nodes.length - 1]
      const dead = id => G.nodes.get(id).kind === 'plain' && at.get(id).length === 1
      if (!(dead(u) || dead(v)) || (dead(u) && dead(v) && lenOf(ch.pts) >= min)) continue
      if (lenOf(ch.pts) < min && !keep(ch)) { dropChain(G, ch); changed++ }
    }
    tidy(G)
    if (!changed) break
  }
}
// Lesser roads (priority at most `upTo`, not the motorway) that run alongside others for most of their length (more
// than `share` of it within `near` units of a road at least as important, the motorway not counted: the old road beside
// it stays) go, the least important and shortest first: of two streets a block apart in town, one is left.
export function thin(G, { near = 9, share = .55, upTo = 5, keep = () => false } = {}) {
  for (let pass = 0; pass < 4; pass++) {
    const all = chains(G), grid = pieceGrid(10)
    all.forEach((ch, k) => grid.add(k, ch.pts))
    const cand = all.map((ch, k) => ({ ch, k })).filter(({ ch }) => ch.prio <= upTo && !keep(ch)).sort((a, b) => a.ch.prio - b.ch.prio || lenOf(a.ch.pts) - lenOf(b.ch.pts))
    const gone = new Set()
    for (const { ch, k } of cand) {
      const L = lenOf(ch.pts)
      if (L < 2 * near) continue
      const S = resample(ch.pts, 2).filter((p, i, A) => { const s = i * L / (A.length - 1); return s > near && s < L - near })
      if (!S.length) continue
      let hit = 0
      for (const p of S) {
        if (grid.near(p[0], p[1], near).some(([o, i]) => o !== k && !gone.has(o) && all[o].prio >= ch.prio && all[o].prio < 8 && pieceDist(p, all[o].pts[i], all[o].pts[i + 1]).d < near)) hit++
      }
      if (hit / S.length > share) { gone.add(k); dropChain(G, ch) }
    }
    tidy(G)
    if (!gone.size) break
  }
}

// ---------- 7. junctions ----------
const isJunction = (G, at, id) => G.nodes.get(id).kind === 'ring' || at.get(id).length >= 3
// Two junctions joined by a stretch shorter than `min` become one, at the more important one's place (a ring takes in
// any junction within its own size). A staggered crossing becomes a crossing.
export function mergeJunctions(G, min = 8) {
  for (let pass = 0; pass < 8; pass++) {
    const at = edgesAt(G)
    let changed = 0
    for (const ch of chains(G)) {
      const u = ch.nodes[0], v = ch.nodes[ch.nodes.length - 1], L = lenOf(ch.pts)
      if (u === v || !G.nodes.has(u) || !G.nodes.has(v)) continue
      const nu = G.nodes.get(u), nv = G.nodes.get(v)
      if (nu.lvl !== nv.lvl || nu.kind === 'edge' || nv.kind === 'edge' || (nu.kind === 'ring' && nv.kind === 'ring')) continue
      const lim = nu.kind === 'ring' || nv.kind === 'ring' ? Math.max(min, 9 + 6) : min
      if (L >= lim || !isJunction(G, at, u) || !isJunction(G, at, v)) continue
      if (!ch.edges.every(({ e }) => G.edges.has(e.id))) continue
      // the node kept: a ring, else the one with the more important roads
      const w = n => n.kind === 'ring' ? 99 : Math.max(...at.get(n.id).map(e => e.prio)) * 10 + at.get(n.id).length
      const [keep, go] = w(nu) >= w(nv) ? [u, v] : [v, u]
      dropChain(G, ch)
      renameNode(G, go, keep)
      changed++
      break
    }
    dropLoops(G)
    tidy(G)
    if (!changed) break
  }
}
// The way out of node id along edge e: its direction over the first `span` units
const armDir = (G, e, id, span = 6) => { const P = e.a === id ? e.pts : e.pts.slice().reverse(); return dirAt(P, Math.min(span, lenOf(P) / 2), Math.min(span, lenOf(P) / 2)) }
// Where two roads leave a junction at less than `minAngle` to each other, the less important one is joined to the other
// further on, where they have parted by `gap` (its first stretch, alongside the other, goes).
export function spreadArms(G, { minAngle = .5, gap = 7 } = {}) {
  for (let pass = 0; pass < 12; pass++) {
    const at = edgesAt(G)
    let done = false
    for (const [id, list] of at) {
      const n = G.nodes.get(id)
      if (n.kind !== 'plain' || list.length < 2) continue
      for (let i = 0; i < list.length && !done; i++) for (let j = i + 1; j < list.length && !done; j++) {
        const A = list[i], B = list[j]
        if (A === B || A.a === A.b || B.a === B.b) continue
        if (angleBetween(armDir(G, A, id), armDir(G, B, id)) >= minAngle) continue
        // the one that moves: the less important, else the shorter
        const [stay, move] = B.prio > A.prio || (B.prio === A.prio && lenOf(B.pts) > lenOf(A.pts)) ? [B, A] : [A, B]
        const SP = stay.a === id ? stay.pts : stay.pts.slice().reverse(), MP = move.a === id ? move.pts : move.pts.slice().reverse()
        // walk out along the moving one until it is `gap` clear of the other
        const LM = lenOf(MP)
        let s = 2
        while (s < LM && nearestOn(SP, pointAt(MP, s)).d < gap) s += 1
        if (s >= LM - 2) {
          // (it never parts from it: it runs alongside it all the way, and is one with it)
          if (list.length === 2) continue
          G.edges.delete(move.id); done = true; break
        }
        const p = pointAt(MP, s), o = nearestOn(SP, p), LS = lenOf(SP)
        if (o.s < 3 || o.s > LS - 3) continue
        // split the staying road there: a new junction J
        const jid = 'j' + ++eseq, q = o.q
        G.nodes.set(jid, { id: jid, x: q[0], z: q[1], kind: 'plain', lvl: n.lvl })
        const [S1, S2] = cutAt(SP, o.s), farS = stay.a === id ? stay.b : stay.a
        G.edges.delete(stay.id)
        addEdge(G, id, jid, S1, stay); addEdge(G, jid, farS, S2, stay)
        // the moving one now starts at J, coming off it at an angle
        const [, M2] = cutAt(MP, s), farM = move.a === id ? move.b : move.a
        G.edges.delete(move.id)
        addEdge(G, jid, farM, [q, ...M2], move)
        done = true
      }
      if (done) break
    }
    tidy(G)
    if (!done) break
  }
}
// what is left between two stops becomes one edge, unless the road's name or kind changes at the join
export function contract(G) {
  const at = edgesAt(G)
  for (const [id, list] of at) {
    const n = G.nodes.get(id)
    if (!n || n.kind !== 'plain' || list.length !== 2) continue
    const [A, B] = list
    if (A === B || A.a === A.b || B.a === B.b || !G.edges.has(A.id) || !G.edges.has(B.id)) continue
    if (streetOf(A) !== streetOf(B) || typeOf(A) !== typeOf(B)) continue
    const PA = A.b === id ? A.pts : A.pts.slice().reverse(), PB = B.a === id ? B.pts : B.pts.slice().reverse()
    const a = A.b === id ? A.a : A.b, b = B.a === id ? B.b : B.a
    if (a === b) continue
    G.edges.delete(A.id); G.edges.delete(B.id)
    const e = addEdge(G, a, b, [...PA, ...PB.slice(1)], A.prio >= B.prio ? A : B)
    e.bridge = A.bridge || B.bridge
    G.nodes.delete(id)
    at.set(a, (at.get(a) ?? []).filter(f => f !== A).concat(e)); at.set(b, (at.get(b) ?? []).filter(f => f !== B).concat(e))
  }
}
export const streetOf = e => e.name || e.ref || ''
// the game's road type for an edge (src/world/roadgraph.js TYPES)
export function typeOf(e) {
  if (e.cls === 'motorway' && !e.link) return 'motorvag'
  if (e.surface === 'unpaved' && e.prio < 4) return 'grus'
  if (e.surface === 'cobble') return 'sten'
  return 'vag'
}

// ---------- 8. out ----------
// Each edge's line smoothed (simplified, then its corners rounded) and resampled every `step`.
export function smoothLines(G, { tol = .35, step = 1.5 } = {}) {
  for (const e of G.edges.values()) {
    const a = G.nodes.get(e.a), b = G.nodes.get(e.b)
    e.pts[0] = [a.x, a.z]; e.pts[e.pts.length - 1] = [b.x, b.z]
    // (a road into a roundabout stops at the ring's edge)
    for (const [end, n] of [[0, a], [1, b]]) if (n.kind === 'ring') {
      const P = end ? e.pts.slice().reverse() : e.pts.slice(), L = lenOf(P)
      let s = 0
      while (s < L && dist(pointAt(P, s), [n.x, n.z]) < n.ring.ro) s += .25
      const [, rest] = cutAt(P, Math.min(s, L - .5))
      e.pts = end ? rest.reverse() : rest
    }
    const Q = chaikin(simplify(e.pts, tol), 3)
    e.pts = resample(Q, step)
  }
}

// The graph as the game's road network (roadgraph.js): { board, nodes, segs, seq }, every point [x, z, y] with y from
// `heights(edge, pts)` (a list, one per point) and each node's from `nodeY(node)`.
export function toNet(G, board, { nodeY = () => 0, heights = (e, P) => P.map(() => 0) } = {}) {
  const N = { board, nodes: {}, segs: {}, seq: { n: 0, s: 0, v: 0 } }, nid = new Map()
  for (const n of G.nodes.values()) {
    const id = 'n' + ++N.seq.n
    nid.set(n.id, id)
    N.nodes[id] = { id, x: +n.x.toFixed(3), z: +n.z.toFixed(3), y: +nodeY(n).toFixed(3), kind: n.kind === 'ring' ? 'ring' : n.kind === 'edge' ? 'edge' : 'plain', ...(n.ring && { ring: n.ring }) }
  }
  // dead ends are 'end' nodes (roadgraph.js)
  const at = edgesAt(G)
  for (const [id, list] of at) if (list.length === 1 && N.nodes[nid.get(id)].kind === 'plain') N.nodes[nid.get(id)].kind = 'end'
  let unnamed = 0
  const names = new Map()
  for (const e of G.edges.values()) {
    const id = 's' + ++N.seq.s, ys = heights(e, e.pts)
    let street = streetOf(e)
    if (!street) street = 'v' + ++unnamed
    names.set(street, (names.get(street) ?? 0) + 1)
    N.segs[id] = { id, type: typeOf(e), a: nid.get(e.a), b: nid.get(e.b), pts: e.pts.map((p, i) => [+p[0].toFixed(3), +p[1].toFixed(3), +ys[i].toFixed(3)]), street, base: true, cls: e.cls, ...(e.bridge && { bridge: true }) }
  }
  N.seq.v = unnamed
  return N
}

// All the steps. ways: [{ id, nodes, pts (units), tags }]; rect: the board; opts: keep (names), and each step's own
export function buildNetwork(ways, rect, opts = {}) {
  const inBoard = p => p[0] >= rect.x0 && p[0] <= rect.x1 && p[1] >= rect.z0 && p[1] <= rect.z1
  const picked = pickWays(ways, inBoard, opts)
  const G = graphOf(picked, rect)
  const keepName = new Set(opts.keep ?? [])
  collapseRoundabouts(G, opts.ring)
  collapseDivided(G, opts.divided)
  G.links = takeLinks(G)
  // (the map's bridges as they lie now, before the lines are moved and smoothed: which road goes over which, net.js)
  G.bridgeLines = [...G.edges.values()].filter(e => e.bridge).map(e => ({ pts: e.pts.map(p => [...p]), prio: e.prio }))
  for (let k = 0; k < 2; k++) {
    clusterNodes(G, opts.cluster ?? 2.5)
    snapNodes(G, opts.snap ?? 2)
    dedupe(G, opts.dedupe ?? 3.5)
  }
  pruneSpurs(G, opts.spur ?? 35, ch => ch.edges.some(({ e }) => keepName.has(e.name)))
  thin(G, { keep: ch => ch.edges.some(({ e }) => keepName.has(e.name)), ...opts.thin })
  pruneSpurs(G, opts.spur ?? 35, ch => ch.edges.some(({ e }) => keepName.has(e.name)))
  mergeJunctions(G, opts.junction ?? 8)
  spreadArms(G, opts.arms)
  mergeJunctions(G, opts.junction ?? 8)
  contract(G)
  // (rings left with two roads or fewer are plain joins)
  const at = edgesAt(G)
  for (const n of G.nodes.values()) if (n.kind === 'ring' && at.get(n.id).length < 3) { n.kind = 'plain'; delete n.ring }
  contract(G)
  smoothLines(G, opts.smooth)
  return G
}
