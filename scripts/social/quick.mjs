// One post for a given day, outside the weekly drafts, approved and timed so
// automatic posting sends it:
//
//   carousel  the day's talk about AI (Instagram, Facebook, LinkedIn)
//   video     a news-day video: your headline on the day's topic, "your
//             appointment didn't move", a real walk in the app, the end card
//             (TikTok, Instagram Reels, YouTube Shorts, Facebook)
//   daily     the same video, with the story chosen for you: Claude picks at
//             most one of the day's headlines (or ChatGPT, with OPENAI_API_KEY) that touches getting to an
//             appointment (lib/news.mjs), otherwise an everyday moment in turn.
//             It waits in the back office for a person to approve it.
//
//   node scripts/social/quick.mjs --date 2026-11-13 --time 13:00
//   node scripts/social/quick.mjs --format video --headline "Email down?" --sub "And your appointment letter is in there." --picture inbox --app https://www.findway.ai
//   DATABASE_URL=… node scripts/social/publish.mjs --keep-others content/social/quick
//
// It goes out only if it passes the same checks as every draft (a post with a
// blocking check stays blocked), to the platforms connected in Settings, when
// the posting mode there is auto or autopilot, or on Post now.
import { register, createRequire } from "node:module"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

register("../lib-test/ts-hooks.mjs", import.meta.url)

const { values: args } = parseArgs({
  options: {
    format: { type: "string", default: "carousel" },
    date: { type: "string" },
    time: { type: "string", default: "13:00" },
    headline: { type: "string", default: "" },
    sub: { type: "string", default: "" },
    chip: { type: "string", default: "Today" },
    picture: { type: "string", default: "none" },
    image: { type: "string", default: "" },
    site: { type: "string" },
    app: { type: "string" },
    out: { type: "string", default: "content/social/quick" },
  },
})
// Today in London; or, with no date given and today's time already gone (a
// scheduled run GitHub started hours late), the next day, skipping Sunday for
// anything but the verse, so a post never arrives already missed.
function defaultDate(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  const d = new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00Z`)
  const gone = /^\d{2}:\d{2}$/.test(args.time) && `${parts.hour}:${parts.minute}` > args.time
  if (gone) {
    d.setUTCDate(d.getUTCDate() + 1)
    if (args.format !== "verse" && d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1)
    console.log(`Today's ${args.time} has passed in London: the post is for ${d.toISOString().slice(0, 10)}`)
  }
  return d.toISOString().slice(0, 10)
}
const date = args.date || defaultDate()
const fail = (m) => {
  console.error(m)
  process.exit(1)
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(args.time)) fail("--date YYYY-MM-DD and --time HH:MM (London time)")
if (!["carousel", "video", "daily", "verse", "image"].includes(args.format)) fail("--format carousel, video, daily, verse or image")
if (args.format === "image" && !args.image) fail("An image post needs --image, a PNG or JPEG in the repository (e.g. scripts/social/assets/…)")
if (args.format === "video" && !args.headline.trim()) fail("A video needs --headline, the day's topic in a few words (e.g. \"Email down?\")")
if (!["none", "inbox"].includes(args.picture)) fail("--picture none or inbox")
// No advert on Sunday: the daily story rests, and a quick post for a Sunday
// is refused. The Sunday verse is the exception.
if (args.format !== "verse" && new Date(`${date}T12:00:00Z`).getUTCDay() === 0) {
  console.log(`${date} is a Sunday: no post`)
  process.exit(0)
}
const d = new Date(`${date}T00:00:00Z`)
d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
const week = d.toISOString().slice(0, 10)
const siteUrl = args.site ?? process.env.NEXT_PUBLIC_SITE_URL ?? "https://findway.ai"
const appUrl = args.app ?? process.env.APP_URL ?? siteUrl

