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

One search per hospital finds two things at once:
  * its published MAP documents (floor plans, site maps, campus maps) with
    their web addresses  -> harvest_maps.csv
  * places that say WHERE they are (a floor, a building or a location note);
    services with no location are dropped  -> harvest_output.csv
Add --maps-only to look for the map documents alone (cheapest).

Keeping the OpenAI bill small: each search is capped (3 web lookups, low search
context, low reasoning, short answer), and the run stops by itself once it has
used --max-tokens tokens (default 400000). Finished hospitals are listed in
harvest_done.txt and skipped next time; failures go to harvest_errors.txt.
With DATABASE_URL set, places also go into public.wf_place_imports.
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

MAP_KINDS = ["floor_plan", "site_map", "directions_map", "other"]
MAP_COLUMNS = ["country", "hospital", "city", "kind", "title", "url"]
MAPS_CSV = Path("harvest_maps.csv")
# Documents that mention a map but are not one: reports, slides, the website's own page index.
JUNK_MAP_WORDS = ("annual", "report", "presentation", "performance", "minutes", "agenda",
                  "newsletter", "budget", "sitemap", "site-map", "sitemap.xml", "press")
NULLABLE = {"type": ["string", "null"]}
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["maps", "places"],
    "properties": {
        "maps": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["title", "kind", "url"],
                "properties": {
                    "title": {"type": "string"},
                    "kind": {"type": "string", "enum": MAP_KINDS},
                    "url": {"type": "string"},
                },
            },
        },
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

PROMPT = """Hospital wayfinding research. Use ONLY the hospital's own website.
Organisation: {name}
Website: {website}
{known}
Return JSON with two lists. Search at most 3 times, then answer. Empty lists are fine.

maps: published map documents (PDF, image or page): floor plans, site/campus
maps, "find your way" maps. title as the site names it; kind = floor_plan,
site_map, directions_map or other; url = the exact link to the document.

places: wards, clinics, departments, entrances, reception, pharmacy, cafes,
toilets, lifts, ONLY when the page says WHERE: a floor/level, a building/wing
or a short location note. Skip any service with no location, and skip whole
hospitals or buildings as places.
- hospital: the hospital site as the website names it; city or null
- name: as the website gives it
- type: ward, department (clinics and services too), lift, stairs, toilet,
  exit (entrances), reception, canteen, pharmacy, other
- building, floor_text: exactly as the page states, else null. Never guess.
- notes: only physical location detail ("next to main reception"), else null
- source_url: the exact page stating it"""

MAPS_ONLY = """Hospital wayfinding research. Use ONLY the hospital's own website.
Organisation: {name}
Website: {website}
{known}
Find its published map documents (PDF, image or page): floor plans, site/campus
maps, "find your way" maps. Search at most 2 times, then answer. Put them in
"maps" (title as the site names it; kind = floor_plan, site_map, directions_map
or other; url = the exact link). Leave "places" empty. An empty list is fine."""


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


def ask(client, model: str, trust: dict, maps_only: bool) -> tuple[list[dict], list[dict], dict]:
    template = MAPS_ONLY if maps_only else PROMPT
    kwargs = dict(
        model=model,
        tools=[{"type": "web_search", "filters": {"allowed_domains": trust["domains"]},
                "search_context_size": "low"}],
        input=template.format(name=trust["name"], website=trust["website"], known=known_line(trust)),
        text={"format": {"type": "json_schema", "name": "harvest", "schema": SCHEMA, "strict": True}},
        max_tool_calls=2 if maps_only else 3,
        max_output_tokens=1200 if maps_only else 3000,
        reasoning={"effort": "low"},
    )
    # Cost limits are optional extras: if this model rejects one, drop it and go on.
    for extra in ("reasoning", "search_context_size", "max_tool_calls", None):
        try:
            resp = client.responses.create(**kwargs)
            break
        except Exception as e:
            msg = str(e).lower()
            if extra is None or not ("unsupported" in msg or "unknown" in msg or "invalid" in msg or "not supported" in msg):
                raise
            if extra == "search_context_size":
                kwargs["tools"][0].pop("search_context_size", None)
            else:
                kwargs.pop(extra, None)
            print(f"[note: this model rejected '{extra}', continuing without it] ", end="")
    usage = getattr(resp, "usage", None)
    tokens = {"in": getattr(usage, "input_tokens", 0) or 0, "out": getattr(usage, "output_tokens", 0) or 0}
    data = json.loads(resp.output_text)
    return data.get("maps", []), data.get("places", []), tokens


