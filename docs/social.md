# Social content

Findway's posts for Instagram, TikTok, YouTube Shorts, Facebook and LinkedIn
are drafted each week from the same venue data the app and the hospital
pages use, and managed in the back office under **Social** (`/admin/social`).
Nothing is posted automatically: a person approves every post.

## The week, from the back office

1. **Drafts arrive.** Every Wednesday the *Social drafts* workflow
   (`.github/workflows/social.yml`) drafts the week after: it records the
   demo videos from the live site, draws the images, writes the captions and
   puts them in the back office. An admin can also press **Draft a week** to
   draft any week now (about ten minutes).
2. **Review.** Each post shows its video or images, its caption per platform,
   what the checks found, and every fact with the map entry it came from.
   Editors can change a caption; saving checks it again, and a caption that
   breaks a rule blocks the post until it is fixed. **Approve** or **Reject**.
3. **Schedule.** **Export schedule** downloads the approved posts as a CSV
   (date, UK time, platform, caption, media, link). Download each post's
   video or images from its card and load them into the scheduler (Metricool,
   Buffer or the platforms' own).
4. **Mark published** once a post is live.
5. **See what worked.** Each post shows the visits its links brought, per
   platform; the totals are at the top.

Drafting the same week again replaces only undecided drafts: an approved,
rejected or published post is never touched.

**Profile links.** The Social page lists one link per platform for its bio
(`/links?utm_source=<platform>&utm_medium=social&utm_campaign=bio`). It opens
`/links`: the hospitals in this week's approved posts, the app, and the way
in for hospitals.

### Who can do what

| Role | Social |
| --- | --- |
| Viewer | See the posts and their visits |
| Editor | Edit captions, approve, reject, reopen, mark published |
| Admin | Draft a week |

Every change is in the audit log.

### Setting it up

- `DATABASE_URL`: already set for the site and as a repository secret
  (world-data.yml uses it). The workflow publishes the drafts with it.
- `GITHUB_DISPATCH_TOKEN` (on the host): lets **Draft a week** start the
  workflow. Without it the button links to the workflow on GitHub.
- `ANTHROPIC_API_KEY` (repository secret, optional): lets a drafted week's
  captions be written by Claude.
- `FINDWAY_SITE_URL` (repository variable, optional): the site the posts link
  to and the demos are recorded from, when it is not https://findway.ai.
- `NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN` (on the host, optional): from App
  Store Connect, so App Store links carry the post as a campaign.

## The week's posts

| Format | Count | Audience | Platforms | Slot (UK) |
| --- | --- | --- | --- | --- |
| Demo video: a real walk in the app, entrance to an everyday place | 3 | visitors | TikTok, Instagram, YouTube, Facebook | Mon and Thu 12:30, Sun 19:00 |
| "Finding your way at…" carousel | 1 | visitors | Instagram, Facebook, TikTok | Wed 19:00 |
| "First visit: what's where" carousel | 1 | visitors | Instagram, Facebook | Sat 10:00 |
| Step-free at… | 1 | visitors | Instagram, Facebook, LinkedIn | Fri 18:00 |
| For hospitals (coverage, search gaps) | 2 | hospitals | LinkedIn, Facebook | Tue and Thu 08:15 |

Hospitals rotate week by week. Demos prefer hospitals whose maps have floors.

## What a post may say

The rules are in `src/lib/social/checks.ts`, used both when drafting and when
someone edits a caption in the back office. A **block** stops a post until
its words change; a **warn** is for the reviewer.

- **Blocked:** suggesting the NHS or a hospital endorses, partners with or
  runs Findway; anything that reads as medical advice; promising live
  information, wait times or a map that is always right; a fact with no
  source; a hospital whose map has not been checked by eye.
- **Warned:** superlatives; quoting patients or staff (needs written
  consent); maps that are hand-built but not verified; accessibility claims
  from an unverified map; hospitals whose notes say the site is changing.
- **Never featured:** A&E and urgent care, intensive and critical care,
  maternity delivery, mortuary and bereavement, mental and sexual health, and
  similar places (`isSensitive` in `scripts/social/lib/briefs.mjs`). Someone
  heading for A&E needs the signs and the staff, not an app demo.
- **Hospitals:** verified maps first, then hand-built ones. The generated
  maps whose notes say "has not been checked by eye" are left out unless
  `--include-unchecked` is passed, and their posts are blocked even then.

Every visitor post tells people to follow the hospital's signs and ask
staff on the day, as the app and the hospital pages do.

## Visits and installs

Each link carries `utm_source=<platform>&utm_medium=social&utm_campaign=<post id>`.
When a person opens one, `src/proxy.ts` adds one to that post's count for the
day and page (`social_visits`), after answering. Link previews, crawlers,
prefetches and scripts are not counted. Nothing about the visitor is kept:
no address, no device, no cookie, as the privacy page says. Counts older than
400 days are deleted.

The store buttons on `/links` and on the hospital pages pass the campaign on:
Google Play's `referrer` (Play Console, acquisition reports) and, with the
provider token, the App Store's `ct` (App Analytics, campaigns). Installs per
post are read in those consoles.

The rules for what counts are `src/lib/social/campaign.ts`, tested in
`scripts/social/test/review.test.mjs`.

## Running it by hand

```
npm run dev                                   # the app the demo videos are recorded from
npm run social:week                           # next week
npm run social:week -- --week 2026-11-09      # a given week (its Monday)
npm run social:week -- --no-video             # images and captions only
npm run social:week -- --ai                   # Claude rewrites the captions (needs ANTHROPIC_API_KEY)
DATABASE_URL=… node scripts/social/publish.mjs content/social/2026-11-09   # into the back office
npm run social:test                           # the rules, the drafts, review and visit counting
```

`social:week` writes `content/social/<week>/` (not committed): a folder per
post (`post.json`, `slide-N.png` at 1080 x 1350 or `video.mp4` at
1080 x 1920, and a caption file per platform), plus `review.html` and
`schedule.csv` for reviewing without the back office.

### The Claude rewrite (`--ai`)

`scripts/social/lib/copy.mjs` asks Claude for one caption per platform, from
the draft's own facts and links and nothing else. The answer goes through the
same checks; if it breaks a blocking rule, drops a tracked link or misses a
platform, the template captions stay and the reason shows on the post.

### Demo videos

`scripts/social/lib/record.mjs` opens the walk a poster's QR code would
open (`/navigate?venue=…&to=…&floor=…&lat=…&lng=…`, see
`src/lib/share-link.ts`) on a 540 x 960 phone at 2x, presses Start, steps
through guidance, and captures the screen at full resolution. ffmpeg joins a
title card, the walk and an end card into an MP4. Guidance traces and search
misses are answered locally, never sent to the database. Without internet
the street map behind the floor plan stays blank.

## Storage

`db/migrations/0010_social.sql` (applied by the app on first use):
`social_posts` (the drafts and decisions), `social_media` (their images and
video, served to staff only by `/api/admin/social/media/…`) and
`social_visits` (the daily counts).
