-- Maps visitors made from a photo of a hospital's wall map (Snap the hospital
-- map): held for Findway's staff to approve before everyone sees them.
-- Mirrored in src/lib/db.ts.
create table if not exists public.wf_photo_maps (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null,
  venue_name  text not null,
  source      text not null default 'web' check (source in ('web','ios','android')),
  plans       jsonb not null default '[]',  -- [{floor, label, imageType, imageData, bounds}]
  places      jsonb not null default '[]',  -- [{name, type, lat, lng, floor, description}]
  trails      jsonb not null default '[]',  -- [{floor, points}]
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  text,
  note        text
);
create index if not exists wf_photo_maps_pending_idx on public.wf_photo_maps (created_at desc) where status = 'pending';
