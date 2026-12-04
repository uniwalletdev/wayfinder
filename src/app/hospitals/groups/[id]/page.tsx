import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Navigation } from "lucide-react"
import InfoPage from "@/components/InfoPage"
import JsonLd from "@/components/JsonLd"
import { GroupBadge } from "@/components/HospitalGroups"
import { SEED_VENUES } from "@/lib/venues"
import { HOSPITAL_GROUPS } from "@/lib/venues/hospital-groups-data"
import { hospitalPages, hospitalPath, navigatePath, HOSPITALS_PATH } from "@/lib/hospital-pages"
import { breadcrumbNode, graph } from "@/lib/structured-data"
import { mapsDirectionsUrl } from "@/lib/maps-handoff"
import { siteUrl } from "@/lib/site-url"
import type { Venue } from "@/lib/types"

// One page per hospital group (an NHS trust with several hospitals, see
// src/lib/hospital-groups.ts): its hospitals, which have inside maps, and a
// way into each. The app's group cards link here.

const PAGES = hospitalPages(SEED_VENUES)
const VENUES = new Map<string, Venue>()
for (const v of SEED_VENUES) {
  VENUES.set(v.id, v)
  if (v.odsCode && !VENUES.has(v.odsCode)) VENUES.set(v.odsCode, v)
}

export const dynamicParams = false

export function generateStaticParams() {
  return HOSPITAL_GROUPS.map((g) => ({ id: g.id }))
}

const groupPath = (id: string) => `${HOSPITALS_PATH}/groups/${id}`

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const g = HOSPITAL_GROUPS.find((x) => x.id === id)
  if (!g) return {}
  const title = `${g.short} hospitals: maps and directions`
  const description = `${g.name} runs ${g.members.length} hospitals: ${g.members.map((m) => m.name).join(", ")}. Find your way inside with Findway.`
  return { title, description, alternates: { canonical: groupPath(g.id) }, openGraph: { title, description } }
}

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = HOSPITAL_GROUPS.find((x) => x.id === id)
  if (!g) notFound()
  // A hospital mapped as part of another map (data/mapped-within.json) opens
  // that map at its building: the Royal London Hospital for Integrated
  // Medicine is inside Great Ormond Street's.
  const rows = g.members.map((m) => {
    const venue = VENUES.get(m.venue ?? m.key) ?? null
    const place = m.place ? venue?.waypoints.find((w) => w.id === m.place) : undefined
    const page = venue ? PAGES.find((p) => p.venue.id === venue.id) ?? null : null
    const mapped = !!venue && (venue.floorPlans.length > 0 || venue.waypoints.length > 0)
    return { ...m, venue, place, page, mapped }
  })
  const mappedCount = rows.filter((r) => r.mapped).length
  const base = siteUrl()

  return (
    <InfoPage
      eyebrow="Hospital group"
      title={g.name}
      lead={
        `${g.short} runs ${g.members.length} hospitals. ` +
        (mappedCount === g.members.length
          ? "Findway maps the inside of every one, with step-by-step directions from the entrance."
          : mappedCount
            ? `Findway maps the inside of ${mappedCount} of them so far, with step-by-step directions from the entrance.`
            : "Findway gives directions to each one.")
      }
      back={{ href: HOSPITALS_PATH, label: "All hospital maps" }}
    >
      <JsonLd
        data={graph(
          breadcrumbNode(base, [
            { name: "Findway", path: "/" },
            { name: "Hospital maps", path: HOSPITALS_PATH },
            { name: g.short, path: groupPath(g.id) },
          ])
        )}
      />
      <div className="not-prose mb-6 flex items-center gap-3">
        <GroupBadge group={g} size={52} />
        <span className="text-[15px] text-wf-muted">
          {g.members.length} hospitals · {mappedCount ? `${mappedCount} with inside maps · ` : ""}directions to every one
        </span>
      </div>
      <h2>Hospitals</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.key}>
            {r.venue && r.place ? (
              <a href={navigatePath(r.venue, r.place)}>{r.name}</a>
            ) : r.page ? (
              <Link href={hospitalPath(r.page.slug)}>{r.name}</Link>
            ) : (
              r.name
            )}
            {r.mapped
              ? r.place && r.venue
                ? ` — inside map, as part of ${r.venue.name}`
                : " — inside map"
              : " — directions to the hospital"}
            {" · "}
            {r.venue ? (
              <a href={navigatePath(r.venue, r.place)} className="inline-flex items-center gap-1">
                <Navigation size={13} aria-hidden="true" />
                Open in Findway
              </a>
            ) : (
              // Every hospital can be reached: one the map has no entry for
              // still gets directions to where the register puts it.
              <a href={mapsDirectionsUrl("google", { lat: r.lat, lng: r.lng }, "driving")} className="inline-flex items-center gap-1" rel="noopener">
                <Navigation size={13} aria-hidden="true" />
                Directions
              </a>
            )}
          </li>
        ))}
      </ul>
      <p>
        Findway is independent and is not run by {g.short} or the NHS. On the day, follow the hospital&apos;s signs, and ask staff if you are
        unsure. Spotted something wrong? <Link href="/support">Tell us</Link>.
      </p>
    </InfoPage>
  )
}
