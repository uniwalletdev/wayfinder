import "server-only"
import { query } from "../db"
import type { EmailEvent } from "./webhook"
import { EMAIL_STATUSES, type Channel, type Contact, type MessageInput, type Platform, type PushChoice } from "./rules"

// Reads and writes for messages. Callers check isDatabaseConfigured() first.

export type MessageStatus = "draft" | "scheduled" | "sending" | "sent" | "cancelled"

export interface Message extends MessageInput {
  id: string
  status: MessageStatus
  sendAt: string | null
  endsAt: string | null
  createdBy: string
  approvedBy: string | null
  finishedAt: string | null
  lastError: string | null
  createdAt: string
}

type Row = {
  id: string; channel: Channel; audience: string; title: string; body: string; link_label: string | null; link_url: string | null; status: MessageStatus
  send_at: Date | null; ends_at: Date | null; created_by: string; approved_by: string | null; finished_at: Date | null; last_error: string | null; created_at: Date
}
const COLS = "id::text, channel, audience, title, body, link_label, link_url, status, send_at, ends_at, created_by, approved_by, finished_at, last_error, created_at"
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)
const messageOf = (r: Row): Message => ({
  id: r.id, channel: r.channel, audience: r.audience, title: r.title, body: r.body, linkLabel: r.link_label, linkUrl: r.link_url, status: r.status,
  sendAt: iso(r.send_at), endsAt: iso(r.ends_at), createdBy: r.created_by, approvedBy: r.approved_by, finishedAt: iso(r.finished_at), lastError: r.last_error, createdAt: iso(r.created_at)!,
})

export type Counts = Partial<Record<"pending" | "sending" | "sent" | "delivered" | "bounced" | "complained" | "failed" | "skipped", number>>

export async function listMessages(): Promise<(Message & { counts: Counts })[]> {
  const { rows } = await query<Row>(`select ${COLS} from public.wf_messages order by created_at desc limit 100`)
  const { rows: counts } = await query<{ message_id: string; status: keyof Counts; n: number }>(
    "select message_id::text, status, count(*)::int as n from public.wf_message_recipients where message_id = any($1::uuid[]) group by 1, 2",
    [rows.map((r) => r.id)],
  )
  return rows.map((r) => ({ ...messageOf(r), counts: Object.fromEntries(counts.filter((c) => c.message_id === r.id).map((c) => [c.status, c.n])) }))
}

export async function getMessage(id: string): Promise<Message | null> {
  const { rows } = await query<Row>(`select ${COLS} from public.wf_messages where id = $1`, [id])
  return rows[0] ? messageOf(rows[0]) : null
}

export async function createMessage(m: MessageInput, by: string): Promise<Message> {
  const { rows } = await query<Row>(
    `insert into public.wf_messages (channel, audience, title, body, link_label, link_url, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning ${COLS}`,
    [m.channel, m.audience, m.title, m.body, m.linkLabel, m.linkUrl, by],
  )
  return messageOf(rows[0])
}

// Only a draft can change: what was approved is what goes out.
export async function updateDraft(id: string, m: MessageInput): Promise<boolean> {
  const { rowCount } = await query(
    "update public.wf_messages set channel=$2, audience=$3, title=$4, body=$5, link_label=$6, link_url=$7, updated_at=now() where id=$1 and status='draft'",
    [id, m.channel, m.audience, m.title, m.body, m.linkLabel, m.linkUrl],
  )
  return !!rowCount
}

export async function deleteDraft(id: string): Promise<boolean> {
  return !!(await query("delete from public.wf_messages where id=$1 and status='draft'", [id])).rowCount
}

export async function approve(id: string, by: string, sendAt: Date, endsAt: Date | null): Promise<boolean> {
  const { rowCount } = await query(
    "update public.wf_messages set status='scheduled', approved_by=$2, approved_at=now(), send_at=$3, ends_at=$4, last_error=null, updated_at=now() where id=$1 and status='draft'",
    [id, by, sendAt, endsAt],
  )
  return !!rowCount
}

