-- Whether a place on a hospital's Official map is for staff only (true) or
-- open to everyone (false), as the hospital's map managers set it in Edit
-- place; null leaves it to the place's name (src/lib/audience.ts). Visitors
-- are not shown staff-only places in search. Mirrored in src/lib/db.ts.
alter table public.wf_official_places add column if not exists staff_only boolean;
