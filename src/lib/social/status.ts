// How a social post moves through review. Pure, so the back office's buttons,
// its API and the tests agree.
//
//   needs-review ─approve→ approved ─published→ published
//        │  ↑                 │
//     reject  └──reopen───────┘  (and from rejected)
//        ↓
//     rejected
//
// A blocked post (it breaks a rule in checks.ts) cannot be approved until its
// words are changed; editing a caption re-runs the checks and sends an
// approved post back for review, since what was approved is not what will go
// out.

export const POST_STATUSES = ["needs-review", "blocked", "approved", "rejected", "published"] as const
export type PostStatus = (typeof POST_STATUSES)[number]

export const ACTIONS = ["approve", "reject", "reopen", "published"] as const
export type PostAction = (typeof ACTIONS)[number]

export const isAction = (s: unknown): s is PostAction => typeof s === "string" && (ACTIONS as readonly string[]).includes(s)

export type Transition = { status: PostStatus } | { error: string }

export function applyAction(current: PostStatus, action: PostAction, blocked: boolean): Transition {
  switch (action) {
    case "approve":
      if (blocked) return { error: "blocked" }
      if (current === "needs-review") return { status: "approved" }
      return { error: "not_reviewable" }
    case "reject":
      if (current === "needs-review" || current === "blocked" || current === "approved") return { status: "rejected" }
      return { error: "not_reviewable" }
    case "reopen":
      if (current === "approved" || current === "rejected") return { status: blocked ? "blocked" : "needs-review" }
      return { error: "not_decided" }
    case "published":
      if (current === "approved") return { status: "published" }
      return { error: "not_approved" }
  }
}

// After the captions change: blocked or back to review, unless the post is
// already out or set aside.
export function afterEdit(current: PostStatus, blocked: boolean): PostStatus {
  if (current === "published" || current === "rejected") return current
  return blocked ? "blocked" : "needs-review"
}

// Posts the generator may replace when the same week is drafted again.
export const replaceable = (s: PostStatus) => s === "needs-review" || s === "blocked"
