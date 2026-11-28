import type { Venue, VenueSummary } from "../types"
import { DEFAULT_VENUE, openingFloor, slugify } from "./core"
import { HOME_COUNTRY, countryName } from "../country"
import { IS_APP_SHELL, apiUrl } from "../app-shell"
import { MAPPED_VENUE_SUMMARIES, VENUE_LOADERS } from "./catalog-data"
import { MAPS_MANIFEST_PATH, isVenueFor, liveRevToFetch, parseMapsManifest, shippedSummaries, type ShippedSummary } from "../live-maps"

// The client's view of the seed venues: summaries up front, interiors on
// demand, and only the visitor's own country's directory.
//
// Before this, WayfinderApp imported the registry (index.ts) and with it every
// mapped hospital's floor plans, waypoints and corridor networks — plus the
// 2,000-row NHS directory — on first load. Now the default venue ships with the
// app, the mapped-venue summaries are a few kilobytes, the directory arrives
// when the places list or a directory link first needs it, and a hospital's
// module is fetched the moment someone opens it. Everything is cached for the
// life of the page, so a venue is never fetched twice.
//
// Directories are per country. The UK's is the NHS register, a module in the
// bundle. Every other country's comes from /api/world/<CC>, served from the
// shared database the World hospital data workflow publishes into, so a
// visitor in Luxembourg downloads Luxembourg's hospitals and nobody else's —
// and a hospital opened by id is fetched on its own, without the list.

export function summaryOf(v: Venue): VenueSummary {
  return {
    id: v.id,
    slug: v.slug,
    name: v.name,
    subtitle: v.subtitle,
    category: v.category,
    center: v.center,
    defaultZoom: v.defaultZoom,
    visibility: v.visibility,
    verified: v.verified,
    illustrative: v.illustrative,
    odsCode: v.odsCode,
    country: v.country,
    mapped: v.floorPlans.length > 0 || v.waypoints.length > 0,
    ...previewOf(v),
  }
}

// City, A&E and the number of floors, for the cards that list venues, each
// only when the venue has it. A shipped venue's card also gets a small
// thumbnail of its plan (`preview`), which scripts/nhs/generate-venue-catalog.mjs
// renders; summaryOf leaves that to it.
export function previewOf(v: Venue): Pick<VenueSummary, "city" | "postcode" | "emergency" | "floors"> {
  const floors = new Set(v.floorPlans.filter((p) => p.imageUrl).map((p) => p.floor)).size
  return {
    ...(v.city ? { city: v.city } : {}),
    ...(v.postcode ? { postcode: v.postcode } : {}),
    ...(v.emergency ? { emergency: true } : {}),
    ...(floors ? { floors } : {}),
  }
}

// The plan a venue opens on: what its preview thumbnail shows.
export function openingPlan(v: Pick<Venue, "floorPlans">): Venue["floorPlans"][number] | undefined {
  const plans = v.floorPlans.filter((p) => p.imageUrl)
  const floor = openingFloor(v)
  return plans.find((p) => p.floor === floor) ?? plans[0]
}

const NHS_PREFIX = "nhs-"
// World directory ids carry their country: osm-lu-w123456 is OSM way 123456,
// listed under Luxembourg, so the venue can be found again from the id alone.
const WORLD_PREFIX = "osm-"
const WORLD_ID = /^osm-([a-z]{2})-([nwr]\d+)$/

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors (ODbL)"

// One row of a country's directory, as /api/world/<CC> serves it.
export interface WorldHospitalRow {
  id: string
  name: string
  lat: number
  lng: number
  city?: string
  street?: string
  postcode?: string
  operator?: string
  emergency?: boolean
  // Set when the hospital has a map (indoor or of its grounds):
  // /api/world/venues/<app id> holds the full venue.
  mapped?: boolean
}

export interface WorldCountryFile {
  country: string
  name?: string
  generatedAt?: string
  hospitals: WorldHospitalRow[]
}

