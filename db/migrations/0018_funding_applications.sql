-- Funding (/admin/funding): every investor, accelerator and grant Findway has
-- applied to, emailed, skipped or is waiting on. Loaded from the founder's
-- tracker sheet as a CSV file; each load replaces the list. Applied at runtime
-- by src/lib/db.ts (SCHEMA_DDL); kept here for ops and version control.
-- Idempotent. docs/funding.md.
--
-- wf_funding_opportunities (0013) is no longer read or written. It is left in
-- place so nothing already found is lost.
create table if not exists public.wf_funding_applications (
  id         bigint generated always as identity primary key,
  position   int not null,
  name       text not null check (char_length(name) between 1 and 200),
  contact    text,
  email      text,
  channel    text,
  status     text not null check (char_length(status) between 1 and 200),
  applied_on date,
  notes      text check (char_length(notes) <= 2000),
  loaded_by  text,
  loaded_at  timestamptz not null default now()
);
