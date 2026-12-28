// Counting a route started to a place (/api/picks), once per place a day on
// this phone, so one person cannot push a place up the quick buttons. The
// day's list is kept on the device only; nothing about who is sent.
import { apiUrl } from "./app-shell"

const KEY = "wayfinder.picks"

export function recordPick(venueId: string, waypointId: string, audience: "visitor" | "staff"): void {
  if (waypointId.startsWith("geo-")) return
  const day = new Date().toISOString().slice(0, 10)
  const key = `${venueId}|${waypointId}|${audience}`
  let seen: { day: string; keys: string[] } = { day, keys: [] }
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as typeof seen | null
    if (raw && raw.day === day && Array.isArray(raw.keys)) seen = raw
  } catch {
    // Nothing stored, or storage refused: count it.
  }
  if (seen.keys.includes(key)) return
  seen.keys.push(key)
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ day, keys: seen.keys.slice(-200) }))
  } catch {
    // Private mode: counted, just not remembered.
  }
  void fetch(apiUrl("/api/picks"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ venueId, waypointId, audience }),
  }).catch(() => {})
}
