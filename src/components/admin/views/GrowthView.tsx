"use client"
import { useState } from "react"
import { Download, Printer, RefreshCw, TrendingUp, TrendingDown, Star } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Badge, Button, Loading, ErrorState, Notice, fmtNumber, fmtAgo, fmtDate, downloadCsv, errorText } from "../ui"
import { StackedColumns, Lines, Funnel, CohortTable, Legend } from "../charts"
import { EVENT_LABELS, growthPct, type UsageEvent } from "@/lib/usage"
import { countryName } from "@/lib/country"
import { toast } from "@/components/Toast"

interface GrowthData {
  database: boolean
  since?: { usage: string | null; stores: string | null }
  headline?: {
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
  monthly?: { month: string; iosDownloads: number; androidDownloads: number; activeUsers: number; webVisitors: number; routesStarted: number; arrivals: number }[]
  daily?: { day: string; ios: number; android: number; web: number }[]
  funnel30?: { metric: string; count: number }[]
  retention?: { cohort: string; size: number; weeks: number[] }[]
  countries?: { country: string; downloads: number; activeDays: number }[]
  coverage?: { mappedHospitals: number; directoryHospitals: number; countries: number }
  sync?: { source: string; fetchedAt: string | null; ok: boolean; note: string | null }[]
  ratings?: { appStore: { average: number; count: number } | null; googlePlay: { average: number; count: number } | null; iosLive: string | null; androidLive: string | null } | null
}

const monthLabel = (m: string, long = false) => new Date(`${m}T00:00:00Z`).toLocaleDateString("en-GB", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" })

function Change({ now, before, period }: { now: number; before: number; period: string }) {
  const pct = growthPct(now, before)
  if (pct === null) return <span className="text-wf-muted">{now ? `new ${period}` : `no data yet`}</span>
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
  const { data, error, loading, reload } = useAdmin<GrowthData>("/api/admin/growth")
  const [syncing, setSyncing] = useState(false)

  const exportCsv = () => {
    if (!data?.monthly) return
    downloadCsv(`findway-growth-${new Date().toISOString().slice(0, 10)}.csv`, [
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
      </div>
      <div className="mb-5 hidden print:block">
        <p className="font-display text-[24px] font-bold text-wf-ink">Findway: growth snapshot</p>
        <p className="text-[13px] text-wf-muted">
          Universal Wallet LTD · findway.ai · {new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
        </p>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loading />
      ) : !data?.database || !h || !data.monthly ? (
        <Notice tone="warning" title="No database">
          Growth needs the database this deployment does not have.
        </Notice>
      ) : (
        <>
          {data.since?.usage && Date.parse(data.daily?.at(-1)?.day ?? data.since.usage) - Date.parse(data.since.usage) < 60 * 86_400_000 && (
            <div className="mb-4 print:hidden">
              <Notice title={`Use has been counted since ${fmtDate(data.since.usage, false)}`}>
                Active users, journeys and visitors build up from that day. Downloads come with the stores&apos; own history.
              </Notice>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Kpi label="Downloads, last 30 days" value={fmtNumber(h.downloads30)}>
              <Change now={h.downloads30} before={h.downloadsPrev30} period="the 30 days before" />
              <div className="text-wf-muted">{fmtNumber(h.downloadsAllTime)} in total</div>
            </Kpi>
            <Kpi label="Active app users, this month" value={fmtNumber(h.activeUsersMonth)}>
              <Change now={h.activeUsersMonth} before={h.activeUsersPrevMonth} period="last month" />
              {h.androidActiveDevices != null && <div className="text-wf-muted">Installed on {fmtNumber(h.androidActiveDevices)} Android devices</div>}
            </Kpi>
            <Kpi label="Arrivals, last 30 days" value={fmtNumber(h.arrivals30)}>
              <Change now={h.arrivals30} before={h.arrivalsPrev30} period="the 30 days before" />
              <div className="text-wf-muted">People guided to their ward or clinic · {fmtNumber(h.routesStarted30)} routes started</div>
            </Kpi>
            <Kpi label="Website visitors, last 30 days" value={fmtNumber(h.webVisitors30)}>
              <Change now={h.webVisitors30} before={h.webVisitorsPrev30} period="the 30 days before" />
            </Kpi>
            <Kpi label="From AI assistants, last 30 days" value={`${fmtNumber(h.aiVisits30)} visits`}>
              <span className="text-wf-muted">{fmtNumber(h.aiQuestions30)} questions answered in ChatGPT, Claude and others</span>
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

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Card title="Downloads per month" action={<Legend keys={["ios", "android"]} />} className="print:break-inside-avoid">
              <StackedColumns
                data={data.monthly.map((m, i, all) => ({ label: `${monthLabel(m.month, true)}${i === all.length - 1 ? " (so far)" : ""}`, values: { ios: m.iosDownloads, android: m.androidDownloads } }))}
                keys={["ios", "android"]}
                label={(i) => `${monthLabel(data.monthly![i].month)}${i === data.monthly!.length - 1 ? "*" : ""}`}
              />
              <p className="mt-1 text-[12px] text-wf-muted">New downloads (App Store) and first installs (Google Play), from the stores&apos; reports. *This month so far.</p>
            </Card>
            <Card title="Daily active users, 90 days" action={<Legend keys={["ios", "android", "web"]} />} className="print:break-inside-avoid">
              <Lines data={(data.daily ?? []).map((d) => ({ day: d.day, values: { ios: d.ios, android: d.android, web: d.web } }))} keys={["ios", "android", "web"]} />
              <p className="mt-1 text-[12px] text-wf-muted">Phones that opened the app that day; for the website, visitors that day.</p>
            </Card>
            <Card title="Journeys, last 30 days" className="print:break-inside-avoid">
              <Funnel steps={(data.funnel30 ?? []).map((s) => ({ label: EVENT_LABELS[s.metric as UsageEvent] ?? s.metric, count: s.count }))} />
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

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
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
            <Card title="Top countries, 12 months" className="print:break-inside-avoid">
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
                  Use (active users, journeys, visitors) is counted by Findway without identifiers; see the Privacy page. Store reports are fetched at most every six hours.
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  )
}
