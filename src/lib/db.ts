import { Pool, type QueryResult, type QueryResultRow } from "pg"

// Postgres access for the shared, cross-user data the app pools from usage
// (navigation signals today; more later). This is the backend that makes "the
// map improves from being navigated" work: a single navigator's device can't
// pool evidence from everyone, a shared table can.
//
// It mirrors the rest of the backend's stance (see .env.example): every
// dependency is OPTIONAL. With no DATABASE_URL the app runs in device-only mode
// and these helpers report "not configured" instead of throwing, so a
// deployment without a database behaves exactly as before.
//
// It talks to a raw Postgres connection string. Railway's Postgres plugin exposes
// two: DATABASE_URL (the private …​.railway.internal host, used when the app runs
// on Railway) and DATABASE_PUBLIC_URL (reachable over the internet, used when the
// app runs on Vercel). Accept either name — whichever is set — so the value works
// no matter which one was copied into the host's env. An explicit DATABASE_URL
// wins when both are present.

const RAW_DATABASE_URL = process.env.DATABASE_URL || process.env.DATABASE_PUBLIC_URL || ""
// Env values get mangled on the way in: a copy-paste can wrap the string in
// quotes or leave a trailing newline, either of which makes the connection
// string an "Invalid URL". Strip surrounding whitespace and quotes so the common
// paste mistakes just work.
const DATABASE_URL = RAW_DATABASE_URL.trim().replace(/^['"]+|['"]+$/g, "").trim()

export function isDatabaseConfigured(): boolean {
  return DATABASE_URL.length > 0
}

// Decide whether to open the connection over TLS. Railway's private URL
// (…​.railway.internal) and local dev need no TLS and reject it; the public URL
// — the one used when the app runs on Vercel and reaches Railway over the
// internet — needs it. Rather than depend on the pasted URL carrying
// `?sslmode=require`, default to SSL for any remote host and turn it off only
// for local/private hosts (or an explicit sslmode=disable). rejectUnauthorized
// is false because Railway's proxy presents a cert outside the default CA set.
function sslOption(url: string): { rejectUnauthorized: boolean } | undefined {
  if (/sslmode=disable/.test(url)) return undefined
  if (/sslmode=(require|verify|prefer|allow)/.test(url)) return { rejectUnauthorized: false }
  let host = ""
  try {
    host = new URL(url).hostname
  } catch {
    return undefined
  }
  const isLocalOrPrivate =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.endsWith(".railway.internal")
  return isLocalOrPrivate ? undefined : { rejectUnauthorized: false }
}

// The pooled connection, created lazily on first use so importing this module is
// always side-effect-free (route files can import it even in device-only mode).
let pool: Pool | null = null
// Set once we learn the server refuses SSL (some Railway Postgres instances have
// no server certificate), so we stop offering it on the rebuilt pool.
let disableSsl = false

function getPool(): Pool | null {
  if (!isDatabaseConfigured()) return null
  if (!pool) {
    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: disableSsl ? undefined : sslOption(DATABASE_URL),
      // Vercel is serverless: each warm instance keeps its own pool, so keep it
      // small to stay well under Postgres's connection limit, and let idle
      // connections drop between bursts.
      max: 3,
      idleTimeoutMillis: 10_000,
      // Waiting for a connection (a new one, or a free one when all three are
      // busy) gives up after 10 s. pg's default is to wait for ever, which
      // left a visitor's "Loading hospitals…" spinning until the function
      // itself timed out; a quick failure lets the app offer a retry.
      connectionTimeoutMillis: 10_000,
    })
  }
  return pool
}

// pg throws this when we offer SSL to a server that has none configured. We then
// rebuild the pool without SSL and retry once — so the connection works whether
// or not the Postgres was set up with TLS, without the operator tuning sslmode.
function isSslUnsupported(err: unknown): boolean {
  return /does not support SSL/i.test(err instanceof Error ? err.message : String(err))
}

async function dropPool(): Promise<void> {
  const old = pool
  pool = null
  schemaReady = null
  try {
    await old?.end()
  } catch {
    // ignore — we're discarding it anyway
  }
}

