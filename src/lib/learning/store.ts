import "server-only"
import { query } from "../db"
import { SIGNAL_RETENTION_DAYS } from "../retention"
import { VENUE_LOADERS, MAPPED_VENUE_SUMMARIES } from "../venues/catalog-data"
import { getEdits, addAreas, undoEdit } from "../billing/map-edits"
import type { Coordinates, RestrictedArea, SurveyTrail } from "../types"
import { aggregate, publicLayer, type LearnedLayer, type SignalRow, type Suggestion, type VenueContext } from "./aggregate"
import { notesKey } from "./notes"
import { pickTotals, rankPicks, type PickRow, type Popular } from "./picks"
import { recentNotes, suggestFromNotes } from "./ai-notes"

// Where what the map learns is kept and served (src/lib/learning/aggregate.ts
// does the learning). Tables (SCHEMA_DDL in src/lib/db.ts,
// db/migrations/0012_learning.sql):
//
//   wf_learned_layers     one row per venue: the latest layer, rebuilt nightly
//   wf_learned_decisions  what a person decided about a suggestion. Approving
//                         an area or a corridor puts it on the map for
//                         everyone, through the venue's learned layer; a
//                         decided suggestion is never offered again.

const NAMES = new Map(MAPPED_VENUE_SUMMARIES.map((v) => [v.id, v.name]))

export interface Decision {
  id: string
  venueId: string
  suggestionId: string
  decision: "approved" | "rejected"
  // What approving put on the map, if anything.
  area: RestrictedArea | null
  trail: SurveyTrail | null
  by: string
  at: string
}

async function decisions(venueId?: string): Promise<Decision[]> {
  const { rows } = await query<{ id: string; venue_id: string; suggestion_id: string; decision: "approved" | "rejected"; area: RestrictedArea | null; trail: SurveyTrail | null; decided_by: string; decided_at: string }>(
    `select id::text, venue_id, suggestion_id, decision, area, trail, decided_by, decided_at::text
       from public.wf_learned_decisions where removed_at is null ${venueId ? "and venue_id = $1" : ""} order by decided_at desc limit 2000`,
    venueId ? [venueId] : []
  )
  return rows.map((r) => ({ id: r.id, venueId: r.venue_id, suggestionId: r.suggestion_id, decision: r.decision, area: r.area, trail: r.trail, by: r.decided_by, at: r.decided_at }))
}

// What the learning needs to know about a venue beyond its signals: the map as
// shipped (bundled venues), the hospital's own edits, and what people have
// already confirmed.
async function contextFor(venueId: string, decided: Decision[]): Promise<VenueContext> {
  const trails: SurveyTrail[] = []
  const areas: RestrictedArea[] = []
  let waypoints: VenueContext["waypoints"] = []
  const loader = (VENUE_LOADERS as Record<string, (() => Promise<{ trails?: SurveyTrail[]; restrictedAreas?: RestrictedArea[]; waypoints: { id: string; name: string; coordinates: Coordinates; floor: number }[] }>) | undefined>)[venueId]
  if (loader) {
    const v = await loader()
    trails.push(...(v.trails ?? []))
    areas.push(...(v.restrictedAreas ?? []))
    waypoints = v.waypoints.map((w) => ({ id: w.id, name: w.name, coordinates: w.coordinates, floor: w.floor, type: (w as { type?: string }).type, staffOnly: (w as { staffOnly?: boolean }).staffOnly }))
  }
  const edits = await getEdits(venueId).catch(() => null)
  if (edits) {
    // The hospital's own word on who a place is for.
    for (const p of edits.places) {
      const w = p.baseId ? waypoints.find((x) => x.id === p.baseId) : undefined
      if (w && p.staffOnly != null) w.staffOnly = p.staffOnly
    }
    trails.push(...edits.trails)
    areas.push(...(edits.areas ?? []).map((a) => ({ id: a.id, floor: a.floor, polygon: a.polygon, kind: a.kind, ...(a.label ? { label: a.label } : {}) })))
  }
  for (const d of decided) {
    if (d.area) areas.push(d.area)
    if (d.trail) trails.push(d.trail)
  }
  const misses = await query<{ query: string; n: number; last: string }>(
    `select min(query) as query, count(*)::int as n, max(created_at)::text as last from public.search_misses
      where venue_key = $1 and resolved_at is null and created_at > now() - interval '30 days'
      group by lower(query) having count(*) >= 2`,
    [venueId]
  )
  return {
    trails,
    areas,
    waypoints,
    misses: misses.rows.map((m) => ({ query: m.query, count: m.n, lastSeen: Date.parse(m.last) })),
    decided: new Set(decided.map((d) => d.suggestionId)),
    picks: pickTotals(await picksFor(venueId, 60)),
  }
}

