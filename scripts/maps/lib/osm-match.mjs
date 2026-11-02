// Does each named place on a venue's map sit where OpenStreetMap has it?
//
// The street map under every venue is drawn from OpenStreetMap. So when a
// venue's pin for "Barclay House" sits 119 m from the building OpenStreetMap
// calls Barclay House, a visitor sees the pin on one block and the label on
// another, and one of them is wrong. That is how GOSH's Queen Square buildings
// were found: four of them had been drawn on the wrong side of Powis Place.
//
// This module is the comparison, kept free of the network so it can be tested
// against fixtures: names are matched, distances measured to the building's
// outline rather than its middle (a pin anywhere inside the right building is
// right), and, where several places match, a similarity fit says whether the
// whole plan is off (a placement fault: every pin out by the same shift and
// turn) or a few pins are (a data fault, as at GOSH). scripts/maps/osm-check.mjs
// fetches the OpenStreetMap side and writes the report.
//
// OpenStreetMap data is © OpenStreetMap contributors, ODbL 1.0.
import { fitSimilarity, applyTransform } from "../../signals/lib/registration.mjs"

const M_PER_LAT = 111320

// Words that say nothing about WHICH place is meant. A name made only of these
// ("Main Entrance", "Pharmacy", "Lifts") is not matched at all: every hospital
// has one, and OpenStreetMap's nearest is as likely to be the shop across the
// road as the hospital's own.
export const GENERIC = new Set([
  "the", "of", "and", "for", "at", "in", "on", "a", "an", "to", "by", "with",
  "hospital", "hospitals", "nhs", "trust", "foundation", "site",
  "centre", "center", "building", "buildings", "block", "wing", "house", "unit", "units", "annexe", "annex", "pavilion", "tower",
  "department", "dept", "ward", "wards", "clinic", "clinics", "outpatient", "outpatients", "inpatient", "inpatients", "suite", "area", "zone",
  "entrance", "entrances", "exit", "main", "north", "south", "east", "west", "rear", "front", "side",
  "level", "floor", "ground", "lower", "upper", "first", "second", "third", "basement",
  "lift", "lifts", "stair", "stairs", "toilet", "toilets", "wc", "wcs", "accessible", "baby", "change",
  "reception", "car", "park", "parking", "drop", "off", "cafe", "café", "restaurant", "shop", "pharmacy", "chapel", "multi", "faith",
  "room", "rooms", "office", "offices", "services", "service", "health", "care", "medical", "general", "public", "patient", "patients",
  "visitor", "visitors", "staff", "only", "new", "old",
])

// "Paul O'Gorman", "St Peter's" and "A&E" come out as words a comparison can use.
export function normaliseName(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^the /, "")
    .trim()
}

export const wordsOf = (value) => normaliseName(value).split(" ").filter(Boolean)
export const distinctiveWords = (value) => wordsOf(value).filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w))

// Every name a feature answers to. Mappers keep a building's former name in
// old_name and a shortened one in short_name, and a pin can be named either.
const NAME_TAGS = ["name", "official_name", "alt_name", "old_name", "short_name", "loc_name"]
export function namesOf(tags = {}) {
  const out = []
  for (const key of NAME_TAGS) {
    for (const part of String(tags[key] ?? "").split(";")) {
      const name = part.trim()
      if (name && !out.includes(name)) out.push(name)
    }
  }
  return out
}

// How well a pin's name matches a feature's: 3 identical, 2 every distinctive
// word of the pin is in the feature's name ("The Zayed Centre for Research"
// against "Zayed Centre for Research into Rare Disease in Children"), 1 the
// other way round, 0 not at all. A name with no distinctive word never matches.
export function nameScore(pinName, osmName) {
  const a = normaliseName(pinName), b = normaliseName(osmName)
  const da = distinctiveWords(pinName), db = distinctiveWords(osmName)
  if (!a || !b || !da.length || !db.length) return 0
  if (a === b) return 3
  const wa = new Set(wordsOf(pinName)), wb = new Set(wordsOf(osmName))
  if (da.every((w) => wb.has(w))) return 2
  if (db.every((w) => wa.has(w))) return 1
  return 0
}

// Metres on a plane about a reference point: fine over a hospital site.
export function planeAbout(ref) {
  const mPerLng = M_PER_LAT * Math.cos((ref.lat * Math.PI) / 180)
  return {
    toXY: (lat, lng) => ({ x: (lng - ref.lng) * mPerLng, y: (lat - ref.lat) * M_PER_LAT }),
    toLL: (p) => ({ lat: ref.lat + p.y / M_PER_LAT, lng: ref.lng + p.x / mPerLng }),
  }
}