// The tables this module owns, as idempotent DDL. Kept here as the runtime
// source of truth and mirrored in db/migrations/0001_nav_signals.sql for ops and
// version control — the two must stay in step. gen_random_uuid() is core in
// Postgres 13+, so no pgcrypto extension is required.
const SCHEMA_DDL = `
create table if not exists public.nav_signals (
  id          uuid primary key default gen_random_uuid(),
  venue_key   text not null,
  device_id   text not null,
  kind        text not null,
  floor       int  not null default 0,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  constraint nav_signals_kind_chk   check (kind in ('trail','arrival','qr_fix','off_route')),
  constraint nav_signals_venue_len  check (char_length(venue_key) between 1 and 80),
  constraint nav_signals_device_len check (char_length(device_id) between 1 and 64)
);
create index if not exists nav_signals_venue_kind_idx
  on public.nav_signals (venue_key, kind, created_at desc);

create table if not exists public.search_misses (
  id         uuid primary key default gen_random_uuid(),
  venue_key  text not null,
  query      text not null,
  suggested  boolean not null default false,
  created_at timestamptz not null default now(),
  constraint search_misses_query_len check (char_length(query) between 1 and 160),
  constraint search_misses_venue_len check (char_length(venue_key) between 1 and 80)
);
create index if not exists search_misses_venue_idx
  on public.search_misses (venue_key, created_at desc);

-- Shared venue maps: the authored map (Claude-read or surveyed points, and the
-- places themselves) lifted off a single device so it persists and can be reused
-- across devices/users. A venue carries an edit_token minted to its creator, and
-- optionally the account that owns it (owner_id, below): reads are open, writes
-- need either. visibility is metadata (public venues are listed; unlisted/private
-- are reachable by id, and listed for their owner).
--
-- Named wf_venues / wf_waypoints, not the generic venues / waypoints: the target
-- database may already hold unrelated tables by those names (from an earlier
-- schema), and CREATE TABLE IF NOT EXISTS won't reconcile a mismatched existing
-- table. The wf_ prefix guarantees these are ours and match this exact shape.
create table if not exists public.wf_venues (
  id           uuid primary key default gen_random_uuid(),
  slug         text,
  name         text not null,
  subtitle     text,
  category     text not null default 'other',
  center_lat   double precision not null,
  center_lng   double precision not null,
  default_zoom int not null default 18,
  visibility   text not null default 'public' check (visibility in ('public','unlisted','private')),
  edit_token   text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint wf_venues_name_len check (char_length(name) between 1 and 120)
);
create index if not exists wf_venues_visibility_idx on public.wf_venues (visibility, created_at desc);

create table if not exists public.wf_waypoints (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null references public.wf_venues (id) on delete cascade,
  name        text not null,
  type        text not null default 'other',
  lat         double precision not null,
  lng         double precision not null,
  floor       int not null default 0,
  description text,
  created_at  timestamptz not null default now(),
  constraint wf_waypoints_name_len check (char_length(name) between 1 and 200)
);
create index if not exists wf_waypoints_venue_idx on public.wf_waypoints (venue_id);

-- Accounts (optional): a venue may also belong to a signed-in user, so it
-- follows them between devices. Added after the table shipped, hence ALTER;
-- mirrored in db/migrations/0004_venue_owner.sql.
alter table public.wf_venues add column if not exists owner_id text;
create index if not exists wf_venues_owner_idx on public.wf_venues (owner_id) where owner_id is not null;

-- Back office (/admin): staff roles for signed-in accounts, a record of every
-- change made there, a verified mark on shared venues and a resolved mark on
-- search misses. Owners named in ADMIN_EMAILS need no row. Mirrored in
-- db/migrations/0006_backoffice.sql.
create table if not exists public.backoffice_members (
  user_id    text primary key,
  role       text not null check (role in ('owner','admin','editor','viewer')),
  email      text,
  added_by   text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.backoffice_audit (
  id          bigserial primary key,
  actor_id    text not null,
  actor_email text,
  action      text not null,
  target      text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists backoffice_audit_created_idx on public.backoffice_audit (created_at desc);
-- ALTER TABLE locks the table even when the column is already there, and
-- this runs on every cold start: alter only what is missing.
do $bo$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wf_venues' and column_name = 'verified') then
    alter table public.wf_venues add column verified boolean not null default false;
    alter table public.wf_venues add column verified_at timestamptz;
    alter table public.wf_venues add column verified_by text;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'search_misses' and column_name = 'resolved_at') then
    alter table public.search_misses add column resolved_at timestamptz;
    alter table public.search_misses add column resolved_by text;
  end if;
end $bo$;
create index if not exists nav_signals_created_idx on public.nav_signals (created_at);

-- Moderation and support: reports about places people published, messages
-- from the support page, and the publishers blocked from sharing places.
-- Mirrored in db/migrations/0007_feedback.sql.
create table if not exists public.feedback (
  id            bigserial primary key,
  kind          text not null check (kind in ('report','support')),
  topic         text not null,
  venue_id      text,
  venue_name    text,
  message       text not null default '',
  contact_email text,
  source        text not null default 'web' check (source in ('web','ios','android')),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  resolved_by   text,
  resolution    text,
  constraint feedback_topic_len   check (char_length(topic) between 1 and 40),
  constraint feedback_message_len check (char_length(message) <= 2000)
);
create index if not exists feedback_open_idx on public.feedback (created_at desc) where resolved_at is null;
create index if not exists feedback_venue_idx on public.feedback (venue_id) where venue_id is not null;
create table if not exists public.blocked_publishers (
  publisher_key text primary key,
  venue_id      text,
  venue_name    text,
  reason        text,
  blocked_by    text not null,
  created_at    timestamptz not null default now()
);
do $fb$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wf_venues' and column_name = 'publisher_key') then
    alter table public.wf_venues add column publisher_key text;
  end if;
end $fb$;

-- Hospital subscriptions ("Official" listings). Mirrored in
-- db/migrations/0008_subscriptions.sql.
create table if not exists public.wf_orgs (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  kind               text not null default 'other' check (kind in ('nhs','public','private','other')),
  country            text not null default 'GB',
  stripe_customer_id text unique,
  billing_email      text,
  brand_color        text,
  logo_type          text,
  logo_data          text,
  created_by         text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint wf_orgs_name_len check (char_length(name) between 1 and 160)
);
create table if not exists public.wf_org_sites (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references public.wf_orgs(id) on delete cascade,
  venue_id               text not null,
  venue_name             text not null,
  tier                   text not null check (tier in ('small','medium','large')),
  billing_interval       text not null check (billing_interval in ('month','year')),
  currency               text not null check (currency in ('gbp','eur','usd')),
  billing                text not null check (billing in ('invoice','online')),
  status                 text not null default 'pending' check (status in ('pending','review','trial','active','past_due','lapsed')),
  stripe_subscription_id text unique,
  renews_on              date,
  po_number              text,
  claim_email            text not null,
  terms_version          text not null,
  terms_accepted_at      timestamptz not null default now(),
  terms_accepted_by      text not null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create unique index if not exists wf_org_sites_live_venue on public.wf_org_sites (venue_id) where status <> 'lapsed';
create index if not exists wf_org_sites_org_idx on public.wf_org_sites (org_id);
create table if not exists public.wf_org_members (
  org_id     uuid not null references public.wf_orgs(id) on delete cascade,
  email      text not null,
  role       text not null check (role in ('manager','viewer')),
  user_id    text,
  added_by   text,
  created_at timestamptz not null default now(),
  primary key (org_id, email)
);
create index if not exists wf_org_members_email_idx on public.wf_org_members (email);
create table if not exists public.wf_billing_events (
  id          text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);
-- Hospitals' own edits to their Official maps. Mirrored in
-- db/migrations/0009_official_edits.sql.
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
-- Maps visitors made from a photo of a hospital's wall map, waiting for staff
-- approval. Mirrored in db/migrations/0014_photo_maps.sql.
create table if not exists public.wf_photo_maps (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null,
  venue_name  text not null,
  source      text not null default 'web' check (source in ('web','ios','android')),
  plans       jsonb not null default '[]',
  places      jsonb not null default '[]',
  trails      jsonb not null default '[]',
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  text,
  note        text
);
create index if not exists wf_photo_maps_pending_idx on public.wf_photo_maps (created_at desc) where status = 'pending';
-- What Findway read on each photo and where it put it (src/lib/photo-maps.ts),
-- and how many places approving it added: what the sender's phone is told.
-- Mirrored in db/migrations/0015_photo_map_reading.sql.
alter table public.wf_photo_maps add column if not exists reading jsonb not null default '[]';
alter table public.wf_photo_maps add column if not exists added_places int;
-- Staff only (true) or open to everyone (false), as the hospital says; null:
-- read from the name (src/lib/audience.ts). Mirrored in
-- db/migrations/0016_place_audience.sql.
alter table public.wf_official_places add column if not exists staff_only boolean;
-- Which places people start a route to, by Visiting / Working here and day:
-- counts only, no device or person. Each phone counts once a place a day.
-- Orders a hospital's quick buttons (src/lib/learning/picks.ts). Mirrored in
-- db/migrations/0017_place_picks.sql.
create table if not exists public.wf_place_picks (
  venue_key   text not null,
  waypoint_id text not null,
  audience    text not null,
  day         date not null default current_date,
  n           int not null default 0,
  primary key (venue_key, waypoint_id, audience, day),
  constraint wf_place_picks_audience_chk check (audience in ('visitor','staff'))
);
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
-- What the map learned from being used, and what people decided about it.
-- src/lib/learning/store.ts; db/migrations/0012_learning.sql.
create table if not exists public.wf_learned_layers (
  venue_id      text primary key,
  layer         jsonb not null,
  generated_at  timestamptz not null default now()
);
create table if not exists public.wf_learned_decisions (
  id             uuid primary key default gen_random_uuid(),
  venue_id       text not null,
  suggestion_id  text not null,
  decision       text not null,
  area           jsonb,
  trail          jsonb,
  decided_by     text not null,
  decided_at     timestamptz not null default now(),
  removed_at     timestamptz,
  constraint wf_learned_decisions_decision_chk check (decision in ('approved','rejected'))
);
create index if not exists wf_learned_decisions_venue_idx on public.wf_learned_decisions (venue_id) where removed_at is null;
-- Social posts and the visits their links bring. Mirrored in
-- db/migrations/0010_social.sql.
create table if not exists public.social_posts (
  id                text primary key,
  week              date not null,
  format            text not null,
  audience          text not null,
  hospital          jsonb,
  platforms         text[] not null,
  body              text not null default '',
  captions          jsonb not null,
  template_captions jsonb,
  links             jsonb not null,
  hashtags          jsonb not null default '[]'::jsonb,
  slides            jsonb not null default '[]'::jsonb,
  facts             jsonb not null default '[]'::jsonb,
  script            jsonb,
  demo              jsonb,
  site_changing     boolean not null default false,
  checks            jsonb not null default '[]'::jsonb,
  status            text not null default 'needs-review',
  scheduled_at      timestamptz,
  copy              text,
  copy_note         text,
  notes             text,
  decided_by        text,
  decided_at        timestamptz,
  published_at      timestamptz,
  publish_results   jsonb not null default '{}'::jsonb,
  publish_attempts  int not null default 0,
  last_attempt_at   timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint social_posts_status_chk check (status in ('needs-review','blocked','approved','rejected','published'))
);
create index if not exists social_posts_week_idx on public.social_posts (week desc, scheduled_at);

create table if not exists public.social_media (
  post_id      text not null references public.social_posts (id) on delete cascade,
  name         text not null,
  content_type text not null,
  size         int not null,
  bytes        bytea not null,
  created_at   timestamptz not null default now(),
  primary key (post_id, name)
);

create table if not exists public.social_settings (
  key        text primary key,
  value      jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.social_visits (
  day      date not null,
  source   text not null,
  campaign text not null,
  path     text not null,
  visits   int not null default 0,
  primary key (day, source, campaign, path)
);

-- Visits and questions from AI assistants, per day: the assistant's name and
-- what it was (a visit on the web or in the app, or which tool answered), and
-- nothing about the person or the question (src/lib/ai-counts.ts).
-- How Findway is used, for the back office's Growth page (src/lib/usage.ts):
-- counts per day, surface (web, ios, android), what was counted and the
-- country the request came from. No identifier: the apps send yes/no flags
-- they work out themselves, and the website's visitor codes below last a day.
create table if not exists public.usage_counts (
  day     date not null,
  surface text not null,
  metric  text not null,
  country text not null default 'ZZ',
  count   int  not null default 0,
  primary key (day, surface, metric, country)
);
-- Phones active in a week, by the week they first opened Findway: retention.
create table if not exists public.usage_cohorts (
  week    date not null,
  surface text not null,
  cohort  date not null,
  count   int  not null default 0,
  primary key (week, surface, cohort)
);
-- The website's visitors, counted without storing anything on their device:
-- a code from a salt that exists for one day, the address and the browser.
-- Both tables are emptied of anything older than yesterday.
create table if not exists public.web_visitor_salts (
  day  date primary key,
  salt text not null
);
create table if not exists public.web_visitors (
  day  date not null,
  code text not null,
  primary key (day, code)
);
-- Downloads and installs as the stores report them (src/lib/backoffice/store-stats.ts).
create table if not exists public.store_stats (
  period      date not null,
  granularity text not null check (granularity in ('day','month')),
  store       text not null check (store in ('app_store','google_play')),
  metric      text not null,
  country     text not null default 'ZZ',
  value       int  not null default 0,
  primary key (period, granularity, store, metric, country)
);
-- When each store report was last fetched, so each is fetched once.
create table if not exists public.store_stats_fetched (
  source     text primary key,
  fetched_at timestamptz not null default now(),
  ok         boolean not null default true,
  note       text
);

create table if not exists public.ai_counts (
  day       date not null,
  assistant text not null,
  kind      text not null,
  count     int not null default 0,
  primary key (day, assistant, kind)
);
-- Funding (/admin/funding): the facts about Findway used to answer funders'
-- questions. Mirrored in db/migrations/0013_funding.sql.
create table if not exists public.wf_funding_profile (
  key        text primary key,
  value      text not null default '',
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint wf_funding_profile_key_len   check (char_length(key) between 1 and 60),
  constraint wf_funding_profile_value_len check (char_length(value) <= 2000)
);
-- Funding: every application sent, skipped or waiting. Mirrored in
-- db/migrations/0018_funding_applications.sql.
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
-- Funding: the applications, copied from a Google Sheet
-- (src/lib/funding/outreach-sync.ts). Mirrored in
-- db/migrations/0020_funding_outreach.sql.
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
-- Messages to customers and app users. Mirrored in
-- db/migrations/0019_messages.sql.
create table if not exists public.wf_messages (
  id           uuid primary key default gen_random_uuid(),
  channel      text not null check (channel in ('email','banner','push')),
  audience     text not null,
  title        text not null,
  body         text not null,
  link_label   text,
  link_url     text,
  status       text not null default 'draft' check (status in ('draft','scheduled','sending','sent','cancelled')),
  send_at      timestamptz,
  ends_at      timestamptz,
  created_by   text not null,
  approved_by  text,
  approved_at  timestamptz,
  finished_at  timestamptz,
  last_error   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists wf_messages_due_idx on public.wf_messages (send_at) where status in ('scheduled','sending');
create table if not exists public.wf_message_recipients (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid not null references public.wf_messages(id) on delete cascade,
  address     text not null,
  org         text,
  status      text not null default 'pending' check (status in ('pending','sending','sent','delivered','bounced','complained','failed','skipped')),
  attempts    int not null default 0,
  provider_id text,
  error       text,
  updated_at  timestamptz not null default now(),
  unique (message_id, address)
);
create index if not exists wf_message_recipients_open_idx on public.wf_message_recipients (message_id) where status in ('pending','sending');
create index if not exists wf_message_recipients_provider_idx on public.wf_message_recipients (provider_id) where provider_id is not null;
create table if not exists public.wf_email_optouts (
  email      text primary key,
  reason     text not null check (reason in ('unsubscribe','bounce','complaint')),
  created_at timestamptz not null default now()
);
create table if not exists public.wf_push_devices (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique,
  platform   text not null check (platform in ('ios','android')),
  news       boolean not null default false,
  updates    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
`

// Run the schema once per process. Cheap, and keeps setup zero-touch: a fresh
// Railway Postgres becomes usable on the first request with no manual migration
// step. On failure the promise is cleared so a transient outage (DB briefly
// down) is retried on the next call rather than poisoning the process.
let schemaReady: Promise<void> | null = null
function ensureSchema(p: Pool): Promise<void> {
  if (!schemaReady) {
    schemaReady = p
      .query(SCHEMA_DDL)
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null
        throw err
      })
  }
  return schemaReady
}

// Run a parameterised query against the shared database, ensuring the schema
// exists first. Throws if called in device-only mode — callers that must degrade
// softly should gate on isDatabaseConfigured() before calling.
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const p = getPool()
  if (!p) throw new Error("DATABASE_URL is not configured")
  try {
    await ensureSchema(p)
    return await p.query<T>(text, params)
  } catch (err) {
    // First time the server rejects SSL: drop the pool, disable SSL, retry once.
    if (isSslUnsupported(err) && !disableSsl) {
      disableSsl = true
      await dropPool()
      const p2 = getPool()
      if (!p2) throw new Error("DATABASE_URL is not configured")
      await ensureSchema(p2)
      return await p2.query<T>(text, params)
    }
    throw err
  }
}
