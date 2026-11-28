import type { Metadata } from "next"
import Link from "next/link"
import InfoPage from "@/components/InfoPage"
import JsonLd from "@/components/JsonLd"
import { SEED_VENUES } from "@/lib/venues"
import { countsPhrase, hospitalAddress, hospitalPages, hospitalPath, placeCounts, HOSPITALS_PATH, type HospitalPage } from "@/lib/hospital-pages"
import { breadcrumbNode, graph, hospitalListNode } from "@/lib/structured-data"
import { appAvailability } from "@/lib/store-links"
import { siteUrl } from "@/lib/site-url"
import { indoorCatalog, worldAvailable, type IndoorEntry } from "@/lib/world-db"
import { countryName } from "@/lib/country"
import { HOSPITAL_GROUPS } from "@/lib/venues/hospital-groups-data"

// Every hospital with a page (src/app/hospitals/[slug]), grouped by the trust
// that runs it: the way into those pages for people and crawlers alike. Then
// every indoor map from OpenStreetMap, by country, from the database; rebuilt
// daily.

export const revalidate = 86400

// The worldwide maps, or none when the database cannot be reached (a build
// without one, or a blip): the page still lists Findway's own maps.
async function worldPages(): Promise<IndoorEntry[]> {
  if (!worldAvailable()) return []
  try {
    return await indoorCatalog(new Set(PAGES.map((p) => p.slug)))
  } catch {
    return []
  }
}

function byCountry(entries: IndoorEntry[]): [string, IndoorEntry[]][] {
  const groups = new Map<string, IndoorEntry[]>()
  for (const e of entries) groups.set(e.country, [...(groups.get(e.country) ?? []), e])
  return [...groups]
    .map(([cc, list]): [string, IndoorEntry[]] => [countryName(cc), list.sort((a, b) => a.name.localeCompare(b.name, "en-GB"))])
    .sort(([a], [b]) => a.localeCompare(b, "en-GB"))
}

const PAGES = hospitalPages(SEED_VENUES)
const isMapped = (v: { floorPlans: unknown[]; waypoints: unknown[] }) => v.floorPlans.length > 0 || v.waypoints.length > 0
const LOCATED = SEED_VENUES.filter((v) => v.visibility === "public" && v.category === "hospital" && !isMapped(v)).length

// The NHS hospitals, and any mapped elsewhere (a Findway map can be of a
// hospital in any country), so "NHS" is only said of the UK's.
const NHS_PAGES = PAGES.filter((p) => (p.venue.country ?? "GB") === "GB").length
const ABROAD = PAGES.length - NHS_PAGES
const DESCRIPTION = `Maps of ${NHS_PAGES} NHS hospitals${ABROAD ? ` and ${ABROAD} ${ABROAD === 1 ? "hospital" : "hospitals"} in other countries` : ""}, with every ward, clinic and department, and step-by-step directions from the entrance. Free ${appAvailability()}.`

export const metadata: Metadata = {
  title: "Hospital maps",
  description: DESCRIPTION,
  alternates: { canonical: HOSPITALS_PATH },
}

function byTrust(pages: HospitalPage[]): [string, HospitalPage[]][] {
  const groups = new Map<string, HospitalPage[]>()
  for (const p of pages) {
    const trust = hospitalAddress(p.venue).trust ?? "Other hospitals"
    groups.set(trust, [...(groups.get(trust) ?? []), p])
  }
  return [...groups]
    .map(([trust, list]): [string, HospitalPage[]] => [trust, list.sort((a, b) => a.venue.name.localeCompare(b.venue.name, "en-GB"))])
    .sort(([a], [b]) => a.localeCompare(b, "en-GB"))
}

export default async function HospitalsPage() {
  const base = siteUrl()
  const world = await worldPages()
  return (
    <InfoPage eyebrow="Hospital maps" title={ABROAD ? "Find your way around the hospital" : "Find your way around NHS hospitals"} lead={DESCRIPTION}>
      <JsonLd
        data={graph(
          hospitalListNode(base, PAGES),
          breadcrumbNode(base, [
            { name: "Findway", path: "/" },
            { name: "Hospital maps", path: HOSPITALS_PATH },
          ]),
        )}
      />
      <p>
        Choose a hospital to see where its wards, clinics and departments are. Each one opens in Findway with directions from the entrance,
        avoiding stairs unless you choose otherwise.
        {LOCATED > 0 && (
          <>
            {" "}Findway also knows where {LOCATED.toLocaleString("en-GB")} more NHS hospitals and clinics are: <Link href="/navigate">open the map</Link>{" "}
            to get directions to any of them.
          </>
        )}
      </p>
      {HOSPITAL_GROUPS.length > 0 && (
        <section>
          <h2>Hospital groups</h2>
          <p>NHS trusts that run several hospitals, with all their hospitals on one page.</p>
          <ul className="wf-cols">
            {HOSPITAL_GROUPS.map((g) => (
              <li key={g.id}>
                <Link href={`${HOSPITALS_PATH}/groups/${g.id}`}>{g.short}</Link>
                <span className="text-wf-muted"> · {g.members.length} hospitals</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {byTrust(PAGES).map(([trust, pages]) => (
        <section key={trust}>
          <h2>{trust}</h2>
          <ul>
            {pages.map((p) => {
              const { line } = hospitalAddress(p.venue)
              const counts = countsPhrase(placeCounts(p.venue))
              return (
                <li key={p.slug}>
                  <Link href={hospitalPath(p.slug)}>{p.venue.name}</Link>
                  {line && <span className="text-wf-muted"> · {line}</span>}
                  {counts && <span className="block text-[14px] text-wf-muted">{counts}</span>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {world.length > 0 && (
        <>
          <h2>Mapped by OpenStreetMap volunteers</h2>
          <p>
            Indoor maps of {world.length.toLocaleString("en-GB")} more hospitals around the world, drawn by volunteers on OpenStreetMap (data ©{" "}
            <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>). Each opens in Findway with directions along the
            corridors they mapped.
          </p>
          {byCountry(world).map(([country, entries]) => (
            <section key={country}>
              <h3>{country}</h3>
              <ul className={entries.length > 8 ? "wf-cols" : undefined}>
                {entries.map((e) => (
                  <li key={e.id}>
                    <Link href={hospitalPath(e.slug)}>{e.name}</Link>
                    {e.city && <span className="text-wf-muted"> · {e.city}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </InfoPage>
  )
}
