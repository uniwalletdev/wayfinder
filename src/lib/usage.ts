// Counting how Findway is used, for the back office's Growth page, without
// tracking anyone. Pure: the beacon in the page, the API and the tests use it.
//
// The apps keep two dates on the phone: the day Findway was first opened and
// the day it was last opened. When it is opened, the phone works out for
// itself whether this is its first open of the day, the week or the month,
// and sends only those yes/no answers and the week it was first used. No
// identifier leaves the phone, so the server can count daily, weekly and
// monthly active users and how many come back, but cannot tell one person
// from another.
//
// The website stores nothing on the visitor's device. It counts page views,
// and visitors by a code made from the address and browser that changes every
// day and is forgotten (src/lib/backoffice/... see /api/usage).

export const SURFACES = ["web", "ios", "android"] as const
export type Surface = (typeof SURFACES)[number]
export const isSurface = (s: unknown): s is Surface => typeof s === "string" && (SURFACES as readonly string[]).includes(s)

// The moments counted, in the order of a journey.
export const EVENTS = ["hospital_open", "route_planned", "route_start", "arrival", "qr_scan", "share", "page_view"] as const
export type UsageEvent = (typeof EVENTS)[number]
export const isEvent = (s: unknown): s is UsageEvent => typeof s === "string" && (EVENTS as readonly string[]).includes(s)

export const EVENT_LABELS: Record<UsageEvent, string> = {
  hospital_open: "Hospitals opened",
  route_planned: "Routes planned",
  route_start: "Routes started",
  arrival: "Arrivals",
  qr_scan: "QR codes scanned",
  share: "Routes shared",
  page_view: "Page views",
}

// A day as "YYYY-MM-DD" in UTC.
export const dayOf = (d: Date) => d.toISOString().slice(0, 10)

// The Monday that starts the ISO week of a day, as "YYYY-MM-DD".
export function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  const back = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - back)
  return dayOf(d)
}

export const monthOf = (day: string) => `${day.slice(0, 7)}-01`

export interface Seen {
  first: string
  last: string
}

export interface ActiveFlags {
  // This open is the phone's first today / this week / this month / ever.
  day: boolean
  week: boolean
  month: boolean
  new: boolean
  // The week the phone first opened Findway: its cohort, for retention.
  cohort: string
}

// What an open adds, given what the phone remembers (null the first time).
export function activeFlags(today: string, seen: Seen | null): { flags: ActiveFlags; next: Seen } {
  const first = seen?.first && /^\d{4}-\d{2}-\d{2}$/.test(seen.first) ? seen.first : today
  const last = seen?.last && /^\d{4}-\d{2}-\d{2}$/.test(seen.last) ? seen.last : null
  const flags: ActiveFlags = {
    day: last !== today,
    week: !last || weekOf(last) !== weekOf(today),
    month: !last || monthOf(last) !== monthOf(today),
    new: !seen,
    cohort: weekOf(first),
  }
  return { flags, next: { first, last: today } }
}

// The body the page sends to /api/usage.
export interface UsageReport {
  surface: Surface
  events?: Partial<Record<UsageEvent, number>>
  active?: ActiveFlags
}

// Checked on the server: known surface and events, small counts, a sane cohort.
export function parseUsageReport(body: unknown): UsageReport | null {
  if (!body || typeof body !== "object") return null
  const b = body as Record<string, unknown>
  if (!isSurface(b.surface)) return null
  const out: UsageReport = { surface: b.surface }
  if (b.events && typeof b.events === "object") {
    const events: Partial<Record<UsageEvent, number>> = {}
    for (const [k, v] of Object.entries(b.events as Record<string, unknown>)) {
      if (isEvent(k) && typeof v === "number" && Number.isInteger(v) && v > 0) events[k] = Math.min(v, 50)
    }
    if (Object.keys(events).length) out.events = events
  }
  if (b.active && typeof b.active === "object" && b.surface !== "web") {
    const a = b.active as Record<string, unknown>
    const cohort = typeof a.cohort === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.cohort) ? a.cohort : null
    if (cohort && weekOf(cohort) === cohort) {
      out.active = { day: a.day === true, week: a.week === true, month: a.month === true, new: a.new === true, cohort }
    }
  }
  return out.events || out.active ? out : null
}

