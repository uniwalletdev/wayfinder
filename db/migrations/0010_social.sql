-- Social posts (scripts/social, /admin/social). Applied at runtime by
-- src/lib/db.ts (SCHEMA_DDL); kept here for ops and version control. Idempotent.
--
-- social_posts: one draft post for Findway's social channels, written by
--   scripts/social/publish.mjs from the weekly workflow (social.yml), reviewed
--   in the back office. status: needs-review | blocked | approved | rejected
--   | published. A decided post (approved, rejected, published) is never
--   overwritten by a later run of the same week.
--   publish_results: per platform, what automatic posting did ({ok, id, url,
--   error, at}); publish_attempts counts the tries.
-- social_media: the post's images and video, served to staff, and to the
--   platforms that fetch them through signed links that expire.
-- social_settings: the publishing mode (manual, auto, autopilot), the
--   platforms automatic posting sends to, and the connected accounts
--   ('account:<platform>'), their tokens encrypted with SOCIAL_SECRET.
-- social_visits: visits that arrived from a post's link, counted per day,
--   platform, post and page. The campaign named in the link is all that is
--   kept: no address, no device, no cookie. Rows older than 400 days are
--   deleted as new ones arrive.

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
