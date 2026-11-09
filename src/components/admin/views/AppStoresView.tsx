"use client"
import { useEffect, useState } from "react"
import { RefreshCw, ExternalLink, Star } from "lucide-react"
import { useAdmin, PageHeader, Card, Stat, Badge, Button, Loading, ErrorState, Notice, fmtAgo, fmtDate, fmtNumber } from "../ui"
import type { AppStoresReport, StoreSide, StoreRelease } from "@/lib/app-stores"

interface Run {
  number: number
  status: string
  conclusion: string | null
  event: string
  branch: string
  title: string
  createdAt: string
  url: string
}
type Data = AppStoresReport & { releaseWorkflow: { url: string; runs: Run[]; error?: string } }

// The page asks again by itself, so it stays current when left open; the
// server keeps answers for ten minutes, so this costs the stores nothing.
const AUTO_REFRESH_MS = 5 * 60_000

function RunBadge({ run }: { run: Run }) {
  if (run.status !== "completed") return <Badge tone="primary">{run.status === "in_progress" ? "Running" : run.status}</Badge>
  if (run.conclusion === "success") return <Badge tone="green">Succeeded</Badge>
  if (run.conclusion === "cancelled" || run.conclusion === "skipped") return <Badge tone="neutral">{run.conclusion}</Badge>
  return <Badge tone="red">{run.conclusion ?? "failed"}</Badge>
}

const Stars = ({ value }: { value: number }) => (
  <span className="inline-flex items-center gap-0.5 font-semibold text-wf-ink">
    <Star size={13} className="fill-amber-400 text-amber-400" aria-hidden="true" />
    {value.toFixed(1)}
  </span>
)

// The newest release that is not the live one: what is on its way.
function upcoming(side: StoreSide): StoreRelease | null {
  return side.releases.find((r) => r.status !== "Live" && r.version !== side.live?.version && r.status !== "Replaced") ?? null
}

function summary(side: StoreSide): string {
  const next = upcoming(side)
  if (next) return `${next.version}: ${next.status.toLowerCase()}`
  if (side.live) return side.live.at ? `released ${fmtDate(side.live.at, false)}` : "live"
  return side.sources.some((s) => s.ok) ? "Not live yet" : "Not connected"
}

