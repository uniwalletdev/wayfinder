import "server-only"
import { query } from "../db"
import { SEED_VENUES } from "../venues"
import { hasHospitalPage } from "../hospital-pages"
import { tableExists } from "./data"
import { aiSummary } from "../ai-counts"
import { dayOf, weekOf, growthPeriod, growthMonths, growthChartDays, type GrowthPeriod } from "../usage"

// The numbers on the back office's Growth page, for the period asked for (the
// last 7, 30 or 90 days, 12 months, since the start, or chosen dates):
// downloads from the stores (public.store_stats), use counted by Findway
// itself (public.usage_counts, public.usage_cohorts) and what Findway covers.
// Each period is compared with the same number of days just before it.

export interface Growth {
  period: GrowthPeriod
  // The first day of each kind of number, and the first of all.
  since: { usage: string | null; stores: string | null; first: string | null }
  headline: {
    downloads: number
    downloadsPrev: number | null
    downloadsAllTime: number
    arrivals: number
    arrivalsPrev: number | null
    routesStarted: number
    webVisitors: number
    webVisitorsPrev: number | null
    aiVisits: number
    aiQuestions: number
    androidActiveDevices: number | null
  }
  monthly: { month: string; iosDownloads: number; androidDownloads: number; activeUsers: number; webVisitors: number; routesStarted: number; arrivals: number }[]
  // Phones that opened the app, and website visitors, each day of the period;
  // past half a year, the daily average of each week instead.
  daily: { day: string; ios: number; android: number; web: number }[]
  dailyWeekly: boolean
  funnel: { metric: string; count: number }[]
  retention: { cohort: string; size: number; weeks: number[] }[]
  countries: { country: string; downloads: number; activeDays: number }[]
  coverage: { mappedHospitals: number; directoryHospitals: number; countries: number }
}

export interface GrowthAsk {
  period?: string | null
  from?: string | null
  to?: string | null
}

const int = (v: unknown) => Number(v ?? 0) || 0

export async function growth(ask: GrowthAsk = {}): Promise<Growth> {
  const today = dayOf(new Date())
  const [hasStores, hasUsage, hasAi] = await Promise.all([tableExists("store_stats"), tableExists("usage_counts"), tableExists("ai_counts")])
  const since = await firstDays(hasStores, hasUsage, hasAi)
  const period = growthPeriod(ask.period, today, { from: ask.from, to: ask.to, start: since.first })
  const months = growthMonths(period)

  const [stores, usage, ai] = await Promise.all([
    hasStores ? storeNumbers(period) : null,
    hasUsage ? usageNumbers(period, today) : null,
    hasAi ? aiSummary({ from: period.from, to: period.to }) : null,
  ])
  const world = (await tableExists("world_countries"))
    ? (await query<{ countries: number; hospitals: number }>("select count(*)::int as countries, coalesce(sum(hospitals),0)::int as hospitals from public.world_countries")).rows[0]
    : { countries: 0, hospitals: 0 }

  const monthly = months.map((month) => ({
    month,
    iosDownloads: stores?.byMonth.get(`${month}|app_store`) ?? 0,
    androidDownloads: stores?.byMonth.get(`${month}|google_play`) ?? 0,
    activeUsers: usage?.byMonth.get(`${month}|active_month`) ?? 0,
    webVisitors: usage?.byMonth.get(`${month}|web_visitor`) ?? 0,
    routesStarted: usage?.byMonth.get(`${month}|route_start`) ?? 0,
    arrivals: usage?.byMonth.get(`${month}|arrival`) ?? 0,
  }))
  const inPeriod = (metric: string) => usage?.inPeriod.get(metric) ?? 0
  const before = (metric: string) => (period.prev ? (usage?.before.get(metric) ?? 0) : null)
  const chart = growthChartDays(period, today)

  return {
    period,
    since,
    headline: {
      downloads: stores?.inPeriod ?? 0,
      downloadsPrev: period.prev ? (stores?.before ?? 0) : null,
      downloadsAllTime: stores?.allTime ?? 0,
      arrivals: inPeriod("arrival"),
      arrivalsPrev: before("arrival"),
      routesStarted: inPeriod("route_start"),
      webVisitors: inPeriod("web_visitor"),
      webVisitorsPrev: before("web_visitor"),
      aiVisits: ai?.visits ?? 0,
      aiQuestions: ai?.questions ?? 0,
      androidActiveDevices: stores?.androidActive ?? null,
    },
    monthly,
    daily: dailySeries(chart.days, chart.weekly, usage?.daily ?? []),
    dailyWeekly: chart.weekly,
    funnel: ["hospital_open", "route_planned", "route_start", "arrival"].map((metric) => ({ metric, count: inPeriod(metric) })),
    retention: usage?.retention ?? [],
    countries: mergeCountries(stores?.countries ?? new Map(), usage?.countries ?? new Map()),
    coverage: { mappedHospitals: SEED_VENUES.filter(hasHospitalPage).length, directoryHospitals: world.hospitals, countries: world.countries },
  }
}

