// Messages Findway sends: email to hospital customers, a banner in the app and
// on the website, and notifications to phones that asked for them. Pure (no
// I/O), so the back office form, the API and the tests share one set of rules
// (scripts/lib-test/messages.test.mjs). docs/messages.md.

import { emailDomain, isWorkEmail } from "../billing/claim"
import { COMPANY_LINE } from "../company"

export const CHANNELS = ["email", "banner", "push"] as const
export type Channel = (typeof CHANNELS)[number]
export const isChannel = (v: unknown): v is Channel => typeof v === "string" && (CHANNELS as readonly string[]).includes(v)

export const CHANNEL_LABELS: Record<Channel, string> = { email: "Email", banner: "Banner", push: "Notification" }

// Who each channel can go to. The first is the default.
export const AUDIENCES: Record<Channel, { value: string; label: string }[]> = {
  email: [
    { value: "customers", label: "Every current hospital customer" },
    { value: "active", label: "Paid up" },
    { value: "trial", label: "Waiting on their first invoice" },
    { value: "lapsed", label: "Former customers" },
  ],
  banner: [
    { value: "everyone", label: "App and website" },
    { value: "apps", label: "iPhone and Android apps" },
    { value: "website", label: "Website" },
  ],
  // A phone chooses these separately; a message goes only to phones that
  // asked for its kind.
  push: [
    { value: "news", label: "Phones that asked for news and greetings" },
    { value: "updates", label: "Phones that asked for Findway updates" },
  ],
}

// Which listing statuses (src/lib/billing/status.ts) an email audience means.
// A sign-up that never finished (pending, review) is not a customer.
export const EMAIL_STATUSES: Record<string, string[]> = {
  customers: ["trial", "active", "past_due"],
  active: ["active"],
  trial: ["trial"],
  lapsed: ["lapsed"],
}

export function audienceLabel(channel: Channel, audience: string): string {
  return AUDIENCES[channel].find((a) => a.value === audience)?.label ?? audience
}

// Longest title and text per channel. Phones cut a notification off well
// before these; the banner has to stay a glance.
export const LIMITS: Record<Channel, { title: number; body: number }> = {
  email: { title: 120, body: 5000 },
  banner: { title: 60, body: 160 },
  push: { title: 50, body: 150 },
}

export interface MessageInput {
  channel: Channel
  audience: string
  title: string
  body: string
  linkLabel: string | null
  linkUrl: string | null
}

export interface Template {
  id: string
  name: string
  title: string
  email: string
  // For a banner or a notification, which have no room for the letter.
  short: string
}

// {hospital} becomes the customer's own name, in email only.
export const TEMPLATES: Template[] = [
  {
    id: "christmas",
    name: "Christmas",
    title: "Merry Christmas from Findway",
    email:
      "Hello,\n\nMerry Christmas from everyone at Findway.\n\nThank you to the whole team at {hospital}, and especially to everyone working over the holidays. We are proud to help your patients and visitors find their way.\n\nWarm wishes,\nThe Findway team",
    short: "Thank you to every patient, visitor and member of staff we walked with this year.",
  },
  {
    id: "new-year",
    name: "New Year thank you",
    title: "Thank you, and Happy New Year",
    email:
      "Hello,\n\nHappy New Year from everyone at Findway.\n\nThank you for working with us at {hospital}. If there is one thing you would like Findway to do better this year, reply to this email. We read every answer.\n\nWarm wishes,\nThe Findway team",
    short: "Thank you for finding your way with us. We wish you a healthy New Year.",
  },
  {
    id: "thank-you",
    name: "Appreciation",
    title: "Thank you from Findway",
    email:
      "Hello,\n\nWe wanted to say thank you. {hospital} being part of Findway helps people arrive calmer and on time.\n\nIf anything on your map is out of date, reply to this email and we will help you put it right.\n\nWarm wishes,\nThe Findway team",
    short: "Thank you for using Findway. Your walks help the map improve for the next person.",
  },
  {
    id: "news",
    name: "Product news",
    title: "What’s new in Findway",
    email: "Hello,\n\nHere is what is new in Findway for {hospital}:\n\n- \n- \n\nQuestions? Reply to this email.\n\nThe Findway team",
    short: "",
  },
]

