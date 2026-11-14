// When each draft goes out, and the files a person reviews and a scheduler
// imports. Times are UK local: visitors scroll at lunch and in the evening,
// the people who run hospitals read LinkedIn before work.
import { relative } from "node:path"

// Slots per format, in the order the week's drafts of that format fill them.
// Day 0 is Monday. No advert on Sunday (day 6): only the Sunday verse.
const SLOTS = {
  demo: [
    { day: 0, time: "12:30" },
    { day: 3, time: "12:30" },
    { day: 5, time: "19:00" },
  ],
  "where-is": [{ day: 2, time: "19:00" }],
  "first-visit": [{ day: 5, time: "10:00" }],
  quiz: [{ day: 5, time: "10:00" }],
  "map-next": [{ day: 3, time: "19:00" }],
  "ai-video": [{ day: 2, time: "12:30" }],
  "step-free": [{ day: 4, time: "18:00" }],
  "ask-ai": [{ day: 1, time: "19:00" }],
  "whats-new": [{ day: 0, time: "19:00" }],
  "sunday-verse": [{ day: 6, time: "10:00" }],
  "for-hospitals": [
    { day: 1, time: "08:15" },
    { day: 3, time: "08:15" },
  ],
}

function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function scheduleWeek(briefs, week) {
  const used = {}
  return briefs.map((b) => {
    const i = (used[b.format] = (used[b.format] ?? -1) + 1)
    const slot = SLOTS[b.format]?.[i] ?? { day: 5, time: "15:00" }
    return { ...b, when: { date: addDays(week, slot.day), time: slot.time, timezone: "Europe/London" } }
  })
}

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`

// One row per post per platform: what a scheduler's bulk import needs. The
// column names are plain so they can be mapped onto Metricool's or Buffer's
// import once the accounts exist.
export function scheduleCsv(briefs, rootDir) {
  const rows = [["date", "time", "timezone", "platform", "post_id", "format", "audience", "status", "caption", "media", "link"]]
  for (const b of briefs) {
    for (const p of b.platforms) {
      const media = (b.media?.video ? [b.media.video] : b.media?.slides ?? []).map((m) => relative(rootDir, m))
      rows.push([b.when.date, b.when.time, b.when.timezone, p, b.id, b.format, b.audience, b.status, b.captions[p], media.join(" | "), b.links[p]])
    }
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n"
}
