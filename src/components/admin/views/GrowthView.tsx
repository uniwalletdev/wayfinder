"use client"
import { useState } from "react"
import { Download, Printer, RefreshCw, TrendingUp, TrendingDown, Star } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Badge, Button, Select, Loading, ErrorState, Notice, fmtNumber, fmtAgo, fmtDate, downloadCsv, errorText } from "../ui"
import { StackedColumns, Lines, Funnel, CohortTable, Legend } from "../charts"
import { EVENT_LABELS, growthPct, dayOf, monthOf, type GrowthPeriod, type GrowthPeriodKey, type UsageEvent } from "@/lib/usage"
import { countryName } from "@/lib/country"
import { toast } from "@/components/Toast"

interface GrowthData {
  database: boolean
  period?: GrowthPeriod
  since?: { usage: string | null; stores: string | null; first: string | null }
  headline?: {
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
  monthly?: { month: string; iosDownloads: number; androidDownloads: number; activeUsers: number; webVisitors: number; routesStarted: number; arrivals: number }[]
  daily?: { day: string; ios: number; android: number; web: number }[]
  dailyWeekly?: boolean
  funnel?: { metric: string; count: number }[]
  retention?: { cohort: string; size: number; weeks: number[] }[]
  countries?: { country: string; downloads: number; activeDays: number }[]
  coverage?: { mappedHospitals: number; directoryHospitals: number; countries: number }
  sync?: { source: string; fetchedAt: string | null; ok: boolean; note: string | null }[]
  ratings?: { appStore: { average: number; count: number } | null; googlePlay: { average: number; count: number } | null; iosLive: string | null; androidLive: string | null } | null
}

const monthLabel = (m: string, long = false) => new Date(`${m}T00:00:00Z`).toLocaleDateString("en-GB", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" })
const dayLabel = (d: string, year = true) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC" })

const PERIODS: { value: GrowthPeriodKey; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "12m", label: "Last 12 months" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Choose dates…" },
]

// The period in words, as the cards' titles end ("Downloads, last 30 days"),
// and the period it is compared with.
function periodText(p: GrowthPeriod): { name: string; before: string } {
  switch (p.key) {
    case "7d":
    case "30d":
    case "90d":
      return { name: `last ${p.days} days`, before: `the ${p.days} days before` }
    case "12m":
      return { name: "last 12 months", before: "the 12 months before" }
    case "all":
      return { name: `since ${dayLabel(p.from)}`, before: "" }
    default: {
      const sameYear = p.from.slice(0, 4) === p.to.slice(0, 4)
      const name = p.from === p.to ? dayLabel(p.from) : `${dayLabel(p.from, !sameYear)} to ${dayLabel(p.to)}`
      return { name, before: p.days === 1 ? "the day before" : `the ${p.days} days before` }
    }
  }
}

function Change({ now, before, period }: { now: number; before: number | null; period: string }) {
  if (before === null) return null
  const pct = growthPct(now, before)
  if (pct === null) return <span className="text-wf-muted">{now ? `none in ${period}` : `no data yet`}</span>
  const up = pct >= 0
  return (
    <span className={`inline-flex items-center gap-1 font-semibold ${up ? "text-wf-green-text" : "text-red-700"}`}>
      {up ? <TrendingUp size={13} aria-hidden="true" /> : <TrendingDown size={13} aria-hidden="true" />}
      {up ? "+" : ""}
      {pct}% <span className="font-normal text-wf-muted">vs {period}</span>
    </span>
  )
}

function Kpi({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-wf-border bg-white p-4 shadow-[0_1px_2px_rgba(11,27,46,0.04)] print:break-inside-avoid">
      <p className="text-[12.5px] text-wf-muted">{label}</p>
      <p className="mt-1 font-display text-[26px] font-bold leading-tight text-wf-ink">{value}</p>
      <div className="mt-1 text-[12.5px]">{children}</div>
    </div>
  )
}

const SOURCE_NAMES: Record<string, string> = { app_store: "App Store downloads", google_play: "Google Play installs", sync: "Last fetch" }

export default function GrowthView() {
  const [key, setKey] = useState<GrowthPeriodKey>("30d")
  const [range, setRange] = useState({ from: "", to: "" })
  const [path, setPath] = useState("/api/admin/growth?period=30d")
  const { data, error, loading, reload } = useAdmin<GrowthData>(path)
  const [syncing, setSyncing] = useState(false)
  const today = dayOf(new Date())

  // Chosen dates are fetched once both are set; until then the page keeps
  // showing the period it had.
  const chooseDates = (r: { from: string; to: string }) => {
    setRange(r)
    if (r.from && r.to) setPath(`/api/admin/growth?period=custom&from=${r.from}&to=${r.to}`)
  }
  const choosePeriod = (v: string) => {
    const k = v as GrowthPeriodKey
    setKey(k)
    if (k !== "custom") return setPath(`/api/admin/growth?period=${k}`)
    // Choosing dates starts from the period on screen.
    chooseDates(range.from && range.to ? range : data?.period ? { from: data.period.from, to: data.period.to } : range)
  }

  const exportCsv = () => {
    if (!data?.monthly) return
    const p = data.period
    downloadCsv(`findway-growth-${p ? `${p.from}-to-${p.to}` : new Date().toISOString().slice(0, 10)}.csv`, [
      ["Month", "iPhone downloads", "Android installs", "Monthly active app users", "Website visitors", "Routes started", "Arrivals"],
      ...data.monthly.map((m) => [m.month.slice(0, 7), m.iosDownloads, m.androidDownloads, m.activeUsers, m.webVisitors, m.routesStarted, m.arrivals]),
    ])
  }

  const syncNow = async () => {
    setSyncing(true)
    try {
      await adminSend("POST", "/api/admin/growth")
      toast.success("Store reports fetched")
      reload()
    } catch (err) {
      toast.error("Could not fetch the store reports", errorText(err))
    } finally {
      setSyncing(false)
    }
  }

  const h = data?.headline
  const p = data?.period
  const words = p ? periodText(p) : { name: "", before: "" }
  const thisMonth = monthOf(today)
  const lastMonth = data?.monthly?.at(-1)
  const monthBefore = data?.monthly?.at(-2)
  // The busiest month for active users within the period, when it spans more than one.
  const periodMonths = p ? (data?.monthly ?? []).filter((m) => m.month >= monthOf(p.from) && m.month <= monthOf(p.to)) : []
  const busiest = p && p.days >= 60 && periodMonths.length > 1 ? periodMonths.reduce((a, b) => (b.activeUsers > a.activeUsers ? b : a)) : null
  const everyNth = Math.ceil((data?.monthly?.length ?? 0) / 12)
  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Growth"
          description="Downloads from the App Store and Google Play, how people use Findway, and what it covers: the numbers for the team, hospitals and investors. Use is counted without tracking anyone."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button onClick={exportCsv} disabled={!data?.monthly}>
                <Download size={14} aria-hidden="true" /> CSV
              </Button>
              <Button onClick={() => window.print()} disabled={!data?.monthly}>
                <Printer size={14} aria-hidden="true" /> Investor snapshot
              </Button>
              <Button onClick={syncNow} busy={syncing}>
                <RefreshCw size={14} aria-hidden="true" /> Fetch store reports
              </Button>
            </div>
          }
        />
        <div className="-mt-2 mb-5 flex flex-wrap items-center gap-2">
          <Select label="Period" value={key} onChange={choosePeriod} options={PERIODS} />
          {key === "custom" && (
            <span className="flex items-center gap-1.5 text-[13px] text-wf-muted">
              <input
                type="date"
                aria-label="From"
                value={range.from}
                max={range.to || today}
                onChange={(e) => chooseDates({ ...range, from: e.target.value })}
                className="rounded-xl border border-wf-border bg-white px-2.5 py-1.5 text-[13.5px] text-wf-ink outline-none focus:border-wf-primary"
              />
              to
              <input
                type="date"
                aria-label="To"
                value={range.to}
                min={range.from || undefined}
                max={today}
                onChange={(e) => chooseDates({ ...range, to: e.target.value })}
                className="rounded-xl border border-wf-border bg-white px-2.5 py-1.5 text-[13.5px] text-wf-ink outline-none focus:border-wf-primary"
              />
            </span>
          )}
          {loading && data && <span className="text-[12.5px] text-wf-muted">Updating…</span>}
        </div>
      </div>
      <div className="mb-5 hidden print:block">
        <p className="font-display text-[24px] font-bold text-wf-ink">Findway: growth snapshot</p>
        <p className="text-[13px] text-wf-muted">
          Universal Wallet LTD · findway.ai · {new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
          {p && ` · ${p.key === "all" ? "All time" : words.name.charAt(0).toUpperCase() + words.name.slice(1)}`}
        </p>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : !data?.database || !h || !data.monthly || !p ? (
        <Notice tone="warning" title="No database">
          Growth needs the database this deployment does not have.
        </Notice>
      ) : (
        <>
          {data.since?.usage && Date.parse(today) - Date.parse(data.since.usage) < 60 * 86_400_000 && (
            <div className="mb-4 print:hidden">
              <Notice title={`Use has been counted since ${fmtDate(data.since.usage, false)}`}>
                Active users, journeys and visitors build up from that day. Downloads come with the stores&apos; own history.
              </Notice>
            </div>
          )}

          <div className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 ${loading ? "opacity-60" : ""}`}>
            <Kpi label={`Downloads, ${words.name}`} value={fmtNumber(h.downloads)}>
              <Change now={h.downloads} before={h.downloadsPrev} period={words.before} />
              {p.key !== "all" && <div className="text-wf-muted">{fmtNumber(h.downloadsAllTime)} in total</div>}
            </Kpi>
            <Kpi
              label={`Active app users, ${lastMonth?.month === thisMonth ? "this month" : lastMonth ? monthLabel(lastMonth.month, true) : ""}`}
              value={fmtNumber(lastMonth?.activeUsers ?? 0)}
            >
              <Change now={lastMonth?.activeUsers ?? 0} before={monthBefore?.activeUsers ?? 0} period={lastMonth?.month === thisMonth ? "last month" : "the month before"} />
              {busiest && busiest.activeUsers > (lastMonth?.activeUsers ?? 0) && (
                <div className="text-wf-muted">
                  Busiest month: {fmtNumber(busiest.activeUsers)} in {monthLabel(busiest.month, true)}
                </div>
              )}
              {h.androidActiveDevices != null && <div className="text-wf-muted">Installed on {fmtNumber(h.androidActiveDevices)} Android devices</div>}
            </Kpi>
            <Kpi label={`Arrivals, ${words.name}`} value={fmtNumber(h.arrivals)}>
              <Change now={h.arrivals} before={h.arrivalsPrev} period={words.before} />
              <div className="text-wf-muted">People guided to their ward or clinic · {fmtNumber(h.routesStarted)} routes started</div>
            </Kpi>
            <Kpi label={`Website visitors, ${words.name}`} value={fmtNumber(h.webVisitors)}>
              <Change now={h.webVisitors} before={h.webVisitorsPrev} period={words.before} />
            </Kpi>
            <Kpi label={`From AI assistants, ${words.name}`} value={`${fmtNumber(h.aiVisits)} visits`}>
              <span className="text-wf-muted">{fmtNumber(h.aiQuestions)} questions answered in ChatGPT, Claude and others</span>
            </Kpi>
            <Kpi label="Hospitals mapped inside" value={fmtNumber(data.coverage?.mappedHospitals)}>
              {!!data.coverage?.directoryHospitals && (
                <span className="text-wf-muted">
                  {fmtNumber(data.coverage.directoryHospitals)} hospitals in {fmtNumber(data.coverage.countries)} countries in the directory
                </span>
              )}
            </Kpi>
          </div>

          {data.ratings && (data.ratings.appStore || data.ratings.googlePlay) && (
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-wf-body">
              {data.ratings.appStore && (
                <span className="inline-flex items-center gap-1">
                  <Star size={13} className="fill-amber-400 text-amber-400" aria-hidden="true" /> {data.ratings.appStore.average.toFixed(1)} on the App Store ({fmtNumber(data.ratings.appStore.count)} ratings)
                </span>
              )}
              {data.ratings.googlePlay && (
                <span className="inline-flex items-center gap-1">
                  <Star size={13} className="fill-amber-400 text-amber-400" aria-hidden="true" /> {data.ratings.googlePlay.average.toFixed(1)} on Google Play (last week&apos;s reviews)
                </span>
              )}
            </p>
          )}

          <div className={`mt-6 grid gap-4 lg:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
            <Card title="Downloads per month" action={<Legend keys={["ios", "android"]} />} className="print:break-inside-avoid">
              <StackedColumns
                data={data.monthly.map((m) => ({ label: `${monthLabel(m.month, true)}${m.month === thisMonth ? " (so far)" : ""}`, values: { ios: m.iosDownloads, android: m.androidDownloads } }))}
                keys={["ios", "android"]}
                label={(i) => {
                  const m = data.monthly![i].month
                  // Past a year of months, every other (or third) one is named, with its year.
                  if (everyNth > 1) return i % everyNth === 0 ? new Date(`${m}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }) : ""
                  return `${monthLabel(m)}${m === thisMonth ? "*" : ""}`
                }}
              />
              <p className="mt-1 text-[12px] text-wf-muted">
                New downloads (App Store) and first installs (Google Play), from the stores&apos; reports.{data.monthly.some((m) => m.month === thisMonth) ? " *This month so far." : ""}
              </p>
            </Card>
            <Card
              title={`Daily active users, ${words.name}${data.dailyWeekly ? " (weekly average)" : ""}`}
              action={<Legend keys={["ios", "android", "web"]} />}
              className="print:break-inside-avoid"
            >
              {data.daily?.length ? (
                <Lines
                  data={data.daily.map((d) => ({ day: d.day, values: { ios: d.ios, android: d.android, web: d.web } }))}
                  keys={["ios", "android", "web"]}
                  tipLabel={data.dailyWeekly ? (d) => `Week of ${dayLabel(d)}, a day on average` : undefined}
                />
              ) : (
                <p className="text-[13.5px] text-wf-muted">No finished day in this period yet.</p>
              )}
              <p className="mt-1 text-[12px] text-wf-muted">
                Phones that opened the app that day; for the website, visitors that day.{data.dailyWeekly ? " Each point is a week's daily average." : ""}
              </p>
            </Card>
            <Card title={`Journeys, ${words.name}`} className="print:break-inside-avoid">
              <Funnel steps={(data.funnel ?? []).map((s) => ({ label: EVENT_LABELS[s.metric as UsageEvent] ?? s.metric, count: s.count }))} />
              <p className="mt-3 text-[12px] text-wf-muted">Percentages are of hospitals opened. An arrival is a guided route followed to its end.</p>
            </Card>
            <Card title="Coming back (weekly cohorts)" className="print:break-inside-avoid">
              {data.retention?.length ? (
                <CohortTable rows={data.retention} />
              ) : (
                <p className="text-[13.5px] text-wf-muted">Fills in a week after use counting starts: phones first used each week, and the share back in each week after.</p>
              )}
            </Card>
          </div>

          <div className={`mt-4 grid gap-4 lg:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
            <Card title="Month by month" className="print:break-inside-avoid">
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead>
                    <tr className="text-left text-wf-muted">
                      <th className="py-1.5 pr-2 font-semibold">Month</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">iPhone</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">Android</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">Active users</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">Web visitors</th>
                      <th className="py-1.5 text-right font-semibold">Arrivals</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-wf-border-faint">
                    {[...data.monthly].reverse().map((m) => (
                      <tr key={m.month}>
                        <td className="py-1.5 pr-2 text-wf-body">{monthLabel(m.month, true)}</td>
                        <td className="py-1.5 pr-2 text-right">{fmtNumber(m.iosDownloads)}</td>
                        <td className="py-1.5 pr-2 text-right">{fmtNumber(m.androidDownloads)}</td>
                        <td className="py-1.5 pr-2 text-right">{fmtNumber(m.activeUsers)}</td>
                        <td className="py-1.5 pr-2 text-right">{fmtNumber(m.webVisitors)}</td>
                        <td className="py-1.5 text-right">{fmtNumber(m.arrivals)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title={`Top countries, ${words.name}`} className="print:break-inside-avoid">
              {data.countries?.length ? (
                <table className="w-full text-[12.5px]">
                  <thead>
                    <tr className="text-left text-wf-muted">
                      <th className="py-1.5 pr-2 font-semibold">Country</th>
                      <th className="py-1.5 pr-2 text-right font-semibold">Downloads</th>
                      <th className="py-1.5 text-right font-semibold">Active days</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-wf-border-faint">
                    {data.countries.map((c) => (
                      <tr key={c.country}>
                        <td className="py-1.5 pr-2 text-wf-body">{countryName(c.country)}</td>
                        <td className="py-1.5 pr-2 text-right">{fmtNumber(c.downloads)}</td>
                        <td className="py-1.5 text-right">{fmtNumber(c.activeDays)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-[13.5px] text-wf-muted">No countries yet.</p>
              )}
            </Card>
          </div>

          <div className="mt-4 print:hidden">
            <Card title="Where the numbers come from" className="print:break-inside-avoid">
              <div className="divide-y divide-wf-border-faint text-[13px]">
                {(data.sync ?? []).length === 0 && <p className="py-2 text-wf-muted">The store reports have not been fetched yet; they are fetched in the background when this page opens.</p>}
                {(data.sync ?? []).map((s) => (
                  <div key={s.source} className="flex items-start justify-between gap-3 py-2">
                    <span className="text-wf-body">{SOURCE_NAMES[s.source] ?? s.source}</span>
                    <span className="max-w-[70%] text-right">
                      {s.source === "sync" ? (
                        <span className="text-wf-muted">{fmtAgo(s.fetchedAt)}</span>
                      ) : s.ok && !s.note?.startsWith("not connected") ? (
                        <>
                          <Badge tone="green">Connected</Badge> <span className="text-wf-muted">{s.note}</span>
                        </>
                      ) : (
                        <span className={s.ok ? "text-wf-muted" : "text-red-700"}>{s.note}</span>
                      )}
                    </span>
                  </div>
                ))}
                <p className="py-2 text-[12.5px] text-wf-muted">
                  Use (active users, journeys, visitors, AI assistants) is counted by Findway without identifiers and kept for 400 days, as the Privacy page says, so &quot;All time&quot; reaches back that far for use; downloads go back as far as the stores&apos; reports. Store reports are fetched at most every six hours.
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  )
}
