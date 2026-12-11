// Deciding which links are worth following, and which PDFs are worth keeping.
//
// Extracted from discover-plans.mjs so it can be tested without a network: the
// crawl found 1 candidate in 15 trusts while a person found a real hospital map
// by hand in seconds, and every one of those misses was a matching bug rather
// than a fetching one.
//
// The example that drove this: South Tyneside and Sunderland (ODS R0B) publishes
//   https://www.stsft.nhs.uk/application/files/6417/7382/2879/SRH_Map_update.pdf
// — Sunderland Royal Hospital — linked from /our-locations/our-locations.

// Bump whenever a change would make the crawl find different things.
//
// Results carry the version that produced them, and a newer crawler re-crawls
// rather than resuming. Without that, improving the matching had no effect: a
// run reported "0 still to crawl" and exited, because every trust was already
// marked done by the version that had missed them.
//
// Lives here rather than in the script so tests can assert against it instead of
// hardcoding a number that goes stale on the next bump.
// v7: floor maps named the way US hospitals name them — "Patient Floors Map",
// "2nd Floor Map", "UWMC-floormaps" — were invisible to v6's patterns.
// v8: map pictures shown on a page as <img> (not only linked), and a link whose
// only content is a picture is read by the picture's alt text.
export const CRAWLER_VERSION = 8

