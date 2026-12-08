// Lines up a visitor's photo of a hospital's wall map with the hospital's map,
// so what the photo shows can be added for everyone (Map photos in the back
// office; src/lib/photo-maps.ts).
//
// A photo has no position of its own: the phone sends it as it is. But most
// photos come from hospitals Findway has already mapped in part, and a wall map
// names places that are already on that map: a ward, the main entrance, a
// building. Those shared names are the anchors. Each pair of them gives a fit
// of the photo onto the ground (shift, turn, scale: the same solver the app and
// the build pipeline use, src/lib/plan-georeference.ts), and the fit that most
// anchors agree with wins. It is only trusted when at least three agree, two of
// them by a name only one place has: two points always fit exactly, so only a
// third can say the photo was read and matched right. Everything else the
// photo names is then placed by that fit.
//
// It does not just pile places on. For the ground the photo covers it asks
// which map is better: the photo, when it names more there than the map has
// (a newer or more detailed map), or the map. Then, name by name:
//   - not on the map: added;
//   - on the map where the photo has it: left alone;
//   - on the map somewhere else: moved to where the photo has it, when the
//     photo is the better map; otherwise kept, and listed as differing;
//   - a new name on the very spot of a map place of the same kind, which the
//     photo does not name: that place renamed, when the photo is better.
// Only a place as the shipped map has it is ever moved or renamed: one a
// hospital has edited itself (Official edits) is the hospital's word.
//
// Pure, so scripts/lib-test/photo-placement.test.mjs can check it.

import type { Coordinates, WaypointType } from "./types"
import { solvePlanPlacement, placedPlanPoint, projectPlanPoint, defaultPlanCorners, type PlanCorners, type PlanPlacement } from "./plan-georeference"

const M_PER_LAT = 111320

// What the reader found on the photo: positions normalised to the image.
export interface ReadLabel {
  name: string
  type: WaypointType
  x: number
  y: number
}

// A place already on the hospital's map.
export interface KnownPlace {
  id: string
  name: string
  type: WaypointType
  coordinates: Coordinates
  floor: number
  description?: string | null
  // As the shipped map has it, unchanged by the hospital: a photo may update it.
  editable: boolean
}

export interface NewPlace {
  name: string
  type: WaypointType
  coordinates: Coordinates
  floor: number
  description: string | null
}

// A place on the map the photo would move or rename. `before` is the place as
// the shipped map has it, which the change is made against (and undone to).
export interface PlaceUpdate {
  placeId: string
  name: string
  change: { name?: string; coordinates?: Coordinates }
  movedM: number | null
  before: NewPlace
}

export interface PhotoPlacement {
  placed: boolean
  // Why not, in a line for the reviewer.
  reason: string | null
  // Places on the map the photo was lined up by, and how far the fit puts each
  // from where the map has it.
  anchors: { name: string; offM: number }[]
  // Names the photo shares with the map, lined up or not.
  shared: number
  places: NewPlace[]
  // Moves and renames of places on the map, for when the photo is the better
  // map (photoBetter, or the reviewer says so).
  updates: PlaceUpdate[]
  // Names on the map the photo puts somewhere else, kept as the map has them.
  differs: { name: string; offM: number }[]
  photoBetter: boolean
  // Why, in a line for the reviewer.
  verdict: string | null
  // What the photo names that was not placed.
  unplaced: string[]
  // The floor the anchors are on: where the new places go.
  floor: number | null
  // How wide the photo is on the ground, in metres.
  spanM: number | null
}

// Words that say nothing about WHICH place is meant (scripts/maps/lib/osm-match.mjs
// keeps the same idea for OpenStreetMap). A name made only of these
// ("Main Entrance", "Lifts") is an anchor only where one place has it.
const GENERIC = new Set([
  "the", "of", "and", "for", "at", "in", "on", "a", "an", "to", "by", "with",
  "hospital", "nhs", "site", "centre", "center", "building", "block", "wing", "house", "unit", "annexe", "annex",
  "department", "dept", "ward", "wards", "clinic", "clinics", "outpatient", "outpatients", "suite", "area", "zone",
  "entrance", "exit", "main", "north", "south", "east", "west", "rear", "front", "side",
  "level", "floor", "ground", "lower", "upper", "basement",
  "lift", "lifts", "stair", "stairs", "staircase", "toilet", "toilets", "wc", "accessible", "baby", "change",
  "reception", "car", "park", "parking", "cafe", "restaurant", "shop", "pharmacy", "chapel",
  "room", "office", "services", "service", "you", "are", "here",
])

export function normaliseName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^the /, "")
    .trim()
}

const wordsOf = (value: string) => normaliseName(value).split(" ").filter(Boolean)
const distinctiveWords = (value: string) => wordsOf(value).filter((w) => !GENERIC.has(w) && w.length > 2 && !/^\d+$/.test(w))

