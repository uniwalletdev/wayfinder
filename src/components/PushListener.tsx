"use client"

import { useEffect } from "react"
import { PUSH_IN_APP, refreshPush } from "@/lib/push-client"

// In the apps, for someone who turned notifications on: keeps the phone's
// token fresh, and opens the link of a notification they tap.
export default function PushListener() {
  useEffect(() => {
    if (!PUSH_IN_APP) return
    void refreshPush()
    const handle = import("@capacitor/push-notifications").then(({ PushNotifications }) =>
      PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
        const url = (notification.data as { url?: unknown } | undefined)?.url
        if (typeof url === "string" && url.startsWith("https://")) window.open(url, "_blank")
      }),
    )
    return () => void handle.then((h) => h.remove()).catch(() => {})
  }, [])
  return null
}
