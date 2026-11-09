"use client"

import { useEffect } from "react"
import { apiUrl, IS_APP_SHELL } from "@/lib/app-shell"
import { assistantOfVisit, COUNTED_PARAMS, VIA_PARAM } from "@/lib/ai-visits"

// Counts a visit that came from an AI assistant (ChatGPT, Claude…): one count
// for the assistant and the day, on the website or in the app, and nothing
// about the person (see the privacy page). The link's via= and utm_ tags are
// then taken out of the address, so a link shared on from here is not counted
// again as the assistant's.

// Read as the page loads, before the map rewrites the address.
const ARRIVAL = typeof window === "undefined" ? null : { href: window.location.href, referrer: document.referrer }

const COUNTED_KEY = "wayfinder.aiVisitCounted"

export default function AiVisitBeacon() {
  useEffect(() => {
    if (!ARRIVAL) return
    let url: URL
    try {
      url = new URL(ARRIVAL.href)
    } catch {
      return
    }
    const assistant = assistantOfVisit({
      via: url.searchParams.get(VIA_PARAM),
      utmSource: url.searchParams.get("utm_source"),
      referrer: ARRIVAL.referrer,
    })
    if (!assistant) return

    // Once per link per session: a reload is not a second visit.
    let fresh = true
    try {
      fresh = window.sessionStorage.getItem(COUNTED_KEY) !== ARRIVAL.href
      window.sessionStorage.setItem(COUNTED_KEY, ARRIVAL.href)
    } catch {}
    if (fresh) {
      // text/plain keeps it a simple request: no preflight from the apps.
      void fetch(apiUrl("/api/ai-visits"), {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ assistant, surface: IS_APP_SHELL ? "app" : "web" }),
        keepalive: true,
      }).catch(() => {})
    }

    // Tidy the address the visitor now sees, if the page has not already.
    try {
      const now = new URL(window.location.href)
      let changed = false
      for (const p of COUNTED_PARAMS) {
        if (now.searchParams.has(p)) {
          now.searchParams.delete(p)
          changed = true
        }
      }
      if (changed) window.history.replaceState(window.history.state, "", `${now.pathname}${now.search}${now.hash}`)
    } catch {}
  }, [])
  return null
}
