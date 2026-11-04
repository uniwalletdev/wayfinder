# Social content

`npm run social:week` drafts a week of posts for Instagram, TikTok, YouTube
Shorts, Facebook and LinkedIn from the same venue data the app and the
hospital pages use. It posts nothing: a person approves every post, then
imports the approved ones into the scheduler.

```
npm run dev                                   # the app the demo videos are recorded from
npm run social:week                           # next week
npm run social:week -- --week 2026-11-09      # a given week (its Monday)
npm run social:week -- --no-video             # images and captions only
npm run social:week -- --ai                   # Claude rewrites the captions (needs ANTHROPIC_API_KEY)
npm run social:test                           # the rules, the drafts and the schedule
```

It writes `content/social/<week>/` (not committed):

| File | What it is |
| --- | --- |
| `review.html` | Every draft of the week: images or video, caption per platform, the checks, and each fact with the map entry it came from. Approve or reject, add notes, **Save decisions** downloads `decisions.json`. |
| `schedule.csv` | One row per post per platform: date, UK time, caption, media, tracked link. Plain column names, to map onto the scheduler's bulk import. |
| `<post>/` | `post.json`, `slide-N.png` (1080 x 1350) or `video.mp4` (1080 x 1920, about 18 s), and `caption-<platform>.txt`. |

## The week

| Format | Count | Audience | Platforms | Slot (UK) |
| --- | --- | --- | --- | --- |
| Demo video: a real walk in the app, entrance to an everyday place | 3 | visitors | TikTok, Instagram, YouTube, Facebook | Mon and Thu 12:30, Sun 19:00 |
| "Finding your way at…" carousel | 1 | visitors | Instagram, Facebook, TikTok | Wed 19:00 |
| "First visit: what's where" carousel | 1 | visitors | Instagram, Facebook | Sat 10:00 |
| Step-free at… | 1 | visitors | Instagram, Facebook, LinkedIn | Fri 18:00 |
| For hospitals (coverage, search gaps) | 2 | hospitals | LinkedIn, Facebook | Tue and Thu 08:15 |

Hospitals rotate week by week. Demos prefer hospitals whose maps have floors.

## What a post may say

The rules are in `scripts/social/lib/checks.mjs`. A **block** stops a draft
until its words change; a **warn** is for the reviewer.

- **Blocked:** suggesting the NHS or a hospital endorses, partners with or
  runs Findway; anything that reads as medical advice; promising live
  information, wait times or a map that is always right; a fact with no
  source; a hospital whose map has not been checked by eye.
- **Warned:** superlatives; quoting patients or staff (needs written
  consent); maps that are hand-built but not verified; accessibility claims
  from an unverified map; hospitals whose notes say the site is changing.
- **Never featured:** A&E and urgent care, intensive and critical care,
  maternity delivery, mortuary and bereavement, mental and sexual health, and
  similar places (`isSensitive` in `briefs.mjs`). Someone heading for A&E
  needs the signs and the staff, not an app demo.
- **Hospitals:** verified maps first, then hand-built ones. The generated
  maps whose notes say "has not been checked by eye" are left out unless
  `--include-unchecked` is passed, and their posts are blocked even then.

Every visitor post tells people to follow the hospital's signs and ask
staff on the day, as the app and the hospital pages do.

## Links and installs

Each link carries `utm_source=<platform>&utm_medium=social&utm_campaign=<post id>`,
so a visit can be counted against the post that sent it on the server, with
no tracker in the page (the privacy page promises none). Instagram and
TikTok captions say "Link in bio".

Still to do, once the accounts exist:

- a link-in-bio page on the site listing the week's hospitals;
- counting `utm_*` visits on the server, as totals per campaign;
- Google Play install referrer and App Store Connect campaign links
  (needs the App Store provider token), so installs are counted per post.

## The Claude rewrite (`--ai`)

`scripts/social/lib/copy.mjs` asks Claude for one caption per platform, from
the draft's own facts and links and nothing else. The answer goes through the
same checks; if it breaks a blocking rule, drops a tracked link or misses a
platform, the template captions stay and the reason shows on the review
sheet. Credentials come from `ANTHROPIC_API_KEY` (or an `ant auth login`
profile).

## Demo videos

`scripts/social/lib/record.mjs` opens the walk a poster's QR code would
open (`/navigate?venue=…&to=…&floor=…&lat=…&lng=…`, see
`src/lib/share-link.ts`) on a 540 x 960 phone at 2x, presses Start, steps
through guidance, and captures the screen at full resolution. ffmpeg joins a
title card, the walk and an end card into an MP4. Guidance traces and search
misses are answered locally, never sent to the database. Pass `--app` to
record against a deployed site instead of `npm run dev`; without internet
the street map behind the floor plan stays blank.
