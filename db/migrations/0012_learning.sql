-- What the map learns from being used (src/lib/learning/aggregate.ts) and
-- what people decide about its suggestions (src/lib/learning/store.ts).
-- wf_learned_layers holds each venue's latest layer, rebuilt nightly by
-- .github/workflows/map-learning.yml. wf_learned_decisions holds approvals
-- and dismissals. An approved area or corridor is served with the layer to
-- every phone, and is undone by setting removed_at. Applied at runtime by
-- src/lib/db.ts (SCHEMA_DDL); kept here for ops and version control. Idempotent.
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
