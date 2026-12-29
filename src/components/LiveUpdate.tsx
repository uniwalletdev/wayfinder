"use client"
// Starts the apps' over-the-air update check once (src/lib/live-update.ts).
// Renders nothing; does nothing on the website.
import { useEffect } from "react"
import { runLiveUpdate } from "@/lib/live-update"

export default function LiveUpdate() {
  useEffect(() => {
    void runLiveUpdate()
  }, [])
  return null
}
