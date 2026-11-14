// Checks the daily story (scripts/social/lib/news.mjs): reading the feeds,
// keeping tragedies and politics away from an advert, the rules Claude's
// answer must pass, and the everyday stories when nothing fits.
//
// Run: node scripts/social/test/news.test.mjs
import { register } from "node:module"

register(new URL("../../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)

const N = await import("../lib/news.mjs")
const { checkBrief } = await import("../../../src/lib/social/checks.ts")
const { group, check, report } = await import("../../nhs/test/harness.mjs")

group("reading a feed")
const xml = `<rss><channel><item><title><![CDATA[Snow & ice warning for Monday]]></title><link>https://example.com/a</link><pubDate>Fri, 13 Nov 2026</pubDate></item>
<item><title>Rail strike called for next week</title><link>https://example.com/b</link></item></channel></rss>`
const items = N.parseRss(xml)
check("two items", items.length === 2)
check("CDATA and entities decoded", items[0].title === "Snow & ice warning for Monday", items[0].title)
check("links kept", items[1].link === "https://example.com/b")

group("what never reaches an advert")
const heads = [
  "Snow & ice warning for Monday",
  "Three dead after motorway crash",
  "Minister resigns over row",
  "Flu outbreak fills wards",
  "Rail strike called for next week",
  "Man arrested after stabbing",
].map((title) => ({ title }))
const ok = N.usable(heads).map((h) => h.title)
check("weather and strikes stay", ok.includes("Snow & ice warning for Monday") && ok.includes("Rail strike called for next week"))
check("deaths, politics, outbreaks and crime go", ok.length === 2, ok.join(" | "))

group("Claude's answer must pass the rules")
check("a plain question passes", N.storyOk({ headline: "Snow on the way?", sub: "Plan the trip, not the corridors.", chip: "Weather" }))
check("no question mark fails", !N.storyOk({ headline: "Snow on the way", sub: "", chip: "Weather" }))
check("a brand fails", !N.storyOk({ headline: "Is Outlook down?", sub: "", chip: "Today" }))
check("a person fails", !N.storyOk({ headline: "Did Elon tweet again?", sub: "", chip: "Today" }))
check("off-limits words fail", !N.storyOk({ headline: "Flu outbreak today?", sub: "", chip: "Health" }))
check("hospital trouble fails", !N.storyOk({ headline: "Hospital busy today?", sub: "", chip: "Today" }))
check("too long fails", !N.storyOk({ headline: "Is it going to snow very heavily on the roads today?", sub: "", chip: "Weather" }))

group("picking a story")
const fake = (answer) => ({ beta: { messages: { create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(answer) }] }) } } })
const base = { index: 0, sub: "", chip: "Weather", picture: "none", why: "travel" }
const picked = await N.pickStory(heads, { client: fake({ choice: "story", headline: "Snow on the way?", ...base }), date: "2026-11-13" })
check("a fitting story is used", picked.story?.headline === "Snow on the way?" && picked.story.source.title === "Snow & ice warning for Monday")
check("it says the appointment still stands", /didn't move/.test(picked.story.card.top))
const none = await N.pickStory(heads, { client: fake({ choice: "none", headline: "", ...base }), date: "2026-11-13" })
check("none is fine", none.story === null)
const bad = await N.pickStory(heads, { client: fake({ choice: "story", headline: "Snow and Tesco closures?", ...base }), date: "2026-11-13" })
check("a brand in the answer is refused", bad.story === null, bad.reason)
const wrong = await N.pickStory(heads, { client: fake({ choice: "story", headline: "Snow on the way?", ...base, index: 40 }), date: "2026-11-13" })
check("an index that is not a headline is refused", wrong.story === null)
const down = await N.pickStory(heads, { client: { beta: { messages: { create: async () => { throw new Error("overloaded") } } } }, date: "2026-11-13" })
check("Claude unavailable: no story, a reason", down.story === null && /overloaded/.test(down.reason))

group("ChatGPT instead of Claude")
check("Claude first when both keys are set", N.storyProvider({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" }) === "anthropic")
check("ChatGPT with only its key", N.storyProvider({ OPENAI_API_KEY: "o" }) === "openai")
check("neither: everyday stories", N.storyProvider({}) === null)
let sent = null
const openaiFetch = (reply, status = 200) => async (url, init) => {
  sent = { url, body: JSON.parse(init.body), auth: init.headers.authorization }
  return { ok: status === 200, status, json: async () => reply }
}
const say = (answer) => ({ choices: [{ message: { content: JSON.stringify(answer) } }] })
const viaGpt = await N.pickStory(heads, { openai: { key: "k", model: "gpt-test", fetchImpl: openaiFetch(say({ choice: "story", headline: "Snow on the way?", ...base })) }, date: "2026-11-13" })
check("ChatGPT's pick is used", viaGpt.story?.headline === "Snow on the way?", viaGpt.reason)
check("sent to OpenAI with the key and model", sent.url === "https://api.openai.com/v1/chat/completions" && sent.auth === "Bearer k" && sent.body.model === "gpt-test")
check("asked for the same strict answer shape", sent.body.response_format?.json_schema?.strict === true && !!sent.body.response_format.json_schema.schema.properties.headline)
check("the headlines filtered first", !sent.body.messages[1].content.includes("dead"))
const gptBrand = await N.pickStory(heads, { openai: { key: "k", model: "m", fetchImpl: openaiFetch(say({ choice: "story", headline: "Is Outlook down?", ...base })) }, date: "2026-11-13" })
check("ChatGPT's answer passes the same rules", gptBrand.story === null)
const gptErr = await N.pickStory(heads, { openai: { key: "bad", model: "m", fetchImpl: openaiFetch({ error: { message: "Incorrect API key provided" } }, 401) }, date: "2026-11-13" })
check("a bad key: no story, the reason", gptErr.story === null && /Incorrect API key/.test(gptErr.reason))
const gptNo = await N.pickStory(heads, { openai: { key: "k", model: "m", fetchImpl: openaiFetch({ choices: [{ message: { refusal: "no" } }] }) }, date: "2026-11-13" })
check("a refusal: no story", gptNo.story === null)

group("the everyday stories")
check("one a day, the same all day", N.evergreenStory("2026-11-13").headline === N.evergreenStory("2026-11-13").headline)
const week = new Set(["13", "14", "15", "16", "17", "18", "19"].map((d) => N.evergreenStory(`2026-11-${d}`).headline))
check("a different one each day of the week", week.size === 7, [...week].join(" | "))
for (const s of N.EVERGREEN) {
  const text = [s.headline, s.sub, s.card.top, s.card.bottom, s.card.line, s.card.tick].join(" ")
  const found = checkBrief({ format: "demo", body: text, facts: [{ text: "x", source: { page: "/" } }] }).filter((c) => c.level === "block")
  check(`"${s.headline}" passes the checks`, !found.length, found.map((c) => c.id).join(","))
  check(`"${s.headline}" says nothing off limits`, !N.OFF_LIMITS.test(text))
}

group("a news-day post waits for a person")
const checks = checkBrief({ format: "news-video", body: "x", facts: [{ text: "x", source: { news: "https://example.com" } }] })
check("it carries a warning, so autopilot leaves it", checks.some((c) => c.id === "news-day" && c.level === "warn"))

report()
