// Screenshots of the live app for the "What's new" post: the home screen, a
// hospital's card and a route ready to start, on a phone, so the post always
// shows the app as it is now. Taken from the running app (APP_URL), like the
// demo recordings; nothing is sent to the database (as in record.mjs).
import { join } from "node:path"

const NEVER_SEND = /\/api\/(signals|search-misses|feedback)\b/

// Returns the files written, by what they show; a screen that could not be
// taken is left out.
export async function captureScreens(browser, { appUrl, dir, venue, start, destination }) {
  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
    deviceScaleFactor: 2.5,
    isMobile: true,
    hasTouch: true,
    locale: "en-GB",
    colorScheme: "light",
    // Standing at the hospital, so it heads "Hospitals near you".
    geolocation: { latitude: start.lat, longitude: start.lng, accuracy: 15 },
    permissions: ["geolocation"],
  })
  await context.route(NEVER_SEND, (route) => route.fulfill({ status: 204, body: "" }))
  // The feedback bar is asked at most every three days: not in a screenshot.
  await context.addInitScript(() => {
    try {
      localStorage.setItem("wayfinder.feedbackAskedAt", String(Date.now()))
    } catch {
      /* private mode */
    }
  })
  const page = await context.newPage()
  const out = {}
  const problems = []
  const settle = async (ms) => {
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }).catch(() => {})
    await page.waitForTimeout(ms)
  }
  const shot = async (name) => {
    const file = `screen-${name}.png`
    await page.screenshot({ path: join(dir, file) })
    out[name] = file
  }
  try {
    await page.goto(new URL("/navigate", appUrl).href, { waitUntil: "load", timeout: 90_000 })
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
    await settle(3500)
    await shot("home")
    try {
      await page.getByRole("button", { name: new RegExp(venue.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click({ timeout: 5000 })
      await settle(2500)
      await shot("card")
    } catch {
      problems.push("no hospital card to open")
    }
    const q = new URLSearchParams({ venue: venue.id, to: destination.id, floor: String(start.floor), lat: String(start.lat), lng: String(start.lng) })
    await page.goto(new URL(`/navigate?${q}`, appUrl).href, { waitUntil: "load", timeout: 90_000 })
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
    await settle(3500)
    await shot("route")
  } catch (err) {
    problems.push(err instanceof Error ? err.message.split("\n")[0] : "failed")
  } finally {
    await context.close()
  }
  return { screens: out, problems }
}
