-- What Findway read on each photo of a hospital's wall map and where it put
-- it (Map photos in the back office), and how many places approving it added,
-- which is what the visitor who sent it is told. Mirrored in src/lib/db.ts.
alter table public.wf_photo_maps add column if not exists reading jsonb not null default '[]';  -- [PhotoReading] (src/lib/photo-map-input.ts)
alter table public.wf_photo_maps add column if not exists added_places int;
