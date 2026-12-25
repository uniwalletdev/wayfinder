# Back office

`/admin` is where the people who run Findway manage it. `/coverage` leads there
too. It is web only: the Android and iOS apps leave it out.

| Section | What it does |
| --- | --- |
| Overview | Counts of hospitals, maps, shared venues, accounts and activity, and what needs attention |
| Coverage | Every country, site map and indoor map published, each one opening in the app |
| Venues | Venues people mapped and shared: change who can find them, mark them verified, delete them |
| Inbox | Reports about places people published (sent from the app) and messages from the support page: remove a reported place, block whoever published it, dismiss, reply by email; unblock publishers |
| Searches | What people searched for inside a hospital and did not find, grouped; mark each resolved; export CSV |
| Activity | Navigation signals by day and by hospital, aggregated; delete signals past the 30-day retention |
| Customers | Hospitals that pay for an Official listing: plans, renewals, PO numbers, and sign-ups waiting for review (docs/subscriptions.md) |
| Messages | Email to hospital customers, a banner in the app and on the website, and notifications to phones that asked: draft, test, approve, schedule, stop, and see how each went (docs/messages.md) |
| Funding | Every investor, accelerator and grant Findway has applied to, what needs the founder, and the facts used to answer funders (docs/funding.md) |
| Users & roles | The back office team, and every account: give or take roles, ban, unban, delete |
| Audit log | Every change made in the back office, who made it and when |
| Social | Each week's posts for Instagram, TikTok, YouTube, Facebook and LinkedIn: review and approve them, post them by hand or automatically, see the visits each brought, and set how posts go out (docs/social.md) |
| System | Which integrations are on, database health, recent workflow runs, and starting a data refresh |

## Roles

Each role includes everything below it.

| Role | Can |
| --- | --- |
| Owner | Everything, including making someone an admin or owner, and deleting accounts |
| Admin | Accounts (ban, unban, make someone an editor or viewer), the audit log, data retention, data refreshes, drafting a week of social posts and choosing how they go out, paying hospitals, messages to customers and app users, funding |
| Editor | Moderate shared venues, the Inbox and missed searches; approve and edit social posts |
| Viewer | Read every section except the Inbox, accounts and the audit log; change nothing |

Whoever signs in with the owner's email and password (below) is an owner.
Anyone else who signs in with a Clerk account is an ordinary Findway user and
sees "No back office access" until given a role. Nobody can change their own role, and the owners named in
`ADMIN_EMAILS` cannot be demoted, banned or deleted from the back office, so a
deployment can never lock its owners out.

The rules live in `src/lib/backoffice/roles.ts` and are tested by
`scripts/lib-test/backoffice-roles.test.mjs`.

## Setting it up

There are two ways to sign in. Use either or both.

### The owner's email and password (simplest)

1. In the hosting project's environment variables (Vercel: Settings,
   Environment Variables), add:
   - `BACKOFFICE_EMAIL`: your email address.
   - `BACKOFFICE_PASSWORD`: a password of at least 12 characters. A shorter one
     is refused, and the sign-in page says so.
2. Redeploy, open `/admin`, and sign in with them. You are the owner.

The session lasts 7 days on that browser; Sign out (beside your name) ends it.
Changing either variable and redeploying signs every browser out. After ten
attempts from one address, sign-in pauses there for 15 minutes. Each sign-in is
written to the audit log. The code is `src/lib/backoffice/password-login.ts`, tested by
`scripts/lib-test/backoffice-password.test.mjs`.

This is one shared login. To give other people their own sign-in and a role
that fits them, add Clerk too.

### Clerk accounts (for a team)

Clerk is what Findway already supports for optional accounts.

1. Create an application at dashboard.clerk.com and copy its publishable key and
   secret key.
2. In the hosting project's environment variables (Vercel: Settings,
   Environment Variables), add:
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
   - `CLERK_SECRET_KEY`
   - `ADMIN_EMAILS`: the email addresses of the first owners, comma separated.
3. Redeploy, open `/admin`, and sign in with one of those addresses. It must be
   verified in Clerk, which Clerk does at sign-up.
4. Give everyone else a role from Users & roles once they have signed in once.

Keys belong in the host's settings only, never in the repository, which is public.

Optional:

- `GITHUB_DISPATCH_TOKEN`: a fine-grained GitHub token with Actions read and
  write on this repository. With it, admins can start the World hospital data
  workflow from System, and draft a week of social posts from Social. Without
  it, both link to the workflow on GitHub.

The back office also needs the shared database (`DATABASE_URL`), which the
deployment already has for world data. Its tables are created on first use; see
`db/migrations/0006_backoffice.sql` and `db/migrations/0007_feedback.sql`.

## Moderating shared places

Anyone can publish a place, so the App Store asks for four things, and Findway
has each:

