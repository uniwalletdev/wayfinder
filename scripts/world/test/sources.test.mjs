// Checks for the extra website sources (lib/sources.mjs: Wikidata, health
// systems) and the Internet Archive's saved map files (lib/wayback.mjs).
//
// Run: node scripts/world/test/sources.test.mjs
import { group, check, report } from "../../nhs/test/harness.mjs"
import {
  hospitalsFromSparql, websitesFromSparql, matchHospital, hospitalIndex, addWebsite, websitesOfRow, usableWebsite, hospitalsQuery, typesFromSparql,
} from "../lib/sources.mjs"
import { sitesOf, candidateFrom } from "../lib/plans.mjs"
import { cdxQuery, latestCopies, archivedUrl, unarchived, textFromFileName, dayOf } from "../lib/wayback.mjs"
import { classifyDocument } from "../../nhs/lib/discovery-match.mjs"

group("reading Wikidata's answer")
const sparql = {
  results: {
    bindings: [
      { item: { value: "http://www.wikidata.org/entity/Q1" }, itemLabel: { value: "Abbott Northwestern Hospital" }, coord: { value: "Point(-93.2626 44.9527)" }, website: { value: "https://www.allinahealth.org/abbott-northwestern-hospital" }, operatorWebsite: { value: "https://www.allinahealth.org" } },
      { item: { value: "http://www.wikidata.org/entity/Q1" }, itemLabel: { value: "Abbott Northwestern Hospital" }, coord: { value: "Point(-93.2626 44.9527)" }, website: { value: "https://abbott.example" }, operatorWebsite: { value: "https://www.allinahealth.org" } },
      { item: { value: "http://www.wikidata.org/entity/Q2" }, itemLabel: { value: "Q2" } },
    ],
  },
}
const wd = hospitalsFromSparql(sparql)
check("one entry per hospital", wd.length === 2, JSON.stringify(wd))
check("every website kept once", wd[0].websites.length === 2 && wd[0].operatorWebsites.length === 1)
check("position read as lat/lng", Math.abs(wd[0].lat - 44.9527) < 1e-6 && Math.abs(wd[0].lng + 93.2626) < 1e-6)
check("an id used as a label is no name", wd[1].name === null)
check("operator websites by id", JSON.stringify(websitesFromSparql({ results: { bindings: [{ item: { value: "x/Q9" }, website: { value: "https://sys.example" } }] } })) === JSON.stringify({ Q9: ["https://sys.example"] }))
check("the query names the country", hospitalsQuery("US").includes('wdt:P297 "US"') && hospitalsQuery("US").includes("wd:Q16917"))
check("the query asks for one thing it needs", hospitalsQuery("US").includes("?item wdt:P856 ?website .") && hospitalsQuery("US", { need: "operator" }).includes("?item wdt:P137|wdt:P749 ?operator ."))
check("no subclass walk in the country query", !hospitalsQuery("US", { types: ["Q16917", "Q1059324"] }).includes("P279"))
const both = hospitalsFromSparql({ results: { bindings: [{ item: { value: "x/Q1" }, operator: { value: "x/Q50" } }] } }, wd)
check("a second answer adds to the first", both.length === 2 && both[0].operators.includes("Q50") && both[0].websites.length === 2)
check("kinds of hospital read", JSON.stringify(typesFromSparql({ results: { bindings: [{ type: { value: "x/Q16917" } }, { type: { value: "x/Q16917" } }] } })) === '["Q16917"]')

group("matching a Wikidata hospital to the OpenStreetMap one")
const rows = [
  { id: "osm-w1", name: "Abbott Northwestern Hospital", lat: 44.9529, lng: -93.2620 },
  { id: "osm-w2", name: "Children's Minnesota", lat: 44.9535, lng: -93.2610 },
  { id: "osm-w3", name: "Mercy Hospital", lat: 45.2, lng: -93.3, wikidata: "Q77" },
  { id: "osm-w4", name: "Abbott Northwestern Hospital", lat: 46.5, lng: -93.2 },
]
const index = hospitalIndex(rows)
check("by name nearby", matchHospital(rows, wd[0], { index })?.id === "osm-w1")
check("by Wikidata id wherever it is", matchHospital(rows, { qid: "Q77", name: "Other name", lat: 0, lng: 0 }, { index })?.id === "osm-w3")
check("the same name far away is not it", matchHospital(rows, { qid: "Q5", name: "Abbott Northwestern Hospital", lat: 47.5, lng: -93.2 }, { index }) === null)
check("a different hospital next door is not it", matchHospital(rows, { qid: "Q6", name: "Hennepin Healthcare", lat: 44.9535, lng: -93.2610 }, { index }) === null)
check("a shorter name inside the longer one", matchHospital(rows, { qid: "Q8", name: "Abbott Northwestern", lat: 44.955, lng: -93.262 }, { index })?.id === "osm-w1")
check("no position, no match", matchHospital(rows, { qid: "Q9", name: "Abbott Northwestern Hospital" }, { index }) === null)
check("the grid gives the same answer as every row", matchHospital(rows, wd[0])?.id === "osm-w1")

