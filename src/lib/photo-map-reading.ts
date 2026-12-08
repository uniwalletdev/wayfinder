// Read and place: the back office's one click on a visitor's photo of a
// hospital's wall map (Map photos). The photo is read with the plan reader
// (src/lib/plan-reader.ts), lined up with the places already on that
// hospital's map (src/lib/photo-placement.ts), and what it adds is kept on the
// submission for the reviewer to check and approve (src/lib/photo-maps.ts).
// Kept apart from photo-maps.ts so the public upload route does not load every
// hospital's map.

import { query } from "./db"
import { VENUE_LOADERS } from "./venues/catalog-data"
import { applyOfficialEdits, PLACE_TYPES, type OfficialEdits, type PlaceInput } from "./official-edits"
import { getEdits } from "./billing/map-edits"
import { readMapPhoto } from "./plan-reader"
import { placePhotoLabels, placeByCorners, imageSize, toLocalMetres, type KnownPlace } from "./photo-placement"
import { cornersToBounds, type PlanCorners } from "./plan-georeference"
import { hospitalLocation } from "./hospital-location"
import { parseWorldId, getVenue as getWorldVenue } from "./world-db"
import { floorLabel } from "./waypoint-meta"
import { canLineUpAgain, type PhotoReading, type PhotoTakenAt } from "./photo-map-input"
import type { Coordinates, Venue, WaypointType } from "./types"

const SKETCH_MAX = 600

// What a photo is lined up with: the hospital's places and floor pictures.
type MapNow = Pick<Venue, "waypoints" | "floorPlans" | "center" | "floorNaming">

// The hospital's map as everyone sees it: Findway's own map (or one built from
// OpenStreetMap) with its Official and approved photo edits, and which of its
// places a photo may move or rename: those the built map has that nobody has
// changed since. A place the hospital added or changed itself, or one an
// earlier photo added, stays as it is. A hospital with no map of its own (a
// directory pin) has only what earlier photos added, if any. Null when there
// is nothing at all.
async function mappedVenue(id: string): Promise<{ venue: MapNow; editable: Set<string> } | null> {
  let shipped: Venue | null = null
  if (Object.prototype.hasOwnProperty.call(VENUE_LOADERS, id)) shipped = await VENUE_LOADERS[id]()
  else if (parseWorldId(id)) shipped = await getWorldVenue(id).catch(() => null)
  let edits: OfficialEdits | null = null
  try {
    edits = await getEdits(id)
  } catch {
    // Read against the built map; approving checks again.
  }
  if (shipped) {
    const changed = new Set((edits?.places ?? []).flatMap((p) => (p.baseId ? [p.baseId] : [])))
    const editable = new Set(shipped.waypoints.filter((w) => !changed.has(w.id)).map((w) => w.id))
    return { venue: edits ? applyOfficialEdits(shipped, edits) : shipped, editable }
  }
  const added = (edits?.places ?? []).filter((p) => !p.hidden && !p.baseId)
  if (!added.length && !edits?.plans.length) return null
  const where = await hospitalLocation(id).catch(() => null)
  return {
    venue: {
      waypoints: added.map((p) => ({ id: p.id, name: p.name, type: p.type, coordinates: p.coordinates, floor: p.floor, description: p.description ?? undefined })),
      floorPlans: (edits?.plans ?? []).map((p) => ({ id: p.id, floor: p.floor, label: p.label, imageUrl: p.imageUrl, bounds: p.bounds })),
      center: where?.center ?? added[0]?.coordinates ?? { lat: 0, lng: 0 },
      floorNaming: undefined,
    },
    editable: new Set(),
  }
}

const placeType = (t: WaypointType): WaypointType => ((PLACE_TYPES as readonly string[]).includes(t) ? t : "other")

