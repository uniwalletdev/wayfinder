#!/usr/bin/env python3
"""
Collect wards, clinics, departments and facilities from NHS trusts' own
websites, using the OpenAI API with web search locked to each trust's domain.
See docs/website-harvest.md.

Install (once):
    pip install openai "psycopg[binary]" python-dotenv

Make a file called .env in the wayfinder folder:
    OPENAI_API_KEY=sk-...
    OPENAI_MODEL=the-model-id          # or pass --model
    DATABASE_URL=postgresql://...      # optional; without it, results go to the CSV only

Run from the wayfinder folder. Choose where the hospital list comes from:
    --countries US,CA   (add --per-hospital: one search each, finds more) hospitals + websites from data/world/hospitals/<CC>.json
                        (made by: node scripts/world/fetch-hospitals.mjs --countries US,CA)
    --nhs               NHS trusts (data/trust-websites.json)
    --csv FILE          your own CSV: hospital,city,country,website

    python scripts/harvest/harvest_hospitals.py --countries US,CA --limit 5 --dry-run
    python scripts/harvest/harvest_hospitals.py --countries US,CA --limit 5
    python scripts/harvest/harvest_hospitals.py --countries US,CA

Every row found is appended to harvest_output.csv (unless --dry-run). With
DATABASE_URL set, rows also go into public.wf_place_imports, which the script
creates if it is missing. Finished trusts are listed in harvest_done.txt and
skipped next time; failures go to harvest_errors.txt.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
OUTPUT_CSV = Path("harvest_output.csv")
DONE_FILE = Path("harvest_done.txt")
ERRORS_FILE = Path("harvest_errors.txt")

PLACE_TYPES = ["ward", "department", "lift", "stairs", "toilet", "exit",
               "reception", "canteen", "pharmacy", "other"]

COLUMNS = ["ods_code", "hospital", "city", "country", "name", "type",
           "building", "floor_text", "floor", "notes", "source_url"]

DDL = """
create table if not exists public.wf_place_imports (
  id          uuid primary key default gen_random_uuid(),
  ods_code    text,
  hospital    text not null,
  city        text,
  country     char(2) not null default 'GB',
  venue_id    text,
  name        text not null,
  type        text not null default 'other'
              check (type in ('ward','department','lift','stairs','toilet',
                              'exit','reception','canteen','pharmacy','other')),
  building    text,
  floor_text  text,
  floor       int,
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
"""

NULLABLE = {"type": ["string", "null"]}
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["places"],
    "properties": {
        "places": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["hospital", "city", "name", "type", "building",
                             "floor_text", "notes", "source_url"],
                "properties": {
                    "hospital": {"type": "string"},
                    "city": NULLABLE,
                    "name": {"type": "string"},
                    "type": {"type": "string", "enum": PLACE_TYPES},
                    "building": NULLABLE,
                    "floor_text": NULLABLE,
                    "notes": NULLABLE,
                    "source_url": {"type": "string"},
                },
            },
        }
    },
}

PROMPT = """You are collecting indoor locations for a hospital wayfinding app.

Organisation: {name}
Official website: {website}
{known}
Search ONLY this organisation's own website. Find every ward, clinic,
department and visitor facility (reception, pharmacy, cafe/restaurant,
toilets, main entrances, lifts) at each of its hospitals.

For each place return:
- hospital: which hospital site it is at, as the website names it
- city: the town or city, or null
- name: the place's name as the website gives it
- type: ward, department (use this for clinics and services too), lift,
  stairs, toilet, exit (entrances and exits), reception, canteen (cafes and
  restaurants), pharmacy, or other
- building: the building, wing or block, ONLY if the page states it, else null
- floor_text: the floor or level exactly as the page states it (e.g. "Level 2",
  "Ground floor"), ONLY if stated, else null. Never guess.
- notes: a few words of location detail from the page (e.g. "next to main
  reception"), or null. No medical information, no copied paragraphs.
- source_url: the exact page on the organisation's website that states it

Do NOT list whole hospitals, sites or buildings as places (put the building in
the building field instead). Do NOT list generic lifts, stairs or toilets that
a map key shows without saying where they are: only list them when the page
gives a building or floor.
Leave out anything you cannot point to on the organisation's own website.
Return an empty list if you find nothing."""


def die(msg: str) -> None:
    print(f"\nStopped: {msg}\n", file=sys.stderr)
    sys.exit(1)


def host_of(url: str) -> str:
    host = (urlparse(url if "//" in url else "https://" + url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def load_trusts() -> list[dict]:
    websites = json.loads((DATA / "trust-websites.json").read_text(encoding="utf-8"))
    overrides = json.loads((DATA / "trust-website-overrides.json").read_text(encoding="utf-8")).get("overrides", {})
    names = {}
    etr = DATA / "raw" / "ods" / "etr.csv"
    if etr.exists():
        with etr.open(newline="", encoding="utf-8", errors="replace") as f:
            for row in csv.reader(f):
                if len(row) > 1:
                    names[row[0]] = row[1].title().replace("Nhs", "NHS")
    trusts = []
    for code in sorted(set(websites) | set(overrides)):
        sites = []
        if code in overrides:
            sites += overrides[code].get("websites", [])
        if websites.get(code):
            sites.append(websites[code])
        domains = sorted({host_of(s) for s in sites if host_of(s)})
        if not domains:
            continue
        name = overrides.get(code, {}).get("trustName") or names.get(code) or code
        trusts.append({"key": code, "ods_code": code, "name": name, "country": "GB",
                       "website": sites[0], "domains": domains, "city": None})
    return trusts


SKIP_HOSTS = {"facebook.com", "google.com", "wikipedia.org", "wikidata.org", "youtube.com",
              "instagram.com", "twitter.com", "x.com", "linkedin.com", "yelp.com",
              "wordpress.com", "goo.gl", "maps.app.goo.gl"}


def site_domain(url: str) -> str:
    """The site to restrict search to: the host without www, cut to its
    registrable domain (a.b.example.org -> example.org; x.co.uk stays x.co.uk)."""
    parts = host_of(url).split(".")
    if len(parts) <= 2:
        return ".".join(parts)
    keep = 3 if len(parts[-1]) == 2 and parts[-2] in {"co", "com", "org", "net", "gov", "edu", "ac", "nhs"} else 2
    return ".".join(parts[-keep:])


def load_world(codes: list[str], per_hospital: bool = False) -> list[dict]:
    """Group the OpenStreetMap hospitals that record a website by that site, so a
    health system running 30 hospitals on one website is searched once. Biggest
    systems first: most places per search."""
    names = {}
    cf = DATA / "world" / "countries.json"
    if cf.exists():
        names = json.loads(cf.read_text(encoding="utf-8"))
    out = []
    for code in codes:
        f = DATA / "world" / "hospitals" / f"{code}.json"
        if not f.exists():
            die(f"{f.name} is missing. Run:  node scripts/world/fetch-hospitals.mjs --countries {code}")
        rows = json.loads(f.read_text(encoding="utf-8")).get("hospitals", [])
        groups: dict[str, list[dict]] = {}
        for r in rows:
            site = (r.get("website") or "").strip()
            d = site_domain(site) if site else ""
            if d and d not in SKIP_HOSTS and "." in d:
                groups.setdefault(d, []).append(r)
        if rows and not groups:
            die(f"{f.name} records no websites. Refresh it:  node scripts/world/fetch-hospitals.mjs --countries {code}")
        if per_hospital:
            # one job per hospital, interleaved across websites so a small test
            # touches many systems instead of one
            queues = [[(d, h) for h in hs] for d, hs in groups.items()]
            while any(queues):
                for q in queues:
                    if q:
                        d, h = q.pop(0)
                        city = h.get("city") or ""
                        out.append({"key": f"{code}|{h['id']}", "ods_code": None, "name": h["name"],
                                    "country": code, "website": h["website"], "domains": [d],
                                    "city": city or None, "focus": f"{h['name']}{', ' + city if city else ''}"})
            continue
        for d, hs in groups.items():
            ops = [h["operator"] for h in hs if h.get("operator")]
            label = max(set(ops), key=ops.count) if ops else (hs[0]["name"] if len(hs) == 1 else d)
            out.append({"key": f"{code}|{d}", "ods_code": None, "name": label, "country": code,
                        "website": hs[0]["website"], "domains": [d], "city": hs[0].get("city"),
                        "known": [h["name"] for h in hs]})
    if not per_hospital:
        out.sort(key=lambda t: -len(t["known"]))
    return out


def known_line(trust: dict) -> str:
    if trust.get("focus"):
        return (f"Search for this ONE hospital only: {trust['focus']}. Ignore other hospitals "
                "on the website.\n")
    known = trust.get("known") or []
    if not known:
        return ""
    shown = "; ".join(known[:40])
    return f"Hospitals recorded on this website (use as a guide, there may be others): {shown}\n"


def load_csv(path: str) -> list[dict]:
    out = []
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            website = (row.get("website") or "").strip()
            if not website:
                continue
            out.append({"key": f"{row['hospital']}|{website}", "ods_code": None,
                        "name": row["hospital"].strip(), "city": (row.get("city") or "").strip() or None,
                        "country": ((row.get("country") or "GB").strip()[:2] or "GB").upper(),
                        "website": website, "domains": [host_of(website)]})
    return out


def parse_floor(text: str | None) -> int | None:
    if not text:
        return None
    t = text.strip().lower()
    if re.search(r"\b(lower ground|lg)\b", t) or re.search(r"\bbasement\b|^b\d?$", t):
        return -1
    if re.search(r"\b(ground|g)\b", t) and not re.search(r"\bupper ground\b", t):
        return 0
    words = {"first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5,
             "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9, "tenth": 10}
    for w, n in words.items():
        if re.search(rf"\b{w}\b", t):
            return n
    m = re.search(r"(?:level|floor|lvl|l)\s*(-?\d{1,2})\b|\b(-?\d{1,2})(?:st|nd|rd|th)?\s*floor\b", t)
    if m:
        return int(m.group(1) or m.group(2))
    return None


def on_domain(url: str, domains: list[str]) -> bool:
    h = host_of(url)
    return any(h == d or h.endswith("." + d) for d in domains)


def ask(client, model: str, trust: dict) -> tuple[list[dict], dict]:
    resp = client.responses.create(
        model=model,
        tools=[{"type": "web_search", "filters": {"allowed_domains": trust["domains"]}}],
        input=PROMPT.format(name=trust["name"], website=trust["website"], known=known_line(trust)),
        text={"format": {"type": "json_schema", "name": "places", "schema": SCHEMA, "strict": True}},
    )
    usage = getattr(resp, "usage", None)
    tokens = {"in": getattr(usage, "input_tokens", 0) or 0, "out": getattr(usage, "output_tokens", 0) or 0}
    return json.loads(resp.output_text).get("places", []), tokens


def clean(places: list[dict], trust: dict) -> list[dict]:
    rows, seen = [], set()
    for p in places:
        name = (p.get("name") or "").strip()[:200]
        url = (p.get("source_url") or "").strip()
        if not name or not url or not on_domain(url, trust["domains"]):
            continue
        hospital = (p.get("hospital") or trust["name"]).strip()
        floor_text = (p.get("floor_text") or "").strip() or None
        building = (p.get("building") or "").strip() or None
        if p.get("type") in ("lift", "stairs", "toilet") and not floor_text and not building:
            continue
        if name.lower() == hospital.lower():
            continue
        key = (hospital.lower(), name.lower(), floor_text or "")
        if key in seen:
            continue
        seen.add(key)
        rows.append({
            "ods_code": trust["ods_code"], "hospital": hospital,
            "city": (p.get("city") or trust["city"] or None),
            "country": trust["country"], "name": name,
            "type": p.get("type") if p.get("type") in PLACE_TYPES else "other",
            "building": building,
            "floor_text": floor_text, "floor": parse_floor(floor_text),
            "notes": (p.get("notes") or "").strip() or None, "source_url": url,
        })
    return rows


def save_csv(rows: list[dict]) -> None:
    new = not OUTPUT_CSV.exists()
    with OUTPUT_CSV.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        if new:
            w.writeheader()
        w.writerows(rows)


def save_db(conn, rows: list[dict]) -> None:
    sql = ("insert into public.wf_place_imports (" + ", ".join(COLUMNS) + ") values ("
           + ", ".join(["%s"] * len(COLUMNS)) + ") on conflict do nothing")
    with conn.transaction():
        with conn.cursor() as cur:
            cur.executemany(sql, [[r[c] for c in COLUMNS] for r in rows])


def main() -> None:
    ap = argparse.ArgumentParser(description="Harvest hospital places from official websites.")
    ap.add_argument("--limit", type=int, help="only this many trusts")
    ap.add_argument("--only", help="only this ODS code (or CSV hospital name)")
    ap.add_argument("--countries", help="e.g. US,CA: use the hospitals in data/world/hospitals/")
    ap.add_argument("--per-hospital", action="store_true",
                    help="with --countries: one search per hospital (finds more, costs more)")
    ap.add_argument("--nhs", action="store_true", help="use the NHS trust list")
    ap.add_argument("--csv", help="read hospital,city,country,website from this CSV instead")
    ap.add_argument("--model", help="OpenAI model id (or set OPENAI_MODEL in .env)")
    ap.add_argument("--dry-run", action="store_true", help="print results, save nothing")
    args = ap.parse_args()

    try:
        from dotenv import load_dotenv
        from openai import OpenAI
    except ImportError:
        die('missing packages. Run:  pip install openai "psycopg[binary]" python-dotenv')
    load_dotenv(ROOT / ".env")
    load_dotenv()

    if not os.environ.get("OPENAI_API_KEY"):
        die("no OPENAI_API_KEY. Put it in a file called .env in the wayfinder folder.")
    model = args.model or os.environ.get("OPENAI_MODEL")
    if not model:
        die("no model chosen. Add OPENAI_MODEL=<model id> to .env, or pass --model <model id>.")

    if args.csv:
        trusts = load_csv(args.csv)
    elif args.countries:
        trusts = load_world([c.strip().upper() for c in args.countries.split(",") if c.strip()], args.per_hospital)
    elif args.nhs:
        trusts = load_trusts()
    else:
        die("choose a list: --countries US,CA   or   --nhs   or   --csv FILE")
    if args.only:
        trusts = [t for t in trusts if args.only.lower() in (t["key"].lower(), t["name"].lower())]
        if not trusts:
            die(f"nothing matches --only {args.only}")
    done = set(DONE_FILE.read_text(encoding="utf-8").split("\n")) if DONE_FILE.exists() and not args.dry_run else set()
    todo = [t for t in trusts if t["key"] not in done]
    if args.limit:
        todo = todo[:args.limit]
    print(f"{len(todo)} to do ({len(trusts) - len([t for t in trusts if t['key'] not in done])} already done). Model: {model}")

    conn = None
    db_url = os.environ.get("DATABASE_URL", "").strip().strip("'\"")
    if db_url and not args.dry_run:
        try:
            import psycopg
        except ImportError:
            die('DATABASE_URL is set but psycopg is missing. Run:  pip install "psycopg[binary]"')
        conn = psycopg.connect(db_url)
        with conn.transaction():
            conn.execute(DDL)
        print("Saving to the database and to harvest_output.csv")
    elif not args.dry_run:
        print("No DATABASE_URL: saving to harvest_output.csv only")

    client = OpenAI()
    total_rows, tok_in, tok_out = 0, 0, 0
    for i, trust in enumerate(todo, 1):
        print(f"[{i}/{len(todo)}] {trust['name']} ({', '.join(trust['domains'])}) ... ", end="", flush=True)
        last_err = None
        for attempt in range(3):
            try:
                places, tokens = ask(client, model, trust)
                break
            except Exception as e:  # network, rate limit, bad JSON
                last_err = e
                time.sleep(5 * 2 ** attempt)
        else:
            print(f"FAILED: {last_err}")
            if not args.dry_run:
                with ERRORS_FILE.open("a", encoding="utf-8") as f:
                    f.write(f"{trust['key']}\t{trust['name']}\t{str(last_err).splitlines()[0][:300]}\n")
            continue
        tok_in += tokens["in"]
        tok_out += tokens["out"]
        rows = clean(places, trust)
        dropped = len(places) - len(rows)
        print(f"{len(rows)} places" + (f" ({dropped} dropped: off-site or duplicate)" if dropped else ""))
        if args.dry_run:
            print(json.dumps(rows, indent=2, ensure_ascii=False))
            continue
        if rows:
            save_csv(rows)
            if conn:
                save_db(conn, rows)
        with DONE_FILE.open("a", encoding="utf-8") as f:
            f.write(trust["key"] + "\n")
        total_rows += len(rows)

    if conn:
        conn.close()
    print(f"\nDone. {total_rows} places saved. Tokens used: {tok_in} in, {tok_out} out "
          f"(web searches are billed on top; check the OpenAI usage page).")


if __name__ == "__main__":
    main()
