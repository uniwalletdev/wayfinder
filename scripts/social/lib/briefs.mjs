// Post drafts ("briefs") for Findway's social channels, built from the same
// venue data the app and the hospital pages use. A brief holds what a post
// says, every fact it says with the map entry the fact came from, the link it
// carries per platform, and the result of the checks in src/lib/social/checks.ts. Nothing
// here posts anything: a brief is a draft for a person to approve.
//
// Load the TypeScript hooks before importing this module (see week.mjs):
// it imports the app's own src/lib modules so a post can never say more about
// a hospital than its page does.
import { hospitalPages, hospitalPath, navigatePath, placeWhere, popularPlaces, placeCounts } from "../../../src/lib/hospital-pages.ts"
import { appAvailability, CHATGPT_APP_URL } from "../../../src/lib/store-links.ts"
import { checkBrief } from "../../../src/lib/social/checks.ts"

export const PLATFORMS = ["instagram", "tiktok", "youtube", "facebook", "linkedin"]

// Where each format goes. TikTok and Shorts are video-first; LinkedIn is where
// the people who buy for hospitals are.
const FORMAT_PLATFORMS = {
  "where-is": ["instagram", "facebook", "tiktok"],
  "first-visit": ["instagram", "facebook"],
  "step-free": ["instagram", "facebook", "linkedin"],
  demo: ["tiktok", "instagram", "youtube", "facebook"],
  "for-hospitals": ["linkedin", "facebook"],
  "ask-ai": ["instagram", "facebook", "linkedin"],
}

// How far a hospital's map can be trusted in public, read off the venue.
//   verified    ownership confirmed and the map checked
//   hand-built  drawn by hand from the trust's own map, placed by eye
//   unchecked   generated from a trust's sheet and placed automatically: its
//               notes say so ("has not been checked by eye"). Kept out of posts
//               by default, because a post is read as a claim.
export function hospitalTier(v) {
  if (v.verified) return "verified"
  if (/not been checked by eye/i.test(v.accessibility?.notes ?? "")) return "unchecked"
  return "hand-built"
}

// The site is being rebuilt, a department has moved, or the sheet pre-dates a
// change: worth a second look before a post sends people there.
export function siteIsChanging(v) {
  return /\b(site is changing|may be out of date|may differ|moved|being rebuilt|rebuild|due to close|temporary)\b/i.test(
    v.accessibility?.notes ?? "",
  )
}

export function hospitalsForSocial(venues, { includeUnchecked = false } = {}) {
  const tierRank = { verified: 0, "hand-built": 1, unchecked: 2 }
  return hospitalPages(venues)
    .map((page) => ({ ...page, tier: hospitalTier(page.venue) }))
    .filter((p) => includeUnchecked || p.tier !== "unchecked")
    .sort((a, b) => tierRank[a.tier] - tierRank[b.tier] || b.venue.waypoints.length - a.venue.waypoints.length)
}

// A link that says which post sent the visitor, read on the server as a
// count: no cookie, no tracker (the privacy page promises none).
export function trackedLink(base, path, { platform, campaign }) {
  const url = new URL(path, base)
  url.searchParams.set("utm_source", platform)
  url.searchParams.set("utm_medium", "social")
  url.searchParams.set("utm_campaign", campaign)
  return url.toString()
}

function linksFor(base, path, platforms, campaign) {
  return Object.fromEntries(platforms.map((platform) => [platform, trackedLink(base, path, { platform, campaign })]))
}

// Instagram and TikTok captions carry no clickable link.
const LINK_IN_BIO = new Set(["instagram", "tiktok"])

function captionsFor(platforms, body, links, hashtags) {
  const tags = hashtags.map((t) => `#${t}`).join(" ")
  return Object.fromEntries(
    platforms.map((p) => {
      const link = LINK_IN_BIO.has(p) ? "Link in bio." : links[p]
      // LinkedIn reads hashtag walls as spam; three is plenty.
      const t = p === "linkedin" ? hashtags.slice(0, 3).map((h) => `#${h}`).join(" ") : tags
      return [p, `${body}\n\n${link}\n\n${t}`.trim()]
    }),
  )
}