// Route starts to each place here, by audience, for the last `days` days.
async function picksFor(venueId: string, days: number): Promise<PickRow[]> {
  const { rows } = await query<{ waypoint_id: string; audience: "visitor" | "staff"; age: number; n: number }>(
    `select waypoint_id, audience, (current_date - day)::int as age, n from public.wf_place_picks
      where venue_key = $1 and day > current_date - $2::int`,
    [venueId, days]
  ).catch(() => ({ rows: [] as { waypoint_id: string; audience: "visitor" | "staff"; age: number; n: number }[] }))
  return rows.map((r) => ({ waypointId: r.waypoint_id, audience: r.audience, age: r.age, n: r.n }))
}

// Who a place is for, as confirmed in Map learning: "open-place:<id>" approved
// opens it to visitors, "staff-place:<id>" makes it staff only.
function placeAudience(confirmed: Decision[]): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const d of confirmed) {
    const m = d.suggestionId.match(/^(open-place|staff-place):(.+)$/)
    if (m) out[m[2]] = m[1] === "staff-place"
  }
  return out
}

// Rebuild every venue that has had signals, missed searches or notes about its
// map recently. Run nightly (.github/workflows/map-learning.yml).
export async function rebuildLearning(now: number = Date.now()): Promise<{ venues: number; zones: number; closures: number; suggestions: number; notesRead: number }> {
  const venues = await query<{ venue_key: string }>(
    `select venue_key from public.nav_signals where created_at > now() - ($1 || ' days')::interval
     union select venue_key from public.search_misses where created_at > now() - interval '30 days'
     union select venue_key from public.wf_place_picks where day > current_date - 60
     union select venue_id from public.feedback where venue_id is not null and resolved_at is null and created_at > now() - interval '30 days'
       and ((kind = 'support' and topic in ('route', 'map')) or (kind = 'report' and topic = 'misleading'))`,
    [String(SIGNAL_RETENTION_DAYS)]
  )
  const all = await decisions()
  const totals = { venues: 0, zones: 0, closures: 0, suggestions: 0, notesRead: 0 }
  for (const { venue_key: venueId } of venues.rows) {
    const rows = await query<{ device_id: string; kind: SignalRow["kind"]; floor: number; payload: Record<string, unknown>; at: string }>(
      `select device_id, kind, floor, payload, (extract(epoch from created_at) * 1000)::bigint::text as at
         from public.nav_signals where venue_key = $1 and created_at > now() - ($2 || ' days')::interval
         order by created_at limit 50000`,
      [venueId, String(SIGNAL_RETENTION_DAYS)]
    )
    const signals: SignalRow[] = rows.rows.map((r) => ({ device: r.device_id, kind: r.kind, floor: r.floor, payload: r.payload ?? {}, at: Number(r.at) }))
    const ctx = await contextFor(venueId, all.filter((d) => d.venueId === venueId))
    const layer = aggregate(venueId, signals, ctx, now)

    // What visitors wrote, read by Claude only when there is something new.
    const notes = await recentNotes(venueId).catch(() => [])
    if (notes.length) {
      const key = notesKey(notes)
      const before = (await storedLayer(venueId))?.aiNotes
      let ai: Suggestion[]
      if (before?.key === key) {
        ai = before.suggestions
        layer.aiNotes = before
      } else {
        const read = await suggestFromNotes(NAMES.get(venueId) ?? venueId, (ctx.waypoints ?? []).map((w) => w.name), notes)
        if (read) {
          ai = read
          totals.notesRead += notes.length
          layer.aiNotes = { key, suggestions: ai }
        } else {
          // Not read (no key, or the call failed): keep what earlier notes
          // gave, and read these the next night.
          ai = before?.suggestions ?? []
          if (before) layer.aiNotes = before
        }
      }
      layer.suggestions.push(...ai.filter((s) => !ctx.decided?.has(s.id)))
    }

    await query(
      `insert into public.wf_learned_layers (venue_id, layer, generated_at) values ($1, $2::jsonb, now())
       on conflict (venue_id) do update set layer = excluded.layer, generated_at = excluded.generated_at`,
      [venueId, JSON.stringify(layer)]
    )
    totals.venues++
    totals.zones += layer.zones.length
    totals.closures += layer.closures.length
    totals.suggestions += layer.suggestions.length
  }
  return totals
}

async function storedLayer(venueId: string): Promise<LearnedLayer | null> {
  const { rows } = await query<{ layer: LearnedLayer }>("select layer from public.wf_learned_layers where venue_id = $1", [venueId])
  return rows[0]?.layer ?? null
}

