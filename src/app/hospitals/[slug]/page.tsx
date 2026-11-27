import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Navigation, MapPin } from "lucide-react"
import InfoPage from "@/components/InfoPage"
import JsonLd from "@/components/JsonLd"
import { SEED_VENUES } from "@/lib/venues"
import {
  buildingSummaries,
  directionsLinks,
  hasFloors,
  hospitalAddress,
  hospitalDescription,
  hospitalPages,
  hospitalPath,
  hospitalQuestions,
  navigatePath,
  placeCounts,
  placeGroups,
  placeWhere,
  sameTrust,
  countsPhrase,
  HOSPITALS_PATH,
} from "@/lib/hospital-pages"
import { breadcrumbNode, faqNode, graph, hospitalNode, hospitalPageNode } from "@/lib/structured-data"
import { appAvailability } from "@/lib/store-links"
import StoreButtons from "@/components/StoreButtons"
import { siteUrl } from "@/lib/site-url"
import { indoorPage, worldAvailable, type IndoorEntry } from "@/lib/world-db"
import { countryName } from "@/lib/country"
import type { HospitalPage as Page } from "@/lib/hospital-pages"
import { HOSPITAL_GROUPS } from "@/lib/venues/hospital-groups-data"
import { groupOf, indexGroups } from "@/lib/hospital-groups"

const GROUP_INDEX = indexGroups(HOSPITAL_GROUPS)

// One page per mapped hospital (src/lib/hospital-pages.ts): where it is, its
// entrances, and every ward, clinic and department with where to find it, each
// a link to directions in the app.
//
// Findway's own maps (built from the hospitals' published maps) are built at
// deploy time. Indoor maps from OpenStreetMap live in the database
// (src/lib/world-db.ts), so their pages are rendered the first time someone
// asks and then kept for a day. Every one may be indexed, thin ones too.

const PAGES = hospitalPages(SEED_VENUES)
const TAKEN = new Set(PAGES.map((p) => p.slug))

export const dynamicParams = true
export const revalidate = 86400

export function generateStaticParams() {
  return PAGES.map((p) => ({ slug: p.slug }))
}

// The page for an address: one of Findway's own maps, else an indoor map from
// OpenStreetMap, else nothing. A database that cannot be reached is an error,
// not a missing page, so a cached page is kept rather than replaced by a 404.
async function resolve(slug: string): Promise<{ page: Page; world: IndoorEntry | null } | null> {
  const own = PAGES.find((p) => p.slug === slug)
  if (own) return { page: own, world: null }
  if (!worldAvailable()) return null
  const found = await indoorPage(slug, TAKEN)
  return found ? { page: { slug, venue: found.venue }, world: found.entry } : null
}

// openstreetmap.org's page for the hospital: ids are osm-<cc>-<n|w|r><number>.
function osmLink(id: string): string | null {
  const m = id.match(/^osm-[a-z]{2}-([nwr])(\d+)$/)
  return m ? `https://www.openstreetmap.org/${{ n: "node", w: "way", r: "relation" }[m[1] as "n" | "w" | "r"]}/${m[2]}` : null
}

type Props = { params: Promise<{ slug: string }> }

const titleOf = (name: string) => `${name} map: wards, departments and directions`

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await resolve((await params).slug)
  if (!found) return {}
  const { page } = found
  const title = titleOf(page.venue.name)
  const description = hospitalDescription(page.venue)
  return {
    title,
    description,
    alternates: { canonical: hospitalPath(page.slug) },
    // Replaces the root layout's openGraph whole, so it repeats the parts kept.
    openGraph: {
      type: "website",
      siteName: "Findway",
      locale: "en_GB",
      title,
      description,
      url: hospitalPath(page.slug),
      images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "Findway" }],
    },
  }
}

