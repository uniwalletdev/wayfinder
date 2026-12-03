// A real browser, for hospital websites that refuse plain requests.
//
// Many hospital sites sit behind a firewall that answers a script's request
// with a "checking your browser" page or a 403, and only serves the page once a
// real browser has run its JavaScript check. Chromium, driven by Playwright,
// loads such a site the way a visitor's browser does: it runs the page's
// scripts, keeps the site's cookies, and from then on fetches pages, sitemaps
// and the map files themselves within that same browser session.
//
// It is an honest browser, and only that: no faked fingerprints, no CAPTCHA
// solving. A site that still asks for a human after a real browser has loaded
// it is reported as blocked and left alone. robots.txt is read through the
// browser and honoured (robots.mjs primeRobots), and the crawl keeps its usual
// pace, a few seconds between pages.
//
// The window is visible by default: a normal Chromium window, which is what a
// site expects of a visitor. --hidden runs it without one.
//
// Playwright is not a project dependency (only the computer that searches
// needs it); the overnight scripts install it with the OCR reader.
export const BROWSER_INSTALL = "npm install --no-save playwright@1.49.1 && npx playwright install chromium"

const CHALLENGE_TITLE = /just a moment|attention required|checking your browser|verify(ing)? you are (a )?human|access denied|please wait/i
const CHALLENGE_BODY = /challenge-platform|cf-chl-|cf_chl_|captcha-delivery|px-captcha|_incapsula_resource|hcaptcha\.com|recaptcha\/api/i

let browser = null
let context = null
const warmed = new Set()

export async function openBrowser({ hidden = process.argv.includes("--hidden") } = {}) {
  if (context) return context
  let chromium
  try {
    ;({ chromium } = await import("playwright"))
  } catch {
    throw new Error(`the real-browser search needs Playwright, which is not installed. Run once: ${BROWSER_INSTALL}`)
  }
  browser = await chromium.launch({ headless: hidden })
  context = await browser.newContext({ locale: "en-GB", viewport: { width: 1366, height: 900 } })
  return context
}

export async function closeBrowser() {
  // A browser that will not close is left to the process's exit.
  await Promise.race([browser?.close().catch(() => {}), new Promise((r) => setTimeout(r, 15_000))])
  browser = null
  context = null
  warmed.clear()
}

// A page as the crawl wants it: { html, finalUrl }, or null when it is not
// HTML. Waits up to ~25 s for a "checking your browser" step to finish; throws
// "bot challenge" when the site is still asking after that.
export async function browserHtml(url) {
  const ctx = await openBrowser()
  const page = await ctx.newPage()
  try {
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 })
    let blocked = true
    for (let i = 0; i < 12; i++) {
      const title = await page.title().catch(() => "")
      const html = await page.content().catch(() => "")
      if (!CHALLENGE_TITLE.test(title) && !CHALLENGE_BODY.test(html)) {
        blocked = false
        break
      }
      await page.waitForTimeout(2000)
    }
    if (blocked) throw new Error("bot challenge: still asking for a human in a real browser")
    warmed.add(new URL(page.url()).origin)
    const type = (await res?.headerValue("content-type").catch(() => null)) ?? "text/html"
    if (!/html/i.test(type)) return null
    // Pages that build their links with JavaScript have them once the page settles.
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {})
    return { html: await page.content(), finalUrl: page.url() }
  } finally {
    await page.close().catch(() => {})
  }
}

// Visit the site's homepage once per session, so its cookies are set before
// files are fetched directly.
async function warm(url) {
  const origin = new URL(url).origin
  if (warmed.has(origin)) return
  warmed.add(origin)
  await browserHtml(origin).catch(() => {})
}

// A text file (robots.txt, a sitemap) through the browser session; null when
// the site does not serve it.
export async function browserText(url) {
  const ctx = await openBrowser()
  await warm(url)
  try {
    const res = await ctx.request.get(url, { timeout: 30_000 })
    if (!res.ok()) return null
    return await res.text()
  } catch {
    return null
  }
}

// A file (a map PDF or picture) through the browser session.
export async function browserBuffer(url) {
  const ctx = await openBrowser()
  await warm(url)
  const res = await ctx.request.get(url, { timeout: 90_000 })
  if (!res.ok()) throw new Error(`GET ${url} -> HTTP ${res.status()} (in a real browser)`)
  return { buf: Buffer.from(await res.body()), contentType: res.headers()["content-type"] ?? "" }
}

// Is Playwright here at all? For stages that use the browser only as a
// fallback, so they can skip it quietly when it is not installed.
export async function browserAvailable() {
  try {
    await import("playwright")
    return true
  } catch {
    return false
  }
}

// A download that a site refused (403, 429, 503, or a "checking your browser"
// page instead of the file): worth one more try in a real browser.
export const refusedDownload = (message) => /HTTP (401|403|429|503)\b|not a PDF|not an image|challenge/i.test(String(message ?? ""))