// What a phone routes with: preferences, closures in force, and what people
// confirmed. No suggestions, no counts.
export async function layerForRouting(venueId: string): Promise<{
  zones: ReturnType<typeof publicLayer>["zones"]
  areas: RestrictedArea[]
  trails: SurveyTrail[]
  generatedAt: string | null
  // The places each audience goes to most (quick buttons), and who places are
  // for as confirmed here (waypoint id → staff only).
  popular: Popular
  staffOnly: Record<string, boolean>
}> {
  const [layer, decided, picks] = await Promise.all([storedLayer(venueId), decisions(venueId), picksFor(venueId, 90)])
  const confirmed = decided.filter((d) => d.decision === "approved")
  const areas = confirmed.flatMap((d) => (d.area ? [d.area] : []))
  const trails = confirmed.flatMap((d) => (d.trail ? [d.trail] : []))
  const popular = rankPicks(picks)
  const staffOnly = placeAudience(confirmed)
  if (!layer) return { zones: [], areas, trails, generatedAt: null, popular, staffOnly }
  const pub = publicLayer(layer, areas)
  return { zones: pub.zones, areas: pub.areas, trails, generatedAt: pub.generatedAt, popular, staffOnly }
}

export interface QueueItem extends Suggestion {
  venueId: string
  venueName: string
}

// The review queue: every open suggestion, most confident first. One venue's
// when `venueId` is given (a hospital's own map manager).
export async function suggestionQueue(venueId?: string): Promise<{ items: QueueItem[]; confirmed: Decision[] }> {
  const { rows } = await query<{ venue_id: string; layer: LearnedLayer }>(
    `select venue_id, layer from public.wf_learned_layers ${venueId ? "where venue_id = $1" : ""}`,
    venueId ? [venueId] : []
  )
  const decided = await decisions(venueId)
  const done = new Set(decided.map((d) => `${d.venueId}|${d.suggestionId}`))
  const items = rows
    .flatMap((r) => (r.layer.suggestions ?? []).map((s) => ({ ...s, venueId: r.venue_id, venueName: NAMES.get(r.venue_id) ?? r.venue_id })))
    .filter((s) => !done.has(`${s.venueId}|${s.id}`))
    .sort((a, b) => b.confidence - a.confidence || b.devices - a.devices)
  return { items, confirmed: decided.filter((d) => d.decision === "approved" && (d.area || d.trail)) }
}

