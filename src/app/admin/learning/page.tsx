import type { Metadata } from "next"
import LearningView from "@/components/admin/views/LearningView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "Map learning · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="learning.view" what="map learning">
      <LearningView />
    </RequirePermission>
  )
}
