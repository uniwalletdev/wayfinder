// Promote discovered map PDFs into the approved download list. Unchanged
// policy from backup/legacy-world-pipeline's scripts/world/approve-plans.mjs
// — only "high" confidence signals, only URLs on the hospital's OWN website
// host, no human looking at each PDF (the same two guardrails already
// applied to the NHS pipeline this mirrors).
//
// Run: node scripts/world/site-plans/approve.mjs --countries US,CA
import { dataPath, readJson, writeJson, log } from "../../nhs/lib/paths.mjs"
import { onTrustDomain } from "../../nhs/lib/discovery-match.mjs"
import { mappedVenueNames, mappedVenueFor } from "../../nhs/lib/mapped.mjs"
import { countriesFromArgs } from "./lib.mjs"
import { unarchived } from "../lib/wayback.mjs"

const STAGE = "site-plans-approve"
const COUNTRIES = countriesFromArgs()
// --include-medium: also take medium-confidence floor plans and site maps (same
// kinds, PDF only, the hospital's own website). More of them are not maps, so
// what this adds is for hospitals that have nothing, and is reviewed before
// publishing (scripts/world/publish-site-plans.mjs --review-csv).
const INCLUDE_MEDIUM = process.argv.includes("--include-medium")
// --images: also take maps published as pictures (JPEG, PNG, GIF, WebP). Their
// words are read with OCR (scripts/maps/extract-image.mjs), so they need it
// installed on this computer.
const INCLUDE_IMAGES = process.argv.includes("--images")

const APPROVED_KINDS = new Set(["floor-plan", "site-map"])
const USABLE_FORMATS = new Set(INCLUDE_IMAGES ? ["pdf", "image"] : ["pdf"])
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|tiff?)$/i

// The file name to save a download under: a picture keeps its own extension
// (draft and build tell PDFs and pictures apart by it).
function extensionFor(candidate) {
  if ((candidate.format ?? "pdf") !== "image") return "pdf"
  const names = [fileNameOf(candidate.url)]
  try {
    const u = new URL(candidate.url)
    for (const k of ["doc", "file", "filename", "download"]) if (u.searchParams.get(k)) names.push(u.searchParams.get(k))
  } catch {}
  for (const n of names.reverse()) {
    const m = IMAGE_EXT.exec(n.trim())
    if (m) return m[1].toLowerCase().replace("jpeg", "jpg").replace("tiff", "tif")
  }
  return "jpg"
}

function fileNameOf(url) {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "")
  } catch {
    return ""
  }
}

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\.(pdf|png|jpe?g|gif|webp|bmp|tiff?)$/i, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function informativeFilename(slug) {
  return (
    slug.length >= 6 &&
    /[a-z]{4}/.test(slug) &&
    !/^[0-9-]+$/.test(slug) &&
    !/^[0-9a-f]{16,}$/.test(slug.replace(/-/g, ""))
  )
}

function shortHash(s) {
  let h = 0
  for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0
  return h.toString(36)
}

function slugFor(candidate) {
  const fromFile = slugify(fileNameOf(candidate.url))
  // A name in Chinese (or any script without Latin letters) slugifies to
  // nothing, and every such hospital would share "-map": the OSM id keeps them apart.
  const byName = slugify(candidate.hospitalName) || `hospital-${String(candidate.hospitalId ?? candidate.id ?? "").replace(/[^a-z0-9]+/gi, "-").toLowerCase() || shortHash(candidate.url)}`
  const slug = informativeFilename(fromFile) ? fromFile : `${byName}-map`
  return /^[0-9]/.test(slug) ? `site-${slug}` : slug
}

// The registrable part of a host: dam.ahn.org and hospital.ahn.org are both
// ahn.org, the health system's own website.
function siteOf(url) {
  const h = hostOf(url)
  if (!h) return null
  const parts = h.split(".")
  const keep = parts.length > 2 && parts.at(-1).length === 2 && ["co", "com", "org", "net", "gov", "edu", "ac"].includes(parts.at(-2)) ? 3 : 2
  return parts.slice(-keep).join(".")
}
// A saved copy from the Internet Archive (scripts/world/wayback-maps.mjs) is
// judged by the hospital address it was saved from.
const ownWebsite = (url, website) => {
  const real = unarchived(url)
  return onTrustDomain(real, [website]) || (siteOf(real) && siteOf(real) === siteOf(website))
}

// Metres between two points, for "is that mapped venue this hospital?".
function metres(a, b) {
  const k = Math.PI / 180
  const x = (b.lng - a.lng) * k * Math.cos(((a.lat + b.lat) / 2) * k)
  const y = (b.lat - a.lat) * k
  return Math.hypot(x, y) * 6371000
}

function hostOf(url) {
  try {
    return new URL(url).host.replace(/^www\./i, "").toLowerCase()
  } catch {
    return null
  }
}

function documentKeys(candidate) {
  const name = fileNameOf(candidate.url).toLowerCase()
  if (!name) return []
  const keys = [`${candidate.hospitalCode}::${name}`]
  try {
    const { pathname, search } = new URL(candidate.url)
    if (informativeFilename(slugify(name))) keys.push(`any-hospital::${pathname}${search}`)
  } catch {
    // A URL that won't parse can't be compared by path; the filename key stands.
  }
  return keys
}

function betterUrl(a, b) {
  const rank = (url) => {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      return [1, 99, 9999]
    }
    return [parsed.protocol === "https:" ? 0 : 1, [...parsed.searchParams].length, url.length]
  }
  const [aSecure, aParams, aLength] = rank(a)
  const [bSecure, bParams, bLength] = rank(b)
  if (aSecure !== bSecure) return aSecure < bSecure
  if (aParams !== bParams) return aParams < bParams
  return aLength < bLength
}