export function worldVenueId(country: string, rowId: string): string {
  return `${WORLD_PREFIX}${country.toLowerCase()}-${rowId.replace(/^osm-/, "")}`
}

// A location-only venue for a directory hospital, the same starting point an
// NHS pin or a user-created venue has: a pin to open, an inside to survey.
export function worldVenueOf(country: string, row: WorldHospitalRow, generatedAt?: string): Venue {
  const place = [row.street, row.city].filter(Boolean).join(", ")
  return {
    id: worldVenueId(country, row.id),
    slug: slugify(row.name),
    name: row.name,
    subtitle: place || (row.operator ?? `Hospital · ${countryName(country)}`),
    category: "hospital",
    center: { lat: row.lat, lng: row.lng },
    defaultZoom: 17,
    floorPlans: [],
    waypoints: [],
    visibility: "public",
    verified: false,
    country,
    ...(row.city ? { city: row.city } : {}),
    ...(row.emergency ? { emergency: true } : {}),
    ...(row.postcode ? { postcode: row.postcode } : {}),
    dataSource: OSM_ATTRIBUTION,
    ...(generatedAt ? { updatedAt: generatedAt } : {}),
  }
}

// How long a request may take before it counts as failed. A phone on a weak
// signal can otherwise wait on a stalled download with no end, and the list
// says "Loading…" for ever; failing lets it say so and offer a retry.
const FETCH_TIMEOUT_MS = 20_000

// null for what is not there (a country never published, a hospital with no
// map). A deployment without the database answers 404 for everything, which
// reads the same way: nothing listed yet.
async function fetchJson<T>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T | null> {
  const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(timeoutMs) : undefined
  const res = await fetch(url, signal ? { signal } : undefined)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  if (!(res.headers.get("content-type") ?? "").includes("json")) return null
  return (await res.json()) as T
}

// A world venue's plans are served by the API, and a map fetched from the
// website has its plans there too. Inside the apps that is the website, so the
// paths need its origin.
function withPlanUrls(v: Venue): Venue {
  return { ...v, floorPlans: v.floorPlans.map((p) => ({ ...p, imageUrl: p.imageUrl.startsWith("/") ? apiUrl(p.imageUrl) : p.imageUrl })) }
}

const directoryByCountry = new Map<string, Promise<Venue[]>>()

// The directory of one country: summaries' worth of venues, location-only
// unless the row says its inside is mapped. A country with no file yet is an
// empty directory, not an error. A failed fetch (offline, first visit) is
// retried on the next call rather than remembered.
function loadDirectory(country: string): Promise<Venue[]> {
  const cached = directoryByCountry.get(country)
  if (cached) return cached
  const p = (country === HOME_COUNTRY
    ? Promise.all([
        import("./nhs-hospitals").then((m) => m.NHS_HOSPITAL_VENUES),
        // The UK's hospitals outside the NHS (private and independent ones),
        // published like any country's from OpenStreetMap. Optional: the NHS
        // register stands on its own when they are not there or do not load.
        worldDirectory(country).catch(() => [] as Venue[]),
      ]).then(([nhs, others]) => [...nhs, ...notNearAny(others, nhs)])
    : worldDirectory(country)
  ).catch((err) => {
    directoryByCountry.delete(country)
    throw err
  })
  directoryByCountry.set(country, p)
  return p
}

// A country's directory as /api/world/<CC> serves it.
function worldDirectory(country: string): Promise<Venue[]> {
  return fetchJson<WorldCountryFile>(apiUrl(`/api/world/${country}`)).then((file) =>
    (file?.hospitals ?? []).map((row) => {
      const v = worldVenueOf(country, row, file?.generatedAt)
      // The summary must say "walk inside" before the venue is opened, so
      // a mapped row is given a placeholder plan that the real venue
      // file replaces on load (see loadVenue).
      return row.mapped ? { ...v, floorPlans: [MAPPED_PLACEHOLDER] } : v
    })
  )
}

