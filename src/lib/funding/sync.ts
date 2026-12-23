import "server-only"
import { getJson, googleToken, type ServiceAccount } from "../backoffice/stores"
import { looksWrong, MAX_ROWS, readSheet, sameList, sheetIdFrom, sheetProblem } from "./applications"
import { claimSync, finishSync, listApplications, replaceApplications } from "./data"

// Keeps /admin/funding in step with the founder's tracker, a private Google
// Sheet shared with Findway's service account. docs/funding.md.
//
// Opening the page reads the sheet when the last check is over five minutes
// old, so there is no timer to run and nothing for the public to call. Needs
// FUNDING_SHEET_ID and PLAY_SERVICE_ACCOUNT_JSON (the App stores page's
// account). Without them the page still takes a CSV file.

const EVERY_SECONDS = 5 * 60

type Settings = { id: string; account: ServiceAccount }

function settings(): Settings | null {
  const id = sheetIdFrom(process.env.FUNDING_SHEET_ID)
  const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON?.trim()
  if (!id || !raw) return null
  try {
    const account = JSON.parse(raw) as ServiceAccount
    return account?.client_email && account.private_key ? { id, account } : null
  } catch {
    return null
  }
}

export function sheetConnected(): boolean {
  return settings() !== null
}

export type SyncResult = { ok: true; rows: number; before: number; changed: boolean } | { ok: false; reason: string }

// Reads the sheet and replaces the list if it differs. Whatever goes wrong
// with the sheet, the list already here stays.
export async function syncTracker(by: string): Promise<SyncResult> {
  const s = settings()
  if (!s) return { ok: false, reason: "No Google Sheet is connected. See docs/funding.md." }
  await claimSync(0)
  const stop = async (reason: string): Promise<SyncResult> => {
    await finishSync(reason)
    return { ok: false, reason }
  }

  let values: unknown
  try {
    const token = await googleToken(s.account, "https://www.googleapis.com/auth/spreadsheets.readonly")
    // No sheet name, so the first tab. One row over the limit, so a longer
    // sheet is refused rather than cut short.
    const range = encodeURIComponent(`A1:Z${MAX_ROWS + 2}`)
    const res = (await getJson(`https://sheets.googleapis.com/v4/spreadsheets/${s.id}/values/${range}?majorDimension=ROWS`, { headers: { Authorization: `Bearer ${token}` } })) as { values?: unknown }
    values = res.values
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.warn("Funding: could not read the tracker sheet:", message)
    return stop(sheetProblem(message, s.account.client_email))
  }

  const next = readSheet(values)
  if (!next.ok) return stop(next.reason)
  const have = (await listApplications()).rows
  if (looksWrong(have.length, next.rows.length)) return stop(`The sheet has ${next.rows.length} applications and the list here has ${have.length}, so nothing was changed. Check no rows were deleted by mistake.`)
  const changed = !sameList(have, next.rows)
  if (changed) await replaceApplications(next.rows, by)
  await finishSync(null)
  return { ok: true, rows: next.rows.length, before: have.length, changed }
}

// For opening the page: never fails, so the list always shows.
export async function syncIfDue(): Promise<void> {
  try {
    if (sheetConnected() && (await claimSync(EVERY_SECONDS))) await syncTracker("tracker-sync")
  } catch (err) {
    console.warn("Funding: the tracker check failed:", err instanceof Error ? err.message : err)
  }
}
