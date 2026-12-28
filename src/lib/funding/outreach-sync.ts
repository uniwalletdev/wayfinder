import "server-only"
import { query } from "../db"
import { googleToken, type ServiceAccount } from "../backoffice/stores"
import { SHEET_ID, SHEET_TAB, SYNC_EVERY_MINUTES, parseSheet, sheetFailure, statusGroup, type Group, type OutreachRow } from "./outreach"

// Copies the investor outreach sheet into public.funding_outreach, and reads it
// back for /admin/funding. Rows are added and updated, never deleted.
// docs/funding.md.

export const OUTREACH_NOT_SET_UP = "Add GOOGLE_SERVICE_ACCOUNT_JSON in Vercel, and share the sheet with that service account (docs/funding.md)."

export type SyncResult = { status: "synced"; rows: number; changed: number } | { status: "not_due" } | { status: "not_set_up" } | { status: "failed"; reason: string }

// Problems whose message is written for the person reading the page.
class SyncProblem extends Error {}

const serviceAccountJson = () => process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim() || ""
export const outreachConfigured = () => !!serviceAccountJson()

function serviceAccount(): ServiceAccount {
  let sa: Partial<ServiceAccount> | null = null
  try {
    sa = JSON.parse(serviceAccountJson())
  } catch {
    /* reported below, without the value */
  }
  if (typeof sa?.client_email !== "string" || typeof sa.private_key !== "string") {
    throw new SyncProblem("GOOGLE_SERVICE_ACCOUNT_JSON is not a service account key. Paste the whole JSON key file.")
  }
  return sa as ServiceAccount
}

async function readSheet(): Promise<OutreachRow[]> {
  const sa = serviceAccount()
  let token: string
  try {
    token = await googleToken(sa, "https://www.googleapis.com/auth/spreadsheets.readonly")
  } catch (err) {
    console.warn("Investor outreach: Google sign-in failed:", err instanceof Error ? err.message : err)
    throw new SyncProblem("Google did not accept the service account key. If it was deleted, make a new one and update GOOGLE_SERVICE_ACCOUNT_JSON.")
  }
  const params = new URLSearchParams({ majorDimension: "ROWS", valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" })
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(`${SHEET_TAB}!A:G`)}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new SyncProblem(sheetFailure(res.status, await res.text().catch(() => ""), sa.client_email))
  const parsed = parseSheet(((await res.json()) as { values?: unknown }).values)
  if (!parsed.ok) throw new SyncProblem(parsed.reason)
  return parsed.rows
}

// One statement, so a sync is saved whole or not at all. Rows that have not
// changed are left alone, which keeps updated_at meaning "last changed".
async function saveRows(rows: OutreachRow[]): Promise<number> {
  const { rowCount } = await query(
    `insert into public.funding_outreach as t (fund, contact, email, channel, status, date, notes, status_group)
     select fund, contact, email, channel, status, date, notes, "statusGroup"
       from jsonb_to_recordset($1::jsonb) as r(fund text, contact text, email text, channel text, status text, date date, notes text, "statusGroup" text)
     on conflict (fund, channel) do update
       set contact = excluded.contact, email = excluded.email, status = excluded.status, date = excluded.date,
           notes = excluded.notes, status_group = excluded.status_group, updated_at = now()
     where (t.contact, t.email, t.status, t.date, t.notes, t.status_group)
           is distinct from (excluded.contact, excluded.email, excluded.status, excluded.date, excluded.notes, excluded.status_group)`,
    [JSON.stringify(rows)]
  )
  return rowCount ?? 0
}

// Claims the next sync. Every server shares the one row, so two that find it
// due at the same moment do not both read the sheet. Half a minute of slack
// keeps a 10-minute schedule from skipping every other turn.
async function claim(force: boolean): Promise<boolean> {
  const { rowCount } = await query(
    `insert into public.funding_outreach_sync as s (id, attempted_at) values (1, now())
     on conflict (id) do update set attempted_at = now()
     where $1::boolean or s.attempted_at is null or s.attempted_at < now() - make_interval(secs => $2)`,
    [force, SYNC_EVERY_MINUTES * 60 - 30]
  )
  return !!rowCount
}

// Never throws: a failure is logged, kept for the page to show, and returned.
export async function syncOutreach({ force = false }: { force?: boolean } = {}): Promise<SyncResult> {
  if (!outreachConfigured()) return { status: "not_set_up" }
  try {
    if (!(await claim(force))) return { status: "not_due" }
    const rows = await readSheet()
    const changed = await saveRows(rows)
    await query("update public.funding_outreach_sync set synced_at = now(), row_count = $1, error = null where id = 1", [rows.length])
    return { status: "synced", rows: rows.length, changed }
  } catch (err) {
    console.error("Investor outreach sync failed:", err instanceof Error ? err.message : err)
    const reason = err instanceof SyncProblem ? err.message : "The sync did not finish. The next one will try again."
    await query("update public.funding_outreach_sync set error = $1 where id = 1", [reason]).catch(() => {})
    return { status: "failed", reason }
  }
}

// The list loaded by hand before the sheet was connected, shown until the
// first sync so the page is never empty in between.
async function loadedByHand(): Promise<OutreachData["rows"]> {
  const { rows } = await query<Omit<OutreachRow, "statusGroup"> & { loaded_at: Date }>(
    `select distinct on (name, coalesce(channel, '')) name as fund, coalesce(contact, '') as contact, coalesce(email, '') as email,
            coalesce(channel, '') as channel, status, to_char(applied_on, 'YYYY-MM-DD') as date, coalesce(notes, '') as notes, loaded_at
       from public.wf_funding_applications
      order by name, coalesce(channel, ''), position desc`
  )
  return rows
    .map(({ loaded_at, ...r }) => ({ ...r, statusGroup: statusGroup(r.status), updatedAt: loaded_at.toISOString() }))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
}

export interface OutreachData {
  rows: (OutreachRow & { updatedAt: string })[]
  sync: { ready: boolean; problem: string | null; lastSynced: string | null }
}

export async function getOutreach(): Promise<OutreachData> {
  const [list, state] = await Promise.all([
    query<{ fund: string; contact: string; email: string; channel: string; status: string; date: string | null; notes: string; status_group: Group; updated_at: Date }>(
      `select fund, contact, email, channel, status, to_char(date, 'YYYY-MM-DD') as date, notes, status_group, updated_at
         from public.funding_outreach
        order by public.funding_outreach.date desc nulls last, updated_at desc, fund`
    ),
    query<{ synced_at: Date | null; error: string | null }>("select synced_at, error from public.funding_outreach_sync where id = 1"),
  ])
  const ready = outreachConfigured()
  const lastSynced = state.rows[0]?.synced_at?.toISOString() ?? null
  return {
    rows: !lastSynced ? await loadedByHand() : list.rows.map(({ status_group, updated_at, ...r }) => ({ ...r, statusGroup: status_group, updatedAt: updated_at.toISOString() })),
    sync: { ready, problem: ready ? (state.rows[0]?.error ?? null) : OUTREACH_NOT_SET_UP, lastSynced },
  }
}