// Places a marketing post should not send anyone to. Someone heading for A&E
// needs the signs and the staff, not an app demo; the others are places of
// grief or private care, not content.
const SENSITIVE = /\b(a\s*&\s*e|a\s+and\s+e|emergency|resus\w*|urgent\s+treatment|majors|minors|mortuary|bereavement|chapel\s+of\s+rest|viewing\s+room|delivery\s+suite|labour|neonatal|nicu|picu|intensive\s+care|critical\s+care|\bicu\b|hdu|mental\s+health|psychiatr\w*|sexual\s+health|gum\s+clinic|termination|safeguarding|heart\s+attack|stroke|hyperacute|hospice|palliative|end\s+of\s+life|coronary\s+care|\bccu\b|cath(eter)?\s+lab\w*)\b/i
export const isSensitive = (w) => SENSITIVE.test(`${w.name} ${w.description ?? ""}`)
const featured = (places) => places.filter((w) => !isSensitive(w))

const ON_THE_DAY = "Follow the hospital's signs and ask staff on the day."
const fact = (text, source) => ({ text, source })
const wpSource = (v, w) => ({ venue: v.id, waypoint: w.id })
const slugId = (s) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase()

function entrances(v) {
  const exits = v.waypoints.filter((w) => w.type === "exit" && w.name.trim() && !isSensitive(w))
  // The main entrance, then any named entrance, then the plainest name: a
  // clinic's own side door ("Chest Clinic (Suite 5 - External entrance)") is a
  // poor place to start a walk for a stranger.
  const rank = (w) => (/main/i.test(w.name) ? 0 : /^[^()]*\b(entrance|reception)\b/i.test(w.name) ? 1 : 2) * 100 + w.name.length
  return exits.sort((a, b) => rank(a) - rank(b))
}

// Where a demo walk starts: the main entrance if the map has one.
export function startingPoint(v) {
  const e = entrances(v)[0]
  return e ? { waypoint: e, floor: e.floor, lat: e.coordinates.lat, lng: e.coordinates.lng } : null
}

function base(kind, page, extra = {}) {
  return {
    id: "",
    format: kind,
    audience: kind === "for-hospitals" ? "hospitals" : "visitors",
    platforms: FORMAT_PLATFORMS[kind],
    hospital: page ? { id: page.venue.id, name: page.venue.name, slug: page.slug, tier: page.tier } : null,
    siteChanging: page ? siteIsChanging(page.venue) : false,
    status: "draft",
    ...extra,
  }
}

function finish(brief, { siteUrl, week }) {
  brief.id = `${week}-${brief.format}${brief.hospital ? `-${slugId(brief.hospital.slug)}` : ""}${brief.variant ? `-${brief.variant}` : ""}`
  const path = brief.path
  delete brief.path
  brief.links = linksFor(siteUrl, path, brief.platforms, brief.id)
  brief.captions = captionsFor(brief.platforms, brief.body, brief.links, brief.hashtags)
  brief.checks = checkBrief(brief)
  brief.status = brief.checks.some((c) => c.level === "block") ? "blocked" : "needs-review"
  return brief
}

// "Where is ...?" carousel: the places people most often look for, and where
// each one is, in the words of the hospital page.
export function whereIsBrief(page, ctx) {
  const v = page.venue
  const places = featured(popularPlaces(v, 10)).slice(0, 4)
  if (places.length < 2) return null
  const slides = [
    { kind: "cover", eyebrow: "Hospital guide", title: `Finding your way at ${v.name}`, sub: "Where the places people look for are." },
    ...places.map((w) => ({ kind: "place", title: w.name, sub: placeWhere(w, v) || "On the hospital map in Findway" })),
    { kind: "cta", title: "Directions from the entrance, free", sub: `Search any ward or clinic at ${v.name} in Findway.` },
  ]
  const facts = places.map((w) => fact(`${w.name}: ${placeWhere(w, v) || "on the map"}`, wpSource(v, w)))
  return finish(
    base("where-is", page, {
      path: hospitalPath(page.slug),
      slides,
      facts,
      body:
        `Visiting ${v.name}? Here's where to find ${places.map((w) => w.name).slice(0, 2).join(" and ")} and more. ` +
        `Search any ward, clinic or department in Findway and it walks you there from the entrance. Free ${appAvailability()}. ${ON_THE_DAY}`,
      hashtags: ["hospitalvisit", "wayfinding", "indoornavigation", "patientexperience", slugId(v.name).replace(/-/g, "")],
    }),
    ctx,
  )
}

const FIRST_VISIT_TYPES = [
  ["reception", "Reception"],
  ["pharmacy", "Pharmacy"],
  ["canteen", "Food and drink"],
  ["toilet", "Toilets"],
]

