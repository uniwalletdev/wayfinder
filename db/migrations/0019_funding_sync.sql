-- Funding (/admin/funding): when the founder's tracker sheet was last read from
-- Google Sheets, and what stopped it if it could not be. One row. Applied at
-- runtime by src/lib/db.ts (SCHEMA_DDL); kept here for ops and version control.
-- Idempotent. docs/funding.md.
create table if not exists public.wf_funding_sync (
  id         int primary key check (id = 1),
  started_at timestamptz not null default now(),
  checked_at timestamptz,
  problem    text
);
