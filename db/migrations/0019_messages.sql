-- Messages to customers and app users (/admin/messages). Applied at runtime by
-- src/lib/db.ts (SCHEMA_DDL); kept here for ops and version control.
-- Idempotent. docs/messages.md.
--
-- wf_messages: an email, a banner or a phone notification: what it says, who
--   it is for, who approved it and when it goes out.
-- wf_message_recipients: one row per email address or phone a message goes
--   to, so a send that is interrupted carries on without repeating itself.
--   The id is also the unsubscribe link's code. Kept 400 days.
-- wf_email_optouts: addresses never to write to again.
-- wf_push_devices: phones that asked for notifications, and which kinds.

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