// An Overpass element (`out tags geom`) as something to measure against:
// a point, or segments with whether they enclose an area.
//
// A relation's outer ways are kept as loose segments. Ray casting over every
// segment of a set of closed rings gives the right answer whether or not the
// ways have been joined end to end first, which saves joining them.
export function geometryOf(el) {
  // Always rings of [lat, lng]: a point is one ring holding one position.
  if (el.type === "node") return Number.isFinite(el.lat) ? { kind: "point", points: [[[el.lat, el.lon]]] } : null
  const lines = []
  if (el.type === "way" && Array.isArray(el.geometry)) lines.push(el.geometry)
  if (el.type === "relation" && Array.isArray(el.members)) {
    for (const m of el.members) if (m.type === "way" && Array.isArray(m.geometry) && m.role !== "inner") lines.push(m.geometry)
  }
  const rings = lines.map((g) => g.filter((p) => p && Number.isFinite(p.lat)).map((p) => [p.lat, p.lon])).filter((r) => r.length >= 2)
  if (!rings.length) return null
  const closed = el.type === "relation" || rings.every((r) => r.length >= 4 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1])
  return { kind: closed ? "area" : "line", points: rings }
}

function nearestOnSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
  return { x: a.x + t * dx, y: a.y + t * dy }
}

// Distance from a point to a feature, in metres, and the nearest point of it.
// Zero inside an area: a pin anywhere in the right building is in the right place.
export function measure(geom, lat, lng) {
  const plane = planeAbout({ lat, lng })
  const p = { x: 0, y: 0 }
  if (geom.kind === "point") {
    const [la, ln] = geom.points[0][0]
    const q = plane.toXY(la, ln)
    return { metres: Math.hypot(q.x, q.y), inside: false, nearest: { lat: la, lng: ln } }
  }
  let best = Infinity, bestPt = null, crossings = 0
  for (const ring of geom.points) {
    const pts = ring.map(([a, b]) => plane.toXY(a, b))
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1]
      const q = nearestOnSegment(p, a, b)
      const d = Math.hypot(q.x, q.y)
      if (d < best) { best = d; bestPt = q }
      if ((a.y > 0) !== (b.y > 0) && 0 < ((b.x - a.x) * (0 - a.y)) / (b.y - a.y) + a.x) crossings++
    }
  }
  const inside = geom.kind === "area" && crossings % 2 === 1
  if (inside) return { metres: 0, inside: true, nearest: { lat, lng } }
  return { metres: best, inside: false, nearest: plane.toLL(bestPt) }
}

// Where a pin on this feature should be, for the placement fit. The middle of a
// building-sized outline, so a whole-plan shift is measured in full; the
// nearest point of anything bigger (a whole campus mapped as one area), where
// the middle says nothing about where one pin belongs.
const BUILDING_SIZED_M = 80
export function targetOf(geom, m) {
  if (geom.kind === "point") return m.nearest
  if (geom.kind !== "area") return m.nearest
  const pts = geom.points.flat()
  const plane = planeAbout({ lat: pts[0][0], lng: pts[0][1] })
  const xy = pts.map(([a, b]) => plane.toXY(a, b))
  const w = Math.max(...xy.map((p) => p.x)) - Math.min(...xy.map((p) => p.x))
  const h = Math.max(...xy.map((p) => p.y)) - Math.min(...xy.map((p) => p.y))
  if (Math.max(w, h) > BUILDING_SIZED_M) return m.nearest
  // Vertex mean, closing duplicates dropped: near enough the middle of a building.
  const open = geom.points.flatMap((r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r))
  return { lat: open.reduce((t, p) => t + p[0], 0) / open.length, lng: open.reduce((t, p) => t + p[1], 0) / open.length }
}

const bearingOf = (from, to) => {
  const plane = planeAbout(from)
  const q = plane.toXY(to.lat, to.lng)
  return Math.round(((Math.atan2(q.x, q.y) * 180) / Math.PI + 360) % 360)
}

// Pins worth comparing: named places a street map would label. Lifts, stairs
// and toilets are inside buildings by nature and are never named on it.
const SKIP_TYPES = new Set(["lift", "stairs", "toilet"])

export function candidatePins(venue) {
  const byName = new Map()
  for (const w of venue.waypoints ?? []) {
    if (SKIP_TYPES.has(w.type) || !w.coordinates) continue
    if (!distinctiveWords(w.name).length) continue
    const key = normaliseName(w.name)
    const prev = byName.get(key)
    // One pin per name: the ground floor's, where a building's name repeats per level.
    if (!prev || Math.abs(w.floor ?? 0) < Math.abs(prev.floor ?? 0)) byName.set(key, w)
  }
  return [...byName.values()]
}