function approveCountry(countryCode, mappedVenues) {
  const candidatesPath = dataPath("world", `plan-candidates-${countryCode.toLowerCase()}.json`)
  const sourcesPath = dataPath("world", `plan-sources-${countryCode.toLowerCase()}.json`)

  const candidatesDoc = readJson(candidatesPath)
  if (!candidatesDoc) {
    log(STAGE, `${countryCode}: no plan-candidates file — discover.mjs found nothing or wasn't run`)
    return
  }

  const sourcesDoc = readJson(sourcesPath, { sources: [] })
  const existingUrls = new Set(sourcesDoc.sources.filter((s) => s.url).map((s) => s.url))
  const usedSlugs = new Set(sourcesDoc.sources.map((s) => s.slug))
  for (const venue of mappedVenues) usedSlugs.add(venue.slug)

  const preferredUrl = new Map()
  for (const candidate of candidatesDoc.candidates ?? []) {
    for (const key of documentKeys(candidate)) {
      const held = preferredUrl.get(key)
      if (!held || betterUrl(candidate.url, held)) preferredUrl.set(key, candidate.url)
    }
  }

  // Why each attributed map document was not approved, for funnel checks:
  // data/world/plan-unapproved-<cc>.json.
  const unapproved = []
  const skip = (why) => unapproved.push({ url: currentCandidate.url, hospitalName: currentCandidate.hospitalName, website: currentCandidate.website, reason: why })
  let currentCandidate = null
  const hospitalsDoc = readJson(dataPath("world", `hospitals-${countryCode.toLowerCase()}.json`), { hospitals: [] })
  const positions = new Map((hospitalsDoc.hospitals ?? []).filter((h) => Number.isFinite(h.lat)).map((h) => [h.code, { lat: h.lat, lng: h.lng }]))
  const approved = []
  const rejected = { lowConfidence: 0, wrongKind: 0, offDomain: 0, alreadyApproved: 0, badUrl: 0, alreadyMapped: 0, duplicateDocument: 0, unusableFormat: 0 }

  for (const candidate of candidatesDoc.candidates ?? []) {
    currentCandidate = candidate
    if (candidate.confidence !== "high" && !(INCLUDE_MEDIUM && candidate.confidence === "medium")) { rejected.lowConfidence++; continue }
    if (!APPROVED_KINDS.has(candidate.kind)) { rejected.wrongKind++; continue }
    const format = candidate.format ?? "pdf"
    if (!USABLE_FORMATS.has(format)) { skip(`format not used: ${format}`); rejected.unusableFormat++; continue }
    if (existingUrls.has(candidate.url)) { rejected.alreadyApproved++; continue }

    const host = hostOf(unarchived(candidate.url))
    if (!host) { rejected.badUrl++; continue }
    if (!ownWebsite(candidate.url, candidate.website)) { skip("off the hospital's website"); rejected.offDomain++; continue }

    if (documentKeys(candidate).some((key) => preferredUrl.get(key) !== candidate.url)) {
      skip("a copy of a document listed under another address")
      rejected.duplicateDocument++
      continue
    }

    // A hand-built venue in the app with a matching name is this hospital only
    // when it is where this hospital is: a UK "Royal" venue says nothing about
    // a US "Royal Oak" map.
    const covered = mappedVenueFor(`${candidate.linkText ?? ""} ${fileNameOf(candidate.url)}`, mappedVenues, null)
    const here = positions.get(candidate.hospitalCode)
    const coveredAt = covered ? mappedVenues.find((v) => v.slug === covered.slug) : null
    if (covered && (!here || !coveredAt || metres(here, coveredAt) < 2000)) { skip(`already mapped in the app (${covered.matchedName})`); rejected.alreadyMapped++; continue }

    let slug = slugFor(candidate)
    if (usedSlugs.has(slug)) {
      let n = 2
      while (usedSlugs.has(`${slug}-${n}`)) n++
      slug = `${slug}-${n}`
    }
    usedSlugs.add(slug)

    approved.push({
      slug,
      file: `map/world/auto/${countryCode.toLowerCase()}/${slug}.${extensionFor(candidate)}`,
      format: candidate.format ?? "pdf",
      url: candidate.url,
      sha256: null,
      hospitalCode: candidate.hospitalCode,
      hospitalName: candidate.hospitalName,
      countryCode,
      linkText: candidate.linkText,
      kind: candidate.kind,
      approvedAt: new Date().toISOString(),
      approvedBy: candidate.confidence === "high" ? "auto:high-confidence-official-domain" : "auto:medium-confidence-official-domain",
    })
  }

  log(STAGE, `${countryCode}: ${candidatesDoc.candidates?.length ?? 0} candidates -> ${approved.length} approved`)
  log(STAGE, `${countryCode}: rejected: ${JSON.stringify(rejected)}`)

  writeJson(dataPath("world", `plan-unapproved-${countryCode.toLowerCase()}.json`), { generatedAt: new Date().toISOString(), count: unapproved.length, documents: unapproved })
  sourcesDoc.sources = [...sourcesDoc.sources, ...approved]
  writeJson(sourcesPath, sourcesDoc)
  log(STAGE, `${countryCode}: plan-sources now lists ${sourcesDoc.sources.length} source(s)`)
}

const mappedVenues = mappedVenueNames()
for (const countryCode of COUNTRIES) {
  approveCountry(countryCode, mappedVenues)
}
log(STAGE, "done")