const { SEED_VENUES } = await import("../../src/lib/venues/index.ts")
const B = await import("./lib/briefs.mjs")
const pages = B.hospitalsForSocial(SEED_VENUES)
const variant = `${{ video: "news", daily: "daily", carousel: "ai-talk", image: "image" }[args.format]}-${date}`
let brief = null
let page = null
let story = null
if (args.format === "verse") {
  const { verseBrief } = await import("./lib/verses.mjs")
  brief = verseBrief({ week })
}
if (args.format === "daily") {
  const N = await import("./lib/news.mjs")
  const provider = N.storyProvider()
  if (provider) {
    const headlines = await N.fetchHeadlines()
    const openai = provider === "openai" ? { key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL || N.OPENAI_MODEL } : undefined
    console.log(`Reading the headlines with ${provider === "openai" ? `ChatGPT (${openai.model})` : "Claude"}`)
    const picked = await N.pickStory(headlines, { date, openai })
    console.log(`${headlines.length} headlines, ${N.usable(headlines).length} usable: ${picked.story ? `"${picked.story.headline}" from "${picked.story.source.title}"` : picked.reason}`)
    story = picked.story
  } else console.log("No ANTHROPIC_API_KEY or OPENAI_API_KEY: an everyday story, not the news")
  story ??= N.evergreenStory(date)
  args.headline = story.headline
  args.sub = story.sub
  args.chip = story.chip
  args.picture = story.picture
}
if (args.format === "video" || args.format === "daily") {
  // A different verified hospital as the days go by.
  const verified = pages.filter((p) => p.tier === "verified")
  const n = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)
  for (let i = 0; i < verified.length && !brief; i++) {
    page = verified[(n + i) % verified.length]
    brief = B.newsVideoBrief(
      page,
      { week, siteUrl, variant },
      {
        headline: args.headline.trim(),
        sub: args.sub.trim(),
        chip: args.chip.trim() || "Today",
        picture: args.picture,
        ...(story ? { card: story.card, endChip: story.kind === "news" ? undefined : "Find your way, free", source: story.source } : {}),
      },
    )
  }
} else if (args.format === "image") {
  if (!existsSync(args.image)) fail(`No image at ${args.image}`)
  brief = B.promoBrief({ week, siteUrl, variant }, { headline: args.headline.trim() || undefined, image: args.image })
} else if (args.format === "carousel") {
  page = pages.find((p) => p.tier === "verified")
  brief = B.aiTalkBrief(page, { week, siteUrl, variant })
}
if (!brief) fail("No hospital to show")
brief.week = week
// The verse keeps its Sunday 10:00; the others go at the day and time asked.
if (brief.format !== "sunday-verse") brief.when = { date, time: args.time, timezone: "Europe/London" }
// A daily story and a Sunday verse wait for a person; a quick post someone
// asked for is approved.
brief.approve = !["daily", "verse"].includes(args.format) && !brief.checks.some((c) => c.level === "block")

const dir = join(resolve(args.out), brief.id)
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const { chromium } = createRequire(import.meta.url)("playwright")
const browser = await chromium.launch()
try {
  if (brief.format === "promo") {
    // As given, and as a JPEG for Instagram (high quality, within its 8 MB).
    const { execFileSync } = await import("node:child_process")
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", resolve(brief.image), join(dir, "slide-1.png")])
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", resolve(brief.image), "-q:v", "2", join(dir, "slide-1.jpg")])
    brief.media = { slides: [join(dir, "slide-1.png")] }
  } else if (brief.format === "sunday-verse") {
    const { renderVerse } = await import("./lib/verses.mjs")
    brief.media = { slides: (await renderVerse(browser, brief, dir)).map((f) => join(dir, f)) }
  } else if (brief.format === "news-video") {
    const S = await import("./lib/story.mjs")
    const V = await import("./lib/record.mjs")
    if (!V.hasFfmpeg()) fail("The video needs ffmpeg")
    await S.renderStoryCards(browser, S.storyCards(brief.story), dir)
    process.stdout.write(`recording ${brief.demo.from} → ${brief.demo.to} at ${brief.hospital.name} from ${appUrl}… `)
    const rec = await V.recordWalk(browser, { appUrl, demo: brief.demo, start: B.startingPoint(page.venue), dir })
    if (!rec.walk) fail(`failed: ${rec.problems.join("; ")}`)
    console.log("done")
    const made = await S.makeStoryVideo({ dir, walk: rec.walk, story: brief.story })
    brief.media = { video: made.video }
    rmSync(rec.tmp, { recursive: true, force: true })
    for (const n of made.ai.notes) console.log(`  ${n}`)
    if (made.ai.scene || made.ai.music) console.log(`  AI: ${[made.ai.scene && "opening scene (Seedance)", made.ai.music && "music (ElevenLabs)"].filter(Boolean).join(", ")}, directions by ${made.ai.by === "chatgpt" ? "ChatGPT" : "the written set"}`)
    // A real-looking AI scene: a person looks at it first, and TikTok and
    // YouTube are told it is AI-made (src/lib/social/platforms).
    if (made.ai.scene) {
      brief.checks.push({
        level: "warn",
        id: "ai-made",
        where: "video",
        why: "The opening scene was made by AI (Seedance). Check it looks right and shows no readable signs, logos or real hospital. TikTok and YouTube are told it is AI-made.",
      })
      brief.approve = false
    }
    // The hook and end cards as the post's images, as a demo's are.
    const { renameSync } = await import("node:fs")
    renameSync(join(dir, "hook.png"), join(dir, "card-1.png"))
    renameSync(join(dir, "end.png"), join(dir, "card-2.png"))
    for (const n of ["calm.png", "walkbg.png", "bezel.png", "hookover.png"]) rmSync(join(dir, n), { force: true })
    brief.media.slides = [join(dir, "card-1.png"), join(dir, "card-2.png")]
  } else {
    const R = await import("./lib/render.mjs")
    brief.media = { slides: (await R.renderSlides(browser, brief, dir)).map((f) => join(dir, f)) }
  }
} finally {
  await browser.close()
}
for (const p of brief.platforms) writeFileSync(join(dir, `caption-${p}.txt`), brief.captions[p] + "\n")
writeFileSync(join(dir, "post.json"), JSON.stringify(brief, null, 2) + "\n")
console.log(`${brief.id}: ${brief.when.date} ${brief.when.time} London, ${brief.platforms.join(", ")}, ${brief.approve ? "approved" : brief.checks.some((c) => c.level === "block") ? "BLOCKED" : "waiting for review"}`)
for (const c of brief.checks) console.log(`  ${c.level}: ${c.id}: ${c.why}`)
