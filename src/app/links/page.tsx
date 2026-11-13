import type { Metadata } from "next"
import Link from "next/link"
import { Navigation, MapPin, Building2, ArrowRight } from "lucide-react"
import InfoPage from "@/components/InfoPage"
import { SEED_VENUES } from "@/lib/venues"
import { hospitalPages, hospitalPath } from "@/lib/hospital-pages"
import { appAvailability } from "@/lib/store-links"
import { isDatabaseConfigured } from "@/lib/db"
import { postsForLinks, type LinkPost } from "@/lib/social/posts"
import { parseCampaign, storeLinks, withCampaign, type Campaign } from "@/lib/social/campaign"

// The page every social profile links to ("link in bio"): this week's
// hospitals from the approved posts, the app, and the way in for hospitals.
// Each link carries the platform and the post on, so a visit counts against
// the post that brought it (src/proxy.ts); nothing about the visitor is kept.

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Findway: hospital maps and directions",
  description: "Find any ward, clinic or department in a hospital, with step-by-step directions from the entrance. Free on the web, iPhone and Android.",
  alternates: { canonical: "/links" },
}

const PAGES = hospitalPages(SEED_VENUES)
const pageOf = (slug: string) => PAGES.find((p) => p.slug === slug)

// Without the database, or before any post is approved: the hospitals whose
// maps have been checked.
const FALLBACK = PAGES.filter((p) => p.venue.verified).slice(0, 6)

const LABELS: Record<string, string> = {
  demo: "Watch the walk",
  "where-is": "Where things are",
  "first-visit": "First visit guide",
  "step-free": "Step-free routes",
  "ask-ai": "Ask your AI assistant",
  "whats-new": "What's new in Findway",
  quiz: "Can you find it? Quiz",
  "ai-video": "Watch: Findway in ChatGPT",
  "news-video": "Watch the walk",
}

interface Item {
  href: string
  title: string
  sub: string
}

async function thisWeek(c: Campaign | null): Promise<Item[]> {
  let posts: LinkPost[] = []
  if (isDatabaseConfigured()) {
    try {
      posts = await postsForLinks()
    } catch (err) {
      console.warn("Links page: could not read the week's posts:", err instanceof Error ? err.message : err)
    }
  }
  const tag = (path: string, campaign: string) => (c ? withCampaign(path, { source: c.source, campaign }) : path)
  const seen = new Set<string>()
  const items: Item[] = []
  for (const p of posts) {
    if (!p.hospital || seen.has(p.hospital.slug) || !pageOf(p.hospital.slug)) continue
    seen.add(p.hospital.slug)
    items.push({ href: tag(hospitalPath(p.hospital.slug), p.id), title: p.hospital.name, sub: LABELS[p.format] ?? "Hospital map" })
  }
  if (items.length) return items
  return FALLBACK.map((p) => ({ href: tag(hospitalPath(p.slug), "bio"), title: p.venue.name, sub: "Hospital map" }))
}

export default async function LinksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams
  const params = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])))
  const c = parseCampaign(params)
  const items = await thisWeek(c)
  const stores = storeLinks(c)
  const tag = (path: string) => (c ? withCampaign(path, c) : path)

  return (
    <InfoPage eyebrow="Findway" title="Find your way inside hospitals" lead={`Search any ward, clinic or department and get step-by-step directions from the entrance. Free ${appAvailability()}.`}>
      <div className="not-prose flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <a href="/navigate" className="flex items-center justify-center gap-2 rounded-2xl bg-wf-primary px-6 py-3.5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(10,93,194,0.3)]">
          <Navigation size={16} aria-hidden="true" /> Open the map
        </a>
        <a href={stores.apple} className="flex items-center justify-center rounded-2xl border border-wf-border px-6 py-3.5 text-sm font-semibold text-wf-ink hover:border-wf-primary">
          Download on the App Store
        </a>
        <a href={stores.play} className="flex items-center justify-center rounded-2xl border border-wf-border px-6 py-3.5 text-sm font-semibold text-wf-ink hover:border-wf-primary">
          Get it on Google Play
        </a>
      </div>

      <h2>In this week&apos;s posts</h2>
      <ul className="not-prose mt-4 grid gap-3 sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.href}>
            <Link href={i.href} className="flex items-center gap-3 rounded-2xl border border-wf-border px-4 py-3.5 hover:border-wf-primary">
              <MapPin size={18} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-wf-ink">{i.title}</span>
                <span className="block text-[13px] text-wf-muted">{i.sub}</span>
              </span>
              <ArrowRight size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <p>
        <Link href={tag("/hospitals")}>Every hospital map</Link>. Findway gives directions only, never medical advice: follow the hospital&apos;s signs and ask staff on the day.
      </p>

      <h2>Run a hospital?</h2>
      <p className="flex items-start gap-2">
        <Building2 size={18} className="mt-1 flex-shrink-0 text-wf-muted" aria-hidden="true" />
        <span>
          Make your hospital&apos;s listing Official: verified, branded and kept up to date. <Link href={tag("/for-hospitals")}>See what it includes</Link>.
        </span>
      </p>
    </InfoPage>
  )
}
