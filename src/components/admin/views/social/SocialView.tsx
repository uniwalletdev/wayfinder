"use client"
import { useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Sparkles, Zap, Hand, Bot } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Button, Loading, ErrorState, ConfirmDialog, type ConfirmRequest } from "../../ui"
import { useStaff } from "../../AdminShell"
import { toast } from "@/components/Toast"
import PostsTab from "./PostsTab"
import ResultsTab from "./ResultsTab"
import SettingsTab from "./SettingsTab"
import { MODE_LABELS, connectedPlatforms, nextMonday, type SocialData, type SettingsData, type SocialPost } from "./shared"

// Social, in the back office: the week's posts to review and publish, how
// they did, and how they go out. Three tabs, one job each.

type Tab = "posts" | "results" | "settings"

export default function SocialView() {
  const staff = useStaff()
  // ?tab=settings: where a platform's sign-in comes back to.
  const search = useSearchParams()
  const asked = search.get("tab")
  const [tab, setTab] = useState<Tab>(asked === "settings" || asked === "results" ? asked : "posts")
  const [week, setWeek] = useState<string | null>(null)
  const posts = useAdmin<SocialData>(`/api/admin/social${week ? `?week=${week}` : ""}`)
  const settings = useAdmin<SettingsData>("/api/admin/social/settings")
  const [changed, setChanged] = useState<Record<string, SocialPost>>({})
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)

  const data = posts.data
  const list = useMemo(() => (data?.posts ?? []).map((p) => changed[p.id] ?? p), [data, changed])
  const toReview = list.filter((p) => p.status === "needs-review").length
  const mode = settings.data?.settings.mode ?? "manual"
  const running = data?.workflow.runs.find((r) => r.status !== "completed")

  const update = (p: SocialPost) => setChanged((c) => ({ ...c, [p.id]: p }))
  const pickWeek = (w: string) => {
    setChanged({})
    setWeek(w)
  }

  const draftWeek = () => {
    let chosen = nextMonday()
    let ai = false
    setConfirm({
      title: "Draft a week of posts",
      body: (
        <div className="space-y-3">
          <p>Makes the week&apos;s posts from the hospital maps: the demo videos, the images and the captions. They appear under Posts in about ten minutes. Posts already decided for that week are kept.</p>
          <label className="block text-[13px] font-medium text-wf-muted">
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
        toast.success("Drafting started", "The posts appear here when it finishes.")
        setTimeout(posts.reload, 4000)
      },
    })
  }

  const ModeIcon = mode === "manual" ? Hand : mode === "auto" ? Zap : Bot
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "posts", label: "Posts", count: toReview || undefined },
    { id: "results", label: "Results" },
    { id: "settings", label: "Settings" },
  ]

  return (
    <>
      <PageHeader
        title="Social"
        description="Plan, check and publish Findway's posts for Instagram, TikTok, YouTube, Facebook and LinkedIn. Nothing goes out until it is approved, or until automatic posting is turned on in Settings."
        actions={
          <>
            <button
              onClick={() => setTab("settings")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${mode === "manual" ? "bg-wf-surface text-wf-body" : "bg-wf-green-tint text-wf-green-text"}`}
              title="How posts go out"
            >
              <ModeIcon size={13} aria-hidden="true" /> {MODE_LABELS[mode].short}
            </button>
            {staff.can("social.generate") &&
              (data?.workflow.canDispatch ? (
                <Button tone="primary" onClick={draftWeek} disabled={!!running} title={running ? "A week is being drafted" : undefined}>
                  <Sparkles size={14} aria-hidden="true" /> Draft a week
                </Button>
              ) : data ? (
                <a href={data.workflow.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-wf-primary px-3.5 py-2 text-[13.5px] font-semibold text-white hover:bg-wf-primary-deep">
                  <Sparkles size={14} aria-hidden="true" /> Draft a week on GitHub
                </a>
              ) : null)}
          </>
        }
      />

      <div className="mb-5 flex gap-1 border-b border-wf-border" role="tablist" aria-label="Social">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[14px] font-semibold ${
              tab === t.id ? "border-wf-primary text-wf-primary" : "border-transparent text-wf-muted hover:text-wf-ink"
            }`}
          >
            {t.label}
            {t.count ? <span className="rounded-full bg-amber-100 px-1.5 text-[11.5px] font-bold text-amber-800">{t.count}</span> : null}
          </button>
        ))}
      </div>

      {tab === "settings" ? (
        settings.error ? (
          <ErrorState error={settings.error} onRetry={settings.reload} />
        ) : !settings.data ? (
          <Loading />
        ) : (
          <SettingsTab data={settings.data} workflow={data?.workflow ?? null} onSaved={settings.reload} />
        )
      ) : posts.error ? (
        <ErrorState error={posts.error} onRetry={posts.reload} />
      ) : !data ? (
        <Loading />
      ) : tab === "posts" ? (
        <PostsTab
          data={data}
          posts={list}
          loading={posts.loading}
          running={running ?? null}
          mode={mode}
          connected={connectedPlatforms(settings.data)}
          onWeek={pickWeek}
          onChange={update}
          onDraft={staff.can("social.generate") && data.workflow.canDispatch ? draftWeek : null}
          onRemoved={() => {
            setChanged({})
            posts.reload()
          }}
        />
      ) : (
        <ResultsTab data={data} posts={list} onWeek={pickWeek} />
      )}
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}
