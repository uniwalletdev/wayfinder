import { Waypoint, Route, RouteStep, Coordinates, TravelMode, SurveyTrail, RoutePreference, FloorNaming, RestrictedArea, RouteAccess, CostZone } from "./types"
import { floorLabel } from "./waypoint-meta"
import { apiUrl } from "./app-shell"
import { compassOf, type AccessSay } from "./i18n/directions"

// Geocoded destinations (beyond the hospital's mapped floors) carry a "geo-"
// id. Those are the ones worth routing along real streets/footpaths; indoor
// waypoints stay on the offline waypoint path.
export function isOutdoorDestination(w: Waypoint): boolean {
  return w.id.startsWith("geo-")
}

// What directions call a destination (see Waypoint.placeName).
export function placeName(w: Pick<Waypoint, "name" | "placeName">): string {
  return w.placeName ?? w.name
}

const WALK_SPEED_M_PER_MIN = 80

// Walking speed in metres/min per mode, used to estimate indoor ETAs (outdoor
// ETAs come straight from the Directions API).
const SPEED_BY_MODE: Record<TravelMode, number> = {
  walking: WALK_SPEED_M_PER_MIN,
  cycling: 250,
  driving: 500,
}

export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const R = 6371000
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x))
}

// Perpendicular distance (metres) from a point to a single segment, via a local
// equirectangular projection around the segment's start — accurate at the short
// ranges an indoor/campus route spans, and cheap enough to run on every GPS fix.
function distanceToSegment(p: Coordinates, a: Coordinates, b: Coordinates): number {
  const mPerDegLat = 111320
  const mPerDegLng = 111320 * Math.cos((a.lat * Math.PI) / 180)
  const bx = (b.lng - a.lng) * mPerDegLng
  const by = (b.lat - a.lat) * mPerDegLat
  const px = (p.lng - a.lng) * mPerDegLng
  const py = (p.lat - a.lat) * mPerDegLat
  const len2 = bx * bx + by * by
  if (len2 === 0) return Math.hypot(px, py)
  let t = (px * bx + py * by) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - t * bx, py - t * by)
}

// Shortest distance (metres) from a point to a polyline — used while navigating
// to measure how far off the drawn route the walker has strayed.
export function distanceToPath(p: Coordinates, path: Coordinates[]): number {
  if (path.length === 0) return Infinity
  if (path.length === 1) return distanceMeters(p, path[0])
  let best = Infinity
  for (let i = 0; i < path.length - 1; i++) {
    const d = distanceToSegment(p, path[i], path[i + 1])
    if (d < best) best = d
  }
  return best
}

