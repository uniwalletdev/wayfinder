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
// A word that names a kind of place, or says nothing: generic, a number, or one
// or two letters ("A&E" comes out as "a and e", a block letter as "b").
export const isGenericWord = (w) => GENERIC.has(w) || w.length <= 2 || /^\d+$/.test(w)
export const distinctiveWords = (value) => wordsOf(value).filter((w) => !isGenericWord(w))
// Words that only join a name together.
const JOINING = new Set(["the", "of", "and", "for", "at", "in", "on", "a", "an", "to", "by", "with"])
const meaningfulWords = (value) => wordsOf(value).filter((w) => !JOINING.has(w))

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

// How well a pin's name matches a feature's:
//   3  identical
//   2  every word of the pin's name is in the feature's, which just says more
//      ("The Zayed Centre for Research" against "Zayed Centre for Research into
//      Rare Disease in Children")
//   1  the feature's whole name is in the pin's, and what the pin adds only
//      says what kind of place it is ("Barclay House Reception")
//   0  not a match
// Whole names, not only their distinctive words. Matching on distinctive words
// alone paired "Women's Patient Car Park" with Birmingham Women's Hospital and
// "Lullaby Factory Cycle Parking" with the sculpture it stands beside. A name
// with no distinctive word never matches.
export function nameScore(pinName, osmName) {
  const a = normaliseName(pinName), b = normaliseName(osmName)
  if (!a || !b || !distinctiveWords(pinName).length || !distinctiveWords(osmName).length) return 0
  if (a === b) return 3
  const pa = meaningfulWords(pinName), pb = meaningfulWords(osmName)
  const sa = new Set(pa), sb = new Set(pb)
  if (pa.every((w) => sb.has(w))) return 2
  if (pb.every((w) => sa.has(w)) && pa.filter((w) => !sb.has(w)).every(isGenericWord)) return 1
  return 0
}

// The names worth asking OpenStreetMap about: a case-insensitive regular
// expression matching any feature name that shares a distinctive word with one
// of the venue's pins, or null when no pin has one. Asking for every named
// building, shop and office round a central-London hospital, with outlines,
// is what Overpass kept refusing (502, 504, timeouts) for GOSH and its
// neighbours; asking only for names that could match is a fraction of that.
//
// The words come out of normaliseName, which drops apostrophes, so they are
// put back as optional where names carry them: before a final s ("Women's")
// and after a first letter ("O'Gorman"). A name that still slips through is
// one pin left unmatched, never a wrong match: nameScore decides the matches.
export function nameFilterFor(venue) {
  const words = [...new Set(candidatePins(venue).flatMap((w) => distinctiveWords(w.name)))].sort()
  if (!words.length) return null
  const term = (w) => w.replace(/^([a-z])(?=[a-z]{3})/, "$1['’]?").replace(/(?<=[a-z]{3})s$/, "['’]?s")
  return words.map(term).join("|")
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
//
// `maxM` is 300 m. A pin further than that from its namesake is more often
// matched to the wrong one — another hospital's "Emergency Department" in a
// city — than misplaced by that much. The exception is an identical name of two
// words or more ("Chelsea Wing", "CW Medicines"), which may be as far off as the
// plan itself reaches: a plan drawn at three times the ground's size puts such
// a building's pin 400 m from it, and Chelsea and Westminster's did.
export function planReachM(venue) {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity
  const add = (lat, lng) => { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lng); e = Math.max(e, lng) }
  for (const p of venue.floorPlans ?? []) { add(p.bounds[0][0], p.bounds[0][1]); add(p.bounds[1][0], p.bounds[1][1]) }
  for (const wp of venue.waypoints ?? []) if (wp.coordinates) add(wp.coordinates.lat, wp.coordinates.lng)
  if (!Number.isFinite(s)) return 0
  const plane = planeAbout({ lat: s, lng: w })
  const q = plane.toXY(n, e)
  return Math.hypot(q.x, q.y)
}

