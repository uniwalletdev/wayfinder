"use client"

import { useState } from "react"
import { Wand2, Rocket, Trash2, ExternalLink, Loader2, CheckCircle2 } from "lucide-react"
import { adminSend, Button, Notice, fmtAgo, errorText } from "../ui"
import { toast } from "@/components/Toast"
import { plainSummary, type FullMapJob, type FullMapState } from "@/lib/full-map"

// "Map it fully" on one photo map: Claude builds the hospital's whole map from
// the photo (src/lib/backoffice/full-map.ts), then someone looks at it and
// puts it live or throws it away. Written for anyone: one button at a time,
// and plain words for where it has got to.

type Sent = { action: "start" | "live" | "discard"; at: string }

// What was just pressed shows until GitHub's list catches up (a run newer
// than the press), for ten minutes at most.
function shownState(sent: Sent | null, job: FullMapJob | undefined): FullMapState | "starting" | undefined {
  const waiting = sent && !(job && job.since >= sent.at) && Date.now() - Date.parse(sent.at) < 600_000
  if (!waiting) return job?.state
  return sent.action === "start" ? "starting" : sent.action === "live" ? "going_live" : "throwing_away"
}

export interface FullMapInfo {
  configured: boolean
  canMap: boolean
  budgetUsd: number
  jobs: Record<string, FullMapJob>
  error: string | null
}

