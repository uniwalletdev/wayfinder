import type { Coordinates, CostZone, RestrictedArea, SurveyTrail } from "../types"
import { distanceMeters, distanceToPath, insidePolygon, areaApplies } from "../routing"
import { isStaffOnlyPlace } from "../audience"
import { scoreWaypoint } from "../search"

// What the map has learned from being used: the loop from evidence to routing.
//
// Signals (src/lib/nav-signals.ts, use-trail-recorder.ts) are raw and noisy:
// one phone's trace drifts indoors, one person detours to a toilet. So nothing
// here acts on one device. A spot counts only when MIN_DEVICES different
// phones agree (CLOSURE_MIN_DEVICES for a closure, which is about a door, not
// a person), and evidence fades with age (HALF_LIFE_DAYS), so a corridor that
// reopens, or a department that moves, is picked up again.
//
// The output has three parts, by how much a person must check them:
//
//   zones        soft preferences routing applies by itself: a corridor routed
//                visitors keep turning away from costs more for visitors; one
//                people choose on their own costs less. Bounded by routing
//                (LEARNED_COST_MIN..MAX), so they steer but never cut.
//   closures     "closed" or "locked" reported by several phones within a few
//                hours: avoided for CLOSURE_HOURS, then lifted unless reported
//                again.
//   suggestions  bigger changes for a person to confirm: a staff-only area, a
//                permanent closure, an area open again, a corridor missing
//                from the map, a pin in the wrong spot, a place people search
//                for and cannot find.
//
// Pure: run nightly by src/lib/learning/store.ts, tested by
// scripts/lib-test/learning.test.mjs.

export const HALF_LIFE_DAYS = 30
export const MIN_DEVICES = 3
export const CLOSURE_MIN_DEVICES = 2
export const CLOSURE_WINDOW_HOURS = 6
export const CLOSURE_HOURS = 24
// Points this close are one spot.
export const CLUSTER_M = 8
// Trails are counted in cells this size.
export const CELL_M = 5
// A walked cell further than this from every mapped corridor is off the map.
export const OFF_NETWORK_M = 8
// A pin people stop this far from, on average, is in the wrong spot.
export const PIN_OFF_M = 8
// Searches that found nothing, this many times, are worth a look.
export const MIN_MISSES = 5
// A hidden place visitors searched for this often may not be staff only; one
// only staff went to this often (and no visitor) may be.
export const MIN_OPEN_MISSES = 3
export const MIN_STAFF_ONLY_PICKS = 6
// A search this close to a place's name is a search for it (search.ts).
const MATCH_SCORE = 380
// Places families always need, never suggested as staff only.
const ALWAYS_PUBLIC_TYPES = ["exit", "reception", "canteen", "toilet", "pharmacy", "ward", "lift", "stairs"]
const AREA_HALF_M = 5
// The widest a learned zone gets: a stretch of corridor, not a wing.
const MAX_ZONE_M = 20
const DAY_MS = 86_400_000

export type Audience = "visitor" | "staff"

export interface SignalRow {
  device: string
  kind: "trail" | "off_route" | "arrival" | "qr_fix"
  floor: number
  // As stored by /api/signals.
  payload: Record<string, unknown>
  // When it was received, in ms.
  at: number
}

export type SuggestionKind = "staff-area" | "closed-area" | "open-again" | "new-corridor" | "move-pin" | "missing-place" | "ai-note" | "open-place" | "staff-place"

export interface Suggestion {
  // Stable across rebuilds, so a decision on it sticks.
  id: string
  kind: SuggestionKind
  floor?: number
  center?: Coordinates
  // The area to mark, for staff-area and closed-area.
  polygon?: Coordinates[]
  // The walked line, for new-corridor.
  path?: Coordinates[]
  // For move-pin, open-place and staff-place.
  waypointId?: string
  to?: Coordinates
  // For open-again: the area people are walking through.
  areaId?: string
  // For missing-place.
  query?: string
  // Distinct phones behind it (never which ones), how many said why, and
  // their age-weighted sum.
  devices: number
  reports: number
  weight: number
  lastSeen: string
  // 0..1: how sure, for sorting the queue.
  confidence: number
  // In words, for the person deciding.
  why: string
}