group("adding websites to a hospital")
const r1 = { id: "a", name: "A" }
check("the first becomes its website", addWebsite(r1, "https://a.example/", "wikidata") && r1.website === "https://a.example/" && r1.websiteFrom === "wikidata")
check("another on the same host is not added", !addWebsite(r1, "http://www.a.example/maps", "wikidata"))
check("another host is one more to search", addWebsite(r1, "https://system.example", "health-system") && r1.moreWebsites?.[0]?.url === "https://system.example")
check("every website listed", websitesOfRow(r1).length === 2)
check("an OpenStreetMap website is never replaced", (() => { const r = { website: "https://own.example" }; addWebsite(r, "https://wd.example", "wikidata"); return r.website === "https://own.example" && r.moreWebsites.length === 1 })())
check("junk is not added", !addWebsite({}, "not a url", "wikidata"))
check("social media is not a hospital site", !usableWebsite("https://www.facebook.com/hospital") && !usableWebsite("https://en.wikipedia.org/wiki/X") && usableWebsite("https://hospital.example"))

group("the search looks on every website a hospital has")
const sites = sitesOf([
  { id: "x", name: "X Hospital", website: "https://x.example", moreWebsites: [{ url: "https://system.example/x", from: "health-system" }] },
  { id: "y", name: "Y Hospital", moreWebsites: [{ url: "https://system.example/y", from: "health-system" }] },
])
const system = sites.find((s) => s.origin === "https://system.example")
check("own site and system site are both searched", sites.length === 2)
check("the system site lists both its hospitals", system?.hospitals.length === 2)
check("the system pages are seeds", system?.seeds.length === 2)

group("the Internet Archive's saved map files")
const q = cdxQuery("hospital.example")
check("asks for PDFs and pictures since 2019, subdomains too", q.includes("matchType=domain") && q.includes("from=2019") && q.includes("filter=statuscode%3A200") && q.includes("application%2Fpdf"))
const copies = latestCopies([
  ["original", "timestamp", "mimetype", "length"],
  ["http://hospital.example/files/campus-map.pdf", "20200101000000", "application/pdf", "500000"],
  ["https://www.hospital.example/files/campus-map.pdf", "20240315093000", "application/pdf", "510000"],
  ["https://hospital.example/logo.png", "20240101000000", "image/png", "4000"],
  ["bad", "x", "", ""],
])
check("the newest copy of each file", copies.length === 2 && copies.find((c) => /campus/.test(c.original))?.timestamp === "20240315093000", JSON.stringify(copies))
check("nothing from an empty answer", latestCopies([]).length === 0 && latestCopies(null).length === 0)
const url = archivedUrl("20240315093000", "https://www.hospital.example/files/campus-map.pdf")
check("the archived file itself, without the banner", url === "https://web.archive.org/web/20240315093000id_/https://www.hospital.example/files/campus-map.pdf")
check("the hospital's address inside it", unarchived(url) === "https://www.hospital.example/files/campus-map.pdf" && unarchived("https://a.example/x.pdf") === "https://a.example/x.pdf")
check("a file name as words", textFromFileName("https://h.example/docs/Campus-Map_2024.pdf") === "Campus Map 2024")
check("the archive date", dayOf("20240315093000") === "2024-03-15")
check("a saved map's name reads as a map", classifyDocument(textFromFileName("https://h.example/docs/campus-map.pdf"), "https://h.example/docs/campus-map.pdf")?.kind === "site-map")
check("a saved menu does not", classifyDocument(textFromFileName("https://h.example/docs/cafeteria-menu.pdf"), "https://h.example/docs/cafeteria-menu.pdf") === null)

group("an English NHS trust's site is not its one listed hospital's")
const trust = { origin: "https://www.somersetft.nhs.uk", hospitals: [{ id: "osm-w9", name: "Dene Barton Community Hospital" }] }
check("a map naming another hospital is not given to it", candidateFrom({ url: "https://www.somersetft.nhs.uk/m/Musgrove-Park-Hospital-Map.pdf", linkText: "Musgrove Park map" }, trust, "GB").hospitalId === null)
check("a map naming it still is", candidateFrom({ url: "https://www.somersetft.nhs.uk/m/dene-barton-map.pdf", linkText: "Dene Barton site map" }, trust, "GB").hospitalId === "osm-w9")
check("elsewhere the one hospital on a site still gets its map", candidateFrom({ url: "https://mercy.example/campus-map.pdf", linkText: "Campus map" }, { origin: "https://mercy.example", hospitals: [{ id: "m", name: "Mercy Hospital" }] }, "US").hospitalId === "m")

report()
