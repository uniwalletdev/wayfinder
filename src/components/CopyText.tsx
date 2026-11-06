"use client"

import { useState } from "react"

// A short piece of text, such as an address, with a Copy button beside it.
export default function CopyText({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const shown = text.replace(/^https?:\/\//, "")
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <code className="font-mono text-white">{shown}</code>
      <button
        type="button"
        aria-label={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          } catch {
            // Clipboard blocked: the address is on screen to copy by hand.
          }
        }}
        className="font-semibold text-wf-route-cyan hover:underline"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  )
}
