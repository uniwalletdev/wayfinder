// "Run now" on /admin/funding: starts the funding finder straight away
// instead of waiting for Monday (docs/funding.md). The finder is a GitHub
// Actions workflow (.github/workflows/funding-finder.yml); the button starts
// it through GITHUB_DISPATCH_TOKEN, the token the System page already uses to
// start a data refresh (src/lib/backoffice/pipeline.ts).
//
// Pure: no I/O, so the rules are unit-tested (scripts/lib-test/funding.test.mjs).

export const RUN_NOT_SET_UP =
  "To run it from here, add GITHUB_DISPATCH_TOKEN in Vercel: a GitHub token with Actions read and write on this repository (docs/funding.md)."

// One run at a time: a run takes several minutes, and a second press would
// start a second, duplicate search.
export const RUN_COOLDOWN_MINUTES = 15

export function cooldownLeft(lastRunIso: string | null, now: number): number {
  if (!lastRunIso) return 0
  const since = now - new Date(lastRunIso).getTime()
  if (!Number.isFinite(since) || since < 0) return 0
  return Math.max(0, Math.ceil(RUN_COOLDOWN_MINUTES - since / 60_000))
}

// Still running, as far as the page can tell: Run now was pressed in the last
// half hour and the finder has not reported back since.
export function stillRunning(lastStartedIso: string | null, lastReportIso: string | null, now: number): boolean {
  if (!lastStartedIso) return false
  const started = new Date(lastStartedIso).getTime()
  if (!Number.isFinite(started) || now - started > 30 * 60_000) return false
  return !lastReportIso || new Date(lastReportIso).getTime() < started
}

// What GitHub's refusal to start the workflow means for the person who pressed.
export function dispatchFailure(status: number | undefined): string {
  if (status === 401) return "GitHub refused GITHUB_DISPATCH_TOKEN: it has expired or was revoked. Make a new one and update it in Vercel."
  if (status === 403) return "GITHUB_DISPATCH_TOKEN cannot start workflows: give it Actions read and write on this repository."
  if (status === 404) return "GitHub cannot find the funding finder workflow on main, or the token cannot see this repository."
  if (status === 422) return "GitHub would not start the funding finder: check the workflow is on main."
  return "Could not start the finder. Try again in a few minutes."
}
