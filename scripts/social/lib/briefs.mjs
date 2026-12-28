// Post drafts ("briefs") for Findway's social channels, built from the same
// venue data the app and the hospital pages use. A brief holds what a post
// says, every fact it says with the map entry the fact came from, the link it
// carries per platform, and the result of the checks in src/lib/social/checks.ts. Nothing
// here posts anything: a brief is a draft for a person to approve.
//
// Load the TypeScript hooks before importing this module (see week.mjs):
// it imports the app's own src/lib modules so a post can never say more about
// a hospital than its page does.
import { hospitalPages, hospitalPath, navigatePath, placeWhere, popularPlaces, placeCounts, hasFloors } from "../../../src/lib/hospital-pages.ts"
import { appAvailability, CHATGPT_APP_URL, DEMO_VIDEO_PATH } from "../../../src/lib/store-links.ts"
import { floorLabel } from "../../../src/lib/waypoint-meta.ts"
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
  "whats-new": ["instagram", "facebook", "linkedin"],
  quiz: ["instagram", "facebook"],
  "ai-video": ["tiktok", "instagram", "youtube", "facebook"],
  "map-next": ["instagram", "facebook", "linkedin"],
  "news-video": ["tiktok", "instagram", "youtube", "facebook"],
  promo: ["instagram", "facebook", "tiktok", "linkedin"],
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

// The first line is what stops the scroll, so a post leads with its hook; a
// post worth keeping for the day of a visit ends by asking to be saved.
function captionsFor(platforms, body, links, hashtags, hook, save) {
  const tags = hashtags.map((t) => `#${t}`).join(" ")
  return Object.fromEntries(
    platforms.map((p) => {
      const link = LINK_IN_BIO.has(p) ? "Link in bio." : links[p]
      // LinkedIn reads hashtag walls as spam; three is plenty.
      const t = p === "linkedin" ? hashtags.slice(0, 3).map((h) => `#${h}`).join(" ") : tags
      const parts = [hook, body, save && p !== "linkedin" ? "Save this for your visit." : "", link, t].filter(Boolean)
      return [p, parts.join("\n\n").trim()]
    }),
  )
}

