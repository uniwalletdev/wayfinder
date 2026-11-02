import "server-only"
import { readCappedJson } from "../rate-limit"

// Small helpers shared by the /api/official/edits routes.

export const VENUE_ID = /^[a-z0-9][a-z0-9-]{0,79}$/i

export const noStore = { "Cache-Control": "no-store" }

export function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: noStore })
}

export async function readBody(request: Request, max: number): Promise<Record<string, unknown> | Response> {
  const r = await readCappedJson<Record<string, unknown>>(request, max)
  if (!r.ok) return fail(r.reason === "too_large" ? 413 : 400, r.reason)
  return r.body && typeof r.body === "object" && !Array.isArray(r.body) ? r.body : fail(400, "bad_request")
}

export function failed(what: string, err: unknown): Response {
  console.warn(`Official map edits: could not ${what}:`, err instanceof Error ? err.message : err)
  return fail(500, "failed")
}