async function firstDays(hasStores: boolean, hasUsage: boolean, hasAi: boolean): Promise<Growth["since"]> {
  const first = async (sql: string) => (await query<{ since: string | null }>(sql)).rows[0]?.since ?? null
  const [stores, usage, ai] = await Promise.all([
    hasStores ? first("select to_char(min(period), 'YYYY-MM-DD') as since from public.store_stats where metric = 'downloads'") : null,
    hasUsage ? first("select to_char(min(day), 'YYYY-MM-DD') as since from public.usage_counts") : null,
    hasAi ? first("select to_char(min(day), 'YYYY-MM-DD') as since from public.ai_counts") : null,
  ])
  const all = [stores, usage, ai].filter((d): d is string => !!d).sort()
  return { usage, stores, first: all[0] ?? null }
}

function mergeCountries(downloads: Map<string, number>, active: Map<string, number>) {
  const keys = new Set([...downloads.keys(), ...active.keys()])
  return [...keys]
    .filter((c) => c !== "ZZ")
    .map((country) => ({ country, downloads: downloads.get(country) ?? 0, activeDays: active.get(country) ?? 0 }))
    .filter((c) => c.downloads + c.activeDays > 0)
    .sort((a, b) => b.downloads + b.activeDays - (a.downloads + a.activeDays))
    .slice(0, 12)
}

// Downloads a day. The stores report some days one by one and older months as
// a whole (the App Store's monthly reports); a month reported both ways counts
// once, from its days, and a month reported only as a whole is spread evenly
// over its days, so any period can be added up the same way.
const DOWNLOADS_BY_DAY = `
  with dl as (
    select store, period as day, country, value::numeric as value
      from public.store_stats where metric = 'downloads' and granularity = 'day'
    union all
    select s.store, g::date as day, s.country,
           s.value::numeric / extract(day from (s.period + interval '1 month' - interval '1 day'))
      from public.store_stats s
     cross join generate_series(s.period, s.period + interval '1 month' - interval '1 day', interval '1 day') g
     where s.metric = 'downloads' and s.granularity = 'month'
       and not exists (
         select 1 from public.store_stats x
          where x.store = s.store and x.metric = 'downloads' and x.granularity = 'day'
            and x.period >= s.period and x.period < s.period + interval '1 month')
  )`

async function storeNumbers(p: GrowthPeriod) {
  const byMonth = new Map<string, number>()
  const countries = new Map<string, number>()
  const [months, windows, cc, active] = await Promise.all([
    query<{ month: string; store: string; n: number }>(
      `${DOWNLOADS_BY_DAY}
       select to_char(date_trunc('month', day), 'YYYY-MM-DD') as month, store, round(sum(value))::int as n from dl group by 1, 2`,
    ),
    query<{ in_period: number; before: number; all_time: number }>(
      `${DOWNLOADS_BY_DAY}
       select round(coalesce(sum(value) filter (where day between $1::date and $2::date), 0))::int as in_period,
              round(coalesce(sum(value) filter (where day between $3::date and $4::date), 0))::int as before,
              round(coalesce(sum(value), 0))::int as all_time
         from dl`,
      [p.from, p.to, p.prev?.from ?? null, p.prev?.to ?? null],
    ),
    query<{ country: string; n: number }>(
      `${DOWNLOADS_BY_DAY}
       select country, round(sum(value))::int as n from dl where day between $1::date and $2::date group by 1`,
      [p.from, p.to],
    ),
    query<{ n: number | null }>(
      `select sum(value)::int as n from public.store_stats
        where store = 'google_play' and metric = 'active_devices'
          and period = (select max(period) from public.store_stats where store = 'google_play' and metric = 'active_devices')`,
    ),
  ])
  for (const r of months.rows) byMonth.set(`${r.month}|${r.store}`, int(r.n))
  for (const r of cc.rows) countries.set(r.country, int(r.n))
  const w = windows.rows[0]
  return { byMonth, countries, inPeriod: int(w?.in_period), before: int(w?.before), allTime: int(w?.all_time), androidActive: active.rows[0]?.n ?? null }
}

