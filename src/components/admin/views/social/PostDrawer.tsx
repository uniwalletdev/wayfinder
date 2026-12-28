"use client"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { X, Check, Undo2, Send, Trash2, ChevronLeft, ChevronRight, ExternalLink, Save, Rocket, RotateCw, Download, CircleCheck, CircleAlert, Clock } from "lucide-react"
import { adminSend, Badge, Button, errorText, fmtAgo, fmtNumber } from "../../ui"
import { useStaff } from "../../AdminShell"
import { toast } from "@/components/Toast"
import type { PostAction } from "@/lib/social/status"
import {
  STATUS,
  PLATFORM_LABELS,
  CAPTION_LIMITS,
  mediaUrl,
  videoOf,
  slidesOf,
  fmtWhen,
  postTitle,
  type Settings,
  type SocialPost,
  type VisitCount,
} from "./shared"

// One post, everything about it, and what can be done with it: a panel over
// the list, with Previous and Next to go through the week without closing it.

export default function PostDrawer({
  posts,
  openId,
  visits,
  connected,
  mode,
  onOpen,
  onChange,
  onDeleted,
}: {
  posts: SocialPost[]
  openId: string | null
  visits: VisitCount[]
  connected: Set<string>
  mode: Settings["mode"]
  onOpen: (id: string | null) => void
  onChange: (p: SocialPost) => void
  onDeleted: (id: string) => void
}) {
  const index = posts.findIndex((p) => p.id === openId)
  const post = index >= 0 ? posts[index] : null
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!openId) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpen(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [openId, onOpen])

  if (!post) return null
  const prev = posts[index - 1]
  const next = posts[index + 1]
  // After a decision, the next post that still needs one.
  const nextToReview = () => [...posts.slice(index + 1), ...posts.slice(0, index)].find((p) => p.status === "needs-review")

  return (
    <div className="fixed inset-0 z-[900] flex justify-end bg-[#0B1B2E]/35" onClick={() => onOpen(null)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="post-title"
        className="flex h-full w-full max-w-[780px] flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-wf-border px-5 py-4">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-wf-teal-text">{fmtWhen(post.scheduledAt)}</p>
            <h2 id="post-title" className="line-clamp-2 font-display text-[18px] font-semibold leading-snug text-wf-ink">
              {postTitle(post)}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Badge tone={(post.missed ? STATUS.missed : STATUS[post.status])?.tone ?? "neutral"}>{(post.missed ? STATUS.missed : STATUS[post.status])?.label ?? post.status}</Badge>
              {post.hospital && (
                <Badge tone={post.hospital.tier === "verified" ? "green" : "amber"} title="How far the hospital's map has been checked">
                  Map {post.hospital.tier}
                </Badge>
              )}
              {post.copy === "claude" && <Badge tone="primary">Captions by Claude</Badge>}
              {post.decidedBy && (
                <span className="text-[12px] text-wf-faint">
                  {STATUS[post.status]?.label} by {post.decidedBy} {fmtAgo(post.decidedAt)}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-none items-center gap-1">
            <IconButton label="Previous post" disabled={!prev} onClick={() => prev && onOpen(prev.id)}>
              <ChevronLeft size={17} />
            </IconButton>
            <span className="px-1 text-[12.5px] tabular-nums text-wf-muted">
              {index + 1}/{posts.length}
            </span>
            <IconButton label="Next post" disabled={!next} onClick={() => next && onOpen(next.id)}>
              <ChevronRight size={17} />
            </IconButton>
            <button ref={closeRef} onClick={() => onOpen(null)} aria-label="Close" className="ml-1 rounded-full p-2 text-wf-muted hover:bg-wf-surface hover:text-wf-ink">
              <X size={18} />
            </button>
          </div>
        </header>
        {/* Keyed by post so the caption being edited never carries over to another post. */}
        <Body key={post.id} post={post} visits={visits.filter((v) => v.campaign === post.id)} connected={connected} mode={mode} onChange={onChange} onDecided={() => onOpen(nextToReview()?.id ?? post.id)} onDeleted={() => onDeleted(post.id)} />
      </div>
    </div>
  )
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded-full p-2 text-wf-body hover:bg-wf-surface disabled:opacity-30 disabled:hover:bg-transparent">
      {children}
    </button>
  )
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-wf-border-faint px-5 py-4 last:border-b-0">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-wf-muted">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Body({
  post,
  visits,
  connected,
  mode,
  onChange,
  onDecided,
  onDeleted,
}: {
  post: SocialPost
  visits: VisitCount[]
  connected: Set<string>
  mode: Settings["mode"]
  onChange: (p: SocialPost) => void
  onDecided: () => void
  onDeleted: () => void
}) {
  const staff = useStaff()
  const canEdit = staff.can("social.edit")
  const [tab, setTab] = useState(post.platforms[0] ?? "")
  const [drafts, setDrafts] = useState(post.captions)
  const [notes, setNotes] = useState(post.notes ?? "")
  const [shown, setShown] = useState(post)
  const [busy, setBusy] = useState<string | null>(null)
  // A saved change comes back as a new post: carry on from it.
  if (shown !== post) {
    setShown(post)
    setDrafts(post.captions)
    setNotes(post.notes ?? "")
  }
  const dirty = post.platforms.some((p) => (drafts[p] ?? "") !== (post.captions[p] ?? ""))
  const video = videoOf(post)
  const slides = slidesOf(post)
  const blocks = post.checks.filter((c) => c.level === "block")
  const warns = post.checks.filter((c) => c.level === "warn")
  const unsent = post.platforms.filter((p) => !post.publishResults[p]?.ok)
  const sendable = unsent.filter((p) => connected.has(p))
  const failed = post.platforms.filter((p) => post.publishResults[p] && !post.publishResults[p].ok)
  const editable = canEdit && post.status !== "published"
  // Nothing has gone out anywhere: the post can be deleted.
  const deletable = post.status !== "published" && !post.platforms.some((p) => post.publishResults[p]?.ok)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const remove = async () => {
    if (!confirmDelete) return setConfirmDelete(true)
    setBusy("delete")
    try {
      await adminSend("DELETE", `/api/admin/social/${encodeURIComponent(post.id)}`)
      toast.success("Post deleted")
      onDeleted()
    } catch (err) {
      toast.error("Could not delete the post", errorText(err))
      setBusy(null)
      setConfirmDelete(false)
    }
  }
  const text = drafts[tab] ?? ""
  const limit = CAPTION_LIMITS[tab] ?? 2200

  const change = async (what: string, body: { action?: PostAction; captions?: Record<string, string>; notes?: string }, done: string) => {
    setBusy(what)
    try {
      const res = await adminSend<{ post: SocialPost }>("PATCH", `/api/admin/social/${encodeURIComponent(post.id)}`, body)
      onChange(res.post)
      if (body.captions && res.post.status === "blocked") toast.error("Saved, but the post is blocked", "A caption breaks a rule: see Checks.")
      else toast.success(done)
      if (body.action === "approve" || body.action === "reject") onDecided()
    } catch (err) {
      toast.error("Could not change the post", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  // Two presses: the first asks, the second posts to that platform again.
  const [confirmAgain, setConfirmAgain] = useState<string | null>(null)
  const postNow = async (again?: string) => {
    setBusy(again ? `again:${again}` : "post")
    setConfirmAgain(null)
    try {
      const res = await adminSend<{ post: SocialPost; result: { sent: string[]; failed: { platform: string; error: string }[]; skipped: string[] } }>(
        "POST",
        `/api/admin/social/${encodeURIComponent(post.id)}/publish`,
        again ? { again } : undefined,
      )
      onChange(res.post)
      const { sent, failed: bad, skipped } = res.result
      if (bad.length) toast.error(`Failed on ${bad.map((f) => PLATFORM_LABELS[f.platform] ?? f.platform).join(", ")}`, bad[0].error)
      else toast.success(`Posted to ${sent.map((s) => PLATFORM_LABELS[s] ?? s).join(", ")}`, skipped.length ? `Not connected, so left for you: ${skipped.map((s) => PLATFORM_LABELS[s] ?? s).join(", ")}` : undefined)
    } catch (err) {
      toast.error("Could not post it", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="flex-1 overflow-y-auto">
        <Section
          title={video ? "Video" : `Images (${slides.length})`}
          aside={
            video ? (
              <a href={mediaUrl(post, video.name, true)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-wf-primary hover:underline">
                <Download size={12} aria-hidden="true" /> Download video
              </a>
            ) : slides.length ? (
              <details className="relative text-[12.5px]">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-semibold text-wf-primary hover:underline">
                  <Download size={12} aria-hidden="true" /> Download
                </summary>
                <ul className="absolute right-0 z-10 mt-1 w-40 rounded-xl border border-wf-border bg-white py-1 shadow-lg">
                  {slides.map((m, i) => (
                    <li key={m.name}>
                      <a href={mediaUrl(post, m.name, true)} className="block px-3 py-1.5 text-wf-body hover:bg-wf-surface">
                        Image {i + 1}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            ) : undefined
          }
        >
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {video && <video src={mediaUrl(post, video.name)} controls playsInline preload="metadata" className="h-[360px] flex-none rounded-xl bg-black" />}
            {!video &&
              slides.map((m) => (
                // eslint-disable-next-line @next/next/no-img-element -- served from the database to signed-in staff
                <img key={m.name} src={mediaUrl(post, m.name)} alt="" loading="lazy" className="h-[260px] flex-none rounded-lg border border-wf-border" />
              ))}
            {!video && !slides.length && <p className="text-[13px] text-wf-faint">No media for this post.</p>}
          </div>
        </Section>

        <Section title="Checks">
          {post.checks.length === 0 ? (
            <p className="flex items-center gap-2 rounded-xl bg-wf-green-tint px-3 py-2 text-[13.5px] text-wf-green-text">
              <CircleCheck size={15} aria-hidden="true" /> Passed every check
            </p>
          ) : (
            <ul className="space-y-1.5">
              {[...blocks, ...warns].map((c, i) => (
                <li key={i} className={`flex gap-2 rounded-xl px-3 py-2 text-[13.5px] ${c.level === "block" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
                  <CircleAlert size={15} className="mt-0.5 flex-none" aria-hidden="true" />
                  <span>
                    <span className="font-semibold">{c.level === "block" ? "Blocked:" : "Check:"}</span> {c.why}
                    {c.match ? ` (“${c.match}”)` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Caption">
          <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label="Caption per platform">
            {post.platforms.map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={tab === p}
                onClick={() => setTab(p)}
                className={`rounded-lg px-2.5 py-1 text-[12.5px] font-semibold ${tab === p ? "bg-wf-primary text-white" : "bg-wf-surface text-wf-body hover:text-wf-ink"}`}
              >
                {PLATFORM_LABELS[p] ?? p}
                {(drafts[p] ?? "") !== (post.captions[p] ?? "") ? " •" : ""}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="caption">
            {PLATFORM_LABELS[tab]} caption
          </label>
          <textarea
            id="caption"
            value={text}
            readOnly={!editable}
            onChange={(e) => setDrafts((d) => ({ ...d, [tab]: e.target.value }))}
            rows={8}
            className="w-full rounded-xl border border-wf-border bg-wf-surface-2 px-3 py-2.5 text-[14px] leading-relaxed text-wf-ink outline-none focus:border-wf-primary"
          />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            <span className={text.length > limit ? "font-semibold text-red-700" : "text-wf-faint"}>
              {fmtNumber(text.length)} / {fmtNumber(limit)} characters
            </span>
            {editable && dirty && (
              <span className="flex gap-2">
                <Button size="sm" tone="ghost" onClick={() => setDrafts(post.captions)}>
                  Undo changes
                </Button>
                <Button size="sm" tone="primary" busy={busy === "captions"} onClick={() => change("captions", { captions: drafts }, "Captions saved and checked")}>
                  <Save size={13} aria-hidden="true" /> Save captions
                </Button>
              </span>
            )}
          </div>
          <a href={post.links[tab]} target="_blank" rel="noreferrer" className="mt-2 flex min-w-0 items-center gap-1 text-[12.5px] text-wf-primary hover:underline">
            <ExternalLink size={12} className="flex-none" aria-hidden="true" />
            <span className="truncate">{post.links[tab]}</span>
          </a>
          {post.copyNote && <p className="mt-2 text-[12px] text-wf-faint">{post.copyNote}</p>}
        </Section>

        <Section title="Publishing" aside={visits.length ? <span className="text-[12.5px] text-wf-muted">{fmtNumber(visits.reduce((n, v) => n + v.visits, 0))} visits</span> : undefined}>
          <ul className="divide-y divide-wf-border-faint rounded-xl border border-wf-border">
            {post.platforms.map((p) => {
              const r = post.publishResults[p]
              const v = visits.find((x) => x.source === p)?.visits ?? 0
              return (
                <li key={p} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-[13.5px]">
                  <span className="w-24 font-semibold text-wf-ink">{PLATFORM_LABELS[p] ?? p}</span>
                  <span className="min-w-0 flex-1">
                    {r?.ok ? (
                      <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-wf-green-text">
                        <CircleCheck size={14} aria-hidden="true" /> {r.draft ? "Draft sent" : "Posted"} {fmtAgo(r.at)}
                        {r.url && (
                          <a href={r.url} target="_blank" rel="noreferrer" className="font-semibold text-wf-primary hover:underline">
                            View
                          </a>
                        )}
                        {canEdit && connected.has(p) && (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => (confirmAgain === p ? postNow(p) : setConfirmAgain(p))}
                            className="font-semibold text-wf-primary hover:underline disabled:opacity-50"
                          >
                            {busy === `again:${p}` ? "Posting…" : confirmAgain === p ? "Sure? It posts again on the account connected now" : "Post again"}
                          </button>
                        )}
                        {r.note && <span className="block basis-full text-[12.5px] text-amber-800">{r.note}</span>}
                      </span>
                    ) : r ? (
                      <span className="inline-flex items-start gap-1.5 text-red-700">
                        <CircleAlert size={14} className="mt-0.5 flex-none" aria-hidden="true" /> {r.error}
                      </span>
                    ) : post.status === "published" ? (
                      <span className="text-wf-muted">Marked published</span>
                    ) : !connected.has(p) ? (
                      <span className="text-wf-faint">Not connected: post it yourself, then Mark published</span>
                    ) : post.status === "approved" && mode !== "manual" ? (
                      <span className="inline-flex items-center gap-1.5 text-wf-muted">
                        <Clock size={14} aria-hidden="true" /> Goes out {fmtWhen(post.scheduledAt)}
                      </span>
                    ) : (
                      <span className="text-wf-faint">Not posted</span>
                    )}
                  </span>
                  <span className="text-[12.5px] text-wf-muted">{v ? `${fmtNumber(v)} visits` : ""}</span>
                </li>
              )
            })}
          </ul>
          {post.missed && (
            <p className="mt-2 text-[12.5px] text-amber-800">
              Missed: more than a day past its time, so automatic posting leaves it. Post now still sends it; or leave it, if the moment has passed.
            </p>
          )}
          {post.publishAttempts >= 3 && failed.length > 0 && <p className="mt-2 text-[12.5px] text-red-700">Automatic posting stopped after three tries. Fix the cause, then Retry.</p>}
        </Section>

        <Section title="Facts and sources">
          <ul className="space-y-1.5">
            {post.facts.map((f, i) => (
              <li key={i} className="text-[13.5px] text-wf-body">
                {f.text}
                <span className="block text-[11.5px] text-wf-faint">
                  {f.source?.waypoint
                    ? `From the map: ${f.source.venue} / ${f.source.waypoint}`
                    : f.source?.field
                      ? `From the map: ${f.source.venue}, ${f.source.field}`
                      : f.source?.page
                        ? `From the page ${f.source.page}`
                        : f.source?.feature
                          ? `An app feature: ${f.source.feature}`
                          : f.source?.computed
                            ? `Counted from the maps`
                            : f.source?.scripture
                              ? "The King James Bible"
                              : ""}
                  {f.source?.news && /^https:\/\//.test(f.source.news) && (
                    <a href={f.source.news} target="_blank" rel="noreferrer" className="font-semibold text-wf-primary hover:underline">
                      Read the story
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {post.script && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[13px] font-semibold text-wf-body">Video script</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-wf-body">
                {post.script.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ol>
            </details>
          )}
        </Section>

        <Section title="Notes">
          <label className="sr-only" htmlFor="notes">
            Notes
          </label>
          <textarea
            id="notes"
            value={notes}
            readOnly={!canEdit}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== (post.notes ?? "") && change("notes", { notes }, "Notes saved")}
            rows={2}
            placeholder={canEdit ? "For the team: what to change, when it went out…" : ""}
            className="w-full rounded-xl border border-wf-border bg-wf-surface-2 px-3 py-2 text-[13.5px] text-wf-ink outline-none focus:border-wf-primary"
          />
        </Section>
      </div>

      {canEdit && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-wf-border bg-white px-5 py-3">
          <p className="text-[12.5px] text-wf-muted">
            {post.status === "blocked"
              ? "Change the words that break a rule, then approve."
              : dirty
                ? "Save the captions before deciding."
                : post.status === "approved"
                  ? mode === "manual"
                    ? "Post it with your scheduler, then mark it published."
                    : "It goes out by itself at its time."
                  : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            {deletable && (
              <Button tone={confirmDelete ? "danger" : "ghost"} busy={busy === "delete"} onClick={remove} onBlur={() => setConfirmDelete(false)}>
                <Trash2 size={14} aria-hidden="true" /> {confirmDelete ? "Delete for good?" : "Delete"}
              </Button>
            )}
            {(post.status === "needs-review" || post.status === "blocked" || post.status === "approved") && (
              <Button busy={busy === "reject"} onClick={() => change("reject", { action: "reject" }, "Post rejected")}>
                <X size={14} aria-hidden="true" /> Reject
              </Button>
            )}
            {(post.status === "approved" || post.status === "rejected") && (
              <Button tone="ghost" busy={busy === "reopen"} onClick={() => change("reopen", { action: "reopen" }, "Back to review")}>
                <Undo2 size={14} aria-hidden="true" /> Reopen
              </Button>
            )}
            {post.status === "needs-review" && (
              <Button tone="primary" busy={busy === "approve"} disabled={dirty} onClick={() => change("approve", { action: "approve" }, "Approved")}>
                <Check size={14} aria-hidden="true" /> Approve
              </Button>
            )}
            {post.status === "approved" && (
              <Button busy={busy === "published"} onClick={() => change("published", { action: "published" }, "Marked published")}>
                <Send size={14} aria-hidden="true" /> Mark published
              </Button>
            )}
            {post.status === "approved" && sendable.length > 0 && (
              <Button tone="primary" busy={busy === "post"} onClick={() => postNow()}>
                {failed.length ? <RotateCw size={14} aria-hidden="true" /> : <Rocket size={14} aria-hidden="true" />} {failed.length ? "Retry" : "Post now"}
              </Button>
            )}
          </div>
        </footer>
      )}
    </>
  )
}
