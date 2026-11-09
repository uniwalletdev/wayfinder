"use client"

import { useEffect } from "react"
import { reportOpen } from "@/lib/usage-client"

// One open of a page or of the app, for the back office's Growth page
// (src/lib/usage.ts says what is and is not sent).
export default function UsagePing() {
  useEffect(() => {
    reportOpen()
  }, [])
  return null
}
