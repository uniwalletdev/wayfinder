// Checks Siri: what /api/siri says and opens (src/lib/siri-answer.ts), and
// that the phrases the iPhone app ships (ios/App/App/FindwaySiriPhrases.swift,
// from scripts/siri-phrases.mjs) keep to Apple's rules.
//
// Run: node scripts/lib-test/siri.test.mjs
import { register } from "node:module"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const SRC = new URL("../../src/lib/", import.meta.url)
const { siriAnswer } = await import(fileURLToPath(new URL("siri-answer.ts", SRC)))
const { findPlace } = await import(fileURLToPath(new URL("mcp/hospital-tools.ts", SRC)))
const { SEED_VENUES } = await import(fileURLToPath(new URL("venues/index.ts", SRC)))
const { SIRI_LANGS, SIRI_LOCALES, SIRI_PHRASE_KEYS, SIRI_DIALOG_KEYS, SIRI_FACILITY_KEYS, siriLangOf, siriTipPhrase } = await import(fileURLToPath(new URL("siri-locales.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const base = new URL("https://findway.ai")
const ask = (h, p) => siriAnswer(findPlace(SEED_VENUES, h, p, base), h, p)

group("what Siri says")
{
  const k = ask("Great Ormond Street", "Kangaroo Ward")
  check("a mapped ward is found, with where it is", k.status === "found" && /Kangaroo Ward/.test(k.spoken) && /Level 2/.test(k.spoken), k.spoken)
  check("and opens its directions on findway.ai", k.url?.startsWith("https://findway.ai/"), k.url)
  const m = ask("Great Ormond Street", "Zzyzx Unit")
  check("a place not on the map says so and opens the hospital", m.status === "no_match" && !!m.url, m.spoken)
  const n = ask("Mars General Hospital", "X-ray")
  check("an unknown hospital says so, with no link", n.status === "no_hospital" && n.url === null, n.spoken)
  const j = ask("Johns Hopkins", "pharmacy")
  check("hospitals outside the UK are found too", j.status !== "no_hospital", j.status)
}

group("the phrases the app ships")
{
  const swift = readFileSync(new URL("../../ios/App/App/FindwaySiriPhrases.swift", import.meta.url), "utf8")
  const phrases = [...swift.matchAll(/^\s+"(.*\\\(\.applicationName\).*)",$/gm)].map((m) => m[1])
  const cases = (name) => {
    const block = swift.slice(swift.indexOf(`enum ${name}`))
    return [...block.slice(0, block.indexOf("static var")).matchAll(/case c\d+ = /g)].length
  }
  const hospitals = cases("SiriHospital")
  const places = cases("SiriFacility")
  const total = phrases.reduce((n, p) => n + (p.includes("$hospital") ? hospitals : p.includes("$facility") ? places : 1), 0)
  check("at most 1,000 phrases, counting each name filled in", total <= 1000, total)
  check("every phrase names the app once", phrases.every((p) => p.split("\\(.applicationName)").length === 2))
  check("no phrase twice", new Set(phrases).size === phrases.length)
  check("hospitals outside the UK are known by name", /"Johns Hopkins"/.test(swift))
  check("no hospital name twice", (() => { const t = [...swift.matchAll(/case c\d+ = (".*")/g)].map((m) => m[1].toLowerCase()); return new Set(t).size === t.length })())
}

group("Siri in other languages")
{
  const swift = readFileSync(new URL("../../ios/App/App/FindwaySiriPhrases.swift", import.meta.url), "utf8")
  const shippedPlaces = [...swift.slice(swift.indexOf("enum SiriFacility")).matchAll(/case c\d+ = "(.*)"/g)].map((m) => m[1])
  const slots = (t) => ["{app}", "{hospital}", "{facility}"].map((k) => t.split(k).length - 1).join()
  const specs = (t) => (t.match(/%(\d\$)?@/g) ?? []).sort().join()
  for (const lang of SIRI_LANGS) {
    const loc = SIRI_LOCALES[lang]
    const phrases = SIRI_PHRASE_KEYS.map((k) => loc.phrases[k])
    check(`${lang}: every phrase translated, with the app named once and the same slots`, SIRI_PHRASE_KEYS.every((k) => loc.phrases[k] && slots(loc.phrases[k]) === slots(k)))
    check(`${lang}: no phrase twice`, new Set(phrases).size === phrases.length)
    check(`${lang}: every dialog translated, keeping its %@`, SIRI_DIALOG_KEYS.every((k) => loc.dialogs[k] && specs(loc.dialogs[k]) === specs(k)))
    // What the place list reads as in this language: translated, else English.
    const names = shippedPlaces.map((p) => (loc.facilities[p] ?? p).toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""))
    check(`${lang}: no two places read the same`, new Set(names).size === names.length, names.filter((n, i) => names.indexOf(n) !== i))
    const files = ["AppShortcuts.strings", "Localizable.strings"].map((f) => readFileSync(new URL(`../../ios/App/App/${lang}.lproj/${f}`, import.meta.url), "utf8"))
    check(`${lang}: the app's files are up to date (node scripts/siri-phrases.mjs)`, phrases.every((p) => files[0].includes(p.replace("{app}", "${applicationName}").replace("{hospital}", "${hospital}").replace("{facility}", "${facility}"))) && SIRI_FACILITY_KEYS.every((k) => files[1].includes(loc.facilities[k])))
  }
  check("every translated place is one the app ships", SIRI_FACILITY_KEYS.every((k) => shippedPlaces.includes(k)))
  check("a Spanish phone gets Spanish", siriLangOf("es-MX") === "es" && siriLangOf("zh-Hans-CN") === "zh-Hans")
  check("English and others get English", siriLangOf("en-GB") === null && siriLangOf("pl-PL") === null && siriLangOf("zh-TW") === null)
  check("the tip says a real phrase", siriTipPhrase("es", "ward") === "Oye Siri, Findway busca una sala" && siriTipPhrase(null, "ward") === "Hey Siri, Findway find a ward")
}

report()