// The rows of `extra` that are not one of `base`'s hospitals: a UK row from
// OpenStreetMap within a few hundred metres of an NHS site is that site (or a
// unit on its grounds), and the NHS register's entry is the one to keep.
function notNearAny(extra: Venue[], base: Venue[]): Venue[] {
  return extra.filter((e) => !base.some((b) => Math.abs(b.center.lat - e.center.lat) < 0.005 && metresBetween(b.center, e.center) <= TWIN_M))
}

// Stands in for a mapped world venue's plans in its directory entry, so that
// summaryOf() reports it as mapped; never rendered.
const MAPPED_PLACEHOLDER = { id: "mapped", floor: 0, label: "", imageUrl: "", bounds: [[0, 0], [0, 0]] as [[number, number], [number, number]] }

// A name reduced to what two listings of one hospital share: "The Johns
// Hopkins Hospital" and "Johns Hopkins Hospital" are one place.
function nameKey(name: string): string {
  return ` ${name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\bthe\b/g, " ").replace(/\s+/g, " ").trim()} `
}

function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = (a.lat - b.lat) * 111320
  const dLng = (a.lng - b.lng) * 111320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)
  return Math.hypot(dLat, dLng)
}

// How far apart a mapped venue's centre and its directory row can be and still
// be one hospital: a campus centre and an OSM outline's centroid can sit a few
// hundred metres apart on a large site.
const TWIN_M = 400

// A country's directory without the hospitals a mapped venue already covers.
// The NHS directory is built without them (scripts/nhs/build-sites.mjs); a
// world directory comes from OpenStreetMap, which knows nothing of our maps, so
// without this a visitor sees Johns Hopkins twice, once with a map and once
// without. A row is a twin when it is in the same country, near, and its name
// is the mapped venue's or contains it (or the other way round).
export function withoutMappedTwins(directory: VenueSummary[], mapped: VenueSummary[]): VenueSummary[] {
  const keys = mapped.map((m) => ({ m, key: nameKey(m.name) }))
  return directory.filter((d) => {
    const key = nameKey(d.name)
    // A one-word name ("Hospital") says nothing about which hospital it is.
    const words = (k: string) => k.trim().split(" ").length
    return !keys.some(({ m, key: mk }) =>
      m.country === d.country &&
      Math.min(words(key), words(mk)) >= 2 &&
      (key.includes(mk) || mk.includes(key)) &&
      metresBetween(m.center, d.center) <= TWIN_M)
  })
}

const catalogByCountry = new Map<string, Promise<VenueSummary[]>>()
const catalogCache = new Map<string, VenueSummary[]>()

// Every public seed venue a visitor in `country` can see, as summaries: the
// mapped venues first (registry order; the picker filters them to the country
// too), then the country's directory. The directory is fetched on the first
// call for that country.
export function loadCatalog(country: string = HOME_COUNTRY): Promise<VenueSummary[]> {
  const cached = catalogByCountry.get(country)
  if (cached) return cached
  const p = Promise.all([loadDirectory(country), mappedSummaries()])
    .then(([directory, { mapped, final }]) => {
      const entries = directory.map(summaryOf)
      // The NHS register is built without the mapped venues already
      // (scripts/nhs/build-sites.mjs); rows from OpenStreetMap, the UK's
      // non-NHS hospitals included, are not.
      const fromOsm = (e: VenueSummary) => WORLD_ID.test(e.id)
      const list = [
        ...mapped,
        ...(country === HOME_COUNTRY ? entries.filter((e) => !fromOsm(e)) : []),
        ...withoutMappedTwins(country === HOME_COUNTRY ? entries.filter(fromOsm) : entries, mapped),
      ]
      catalogCache.set(country, list)
      // Without the website's list of maps (an app offline), this holds only
      // until the website can be asked again.
      if (!final) catalogByCountry.delete(country)
      return list
    })
    .catch((err) => {
      catalogByCountry.delete(country)
      throw err
    })
  catalogByCountry.set(country, p)
  return p
}

