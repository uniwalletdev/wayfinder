import "server-only"
import { query } from "../db"
import { SEED_VENUES } from "../venues"
import { hasHospitalPage } from "../hospital-pages"
import { tableExists } from "./data"
import { aiSummary } from "../ai-counts"

// The numbers on the back office's Growth page: downloads from the stores
// (public.store_stats), use counted by Findway itself (public.usage_counts,
// public.usage_cohorts) and what Findway covers. Each period is compared with
// the one before it.

export interface Growth {
  since: { usage: string | null; stores: string | null }
  headline: {
    downloads30: number
    downloadsPrev30: number
    downloadsAllTime: number
    activeUsersMonth: number
    activeUsersPrevMonth: number
    arrivals30: number
    arrivalsPrev30: number
    routesStarted30: number
    webVisitors30: number
    webVisitorsPrev30: number
    aiVisits30: number
    aiQuestions30: number
    androidActiveDevices: number | null
  }
  monthly: { month: string; iosDownloads: number; androidDownloads: number; activeUsers: number; webVisitors: number; routesStarted: number; arrivals: number }[]
  daily: { day: string; ios: number; android: number; web: number }[]
  funnel30: { metric: string; count: number }[]
  retention: { cohort: string; size: number; weeks: number[] }[]
  countries: { country: string; downloads: number; activeDays: number }[]
  coverage: { mappedHospitals: number; directoryHospitals: number; countries: number }
}

const int = (v: unknown) => Number(v ?? 0) || 0

export async function growth(): Promise<Growth> {
  const [stores, usage, ai] = await Promise.all([storeNumbers(), usageNumbers(), aiSummary(30)])
  const world = (await tableExists("world_countries"))
    ? (await query<{ countries: number; hospitals: number }>("select count(*)::int as countries, coalesce(sum(hospitals),0)::int as hospitals from public.world_countries")).rows[0]
    : { countries: 0, hospitals: 0 }

  // One row per month for the last twelve months.
  const months: string[] = []
  const now = new Date()
  for (let k = 11; k >= 0; k--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1))
    months.push(d.toISOString().slice(0, 10))
  }
  const monthly = months.map((month) => ({
    month,
    iosDownloads: stores.byMonth.get(`${month}|app_store`) ?? 0,
    androidDownloads: stores.byMonth.get(`${month}|google_play`) ?? 0,
    activeUsers: usage.byMonth.get(`${month}|active_month`) ?? 0,
    webVisitors: usage.byMonth.get(`${month}|web_visitor`) ?? 0,
    routesStarted: usage.byMonth.get(`${month}|route_start`) ?? 0,
    arrivals: usage.byMonth.get(`${month}|arrival`) ?? 0,
  }))

  return {
    since: { usage: usage.since, stores: stores.since },
    headline: {
      downloads30: stores.last30,
      downloadsPrev30: stores.prev30,
      downloadsAllTime: stores.allTime,
      activeUsersMonth: monthly[11].activeUsers,
      activeUsersPrevMonth: monthly[10].activeUsers,
      arrivals30: usage.last30.get("arrival") ?? 0,
      arrivalsPrev30: usage.prev30.get("arrival") ?? 0,
      routesStarted30: usage.last30.get("route_start") ?? 0,
      webVisitors30: usage.last30.get("web_visitor") ?? 0,
      webVisitorsPrev30: usage.prev30.get("web_visitor") ?? 0,
      aiVisits30: ai.visits,
      aiQuestions30: ai.questions,
      androidActiveDevices: stores.androidActive,
    },
    monthly,
    daily: usage.daily,
    funnel30: ["hospital_open", "route_planned", "route_start", "arrival"].map((metric) => ({ metric, count: usage.last30.get(metric) ?? 0 })),
    retention: usage.retention,
    countries: mergeCountries(stores.countries, usage.countries),
    coverage: { mappedHospitals: SEED_VENUES.filter(hasHospitalPage).length, directoryHospitals: world.hospitals, countries: world.countries },
  }
}

function mergeCountries(downloads: Map<string, number>, active: Map<string, number>) {
  const keys = new Set([...downloads.keys(), ...active.keys()])
  return [...keys]
    .filter((c) => c !== "ZZ")
    .map((country) => ({ country, downloads: downloads.get(country) ?? 0, activeDays: active.get(country) ?? 0 }))
    .sort((a, b) => b.downloads + b.activeDays - (a.downloads + a.activeDays))
    .slice(0, 12)
}

