// Start connecting one of Findway's social accounts (GET: off to the
// platform's own sign-in, which comes back to ./callback), or disconnect it
// (DELETE). Admins only, like the other publishing settings.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { isDatabaseConfigured } from "@/lib/db"
import { audit, requireStaff } from "@/lib/backoffice/staff"
import { siteUrl } from "@/lib/site-url"
import { PROVIDER_INFO, authorizeUrl, isProvider, newState, redirectUri, secretOk, stateCookie } from "@/lib/social/accounts"
import { appConfigured, disconnect } from "@/lib/social/connections"
import { ok, fail, failed } from "@/lib/backoffice/http"

const STATE_COOKIE = "wf_social_connect"

export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { response } = await requireStaff(request, "social.settings")
  if (response) return response
  const { provider } = await params
  if (!isProvider(provider)) return fail(404, "not_found")
  const back = (why: string) => NextResponse.redirect(new URL(`/admin/social?tab=settings&connect=${provider}&problem=${why}`, request.url))
  const secret = process.env.SOCIAL_SECRET?.trim() ?? ""
  if (!secretOk(secret)) return back("no_secret")
  if (!appConfigured(provider)) return back("no_app")
  if (!isDatabaseConfigured()) return back("no_database")
  const state = newState()
  const res = NextResponse.redirect(
    authorizeUrl(provider, {
      clientId: process.env[PROVIDER_INFO[provider].env[0]]!.trim(),
      redirectUri: redirectUri(siteUrl().origin, provider),
      state,
      linkedinOrganisation: !!process.env.LINKEDIN_ORGANIZATION_ID?.trim(),
      metaConfigId: process.env.META_LOGIN_CONFIG_ID?.trim() || undefined,
    }),
  )
  res.cookies.set(STATE_COOKIE, stateCookie(provider, state, secret), {
    httpOnly: true,
    secure: new URL(request.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/admin/social/connect",
    maxAge: 600,
  })
  return res
}

export async function DELETE(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { staff, response } = await requireStaff(request, "social.settings")
  if (response) return response
  if (!isDatabaseConfigured()) return fail(503, "no_database")
  const { provider } = await params
  if (!isProvider(provider)) return fail(404, "not_found")
  try {
    const cancelled = await disconnect(provider)
    await audit(staff, "social.disconnect", provider, { provider, name: PROVIDER_INFO[provider].name, cancelled })
    return ok({ ok: true, cancelled })
  } catch (err) {
    return failed("disconnect the account", err)
  }
}
