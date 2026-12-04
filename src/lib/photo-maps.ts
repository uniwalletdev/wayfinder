// Maps visitors make from a photo of a hospital's wall map ("Snap the hospital
// map", src/components/UploadPlanMode.tsx). The visitor sees their map at once,
// on their own phone; the photo, the places read from it and the routes go to
// Findway's staff, who approve or reject them in the back office (Map photos).
// One person's photo is enough, once approved. Approved, they are added to the
// hospital's map for everyone through the same store as a hospital's own
// Official edits (src/lib/billing/map-edits.ts), marked as made from a photo
// ("photo:<id>"), so they can be told apart and undone there.

import { query } from "./db"
import { addPlaces, addPlan, addTrails } from "./billing/map-edits"
import type { PlaceInput } from "./official-edits"
import type { Coordinates } from "./types"
import { PHOTO_SOURCE_PREFIX, type PhotoMapInput, type PhotoMapSummary, type PhotoPlan as Plan } from "./photo-map-input"

export { parsePhotoMap, PHOTO_SOURCE_PREFIX, type PhotoMapInput, type PhotoMapSummary } from "./photo-map-input"

export async function submitPhotoMap(m: PhotoMapInput): Promise<string> {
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
    plans: { floor: number; label: string; placed: boolean }[]
    places: { name: string; type: string; floor: number }[]
    trails: number
  }>(
    `select id::text, venue_id, venue_name, source, status, created_at::text, decided_at::text, decided_by, note,
            (select coalesce(jsonb_agg(jsonb_build_object('floor', p->'floor', 'label', p->'label', 'placed', jsonb_typeof(p->'bounds') = 'array')), '[]') from jsonb_array_elements(plans) p) as plans,
            (select coalesce(jsonb_agg(jsonb_build_object('name', x->'name', 'type', x->'type', 'floor', x->'floor')), '[]') from jsonb_array_elements(places) x) as places,
            jsonb_array_length(trails) as trails
       from public.wf_photo_maps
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
    plans: r.plans.map((p, index) => ({ index, floor: p.floor, label: p.label, placed: p.placed !== false })),
    places: r.places,
    trails: r.trails,
  }))
  return { pending: all.filter((x) => x.status === "pending"), decided: all.filter((x) => x.status !== "pending") }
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
// everyone. Reject: keep nothing. Either way it leaves the queue.
export async function decidePhotoMap(
  id: string,
  decision: "approved" | "rejected",
  by: string,
  note: string | null
): Promise<{ venueId: string; places: number; plans: number; trails: number } | { error: "not_found" | "already_decided" | "venue_full" }> {
  const { rows } = await query<{ venue_id: string; status: string; plans: Plan[]; places: PlaceInput[]; trails: { floor: number; points: Coordinates[] }[] }>(
    "select venue_id, status, plans, places, trails from public.wf_photo_maps where id = $1",
    [id]
  )
  const m = rows[0]
  if (!m) return { error: "not_found" }
  if (m.status !== "pending") return { error: "already_decided" }
  let counts = { places: 0, plans: 0, trails: 0 }
  if (decision === "approved") {
    const tag = `${PHOTO_SOURCE_PREFIX}${id}`
    if (m.places.length) {
      const r = await addPlaces(m.venue_id, m.places, tag)
      if ("full" in r) return { error: "venue_full" }
      counts.places = r.ids.length
    }
    // A photo sent as it is has no place on the map: accepting it adds
    // nothing; the map is built from it.
    for (const plan of m.plans) {
      if (!plan.bounds) continue
      await addPlan(m.venue_id, { ...plan, bounds: plan.bounds }, tag)
      counts.plans++
    }
    if (m.trails.length) counts.trails = await addTrails(m.venue_id, m.trails, tag)
  } else counts = { places: 0, plans: 0, trails: 0 }
  await query("update public.wf_photo_maps set status = $2, decided_at = now(), decided_by = $3, note = $4 where id = $1 and status = 'pending'", [
    id,
    decision,
    by,
    note,
  ])
  return { venueId: m.venue_id, ...counts }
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
