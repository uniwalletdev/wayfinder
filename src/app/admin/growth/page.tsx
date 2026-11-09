import type { Metadata } from "next"
import GrowthView from "@/components/admin/views/GrowthView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "Growth · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="growth.view" what="the growth page">
      <GrowthView />
    </RequirePermission>
  )
}