function floorsOf(venue: MapNow | null, also: number | null): { floor: number; label: string }[] {
  const floors = new Set<number>(venue?.floorPlans.map((f) => f.floor) ?? [])
  for (const w of venue?.waypoints ?? []) floors.add(w.floor)
  if (also != null) floors.add(also)
  if (!floors.size) floors.add(0)
  return [...floors].sort((a, b) => a - b).map((floor) => ({ floor, label: floorLabel(floor, venue?.floorNaming) }))
}

async function storeReading(id: string, reading: PhotoReading): Promise<boolean> {
  const { rows } = await query<{ reading: PhotoReading[] }>("select reading from public.wf_photo_maps where id = $1 and status = 'pending'", [id])
  if (!rows[0]) return false
  const all = [...(rows[0].reading ?? []).filter((r) => r.index !== reading.index), reading].sort((a, b) => a.index - b.index)
  // What approving adds: every placed photo's new places.
  const places: PlaceInput[] = all.flatMap((r) => (r.status === "placed" ? r.places : []))
  const { rowCount } = await query("update public.wf_photo_maps set reading = $2, places = $3 where id = $1 and status = 'pending'", [
    id,
    JSON.stringify(all),
    JSON.stringify(places),
  ])
  return (rowCount ?? 0) > 0
}

export type ReadResult = { reading: PhotoReading } | { error: "not_found" | "not_pending" | "no_photo" | "not_configured" } | { error: "read_failed"; reason: string }

// What the AI read on a photo: the names drawn on it and where (0..1 across
// and down), the names a directory board on it lists, its "You are here", and
// its width over its height.
type Seen = { rooms: { name: string; type: WaypointType; x: number; y: number }[]; directory: string[]; youAreHere: { x: number; y: number } | null; aspect: number }

// What an earlier reading kept of the photo. Readings made before the
// directory's names were kept have them among the names not placed.
function seenBefore(r: PhotoReading): Seen {
  const labels = r.labels ?? []
  const drawn = new Set(labels.map((l) => l.name))
  return { rooms: labels, directory: r.directory ?? r.unplaced.filter((n) => !drawn.has(n)), youAreHere: r.youAreHere ?? null, aspect: r.aspect ?? 0 }
}

// The same photo read for another submission (a visitor who sent it twice).
async function readingOfSameImage(hash: string): Promise<PhotoReading | null> {
  const { rows } = await query<{ r: PhotoReading }>(
    `select r from public.wf_photo_maps m,
            jsonb_array_elements(case when jsonb_typeof(m.reading) = 'array' then m.reading else '[]'::jsonb end) r
      where r->>'imageHash' = $1
      order by r->>'readAt' desc limit 5`,
    [hash]
  )
  return rows.map((x) => x.r).find(canLineUpAgain) ?? null
}