// "Your first visit" carousel: the ways in and the everyday places.
export function firstVisitBrief(page, ctx) {
  const v = page.venue
  const ins = entrances(v).slice(0, 2)
  const everyday = FIRST_VISIT_TYPES.map(([type, label]) => ({ label, w: v.waypoints.find((w) => w.type === type && w.name.trim() && !isSensitive(w)) })).filter(
    (x) => x.w,
  )
  if (ins.length + everyday.length < 3) return null
  const items = [...ins.map((w) => ({ label: "Way in", w })), ...everyday].slice(0, 5)
  return finish(
    base("first-visit", page, {
      path: hospitalPath(page.slug),
      slides: [
        { kind: "cover", eyebrow: "First visit?", title: `${v.name}: what's where`, sub: "The ways in and the places you'll need." },
        ...items.map(({ label, w }) => ({ kind: "place", eyebrow: label, title: w.name, sub: placeWhere(w, v) || "On the hospital map in Findway" })),
        { kind: "cta", title: "Save it before you go", sub: "Open the hospital in Findway and it's there on the day." },
      ],
      facts: items.map(({ w }) => fact(`${w.name}: ${placeWhere(w, v) || "on the map"}`, wpSource(v, w))),
      body:
        `First appointment at ${v.name}? Know the way in, where reception is and where to get a coffee before you arrive. ` +
        `It's all on the hospital's map in Findway, free ${appAvailability()}. ${ON_THE_DAY}`,
      hashtags: ["hospitalappointment", "firstvisit", "wayfinding", "patientexperience", slugId(v.name).replace(/-/g, "")],
    }),
    ctx,
  )
}

// Step-free post. Only for maps drawn or checked by hand: a generated venue's
// accessibility fields are defaults, not findings.
export function stepFreeBrief(page, ctx) {
  const v = page.venue
  const notes = v.accessibility?.notes?.trim()
  if (page.tier === "unchecked" || !notes || !v.accessibility?.stepFreeRoute) return null
  const first = notes.split(/(?<=\.)\s+/)[0]
  return finish(
    base("step-free", page, {
      path: `${navigatePath(v)}&stepfree=1`,
      slides: [
        { kind: "cover", eyebrow: "Accessibility", title: `Step-free at ${v.name}`, sub: "Routes that avoid stairs, from the entrance." },
        { kind: "quote", title: "From the hospital's map", sub: first },
        { kind: "cta", title: "Turn on Step-free in Findway", sub: "Routes then use lifts and ramps instead of stairs." },
      ],
      facts: [fact(first, { venue: v.id, field: "accessibility.notes" }), fact("Findway can plan routes that avoid stairs", { feature: "stepfree" })],
      body:
        `Getting around ${v.name} step-free: ${first} ` +
        `In Findway, switch on Step-free and the route uses lifts and ramps instead of stairs. ${ON_THE_DAY}`,
      hashtags: ["accessibility", "stepfree", "disabilityaccess", "wheelchairuser", "wayfinding"],
    }),
    ctx,
  )
}

// Places most visitors are going to, which make a demo anyone can picture.
const EVERYDAY = /\b(outpatient\w*|pharmacy|x-?ray|radiology|imaging|blood\s+tests?|phlebotomy|caf[eé]|restaurant|coffee|shop|reception|main\s+entrance|clinic|ward)\b/i
const EVERYDAY_TYPES = new Set(["pharmacy", "canteen", "reception", "ward", "department"])

// Where a demo walks to: an everyday place, on another floor when the map has
// floors, with a name short and plain enough to be the video's title (not a
// sheet's combined label like "Macular Clinic / Optician / Toilets").
export function demoDestination(v, start) {
  const quick = new Set(v.quickAccess ?? [])
  const score = (w) =>
    (quick.has(w.name) ? 4 : 0) + (EVERYDAY.test(w.name) ? 3 : 0) + (w.type === "pharmacy" || w.type === "canteen" ? 2 : 0) + (w.floor !== start.floor ? 2 : 0)
  return v.waypoints
    .filter((w) => EVERYDAY_TYPES.has(w.type) && w.name.trim() && !isSensitive(w) && !/[\/;]/.test(w.name) && w.name.length <= 36)
    .map((w) => ({ w, s: score(w) }))
    .sort((a, b) => b.s - a.s || a.w.name.localeCompare(b.w.name))[0]?.w
}