// Turn a URL or filename into something the word-based patterns can read.
//
// `\bmap\b` does NOT match "SRH_Map_update.pdf", because `_` is a word character
// so there is no boundary either side of "Map". Separators, percent-encoding and
// camelCase all hide words from the patterns, so flatten them all to spaces
// before matching. Without this, any map whose link text is unhelpful — and
// plenty are just "Download" or an icon — is invisible.
export function normaliseForMatching(value) {
  let s = String(value ?? "")
  try {
    s = decodeURIComponent(s)
  } catch {
    // Malformed escapes: match against the raw string rather than giving up.
  }
  return s
    // Fold accents for the European vocabulary below: "Gebäudeplan", "hôpital",
    // "områdeskarta" match their plain-ASCII spellings. English is unaffected.
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[øØ]/g, "o")
    .replace(/[æÆ]/g, "ae")
    .replace(/[łŁ]/g, "l")
    .replace(/https?:\/\/[^/]+/i, " ") // the host contributes noise, not signal
    .replace(/([a-z])([A-Z])/g, "$1 $2") // siteMap -> site Map
    .replace(/[_\-.+%/\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

// A PDF is a candidate if its link text or filename says so. Ordered by how
// specific the signal is — that ordering becomes the confidence score, and the
// first match wins, so the indoor patterns must come first.
//
// Getting `floor-plan` vs `site-map` right is the whole point of the exercise:
// indoor plans are what this app needs and what is genuinely rare. A first pass
// over real results reported "0 indoor floor plans" while the list contained
// "hospital-map-a-floor.pdf", "southend-hospital-ground-floor-map.pdf",
// "basildon-hospital-map-level-by-level.pdf" and "DCH-Internal-Map" — all
// unmistakably interiors, all called `site-map` because only the literal phrase
// "floor plan" was recognised.
export const PDF_SIGNALS = [
  { re: /floor\s?plans?\b/i, confidence: "high", kind: "floor-plan" },
  // "ground floor map", "first floor", "B Floor"
  { re: /\b(ground|lower|upper|basement|first|second|third|fourth|fifth|mezzanine)\s?floor\b/i, confidence: "high", kind: "floor-plan" },
  { re: /\b[a-z]\s?floor\s?(map|plan)\b/i, confidence: "high", kind: "floor-plan" },
  // Sheffield Children's names its storeys by letter: "hospital-map-a-floor.pdf",
  // "Hospital map – B Floor". The storey word can sit on either side of "map".
  { re: /\bmaps?\s+[a-z]\s+floor\b/i, confidence: "high", kind: "floor-plan" },
  // Plural on either side: "Patient Floors Map", "Public Floor Maps", and run
  // together as "floormaps" — US hospitals name them all three ways.
  { re: /\bfloors?\s?(maps?|guides?)\b/i, confidence: "high", kind: "floor-plan" },
  // Ordinal storeys: "1st Floor Map", "2nd floor", "3rd & 4th Patient Floors".
  { re: /\b\d{1,2}(st|nd|rd|th)\s?floors?\b/i, confidence: "high", kind: "floor-plan" },
  // A numbered level with a map or plan somewhere in the name: "Level 2 map",
  // "map of level 3". "Level by level" has its own line below.
  { re: /\blevel\s?\d{1,2}\b.*\b(maps?|plans?)\b|\b(maps?|plans?)\b.*\blevel\s?\d{1,2}\b/i, confidence: "high", kind: "floor-plan" },
  // A sheet covering every storey is an interior map by definition.
  { re: /\blevel\s?by\s?level\b|\bby\s?floor\b/i, confidence: "high", kind: "floor-plan" },
  // Trusts that publish an "external" and an "internal" map mean outdoors and
  // indoors respectively.
  { re: /\binternal\s?(map|plan)\b/i, confidence: "high", kind: "floor-plan" },
  { re: /\b(ward|department)\s?(map|plan)\b/i, confidence: "high", kind: "floor-plan" },
  { re: /\b(site|campus|hospital|ward|department)\s?maps?\b/i, confidence: "high", kind: "site-map" },
  { re: /\bmaps?\b.*\b(hospital|site|campus|ward|department|entrance|parking)\b/i, confidence: "medium", kind: "site-map" },
  { re: /\b(hospital|site|campus)\b.*\bmaps?\b/i, confidence: "medium", kind: "site-map" },
  { re: /\bward\s?(map|guide|directory)|department\s?(map|directory)\b/i, confidence: "medium", kind: "directory" },
  // "Wayfinding maps" is what US hospitals call the booklet of floor plans
  // handed out at the desk — usually indoors, but the name alone does not say.
  { re: /\bwayfinding\s?(maps?|guides?)\b/i, confidence: "medium", kind: "site-map" },
  // Other European languages, for hospitals outside the UK and the US (accents
  // are folded first, so these are written without them). German compounds are
  // matched inside a word: "Klinikum-Lageplan", "Gebaeudeplan_EG".
  // German
  { re: /(geschoss|etagen|stockwerks?|ebenen|grundriss)\s?plan|grundriss/i, confidence: "high", kind: "floor-plan" },
  { re: /(geba(e)?ude|haus|klinik|krankenhaus|lage|orientierungs|u(e)?bersichts|gela(e)?nde|campus|standort)\s?plan/i, confidence: "high", kind: "site-map" },
  { re: /anfahrts(plan|skizze)|wegweiser|wegeleit/i, confidence: "medium", kind: "site-map" },
  // Dutch
  { re: /plattegrond|verdiepingskaart|terreinkaart/i, confidence: "high", kind: "site-map" },
  { re: /routekaart|situatietekening|bewegwijzering/i, confidence: "medium", kind: "site-map" },
  // French
  { re: /\bplans?\s(des?\s|d\s?)?(etages?|niveaux?|interieurs?)\b|\bplan\s(du\s)?(rez\s)?de\s?chaussee\b/i, confidence: "high", kind: "floor-plan" },
  { re: /\bplans?\s(de\s(l\s?)?|du\s|des\s)?(hopital|centre\shospitalier|chu|ch|clinique|campus|batiments?|masse|orientation|site\shospitalier|etablissement)\b/i, confidence: "high", kind: "site-map" },
  { re: /\bplan\s(d\s?)?acces\b|\bplan\sdu\ssite\b/i, confidence: "medium", kind: "site-map" },
  // Spanish and Portuguese
  { re: /\bplanos?\s(de\s(la\s)?)?plantas?\b|\bplanta\sbaja\b|\bplantas?\sde\spiso\b/i, confidence: "high", kind: "floor-plan" },
  { re: /\b(planos?|mapas?|plantas?)\s(del?|do|da|dos|das)\s(hospital|centro|edificio|recinto|complejo|campus|complexo)\b/i, confidence: "high", kind: "site-map" },
  { re: /\b(plano|mapa|planta)\s(de\s)?(situacion|acceso|localizacion|localizacao|acesso)\b/i, confidence: "medium", kind: "site-map" },
  // Italian
  { re: /planimetri[ae]|piantin[ae]/i, confidence: "high", kind: "floor-plan" },
  { re: /\bmapp[ae]\s(dell?\s?|del\s|dello\s)?(ospedale|presidio|policlinico|struttura|padiglion[ei]|area\sospedaliera)\b|\bmappa\sospedale\b/i, confidence: "high", kind: "site-map" },
  // Nordic (Swedish, Danish, Norwegian, Finnish)
  { re: /planritning|plantegning|pohjapiirros|kerrospiirros|etasjeplan/i, confidence: "high", kind: "floor-plan" },
  { re: /omradeskarta|orienteringskarta|sjukhuskarta|oversigtskort|oversiktskart|omradekart|situasjonskart|aluekartta|opaskartta|sairaala\s?kartta/i, confidence: "high", kind: "site-map" },
  // Polish and Czech
  { re: /\bplan\s(pieter|pietra|kondygnacji)\b|\bpudorys|pudorys/i, confidence: "high", kind: "floor-plan" },
  { re: /\b(plan|mapa)\s(szpitala|terenu|budynku|budynkow|kampusu|arealu|nemocnice)\b|orientacni\splan/i, confidence: "high", kind: "site-map" },
  // Chinese (simplified and traditional). Han characters have no word
  // boundaries, so these match anywhere in the link text or file name.
  { re: /(院区|院區|全院|总|總|医院|醫院|园区|園區|院内|院內|厂区)\s?(平面|分布|分佈|导航|導航|导视|導視|示意|位置|布局|佈局)\s?(图|圖)/, confidence: "high", kind: "site-map" },
  { re: /楼层|樓層|各层|各層|楼宇分布|樓宇分佈|平面图|平面圖/, confidence: "high", kind: "floor-plan" },
  { re: /导视图|導視圖|导航图|導航圖|分布图|分佈圖|示意图|示意圖|位置图|位置圖|来院路线|來院路線|交通(指南|示意|路线|路線)/, confidence: "medium", kind: "site-map" },
  { re: /地图|地圖/, confidence: "low", kind: "unknown" },
  // Bare "map" anywhere. Weak on its own, which is what `low` records — but a
  // file literally called "map" usually is one, and these are triaged later.
  { re: /\bmaps?\b/i, confidence: "low", kind: "unknown" },
]

// Things called "map" that are never a building map. Without these, a national
// crawl returns a pile of strategy documents.
const NOT_A_PLACE_MAP =
  /\b(road\s?map|roadmap|strategy|curriculum|competenc|career|journey\s?map|process\s?map|heat\s?map|mind\s?map|value\s?stream)\b/i

// HTML entities survive into hrefs unless something decodes them. A real result
// set contained four URLs holding a literal "&amp;" — every one of which would
// 404 on download, because the query string was corrupt.
const ENTITIES = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'",
  "&#39;": "'", "&#8211;": "-", "&#8212;": "-", "&nbsp;": " ",
}

export function decodeEntities(value) {
  return String(value ?? "")
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#8211|#8212);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

// Two URLs for the same file. Trust CMSs append cache-busting parameters, so the
// same map arrived twice as `RUH_directory_map.pdf?t=73036.95` and `?t=73040.52`
// — one document, counted twice, and it would have been downloaded twice.
const CACHE_BUSTERS = /^(t|v|ver|version|rev|cb|_|ts|timestamp|cache|r)$/i

export function canonicalUrl(url) {
  try {
    const parsed = new URL(url)
    parsed.hash = ""
    for (const key of [...parsed.searchParams.keys()]) {
      if (CACHE_BUSTERS.test(key)) parsed.searchParams.delete(key)
    }
    // Trailing "?" once the only parameter was a cache-buster.
    return parsed.href.replace(/\?$/, "")
  } catch {
    return String(url ?? "")
  }
}

// Not every trust publishes its map as a PDF. Plenty use a PNG or a JPEG, a few
// an SVG, and the crawl used to drop all of them on the floor before they were
// ever classified — the filter was a bare /\.pdf$/ test.
//
// Recording the format is not the same as being able to use it. Only the PDF
// path produces a venue today, because draft-sheets reads the sheet's text layer
// to place waypoints and a raster image has no text to read. What this buys is
// visibility: a hospital whose only map is a PNG now shows up as a candidate
// with its format recorded, instead of looking like a hospital with no map.
//
// The `doc=` and `file=` parameters matter because several NHS CMSs put the real
// filename there and leave the path generic (/download/index.pdf?doc=…1240.pdf).
const FORMAT_EXTENSIONS = {
  pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", bmp: "image", tif: "image", tiff: "image",
  svg: "vector",
}

export function formatOf(href) {
  let candidates = []
  try {
    const parsed = new URL(href, "https://example.invalid")
    candidates = [parsed.pathname]
    for (const key of ["doc", "file", "filename", "download"]) {
      const value = parsed.searchParams.get(key)
      if (value) candidates.push(value)
    }
  } catch {
    candidates = [String(href ?? "")]
  }
  // Later candidates win: a `doc=` filename is more specific than the path it
  // hangs off, which is often a generic CMS endpoint.
  let format = null
  for (const candidate of candidates) {
    const extension = /\.([a-z0-9]+)$/i.exec(decodeURIComponent(candidate).trim())?.[1]?.toLowerCase()
    if (extension && FORMAT_EXTENSIONS[extension]) format = FORMAT_EXTENSIONS[extension]
  }
  return format
}

export function classifyDocument(text, href) {
  const format = formatOf(href)
  if (!format) return null
  const haystack = `${normaliseForMatching(text)} ${normaliseForMatching(href)}`
  if (NOT_A_PLACE_MAP.test(haystack)) return null
  for (const signal of PDF_SIGNALS) {
    if (signal.re.test(haystack)) return { ...signal, format }
  }
  return null
}

// How promising a page is as somewhere a hospital map would live.
//
// This used to be a yes/no test and the first six matches in document order were
// kept. NHS homepages carry large navigation and footer menus, so six slots were
// routinely spent on "Contact us" and cookie notices before anything about
// locations appeared. Scoring keeps the same request budget and spends it far
// better.
const PAGE_SIGNALS = [
  { re: /\b(our\s?)?locations?\b/i, score: 10 },
  { re: /\b(our\s?)?hospitals?\b/i, score: 10 },
  { re: /\bsite\s?maps?\b|\bcampus\b/i, score: 10 },
  { re: /\bgetting\s?(here|to|around)\b|\bhow\s?to\s?find\b|\bfind\s?us\b/i, score: 9 },
  { re: /\bmaps?\s?(and|&)?\s?(directions?|parking)?\b/i, score: 8 },
  { re: /\bvisit(ing|or)?s?\b|\byour\s?visit\b/i, score: 6 },
  { re: /\btravel|parking|directions?\b/i, score: 5 },
  { re: /\bpatient\s?information\b|\bwards?\b|\bdepartments?\b/i, score: 4 },
  { re: /\bcontact\b|\babout\s?us\b/i, score: 2 },
  // Other European languages: where a hospital's site keeps its maps.
  { re: /lageplan|plattegrond|planimetri|plan\s(de\s(l\s?)?)?(hopital|acces|site)|plano|mapa|mappa|kart(a|e|ta)\b|kort\b/i, score: 10 },
  { re: /anfahrt|so\sfinden\ssie|orientierung|bereikbaarheid|route(beschrijving)?\b|comment\svenir|nous\strouver|se\srendre|acces\b|como\sllegar|como\schegar|come\sraggiungerci|dove\ssiamo|hitta\s(hit|till)|find\svej|finn\sfrem|saapuminen|dojazd|jak\sdojechac|jak\sse\sk\snam/i, score: 9 },
  { re: /standort|besucher|bezoek|locatie|visiteurs?|visitantes?|visitatori|besok|besog|vierailu|odwiedzaj/i, score: 6 },
  // Chinese: where a hospital's site keeps its maps and directions.
  { re: /院区导航|院區導航|院区分布|院區分佈|楼层分布|樓層分佈|楼层导航|樓層導航|楼层索引|平面图|平面圖|导视|導視|导航|導航|分布图|分佈圖|位置图|位置圖/, score: 10 },
  { re: /来院路线|來院路線|交通指南|乘车路线|乘車路線|如何到达|如何到達|交通位置|来院指南|來院指南|医院地址|醫院地址|联系我们|聯繫我們/, score: 9 },
  { re: /就医指南|就醫指南|就诊指南|就診指南|就医须知|门诊指南|門診指南|患者服务|病人服務|服务指南|服務指南/, score: 6 },
  { re: /停车|停車/, score: 5 },
  { re: /parken|parkeren|stationnement|aparcamiento|estacionamento|parcheggio|parkering|pysakointi|parking/i, score: 5 },
]

// Hosts that differ only by "www." are the same site. A trust's sitemap
// routinely lists the bare domain while ODS records the www one, and treating
// those as different silently discarded an entire sitemap — 424 URLs found and
// then thrown away, with the crawl reporting it had fallen back to links.
export function sameHost(a, b) {
  const strip = (h) => String(h ?? "").toLowerCase().replace(/^www\./, "")
  return strip(a) === strip(b)
}

// Is this URL on the trust's own website?
//
// approve-plans republishes nothing that isn't, because attribution to the trust
// is the whole basis on which the material is used. Subdomains count — plenty of
// trusts serve documents from a `www2.` or `documents.` host of the same
// domain — but an unrelated one does not.
//
// Lives here, rather than inline in approve-plans, so the rule that decides
// whether a hand-added map is even considered can be tested. The first entry in
// known-maps.json carried the wrong trust code, which this rule quietly turns
// into "off-domain, dropped".
// Takes one website or several: a trust that has rebranded keeps serving from
// both the host ODS recorded and the one it moved to, and both are its own.
// data/trust-website-overrides.json is where the extra ones come from.
export function onTrustDomain(url, trustWebsite) {
  const hostOf = (value) => {
    try {
      return new URL(value).host.replace(/^www\./i, "").toLowerCase()
    } catch {
      return null
    }
  }
  const host = hostOf(url)
  if (!host) return false
  const websites = Array.isArray(trustWebsite) ? trustWebsite : [trustWebsite]
  return websites.some((website) => {
    const trustHost = hostOf(website ?? "")
    if (!trustHost) return false
    return host === trustHost || host.endsWith(`.${trustHost}`) || trustHost.endsWith(`.${host}`)
  })
}

export function scorePage(text, href) {
  const haystack = `${normaliseForMatching(text)} ${normaliseForMatching(href)}`
  let score = 0
  for (const signal of PAGE_SIGNALS) {
    if (signal.re.test(haystack)) score = Math.max(score, signal.score)
  }
  if (score === 0) return 0

  // Tie-breaking matters more than the base score. On a site with 1,483 pages,
  // dozens tie at the top and only a handful get fetched — so which ones win is
  // the difference between finding the map and finding nothing.
  let path = href
  try {
    path = new URL(href, "https://x.invalid").pathname
  } catch {
    // Already a path.
  }
  const last = path.replace(/\/$/, "").split("/").pop() ?? ""

  // A page that says "map" in its own URL is the single best lead there is.
  if (/\bmaps?\b/.test(normaliseForMatching(path))) score += 6
  // …especially when it is the last segment, rather than a parent section.
  if (/\bmaps?\b/.test(normaliseForMatching(last))) score += 2
  // Specific pages carry the maps; section landing pages merely link to them.
  // Both are worth visiting, but the specific one first.
  const depth = path.split("/").filter(Boolean).length
  if (depth >= 2) score += 1
  if (depth >= 3) score += 1

  return score
}

// Pages worth spending a request on, best first.
export function rankPages(links, { host, limit }) {
  const seen = new Set()
  return links
    .filter((l) => sameHost(l.host, host) && !/\.(pdf|jpe?g|png|gif|zip|docx?|xlsx?)(\?|$)/i.test(l.url))
    .map((l) => ({ ...l, score: scorePage(l.text, l.url) }))
    .filter((l) => {
      if (l.score <= 0 || seen.has(l.url)) return false
      seen.add(l.url)
      return true
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}
