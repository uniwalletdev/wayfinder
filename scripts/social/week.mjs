// A week of social drafts for Findway, ready to review:
//
//   npm run social:week                       next week, images + videos
//   npm run social:week -- --week 2026-11-09  a given week (its Monday)
//   npm run social:week -- --no-video         skip the demo recordings
//   npm run social:week -- --ai               Claude rewrites the captions
//
// Writes content/social/<week>/: a folder per post (post.json, the slides or
// video, a caption file per platform), review.html to approve them, and
// schedule.csv for the scheduler. Nothing is posted.
//
// Options:
//   --site URL     the site the posts link to (default NEXT_PUBLIC_SITE_URL, else https://findway.ai)
//   --app URL      the running app the demos are recorded from (default APP_URL, else http://localhost:3000)
//   --ai-video     add the ChatGPT demo (public/review) as a Reel, Short and TikTok
//   --whats-new    add a "What's new in Findway" post, with screenshots of the app taken from --app
//   --include-unchecked   allow hospitals whose maps have not been checked by eye (their posts are blocked until checked)
//   --out DIR      where to write (default content/social)
import { register, createRequire } from "node:module"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

register("../lib-test/ts-hooks.mjs", import.meta.url)

const { values: args } = parseArgs({
  options: {
    week: { type: "string" },
    site: { type: "string" },
    app: { type: "string" },
    out: { type: "string", default: "content/social" },
    ai: { type: "boolean", default: false },
    "no-video": { type: "boolean", default: false },
    "no-images": { type: "boolean", default: false },
    "include-unchecked": { type: "boolean", default: false },
    "whats-new": { type: "boolean", default: false },
    "ai-video": { type: "boolean", default: false },
  },
})

function nextMonday(from = new Date()) {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()))
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7))
  return d.toISOString().slice(0, 10)
}

const week = args.week ?? nextMonday()
if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || new Date(`${week}T00:00:00Z`).getUTCDay() !== 1) {
  console.error(`--week must be a Monday as YYYY-MM-DD (got ${week})`)
  process.exit(1)
}
const siteUrl = args.site ?? process.env.NEXT_PUBLIC_SITE_URL ?? "https://findway.ai"
const appUrl = args.app ?? process.env.APP_URL ?? "http://localhost:3000"
const root = resolve(args.out)
const dir = join(root, week)

const { SEED_VENUES } = await import("../../src/lib/venues/index.ts")
const { weekOfBriefs, hospitalsForSocial, startingPoint } = await import("./lib/briefs.mjs")
const { scheduleWeek, scheduleCsv } = await import("./lib/schedule.mjs")
const { reviewHtml } = await import("./lib/review.mjs")
const { verseBrief, renderVerse } = await import("./lib/verses.mjs")

// The week's posts, and on Sunday no advert: the Sunday verse.
let briefs = scheduleWeek([...weekOfBriefs(SEED_VENUES, { week, siteUrl, includeUnchecked: args["include-unchecked"], whatsNew: args["whats-new"], aiVideo: args["ai-video"] }), verseBrief({ week })], week).sort((a, b) =>
  `${a.when.date} ${a.when.time}`.localeCompare(`${b.when.date} ${b.when.time}`),
)
console.log(`Week of ${week}: ${briefs.length} drafts, linking to ${siteUrl}`)

if (args.ai) {
  const { rewriteCaptions, MODEL } = await import("./lib/copy.mjs")
  console.log(`Rewriting captions with ${MODEL}…`)
  briefs = await Promise.all(
    briefs.map(async (b) => {
      // The verse is quoted as written, never rewritten.
      if (b.status === "blocked" || b.format === "sunday-verse") return b
      const r = await rewriteCaptions(b)
      if (!r.ok) return { ...b, copy: "template", copyNote: `Claude rewrite not used: ${r.reason}` }
      return { ...b, captions: r.captions, templateCaptions: b.captions, checks: r.checks, copy: "claude" }
    }),
  )
}

rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })

const wantImages = !args["no-images"]
const wantVideo = !args["no-video"]
let browser = null
if (wantImages || wantVideo) {
  try {
    const { chromium } = createRequire(import.meta.url)("playwright")
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  } catch (e) {
    console.warn(`No browser (${e.message.split("\n")[0]}): writing text only. Install with: npm i --no-save playwright && npx playwright install chromium`)
  }
}