// Growth between two periods, as a whole percentage; null when there is
// nothing to compare with.
export function growthPct(now: number, before: number): number | null {
  if (!before) return null
  return Math.round(((now - before) / before) * 100)
}

// ---- the Growth page's period ------------------------------------------------

// The periods the Growth page can show. "all" runs from the first day anything
// was counted; "custom" takes its own from and to.
export const GROWTH_PERIODS = ["7d", "30d", "90d", "12m", "all", "custom"] as const
export type GrowthPeriodKey = (typeof GROWTH_PERIODS)[number]
const PRESET_DAYS: Partial<Record<GrowthPeriodKey, number>> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 }

export interface GrowthPeriod {
  key: GrowthPeriodKey
  // Both days included, "YYYY-MM-DD".
  from: string
  to: string
  days: number
  // The same number of days just before, to compare with; none for "all".
  prev: { from: string; to: string } | null
}

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return dayOf(d)
}
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && dayOf(new Date(`${s}T00:00:00Z`)) === s

// The period asked for, worked out against today. `start` is the first day
// anything was counted, for "all". Anything not understood is the last 30 days.
export function growthPeriod(key: string | null | undefined, today: string, opts: { from?: string | null; to?: string | null; start?: string | null } = {}): GrowthPeriod {
  const span = (k: GrowthPeriodKey, from: string, to: string, compare = true): GrowthPeriod => {
    const days = daysBetween(from, to) + 1
    const prevTo = addDays(from, -1)
    return { key: k, from, to, days, prev: compare ? { from: addDays(prevTo, -(days - 1)), to: prevTo } : null }
  }
  const k = (GROWTH_PERIODS as readonly string[]).includes(key ?? "") ? (key as GrowthPeriodKey) : "30d"
  const n = PRESET_DAYS[k]
  if (n) return span(k, addDays(today, -(n - 1)), today)
  if (k === "all") {
    const start = isDay(opts.start) && opts.start <= today ? opts.start : today
    return span("all", start, today, false)
  }
  let { from, to } = opts
  if (!isDay(from) || !isDay(to)) return growthPeriod("30d", today)
  if (from > to) [from, to] = [to, from]
  if (to > today) to = today
  if (from > today) from = today
  if (from < "2020-01-01") from = "2020-01-01"
  return span("custom", from, to)
}

// The months the Growth page charts for a period: every month it touches, and
// never fewer than the twelve up to its end, oldest first, as "YYYY-MM-01".
export function growthMonths(p: Pick<GrowthPeriod, "from" | "to">): string[] {
  const end = new Date(`${monthOf(p.to)}T00:00:00Z`)
  const twelve = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1))
  const first = new Date(`${monthOf(p.from)}T00:00:00Z`)
  const out: string[] = []
  for (const d = first < twelve ? first : twelve; d <= end; d.setUTCMonth(d.getUTCMonth() + 1)) out.push(dayOf(d))
  return out
}

// The days the daily chart shows for a period: every finished day of it (a
// period that ends today leaves today out, as it is still filling in), and
// whether to draw them a week at a time: past half a year a day each is too
// many to read.
export function growthChartDays(p: Pick<GrowthPeriod, "from" | "to">, today: string): { days: string[]; weekly: boolean } {
  const last = p.to >= today && p.from < today ? addDays(today, -1) : p.to
  const days: string[] = []
  for (let d = p.from; d <= last; d = addDays(d, 1)) days.push(d)
  return { days, weekly: days.length > 183 }
}