def clean_maps(maps: list[dict], trust: dict) -> list[dict]:
    rows, seen = [], set()
    for m in maps:
        url = (m.get("url") or "").strip()
        if not url or url in seen or not on_domain(url, trust["domains"]):
            continue
        low = (url + " " + (m.get("title") or "")).lower()
        if any(w in low for w in JUNK_MAP_WORDS):
            continue
        seen.add(url)
        rows.append({"country": trust["country"], "hospital": trust["name"], "city": trust["city"],
                     "kind": m.get("kind") if m.get("kind") in MAP_KINDS else "other",
                     "title": (m.get("title") or "").strip()[:200], "url": url})
    return rows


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
        notes = (p.get("notes") or "").strip() or None
        # keep only places that say where they are
        if not (floor_text or building or notes):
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
            "notes": notes, "source_url": url,
        })
    return rows


def save_csv(rows: list[dict]) -> None:
    new = not OUTPUT_CSV.exists()
    with OUTPUT_CSV.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        if new:
            w.writeheader()
        w.writerows(rows)


def save_maps(rows: list[dict]) -> None:
    new = not MAPS_CSV.exists()
    with MAPS_CSV.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=MAP_COLUMNS)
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
    ap.add_argument("--maps-only", action="store_true", help="only look for map documents (cheapest)")
    ap.add_argument("--max-tokens", type=int, default=400000,
                    help="stop after about this many tokens in total (default 400000)")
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
    suffix = ":maps" if args.maps_only else ":full"
    done = set(DONE_FILE.read_text(encoding="utf-8").split("\n")) if DONE_FILE.exists() and not args.dry_run else set()
    todo = [t for t in trusts if t["key"] + suffix not in done]
    if args.limit:
        todo = todo[:args.limit]
    print(f"{len(todo)} to do ({len(trusts) - len([t for t in trusts if t['key'] + suffix not in done])} already done). "
          f"Model: {model}. Stops after about {args.max_tokens} tokens.")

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
    total_rows, total_maps, tok_in, tok_out = 0, 0, 0, 0
    for i, trust in enumerate(todo, 1):
        if tok_in + tok_out >= args.max_tokens:
            print(f"\nToken limit reached ({tok_in + tok_out}). Stopping. Run again to continue, "
                  "or raise --max-tokens.")
            break
        print(f"[{i}/{len(todo)}] {trust['name']} ({', '.join(trust['domains'])}) ... ", end="", flush=True)
        last_err = None
        for attempt in range(3):
            try:
                maps, places, tokens = ask(client, model, trust, args.maps_only)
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
        map_rows = clean_maps(maps, trust)
        print(f"{len(map_rows)} maps, {len(rows)} located places "
              f"({len(places) - len(rows)} dropped: no location, off-site or duplicate)")
        if args.dry_run:
            for m in map_rows:
                print(f"    MAP  [{m['kind']}] {m['title']}  {m['url']}")
            for r in rows:
                where = ", ".join(x for x in (r["building"], r["floor_text"], r["notes"]) if x)
                print(f"    {r['type']:<10} {r['name']}  |  {where}  |  {r['source_url']}")
            continue
        if map_rows:
            save_maps(map_rows)
        if rows:
            save_csv(rows)
            if conn:
                save_db(conn, rows)
        with DONE_FILE.open("a", encoding="utf-8") as f:
            f.write(trust["key"] + suffix + "\n")
        total_rows += len(rows)
        total_maps += len(map_rows)

    if conn:
        conn.close()
    print(f"\nDone. {total_maps} maps and {total_rows} places saved. Tokens used: {tok_in} in, {tok_out} out "
          f"(web searches are billed on top; check the OpenAI usage page).")


if __name__ == "__main__":
    main()
