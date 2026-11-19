import "server-only"
import { gunzipSync } from "node:zlib"
import { query } from "../db"
import { APP_STORE_ID } from "../store-links"
import { BUNDLE_ID } from "../app-stores"
import { dayOf } from "../usage"
import { parseAppleSales, decodePlayCsv, parsePlayInstalls, playBucketCandidates, recentMonths, type StoreRow } from "../store-reports"
import { ascCredentials, ascToken, googleToken, type ServiceAccount } from "./stores"

// Fetches the stores' download reports into public.store_stats for the
// Growth page, a few at a time, so the history fills in over successive syncs
// and each finished report is fetched once.
//
//   App Store   daily reports for this month and last (Apple keeps a year),
//               monthly reports for the eleven months before. Needs the App
//               Store Connect key and APPLE_VENDOR_NUMBER.
//   Google Play the installs files for the last thirteen months, from Play's
//               Cloud Storage bucket. Needs PLAY_SERVICE_ACCOUNT_JSON with
//               access to reports, and PLAY_REPORTS_BUCKET if the bucket is
//               not the one named after PLAY_DEVELOPER_ID.

export const APPLE_VENDOR_NUMBER = process.env.APPLE_VENDOR_NUMBER?.trim() || "94854599"
export const PLAY_DEVELOPER_ID = process.env.PLAY_DEVELOPER_ID?.trim() || "6681285532376495998"

const SYNC_EVERY_MS = 6 * 60 * 60_000
const MAX_APPLE_REQUESTS = 30
const RECHECK_DAYS = 7
const TIMEOUT_MS = 15_000

export interface SyncStatus {
  source: string
  fetchedAt: string | null
  ok: boolean
  note: string | null
}

async function fetched(source: string): Promise<boolean> {
  const { rowCount } = await query("select 1 from public.store_stats_fetched where source = $1 and ok", [source])
  return !!rowCount
}

async function mark(source: string, ok: boolean, note: string | null = null) {
  await query(
    `insert into public.store_stats_fetched (source, fetched_at, ok, note) values ($1, now(), $2, $3)
     on conflict (source) do update set fetched_at = now(), ok = excluded.ok, note = excluded.note`,
    [source, ok, note?.slice(0, 300) ?? null],
  )
}

async function save(store: "app_store" | "google_play", granularity: "day" | "month", rows: StoreRow[], replace?: { from: string; to: string }) {
  if (replace) {
    await query("delete from public.store_stats where store = $1 and granularity = $2 and period between $3 and $4", [store, granularity, replace.from, replace.to])
  }
  for (const r of rows) {
    await query(
      `insert into public.store_stats (period, granularity, store, metric, country, value) values ($1, $2, $3, $4, $5, $6)
       on conflict (period, granularity, store, metric, country) do update set value = excluded.value`,
      [r.period, granularity, store, r.metric, r.country, r.value],
    )
  }
}

// ---- App Store ---------------------------------------------------------------

class AppleError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