export default async function HospitalPage({ params }: Props) {
  const found = await resolve((await params).slug)
  if (!found) notFound()
  const { page, world } = found
  const v = page.venue
  const address = hospitalAddress(v)
  const groups = placeGroups(v)
  const buildings = buildingSummaries(v)
  const multiFloor = hasFloors(v)
  const availability = appAvailability()
  const questions = hospitalQuestions(v, availability)
  const related = world ? [] : sameTrust(page, PAGES)
  const group = world ? null : groupOf(v, GROUP_INDEX)
  const osm = world ? osmLink(v.id) : null
  const counts = countsPhrase(placeCounts(v))
  const base = siteUrl()
  const title = titleOf(v.name)
  const directions = directionsLinks(v)

  return (
    <InfoPage
      eyebrow="Hospital map"
      title={v.name}
      lead={
        `Where to find ${counts || "every mapped place"} at ${v.name}` +
        `${address.trust ? ` (${address.trust})` : ""}${world ? `, ${world.city ?? countryName(world.country)}` : ""}, with step-by-step directions from the entrance. Free ${availability}.`
      }
      back={{ href: HOSPITALS_PATH, label: "All hospital maps" }}
    >
      <JsonLd
        data={graph(
          hospitalPageNode(base, page, title, hospitalDescription(v)),
          hospitalNode(base, page),
          breadcrumbNode(base, [
            { name: "Findway", path: "/" },
            { name: "Hospital maps", path: HOSPITALS_PATH },
            { name: v.name, path: hospitalPath(page.slug) },
          ]),
          faqNode(questions),
        )}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <a
          href={navigatePath(v)}
          className="flex items-center justify-center gap-2 rounded-2xl bg-wf-primary px-6 py-3.5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(10,93,194,0.3)]"
        >
          <Navigation size={16} aria-hidden="true" />
          Open {v.name} in Findway
        </a>
        <StoreButtons className="flex items-center justify-center rounded-2xl border border-wf-border px-6 py-3.5 text-sm font-semibold text-wf-ink hover:border-wf-primary" />
      </div>

      {address.line && (
        <>
          <h2>Address</h2>
          <p className="flex items-start gap-2">
            <MapPin size={18} className="mt-1 flex-shrink-0 text-wf-muted" aria-hidden="true" />
            <span>
              {v.name}, {address.line}
              {address.trust && (
                <>
                  <br />
                  Run by {group ? <Link href={`${HOSPITALS_PATH}/groups/${group.id}`}>{address.trust}</Link> : address.trust}
                </>
              )}
            </span>
          </p>
          <p>
            Directions there in <a href={directions.apple}>Apple Maps</a> or <a href={directions.google}>Google Maps</a>. Once you
            arrive, Findway takes over at the entrance.
          </p>
        </>
      )}

      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`${g.key}-heading`}>
          <h2 id={`${g.key}-heading`}>
            {g.title} <span className="font-normal text-wf-muted">({g.places.length})</span>
          </h2>
          <ul className={g.places.length > 8 ? "wf-cols" : undefined}>
            {g.places.map((w) => {
              const where = placeWhere(w, v, multiFloor)
              return (
                <li key={w.id}>
                  <a href={navigatePath(v, w)}>{w.name}</a>
                  {where && <span className="text-wf-muted"> · {where}</span>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {buildings.length > 0 && (
        <>
          <h2>Buildings</h2>
          <ul>
            {buildings.map((b) => (
              <li key={b.name}>
                <strong>{b.name}</strong> · {b.floors}
              </li>
            ))}
          </ul>
        </>
      )}

      {v.verified && v.accessibility?.notes && (
        <>
          <h2>Accessibility</h2>
          <p>{v.accessibility.notes}</p>
        </>
      )}

      <h2>Common questions</h2>
      {questions.map((q) => (
        <div key={q.question}>
          <h3>{q.question}</h3>
          <p>{q.answer}</p>
        </div>
      ))}

      <h2>About this map</h2>
      {world ? (
        <p>
          This map of {v.name} comes from OpenStreetMap, drawn by volunteers who mapped the inside of the hospital: data ©{" "}
          <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, available under the Open Database Licence.
          It shows what they have mapped so far, which may not be every ward or clinic. On the day, follow the hospital&apos;s signs and ask
          staff if you are unsure.{" "}
          {osm && (
            <>
              Know the hospital? <a href={osm}>Add to it on OpenStreetMap</a>, and Findway picks it up at the next monthly update.{" "}
            </>
          )}
          Spotted something wrong? <Link href="/support">Tell us</Link>.
        </p>
      ) : (
        <p>
          Findway builds its hospital maps from the maps and floor guides hospitals publish. Wards and clinics do move, so on the day follow the
          hospital&apos;s signs, and ask staff if you are unsure. Spotted something wrong? <Link href="/support">Tell us</Link>.
        </p>
      )}

      {related.length > 0 && (
        <>
          <h2>Other {address.trust} hospitals</h2>
          <ul>
            {related.map((p) => (
              <li key={p.slug}>
                <Link href={hospitalPath(p.slug)}>{p.venue.name}</Link>
              </li>
            ))}
          </ul>
          {group && (
            <p>
              <Link href={`${HOSPITALS_PATH}/groups/${group.id}`}>All {group.short} hospitals ›</Link>
            </p>
          )}
        </>
      )}
    </InfoPage>
  )
}