export function FullMap({
  id,
  venueName,
  job,
  info,
  compact = false,
  onChange,
}: {
  id: string
  venueName: string
  job: FullMapJob | undefined
  info: FullMapInfo | null
  compact?: boolean
  onChange: () => void
}) {
  const [asking, setAsking] = useState<null | "start" | "live" | "discard">(null)
  const [busy, setBusy] = useState(false)
  // Pressed here: shown until GitHub lists the run.
  const [sent, setSent] = useState<Sent | null>(null)
  if (!info) return null

  const send = async (action: "start" | "live" | "discard") => {
    setBusy(true)
    try {
      await adminSend("POST", "/api/admin/photo-maps/map-fully", { id, action })
      setSent({ action, at: new Date().toISOString() })
      setAsking(null)
      toast.success(
        action === "start" ? `Claude is mapping ${venueName}` : action === "live" ? `Putting ${venueName}'s map live` : "Throwing it away",
        action === "start"
          ? "It usually takes one to three hours. You can close this page; come back to check it."
          : action === "live"
            ? "In about 15 minutes it is on the website and in the app."
            : "Nothing changes on the app."
      )
      setTimeout(onChange, 8000)
    } catch (err) {
      toast.error("Could not do that", errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const state = shownState(sent, job)

  const box = (children: React.ReactNode) => (
    <div className={`rounded-2xl border border-wf-border bg-white ${compact ? "mt-2 px-3 py-2.5" : "px-4 py-3.5"} text-[13.5px] leading-snug text-wf-body`}>{children}</div>
  )
  const watch = job?.runUrl ? (
    <a href={job.runUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-[12.5px] text-wf-muted hover:text-wf-primary">
      Details <ExternalLink size={12} aria-hidden="true" />
    </a>
  ) : null

  // Nothing started yet, or it is over and can be started again.
  if (!state || state === "skipped" || state === "failed" || state === "thrown_away" || state === "live") {
    const before =
      state === "skipped" ? (
        <Notice title="Claude looked, but did not build a map">{job?.reason?.replace(/^Skipped:\s*/, "") ?? "It found nothing on the photo to map."}</Notice>
      ) : state === "failed" ? (
        <Notice tone="warning" title="The mapping did not finish">{job?.reason ?? "Something stopped it part way."} {watch}</Notice>
      ) : state === "live" ? (
        <p className="flex items-center gap-1.5 text-wf-green-text">
          <CheckCircle2 size={15} aria-hidden="true" /> Claude&apos;s full map is live ({fmtAgo(job?.since)}).
        </p>
      ) : state === "thrown_away" ? (
        <p className="text-wf-muted">Claude&apos;s map was thrown away {fmtAgo(job?.since)}.</p>
      ) : null
    if (!info.canMap) return before ? box(before) : null
    if (asking === "start")
      return box(
        <div className="grid gap-2.5">
          <p>
            <b>Claude will draw {venueName}&apos;s whole map from this photo</b>, the way Trafford and Guy&apos;s were done: the corridors, lifts, entrances and every
            department, lined up with the street map, and checked.
          </p>
          <ul className="list-disc space-y-0.5 pl-5 text-wf-muted">
            <li>It takes one to three hours. You can close this page.</li>
            <li>It costs up to ${info.budgetUsd} of Claude.</li>
            <li>Nothing changes on the app until you look at it and press Put it live.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button tone="primary" busy={busy} onClick={() => send("start")}>
              <Wand2 size={15} aria-hidden="true" /> Yes, map it
            </Button>
            <Button tone="ghost" disabled={busy} onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )
    return box(
      <div className="grid gap-2.5">
        {before}
        {!info.configured ? (
          <p className="text-wf-muted">
            Map it fully is not set up yet: add GITHUB_DISPATCH_TOKEN (a GitHub token with Actions read and write on this repository) to the website&apos;s
            settings in Vercel.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button tone={state ? "secondary" : "primary"} size={compact ? "sm" : "md"} onClick={() => setAsking("start")}>
              <Wand2 size={15} aria-hidden="true" /> {state === "skipped" || state === "failed" ? "Try mapping it again" : state ? "Map it fully again" : "Map it fully"}
            </Button>
            {!state && !compact && <span className="text-[12.5px] text-wf-muted">Claude builds the hospital&apos;s whole map from the photo, for you to check.</span>}
          </div>
        )}
      </div>
    )
  }

  if (state === "starting" || state === "mapping")
    return box(
      <p className="flex flex-wrap items-center gap-2">
        <Loader2 size={15} className="animate-spin text-wf-primary" aria-hidden="true" />
        <span>
          <b>Claude is building the map</b>
          {state === "mapping" && job?.since ? `, started ${fmtAgo(job.since)}` : ""}. It usually takes one to three hours; you can close this page.
        </span>
        {watch}
      </p>
    )

  if (state === "going_live" || state === "throwing_away")
    return box(
      <p className="flex flex-wrap items-center gap-2">
        <Loader2 size={15} className="animate-spin text-wf-primary" aria-hidden="true" />
        <span>
          {state === "going_live" ? (
            <>
              <b>Putting it live…</b> It checks the app still works with it first. About 15 minutes until it is on the website and in the app.
            </>
          ) : (
            <b>Throwing it away…</b>
          )}
        </span>
        {watch}
      </p>
    )

  // Ready to check.
  const ready = job?.ready
  const lines = plainSummary(ready?.summary ?? "")
  return box(
    <div className="grid gap-3">
      <p className="flex items-center gap-1.5">
        <CheckCircle2 size={16} className="text-wf-green-text" aria-hidden="true" />
        <b>Claude&apos;s map is ready for you to check.</b>
      </p>
      {job?.liveFailed && (
        <Notice tone="warning" title="It was not put live">
          {job.liveFailed.reason ?? "Something stopped it."}{" "}
          <a href={job.liveFailed.runUrl} target="_blank" rel="noopener" className="underline">
            Details
          </a>
        </Notice>
      )}
      {ready && ready.images.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {ready.images.map((img) => (
            <figure key={img.url}>
              <a href={img.url} target="_blank" rel="noopener" title="Open it full size">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt={`Claude's map: ${img.label}`} loading="lazy" className="max-h-[420px] w-full rounded-xl border border-wf-border bg-white object-contain" />
              </a>
              <figcaption className="mt-1 text-[12.5px] text-wf-muted">{img.label}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {lines.length > 0 && (
        <details className="rounded-xl bg-wf-surface px-3 py-2" open={!compact}>
          <summary className="cursor-pointer font-medium">What Claude did</summary>
          <div className="mt-2 grid gap-1.5">
            {lines.slice(0, 60).map((l, i) =>
              l.kind === "li" ? (
                <p key={i} className="pl-4 -indent-3">
                  • {l.text}
                </p>
              ) : (
                <p key={i}>{l.text}</p>
              )
            )}
          </div>
        </details>
      )}
      <p className="text-[12.5px] text-wf-muted">
        {ready?.previewUrl ? (
          <>
            <a href={ready.previewUrl} target="_blank" rel="noopener" className="font-medium text-wf-primary">
              Try it before it goes live
            </a>{" "}
            (a private copy of the website with the new map) ·{" "}
          </>
        ) : null}
        {ready?.changesUrl && (
          <a href={ready.changesUrl} target="_blank" rel="noopener" className="hover:text-wf-primary">
            See every change
          </a>
        )}
      </p>
      {info.canMap &&
        (asking === "live" || asking === "discard" ? (
          <div className="grid gap-2 rounded-xl border border-wf-border px-3 py-2.5">
            <p>
              {asking === "live"
                ? `Put Claude's map of ${venueName} on the website and in the app, for everyone?`
                : "Throw Claude's map away? Nothing changes on the app; you can map it again later."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button tone={asking === "live" ? "primary" : "danger"} busy={busy} onClick={() => send(asking)}>
                {asking === "live" ? "Yes, put it live" : "Yes, throw it away"}
              </Button>
              <Button tone="ghost" disabled={busy} onClick={() => setAsking(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button tone="primary" onClick={() => setAsking("live")}>
              <Rocket size={15} aria-hidden="true" /> Put it live
            </Button>
            <Button tone="secondary" onClick={() => setAsking("discard")}>
              <Trash2 size={15} aria-hidden="true" /> Throw it away
            </Button>
          </div>
        ))}
    </div>
  )
}
