"use client"

import { useEffect, useRef, useState } from "react"
import { X, Loader2 } from "lucide-react"
import { sendFeedback, feedbackErrorText } from "@/lib/send-feedback"
import { FEEDBACK_MESSAGE_MAX, RATINGS, RATING_TOPIC, isEmail, type Rating } from "@/lib/feedback"
import { useT } from "@/lib/i18n/strings"

// "Feedback": a round button in Findway's blue and teal on the map's
// right-hand rail, with the logo's arrow in a speech bubble. Now and then
// (after arriving, at most every few days) it springs open into a pill with a
// note, then tucks back in. It opens a short form: a face says how the visit
// went (that alone is enough to send), and a topic, note and email are
// optional. A face is counted in the back office; a note lands in the Inbox,
// where the team can reply.

const ASKED_KEY = "wayfinder.feedbackAskedAt"
const ASK_EVERY_MS = 3 * 24 * 60 * 60 * 1000
const NUDGE_FOR_MS = 7000

export function helpNudgeDue(now = Date.now()): boolean {
  try {
    const last = Number(window.localStorage.getItem(ASKED_KEY) ?? 0)
    return !Number.isFinite(last) || now - last >= ASK_EVERY_MS
  } catch {
    return false
  }
}

export function markHelpNudged(now = Date.now()) {
  try {
    window.localStorage.setItem(ASKED_KEY, String(now))
  } catch {
    // Storage blocked: it may nudge again next time, which is harmless.
  }
}

export function HelpIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 3.5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7l-4.5 3.6c-.4.3-1 0-1-.5v-3.1H4a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M17.4 6.2 6.6 10.6l4.3 1.4 1.4 4.3z" fill="currentColor" />
    </svg>
  )
}

// The button. `nudge` springs it open with that note for a few seconds.
export function HelpButton({ nudge, onOpen, onNudgeEnd }: { nudge: string | null; onOpen: () => void; onNudgeEnd: () => void }) {
  const { tr, lang } = useT()
  const [paused, setPaused] = useState(false)
  const end = useRef(onNudgeEnd)
  useEffect(() => {
    end.current = onNudgeEnd
  }, [onNudgeEnd])
  useEffect(() => {
    if (!nudge || paused) return
    const t = setTimeout(() => end.current(), NUDGE_FOR_MS)
    return () => clearTimeout(t)
  }, [nudge, paused])

  const open = !!nudge
  return (
    <div className="pointer-events-auto relative mt-3 flex flex-col items-end lg:mt-2.5" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={tr("Feedback")}
        className={`wf-help-btn wf-brand-grad flex h-[46px] items-center overflow-hidden rounded-full text-white transition-[width,padding] duration-300 ease-out active:scale-95 ${
          open ? "w-[176px] gap-2.5 pl-1.5 pr-4" : "w-[46px] justify-center"
        }`}
      >
        <span className={`flex flex-shrink-0 items-center justify-center rounded-full ${open ? "h-[34px] w-[34px] bg-white/20" : ""}`}>
          <HelpIcon size={open ? 20 : 22} />
        </span>
        {open && (
          <span lang={lang} dir="auto" className="wf-rise whitespace-nowrap text-start leading-tight">
            <b className="block text-[14.5px]">{tr("Feedback")}</b>
            <span className="text-[11.5px] font-medium opacity-90">{tr("Takes 10 seconds")}</span>
          </span>
        )}
      </button>
      {open && (
        <p
          role="status"
          lang={lang}
          dir="auto"
          className="wf-rise wf-help-tip absolute right-0 top-[56px] w-[220px] rounded-2xl bg-white px-3.5 py-2.5 text-[13px] leading-snug text-wf-ink shadow-[0_8px_24px_rgba(11,27,46,0.18)]"
        >
          {nudge}
        </p>
      )}
    </div>
  )
}

const TOPICS = [
  { value: "map", icon: "📍" },
  { value: "route", icon: "🧭" },
  { value: "idea", icon: "💡" },
  { value: "other", icon: "💬" },
] as const