function metresBetween(a: Coordinates, b: Coordinates): number {
  const mPerLng = M_PER_LAT * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)
  return Math.hypot((a.lat - b.lat) * M_PER_LAT, (a.lng - b.lng) * mPerLng)
}

// Lifts and stairs run through every floor, so they say little about which one
// a wall map shows.
const VERTICAL = new Set<WaypointType>(["lift", "stairs"])

interface Anchor {
  label: ReadLabel
  known: KnownPlace
  distinctive: boolean
}

const MIN_AGREE = 3
const MIN_SPAN_M = 15
const MAX_SPAN_M = 5000
// The photo's places must land near the hospital.
const MAX_FROM_CENTRE_M = 3000

export function placePhotoLabels(
  labels: ReadLabel[],
  known: KnownPlace[],
  aspectRatio: number,
  centre: Coordinates
): PhotoPlacement {
  const none = (reason: string, shared = 0): PhotoPlacement => ({
    placed: false,
    reason,
    anchors: [],
    shared,
    places: [],
    updates: [],
    differs: [],
    photoBetter: false,
    verdict: null,
    unplaced: labels.filter((l) => !knownKeys.has(normaliseName(l.name))).map((l) => l.name),
    floor: null,
    spanM: null,
  })
  const knownByKey = new Map<string, KnownPlace[]>()
  for (const k of known) {
    const key = normaliseName(k.name)
    if (key) knownByKey.set(key, [...(knownByKey.get(key) ?? []), k])
  }
  const knownKeys = new Set(knownByKey.keys())
  if (!labels.length) return none("Nothing could be read on the photo.")
  if (!known.length) return none("This hospital has no places on its map yet to line the photo up with.")
  if (!(aspectRatio > 0)) return none("The photo's size could not be read.")

  const labelsByKey = new Map<string, ReadLabel[]>()
  for (const l of labels) {
    const key = normaliseName(l.name)
    if (key) labelsByKey.set(key, [...(labelsByKey.get(key) ?? []), l])
  }

  // A name is an anchor where exactly one place on each side has it.
  const anchors: Anchor[] = []
  let shared = 0
  for (const [key, ls] of labelsByKey) {
    const ks = knownByKey.get(key)
    if (!ks) continue
    shared++
    if (ls.length === 1 && ks.length === 1) anchors.push({ label: ls[0], known: ks[0], distinctive: distinctiveWords(ls[0].name).length > 0 })
  }
  if (anchors.filter((a) => a.distinctive).length < 2 || anchors.length < MIN_AGREE) {
    return none(
      shared
        ? `Only ${shared} name${shared === 1 ? "" : "s"} on the photo ${shared === 1 ? "is" : "are"} also on this hospital's map; at least ${MIN_AGREE} are needed to line it up.`
        : "None of the names on the photo are on this hospital's map yet, so it cannot be lined up.",
      shared
    )
  }

  const control = (a: Anchor) => ({ plan: { x: a.label.x, y: a.label.y }, world: a.known.coordinates })
  const errorOf = (p: PlanPlacement, a: Anchor) => metresBetween(placedPlanPoint(p, aspectRatio, a.label.x, a.label.y), a.known.coordinates)
  const tolerance = (p: PlanPlacement) => Math.max(20, 0.08 * p.spanM)

  // Every pair proposes a fit; keep the one the most anchors agree with.
  let best: { inliers: Anchor[]; error: number } | null = null
  for (let i = 0; i < anchors.length; i++) {
    for (let j = i + 1; j < anchors.length; j++) {
      const a = anchors[i]
      const b = anchors[j]
      if (metresBetween(a.known.coordinates, b.known.coordinates) < 8) continue
      if (Math.hypot(a.label.x - b.label.x, a.label.y - b.label.y) < 0.03) continue
      const p = solvePlanPlacement([control(a), control(b)], aspectRatio)
      if (!p || p.spanM < MIN_SPAN_M || p.spanM > MAX_SPAN_M) continue
      const tol = tolerance(p)
      const inliers = anchors.filter((x) => errorOf(p, x) <= tol)
      const error = inliers.reduce((s, x) => s + errorOf(p, x), 0)
      if (!best || inliers.length > best.inliers.length || (inliers.length === best.inliers.length && error < best.error)) best = { inliers, error }
    }
  }
  if (!best || best.inliers.length < MIN_AGREE || best.inliers.filter((a) => a.distinctive).length < 2) {
    return none(
      `${anchors.length} names on the photo are on this hospital's map, but they do not agree on where the photo goes (fewer than ${MIN_AGREE} line up). The photo may show another building, or be read wrongly.`,
      shared
    )
  }

  const fit = solvePlanPlacement(best.inliers.map(control), aspectRatio)
  if (!fit || fit.spanM < MIN_SPAN_M || fit.spanM > MAX_SPAN_M) return none("The places on the photo could not be lined up at a sensible size.", shared)
  const inliers = best.inliers.filter((a) => errorOf(fit, a) <= tolerance(fit))
  if (inliers.length < MIN_AGREE) return none("The places on the photo could not be lined up closely enough.", shared)

  // The floor most anchors are on, lifts and stairs aside where others agree.
  const floorVotes = new Map<number, number>()
  const voters = inliers.some((a) => !VERTICAL.has(a.known.type)) ? inliers.filter((a) => !VERTICAL.has(a.known.type)) : inliers
  for (const a of voters) floorVotes.set(a.known.floor, (floorVotes.get(a.known.floor) ?? 0) + 1)
  const floor = [...floorVotes.entries()].sort((x, y) => y[1] - x[1] || Math.abs(x[0]) - Math.abs(y[0]))[0][0]

  // The ground the photo covers, and which map is better there: the photo
  // when it names more than the map has there.
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([x, y]) => toLocalMetres(centre, placedPlanPoint(fit, aspectRatio, x, y)))
  const covers = (c: Coordinates) => insidePolygon(toLocalMetres(centre, c), corners)
  const mapHere = known.filter((k) => k.floor === floor && covers(k.coordinates)).length
  const photoBetter = labels.length > mapHere
  const verdict = photoBetter
    ? `The photo shows more here than the map has (${labels.length} names on the photo, ${mapHere} place${mapHere === 1 ? "" : "s"} on the map there): it is used as the better map.`
    : `The map already has as much here as the photo shows (${mapHere} places on the map there, ${labels.length} names on the photo): the map is kept, and only what it is missing is added.`

  const at = (l: ReadLabel) => placedPlanPoint(fit, aspectRatio, l.x, l.y)
  const moveMin = Math.max(8, 0.03 * fit.spanM)
  const inlierNames = new Set(inliers.map((a) => normaliseName(a.known.name)))
  const updates: PlaceUpdate[] = []
  const differs: { name: string; offM: number }[] = []
  const updated = new Set<string>()
  const before = (k: KnownPlace): NewPlace => ({ name: k.name, type: k.type, coordinates: k.coordinates, floor: k.floor, description: k.description ?? null })

  // Names on both: left alone where they agree; otherwise moved or kept.
  for (const [key, ls] of labelsByKey) {
    const ks = knownByKey.get(key)
    if (!ks || ls.length !== 1 || ks.length !== 1) continue
    const k = ks[0]
    const to = at(ls[0])
    const off = metresBetween(to, k.coordinates)
    if (off <= moveMin) continue
    // An anchor the fit agrees with is the same place, just drawn more
    // exactly; one it does not is a moved department only when the name is
    // its own and it stays on the site.
    const sameSite = inlierNames.has(key) || (distinctiveWords(k.name).length > 0 && off < 300)
    if (k.editable && sameSite) {
      updates.push({ placeId: k.id, name: k.name, change: { coordinates: { lat: round6(to.lat), lng: round6(to.lng) } }, movedM: Math.round(off), before: before(k) })
      updated.add(k.id)
    } else differs.push({ name: k.name, offM: Math.round(off) })
  }

  const places: NewPlace[] = []
  const unplaced: string[] = []
  for (const l of labels) {
    const key = normaliseName(l.name)
    // Already on the map, by this name: dealt with above.
    if (knownKeys.has(key)) continue
    const here = at(l)
    if (metresBetween(here, centre) > MAX_FROM_CENTRE_M) {
      unplaced.push(l.name)
      continue
    }
    // The same place under a longer or shorter name, already on the map close
    // by: the map's name stays.
    const words = distinctiveWords(l.name)
    const twin = known.some((k) => metresBetween(k.coordinates, here) < 25 && (words.length ? distinctiveWords(k.name).some((w) => words.includes(w)) : k.type === l.type && normaliseName(k.name) === key))
    if (twin) continue
    // A new name on the spot of a map place of the same kind the photo does
    // not name: that place, renamed.
    const renamed = known.find(
      (k) => k.editable && !updated.has(k.id) && k.type === l.type && !labelsByKey.has(normaliseName(k.name)) && metresBetween(k.coordinates, here) <= 10
    )
    if (renamed) {
      updates.push({ placeId: renamed.id, name: renamed.name, change: { name: l.name }, movedM: null, before: before(renamed) })
      updated.add(renamed.id)
      continue
    }
    // Read twice on the photo (a legend and the drawing): once is enough.
    if (places.some((p) => normaliseName(p.name) === key && metresBetween(p.coordinates, here) < 15)) continue
    places.push({ name: l.name, type: l.type, coordinates: { lat: round6(here.lat), lng: round6(here.lng) }, floor, description: null })
  }

  return {
    placed: true,
    reason: null,
    anchors: inliers.map((a) => ({ name: a.known.name, offM: Math.round(errorOf(fit, a)) })),
    shared,
    places,
    updates,
    differs,
    photoBetter,
    verdict,
    unplaced,
    floor,
    spanM: Math.round(fit.spanM),
  }
}

