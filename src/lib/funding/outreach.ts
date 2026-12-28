// Investor outreach on /admin/funding: how a row of the Google Sheet "Findway
// Investor Outreach Tracker" is read, and which group its status falls in.
// docs/funding.md.
//
// Pure: no I/O, so the rules are unit-tested (scripts/lib-test/outreach.test.mjs)
// and the page can use the same names.

export const SHEET_ID = "1cAc-sMNaB4oRWUTmvNjgS-lPzUV4UsQSB0CH-mSziy0"
export const SHEET_TAB = "Untitled"
export const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`

export const SYNC_EVERY_MINUTES = 10

export const GROUPS = ["reply", "blocked", "sent", "todo", "passed", "bounced", "skipped", "other"] as const
export type Group = (typeof GROUPS)[number]
export const GROUP_LABELS: Record<Group, string> = {
  reply: "Replies",
  blocked: "Blocked",
  sent: "Sent",
  todo: "To do",
  passed: "Passed",
  bounced: "Bounced",
  skipped: "Skipped",
  other: "Other",
}

// The outcomes that settle a row come first, because their text often mentions
// a "call" for applications ("Not open: 2027 call not posted"), which is not
// an investor asking for a call. "Submitted: call invited" is a reply. A
// status none of the rules know is "other", so it is shown and not guessed.
export function statusGroup(status: string): Group {
  const s = status.trim().toLowerCase()
  if (s.startsWith("passed")) return "passed"
  if (s.startsWith("bounced")) return "bounced"
  if (s.startsWith("blocked")) return "blocked"
  if (/^(to do|not open|closed)/.test(s)) return "todo"
  if (s.startsWith("skipped")) return "skipped"
  if (s.startsWith("replied") || /\bcalls?\b/.test(s)) return "reply"
  if (/^(submitted|sent|emailed|out of office)/.test(s)) return "sent"
  if (/^(meeting|interview|offer)/.test(s)) return "reply"
  if (/^(step 1 done|partner left)/.test(s)) return "todo"
  if (/^(not reached|unconfirmed)/.test(s)) return "bounced"
  if (/^(rejected|declined)/.test(s)) return "passed"
  return "other"
}

export interface OutreachRow {
  fund: string
  contact: string
  email: string
  channel: string
  status: string
  date: string | null
  notes: string
  statusGroup: Group
}

const COLUMNS = ["fund", "contact", "email", "channel", "status", "date", "notes"] as const

const text = (v: unknown) => (v == null ? "" : String(v).trim())
// The key's parts, so a stray double space does not make a second row.
const keyText = (v: unknown) => text(v).replace(/\s+/g, " ")

// A date typed as text (2026-12-23), or a real date cell, which the Sheets API
// gives as days since 30 December 1899. Anything else is left empty.
export function sheetDate(v: unknown): string | null {
  if (typeof v === "number") {
    if (!(v >= 1 && v < 100_000)) return null
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000).toISOString().slice(0, 10)
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/.exec(text(v))
  if (!m) return null
  const d = new Date(`${m[1]}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(m[1]) ? m[1] : null
}

// The sheet's rows, one per fund and channel; if a pair appears twice the lower
// row wins. Columns are found by their heading, so moving one is harmless, and
// a missing one stops the sync before it can overwrite good rows.
export function parseSheet(values: unknown): { ok: true; rows: OutreachRow[] } | { ok: false; reason: string } {
  const grid = Array.isArray(values) ? values.filter(Array.isArray) : []
  if (!grid.length) return { ok: false, reason: "The sheet is empty." }
  const head = grid[0].map((h) => text(h).toLowerCase())
  const missing = COLUMNS.filter((c) => !head.includes(c))
  if (missing.length) return { ok: false, reason: `Row 1 of the sheet has no ${missing.join(", ")} column.` }
  const byKey = new Map<string, OutreachRow>()
  for (const line of grid.slice(1)) {
    const cell = (c: (typeof COLUMNS)[number]) => line[head.indexOf(c)]
    const fund = keyText(cell("fund"))
    if (!fund) continue
    const channel = keyText(cell("channel"))
    const status = text(cell("status"))
    byKey.set(JSON.stringify([fund, channel]), {
      fund,
      channel,
      status,
      contact: text(cell("contact")),
      email: text(cell("email")),
      date: sheetDate(cell("date")),
      notes: text(cell("notes")),
      statusGroup: statusGroup(status),
    })
  }
  return { ok: true, rows: [...byKey.values()] }
}

// What Google's refusal to give the sheet means for whoever has to fix it.
export function sheetFailure(status: number, body: string, serviceEmail: string): string {
  if (status === 403 && /SERVICE_DISABLED|has not been used|is disabled/i.test(body)) return "The Google Sheets API is turned off in the service account's Google Cloud project. Turn it on there."
  if (status === 403) return `Google refused to open the sheet. Share it with ${serviceEmail} as a Viewer.`
  if (status === 404) return "Google cannot find the sheet. Check it has not been deleted."
  if (status === 400) return `Google cannot read the tab "${SHEET_TAB}". Check it has not been renamed.`
  if (status === 429) return "Google is limiting requests just now. The next sync will try again."
  return `Google Sheets answered ${status}. The next sync will try again.`
}

// The first web page named in the notes, to open from the row.
export function linkIn(notes: string | null): string | null {
  const m = notes?.match(/https:\/\/[^\s"'<>]+/)
  if (!m) return null
  try {
    const u = new URL(m[0].replace(/[),.;]+$/, ""))
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".") ? u.toString() : null
  } catch {
    return null
  }
}
