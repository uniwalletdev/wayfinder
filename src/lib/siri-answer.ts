// What Siri says, and which link it opens, for "where is X at Y hospital":
// one sentence for the voice, one link for the screen. Used by /api/siri, the
// address the "Add Findway to Siri" shortcut asks (docs/siri.md); the iPhone
// app's own Siri actions say the same (ios/App/App/FindwayIntents.swift).
import type { FindPlaceAnswer } from "./mcp/hospital-tools"

export interface SiriAnswer {
  status: FindPlaceAnswer["status"]
  spoken: string
  url: string | null
}

export function siriAnswer(a: FindPlaceAnswer, hospitalQuery: string, placeQuery: string): SiriAnswer {
  switch (a.status) {
    case "found": {
      const p = a.places[0]
      return {
        status: a.status,
        spoken: p.where ? `${p.name}, ${a.hospital.name}: ${p.where}. Opening directions in Findway.` : `Here are directions to ${p.name} at ${a.hospital.name}.`,
        url: p.directionsUrl,
      }
    }
    case "no_match": {
      const did = a.suggestions[0] ? ` Did you mean ${a.suggestions[0]}?` : ""
      return {
        status: a.status,
        spoken: `Findway's map of ${a.hospital.name} has nothing called ${placeQuery}.${did} I'll open the hospital so you can look.`,
        url: a.hospital.pageUrl ?? a.hospital.openInFindwayUrl,
      }
    }
    case "no_map":
      return {
        status: a.status,
        spoken: `Findway doesn't have an inside map of ${a.hospital.name} yet. I'll open directions to the hospital; once there, follow the signs or ask at reception.`,
        url: a.hospital.directionsThere.appleMaps,
      }
    case "no_hospital":
      return { status: a.status, spoken: `Findway couldn't find a hospital called ${hospitalQuery}. Try its full name, or the town.`, url: null }
  }
}