export interface LearnedLayer {
  venueId: string
  generatedAt: string
  zones: CostZone[]
  closures: RestrictedArea[]
  suggestions: Suggestion[]
  // How much evidence there was, in total (no device ids).
  evidence: { signals: number; devices: number }
  // Suggestions Claude made from visitors' notes (notes.ts), kept with the
  // notes they came from so the same notes are not read again.
  aiNotes?: { key: string; suggestions: Suggestion[] }
}

export interface VenueContext {
  // The corridor network as shipped plus the hospital's own, for spotting
  // walks off the map.
  trails?: SurveyTrail[]
  // Areas in force, for spotting ones people walk through.
  areas?: RestrictedArea[]
  // Pins, for naming a pin to move.
  waypoints?: { id: string; name: string; coordinates: Coordinates; floor: number; type?: string; staffOnly?: boolean }[]
  // Routes started to each place, by audience (src/lib/learning/picks.ts).
  picks?: Map<string, { visitor: number; staff: number }>
  // Searches that found nothing here, by query.
  misses?: { query: string; count: number; lastSeen: number }[]
  // Suggestions a person has already decided on: not offered again.
  decided?: Set<string>
}

const decay = (ageMs: number) => Math.pow(0.5, Math.max(0, ageMs) / (HALF_LIFE_DAYS * DAY_MS))
const r6 = (n: number) => Number(n.toFixed(6))
const pt = (p: Coordinates): Coordinates => ({ lat: r6(p.lat), lng: r6(p.lng) })

function asPoint(v: unknown): Coordinates | null {
  const o = v as { lat?: unknown; lng?: unknown } | null
  return o && typeof o.lat === "number" && typeof o.lng === "number" && Number.isFinite(o.lat) && Number.isFinite(o.lng) ? { lat: o.lat, lng: o.lng } : null
}

function audienceOf(p: Record<string, unknown>): Audience {
  return p.audience === "staff" ? "staff" : "visitor"
}

function squareAround(c: Coordinates, halfM: number): Coordinates[] {
  const dLat = halfM / 111320
  const dLng = halfM / (111320 * Math.cos((c.lat * Math.PI) / 180))
  return [
    pt({ lat: c.lat - dLat, lng: c.lng - dLng }),
    pt({ lat: c.lat - dLat, lng: c.lng + dLng }),
    pt({ lat: c.lat + dLat, lng: c.lng + dLng }),
    pt({ lat: c.lat + dLat, lng: c.lng - dLng }),
  ]
}

// A stable id for a spot: the kind, the floor and the place to about ten
// metres.
function spotId(kind: string, floor: number, c: Coordinates): string {
  return `${kind}:${floor}:${c.lat.toFixed(4)},${c.lng.toFixed(4)}`
}

interface Member {
  device: string
  audience: Audience
  weight: number
  at: number
  point: Coordinates
  // Where they left the route, when known: with `point` (the way it was
  // going) it spans the stretch of corridor they avoided.
  from?: Coordinates
  reason?: string
  reported?: boolean
}

interface Cluster {
  floor: number
  center: Coordinates
  members: Member[]
}

// Greedy clustering, one floor at a time: each point joins the first spot
// whose centre is within CLUSTER_M, which then moves to the mean.
function cluster(points: (Member & { floor: number })[]): Cluster[] {
  const out: Cluster[] = []
  for (const p of points) {
    const c = out.find((k) => k.floor === p.floor && distanceMeters(k.center, p.point) <= CLUSTER_M)
    if (c) {
      c.members.push(p)
      const n = c.members.length
      c.center = { lat: c.center.lat + (p.point.lat - c.center.lat) / n, lng: c.center.lng + (p.point.lng - c.center.lng) / n }
    } else {
      out.push({ floor: p.floor, center: p.point, members: [p] })
    }
  }
  return out
}

