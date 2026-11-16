// "Run now" on /admin/funding: starts the funding finder straight away
// instead of waiting for Monday (docs/funding.md). The finder is a Claude
// Code routine; Anthropic's routine fire endpoint starts a run of it:
// https://platform.claude.com/docs/en/api/claude-code/routines-fire
//
// Two variables, both copied from the routine's API trigger at
// claude.ai/code/routines: FUNDING_RUN_URL (the fire URL it shows) and
// FUNDING_RUN_TOKEN (the token it generates, sk-ant-oat01-…). The token can
// only start this one routine; it reads nothing.
//
// Pure: no I/O, so the rules are unit-tested (scripts/lib-test/funding.test.mjs).

const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]{8,64}\/fire$/

export type RunProblem = "missing" | "bad_url" | "bad_token"

export type RunConfig = { ok: true; url: string; token: string } | { ok: false; problem: RunProblem }

export function runConfig(env: Record<string, string | undefined>): RunConfig {
  const url = (env.FUNDING_RUN_URL ?? "").trim()
  const token = (env.FUNDING_RUN_TOKEN ?? "").trim()
  if (!url && !token) return { ok: false, problem: "missing" }
  if (!FIRE_URL.test(url)) return { ok: false, problem: "bad_url" }
  if (!/^sk-ant-[A-Za-z0-9_-]{16,}$/.test(token)) return { ok: false, problem: "bad_token" }
  return { ok: true, url, token }
}

export const RUN_PROBLEMS: Record<RunProblem, string> = {
  missing: "To run it from here, add FUNDING_RUN_URL and FUNDING_RUN_TOKEN in Vercel (docs/funding.md).",
  bad_url: "FUNDING_RUN_URL in Vercel is not the routine's fire URL. Copy it again from the routine's API trigger.",
  bad_token: "FUNDING_RUN_TOKEN in Vercel is not a routine token (sk-ant-oat01-…). Copy it again from the routine's API trigger.",
}

// One run at a time: a run takes several minutes, and a second click would
// start a second, duplicate session (the endpoint has no idempotency key).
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

// The request that starts a run. `text` is passed to the run beside its saved
// instructions.
export function fireRequest(url: string, token: string, text: string): { url: string; init: RequestInit } {
  return {
    url,
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: text.slice(0, 2000) }),
    },
  }
}

// What a refusal from the fire endpoint means for the person who clicked.
export function fireFailure(status: number): string {
  if (status === 401) return "The routine refused the run key. Generate a new token on the routine's API trigger and update FUNDING_RUN_TOKEN in Vercel."
  if (status === 404) return "The routine was not found. Check FUNDING_RUN_URL in Vercel against the routine's API trigger."
  if (status === 400) return "The routine did not start. It may be paused: resume it at claude.ai/code/routines."
  if (status === 403) return "This Claude account cannot start routines from outside."
  if (status === 429) return "The finder has been started too often this hour. Try again later."
  return "Could not start the finder. Try again in a few minutes."
}
