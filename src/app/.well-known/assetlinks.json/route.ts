// Android App Links: which app may open findway.ai links. Android checks this
// when Findway is installed and, if it lists the app's signing certificate,
// opens findway.ai/navigate links in the app. See src/lib/app-links.ts.

import { APP_ID, androidFingerprints } from "@/lib/app-links"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export function GET() {
  const fingerprints = androidFingerprints()
  const body = fingerprints.length
    ? [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: { namespace: "android_app", package_name: APP_ID, sha256_cert_fingerprints: fingerprints },
        },
      ]
    : []
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } })
}