// What is known without waiting: the mapped venues always, the country's
// directory too once it has loaded.
export function catalogSnapshot(country: string = HOME_COUNTRY): VenueSummary[] {
  return catalogCache.get(country) ?? liveMapsNow?.summaries ?? MAPPED_VENUE_SUMMARIES
}

// Whether the country's directory has already loaded in this session, so the
// list can show it at once rather than flash "Loading…".
export function catalogLoaded(country: string = HOME_COUNTRY): boolean {
  return catalogCache.has(country)
}

// The website's list of Findway's own maps and the app's, as the apps compare
// them (src/lib/live-maps.ts). Read once; a failure (offline, a slow
// signal) means the app's own maps for now, and the website is asked again a
// minute later.
interface LiveMaps {
  live: Map<string, ShippedSummary> | null
  bundled: Map<string, string>
  summaries: VenueSummary[]
}

// How long the website gets before the app opens its own copy instead.
const LIVE_TIMEOUT_MS = 6_000
const LIVE_RETRY_MS = 60_000

let liveMaps: { promise: Promise<LiveMaps>; settled: boolean; ok: boolean; at: number } | null = null
let liveMapsNow: LiveMaps | null = null
let bundledManifest: Promise<ShippedSummary[] | null> | null = null

// The app's own manifest, a file inside the app. Read as text: the apps' local
// file servers do not all label .json files as JSON.
function readBundledManifest(): Promise<ShippedSummary[] | null> {
  bundledManifest ??= fetch(MAPS_MANIFEST_PATH)
    .then((res) => (res.ok ? res.text() : ""))
    .then((text) => (text ? parseMapsManifest(JSON.parse(text)) : null))
    .catch(() => null)
  return bundledManifest
}

function loadLiveMaps(): Promise<LiveMaps> {
  if (liveMaps && (!liveMaps.settled || liveMaps.ok || Date.now() - liveMaps.at < LIVE_RETRY_MS)) return liveMaps.promise
  const state = {
    settled: false,
    ok: false,
    at: Date.now(),
    promise: Promise.all([
      readBundledManifest(),
      fetchJson<unknown>(apiUrl(MAPS_MANIFEST_PATH), LIVE_TIMEOUT_MS).then(parseMapsManifest, () => null),
    ]).then(([own, theirs]) => {
      const bundled = new Map((own ?? []).map((v) => [v.id, v.rev]))
      const maps: LiveMaps = {
        live: theirs ? new Map(theirs.map((v) => [v.id, v])) : null,
        bundled,
        summaries: shippedSummaries(MAPPED_VENUE_SUMMARIES, theirs, bundled, apiUrl),
      }
      Object.assign(state, { settled: true, ok: !!theirs, at: Date.now() })
      liveMapsNow = maps
      return maps
    }),
  }
  liveMaps = state
  return state.promise
}

// The mapped venues to list: the app's and the website's together inside the
// apps, the built-in list on the website. Not final when the website's list
// could not be had.
function mappedSummaries(): Promise<{ mapped: VenueSummary[]; final: boolean }> {
  if (!IS_APP_SHELL) return Promise.resolve({ mapped: MAPPED_VENUE_SUMMARIES, final: true })
  return loadLiveMaps().then((m) => ({ mapped: m.summaries, final: !!m.live }))
}

const hasLoader = (id: string) => Object.prototype.hasOwnProperty.call(VENUE_LOADERS, id)

