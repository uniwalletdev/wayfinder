-- Changes a hospital's own staff make to its Official map, which every
-- visitor sees. Applied at runtime by src/lib/db.ts (SCHEMA_DDL); kept here
-- for ops and version control. Idempotent. src/lib/official-edits.ts.
--
-- The shipped map (a bundled hospital, the NHS directory, the world data) is
-- never changed: these rows are laid over it.
-- wf_official_places: a new place, or (base_id set) a change to a shipped
--   one: renamed, moved, new details, or hidden to take it off the map.
-- wf_official_plans: an uploaded floor plan, replacing the shipped plan for
--   its floor. The newest live one per floor wins.
-- wf_official_trails: routes walked in Survey Mode, joining the corridors
--   routing follows.
-- Nothing is deleted: removed_at marks a change undone, by the hospital or by
-- Findway's staff, so it can be looked back on.

create table if not exists public.wf_official_places (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null,
  base_id     text,
  hidden      boolean not null default false,
  name        text not null,
  type        text not null,
  lat         double precision not null,
  lng         double precision not null,
  floor       int not null,
  description text,
  updated_by  text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  removed_at  timestamptz,
  constraint wf_official_places_name_len check (char_length(name) between 1 and 200)
);
create index if not exists wf_official_places_venue_idx on public.wf_official_places (venue_id) where removed_at is null;
create unique index if not exists wf_official_places_base_idx on public.wf_official_places (venue_id, base_id) where removed_at is null and base_id is not null;
create table if not exists public.wf_official_plans (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null,
  floor       int not null,
  label       text not null,
  image_type  text not null,
  image_data  text not null,
  bounds      jsonb not null,
  updated_by  text not null,
  created_at  timestamptz not null default now(),
  removed_at  timestamptz
);
create index if not exists wf_official_plans_venue_idx on public.wf_official_plans (venue_id) where removed_at is null;
create table if not exists public.wf_official_trails (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null,
  floor       int not null,
  points      jsonb not null,
  created_by  text not null,
  created_at  timestamptz not null default now(),
  removed_at  timestamptz
);
create index if not exists wf_official_trails_venue_idx on public.wf_official_trails (venue_id) where removed_at is null;
