// iOS Universal Links: which app may open which findway.ai links. An iPhone
// with Findway installed reads this (through Apple's CDN) and opens
// findway.ai/navigate links in the app. Plain JSON, no extension, no redirect.
// See src/lib/app-links.ts.

import { APP_LINK_PATH, appleAppIds } from "@/lib/app-links"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export function GET() {
  const appIDs = appleAppIds()
  const body = {
    applinks: {
      details: appIDs.length ? [{ appIDs, components: [{ "/": APP_LINK_PATH }, { "/": `${APP_LINK_PATH}/*` }] }] : [],
    },
  }
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } })
}
