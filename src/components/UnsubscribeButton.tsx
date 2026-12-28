"use client"

import { useState } from "react"
import { Check, Loader2 } from "lucide-react"

export default function UnsubscribeButton({ code }: { code: string | null }) {
  const [state, setState] = useState<"idle" | "working" | "done" | "bad" | "failed">("idle")
  if (!code) return <p>Open the Unsubscribe link in an email from Findway. A test email has a link to this page but nothing to unsubscribe.</p>
  if (state === "done")
    return (
      <p className="flex items-start gap-2" role="status">
        <Check size={18} className="mt-1 flex-shrink-0 text-wf-green" aria-hidden="true" /> Done. You will not get news or greetings from Findway again.
      </p>
    )
  const stop = async () => {
    setState("working")
    try {
      const res = await fetch(`/api/messages/unsubscribe?r=${encodeURIComponent(code)}`, { method: "POST" })
      setState(res.ok ? "done" : res.status === 400 || res.status === 404 ? "bad" : "failed")
    } catch {
      setState("failed")
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={stop}
        disabled={state === "working"}
        className="flex items-center gap-2 rounded-2xl bg-wf-primary px-5 py-3 text-[15px] font-semibold text-white disabled:opacity-60"
      >
        {state === "working" && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Unsubscribe
      </button>
      {state === "bad" && <p role="alert">This link is not complete or is too old. Open the one in your latest email from Findway, or write to us from the Support page.</p>}
      {state === "failed" && <p role="alert">That didn’t work. Check your connection and try again.</p>}
    </>
  )
}