// Stops a scheduled message, a banner that is showing, or the rest of a send.
export async function cancel(id: string): Promise<boolean> {
  return !!(await query("update public.wf_messages set status='cancelled', finished_at=now(), updated_at=now() where id=$1 and status in ('scheduled','sending')", [id])).rowCount
}

// ---- who gets it ------------------------------------------------------------

// The managers of each hospital's account; its billing address only when the
// account has no manager.
export async function emailContacts(audience: string): Promise<Contact[]> {
  const statuses = EMAIL_STATUSES[audience]
  if (!statuses) return []
  const { rows } = await query<Contact>(
    `select o.name as org, coalesce(m.email, o.billing_email) as email
       from public.wf_orgs o
       left join public.wf_org_members m on m.org_id = o.id and m.role = 'manager'
      where exists (select 1 from public.wf_org_sites s where s.org_id = o.id and s.status = any($1))
        and ($2 or not exists (select 1 from public.wf_org_sites s where s.org_id = o.id and s.status in ('trial','active','past_due')))
        and coalesce(m.email, o.billing_email) is not null
      order by o.name, 2`,
    [statuses, audience !== "lapsed"],
  )
  return rows
}

export async function optedOut(): Promise<Set<string>> {
  const { rows } = await query<{ email: string }>("select email from public.wf_email_optouts")
  return new Set(rows.map((r) => r.email))
}

export async function pushCounts(): Promise<{ platform: Platform; news: number; updates: number }[]> {
  const { rows } = await query<{ platform: Platform; news: number; updates: number }>(
    "select platform, count(*) filter (where news)::int as news, count(*) filter (where updates)::int as updates from public.wf_push_devices group by platform",
  )
  return rows
}

// ---- sending -----------------------------------------------------------------

export async function dueMessages(): Promise<Message[]> {
  const { rows } = await query<Row>(
    `select ${COLS} from public.wf_messages where channel <> 'banner' and (status = 'sending' or (status = 'scheduled' and send_at <= now())) order by send_at limit 20`,
  )
  return rows.map(messageOf)
}

export async function addEmailRecipients(id: string, list: Contact[]): Promise<void> {
  await query(
    `insert into public.wf_message_recipients (message_id, address, org)
     select $1, r.email, r.org from unnest($2::text[], $3::text[]) as r(email, org) on conflict do nothing`,
    [id, list.map((c) => c.email), list.map((c) => c.org)],
  )
}

export async function addPushRecipients(id: string, audience: string, platforms: Platform[]): Promise<void> {
  await query(
    `insert into public.wf_message_recipients (message_id, address)
     select $1, d.id::text from public.wf_push_devices d
      where d.platform = any($3) and case when $2 = 'news' then d.news when $2 = 'updates' then d.updates else false end
     on conflict do nothing`,
    [id, audience, platforms],
  )
}

export async function markSending(id: string): Promise<void> {
  await query("update public.wf_messages set status='sending', updated_at=now() where id=$1 and status='scheduled'", [id])
}

export interface Claimed {
  id: string
  address: string
  org: string | null
  attempts: number
}

// Takes the next few recipients so no other run sends to them. A run that
// died leaves its rows 'sending'; they are taken again after 15 minutes.
// Someone whose send failed is left two minutes before another try. Nothing
// is taken once the message is cancelled.
export async function claim(messageId: string, limit: number): Promise<Claimed[]> {
  const { rows } = await query<Claimed>(
    `update public.wf_message_recipients r set status='sending', attempts=r.attempts+1, updated_at=now()
      where r.id in (
        select x.id from public.wf_message_recipients x join public.wf_messages m on m.id = x.message_id
         where x.message_id = $1 and m.status = 'sending'
           and ((x.status = 'pending' and (x.attempts = 0 or x.updated_at < now() - interval '2 minutes')) or (x.status = 'sending' and x.updated_at < now() - interval '15 minutes'))
         order by x.address limit $2 for update of x skip locked)
      returning r.id::text, r.address, r.org, r.attempts`,
    [messageId, limit],
  )
  return rows
}

