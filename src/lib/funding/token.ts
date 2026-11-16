import { createHash, timingSafeEqual } from "node:crypto"

// The weekly funding finder proves who it is with a bearer token equal to
// FUNDING_AGENT_TOKEN (docs/funding.md). Hashing both sides first gives
// equal-length buffers, so the comparison takes the same time whatever the
// guess. A token shorter than MIN_TOKEN_LENGTH is never accepted, so a
// careless short value cannot open the endpoint.
export const MIN_TOKEN_LENGTH = 24

export function agentTokenConfigured(expected: string | undefined): boolean {
  return (expected ?? "").trim().length >= MIN_TOKEN_LENGTH
}

// What a refused request carried, for telling a copy mistake from a missing
// header: the scheme and the length of what was sent, never any of its
// characters. The length of a guess tells the guesser nothing new.
export function describeAuth(authorization: string | null | undefined): { sent: "bearer" | "other" | "none"; length: number } {
  const raw = (authorization ?? "").trim()
  if (!raw) return { sent: "none", length: 0 }
  const m = /^Bearer\s+(.+)$/i.exec(raw)
  return m ? { sent: "bearer", length: m[1].trim().length } : { sent: "other", length: 0 }
}

// How long the configured token is, for the back office only: matched against
// describeAuth's length, it shows whether the finder holds a different value.
export function configuredLength(expected: string | undefined): number {
  return (expected ?? "").trim().length
}

export function tokenMatches(authorization: string | null | undefined, expected: string | undefined): boolean {
  if (!agentTokenConfigured(expected)) return false
  const m = /^Bearer\s+(.+)$/i.exec((authorization ?? "").trim())
  if (!m) return false
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest()
  return timingSafeEqual(digest(m[1].trim()), digest((expected ?? "").trim()))
}
