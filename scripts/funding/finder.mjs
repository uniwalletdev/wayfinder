// The funding finder (docs/funding.md): ChatGPT searches the web worldwide for
// grants, accelerators and investors Findway could apply to, and what it
// finds goes into the back office's Funding page (/admin/funding), with a
// drafted application for the best one or two. It never applies for
// anything: the founder checks each draft and submits it on the funder's
// own site.
//
// Run by .github/workflows/funding-finder.yml every Monday, and when an owner
// presses Run now. Needs DATABASE_URL and OPENAI_API_KEY; OPENAI_MODEL picks
// the model.
//
//   node scripts/funding/finder.mjs [--note "text"] [--dry-run] [--answer-file answer.json]
//
// --dry-run saves nothing and prints what would be added. --answer-file reads
// ChatGPT's answer from a file instead of asking it (for testing).
import { register } from "node:module"
import { readFileSync, appendFileSync } from "node:fs"
import pg from "pg"

register(new URL("../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)
const SRC = new URL("../../src/lib/funding/", import.meta.url)
const F = await import(new URL("finder.ts", SRC).href)
const O = await import(new URL("opportunities.ts", SRC).href)
const P = await import(new URL("profile.ts", SRC).href)

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const value = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const dryRun = flag("--dry-run")
const answerFile = value("--answer-file")
const note = (value("--note") ?? process.env.NOTE ?? "").trim()

const log = (line = "") => {
  console.log(line)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)
}
const fail = (message) => {
  console.error(`::error::${message}`)
  log(`**Stopped:** ${message}`)
  process.exit(1)
}

const url = (process.env.DATABASE_URL || process.env.DATABASE_PUBLIC_URL || "").trim().replace(/^['"]+|['"]+$/g, "")
if (!url) fail("Add the DATABASE_URL repository secret (the same one the other workflows use).")
const key = (process.env.OPENAI_API_KEY ?? "").trim()
if (!key && !answerFile) fail("Add the OPENAI_API_KEY repository secret (the ChatGPT key the social workflows use).")
const model = (process.env.OPENAI_MODEL ?? "").trim() || F.DEFAULT_MODEL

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
await client.query(readFileSync(new URL("../../db/migrations/0013_funding.sql", import.meta.url), "utf8"))

const today = new Date().toISOString().slice(0, 10)
const own = Object.fromEntries((await client.query("select key, value from public.wf_funding_profile")).rows.map((r) => [r.key, r.value]))
const answers = P.profileAnswers(own)
const profile = P.PROFILE_FIELDS.map((f) => ({ question: f.label, answer: answers[f.key] ?? "" }))
const listed = (await client.query("select name, url from public.wf_funding_opportunities order by found_at desc limit 400")).rows

log(`### Funding finder, ${today}`)
log()
log(`Model: ${answerFile ? "answer from file" : model}. Facts answered: ${P.PROFILE_FIELDS.length - P.emptyCount(answers)} of ${P.PROFILE_FIELDS.length}. Already listed: ${listed.length}.`)

async function ask(structured) {
  const req = F.finderRequest(key, model, F.finderInstructions(today), F.finderInput(profile, listed, note), structured)
  let res
  try {
    res = await fetch(req.url, { ...req.init, signal: AbortSignal.timeout(15 * 60_000) })
  } catch (err) {
    return { error: `could not reach ChatGPT: ${err instanceof Error ? err.message : err}` }
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) return { error: `ChatGPT answered ${res.status}: ${body?.error?.message ?? "no message"}`, status: res.status }
  if (body.status && body.status !== "completed") return { error: `ChatGPT stopped early (${body.status}${body.incomplete_details?.reason ? `: ${body.incomplete_details.reason}` : ""})` }
  return { text: F.responseText(body) }
}

let text
if (answerFile) {
  text = readFileSync(answerFile, "utf8")
} else {
  let answer = await ask(true)
  // Some models refuse structured output alongside web search: ask again for plain JSON.
  if (answer.error && answer.status === 400) {
    log(`Structured answer refused (${answer.error}); asking for plain JSON.`)
    answer = await ask(false)
  }
  if (answer.error) {
    await client.end()
    fail(answer.error)
  }
  text = answer.text
}

const read = F.readFinderAnswer(text, listed.map((l) => l.url))
if (!read.ok) {
  await client.end()
  fail(read.problem)
}
const { kept, dropped } = F.dropPast(read.good, today)
const rejected = [...read.rejected, ...dropped.map((name) => ({ name, reason: "date already past" }))]

const added = []
const skipped = []
if (!dryRun) {
  for (const o of kept) {
    const { rowCount } = await client.query(
      `insert into public.wf_funding_opportunities (url_key, name, url, kind, amount, next_date, date_note, fit, why, draft, status, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'funding-finder')
       on conflict (url_key) do nothing`,
      [O.urlKey(o.url), o.name, o.url, o.kind, o.amount, o.nextDate, o.dateNote, o.fit, o.why, o.draft, O.initialStatus(o)]
    )
    ;(rowCount ? added : skipped).push(o.name)
  }
  try {
    await client.query("insert into public.backoffice_audit (actor_id, actor_email, action, target, detail) values ('funding-finder', null, 'funding.finder_run', null, $1)", [
      JSON.stringify({ added: added.length, skipped: skipped.length, rejected: rejected.length, names: added, via: "chatgpt", model: answerFile ? "file" : model, regions: read.regions }),
    ])
  } catch (err) {
    console.warn("Could not record the run in the audit log:", err instanceof Error ? err.message : err)
  }
}
await client.end()

log()
log(dryRun ? `Would add ${kept.length}:` : `Added ${added.length}${skipped.length ? `, ${skipped.length} already listed` : ""}:`)
for (const o of dryRun ? kept : kept.filter((k) => added.includes(k.name))) {
  log(`- ${o.name} (${O.KIND_LABELS[o.kind]}${o.fit ? `, fit ${o.fit}/5` : ""}${o.nextDate ? `, ${o.dateNote || "date"} ${o.nextDate}` : ""})${o.draft ? " — draft ready" : ""}`)
}
if (rejected.length) {
  log()
  log("Left out:")
  for (const r of rejected) log(`- ${r.name}: ${r.reason}`)
}
if (read.regions.length) log(`\nRegions covered: ${read.regions.join(", ")}`)
if (read.summary) log(`\n${read.summary}`)
