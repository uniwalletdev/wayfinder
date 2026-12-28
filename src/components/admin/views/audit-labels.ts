import { ROLE_LABELS, type RoleOrNone } from "@/lib/backoffice/roles"

// One readable line per back office change.
export function actionLabel(action: string, detail: Record<string, unknown> = {}): string {
  const s = (k: string) => (typeof detail[k] === "string" ? (detail[k] as string) : "")
  const role = (k: string) => ROLE_LABELS[(s(k) || "none") as RoleOrNone] ?? s(k)
  if (action === "social.settings") return `Social publishing set to ${s("to")}${Array.isArray(detail.platforms) ? ` (${(detail.platforms as string[]).join(", ")})` : ""}`
  if (action === "social.delete") return `Social post “${s("post")}” deleted`
  if (action === "social.clear") return `Social week of ${s("week")} cleared: ${String(detail.deleted ?? 0)} post(s) deleted, ${String(detail.kept ?? 0)} kept`
  if (action === "social.post_now") {
    const sent = Array.isArray(detail.sent) ? (detail.sent as string[]) : []
    const bad = Array.isArray(detail.failed) ? (detail.failed as string[]) : []
    return `Social post “${s("post")}” posted now${sent.length ? ` to ${sent.join(", ")}` : ""}${bad.length ? `; failed on ${bad.join(", ")}` : ""}`
  }
  if (action.startsWith("social.") && action !== "social.generate") {
    const what: Record<string, string> = { approve: "approved", reject: "rejected", reopen: "reopened", published: "marked published", captions: "captions edited", notes: "notes edited" }
    const done = action.slice(7).split("+").map((a) => what[a] ?? a).join(", ")
    return `Social post “${s("post")}” ${done}`
  }
  if (action.startsWith("message.")) {
    const what: Record<string, string> = { create: "drafted", update: "edited", delete: "deleted", test: "sent as a test", approve: "approved to go out", cancel: "stopped" }
    return `${s("channel") === "push" ? "Notification" : s("channel") === "banner" ? "Banner" : "Email"} “${s("title")}” ${what[action.slice(8)] ?? action.slice(8)}`
  }
  switch (action) {
    case "venue.update": {
      const parts = [] as string[]
      if (s("visibility")) parts.push(`made ${s("visibility")}`)
      if (typeof detail.verified === "boolean") parts.push(detail.verified ? "verified" : "unverified")
      return `Venue “${s("name")}” ${parts.join(" and ") || "updated"}`
    }
    case "social.generate":
      return `Social drafts started for the week of ${s("week")}${detail.ai ? " (captions by Claude)" : ""}`
    case "venue.delete":
      return `Venue “${s("name")}” deleted`
    case "inbox.resolve":
      return detail.kind === "report" ? `Report about “${s("name")}” dismissed` : "Support message marked done"
    case "inbox.reopen":
      return detail.kind === "report" ? `Report about “${s("name")}” reopened` : "Support message reopened"
    case "publisher.block":
      return `Publisher of “${s("name")}” blocked from sharing places`
    case "publisher.unblock":
      return s("name") ? `Publisher of “${s("name")}” unblocked` : "A publisher unblocked"
    case "search.resolve":
      return `Search “${s("query")}” marked resolved`
    case "search.reopen":
      return `Search “${s("query")}” reopened`
    case "user.role":
      return `${s("email") || "An account"}: ${role("from")} → ${role("to")}`
    case "user.ban":
      return `${s("email") || "An account"} banned`
    case "user.unban":
      return `${s("email") || "An account"} unbanned`
    case "user.delete":
      return `${s("email") || "An account"} deleted`
    case "data.purge_signals":
      return `Navigation signals older than ${String(detail.olderThanDays ?? "?")} days deleted (${String(detail.deleted ?? 0)})`
    case "customers.approve":
      return `Sign-up for “${s("name")}” approved (${s("email")})`
    case "customers.reject":
      return `Sign-up for “${s("name")}” turned down (${s("email")})`
    case "funding.profile":
      return `Funding facts updated (${Array.isArray(detail.fields) ? detail.fields.length : 0} answer(s))`
    case "funding.applications":
      return `Funding applications loaded: ${String(detail.rows ?? 0)} rows`
    case "funding.outreach_sync":
      return `Funding applications synced from the sheet: ${String(detail.changed ?? 0)} of ${String(detail.rows ?? 0)} row(s) changed`
    case "funding.status":
      return `Funding: “${s("name")}” marked ${s("label") || s("status")}`
    case "funding.answers":
      return `Funding: answers written for “${s("name")}”'s form`
    case "funding.run":
      return "Funding finder started with Run now"
    case "funding.finder_run":
      return `Funding finder ran: ${String(detail.added ?? 0)} added, ${String(detail.skipped ?? 0)} already listed`
    case "billing.status":
      return `Listing ${s("from")} → ${s("to")} (Stripe: ${s("event")})`
    case "billing.dispute":
      return `Payment disputed by “${s("name")}”: respond in Stripe`
    case "billing.fraud_warning":
      return `Early fraud warning on a payment from “${s("name")}”: check it in Stripe`
    case "billing.refund":
      return `Payment refunded to “${s("name")}”`
    case "billing.email":
      return `Billing email for “${s("name")}” changed to ${s("email")}`
    case "map.edit.add":
      return `${s("org") || "A hospital"} added ${String(detail.count ?? "")} place(s) to “${s("name")}”`
    case "map.edit.change":
      return `${s("org") || "A hospital"} changed “${s("from")}”${s("to") && s("to") !== s("from") ? ` to “${s("to")}”` : ""}${detail.moved ? " and moved it" : ""} on “${s("name")}”`
    case "map.edit.remove":
      return `${s("org") || "A hospital"} took “${s("from")}” off “${s("name")}”`
    case "map.edit.plan":
      return `${s("org") || "A hospital"} uploaded a floor plan (${s("label")}) for “${s("name")}”`
    case "map.edit.plan_removed":
      return `${s("org") || "A hospital"} removed a floor plan from “${s("name")}”`
    case "map.edit.trails":
      return `${s("org") || "A hospital"} added ${String(detail.count ?? "")} walked route(s) to “${s("name")}”`
    case "map.undo":
      return `Undid a map change on “${s("name")}”${s("what") ? `: ${s("what")}` : ""}`
    case "map.undo_all":
      return `Undid all ${String(detail.count ?? "")} map changes on “${s("name")}”`
    case "learning.rebuild":
      return `Map learning run with Learn now: ${String(detail.suggestions ?? 0)} to review from ${String(detail.venues ?? 0)} hospital(s)`
    case "learning.approved":
      return `Map learning: approved “${s("suggestion")}”`
    case "learning.rejected":
      return `Map learning: dismissed “${s("suggestion")}”`
    case "learning.undo":
      return "Map learning: an approval taken off the map"
    case "data.refresh":
      return `Data refresh started for ${s("countries")}`
    case "photomaps.read":
      return `Map photo read: ${String(detail.places ?? 0)} new place(s), lined up by ${String(detail.anchors ?? 0)} on the map${detail.status === "placed" ? "" : " (not placed)"}`
    case "photomaps.place":
      return `Map photo placed by hand: ${String(detail.places ?? 0)} new place(s)`
    case "photomaps.approved":
      return `Map photo approved: ${String(detail.places ?? 0)} place(s) added${detail.updated ? `, ${String(detail.updated)} updated` : ""}`
    case "photomaps.rejected":
      return "Map photo rejected"
    case "photomaps.takeoff":
      return "Map photo taken off the map"
    case "photomaps.reopen":
      return "Map photo reopened, to place it again"
    case "session.sign_in":
      return "Signed in with the owner password"
    case "session.sign_out":
      return "Signed out"
    default:
      return action
  }
}

export const ACTION_GROUPS = [
  { value: "", label: "All changes" },
  { value: "venue.", label: "Venues" },
  { value: "search.", label: "Searches" },
  { value: "inbox.", label: "Inbox" },
  { value: "publisher.", label: "Blocked publishers" },
  { value: "customers.", label: "Hospital sign-ups" },
  { value: "billing.", label: "Payments" },
  { value: "map.", label: "Hospital map edits" },
  { value: "user.", label: "Accounts" },
  { value: "data.", label: "Data" },
]
