// Checks directions in other languages (src/lib/i18n): English written from a
// step's meaning is word for word the instruction routing writes, every
// language has every phrase, a place keeps its English sign name with the
// translation beside it, searching in another language finds the English
// place, and a voice is chosen for the language.
//
// Run: node scripts/lib-test/languages.test.mjs
import { register } from "node:module"
import assert from "node:assert/strict"
import test from "node:test"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const { buildRoute } = await import("../../src/lib/routing.ts")
const { GOSH_VENUE } = await import("../../src/lib/venues/gosh.ts")
const { stepIn, spokenIn, floorIn, placeIn } = await import("../../src/lib/i18n/directions.ts")
const { glossPlace, englishFor, GLOSSARY } = await import("../../src/lib/i18n/glossary.ts")
const { LANGS, langFromPreferences } = await import("../../src/lib/i18n/languages.ts")
const { rankWaypoints } = await import("../../src/lib/search.ts")
const { rankVoices } = await import("../../src/lib/voice.ts")

const wps = GOSH_VENUE.waypoints
const routes = []
const start = wps.find((w) => /main entrance/i.test(w.name)) ?? wps[0]
for (const dest of wps.filter((w) => w !== start).slice(0, 60)) {
  routes.push(buildRoute(start.coordinates, start.floor, dest, wps, "walking", GOSH_VENUE.trails ?? [], "stepfree", GOSH_VENUE.floorNaming))
}
const steps = routes.flatMap((r) => r.steps)

test("English from a step's meaning is the instruction routing writes", () => {
  assert.ok(steps.length > 60)
  for (const s of steps) {
    assert.ok(s.say, `step without meaning: ${s.instruction}`)
    assert.equal(stepIn(s.say, "en"), s.instruction)
  }
})

test("every language writes every step, keeping the sign name", () => {
  for (const { code } of LANGS) {
    for (const s of steps) {
      const text = stepIn(s.say, code)
      assert.ok(text && !/\{\w+\}|undefined/.test(text), `${code}: ${text}`)
      if ("place" in s.say) assert.ok(text.includes(s.say.place), `${code} keeps "${s.say.place}": ${text}`)
    }
  }
})

test("a place: English name, translation beside it", () => {
  assert.equal(placeIn("Radiology", "en"), "Radiology")
  assert.equal(placeIn("Radiology", "bn"), "⁨Radiology (রেডিওলজি (এক্স-রে))⁩")
  assert.equal(glossPlace("Main Reception", "pl"), "Recepcja główna")
  assert.equal(glossPlace("Pharmacy — Level 2", "ur"), "فارمیسی (دواخانہ)")
  assert.equal(glossPlace("Kangaroo Ward", "ro"), "Secție")
  assert.equal(glossPlace("Disney Reef", "ar"), null)
  assert.equal(glossPlace("A&E", "pa"), "ਐਮਰਜੈਂਸੀ ਵਿਭਾਗ")
})

test("floors: a hospital's own numbering stays, generic floors are translated", () => {
  assert.equal(floorIn(0, undefined, "pl"), "Parter")
  assert.equal(floorIn(2, undefined, "ro"), "Etajul 2")
  assert.equal(floorIn(-1, undefined, "ar"), "الطابق السفلي 1")
  assert.equal(floorIn(0, { groundLevel: 2 }, "bn"), "⁨Level 2⁩ (গ্রাউন্ড ফ্লোর)")
  assert.equal(floorIn(0, { groundLevel: 2 }, "en"), "Level 2 (ground floor)")
})

test("spoken steps carry no layout marks", () => {
  for (const s of steps.slice(0, 20)) for (const { code } of LANGS) assert.doesNotMatch(spokenIn(s.say, s.distance, code), /[⁨⁩]/)
  assert.match(spokenIn({ k: "arrive", place: "Pharmacy" }, 0, "pl"), /^Jesteś na miejscu: Pharmacy \(Apteka\)\. /)
})

test("every word has every language", () => {
  for (const term of GLOSSARY) for (const { code } of LANGS) if (code !== "en") assert.ok(term.t[code]?.trim(), `${term.en} ${code}`)
})

test("searching in another language finds the English place", () => {
  assert.ok(englishFor("apteka").includes("Pharmacy"))
  assert.ok(englishFor("farmacie").includes("Pharmacy"))
  assert.ok(englishFor("ফার্মেসি").includes("Pharmacy"))
  assert.ok(englishFor("الصيدلية").includes("Pharmacy"))
  assert.ok(englishFor("toalety").includes("Toilets"))
  assert.deepEqual(englishFor("x"), [])
  const label = () => ""
  const hits = rankWaypoints("toalety", wps, label)
  assert.ok(hits.length > 0 && /toilet|\bwcs?\b/i.test(hits[0].name), hits[0]?.name)
})

test("the phone's language, when Findway speaks it", () => {
  assert.equal(langFromPreferences(["pl-PL", "en-GB"]), "pl")
  assert.equal(langFromPreferences(["fr-FR", "ur-PK"]), "ur")
  assert.equal(langFromPreferences(["fr-FR"]), "en")
})

test("a voice for the language, or none", () => {
  const voices = [
    { name: "Daniel", voiceURI: "Daniel", lang: "en-GB" },
    { name: "bn-bd-x-ban-local", voiceURI: "bn-bd-x-ban-local", lang: "bn-BD" },
    { name: "Zosia", voiceURI: "Zosia", lang: "pl-PL" },
  ]
  assert.equal(rankVoices(voices, "bn-BD")?.lang, "bn-BD")
  assert.equal(rankVoices(voices, "pl-PL")?.name, "Zosia")
  assert.equal(rankVoices(voices, "ur-PK"), null)
  assert.equal(rankVoices(voices)?.lang, "en-GB")
})
