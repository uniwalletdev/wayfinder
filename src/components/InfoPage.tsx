import Link from "next/link"
import { Navigation, ArrowLeft } from "lucide-react"
import type { ReactNode } from "react"
import { IS_APP_SHELL } from "@/lib/app-shell"
import { COMPANY, COMPANY_LINE } from "@/lib/company"

// Shared frame for the reading pages (accessibility statement, privacy
// summary, coverage): the brand row, a title block, and a measure of prose
// that matches the landing page's type and colour. `wide` gives the body the
// width of a grid of cards rather than a column of reading; `back` replaces
// the link home with one to the page above (a hospital's page leads back to
// the list of hospitals).
export default function InfoPage({
  eyebrow,
  title,
  lead,
  updated,
  wide,
  back = { href: "/", label: "Home" },
  children,
}: {
  eyebrow: string
  title: string
  lead: string
  updated?: string
  wide?: boolean
  back?: { href: string; label: string }
  children: ReactNode
}) {
  return (
    <main
      // Scrolls itself rather than the page: the iOS app turns page scrolling
      // off (capacitor.config.ts, so the map never rubber-bands), and a page
      // that relied on it froze with its footer, and the data-deletion button,
      // out of reach.
      className="h-dvh overflow-y-auto overscroll-contain bg-white"
    >
      <nav className="flex items-center justify-between gap-4 border-b border-wf-border-faint px-6 py-5 sm:px-10 lg:px-16 xl:px-24">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Findway home">
          <span className="flex h-[30px] w-[30px] items-center justify-center rounded-[10px] bg-gradient-to-br from-wf-primary to-wf-teal">
            <Navigation size={15} className="text-white" aria-hidden="true" />
          </span>
          <span className="font-display text-lg font-bold text-wf-ink">Findway</span>
        </Link>
        <Link
          href="/navigate"
          className="flex items-center gap-2 rounded-full bg-wf-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(10,93,194,0.3)]"
        >
          Open the map
        </Link>
      </nav>

      <article className={`mx-auto ${wide ? "max-w-[1080px]" : "max-w-[720px]"} px-6 pb-24 pt-12 sm:px-10`}>
        <Link href={back.href} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-wf-muted hover:text-wf-primary">
          <ArrowLeft size={14} aria-hidden="true" /> {back.label}
        </Link>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.1em] text-wf-primary">{eyebrow}</p>
        <h1 className="mt-2 font-display text-[34px] font-bold leading-[1.1] -tracking-[0.8px] text-wf-ink sm:text-[40px]">{title}</h1>
        <p className="mt-4 max-w-[680px] text-[17px] leading-relaxed text-wf-muted">{lead}</p>
        {updated && <p className="mt-3 text-[13px] text-wf-faint">Last updated {updated}</p>}
        <div className="wf-prose mt-10">{children}</div>
      </article>

      <footer className="flex flex-col items-center justify-between gap-4 border-t border-wf-border-faint px-6 py-7 text-[13.5px] text-wf-muted sm:flex-row sm:px-10 lg:px-16 xl:px-24">
        <span title={COMPANY_LINE}>
          © 2026 {COMPANY.legalName} · Company no. {COMPANY.number}
        </span>
        <div className="flex items-center gap-6">
          {/* The hospitals' pages are on the website only. */}
          {!IS_APP_SHELL && <Link href="/for-hospitals" className="hover:text-wf-primary">For hospitals</Link>}
          <Link href="/support" className="hover:text-wf-primary">Support</Link>
          <Link href="/privacy" className="hover:text-wf-primary">Privacy</Link>
          <Link href="/terms" className="hover:text-wf-primary">Terms</Link>
          <Link href="/accessibility" className="hover:text-wf-primary">Accessibility</Link>
        </div>
      </footer>
    </main>
  )
}