// Read and place one photo. A photo read before (or the same photo sent
// again) is lined up again from what was read, without asking the AI: only
// a photo never read, or fresh (the reviewer asks for it to be read again),
// is read.
export async function readPhotoMap(id: string, index: number, fresh = false): Promise<ReadResult> {
  const { rows } = await query<{ venue_id: string; venue_name: string; status: string; has_image: boolean; image_hash: string | null; taken_at: PhotoTakenAt | null; current: PhotoReading | null }>(
    `select venue_id, venue_name, status, coalesce(plans->$2::int->>'imageData', '') <> '' as has_image,
            md5(plans->$2::int->>'imageData') as image_hash, plans->$2::int->'takenAt' as taken_at,
            (select r from jsonb_array_elements(case when jsonb_typeof(reading) = 'array' then reading else '[]'::jsonb end) r
              where r->>'index' = $2::text limit 1) as current
       from public.wf_photo_maps where id = $1`,
    [id, index]
  )
  const m = rows[0]
  if (!m) return { error: "not_found" }
  if (m.status !== "pending") return { error: "not_pending" }
  if (!m.has_image) return { error: "no_photo" }
  const readAt = new Date().toISOString()
  const earlier = m.current && canLineUpAgain(m.current) ? m.current : null
  // Placed by hand: lined up again where the reviewer put it.
  if (!fresh && earlier?.byHand) {
    const again = await placePhotoByHand(id, index, earlier.byHand.corners, earlier.floor ?? 0)
    return "error" in again ? { error: "not_found" } : again
  }
  const reuse = fresh ? null : earlier ?? (m.image_hash ? await readingOfSameImage(m.image_hash) : null)

  const [result, mapped] = await Promise.all([reuse ? null : readImage(id, index, m.venue_name), mappedVenue(m.venue_id)])
  const venue = mapped?.venue ?? null
  const takenAt = m.taken_at ?? null
  // Where to start placing it by hand: the hospital, or where the photo was
  // taken when Findway does not know where the hospital is.
  const centre: Coordinates | null =
    venue?.center ?? (await hospitalLocation(m.venue_id).catch(() => null))?.center ?? (takenAt ? { lat: takenAt.lat, lng: takenAt.lng } : null)
  if (result && !result.ok && result.error === "not_configured") return { error: "not_configured" }
  // Read again and it failed: the earlier reading stays.
  if (result && !result.ok && earlier) {
    return { error: "read_failed", reason: `The photo could not be read again${result.message ? `: ${result.message}` : "."} The earlier reading is kept.` }
  }
  const failed = (message: string): PhotoReading => ({
    index,
    status: "failed",
    message,
    read: 0,
    anchors: [],
    places: [],
    updates: [],
    differs: [],
    photoBetter: false,
    usePhoto: false,
    verdict: null,
    unplaced: [],
    floor: null,
    floors: floorsOf(venue, null),
    spanM: null,
    sketch: null,
    readAt,
    labels: [],
    aspect: null,
    centre,
    mapDots: [],
    byHand: null,
    takenAt,
    youAreHere: null,
    imageHash: m.image_hash,
  })
  if (result && !result.ok) {
    const reading = failed(result.message ? `The photo could not be read: ${result.message}` : "The photo could not be read. Try again.")
    await storeReading(id, reading)
    return { reading }
  }
  const seen = reuse ? seenBefore(reuse) : result?.ok ? result.seen : null
  if (!seen) return { error: "not_found" }

  const aspect = seen.aspect
  const known: KnownPlace[] = (venue?.waypoints ?? []).map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    coordinates: w.coordinates,
    floor: w.floor,
    description: w.description ?? null,
    editable: !!mapped?.editable.has(w.id),
  }))
  const placement = placePhotoLabels(seen.rooms, known, aspect, centre ?? known[0]?.coordinates ?? { lat: 0, lng: 0 })

  // A directory board names places without drawing them: listed for the
  // reviewer, not placed.
  const knownNames = new Set(known.map((k) => k.name.trim().toLowerCase()))
  const unplaced = [...placement.unplaced]
  for (const n of seen.directory) {
    if (!knownNames.has(n.toLowerCase()) && !unplaced.includes(n) && !placement.places.some((p) => p.name === n)) unplaced.push(n)
  }
  const read = seen.rooms.length + seen.directory.length
  // New places the reviewer left out stay out.
  const left = new Set((m.current?.dropped ?? []).map((p) => p.name))
  const newPlaces = placement.places.map((p) => ({ ...p, type: placeType(p.type) }))
  const anchorAt = (name: string) => known.find((k) => k.name === name)?.coordinates
  const reading: PhotoReading = {
    index,
    status: placement.placed ? "placed" : "not_placed",
    message: read === 0 ? "Nothing could be read on the photo: no names or labels were found." : placement.reason,
    read,
    anchors: placement.anchors,
    places: newPlaces.filter((p) => !left.has(p.name)),
    updates: placement.updates,
    differs: placement.differs,
    photoBetter: placement.photoBetter,
    usePhoto: placement.photoBetter,
    verdict: placement.verdict,
    unplaced,
    floor: placement.floor,
    floors: floorsOf(venue, placement.floor),
    spanM: placement.spanM,
    sketch: venue
      ? {
          known: known.slice(0, SKETCH_MAX).map((k) => toLocalMetres(venue.center, k.coordinates)),
          anchors: placement.anchors.flatMap((a) => {
            const at = anchorAt(a.name)
            return at ? [toLocalMetres(venue.center, at)] : []
          }),
          added: newPlaces.filter((p) => !left.has(p.name)).map((p) => toLocalMetres(venue.center, p.coordinates)),
          moved: placement.updates.flatMap((u) =>
            u.change.coordinates ? [[toLocalMetres(venue.center, u.before.coordinates), toLocalMetres(venue.center, u.change.coordinates)] as [[number, number], [number, number]]] : []
          ),
        }
      : null,
    readAt,
    labels: seen.rooms.slice(0, MAX_LABELS).map((r) => ({ name: r.name, type: placeType(r.type), x: r.x, y: r.y })),
    aspect: aspect || null,
    centre,
    mapDots: known.slice(0, MAX_LABELS).map((k) => k.coordinates),
    byHand: null,
    takenAt,
    youAreHere: seen.youAreHere,
    directory: seen.directory,
    imageHash: m.image_hash,
    dropped: newPlaces.filter((p) => left.has(p.name)),
  }
  await storeReading(id, reading)
  // A new reading starts again: the photo is shown as a map only once placed.
  await setPlanBounds(id, index, null, null)
  return { reading }
}

