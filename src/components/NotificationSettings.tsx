"use client"

import { useEffect, useState } from "react"
import { PUSH_IN_APP, pushPrefs, setPushPrefs, type PushPrefs } from "@/lib/push-client"

// The switches for notifications, in the apps' Help page. Both start off.
const KINDS: { key: keyof PushPrefs; label: string; detail: string }[] = [
  { key: "updates", label: "Findway updates", detail: "New hospitals, better maps and new features" },
  { key: "news", label: "News and greetings", detail: "A few times a year, such as a Christmas message" },
]

export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<PushPrefs>({ news: false, updates: false })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    // Storage only exists in the browser (see DataControls).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(pushPrefs())
  }, [])

  if (!PUSH_IN_APP) return null
  const flip = async (key: keyof PushPrefs) => {
    const next = { ...prefs, [key]: !prefs[key] }
    setBusy(true)
    setProblem(null)
    const outcome = await setPushPrefs(next)
    if (outcome === "ok") setPrefs(next)
    else
      setProblem(
        outcome === "denied"
          ? "Notifications for Findway are off in your phone’s settings. Turn them on there first, then try again."
          : "That didn’t work. Check your connection and try again.",
      )
    setBusy(false)
  }
  return (
    <section id="notifications" aria-labelledby="notifications-title">
      <h2 id="notifications-title">Notifications</h2>
      <p>Off unless you turn them on. You never need them to find your way.</p>
      <div className="mt-4 divide-y divide-wf-border rounded-[14px] border border-wf-border bg-wf-surface-2">
        {KINDS.map(({ key, label, detail }) => (
          <button key={key} type="button" role="switch" aria-checked={prefs[key]} disabled={busy} onClick={() => flip(key)} className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left disabled:opacity-60">
            <span>
              <span className="block text-[15px] font-semibold text-wf-ink">{label}</span>
              <span className="block text-[13.5px] text-wf-muted">{detail}</span>
            </span>
            <span aria-hidden="true" className={`flex h-7 w-12 flex-shrink-0 items-center rounded-full p-0.5 transition-colors ${prefs[key] ? "justify-end bg-wf-primary" : "justify-start bg-wf-border"}`}>
              <span className="h-6 w-6 rounded-full bg-white shadow" />
            </span>
          </button>
        ))}
      </div>
      {problem && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {problem}
        </p>
      )}
    </section>
  )
}
