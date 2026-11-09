"use client"
import { Stat, Card, Empty, fmtNumber } from "../../ui"
import WeekBar from "./WeekBar"
import { PLATFORM_LABELS, STATUS, postTitle, type SocialData, type SocialPost } from "./shared"
import { Badge } from "../../ui"
import { SOCIAL_PLATFORMS } from "@/lib/social/campaign"

// How the week's posts did: visits each one's links brought, per platform,
// and the profile links. Installs are reported per post by the stores.

export default function ResultsTab({ data, posts, onWeek }: { data: SocialData; posts: SocialPost[]; onWeek: (w: string) => void }) {
  if (!data.week) {
    return (
      <Card>
        <Empty title="Nothing to show yet">Results appear once posts are out and people follow their links.</Empty>
      </Card>
    )
  }
  const visitsOf = (campaign: string, source?: string) =>
    data.visits.filter((v) => v.campaign === campaign && (!source || v.source === source)).reduce((n, v) => n + v.visits, 0)
  const fromPosts = data.visits.filter((v) => v.campaign !== "bio").reduce((n, v) => n + v.visits, 0)
  const fromBio = visitsOf("bio")
  const published = posts.filter((p) => p.status === "published").length
  const rows = [...posts].sort((a, b) => visitsOf(b.id) - visitsOf(a.id))
  const best = rows[0] && visitsOf(rows[0].id) > 0 ? rows[0] : null
  const byPlatform = SOCIAL_PLATFORMS.map((p) => ({ p, n: data.visits.filter((v) => v.source === p).reduce((s, v) => s + v.visits, 0) }))
  const top = Math.max(1, ...byPlatform.map((x) => x.n))

  return (
    <>
      <WeekBar weeks={data.weeks} week={data.week} onWeek={onWeek} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Visits from posts" value={fmtNumber(fromPosts)} hint="Since the week began" />
        <Stat label="From profile links" value={fmtNumber(fromBio)} hint="The link in each bio" />
        <Stat label="Posts published" value={`${fmtNumber(published)} of ${fmtNumber(posts.length)}`} />
        <Stat label="Best post" value={best ? fmtNumber(visitsOf(best.id)) : "—"} hint={best ? postTitle(best) : "No visits yet"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
        <Card title="Visits per post">
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13.5px]">
              <thead>
                <tr className="border-b border-wf-border text-left text-[12px] font-semibold uppercase tracking-wide text-wf-muted">
                  <th className="px-5 py-2 font-semibold">Post</th>
                  {SOCIAL_PLATFORMS.map((p) => (
                    <th key={p} className="px-2 py-2 text-right font-semibold">
                      {PLATFORM_LABELS[p]}
                    </th>
                  ))}
                  <th className="px-5 py-2 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((post) => (
                  <tr key={post.id} className="border-b border-wf-border-faint last:border-b-0">
                    <td className="px-5 py-2.5">
                      <span className="block font-semibold text-wf-ink">{postTitle(post)}</span>
                      <Badge tone={STATUS[post.status]?.tone ?? "neutral"}>{STATUS[post.status]?.label ?? post.status}</Badge>
                    </td>
                    {SOCIAL_PLATFORMS.map((p) => (
                      <td key={p} className="px-2 py-2.5 text-right tabular-nums text-wf-body">
                        {post.platforms.includes(p) ? fmtNumber(visitsOf(post.id, p)) : <span className="text-wf-faint">·</span>}
                      </td>
                    ))}
                    <td className="px-5 py-2.5 text-right font-semibold tabular-nums text-wf-ink">{fmtNumber(visitsOf(post.id))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-5">
          <Card title="By platform">
            <ul className="space-y-2.5">
              {byPlatform.map(({ p, n }) => (
                <li key={p}>
                  <div className="mb-1 flex justify-between text-[13px]">
                    <span className="font-medium text-wf-body">{PLATFORM_LABELS[p]}</span>
                    <span className="tabular-nums text-wf-muted">{fmtNumber(n)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-wf-surface">
                    <div className="h-full rounded-full bg-wf-primary" style={{ width: `${(n / top) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Installs">
            <p className="text-[13px] leading-relaxed text-wf-muted">
              The stores count installs per post: Google Play Console, under Acquisition reports, and App Store Connect, under App Analytics, Campaigns (once the
              provider token is set).
            </p>
          </Card>
        </div>
      </div>
    </>
  )
}
