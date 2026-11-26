-- Staff-only and closed areas a hospital's own staff mark on its Official
-- map. Routing keeps visitors out of staff areas and everyone out of closed
-- ones (src/lib/routing.ts). Applied at runtime by src/lib/db.ts
-- (SCHEMA_DDL); kept here for ops and version control. Idempotent.
-- src/lib/official-edits.ts, src/lib/billing/map-edits.ts.
create table if not exists public.wf_official_areas (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null,
  floor       int not null,
  polygon     jsonb not null,
  kind        text not null,
  label       text,
  created_by  text not null,
  created_at  timestamptz not null default now(),
  removed_at  timestamptz,
  constraint wf_official_areas_kind_chk check (kind in ('staff','closed'))
);
create index if not exists wf_official_areas_venue_idx on public.wf_official_areas (venue_id) where removed_at is null;