async function usageNumbers(p: GrowthPeriod, today: string) {
  const byMonth = new Map<string, number>()
  const inPeriod = new Map<string, number>()
  const before = new Map<string, number>()
  const countries = new Map<string, number>()
  const chart = growthChartDays(p, today)
  const [months, windows, daily, cc, cohorts] = await Promise.all([
    query<{ month: string; metric: string; n: number }>(
      `select to_char(date_trunc('month', day), 'YYYY-MM-DD') as month, metric, sum(count)::int as n
         from public.usage_counts group by 1, 2`,
    ),
    query<{ metric: string; in_period: number; before: number }>(
      `select metric,
              coalesce(sum(count) filter (where day between $1::date and $2::date), 0)::int as in_period,
              coalesce(sum(count) filter (where day between $3::date and $4::date), 0)::int as before
         from public.usage_counts
        where day between least($1::date, coalesce($3::date, $1::date)) and $2::date
        group by 1`,
      [p.from, p.to, p.prev?.from ?? null, p.prev?.to ?? null],
    ),
    chart.days.length
      ? query<{ day: string; surface: string; n: number }>(
          `select to_char(day, 'YYYY-MM-DD') as day, surface, sum(count)::int as n from public.usage_counts
            where day between $1::date and $2::date and metric in ('active_day', 'web_visitor') group by 1, 2 order by 1`,
          [chart.days[0], chart.days.at(-1)],
        )
      : { rows: [] as { day: string; surface: string; n: number }[] },
    query<{ country: string; n: number }>(
      `select country, sum(count)::int as n from public.usage_counts
        where metric in ('active_day', 'web_visitor') and day between $1::date and $2::date group by 1`,
      [p.from, p.to],
    ),
    // The weekly cohorts of the nine weeks up to the period's end.
    query<{ week: string; cohort: string; n: number }>(
      `select to_char(week, 'YYYY-MM-DD') as week, to_char(cohort, 'YYYY-MM-DD') as cohort, sum(count)::int as n
         from public.usage_cohorts where cohort > $1::date - 63 and cohort <= $1::date group by 1, 2`,
      [p.to],
    ),
  ])
  for (const r of months.rows) byMonth.set(`${r.month}|${r.metric}`, int(r.n))
  for (const r of windows.rows) {
    inPeriod.set(r.metric, int(r.in_period))
    before.set(r.metric, int(r.before))
  }
  for (const r of cc.rows) countries.set(r.country, int(r.n))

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

  return { byMonth, inPeriod, before, countries, daily: daily.rows, retention }
}

// Every day of the chart with its numbers, so it has no gaps; past half a
// year, each week's daily average instead (a week cut by the period's start
// or end is averaged over the days it has).
function dailySeries(days: string[], weekly: boolean, rows: { day: string; surface: string; n: number }[]): Growth["daily"] {
  const perDay = new Map(days.map((day) => [day, { ios: 0, android: 0, web: 0 }]))
  for (const r of rows) {
    const e = perDay.get(r.day)
    if (e && (r.surface === "ios" || r.surface === "android" || r.surface === "web")) e[r.surface] += int(r.n)
  }
  if (!weekly) return [...perDay.entries()].map(([day, v]) => ({ day, ...v }))
  const weeks = new Map<string, { ios: number; android: number; web: number; days: number }>()
  for (const [day, v] of perDay) {
    const w = weekOf(day)
    const e = weeks.get(w) ?? { ios: 0, android: 0, web: 0, days: 0 }
    e.ios += v.ios
    e.android += v.android
    e.web += v.web
    e.days++
    weeks.set(w, e)
  }
  const avg = (n: number, d: number) => Math.round((n / d) * 10) / 10
  // A week cut by the period's start is named after the period's first day.
  return [...weeks.entries()].map(([week, e]) => ({ day: week < days[0] ? days[0] : week, ios: avg(e.ios, e.days), android: avg(e.android, e.days), web: avg(e.web, e.days) }))
}
