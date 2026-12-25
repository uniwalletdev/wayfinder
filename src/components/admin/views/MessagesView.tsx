"use client"
import { useState } from "react"
import { Ban, Bell, Mail, Pencil, PanelTop, Plus, RotateCw, Send, Trash2, X } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Badge, Button, Select, Loading, ErrorState, Empty, Notice, ConfirmDialog, type ConfirmRequest, fmtDate, fmtNumber, errorText } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"
import { AUDIENCES, CHANNELS, CHANNEL_LABELS, LIMITS, TEMPLATES, audienceLabel, renderEmail, type Channel } from "@/lib/messages/rules"

interface Message {
  id: string
  channel: Channel
  audience: string
  title: string
  body: string
  linkLabel: string | null
  linkUrl: string | null
  status: "draft" | "scheduled" | "sending" | "sent" | "cancelled"
  sendAt: string | null
  endsAt: string | null
  createdBy: string
  approvedBy: string | null
  lastError: string | null
  createdAt: string
  counts: Partial<Record<"pending" | "sending" | "sent" | "delivered" | "bounced" | "complained" | "failed" | "skipped", number>>
}

interface Data {
  messages: Message[]
  reach: { email: Record<string, { send: number; personal: number; optedOut: number }>; push: Record<string, number> }
  optouts: number
  setup: { email: boolean; push: { ios: boolean; android: boolean }; scheduling: boolean }
  testTo: string | null
}

interface Draft {
  id: string | null
  channel: Channel
  audience: string
  title: string
  body: string
  linkLabel: string
  linkUrl: string
}

const ICON = { email: Mail, banner: PanelTop, push: Bell }
const blank = (channel: Channel): Draft => ({ id: null, channel, audience: AUDIENCES[channel][0].value, title: "", body: "", linkLabel: "", linkUrl: "" })
const field = "w-full rounded-xl font-normal border border-wf-border bg-white px-3.5 py-2.5 text-[14px] text-wf-ink outline-none placeholder:text-wf-faint focus:border-wf-primary"

// A Date as the value of a datetime-local input, in this browser's time.
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

function stateOf(m: Message, now: number): { label: string; tone: "neutral" | "primary" | "green" | "amber" | "red" } {
  if (m.status === "draft") return { label: "Draft", tone: "neutral" }
  if (m.status === "cancelled") return { label: "Stopped", tone: "neutral" }
  if (m.status === "sent") return { label: "Sent", tone: "green" }
  if (m.channel === "banner") {
    if (m.endsAt && new Date(m.endsAt).getTime() <= now) return { label: "Finished", tone: "neutral" }
    if (m.sendAt && new Date(m.sendAt).getTime() <= now) return { label: "Showing now", tone: "green" }
    return { label: "Scheduled", tone: "primary" }
  }
  if (m.lastError) return { label: "Held up", tone: "red" }
  return m.status === "sending" ? { label: "Sending", tone: "amber" } : { label: "Scheduled", tone: "primary" }
}

function reachText(data: Data, channel: Channel, audience: string): string {
  if (channel === "banner") return "Shown to everyone who opens it while it is up"
  if (channel === "push") {
    const n = data.reach.push[audience] ?? 0
    return `${fmtNumber(n)} phone${n === 1 ? "" : "s"}`
  }
  const r = data.reach.email[audience]
  if (!r) return ""
  const left = [r.optedOut ? `${r.optedOut} unsubscribed` : "", r.personal ? `${r.personal} personal address${r.personal === 1 ? "" : "es"}` : ""].filter(Boolean)
  return `${fmtNumber(r.send)} ${r.send === 1 ? "person" : "people"}${left.length ? ` (left out: ${left.join(", ")})` : ""}`
}

function Preview({ d }: { d: Draft }) {
  if (d.channel === "email") {
    let html = ""
    try {
      html = renderEmail({ title: d.title || "Subject", body: d.body || "Your message", linkLabel: d.linkLabel || "Open", linkUrl: d.linkUrl || null }, "Example Hospital", window.location.origin, `${window.location.origin}/unsubscribe`).html
    } catch {
      return <Notice tone="warning">The link is not a web address.</Notice>
    }
    return <iframe title="Email preview" sandbox="" srcDoc={html} className="h-[440px] w-full rounded-2xl border border-wf-border bg-white" />
  }
  return (
    <div className="flex items-start gap-3 rounded-[20px] border border-wf-border bg-white p-3 shadow-[0_10px_30px_rgba(11,27,46,0.12)]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" className="h-10 w-10 rounded-[10px]" />
      <div className="min-w-0 flex-1 leading-snug">
        <b className="block text-[14.5px] text-wf-ink">{d.title || "Title"}</b>
        <span className="block break-words text-[13px] text-wf-muted">{d.body || "Your message"}</span>
        {d.channel === "banner" && d.linkUrl && <span className="mt-1.5 block text-[13.5px] font-bold text-wf-primary">{d.linkLabel || "Button"}</span>}
      </div>
      {d.channel === "banner" && <X size={18} className="text-wf-faint" aria-hidden="true" />}
    </div>
  )
}

