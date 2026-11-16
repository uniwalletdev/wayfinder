-- Funding (/admin/funding): the facts the weekly funding finder may use when
-- it drafts an application, and the grants, accelerators and investors it
-- found. Applied at runtime by src/lib/db.ts (SCHEMA_DDL); kept here for ops
-- and version control. Idempotent. docs/funding.md.
--
-- wf_funding_profile: one row per question in src/lib/funding/profile.ts,
--   holding an owner's answer. A question with no row uses its starter text.
-- wf_funding_opportunities: one row per funder's page. url_key is the page
--   with www., a trailing slash and tracking parameters taken off
--   (src/lib/funding/opportunities.ts urlKey), so the finder never adds the
--   same opportunity twice.
create table if not exists public.wf_funding_profile (
  key        text primary key,
  value      text not null default '',
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint wf_funding_profile_key_len   check (char_length(key) between 1 and 60),
  constraint wf_funding_profile_value_len check (char_length(value) <= 2000)
);
create table if not exists public.wf_funding_opportunities (
  id         uuid primary key default gen_random_uuid(),
  url_key    text not null unique,
  name       text not null,
  url        text not null,
  kind       text not null check (kind in ('grant','accelerator','investor')),
  amount     text,
  next_date  date,
  date_note  text,
  fit        int check (fit between 1 and 5),
  why        text,
  draft      text,
  status     text not null default 'new' check (status in ('new','ready','drafting','submitted','won','lost','not_a_fit')),
  found_at   timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint wf_funding_opportunities_name_len  check (char_length(name) between 1 and 200),
  constraint wf_funding_opportunities_draft_len check (char_length(draft) <= 20000)
);
create index if not exists wf_funding_opportunities_found_idx on public.wf_funding_opportunities (found_at desc);