// A link a message may carry: https anywhere, or a page of this site ("/…").
export function safeLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const v = raw.trim()
  if (!v || v.length > 500) return null
  // "//host" and "/\host" leave the site while looking like a path.
  if (v.startsWith("/")) return /^\/(?![/\\])[^\s\\]*$/.test(v) ? v : null
  try {
    const u = new URL(v)
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null
  } catch {
    return null
  }
}

const line = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "")

export function parseMessage(b: Record<string, unknown>): { ok: true; message: MessageInput } | { ok: false; reason: string } {
  if (!isChannel(b.channel)) return { ok: false, reason: "Choose email, banner or notification" }
  const channel = b.channel
  const audience = AUDIENCES[channel].find((a) => a.value === b.audience)?.value
  if (!audience) return { ok: false, reason: "Choose who it goes to" }
  const title = line(b.title)
  const body = channel === "email" ? text(b.body) : line(b.body)
  const max = LIMITS[channel]
  if (!title) return { ok: false, reason: channel === "email" ? "Write a subject" : "Write a title" }
  if (!body) return { ok: false, reason: "Write the message" }
  if (title.length > max.title) return { ok: false, reason: `${channel === "email" ? "The subject" : "The title"} is over ${max.title} characters` }
  if (body.length > max.body) return { ok: false, reason: `The message is over ${max.body} characters` }
  if (channel !== "email" && /\{hospital\}/.test(title + body)) return { ok: false, reason: "{hospital} only works in email" }
  const linkUrl = safeLink(b.linkUrl)
  if (line(b.linkUrl) && !linkUrl) return { ok: false, reason: "The link must start with https:// or be a page of this site, like /for-hospitals" }
  // Apple does not allow the app to lead people to pay on a website.
  if (linkUrl && (channel === "push" || (channel === "banner" && audience !== "website")) && /(^|findway\.ai)\/for-hospitals/i.test(linkUrl)) {
    return { ok: false, reason: "The apps cannot link to the hospital sign-up page (Apple’s rules). Send that banner to the website only" }
  }
  const linkLabel = line(b.linkLabel).slice(0, 40)
  if (channel !== "push" && linkUrl && !linkLabel) return { ok: false, reason: "Write what the link’s button says" }
  return { ok: true, message: { channel, audience, title, body, linkUrl, linkLabel: linkUrl && channel !== "push" ? linkLabel : null } }
}

// When it goes out: null is now. Up to a year ahead.
export function parseWhen(raw: unknown, now: number): { ok: true; at: Date } | { ok: false; reason: string } {
  if (raw == null || raw === "") return { ok: true, at: new Date(now) }
  const at = typeof raw === "string" ? new Date(raw) : new Date(NaN)
  if (Number.isNaN(at.getTime())) return { ok: false, reason: "That is not a date" }
  if (at.getTime() < now - 60_000) return { ok: false, reason: "That time has passed" }
  if (at.getTime() > now + 366 * 86_400_000) return { ok: false, reason: "Choose a time within a year" }
  return { ok: true, at }
}

export interface Contact {
  org: string
  email: string
}

