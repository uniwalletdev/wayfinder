"use client"
import { useMemo, useState } from "react"
import { Check, X, Undo2, Send, Download, Sparkles, ExternalLink, Copy, Film, Images, Save } from "lucide-react"
import {
  useAdmin,
  adminSend,
  PageHeader,
  Card,
  Stat,
  Badge,
  Button,
  Select,
  Loading,
  ErrorState,
  Empty,
  Notice,
  ConfirmDialog,
  type ConfirmRequest,
  fmtNumber,
  fmtAgo,
  errorText,
  downloadCsv,
} from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"
import type { SocialPost, WeekSummary, VisitCount } from "@/lib/social/posts"
import type { PostAction } from "@/lib/social/status"
import { bioLink, SOCIAL_PLATFORMS } from "@/lib/social/campaign"

interface Run {
  number: number
  status: string
  conclusion: string | null
  createdAt: string
  url: string
}

interface SocialData {
  weeks: WeekSummary[]
  week: string | null
  posts: SocialPost[]
  visits: VisitCount[]
  workflow: { canDispatch: boolean; url: string; runs: Run[]; error?: string }
}

const FORMAT_LABELS: Record<string, string> = {
  demo: "Demo video",
  "where-is": "Hospital guide",
  "first-visit": "First visit",
  "step-free": "Step-free",
  "for-hospitals": "For hospitals",
}

const PLATFORM_LABELS: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook", linkedin: "LinkedIn" }

const STATUS: Record<string, { label: string; tone: "neutral" | "primary" | "green" | "teal" | "amber" | "red" }> = {
  "needs-review": { label: "To review", tone: "amber" },
  blocked: { label: "Blocked", tone: "red" },
  approved: { label: "Approved", tone: "green" },
  published: { label: "Published", tone: "teal" },
  rejected: { label: "Rejected", tone: "neutral" },
}

const london = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso))
    : "Not scheduled"

const londonParts = (iso: string | null) => {
  if (!iso) return { date: "", time: "" }
  const d = new Date(iso)
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(d)
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }).format(d)
  return { date, time }
}

const mediaUrl = (post: SocialPost, name: string, download = false) =>
  `/api/admin/social/media/${encodeURIComponent(post.id)}/${encodeURIComponent(name)}${download ? "?download=1" : ""}`

function nextMonday(): string {
  const d = new Date()
  const u = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  u.setUTCDate(u.getUTCDate() + ((8 - u.getUTCDay()) % 7 || 7))
  return u.toISOString().slice(0, 10)
}