// Initial great-circle bearing from a→b, in degrees clockwise from north
// (0 = north, 90 = east). Exported for the live AR camera, which points its
// arrow at the next waypoint relative to the device's compass heading.
export function bearingBetween(a: Coordinates, b: Coordinates): number {
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

function bearing(a: Coordinates, b: Coordinates): number {
  return bearingBetween(a, b)
}

function headingToInstruction(deg: number): string {
  if (deg > 337.5 || deg <= 22.5) return "Head north"
  if (deg <= 67.5) return "Head north-east"
  if (deg <= 112.5) return "Head east"
  if (deg <= 157.5) return "Head south-east"
  if (deg <= 202.5) return "Head south"
  if (deg <= 247.5) return "Head south-west"
  if (deg <= 292.5) return "Head west"
  return "Head north-west"
}

// ── Routing along walked trails ──────────────────────────────────────────────
// Survey Mode records the path the surveyor actually walked as SurveyTrail
// breadcrumbs. We treat those breadcrumbs as a network of walkable corridors:
// build a graph from them, snap the journey's start and end onto it, then follow
// the shortest path along it — so the drawn line hugs the mapped corridors
// instead of cutting a straight line through walls.

// Two breadcrumbs this close (metres), even from different walks, are treated as
// the same junction, so separate trails that cross or meet form one connected
// network rather than disjoint islands.
const TRAIL_STITCH_M = 6
// The walked path is legitimately longer than the straight line (corridors
// bend), but if snapping forces a wildly longer detour the snap is probably
// wrong — fall back to a straight line past this multiple of the direct distance.
const TRAIL_DETOUR_LIMIT = 8
// Safety valve: skip trail routing for pathologically long surveys. Stitching
// and search are both near-linear now (see buildTrailGraph and dijkstra), so
// this only guards against a runaway import, not ordinary surveys.
const TRAIL_MAX_NODES = 20_000
// How far an end can sit from the nearest breadcrumb and still count as "on" the
// mapped network. Keeps trail-following to journeys whose ends are genuinely near
// walked corridors; anything further (a distant or geocoded place) stays straight.
const TRAIL_SNAP_MAX_M = 30

const M_PER_LAT = 111320

interface TrailGraph {
  nodes: Coordinates[]
  adj: number[][] // adj[i] = neighbour node indices
  weights: number[][] // weights[i][k] = length of edge adj[i][k] in metres
}

// `blocked` areas are parts of the floor no edge may cross: an edge along a
// trail or a stitch between two trails that touches one is left out, so the
// network stops at the area's edge on both sides. Trails that run into one are
// first cut into short pieces there (densify), so the corridor is kept up to
// within a couple of metres of the area rather than losing a whole long
// straight run that merely clips it.
function buildTrailGraph(trails: SurveyTrail[], blocked: RestrictedArea[] = []): TrailGraph {
  const nodes: Coordinates[] = []
  const runs = blocked.length ? trails.map((t) => densifyAcross(t.points, blocked)) : trails.map((t) => t.points)
  for (const pts of runs) for (const p of pts) nodes.push(p)

  const adj: number[][] = nodes.map(() => [])
  const weights: number[][] = nodes.map(() => [])
  const link = (i: number, j: number) => {
    if (blocked.length && blocked.some((a) => segmentHitsArea(nodes[i], nodes[j], a))) return
    const w = distanceMeters(nodes[i], nodes[j])
    adj[i].push(j)
    weights[i].push(w)
    adj[j].push(i)
    weights[j].push(w)
  }

  // Edges along each walked trail, in the order they were recorded.
  let base = 0
  for (const pts of runs) {
    for (let k = 0; k < pts.length - 1; k++) link(base + k, base + k + 1)
    base += pts.length
  }

  // Stitch nearby breadcrumbs (from any walk) into shared junctions.
  //
  // Every pair used to be compared: 4,000 breadcrumbs was eight million
  // haversines on the main thread, on every route build and on every off-route
  // rebuild while someone walked. Bucketing the nodes into a grid of
  // TRAIL_STITCH_M-sized cells means each node only looks at the nine cells
  // around it. Two points within the stitch distance are always in the same or
  // an adjacent cell, so nothing is missed, and the cost is proportional to the
  // number of breadcrumbs rather than its square. A node is filed into its cell
  // only after it has been compared, so each pair is linked once.
  if (nodes.length > 1) {
    const latCell = TRAIL_STITCH_M / M_PER_LAT
    // Cells must never be narrower than the stitch distance anywhere on the
    // site: size them for the reference latitude with a margin that covers the
    // drift in cos(lat) across any venue-sized span.
    const cosLat = Math.max(0.05, Math.cos((nodes[0].lat * Math.PI) / 180))
    const lngCell = (TRAIL_STITCH_M * 1.01) / (M_PER_LAT * cosLat)
    const cells = new Map<string, number[]>()
    for (let i = 0; i < nodes.length; i++) {
      const cy = Math.floor(nodes[i].lat / latCell)
      const cx = Math.floor(nodes[i].lng / lngCell)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const bucket = cells.get(`${cy + dy}:${cx + dx}`)
          if (!bucket) continue
          for (const j of bucket) {
            if (distanceMeters(nodes[i], nodes[j]) <= TRAIL_STITCH_M) link(i, j)
          }
        }
      }
      const key = `${cy}:${cx}`
      const own = cells.get(key)
      if (own) own.push(i)
      else cells.set(key, [i])
    }
  }
  return { nodes, adj, weights }
}

function nearestNode(g: TrailGraph, p: Coordinates): number {
  let best = -1
  let bestD = Infinity
  for (let i = 0; i < g.nodes.length; i++) {
    // A node with no edges is inside a blocked area: snapping onto it would
    // strand the route there.
    if (g.adj[i].length === 0) continue
    const d = distanceMeters(p, g.nodes[i])
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

// A binary min-heap of (key, value) pairs for Dijkstra. Two parallel arrays
// rather than an array of objects: the search pushes one entry per relaxed
// edge, and small numeric arrays are what the JIT handles best.
class MinHeap {
  private keys: number[] = []
  private vals: number[] = []
  get size() {
    return this.keys.length
  }
  push(key: number, val: number) {
    const k = this.keys
    const v = this.vals
    k.push(key)
    v.push(val)
    let i = k.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (k[parent] <= k[i]) break
      ;[k[parent], k[i]] = [k[i], k[parent]]
      ;[v[parent], v[i]] = [v[i], v[parent]]
      i = parent
    }
  }
  pop(): [number, number] {
    const k = this.keys
    const v = this.vals
    const top: [number, number] = [k[0], v[0]]
    const lastK = k.pop()!
    const lastV = v.pop()!
    if (k.length > 0) {
      k[0] = lastK
      v[0] = lastV
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < k.length && k[l] < k[m]) m = l
        if (r < k.length && k[r] < k[m]) m = r
        if (m === i) break
        ;[k[m], k[i]] = [k[i], k[m]]
        ;[v[m], v[i]] = [v[i], v[m]]
        i = m
      }
    }
    return top
  }
}

// Shortest path (node indices) from start to goal over the trail graph, or null
// if they're in disconnected parts of the network. Heap-based, so a large
// imported corridor network costs O(E log V) rather than the O(V²) of scanning
// for the nearest unvisited node each round.
// `cost` scales an edge's length by what the map has learned about it (see
// costFor); the path's reported distance stays the real one.
function dijkstra(g: TrailGraph, start: number, goal: number, cost?: (u: number, v: number) => number): number[] | null {
  const n = g.nodes.length
  const dist = new Float64Array(n).fill(Infinity)
  const prev = new Int32Array(n).fill(-1)
  dist[start] = 0
  const heap = new MinHeap()
  heap.push(0, start)

  while (heap.size > 0) {
    const [d, u] = heap.pop()
    // A stale entry: this node was already settled by a shorter path.
    if (d > dist[u]) continue
    if (u === goal) break
    const neigh = g.adj[u]
    const w = g.weights[u]
    for (let k = 0; k < neigh.length; k++) {
      const v = neigh[k]
      const nd = d + (cost ? w[k] * cost(u, v) : w[k])
      if (nd < dist[v]) {
        dist[v] = nd
        prev[v] = u
        heap.push(nd, v)
      }
    }
  }

  if (dist[goal] === Infinity) return null
  const path: number[] = []
  for (let at = goal; at !== -1; at = prev[at]) path.push(at)
  return path.reverse()
}

