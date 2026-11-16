import type { Metadata } from "next"
import FundingView from "@/components/admin/views/FundingView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "Funding · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="funding.view" what="funding">
      <FundingView />
    </RequirePermission>
  )
}
