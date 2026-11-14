"use client"
import { useState } from "react"
import { Download, Play, ChevronRight, Eye, Sparkles, Loader2, Trash2 } from "lucide-react"
import { adminSend, Badge, Button, Card, ConfirmDialog, Empty, downloadCsv, fmtAgo, fmtNumber, type ConfirmRequest } from "../../ui"
import { useStaff } from "../../AdminShell"
import { toast } from "@/components/Toast"
import WeekBar from "./WeekBar"
import PostDrawer from "./PostDrawer"
import { STATUS, PLATFORM_LABELS, PLATFORM_SHORT, coverOf, videoOf, slidesOf, mediaUrl, fmtDay, fmtTime, postTitle, publishingSummary, ukDate, type Run, type Settings, type SocialData, type SocialPost } from "./shared"

type Filter = "all" | "needs-review" | "approved" | "published" | "blocked" | "rejected"

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "needs-review", label: "To review" },
  { id: "approved", label: "Approved" },
  { id: "published", label: "Published" },
  { id: "blocked", label: "Blocked" },
  { id: "rejected", label: "Rejected" },
]

export default function PostsTab({
  data,
  posts,
  loading,
  running,
  mode,
  connected,
  onWeek,
  onChange,
  onDraft,
  onRemoved,
}: {
  data: SocialData
  posts: SocialPost[]
  loading: boolean
  running: Run | null
  mode: Settings["mode"]
  connected: Set<string>
  onWeek: (w: string) => void
  onChange: (p: SocialPost) => void
  onDraft: (() => void) | null
  onRemoved: () => void
}) {
  const [filter, setFilter] = useState<Filter>("all")
  const [open, setOpen] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const staff = useStaff()

  if (!data.week) {
    return (
      <Card>
        <Empty title="No posts yet">
          {onDraft ? "Draft a week to make the first ones. After that, a new week is drafted by itself every Wednesday." : "The first posts appear after the weekly drafting runs on Wednesday."}
        </Empty>
        {onDraft && (
          <div className="flex justify-center pb-4">
            <Button tone="primary" onClick={onDraft}>
              <Sparkles size={14} aria-hidden="true" /> Draft a week
            </Button>
          </div>
        )}
      </Card>
    )
  }

  const count = (f: Filter) => (f === "all" ? posts.length : posts.filter((p) => p.status === f).length)
  const shown = posts.filter((p) => filter === "all" || p.status === filter)
  const days = new Map<string, SocialPost[]>()
  for (const p of shown) {
    const d = p.scheduledAt ? ukDate(p.scheduledAt) : "unscheduled"
    days.set(d, [...(days.get(d) ?? []), p])
  }
  const firstToReview = posts.find((p) => p.status === "needs-review")
  const ready = posts.filter((p) => p.status === "approved" || p.status === "published")
  const unsent = posts.filter((p) => p.status !== "published" && !p.platforms.some((pl) => p.publishResults[pl]?.ok))

  const exportSchedule = () =>
    downloadCsv(`findway-social-${data.week}.csv`, [
      ["date", "time", "timezone", "platform", "post_id", "format", "caption", "media", "link"],
      ...ready.flatMap((p) => {
        const date = p.scheduledAt ? ukDate(p.scheduledAt) : ""
        const media = (videoOf(p) ? [videoOf(p)!] : slidesOf(p)).map((m) => `${p.id}/${m.name}`)
        return p.platforms.map((pl) => [date, fmtTime(p.scheduledAt), "Europe/London", pl, p.id, p.format, p.captions[pl] ?? "", media.join(" | "), p.links[pl] ?? ""])
      }),
    ])

  return (
    <div className={loading ? "opacity-70" : ""}>
      <WeekBar weeks={data.weeks} week={data.week} onWeek={onWeek}>
        {staff.can("social.edit") && (
          <Button
            tone="ghost"
            disabled={!unsent.length}
            onClick={() =>
              setConfirm({
                title: "Clear this week's unposted posts?",
                body: (
                  <>
                    <p>
                      Deletes the {unsent.length} {unsent.length === 1 ? "post" : "posts"} of this week that have not gone out anywhere, approved ones included, so the week can be drafted afresh. Posts already out on a platform are kept.
                    </p>
                    <p className="mt-2">Then draft the week again: run Social drafts on GitHub with this week&apos;s Monday ({data.week}), or press Draft a week.</p>
                  </>
                ),
                confirmLabel: `Delete ${unsent.length} ${unsent.length === 1 ? "post" : "posts"}`,
                danger: true,
                run: async () => {
                  const r = await adminSend<{ deleted: number; kept: number }>("POST", "/api/admin/social/clear", { week: data.week })
                  toast.success(`${r.deleted} ${r.deleted === 1 ? "post" : "posts"} deleted`, r.kept ? `${r.kept} kept: already out on a platform` : undefined)
                  setOpen(null)
                  onRemoved()
                },
              })
            }
            title="Delete the posts that have not gone out anywhere"
          >
            <Trash2 size={14} aria-hidden="true" /> Clear unposted
          </Button>
        )}
        <Button disabled={!ready.length} onClick={exportSchedule} title="Approved and published posts, for a scheduler">
          <Download size={14} aria-hidden="true" /> Export schedule
        </Button>
      </WeekBar>

      {running && (
        <div className="mb-4 flex items-center gap-2.5 rounded-2xl border border-[#D9E9FB] bg-[#F2F8FF] px-4 py-3 text-[13.5px] text-wf-body">
          <Loader2 size={15} className="animate-spin text-wf-primary" aria-hidden="true" />
          <span>
            A week is being drafted (started {fmtAgo(running.createdAt)}).{" "}
            <a href={running.url} target="_blank" rel="noreferrer" className="font-semibold text-wf-primary underline">
              Follow it
            </a>
          </span>
        </div>
      )}

      {firstToReview && (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[14px] text-amber-900">
            <span className="font-semibold">{count("needs-review")} {count("needs-review") === 1 ? "post needs" : "posts need"} review.</span>{" "}
            {mode === "manual" ? "Approved posts are exported to your scheduler." : "Approved posts go out by themselves at their time."}
          </p>
          <Button tone="primary" size="sm" onClick={() => setOpen(firstToReview.id)}>
            <Eye size={14} aria-hidden="true" /> Start reviewing
          </Button>
        </div>
      )}

      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Filter by status">
        {FILTERS.map((f) => {
          const n = count(f.id)
          return (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`flex flex-none items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold ${
                filter === f.id ? "border-wf-primary bg-wf-primary text-white" : n ? "border-wf-border bg-white text-wf-body hover:border-wf-primary" : "border-wf-border bg-white text-wf-faint"
              }`}
            >
              {f.label}
              <span className={`text-[12px] ${filter === f.id ? "text-white/80" : "text-wf-muted"}`}>{n}</span>
            </button>
          )
        })}
      </div>

      {shown.length === 0 ? (
        <Card>
          <Empty title="Nothing here">No post this week has that status.</Empty>
        </Card>
      ) : (
        <div className="space-y-5">
          {[...days.entries()].map(([day, list]) => (
            <section key={day} aria-label={day === "unscheduled" ? "Not scheduled" : fmtDay(list[0].scheduledAt!)}>
              <h2 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-wf-muted">{day === "unscheduled" ? "Not scheduled" : fmtDay(list[0].scheduledAt!)}</h2>
              <ul className="overflow-hidden rounded-2xl border border-wf-border bg-white">
                {list.map((p) => (
                  <li key={p.id} className="border-b border-wf-border-faint last:border-b-0">
                    <PostRow post={p} visits={data.visits.filter((v) => v.campaign === p.id).reduce((n, v) => n + v.visits, 0)} onOpen={() => setOpen(p.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <PostDrawer
        posts={posts}
        openId={open}
        visits={data.visits}
        connected={connected}
        mode={mode}
        onOpen={setOpen}
        onChange={onChange}
        onDeleted={() => {
          setOpen(null)
          onRemoved()
        }}
      />
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </div>
  )
}

function PostRow({ post, visits, onOpen }: { post: SocialPost; visits: number; onOpen: () => void }) {
  const status = (post.missed ? STATUS.missed : STATUS[post.status]) ?? STATUS["needs-review"]
  const cover = coverOf(post)
  const publishing = publishingSummary(post)
  // The first refusal, so the reason shows without opening the post.
  const failedOn = post.platforms.find((pl) => post.publishResults[pl] && !post.publishResults[pl].ok)
  const firstError = failedOn ? `${PLATFORM_LABELS[failedOn] ?? failedOn}: ${post.publishResults[failedOn].error ?? "failed"}` : null
  return (
    <button onClick={onOpen} className="flex w-full items-center gap-3.5 px-3.5 py-3 text-left hover:bg-wf-surface-2 sm:px-4">
      <span className="relative h-[68px] w-[54px] flex-none overflow-hidden rounded-lg border border-wf-border bg-wf-surface">
        {cover && (
          // eslint-disable-next-line @next/next/no-img-element -- served from the database to signed-in staff
          <img src={mediaUrl(post, cover.name)} alt="" loading="lazy" className="h-full w-full object-cover" />
        )}
        {videoOf(post) && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
            <Play size={16} className="fill-white text-white" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-[13px] font-semibold tabular-nums text-wf-teal-text">{fmtTime(post.scheduledAt)}</span>
          <span className="truncate text-[14.5px] font-semibold text-wf-ink">{postTitle(post)}</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-1">
          {post.platforms.map((pl) => {
            const r = post.publishResults[pl]
            return (
              <span
                key={pl}
                title={`${PLATFORM_LABELS[pl]}${r ? (r.ok ? ": posted" : `: failed (${r.error})`) : ""}`}
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${r?.ok ? "bg-wf-teal-tint text-wf-teal-text" : r ? "bg-red-50 text-red-700" : "bg-wf-surface text-wf-muted"}`}
              >
                {PLATFORM_SHORT[pl] ?? pl}
              </span>
            )
          })}
          {publishing && <span className={`ml-1 text-[12px] font-medium ${publishing.tone === "red" ? "text-red-700" : "text-amber-800"}`}>{publishing.text}</span>}
        </span>
        {firstError && (
          <span className="mt-1 line-clamp-2 block text-[12px] leading-snug text-red-700" title={firstError}>
            {firstError}
          </span>
        )}
      </span>
      <span className="hidden flex-none text-right text-[12.5px] text-wf-muted sm:block">{visits ? `${fmtNumber(visits)} visits` : ""}</span>
      <span className="flex-none">
        <Badge tone={status.tone}>{status.label}</Badge>
      </span>
      <ChevronRight size={16} className="flex-none text-wf-faint" aria-hidden="true" />
    </button>
  )
}
