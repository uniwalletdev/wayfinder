import type { Metadata } from "next"
import MessagesView from "@/components/admin/views/MessagesView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "Messages · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="messages.view" what="messages">
      <MessagesView />
    </RequirePermission>
  )
}