async function storeNumbers() {
  const byMonth = new Map<string, number>()
  const countries = new Map<string, number>()
  if (!(await tableExists("store_stats"))) return { byMonth, countries, last30: 0, prev30: 0, allTime: 0, androidActive: null as number | null, since: null as string | null }
  const [months, windows, cc, active, since] = await Promise.all([
    query<{ month: string; store: string; n: number }>(
      `select to_char(date_trunc('month', period), 'YYYY-MM-DD') as month, store, sum(value)::int as n
         from public.store_stats where metric = 'downloads' group by 1, 2`,
    ),
    query<{ last30: number; prev30: number; all_time: number }>(
      `select coalesce(sum(value) filter (where granularity = 'day' and period > current_date - 30), 0)::int as last30,
              coalesce(sum(value) filter (where granularity = 'day' and period <= current_date - 30 and period > current_date - 60), 0)::int as prev30,
              coalesce(sum(value), 0)::int as all_time
         from public.store_stats where metric = 'downloads'`,
    ),
    query<{ country: string; n: number }>(
      `select country, sum(value)::int as n from public.store_stats
        where metric = 'downloads' and period > current_date - 365 group by 1`,
    ),
    query<{ n: number | null }>(
      `select sum(value)::int as n from public.store_stats
        where store = 'google_play' and metric = 'active_devices'
          and period = (select max(period) from public.store_stats where store = 'google_play' and metric = 'active_devices')`,
    ),
    query<{ since: string | null }>("select to_char(min(period), 'YYYY-MM-DD') as since from public.store_stats"),
  ])
  for (const r of months.rows) byMonth.set(`${r.month}|${r.store}`, int(r.n))
  for (const r of cc.rows) countries.set(r.country, int(r.n))
  const w = windows.rows[0]
  return { byMonth, countries, last30: int(w?.last30), prev30: int(w?.prev30), allTime: int(w?.all_time), androidActive: active.rows[0]?.n ?? null, since: since.rows[0]?.since ?? null }
}

async function usageNumbers() {
  const byMonth = new Map<string, number>()
  const last30 = new Map<string, number>()
  const prev30 = new Map<string, number>()
  const countries = new Map<string, number>()
  const empty = { byMonth, last30, prev30, countries, daily: [] as Growth["daily"], retention: [] as Growth["retention"], since: null as string | null }
  if (!(await tableExists("usage_counts"))) return empty
  const [months, windows, daily, cc, cohorts, since] = await Promise.all([
    query<{ month: string; metric: string; n: number }>(
      `select to_char(date_trunc('month', day), 'YYYY-MM-DD') as month, metric, sum(count)::int as n
         from public.usage_counts where day > current_date - 400 group by 1, 2`,
    ),
    query<{ metric: string; last30: number; prev30: number }>(
      `select metric,
              coalesce(sum(count) filter (where day > current_date - 30), 0)::int as last30,
              coalesce(sum(count) filter (where day <= current_date - 30 and day > current_date - 60), 0)::int as prev30
         from public.usage_counts where day > current_date - 60 group by 1`,
    ),
    query<{ day: string; surface: string; n: number }>(
      `select to_char(day, 'YYYY-MM-DD') as day, surface, sum(count)::int as n from public.usage_counts
        where day > current_date - 90 and metric in ('active_day', 'web_visitor') group by 1, 2 order by 1`,
    ),
    query<{ country: string; n: number }>(
      `select country, sum(count)::int as n from public.usage_counts
        where metric in ('active_day', 'web_visitor') and day > current_date - 365 group by 1`,
    ),
    query<{ week: string; cohort: string; n: number }>(
      `select to_char(week, 'YYYY-MM-DD') as week, to_char(cohort, 'YYYY-MM-DD') as cohort, sum(count)::int as n
         from public.usage_cohorts where cohort > current_date - 63 group by 1, 2`,
    ),
    query<{ since: string | null }>("select to_char(min(day), 'YYYY-MM-DD') as since from public.usage_counts"),
  ])
  for (const r of months.rows) byMonth.set(`${r.month}|${r.metric}`, int(r.n))
  for (const r of windows.rows) {
    last30.set(r.metric, int(r.last30))
    prev30.set(r.metric, int(r.prev30))
  }
  for (const r of cc.rows) countries.set(r.country, int(r.n))

  // Every finished day of the last 90 (today is still filling in), so the
  // chart has no gaps and does not end on a dip.
  const perDay = new Map<string, { ios: number; android: number; web: number }>()
  for (let k = 90; k >= 1; k--) perDay.set(new Date(Date.now() - k * 86_400_000).toISOString().slice(0, 10), { ios: 0, android: 0, web: 0 })
  for (const r of daily.rows) {
    const e = perDay.get(r.day)
    if (e && (r.surface === "ios" || r.surface === "android" || r.surface === "web")) e[r.surface] += int(r.n)
  }

  // Weekly cohorts: phones first used that week, and how many were back in
  // each week after.
  const byCohort = new Map<string, Map<string, number>>()
  for (const r of cohorts.rows) {
    const m = byCohort.get(r.cohort) ?? new Map<string, number>()
    m.set(r.week, (m.get(r.week) ?? 0) + int(r.n))
    byCohort.set(r.cohort, m)
  }
  const retention = [...byCohort.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cohort, weeks]) => {
      const size = weeks.get(cohort) ?? 0
      const after: number[] = []
      for (let w = 1; w <= 8; w++) {
        const d = new Date(`${cohort}T00:00:00Z`)
        d.setUTCDate(d.getUTCDate() + 7 * w)
        const key = d.toISOString().slice(0, 10)
        if (d.getTime() > Date.now()) break
        after.push(weeks.get(key) ?? 0)
      }
      return { cohort, size, weeks: after }
    })
    .filter((c) => c.size > 0)

  return {
    byMonth,
    last30,
    prev30,
    countries,
    daily: [...perDay.entries()].map(([day, v]) => ({ day, ...v })),
    retention,
    since: since.rows[0]?.since ?? null,
  }
}
