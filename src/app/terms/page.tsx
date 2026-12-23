import type { Metadata } from "next"
import Link from "next/link"
import InfoPage from "@/components/InfoPage"

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "The terms for using Findway's website, apps and AI assistant tools, and what may and may not be done with its maps.",
  alternates: { canonical: "/terms" },
}

// Plain-language terms for using Findway, chiefly so that copying the maps in
// bulk is plainly not permitted (LICENSE says the same of the repository).
// A starting point written from how the product works, not legal advice: it
// should be reviewed by a solicitor before being relied on.
export default function TermsPage() {
  return (
    <InfoPage
      eyebrow="Terms"
      title="Terms of Use"
      lead="The terms for using Findway's website, apps and AI assistant tools. By using Findway you agree to them."
      updated="December 2026"
    >
      <h2>Who we are</h2>
      <p>
        Findway is provided by Universal Wallet Ltd (&ldquo;we&rdquo;, &ldquo;us&rdquo;), a company registered in England and Wales (company number{" "}
        <a href="https://find-and-update.company-information.service.gov.uk/company/16695347">16695347</a>), registered office 128 City Road, London
        EC1V 2NX. Findway is our product and brand. It covers the website at findway.ai, the Findway apps for iPhone and Android, and Findway in
        ChatGPT, Claude and other AI assistants (together, &ldquo;Findway&rdquo;).
      </p>

      <h2>Using Findway</h2>
      <p>
        You may use Findway, free of charge, to find your way to and around hospitals for yourself, for someone you are helping, or as part of your
        work at a hospital. You may share links to places and directions with anyone.
      </p>

      <h2>Our maps and data</h2>
      <p>
        The maps, floor plans, places, routes and other data in Findway, and the software and designs that present them, belong to Universal Wallet
        Ltd or to the people who license them to us. Using Findway does not give you any ownership of them or any right to reuse them beyond the
        use described above.
      </p>
      <p>Without our written permission, you must not:</p>
      <ul>
        <li>copy, download, scrape, crawl or extract Findway&apos;s maps, floor plans, places or routes in bulk, whether by hand or by automated means;</li>
        <li>use them to build, improve or train another map, dataset, product, service or AI model;</li>
        <li>republish, sell or license them, or present them as your own;</li>
        <li>
          get around the limits on how often Findway can be asked for data, for example by spreading requests across many addresses or accounts;
        </li>
        <li>interfere with Findway, its servers or other people&apos;s use of it.</li>
      </ul>
      <p>
        Search engines may index our public pages in the ordinary way. To use Findway&apos;s data in a product of your own, or to map a hospital
        with us, <Link href="/support#contact">get in touch</Link>.
      </p>

      <h2>Other people&apos;s material</h2>
      <p>
        Some of what Findway shows comes from others, and keeps its owners&apos; terms. Street and building data from OpenStreetMap is
        &copy; OpenStreetMap contributors, available under the{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          Open Database Licence
        </a>
        . Hospital maps published by hospitals and NHS trusts remain theirs. Street maps are provided by Mapbox under its terms.
      </p>

      <h2>YouTube</h2>
      <p>
        Findway&apos;s staff back office uses YouTube API Services to upload Findway&apos;s own videos to its YouTube channel. By using that feature
        you agree to be bound by the{" "}
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">
          YouTube Terms of Service
        </a>
        . What it does with YouTube data is described on the <Link href="/privacy#youtube">Privacy</Link> page.
      </p>

      <h2>Places you publish</h2>
      <p>
        If you publish a place or a map in Findway, you confirm that you are entitled to, and you let us show, store, adapt and share it as part of
        Findway. You must follow the rules for shared places on the <Link href="/support">Support</Link> page. We may remove anything that breaks
        them.
      </p>

      <h2>Directions, not advice</h2>
      <p>
        Findway helps you find your way. It does not give medical advice. Maps can be out of date, buildings change and routes can be closed, so
        follow the hospital&apos;s signs and staff on the day, and in an emergency call 999 or go to the nearest emergency department. We work to keep
        Findway accurate and available, but we cannot promise that it always will be.
      </p>

      <h2>Liability</h2>
      <p>
        Findway is provided free and &ldquo;as is&rdquo;. As far as the law allows, we are not liable for any loss arising from using it or from not
        being able to use it, including being late or going to the wrong place. Nothing in these terms limits liability that cannot be limited by
        law, such as for death or personal injury caused by negligence.
      </p>

      <h2>Your privacy</h2>
      <p>
        What Findway does with your data is described on the <Link href="/privacy">Privacy</Link> page.
      </p>

      <h2>Changes and law</h2>
      <p>
        We may update these terms; the date at the top shows when they last changed, and using Findway after a change means you accept it. If we
        stop you using Findway for breaking these terms, the parts about our maps and data still apply. These terms are governed by the law of
        England and Wales, and its courts deal with any dispute.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms, or requests for permission, go to the form on the <Link href="/support#contact">Support</Link> page.
      </p>
    </InfoPage>
  )
}
