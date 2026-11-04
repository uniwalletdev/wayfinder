import "server-only"
import { query } from "../db"
import { checkBrief, isBlocked, type Check, type Fact, type HospitalTier, type Slide } from "./checks"
import { afterEdit, applyAction, type PostAction, type PostStatus } from "./status"
import type { Campaign } from "./campaign"

// Social posts in the shared database: written by scripts/social/publish.mjs,
// reviewed in the back office (/admin/social), shown on /links once approved.

export interface SocialPost {
  id: string
  week: string
  format: string
  audience: string
  hospital: { id: string; name: string; slug: string; tier: HospitalTier } | null
  platforms: string[]
  body: string
  captions: Record<string, string>
  templateCaptions: Record<string, string> | null
  links: Record<string, string>
  hashtags: string[]
  slides: Slide[]
  facts: Fact[]
  script: string[] | null
  demo: { url: string; from: string; to: string } | null
  siteChanging: boolean
  checks: Check[]
  status: PostStatus
  scheduledAt: string | null
  copy: string | null
  copyNote: string | null
  notes: string | null
  decidedBy: string | null
  decidedAt: string | null
  publishedAt: string | null
  media: { name: string; contentType: string; size: number }[]
}

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d))
const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10))

function toPost(r: Record<string, unknown>): SocialPost {
  return {
    id: String(r.id),
    week: day(r.week),
    format: String(r.format),
    audience: String(r.audience),
    hospital: (r.hospital as SocialPost["hospital"]) ?? null,
    platforms: (r.platforms as string[]) ?? [],
    body: String(r.body ?? ""),
    captions: (r.captions as Record<string, string>) ?? {},
    templateCaptions: (r.template_captions as Record<string, string> | null) ?? null,
    links: (r.links as Record<string, string>) ?? {},
    hashtags: (r.hashtags as string[]) ?? [],
    slides: (r.slides as Slide[]) ?? [],
    facts: (r.facts as Fact[]) ?? [],
    script: (r.script as string[] | null) ?? null,
    demo: (r.demo as SocialPost["demo"]) ?? null,
    siteChanging: !!r.site_changing,
    checks: (r.checks as Check[]) ?? [],
    status: r.status as PostStatus,
    scheduledAt: iso(r.scheduled_at),
    copy: (r.copy as string | null) ?? null,
    copyNote: (r.copy_note as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    decidedBy: (r.decided_by as string | null) ?? null,
    decidedAt: iso(r.decided_at),
    publishedAt: iso(r.published_at),
    media: (r.media as SocialPost["media"]) ?? [],
  }
}

const SELECT = `
  select p.*, coalesce((
    select json_agg(json_build_object('name', m.name, 'contentType', m.content_type, 'size', m.size) order by m.name)
    from public.social_media m where m.post_id = p.id
  ), '[]'::json) as media
  from public.social_posts p`

export interface WeekSummary {
  week: string
  total: number
  toReview: number
  blocked: number
  approved: number
  published: number
  rejected: number
}

export async function listWeeks(limit = 26): Promise<WeekSummary[]> {
  const { rows } = await query(
    `select week, count(*)::int as total,
       count(*) filter (where status = 'needs-review')::int as to_review,
       count(*) filter (where status = 'blocked')::int as blocked,
       count(*) filter (where status = 'approved')::int as approved,
       count(*) filter (where status = 'published')::int as published,
       count(*) filter (where status = 'rejected')::int as rejected
     from public.social_posts group by week order by week desc limit $1`,
    [limit],
  )
  return rows.map((r) => ({
    week: day(r.week),
    total: r.total,
    toReview: r.to_review,
    blocked: r.blocked,
    approved: r.approved,
    published: r.published,
    rejected: r.rejected,
  }))
}

export async function listPosts(week: string): Promise<SocialPost[]> {
  const { rows } = await query(`${SELECT} where p.week = $1 order by p.scheduled_at nulls last, p.id`, [week])
  return rows.map(toPost)
}

export async function getPost(id: string): Promise<SocialPost | null> {
  const { rows } = await query(`${SELECT} where p.id = $1`, [id])
  return rows[0] ? toPost(rows[0]) : null
}

export interface PostChange {
  action?: PostAction
  captions?: Record<string, string>
  notes?: string
}

export type ChangeResult = { post: SocialPost; changed: string[] } | { error: string; status: number }

// One change from the back office: a decision, edited captions, or notes.
// Edited captions are checked again by the same rules as the generator's.
export async function changePost(id: string, change: PostChange, by: string): Promise<ChangeResult> {
  const post = await getPost(id)
  if (!post) return { error: "not_found", status: 404 }
  const changed: string[] = []
  let status = post.status
  let captions = post.captions
  let checks = post.checks

  if (change.captions) {
    const unknown = Object.keys(change.captions).filter((p) => !post.platforms.includes(p))
    if (unknown.length) return { error: "unknown_platform", status: 400 }
    captions = { ...post.captions, ...change.captions }
    checks = checkBrief({ ...post, captions })
    status = afterEdit(status, isBlocked(checks))
    changed.push("captions")
  }
  if (change.action) {
    const next = applyAction(status, change.action, isBlocked(checks))
    if ("error" in next) return { error: next.error, status: 409 }
    status = next.status
    changed.push(change.action)
  }
  if (change.notes !== undefined) changed.push("notes")

  const decided = change.action && change.action !== "reopen"
  const { rows } = await query(
    `update public.social_posts set
       captions = $2, checks = $3, status = $4,
       notes = coalesce($5, notes),
       decided_by = case when $6 then $7 when $4 in ('needs-review','blocked') then null else decided_by end,
       decided_at = case when $6 then now() when $4 in ('needs-review','blocked') then null else decided_at end,
       published_at = case when $4 = 'published' and published_at is null then now() when $4 <> 'published' then null else published_at end,
       updated_at = now()
     where id = $1 returning id`,
    [id, JSON.stringify(captions), JSON.stringify(checks), status, change.notes ?? null, !!decided, by],
  )
  if (!rows.length) return { error: "not_found", status: 404 }
  const updated = await getPost(id)
  return updated ? { post: updated, changed } : { error: "not_found", status: 404 }
}

export interface MediaFile {
  contentType: string
  size: number
  bytes: Buffer
}

// A post's image or video, whole or a byte range of it (a video player asks
// for ranges, and Safari will not play one without them).
export async function getMedia(postId: string, name: string, range?: { start: number; end: number }): Promise<MediaFile | null> {
  const { rows } = range
    ? await query(
        "select content_type, size, substring(bytes from $3::int for $4::int) as bytes from public.social_media where post_id = $1 and name = $2",
        [postId, name, range.start + 1, range.end - range.start + 1],
      )
    : await query("select content_type, size, bytes from public.social_media where post_id = $1 and name = $2", [postId, name])
  const r = rows[0]
  return r ? { contentType: r.content_type, size: r.size, bytes: r.bytes } : null
}

// A visit from a post's link. Counted per day, platform, post and page, and
// nothing else. Rows past 400 days go now and then.
export async function recordVisit(c: Campaign, path: string): Promise<void> {
  await query(
    `insert into public.social_visits (day, source, campaign, path, visits) values (current_date, $1, $2, $3, 1)
     on conflict (day, source, campaign, path) do update set visits = public.social_visits.visits + 1`,
    [c.source, c.campaign, path],
  )
  if (Math.random() < 0.01) await query("delete from public.social_visits where day < current_date - 400")
}

export interface VisitCount {
  campaign: string
  source: string
  visits: number
}

// Visits per post and platform since a day: the posts of a week, and the
// profile links ("bio").
export async function visitsSince(since: string, campaigns: string[]): Promise<VisitCount[]> {
  const { rows } = await query(
    `select campaign, source, sum(visits)::int as visits from public.social_visits
     where day >= $1 and (campaign = any($2) or campaign = 'bio') group by campaign, source order by visits desc`,
    [since, campaigns],
  )
  return rows.map((r) => ({ campaign: r.campaign, source: r.source, visits: r.visits }))
}

export interface LinkPost {
  id: string
  format: string
  hospital: SocialPost["hospital"]
  title: string
}

// What /links shows: the approved and published posts of the latest week that
// has started, newest first.
export async function postsForLinks(): Promise<LinkPost[]> {
  const { rows } = await query(
    `select id, format, hospital, slides from public.social_posts
     where status in ('approved','published') and week = (
       select max(week) from public.social_posts where status in ('approved','published') and week <= current_date
     ) order by scheduled_at desc nulls last`,
  )
  return rows.map((r) => ({
    id: r.id,
    format: r.format,
    hospital: r.hospital,
    title: ((r.slides as Slide[])?.[0]?.title as string) ?? r.id,
  }))
}
