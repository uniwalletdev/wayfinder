import type { Metadata } from "next"
import InfoPage from "@/components/InfoPage"
import UnsubscribeButton from "@/components/UnsubscribeButton"

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
  // The address carries this email's code: tell no other site.
  referrer: "no-referrer",
}

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ r?: string | string[] }> }) {
  const { r } = await searchParams
  return (
    <InfoPage eyebrow="Email" title="Unsubscribe" lead="Stop news and greetings from Findway. Emails about your hospital’s account, such as invoices, still arrive.">
      <UnsubscribeButton code={typeof r === "string" ? r : null} />
    </InfoPage>
  )
}
