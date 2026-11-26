// Puts a week of drafts from week.mjs into the shared database, where the
// back office (/admin/social) shows them for review.
//
// A post someone has already decided on (approved, rejected, published) is
// left exactly as it is, media and all: drafting the same week again never
// undoes a decision. Undecided drafts are replaced, and undecided drafts of
// that week the new run did not make are removed.
//
// Run: DATABASE_URL=postgres://… node scripts/social/publish.mjs content/social/2026-11-09
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, join } from "node:path"
import pg from "pg"

// --keep-others: a one-off post (quick.mjs) joins its week without
// removing that week's other drafts.
const keepOthers = process.argv.includes("--keep-others")
const dir = process.argv.slice(2).find((a) => !a.startsWith("--"))
if (!dir || !existsSync(dir)) {
  console.error("Usage: node scripts/social/publish.mjs [--keep-others] content/social/<week>")
  process.exit(1)
}
const week = basename(dir)
const url = (process.env.DATABASE_URL || process.env.DATABASE_PUBLIC_URL || "").trim().replace(/^['"]+|['"]+$/g, "")
if (!url) {
  console.log("DATABASE_URL is not set; nothing published")
  process.exit(0)
}
// The same TLS rule as src/lib/db.ts: remote hosts need it, local and private
// hosts refuse it.
const host = (() => {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
})()
const local = ["localhost", "127.0.0.1", "::1"].includes(host) || host.endsWith(".railway.internal") || /sslmode=disable/.test(url)
const client = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } })
await client.connect()
await client.query(readFileSync(new URL("../../db/migrations/0010_social.sql", import.meta.url), "utf8"))

const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4" }
const MEDIA = /^(slide-\d+|card-\d+)\.png$|^slide-\d+\.jpg$|^video\.mp4$/
const DECIDED = new Set(["approved", "rejected", "published"])

const posts = readdirSync(dir)
  .filter((f) => existsSync(join(dir, f, "post.json")))
  .map((f) => ({ folder: join(dir, f), post: JSON.parse(readFileSync(join(dir, f, "post.json"), "utf8")) }))

let added = 0
let replaced = 0
let kept = 0
try {
  await client.query("begin")
  const { rows: existing } = await client.query("select id, status from public.social_posts where id = any($1) or week = $2::date", [
    posts.map((x) => x.post.id),
    keepOthers ? null : week,
  ])
  const status = new Map(existing.map((r) => [r.id, r.status]))

  for (const { folder, post: p } of posts) {
    if (DECIDED.has(status.get(p.id))) {
      kept++
      continue
    }
    if (status.has(p.id)) replaced++
    else added++
    await client.query(
      `insert into public.social_posts
         (id, week, format, audience, hospital, platforms, body, captions, template_captions, links, hashtags, slides, facts, script, demo,
          site_changing, checks, status, scheduled_at, copy, copy_note, decided_by, decided_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
               ($19::date + $20::time) at time zone 'Europe/London', $21, $22, $23, case when $23::text is null then null else now() end, now())
       on conflict (id) do update set
         format = excluded.format, audience = excluded.audience, hospital = excluded.hospital, platforms = excluded.platforms,
         body = excluded.body, captions = excluded.captions, template_captions = excluded.template_captions, links = excluded.links,
         hashtags = excluded.hashtags, slides = excluded.slides, facts = excluded.facts, script = excluded.script, demo = excluded.demo,
         site_changing = excluded.site_changing, checks = excluded.checks, status = excluded.status, scheduled_at = excluded.scheduled_at,
         copy = excluded.copy, copy_note = excluded.copy_note, decided_by = excluded.decided_by, decided_at = excluded.decided_at, updated_at = now()`,
      [
        p.id,
        p.week ?? week,
        p.format,
        p.audience,
        p.hospital ? JSON.stringify(p.hospital) : null,
        p.platforms,
        p.body ?? "",
        JSON.stringify(p.captions),
        p.templateCaptions ? JSON.stringify(p.templateCaptions) : null,
        JSON.stringify(p.links),
        JSON.stringify(p.hashtags ?? []),
        JSON.stringify(p.slides ?? []),
        JSON.stringify(p.facts ?? []),
        p.script ? JSON.stringify(p.script) : null,
        p.demo ? JSON.stringify(p.demo) : null,
        !!p.siteChanging,
        JSON.stringify(p.checks ?? []),
        // A one-off post approved when it was made (quick.mjs), if nothing blocks it.
        p.status === "blocked" ? "blocked" : p.approve ? "approved" : "needs-review",
        p.when.date,
        p.when.time,
        p.copy ?? null,
        p.copyNote ?? null,
        p.status !== "blocked" && p.approve ? "Quick post" : null,
      ],
    )
    await client.query("delete from public.social_media where post_id = $1", [p.id])
    for (const name of readdirSync(folder).filter((f) => MEDIA.test(f))) {
      const file = join(folder, name)
      const bytes = readFileSync(file)
      await client.query("insert into public.social_media (post_id, name, content_type, size, bytes) values ($1, $2, $3, $4, $5)", [
        p.id,
        name,
        TYPES[name.slice(name.lastIndexOf("."))],
        statSync(file).size,
        bytes,
      ])
    }
  }

  const made = posts.map((x) => x.post.id)
  const { rowCount: removed } = keepOthers
    ? { rowCount: 0 }
    : await client.query("delete from public.social_posts where week = $1 and status in ('needs-review','blocked') and not (id = any($2))", [week, made])
  await client.query("commit")
  console.log(`${keepOthers ? "Posts" : `Week of ${week}`}: ${added} added, ${replaced} replaced, ${kept} kept (already decided), ${removed} old drafts removed`)
} catch (err) {
  await client.query("rollback").catch(() => {})
  throw err
} finally {
  await client.end()
}
