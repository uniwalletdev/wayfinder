// Checks that the compass and step counter are asked for once, together
// (src/lib/motion-permission.ts): straight through where nothing is asked,
// one request shared by every caller on iOS, retried after a call that came
// without a tap, and never again after "Don't Allow".
//
// Run: node scripts/lib-test/motion-permission.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { group, check, report } = await import("../nhs/test/harness.mjs")
const SRC = fileURLToPath(new URL("../../src/lib/motion-permission.ts", import.meta.url))

// A fresh copy of the module per scenario: it remembers its answer.
let n = 0
const fresh = () => import(`${SRC}?v=${++n}`)

group("where nothing is asked (Android, desktop)")
{
  globalThis.window = { DeviceOrientationEvent: function () {}, DeviceMotionEvent: function () {} }
  const M = await fresh()
  check("no permission needed", M.motionNeedsPermission() === false)
  check("the sensors may be used", (await M.requestMotionPermission()) === true)
}

group("iOS: one request for both")
{
  const calls = []
  globalThis.window = {
    DeviceOrientationEvent: { requestPermission: async () => (calls.push("orientation"), "granted") },
    DeviceMotionEvent: { requestPermission: async () => (calls.push("motion"), "granted") },
  }
  const M = await fresh()
  check("permission needed", M.motionNeedsPermission() === true)
  const [a, b] = await Promise.all([M.requestMotionPermission(), M.requestMotionPermission()])
  check("both callers get yes", a === true && b === true)
  check("the compass is asked first, then motion, once each", calls.join() === "orientation,motion")
  await M.requestMotionPermission()
  check("asking again asks nothing", calls.length === 2)
}

group("iOS: called without a tap")
{
  let tapped = false
  globalThis.window = {
    DeviceOrientationEvent: {
      requestPermission: async () => {
        if (!tapped) throw new Error("NotAllowedError: requires a user gesture")
        return "granted"
      },
    },
    DeviceMotionEvent: { requestPermission: async () => "granted" },
  }
  const M = await fresh()
  check("without a tap, not yet", (await M.requestMotionPermission()) === false)
  check("not counted as a refusal", M.motionRefused() === false)
  tapped = true
  check("the next tap gets it", (await M.requestMotionPermission()) === true)
}

group("iOS: Don't Allow")
{
  let asked = 0
  globalThis.window = {
    DeviceOrientationEvent: { requestPermission: async () => (asked++, "denied") },
    DeviceMotionEvent: { requestPermission: async () => "denied" },
  }
  const M = await fresh()
  check("refused", (await M.requestMotionPermission()) === false && M.motionRefused())
  await M.requestMotionPermission()
  check("never asked again", asked === 1)
}

group("only motion is gated")
{
  globalThis.window = { DeviceMotionEvent: { requestPermission: async () => "granted" } }
  const M = await fresh()
  check("motion alone is asked and given", (await M.requestMotionPermission()) === true)
}

report()