export default function SocialView() {
  const staff = useStaff()
  const [week, setWeek] = useState<string | null>(null)
  const { data, error, loading, reload } = useAdmin<SocialData>(`/api/admin/social${week ? `?week=${week}` : ""}`)
  const [changed, setChanged] = useState<Record<string, SocialPost>>({})
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const posts = useMemo(() => (data?.posts ?? []).map((p) => changed[p.id] ?? p), [data, changed])
  const visits = data?.visits ?? []
  const counts = posts.reduce<Record<string, number>>((c, p) => ((c[p.status] = (c[p.status] ?? 0) + 1), c), {})
  const postVisits = visits.filter((v) => v.campaign !== "bio").reduce((n, v) => n + v.visits, 0)
  const bioVisits = visits.filter((v) => v.campaign === "bio").reduce((n, v) => n + v.visits, 0)
  const running = data?.workflow.runs.find((r) => r.status !== "completed")

  const update = (p: SocialPost) => setChanged((c) => ({ ...c, [p.id]: p }))

  const draftWeek = () => {
    let chosen = nextMonday()
    let ai = false
    setConfirm({
      title: "Draft a week of posts",
      body: (
        <div className="space-y-3">
          <p>Starts the Social drafts workflow on GitHub. It records the demo videos from the live site, draws the images, and puts the drafts here in about ten minutes. Posts already approved for that week are kept.</p>
          <label className="block text-[13px] text-wf-muted">
            Week starting (a Monday)
            <input type="date" defaultValue={chosen} onChange={(e) => (chosen = e.target.value)} className="mt-1 block w-full rounded-xl border border-wf-border px-3 py-2 text-[14px] text-wf-ink" />
          </label>
          <label className="flex items-center gap-2 text-[13.5px] text-wf-body">
            <input type="checkbox" onChange={(e) => (ai = e.target.checked)} /> Captions written by Claude (checked by the same rules)
          </label>
        </div>
      ),
      confirmLabel: "Start drafting",
      run: async () => {
        await adminSend("POST", "/api/admin/social/generate", { week: chosen, ai })
        toast.success("Drafting started", "The posts appear here when the workflow finishes.")
        setTimeout(reload, 4000)
      },
    })
  }

  const exportSchedule = () => {
    const ready = posts.filter((p) => p.status === "approved" || p.status === "published")
    downloadCsv(`findway-social-${data?.week}.csv`, [
      ["date", "time", "timezone", "platform", "post_id", "format", "caption", "media", "link"],
      ...ready.flatMap((p) => {
        const { date, time } = londonParts(p.scheduledAt)
        const media = p.media.filter((m) => (p.format === "demo" ? m.name === "video.mp4" : m.name.startsWith("slide-"))).map((m) => `${p.id}/${m.name}`)
        return p.platforms.map((pl) => [date, time, "Europe/London", pl, p.id, p.format, p.captions[pl] ?? "", media.join(" | "), p.links[pl] ?? ""])
      }),
    ])
  }

  return (
    <>
      <PageHeader
        title="Social posts"
        description="Drafts for Instagram, TikTok, YouTube, Facebook and LinkedIn, made each week from the hospital maps. Nothing goes out until it is approved here; then export the schedule for the scheduler, download the media, and mark each post published once it is live."
        actions={
          <>
            {data && data.weeks.length > 0 && (
              <Select
                label="Week"
                value={data.week ?? ""}
                onChange={(v) => {
                  setChanged({})
                  setWeek(v)
                }}
                options={data.weeks.map((w) => ({ value: w.week, label: `Week of ${w.week}${w.toReview ? ` · ${w.toReview} to review` : ""}` }))}
              />
            )}
            <Button disabled={!posts.some((p) => p.status === "approved" || p.status === "published")} onClick={exportSchedule}>
              <Download size={14} aria-hidden="true" /> Export schedule
            </Button>
            {staff.can("social.generate") &&
              (data?.workflow.canDispatch ? (
                <Button tone="primary" onClick={draftWeek} disabled={!!running}>
                  <Sparkles size={14} aria-hidden="true" /> Draft a week
                </Button>
              ) : (
                data && (
                  <a href={data.workflow.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-wf-primary px-3.5 py-2 text-[13.5px] font-semibold text-white">
                    <Sparkles size={14} aria-hidden="true" /> Draft a week on GitHub
                  </a>
                )
              ))}
          </>
        }
      />

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className={`space-y-5 ${loading ? "opacity-70" : ""}`}>
          {running && (
            <Notice title={`Drafting in progress (run #${running.number})`}>
              Started {fmtAgo(running.createdAt)}. The posts appear here when it finishes.{" "}
              <a href={running.url} target="_blank" rel="noreferrer" className="font-semibold text-wf-primary underline">
                Follow it on GitHub
              </a>
            </Notice>
          )}

          {data.weeks.length === 0 ? (
            <Card>
              <Empty title="No posts yet">
                {staff.can("social.generate")
                  ? "Press Draft a week to make the first ones. The workflow also runs by itself every Wednesday for the week after."
                  : "The first drafts appear after the weekly workflow runs."}
              </Empty>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <Stat label="To review" value={fmtNumber(counts["needs-review"] ?? 0)} tone={counts["needs-review"] ? "attention" : "default"} />
                <Stat label="Blocked" value={fmtNumber(counts.blocked ?? 0)} hint="Break a rule: edit the words" />
                <Stat label="Approved" value={fmtNumber(counts.approved ?? 0)} hint="Ready for the scheduler" />
                <Stat label="Published" value={fmtNumber(counts.published ?? 0)} />
                <Stat label="Visits from posts" value={fmtNumber(postVisits)} hint={`Plus ${fmtNumber(bioVisits)} from profile links`} />
              </div>

              {posts.map((p) => (
                <PostCard key={p.id} post={p} visits={visits.filter((v) => v.campaign === p.id)} canEdit={staff.can("social.edit")} onChange={update} />
              ))}
            </>
          )}

          <BioLinks />
        </div>
      )}
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}

