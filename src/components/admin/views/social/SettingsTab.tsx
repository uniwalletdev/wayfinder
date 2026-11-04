"use client"
import { useState } from "react"
import { Hand, Zap, Bot, Copy, CircleCheck, CircleDashed, ExternalLink, Save } from "lucide-react"
import { adminSend, Button, Card, Notice, errorText, fmtAgo } from "../../ui"
import { useStaff } from "../../AdminShell"
import { toast } from "@/components/Toast"
import { SOCIAL_PLATFORMS, bioLink } from "@/lib/social/campaign"
import { MODE_LABELS, PLATFORM_LABELS, type Run, type Settings, type SettingsData } from "./shared"

// How posts go out (the mode and the platforms), what is connected, and the
// links for each profile's bio.

const MODES: { id: Settings["mode"]; icon: typeof Hand; text: string }[] = [
  { id: "manual", icon: Hand, text: "Nothing is posted for you. Approve posts here, export the schedule, and post them with your scheduler or by hand." },
  { id: "auto", icon: Zap, text: "Every post you approve goes out by itself at its time, to the platforms ticked below. Unapprove one before then and it stays put." },
  {
    id: "autopilot",
    icon: Bot,
    text: "As auto, and a post whose checks found nothing at all is approved by itself when its time comes. Anything with a warning still waits for you; anything blocked never goes.",
  },
]

