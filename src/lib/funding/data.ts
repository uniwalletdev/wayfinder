import "server-only"
import { query, transaction } from "../db"
import { PROFILE_FIELDS, profileAnswers } from "./profile"
import type { Application } from "./applications"

// Reads and writes for /admin/funding. docs/funding.md.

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

export interface ApplicationRow extends Application {
  id: string
}

// In the order of the tracker: the order things were added.
export async function listApplications(): Promise<{ rows: ApplicationRow[]; loadedAt: string | null }> {
  const { rows } = await query<{ id: string; name: string; contact: string | null; email: string | null; channel: string | null; status: string; applied_on: string | null; notes: string | null; loaded_at: Date }>(
    `select id::text, name, contact, email, channel, status, to_char(applied_on, 'YYYY-MM-DD') as applied_on, notes, loaded_at
       from public.wf_funding_applications order by position, id`
  )
  return {
    rows: rows.map((r) => ({ id: r.id, name: r.name, contact: r.contact, email: r.email, channel: r.channel, status: r.status, appliedOn: r.applied_on, notes: r.notes })),
    loadedAt: rows[0]?.loaded_at.toISOString() ?? null,
  }
}

export async function countApplications(): Promise<number> {
  const { rows } = await query<{ n: number }>("select count(*)::int as n from public.wf_funding_applications")
  return rows[0]?.n ?? 0
}

// Replaces the whole list, so a failure leaves the old one. The lock makes two
// loads at once take turns; without it both could add their rows.
export async function replaceApplications(rows: Application[], by: string): Promise<void> {
  await transaction(async (db) => {
    await db.query("lock table public.wf_funding_applications in share row exclusive mode")
    await db.query("delete from public.wf_funding_applications")
    await db.query(
      `insert into public.wf_funding_applications (position, name, contact, email, channel, status, applied_on, notes, loaded_by)
       select r.position, r.name, r.contact, r.email, r.channel, r.status, r.applied_on, r.notes, $2
         from jsonb_to_recordset($1::jsonb) as r(position int, name text, contact text, email text, channel text, status text, applied_on date, notes text)`,
      [JSON.stringify(rows.map((r, position) => ({ position, name: r.name, contact: r.contact, email: r.email, channel: r.channel, status: r.status, applied_on: r.appliedOn, notes: r.notes }))), by]
    )
  })
}

// Takes the turn to read the tracker, unless someone took it in the last
// `seconds`. Shared by every server, so opening the page twice reads it once.
export async function claimSync(seconds: number): Promise<boolean> {
  const { rowCount } = await query(
    `insert into public.wf_funding_sync (id, started_at) values (1, now())
     on conflict (id) do update set started_at = excluded.started_at
     where public.wf_funding_sync.started_at <= now() - make_interval(secs => $1)`,
    [seconds]
  )
  return !!rowCount
}

// checked_at moves only when the tracker was read.
export async function finishSync(problem: string | null): Promise<void> {
  await query("update public.wf_funding_sync set problem = $1, checked_at = case when $1::text is null then now() else checked_at end where id = 1", [problem])
}

export async function syncState(): Promise<{ checkedAt: string | null; problem: string | null }> {
  const { rows } = await query<{ checked_at: Date | null; problem: string | null }>("select checked_at, problem from public.wf_funding_sync where id = 1")
  return { checkedAt: rows[0]?.checked_at?.toISOString() ?? null, problem: rows[0]?.problem ?? null }
}
