# Funding

`/admin/funding` shows every investor, accelerator and grant Findway has
applied to, emailed, skipped or is waiting on.

Owners and admins can see the page (`funding.view`, `funding.edit` in
`src/lib/backoffice/roles.ts`). Editors and viewers cannot.

## The page

| Tab | What it holds |
| --- | --- |
| Applications | Replies and blocked rows that need the founder, then totals, then every row, newest first, with search and filters by channel and status. Pressing a total filters the list. |
| Your facts | The questions in `src/lib/funding/profile.ts`: the facts used to answer funders. |

## Where the list comes from

The Google Sheet *Findway Investor Outreach Tracker* is the source of truth. The
site copies it into `funding_outreach` and never writes to it
(`src/lib/funding/outreach-sync.ts`; the rules are in
`src/lib/funding/outreach.ts`).

- **Key:** Fund and Channel. A row whose status, notes or anything else changes
  is updated in place. Rows are never deleted: renaming a fund in the sheet adds
  a row and leaves the old one here.
- **Groups:** from the start of the status. `Passed`, `Bounced`, `Blocked`,
  `TO DO` / `Not open` / `Closed` (to do) and `Skipped` are checked first, then
  `Replied` or the word *call* (reply), then `Submitted` / `Sent`, then a few
  rarer ones. That order keeps "Not open: 2027 call not posted" out of the
  replies. Anything else is *Other*.
- **When:** at most once every 10 minutes, from whichever comes first: the
  schedule (`.github/workflows/funding-sync.yml`) or someone opening the page.
  An open page asks again every 10 minutes. **Sync now**
  (`POST /api/admin/funding/sync`, owners and admins) does not wait.
- **If it fails:** the error is logged, the page says what to fix, and the rows
  already copied stay.

GitHub starts frequent schedules late, often by hours. For a true 10-minute
schedule on Vercel's Pro plan, set `CRON_SECRET` (32+ random characters) in
Vercel and add this to `vercel.json`. Do not add it on the Hobby plan: Vercel
refuses to deploy a cron job that runs more than once a day there.

```json
"crons": [{ "path": "/api/funding/sync", "schedule": "*/10 * * * *" }]
```

### Connecting the sheet

1. In console.cloud.google.com, choose or create a project. Under *APIs &
   Services*, *Library*, turn on **Google Sheets API**.
2. Under *IAM & Admin*, *Service Accounts*, create a service account. It needs
   no roles.
3. Open it, then *Keys*, *Add key*, *Create new key*, *JSON*. A file downloads.
4. Share the sheet with the account's address (`client_email` in the file, ending
   `.iam.gserviceaccount.com`) as a **Viewer**.
5. In Vercel, *Settings*, *Environment Variables*, add
   `GOOGLE_SERVICE_ACCOUNT_JSON` for Production with the file's whole contents,
   as Sensitive, and redeploy.
6. Press **Sync now** on the page. Then delete the downloaded file, and never
   commit it.

Until the first sync the page shows the list last loaded by hand from a CSV
file. That upload has been removed.

**This repository is public. Never commit the tracker or any investor's
details.** They belong in the database only.

## The tables

`funding_outreach` and `funding_outreach_sync` (when the sheet was last read, and
the last error; `db/migrations/0020_funding_outreach.sql`) and
`wf_funding_profile` (`0013_funding.sql`) are created by `src/lib/db.ts` at
start-up. `wf_funding_applications` (`0018_funding_applications.sql`) holds the
list loaded by hand, and is not read after the first sync.

The page used to show opportunities found each week by ChatGPT. That finder has
been removed. Its table, `wf_funding_opportunities`, is left as it was in the
database but nothing reads it.
