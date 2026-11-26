// Grants, accelerators and investors the weekly funding finder found for
// Findway, and what the back office does with them (docs/funding.md). Pure:
// no I/O, so the rules are unit-tested (scripts/lib-test/funding.test.mjs).
//
// The finder only finds, checks and drafts. It never applies: an owner opens
// the draft, checks it and submits it on the funder's own site, then marks
// the row Submitted here. The back office page imports this module too, so it
// stays free of server-only imports; the finder's token check is in token.ts.

export const KINDS = ["grant", "accelerator", "investor"] as const
export type Kind = (typeof KINDS)[number]

export const KIND_LABELS: Record<Kind, string> = { grant: "Grant", accelerator: "Accelerator", investor: "Investor" }

export const STATUSES = ["new", "ready", "drafting", "submitted", "won", "lost", "not_a_fit"] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_LABELS: Record<Status, string> = {
  new: "New",
  ready: "Draft ready for you",
  drafting: "You are working on it",
  submitted: "Submitted",
  won: "Won",
  lost: "Not successful",
  not_a_fit: "Not a fit",
}

// Still to act on, as opposed to done with.
export const OPEN_STATUSES: readonly Status[] = ["new", "ready", "drafting"]

export function isKind(v: unknown): v is Kind {
  return typeof v === "string" && (KINDS as readonly string[]).includes(v)
}

export function isStatus(v: unknown): v is Status {
  return typeof v === "string" && (STATUSES as readonly string[]).includes(v)
}

// The most the finder may add in one run, and the size of one draft.
export const MAX_PER_RUN = 10
export const MAX_DRAFT_LENGTH = 20_000

export interface NewOpportunity {
  name: string
  url: string
  kind: Kind
  amount: string | null
  nextDate: string | null
  dateNote: string | null
  fit: number | null
  why: string | null
  draft: string | null
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null
  const t = v.trim().slice(0, max)
  return t ? t : null
}

// A link to the funder's own page: https only, no credentials in it.
export function cleanUrl(v: unknown): string | null {
  if (typeof v !== "string") return null
  let u: URL
  try {
    u = new URL(v.trim())
  } catch {
    return null
  }
  if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".")) return null
  u.hash = ""
  const s = u.toString()
  return s.length <= 500 ? s : null
}

// The same page found twice, with or without a trailing slash, a www. or
// tracking parameters, is one opportunity.
export function urlKey(url: string): string {
  const u = new URL(url)
  for (const p of [...u.searchParams.keys()]) if (/^(utm_|ref$|source$|fbclid$|gclid$)/i.test(p)) u.searchParams.delete(p)
  const host = u.hostname.toLowerCase().replace(/^www\./, "")
  const path = u.pathname.replace(/\/+$/, "") || "/"
  const qs = u.searchParams.toString()
  return `${host}${path}${qs ? `?${qs}` : ""}`
}

// A calendar date, YYYY-MM-DD, that exists.
export function cleanDate(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null
}

export type Checked = { ok: true; value: NewOpportunity } | { ok: false; reason: string }

// One opportunity sent by the finder: a name, the funder's https page and a
// kind are required; everything else is optional and trimmed to size.
export function checkOpportunity(input: unknown): Checked {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "not an object" }
  const o = input as Record<string, unknown>
  const name = text(o.name, 200)
  if (!name) return { ok: false, reason: "name missing" }
  const url = cleanUrl(o.url)
  if (!url) return { ok: false, reason: "url must be an https link to the funder's page" }
  if (!isKind(o.kind)) return { ok: false, reason: `kind must be one of ${KINDS.join(", ")}` }
  let fit: number | null = null
  if (o.fit !== undefined && o.fit !== null) {
    const n = Number(o.fit)
    if (!Number.isInteger(n) || n < 1 || n > 5) return { ok: false, reason: "fit must be a whole number from 1 to 5" }
    fit = n
  }
  let nextDate: string | null = null
  if (o.nextDate !== undefined && o.nextDate !== null && o.nextDate !== "") {
    nextDate = cleanDate(o.nextDate)
    if (!nextDate) return { ok: false, reason: "nextDate must be YYYY-MM-DD" }
  }
  return {
    ok: true,
    value: {
      name,
      url,
      kind: o.kind,
      amount: text(o.amount, 200),
      nextDate,
      dateNote: text(o.dateNote, 60),
      fit,
      why: text(o.why, 1000),
      draft: text(o.draft, MAX_DRAFT_LENGTH),
    },
  }
}

// A row starts as "ready" when it comes with a draft, else "new".
export function initialStatus(o: Pick<NewOpportunity, "draft">): Status {
  return o.draft ? "ready" : "new"
}