// A person's decision on a suggestion. Approving a staff-only or closed area,
// or a missing corridor, puts it on the map for everyone; approving "open
// again" takes the area off where it was the hospital's or confirmed here.
// Pins and missing places are recorded and left for whoever keeps the map's
// data to fix. Returns what it did, in words.
export async function decide(venueId: string, suggestionId: string, decision: "approved" | "rejected", by: string): Promise<{ done: string } | { error: "no_such_suggestion" }> {
  const layer = await storedLayer(venueId)
  const s = layer?.suggestions.find((x) => x.id === suggestionId)
  if (!layer || !s) return { error: "no_such_suggestion" }
  let area: RestrictedArea | null = null
  let trail: SurveyTrail | null = null
  let done = decision === "rejected" ? "Dismissed: it will not be suggested again." : "Recorded."
  if (decision === "approved") {
    if ((s.kind === "staff-area" || s.kind === "closed-area") && s.polygon && s.floor != null) {
      area = { id: `confirmed:${s.id}`, floor: s.floor, polygon: s.polygon, kind: s.kind === "staff-area" ? "staff" : "closed", label: s.kind === "staff-area" ? "staff only, from reports" : "closed, from reports", source: "learned" }
      done = s.kind === "staff-area" ? "Marked staff only: visitors are routed round it now." : "Marked closed: everyone is routed round it now."
    } else if (s.kind === "new-corridor" && s.path && s.path.length >= 2 && s.floor != null) {
      trail = { id: `confirmed:${s.id}`, floor: s.floor, points: s.path }
      done = "Added to the corridors routes follow."
    } else if (s.kind === "open-again" && s.areaId) {
      if (s.areaId.startsWith("confirmed:")) {
        await query("update public.wf_learned_decisions set removed_at = now() where venue_id = $1 and area->>'id' = $2 and removed_at is null", [venueId, s.areaId])
        done = "Taken off: routes use it again."
      } else if (await undoEdit(venueId, "area", s.areaId).catch(() => false)) {
        done = "Taken off the hospital’s map: routes use it again."
      } else {
        done = "Recorded. The area comes from the hospital’s published map: change it in the map’s data."
      }
    } else if (s.kind === "open-place") {
      done = "Opened to visitors: they can find it in search now."
    } else if (s.kind === "staff-place") {
      done = "Marked staff only: visitors are not shown it now."
    } else if (s.kind === "move-pin" || s.kind === "missing-place" || s.kind === "ai-note") {
      done = "Recorded. Fix it in the map’s data, or the hospital can in its Official map."
    }
  }
  await query(
    `insert into public.wf_learned_decisions (venue_id, suggestion_id, decision, area, trail, decided_by)
     values ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [venueId, suggestionId, decision, area ? JSON.stringify(area) : null, trail ? JSON.stringify(trail) : null, by]
  )
  // Off the queue at once, not at the next rebuild.
  layer.suggestions = layer.suggestions.filter((x) => x.id !== suggestionId)
  await query("update public.wf_learned_layers set layer = $2::jsonb where venue_id = $1", [venueId, JSON.stringify(layer)])
  return { done }
}

// Undo something approved: the area or corridor comes off the map.
export async function undoDecision(id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false
  const { rowCount } = await query("update public.wf_learned_decisions set removed_at = now() where id = $1 and removed_at is null", [id])
  return (rowCount ?? 0) > 0
}

// A hospital's map manager approving an area for their own map: it goes on
// their Official map rather than the learned layer, so they can see and undo
// it with their other edits.
export async function approveIntoOfficial(venueId: string, suggestionId: string, by: string): Promise<{ done: string } | { error: "no_such_suggestion" }> {
  const layer = await storedLayer(venueId)
  const s = layer?.suggestions.find((x) => x.id === suggestionId)
  if (!layer || !s) return { error: "no_such_suggestion" }
  if ((s.kind === "staff-area" || s.kind === "closed-area") && s.polygon && s.floor != null) {
    await addAreas(venueId, [{ floor: s.floor, polygon: s.polygon, kind: s.kind === "staff-area" ? "staff" : "closed", label: null }], by)
    await query(
      `insert into public.wf_learned_decisions (venue_id, suggestion_id, decision, decided_by) values ($1, $2, 'approved', $3)`,
      [venueId, suggestionId, by]
    )
    layer.suggestions = layer.suggestions.filter((x) => x.id !== suggestionId)
    await query("update public.wf_learned_layers set layer = $2::jsonb where venue_id = $1", [venueId, JSON.stringify(layer)])
    return { done: s.kind === "staff-area" ? "Marked staff only on your map." : "Marked closed on your map." }
  }
  return decide(venueId, suggestionId, "approved", by)
}

// Whether the maps are learning, for the top of Map learning in the back
// office: when they last learned, what evidence has come in, and what routes
// avoid because of it. Counts only: no device ids.
export interface LearningStatus {
  // When the last rebuild wrote a layer; null if none ever has.
  lastLearned: string | null
  venuesLearned: number
  // In force from the last rebuild: spots routes go round, and closures.
  zones: number
  closures: number
  // Evidence in the last 30 days.
  signals30: number
  phones30: number
  lastSignal: string | null
  searches30: number
  // Signals that arrived after the last rebuild, waiting to be learned from.
  waiting: number
}

export async function learningStatus(): Promise<LearningStatus> {
  const [layers, signals, searches] = await Promise.all([
    query<{ last: Date | null; venues: number; zones: number; closures: number }>(
      `select max(generated_at) as last, count(*)::int as venues,
              coalesce(sum(jsonb_array_length(coalesce(layer->'zones', '[]'::jsonb))), 0)::int as zones,
              coalesce(sum(jsonb_array_length(coalesce(layer->'closures', '[]'::jsonb))), 0)::int as closures
         from public.wf_learned_layers`
    ),
    query<{ n: number; phones: number; last: Date | null }>(
      `select count(*)::int as n, count(distinct device_id)::int as phones, max(created_at) as last
         from public.nav_signals where created_at > now() - interval '30 days'`
    ),
    query<{ n: number }>("select count(*)::int as n from public.search_misses where created_at > now() - interval '30 days'"),
  ])
  const l = layers.rows[0]
  const last = l?.last ?? null
  const waiting = await query<{ n: number }>(
    "select count(*)::int as n from public.nav_signals where created_at > coalesce($1::timestamptz, '-infinity'::timestamptz)",
    [last]
  )
  const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null)
  return {
    lastLearned: iso(last),
    venuesLearned: l?.venues ?? 0,
    zones: l?.zones ?? 0,
    closures: l?.closures ?? 0,
    signals30: signals.rows[0]?.n ?? 0,
    phones30: signals.rows[0]?.phones ?? 0,
    lastSignal: iso(signals.rows[0]?.last),
    searches30: searches.rows[0]?.n ?? 0,
    waiting: waiting.rows[0]?.n ?? 0,
  }
}
