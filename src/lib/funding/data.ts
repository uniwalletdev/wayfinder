import "server-only"
import { query } from "../db"
import { PROFILE_FIELDS, profileAnswers } from "./profile"

// Reads and writes for the facts on /admin/funding. The applications are in
// outreach-sync.ts. docs/funding.md.

export interface FundingProfile {
  // The answer each question uses: an owner's own, else its starter text.
  answers: Record<string, string>
  // Which questions an owner has answered themselves.
  saved: string[]
  updatedAt: string | null
}

export async function getProfile(): Promise<FundingProfile> {
  const { rows } = await query<{ key: string; value: string; updated_at: Date }>("select key, value, updated_at from public.wf_funding_profile")
  const own: Record<string, string> = {}
  let latest: Date | null = null
  for (const r of rows) {
    own[r.key] = r.value
    if (!latest || r.updated_at > latest) latest = r.updated_at
  }
  return {
    answers: profileAnswers(own),
    saved: PROFILE_FIELDS.filter((f) => f.key in own).map((f) => f.key),
    updatedAt: latest ? latest.toISOString() : null,
  }
}

// Saves the answers given, leaving the others as they are. Returns the keys
// whose text changed.
export async function saveProfile(values: Record<string, string>, by: string): Promise<string[]> {
  const changed: string[] = []
  for (const [key, value] of Object.entries(values)) {
    const { rowCount } = await query(
      `insert into public.wf_funding_profile (key, value, updated_by) values ($1, $2, $3)
       on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()
       where public.wf_funding_profile.value is distinct from excluded.value`,
      [key, value, by]
    )
    if (rowCount) changed.push(key)
  }
  return changed
}
