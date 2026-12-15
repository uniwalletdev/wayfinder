// Writes ios/App/App/FindwaySiriPhrases.swift: everything Siri listens for.
//
// Siri only hands a request to an app when it matches a phrase the app ships,
// and Apple allows 10 Siri actions and 1,000 phrases per app. So the phrases
// are generated here, from the mapped hospitals (any country) and from what
// visitors look for, and kept under that limit (counting each hospital or
// place filled into a phrase as one phrase, the strictest reading).
//
//   - general asks: "Findway, I'm lost", "Where is my ward with Findway"
//     (Siri then asks which place and which hospital);
//   - a hospital in the phrase: "Findway, Great Ormond Street" (asks the place);
//   - a place in the phrase: "Findway, find the pharmacy" (asks the hospital).
//
// Run after hospitals are mapped: node scripts/siri-phrases.mjs
import { register } from "node:module"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

register(new URL("./lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const { listPublicVenues } = await import(path.join(ROOT, "src/lib/venues/index.ts"))
const { SIRI_LANGS, SIRI_LOCALES, SIRI_PHRASE_KEYS, SIRI_DIALOG_KEYS, SIRI_FACILITY_KEYS } = await import(path.join(ROOT, "src/lib/siri-locales.ts"))

export const PHRASE_LIMIT = 1000
// Headroom for hospitals mapped before the next app update regenerates this.
const BUDGET = 960

const APP = "\\(.applicationName)"

// ---- What people ask, with no hospital or place in the phrase ---------------
const ASKS = [
  "find a ward", "find a place", "find a department", "find a clinic", "find a room", "find a unit",
  "find my ward", "find my clinic", "find my appointment", "find my way", "find my way inside",
  "where is my ward", "where is my clinic", "where is my appointment", "where do I go", "where should I go",
  "I'm lost", "I am lost", "help me find my way", "help me find a ward", "help me find a clinic",
  "take me to a ward", "take me to my appointment", "take me to a clinic", "get me to my ward",
  "directions", "hospital directions", "directions in a hospital", "directions inside", "directions to a ward",
  "directions to a clinic", "directions to a department", "show me the way", "show me where to go",
  "navigate", "navigate the hospital", "guide me", "start directions", "search", "search a hospital",
  "find a hospital", "find a ward in a hospital", "find a medical center", "medical center directions",
  "find a place in a hospital", "which way", "which way do I go", "how do I get to my ward",
  "how do I get to my appointment", "visiting a patient", "find a patient's ward",
]
// Said before the app name: "<ask> with Findway".
const ASKS_BEFORE = [
  "Find a ward", "Find a place", "Find a clinic", "Find a department", "Find my ward", "Find my way",
  "Where is my ward", "Where is my clinic", "Where is my appointment", "Where do I go", "Directions",
  "Hospital directions", "Directions in a hospital", "Show me the way", "Navigate the hospital", "Help me find my way",
  "Take me to my ward", "Take me to my appointment", "Get directions", "Search",
]
const general = [
  `${APP}`.length ? null : null,
  ...ASKS.map((a) => `${APP} ${a}`),
  ...ASKS_BEFORE.map((a) => `${a} with ${APP}`),
  ...ASKS_BEFORE.slice(0, 12).map((a) => `${a} in ${APP}`),
  `Ask ${APP} where to go`, `Ask ${APP} where my ward is`, `Ask ${APP} for directions`, `Ask ${APP} the way`,
  `Open ${APP} directions`, `Open ${APP} search`, `Use ${APP}`, `Start ${APP} directions`,
  `${APP} directions in a hospital`,
].filter((p, i, all) => p && all.indexOf(p) === i)

// ---- Places people look for (spoken name -> what Findway searches) ----------
const FACILITIES = [
  ["pharmacy", "pharmacy"], ["A&E", "emergency department"], ["A and E", "emergency department"],
  ["emergency department", "emergency department"], ["ER", "emergency department"], ["emergency room", "emergency department"],
  ["X-ray", "X-ray"], ["radiology", "radiology"], ["toilets", "toilets"], ["restroom", "toilets"],
  ["café", "café"], ["cafe", "café"], ["restaurant", "restaurant"], ["main entrance", "main entrance"],
  ["entrance", "entrance"], ["reception", "reception"], ["car park", "car park"], ["parking", "car park"],
  ["outpatients", "outpatients"], ["maternity", "maternity"], ["children's ward", "children's ward"],
  ["blood tests", "blood tests"], ["phlebotomy", "phlebotomy"], ["lifts", "lift"], ["elevator", "lift"],
  ["chapel", "chapel"], ["cash machine", "cash machine"], ["PALS", "PALS"], ["MRI", "MRI"], ["CT scan", "CT"],
  ["ultrasound", "ultrasound"], ["day surgery", "day surgery"], ["cancer centre", "cancer"], ["eye clinic", "eye clinic"],
]
const FACILITY_PHRASES = [`${APP} find the \\(\\.$facility)`, `${APP} \\(\\.$facility)`, `Where is the \\(\\.$facility) with ${APP}`]

// ---- Hospitals with an inside map, in any country ----------------------------
const PHRASES_PER_HOSPITAL = [`${APP} \\(\\.$hospital)`, `${APP} at \\(\\.$hospital)`, `Directions at \\(\\.$hospital) with ${APP}`]

// What people call a hospital: the name without the parts nobody says.
function cleanName(name) {
  return name
    .replace(/\s+[—–-]\s+(Grounds.*|Level \d+.*|Oxford Road Campus|City Campus.*)$/i, "")
    .replace(/\s+(Outpatients|Elective Surgical Hub)$/i, "")
    .replace(/\s*\(.*?\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}
function shortName(name) {
  const s = name
    .replace(/^The\s+/i, "")
    .replace(/\s+(&|and)\s+District\b.*$/i, "")
    .replace(/,?\s+(Main|Downtown|Saint Marys|Scottsdale|Phoenix)\s+Campus$/i, "")
    .replace(/,\s*[^,]+$/, "")
    .replace(/\s+(University\s+)?(Hospital|Medical Center|Medical Centre|Infirmary|General Hospital)$/i, "")
    .replace(/\s+(University|District General|General|Community|District)$/i, "")
    .trim()
  return s.split(/\s+/).length >= 1 && s.length >= 4 && s !== name ? s : null
}

const venues = listPublicVenues().filter((v) => v.category === "hospital" && !v.illustrative && (v.waypoints?.length ?? 0) > 0)
// A short name only when it points at one hospital and says enough on its
// own: "Great Ormond Street", not "Queen Elizabeth" (Woolwich, Birmingham and
// King's Lynn) or "Baptist".
const GENERIC = /^(Queen'?s?|King'?s?|Royal|General|University|Baptist|Community|District|County|St \w+'?s?|Princess|Prince|Queen [\w']+|North|South|East|West|Central|City|Medical City)$/i
const fulls = venues.map((v) => cleanName(v.name))
const shortCount = new Map()
for (const full of new Set(fulls)) {
  const sh = shortName(full)
  if (sh) shortCount.set(sh.toLowerCase(), (shortCount.get(sh.toLowerCase()) ?? 0) + 1)
}
const titles = new Map() // spoken title -> name sent to Findway's server
for (const full of fulls) {
  const sh = shortName(full)
  const short = sh && shortCount.get(sh.toLowerCase()) === 1 && !GENERIC.test(sh) && !fulls.some((f) => f.toLowerCase() === sh.toLowerCase()) ? sh : null
  for (const t of [full, short]) {
    if (!t || /[\\"]/.test(t)) continue
    if (!titles.has(t.toLowerCase())) titles.set(t.toLowerCase(), { title: t, query: full })
  }
}
let hospitals = [...titles.values()]

const fixed = general.length + FACILITIES.length * FACILITY_PHRASES.length
const room = Math.floor((BUDGET - fixed) / PHRASES_PER_HOSPITAL.length)
if (hospitals.length > room) {
  // Over budget: full names first (each hospital keeps one way to be said).
  const fulls = hospitals.filter((h) => h.title === h.query)
  const shorts = hospitals.filter((h) => h.title !== h.query)
  hospitals = [...fulls, ...shorts].slice(0, room)
}
const total = fixed + hospitals.length * PHRASES_PER_HOSPITAL.length
if (total > PHRASE_LIMIT) throw new Error(`${total} phrases is over Apple's ${PHRASE_LIMIT}`)

const swiftStr = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
const phrase = (s) => `"${s}"` // already Swift interpolation syntax
const enumBlock = (name, title, items) => `@available(iOS 16.0, *)
enum ${name}: String, AppEnum {
${items.map((it, i) => `    case c${i} = ${swiftStr(it.title)}`).join("\n")}

    static var typeDisplayRepresentation: TypeDisplayRepresentation = ${swiftStr(title)}
    static var caseDisplayRepresentations: [${name}: DisplayRepresentation] = [
${items.map((it, i) => `        .c${i}: ${swiftStr(it.title)},`).join("\n")}
    ]

    // What Findway's server is asked for.
    var query: String {
        switch self {
${items.map((it, i) => `        case .c${i}: return ${swiftStr(it.query)}`).join("\n")}
        }
    }
}`

const out = `// Generated by scripts/siri-phrases.mjs: do not edit by hand.
// ${hospitals.length} hospital names, ${FACILITIES.length} places, ${total} phrases in all (Apple's limit is ${PHRASE_LIMIT}).
import AppIntents

${enumBlock("SiriHospital", "Hospital", hospitals)}

${enumBlock("SiriFacility", "Place", FACILITIES.map(([title, query]) => ({ title, query })))}

@available(iOS 16.0, *)
struct FindwayShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: FindPlaceIntent(),
            phrases: [
${general.map((p) => `                ${phrase(p)},`).join("\n")}
            ]
        )
        AppShortcut(
            intent: FindPlaceAtHospitalIntent(),
            phrases: [
${PHRASES_PER_HOSPITAL.map((p) => `                ${phrase(p)},`).join("\n")}
            ]
        )
        AppShortcut(
            intent: FindFacilityIntent(),
            phrases: [
${FACILITY_PHRASES.map((p) => `                ${phrase(p)},`).join("\n")}
            ]
        )
    }
}
`
writeFileSync(path.join(ROOT, "ios/App/App/FindwaySiriPhrases.swift"), out)
// ---- Other languages: <lang>.lproj/AppShortcuts.strings and Localizable.strings
// AppShortcuts.strings maps each English phrase (app name ${applicationName},
// parameters ${hospital} and ${facility}) to the phrase in that language.
const shipped = new Set([...general, ...PHRASES_PER_HOSPITAL, ...FACILITY_PHRASES])
const toSwift = (k) => k.replace("{app}", APP).replace("{hospital}", "\\(\\.$hospital)").replace("{facility}", "\\(\\.$facility)")
const toStrings = (k) => k.replace("{app}", "${applicationName}").replace("{hospital}", "${hospital}").replace("{facility}", "${facility}")
for (const k of SIRI_PHRASE_KEYS) if (!shipped.has(toSwift(k))) throw new Error(`Translated phrase "${k}" is not one the app ships`)
for (const k of SIRI_FACILITY_KEYS) if (!FACILITIES.some(([t]) => t === k)) throw new Error(`Translated place "${k}" is not one the app ships`)
const esc = (v) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
const line = (k, v) => `"${esc(k)}" = "${esc(v)}";`
for (const lang of SIRI_LANGS) {
  const loc = SIRI_LOCALES[lang]
  const dir = path.join(ROOT, `ios/App/App/${lang}.lproj`)
  mkdirSync(dir, { recursive: true })
  const head = `/* Generated by scripts/siri-phrases.mjs from src/lib/siri-locales.ts: do not edit by hand. */\n`
  writeFileSync(
    path.join(dir, "AppShortcuts.strings"),
    head + SIRI_PHRASE_KEYS.map((k) => line(toStrings(k), toStrings(loc.phrases[k]))).join("\n") + "\n"
  )
  writeFileSync(
    path.join(dir, "Localizable.strings"),
    head +
      [...SIRI_DIALOG_KEYS.map((k) => line(k, loc.dialogs[k])), ...SIRI_FACILITY_KEYS.map((k) => line(k, loc.facilities[k]))].join("\n") +
      "\n"
  )
}

console.log(`${hospitals.length} hospital names, ${general.length} general phrases, ${FACILITIES.length} places: ${total} phrases; ${SIRI_LANGS.length} other languages`)
