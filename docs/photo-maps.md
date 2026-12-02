# Snap the hospital map

A visitor in a hospital that Findway has no inside map of, or one with places
missing, can photograph a map on the wall (a "You are here" board, a floor
directory) and Findway reads it.

## The visitor

1. In the hospital's panel: **No inside map here yet?** (or **Something missing
   from this map?** where there is a map). Not shown in the mapping tools
   (`/map`) or to a hospital's own Official editors, who have Upload plan.
2. They choose the floor, take or pick a photo, and it is read
   (`/api/parse-plan`, the same reader as Upload plan): wards, clinics,
   corridors, and a hospital directory sheet if it is one. Claude reads it
   when `ANTHROPIC_API_KEY` is set on the deployment; otherwise ChatGPT, with
   the `OPENAI_API_KEY` the funding tools use (model: `OPENAI_VISION_MODEL`,
   else `OPENAI_MODEL`, else gpt-5.4-mini). Same instructions, same output.
3. They line the photo up with the building (two corner handles), untick
   anything wrong, and press **Use this map**. It works on their phone at once.
4. The same map is sent for review (`POST /api/photo-maps`): the photo
   (shrunk to at most 2400 px), the places and the routes. No identifier is
   sent. Six a day per connection.

## The back office: Map photos

`/admin/photo-maps`. Everyone with back-office access sees the queue; editors
decide. **One photo is enough** once approved (no second person needed).

- **Approve and add to map** adds the plan, places and routes to that
  hospital's map for everyone, through the same store as a hospital's own
  Official edits, marked `photo:<id>`. A hospital that is not Official shows
  only these photo-made edits; an Official one shows all its edits.
- **Reject** drops it.
- **Take off map**, on an approved one, removes everything it added.

Code: `src/lib/photo-maps.ts` (store), `src/lib/photo-map-input.ts`
(checking), `src/app/api/photo-maps`, `src/app/api/admin/photo-maps`,
`src/components/admin/views/PhotoMapsView.tsx`; the visitor side is
`UploadPlanMode` with `visitor`, `src/lib/photo-map-client.ts` and
`handleUploadComplete` in `WayfinderApp`. Table `wf_photo_maps`
(`db/migrations/0014_photo_maps.sql`). Test: `scripts/lib-test/photo-maps.test.mjs`.

## Privacy and keeping

Described on the privacy page and in `docs/store-listing.md`. A submission is
deleted 30 days after rejection, 90 days after approval (the map made from it
stays), or after 180 days if nobody decided. Visitors are asked not to
photograph people.

## Later

- Use the "You are here" dot and the phone's compass to place the photo
  automatically, instead of the corner handles.
- Let an Official hospital decide on photos of its own hospital.
