// Checks the social drafts (scripts/social/lib): which hospitals may appear,
// that every post says only what the map holds and carries its source, that
// the rules stop the claims a healthcare brand must not make, and that the
// week's schedule and the Claude rewrite keep to them.
//
// Run: node scripts/social/test/briefs.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("../../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)

const { SEED_VENUES } = await import(fileURLToPath(new URL("../../../src/lib/venues/index.ts", import.meta.url)))
const B = await import("../lib/briefs.mjs")
const { checkBrief } = await import(fileURLToPath(new URL("../../../src/lib/social/checks.ts", import.meta.url)))
// Whether Findway is listed in ChatGPT's apps decides what the posts say about it.
const { CHATGPT_APP_URL } = await import(fileURLToPath(new URL("../../../src/lib/store-links.ts", import.meta.url)))
const { scheduleWeek, scheduleCsv } = await import("../lib/schedule.mjs")
const { rewriteCaptions } = await import("../lib/copy.mjs")
const { group, check, report } = await import("../../nhs/test/harness.mjs")

const SITE = "https://findway.ai"
const WEEK = "2026-11-09"
const venue = (id) => SEED_VENUES.find((v) => v.id === id)
const week = (w = WEEK) => B.weekOfBriefs(SEED_VENUES, { week: w, siteUrl: SITE })
const briefs = week()
const blocksAi = (text) => checkBrief({ ...briefs.find((b) => b.format === "ask-ai"), body: text, captions: {} }).some((c) => c.id === "ai-endorsement")
const allText = (b) => [b.body, ...Object.values(b.captions), ...b.slides.flatMap((s) => [s.eyebrow, s.title, s.sub]), ...(b.script ?? [])].filter(Boolean).join("\n")

group("which hospitals may appear")
check("GOSH is verified", B.hospitalTier(venue("gosh")) === "verified")
check("a hand-drawn venue is hand-built", B.hospitalTier(venue("qeh-woolwich")) === "hand-built")
const generated = SEED_VENUES.find((v) => /not been checked by eye/.test(v.accessibility?.notes ?? ""))
check("a generated venue placed automatically is unchecked", generated && B.hospitalTier(generated) === "unchecked")
const eligible = B.hospitalsForSocial(SEED_VENUES)
check("unchecked hospitals are left out by default", eligible.length > 0 && eligible.every((p) => p.tier !== "unchecked"))
check("verified hospitals come first", eligible[0].tier === "verified")
check("--include-unchecked lets them in", B.hospitalsForSocial(SEED_VENUES, { includeUnchecked: true }).some((p) => p.tier === "unchecked"))
check("a site being rebuilt is flagged", B.siteIsChanging(venue("st-marys-paddington")))

group("a week of drafts")
const count = (f) => briefs.filter((b) => b.format === f).length
check("10 drafts", briefs.length === 10, `${briefs.length}`)
check("3 demos, 1 where-is, a quiz or a first-visit guide, 1 step-free, 1 ask-ai, 2 for hospitals",
  count("demo") === 3 && count("where-is") === 1 && count("first-visit") + count("quiz") === 1 && count("step-free") === 1 && count("ask-ai") === 1 && count("map-next") === 1 && count("for-hospitals") === 2)
