// Check that the deployment the apps will call answers them itself.
//
// The apps call FINDWAY_API_URL (scripts/app-shell-build.mjs) from their own
// origins, so the browser inside them first sends a preflight. A redirect
// there (findway.ai to www.findway.ai, say) is refused, and then nothing
// from the apps reaches the site: no signals, no missed searches, no
// reports, no hospital lists. Run by .github/workflows/mobile.yml before
// building; the back office's System page makes the same check
// (src/lib/backoffice/app-reach.ts).
//
//   FINDWAY_API_URL=https://findway.ai node scripts/check-app-api.mjs [--strict]
//
// --strict (builds that will be uploaded) fails; otherwise it warns.
const url = (process.env.FINDWAY_API_URL?.trim() || "https://findway.ai").replace(/\/+$/, "")
const strict = process.argv.includes("--strict")
const ORIGIN = "capacitor://localhost"

let problem = null
try {
  const res = await fetch(`${url}/api/app-version`, {
    method: "OPTIONS",
    redirect: "manual",
    headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
    signal: AbortSignal.timeout(15_000),
  })
  const allow = res.headers.get("access-control-allow-origin")
  if (res.status >= 300 && res.status < 400) {
    const to = res.headers.get("location")
    problem = `${url} redirects the apps${to ? ` to ${new URL(to, url).origin}` : ""} (${res.status}), and their browser refuses a redirect on these requests. In Vercel, connect ${new URL(url).host} to Production instead of redirecting it, or set the FINDWAY_API_URL repository variable to the address that answers.`
  } else if (!res.ok) {
    problem = `${url} answered the apps' preflight with ${res.status}.`
  } else if (allow !== ORIGIN && allow !== "*") {
    problem = `${url} answered, but not for the apps' origin (${ORIGIN}): check src/proxy.ts is deployed there.`
  }
} catch (err) {
  problem = `${url} could not be reached: ${err instanceof Error ? err.message : err}`
}

if (!problem) {
  console.log(`${url} answers the apps.`)
} else if (strict) {
  console.log(`::error::The apps could not reach their API. ${problem}`)
  process.exit(1)
} else {
  console.log(`::warning::The apps could not reach their API. ${problem}`)
}
