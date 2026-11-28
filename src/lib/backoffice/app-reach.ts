// Whether the Android and iOS apps can reach this site at the address they
// were built with (scripts/app-shell-build.mjs: FINDWAY_API_URL, by default
// https://findway.ai). The apps call it from their own origins, so the
// browser inside them first asks whether it may (a preflight). The address
// must answer that itself: a redirect (to www, say) is refused, and then
// nothing from the apps arrives. No signals, no missed searches, no reports,
// no hospital lists. Shown in the back office's System page.

export const APP_ORIGIN = "capacitor://localhost"

export function appApiUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.FINDWAY_API_URL?.trim() || "https://findway.ai").replace(/\/+$/, "")
}

export interface AppReach {
  url: string
  ok: boolean
  status: number | null
  // Where it sends the apps instead, for a redirect.
  redirectsTo?: string
  problem?: "redirect" | "no_cors" | "error" | "unreachable"
}

// What a preflight's answer means for the apps. Pure: tested in
// scripts/lib-test/app-reach.test.mjs.
export function judgeAppReach(url: string, status: number, location: string | null, allowOrigin: string | null): AppReach {
  if (status >= 300 && status < 400) return { url, ok: false, status, problem: "redirect", ...(location ? { redirectsTo: location } : {}) }
  if (status >= 400) return { url, ok: false, status, problem: "error" }
  if (allowOrigin !== APP_ORIGIN && allowOrigin !== "*") return { url, ok: false, status, problem: "no_cors" }
  return { url, ok: true, status }
}

export async function checkAppReach(url: string = appApiUrl()): Promise<AppReach> {
  try {
    const res = await fetch(`${url}/api/app-version`, {
      method: "OPTIONS",
      redirect: "manual",
      cache: "no-store",
      headers: { Origin: APP_ORIGIN, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
      signal: AbortSignal.timeout(5000),
    })
    return judgeAppReach(url, res.status, res.headers.get("location"), res.headers.get("access-control-allow-origin"))
  } catch {
    return { url, ok: false, status: null, problem: "unreachable" }
  }
}