// Build the graph for a set of trails, or null when there is nothing to route
// along (no trail with two points, or a pathological number of nodes).
function makeGraph(trails: SurveyTrail[], blocked: RestrictedArea[] = []): TrailGraph | null {
  const usable = trails.filter((t) => t.points.length >= 2)
  if (usable.length === 0) return null
  const g = buildTrailGraph(usable, blocked)
  if (g.nodes.length < 2 || g.nodes.length > TRAIL_MAX_NODES) return null
  return g
}

// ---- who may go where --------------------------------------------------------
//
// One map and one routing engine serve everyone. What differs between a
// visitor and someone who works there is only which parts of the network they
// may use: staff-only areas and corridors are cut out of a visitor's graph,
// closed areas out of everyone's. Learned preferences (CostZone) then make some
// corridors dearer or cheaper without ever cutting one.

// What learning may do to a corridor's length: steer, never cut.
export const LEARNED_COST_MIN = 0.8
export const LEARNED_COST_MAX = 5
// Pieces a trail is cut into where it meets a blocked area.
const DENSIFY_M = 2

// Planar tests in degrees are fine at the scale of a building.
export function insidePolygon(p: Coordinates, poly: Coordinates[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside
  }
  return inside
}

function cross(o: Coordinates, a: Coordinates, b: Coordinates): number {
  return (a.lng - o.lng) * (b.lat - o.lat) - (a.lat - o.lat) * (b.lng - o.lng)
}