const MAX_LABELS = 400

// The photo, read by the AI: fetched only now, as lining up again does not
// need it.
async function readImage(id: string, index: number, venueName: string): Promise<{ ok: true; seen: Seen } | { ok: false; error: string; message?: string }> {
  const { rows } = await query<{ image_type: string | null; image_data: string | null }>(
    "select plans->$2::int->>'imageType' as image_type, plans->$2::int->>'imageData' as image_data from public.wf_photo_maps where id = $1",
    [id, index]
  )
  const raw = rows[0]?.image_data
  if (!raw) return { ok: false, error: "unknown" }
  const data = raw.replace(/^data:[^,]*,/, "")
  const result = await readMapPhoto(`data:${rows[0].image_type || "image/jpeg"};base64,${data}`, venueName)
  if (!result.ok) return result
  const size = imageSize(Buffer.from(data.slice(0, 350_000), "base64"))
  return { ok: true, seen: { rooms: result.rooms, directory: result.directory, youAreHere: result.youAreHere, aspect: size ? size.width / size.height : 0 } }
}

// Whether approving shows this photo as the map of its floor: its corners on
// the map when it should, none when not. Marked byHand, so the list still
// treats it as a photo sent as it is; corners a phone placed are never
// cleared.
async function setPlanBounds(id: string, index: number, bounds: [[number, number], [number, number]] | null, floor: number | null) {
  await query(
    `update public.wf_photo_maps
        set plans = jsonb_set(plans, array[$2::text],
              (plans->$2::int) || jsonb_build_object('bounds', $3::jsonb, 'byHand', $3::jsonb <> 'null'::jsonb, 'floor', coalesce($4::jsonb, plans->$2::int->'floor')))
      where id = $1 and status = 'pending' and jsonb_typeof(plans->$2::int) = 'object'
        and ($3::jsonb <> 'null'::jsonb or coalesce((plans->$2::int->>'byHand')::boolean, false))`,
    [id, index, JSON.stringify(bounds), floor == null ? null : JSON.stringify(floor)]
  )
}

export type HandResult = { reading: PhotoReading } | { error: "not_found" | "read_first" | "too_small" | "too_big" }

