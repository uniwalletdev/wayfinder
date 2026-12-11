// Maps visitors make from a photo of a hospital's wall map ("Snap the hospital
// map", src/components/UploadPlanMode.tsx). The visitor sees their map at once,
// on their own phone; the photo, the places read from it and the routes go to
// Findway's staff, who approve or reject them in the back office (Map photos).
// One person's photo is enough, once approved. Approved, they are added to the
// hospital's map for everyone through the same store as a hospital's own
// Official edits (src/lib/billing/map-edits.ts), marked as made from a photo
// ("photo:<id>"), so they can be told apart and undone there.

import { query } from "./db"
import { addPlaces, addPlan, addTrails, changePlace } from "./billing/map-edits"
import { hospitalLocation } from "./hospital-location"
import { distanceMeters } from "./routing"
import type { PlaceInput } from "./official-edits"
import type { Coordinates } from "./types"
import { PHOTO_SOURCE_PREFIX, type PhotoMapInput, type PhotoMapStatus, type PhotoMapSummary, type PhotoPlan as Plan, type PhotoReading, type PhotoTakenAt } from "./photo-map-input"

export { parsePhotoMap, PHOTO_SOURCE_PREFIX, type PhotoMapInput, type PhotoMapStatus, type PhotoMapSummary, type PhotoReading } from "./photo-map-input"

// How far from the hospital a photo's location still says something: the
// phone's own fix further off than this means it was sent from somewhere
// else (home, later), so it is not kept. A location in the photo itself is
// kept further out, to show a photo of another hospital for what it is.
const PHONE_KEEP_M = 3000
const PHOTO_KEEP_M = 50_000

export async function submitPhotoMap(m: PhotoMapInput): Promise<string> {
  if (m.plans.some((p) => p.takenAt)) {
    const where = await hospitalLocation(m.venueId).catch(() => null)
    m = {
      ...m,
      plans: m.plans.map((p) => {
        if (!p.takenAt) return p
        const offM = where ? Math.round(distanceMeters(where.center, p.takenAt)) : null
        const keep = offM == null || offM <= (p.takenAt.source === "phone" ? PHONE_KEEP_M : PHOTO_KEEP_M)
        return { ...p, takenAt: keep ? { ...p.takenAt, offM } : null }
      }),
    }
  }
  const { rows } = await query<{ id: string }>(
    `insert into public.wf_photo_maps (venue_id, venue_name, source, plans, places, trails)
     values ($1, $2, $3, $4, $5, $6) returning id::text`,
    [m.venueId, m.venueName, m.source, JSON.stringify(m.plans), JSON.stringify(m.places), JSON.stringify(m.trails)]
  )
  return rows[0].id
}

// The queue: everything waiting, then the latest decisions.
export async function photoMapQueue(): Promise<{ pending: PhotoMapSummary[]; decided: PhotoMapSummary[] }> {
  const { rows } = await query<{
    id: string
    venue_id: string
    venue_name: string
    source: string
    status: PhotoMapSummary["status"]
    created_at: string
    decided_at: string | null
    decided_by: string | null
    note: string | null
    plans: { floor: number; label: string; placed: boolean; takenAt: PhotoTakenAt | null }[]
    places: { name: string; type: string; floor: number }[]
    trails: number
    reading: PhotoReading[] | null
    added_places: number | null
    on_map: boolean | null
  }>(
    `select id::text, venue_id, venue_name, source, status, created_at::text, decided_at::text, decided_by, note, added_places,
            case when status <> 'pending' then ${ON_MAP_SQL} end as on_map,
            case when status = 'pending' then reading end as reading,
            (select coalesce(jsonb_agg(jsonb_build_object('floor', p->'floor', 'label', p->'label', 'placed', jsonb_typeof(p->'bounds') = 'array' and not coalesce((p->>'byHand')::boolean, false), 'takenAt', p->'takenAt')), '[]') from jsonb_array_elements(plans) p) as plans,
            (select coalesce(jsonb_agg(jsonb_build_object('name', x->'name', 'type', x->'type', 'floor', x->'floor')), '[]') from jsonb_array_elements(places) x) as places,
            jsonb_array_length(trails) as trails
       from public.wf_photo_maps m
      where status = 'pending' or decided_at > now() - interval '30 days'
      order by (status = 'pending') desc, coalesce(decided_at, created_at) desc
      limit 200`
  )
  const all = rows.map((r) => ({
    id: r.id,
    venueId: r.venue_id,
    venueName: r.venue_name,
    source: r.source,
    status: r.status,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
    decidedBy: r.decided_by,
    note: r.note,
    plans: r.plans.map((p, index) => ({ index, floor: p.floor, label: p.label, placed: p.placed !== false, takenAt: p.takenAt ?? null })),
    places: r.places,
    trails: r.trails,
    reading: r.reading ?? [],
    addedPlaces: r.added_places,
    onMap: r.on_map ?? false,
  }))
  return { pending: all.filter((x) => x.status === "pending"), decided: all.filter((x) => x.status !== "pending") }
}

