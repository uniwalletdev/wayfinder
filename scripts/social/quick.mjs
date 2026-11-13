// One post for today, outside the weekly drafts: the day's talk about AI, as a
// carousel, approved and timed so automatic posting sends it.
//
//   node scripts/social/quick.mjs --date 2026-11-13 --time 13:00
//   DATABASE_URL=… node scripts/social/publish.mjs --keep-others content/social/quick
//
// It goes out only if it passes the same checks as every draft (a post with a
// blocking check stays blocked), to the platforms connected in Settings, when
// the posting mode there is auto or autopilot.
import { register, createRequire } from "node:module"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

register("../lib-test/ts-hooks.mjs", import.meta.url)

const { values: args } = parseArgs({
  options: {
    date: { type: "string" },
    time: { type: "string", default: "13:00" },
    site: { type: "string" },
    out: { type: "string", default: "content/social/quick" },
  },
})
const date = args.date ?? new Date().toISOString().slice(0, 10)
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(args.time)) {
  console.error("--date YYYY-MM-DD and --time HH:MM (London time)")
  process.exit(1)
}
const d = new Date(`${date}T00:00:00Z`)
d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
const week = d.toISOString().slice(0, 10)
const siteUrl = args.site ?? process.env.NEXT_PUBLIC_SITE_URL ?? "https://findway.ai"

const { SEED_VENUES } = await import("../../src/lib/venues/index.ts")
const { hospitalsForSocial, aiTalkBrief } = await import("./lib/briefs.mjs")
const page = hospitalsForSocial(SEED_VENUES).find((p) => p.tier === "verified")
const brief = aiTalkBrief(page, { week, siteUrl, variant: `ai-talk-${date}` })
if (!brief) throw new Error("No place to ask about")
brief.week = week
brief.when = { date, time: args.time, timezone: "Europe/London" }
brief.approve = !brief.checks.some((c) => c.level === "block")

const dir = join(resolve(args.out), brief.id)
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const { chromium } = createRequire(import.meta.url)("playwright")
const browser = await chromium.launch()
try {
  const R = await import("./lib/render.mjs")
  brief.media = { slides: (await R.renderSlides(browser, brief, dir)).map((f) => join(dir, f)) }
} finally {
  await browser.close()
}
for (const p of brief.platforms) writeFileSync(join(dir, `caption-${p}.txt`), brief.captions[p] + "\n")
writeFileSync(join(dir, "post.json"), JSON.stringify(brief, null, 2) + "\n")
console.log(`${brief.id}: ${brief.when.date} ${brief.when.time} London, ${brief.platforms.join(", ")}, ${brief.approve ? "approved" : "BLOCKED"}`)
for (const c of brief.checks) console.log(`  ${c.level}: ${c.message ?? c.rule ?? JSON.stringify(c)}`)