function Editor({ data, start, onClose, onSaved }: { data: Data; start: Draft; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(start)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }))
  const max = LIMITS[d.channel]
  const save = async () => {
    setBusy(true)
    try {
      const { id, ...message } = d
      if (id) await adminSend("PATCH", `/api/admin/messages/${id}`, { action: "edit", ...message })
      else await adminSend("POST", "/api/admin/messages", message)
      toast.success("Draft saved", "Nothing has been sent.")
      onSaved()
    } catch (err) {
      toast.error("Could not save", errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card title={d.id ? "Edit draft" : "New message"} action={<Button size="sm" tone="ghost" onClick={onClose}><X size={14} aria-hidden="true" /> Close</Button>} className="mb-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex w-fit rounded-xl border border-wf-border bg-white p-0.5" role="radiogroup" aria-label="How it is sent">
            {CHANNELS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={d.channel === c}
                onClick={() => set({ channel: c, audience: AUDIENCES[c][0].value })}
                className={`rounded-[10px] px-3.5 py-1.5 text-[13px] font-semibold ${d.channel === c ? "bg-wf-primary text-white" : "text-wf-body"}`}
              >
                {CHANNEL_LABELS[c]}
              </button>
            ))}
          </div>
          <Select label="To" value={d.audience} onChange={(audience) => set({ audience })} options={AUDIENCES[d.channel]} />
          <p className="-mt-2 text-[12.5px] text-wf-muted">{reachText(data, d.channel, d.audience)}</p>
          <Select
            label="Start from"
            value=""
            onChange={(id) => {
              const t = TEMPLATES.find((x) => x.id === id)
              if (t) set({ title: t.title, body: d.channel === "email" ? t.email : t.short })
            }}
            options={[{ value: "", label: "A template…" }, ...TEMPLATES.map((t) => ({ value: t.id, label: t.name }))]}
          />
          <label className="block text-[13px] font-semibold text-wf-body">
            <span className="mb-1 flex justify-between">
              {d.channel === "email" ? "Subject" : "Title"}
              <span className={d.title.length > max.title ? "text-red-700" : "font-normal text-wf-faint"}>{d.title.length}/{max.title}</span>
            </span>
            <input className={field} value={d.title} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className="block text-[13px] font-semibold text-wf-body">
            <span className="mb-1 flex justify-between">
              Message
              <span className={d.body.length > max.body ? "text-red-700" : "font-normal text-wf-faint"}>{d.body.length}/{max.body}</span>
            </span>
            <textarea className={field} rows={d.channel === "email" ? 11 : 3} value={d.body} onChange={(e) => set({ body: e.target.value })} />
          </label>
          {d.channel === "email" && <p className="-mt-2 text-[12.5px] text-wf-muted">{"{hospital}"} becomes the customer’s name. The unsubscribe link and company details are added for you.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[13px] font-semibold text-wf-body">
              <span className="mb-1 block">Link (optional)</span>
              <input className={field} value={d.linkUrl} placeholder="https://…" onChange={(e) => set({ linkUrl: e.target.value })} />
            </label>
            {d.channel !== "push" && (
              <label className="block text-[13px] font-semibold text-wf-body">
                <span className="mb-1 block">Button text</span>
                <input className={field} value={d.linkLabel} maxLength={40} onChange={(e) => set({ linkLabel: e.target.value })} />
              </label>
            )}
          </div>
          <div>
            <Button tone="primary" busy={busy} onClick={save}>Save draft</Button>
          </div>
        </div>
        <div className="min-w-0">
          <p className="mb-2 text-[12.5px] font-semibold text-wf-muted">Preview</p>
          <Preview d={d} />
        </div>
      </div>
    </Card>
  )
}

