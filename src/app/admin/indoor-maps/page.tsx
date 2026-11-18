import type { Metadata } from "next"
import IndoorMapsView from "@/components/admin/views/IndoorMapsView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "Indoor maps · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="coverage.view" what="indoor maps">
      <IndoorMapsView />
    </RequirePermission>
  )
}