// Match a venue's pins against the OpenStreetMap features around it.
//
// `maxM` keeps a same-named building across town from counting; `flagM` is how
// far from its feature a pin may be before it is reported. 25 m is a building's
// width: a pin that far outside the outline of its namesake is on the wrong
// block, not in the wrong corner.
export function matchVenue(venue, elements, { maxM = 600, flagM = 25 } = {}) {
  const features = []
  for (const el of elements ?? []) {
    const names = namesOf(el.tags)
    if (!names.length) continue
    const geom = geometryOf(el)
    if (geom) features.push({ el, names, geom })
  }
  const matches = []
  let considered = 0
  for (const w of candidatePins(venue)) {
    considered++
    let best = null
    for (const f of features) {
      const score = Math.max(...f.names.map((n) => nameScore(w.name, n)))
      if (!score) continue
      const m = measure(f.geom, w.coordinates.lat, w.coordinates.lng)
      if (m.metres > maxM) continue
      if (!best || score > best.score || (score === best.score && m.metres < best.m.metres)) best = { f, score, m }
    }
    if (!best) continue
    const { f, m } = best
    matches.push({
      waypoint: w.id,
      name: w.name,
      type: w.type,
      floor: w.floor ?? 0,
      at: [round6(w.coordinates.lat), round6(w.coordinates.lng)],
      osm: { id: `${f.el.type[0]}${f.el.id}`, name: f.names[0], kind: f.geom.kind, exact: best.score === 3 },
      distanceM: Math.round(m.metres * 10) / 10,
      bearing: m.inside ? null : bearingOf(w.coordinates, m.nearest),
      nearest: [round6(m.nearest.lat), round6(m.nearest.lng)],
      target: (({ lat, lng }) => [round6(lat), round6(lng)])(targetOf(f.geom, m)),
      flagged: m.metres > flagM,
      geometry: f.geom.points.map((ring) => ring.map(([a, b]) => [round6(a), round6(b)])),
    })
  }
  return { considered, features: features.length, matches, fit: placementFit(matches), verdict: verdictFor(matches, placementFit(matches), flagM) }
}

const round6 = (n) => Math.round(n * 1e6) / 1e6

// Is the whole plan off, or a few pins? A similarity fit (shift, turn, uniform
// scale) taking each matched pin to where it belongs on its feature (targetOf)
// answers it. If the fit removes most of the error, every pin was off the same way and
// the plan's placement is what needs correcting — and the fit is the
// correction. If large errors survive the fit, those pins are individually
// wrong. Three matches are the least that leave anything to judge a fit by.
export function placementFit(matches) {
  if (matches.length < 3) return null
  const ref = { lat: matches[0].at[0], lng: matches[0].at[1] }
  const plane = planeAbout(ref)
  const from = matches.map((m) => plane.toXY(m.at[0], m.at[1]))
  const to = matches.map((m) => plane.toXY((m.target ?? m.nearest)[0], (m.target ?? m.nearest)[1]))
  const t = fitSimilarity(from, to)
  if (!t) return null
  const rms = (pairs) => Math.sqrt(pairs.reduce((s, [a, b]) => s + (a.x - b.x) ** 2 + (a.y - b.y) ** 2, 0) / pairs.length)
  const moved = from.map((p) => applyTransform(t, p))
  // Where the fit moves the middle of the pins: the shift a visitor would see.
  const cx = from.reduce((s, p) => s + p.x, 0) / from.length, cy = from.reduce((s, p) => s + p.y, 0) / from.length
  const c2 = applyTransform(t, { x: cx, y: cy })
  const residuals = moved.map((p, i) => Math.hypot(p.x - to[i].x, p.y - to[i].y))
  return {
    n: matches.length,
    shiftM: Math.round(Math.hypot(c2.x - cx, c2.y - cy) * 10) / 10,
    shiftBearing: Math.round(((Math.atan2(c2.x - cx, c2.y - cy) * 180) / Math.PI + 360) % 360),
    // Clockwise, the convention FloorPlan.rotation uses.
    turnDeg: Math.round(((-t.rotation * 180) / Math.PI) * 10) / 10,
    scale: Math.round(t.scale * 1000) / 1000,
    rmsBeforeM: Math.round(rms(from.map((p, i) => [p, to[i]])) * 10) / 10,
    rmsAfterM: Math.round(rms(moved.map((p, i) => [p, to[i]])) * 10) / 10,
    worstAfterM: Math.round(Math.max(...residuals) * 10) / 10,
  }
}

// One word per venue for the summary table.
//   ok          every matched pin is on or beside its feature
//   plan-off    the pins are off together: the placement needs the fitted shift/turn
//   pins-off    the placement is fine and some pins are on the wrong block
//   unchecked   nothing on the map could be matched by name
export function verdictFor(matches, fit, flagM = 25) {
  if (!matches.length) return "unchecked"
  const flagged = matches.filter((m) => m.flagged).length
  if (!flagged) return "ok"
  if (fit && fit.rmsBeforeM > flagM && fit.rmsAfterM < fit.rmsBeforeM / 2 && fit.worstAfterM <= flagM) return "plan-off"
  return "pins-off"
}

// Rebuild Overpass-shaped elements from a report's stored geometry, so a venue
// can be re-checked after an edit on a machine that cannot reach Overpass.
export function elementsFromReport(entry) {
  const out = []
  for (const m of entry?.matches ?? []) {
    const type = { n: "node", w: "way", r: "relation" }[m.osm.id[0]]
    const id = Number(m.osm.id.slice(1))
    const tags = { name: m.osm.name }
    if (type === "node") out.push({ type, id, lat: m.geometry[0][0][0], lon: m.geometry[0][0][1], tags })
    else if (type === "way") out.push({ type, id, tags, geometry: m.geometry[0].map(([lat, lon]) => ({ lat, lon })) })
    else out.push({ type, id, tags, members: m.geometry.map((ring) => ({ type: "way", role: "outer", geometry: ring.map(([lat, lon]) => ({ lat, lon })) })) })
  }
  return out
}
