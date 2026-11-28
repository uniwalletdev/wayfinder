# Harvesting places from hospital websites (with ChatGPT)

How to use an OpenAI script to collect wards, clinics and departments from
hospitals' own websites, and get them into Findway safely. It corrects an
earlier ChatGPT-written guide that did not match this codebase.

## What the earlier guide got wrong

| Earlier guide said | What Findway actually needs |
| --- | --- |
| Build `hospitals.csv` by hand | For the UK the list exists: `data/trust-websites.json` (ODS code → website), corrected by `data/trust-website-overrides.json`. They are **trusts**, not single hospitals, so one trust site can cover several hospitals. Only build a CSV for countries outside the UK. |
| Use the `supabase` Python client and a service key | The app talks to plain Postgres through `DATABASE_URL` (`src/lib/db.ts`, hosted on Railway). Use `psycopg` and the same `DATABASE_URL`. No Supabase keys. |
| `floor text`, blank floors stay blank | Live places need `floor int not null` (0 = ground, 1 = first, -1 = lower ground). Staging keeps the website's wording in `floor_text` and a parsed `floor` that may be null until someone checks it. |
| `type text` (free text) | Must be one of the ten `PLACE_TYPES` in `src/lib/official-edits.ts`: `ward, department, lift, stairs, toilet, exit, reception, canteen, pharmacy, other`. |
| Approve rows, then move them into live tables | A website gives a name and a floor, never coordinates. Live places (`wf_official_places`) need `lat` and `lng`, so **every row must be placed on the map** (back office or Survey Mode) before it can go live. Nothing promotes automatically. |
| Spot-check 1 in 10 hospitals | Because every row is placed by hand, every row is seen. Check the source page for each hospital as you place its rows. |
| A few cents per hospital | Unknown until you measure it. Run 5, then 50, and read the OpenAI usage page. |
| Table `place_imports` | Name it `wf_place_imports`, like the app's other tables. |

What the earlier guide got right, and the script must keep: search locked to
the hospital's own domain (`allowed_domains`), a strict JSON schema for the
output, no guessed floors, a source URL on every row, resumable runs
(`done.txt`) and retries with an `errors.txt`.

## Step 1: the staging table

Run once against the database (`psql "$DATABASE_URL" -f …`, or paste it into
the SQL console). It is staging only, so it is not in `db/migrations/` and the
app never reads it.

```sql
create table if not exists public.wf_place_imports (
  id          uuid primary key default gen_random_uuid(),
  ods_code    text,                 -- trust ODS code, UK only
  hospital    text not null,        -- site name as the website gives it
  city        text,
  country     char(2) not null default 'GB',
  venue_id    text,                 -- Findway venue id, filled in at review
  name        text not null,
  type        text not null default 'other'
              check (type in ('ward','department','lift','stairs','toilet',
                              'exit','reception','canteen','pharmacy','other')),
  building    text,
  floor_text  text,                 -- the website's own words, e.g. "Level 2"
  floor       int,                  -- parsed; null when the site does not say
  notes       text,
  source_url  text not null,
  status      text not null default 'pending'
              check (status in ('pending','approved','rejected','placed')),
  created_at  timestamptz not null default now(),
  constraint wf_place_imports_name_len check (char_length(name) between 1 and 200)
);
create index if not exists wf_place_imports_status_idx
  on public.wf_place_imports (status, hospital);
create unique index if not exists wf_place_imports_dedupe_idx
  on public.wf_place_imports (hospital, lower(name), coalesce(floor_text, ''));
```

The unique index stops a rerun from inserting the same place twice; the script
should insert with `on conflict do nothing`.

## Step 2: the script

The script is already written: `scripts/harvest/harvest_hospitals.py`. It
creates the staging table itself when `DATABASE_URL` is set, so Step 1 is
optional, and without `DATABASE_URL` it saves to `harvest_output.csv` only.
Run it from the wayfinder folder:
`python scripts/harvest/harvest_hospitals.py --limit 5 --dry-run`.

If you would rather have ChatGPT write your own version, paste this into
ChatGPT as one message:

