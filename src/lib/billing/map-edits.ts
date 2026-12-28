import "server-only"
import { query } from "../db"
import { MAX_PLACES_PER_VENUE, type OfficialEdits, type PlaceChange, type PlaceInput, changedPlace } from "../official-edits"
import type { Coordinates, WaypointType } from "../types"

// Reads and writes for hospitals' edits to their Official maps
// (src/lib/official-edits.ts). Callers check isDatabaseConfigured() and who
// may edit first.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type PlaceRow = { id: string; base_id: string | null; hidden: boolean; name: string; type: WaypointType; lat: number; lng: number; floor: number; description: string | null; staff_only: boolean | null; updated_at: string }

// `photosOnly`: just what was approved from visitors' photos of the hospital's
// wall map (src/lib/photo-maps.ts), for a hospital that is not Official.
export async function getEdits(venueId: string, photosOnly = false): Promise<OfficialEdits> {
  const by = (col: string) => (photosOnly ? ` and ${col} like 'photo:%'` : "")
  const [places, plans, trails, areas] = await Promise.all([
    query<PlaceRow>(
      `select id::text, base_id, hidden, name, type, lat, lng, floor, description, staff_only, updated_at::text
         from public.wf_official_places where venue_id = $1 and removed_at is null${by("updated_by")} order by created_at`,
      [venueId]
    ),
    // The newest live plan for each floor.
    query<{ id: string; floor: number; label: string; bounds: [[number, number], [number, number]]; created_at: string }>(
      `select distinct on (floor) id::text, floor, label, bounds, created_at::text
         from public.wf_official_plans where venue_id = $1 and removed_at is null${by("updated_by")} order by floor, created_at desc`,
      [venueId]
    ),
    query<{ id: string; floor: number; points: Coordinates[]; created_at: string }>(
      `select id::text, floor, points, created_at::text from public.wf_official_trails where venue_id = $1 and removed_at is null${by("created_by")} order by created_at`,
      [venueId]
    ),
    query<{ id: string; floor: number; polygon: Coordinates[]; kind: "staff" | "closed"; label: string | null; created_at: string }>(
      `select id::text, floor, polygon, kind, label, created_at::text from public.wf_official_areas where venue_id = $1 and removed_at is null${photosOnly ? " and false" : ""} order by created_at`,
      [venueId]
    ),
  ])
  const stamps = [...places.rows.map((r) => r.updated_at), ...plans.rows.map((r) => r.created_at), ...trails.rows.map((r) => r.created_at), ...areas.rows.map((r) => r.created_at)].sort()
  return {
    venueId,
    places: places.rows.map((r) => ({
      id: r.id,
      baseId: r.base_id,
      hidden: r.hidden,
      name: r.name,
      type: r.type,
      coordinates: { lat: r.lat, lng: r.lng },
      floor: r.floor,
      description: r.description,
      staffOnly: r.staff_only,
    })),
    plans: plans.rows.map((r) => ({ id: r.id, floor: r.floor, label: r.label, imageUrl: `/api/official/plans/${r.id}`, bounds: r.bounds })),
    trails: trails.rows.map((r) => ({ id: r.id, floor: r.floor, points: r.points })),
    areas: areas.rows.map((r) => ({ id: r.id, floor: r.floor, polygon: r.polygon, kind: r.kind, label: r.label })),
    updatedAt: stamps.length ? stamps[stamps.length - 1] : null,
  }
}

// ---- places ------------------------------------------------------------------

export async function addPlaces(venueId: string, places: PlaceInput[], by: string): Promise<{ ids: string[] } | { full: true }> {
  const { rows } = await query<{ n: number }>("select count(*)::int as n from public.wf_official_places where venue_id = $1 and removed_at is null", [venueId])
  if (rows[0].n + places.length > MAX_PLACES_PER_VENUE) return { full: true }
  const ids: string[] = []
  for (const p of places) {
    const r = await query<{ id: string }>(
      `insert into public.wf_official_places (venue_id, name, type, lat, lng, floor, description, staff_only, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id::text`,
      [venueId, p.name, p.type, p.coordinates.lat, p.coordinates.lng, p.floor, p.description, p.staffOnly ?? null, by]
    )
    ids.push(r.rows[0].id)
  }
  return { ids }
}

