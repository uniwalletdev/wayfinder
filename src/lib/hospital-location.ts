import "server-only"
import { VENUE_LOADERS } from "./venues/catalog-data"
import { parseWorldId, getVenue as getWorldVenue, getHospital } from "./world-db"
import type { Coordinates } from "./types"

// Where a hospital is, by the id the app knows it by: one of Findway's own
// maps, an NHS directory hospital ("nhs-…"), or one from OpenStreetMap's
// directory ("osm-gb-w123"). For the back office, to put a visitor's photo of
// a hospital with no map yet on the street map at the right place. Null when
// the id is none of these.
export async function hospitalLocation(id: string): Promise<{ name: string; center: Coordinates } | null> {
  if (Object.prototype.hasOwnProperty.call(VENUE_LOADERS, id)) {
    const v = await VENUE_LOADERS[id]()
    return { name: v.name, center: v.center }
  }
  if (id.startsWith("nhs-")) {
    const { NHS_HOSPITAL_VENUES } = await import("./venues/nhs-hospitals")
    const v = NHS_HOSPITAL_VENUES.find((x) => x.id === id)
    return v ? { name: v.name, center: v.center } : null
  }
  const world = parseWorldId(id)
  if (world) {
    try {
      const built = await getWorldVenue(world.id)
      if (built) return { name: built.name, center: built.center }
      const row = await getHospital(world.country, world.rowId)
      return row ? { name: row.name, center: { lat: row.lat, lng: row.lng } } : null
    } catch {
      return null
    }
  }
  return null
}