// One of a few ways to say a thing, turning week by week so the feed does not
// repeat itself.
const rotate = (ctx, options) => options[weekNumber(ctx.week) % options.length]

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
  brief.captions = captionsFor(brief.platforms, brief.body, brief.links, brief.hashtags, brief.hook, brief.save)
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
  const hook = rotate(ctx, [`Off to ${v.name}? Save this.`, `Don't get lost at ${v.name}`, `Where's ${places[0].name} at ${v.name}?`])
  const slides = [
    { kind: "cover", eyebrow: "Hospital guide", title: hook, sub: "Where the places people look for are." },
    ...places.map((w) => ({ kind: "place", title: w.name, sub: placeWhere(w, v) || "On the hospital map in Findway" })),
    { kind: "cta", title: "Directions from the entrance, free", sub: `Search any ward or clinic at ${v.name} in Findway.` },
  ]
  const facts = places.map((w) => fact(`${w.name}: ${placeWhere(w, v) || "on the map"}`, wpSource(v, w)))
  return finish(
    base("where-is", page, {
      path: hospitalPath(page.slug),
      slides,
      facts,
      hook,
      save: true,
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
      hook: rotate(ctx, [`First time at ${v.name}? Here's what's where.`, `Your first visit to ${v.name}, sorted in one post.`]),
      save: true,
      slides: [
        { kind: "cover", eyebrow: "First visit?", title: rotate(ctx, [`First time at ${v.name}?`, `Your first visit to ${v.name}, sorted`]), sub: "The ways in and the places you'll need." },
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
      hook: `Wheelchair, buggy or crutches? Here's how to avoid the stairs at ${v.name}.`,
      save: true,
      slides: [
        { kind: "cover", eyebrow: "Accessibility", title: rotate(ctx, [`Avoiding stairs at ${v.name}?`, `Step-free at ${v.name}`]), sub: "Routes that avoid stairs, from the entrance." },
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
      hook: `Can't find ${to.name} at ${v.name}? Watch.`,
      demo: { url: `/navigate?${q}`, from: start.waypoint.name, to: to.name },
      slides: [
        { kind: "cover", eyebrow: "Watch", title: `Can't find ${to.name}?`, sub: `${start.waypoint.name} to ${to.name} · ${v.name}` },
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
      hook: "Your AI assistant can now give you directions inside a hospital.",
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

// "What's new in Findway": the app as it is now, in real screenshots taken
// from the live app while drafting (screens.mjs): the home screen, a
// hospital's card and a route ready to start. Drafted when asked for
// (--whats-new), after a release.
export function whatsNewBrief(page, ctx) {
  const v = page.venue
  const start = startingPoint(v)
  const to = start ? demoDestination(v, start) : null
  if (!start || !to) return null
  return finish(
    base("whats-new", page, {
      path: "/",
      hook: "Findway has a new look. Here's what's changed.",
      screens: { venue: { id: v.id, name: v.name }, start: { lat: start.lat, lng: start.lng, floor: start.floor }, destination: { id: to.id, name: to.name } },
      slides: [
        { kind: "cover", eyebrow: "New in Findway", title: "A new way into every hospital", sub: "A new home screen, hospital cards, and directions from the entrance." },
        { kind: "screen", image: "screen-home.png", eyebrow: "Home", title: "Search hospitals and places", sub: "In any country, with hospitals near you and Pharmacy and Parking a tap away." },
        { kind: "screen", image: "screen-card.png", eyebrow: "Hospital cards", title: "Every hospital at a glance", sub: "Go inside, directions there, its floors and the places people look for most." },
        { kind: "screen", image: "screen-route.png", eyebrow: "Inside", title: "From the entrance, step by step", sub: "Floor by floor, with the compass and step counter turning on by themselves." },
        { kind: "cta", title: "Also in ChatGPT and Claude", sub: "Ask where a ward is and get a link to directions: findway.ai/ai" },
      ],
      facts: [
        fact("The home screen searches hospitals and places in any country, with hospitals near you and Pharmacy and Parking filters", { feature: "home sheet" }),
        fact("A hospital's card: Go inside, Directions, Save, Share, floors and popular places", { feature: "hospital card" }),
        fact("The compass and step counter turn on by themselves (after one tap on iPhone)", { feature: "compass and step counter" }),
        fact(`Screens show ${v.name}, route to ${to.name}`, wpSource(v, to)),
        fact("Findway answers in ChatGPT and Claude", { page: "/ai" }),
      ],
      body:
        `New in Findway: a home screen that searches hospitals and places in any country, hospital cards with the way inside, ` +
        `and directions from the entrance, floor by floor. You can also ask ChatGPT or Claude the way. Free ${appAvailability()}. ${ON_THE_DAY}`,
      hashtags: ["findway", "newfeatures", "wayfinding", "hospital", "indoornavigation"],
    }),
    ctx,
  )
}

// "Can you find it?": which floor a place is on, A, B or C, the answer on the
// next slide. People answer in the comments before they swipe. Every option
// is a real floor of the hospital and the answer is the map's.
export function quizBrief(page, ctx) {
  const v = page.venue
  if (!hasFloors(v)) return null
  const short = (f) => floorLabel(f, v.floorNaming).replace(/ \(ground floor\)$/, "")
  const floors = [...new Set(v.waypoints.map((w) => w.floor))].sort((a, b) => a - b)
  const start = startingPoint(v)
  const place = featured(popularPlaces(v, 12)).find((w) => !/[\/;]/.test(w.name) && w.name.length <= 36 && w.floor !== start?.floor) ??
    featured(popularPlaces(v, 12)).find((w) => !/[\/;]/.test(w.name) && w.name.length <= 36)
  if (!place || floors.length < 3) return null
  // The two floors nearest the right one, so the question is not a giveaway.
  const others = floors.filter((f) => f !== place.floor).sort((a, b) => Math.abs(a - place.floor) - Math.abs(b - place.floor)).slice(0, 2)
  const options = [...others]
  options.splice(weekNumber(ctx.week) % 3, 0, place.floor)
  const letters = ["A", "B", "C"]
  const answer = letters[options.indexOf(place.floor)]
  const where = placeWhere(place, v)
  return finish(
    base("quiz", page, {
      path: hospitalPath(page.slug),
      hook: `Quick quiz: which floor is ${place.name} on at ${v.name}? Comment A, B or C, then swipe for the answer.`,
      save: true,
      quiz: { place: place.name, options: options.map(short), answer },
      slides: [
        { kind: "quiz", eyebrow: "Can you find it?", title: `Which floor is ${place.name} on at ${v.name}?`, items: options.map((f, i) => `${letters[i]}  ${short(f)}`), sub: "Swipe for the answer" },
        { kind: "place", eyebrow: `Answer: ${answer}`, title: place.name, sub: where || short(place.floor) },
        { kind: "cta", title: "Never guess again", sub: `Search any ward or clinic at ${v.name} and Findway walks you there.` },
      ],
      facts: [fact(`${place.name}: ${where || short(place.floor)}`, wpSource(v, place))],
      body:
        `Which floor is ${place.name} on at ${v.name}? Swipe for the answer. In Findway, search any ward or clinic and it walks you there from the entrance, ` +
        `floor by floor. Free ${appAvailability()}. ${ON_THE_DAY}`,
      hashtags: ["quiz", "hospitalvisit", "wayfinding", "indoornavigation", slugId(v.name).replace(/-/g, "")],
    }),
    ctx,
  )
}

// The 90-second recording of Findway in ChatGPT (public/review, the one on
// /ai) as a Reel, Short and TikTok, between a title card and an end card.
// Drafted when asked for (--ai-video): the same video every week would be a
// repeat.
export function aiVideoBrief(page, ctx) {
  const v = page.venue
  const ward = v.waypoints.find((w) => w.name === "Kangaroo Ward")
  if (!ward) return null
  const chatgpt = CHATGPT_APP_URL ? "Search for Findway in ChatGPT's apps to try it." : "Findway is in review for ChatGPT's app directory; findway.ai/ai shows how to add it today, in ChatGPT or Claude."
  return finish(
    base("ai-video", page, {
      path: "/ai",
      clip: `public${DEMO_VIDEO_PATH}`,
      hook: `We asked ChatGPT where ${ward.name} is at ${v.name}. Watch.`,
      slides: [
        { kind: "cover", eyebrow: "Findway in ChatGPT", title: "Ask ChatGPT the way", sub: "A real question, the answer with the building and floor, and the directions on Findway's map." },
        { kind: "cta", title: "Try it yourself", sub: CHATGPT_APP_URL ? "Search for Findway in ChatGPT's apps" : "How to add it: findway.ai/ai" },
      ],
      facts: [
        fact(`${ward.name}: ${placeWhere(ward, v)}`, wpSource(v, ward)),
        fact("The video is the recording shown on /ai: a question in ChatGPT, Findway's answer, the directions on the map", { page: "/ai" }),
        fact(CHATGPT_APP_URL ? "Findway is listed in ChatGPT's apps" : "Findway is in review for ChatGPT's app directory", { computed: "CHATGPT_APP_URL in src/lib/store-links.ts" }),
      ],
      body:
        `We asked ChatGPT "Where is ${ward.name} at ${v.name}?" Findway answered with the building and floor, and a link that opens step-by-step directions on its map. ` +
        `${chatgpt} ${ON_THE_DAY}`,
      hashtags: ["chatgpt", "ai", "hospital", "wayfinding", "findway"],
    }),
    ctx,
  )
}

// "Which hospital should we map next?": a question for the comments, every
// week, with what is already mapped. The answers show where people want
// Findway; requests can also come through the support form.
export function mapNextBrief(pages, ctx) {
  const n = weekNumber(ctx.week)
  const named = pages.filter((p) => p.tier !== "unchecked")
  const shown = [0, 1, 2].map((i) => named[(n * 3 + i) % named.length]).filter(Boolean)
  const title = rotate(ctx, ["Which hospital should we map next?", "Which hospital do you get lost in?", "Name a hospital you'd like mapped inside"])
  return finish(
    base("map-next", null, {
      variant: "ask",
      path: "/hospitals",
      hook: `${title} Comment the hospital and its city below.`,
      slides: [
        { kind: "cover", eyebrow: "Your turn", title, sub: "Tell us in the comments: the hospital and its town or city, anywhere in the world." },
        {
          kind: "list",
          eyebrow: "Already inside Findway",
          title: `${pages.length} hospitals mapped floor by floor`,
          items: shown.map((p) => p.venue.name),
          sub: "And more at findway.ai/hospitals",
        },
        { kind: "cta", title: "Comment the hospital", sub: "Or tell us at findway.ai/support, under \"A map is wrong or missing\"." },
      ],
      facts: [
        fact(`${pages.length} hospitals have a map inside`, { computed: "hospitalPages(SEED_VENUES)" }),
        ...shown.map((p) => fact(`${p.venue.name} is mapped inside`, { venue: p.venue.id })),
      ],
      body:
        `Findway maps hospitals floor by floor, from the maps hospitals publish, so you can find any ward or clinic from the entrance. ` +
        `Which hospital would you like next, anywhere in the world? Your answers help us choose where to map.`,
      hashtags: ["hospital", "wayfinding", "indoornavigation", "findway"],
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
export function weekOfBriefs(venues, { week, siteUrl, includeUnchecked = false, whatsNew = false, aiVideo = false }) {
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
  // Demos show a route across floors where a hospital's map has them. Only
  // hospitals a demo can be made for take part: skipping one inside the
  // rotation would take the next week's first pick, and show it two weeks
  // running.
  const demoable = pages.filter((p) => demoBrief(p, ctx))
  const floored = demoable.filter((p) => new Set(p.venue.waypoints.map((w) => w.floor)).size > 1)
  const flat = demoable.filter((p) => !floored.includes(p))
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
  // A quiz one week, a first-visit guide the next.
  if (n % 2 === 0) {
    const floored = pages.filter((p) => hasFloors(p.venue))
    for (let i = 0; i < floored.length && !out.some((b) => b.format === "quiz"); i++) {
      const b = quizBrief(floored[(n + i) % floored.length], ctx)
      if (b) out.push(b)
    }
  }
  if (!out.some((b) => b.format === "quiz")) tryEach(firstVisitBrief, range(4), 1)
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
  // Every week: ask followers which hospital to map next.
  out.push(mapNextBrief(hospitalPages(venues).map((p) => ({ ...p, tier: hospitalTier(p.venue) })), ctx))
  // When asked for: the ChatGPT demo as a video.
  if (aiVideo) {
    const gosh = pages.find((p) => p.venue.id === "gosh")
    const b = gosh ? aiVideoBrief(gosh, ctx) : null
    if (b) out.push(b)
  }
  // After a release: the app as it is now, shown at a checked hospital.
  if (whatsNew) {
    for (const p of [...pages.filter((x) => x.tier === "verified"), ...pages]) {
      const b = whatsNewBrief(p, ctx)
      if (b) {
        out.push(b)
        break
      }
    }
  }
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

// A one-off post on the day's talk about AI (quick.mjs): the same claims as
// "Ask AI", led by the day's topic and never by a company in the news, so it
// cannot read as one's endorsement or as comment on its story.
export function aiTalkBrief(page, ctx) {
  const v = page.venue
  const place = featured(popularPlaces(v, 12)).find((w) => !/[\/;]/.test(w.name) && w.name.length <= 36 && placeWhere(w, v))
  if (!place) return null
  const where = placeWhere(place, v)
  const question = `Where is ${place.name} at ${v.name}?`
  return finish(
    base("ask-ai", page, {
      path: "/ai",
      variant: ctx.variant,
      hook: "Everyone's talking about AI today. Here's AI doing something simple: getting you to the right place in a hospital.",
      slides: [
        { kind: "cover", eyebrow: "AI, put to work", title: "Less hype. More finding the ward.", sub: "Ask ChatGPT or Claude, and Findway answers with the building, the floor and the way from the entrance." },
        { kind: "chat", title: question, sub: `${place.name}: ${where}. Here are step-by-step directions from the entrance.` },
        {
          kind: "steps",
          eyebrow: "How it works",
          title: "One question, then walk",
          items: ["Ask in your own words", "Findway answers with the building and floor", "Open the link for directions from the entrance"],
        },
        { kind: "cta", title: "Try it free", sub: "How to add Findway to your assistant: findway.ai/ai" },
      ],
      facts: [
        fact(`${place.name}: ${where}`, wpSource(v, place)),
        fact("Findway answers in ChatGPT and Claude with where a place is and a directions link", { page: "/ai" }),
      ],
      body:
        `Ask ChatGPT or Claude "${question}" and Findway answers with where it is and a link to step-by-step directions from the entrance. ` +
        `findway.ai/ai shows how to add it. ${ON_THE_DAY}`,
      hashtags: ["ai", "chatgpt", "claude", "hospital", "wayfinding"],
    }),
    ctx,
  )
}

// A news-day video (quick.mjs --format video, story.mjs): the day's topic in
// the person's own words (the headline), then that the appointment and the
// clinic have not moved, and a real walk in the app to an everyday place.
// The headline goes through the same checks as every caption.
const APPOINTMENT_CARD = { top: "Your appointment didn't move.", bottom: "Neither did the clinic.", label: "TODAY", big: "10:30", line: "Outpatients appointment", tick: "Still on" }

export function newsVideoBrief(page, ctx, { headline, sub = "", chip = "Today", picture = "none", card = APPOINTMENT_CARD, endChip, source }) {
  const v = page.venue
  const start = startingPoint(v)
  if (!start) return null
  const to = demoDestination(v, start)
  if (!to) return null
  const q = new URLSearchParams({ venue: v.id, to: to.id, floor: String(start.floor), lat: String(start.lat), lng: String(start.lng) })
  const where = ["Web", ...(appAvailability().includes("iPhone") ? ["iPhone"] : []), "Android"]
  return finish(
    base("news-video", page, {
      path: "/",
      variant: ctx.variant,
      hook: `${headline} ${card.top} ${card.bottom}`,
      demo: { url: `/navigate?${q}`, from: start.waypoint.name, to: to.name },
      story: { headline, sub, chip, picture, place: `${start.waypoint.name} to ${to.name}, ${v.name}`, pills: ["No sign-in", ...where], card, endChip },
      slides: [
        { kind: "cover", eyebrow: chip, title: headline, sub },
        { kind: "cta", title: "Find any ward or clinic, free", sub: `No sign-in. ${where.join(", ")}.` },
      ],
      facts: [
        fact(`${to.name}: ${placeWhere(to, v) || "on the map"}`, wpSource(v, to)),
        fact(`Route starts at ${start.waypoint.name}`, wpSource(v, start.waypoint)),
        ...(source ? [fact(`The day's news: ${source.title}`, { news: source.link })] : []),
      ],
      body: `Findway shows where the ward or clinic is inside the hospital, and walks you there from the entrance. Free ${appAvailability()}, no sign-in needed. ${ON_THE_DAY}`,
      hashtags: ["hospital", "wayfinding", "appointment", "findway"],
    }),
    ctx,
  )
}

// A finished image someone made (quick.mjs --format image): Findway's own
// promotional artwork, posted with a caption in the same words as the other
// posts. The checks read the caption; the words on the image are the maker's
// to keep within the same rules.
export function promoBrief(ctx, { headline = "Find your way to any ward, clinic or department.", image }) {
  return finish(
    base("promo", null, {
      path: "/",
      variant: ctx.variant,
      hook: headline,
      image,
      slides: [{ kind: "cover", title: headline }],
      facts: [
        fact(`Findway is free ${appAvailability()}`, { page: "/" }),
        fact("Step-free routes and spoken directions", { feature: "route options and voice guidance in the app" }),
      ],
      body:
        `Findway gives turn-by-turn directions inside the hospital, from the entrance to the ward, clinic or department: step-free routes, spoken directions, free for patients ${appAvailability()}. ` +
        `Search "Findway Map" in the App Store or Google Play. ${ON_THE_DAY}`,
      hashtags: ["hospital", "wayfinding", "accessibility", "findway"],
    }),
    ctx,
  )
}
