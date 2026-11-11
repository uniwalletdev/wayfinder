"use client"

import { useEffect, useState } from "react"
import { apiUrl } from "@/lib/app-shell"
import { countryName, detectCountry, HOME_COUNTRY } from "@/lib/country"

// The home page's coverage line, told from where the visitor is. The page is
// static, so it first says what is true everywhere (the hospitals mapped
// inside); in the browser it then names the visitor's own country: the NHS
// hospitals for someone in the UK, and for anyone else how many of their
// country's hospitals are on the map, from the world data (/api/world).

interface CountrySummary {
  country: string
  hospitals: number
  indoor: number
  siteMaps: number
}

type Coverage =
  | { kind: "home" }
  | { kind: "country"; code: string; hospitals: number; maps: number }
  | { kind: "world"; hospitals: number; countries: number; maps: number }

const n = (v: number) => v.toLocaleString("en-GB")
const Strong = ({ children }: { children: React.ReactNode }) => <strong className="font-display font-bold text-wf-ink">{children}</strong>

// What to say for this visitor, or null to keep the line that is true
// everywhere (the world data couldn't be reached).
async function whereFrom(nhsMapped: number, ukLocated: number): Promise<Coverage | null> {
  const here = detectCountry()
  if (here === HOME_COUNTRY) return { kind: "home" }
  try {
    const res = await fetch(apiUrl("/api/world"))
    if (!res.ok) return null
    const data = (await res.json()) as { countries?: CountrySummary[] }
    if (!data.countries?.length) return null
    const mine = data.countries.find((c) => c.country === here)
    if (mine && mine.hospitals > 0) return { kind: "country", code: here, hospitals: mine.hospitals, maps: mine.indoor + mine.siteMaps }
    const others = data.countries.filter((c) => c.country !== HOME_COUNTRY)
    return {
      kind: "world",
      hospitals: others.reduce((sum, c) => sum + c.hospitals, 0) + ukLocated + nhsMapped,
      countries: others.length + 1,
      maps: others.reduce((sum, c) => sum + c.indoor + c.siteMaps, 0),
    }
  } catch {
    return null
  }
}

// `mapped`: hospitals mapped floor by floor anywhere; `nhsMapped`: those in
// the UK; `ukLocated`: the UK's other hospitals, located but not yet mapped.
export default function CoverageLine({ mapped, nhsMapped, ukLocated }: { mapped: number; nhsMapped: number; ukLocated: number }) {
  const [coverage, setCoverage] = useState<Coverage | null>(null)

  useEffect(() => {
    let live = true
    whereFrom(nhsMapped, ukLocated).then((c) => {
      if (live && c) setCoverage(c)
    })
    return () => {
      live = false
    }
  }, [nhsMapped, ukLocated])

  if (coverage?.kind === "home") {
    return (
      <>
        <Strong>{nhsMapped} NHS hospitals</Strong> mapped floor by floor
        {ukLocated > 0 && (
          <>
            {" "}· <Strong>{n(ukLocated)} more</Strong> located across the UK, ready to be mapped
          </>
        )}
      </>
    )
  }
  if (coverage?.kind === "country") {
    return (
      <>
        In {countryName(coverage.code)}: <Strong>{n(coverage.hospitals)} hospitals</Strong> on the map, with directions to each
        {coverage.maps > 0 && <>, {n(coverage.maps)} with a site or inside map</>}
        {" "}· <Strong>{mapped} hospitals</Strong> mapped floor by floor so far
      </>
    )
  }
  if (coverage?.kind === "world") {
    return (
      <>
        <Strong>{n(coverage.hospitals)} hospitals</Strong> in {coverage.countries} countries on the map
        {coverage.maps > 0 && <>, {n(coverage.maps)} with a site or inside map</>} · <Strong>{mapped}</Strong> mapped floor by floor
      </>
    )
  }
  return (
    <>
      <Strong>{mapped} hospitals</Strong> mapped floor by floor so far
    </>
  )
}
