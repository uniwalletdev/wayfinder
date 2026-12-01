// Where a platform's sign-in comes back to: check it is the connection this
// browser started, swap the code for tokens, keep them encrypted, and go back
// to Settings with the result.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { PROVIDER_INFO, checkState, isProvider } from "@/lib/social/accounts"
import { complete } from "@/lib/social/connections"
import { publicOrigin } from "@/lib/social/publisher"

const STATE_COOKIE = "wf_social_connect"

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  // The platforms send people back to the address registered with them
  // (findway.ai), but the sign-in and the connection's cookie live on the
  // address the site answers on (www.findway.ai): go on there first.
  const here = new URL(request.url)
  const home = await publicOrigin()
  if (here.origin !== home && new URL(home).hostname.replace(/^www\./, "") === here.hostname.replace(/^www\./, "")) {
    return NextResponse.redirect(new URL(`${here.pathname}${here.search}`, home), 307)
  }
  const { staff, response } = await requireStaff(request, "social.settings")
  if (response) return response
  const { provider } = await params
  if (!isProvider(provider)) return new Response("Not found", { status: 404 })
  const url = new URL(request.url)
  const back = (q: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`/admin/social?${new URLSearchParams({ tab: "settings", connect: provider, ...q })}`, request.url))
    res.cookies.set(STATE_COOKIE, "", { path: "/api/admin/social/connect", maxAge: 0 })
    return res
  }
  const cookie = (await cookies()).get(STATE_COOKIE)?.value
  if (!checkState(cookie, provider, url.searchParams.get("state"), process.env.SOCIAL_SECRET?.trim() ?? "")) return back({ problem: "state" })
  // Turned down on the platform's own page.
  const denied = url.searchParams.get("error_description") ?? url.searchParams.get("error")
  if (denied) return back({ problem: "denied", detail: denied.slice(0, 200) })
  const code = url.searchParams.get("code")
  if (!code) return back({ problem: "no_code" })
  try {
    const label = await complete(provider, code, staff.email ?? staff.userId)
    await audit(staff, "social.connect", provider, { provider, name: PROVIDER_INFO[provider].name, account: label })
    return back({ connected: "1" })
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 240) : "failed"
    console.warn(`Social: could not connect ${provider}:`, detail)
    return back({ problem: "failed", detail })
  }
}