export function matchVenue(venue, elements, { maxM = 300, flagM = 25 } = {}) {
  const wideM = Math.min(1500, Math.max(maxM, planReachM(venue)))
  const features = []
  for (const el of elements ?? []) {
    const names = namesOf(el.tags)
    if (!names.length) continue
    const geom = geometryOf(el)
    if (geom) features.push({ el, names, geom })
  }
  const matches = []
  // Every feature any pin could have matched, outline included, so the report
  // can be re-matched offline after the venue or these rules change.
  const candidates = new Map()
  let considered = 0
  for (const w of candidatePins(venue)) {
    considered++
    let best = null
    for (const f of features) {
      const score = Math.max(...f.names.map((n) => nameScore(w.name, n)))
      if (!score) continue
      const m = measure(f.geom, w.coordinates.lat, w.coordinates.lng)
      const exactLongName = score === 3 && meaningfulWords(w.name).length >= 2
      if (m.metres > (exactLongName ? wideM : maxM)) continue
      candidates.set(`${f.el.type[0]}${f.el.id}`, f)
      // The nearest strong match (identical, or the pin's whole name inside the
      // feature's), and a weak one only when there is no strong one. An exact
      // "School" 99 m away must not beat the hospital school the pin is on.
      const tier = score >= 2 ? 0 : 1
      if (!best || tier < best.tier || (tier === best.tier && m.metres < best.m.metres)) best = { f, score, tier, m }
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
    })
  }
  const fit = placementFit(matches, { flagM })
  return {
    considered,
    features: features.length,
    matches,
    fit,
    verdict: verdictFor(matches, fit),
    candidates: [...candidates.entries()].map(([id, f]) => ({
      id,
      tags: Object.fromEntries(Object.entries(f.el.tags ?? {}).filter(([k]) => k === "name" || k.endsWith("_name"))),
      kind: f.geom.kind,
      geometry: f.geom.points.map((ring) => ring.map(([a, b]) => [round6(a), round6(b)])),
    })),
  }
}

const round6 = (n) => Math.round(n * 1e6) / 1e6

