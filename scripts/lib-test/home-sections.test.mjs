// Checks what the home screen leads with (src/lib/home-sections.ts): groups
// with inside maps, then single mapped hospitals, then the others near you.
//
// Run: node scripts/lib-test/home-sections.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { homeSections } = await import(fileURLToPath(new URL("../../src/lib/home-sections.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const v = (id, lat, lng, mapped, country = "GB", extra = {}) => ({ id, slug: id, name: id, category: "hospital", visibility: "public", center: { lat, lng }, country, mapped, ...extra })
const venues = [
  v("gosh", 51.5225, -0.1202, true),
  v("barts", 51.5175, -0.1, true),
  v("royal-london", 51.518, -0.059, true),
  v("uch", 51.5246, -0.1357, false),
  v("whittington", 51.566, -0.138, true),
  v("manchester", 53.46, -2.23, true),
  v("hopkins", 39.296, -76.592, true, "US"),
  v("local-a", 51.523, -0.121, false),
  v("local-b", 51.53, -0.12, false),
  v("cuh", 52.17, 0.14, true, "GB", { illustrative: true }),
]
const byKey = new Map(venues.map((x) => [x.id, x]))
const m = (key, lat, lng) => ({ key, name: key, lat, lng })
const groups = [
  { id: "bh", trust: "R1H", name: "Barts Health", short: "Barts Health", badge: "BH", color: "#000", aliases: [], members: [m("barts", 51.5175, -0.1), m("royal-london", 51.518, -0.059)] },
  { id: "uclh", trust: "RRV", name: "UCLH", short: "UCLH", badge: "UC", color: "#000", aliases: [], members: [m("uch", 51.5246, -0.1357)] },
]
const here = { lat: 51.522, lng: -0.12 }

group("with a position, in the UK")
{
  const s = homeSections({ venues, groups, venueByKey: byKey, ref: here, country: "GB" })
  check("only groups with an inside map", s.groups.map((g) => g.group.id).join() === "bh", s.groups.map((g) => g.group.id))
  check("a group's mapped hospitals first", s.groups[0].members.every((r) => r.venue?.mapped))
  const names = s.mapped.map((x) => x.venue.id)
  check("single mapped hospitals, nearest first, UK before abroad", names[0] === "gosh" && names.indexOf("hopkins") === names.length - 1, names)
  check("a group's hospitals are not listed again", !names.includes("barts") && !names.includes("royal-london"))
  check("illustrative layouts are left out", !names.includes("cuh"))
  check("others: unmapped only, nearest first", s.others.every((x) => !x.venue.mapped) && s.others[0].venue.id === "local-a", s.others.map((x) => x.venue.id))
  check("the count is every real inside map", s.mappedTotal === 6, s.mappedTotal)
}

group("without a position")
{
  const s = homeSections({ venues, groups, venueByKey: byKey, ref: null, country: "GB" })
  check("groups and mapped hospitals still lead", s.groups.length === 1 && s.mapped.length === 4)
  check("no 'near you' list without a position", s.others.length === 0)
}

group("in a country with no groups")
{
  const s = homeSections({ venues, groups, venueByKey: byKey, ref: { lat: 39.29, lng: -76.6 }, country: "US" })
  check("its own mapped hospitals first", s.mapped[0].venue.id === "hopkins", s.mapped.map((x) => x.venue.id))
}

report()
