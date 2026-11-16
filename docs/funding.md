# Funding finder

`/admin/funding` is where Findway's own fundraising lives. Every Monday morning
a scheduled Claude session (the *funding finder*) looks for grants,
accelerators and investors that fit Findway, checks they are open to a UK
company at its stage, and adds them here, with a drafted application for the
best one or two.

It never applies for anything. It does not sign in anywhere, fill in a
funder's form, or email anyone. An owner opens the draft, checks every line,
fills each `[blank]`, submits it on the funder's own site, and then sets the
row to *Submitted*.

Owners and admins can see the page (`funding.view`, `funding.edit` in
`src/lib/backoffice/roles.ts`). Editors and viewers cannot, because it holds the
company's revenue, equity and plans.

## The page

| Tab | What it holds |
| --- | --- |
| Opportunities | One row per funder's page: kind, amount, next date (deadline or decision), fit out of 5 and why, status, and the draft if there is one. *To do* holds New, Draft ready for you and You are working on it. *Done* holds the rest. |
| Your facts | The questions in `src/lib/funding/profile.ts`. Drafts use only these answers, and an empty one comes out as `[blank]` rather than a guess. What was already known starts filled in. Change it and save. |

Every save and status change is in the audit log, and so is every visit from
the finder.

## How the finder gets in

`/api/funding/agent` (`src/app/api/funding/agent/route.ts`) is the finder's only
way in:

- `GET` returns today's date, the facts (question and answer), every page
  already listed, and the rules for what it may send.
- `POST { "opportunities": [ … ] }` adds at most 10. Each needs a `name`, the
  funder's own `https` page as `url`, and a `kind` (`grant`, `accelerator`,
  `investor`). These are optional: `amount`, `nextDate` (YYYY-MM-DD),
  `dateNote`, `fit` (1–5), `why` and `draft`. A row with a draft starts as
  *Draft ready for you*; without one it starts as *New*. The same page, ignoring
  `www.`, a trailing slash and tracking parameters, is never added twice, and a
  row already listed is never changed. The answer lists what was added, what
  was already there and what was refused, and why.

Both need `Authorization: Bearer <FUNDING_AGENT_TOKEN>`. With the variable
unset or shorter than 24 characters, the endpoint is closed. Calls are limited
to 30 an hour from one address. The rules are tested by
`scripts/lib-test/funding.test.mjs`.

## Setting it up

1. **Make a token.** Make up a long random string of at least 24 characters,
   for example 40 letters and digits from a password manager.
2. **Give it to the site.** In Vercel, open the project's Settings, then
   Environment Variables. Add `FUNDING_AGENT_TOKEN` with that value and
   redeploy. The Funding page stops warning that the finder cannot save.
3. **Give it to the finder.** In the Claude cloud environment the finder runs
   in ("Findway funding finder"), add a network secret for the host
   `www.findway.ai` with the same value, as a bearer token. Use the www host:
   findway.ai redirects there, and a secret for the bare host is not sent on
   after the redirect. The finder's requests then carry the token without it
   ever appearing in its instructions.

Changing the token in both places ends the old one at once.

## Run now

**Run now** at the top of the page starts the finder straight away instead of
waiting for Monday. It calls Anthropic's routine fire endpoint
([docs](https://platform.claude.com/docs/en/api/claude-code/routines-fire)),
which starts a run of the same scheduled routine with the same instructions
(`src/lib/funding/run.ts`, `src/app/api/admin/funding/run/route.ts`). The
page then says the finder is running, with a link to watch it. New rows appear
when it finishes, usually within 20 minutes.

To set it up:

1. At [claude.ai/code/routines](https://claude.ai/code/routines), open the
   **Findway funding finder** routine for editing. Under **Select a trigger**,
   click **Add another trigger**, choose **API**, then **Generate token**.
2. Copy the URL and the token it shows. The token is shown once.
3. In Vercel, add `FUNDING_RUN_URL` (the URL) and `FUNDING_RUN_TOKEN` (the
   token, `sk-ant-oat01-…`) and redeploy.

The token can only start this one routine and reads nothing. Generating a new
one cancels the old one, so update Vercel when you do. Only owners and admins
can press Run now. After a press it waits 15 minutes before starting another
run, so a double click never starts two. Anthropic allows 30 starts of a
routine an hour.

## The tables

`wf_funding_profile` (one answer per question) and `wf_funding_opportunities`
are created by `src/lib/db.ts` at start-up and mirrored in
`db/migrations/0013_funding.sql`.