// Is the whole plan off, or a few pins?
//
// Compare two answers to "how many pins are on their feature": the placement
// as it is, and the best shift, turn and scale. If some transform puts clearly
// more pins on their features than the current placement does, the plan is
// misplaced and that transform is the correction. If the current placement
// already does as well, it is right and the pins that are out are wrong one by
// one, as GOSH's Queen Square buildings were.
//
// The best transform is found the way a robust fit is: every pair of matches
// proposes the one transform that carries those two pins exactly onto their
// features, the proposal that agrees with the most other matches wins, and it
// is refined by least squares over the matches that agree with it. A plain
// least-squares fit over everything let one wrong match (a pin named after a
// station half a kilometre off, which some site maps label) drag the answer.
export function placementFit(matches, { flagM = 25 } = {}) {
  if (matches.length < 3) return null
  const ref = { lat: matches[0].at[0], lng: matches[0].at[1] }
  const plane = planeAbout(ref)
  const from = matches.map((m) => plane.toXY(m.at[0], m.at[1]))
  const to = matches.map((m) => plane.toXY((m.target ?? m.nearest)[0], (m.target ?? m.nearest)[1]))
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const agreeing = (t) => from.map((p, i) => i).filter((i) => dist(applyTransform(t, from[i]), to[i]) <= flagM)
  const asIs = matches.map((m, i) => i).filter((i) => !matches[i].flagged)

  let best = null
  for (let i = 0; i < from.length; i++) {
    for (let j = i + 1; j < from.length; j++) {
      if (dist(to[i], to[j]) < 10) continue
      const t = fitSimilarity([from[i], from[j]], [to[i], to[j]])
      // Sheets are drawn at the wrong size, sometimes badly (Chelsea and
      // Westminster's covers about three times the ground), but not by more
      // than four times either way; a pair that says so is a wrong match.
      if (!t || t.scale < 0.25 || t.scale > 4) continue
      const inliers = agreeing(t)
      if (!best || inliers.length > best.inliers.length) best = { t, inliers }
    }
  }
  if (!best || best.inliers.length < 3) return null
  // Refine over the agreeing matches, once more in case that changes who agrees.
  let t = fitSimilarity(best.inliers.map((i) => from[i]), best.inliers.map((i) => to[i])) ?? best.t
  let inliers = agreeing(t)
  if (inliers.length >= 3) t = fitSimilarity(inliers.map((i) => from[i]), inliers.map((i) => to[i])) ?? t
  inliers = agreeing(t)
  if (inliers.length < 3) return null

  const rms = (idx, f) => Math.sqrt(idx.reduce((sum, i) => sum + dist(f(from[i]), to[i]) ** 2, 0) / idx.length)
  const cx = inliers.reduce((sum, i) => sum + from[i].x, 0) / inliers.length
  const cy = inliers.reduce((sum, i) => sum + from[i].y, 0) / inliers.length
  const c2 = applyTransform(t, { x: cx, y: cy })
  return {
    n: matches.length,
    // How many pins are on their feature as placed, and after the fit.
    onAsPlaced: asIs.length,
    onAfterFit: inliers.length,
    shiftM: Math.round(Math.hypot(c2.x - cx, c2.y - cy) * 10) / 10,
    shiftBearing: Math.round(((Math.atan2(c2.x - cx, c2.y - cy) * 180) / Math.PI + 360) % 360),
    // Clockwise, the convention FloorPlan.rotation uses.
    turnDeg: Math.round(((-t.rotation * 180) / Math.PI) * 10) / 10,
    scale: Math.round(t.scale * 1000) / 1000,
    // Over the matches the fit agrees with: how far out they are now, and after.
    rmsBeforeM: Math.round(rms(inliers, (p) => p) * 10) / 10,
    rmsAfterM: Math.round(rms(inliers, (p) => applyTransform(t, p)) * 10) / 10,
    agreeing: inliers.map((i) => matches[i].waypoint),
  }
}

// One word per venue for the summary table.
//   ok          every matched pin is on or beside its feature
//   plan-off    a shift and turn puts clearly more pins on their features than
//               the current placement: the plan needs that correction
//   pins-off    the placement is as good as any; some pins are on the wrong block
//   unchecked   nothing on the map could be matched by name
export function verdictFor(matches, fit) {
  if (!matches.length) return "unchecked"
  if (!matches.some((m) => m.flagged)) return "ok"
  if (fit && fit.onAfterFit >= 3 && fit.onAfterFit >= fit.onAsPlaced + 2 && fit.onAfterFit >= fit.n / 2) return "plan-off"
  return "pins-off"
}

// Rebuild Overpass-shaped elements from a report's stored outlines, so a venue
// can be re-checked after an edit on a machine that cannot reach Overpass.
export function elementsFromReport(entry) {
  // Reports from before candidates were kept stored each match's outline instead.
  const stored = entry?.candidates ?? (entry?.matches ?? []).filter((m) => m.geometry).map((m) => ({ id: m.osm.id, tags: { name: m.osm.name }, geometry: m.geometry }))
  const out = []
  for (const c of stored) {
    const type = { n: "node", w: "way", r: "relation" }[c.id[0]]
    const id = Number(c.id.slice(1))
    const tags = c.tags ?? {}
    const geometry = c.geometry
    if (type === "node") out.push({ type, id, lat: geometry[0][0][0], lon: geometry[0][0][1], tags })
    else if (type === "way") out.push({ type, id, tags, geometry: geometry[0].map(([lat, lon]) => ({ lat, lon })) })
    else out.push({ type, id, tags, members: geometry.map((ring) => ({ type: "way", role: "outer", geometry: ring.map(([lat, lon]) => ({ lat, lon })) })) })
  }
  return out
}