// Place a photo by hand: the reviewer dragged its corners onto the street
// map, for a hospital with no map yet or too few names shared with it. Every
// name read goes where the photo puts it. Where the hospital has no map
// picture on that floor, approving also shows the photo itself as the map.
export async function placePhotoByHand(id: string, index: number, corners: PlanCorners, floor: number): Promise<HandResult> {
  const { rows } = await query<{ venue_id: string; reading: PhotoReading[] }>("select venue_id, reading from public.wf_photo_maps where id = $1 and status = 'pending'", [id])
  const m = rows[0]
  const current = m?.reading?.find((r) => r.index === index)
  if (!m || !current) return { error: "not_found" }
  if (!current.labels?.length) return { error: "read_first" }
  const mapped = await mappedVenue(m.venue_id)
  const venue = mapped?.venue ?? null
  const r = placeByCorners(current.labels, venue?.waypoints ?? [], corners, floor)
  if ("error" in r) return r
  // What the reviewer left out stays out.
  const left = new Set((current.dropped ?? []).map((p) => p.name))
  r.places = r.places.filter((p) => !left.has(p.name))
  const planImage = !(venue?.floorPlans ?? []).some((p) => p.floor === floor)
  const placed = new Set([...r.places.map((p) => p.name), ...r.already])
  const tl = corners.topLeft
  const br = corners.bottomRight
  const reading: PhotoReading = {
    ...current,
    status: "placed",
    message: null,
    anchors: [],
    places: r.places.map((p) => ({ ...p, type: placeType(p.type) })),
    updates: [],
    differs: [],
    photoBetter: false,
    usePhoto: false,
    verdict: null,
    unplaced: current.unplaced.filter((n) => !placed.has(n)),
    floor,
    floors: floorsOf(venue, floor),
    spanM: Math.round(Math.max(Math.abs(br.lng - tl.lng) * 111_320 * Math.cos((tl.lat * Math.PI) / 180), Math.abs(tl.lat - br.lat) * 111_320)),
    sketch: null,
    byHand: { corners, planImage, already: r.already },
    dropped: (current.dropped ?? []).map((p) => ({ ...p, floor })),
  }
  if (!(await storeReading(id, reading))) return { error: "not_found" }
  await setPlanBounds(id, index, planImage ? cornersToBounds(corners) : null, floor)
  return { reading }
}

// The reviewer's say on one photo. drop / restore: leave one new place out
// (a name read wrongly, or two run together), or put it back. floor: move its new places to another
// floor (the anchors' floor is a good guess, but a wall map often says which
// floor it shows, "You are here, Level 3", better than the places it shares
// with the map do). usePhoto: whether the photo is the better map, so its
// moves and renames are made too, or the map is kept as it is and only what it
// is missing is added.
export async function setPhotoReadingChoice(
  id: string,
  index: number,
  choice: { floor?: number; usePhoto?: boolean; drop?: string; restore?: string }
): Promise<{ reading: PhotoReading } | { error: "not_found" }> {
  const { rows } = await query<{ reading: PhotoReading[] }>("select reading from public.wf_photo_maps where id = $1 and status = 'pending'", [id])
  const current = rows[0]?.reading?.find((r) => r.index === index)
  if (!current) return { error: "not_found" }
  const floor = choice.floor ?? current.floor
  let places = current.places
  let dropped = current.dropped ?? []
  if (choice.drop) {
    const out = places.filter((p) => p.name === choice.drop)
    places = places.filter((p) => p.name !== choice.drop)
    dropped = [...dropped.filter((p) => p.name !== choice.drop), ...out]
  }
  if (choice.restore) {
    const back = dropped.filter((p) => p.name === choice.restore)
    dropped = dropped.filter((p) => p.name !== choice.restore)
    places = [...places, ...back]
  }
  const reading: PhotoReading = {
    ...current,
    floor,
    places: choice.floor == null ? places : places.map((p) => ({ ...p, floor: choice.floor! })),
    dropped: choice.floor == null ? dropped : dropped.map((p) => ({ ...p, floor: choice.floor! })),
    usePhoto: choice.usePhoto ?? current.usePhoto,
  }
  // Placed by hand: put it again on the new floor, which decides afresh
  // whether the photo becomes that floor's map.
  if (choice.floor != null && current.byHand) {
    const again = await placePhotoByHand(id, index, current.byHand.corners, choice.floor)
    return "error" in again ? { error: "not_found" } : again
  }
  if (!(await storeReading(id, reading))) return { error: "not_found" }
  return { reading }
}