> Write a Python 3.11 script `harvest_hospitals.py` for my project Findway.
>
> **Input.** By default, read `data/trust-websites.json` (a JSON object of NHS
> ODS code → website URL, or null) and apply `data/trust-website-overrides.json`
> on top (skip its `description` key; any other key is an ODS code → URL).
> Skip trusts whose URL is null. With `--csv FILE`, instead read a CSV with
> columns `hospital,city,country,website`. Options: `--limit N`, `--only ODS`,
> `--model` (default a current small OpenAI model), `--dry-run` (print JSON,
> write nothing to the database).
>
> **Search.** Use the OpenAI Responses API with the `web_search` tool, its
> `filters.allowed_domains` set to the site's registered domain only (strip
> `www.`). Ask for every ward, clinic, department and visitor facility at each
> hospital on the site, with the building and floor **only if the page states
> them**.
>
> **Output.** Use structured output with a strict JSON schema:
> `{"places":[{"hospital","city","name","type","building","floor_text","notes","source_url"}]}`.
> `type` is an enum: `ward, department, lift, stairs, toilet, exit, reception,
> canteen, pharmacy, other` (clinics go under `department`). Nullable fields
> are null, never guessed.
>
> **Checks in code, not just in the prompt.** Drop any row whose `source_url`
> host is not the allowed domain or a subdomain of it. Parse `floor_text` into
> an int `floor`: ground/G/level 0 → 0, first/level 1/1st → 1, lower ground/LG
> → -1, basement/B → -1; anything unclear → null. Trim names and drop empty
> ones.
>
> **Database.** Connect with `psycopg` (v3) using `DATABASE_URL` from `.env`
> (`python-dotenv`). Insert into `public.wf_place_imports` (columns `ods_code,
> hospital, city, country, name, type, building, floor_text, floor, notes,
> source_url`) with `on conflict do nothing`, one transaction per trust.
>
> **Reliability.** Append each finished trust's key to `done.txt` and skip
> those on the next run. Retry each trust twice with backoff; then append the
> key and error to `errors.txt` and move on. Print a per-trust count and,
> at the end, total rows and the token usage the API reported.
>
> Put the `.env` format (`OPENAI_API_KEY=`, `DATABASE_URL=`) and the install
> line (`pip install openai psycopg[binary] python-dotenv`) in the header
> comment. Never print the keys.

Save the script outside `src/` (for example `scripts/harvest/`) and keep `.env`,
`done.txt` and `errors.txt` out of git.

## Step 3: run it

```bash
pip install openai "psycopg[binary]" python-dotenv
```

```bash
python harvest_hospitals.py --limit 5 --dry-run
```

Read the JSON. Open a few `source_url`s and check the floors match. Adjust the
prompt if it invents or misses things, then:

```bash
python harvest_hospitals.py --limit 5
```

```bash
python harvest_hospitals.py --limit 50
```

Check the OpenAI usage page for the real cost per trust before the full run.

## Step 4: review and place

For each hospital:

```sql
select id, name, type, building, floor_text, floor, source_url
from public.wf_place_imports
where hospital = 'Royal London Hospital' and status = 'pending'
order by floor nulls last, name;
```

1. Fill in `venue_id` with the Findway venue the rows belong to (a trust row
   may belong to one of several hospitals; split them here).
2. Correct `type` and `floor`; set `status = 'rejected'` for anything wrong or
   not on the source page, `approved` for the rest.
3. Place each approved row on the map in the back office or with Survey Mode.
   That writes the live `wf_official_places` row with its coordinates. Then set
   `status = 'placed'`.

Rows without a floor can still be placed once someone confirms the floor from
the hospital's floor plan or signs. Never place a row on floor 0 just because
the website was silent.

## Things to keep in mind

- **Only the hospital's own site.** Third-party directories go stale and are
  often wrong about floors. The domain filter plus the code check enforce this.
- **Facts, not copy.** Store names, floors and buildings. Don't copy
  paragraphs of the hospital's text into `notes`.
- **Websites lag.** Wards move. The source URL and `created_at` show where and
  when each fact came from, so a hospital can correct it later.
- **Directions only.** Never store or show clinical information from the pages.