// One of Findway's own maps inside the apps: the website's copy when it
// differs from the app's, else (or when the website cannot be reached) the
// app's. A map the app does not carry at all fails rather than reads as
// missing, so it is not remembered as missing. Not final when the website's
// list could not be had: the map is checked again on the next open.
async function loadShippedVenue(id: string, own: (() => Promise<Venue>) | undefined): Promise<{ venue: Venue | null; final: boolean }> {
  const maps = await loadLiveMaps()
  const rev = liveRevToFetch(id, maps.live, maps.bundled)
  if (rev) {
    try {
      const raw = await fetchJson<unknown>(apiUrl(`/api/maps/${encodeURIComponent(id)}?rev=${encodeURIComponent(rev)}`), LIVE_TIMEOUT_MS)
      if (isVenueFor(raw, id)) return { venue: withPlanUrls(raw), final: true }
    } catch {}
    if (!own) throw new Error(`Could not load ${id} from the website`)
    return { venue: await own(), final: false }
  }
  return { venue: own ? await own() : null, final: !!maps.live }
}

const venueCache = new Map<string, Promise<Venue | null>>()

// A seed venue by id, fetching its module or file if this is the first time it
// is opened. null for an id no seed venue has (a user-created or server venue
// — the caller checks those itself — or a stale link).
export function loadVenue(id: string): Promise<Venue | null> {
  if (id === DEFAULT_VENUE.id && !IS_APP_SHELL) return Promise.resolve(DEFAULT_VENUE)
  const cached = venueCache.get(id)
  if (cached) return cached
  let p: Promise<Venue | null>
  const loader = id === DEFAULT_VENUE.id ? () => Promise.resolve(DEFAULT_VENUE) : hasLoader(id) ? VENUE_LOADERS[id] : undefined
  const world = id.match(WORLD_ID)
  if (IS_APP_SHELL && !world && !id.startsWith(NHS_PREFIX)) {
    // Kept for the session only when final, and when it is a map: an id that
    // is neither the app's nor the website's (someone's own venue) is asked
    // about again next time.
    p = loadShippedVenue(id, loader).then(({ venue, final }) => {
      if (!final || !venue) venueCache.delete(id)
      return venue
    })
  } else if (loader) p = loader()
  else if (id.startsWith(NHS_PREFIX)) p = loadDirectory(HOME_COUNTRY).then((list) => list.find((v) => v.id === id) ?? null)
  else if (world) {
    const country = world[1].toUpperCase()
    // By id, without the country's list: the built venue (indoor or grounds)
    // when there is one, else the hospital's row as a location-only pin.
    p = (async () => {
      const full = await fetchJson<Venue>(apiUrl(`/api/world/venues/${id}`))
      if (full) return withPlanUrls({ ...full, country })
      const one = await fetchJson<{ hospital: WorldHospitalRow }>(apiUrl(`/api/world/hospitals/${id}`))
      return one?.hospital ? worldVenueOf(country, one.hospital) : null
    })()
  } else return Promise.resolve(null)
  const guarded = p.catch((err) => {
    venueCache.delete(id)
    throw err
  })
  venueCache.set(id, guarded)
  return guarded
}

// Inside the apps, start reading the website's list of maps as soon as the
// app opens, so the first hospital opened does not wait for it.
export function prefetchLiveMaps(): void {
  if (IS_APP_SHELL) void loadLiveMaps()
}

// Whether an id names a seed venue this client could load, without loading
// it. Directory ids are only knowable once the directory is in, so they are
// assumed possible.
export function isSeedVenueId(id: string): boolean {
  return id === DEFAULT_VENUE.id || hasLoader(id) || !!liveMapsNow?.live?.has(id) || id.startsWith(NHS_PREFIX) || WORLD_ID.test(id)
}

// The country a seed venue id belongs to, when the id says: a world directory
// id names its country; an NHS or mapped seed id is home.
export function countryOfVenueId(id: string): string | null {
  const world = id.match(WORLD_ID)
  if (world) return world[1].toUpperCase()
  if (id.startsWith(NHS_PREFIX)) return HOME_COUNTRY
  return (liveMapsNow?.summaries ?? MAPPED_VENUE_SUMMARIES).find((v) => v.id === id)?.country ?? null
}
