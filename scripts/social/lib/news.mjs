// The day's story for the daily news video (daily.mjs): read the headlines
// from free news feeds, let Claude pick at most one that really touches
// getting to a hospital appointment, and otherwise tell an everyday story from
// the list below. Whatever comes out waits for a person to approve it.
//
// What may never be used, whatever Claude says: tragedies, deaths, war,
// crime, politics, health scares, named people or companies. The headlines
// are filtered before Claude sees them and its answer is filtered again.
import Anthropic from "@anthropic-ai/sdk"
import { MODEL } from "./copy.mjs"

export const FEEDS = [
  "https://feeds.bbci.co.uk/news/rss.xml",
  "https://feeds.bbci.co.uk/news/world/rss.xml",
  "https://news.google.com/rss?hl=en-GB&gl=GB&ceid=GB:en",
]

// Never news to build an advert on.
export const OFF_LIMITS =
  /\b(dead|death|deaths|die[sd]?|dying|kill\w*|murder\w*|stab\w*|shoot\w*|shot|gun\w*|war|wars|attack\w*|terror\w*|bomb\w*|missile\w*|invasion|hostage\w*|abuse\w*|assault\w*|rape|crash\w*|collision|disaster\w*|tragedy|tragic|victim\w*|injur\w*|fatal\w*|funeral|mourn\w*|grief|cancer|tumou?r|outbreak|pandemic|epidemic|virus|infection\w*|disease|vaccine\w*|overdose|suicide|missing|arrest\w*|court|trial|jail\w*|prison|police|election\w*|minister|president|parliament|government|tory|labour|trump|starmer|sanction\w*|strike\s+on|airstrike|refugee\w*|famine|flood\s+deaths?)\b/i

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim()

export function parseRss(xml) {
  return [...xml.matchAll(/<item\b[\s\S]*?<\/item>/g)].map((m) => {
    const tag = (t) => decode(m[0].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "")
    return { title: tag("title"), link: tag("link"), date: tag("pubDate") }
  })
}

export async function fetchHeadlines(feeds = FEEDS, { fetchImpl = fetch } = {}) {
  const seen = new Set()
  const out = []
  for (const url of feeds) {
    try {
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(15_000), headers: { "user-agent": "findway-social/1.0" } })
      if (!r.ok) continue
      for (const h of parseRss(await r.text()).slice(0, 25)) {
        const key = h.title.toLowerCase()
        if (h.title && !seen.has(key)) {
          seen.add(key)
          out.push(h)
        }
      }
    } catch {
      /* one feed down is fine */
    }
  }
  return out
}

export const usable = (headlines) => headlines.filter((h) => !OFF_LIMITS.test(h.title))

// The second card: the appointment that still stands, or the moment.
const APPOINTMENT = { top: "Your appointment didn't move.", bottom: "Neither did the clinic.", label: "TODAY", big: "10:30", line: "Outpatients appointment", tick: "Still on" }

// Everyday moments on the way to a hospital, told without a real patient,
// a diagnosis or a sensitive ward. One a day, in turn.
export const EVERGREEN = [
  { chip: "Every day", headline: "Driving Mum to her appointment?", sub: "", card: { top: "You look after her.", bottom: "We'll do the directions.", label: "TODAY", big: "14:15", line: "Mum's appointment", tick: "We know the way" } },
  { chip: "Visiting hours", headline: "Visiting someone in hospital tonight?", sub: "Bring the flowers. Leave the wandering to us.", card: { top: "Every corridor looks the same.", bottom: "Until you know the way.", label: "VISITING", big: "18:00", line: "Ward visit", tick: "Route ready" } },
  { chip: "Every day", headline: "Running late for a scan?", sub: "", card: { top: "Breathe.", bottom: "Don't spend the minutes lost.", label: "TODAY", big: "09:40", line: "Scan appointment", tick: "Directions from the entrance" } },
  { chip: "First visit", headline: "New hospital, first visit?", sub: "Big building. Lots of signs. One appointment.", card: { top: "Day one nerves?", bottom: "We've got the map.", label: "FIRST VISIT", big: "11:00", line: "New patient appointment", tick: "Found it" } },
  { chip: "Every day", headline: "Taking Grandad to his check-up?", sub: "", card: { top: "He remembers the old building.", bottom: "We know the new one.", label: "TODAY", big: "11:00", line: "Grandad's check-up", tick: "Still on" } },
  { chip: "Carers", headline: "Juggling work and a hospital run?", sub: "", card: { top: "One less thing to work out.", bottom: "Where you're going.", label: "TODAY", big: "13:30", line: "Clinic appointment", tick: "Route ready" } },
  { chip: "Every day", headline: "Parked. Now where?", sub: "The car park was the easy part.", card: { top: "From the entrance", bottom: "to the right door.", label: "TODAY", big: "15:45", line: "Outpatients appointment", tick: "On our way" } },
]

export function evergreenStory(date) {
  const n = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)
  const s = EVERGREEN[((n % EVERGREEN.length) + EVERGREEN.length) % EVERGREEN.length]
  return { kind: "evergreen", picture: "none", ...s }
}