export async function settle(id: string, status: "pending" | "sent" | "failed" | "skipped", patch: { providerId?: string | null; error?: string | null; uncounted?: boolean } = {}): Promise<void> {
  await query("update public.wf_message_recipients set status=$2, provider_id=coalesce($3, provider_id), error=$4, attempts=attempts - $5::int, updated_at=now() where id=$1 and status='sending'", [
    id, status, patch.providerId ?? null, patch.error ?? null, patch.uncounted ? 1 : 0,
  ])
}

export async function noteError(id: string, error: string | null): Promise<void> {
  await query("update public.wf_messages set last_error=$2, updated_at=now() where id=$1", [id, error])
}

export async function finishIfDone(id: string): Promise<void> {
  await query(
    `update public.wf_messages set status='sent', finished_at=now(), updated_at=now()
      where id=$1 and status='sending' and not exists (select 1 from public.wf_message_recipients where message_id=$1 and status in ('pending','sending'))`,
    [id],
  )
}

// ---- opting out, and what the email service reports ----------------------------

export async function isOptedOut(email: string): Promise<boolean> {
  return !!(await query("select 1 from public.wf_email_optouts where email=$1", [email])).rowCount
}

const addOptout = (email: string, reason: "unsubscribe" | "bounce" | "complaint") =>
  query("insert into public.wf_email_optouts (email, reason) values ($1, $2) on conflict do nothing", [email.toLowerCase(), reason])

// The code in an email's unsubscribe link is its recipient row.
export async function unsubscribe(code: string): Promise<boolean> {
  const { rows } = await query<{ address: string }>(
    "select r.address from public.wf_message_recipients r join public.wf_messages m on m.id = r.message_id where r.id = $1 and m.channel = 'email'",
    [code],
  )
  if (!rows[0]) return false
  await addOptout(rows[0].address, "unsubscribe")
  return true
}

export async function recordOutcome({ providerId, to, outcome, stop }: EmailEvent): Promise<void> {
  // Reports can arrive out of order: a late "delivered" never hides a
  // complaint or a bounce.
  const { rows } = await query<{ address: string }>(
    `update public.wf_message_recipients set updated_at=now(),
            status = case when $2 = 'delivered' and status in ('bounced','complained') then status else $2 end
      where provider_id = $1 returning address`,
    [providerId, outcome],
  )
  // The report can beat our own note of the email's id: go by its address.
  const address = rows[0]?.address ?? to
  if (stop && address) await addOptout(address, stop)
}

export async function optoutCount(): Promise<number> {
  return (await query<{ n: number }>("select count(*)::int as n from public.wf_email_optouts")).rows[0].n
}

// ---- phones ----------------------------------------------------------------------

export async function saveDevice(c: PushChoice): Promise<void> {
  await query(
    `insert into public.wf_push_devices (token, platform, news, updates) values ($1,$2,$3,$4)
     on conflict (token) do update set platform=excluded.platform, news=excluded.news, updates=excluded.updates, updated_at=now()`,
    [c.token, c.platform, c.news, c.updates],
  )
}

export async function forgetDevice(token: string): Promise<void> {
  await query("delete from public.wf_push_devices where token = $1", [token])
}

// Asked at the moment of sending, so a phone that changed its mind since the
// message was approved is left alone.
export async function deviceFor(id: string, kind: string): Promise<{ token: string; platform: Platform } | null> {
  const { rows } = await query<{ token: string; platform: Platform }>(
    "select token, platform from public.wf_push_devices where id::text = $1 and case when $2 = 'news' then news when $2 = 'updates' then updates else false end",
    [id, kind],
  )
  return rows[0] ?? null
}

// ---- the banner --------------------------------------------------------------------

export async function currentBanner(surface: "apps" | "website"): Promise<Message | null> {
  const { rows } = await query<Row>(
    `select ${COLS} from public.wf_messages
      where channel = 'banner' and status = 'scheduled' and send_at <= now() and ends_at > now() and audience in ('everyone', $1)
      order by send_at desc limit 1`,
    [surface],
  )
  return rows[0] ? messageOf(rows[0]) : null
}
