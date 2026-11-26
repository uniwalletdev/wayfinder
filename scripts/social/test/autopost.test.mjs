// Checks automatic posting (src/lib/social/autopost.ts): what each mode sends
// and when, that autopilot approves only what the checks found nothing in,
// and the signed links the platforms fetch media through.
//
// Run: node scripts/social/test/autopost.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("../../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)

const A = await import(fileURLToPath(new URL("../../../src/lib/social/autopost.ts", import.meta.url)))
const { group, check, report } = await import("../../nhs/test/harness.mjs")

const NOW = new Date("2026-11-09T12:40:00Z")
const post = (over = {}) => ({
  status: "approved",
  platforms: ["tiktok", "instagram", "youtube", "facebook"],
  scheduledAt: "2026-11-09T12:30:00Z",
  checks: [],
  decidedBy: "editor@findway.ai",
  publishResults: {},
  publishAttempts: 0,
  ...over,
})
const all = { mode: "auto", platforms: ["instagram", "tiktok", "youtube", "facebook", "linkedin"] }
const P = (over, settings = all, now = NOW) => A.plan(post(over), settings, now)
const warn = [{ level: "warn", id: "hand-built-map", where: "hospital", why: "…" }]

group("settings")
check("manual by default, every platform", A.DEFAULT_SETTINGS.mode === "manual" && A.DEFAULT_SETTINGS.platforms.length === 5)
check("a valid choice is read", JSON.stringify(A.parseSettings({ mode: "autopilot", platforms: ["linkedin", "instagram"] })) === JSON.stringify({ mode: "autopilot", platforms: ["instagram", "linkedin"] }))
check("an unknown mode is refused", A.parseSettings({ mode: "yolo", platforms: [] }) === null)
check("an unknown platform is refused", A.parseSettings({ mode: "auto", platforms: ["myspace"] }) === null)
check("nothing is nothing", A.parseSettings(null) === null)

group("when a post goes out")
check("manual sends nothing", P({}, { ...all, mode: "manual" }).reason === "manual")
const due = P({})
check("auto sends an approved post that is due, to all its platforms", due.send && !due.approve && due.platforms.join() === "tiktok,instagram,youtube,facebook")
check("not before its time", P({ scheduledAt: "2026-11-09T13:00:00Z" }).reason === "not-due")
check("not without a time", P({ scheduledAt: null }).reason === "not-due")
check("not more than a day late", P({ scheduledAt: "2026-11-08T12:00:00Z" }).reason === "too-late")
check("nothing on Sunday", A.plan(post({ scheduledAt: "2026-11-15T09:00:00Z" }), { mode: "autopilot", platforms: ["instagram"] }, new Date("2026-11-15T12:00:00Z")).reason === "sunday")
check("Sunday ends at London midnight", A.plan(post({ scheduledAt: "2026-11-15T23:30:00Z" }), { mode: "auto", platforms: ["instagram"] }, new Date("2026-11-16T00:05:00Z")).send === true)
check("auto does not send a draft", P({ status: "needs-review", decidedBy: null }).reason === "not-approved")
check("nor a rejected, blocked or published post", P({ status: "rejected" }).reason === "not-approved" && P({ status: "blocked" }).reason === "not-approved" && P({ status: "published" }).reason === "done")
check("only the platforms automatic posting covers", P({}, { mode: "auto", platforms: ["instagram", "linkedin"] }).platforms.join() === "instagram")
check("none of them, nothing to send", P({ platforms: ["linkedin"] }, { mode: "auto", platforms: ["instagram"] }).reason === "no-platforms")
const half = { instagram: { ok: true, at: "x" }, tiktok: { ok: false, error: "x", at: "x" } }
check("a retry goes only where it failed or was not tried", P({ publishResults: half, publishAttempts: 1 }).platforms.join() === "tiktok,youtube,facebook")
check("three failed tries and it stops", P({ publishResults: half, publishAttempts: 3 }).reason === "gave-up")
const done = Object.fromEntries(["tiktok", "instagram", "youtube", "facebook"].map((p) => [p, { ok: true, at: "x" }]))
check("everything sent is done", P({ publishResults: done }).reason === "done")
check("published once every platform is out", A.allSent({ platforms: ["a", "b"], publishResults: { a: { ok: true }, b: { ok: true } } }) && !A.allSent({ platforms: ["a", "b"], publishResults: { a: { ok: true } } }))

group("autopilot")
const pilot = { ...all, mode: "autopilot" }
const clean = P({ status: "needs-review", decidedBy: null }, pilot)
check("approves and sends a draft the checks found nothing in", clean.send && clean.approve)
check("not one with a warning", P({ status: "needs-review", decidedBy: null, checks: warn }, pilot).reason === "needs-a-person")
check("not one a person reopened", P({ status: "needs-review", decidedBy: "editor@findway.ai" }, pilot).reason === "needs-a-person")
check("never a blocked one", P({ status: "blocked", decidedBy: null, checks: [{ level: "block", id: "x", where: "x", why: "x" }] }, pilot).send === false)
check("never a rejected one", P({ status: "rejected" }, pilot).send === false)
check("still sends approved posts with warnings", P({ checks: warn }, pilot).send === true)

group("signed media links")
const KEY = "test-key-1234567890"
const t0 = Date.parse("2026-11-09T12:00:00Z")
const u = new URL(A.signedMediaUrl("https://findway.ai", "2026-11-09-demo-gosh", "video.mp4", KEY, t0))
const exp = Number(u.searchParams.get("expires"))
const sig = u.searchParams.get("sig")
check("the link is on the site", u.origin === "https://findway.ai" && u.pathname === "/api/social/media/2026-11-09-demo-gosh/video.mp4")
check("it works", A.verifyMediaSignature("2026-11-09-demo-gosh", "video.mp4", exp, sig, KEY, t0))
check("until it expires (three days)", A.verifyMediaSignature("2026-11-09-demo-gosh", "video.mp4", exp, sig, KEY, t0 + 2.9 * 864e5) && !A.verifyMediaSignature("2026-11-09-demo-gosh", "video.mp4", exp, sig, KEY, t0 + 3.1 * 864e5))
check("not for another file", !A.verifyMediaSignature("2026-11-09-demo-gosh", "slide-1.png", exp, sig, KEY, t0))
check("not with a longer life written in", !A.verifyMediaSignature("2026-11-09-demo-gosh", "video.mp4", exp + 86400, sig, KEY, t0))
check("not with another key, or none", !A.verifyMediaSignature("2026-11-09-demo-gosh", "video.mp4", exp, sig, "other", t0) && !A.verifyMediaSignature("2026-11-09-demo-gosh", "video.mp4", exp, sig, "", t0))
check("not with a made-up signature", !A.verifyMediaSignature("2026-11-09-demo-gosh", "video.mp4", exp, "abc", KEY, t0))

report()