// Distinct phones, and each phone's evidence counted once, at its freshest:
// one phone saying it ten times is still one phone.
function tally(members: Member[]): { devices: number; weight: number; last: number } {
  const best = new Map<string, number>()
  let last = 0
  for (const m of members) {
    best.set(m.device, Math.max(best.get(m.device) ?? 0, m.weight))
    last = Math.max(last, m.at)
  }
  let weight = 0
  for (const w of best.values()) weight += w
  return { devices: best.size, weight, last }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function aggregate(venueId: string, signals: SignalRow[], ctx: VenueContext = {}, now: number = Date.now()): LearnedLayer {
  const zones: CostZone[] = []
  const closures: RestrictedArea[] = []
  const suggestions: Suggestion[] = []
  const decided = ctx.decided ?? new Set<string>()
  const suggest = (s: Suggestion) => {
    if (!decided.has(s.id)) suggestions.push(s)
  }
  const iso = (ms: number) => new Date(ms).toISOString()
  const network = (floor: number) => (ctx.trails ?? []).filter((t) => t.floor === floor && t.points.length >= 2)
  const nearNetwork = (floor: number, p: Coordinates, m: number) => network(floor).some((t) => distanceToPath(p, t.points) <= m)

  // ---- leaving the route ----------------------------------------------------
  // The spot that matters is the way the route was going when people left it
  // (`ahead`), else where they left it.
  const offRoute = signals.filter((s) => s.kind === "off_route")
  const avoided: (Member & { floor: number })[] = []
  const chosen: (Member & { floor: number })[] = []
  for (const s of offRoute) {
    const p = s.payload
    const audience = audienceOf(p)
    const weight = decay(now - s.at)
    const reason = typeof p.reason === "string" ? p.reason : undefined
    const reported = p.reported === true
    const spot = asPoint(p.ahead) ?? asPoint(p.leftAt) ?? asPoint(p.at)
    const from = asPoint(p.leftAt) ?? undefined
    if (spot) avoided.push({ device: s.device, audience, weight, at: s.at, point: spot, from, reason, reported, floor: s.floor })
    // Where they went instead, when they left by themselves.
    const went = asPoint(p.at)
    if (went && !reported) chosen.push({ device: s.device, audience, weight, at: s.at, point: went, floor: s.floor })
  }

  for (const c of cluster(avoided)) {
    const visitors = tally(c.members.filter((m) => m.audience === "visitor"))
    const staff = tally(c.members.filter((m) => m.audience === "staff"))
    const all = tally(c.members)
    const center = pt(c.center)
    // The zone spans what was avoided: from where people left the route to
    // the way it was going, a little beyond, and no more than a corridor's
    // length.
    const spread = Math.max(...c.members.map((m) => Math.max(distanceMeters(m.point, c.center), m.from ? distanceMeters(m.from, c.center) : 0)))

    // Soft: dearer for whoever keeps turning away from it.
    if (visitors.devices >= MIN_DEVICES || staff.devices >= MIN_DEVICES) {
      zones.push({
        floor: c.floor,
        center,
        radiusM: Math.round(clamp(spread + 4, 6, MAX_ZONE_M)),
        visitor: visitors.devices >= MIN_DEVICES ? Number(clamp(1 + 0.5 * visitors.weight, 1, 5).toFixed(2)) : 1,
        staff: staff.devices >= MIN_DEVICES ? Number(clamp(1 + 0.5 * staff.weight, 1, 5).toFixed(2)) : 1,
      })
    }

    // A door shut now: several phones in the last few hours.
    const shutNow = c.members.filter((m) => m.reported && (m.reason === "closed" || m.reason === "locked") && now - m.at <= CLOSURE_WINDOW_HOURS * 3_600_000)
    const shut = tally(shutNow)
    if (shut.devices >= CLOSURE_MIN_DEVICES) {
      const until = shut.last + CLOSURE_HOURS * 3_600_000
      if (until > now) {
        closures.push({
          id: `learned-closure:${c.floor}:${center.lat.toFixed(4)},${center.lng.toFixed(4)}`,
          floor: c.floor,
          polygon: squareAround(center, AREA_HALF_M),
          kind: "closed",
          label: "reported closed today",
          until: iso(until),
          source: "learned",
        })
      }
    }

    // Bigger changes, for a person.
    const staffSaid = tally(c.members.filter((m) => m.audience === "visitor" && m.reported && m.reason === "staff"))
    if (staffSaid.devices >= 2 && visitors.devices >= MIN_DEVICES) {
      suggest({
        id: spotId("staff-area", c.floor, center),
        kind: "staff-area",
        floor: c.floor,
        center,
        polygon: squareAround(center, AREA_HALF_M),
        devices: visitors.devices,
        reports: staffSaid.devices,
        weight: Number(visitors.weight.toFixed(2)),
        lastSeen: iso(visitors.last),
        confidence: Number(clamp(0.15 * staffSaid.devices + 0.05 * visitors.weight, 0, 1).toFixed(2)),
        why: `${staffSaid.devices} visitors said this way is staff only, and ${visitors.devices} turned away from it.`,
      })
    }
    const shutAll = c.members.filter((m) => m.reported && (m.reason === "closed" || m.reason === "locked"))
    const shutTally = tally(shutAll)
    const span = shutAll.length ? Math.max(...shutAll.map((m) => m.at)) - Math.min(...shutAll.map((m) => m.at)) : 0
    if (shutTally.devices >= MIN_DEVICES && span >= 3 * DAY_MS) {
      suggest({
        id: spotId("closed-area", c.floor, center),
        kind: "closed-area",
        floor: c.floor,
        center,
        polygon: squareAround(center, AREA_HALF_M),
        devices: all.devices,
        reports: shutTally.devices,
        weight: Number(shutTally.weight.toFixed(2)),
        lastSeen: iso(shutTally.last),
        confidence: Number(clamp(0.2 * shutTally.devices, 0, 1).toFixed(2)),
        why: `${shutTally.devices} people reported this way closed or locked, over ${Math.round(span / DAY_MS)} days: it may be closed for good.`,
      })
    }
  }

  // Where people went instead, when it is a mapped corridor, is a corridor
  // they choose on their own: a little cheaper for them.
  for (const c of cluster(chosen)) {
    if (!nearNetwork(c.floor, c.center, OFF_NETWORK_M)) continue
    const visitors = tally(c.members.filter((m) => m.audience === "visitor"))
    const staff = tally(c.members.filter((m) => m.audience === "staff"))
    if (visitors.devices < MIN_DEVICES && staff.devices < MIN_DEVICES) continue
    const spread = Math.max(...c.members.map((m) => distanceMeters(m.point, c.center)))
    zones.push({
      floor: c.floor,
      center: pt(c.center),
      radiusM: Math.round(Math.max(6, spread + 4)),
      visitor: visitors.devices >= MIN_DEVICES ? 0.85 : 1,
      staff: staff.devices >= MIN_DEVICES ? 0.85 : 1,
    })
  }

  // ---- walked trails ----------------------------------------------------------
  // Counted in CELL_M cells (each walk filled in every half cell, so a long
  // straight stride does not skip one), per audience.
  const trails = signals.filter((s) => s.kind === "trail")
  const ref = (() => {
    for (const s of trails) {
      const p = Array.isArray(s.payload.points) ? asPoint(s.payload.points[0]) : null
      if (p) return p
    }
    return null
  })()
  type Cell = { floor: number; ix: number; iy: number; visitors: Map<string, number>; staff: Map<string, number>; last: number }
  const cells = new Map<string, Cell>()
  if (ref) {
    const mPerLng = 111320 * Math.cos((ref.lat * Math.PI) / 180)
    const toXY = (p: Coordinates) => ({ x: (p.lng - ref.lng) * mPerLng, y: (p.lat - ref.lat) * 111320 })
    const toLL = (x: number, y: number): Coordinates => ({ lat: ref.lat + y / 111320, lng: ref.lng + x / mPerLng })
    for (const s of trails) {
      const raw = Array.isArray(s.payload.points) ? s.payload.points.map(asPoint).filter((p): p is Coordinates => !!p) : []
      const weight = decay(now - s.at)
      const audience = audienceOf(s.payload)
      const seen = new Set<string>()
      for (let i = 0; i < raw.length; i++) {
        const a = toXY(raw[i])
        const b = i + 1 < raw.length ? toXY(raw[i + 1]) : a
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL_M / 2)))
        for (let k = 0; k <= steps; k++) {
          const x = a.x + ((b.x - a.x) * k) / steps, y = a.y + ((b.y - a.y) * k) / steps
          const ix = Math.floor(x / CELL_M), iy = Math.floor(y / CELL_M)
          const key = `${s.floor}:${ix}:${iy}`
          if (seen.has(key)) continue
          seen.add(key)
          let cell = cells.get(key)
          if (!cell) cells.set(key, (cell = { floor: s.floor, ix, iy, visitors: new Map(), staff: new Map(), last: 0 }))
          const by = audience === "staff" ? cell.staff : cell.visitors
          by.set(s.device, Math.max(by.get(s.device) ?? 0, weight))
          cell.last = Math.max(cell.last, s.at)
        }
      }
    }
    const centreOf = (c: Cell) => toLL((c.ix + 0.5) * CELL_M, (c.iy + 0.5) * CELL_M)
    const devicesIn = (c: Cell) => new Set([...c.visitors.keys(), ...c.staff.keys()]).size

    // Corridors missing from the map: walked cells, by enough phones, away
    // from every mapped corridor, joined into runs.
    const offMap = [...cells.values()].filter((c) => devicesIn(c) >= MIN_DEVICES && network(c.floor).length > 0 && !nearNetwork(c.floor, centreOf(c), OFF_NETWORK_M))
    const inRun = new Set<Cell>()
    for (const start of offMap) {
      if (inRun.has(start)) continue
      const run: Cell[] = []
      const queue = [start]
      inRun.add(start)
      while (queue.length) {
        const c = queue.pop()!
        run.push(c)
        for (const n of offMap) {
          if (!inRun.has(n) && n.floor === c.floor && Math.abs(n.ix - c.ix) <= 1 && Math.abs(n.iy - c.iy) <= 1) {
            inRun.add(n)
            queue.push(n)
          }
        }
      }
      if (run.length < 3) continue
      // Order the run along its longer side, so it reads as a line.
      const xs = run.map((c) => c.ix), ys = run.map((c) => c.iy)
      const alongX = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys)
      run.sort((a, b) => (alongX ? a.ix - b.ix || a.iy - b.iy : a.iy - b.iy || a.ix - b.ix))
      const path = run.map((c) => pt(centreOf(c)))
      const devices = Math.min(...run.map(devicesIn))
      const last = Math.max(...run.map((c) => c.last))
      const center = path[Math.floor(path.length / 2)]
      suggest({
        id: spotId("new-corridor", run[0].floor, center),
        kind: "new-corridor",
        floor: run[0].floor,
        center,
        path,
        devices,
        reports: 0,
        weight: devices,
        lastSeen: iso(last),
        confidence: Number(clamp(0.1 * devices + 0.02 * run.length, 0, 1).toFixed(2)),
        why: `${devices} or more people walked about ${run.length * CELL_M} m here, where the map has no corridor.`,
      })
    }

    // Areas people walk through anyway: a staff area visitors cross, or a
    // closed one anyone crosses, may be open again.
    for (const area of ctx.areas ?? []) {
      if (!areaApplies(area, now)) continue
      const inside = [...cells.values()].filter((c) => c.floor === area.floor && insidePolygon(centreOf(c), area.polygon))
      const who = new Map<string, number>()
      let last = 0
      for (const c of inside) {
        for (const [d, w] of c.visitors) who.set(d, Math.max(who.get(d) ?? 0, w))
        if (area.kind === "closed") for (const [d, w] of c.staff) who.set(d, Math.max(who.get(d) ?? 0, w))
        last = Math.max(last, c.last)
      }
      if (who.size < MIN_DEVICES) continue
      const weight = [...who.values()].reduce((s, w) => s + w, 0)
      suggest({
        id: `open-again:${area.id}`,
        kind: "open-again",
        floor: area.floor,
        center: pt(area.polygon[0]),
        areaId: area.id,
        devices: who.size,
        reports: 0,
        weight: Number(weight.toFixed(2)),
        lastSeen: iso(last),
        confidence: Number(clamp(0.12 * who.size, 0, 1).toFixed(2)),
        why: `${who.size} ${area.kind === "closed" ? "people" : "visitors"} walked through ${area.label ? `“${area.label}”` : `this ${area.kind === "closed" ? "closed" : "staff-only"} area`}: it may be open again.`,
      })
    }
  }

  // ---- arrivals ---------------------------------------------------------------
  const byPin = new Map<string, { pin: Coordinates; floor: number; stops: Member[] }>()
  for (const s of signals.filter((x) => x.kind === "arrival")) {
    const id = typeof s.payload.waypointId === "string" ? s.payload.waypointId : ""
    const pin = asPoint(s.payload.pin), at = asPoint(s.payload.at)
    if (!id || !pin || !at) continue
    const e = byPin.get(id) ?? { pin, floor: s.floor, stops: [] }
    e.stops.push({ device: s.device, audience: audienceOf(s.payload), weight: decay(now - s.at), at: s.at, point: at })
    byPin.set(id, e)
  }
  for (const [waypointId, e] of byPin) {
    const t = tally(e.stops)
    if (t.devices < MIN_DEVICES) continue
    // Each phone's latest stop, then the median of those: robust to the odd
    // wild fix.
    const latest = new Map<string, Coordinates>()
    for (const m of [...e.stops].sort((a, b) => a.at - b.at)) latest.set(m.device, m.point)
    const lats = [...latest.values()].map((p) => p.lat).sort((a, b) => a - b)
    const lngs = [...latest.values()].map((p) => p.lng).sort((a, b) => a - b)
    const mid = (v: number[]) => (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2)
    const to = pt({ lat: mid(lats), lng: mid(lngs) })
    const off = distanceMeters(e.pin, to)
    if (off < PIN_OFF_M) continue
    const name = ctx.waypoints?.find((w) => w.id === waypointId)?.name
    suggest({
      id: `move-pin:${waypointId}`,
      kind: "move-pin",
      floor: e.floor,
      center: pt(e.pin),
      waypointId,
      to,
      devices: t.devices,
      reports: 0,
      weight: Number(t.weight.toFixed(2)),
      lastSeen: iso(t.last),
      confidence: Number(clamp(0.1 * t.devices + off / 100, 0, 1).toFixed(2)),
      why: `${t.devices} people arriving at ${name ? `“${name}”` : "this place"} stopped about ${Math.round(off)} m from its pin.`,
    })
  }

  // ---- searches that found nothing -----------------------------------------
  for (const m of ctx.misses ?? []) {
    if (m.count < MIN_MISSES) continue
    const q = m.query.trim().toLowerCase()
    suggest({
      id: `missing-place:${q}`,
      kind: "missing-place",
      query: m.query,
      devices: 0,
      reports: m.count,
      weight: m.count,
      lastSeen: iso(m.lastSeen),
      confidence: Number(clamp(0.05 * m.count, 0, 1).toFixed(2)),
      why: `“${m.query}” was searched for ${m.count} times here and not found.`,
    })
  }

  // ---- who a place is for (Visiting / Working here, src/lib/audience.ts) ----
  // A place hidden from visitors that visitors keep searching for and not
  // finding: the staff-only reading of its name may be wrong ("Delivery
  // suite"). And a place only people working here ever go to, which visitors
  // still see: it may be staff only. Both for a person to decide.
  for (const w of ctx.waypoints ?? []) {
    if (isStaffOnlyPlace(w)) {
      const asked = (ctx.misses ?? []).filter((m) => scoreWaypoint(m.query, w.name, undefined, "", { places: true }) >= MATCH_SCORE)
      const times = asked.reduce((n, m) => n + m.count, 0)
      if (times < MIN_OPEN_MISSES) continue
      suggest({
        id: `open-place:${w.id}`,
        kind: "open-place",
        floor: w.floor,
        center: pt(w.coordinates),
        waypointId: w.id,
        query: asked[0].query,
        devices: 0,
        reports: times,
        weight: times,
        lastSeen: iso(Math.max(...asked.map((m) => m.lastSeen))),
        confidence: Number(clamp(0.1 * times, 0, 1).toFixed(2)),
        why: `“${w.name}” is hidden from visitors as staff only, and visitors searched for it ${times} times (“${asked[0].query}”) without finding it.`,
      })
    } else {
      const t = ctx.picks?.get(w.id)
      if (!t || t.staff < MIN_STAFF_ONLY_PICKS || t.visitor > 0 || (w.type && ALWAYS_PUBLIC_TYPES.includes(w.type))) continue
      suggest({
        id: `staff-place:${w.id}`,
        kind: "staff-place",
        floor: w.floor,
        center: pt(w.coordinates),
        waypointId: w.id,
        devices: 0,
        reports: t.staff,
        weight: t.staff,
        lastSeen: iso(now),
        confidence: Number(clamp(0.05 * t.staff, 0, 0.6).toFixed(2)),
        why: `Only people working here went to “${w.name}” (${t.staff} times, no visitors): it may be for staff only.`,
      })
    }
  }

  suggestions.sort((a, b) => b.confidence - a.confidence || b.devices - a.devices)
  return {
    venueId,
    generatedAt: iso(now),
    zones,
    closures,
    suggestions,
    evidence: { signals: signals.length, devices: new Set(signals.map((s) => s.device)).size },
  }
}

// What routing on a phone needs from a layer: no suggestions, which are for
// people deciding, and no evidence counts.
export function publicLayer(layer: LearnedLayer, confirmed: RestrictedArea[] = []): { zones: CostZone[]; areas: RestrictedArea[]; generatedAt: string } {
  return { zones: layer.zones, areas: [...layer.closures, ...confirmed], generatedAt: layer.generatedAt }
}