// How many photos a photo map has, for "Map it fully"; null when there is no
// such photo map.
export async function photoMapPhotoCount(id: string): Promise<{ venueId: string; venueName: string; photos: number } | null> {
  const { rows } = await query<{ venue_id: string; venue_name: string; photos: number }>(
    `select venue_id, venue_name,
            (select count(*) from jsonb_array_elements(plans) p where coalesce(p->>'imageData', '') <> '')::int as photos
       from public.wf_photo_maps where id = $1`,
    [id]
  )
  const r = rows[0]
  return r ? { venueId: r.venue_id, venueName: r.venue_name, photos: Number(r.photos) } : null
}

// One plan's image, for the reviewer.
export async function photoMapImage(id: string, index: number): Promise<{ type: string; data: Buffer } | null> {
  const { rows } = await query<{ image_type: string; image_data: string }>(
    `select plans->$2::int->>'imageType' as image_type, plans->$2::int->>'imageData' as image_data
       from public.wf_photo_maps where id = $1`,
    [id, index]
  )
  const r = rows[0]
  if (!r?.image_data) return null
  const base64 = r.image_data.replace(/^data:[^,]*,/, "")
  return { type: r.image_type || "image/jpeg", data: Buffer.from(base64, "base64") }
}

// Approve: add the plans, places and routes to the hospital's map for
// everyone, and where a photo is the better map (Read and place says so, or
// the reviewer does), move and rename the places it shows somewhere else.
// Reject: keep nothing. Either way it leaves the queue.
export async function decidePhotoMap(
  id: string,
  decision: "approved" | "rejected",
  by: string,
  note: string | null
): Promise<{ venueId: string; places: number; updated: number; plans: number; trails: number } | { error: "not_found" | "already_decided" | "venue_full" }> {
  const { rows } = await query<{
    venue_id: string
    status: string
    plans: Plan[]
    places: PlaceInput[]
    trails: { floor: number; points: Coordinates[] }[]
    reading: PhotoReading[] | null
  }>("select venue_id, status, plans, places, trails, reading from public.wf_photo_maps where id = $1", [id])
  const m = rows[0]
  if (!m) return { error: "not_found" }
  if (m.status !== "pending") return { error: "already_decided" }
  const counts = { places: 0, updated: 0, plans: 0, trails: 0 }
  if (decision === "approved") {
    const tag = `${PHOTO_SOURCE_PREFIX}${id}`
    if (m.places.length) {
      const r = await addPlaces(m.venue_id, m.places, tag)
      if ("full" in r) return { error: "venue_full" }
      counts.places = r.ids.length
    }
    counts.updated = await applyUpdates(m.venue_id, m.reading ?? [], tag)
    // A photo sent as it is has no place on the map: accepting it adds
    // nothing; the map is built from it.
    for (const plan of m.plans) {
      if (!plan.bounds) continue
      await addPlan(m.venue_id, { ...plan, bounds: plan.bounds }, tag)
      counts.plans++
    }
    if (m.trails.length) counts.trails = await addTrails(m.venue_id, m.trails, tag)
  }
  await query(
    "update public.wf_photo_maps set status = $2, decided_at = now(), decided_by = $3, note = $4, added_places = $5 where id = $1 and status = 'pending'",
    [id, decision, by, note, decision === "approved" ? counts.places + counts.updated : null]
  )
  return { venueId: m.venue_id, ...counts }
}

