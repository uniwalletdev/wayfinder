import "server-only"
import { query } from "../db"
import { PROFILE_FIELDS, profileAnswers } from "./profile"
import { OPEN_STATUSES, type Kind, type Status } from "./opportunities"

// Reads and writes for /admin/funding. The finder itself writes from
// scripts/funding/finder.mjs. docs/funding.md.

export interface FundingProfile {
  // The answer each question uses: an owner's own, else its starter text.
  answers: Record<string, string>
  // Which questions an owner has answered themselves.
  saved: string[]
  updatedAt: string | null
}

export async function getProfile(): Promise<FundingProfile> {
  const { rows } = await query<{ key: string; value: string; updated_at: Date }>("select key, value, updated_at from public.wf_funding_profile")
  const own: Record<string, string> = {}
  let latest: Date | null = null
  for (const r of rows) {
    own[r.key] = r.value
    if (!latest || r.updated_at > latest) latest = r.updated_at
  }
  return {
    answers: profileAnswers(own),
    saved: PROFILE_FIELDS.filter((f) => f.key in own).map((f) => f.key),
    updatedAt: latest ? latest.toISOString() : null,
  }
}

// Saves the answers given, leaving the others as they are. Returns the keys
// whose text changed.
export async function saveProfile(values: Record<string, string>, by: string): Promise<string[]> {
  const changed: string[] = []
  for (const [key, value] of Object.entries(values)) {
    const { rowCount } = await query(
      `insert into public.wf_funding_profile (key, value, updated_by) values ($1, $2, $3)
       on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()
       where public.wf_funding_profile.value is distinct from excluded.value`,
      [key, value, by]
    )
    if (rowCount) changed.push(key)
  }
  return changed
}

export interface OpportunityRow {
  id: string
  name: string
  url: string
  kind: Kind
  amount: string | null
  nextDate: string | null
  dateNote: string | null
  fit: number | null
  why: string | null
  draft: string | null
  status: Status
  foundAt: string
  updatedAt: string
}

interface DbRow {
  id: string
  name: string
  url: string
  kind: Kind
  amount: string | null
  next_date: string | null
  date_note: string | null
  fit: number | null
  why: string | null
  draft: string | null
  status: Status
  found_at: Date
  updated_at: Date
}

// Things still to act on first, soonest date first; then the rest, newest first.
export async function listOpportunities(): Promise<OpportunityRow[]> {
  const { rows } = await query<DbRow>(
    `select id, name, url, kind, amount, to_char(next_date, 'YYYY-MM-DD') as next_date, date_note, fit, why, draft, status, found_at, updated_at
       from public.wf_funding_opportunities
      order by (status = any($1::text[])) desc, next_date asc nulls last, found_at desc
      limit 500`,
    [OPEN_STATUSES]
  )
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    kind: r.kind,
    amount: r.amount,
    nextDate: r.next_date,
    dateNote: r.date_note,
    fit: r.fit,
    why: r.why,
    draft: r.draft,
    status: r.status,
    foundAt: r.found_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  }))
}

export async function getOpportunity(id: string): Promise<{ name: string; url: string; why: string | null; status: Status } | null> {
  const { rows } = await query<{ name: string; url: string; why: string | null; status: Status }>(
    "select name, url, why, status from public.wf_funding_opportunities where id = $1",
    [id]
  )
  return rows[0] ?? null
}

// Answers written for a funder's real questions replace the row's draft. A
// row still New becomes "Draft ready for you"; any other status stays.
export async function saveDraft(id: string, draft: string, by: string): Promise<void> {
  await query(
    `update public.wf_funding_opportunities
        set draft = $2, status = case when status = 'new' then 'ready' else status end, updated_by = $3, updated_at = now()
      where id = $1`,
    [id, draft.slice(0, 20_000), by]
  )
}

export async function setOpportunityStatus(id: string, status: Status, by: string): Promise<{ name: string } | null> {
  const { rows } = await query<{ name: string }>(
    "update public.wf_funding_opportunities set status = $2, updated_by = $3, updated_at = now() where id = $1 returning name",
    [id, status, by]
  )
  return rows[0] ?? null
}

export async function lastFinderRun(): Promise<string | null> {
  const { rows } = await query<{ at: Date | null }>("select max(created_at) as at from public.backoffice_audit where action = 'funding.finder_run'")
  return rows[0]?.at ? rows[0].at.toISOString() : null
}

// The last time someone pressed Run now, and the run it started.
export async function lastManualRun(): Promise<{ at: string; sessionUrl: string | null } | null> {
  const { rows } = await query<{ created_at: Date; detail: { sessionUrl?: unknown } }>(
    "select created_at, detail from public.backoffice_audit where action = 'funding.run' order by created_at desc limit 1"
  )
  const r = rows[0]
  if (!r) return null
  return { at: r.created_at.toISOString(), sessionUrl: typeof r.detail?.sessionUrl === "string" ? r.detail.sessionUrl : null }
}
