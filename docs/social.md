# Social content

Findway's posts for Instagram, TikTok, YouTube Shorts, Facebook and LinkedIn
are drafted each week from the same venue data the app and the hospital
pages use, and managed in the back office under **Social** (`/admin/social`).
Nothing is posted automatically: a person approves every post.

## The back office

**Social** (`/admin/social`) has three tabs.

- **Posts.** The week's posts, by day. Arrows or the week menu move between
  weeks; the chips filter by status. **Start reviewing** opens the first post
  that needs a decision. A post opens in a panel with its video or images,
  the checks, the caption per platform (editable: saving checks it again,
  and a caption that breaks a rule blocks the post), how far publishing got
  on each platform, and its facts and sources. **Approve** moves straight on
  to the next post to review; Previous and Next go through the week.
  **Export schedule** downloads the approved posts for a scheduler.
- **Results.** Visits each post's links brought, per platform, and the
  profile links.
- **Settings.** How posts go out, the platforms, the setup checklist, the
  profile links for each bio, and the weekly drafting.

Every Wednesday the *Social drafts* workflow drafts the week after; an admin
can also press **Draft a week**. Drafting a week again replaces only
undecided drafts: a decided post is never touched.

## Automatic posting

Chosen under Settings, How posts go out:

| Mode | What happens |
| --- | --- |
| Manual (default) | Nothing is posted for you. Export the schedule, post, then **Mark published**. |
| Auto-post approved posts | Every approved post goes out by itself at its time, to the platforms ticked. Unapprove it before then and it stays put. |
| Autopilot | As auto, and a draft whose checks found nothing at all is approved by itself when its time comes. Anything with a warning waits for a person; anything blocked never goes. |

Posts go out through [Ayrshare](https://www.ayrshare.com), one service
already approved to post to Instagram, TikTok, YouTube, Facebook and LinkedIn
(each platform's own API needs a separate app review). Every quarter of an
hour the *Social posting* workflow asks the site to send what is due
(`/api/social/dispatch`). Each platform's result (its link, or the reason it
failed) shows on the post; a failed platform is tried three times, then waits
for **Retry**. A post more than a day past its time is not sent late. **Post
now** sends an approved post at once, in any mode.

The service fetches the images and video from the site through links that
are signed and expire after three days (`/api/social/media/…`).

To set it up (the Settings tab shows which steps are done):

1. Create an Ayrshare account, connect the five accounts there, and set its
   API key as `AYRSHARE_API_KEY` on the host.
2. Choose a long random secret and set it as `SOCIAL_CRON_SECRET` on the host
   and as a GitHub repository secret.
3. Choose Auto or Autopilot.

The rules are `src/lib/social/autopost.ts`, tested in
`scripts/social/test/autopost.test.mjs`; the sending is
`src/lib/social/publisher.ts`.

### Who can do what

| Role | Social |
| --- | --- |
| Viewer | See the posts, their results and the settings |
| Editor | Edit captions, approve, reject, reopen, post now, mark published |
| Admin | Draft a week; change how posts go out |

Every change is in the audit log.

### Settings on the host

- `DATABASE_URL`: already set for the site and as a repository secret
  (world-data.yml uses it). The drafting workflow publishes with it.
- `GITHUB_DISPATCH_TOKEN` (optional): lets **Draft a week** start the
  workflow. Without it the button links to the workflow on GitHub.
- `AYRSHARE_API_KEY` and `SOCIAL_CRON_SECRET` (optional): automatic posting.
- `ANTHROPIC_API_KEY` (repository secret, optional): captions written by Claude.
- `FINDWAY_SITE_URL` (repository variable, optional): when the site is not
  https://findway.ai.
- `NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN` (optional): App Store links carry
  the post as a campaign.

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
`social_visits` (the daily counts) and `social_settings` (the publishing
mode and platforms).