const problems = []
try {
  const R = browser ? await import("./lib/render.mjs") : null
  const V = browser && wantVideo ? await import("./lib/record.mjs") : null
  const ffmpeg = V?.hasFfmpeg()
  if (V && !ffmpeg) problems.push("ffmpeg not found: demo videos skipped (install ffmpeg to make them)")
  // The app answers the first visit to a page slowly in development; check
  // it is there before recording three walks against it.
  let appUp = false
  const needScreens = !!R && briefs.some((b) => b.format === "whats-new")
  if ((V && ffmpeg) || needScreens) {
    appUp = await fetch(new URL("/navigate", appUrl), { signal: AbortSignal.timeout(120_000) })
      .then((r) => r.ok)
      .catch(() => false)
    if (!appUp) problems.push(`the app is not answering at ${appUrl}: demo videos and app screenshots skipped (start it with npm run dev, or pass --app)`)
  }

  for (const b of briefs) {
    const postDir = join(dir, b.id)
    mkdirSync(postDir, { recursive: true })
    b.media = {}
    // "What's new" shows the app itself: without its screenshots there is no post.
    if (b.format === "whats-new") {
      const S = R && appUp ? await import("./lib/screens.mjs") : null
      const shots = S ? await S.captureScreens(browser, { appUrl, dir: postDir, ...b.screens }) : { screens: {}, problems: ["the app could not be reached"] }
      const missing = b.slides.filter((s) => s.kind === "screen" && !Object.values(shots.screens).includes(s.image))
      if (missing.length) {
        problems.push(`${b.id}: left out, its screenshots could not be taken (${[...shots.problems, ...missing.map((s) => s.image)].join("; ")})`)
        b.dropped = true
        rmSync(postDir, { recursive: true, force: true })
        continue
      }
    }
    // The ChatGPT demo: its cards around the existing recording.
    if (b.format === "ai-video") {
      const VV = await import("./lib/record.mjs")
      if (!R || !VV.hasFfmpeg()) {
        problems.push(`${b.id}: left out, it needs a browser and ffmpeg`)
        b.dropped = true
        rmSync(postDir, { recursive: true, force: true })
        continue
      }
      const [title, end] = await R.renderSlides(browser, b, postDir, { size: R.VERTICAL, prefix: "card" })
      b.media.slides = [join(postDir, title), join(postDir, end)]
      try {
        b.media.video = await VV.makeClipVideo({ dir: postDir, titleCard: title, clip: b.clip, endCard: end, topic: b.title ?? b.hook })
      } catch (err) {
        problems.push(`${b.id}: left out, ${err instanceof Error ? err.message : "the video failed"}`)
        b.dropped = true
        rmSync(postDir, { recursive: true, force: true })
        continue
      }
    }
    if (b.format === "sunday-verse") {
      if (R) b.media.slides = (await renderVerse(browser, b, postDir)).map((f) => join(postDir, f))
    } else if (R && wantImages && b.format !== "demo" && b.format !== "ai-video") {
      b.media.slides = (await R.renderSlides(browser, b, postDir)).map((f) => join(postDir, f))
    }
    if (R && b.format === "demo") {
      const [title, end] = await R.renderSlides(browser, b, postDir, { size: R.VERTICAL, prefix: "card" })
      b.media.slides = [join(postDir, title), join(postDir, end)]
      if (appUp && V && ffmpeg) {
        const page = hospitalsForSocial(SEED_VENUES, { includeUnchecked: true }).find((p) => p.venue.id === b.hospital.id)
        process.stdout.write(`  recording ${b.demo.from} → ${b.demo.to} at ${b.hospital.name}… `)
        const rec = await V.recordWalk(browser, { appUrl, demo: b.demo, start: startingPoint(page.venue), dir: postDir })
        if (rec.walk) {
          b.media.video = await V.makeVideo({ dir: postDir, titleCard: title, walk: rec.walk, endCard: end, topic: b.title ?? b.hook })
          rmSync(rec.tmp, { recursive: true, force: true })
          console.log("done")
        } else console.log("failed")
        for (const p of rec.problems) problems.push(`${b.id}: ${p}`)
      }
    }
    for (const p of b.platforms) writeFileSync(join(postDir, `caption-${p}.txt`), b.captions[p] + "\n")
    writeFileSync(join(postDir, "post.json"), JSON.stringify(b, null, 2) + "\n")
  }
} finally {
  await browser?.close()
}

briefs = briefs.filter((b) => !b.dropped)
writeFileSync(join(dir, "review.html"), reviewHtml(briefs, { week, dir }))
writeFileSync(join(dir, "schedule.csv"), scheduleCsv(briefs, dir))

for (const b of briefs) {
  const flags = b.checks.filter((c) => c.level !== "warn").length ? "BLOCKED" : `${b.checks.length} note${b.checks.length === 1 ? "" : "s"}`
  console.log(`  ${b.when.date} ${b.when.time}  ${b.id.padEnd(62)} ${flags}${b.media?.video ? "  [video]" : b.media?.slides?.length ? `  [${b.media.slides.length} images]` : ""}`)
}
for (const p of problems) console.warn(`warning: ${p}`)
console.log(`\nReview: ${join(dir, "review.html")}\nSchedule: ${join(dir, "schedule.csv")}`)