// One email per person, however many hospitals they manage. Personal
// addresses (gmail.com and so on) are left out: UK rules (PECR) want an
// individual's consent before marketing, which a work address does not need.
export function pickRecipients(contacts: Contact[], optedOut: ReadonlySet<string>): { send: Contact[]; personal: number; optedOut: number } {
  const seen = new Set<string>()
  const send: Contact[] = []
  let personal = 0
  let out = 0
  for (const c of contacts) {
    const email = c.email.trim().toLowerCase()
    if (!emailDomain(email) || seen.has(email)) continue
    seen.add(email)
    if (optedOut.has(email)) out++
    else if (!isWorkEmail(email)) personal++
    else send.push({ org: c.org, email })
  }
  return { send, personal, optedOut: out }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

export function renderEmail(m: { title: string; body: string; linkLabel: string | null; linkUrl: string | null }, org: string, site: string, unsubscribeUrl: string): RenderedEmail {
  // A function, so a "$&" in a hospital's name is not read as a pattern.
  const fill = (s: string) => s.replace(/\{hospital\}/g, () => org)
  const subject = fill(m.title).replace(/\s+/g, " ")
  const body = fill(m.body)
  const link = m.linkUrl ? new URL(m.linkUrl, site).href : null
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("")
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="display:inline-block;background:#0A5DC2;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px">${esc(m.linkLabel ?? "Open")}</a></p>`
    : ""
  const why = "You are receiving this because you manage a hospital’s account with Findway."
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head><body style="margin:0;background:#F4F7FB;font-family:Arial,Helvetica,sans-serif;color:#24364B;font-size:16px;line-height:1.55"><div style="max-width:560px;margin:0 auto;padding:32px 20px"><p style="margin:0 0 20px;font-size:20px;font-weight:700;color:#0A5DC2">Findway</p><div style="background:#ffffff;border-radius:16px;padding:28px 24px">${paragraphs}${button}</div><p style="margin:20px 0 0;font-size:12px;color:#5B6B7E">${esc(why)} <a href="${esc(unsubscribeUrl)}" style="color:#5B6B7E">Unsubscribe</a></p><p style="margin:8px 0 0;font-size:12px;color:#5B6B7E">${esc(COMPANY_LINE)}</p></div></body></html>`
  const plain = `${body}${link ? `\n\n${m.linkLabel ?? "Open"}: ${link}` : ""}\n\n--\n${why}\nUnsubscribe: ${unsubscribeUrl}\n${COMPANY_LINE}\n`
  return { subject, html, text: plain }
}

// ---- phones ---------------------------------------------------------------

export const PLATFORMS = ["ios", "android"] as const
export type Platform = (typeof PLATFORMS)[number]

export interface PushChoice {
  platform: Platform
  token: string
  news: boolean
  updates: boolean
}

// Apple's tokens are hex; Google's are URL-safe base64 with a colon.
export function parsePushChoice(b: Record<string, unknown> | null | undefined): PushChoice | null {
  if (!b) return null
  const token = typeof b.token === "string" ? b.token.trim() : ""
  const ok = b.platform === "ios" ? /^[0-9a-f]{64,200}$/i.test(token) : b.platform === "android" ? /^[\w:-]{60,4096}$/.test(token) : false
  if (!ok) return null
  return { platform: b.platform as Platform, token: b.platform === "ios" ? token.toLowerCase() : token, news: b.news === true, updates: b.updates === true }
}

// What to do after a send that did not work: the phone or address is gone,
// the setup is wrong (stop, sending more only repeats it), or try later.
export type Failure = "gone" | "setup" | "retry" | "failed"

export function apnsFailure(status: number, reason: string): Failure {
  if (status === 410 || reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic" || reason === "Unregistered") return "gone"
  if (status === 403 || reason === "BadTopic" || reason === "MissingTopic" || reason === "TopicDisallowed") return "setup"
  if (status === 429 || status >= 500 || status === 0) return "retry"
  return "failed"
}

export function fcmFailure(status: number, code: string): Failure {
  if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH") return "gone"
  if (status === 401 || status === 403 || status === 404) return "setup"
  if (status === 429 || status >= 500 || status === 0) return "retry"
  return "failed"
}

export function resendFailure(status: number): Failure {
  if (status === 401 || status === 403) return "setup"
  if (status === 429 || status >= 500 || status === 409 || status === 0) return "retry"
  return "failed"
}
