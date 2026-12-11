// Checks how the back office reads where "Map it fully" has got to
// (src/lib/full-map.ts): Claude mapping, a map waiting on its branch, put
// live, thrown away, skipped or failed, from the workflows' runs and the
// branches they leave.
//
// Run: node scripts/lib-test/full-map.test.mjs
import { register } from "node:module"
import assert from "node:assert/strict"
import test from "node:test"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { fullMapState, readMapCommit, floorLabel, mapImages, plainSummary, MAP_BRANCH } = await import("../../src/lib/full-map.ts")

const ID = "392fbccb-1234-4abc-9def-0123456789ab"
const OTHER = "e95181d1-1234-4abc-9def-0123456789ab"
const BRANCH = "map-photo/trafford-392fbccb"
let n = 0
const run = (title, at, status = "completed", conclusion = "success") => ({
  id: ++n,
  status,
  conclusion: status === "completed" ? conclusion : null,
  title,
  createdAt: at,
  updatedAt: at,
  url: `https://github.com/x/y/actions/runs/${n}`,
})
const mapRun = (at, status, conclusion, id = ID) => run(`Map it fully: photo map (${id})`, at, status, conclusion)
const liveRun = (at, status, conclusion) => run(`Put it live: ${BRANCH} (${ID})`, at, status, conclusion)
const dropRun = (at, status, conclusion) => run(`Throw it away: ${BRANCH} (${ID})`, at, status, conclusion)

test("nothing started", () => {
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z", "completed", "success", OTHER)], [], []), null)
})

test("mapping while the run goes", () => {
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z", "in_progress")], [], []).state, "mapping")
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z", "queued")], [], []).state, "mapping")
})

test("ready when its branch is there", () => {
  const j = fullMapState(ID, [mapRun("2026-12-11T10:00:00Z")], [], [BRANCH, "map-photo/wexham-park-hospital-e95181d1"])
  assert.equal(j.state, "ready")
  assert.equal(j.branch, BRANCH)
  assert.equal(j.liveFailed, undefined)
})

test("a put live that failed leaves it ready, and says so", () => {
  const j = fullMapState(ID, [mapRun("2026-12-11T10:00:00Z")], [liveRun("2026-12-11T12:00:00Z", "completed", "failure")], [BRANCH])
  assert.equal(j.state, "ready")
  assert.ok(j.liveFailed)
})

test("going live, then live", () => {
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z")], [liveRun("2026-12-11T12:00:00Z", "in_progress")], [BRANCH]).state, "going_live")
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z")], [liveRun("2026-12-11T12:00:00Z")], []).state, "live")
})

test("thrown away", () => {
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z")], [dropRun("2026-12-11T12:00:00Z", "in_progress")], [BRANCH]).state, "throwing_away")
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z")], [dropRun("2026-12-11T12:00:00Z")], []).state, "thrown_away")
})

test("mapped again after it went live: the new run counts", () => {
  const runs = [mapRun("2026-12-12T10:00:00Z", "in_progress"), mapRun("2026-12-11T10:00:00Z")]
  assert.equal(fullMapState(ID, runs, [liveRun("2026-12-11T12:00:00Z")], []).state, "mapping")
  const done = [mapRun("2026-12-12T10:00:00Z", "completed", "failure"), mapRun("2026-12-11T10:00:00Z")]
  assert.equal(fullMapState(ID, done, [liveRun("2026-12-11T12:00:00Z")], []).state, "failed")
})

test("finished without a branch: skipped, or failed", () => {
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z")], [], []).state, "skipped")
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z", "completed", "failure")], [], []).state, "failed")
  assert.equal(fullMapState(ID, [mapRun("2026-12-11T10:00:00Z", "completed", "cancelled")], [], []).state, "failed")
})

test("the branch commit: title, summary, venue", () => {
  const c = readMapCommit("Trafford General Hospital, from a visitor's photo\n\n## What I built\n- Two floors\n\nVenue: trafford-general-hospital\nPhoto map: " + ID)
  assert.equal(c.title, "Trafford General Hospital, from a visitor's photo")
  assert.equal(c.summary, "## What I built\n- Two floors")
  assert.equal(c.venueId, "trafford-general-hospital")
  assert.equal(readMapCommit("Title only").venueId, null)
})

test("floor names from the drawings", () => {
  assert.equal(floorLabel("public/floorplans/trafford/ground.webp"), "Ground floor")
  assert.equal(floorLabel("public/floorplans/trafford/floor-1.webp"), "Floor 1")
  assert.equal(floorLabel("public/floorplans/x/floor-b.webp"), "Floor B")
  assert.equal(floorLabel("public/floorplans/guys-hospital/site.webp"), "Site map")
  assert.equal(floorLabel("public/floorplans/x/tower-wing.webp"), "Tower wing")
})

test("only the map's drawings, in floor order", () => {
  const files = [
    { filename: "public/floorplans/x/floor-2.webp", status: "added" },
    { filename: "public/floorplans/x/ground.webp", status: "modified" },
    { filename: "public/floorplans/x/floor-b.webp", status: "added" },
    { filename: "public/floorplans/x/old.webp", status: "removed" },
    { filename: "public/venue-previews/x.webp", status: "added" },
    { filename: "data/curated/x.json", status: "added" },
  ]
  assert.deepEqual(mapImages(files), ["public/floorplans/x/floor-b.webp", "public/floorplans/x/ground.webp", "public/floorplans/x/floor-2.webp"])
})

test("the summary without Markdown's marks", () => {
  assert.deepEqual(plainSummary("# Trafford\n\n**Built** two floors.\n- 68 places\n1. Grade A\n---\nSee [the map](http://x)."), [
    { kind: "p", text: "Trafford" },
    { kind: "p", text: "Built two floors." },
    { kind: "li", text: "68 places" },
    { kind: "li", text: "Grade A" },
    { kind: "p", text: "See the map." },
  ])
})

test("branch names", () => {
  assert.ok(MAP_BRANCH.test(BRANCH))
  assert.ok(!MAP_BRANCH.test("main"))
  assert.ok(!MAP_BRANCH.test("map-photo/../main-392fbccb"))
})
