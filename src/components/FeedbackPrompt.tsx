"use client"

import { useEffect, useRef, useState } from "react"
import { ThumbsUp, ThumbsDown, X, CheckCircle2, Loader2 } from "lucide-react"
import { sendFeedback, feedbackErrorText } from "@/lib/send-feedback"
import { FEEDBACK_MESSAGE_MAX, isEmail } from "@/lib/feedback"

// Asking how it went, without nagging: a small bar that slides up after
// someone arrives (at most every few days), goes by itself after a few
// seconds, and opens a short form on a thumbs down. Messages go to the back
// office Inbox, where the team can reply by email.

const ASKED_KEY = "wayfinder.feedbackAskedAt"
const ASK_EVERY_MS = 3 * 24 * 60 * 60 * 1000
const SHOW_FOR_MS = 8000

export function feedbackDue(now = Date.now()): boolean {
  try {
    const last = Number(window.localStorage.getItem(ASKED_KEY) ?? 0)
    return !Number.isFinite(last) || now - last >= ASK_EVERY_MS
  } catch {
    return false
  }
}

export function markFeedbackAsked(now = Date.now()) {
  try {
    window.localStorage.setItem(ASKED_KEY, String(now))
  } catch {
    // Storage blocked: it may ask again next time, which is harmless.
  }
}

export function FeedbackBar({
  title,
  onDown,
  onClose,
}: {
  title: string
  onDown: () => void
  onClose: () => void
}) {
  const [thanks, setThanks] = useState(false)
  const [paused, setPaused] = useState(false)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])

  useEffect(() => {
    if (paused) return
    const t = setTimeout(() => close.current(), thanks ? 2500 : SHOW_FOR_MS)
    return () => clearTimeout(t)
  }, [thanks, paused])

  return (
    <div
      role="status"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      className={`wf-rise pointer-events-auto flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-white shadow-[0_10px_30px_rgba(11,27,46,0.35)] ${
        thanks ? "bg-wf-teal-text" : "bg-wf-ink"
      }`}
    >
      {thanks ? (
        <>
          <CheckCircle2 size={20} aria-hidden="true" />
          <p className="flex-1 text-[14.5px] font-semibold">Thanks, glad it helped</p>
        </>
      ) : (
        <>
          <p className="min-w-0 flex-1">
            <b className="block text-[14.5px] font-semibold">{title}</b>
            <span className="text-[12.5px] text-white/70">How did Findway do?</span>
          </p>
          <button
            type="button"
            aria-label="It went well"
            onClick={() => setThanks(true)}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/12 hover:bg-white/20"
          >
            <ThumbsUp size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Something was wrong: tell us"
            onClick={onDown}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/12 hover:bg-white/20"
          >
            <ThumbsDown size={18} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Dismiss" onClick={onClose} className="px-1 text-white/60 hover:text-white">
            <X size={18} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  )
}

const TOPICS = [
  { value: "map", label: "Wrong or missing place" },
  { value: "route", label: "Route problem" },
  { value: "idea", label: "Idea" },
  { value: "other", label: "Something else" },
] as const

export function FeedbackSheet({
  venueId,
  venueName,
  context,
  onClose,
}: {
  venueId?: string
  venueName?: string
  // Where they were, added to the message: "Level 2", say.
  context?: string
  onClose: () => void
}) {
  const [topic, setTopic] = useState<(typeof TOPICS)[number]["value"]>("map")
  const [message, setMessage] = useState("")
  const [email, setEmail] = useState("")
  const [website, setWebsite] = useState("")
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    area.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (message.trim().length < 5) {
      setError("Please write a few words.")
      return
    }
    if (email.trim() && !isEmail(email.trim())) {
      setError("That email address doesn't look right.")
      return
    }
    setError(null)
    setState("sending")
    const where = [venueName, context].filter(Boolean).join(", ")
    const result = await sendFeedback({
      kind: "support",
      topic,
      message: `${message.trim()}${where ? `\n\n(Sent from ${where})` : ""}`.slice(0, FEEDBACK_MESSAGE_MAX),
      email: email.trim() || undefined,
      venueId,
      venueName,
      website,
    })
    if (result.ok) {
      setState("sent")
      setTimeout(onClose, 2200)
    } else {
      setState("idle")
      setError(feedbackErrorText(result.error))
    }
  }

  return (
    <div className="fixed inset-0 z-[220] flex items-end justify-center bg-wf-ink/35 lg:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-title"
        onClick={(e) => e.stopPropagation()}
        className="wf-rise wf-sheet-glass m-2 w-full max-w-[460px] rounded-[28px] px-5 pb-6 pt-3 pb-safe-snug lg:bg-white"
      >
        <div className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-wf-ink/20 lg:hidden" />
        {state === "sent" ? (
          <div className="flex flex-col items-center py-8 text-center">
            <CheckCircle2 size={40} className="text-wf-teal" aria-hidden="true" />
            <p className="mt-3 font-display text-[21px] font-bold text-wf-ink">Thanks, we&apos;ve got it</p>
            <p className="mt-1 text-[14px] text-wf-muted">{email.trim() ? "We usually reply within a day." : "We read every message."}</p>
          </div>
        ) : (
          <form onSubmit={submit}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="feedback-title" className="font-display text-[22px] font-bold text-wf-ink">
                  Tell us how it went
                </h2>
                <p className="mt-0.5 text-[14px] text-wf-muted">We read every message, and reply if you leave an email.</p>
              </div>
              <button type="button" aria-label="Close" onClick={onClose} className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-wf-ink/[0.07] text-wf-muted">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <fieldset className="mt-4">
              <legend className="sr-only">What is it about?</legend>
              <div className="flex flex-wrap gap-2">
                {TOPICS.map((t) => (
                  <label
                    key={t.value}
                    className={`cursor-pointer rounded-full border-[1.5px] px-3 py-1.5 text-[14px] font-medium ${
                      topic === t.value ? "border-wf-primary bg-[#EAF2FD] text-wf-primary" : "border-wf-ink/15 text-wf-ink"
                    }`}
                  >
                    <input type="radio" name="topic" value={t.value} checked={topic === t.value} onChange={() => setTopic(t.value)} className="sr-only" />
                    {t.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="mt-4 block">
              <span className="sr-only">Your message</span>
              <textarea
                ref={area}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={FEEDBACK_MESSAGE_MAX}
                rows={4}
                placeholder={topic === "map" ? "Which place, and what's wrong or missing?" : topic === "route" ? "Where did the route go wrong?" : "Tell us…"}
                className="w-full resize-none rounded-2xl border-[1.5px] border-wf-ink/15 bg-white/80 px-3.5 py-3 text-[15px] text-wf-ink outline-none focus:border-wf-primary"
              />
            </label>
            <label className="mt-2.5 block">
              <span className="sr-only">Email, optional</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="Email (optional, so we can reply)"
                className="w-full rounded-2xl border-[1.5px] border-wf-ink/15 bg-white/80 px-3.5 py-3 text-[15px] text-wf-ink outline-none focus:border-wf-primary"
              />
            </label>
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
              className="mt-4 flex h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-wf-primary text-[16px] font-semibold text-white disabled:opacity-70"
            >
              {state === "sending" && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
              Send feedback
            </button>
            <p className="mt-2 text-center text-[12.5px] text-wf-faint">
              {venueName ? `Sent with the hospital${context ? " and floor" : ""} you were on. ` : ""}Never your location history.
            </p>
          </form>
        )}
      </div>
    </div>
  )
}