export function HelpSheet({
  venueId,
  venueName,
  context,
  onClose,
}: {
  venueId?: string
  venueName?: string
  // Where they are, shown and sent with a note: "Level 2", say.
  context?: string
  onClose: () => void
}) {
  const { tr, lang } = useT()
  const topicText: Record<(typeof TOPICS)[number]["value"], string> = {
    map: tr("A place is wrong"),
    route: tr("Route"),
    idea: tr("Idea"),
    other: tr("Other"),
  }
  // Only the shown words change; the stored values ("lost", "good") stay.
  const ratingText: Record<Rating, string> = {
    lost: tr("Lost"),
    tricky: tr("Tricky"),
    good: tr("Good"),
    loved: tr("Loved it"),
  }
  const [rating, setRating] = useState<Rating | null>(null)
  const [topic, setTopic] = useState<(typeof TOPICS)[number]["value"] | null>(null)
  const [message, setMessage] = useState("")
  const [email, setEmail] = useState("")
  const [website, setWebsite] = useState("")
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const note = message.trim()
  // A face alone is enough; a note alone needs a few words.
  const canSend = !!rating || note.length >= 5
  const touched = !!rating || !!topic || note.length > 0 || email.trim().length > 0

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSend) {
      setError(note ? tr("Please write a few more words, or tap a face.") : tr("Tap a face, or write a few words."))
      return
    }
    if (email.trim() && !isEmail(email.trim())) {
      setError(tr("That email address doesn’t look right."))
      return
    }
    setError(null)
    setState("sending")
    const where = [venueName, context].filter(Boolean).join(", ")
    // One message: the face alone, or the note with the face counted too.
    let result
    if (note) {
      const face = rating ? RATINGS.find((r) => r.value === rating) : null
      const body = [note, face ? `Rating: ${face.face} ${face.label}` : null, where ? `(Sent from ${where})` : null].filter(Boolean).join("\n\n")
      result = await sendFeedback({
        kind: "support",
        topic: topic ?? "other",
        message: body.slice(0, FEEDBACK_MESSAGE_MAX),
        email: email.trim() || undefined,
        rating: rating ?? undefined,
        venueId,
        venueName,
        website,
      })
    } else {
      result = await sendFeedback({ kind: "support", topic: RATING_TOPIC, message: rating!, venueId, venueName, website })
    }
    if (!result.ok) {
      setState("idle")
      setError(feedbackErrorText(result.error, lang))
      return
    }
    setState("sent")
    setTimeout(onClose, 2600)
  }

  return (
    // A tap outside closes it only while nothing has been entered: on a phone
    // that tap is often just to put the keyboard away.
    <div className="fixed inset-0 z-[220] flex items-end justify-center bg-wf-ink/35 lg:items-center" onClick={() => !touched && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        lang={lang}
        dir="auto"
        onClick={(e) => e.stopPropagation()}
        className="wf-rise relative m-2.5 max-h-[calc(100%-20px)] w-full max-w-[460px] overflow-y-auto overscroll-contain rounded-[30px] bg-white px-5 pb-6 pt-5 shadow-[0_-10px_40px_rgba(11,27,46,0.18)] pb-safe-snug"
      >
        {state === "sent" ? (
          <div className="relative flex flex-col items-center py-8 text-center" role="status">
            <span aria-hidden="true" className="wf-burst" />
            <span className="wf-brand-grad flex h-[84px] w-[84px] items-center justify-center rounded-[26px] text-white shadow-[0_12px_28px_rgba(10,93,194,0.4)]">
              <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m5 12.5 4.5 4.5L19 7.5" />
              </svg>
            </span>
            <p className="mt-4 font-display text-[24px] font-bold text-wf-ink">{tr("Thank you!")}</p>
            <p className="mt-1.5 max-w-[320px] text-[14px] leading-relaxed text-wf-muted">
              {tr("You’ve just made Findway better for the next person finding their way here.")}
              {email.trim() && note ? ` ${tr("We’ll reply within a day.")}` : ""}
            </p>
          </div>
        ) : (
          <form onSubmit={submit}>
            <div className="flex items-center gap-3">
              <span className="wf-brand-grad flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl text-white shadow-[0_6px_16px_rgba(10,93,194,0.35)]">
                <HelpIcon size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="help-title" className="font-display text-[22px] font-bold text-wf-ink">
                  {tr("Feedback")}
                </h2>
                <p className="truncate text-[13.5px] text-wf-muted">{[venueName, context].filter(Boolean).join(" · ") || tr("How is Findway working for you?")}</p>
              </div>
              <button ref={closeRef} type="button" aria-label={tr("Close")} onClick={onClose} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-wf-ink/[0.07] text-wf-muted">
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <fieldset className="mt-5">
              <legend className="sr-only">{tr("How did it go?")}</legend>
              <div className="flex justify-between gap-2">
                {RATINGS.map((r) => (
                  <label
                    key={r.value}
                    className={`flex h-[68px] flex-1 cursor-pointer flex-col items-center justify-center rounded-[20px] transition-transform ${
                      rating === r.value ? "-translate-y-0.5 bg-white shadow-[0_0_0_2.5px_var(--wf-primary),0_8px_20px_rgba(10,93,194,0.22)]" : "bg-[#F1F4F8]"
                    }`}
                  >
                    <input type="radio" name="rating" value={r.value} checked={rating === r.value} onChange={() => setRating(r.value)} className="sr-only" />
                    <span className="text-[27px] leading-none" aria-hidden="true">
                      {r.face}
                    </span>
                    <span className="mt-1 text-[11px] font-semibold text-wf-muted">{ratingText[r.value]}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-4">
              <legend className="sr-only">{tr("What is it about? (optional)")}</legend>
              <div className="flex flex-wrap gap-2">
                {TOPICS.map((t) => (
                  <label
                    key={t.value}
                    className={`cursor-pointer rounded-full px-3 py-1.5 text-[13.5px] font-semibold ${
                      topic === t.value ? "bg-[#EAF2FD] text-wf-primary shadow-[inset_0_0_0_1.5px_var(--wf-primary)]" : "bg-[#F1F4F8] text-wf-ink"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={topic === t.value}
                      onChange={() => setTopic((cur) => (cur === t.value ? null : t.value))}
                      className="sr-only"
                    />
                    <span aria-hidden="true">{t.icon}</span> {topicText[t.value]}
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="mt-3 block">
              <span className="sr-only">{tr("Anything to add? (optional)")}</span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={FEEDBACK_MESSAGE_MAX}
                rows={3}
                placeholder={
                  topic === "map" ? tr("Which place, and what’s wrong or missing?") : topic === "route" ? tr("Where did the route go wrong?") : tr("Anything to add? (optional)")
                }
                className="w-full resize-none rounded-2xl bg-white px-3.5 py-3 text-[15px] text-wf-ink shadow-[inset_0_0_0_1.5px_var(--wf-border)] outline-none focus:shadow-[inset_0_0_0_2px_var(--wf-primary)]"
              />
            </label>
            {note.length > 0 && (
              <label className="mt-2 block">
                <span className="sr-only">{tr("Email, optional")}</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder={tr("Email (optional, so we can reply)")}
                  className="w-full rounded-2xl bg-white px-3.5 py-3 text-[15px] text-wf-ink shadow-[inset_0_0_0_1.5px_var(--wf-border)] outline-none focus:shadow-[inset_0_0_0_2px_var(--wf-primary)]"
                />
              </label>
            )}
            {/* Left empty by people; bots fill it in. */}
            <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" aria-hidden="true" />
            {error && (
              <p role="alert" className="mt-2.5 text-[13.5px] text-red-700">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={state === "sending"}
              className={`wf-brand-grad mt-4 flex h-[52px] w-full items-center justify-center gap-2 rounded-[18px] text-[16px] font-bold text-white shadow-[0_10px_24px_rgba(10,93,194,0.3)] disabled:opacity-60 ${canSend ? "" : "opacity-60"}`}
            >
              {state === "sending" ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {tr("Send")}
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M21 3 3 10.5l7.2 2.3L12.5 20z" />
              </svg>
            </button>
            <p className="mt-2 text-center text-[12px] text-wf-faint">
              {venueName ? `${tr("Sent with the hospital and floor you’re on.")} ` : ""}
              {tr("Never your location history.")}
            </p>
          </form>
        )}
      </div>
    </div>
  )
}
