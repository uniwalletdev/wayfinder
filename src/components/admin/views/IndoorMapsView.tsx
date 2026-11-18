"use client"
import { useMemo, useState } from "react"
import { Download } from "lucide-react"
import { useAdmin, PageHeader, Card, Stat, Table, Td, Badge, Button, Select, SearchBox, Loading, ErrorState, Empty, fmtNumber, fmtAgo, downloadCsv } from "../ui"
import { countryName } from "@/lib/country"

// The indoor maps from OpenStreetMap, rated (src/lib/world-quality.ts), best
// first. Good and usable ones have a page on the website that search engines
// can find. Thin ones work in the app but are kept out of search indexes. A
// popular hospital with a thin map is one worth asking for its own map.

type Tier = "good" | "usable" | "thin"

interface IndoorMap {
  id: string
  country: string
  name: string
  city: string | null
  slug: string
  stats: { places: number; named: number; floors: number; corridorM: number }
  tier: Tier
  score: number
  indexed: boolean
  updatedAt: string
}

const TIER: Record<Tier, { label: string; tone: "green" | "teal" | "amber"; hint: string }> = {
  good: { label: "Good", tone: "green", hint: "20+ different places and corridors to follow: worth promoting" },
  usable: { label: "Usable", tone: "teal", hint: "8+ places and some corridor: helps, has an indexed page" },
  thin: { label: "Thin", tone: "amber", hint: "a start someone made: works in the app, kept out of search indexes" },
}

function osmLink(id: string): string | null {
  const m = id.match(/^osm-[a-z]{2}-([nwr])(\d+)$/)
  return m ? `https://www.openstreetmap.org/${{ n: "node", w: "way", r: "relation" }[m[1] as "n" | "w" | "r"]}/${m[2]}` : null
}

export default function IndoorMapsView() {
  const { data, error, loading, reload } = useAdmin<{ maps: IndoorMap[] }>("/api/admin/indoor-maps")
  const [tier, setTier] = useState<"all" | Tier>("all")
  const [country, setCountry] = useState("all")
  const [q, setQ] = useState("")

  const maps = useMemo(() => data?.maps ?? [], [data])
  const countries = useMemo(
    () => [...new Set(maps.map((m) => m.country))].sort((a, b) => countryName(a).localeCompare(countryName(b), "en-GB")),
    [maps]
  )
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return maps.filter(
      (m) =>
        (tier === "all" || m.tier === tier) &&
        (country === "all" || m.country === country) &&
        (!needle || m.name.toLowerCase().includes(needle) || (m.city ?? "").toLowerCase().includes(needle))
    )
  }, [maps, tier, country, q])
  const count = (t: Tier) => maps.filter((m) => m.tier === t).length

  return (
    <>
      <PageHeader
        title="Indoor maps from OpenStreetMap"
        description="Hospitals whose inside OpenStreetMap volunteers have mapped, best first. Every one opens in the app with directions. Good and usable ones also have a page on the website that search engines can find; thin ones are kept out of search indexes. A busy hospital with a thin map is one worth asking for its own floor plan."
        actions={
          <Button
            disabled={!shown.length}
            onClick={() =>
              downloadCsv("findway-indoor-maps.csv", [
                ["Hospital", "Town", "Country", "Rating", "Score", "Places", "Different places", "Floors", "Corridor (m)", "Page", "Updated"],
                ...shown.map((m) => [m.name, m.city ?? "", countryName(m.country), TIER[m.tier].label, m.score, m.stats.places, m.stats.named, m.stats.floors, m.stats.corridorM, `/hospitals/${m.slug}`, m.updatedAt]),
              ])
            }
          >
            <Download size={14} aria-hidden="true" /> Export CSV
          </Button>
        }
      />
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !maps.length ? (
        <Empty title="No indoor maps published yet">They arrive with the World hospital data workflow.</Empty>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Indoor maps" value={fmtNumber(maps.length)} hint={`in ${countries.length} countries`} />
            {(["good", "usable", "thin"] as Tier[]).map((t) => (
              <Stat key={t} label={TIER[t].label} value={fmtNumber(count(t))} hint={TIER[t].hint} />
            ))}
          </div>
          <Card>
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <Select
                label="Rating"
                value={tier}
                onChange={(v) => setTier(v as "all" | Tier)}
                options={[{ value: "all", label: "All" }, ...(["good", "usable", "thin"] as Tier[]).map((t) => ({ value: t, label: TIER[t].label }))]}
              />
              <Select
                label="Country"
                value={country}
                onChange={setCountry}
                options={[{ value: "all", label: "All countries" }, ...countries.map((c) => ({ value: c, label: countryName(c) }))]}
              />
              <SearchBox value={q} onChange={setQ} placeholder="Hospital or town" />
            </div>
            {!shown.length ? (
              <Empty title="Nothing matches" />
            ) : (
              <Table head={["Hospital", "Rating", "Places", "Floors", "Corridor", "Updated", ""]}>
                {shown.map((m) => {
                  const osm = osmLink(m.id)
                  return (
                    <tr key={m.id} className="border-t border-wf-border-faint">
                      <Td>
                        <span className="block text-sm font-semibold text-wf-ink">{m.name}</span>
                        <span className="text-xs text-wf-muted">{[m.city, countryName(m.country)].filter(Boolean).join(", ")}</span>
                      </Td>
                      <Td>
                        <Badge tone={TIER[m.tier].tone} title={TIER[m.tier].hint}>{TIER[m.tier].label}</Badge>
                        <span className="ml-2 text-xs text-wf-muted">{m.score}</span>
                      </Td>
                      <Td className="text-sm">
                        {m.stats.named} <span className="text-xs text-wf-muted">of {m.stats.places}</span>
                      </Td>
                      <Td className="text-sm">{m.stats.floors}</Td>
                      <Td className="text-sm">{fmtNumber(m.stats.corridorM)} m</Td>
                      <Td className="whitespace-nowrap text-xs text-wf-muted">{fmtAgo(m.updatedAt)}</Td>
                      <Td className="whitespace-nowrap text-xs">
                        <a className="text-wf-primary hover:underline" href={`/hospitals/${m.slug}`} target="_blank" rel="noreferrer">
                          Page{m.indexed ? "" : " (not indexed)"}
                        </a>
                        {" · "}
                        <a className="text-wf-primary hover:underline" href={`/navigate?venue=${encodeURIComponent(m.id)}`} target="_blank" rel="noreferrer">
                          App
                        </a>
                        {osm && (
                          <>
                            {" · "}
                            <a className="text-wf-primary hover:underline" href={osm} target="_blank" rel="noreferrer">
                              OSM
                            </a>
                          </>
                        )}
                      </Td>
                    </tr>
                  )
                })}
              </Table>
            )}
          </Card>
        </>
      )}
    </>
  )
}
