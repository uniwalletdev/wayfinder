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

report()
