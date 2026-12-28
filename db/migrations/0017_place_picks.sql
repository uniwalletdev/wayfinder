-- Which places people start a route to at a hospital, by Visiting / Working
-- here and by day: counts only, no device or person. Each phone counts once a
-- place a day. Orders the quick buttons and suggests staff-only corrections
-- (src/lib/learning/picks.ts). Kept 120 days. Mirrored in src/lib/db.ts.
create table if not exists public.wf_place_picks (
  venue_key   text not null,
  waypoint_id text not null,
  audience    text not null,
  day         date not null default current_date,
  n           int not null default 0,
  primary key (venue_key, waypoint_id, audience, day),
  constraint wf_place_picks_audience_chk check (audience in ('visitor','staff'))
);