// The moves and renames of the photos used as the better map, each made as a
// change to the place as the built-in map has it, marked with the photo, so
// taking the photo off puts the place back. A place someone changed since it
// was read (the hospital, or another photo) is left as they have it.
async function applyUpdates(venueId: string, reading: PhotoReading[], tag: string): Promise<number> {
  const seen = new Set<string>()
  let n = 0
  for (const r of reading) {
    if (r.status !== "placed" || !r.usePhoto) continue
    for (const u of r.updates ?? []) {
      if (seen.has(u.placeId)) continue
      seen.add(u.placeId)
      const { rows } = await query("select 1 from public.wf_official_places where venue_id = $1 and base_id = $2 and removed_at is null limit 1", [venueId, u.placeId])
      if (rows.length) continue
      const change = { ...(u.change.name ? { name: u.change.name } : {}), ...(u.change.coordinates ? { coordinates: u.change.coordinates } : {}) }
      if (!Object.keys(change).length) continue
      if (await changePlace(venueId, u.placeId, change, u.before, tag)) n++
    }
  }
  return n
}

// Anything from photo map m on its hospital's map now.
const ON_MAP_SQL = `(exists (select 1 from public.wf_official_places o where o.venue_id = m.venue_id and o.updated_by = '${PHOTO_SOURCE_PREFIX}' || m.id::text and o.removed_at is null)
        or exists (select 1 from public.wf_official_plans o where o.venue_id = m.venue_id and o.updated_by = '${PHOTO_SOURCE_PREFIX}' || m.id::text and o.removed_at is null)
        or exists (select 1 from public.wf_official_trails o where o.venue_id = m.venue_id and o.created_by = '${PHOTO_SOURCE_PREFIX}' || m.id::text and o.removed_at is null))`

// Put a decided photo back in the queue: one accepted with nothing put on the
// map ("we'll build it"), rejected by mistake, or taken off, to read and place
// it (by hand, if need be) and approve it again. One with anything on the map
// is taken off first. What was read on it is kept.
export async function reopenPhotoMap(id: string): Promise<{ venueId: string } | { error: "not_found" | "pending" | "on_map" }> {
  const { rows } = await query<{ venue_id: string; status: string; on_map: boolean }>(
    `select m.venue_id, m.status, ${ON_MAP_SQL} as on_map from public.wf_photo_maps m where m.id = $1`,
    [id]
  )
  const m = rows[0]
  if (!m) return { error: "not_found" }
  if (m.status === "pending") return { error: "pending" }
  if (m.on_map) return { error: "on_map" }
  await query(
    "update public.wf_photo_maps set status = 'pending', decided_at = null, decided_by = null, note = null, added_places = null where id = $1 and status <> 'pending'",
    [id]
  )
  return { venueId: m.venue_id }
}

// Take an approved photo map off the hospital's map again: everything added
// from it is removed for everyone, and it is marked rejected.
export async function takeOffPhotoMap(id: string, by: string): Promise<{ venueId: string } | { error: "not_found" | "not_approved" }> {
  const { rows } = await query<{ venue_id: string; status: string }>("select venue_id, status from public.wf_photo_maps where id = $1", [id])
  const m = rows[0]
  if (!m) return { error: "not_found" }
  if (m.status !== "approved") return { error: "not_approved" }
  const tag = `${PHOTO_SOURCE_PREFIX}${id}`
  await query("update public.wf_official_places set removed_at = now() where updated_by = $1 and removed_at is null", [tag])
  await query("update public.wf_official_plans set removed_at = now() where updated_by = $1 and removed_at is null", [tag])
  await query("update public.wf_official_trails set removed_at = now() where created_by = $1 and removed_at is null", [tag])
  await query("update public.wf_photo_maps set status = 'rejected', decided_at = now(), decided_by = $2, note = 'Taken off the map' where id = $1", [id, by])
  return { venueId: m.venue_id }
}

// What the phones that sent these photos are told: each one's own, by the id
// it was given when it sent it. The ids are random and known only to the
// phone, so nothing here says who sent a photo or lists anyone else's.
export async function photoMapStatuses(ids: string[]): Promise<PhotoMapStatus[]> {
  if (!ids.length) return []
  const { rows } = await query<{ id: string; status: PhotoMapStatus["status"]; venue_id: string; venue_name: string; added_places: number | null }>(
    "select id::text, status, venue_id, venue_name, added_places from public.wf_photo_maps where id = any($1::uuid[])",
    [ids]
  )
  return rows.map((r) => ({ id: r.id, status: r.status, venueId: r.venue_id, venueName: r.venue_name, addedPlaces: r.added_places }))
}