// When a draft goes out, asked before the confirmation.
function Schedule({ m, data, onConfirm, onClose }: { m: Message; data: Data; onConfirm: (sendAt: string | null, endsAt: string | null) => void; onClose: () => void }) {
  const [later, setLater] = useState(false)
  const [at, setAt] = useState(() => localInput(new Date(Date.now() + 86_400_000)))
  const [until, setUntil] = useState(() => localInput(new Date(Date.now() + 3 * 86_400_000)))
  const toIso = (v: string) => (v ? new Date(v).toISOString() : null)
  return (
    <div className="mt-3 flex flex-col gap-3 rounded-xl bg-wf-surface-2 p-3.5 text-[13.5px] text-wf-body">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <label className="flex items-center gap-2"><input type="radio" checked={!later} onChange={() => setLater(false)} /> Now</label>
        <label className="flex items-center gap-2"><input type="radio" checked={later} onChange={() => setLater(true)} /> Later</label>
        {later && <input type="datetime-local" aria-label="Goes out" className={`${field} w-auto py-1.5`} value={at} onChange={(e) => setAt(e.target.value)} />}
        {m.channel === "banner" && (
          <label className="flex items-center gap-2">Comes down <input type="datetime-local" className={`${field} w-auto py-1.5`} value={until} onChange={(e) => setUntil(e.target.value)} /></label>
        )}
      </div>
      {later && m.channel !== "banner" && !data.setup.scheduling && (
        <Notice tone="warning">Scheduled sending is not set up, so this would wait until someone presses Continue. See docs/messages.md.</Notice>
      )}
      <div className="flex gap-2">
        <Button size="sm" tone="primary" disabled={(later && !at) || (m.channel === "banner" && !until)} onClick={() => onConfirm(later ? toIso(at) : null, m.channel === "banner" ? toIso(until) : null)}>Review and approve</Button>
        <Button size="sm" tone="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

export default function MessagesView() {
  const canSend = useStaff().can("messages.send")
  const { data, error, reload } = useAdmin<Data>("/api/admin/messages")
  const [draft, setDraft] = useState<Draft | null>(null)
  const [scheduling, setScheduling] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const [now] = useState(() => Date.now())

  const act = async (m: Message, bodyOf: Record<string, unknown>, done: (r: { to?: string }) => string) => {
    setBusy(m.id)
    try {
      toast.success(done(await adminSend<{ to?: string }>("PATCH", `/api/admin/messages/${m.id}`, bodyOf)))
      reload()
    } catch (err) {
      toast.error("That did not work", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const approve = (m: Message, sendAt: string | null, endsAt: string | null) => {
    if (!data) return
    const when = sendAt ? `on ${fmtDate(sendAt)}` : "now"
    setConfirm({
      title: m.channel === "banner" ? `Put up “${m.title}” ${when}?` : `Send “${m.title}” ${when}?`,
      body: (
        <>
          {audienceLabel(m.channel, m.audience)}: {reachText(data, m.channel, m.audience)}.{" "}
          {m.channel === "banner" ? `It comes down ${fmtDate(endsAt)}. You can stop it sooner.` : `${m.channel === "email" ? "Emails" : "Notifications"} already sent cannot be taken back.`}
        </>
      ),
      confirmLabel: sendAt ? "Approve and schedule" : m.channel === "banner" ? "Put it up" : "Send it",
      run: async () => {
        await adminSend("PATCH", `/api/admin/messages/${m.id}`, { action: "approve", sendAt, endsAt })
        toast.success(sendAt ? "Scheduled" : m.channel === "banner" ? "The banner is up" : "Sending", m.channel === "banner" ? "It can take five minutes to appear everywhere." : undefined)
        setScheduling(null)
        reload()
      },
    })
  }

  const missing = data && [!data.setup.email && "email", !data.setup.push.ios && "iPhone notifications", !data.setup.push.android && "Android notifications"].filter(Boolean)
  return (
    <>
      <PageHeader
        title="Messages"
        description="Greetings, thank-yous and news. Email goes to the people who manage each hospital’s account; a banner shows to everyone in the app or on the website; a notification goes only to phones that asked for it. Nothing goes out until someone approves it here."
        actions={
          <>
            <Button onClick={reload}><RotateCw size={14} aria-hidden="true" /> Refresh</Button>
            {canSend && data && <Button tone="primary" onClick={() => setDraft(blank("email"))}><Plus size={15} aria-hidden="true" /> New message</Button>}
          </>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {!!missing?.length && (
            <div className="mb-4">
              <Notice title={`Not set up yet: ${missing.join(", ")}`}>You can write and save drafts. The keys each one needs are listed in docs/messages.md. The banner works without any.</Notice>
            </div>
          )}
          {draft && <Editor key={draft.id ?? "new"} data={data} start={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); reload() }} />}
          {data.messages.length === 0 ? (
            <div className="rounded-2xl border border-wf-border bg-white"><Empty title="No messages yet">Start with a template: Christmas, New Year, a thank you or product news.</Empty></div>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.messages.map((m) => {
                const Icon = ICON[m.channel]
                const st = stateOf(m, now)
                const c = m.counts
                const live = m.status === "sending" || (m.status === "scheduled" && st.label !== "Finished")
                const out = (c.sent ?? 0) + (c.delivered ?? 0) + (c.bounced ?? 0) + (c.complained ?? 0)
                const numbers = [
                  out && `${fmtNumber(out)} sent`, c.delivered && `${fmtNumber(c.delivered)} delivered`, c.bounced && `${fmtNumber(c.bounced)} bounced`, c.complained && `${fmtNumber(c.complained)} marked as spam`,
                  c.failed && `${fmtNumber(c.failed)} failed`, c.skipped && `${fmtNumber(c.skipped)} skipped`, (c.pending || c.sending) && `${fmtNumber((c.pending ?? 0) + (c.sending ?? 0))} waiting`,
                ].filter(Boolean)
                return (
                  <li key={m.id} className={`rounded-2xl border border-wf-border bg-white p-4 ${busy === m.id ? "opacity-60" : ""}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="primary"><Icon size={11} aria-hidden="true" /> {CHANNEL_LABELS[m.channel]}</Badge>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      <span className="text-[12.5px] text-wf-muted">
                        {audienceLabel(m.channel, m.audience)}
                        {m.sendAt && ` · ${fmtDate(m.sendAt)}`}
                        {m.endsAt && ` to ${fmtDate(m.endsAt)}`}
                      </span>
                    </div>
                    <p className="mt-2 text-[15px] font-semibold text-wf-ink">{m.title}</p>
                    <p className="mt-0.5 line-clamp-2 whitespace-pre-line break-words text-[13.5px] text-wf-muted">{m.body}</p>
                    {numbers.length > 0 && <p className="mt-2 text-[13px] font-medium text-wf-body">{numbers.join(" · ")}</p>}
                    {m.lastError && <p className="mt-2 text-[13px] text-red-700">{m.lastError}</p>}
                    {canSend && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {m.status === "draft" && (
                          <>
                            <Button size="sm" tone="primary" disabled={busy === m.id} onClick={() => setScheduling(scheduling === m.id ? null : m.id)}><Send size={14} aria-hidden="true" /> {m.channel === "banner" ? "Put up…" : "Send…"}</Button>
                            {m.channel === "email" && (
                              <Button size="sm" disabled={busy === m.id || !data.setup.email || !data.testTo} onClick={() => act(m, { action: "test" }, (r) => `Test sent to ${r.to}`)}><Mail size={14} aria-hidden="true" /> Send me a test</Button>
                            )}
                            <Button size="sm" onClick={() => setDraft({ id: m.id, channel: m.channel, audience: m.audience, title: m.title, body: m.body, linkLabel: m.linkLabel ?? "", linkUrl: m.linkUrl ?? "" })}><Pencil size={14} aria-hidden="true" /> Edit</Button>
                            <Button
                              size="sm"
                              tone="ghost"
                              onClick={() =>
                                setConfirm({
                                  title: `Delete the draft “${m.title}”?`,
                                  body: "It has not been sent to anyone.",
                                  confirmLabel: "Delete draft",
                                  danger: true,
                                  run: async () => {
                                    await adminSend("DELETE", `/api/admin/messages/${m.id}`)
                                    if (draft?.id === m.id) setDraft(null)
                                    reload()
                                  },
                                })
                              }
                            >
                              <Trash2 size={14} aria-hidden="true" /> Delete
                            </Button>
                          </>
                        )}
                        {live && m.channel !== "banner" && (m.status === "sending" || m.lastError || (m.sendAt && new Date(m.sendAt).getTime() <= now)) && (
                          <Button size="sm" disabled={busy === m.id} onClick={() => act(m, { action: "continue" }, () => "Carrying on")}><RotateCw size={14} aria-hidden="true" /> Continue</Button>
                        )}
                        {live && (
                          <Button size="sm" tone="danger" disabled={busy === m.id} onClick={() => act(m, { action: "cancel" }, () => (m.channel === "banner" ? "Taken down" : "Stopped"))}><Ban size={14} aria-hidden="true" /> {m.channel === "banner" ? "Take down" : "Stop"}</Button>
                        )}
                        {!live && m.status !== "draft" && (
                          <Button size="sm" onClick={() => setDraft({ id: null, channel: m.channel, audience: m.audience, title: m.title, body: m.body, linkLabel: m.linkLabel ?? "", linkUrl: m.linkUrl ?? "" })}><Plus size={14} aria-hidden="true" /> Use again</Button>
                        )}
                      </div>
                    )}
                    {scheduling === m.id && m.status === "draft" && <Schedule m={m} data={data} onClose={() => setScheduling(null)} onConfirm={(a, b) => approve(m, a, b)} />}
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-4 text-[12.5px] text-wf-muted">{fmtNumber(data.optouts)} address{data.optouts === 1 ? " has" : "es have"} unsubscribed, bounced or complained. They are never emailed from here again.</p>
        </>
      )}
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}
