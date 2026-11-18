import type { MetadataRoute } from "next"
import { siteUrl } from "@/lib/site-url"
import { SEED_VENUES } from "@/lib/venues"
import { hospitalPages, hospitalPath } from "@/lib/hospital-pages"
import { indoorCatalog, worldAvailable } from "@/lib/world-db"

// /hospitals/sitemap.xml: the pages of the indoor maps from OpenStreetMap
// that are worth reading (src/lib/world-quality.ts). They live in the
// database and change monthly, so this is rebuilt daily rather than at deploy
// time like the main sitemap (src/app/sitemap.ts), which lists Findway's own
// maps. robots.txt names both.
export const revalidate = 86400

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!worldAvailable()) return []
  const base = siteUrl()
  try {
    const entries = await indoorCatalog(new Set(hospitalPages(SEED_VENUES).map((p) => p.slug)))
    return entries
      .filter((e) => e.indexed)
      .map((e) => ({
        url: new URL(hospitalPath(e.slug), base).toString(),
        lastModified: new Date(e.updatedAt),
        changeFrequency: "monthly" as const,
        priority: e.tier === "good" ? 0.6 : 0.4,
      }))
  } catch {
    return []
  }
}