// Demo video: a real walk in the app, from the main entrance to a place on
// another floor when the map has floors.
export function demoBrief(page, ctx) {
  const v = page.venue
  const start = startingPoint(v)
  if (!start) return null
  const to = demoDestination(v, start)
  if (!to) return null
  const q = new URLSearchParams({ venue: v.id, to: to.id, floor: String(start.floor), lat: String(start.lat), lng: String(start.lng) })
  return finish(
    base("demo", page, {
      path: hospitalPath(page.slug),
      demo: { url: `/navigate?${q}`, from: start.waypoint.name, to: to.name },
      slides: [
        { kind: "cover", eyebrow: "Watch", title: `${start.waypoint.name} to ${to.name}`, sub: v.name },
        { kind: "cta", title: "Find your way, free", sub: "Search any ward or clinic in Findway." },
      ],
      facts: [fact(`${to.name}: ${placeWhere(to, v) || "on the map"}`, wpSource(v, to)), fact(`Route starts at ${start.waypoint.name}`, wpSource(v, start.waypoint))],
      script: [
        `Hook (0–2s): "Ever got lost looking for ${to.name}?"`,
        `Show (2–12s): search ${to.name}, the route from ${start.waypoint.name}, then Start.`,
        `Close (12–15s): "Findway. Free directions inside ${v.name}."`,
      ],
      body:
        `From ${start.waypoint.name} to ${to.name} at ${v.name}, step by step. ` +
        `Findway gives directions inside hospitals, free ${appAvailability()}. ${ON_THE_DAY}`,
      hashtags: ["hospital", "wayfinding", "indoornavigation", "techforgood", slugId(v.name).replace(/-/g, "")],
    }),
    ctx,
  )
}

// "Ask your AI assistant the way": Findway in ChatGPT and Claude, shown with a
// real question about a real place and the answer the map gives. What it says
// about ChatGPT follows CHATGPT_APP_URL (src/lib/store-links.ts): in review
// until OpenAI lists Findway, then "search for Findway in ChatGPT's apps".
export function askAiBrief(page, ctx) {
  const v = page.venue
  const place = featured(popularPlaces(v, 12)).find((w) => !/[\/;]/.test(w.name) && w.name.length <= 36 && placeWhere(w, v))
  if (!place) return null
  const where = placeWhere(place, v)
  const question = `Where is ${place.name} at ${v.name}?`
  const chatgpt = CHATGPT_APP_URL
    ? "In ChatGPT, search for Findway in the apps and connect it."
    : "Findway is in review for ChatGPT's app directory; until it is listed, findway.ai/ai shows how to add it yourself."
  return finish(
    base("ask-ai", page, {
      path: "/ai",
      slides: [
        { kind: "cover", eyebrow: "Findway in ChatGPT and Claude", title: "Ask your AI assistant the way", sub: "Findway answers with the building, the floor and directions from the entrance." },
        { kind: "chat", title: question, sub: `${place.name}: ${where}. Here are step-by-step directions from the entrance.` },
        {
          kind: "steps",
          eyebrow: "How to add Findway",
          title: "Two assistants, one question",
          items: [
            "Claude: Settings, Connectors, Add custom connector, address findway.ai/api/mcp",
            CHATGPT_APP_URL ? "ChatGPT: search for Findway in the apps, then Connect" : "ChatGPT: in review for its app directory; findway.ai/ai shows how to add it today",
            "Ask in your own words, then open the directions link",
          ],
        },
        { kind: "cta", title: "See it working", sub: "A 90-second demo, and how to add it: findway.ai/ai" },
      ],
      facts: [
        fact(`${place.name}: ${where}`, wpSource(v, place)),
        fact("Findway answers in ChatGPT and Claude with where a place is and a directions link", { page: "/ai" }),
        fact(CHATGPT_APP_URL ? "Findway is listed in ChatGPT's apps" : "Findway is in review for ChatGPT's app directory", { computed: "CHATGPT_APP_URL in src/lib/store-links.ts" }),
      ],
      body:
        `Ask ChatGPT or Claude "${question}" and Findway answers with where it is and a link to step-by-step directions from the entrance. ` +
        `In Claude, add Findway as a custom connector. ${chatgpt} ${ON_THE_DAY}`,
      hashtags: ["chatgpt", "claude", "ai", "wayfinding", "hospital"],
    }),
    ctx,
  )
}