function segmentsCross(p1: Coordinates, p2: Coordinates, p3: Coordinates, p4: Coordinates): boolean {
  const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

// Whether walking from a to b enters the area.
export function segmentHitsArea(a: Coordinates, b: Coordinates, area: Pick<RestrictedArea, "polygon">): boolean {
  const poly = area.polygon
  if (poly.length < 3) return false
  if (insidePolygon(a, poly) || insidePolygon(b, poly)) return true
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (segmentsCross(a, b, poly[j], poly[i])) return true
  return false
}

// Whether an area is in force: drawn properly and not past its `until`.
export function areaApplies(area: RestrictedArea, now: number = Date.now()): boolean {
  if (!Array.isArray(area.polygon) || area.polygon.length < 3) return false
  if (!area.until) return true
  const t = Date.parse(area.until)
  return Number.isFinite(t) && t > now
}

// The areas a route must stay out of on a floor. `keep` are the ones the
// route starts or ends in: going to a clinic behind a staff door is allowed,
// going through one is not.
export function blockingAreas(access: RouteAccess | undefined, floor: number, keep: Set<string> = new Set()): RestrictedArea[] {
  const now = access?.now ?? Date.now()
  return (access?.areas ?? []).filter(
    (a) => a.floor === floor && !keep.has(a.id) && areaApplies(a, now) && (a.kind === "closed" || !access?.staff)
  )
}

// A trail with every segment that meets a blocked area cut into DENSIFY_M
// pieces, so the cut falls at the area's edge.
function densifyAcross(points: Coordinates[], blocked: RestrictedArea[]): Coordinates[] {
  const out: Coordinates[] = []
  for (let k = 0; k < points.length; k++) {
    const a = points[k]
    out.push(a)
    const b = points[k + 1]
    if (!b || !blocked.some((area) => segmentHitsArea(a, b, area))) continue
    const n = Math.min(500, Math.ceil(distanceMeters(a, b) / DENSIFY_M))
    for (let i = 1; i < n; i++) out.push({ lat: a.lat + ((b.lat - a.lat) * i) / n, lng: a.lng + ((b.lng - a.lng) * i) / n })
  }
  return out
}

const clampCost = (m: number) => Math.min(LEARNED_COST_MAX, Math.max(LEARNED_COST_MIN, Number.isFinite(m) ? m : 1))

// How much dearer (or cheaper) a corridor is for this person, from the learned
// zones it passes through. Only the stretch inside each zone's circle is
// charged at the zone's rate, so a small zone on a long straight corridor
// counts for its few metres, not the whole run. Bounded, so learning never
// cuts a corridor.
export function costMultiplier(a: Coordinates, b: Coordinates, zones: CostZone[], staff: boolean): number {
  if (!zones.length) return 1
  const mPerLng = 111320 * Math.cos((a.lat * Math.PI) / 180)
  const bx = (b.lng - a.lng) * mPerLng, by = (b.lat - a.lat) * 111320
  const len = Math.hypot(bx, by)
  if (len === 0) return 1
  let extra = 0
  for (const z of zones) {
    const cx = (z.center.lng - a.lng) * mPerLng, cy = (z.center.lat - a.lat) * 111320
    // Where along the corridor the zone's centre falls, and how far off it.
    const t = (cx * bx + cy * by) / len
    const d = Math.abs(cx * by - cy * bx) / len
    if (d >= z.radiusM) continue
    const half = Math.sqrt(z.radiusM ** 2 - d ** 2)
    const inside = Math.max(0, Math.min(len, t + half) - Math.max(0, t - half))
    extra += (clampCost(staff ? z.staff : z.visitor) - 1) * inside
  }
  return clampCost((len + extra) / len)
}

// Per-floor graphs, cached against the identity of the trails array they came
// from. WayfinderApp memoises that array, so until someone surveys a new
// corridor every route build — including the off-route rebuilds that fire as a
// walker moves, and the fastest/step-free comparison the preview runs — reuses
// the stitched graph instead of rebuilding it. A WeakMap, so a venue's graphs
// go when its trails do. Within one trails array, a graph is kept per floor and
// per set of cut-out areas: a visitor's graph and a member of staff's differ.
const graphCache = new WeakMap<SurveyTrail[], Map<string, TrailGraph | null>>()

function trailGraphFor(trails: SurveyTrail[], floor: number, blocked: RestrictedArea[] = [], staff = true): TrailGraph | null {
  let byKey = graphCache.get(trails)
  if (!byKey) {
    byKey = new Map()
    graphCache.set(trails, byKey)
  }
  const key = blocked.length || !staff ? `${floor}|${staff ? 1 : 0}|${JSON.stringify(blocked.map((a) => a.polygon))}` : String(floor)
  const cached = byKey.get(key)
  if (cached !== undefined) return cached
  const g = makeGraph(trails.filter((t) => t.floor === floor && (staff || t.access !== "staff")), blocked)
  byKey.set(key, g)
  return g
}

// Follow a floor's graph from `from` to `to`. Returns the polyline (including
// the true start/end) and its length, or null when the ends can't be connected
// or the snapped detour is implausibly long.
function pathOnGraph(
  g: TrailGraph,
  from: Coordinates,
  to: Coordinates,
  cost?: (u: number, v: number) => number
): { geometry: Coordinates[]; distance: number } | null {
  const start = nearestNode(g, from)
  const goal = nearestNode(g, to)
  if (start < 0 || goal < 0) return null
  if (start === goal) return null // both ends snap to one point — no real path
  // Only follow the trails when both ends are genuinely near them.
  if (distanceMeters(from, g.nodes[start]) > TRAIL_SNAP_MAX_M) return null
  if (distanceMeters(to, g.nodes[goal]) > TRAIL_SNAP_MAX_M) return null

  const path = dijkstra(g, start, goal, cost)
  if (!path || path.length < 2) return null

  const geometry = [from, ...path.map((i) => g.nodes[i]), to]
  let distance = 0
  for (let i = 0; i < geometry.length - 1; i++) {
    distance += distanceMeters(geometry[i], geometry[i + 1])
  }

  const straight = distanceMeters(from, to)
  if (distance > straight * TRAIL_DETOUR_LIMIT + 100) return null

  return { geometry, distance }
}

// Follow the walked trails on one floor from `from` to `to`. Returns the polyline
// (including the true start/end) and its length, or null when there are no usable
// trails, the ends can't be connected, or the snapped detour is implausibly long.
// Builds the graph for exactly the trails given; the route builder goes through
// the per-floor cache instead.
export function buildTrailPath(
  from: Coordinates,
  to: Coordinates,
  trails: SurveyTrail[]
): { geometry: Coordinates[]; distance: number } | null {
  const g = makeGraph(trails)
  return g ? pathOnGraph(g, from, to) : null
}

// What one route build knows about who it is for.
interface LegContext {
  trails: SurveyTrail[]
  access?: RouteAccess
  // Areas the route starts or ends in, which it may enter.
  keep: Set<string>
}

interface Leg {
  points: Coordinates[]
  distance: number
  mapped: boolean
  // The only mapped way runs through an area this person may not use.
  blockedBy?: RestrictedArea
  // A staff route that uses a staff-only area or corridor.
  staffArea?: RestrictedArea | true
}

// One indoor leg: follow the floor's walked trails when they connect the two
// ends, otherwise a straight hop. Always returns both ends in the points list.
// `mapped` is false when it fell back to the straight hop — i.e. there was no
// corridor network to follow, so the drawn line only shows the direction.
function indoorLeg(a: Coordinates, b: Coordinates, floor: number, ctx: LegContext): Leg {
  const { trails, access, keep } = ctx
  const staff = !!access?.staff
  const blocked = blockingAreas(access, floor, keep)
  const g = trailGraphFor(trails, floor, blocked, staff)
  const zones = (access?.zones ?? []).filter((z) => z.floor === floor)
  const cost = g && zones.length ? (u: number, v: number) => costMultiplier(g.nodes[u], g.nodes[v], zones, staff) : undefined
  const path = g ? pathOnGraph(g, a, b, cost) : null
  if (path) {
    const leg: Leg = { points: path.geometry, distance: path.distance, mapped: true }
    if (staff) leg.staffArea = staffPartOf(path.geometry, floor, ctx)
    return leg
  }
  const straight: Leg = { points: [a, b], distance: distanceMeters(a, b), mapped: false }
  // Nothing to follow for this person: say so when the network does go there,
  // just not by a way they may use.
  const anyBlocked = blocked.length > 0 || (!staff && trails.some((t) => t.floor === floor && t.access === "staff"))
  if (anyBlocked) {
    const open = trailGraphFor(trails, floor)
    const through = open ? pathOnGraph(open, a, b) : null
    if (through) {
      const area = blocked.find((ar) => through.geometry.some((p, i) => i > 0 && segmentHitsArea(through.geometry[i - 1], p, ar)))
      straight.blockedBy = area ?? { id: "staff-corridor", floor, polygon: [], kind: "staff" }
    }
  }
  return straight
}

// The staff-only area (or corridor) a staff route passes through, if any, so
// the directions can say so rather than present it as a public way.
function staffPartOf(geometry: Coordinates[], floor: number, ctx: LegContext): RestrictedArea | true | undefined {
  const now = ctx.access?.now ?? Date.now()
  const staffAreas = (ctx.access?.areas ?? []).filter((a) => a.floor === floor && a.kind === "staff" && !ctx.keep.has(a.id) && areaApplies(a, now))
  for (let i = 1; i < geometry.length; i++) {
    const hit = staffAreas.find((a) => segmentHitsArea(geometry[i - 1], geometry[i], a))
    if (hit) return hit
  }
  const staffPoints = new Set(
    ctx.trails.filter((t) => t.floor === floor && t.access === "staff").flatMap((t) => t.points.map((p) => `${p.lat},${p.lng}`))
  )
  if (staffPoints.size && geometry.some((p) => staffPoints.has(`${p.lat},${p.lng}`))) return true
  return undefined
}

// The same, as meaning, for directions in other languages (src/lib/i18n).
function accessSay(leg: Leg): AccessSay | undefined {
  if (leg.blockedBy) return { blocked: leg.blockedBy.kind === "closed" ? "closed" : "staff", ...(leg.blockedBy.label ? { label: leg.blockedBy.label } : {}) }
  if (leg.staffArea) return { staffWay: leg.staffArea !== true && leg.staffArea.label ? leg.staffArea.label : null }
  return undefined
}

// What to add to a step's instruction about access.
function accessNote(leg: Leg): string {
  if (leg.blockedBy) {
    const what = leg.blockedBy.kind === "closed" ? "a closed area" : "a staff-only area"
    const named = leg.blockedBy.label ? `${leg.blockedBy.label} (${leg.blockedBy.kind === "closed" ? "closed" : "staff only"})` : what
    return ` — the mapped way runs through ${named}, so ask at reception or follow the signs`
  }
  if (leg.staffArea) {
    const label = leg.staffArea !== true && leg.staffArea.label ? leg.staffArea.label : "the staff-only corridor"
    return ` — through ${label}`
  }
  return ""
}

// The SAME physical core as `core`, on `floor`. Two naming conventions are in
// the wild and they pull opposite ways, so neither name rule can be trusted
// alone:
//
//   * "Lift A — Floor 1" puts the floor after the dash, so the dash must be
//     stripped to recognise "Lift A" upstairs.
//   * "Lifts — Octav Botnar Wing" (GOSH) puts the BUILDING after the dash, and
//     repeats the name verbatim on every floor. Stripping it collapses five
//     separate cores — Nurses Home, Southwood, Variety Club, Octav Botnar,
//     Camelia Botnar — into one "Lifts", so a walker who enters the Octav
//     Botnar lift is told to exit at the Nurses Home, 125 m away across the
//     site.
//
// A shaft keeps its plan position on every floor, so geometry settles what
// names cannot: take the best name tier available, then the nearest candidate
// within it. Exact name wins outright, base name is the fallback for the
// "— Floor N" convention, and distance breaks every tie.
const baseCoreName = (n: string) => n.replace(/\s*—.*$/, "").trim()

function coreOnFloor(core: Waypoint, floor: number, allWaypoints: Waypoint[]): Waypoint | undefined {
  const base = baseCoreName
  const sameType = allWaypoints.filter((w) => w.type === core.type && w.floor === floor)
  const exact = sameType.filter((w) => w.name === core.name)
  const byBase = sameType.filter((w) => base(w.name) === base(core.name))
  const tier = exact.length > 0 ? exact : byBase.length > 0 ? byBase : sameType
  return tier
    .slice()
    .sort((a, b) => distanceMeters(core.coordinates, a.coordinates) - distanceMeters(core.coordinates, b.coordinates))[0]
}

// A place a walk goes by, to name in its directions ("Head to X, past Main
// Reception"): something the walker can see on the way, beside the mapped
// corridor (within LANDMARK_NEAR_M of it), well after the start and before the
// end. Only on a mapped way: a straight line through unmapped space passes
// places on the other side of walls. Short walks need none.
const LANDMARK_NEAR_M = 10
const LANDMARK_MIN_WALK_M = 25
const LANDMARK_TYPES: Waypoint["type"][] = ["reception", "canteen", "pharmacy", "department", "ward", "toilet", "exit", "other"]

export function landmarkPast(leg: { points: Coordinates[]; distance: number; mapped: boolean }, floor: number, all: Waypoint[], skip: Waypoint[]): string | undefined {
  if (!leg.mapped || leg.points.length < 2 || leg.distance < LANDMARK_MIN_WALK_M) return undefined
  const pts = leg.points
  const ends = [pts[0], pts[pts.length - 1]]
  const skipIds = new Set(skip.map((w) => w.id))
  const skipNames = new Set(skip.map((w) => w.name.toLowerCase()))
  // Length along the path to each vertex, to say how far along a place is.
  const along = [0]
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + distanceMeters(pts[i - 1], pts[i]))
  const total = along[along.length - 1] || 1
  let best: { name: string; d: number } | null = null
  for (const w of all) {
    if (w.floor !== floor || !LANDMARK_TYPES.includes(w.type) || skipIds.has(w.id) || skipNames.has(w.name.toLowerCase())) continue
    if (w.id.startsWith("geo-") || /staff|private|plant|store|ambulance/i.test(w.name)) continue
    if (ends.some((e) => distanceMeters(e, w.coordinates) < 8)) continue
    // Nearest point of the path, and how far along it lies.
    let near = Infinity
    let at = 0
    for (let i = 1; i < pts.length; i++) {
      const d = distanceToSegment(w.coordinates, pts[i - 1], pts[i])
      if (d < near) {
        near = d
        const seg = distanceMeters(pts[i - 1], pts[i]) || 1
        const fromStart = Math.min(seg, Math.sqrt(Math.max(0, distanceMeters(pts[i - 1], w.coordinates) ** 2 - d * d)))
        at = (along[i - 1] + fromStart) / total
      }
    }
    if (near > LANDMARK_NEAR_M || at < 0.15 || at > 0.85) continue
    if (!best || near < best.d) best = { name: w.name, d: near }
  }
  return best?.name
}

