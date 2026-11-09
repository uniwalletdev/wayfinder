// Writing the usage counts (src/lib/usage.ts) to the database.

import { createHash, randomBytes } from "node:crypto"
import { query } from "./db"
import type { UsageReport } from "./usage"

async function add(day: string, surface: string, metric: string, country: string, n = 1) {
  await query(
    `insert into public.usage_counts (day, surface, metric, country, count) values ($1, $2, $3, $4, $5)
     on conflict (day, surface, metric, country) do update set count = public.usage_counts.count + excluded.count`,
    [day, surface, metric, country, n],
  )
}

export async function recordUsage(r: UsageReport, ctx: { day: string; country: string }): Promise<void> {
  for (const [metric, n] of Object.entries(r.events ?? {})) await add(ctx.day, r.surface, metric, ctx.country, n as number)
  const a = r.active
  if (a) {
    if (a.day) await add(ctx.day, r.surface, "active_day", ctx.country)
    if (a.week) await add(ctx.day, r.surface, "active_week", ctx.country)
    if (a.month) await add(ctx.day, r.surface, "active_month", ctx.country)
    if (a.new) await add(ctx.day, r.surface, "new_user", ctx.country)
    if (a.week) {
      await query(
        `insert into public.usage_cohorts (week, surface, cohort, count) values (date_trunc('week', $1::date)::date, $2, $3, 1)
         on conflict (week, surface, cohort) do update set count = public.usage_cohorts.count + 1`,
        [ctx.day, r.surface, a.cohort],
      )
    }
  }
  if (Math.random() < 0.01) await query("delete from public.usage_counts where day < current_date - 400")
}

// One website visitor a day: the first page view from an address and browser
// today counts; the code cannot be traced back, and today's salt is deleted
// with the codes the day after tomorrow.
export async function recordWebVisitor(day: string, ip: string, userAgent: string, country: string): Promise<void> {
  let salt = (await query<{ salt: string }>("select salt from public.web_visitor_salts where day = $1", [day])).rows[0]?.salt
  if (!salt) {
    await query("insert into public.web_visitor_salts (day, salt) values ($1, $2) on conflict (day) do nothing", [day, randomBytes(16).toString("hex")])
    salt = (await query<{ salt: string }>("select salt from public.web_visitor_salts where day = $1", [day])).rows[0].salt
    await query("delete from public.web_visitor_salts where day < $1::date - 1", [day])
    await query("delete from public.web_visitors where day < $1::date - 1", [day])
  }
  const code = createHash("sha256").update(`${salt}|${ip}|${userAgent}`).digest("hex").slice(0, 32)
  const inserted = await query("insert into public.web_visitors (day, code) values ($1, $2) on conflict do nothing", [day, code])
  if (inserted.rowCount) await add(day, "web", "web_visitor", country)
}