const formatsOf = (w) => week(w).map((b) => b.format)
check("the quiz and the first-visit guide take turns", formatsOf("2026-11-09").includes("quiz") !== formatsOf("2026-11-16").includes("quiz"))
check("no What's new post unless asked for", !briefs.some((b) => b.format === "whats-new") && B.weekOfBriefs(SEED_VENUES, { week: WEEK, siteUrl: SITE, whatsNew: true }).some((b) => b.format === "whats-new"))
check("ids are unique", new Set(briefs.map((b) => b.id)).size === briefs.length)
check("nothing is blocked", briefs.every((b) => b.status === "needs-review"), briefs.filter((b) => b.status === "blocked").map((b) => b.id).join(", "))
check("no draft is marked approved", briefs.every((b) => b.status !== "approved"))
check("every fact has a source", briefs.every((b) => b.facts.length && b.facts.every((f) => f.source)))
check("no unchecked hospital", briefs.every((b) => b.hospital?.tier !== "unchecked"))
check("the same week gives the same drafts", JSON.stringify(week()) === JSON.stringify(briefs))
const demosOf = (w) => week(w).filter((b) => b.format === "demo").map((b) => b.hospital.id)
check("next week's demos are other hospitals", demosOf("2026-11-16").every((id) => !demosOf(WEEK).includes(id)))
check("every post about getting somewhere tells people to follow the signs", briefs.filter((b) => b.audience === "visitors" && b.format !== "map-next").every((b) => /follow the hospital's signs/i.test(b.body)))

group("what posts say about places")
for (const b of briefs) {
  for (const s of b.slides.filter((s) => s.kind === "place")) {
    const w = venue(b.hospital.id).waypoints.find((x) => x.name === s.title)
    check(`${b.id}: "${s.title}" is a place on the map`, !!w)
  }
}
check("no emergency or sensitive place is featured", briefs.every((b) => !/\b(A&E|emergency|mortuary|bereavement|delivery suite|intensive care)\b/i.test(b.slides.map((s) => s.title).join(" ") + (b.demo?.to ?? ""))))
check("A&E counts as sensitive", B.isSensitive({ name: "Emergency Department (A&E)" }) && B.isSensitive({ name: "Eye A&E department" }))
check("a pharmacy does not", !B.isSensitive({ name: "Pharmacy" }))
const gosh = venue("gosh")
const start = B.startingPoint(gosh)
check("GOSH demos start at the main entrance", /main entrance/i.test(start.waypoint.name))
const to = B.demoDestination(gosh, start)
check("GOSH demo goes somewhere everyday, with a plain name", to && !B.isSensitive(to) && !/[\/;]/.test(to.name), to?.name)
check("demo links are what a poster's QR carries", briefs.filter((b) => b.format === "demo").every((b) => /^\/navigate\?venue=[^&]+&to=[^&]+&floor=-?\d+&lat=[-\d.]+&lng=[-\d.]+$/.test(b.demo.url)))
check("step-free posts quote the hospital's own notes", briefs.filter((b) => b.format === "step-free").every((b) => b.facts.some((f) => f.source.field === "accessibility.notes")))
check("step-free is never drafted for an unchecked map", B.stepFreeBrief({ venue: generated, slug: "x", tier: "unchecked" }, { siteUrl: SITE, week: WEEK }) === null)

group("Findway in AI assistants")
const ai = briefs.find((b) => b.format === "ask-ai")
const chat = ai.slides.find((s) => s.kind === "chat")
check("asks about a real place at a real hospital", /^Where is .+ at .+\?$/.test(chat.title) && !!venue(ai.hospital.id).waypoints.find((w) => chat.title.startsWith(`Where is ${w.name} at `)))
check("from a checked map", ai.hospital.tier !== "unchecked")
check("the answer is the map's own words", ai.facts.some((f) => f.source.waypoint && chat.sub.startsWith(f.text)))
check("links to the page that shows how", new URL(ai.links.linkedin).pathname === "/ai")
check(
  CHATGPT_APP_URL ? "says to search for Findway in ChatGPT's apps now it is listed" : "says ChatGPT is in review while it is not listed",
  CHATGPT_APP_URL
    ? /search for Findway in the apps/.test(ai.body) && !/in review/.test(ai.body)
    : /in review for ChatGPT's app directory/.test(ai.body) && !/search for Findway in the apps/.test(ai.body)
)
check("names both assistants", /ChatGPT/.test(ai.body) && /Claude/.test(ai.body))
check("an OpenAI endorsement is blocked", blocksAi("Approved by OpenAI") && blocksAi("The official ChatGPT app for hospitals") && blocksAi("An Anthropic partner"))
check("naming the assistants is fine", !checkBrief({ ...ai, body: "Ask ChatGPT or Claude the way", captions: {} }).some((c) => c.level === "block"))

group("quiz")
const quiz = briefs.find((b) => b.format === "quiz")
const qv = venue(quiz.hospital.id)
const qplace = qv.waypoints.find((w) => w.name === quiz.quiz.place)
const { floorLabel } = await import(fileURLToPath(new URL("../../../src/lib/waypoint-meta.ts", import.meta.url)))
const label = (f) => floorLabel(f, qv.floorNaming).replace(/ \(ground floor\)$/, "")
check("asks about a real place", !!qplace)
check("three different floors", quiz.quiz.options.length === 3 && new Set(quiz.quiz.options).size === 3)
check("every option is a floor of that hospital", quiz.quiz.options.every((o) => qv.waypoints.some((w) => label(w.floor) === o)))
check("the answer is the place's own floor", quiz.quiz.options[["A", "B", "C"].indexOf(quiz.quiz.answer)] === label(qplace.floor))
check("the answer slide says so", quiz.slides[1].eyebrow === `Answer: ${quiz.quiz.answer}` && quiz.slides[1].title === qplace.name)
check("the right answer moves week to week", new Set(["2026-11-09", "2026-11-23", "2026-12-07"].map((w) => week(w).find((b) => b.format === "quiz")?.quiz.answer)).size > 1)

group("which hospital next")
const next = briefs.find((b) => b.format === "map-next")
check("asks a question, for the comments", /\?/.test(next.slides[0].title) && /Comment/.test(next.hook))
check("names hospitals that really are mapped inside", next.slides[1].items.every((name) => SEED_VENUES.some((v) => v.name === name && v.waypoints.length > 0)))
check("from checked or hand-drawn maps", next.facts.filter((f) => f.source.venue).every((f) => B.hospitalTier(venue(f.source.venue)) !== "unchecked"))
check("the count is the hospitals with a map", new RegExp(`^${B.hospitalsForSocial(SEED_VENUES, { includeUnchecked: true }).length} hospitals`).test(next.slides[1].title))
check("promises nothing about what gets mapped", !/(will|we'll) (map|add)|first in line|guarantee/i.test([next.body, next.hook, ...next.slides.map((x) => `${x.title} ${x.sub ?? ""}`)].join(" ")))
check("different hospitals named next week", JSON.stringify(week("2026-11-16").find((b) => b.format === "map-next").slides[1].items) !== JSON.stringify(next.slides[1].items))

group("the ChatGPT video")
const withVideo = B.weekOfBriefs(SEED_VENUES, { week: WEEK, siteUrl: SITE, aiVideo: true })
const av = withVideo.find((b) => b.format === "ai-video")
check("only when asked for", !briefs.some((b) => b.format === "ai-video") && !!av)
check("made from the recording on /ai", av.clip === "public/review/findway-demo.mp4" && new URL(av.links.youtube).pathname === "/ai")
check("for the video platforms", ["tiktok", "instagram", "youtube", "facebook"].every((p) => av.platforms.includes(p)))
check(
  CHATGPT_APP_URL ? "says to search for Findway in ChatGPT's apps now it is listed" : "says ChatGPT is in review while it is",
  CHATGPT_APP_URL ? /Search for Findway in ChatGPT's apps/.test(av.body) && !/in review/.test(av.body) : /in review for ChatGPT's app directory/.test(av.body)
)
check("the ward it asks about is on the map", av.facts.some((f) => f.source.waypoint === "kangaroo-ward"))

group("hooks")
check("visitor posts lead with a hook", briefs.filter((b) => b.audience === "visitors").every((b) => b.hook && Object.values(b.captions).every((c) => c.startsWith(b.hook))))
check("guides ask to be saved", briefs.filter((b) => ["where-is", "quiz", "step-free", "first-visit"].includes(b.format)).every((b) => /Save this for your visit\./.test(b.captions.instagram)))
check("but not on LinkedIn", briefs.filter((b) => b.captions.linkedin).every((b) => !/Save this/.test(b.captions.linkedin)))
check("hooks change week to week", week("2026-11-09").find((b) => b.format === "where-is").slides[0].title !== week("2026-11-16").find((b) => b.format === "where-is").slides[0].title)

group("links")
for (const b of briefs.slice(0, 3)) {
  for (const p of b.platforms) {
    const u = new URL(b.links[p])
    check(`${b.id} ${p}: tagged with its source and post`, u.origin === SITE && u.searchParams.get("utm_source") === p && u.searchParams.get("utm_medium") === "social" && u.searchParams.get("utm_campaign") === b.id)
  }
}
check("Instagram and TikTok captions say link in bio", briefs.every((b) => ["instagram", "tiktok"].filter((p) => b.platforms.includes(p)).every((p) => /Link in bio\./.test(b.captions[p]))))
check("other captions carry their own link", briefs.every((b) => b.platforms.filter((p) => !["instagram", "tiktok"].includes(p)).every((p) => b.captions[p].includes(b.links[p]))))
check("LinkedIn gets three hashtags at most", briefs.filter((b) => b.captions.linkedin).every((b) => (b.captions.linkedin.match(/#\w+/g) ?? []).length <= 3))
check("for-hospitals posts link to the for-hospitals page", briefs.filter((b) => b.format === "for-hospitals").every((b) => new URL(b.links.linkedin).pathname === "/for-hospitals"))

group("the rules")
const sample = briefs.find((b) => b.format === "where-is")
const withText = (text) => checkBrief({ ...sample, body: text, captions: {} })
const blocks = (text, id) => withText(text).some((c) => c.level === "block" && c.id === id)
check("NHS endorsement is blocked", blocks("The NHS-approved hospital app", "nhs-endorsement"))
check("an NHS app is blocked", blocks("The official NHS app for finding wards", "nhs-app"))
check("a partnership claim is blocked", blocks("Built in partnership with the trust", "partnership"))
check("medical advice is blocked", blocks("Not sure about your symptoms? Ask Findway", "medical-advice"))
check("real-time is blocked", blocks("Real-time directions and live wait times", "overpromise"))
check("never get lost is blocked", blocks("You'll never get lost again", "overpromise"))
check("a superlative is a warning, not a block", withText("The best way in").some((c) => c.id === "superlative" && c.level === "warn") && !withText("The best way in").some((c) => c.level === "block"))
check("Findway's own Official listing is allowed", !withText("Make your hospital Official on Findway").some((c) => c.level === "block"))
const utc = { ...sample, facts: [{ text: "Urgent Treatment Centre: Ground Floor", source: { venue: "x", waypoint: "utc" } }], body: "Find the Urgent Treatment Centre", captions: {} }
check("a place called a Treatment Centre is not medical advice", !checkBrief(utc).some((c) => c.id === "medical-advice"))
check("the same word outside a place name is", checkBrief({ ...utc, body: "Find the Urgent Treatment Centre for treatment" }).some((c) => c.id === "medical-advice"))
check("a fact with no source is blocked", checkBrief({ ...sample, facts: [{ text: "x" }] }).some((c) => c.id === "untraced-fact"))
check("an unchecked map is blocked", checkBrief({ ...sample, hospital: { ...sample.hospital, tier: "unchecked" } }).some((c) => c.id === "unchecked-map"))
check("no draft says anything the rules block", briefs.every((b) => !checkBrief(b).some((c) => c.level === "block")))
check("no draft mentions the NHS at all", briefs.every((b) => !/\bNHS\b/.test(allText(b))))

group("schedule")
const scheduled = scheduleWeek(briefs, WEEK)
check("every post is in its week", scheduled.every((b) => b.when.date >= "2026-11-09" && b.when.date <= "2026-11-15"))
check("no advert on Sunday", scheduled.every((b) => new Date(`${b.when.date}T12:00:00Z`).getUTCDay() !== 0), scheduled.filter((b) => new Date(`${b.when.date}T12:00:00Z`).getUTCDay() === 0).map((b) => b.id).join(", "))
check("UK time", scheduled.every((b) => b.when.timezone === "Europe/London"))
check("no two posts at the same minute", new Set(scheduled.map((b) => `${b.when.date} ${b.when.time}`)).size === scheduled.length)
check("hospital posts go out before work", scheduled.filter((b) => b.format === "for-hospitals").every((b) => b.when.time < "09:00"))
const csv = scheduleCsv(scheduled.map((b) => ({ ...b, media: {} })), "/tmp")
const rows = csv.trim().split(/\n(?=")/)
check("one row per post per platform, plus the header", rows.length === 1 + scheduled.reduce((n, b) => n + b.platforms.length, 0), `${rows.length}`)
check("quotes in captions are escaped", scheduleCsv([{ ...scheduled[0], media: {}, captions: Object.fromEntries(scheduled[0].platforms.map((p) => [p, 'say "hi"'])) }], "/tmp").includes('"say ""hi"""'))

group("the Claude rewrite")
const demo = briefs.find((b) => b.format === "demo")
const answer = (captions, stop = "end_turn") => ({
  beta: { messages: { create: async () => ({ stop_reason: stop, content: [{ type: "text", text: JSON.stringify({ captions }) }] }) } },
})
const good = Object.fromEntries(demo.platforms.map((p) => [p, `Lost at ${demo.hospital.name}? ${demo.links[p]} Follow the hospital's signs and ask staff on the day.`]))
const ok = await rewriteCaptions(demo, answer(good))
check("a clean rewrite is used", ok.ok && ok.captions.youtube === good.youtube)
const nhs = await rewriteCaptions(demo, answer({ ...good, facebook: `The NHS-approved way in. ${demo.links.facebook}` }))
check("a rewrite that breaks a rule is not used", !nhs.ok && /nhs-endorsement/.test(nhs.reason))
const nolink = await rewriteCaptions(demo, answer({ ...good, youtube: "Lost? Try Findway." }))
check("a rewrite that drops the tracked link is not used", !nolink.ok && /link/.test(nolink.reason))
const missing = await rewriteCaptions(demo, answer({ tiktok: good.tiktok }))
check("a rewrite missing a platform is not used", !missing.ok && /no caption/.test(missing.reason))
const refused = await rewriteCaptions(demo, answer(good, "refusal"))
check("a declined request keeps the template", !refused.ok && /declined/.test(refused.reason))

report()