export function buildRoute(
  from: Coordinates,
  fromFloor: number,
  destination: Waypoint,
  allWaypoints: Waypoint[],
  mode: TravelMode = "walking",
  // The surveyor's walked trails. When they connect the route's ends, the drawn
  // path follows them (the mapped corridors) instead of a straight line.
  trails: SurveyTrail[] = [],
  // "stepfree" (default) only ever uses a lift for a floor change. "fastest"
  // also considers stairs, taking whichever is nearer — stairs are quicker when
  // they're right there, at the cost of not being step-free.
  preference: RoutePreference = "stepfree",
  // The active venue's storey-numbering scheme, so floor-change instructions
  // say "…to Level 5" at GOSH rather than the generic "…to Floor 3".
  floorNaming?: FloorNaming,
  // Who the route is for: the venue's staff-only and closed areas, whether the
  // person works there, and what the map has learned. Absent: everything is
  // open, as before.
  access?: RouteAccess
): Route {
  // Areas the route starts or ends in may be entered: a visitor can be sent to
  // a clinic behind a staff door, just not through one.
  const keep = new Set(
    (access?.areas ?? [])
      .filter((a) => (a.floor === fromFloor && insidePolygon(from, a.polygon)) || (a.floor === destination.floor && insidePolygon(destination.coordinates, a.polygon)))
      .map((a) => a.id)
  )
  const ctx: LegContext = { trails, access, keep }
  const legs: Leg[] = []
  const steps: RouteStep[] = []
  // The path the map draws — follows the walked trails where available and is
  // connected through any intermediate waypoints (e.g. the lift) rather than a
  // single straight line to the destination.
  let geometry: Coordinates[] = []
  let totalDistance = 0
  // Flips true as soon as any indoor leg has no corridor network to follow, so
  // the whole route is flagged approximate (drawn as a direction guide).
  let approximate = false

  if (fromFloor !== destination.floor) {
    const candidateTypes = preference === "fastest" ? (["lift", "stairs"] as const) : (["lift"] as const)
    // A lift or stair inside an area this person may not enter is not theirs
    // to use: a staff lift for a visitor, a closed stair for anyone.
    const usable = (w: Waypoint) => !blockingAreas(access, w.floor, keep).some((a) => insidePolygon(w.coordinates, a.polygon))
    const candidatesOnFloor = allWaypoints.filter(
      (w) => (candidateTypes as readonly string[]).includes(w.type) && w.floor === fromFloor && usable(w)
    )

    // Which core to ENTER is not simply the nearest one. The nearest core is
    // measured from the walker, and says nothing about whether it comes up
    // anywhere near the destination — so at GOSH someone leaving the Main
    // Entrance for ENT Outpatients was sent to the Morgan Stanley lift, five
    // steps away, and told to walk to it from there on Level 3. The Sight and
    // Sound Centre is a separate building across Boswell Street: on Level 3
    // there is no way between them at all, and the walk it was proposing does
    // not exist.
    //
    // Score the whole journey instead — walk to the core, ride it, walk from
    // where it lets you out to the destination. Straight-line distance is not
    // enough on its own to see the problem: the Morgan Stanley lift scores 175 m
    // to ENT and the Sight and Sound lift 183 m, so the impossible route wins by
    // eight metres. What separates them is that the second leg out of Morgan
    // Stanley has no corridor to follow, because on Level 3 there is none to
    // find. indoorLeg already reports that as `mapped`, so a real second leg
    // beats a shorter imaginary one, and total distance settles the rest.
    //
    // One thing outranks even that: whether the core goes to the destination
    // floor at all. coreOnFloor falls back to ANY core of the same type when no
    // name matches, which is right for venues that name their lifts loosely,
    // but it means a core that stops short still produces an exit. The Morgan
    // Stanley lift runs to Level 7, and asking it for Safari Daycare on Level 9
    // returned the Southwood lift — an instruction to ride to a floor the lift
    // you are standing in front of does not serve. A core that cannot get there
    // is not a slower option, it is a wrong one, so it sorts last regardless of
    // distance.
    // Deciding whether a core reaches a floor cannot use the base name blindly,
    // for the reason coreOnFloor documents: at GOSH every lift is "Lifts — <the
    // building>", so the base name is "Lifts" for all of them and every lift
    // would appear to serve every floor. Camelia Botnar's lift stops at Level 4
    // and was still winning Sky Ward on Level 6 that way.
    //
    // The two conventions are told apart by what they do ACROSS floors. A core
    // named for its building repeats its name verbatim on every floor it
    // serves, so absence on the destination floor is decisive. A core named
    // "Lift A — Floor 1" changes name per floor, never repeats, and only the
    // base name can match it. So: if this core's exact name appears on any
    // other floor, trust exact matching; otherwise fall back to the base.
    const sameCoreOn = (core: Waypoint, floor: number) => {
      const repeats = allWaypoints.some(
        (w) => w.type === core.type && w.floor !== core.floor && w.name === core.name
      )
      return allWaypoints.some(
        (w) =>
          w.type === core.type &&
          w.floor === floor &&
          (repeats ? w.name === core.name : baseCoreName(w.name) === baseCoreName(core.name))
      )
    }
    const scored = candidatesOnFloor.map((core) => {
      const exit = coreOnFloor(core, destination.floor, allWaypoints) ?? core
      const leg = indoorLeg(exit.coordinates, destination.coordinates, destination.floor, ctx)
      // The walk to the core matters the same way as the walk from it. Leaving
      // Hippo Outpatients on the RLHIM's 4th floor (GOSH Level 6) for the Main
      // Entrance, the Morgan Stanley lift across the street scored nearer than
      // the RLHIM's own, because only the straight line to it was measured: on
      // Level 6 there is no way between the two buildings at all. Only whether
      // there is a way counts here; the distance is still the straight line,
      // which is what keeps each ward entered by its own building's lift.
      const reach = indoorLeg(from, core.coordinates, fromFloor, ctx)
      return {
        core,
        exit,
        leg,
        reach,
        // Coming out into an area this person may not enter is as good as the
        // core not stopping there.
        serves: sameCoreOn(core, destination.floor) && (exit === core || usable(exit)),
        walkTo: distanceMeters(from, core.coordinates),
      }
    })
    const both = (s: (typeof scored)[number]) => s.reach.mapped && s.leg.mapped
    scored.sort((a, b) =>
      a.serves !== b.serves
        ? a.serves ? -1 : 1
        : both(a) !== both(b)
          ? both(a) ? -1 : 1
          : a.leg.mapped !== b.leg.mapped
            ? a.leg.mapped ? -1 : 1
            : a.walkTo + a.leg.distance - (b.walkTo + b.leg.distance)
    )
    const best = scored[0]
    const nearest = best?.core

    if (nearest) {
      const via: "lift" | "stairs" = nearest.type === "stairs" ? "stairs" : "lift"
      const leg1 = best.reach
      legs.push(leg1)
      approximate = approximate || !leg1.mapped
      totalDistance += leg1.distance
      geometry = leg1.points
      const past1 = landmarkPast(leg1, fromFloor, allWaypoints, [nearest, destination])
      steps.push({
        instruction: `Head to ${nearest.name}${past1 ? `, past ${past1}` : ""}${accessNote(leg1)}`,
        say: { k: "headTo", place: nearest.name, access: accessSay(leg1), ...(past1 ? { past: past1 } : {}) },
        distance: Math.round(leg1.distance),
        heading: bearing(from, nearest.coordinates),
        waypoint: nearest,
      })
      // The floor as this lift's own buttons show it, when its building signs
      // its storeys differently from the venue (Waypoint.storey).
      const storey = best.exit?.floor === destination.floor ? best.exit.storey : undefined
      const toFloor = `${floorLabel(destination.floor, floorNaming)}${storey ? `, signed ${storey} in this building` : ""}`
      steps.push({
        instruction: via === "stairs" ? `Take the stairs to ${toFloor}` : `Take lift to ${toFloor}`,
        distance: 0,
        heading: 0,
        floorChange: { from: fromFloor, to: destination.floor, via },
        say: { k: via, floor: destination.floor, naming: floorNaming, ...(storey ? { storey } : {}) },
      })

      // Where the walker steps out: the SAME physical core on the destination
      // floor, already resolved by coreOnFloor while scoring, along with the
      // walk from it.
      const matchOnDestFloor = best.exit === nearest ? undefined : best.exit

      if (matchOnDestFloor) {
        // The walker re-enters at the lift/stairs on the destination floor, so
        // the drawn path continues from there to the destination.
        const leg2 = best.leg
        legs.push(leg2)
        approximate = approximate || !leg2.mapped
        totalDistance += leg2.distance
        geometry = geometry.concat(leg2.points)
        const past2 = landmarkPast(leg2, destination.floor, allWaypoints, [matchOnDestFloor, destination])
        steps.push({
          instruction: `Exit and head to ${placeName(destination)}${past2 ? `, past ${past2}` : ""}${accessNote(leg2)}`,
          say: { k: "exitTo", place: placeName(destination), access: accessSay(leg2), ...(past2 ? { past: past2 } : {}) },
          distance: Math.round(leg2.distance),
          heading: bearing(matchOnDestFloor.coordinates, destination.coordinates),
          waypoint: destination,
        })
      } else {
        // Nothing modelled on the destination floor — finish straight to the door.
        geometry.push(destination.coordinates)
      }
    } else {
      // No lift/stairs on the current floor — fall back to a direct hop.
      const leg = indoorLeg(from, destination.coordinates, fromFloor, ctx)
      legs.push(leg)
      approximate = approximate || !leg.mapped
      totalDistance += leg.distance
      geometry = leg.points
    }
  } else {
    const leg = indoorLeg(from, destination.coordinates, fromFloor, ctx)
    legs.push(leg)
    approximate = approximate || !leg.mapped
    totalDistance += leg.distance
    geometry = leg.points
    const note = accessNote(leg)
    // Inside, a compass point ("Head north-east") tells nobody anything; the
    // place, and one they will walk past, does.
    const past = landmarkPast(leg, fromFloor, allWaypoints, [destination])
    steps.push({
      instruction: `Head to ${placeName(destination)}${past ? `, past ${past}` : ""}${note || (approximate ? " — follow the corridor signs" : "")}`,
      say: { k: "headTo", place: placeName(destination), approx: approximate, access: accessSay(leg), ...(past ? { past } : {}) },
      distance: Math.round(leg.distance),
      heading: bearing(from, destination.coordinates),
    })
  }

  // Always hand back a drawable line, even in degenerate cases.
  if (geometry.length < 2) geometry = [from, destination.coordinates]

  steps.push({
    instruction: `You have arrived at ${placeName(destination)}`,
    say: { k: "arrive", place: placeName(destination) },
    distance: 0,
    heading: 0,
    waypoint: destination,
  })

  const floorChanges = steps.filter((s) => s.floorChange).length

  return {
    steps,
    totalDistance: Math.round(totalDistance),
    estimatedMinutes: Math.max(1, Math.round(totalDistance / SPEED_BY_MODE[mode])),
    floorChanges,
    geometry,
    mode,
    outdoor: false,
    approximate,
    ...(legs.some((l) => l.blockedBy) ? { restricted: "no-public-path" as const } : legs.some((l) => l.staffArea) ? { restricted: "staff-path" as const } : {}),
  }
}