// Is a point inside a polygon (both in local metres)? Ray casting.
function insidePolygon(p: [number, number], poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6

// The size of an image from its first bytes: JPEG, PNG or WebP. Null for
// anything else, or a file too broken to say.
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const b = bytes
  const u16 = (i: number) => (b[i] << 8) | b[i + 1]
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32(16), height: u32(20) }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++
        continue
      }
      const marker = b[i + 1]
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2
        continue
      }
      // Start of frame: every SOFn but DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = u16(i + 5)
        const width = u16(i + 7)
        return width && height ? { width, height } : null
      }
      i += 2 + u16(i + 2)
    }
    return null
  }
  if (b.length > 30 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") {
    const chunk = String.fromCharCode(...b.slice(12, 16))
    if (chunk === "VP8X") return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) }
    if (chunk === "VP8 ") return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff }
    if (chunk === "VP8L") {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
      return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }
    }
  }
  return null
}

// Positions in metres east and north of the hospital's centre, for the small
// sketch the reviewer checks the fit on.
export function toLocalMetres(centre: Coordinates, at: Coordinates): [number, number] {
  const mPerLng = M_PER_LAT * Math.cos((centre.lat * Math.PI) / 180)
  return [Math.round((at.lng - centre.lng) * mPerLng), Math.round((at.lat - centre.lat) * M_PER_LAT)]
}

