// Every investor, accelerator and grant Findway has applied to, emailed,
// skipped or is waiting on (docs/funding.md). The list is kept in the
// founder's tracker sheet, read from Google Sheets (sync.ts) or loaded as a CSV
// file, so this module reads its rows and decides what each status means. Pure:
// no I/O, so the rules are unit-tested (scripts/lib-test/funding.test.mjs), and
// the back office page imports it too.

export const GROUPS = ["needs_you", "submitted", "emailed", "replied", "later", "not_reached", "passed", "skipped", "other"] as const
export type Group = (typeof GROUPS)[number]

export const GROUP_LABELS: Record<Group, string> = {
  needs_you: "Needs you",
  submitted: "Submitted",
  emailed: "Emailed",
  replied: "Replied",
  later: "To do or later",
  not_reached: "Did not get through",
  passed: "Passed",
  skipped: "Skipped",
  other: "Other",
}

// What a status written in the tracker means. The words after the first few
// are the detail ("Blocked: needs account"), so only the start decides.
const RULES: [RegExp, Group][] = [
  [/^blocked/i, "needs_you"],
  [/^(replied|meeting|interview|offer)/i, "replied"],
  [/^submitted/i, "submitted"],
  [/^(sent|emailed|out of office)/i, "emailed"],
  [/^(to do|step 1 done|not open|closed until|partner left)/i, "later"],
  [/^(bounced|not reached|unconfirmed)/i, "not_reached"],
  [/^(passed|rejected|declined)/i, "passed"],
  [/^(skipped|closed)/i, "skipped"],
]

export function groupOf(status: string): Group {
  const s = status.trim()
  return RULES.find(([re]) => re.test(s))?.[1] ?? "other"
}

export interface Application {
  name: string
  contact: string | null
  email: string | null
  channel: string | null
  status: string
  appliedOn: string | null
  notes: string | null
}

export const MAX_ROWS = 5000
export const MAX_CSV_BYTES = 1024 * 1024

// CSV as Google Sheets and Excel write it: quoted fields may hold commas, line
// breaks and doubled quotes.
export function parseCsv(input: string): string[][] {
  const s = input.replace(/^\uFEFF/, "")
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === "") quoted = true
    else if (c === ",") {
      row.push(field)
      field = ""
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++
      row.push(field)
      rows.push(row)
      row = []
      field = ""
    } else field += c
  }
  if (field !== "" || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""))
}

// A calendar date, YYYY-MM-DD, that exists.
export function cleanDate(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null
}

export type ReadList = { ok: true; rows: Application[] } | { ok: false; reason: string }

// The tracker's columns, found by their headings so their order may change.
export function readTracker(csv: unknown): ReadList {
  if (typeof csv !== "string" || !csv.trim()) return { ok: false, reason: "The file is empty." }
  return readTable(parseCsv(csv))
}

// The rows Google Sheets gives: short rows, empty rows and cells that are not
// text are all allowed.
export function readSheet(values: unknown): ReadList {
  if (!Array.isArray(values)) return { ok: false, reason: "The sheet is empty." }
  const table = values.filter(Array.isArray).map((r: unknown[]) => r.map((c) => (c === null || c === undefined ? "" : String(c))))
  return readTable(table.filter((r) => r.some((c) => c.trim() !== "")), "sheet")
}

function readTable(table: string[][], what: "file" | "sheet" = "file"): ReadList {
  if (!table.length) return { ok: false, reason: `The ${what} is empty.` }
  const [head, ...lines] = table
  const at = (name: string) => head.findIndex((h) => h.trim().toLowerCase() === name)
  const col = { name: at("fund"), contact: at("contact"), email: at("email"), channel: at("channel"), status: at("status"), date: at("date"), notes: at("notes") }
  if (col.name < 0 || col.status < 0) return { ok: false, reason: "This does not look like the tracker: it needs a Fund column and a Status column." }
  if (lines.length > MAX_ROWS) return { ok: false, reason: `The ${what} has more than ${MAX_ROWS} rows.` }
  const get = (r: string[], i: number, max: number) => (i < 0 ? "" : (r[i] ?? "").trim().slice(0, max)) || null
  const rows: Application[] = []
  for (const r of lines) {
    const name = get(r, col.name, 200)
    if (!name) continue
    rows.push({
      name,
      contact: get(r, col.contact, 200),
      email: get(r, col.email, 200),
      channel: get(r, col.channel, 60),
      status: get(r, col.status, 200) ?? "No status",
      appliedOn: cleanDate(get(r, col.date, 20) ?? ""),
      notes: get(r, col.notes, 2000),
    })
  }
  return rows.length ? { ok: true, rows } : { ok: false, reason: `The ${what} has no applications in it.` }
}

// Loading replaces the whole list, so a file with under half of what is
// already here is more likely the wrong file than the tracker.
export function looksWrong(have: number, next: number): boolean {
  return have >= 20 && next < have / 2
}

// Whether two lists say the same, so an unchanged tracker writes nothing.
export function sameList(a: Application[], b: Application[]): boolean {
  const key = (r: Application) => JSON.stringify([r.name, r.contact, r.email, r.channel, r.status, r.appliedOn, r.notes])
  return a.length === b.length && a.every((r, i) => key(r) === key(b[i]))
}

// The sheet's id, from the id itself or the sheet's whole web address.
export function sheetIdFrom(v: string | undefined): string | null {
  const s = (v ?? "").trim().replace(/^['"]+|['"]+$/g, "")
  const id = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/)?.[1] ?? s
  return /^[A-Za-z0-9_-]{20,}$/.test(id) ? id : null
}

// What to do about an error from Google, in words the founder can act on.
export function sheetProblem(message: string, account: string): string {
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(message)) return "The Google Sheets API is switched off. Enable it in the Google Cloud project the service account belongs to."
  if (/^403/.test(message)) return `Google refused to open the tracker. Share the sheet with ${account} as a Viewer.`
  if (/^404/.test(message)) return "Google could not find the tracker. Check FUNDING_SHEET_ID."
  return "Google Sheets could not be reached. It will be tried again."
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
