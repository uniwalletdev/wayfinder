-- Investor outreach (/admin/funding): a copy of the Google Sheet "Findway
-- Investor Outreach Tracker", which stays the source of truth. Applied at
-- runtime by src/lib/db.ts (SCHEMA_DDL); kept here for ops and version
-- control. Idempotent. docs/funding.md.
--
-- It replaces wf_funding_applications (0018), the list loaded by hand, which is
-- only read until the first sync.
--
-- funding_outreach: one row per fund and channel. status_group is worked out
--   from status (src/lib/funding/outreach.ts statusGroup). updated_at is when
--   the row last changed here, not when it was last read.
-- funding_outreach_sync: one row: when the sheet was last tried and last read,
--   and what went wrong if the last try failed.
create table if not exists public.funding_outreach (
  fund         text not null,
  channel      text not null default '',
  contact      text not null default '',
  email        text not null default '',
  status       text not null default '',
  date         date,
  notes        text not null default '',
  status_group text not null,
  updated_at   timestamptz not null default now(),
  primary key (fund, channel)
);
create table if not exists public.funding_outreach_sync (
  id           int primary key default 1 check (id = 1),
  attempted_at timestamptz,
  synced_at    timestamptz,
  row_count    int,
  error        text
);