function BioLinks() {
  const site = typeof window === "undefined" ? "" : window.location.origin
  return (
    <Card title="Profile links">
      <p className="mb-3 text-[13.5px] text-wf-muted">
        Put one in each platform&apos;s bio. It opens the link page with this week&apos;s hospitals and the app, and counts visits under &ldquo;profile links&rdquo;.
      </p>
      <ul className="divide-y divide-wf-border-faint">
        {SOCIAL_PLATFORMS.map((p) => {
          const link = bioLink(site, p)
          return (
            <li key={p} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="w-24 text-[13.5px] font-semibold text-wf-ink">{PLATFORM_LABELS[p]}</span>
              <code className="min-w-0 flex-1 truncate text-[12.5px] text-wf-muted">{link}</code>
              <Button
                size="sm"
                onClick={() =>
                  navigator.clipboard.writeText(link).then(
                    () => toast.success(`${PLATFORM_LABELS[p]} link copied`),
                    () => toast.error("Could not copy the link"),
                  )
                }
              >
                <Copy size={13} aria-hidden="true" /> Copy
              </Button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function PostCard({ post, visits, canEdit, onChange }: { post: SocialPost; visits: VisitCount[]; canEdit: boolean; onChange: (p: SocialPost) => void }) {
  const [tab, setTab] = useState(post.platforms[0] ?? "")
  const [drafts, setDrafts] = useState(post.captions)
  const [notes, setNotes] = useState(post.notes ?? "")
  const [shown, setShown] = useState(post)
  const [busy, setBusy] = useState<string | null>(null)
  // A saved change comes back as a new post: start editing from it.
  if (shown !== post) {
    setShown(post)
    setDrafts(post.captions)
    setNotes(post.notes ?? "")
  }
  const dirty = post.platforms.some((p) => (drafts[p] ?? "") !== (post.captions[p] ?? ""))
  const status = STATUS[post.status] ?? STATUS["needs-review"]
  const video = post.media.find((m) => m.name === "video.mp4")
  const images = post.media.filter((m) => (video ? m.name.startsWith("card-") : m.name.startsWith("slide-")))
  const blocks = post.checks.filter((c) => c.level === "block")
  const warns = post.checks.filter((c) => c.level === "warn")
  const total = visits.reduce((n, v) => n + v.visits, 0)

  const send = async (what: string, change: { action?: PostAction; captions?: Record<string, string>; notes?: string }, done: string) => {
    setBusy(what)
    try {
      const res = await adminSend<{ post: SocialPost }>("PATCH", `/api/admin/social/${encodeURIComponent(post.id)}`, change)
      onChange(res.post)
      if (change.captions && res.post.status === "blocked") toast.error("Saved, but the post is blocked", "A caption breaks a rule: see Checks.")
      else toast.success(done)
    } catch (err) {
      toast.error("Could not change the post", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <article className="rounded-2xl border border-wf-border bg-white p-5" aria-labelledby={`post-${post.id}`}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-wf-teal-text">{london(post.scheduledAt)}</p>
          <h2 id={`post-${post.id}`} className="font-display text-[17px] font-semibold text-wf-ink">
            {FORMAT_LABELS[post.format] ?? post.format}
            {post.hospital ? ` · ${post.hospital.name}` : ""}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={status.tone}>{status.label}</Badge>
            {post.platforms.map((p) => (
              <Badge key={p}>{PLATFORM_LABELS[p] ?? p}</Badge>
            ))}
            {post.hospital && (
              <Badge tone={post.hospital.tier === "verified" ? "green" : "amber"} title="How far the hospital's map has been checked">
                Map: {post.hospital.tier}
              </Badge>
            )}
            {post.copy === "claude" && <Badge tone="primary">Captions by Claude</Badge>}
            {total > 0 && <Badge tone="teal">{fmtNumber(total)} visits</Badge>}
          </div>
          {post.decidedBy && (
            <p className="mt-1.5 text-[12px] text-wf-faint">
              {status.label} by {post.decidedBy} {fmtAgo(post.decidedAt)}
            </p>
          )}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {post.status === "needs-review" && (
              <Button tone="primary" busy={busy === "approve"} disabled={dirty} title={dirty ? "Save the captions first" : undefined} onClick={() => send("approve", { action: "approve" }, "Post approved")}>
                <Check size={14} aria-hidden="true" /> Approve
              </Button>
            )}
            {(post.status === "needs-review" || post.status === "blocked" || post.status === "approved") && (
              <Button busy={busy === "reject"} onClick={() => send("reject", { action: "reject" }, "Post rejected")}>
                <X size={14} aria-hidden="true" /> Reject
              </Button>
            )}
            {post.status === "approved" && (
              <Button tone="primary" busy={busy === "published"} onClick={() => send("published", { action: "published" }, "Marked published")}>
                <Send size={14} aria-hidden="true" /> Mark published
              </Button>
            )}
            {(post.status === "approved" || post.status === "rejected") && (
              <Button tone="ghost" busy={busy === "reopen"} onClick={() => send("reopen", { action: "reopen" }, "Post reopened")}>
                <Undo2 size={14} aria-hidden="true" /> Reopen
              </Button>
            )}
          </div>
        )}
      </header>

      <div className="mt-4 flex gap-2.5 overflow-x-auto pb-1">
        {video && (
          <video src={mediaUrl(post, video.name)} controls playsInline preload="metadata" className="h-[340px] flex-none rounded-xl bg-black" />
        )}
        {images.map((m) => (
          // eslint-disable-next-line @next/next/no-img-element -- served from the database to signed-in staff
          <img key={m.name} src={mediaUrl(post, m.name)} alt="" loading="lazy" className="h-[240px] flex-none rounded-lg border border-wf-border" />
        ))}
        {!video && images.length === 0 && <p className="text-[13px] text-wf-faint">No media for this post.</p>}
      </div>
      {post.media.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
          <span className="text-wf-muted">{video ? <Film size={13} className="inline" aria-hidden="true" /> : <Images size={13} className="inline" aria-hidden="true" />} Download:</span>
          {(video ? [video] : images).map((m) => (
            <a key={m.name} href={mediaUrl(post, m.name, true)} className="font-semibold text-wf-primary hover:underline">
              {m.name}
            </a>
          ))}
        </p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="min-w-0">
          <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label="Caption per platform">
            {post.platforms.map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={tab === p}
                onClick={() => setTab(p)}
                className={`rounded-lg px-2.5 py-1 text-[12.5px] font-semibold ${tab === p ? "bg-wf-primary text-white" : "bg-wf-surface text-wf-body"}`}
              >
                {PLATFORM_LABELS[p] ?? p}
                {(drafts[p] ?? "") !== (post.captions[p] ?? "") ? " •" : ""}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor={`cap-${post.id}`}>
            {PLATFORM_LABELS[tab]} caption
          </label>
          <textarea
            id={`cap-${post.id}`}
            value={drafts[tab] ?? ""}
            readOnly={!canEdit || post.status === "published"}
            onChange={(e) => setDrafts((d) => ({ ...d, [tab]: e.target.value }))}
            rows={9}
            className="w-full rounded-xl border border-wf-border bg-wf-surface-2 px-3 py-2 text-[13.5px] leading-relaxed text-wf-ink outline-none focus:border-wf-primary"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <a href={post.links[tab]} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 truncate text-[12.5px] text-wf-primary hover:underline">
              <ExternalLink size={12} aria-hidden="true" /> <span className="truncate">{post.links[tab]}</span>
            </a>
            {canEdit && dirty && (
              <div className="flex gap-2">
                <Button size="sm" tone="ghost" onClick={() => setDrafts(post.captions)}>
                  Undo
                </Button>
                <Button size="sm" tone="primary" busy={busy === "captions"} onClick={() => send("captions", { captions: drafts }, "Captions saved and checked")}>
                  <Save size={13} aria-hidden="true" /> Save captions
                </Button>
              </div>
            )}
          </div>
          {post.copyNote && <p className="mt-2 text-[12px] text-wf-faint">{post.copyNote}</p>}
        </section>

        <section className="min-w-0 space-y-4">
          <div>
            <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-wf-muted">Checks</h3>
            {post.checks.length === 0 ? (
              <p className="rounded-lg bg-wf-green-tint px-3 py-2 text-[13px] text-wf-green-text">No issues found</p>
            ) : (
              <ul className="space-y-1.5">
                {[...blocks, ...warns].map((c, i) => (
                  <li key={i} className={`rounded-lg px-3 py-2 text-[13px] ${c.level === "block" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
                    <span className="font-semibold">{c.level === "block" ? "Blocked:" : "Check:"}</span> {c.why}
                    {c.match ? ` (“${c.match}”)` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <details>
            <summary className="cursor-pointer text-[12px] font-semibold uppercase tracking-wide text-wf-muted">Facts and where they came from ({post.facts.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {post.facts.map((f, i) => (
                <li key={i} className="text-[13px] text-wf-body">
                  {f.text}
                  <span className="block text-[11.5px] text-wf-faint">
                    {f.source?.waypoint ? `Map: ${f.source.venue} / ${f.source.waypoint}` : f.source?.field ? `Map: ${f.source.venue} · ${f.source.field}` : f.source?.page ? `Page: ${f.source.page}` : f.source?.feature ? `App feature: ${f.source.feature}` : f.source?.computed ? `Computed: ${f.source.computed}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </details>
          {post.script && (
            <details>
              <summary className="cursor-pointer text-[12px] font-semibold uppercase tracking-wide text-wf-muted">Video script</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-wf-body">
                {post.script.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ol>
            </details>
          )}
          {visits.length > 0 && (
            <p className="text-[12.5px] text-wf-muted">
              Visits: {visits.map((v) => `${PLATFORM_LABELS[v.source] ?? v.source} ${fmtNumber(v.visits)}`).join(" · ")}
            </p>
          )}
          <div>
            <label htmlFor={`notes-${post.id}`} className="mb-1 block text-[12px] font-semibold uppercase tracking-wide text-wf-muted">
              Notes
            </label>
            <textarea
              id={`notes-${post.id}`}
              value={notes}
              readOnly={!canEdit}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (post.notes ?? "") && send("notes", { notes }, "Notes saved")}
              rows={2}
              placeholder={canEdit ? "For the team: what to change, when it went out…" : ""}
              className="w-full rounded-xl border border-wf-border bg-wf-surface-2 px-3 py-2 text-[13px] text-wf-ink outline-none focus:border-wf-primary"
            />
          </div>
        </section>
      </div>
    </article>
  )
}
