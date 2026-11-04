import type { Metadata } from "next"
import SocialView from "@/components/admin/views/social/SocialView"
import RequirePermission from "@/components/admin/RequirePermission"

export const metadata: Metadata = { title: "Social posts · Back office" }

export default function Page() {
  return (
    <RequirePermission permission="social.view" what="social posts">
      <SocialView />
    </RequirePermission>
  )
}