1. **A filter.** A place or point whose name carries a slur or strong
   profanity is refused when it is published (`src/lib/moderation.ts`).
2. **Reporting.** Anyone can report a place someone else published: Report
   under the place's name, or the flag beside it in the places list. Reports
   arrive in the Inbox. Answer them within a day: that is what the support
   page promises.
3. **Blocking.** In the app, anyone can hide a place from their own list at
   once. In the Inbox, Remove and block deletes the place and stops whoever
   published it from publishing again, from that device (a one-way hash of the
   app's random device identifier) and from their account if they were signed
   in. Unblock them under Blocked publishers.
4. **Rules and a contact.** `/support` publishes the rules for shared places
   and a contact form, and is the Support URL in both stores.

Reports and messages are deleted 180 days after they are resolved, and never
kept more than a year.

## How it is protected

- Every route under `/api/admin` checks the signed-in account's role on the
  server before reading or changing anything. The pages only decide what to draw.
- The owner password never leaves the server. A signed-in browser holds an
  HTTP-only cookie signed with a key derived from it by scrypt, so a stolen
  cookie does not help anyone guess the password.
- A change must come from the site itself: a request carrying another origin is
  refused.
- Roles are read on every request, so a demotion or ban takes effect at once.
- Destructive actions ask for confirmation, and deleting a venue or an account
  asks for its name or email to be typed.
- Every change is written to the audit log, which the back office cannot edit.
- Account emails are shown only to admins and owners. An email address someone
  typed into a report or support message, so the team can reply, is shown to
  editors and above.

## Working on it locally

```bash
BACKOFFICE_DEV=1 DATABASE_URL=postgres://… npm run dev
```

With `BACKOFFICE_DEV=1` under `next dev`, the back office opens as an owner
without signing in. Production builds ignore the variable.

## App stores

**App stores** (`/admin/apps`, everyone with a role) shows Findway on the App Store and Google Play: the version in the code, the version live in each store, what is in review or rolling out, uploaded builds, ratings, the latest reviews, and the release workflow's recent runs. The Overview has a one-line summary. Answers are kept for ten minutes; the page refreshes itself every five, and **Check now** asks the stores straight away. Code: `src/lib/app-stores.ts` (reading the stores' answers), `src/lib/backoffice/stores.ts` (fetching), tests in `scripts/lib-test/app-stores.test.mjs`.

Each source is optional, and the page says which are connected:

| Source | Shows | Needs, on the Vercel deployment |
| --- | --- | --- |
| App Store listing | Live version and date, rating | Nothing |
| App Store Connect | Versions in review, builds, recent reviews | `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_P8`: the same values as the GitHub secrets of those names |
| Google Play Console | Each track's release and rollout, last week's reviews | `PLAY_SERVICE_ACCOUNT_JSON`, as the GitHub secret |

Google's API has no rating total, so for Google Play the page averages the last week's reviews and says so. When the version in the code (`APP_VERSION` in `src/lib/app-stores.ts`, kept equal to the iOS and Android projects by the tests) is in neither store, the page says to run the release.

## Growth

**Growth** (`/admin/growth`, everyone with a role) is the page for the team, hospitals and investors: downloads, active users, journeys, retention, countries and coverage, each compared with the period before, with a CSV of the twelve months and an **Investor snapshot** (prints the page cleanly, or saves it as a PDF from the print dialog).

| Number | From |
| --- | --- |
| Downloads per month and country | **App Store:** Sales and Trends reports (daily for this month and last, monthly before), with the App Store Connect key and vendor number `94854599` (`APPLE_VENDOR_NUMBER` overrides it). **Google Play:** the monthly installs files in Play's Cloud Storage bucket, with `PLAY_SERVICE_ACCOUNT_JSON`. Fetched in the background at most every six hours (`src/lib/backoffice/store-stats.ts`), or now with **Fetch store reports**. |
| Active users (daily, monthly), journeys, website visitors | Counted by Findway itself (`src/lib/usage.ts`, `/api/usage`), from the day this went live. The apps send only yes/no flags they work out themselves; the website counts visitors by a code that lasts a day. No identifiers. |
| Retention | Weekly cohorts: phones first used in a week, and the share back in each week after. |
| AI | `public.ai_counts` (see `docs/chatgpt-app.md`). |
| Coverage | Hospitals mapped inside, and the worldwide directory. |

**Google Play's reports bucket.** The service account must be allowed to read reports: Play Console → Users and permissions → the service account → **View app information and download bulk reports (read-only)**. The bucket is found from the developer account id (`6681285532376495998`, `PLAY_DEVELOPER_ID` overrides it); if Play gives it another name, copy it from Play Console → Download reports → Statistics → **Copy Cloud Storage URI** into `PLAY_REPORTS_BUCKET`. The page's "Where the numbers come from" says whether each store connected and why not.