// Distance beyond which a ground-floor journey is treated as an outdoor trip
// worth routing along real streets/footpaths, even when the destination is one
// of the venue's own points rather than a typed-in search.
const OUTDOOR_DISTANCE_M = 350

// Whether to upgrade a journey to real street/footpath routing (Apple-Maps
// style). Always for typed/geocoded places (they sit outside the mapped floors);
// and for a far ground-to-ground hop, but only when the surveyor's own walked
// trails don't already connect the two ends — their mapped path wins if it does.
export function shouldRouteOutdoors(
  from: Coordinates,
  fromFloor: number,
  dest: Waypoint,
  trails: SurveyTrail[] = []
): boolean {
  if (isOutdoorDestination(dest)) return true
  if (fromFloor !== 0 || dest.floor !== 0) return false
  if (distanceMeters(from, dest.coordinates) <= OUTDOOR_DISTANCE_M) return false
  const g = trailGraphFor(trails, 0)
  return !g || pathOnGraph(g, from, dest.coordinates) === null
}

interface DirectionsResponse {
  geometry?: Coordinates[]
  distance?: number
  duration?: number
  error?: string
}

// Fetch a real street/footpath route from our Directions proxy and fold it into
// a Route. Returns null on any failure so the caller can fall back to the
// offline straight-line/waypoint route.
export async function fetchOutdoorRoute(
  from: Coordinates,
  destination: Waypoint,
  mode: TravelMode,
  signal?: AbortSignal
): Promise<Route | null> {
  try {
    const params = new URLSearchParams({
      from: `${from.lat},${from.lng}`,
      to: `${destination.coordinates.lat},${destination.coordinates.lng}`,
      mode,
    })
    const res = await fetch(apiUrl(`/api/directions?${params}`), { signal })
    if (!res.ok) return null
    const data = (await res.json()) as DirectionsResponse
    if (data.error || !data.geometry || data.geometry.length < 2) return null

    const distance = data.distance ?? 0
    const minutes = data.duration
      ? Math.max(1, Math.round(data.duration / 60))
      : Math.max(1, Math.round(distance / SPEED_BY_MODE[mode]))

    return {
      steps: [
        {
          instruction: `${headingToInstruction(bearing(from, destination.coordinates))} toward ${placeName(destination)}`,
          say: { k: "toward", dir: compassOf(bearing(from, destination.coordinates)), place: placeName(destination) },
          distance,
          heading: bearing(from, destination.coordinates),
        },
        { instruction: `You have arrived at ${placeName(destination)}`, say: { k: "arrive", place: placeName(destination) }, distance: 0, heading: 0, waypoint: destination },
      ],
      totalDistance: distance,
      estimatedMinutes: minutes,
      floorChanges: 0,
      geometry: data.geometry,
      mode,
      outdoor: true,
    }
  } catch {
    return null
  }
}
