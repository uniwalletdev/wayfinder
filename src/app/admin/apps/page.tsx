import type { Metadata } from "next"
import AppStoresView from "@/components/admin/views/AppStoresView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "App stores · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="apps.view" what="the app stores page">
      <AppStoresView />
    </RequirePermission>
  )
}