const SYSTEM = `You choose today's story for Findway, a free app that gives step-by-step directions inside hospitals, from the entrance to a ward, clinic or department. Each day Findway posts one short video: a headline card about something in today's news, then "Your appointment didn't move. Neither did the clinic.", then the app walking to a place inside a hospital.

From the headlines given, choose at most ONE story that genuinely affects people getting to or around a hospital appointment today or this week, and that is safe and kind to build an advert on. Good kinds: weather (snow, storms, heat, fog), transport strikes or closures, road works, IT or email outages, bank holidays, clock changes, school holidays, big public events that change travel, awareness days about carers or volunteering.

Never choose, whatever else is true: anything involving death, injury, illness, disease, a health scare or a hospital in trouble; crime, courts, police; war, conflict, terrorism; politics, elections, governments; disasters; anything about a named person; anything where the headline is about a company or brand. If nothing fits, choose none. Choosing none is normal and good.

If you choose one, write:
- headline: the day's topic in plain words, 2 to 5 words, ending with a question mark, naming no company, product, person or place (e.g. "Snow on the way?", "Train strike today?", "Email down?").
- sub: one short warm line under it, at most 9 words, or "".
- chip: 1 to 3 words for a label, e.g. "Weather", "Travel news", "Bank holiday".
- picture: "inbox" only for an email or IT outage, otherwise "none".
- why: one sentence on why it touches hospital visits.
Do not mention hospitals failing, the NHS, symptoms or treatment. Do not promise anything about the hospital's services.`

const SCHEMA = {
  type: "object",
  properties: {
    choice: { type: "string", enum: ["none", "story"] },
    index: { type: "integer" },
    headline: { type: "string" },
    sub: { type: "string" },
    chip: { type: "string" },
    picture: { type: "string", enum: ["none", "inbox"] },
    why: { type: "string" },
  },
  required: ["choice", "index", "headline", "sub", "chip", "picture", "why"],
  additionalProperties: false,
}

// The words Claude wrote must also pass: short, a question, nothing off limits,
// no capitalised name (a brand or person) after the first word.
export function storyOk(s) {
  if (!s || typeof s.headline !== "string") return false
  const h = s.headline.trim()
  const words = h.split(/\s+/)
  if (words.length < 2 || words.length > 6 || !h.endsWith("?")) return false
  if ((s.sub ?? "").split(/\s+/).length > 12 || (s.chip ?? "").split(/\s+/).length > 3) return false
  const all = `${h} ${s.sub ?? ""} ${s.chip ?? ""}`
  if (OFF_LIMITS.test(all) || /\b(NHS|hospital)\b/i.test(`${h} ${s.chip ?? ""}`)) return false
  return !words.slice(1).some((w) => /^[A-Z][a-z]/.test(w))
}

// Which model reads the headlines: Claude when ANTHROPIC_API_KEY is set,
// otherwise ChatGPT when OPENAI_API_KEY is (OPENAI_MODEL picks the model).
export function storyProvider(env = process.env) {
  if (env.ANTHROPIC_API_KEY) return "anthropic"
  if (env.OPENAI_API_KEY) return "openai"
  return null
}

// gpt-5-mini is retired on 11 December 2026; set the OPENAI_MODEL repository
// variable to move on without a code change.
export const OPENAI_MODEL = "gpt-5.4-mini"

async function askClaude(client, user) {
  let response
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 1500,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [{ role: "user", content: user }],
    })
  } catch (err) {
    return { error: `Claude: ${err instanceof Error ? err.message.split("\n")[0] : "failed"}` }
  }
  if (response.stop_reason === "refusal") return { error: "Claude declined" }
  return { text: response.content.find((b) => b.type === "text")?.text ?? "" }
}

async function askOpenAI(user, { key, model, fetchImpl = fetch }) {
  let r
  try {
    r = await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model,
        max_completion_tokens: 4000,
        response_format: { type: "json_schema", json_schema: { name: "daily_story", strict: true, schema: SCHEMA } },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: user },
        ],
      }),
    })
  } catch (err) {
    return { error: `ChatGPT: ${err instanceof Error ? err.message.split("\n")[0] : "failed"}` }
  }
  const body = await r.json().catch(() => ({}))
  if (!r.ok) return { error: `ChatGPT: ${body?.error?.message ?? `HTTP ${r.status}`}` }
  const message = body?.choices?.[0]?.message
  if (message?.refusal) return { error: "ChatGPT declined" }
  return { text: message?.content ?? "" }
}

// client: an Anthropic client (Claude); openai: { key, model, fetchImpl } (ChatGPT).
export async function pickStory(headlines, { client, openai, date } = {}) {
  const list = usable(headlines).slice(0, 60)
  if (!list.length) return { story: null, reason: "no usable headlines" }
  const user = `Today is ${date}. Headlines (index: title):\n${list.map((h, i) => `${i}: ${h.title}`).join("\n")}`
  const answer = openai ? await askOpenAI(user, openai) : await askClaude(client ?? new Anthropic(), user)
  if (answer.error) return { story: null, reason: answer.error }
  let a
  try {
    a = JSON.parse(answer.text)
  } catch {
    return { story: null, reason: "unreadable answer" }
  }
  if (a.choice !== "story") return { story: null, reason: "no story today fits" }
  const source = list[a.index]
  const story = { kind: "news", headline: a.headline.trim(), sub: a.sub.trim(), chip: a.chip.trim() || "Today", picture: a.picture, why: a.why, source, card: APPOINTMENT }
  if (!source || !storyOk(story)) return { story: null, reason: `answer failed the rules (${a.headline})` }
  return { story, reason: a.why }
}
