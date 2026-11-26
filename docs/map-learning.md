# How the map learns

One map and one routing engine serve everyone: visitors, staff, anyone. Only
two things change a route:

- **Who it is for.** "I work here — use staff routes" in the route options
  sends staff through staff-only areas, and the directions name them.
  Everyone else is kept out of staff-only areas. Everyone, staff included, is
  kept out of closed areas.
- **What the map has learned.** People using the map change it over time,
  within limits, as described below.

## The loop

1. **Evidence.** While someone is being guided, the phone sends:
   - the path they walk;
   - where they leave the route and which way it was going;
   - "Can't go this way", with a reason;
   - where they stop at a public place's pin.

   See `src/lib/nav-signals.ts` and `use-trail-recorder.ts`. Each signal says
   whether it came from a visitor or from staff. Privacy rules:
   - nothing within 25 m of the destination leaves the phone;
   - arrivals are only sent for public places;
   - see `docs/location-data-and-gdpr.md`.
2. **Learning, nightly.** `.github/workflows/map-learning.yml` calls
   `/api/learning/rebuild`. That runs `src/lib/learning/aggregate.ts` over the
   last 30 days of signals for each hospital. Nothing counts until three or
   more different phones agree, and evidence halves in weight every 30 days.
3. **What changes by itself (soft, bounded, temporary):**
   - Corridors visitors keep turning away from cost more for visitors, up to
     5×.
   - Corridors people take on their own cost a little less.
   - Routing never lets a learned cost cut a corridor (`LEARNED_COST_MIN` /
     `LEARNED_COST_MAX` in `src/lib/routing.ts`).
   - A way two phones report closed or locked within six hours is avoided for
     24 hours, then lifts unless reported again.
4. **What needs a person.** These go to the back office (**Map learning**)
   and, for a hospital with an Official listing, to its own map managers
   (**Suggestions** in the map editor):
   - a staff-only area;
   - a permanent closure;
   - an area people walk through anyway (open again?);
   - a corridor the map is missing;
   - a pin people stop away from;
   - a place searched for and not found.

   Approving an area or a corridor puts it on the map for everyone at once.
   It can be taken off again. A dismissed suggestion is not offered again.
5. **What people wrote.** During the rebuild, Claude reads the notes visitors
   left about a wrong route or map. Their emails are never sent, and emails,
   phone numbers and long numbers are scrubbed from the text first. Claude
   proposes changes such as "the door by the pharmacy is locked after 8pm".
   Those go to the same queue as "From reports", marked as read by AI, and
   approving one only records it (`src/lib/learning/notes.ts`,
   `ai-notes.ts`). Each set of notes is read once. This needs
   `ANTHROPIC_API_KEY` on the host; without it this step is skipped.
6. **Precedence.** The hospital's own map and its Official edits outrank
   anything learned.

## Switching it on

- Set `LEARNING_SECRET` (32 or more characters) on the host.
- Set the same value as a repository secret.
- Without it, the nightly job does nothing and routes are as shipped.

The tables (`wf_learned_layers`, `wf_learned_decisions`) are created on first
use (`src/lib/db.ts`). `db/migrations/0012_learning.sql` is the copy kept for
ops.
