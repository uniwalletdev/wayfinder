# Funding finder

`/admin/funding` is where Findway's own fundraising lives. Every Monday
morning, and whenever an owner presses **Run now**, ChatGPT searches the web
worldwide for grants, accelerators and investors Findway could apply to,
checks them, and adds them here, with a drafted application for the best one
or two.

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

Every save, every status change, every Run now and every run of the finder is
in the audit log.

## How a run works

`.github/workflows/funding-finder.yml` runs `scripts/funding/finder.mjs`:

1. It reads the facts and every page already listed from the database.
2. It asks ChatGPT, through OpenAI's Responses API with web search
   (`src/lib/funding/finder.ts`), for at most 10 new opportunities from a spread
   of regions. Each must be open now or within 8 weeks, with a deadline still
   ahead, and open to Findway: a UK company, founders from any country, or a
   condition Findway could meet, which is then named in the row. It also asks
   for drafts for the 1 or 2 best.
3. Each answer is checked like anything that reaches the page: the funder's
   own `https` page, a known kind, and a fit from 1 to 5. Pages already listed,
   repeats and dates already past are left out. The same page is never added
   twice, ignoring `www.`, a trailing slash and tracking parameters, and a row
   already listed is never changed.
4. It adds the rest, records the run, and writes a summary on the workflow run's
   page: what it added, what it left out and why, and the regions it covered.

The workflow runs every Monday at 07:39 UTC, and when started by Run now or by
hand from the Actions tab. The **Every run** link on the page opens the list of
runs.

## Setting it up

The finder needs two repository secrets, which the social workflows already use:

- `DATABASE_URL`: the database the site uses.
- `OPENAI_API_KEY`: a ChatGPT (OpenAI API) key. Runs use its credits.

The `OPENAI_MODEL` repository variable picks the model; it defaults to the one in
`src/lib/funding/finder.ts`. If a model refuses structured answers alongside web
search, the finder asks again for plain JSON.

**Run now** needs `GITHUB_DISPATCH_TOKEN` in Vercel: a fine-grained GitHub
token with *Actions: read and write* on this repository. It is the same token
the System page uses to start a data refresh. After a press, Run now waits 15
minutes before starting another run, so a double click never starts two. The
page says when a run is going.

## Answering the real form

The finder's drafts answer the questions a funder *usually* asks, because most
real forms are behind a login. Once you have opened the real form, any row's
**Draft** (or **Answer**) button has **Answer the real form**. Paste the form's
questions there, with any word limits, and ChatGPT answers exactly those
(`src/lib/funding/answers.ts`, `src/app/api/admin/funding/answers/route.ts`):

- It uses only Your facts, and writes `[blank: what is needed]` for anything
  missing.
- It keeps to stated word and character limits.
- It writes `[founder to complete]` for declarations, budgets and consent.
- Its first line warns when the questions suggest Findway is not eligible.

The answers replace the row's draft, and a New row becomes *Draft ready for
you*. Nothing is sent to the funder: you check the answers, paste them into the
form and submit it yourself. Only owners and admins can use it, 30 times an
hour, and each use is in the audit log.

It needs `OPENAI_API_KEY` in Vercel: the same ChatGPT key the GitHub workflows
use, with `OPENAI_MODEL` optional as there. Without it, the panel says what to add.

## Testing it without ChatGPT

```
node scripts/funding/finder.mjs --dry-run --answer-file answer.json
```

`--answer-file` reads an answer shaped like `FINDER_SCHEMA` from a file instead of
asking ChatGPT. `--dry-run` saves nothing and prints what would be added. The
rules are tested by `scripts/lib-test/funding.test.mjs`.

## The tables

`wf_funding_profile` (one answer per question) and `wf_funding_opportunities`
are created by `src/lib/db.ts` at start-up, and by the finder itself, from
`db/migrations/0013_funding.sql`.