// For the people who run hospitals: what Findway already covers, from the
// shipped data, and what the Official listing adds (the for-hospitals page's
// own claims).
export function forHospitalsBrief(pages, ctx, angle = 0) {
  const mapped = pages.length
  const totals = pages.reduce(
    (t, p) => {
      const c = placeCounts(p.venue)
      return { wards: t.wards + c.wards, departments: t.departments + c.departments, entrances: t.entrances + c.entrances }
    },
    { wards: 0, departments: 0, entrances: 0 },
  )
  const n = (x) => x.toLocaleString("en-GB")
  const counts = `${n(totals.wards)} wards, ${n(totals.departments)} departments and clinics, and ${n(totals.entrances)} entrances`
  const angles = [
    {
      title: `${mapped} hospitals mapped from their own site maps`,
      sub: `${counts}, searchable with directions from the entrance.`,
      body:
        `Findway now maps ${mapped} hospitals from the site maps trusts already publish: ${counts}, ` +
        `each with step-by-step directions from the entrance. Free for patients and visitors, always.\n\n` +
        `Hospitals can make their listing Official: verified, branded and kept up to date, with anonymous counts of what visitors searched for and could not find. 30 days free.`,
    },
    {
      title: "What do visitors search for and not find?",
      sub: "Official listings show anonymous counts of searches that came up empty.",
      body:
        `Every search that finds nothing is a visitor asking a member of staff instead. ` +
        `An Official listing on Findway shows anonymous counts of what people searched for at your hospital and could not find, so the map gets fixed where it matters.\n\n` +
        `Verified, branded, priority updates. Try it free for 30 days.`,
    },
  ]
  const a = angles[angle % angles.length]
  return finish(
    base("for-hospitals", null, {
      variant: ["coverage", "search-gaps"][angle % angles.length],
      path: "/for-hospitals",
      slides: [
        { kind: "cover", eyebrow: "For hospitals", title: a.title, sub: a.sub },
        { kind: "cta", title: "Make your hospital Official", sub: "Sign up in minutes. 30 days free." },
      ],
      facts: [
        fact(`${mapped} hospitals have a public map page`, { computed: "hospitalPages(SEED_VENUES)" }),
        fact("Official listing: verified, branded, priority updates, anonymous search counts, 30-day trial", { page: "/for-hospitals" }),
      ],
      body: a.body,
      hashtags: ["healthtech", "patientexperience", "wayfinding", "digitalhealth"],
    }),
    ctx,
  )
}

// One week's drafts in the mix the plan sets out: 3 demo videos, 2 carousels,
// 1 accessibility post, 1 about Findway in AI assistants and 2 for hospitals. Hospitals rotate by week so the
// feed does not keep showing the same one.
export function weekOfBriefs(venues, { week, siteUrl, includeUnchecked = false }) {
  const pages = hospitalsForSocial(venues, { includeUnchecked })
  if (!pages.length) return []
  const n = weekNumber(week)
  const pick = (offset) => pages[(n * 7 + offset) % pages.length]
  const ctx = { siteUrl, week }
  const out = []
  const tryEach = (builder, offsets, want) => {
    let made = 0
    for (const o of offsets) {
      if (made >= want) break
      const b = builder(pick(o), ctx)
      if (b && !out.some((x) => x.id === b.id)) {
        out.push(b)
        made++
      }
    }
  }
  const range = (from) => Array.from({ length: pages.length }, (_, i) => from + i)
  // Demos show a route across floors where a hospital's map has them.
  const floored = pages.filter((p) => new Set(p.venue.waypoints.map((w) => w.floor)).size > 1)
  const flat = pages.filter((p) => !floored.includes(p))
  const rotate = (list, by) => list.map((_, i) => list[(by + i) % list.length])
  const demoPages = [...rotate(floored, n * 3), ...rotate(flat, n * 3)]
  for (let i = 0, made = 0; i < demoPages.length && made < 3; i++) {
    const b = demoBrief(demoPages[i], ctx)
    if (b && !out.some((x) => x.id === b.id)) {
      out.push(b)
      made++
    }
  }
  tryEach(whereIsBrief, range(3), 1)
  tryEach(firstVisitBrief, range(4), 1)
  tryEach(stepFreeBrief, range(5), 1)
  // The AI post uses the checked maps first (their answers read well),
  // turning through them week by week.
  const checked = pages.filter((p) => p.tier === "verified")
  for (const p of [...checked.map((_, i) => checked[(n + i) % checked.length]), ...pages]) {
    const b = askAiBrief(p, ctx)
    if (b && !out.some((x) => x.id === b.id)) {
      out.push(b)
      break
    }
  }
  out.push(forHospitalsBrief(hospitalPages(venues), ctx, n), forHospitalsBrief(hospitalPages(venues), ctx, n + 1))
  return out
}

// ISO week number of the Monday given as YYYY-MM-DD.
export function weekNumber(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`)
  const day = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - day + 3)
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  return 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7)
}
