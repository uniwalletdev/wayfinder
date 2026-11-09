"use client"

// Sends the usage counts described in src/lib/usage.ts: track() adds one to a
// moment (a route started, an arrival), and the counts go to /api/usage in
// one small request a few seconds later, or as the page is hidden. Fire and
// forget: a count that cannot be sent is dropped.

import { apiUrl, IS_APP_SHELL } from "./app-shell"
import { activeFlags, dayOf, type Seen, type Surface, type UsageEvent, type UsageReport } from "./usage"

const SEEN_KEY = "wayfinder.usageSeen"
const FLUSH_MS = 5_000

let pending: Partial<Record<UsageEvent, number>> = {}
let timer: ReturnType<typeof setTimeout> | null = null
let listening = false

export function surface(): Surface {
  if (!IS_APP_SHELL) return "web"
  try {
    const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor
    return cap?.getPlatform?.() === "ios" ? "ios" : "android"
  } catch {
    return "android"
  }
}

function send(report: UsageReport) {
  const body = JSON.stringify(report)
  try {
    // text/plain keeps it a simple request: no preflight from the apps.
    const blob = new Blob([body], { type: "text/plain" })
    if (navigator.sendBeacon?.(apiUrl("/api/usage"), blob)) return
  } catch {}
  void fetch(apiUrl("/api/usage"), { method: "POST", headers: { "Content-Type": "text/plain" }, body, keepalive: true }).catch(() => {})
}

function flush() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!Object.keys(pending).length) return
  const events = pending
  pending = {}
  send({ surface: surface(), events })
}

export function track(event: UsageEvent) {
  if (typeof window === "undefined") return
  pending[event] = (pending[event] ?? 0) + 1
  if (!listening) {
    listening = true
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush())
    window.addEventListener("pagehide", flush)
  }
  if (!timer) timer = setTimeout(flush, FLUSH_MS)
}

// An open of the page. In the apps: whether it is the phone's first open of
// the day, week or month (worked out here, nothing identifying sent). On the
// website: one page view; the server counts visitors without storing anything
// on the device.
export function reportOpen() {
  if (typeof window === "undefined") return
  // Staff reading the back office are not visitors.
  if (window.location.pathname.startsWith("/admin")) return
  const s = surface()
  if (s === "web") {
    send({ surface: s, events: { page_view: 1 } })
    return
  }
  let seen: Seen | null = null
  try {
    const raw = window.localStorage.getItem(SEEN_KEY)
    seen = raw ? (JSON.parse(raw) as Seen) : null
  } catch {}
  const { flags, next } = activeFlags(dayOf(new Date()), seen)
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(next))
  } catch {}
  if (flags.day) send({ surface: s, active: flags })
}