// A photo placed by hand: the reviewer dragged its corners onto the street
// map (for a hospital with no map yet, or too few names shared with it to line
// it up). Every label goes where the photo puts it, except names the map
// already has and ones read twice; a corner box no bigger than a room or
// bigger than a town is a slip of the hand.
export function placeByCorners(
  labels: ReadLabel[],
  known: Pick<KnownPlace, "name">[],
  corners: PlanCorners,
  floor: number
): { places: NewPlace[]; already: string[] } | { error: "too_small" | "too_big" } {
  const { topLeft: tl, bottomRight: br } = corners
  const wideM = metresBetween({ lat: tl.lat, lng: tl.lng }, { lat: tl.lat, lng: br.lng })
  const tallM = metresBetween({ lat: tl.lat, lng: tl.lng }, { lat: br.lat, lng: tl.lng })
  if (Math.max(wideM, tallM) < 10 || tl.lat <= br.lat || tl.lng >= br.lng) return { error: "too_small" }
  if (Math.max(wideM, tallM) > 5000) return { error: "too_big" }
  const onMap = new Set(known.map((k) => normaliseName(k.name)))
  const places: NewPlace[] = []
  const already: string[] = []
  const seen = new Set<string>()
  for (const l of labels) {
    const key = normaliseName(l.name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    if (onMap.has(key)) {
      already.push(l.name)
      continue
    }
    const at = projectPlanPoint(corners, Math.min(1, Math.max(0, l.x)), Math.min(1, Math.max(0, l.y)))
    places.push({ name: l.name, type: l.type, coordinates: { lat: round6(at.lat), lng: round6(at.lng) }, floor, description: null })
  }
  return { places, already }
}

// Where placing a photo by hand starts. The photo was most likely taken
// standing at the wall map, so where it was taken is where the map's "You are
// here" is: the photo starts with that mark (or, without one, its middle) on
// that point. A photo taken far from the hospital (or with no location) starts
// over the hospital instead. Null when neither is known.
export const TAKEN_NEAR_M = 1500

export function handStartCorners(o: {
  centre: Coordinates | null
  aspect: number
  spanM: number
  takenAt?: { lat: number; lng: number; offM: number | null } | null
  youAreHere?: { x: number; y: number } | null
}): PlanCorners | null {
  const aspect = o.aspect > 0 ? o.aspect : 1.4
  const t = o.takenAt
  if (t && (t.offM == null || t.offM <= TAKEN_NEAR_M)) {
    const at = { lat: t.lat, lng: t.lng }
    const c = defaultPlanCorners(at, aspect, o.spanM)
    if (!o.youAreHere) return c
    const mark = projectPlanPoint(c, o.youAreHere.x, o.youAreHere.y)
    const dLat = at.lat - mark.lat
    const dLng = at.lng - mark.lng
    return {
      topLeft: { lat: c.topLeft.lat + dLat, lng: c.topLeft.lng + dLng },
      bottomRight: { lat: c.bottomRight.lat + dLat, lng: c.bottomRight.lng + dLng },
    }
  }
  return o.centre ? defaultPlanCorners(o.centre, aspect, o.spanM) : null
}