function StoreCard({ title, side, ratingNote }: { title: string; side: StoreSide; ratingNote?: string }) {
  return (
    <Card
      title={title}
      action={
        <a href={side.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[13px] font-semibold text-wf-primary">
          Listing <ExternalLink size={13} aria-hidden="true" />
        </a>
      }
    >
      <div className="divide-y divide-wf-border-faint text-[13.5px]">
        <div className="flex items-center justify-between gap-3 py-2">
          <span className="text-wf-body">Live version</span>
          <span className="text-right">
            {side.live ? (
              <>
                <b className="text-wf-ink">{side.live.version}</b>
                {side.live.at && <span className="text-wf-muted"> · {fmtDate(side.live.at, false)}</span>}
              </>
            ) : (
              "—"
            )}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 py-2">
          <span className="text-wf-body">Rating</span>
          <span className="text-right">
            {side.rating ? (
              <>
                <Stars value={side.rating.average} /> <span className="text-wf-muted">· {fmtNumber(side.rating.count)} {ratingNote ?? "ratings"}</span>
              </>
            ) : (
              <span className="text-wf-muted">No ratings yet</span>
            )}
          </span>
        </div>

        {side.releases.length > 0 && (
          <div className="py-2">
            <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-wf-muted">Releases</p>
            {side.releases.map((r, i) => (
              <div key={`${r.version}-${i}`} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0">
                  <b className="text-wf-ink">{r.version}</b>
                  {(r.detail || r.at) && <span className="text-wf-muted"> · {[r.detail, r.at && fmtDate(r.at, false)].filter(Boolean).join(" · ")}</span>}
                </span>
                <Badge tone={r.tone}>{r.status}</Badge>
              </div>
            ))}
          </div>
        )}

        {side.builds.length > 0 && (
          <div className="py-2">
            <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-wf-muted">Uploaded builds</p>
            {side.builds.slice(0, 4).map((b) => (
              <div key={b.build} className="flex items-center justify-between gap-3 py-1">
                <span>
                  Build <b className="text-wf-ink">{b.build}</b>
                  {b.at && <span className="text-wf-muted"> · {fmtAgo(b.at)}</span>}
                </span>
                <Badge tone={b.tone}>{b.status}</Badge>
              </div>
            ))}
          </div>
        )}

        {side.reviews.length > 0 && (
          <div className="py-2">
            <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-wf-muted">Latest reviews</p>
            {side.reviews.slice(0, 4).map((r, i) => (
              <div key={i} className="py-1.5">
                <p className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-wf-muted">
                  <span className="text-amber-500" aria-label={`${r.rating} out of 5`}>
                    {"★".repeat(r.rating)}
                    <span className="text-wf-border">{"★".repeat(Math.max(0, 5 - r.rating))}</span>
                  </span>
                  {[r.at && fmtDate(r.at, false), r.version && `v${r.version}`, r.territory].filter(Boolean).join(" · ")}
                </p>
                {r.title && <p className="font-semibold text-wf-ink">{r.title}</p>}
                {r.text && <p className="line-clamp-3 text-wf-body">{r.text}</p>}
              </div>
            ))}
          </div>
        )}

        <div className="py-2">
          <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-wf-muted">Sources</p>
          {side.sources.map((s) => (
            <div key={s.name} className="flex items-start justify-between gap-3 py-1">
              <span className="text-wf-body">{s.name}</span>
              <span className="max-w-[65%] text-right text-[12.5px]">
                {s.ok ? (
                  <Badge tone="green">{s.error ?? "Connected"}</Badge>
                ) : s.setup ? (
                  <span className="text-wf-muted">
                    Not connected. Set on the deployment:
                    {s.setup.split(/,\s*/).map((name) => (
                      <code key={name} className="block text-wf-ink">
                        {name}
                      </code>
                    ))}
                  </span>
                ) : (
                  <span className="text-red-700">Could not read: {s.error}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}

export default function AppStoresView() {
  const [fresh, setFresh] = useState(0)
  const { data, error, loading, reload } = useAdmin<Data>(fresh ? `/api/admin/apps?fresh=1&n=${fresh}` : "/api/admin/apps")
  useEffect(() => {
    const t = window.setInterval(reload, AUTO_REFRESH_MS)
    return () => window.clearInterval(t)
  }, [reload])

  const behind =
    data &&
    [data.appStore, data.googlePlay].filter(
      (s) => s.sources.some((x) => x.ok) && s.live?.version !== data.codeVersion && !s.releases.some((r) => r.version === data.codeVersion),
    )

  return (
    <>
      <PageHeader
        title="App stores"
        description="Findway on the App Store and Google Play: the version that is live, what is in review or rolling out, ratings and the latest reviews. Checked every 10 minutes."
        actions={
          <Button onClick={() => setFresh((n) => n + 1)} busy={loading}>
            <RefreshCw size={14} aria-hidden="true" /> Check now
          </Button>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Version in the code" value={data.codeVersion} hint="What the next store release sends" />
            <Stat label="App Store" value={data.appStore.live?.version ?? "—"} hint={summary(data.appStore)} />
            <Stat label="Google Play" value={data.googlePlay.live?.version ?? "—"} hint={summary(data.googlePlay)} />
          </div>

          {behind && behind.length > 0 && (
            <div className="mt-4">
              <Notice tone="warning" title={`${data.codeVersion} is not in ${behind.length === 2 ? "either store" : behind[0] === data.appStore ? "the App Store" : "Google Play"} yet`}>
                Run{" "}
                <a href={data.releaseWorkflow.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                  Mobile apps
                </a>{" "}
                on main with <b>upload</b> ticked and release set to <b>stores</b>.
              </Notice>
            </div>
          )}

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <StoreCard title="App Store (iPhone & iPad)" side={data.appStore} />
            <StoreCard title="Google Play (Android)" side={data.googlePlay} ratingNote="reviews this week" />
          </div>

          <div className="mt-6">
            <Card
              title="Release runs"
              action={
                <a href={data.releaseWorkflow.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[13px] font-semibold text-wf-primary">
                  Mobile apps workflow <ExternalLink size={13} aria-hidden="true" />
                </a>
              }
            >
              {data.releaseWorkflow.runs.length ? (
                <div className="divide-y divide-wf-border-faint">
                  {data.releaseWorkflow.runs.map((r) => (
                    <a key={r.number} href={r.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 py-2 text-[13.5px] hover:text-wf-primary">
                      <span className="min-w-0 truncate">
                        #{r.number} · {r.event === "workflow_dispatch" ? "Release run" : r.event} · {r.branch} <span className="text-wf-muted">· {fmtAgo(r.createdAt)}</span>
                      </span>
                      <RunBadge run={r} />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-[13.5px] text-wf-muted">{data.releaseWorkflow.error ? `GitHub: ${data.releaseWorkflow.error}` : "No runs yet."}</p>
              )}
            </Card>
          </div>

          <p className="mt-4 text-[12.5px] text-wf-muted">Checked {fmtAgo(data.checkedAt)}. This page refreshes itself every 5 minutes.</p>
        </>
      )}
    </>
  )
}
