import type { Metadata } from "next"
import PhotoMapsView from "@/components/admin/views/PhotoMapsView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "Map photos · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="photomaps.view" what="map photos">
      <PhotoMapsView />
    </RequirePermission>
  )
}
