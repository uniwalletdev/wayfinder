# Funding

`/admin/funding` shows every investor, accelerator and grant Findway has
applied to, emailed, skipped or is waiting on.

Owners and admins can see the page (`funding.view`, `funding.edit` in
`src/lib/backoffice/roles.ts`). Editors and viewers cannot.

## The page

| Tab | What it holds |
| --- | --- |
| Applications | One row per funder: who, status, date and notes, newest first. The totals at the top also filter the list. *Needs you* holds everything stopped until the founder does something. |
| Your facts | The questions in `src/lib/funding/profile.ts`: the facts used to answer funders. |

## Updating the list

The list is kept in the founder's tracker, a Google Sheet with the columns
Fund, Contact, Email, Channel, Status, Date (YYYY-MM-DD) and Notes on its first
tab. Once the sheet is connected the page follows it by itself: opening the page
reads the sheet if the last check is over five minutes old, and an open page
checks again every five minutes. **Check tracker now** reads it at once. Nothing
runs while nobody has the page open. (`src/lib/funding/sync.ts`)

The sheet stays private and is only read, never changed. If it cannot be read,
the page says why and keeps the last list.

### Connecting the sheet

1. In Google Cloud, open the project that holds the service account in
   `PLAY_SERVICE_ACCOUNT_JSON` (the one the App stores page uses) and enable the
   **Google Sheets API**.
2. Share the sheet with that account's email address (`client_email` in the
   JSON) as a **Viewer**.
3. On the Vercel deployment set `FUNDING_SHEET_ID` to the sheet's web address,
   or the id inside it, for Production, and redeploy.

### Without a connected sheet

1. In the sheet, choose File, Download, Comma-separated values.
2. On the page, press **Update from tracker** and pick that file.

Either way the tracker replaces the whole list. One with under half as many rows
as the list already has is refused, because it is more likely a mistake.
Changes made with a button are in the audit log; the page's own checks are not.

What each status means is in `src/lib/funding/applications.ts` (`groupOf`). Only
its first words count: "Blocked: needs account" is *Needs you*.

**This repository is public. Never commit the tracker or any investor's
details.** They belong in the database only.

## The tables

`wf_funding_applications` (`db/migrations/0018_funding_applications.sql`),
`wf_funding_sync` (`0019_funding_sync.sql`) and `wf_funding_profile`
(`0013_funding.sql`) are created by `src/lib/db.ts` at
start-up.

The page used to show opportunities found each week by ChatGPT. That finder has
been removed. Its table, `wf_funding_opportunities`, is left as it was in the
database but nothing reads it.
