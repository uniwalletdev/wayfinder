// The counts behind the back office's "From AI assistants": visits that came
// from ChatGPT, Claude and the rest (on the website or in the app), and the
// questions Findway's MCP server answered for them, per day. Only the
// assistant, the kind and the day; kept for 400 days.

import { query } from "./db"
import { ASSISTANTS, type AiKind, type Assistant } from "./ai-visits"

export async function recordAiCount(assistant: Assistant, kind: AiKind, n = 1): Promise<void> {
  if (n < 1) return
  await query(
    `insert into public.ai_counts (day, assistant, kind, count) values (current_date, $1, $2, $3)
     on conflict (day, assistant, kind) do update set count = public.ai_counts.count + excluded.count`,
    [assistant, kind, n],
  )
  if (Math.random() < 0.01) await query("delete from public.ai_counts where day < current_date - 400")
}

export interface AiSummary {
  // Visits that came from an assistant, on the website and in the app.
  visits: number
  appVisits: number
  // Questions Findway answered for an assistant (tool calls).
  questions: number
  byAssistant: { assistant: Assistant; visits: number; questions: number }[]
}

// The last `days` days, or the days from `from` to `to`, both included.
export async function aiSummary(range: number | { from: string; to: string } = 30): Promise<AiSummary> {
  const { rows } =
    typeof range === "number"
      ? await query<{ assistant: string; kind: string; n: number }>(
          `select assistant, kind, sum(count)::int as n from public.ai_counts
           where day > current_date - $1::int group by assistant, kind`,
          [range],
        )
      : await query<{ assistant: string; kind: string; n: number }>(
          `select assistant, kind, sum(count)::int as n from public.ai_counts
           where day between $1::date and $2::date group by assistant, kind`,
          [range.from, range.to],
        )
  const per = new Map<Assistant, { visits: number; questions: number }>()
  let visits = 0
  let appVisits = 0
  let questions = 0
  for (const r of rows) {
    const a = (ASSISTANTS as readonly string[]).includes(r.assistant) ? (r.assistant as Assistant) : "other"
    const e = per.get(a) ?? { visits: 0, questions: 0 }
    if (r.kind.startsWith("visit-")) {
      e.visits += r.n
      visits += r.n
      if (r.kind === "visit-app") appVisits += r.n
    } else {
      e.questions += r.n
      questions += r.n
    }
    per.set(a, e)
  }
  const byAssistant = [...per.entries()]
    .map(([assistant, e]) => ({ assistant, ...e }))
    .sort((x, y) => y.visits + y.questions - (x.visits + x.questions))
  return { visits, appVisits, questions, byAssistant }
}