export default function SettingsTab({ data, workflow, onSaved }: { data: SettingsData; workflow: { canDispatch: boolean; url: string; runs: Run[] } | null; onSaved: () => void }) {
  const staff = useStaff()
  const canEdit = staff.can("social.settings")
  const [mode, setMode] = useState(data.settings.mode)
  const [platforms, setPlatforms] = useState<string[]>(data.settings.platforms)
  const [busy, setBusy] = useState(false)
  const dirty = mode !== data.settings.mode || platforms.join() !== data.settings.platforms.join()
  const { connection: conn, scheduler } = data
  const ready = conn.configured && scheduler && !conn.error
  const site = typeof window === "undefined" ? "" : window.location.origin

  const save = async () => {
    setBusy(true)
    try {
      await adminSend("PUT", "/api/admin/social/settings", { mode, platforms: SOCIAL_PLATFORMS.filter((p) => platforms.includes(p)) })
      toast.success("Publishing settings saved", MODE_LABELS[mode].label)
      onSaved()
    } catch (err) {
      toast.error("Could not save the settings", errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const connected = (p: string) => (conn.accounts ? conn.accounts.map((a) => a.toLowerCase()).includes(p) : null)

  return (
    <div className="space-y-5">
      {mode !== "manual" && !ready && (
        <Notice tone="warning" title="Automatic posting is chosen but cannot run yet">
          Finish the setup steps below. Until then nothing is posted.
        </Notice>
      )}

      <Card title="How posts go out">
        <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Publishing mode">
          {MODES.map((m) => {
            const on = mode === m.id
            const Icon = m.icon
            return (
              <button
                key={m.id}
                role="radio"
                aria-checked={on}
                disabled={!canEdit}
                onClick={() => setMode(m.id)}
                className={`flex flex-col gap-2 rounded-2xl border-2 p-4 text-left transition-colors disabled:cursor-default ${on ? "border-wf-primary bg-[#F2F8FF]" : "border-wf-border bg-white hover:border-[#BFD6F2]"}`}
              >
                <span className="flex items-center gap-2">
                  <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${on ? "bg-wf-primary text-white" : "bg-wf-surface text-wf-body"}`}>
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <span className="text-[15px] font-semibold text-wf-ink">{MODE_LABELS[m.id].label}</span>
                </span>
                <span className="text-[13px] leading-relaxed text-wf-muted">{m.text}</span>
              </button>
            )
          })}
        </div>

        <h3 className="mb-2 mt-5 text-[12px] font-semibold uppercase tracking-wide text-wf-muted">Post automatically to</h3>
        <div className="flex flex-wrap gap-2">
          {SOCIAL_PLATFORMS.map((p) => {
            const on = platforms.includes(p)
            const c = connected(p)
            return (
              <label
                key={p}
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-[13.5px] ${on ? "border-wf-primary bg-[#F2F8FF] text-wf-ink" : "border-wf-border text-wf-body"} ${!canEdit ? "cursor-default" : ""}`}
              >
                <input type="checkbox" checked={on} disabled={!canEdit} onChange={(e) => setPlatforms((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} />
                <span className="font-semibold">{PLATFORM_LABELS[p]}</span>
                {c === true && <span className="text-[11.5px] font-semibold text-wf-green-text">Connected</span>}
                {c === false && <span className="text-[11.5px] font-semibold text-amber-700">Not connected</span>}
              </label>
            )
          })}
        </div>
        <p className="mt-2 text-[12.5px] text-wf-muted">A platform left unticked is never posted to automatically; its posts wait for you to post them and mark them published.</p>

        {canEdit && (
          <div className="mt-5 flex items-center justify-end gap-2 border-t border-wf-border-faint pt-4">
            {dirty && (
              <Button
                tone="ghost"
                onClick={() => {
                  setMode(data.settings.mode)
                  setPlatforms(data.settings.platforms)
                }}
              >
                Undo
              </Button>
            )}
            <Button tone="primary" busy={busy} disabled={!dirty} onClick={save}>
              <Save size={14} aria-hidden="true" /> Save
            </Button>
          </div>
        )}
        {!canEdit && <p className="mt-4 text-[12.5px] text-wf-faint">Only an admin can change how posts go out.</p>}
      </Card>

      <Card title="Setup for automatic posting">
        <ol className="space-y-3">
          <Step done={conn.configured && !conn.error} title="Connect the accounts in Ayrshare">
            Ayrshare is one service approved to post to all five platforms. Create an account, connect Instagram, TikTok, YouTube, Facebook and LinkedIn there, and put its API key in{" "}
            <code>AYRSHARE_API_KEY</code> on the host.
            {conn.error && <span className="mt-1 block text-red-700">Ayrshare said: {conn.error}</span>}
            {conn.configured && conn.accounts && <span className="mt-1 block text-wf-green-text">Connected: {conn.accounts.map((a) => PLATFORM_LABELS[a] ?? a).join(", ") || "none yet"}</span>}
          </Step>
          <Step done={scheduler} title="Turn on the 15-minute check">
            Choose a long random secret and set it as <code>SOCIAL_CRON_SECRET</code> both on the host and as a GitHub repository secret. The <em>Social posting</em> workflow then sends what is due every quarter of an hour.
          </Step>
          <Step done={mode !== "manual"} title="Choose Auto or Autopilot above">
            Manual stays the default until you change it.
          </Step>
        </ol>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Profile links">
          <p className="mb-3 text-[13px] text-wf-muted">One for each platform&apos;s bio. It opens a page with this week&apos;s hospitals and the app, and its visits count under Results.</p>
          <ul className="divide-y divide-wf-border-faint">
            {SOCIAL_PLATFORMS.map((p) => {
              const link = bioLink(site, p)
              return (
                <li key={p} className="flex items-center gap-2 py-2">
                  <span className="w-20 flex-none text-[13.5px] font-semibold text-wf-ink">{PLATFORM_LABELS[p]}</span>
                  <code className="min-w-0 flex-1 truncate text-[12px] text-wf-muted">{link}</code>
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

        <Card title="Weekly drafting">
          <p className="text-[13px] leading-relaxed text-wf-muted">
            Every Wednesday the next week&apos;s posts are drafted from the hospital maps and appear under Posts.{" "}
            {workflow?.canDispatch ? "Admins can also draft any week with Draft a week." : "To draft a week from here, set GITHUB_DISPATCH_TOKEN on the host."}
          </p>
          {workflow && (
            <>
              <ul className="mt-3 space-y-1.5">
                {workflow.runs.map((r) => (
                  <li key={r.number} className="flex items-center justify-between text-[13px]">
                    <span className="text-wf-body">Run #{r.number}</span>
                    <span className={r.conclusion === "success" ? "text-wf-green-text" : r.conclusion ? "text-red-700" : "text-wf-muted"}>
                      {r.conclusion ?? r.status} · {fmtAgo(r.createdAt)}
                    </span>
                  </li>
                ))}
                {workflow.runs.length === 0 && <li className="text-[13px] text-wf-faint">No runs yet.</li>}
              </ul>
              <a href={workflow.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-wf-primary hover:underline">
                <ExternalLink size={13} aria-hidden="true" /> Open on GitHub
              </a>
            </>
          )}
        </Card>
      </div>
    </div>
  )
}

function Step({ done, title, children }: { done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      {done ? <CircleCheck size={20} className="mt-0.5 flex-none text-wf-green" aria-label="Done" /> : <CircleDashed size={20} className="mt-0.5 flex-none text-wf-faint" aria-label="To do" />}
      <div>
        <p className="text-[14px] font-semibold text-wf-ink">{title}</p>
        <p className="text-[13px] leading-relaxed text-wf-muted">{children}</p>
      </div>
    </li>
  )
}
