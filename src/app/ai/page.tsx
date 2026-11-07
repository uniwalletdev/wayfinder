import type { Metadata } from "next"
import Link from "next/link"
import InfoPage from "@/components/InfoPage"
import { CHATGPT_APP_URL, MCP_PATH } from "@/lib/store-links"
import { siteUrl } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Findway in ChatGPT and Claude",
  description: "Ask ChatGPT or Claude where a ward, clinic or department is inside a hospital, and get a link to step-by-step directions from Findway.",
  alternates: { canonical: "/ai" },
}

// Where "Use in ChatGPT" on the home page leads: how to use Findway in
// ChatGPT and in Claude, and the address other AI apps connect to. It is also
// the documentation page Claude's connector directory links to.
export default function AiPage() {
  const mcp = new URL(MCP_PATH, siteUrl()).toString()
  return (
    <InfoPage
      eyebrow="Findway in ChatGPT and Claude"
      title="Ask your AI assistant the way"
      lead="Ask where a ward, clinic or department is inside a hospital. Findway answers with the building and floor, and a link to step-by-step directions."
    >
      <h2>Findway in ChatGPT</h2>
      {CHATGPT_APP_URL ? (
        <ol>
          <li>
            Open <a href={CHATGPT_APP_URL}>Findway in ChatGPT</a> and choose <strong>Connect</strong>. There is nothing to sign up for.
          </li>
          <li>
            Ask in your own words, for example &ldquo;Where is the X-ray department at St George&apos;s Hospital?&rdquo;. To be sure ChatGPT uses
            Findway, start with <strong>@Findway</strong>.
          </li>
          <li>Open the directions link it gives you to be guided from the entrance.</li>
        </ol>
      ) : (
        <>
          <p>
            Findway is on its way to ChatGPT&apos;s app directory. Once it is listed, search for <strong>Findway</strong> in ChatGPT&apos;s apps,
            choose Connect, and ask, for example, &ldquo;Where is the X-ray department at St George&apos;s Hospital?&rdquo;.
          </p>
          <p>
            Until then, you can add it yourself: in ChatGPT, open <strong>Settings → Apps → Advanced settings</strong>, turn on developer mode,
            and create an app with the address below and no sign-in.
          </p>
        </>
      )}

      <h2>Findway in Claude</h2>
      <ol>
        <li>
          In Claude, open <strong>Settings → Connectors</strong> and choose <strong>Add custom connector</strong>.
        </li>
        <li>
          Name it <strong>Findway</strong> and enter the address <code>{mcp}</code>. There is no sign-in.
        </li>
        <li>
          In a chat, turn Findway on from the tools menu and ask in your own words, for example &ldquo;Where is Kangaroo Ward at Great Ormond Street
          Hospital?&rdquo;.
        </li>
        <li>Open the directions link it gives you to be guided from the entrance.</li>
      </ol>
      <p>Once Findway is listed in Claude&apos;s connector directory, you can add it from there by searching for Findway instead.</p>

      <h2>Other AI apps</h2>
      <p>
        AI apps that connect to MCP servers can use Findway at <code>{mcp}</code>, with no sign-in. It only reads Findway&apos;s public maps.
      </p>

      <h2>What it knows</h2>
      <p>
        Where things are inside the hospitals Findway maps, and where every hospital in its directory is, with directions there. It gives
        directions only, never medical advice. In an emergency, call your local emergency number.
      </p>
      <p>
        Questions go to the form on the <Link href="/support#contact">Support</Link> page. What is sent when you ask is described under
        &ldquo;Findway in ChatGPT and other AI assistants&rdquo; on the <Link href="/privacy">Privacy</Link> page.
      </p>
    </InfoPage>
  )
}
