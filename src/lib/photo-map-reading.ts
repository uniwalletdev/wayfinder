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
import { readPlanImage } from "./plan-reader"
import { placePhotoLabels, imageSize, toLocalMetres, type KnownPlace } from "./photo-placement"
import { floorLabel } from "./waypoint-meta"
import type { PhotoReading } from "./photo-map-input"
import type { Venue, WaypointType } from "./types"

const SKETCH_MAX = 600

// The hospital's map as everyone sees it: the built-in one with its Official
// and approved photo edits, and which of its places a photo may move or
// rename: those the built-in map has that nobody has changed since. A place
// the hospital added or changed itself, or one an earlier photo added, stays
// as it is. Null for a hospital with no map (a directory pin).
async function mappedVenue(id: string): Promise<{ venue: Venue; editable: Set<string> } | null> {
  if (!Object.prototype.hasOwnProperty.call(VENUE_LOADERS, id)) return null
  const shipped = await VENUE_LOADERS[id]()
  let edits: OfficialEdits | null = null
  try {
    edits = await getEdits(id)
  } catch {
    // Read against the built-in map; approving checks again.
  }
  const changed = new Set((edits?.places ?? []).flatMap((p) => (p.baseId ? [p.baseId] : [])))
  const editable = new Set(shipped.waypoints.filter((w) => !changed.has(w.id)).map((w) => w.id))
  return { venue: edits ? applyOfficialEdits(shipped, edits) : shipped, editable }
}

const placeType = (t: WaypointType): WaypointType => ((PLACE_TYPES as readonly string[]).includes(t) ? t : "other")

function floorsOf(venue: Venue | null, also: number | null): { floor: number; label: string }[] {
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

export type ReadResult = { reading: PhotoReading } | { error: "not_found" | "not_pending" | "no_photo" | "not_configured" }

export async function readPhotoMap(id: string, index: number): Promise<ReadResult> {
  const { rows } = await query<{ venue_id: string; venue_name: string; status: string; image_type: string | null; image_data: string | null }>(
    `select venue_id, venue_name, status, plans->$2::int->>'imageType' as image_type, plans->$2::int->>'imageData' as image_data
       from public.wf_photo_maps where id = $1`,
    [id, index]
  )
  const m = rows[0]
  if (!m) return { error: "not_found" }
  if (m.status !== "pending") return { error: "not_pending" }
  if (!m.image_data) return { error: "no_photo" }
  const data = m.image_data.replace(/^data:[^,]*,/, "")
  const type = m.image_type || "image/jpeg"
  const readAt = new Date().toISOString()

  const [result, mapped] = await Promise.all([readPlanImage(`data:${type};base64,${data}`, m.venue_name, 0), mappedVenue(m.venue_id)])
  const venue = mapped?.venue ?? null
  if (!result.ok && result.error === "not_configured") return { error: "not_configured" }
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
  })
  if (!result.ok) {
    const reading = failed(result.message ? `The photo could not be read: ${result.message}` : "The photo could not be read. Try again.")
    await storeReading(id, reading)
    return { reading }
  }

  const known: KnownPlace[] = (venue?.waypoints ?? []).map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    coordinates: w.coordinates,
    floor: w.floor,
    description: w.description ?? null,
    editable: !!mapped?.editable.has(w.id),
  }))
  const centre = venue?.center ?? known[0]?.coordinates ?? { lat: 0, lng: 0 }
  const size = imageSize(Buffer.from(data.slice(0, 350_000), "base64"))
  const placement = placePhotoLabels(result.rooms, known, size ? size.width / size.height : 0, centre)

  // A directory board names places without drawing them: listed for the
  // reviewer, not placed.
  const knownNames = new Set(known.map((k) => k.name.trim().toLowerCase()))
  const unplaced = [...placement.unplaced]
  for (const d of result.sheet?.directory ?? []) {
    const n = d.name.trim()
    if (!knownNames.has(n.toLowerCase()) && !unplaced.includes(n) && !placement.places.some((p) => p.name === n)) unplaced.push(n)
  }
  const read = result.rooms.length + (result.sheet?.directory.length ?? 0)
  const anchorAt = (name: string) => known.find((k) => k.name === name)?.coordinates
  const reading: PhotoReading = {
    index,
    status: placement.placed ? "placed" : "not_placed",
    message: read === 0 ? "Nothing could be read on the photo: no names or labels were found." : placement.reason,
    read,
    anchors: placement.anchors,
    places: placement.places.map((p) => ({ ...p, type: placeType(p.type) })),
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
          known: known.slice(0, SKETCH_MAX).map((k) => toLocalMetres(centre, k.coordinates)),
          anchors: placement.anchors.flatMap((a) => {
            const at = anchorAt(a.name)
            return at ? [toLocalMetres(centre, at)] : []
          }),
          added: placement.places.map((p) => toLocalMetres(centre, p.coordinates)),
          moved: placement.updates.flatMap((u) => (u.change.coordinates ? [[toLocalMetres(centre, u.before.coordinates), toLocalMetres(centre, u.change.coordinates)] as [[number, number], [number, number]]] : [])),
        }
      : null,
    readAt,
  }
  await storeReading(id, reading)
  return { reading }
}

// The reviewer's say on one photo. floor: move its new places to another
// floor (the anchors' floor is a good guess, but a wall map often says which
// floor it shows, "You are here, Level 3", better than the places it shares
// with the map do). usePhoto: whether the photo is the better map, so its
// moves and renames are made too, or the map is kept as it is and only what it
// is missing is added.
export async function setPhotoReadingChoice(
  id: string,
  index: number,
  choice: { floor?: number; usePhoto?: boolean }
): Promise<{ reading: PhotoReading } | { error: "not_found" }> {
  const { rows } = await query<{ reading: PhotoReading[] }>("select reading from public.wf_photo_maps where id = $1 and status = 'pending'", [id])
  const current = rows[0]?.reading?.find((r) => r.index === index)
  if (!current) return { error: "not_found" }
  const floor = choice.floor ?? current.floor
  const reading: PhotoReading = {
    ...current,
    floor,
    places: choice.floor == null ? current.places : current.places.map((p) => ({ ...p, floor: choice.floor! })),
    usePhoto: choice.usePhoto ?? current.usePhoto,
  }
  if (!(await storeReading(id, reading))) return { error: "not_found" }
  return { reading }
}