async function appleReport(token: string, frequency: "DAILY" | "MONTHLY", reportDate: string): Promise<string | null> {
  const params = new URLSearchParams({
    "filter[frequency]": frequency,
    "filter[reportType]": "SALES",
    "filter[reportSubType]": "SUMMARY",
    "filter[vendorNumber]": APPLE_VENDOR_NUMBER,
    "filter[reportDate]": reportDate,
    "filter[version]": "1_1",
  })
  const res = await fetch(`https://api.appstoreconnect.apple.com/v1/salesReports?${params}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/a-gzip" },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  // Apple answers 404 for a day with no downloads, and for a report not ready yet.
  if (res.status === 404) return null
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    let detail = body.slice(0, 160)
    try {
      const e = (JSON.parse(body) as { errors?: { title?: string; detail?: string }[] }).errors?.[0]
      if (e) detail = [e.title, e.detail].filter(Boolean).join(": ")
    } catch {
      /* not JSON */
    }
    throw new AppleError(res.status, `Apple ${res.status} for ${frequency.toLowerCase()} ${reportDate}: ${detail}`)
  }
  return gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8")
}

async function syncApple(today: string): Promise<string> {
  const creds = ascCredentials()
  if (!creds) return "not connected: set the App Store Connect key"
  const token = ascToken(creds.keyId, creds.issuer, creds.p8)
  const thisMonth = new Date(`${today.slice(0, 7)}-01T00:00:00Z`)
  const fromDay = new Date(Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth() - 1, 1))
  let requests = 0
  let added = 0
  const problems: string[] = []

  // Once: days read as empty under the old two-day rule may have been read
  // before Apple's report was ready. Forget those so they are read again.
  if (!(await fetched("apple:recheck:1"))) {
    await query(
      `delete from public.store_stats_fetched f
        where f.source like 'apple:day:%'
          and not exists (select 1 from public.store_stats s where s.store = 'app_store' and s.granularity = 'day' and s.period = substr(f.source, 11)::date)`,
    )
    await mark("apple:recheck:1", true)
  }

  // Daily: from the first of last month to yesterday. A report is usually
  // ready the morning after, but Apple is sometimes days late and revises
  // recent days: so the last week is read again on every sync, and only an
  // older day, once read, is left alone.
  for (let d = new Date(fromDay); dayOf(d) < today && requests < MAX_APPLE_REQUESTS; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = dayOf(d)
    const source = `apple:day:${day}`
    const recent = (Date.parse(today) - Date.parse(day)) / 86_400_000 <= RECHECK_DAYS
    if (!recent && (await fetched(source))) continue
    requests++
    let tsv: string | null
    try {
      tsv = await appleReport(token, "DAILY", day)
    } catch (err) {
      // Apple's days run on Pacific time: yesterday here can still be today
      // there, and Apple refuses a day it has not finished (400). A bad day
      // is noted and the rest are still read.
      if (err instanceof AppleError && err.status === 400) {
        if ((Date.parse(today) - Date.parse(day)) / 86_400_000 > 2) {
          problems.push(err.message)
          await mark(source, true, err.message)
        }
        continue
      }
      throw err
    }
    const old = (Date.parse(today) - Date.parse(day)) / 86_400_000 >= 2
    if (tsv === null && !old) continue
    const rows = tsv ? parseAppleSales(tsv, APP_STORE_ID) : []
    await save("app_store", "day", rows, { from: day, to: day })
    await mark(source, true)
    added += rows.length
  }

  // Monthly: the eleven months before last month.
  for (const ym of recentMonths(dayOf(fromDay), 12).slice(0, 11)) {
    if (requests >= MAX_APPLE_REQUESTS) break
    const month = `${ym.slice(0, 4)}-${ym.slice(4)}`
    const source = `apple:month:${month}`
    if (await fetched(source)) continue
    requests++
    let tsv: string | null
    try {
      tsv = await appleReport(token, "MONTHLY", month)
    } catch (err) {
      // A month before the app was on sale, or not yet available: noted, the rest still read.
      if (err instanceof AppleError && err.status === 400) {
        problems.push(err.message)
        await mark(source, true, err.message)
        continue
      }
      throw err
    }
    const rows = tsv ? parseAppleSales(tsv, APP_STORE_ID, true) : []
    await save("app_store", "month", rows, { from: `${month}-01`, to: `${month}-01` })
    await mark(source, true)
    added += rows.length
  }
  return `${requests} reports read, ${added} rows${problems.length ? ` · ${problems.length} refused, e.g. ${problems[0]}` : ""}`
}

// ---- Google Play -------------------------------------------------------------

async function syncPlay(today: string): Promise<string> {
  const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) return "not connected: set PLAY_SERVICE_ACCOUNT_JSON"
  const sa = JSON.parse(raw) as ServiceAccount
  const token = await googleToken(sa, "https://www.googleapis.com/auth/devstorage.read_only")
  const auth = { Authorization: `Bearer ${token}` }

  // Find the bucket that holds this app's installs files.
  let bucket: string | null = null
  let names: string[] = []
  let lastError = ""
  for (const b of playBucketCandidates(process.env.PLAY_REPORTS_BUCKET, PLAY_DEVELOPER_ID)) {
    const res = await fetch(`https://storage.googleapis.com/storage/v1/b/${b}/o?prefix=${encodeURIComponent(`stats/installs/installs_${BUNDLE_ID}_`)}`, {
      headers: auth,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.ok) {
      bucket = b
      names = (((await res.json()) as { items?: { name: string }[] }).items ?? []).map((i) => i.name)
      break
    }
    lastError = `${b}: ${res.status}`
  }
  if (!bucket) throw new Error(`No reports bucket readable (${lastError}). Give the service account "View app information and download bulk reports" in Play Console, or set PLAY_REPORTS_BUCKET.`)

  const months = recentMonths(today, 13)
  const current = months.slice(-2) // this month and last are still being written
  let read = 0
  for (const ym of months) {
    const source = `play:month:${ym}`
    if (!current.includes(ym) && (await fetched(source))) continue
    const byCountry = names.find((n) => n.endsWith(`_${ym}_country.csv`))
    const overview = names.find((n) => n.endsWith(`_${ym}_overview.csv`))
    const name = byCountry ?? overview
    if (!name) continue
    const res = await fetch(`https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(name)}?alt=media`, {
      headers: auth,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`${name}: ${res.status}`)
    const rows = parsePlayInstalls(decodePlayCsv(new Uint8Array(await res.arrayBuffer())))
    const first = `${ym.slice(0, 4)}-${ym.slice(4)}-01`
    const last = dayOf(new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(4)), 0)))
    await save("google_play", "day", rows, { from: first, to: last })
    await mark(source, true)
    read++
  }
  return `${read} monthly files read from ${bucket}`
}

// ---- both --------------------------------------------------------------------

let running: Promise<void> | null = null

export async function syncStoreStats(force = false): Promise<void> {
  if (running) return running
  running = (async () => {
    if (!force) {
      const { rows } = await query<{ at: string }>("select fetched_at::text as at from public.store_stats_fetched where source = 'sync'")
      if (rows[0] && Date.now() - Date.parse(rows[0].at) < SYNC_EVERY_MS) return
    }
    await mark("sync", true)
    const today = dayOf(new Date())
    for (const [source, run] of [
      ["app_store", syncApple],
      ["google_play", syncPlay],
    ] as const) {
      try {
        await mark(source, true, await run(today))
      } catch (err) {
        await mark(source, false, err instanceof Error ? err.message : String(err))
      }
    }
  })().finally(() => {
    running = null
  })
  return running
}

export async function syncStatus(): Promise<SyncStatus[]> {
  const { rows } = await query<{ source: string; at: string; ok: boolean; note: string | null }>(
    "select source, fetched_at::text as at, ok, note from public.store_stats_fetched where source in ('sync', 'app_store', 'google_play')",
  )
  return rows.map((r) => ({ source: r.source, fetchedAt: r.at, ok: r.ok, note: r.note }))
}