// The place an edit refers to: one added by the hospital, or a change already
// made to a shipped one.
async function liveRow(venueId: string, placeId: string): Promise<PlaceRow | null> {
  const { rows } = await query<PlaceRow>(
    `select id::text, base_id, hidden, name, type, lat, lng, floor, description, staff_only, updated_at::text
       from public.wf_official_places
      where venue_id = $1 and removed_at is null and (base_id = $2 or ($3::boolean and id = $2::uuid))
      limit 1`,
    [venueId, placeId, UUID.test(placeId)]
  )
  return rows[0] ?? null
}

const inputOf = (r: PlaceRow): PlaceInput => ({ name: r.name, type: r.type, coordinates: { lat: r.lat, lng: r.lng }, floor: r.floor, description: r.description, staffOnly: r.staff_only })

// Changes a place. `shipped` is the place as the shipped map has it, when the
// id is one of the shipped map's; null otherwise. Returns what it was before
// and after, for the audit log, or null when there is no such place.
export async function changePlace(
  venueId: string,
  placeId: string,
  change: PlaceChange,
  shipped: PlaceInput | null,
  by: string
): Promise<{ before: PlaceInput & { hidden?: boolean }; after: PlaceInput & { hidden: boolean } } | null> {
  const row = await liveRow(venueId, placeId)
  if (row) {
    const before = { ...inputOf(row), hidden: row.hidden }
    const after = changedPlace(inputOf(row), { hidden: row.hidden, ...change })
    // Taking off a place the hospital added itself removes the row.
    if (after.hidden && !row.base_id) {
      await query("update public.wf_official_places set removed_at = now(), updated_by = $2 where id = $1", [row.id, by])
    } else {
      await query(
        `update public.wf_official_places set name = $2, type = $3, lat = $4, lng = $5, floor = $6, description = $7, hidden = $8, updated_by = $9, staff_only = $10, updated_at = now() where id = $1`,
        [row.id, after.name, after.type, after.coordinates.lat, after.coordinates.lng, after.floor, after.description, after.hidden, by, after.staffOnly ?? null]
      )
    }
    return { before, after }
  }
  if (!shipped) return null
  const after = changedPlace(shipped, change)
  await query(
    `insert into public.wf_official_places (venue_id, base_id, hidden, name, type, lat, lng, floor, description, staff_only, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [venueId, placeId, after.hidden, after.name, after.type, after.coordinates.lat, after.coordinates.lng, after.floor, after.description, after.staffOnly ?? null, by]
  )
  return { before: shipped, after }
}

// ---- plans and trails --------------------------------------------------------

export async function addPlan(venueId: string, plan: { floor: number; label: string; imageType: string; imageData: string; bounds: [[number, number], [number, number]] }, by: string): Promise<string> {
  // The plan it replaces stays, marked removed, so the change can be undone.
  await query("update public.wf_official_plans set removed_at = now() where venue_id = $1 and floor = $2 and removed_at is null", [venueId, plan.floor])
  const { rows } = await query<{ id: string }>(
    `insert into public.wf_official_plans (venue_id, floor, label, image_type, image_data, bounds, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7) returning id::text`,
    [venueId, plan.floor, plan.label, plan.imageType, plan.imageData, JSON.stringify(plan.bounds), by]
  )
  return rows[0].id
}

export async function removePlan(venueId: string, planId: string): Promise<{ floor: number; label: string } | null> {
  if (!UUID.test(planId)) return null
  const { rows } = await query<{ floor: number; label: string }>(
    "update public.wf_official_plans set removed_at = now() where venue_id = $1 and id = $2 and removed_at is null returning floor, label",
    [venueId, planId]
  )
  return rows[0] ?? null
}

export async function getPlanImage(planId: string): Promise<{ type: string; data: Buffer } | null> {
  if (!UUID.test(planId)) return null
  // Served while live; an undone plan disappears.
  const { rows } = await query<{ image_type: string; image_data: string }>(
    "select image_type, image_data from public.wf_official_plans where id = $1 and removed_at is null",
    [planId]
  )
  return rows[0] ? { type: rows[0].image_type, data: Buffer.from(rows[0].image_data, "base64") } : null
}

export async function addTrails(venueId: string, trails: { floor: number; points: Coordinates[] }[], by: string): Promise<number> {
  for (const t of trails) {
    await query("insert into public.wf_official_trails (venue_id, floor, points, created_by) values ($1, $2, $3, $4)", [venueId, t.floor, JSON.stringify(t.points), by])
  }
  return trails.length
}

export async function addAreas(venueId: string, areas: { floor: number; polygon: Coordinates[]; kind: "staff" | "closed"; label: string | null }[], by: string): Promise<string[]> {
  const ids: string[] = []
  for (const a of areas) {
    const r = await query<{ id: string }>(
      "insert into public.wf_official_areas (venue_id, floor, polygon, kind, label, created_by) values ($1, $2, $3, $4, $5, $6) returning id::text",
      [venueId, a.floor, JSON.stringify(a.polygon), a.kind, a.label, by]
    )
    ids.push(r.rows[0].id)
  }
  return ids
}

// ---- for Findway's staff -----------------------------------------------------

export interface EditSummary {
  kind: "place" | "plan" | "trail" | "area"
  id: string
  what: string
  floor: number
  by: string
  at: string
}

export async function listEdits(venueId: string): Promise<EditSummary[]> {
  const { rows } = await query<EditSummary>(
    `select 'place' as kind, id::text, case when hidden then 'Took off ' || name when base_id is null then 'Added ' || name else 'Changed ' || name end as what, floor, updated_by as by, updated_at::text as at
       from public.wf_official_places where venue_id = $1 and removed_at is null
     union all
     select 'plan', id::text, 'Floor plan: ' || label, floor, updated_by, created_at::text
       from public.wf_official_plans where venue_id = $1 and removed_at is null
     union all
     select 'trail', id::text, 'Walked route', floor, created_by, created_at::text
       from public.wf_official_trails where venue_id = $1 and removed_at is null
     union all
     select 'area', id::text, case when kind = 'closed' then 'Closed: ' else 'Staff only: ' end || coalesce(label, 'area'), floor, created_by, created_at::text
       from public.wf_official_areas where venue_id = $1 and removed_at is null
     order by at desc limit 500`,
    [venueId]
  )
  return rows
}

const TABLE = { place: "wf_official_places", plan: "wf_official_plans", trail: "wf_official_trails", area: "wf_official_areas" } as const

// Undoes one edit: a changed or hidden shipped place goes back to how the map
// shipped it, an added one goes, a plan gives way to the one before it.
export async function undoEdit(venueId: string, kind: keyof typeof TABLE, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false
  if (kind === "plan") {
    const { rows } = await query<{ floor: number; created_at: string }>(
      "update public.wf_official_plans set removed_at = now() where venue_id = $1 and id = $2 and removed_at is null returning floor, created_at::text",
      [venueId, id]
    )
    if (!rows[0]) return false
    // The plan it replaced comes back, if there was one and nothing newer is
    // live on that floor.
    const live = await query("select 1 from public.wf_official_plans where venue_id = $1 and floor = $2 and removed_at is null limit 1", [venueId, rows[0].floor])
    if (!live.rowCount) {
      await query(
        `update public.wf_official_plans set removed_at = null
          where id = (select id from public.wf_official_plans where venue_id = $1 and floor = $2 and id <> $3 and created_at < $4::timestamptz order by created_at desc limit 1)`,
        [venueId, rows[0].floor, id, rows[0].created_at]
      )
    }
    return true
  }
  const { rowCount } = await query(`update public.${TABLE[kind]} set removed_at = now() where venue_id = $1 and id = $2 and removed_at is null`, [venueId, id])
  return (rowCount ?? 0) > 0
}

export async function undoAll(venueId: string): Promise<number> {
  let n = 0
  for (const t of Object.values(TABLE)) {
    const { rowCount } = await query(`update public.${t} set removed_at = now() where venue_id = $1 and removed_at is null`, [venueId])
    n += rowCount ?? 0
  }
  return n
}

export async function editCounts(venueIds: string[]): Promise<Record<string, number>> {
  if (!venueIds.length) return {}
  const { rows } = await query<{ venue_id: string; n: number }>(
    `select venue_id, count(*)::int as n from (
       select venue_id from public.wf_official_places where removed_at is null and venue_id = any($1::text[])
       union all select venue_id from public.wf_official_plans where removed_at is null and venue_id = any($1::text[])
       union all select venue_id from public.wf_official_trails where removed_at is null and venue_id = any($1::text[])
       union all select venue_id from public.wf_official_areas where removed_at is null and venue_id = any($1::text[])
     ) e group by venue_id`,
    [venueIds]
  )
  return Object.fromEntries(rows.map((r) => [r.venue_id, r.n]))
}
