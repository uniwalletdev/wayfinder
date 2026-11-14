// Checks the Sunday verse (scripts/social/lib/verses.mjs): a verse each week
// in turn, Instagram and Facebook only, no advert in it, the checks pass, it
// waits for a person, and Sunday's automatic posting sends it and nothing else.
//
// Run: node scripts/social/test/verses.test.mjs
import { register } from "node:module"

register(new URL("../../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)

const V = await import("../lib/verses.mjs")
const A = await import("../../../src/lib/social/autopost.ts")
const { scheduleWeek } = await import("../lib/schedule.mjs")
const { group, check, report } = await import("../../nhs/test/harness.mjs")

group("the verses")
check("thirty of them", V.VERSES.length === 30)
check("each has a reference and words", V.VERSES.every((v) => /^[1-3]?\s?[A-Z][a-z]+ \d+:\d+(–\d+)?$/.test(v.ref) && v.text.length > 20), V.VERSES.filter((v) => !/^[1-3]?\s?[A-Z][a-z]+ \d+:\d+(–\d+)?$/.test(v.ref)).map((v) => v.ref).join(", "))
check("no verse twice", new Set(V.VERSES.map((v) => v.ref)).size === V.VERSES.length)
check("none speaks of death, sickness or healing", V.VERSES.every((v) => !/\b(death|die|dead|sick\w*|heal\w*|disease|grave)\b/i.test(v.text)))
const weeks = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 9 + 7 * i)).toISOString().slice(0, 10))
check("a different verse each week for thirty weeks", new Set(weeks.map((w) => V.verseFor(w).ref)).size === 30)

group("the post")
const b = V.verseBrief({ week: "2026-11-09" })
check("Sunday 15 November at 10:00", b.when.date === "2026-11-15" && b.when.time === "10:00")
check("Instagram and Facebook only", b.platforms.join(",") === "instagram,facebook")
check("no link and no app advert in the caption", Object.values(b.captions).every((c) => !/https?:|findway\.ai|download|app\b|link in bio/i.test(c)))
check("the verse, its reference and the blessing", b.captions.instagram.includes(b.verse.text) && b.captions.instagram.includes(`${b.verse.ref} (KJV)`) && b.captions.instagram.includes(V.BLESSING))
check("nothing blocks it", !b.checks.some((c) => c.level === "block"), b.checks.map((c) => c.id).join(","))
check("it waits for a person", b.status === "needs-review" && b.checks.some((c) => c.id === "sunday-verse" && c.level === "warn"))
for (const v of V.VERSES) {
  const one = V.verseBrief({ week: weeks[V.VERSES.indexOf(v)] })
  if (one.checks.some((c) => c.level === "block")) check(`${one.verse.ref} passes the checks`, false, one.checks.map((c) => c.id).join(","))
}
check("every verse passes the checks", weeks.every((w) => !V.verseBrief({ week: w }).checks.some((c) => c.level === "block")))
check("the weekly schedule keeps it on Sunday at 10:00", scheduleWeek([b], "2026-11-09")[0].when.date === "2026-11-15")

group("Sunday's posting")
const SUNDAY = new Date("2026-11-15T10:05:00Z")
const post = (format) => ({ format, status: "approved", platforms: ["instagram", "facebook"], scheduledAt: "2026-11-15T10:00:00Z", checks: [], decidedBy: "x", publishResults: {}, publishAttempts: 0 })
const settings = { mode: "auto", platforms: ["instagram", "facebook"] }
check("the verse goes out on Sunday", A.plan(post("sunday-verse"), settings, SUNDAY).send === true)
check("an advert does not", A.plan(post("demo"), settings, SUNDAY).reason === "sunday")
check("autopilot does not approve the verse by itself", A.plan({ ...post("sunday-verse"), status: "needs-review", checks: b.checks, decidedBy: null }, { mode: "autopilot", platforms: ["instagram"] }, SUNDAY).reason === "needs-a-person")

report()
