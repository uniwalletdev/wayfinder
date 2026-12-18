import type { Metadata } from "next"
import Link from "next/link"
import InfoPage from "@/components/InfoPage"
import { APP_STORE_URL, CHATGPT_APP_URL, DEMO_POSTER_PATH, DEMO_VIDEO_PATH, MCP_PATH, SIRI_SHORTCUT_URL } from "@/lib/store-links"
import { siteUrl } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Findway in ChatGPT and Claude",
  description: "Ask ChatGPT or Claude where a ward, clinic or department is inside a hospital, and get a link to step-by-step directions from Findway.",
  alternates: { canonical: "/ai" },
}

// Where "Use in ChatGPT" and "Use in Claude" on the home page lead: how to use Findway in
// ChatGPT and in Claude, and the address other AI apps connect to. It is also
// the documentation page Claude's connector directory links to.
export default function AiPage() {
  const mcp = new URL(MCP_PATH, siteUrl()).toString()
  const demo = new URL(DEMO_VIDEO_PATH, siteUrl()).toString()
  const poster = new URL(DEMO_POSTER_PATH, siteUrl()).toString()
  return (
    <InfoPage
      eyebrow="Findway in ChatGPT and Claude"
      title="Ask your AI assistant the way"
      lead="Ask where a ward, clinic or department is inside a hospital. Findway answers with the building and floor, and a link to step-by-step directions."
    >
      <h2 id="demo">See it working</h2>
      <p>A question in ChatGPT, the answer with the building and floor, and the directions opening on Findway&apos;s map, in 90 seconds.</p>
      <video
        src={demo}
        poster={poster}
        width={384}
        height={832}
        controls
        playsInline
        preload="metadata"
        aria-label="Findway in ChatGPT: asking where Kangaroo Ward is at Great Ormond Street Hospital, then following the directions on the map"
        className="mx-auto my-6 block aspect-[384/832] h-auto w-full max-w-[300px] rounded-[22px] border border-wf-border bg-wf-surface shadow-[0_10px_30px_rgba(11,27,46,0.12)]"
      />

      <h2 id="chatgpt">Findway in ChatGPT</h2>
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
            Findway is with OpenAI for review for ChatGPT&apos;s app directory. Once it is listed, search for <strong>Findway</strong> in
            ChatGPT&apos;s apps, choose Connect, and ask, for example, &ldquo;Where is the X-ray department at St George&apos;s Hospital?&rdquo;.
          </p>
          <p>
            Until then, you can add it yourself: in ChatGPT, open <strong>Settings → Apps → Advanced settings</strong>, turn on developer mode,
            and create an app with the address <code>{mcp}</code> and no sign-in.
          </p>
        </>
      )}

      <h2 id="claude">Findway in Claude</h2>
      <p>Findway is in Claude&apos;s connector directory, on the web, desktop and mobile apps.</p>
      <ol>
        <li>
          Open <a href="https://claude.ai/customize/connectors">Claude&apos;s connectors</a> (in the apps: <strong>Settings → Connectors</strong>), choose{" "}
          <strong>Browse connectors</strong>, search for <strong>Findway</strong> and choose <strong>Connect</strong>. There is no sign-in.
        </li>
        <li>
          In a chat, ask in your own words, for example &ldquo;Where is Kangaroo Ward at Great Ormond Street Hospital?&rdquo;. If Claude doesn&apos;t
          use Findway, turn it on from the tools menu.
        </li>
        <li>Open the directions link it gives you to be guided from the entrance.</li>
      </ol>
      <p>
        On a Team or Enterprise plan, an Owner adds Findway for the organisation first. You can also add it by hand: <strong>Add custom
        connector</strong>, named Findway, with the address <code>{mcp}</code>.
      </p>

      <h2 id="siri">Findway with Siri</h2>
      <p>
        With the Findway app on an iPhone (iOS 16 or later), say &ldquo;Hey Siri, Findway find a ward&rdquo;. Siri asks which ward, clinic
        or department and which hospital, says where it is, and opens the step-by-step directions. Siri also knows every hospital Findway
        has mapped and the places people look for, so these work too:
      </p>
      <ul>
        <li>&ldquo;Findway, Great Ormond Street&rdquo; (Siri asks which ward)</li>
        <li>&ldquo;Findway, find the pharmacy&rdquo; (Siri asks which hospital)</li>
        <li>&ldquo;Findway, I&apos;m lost&rdquo;, &ldquo;Findway, where is my appointment&rdquo;, &ldquo;Directions with Findway&rdquo;</li>
      </ul>
      <p>
        {APP_STORE_URL ? <><a href={APP_STORE_URL}>Get the Findway app</a>, open it once, and Siri knows it. </> : null}
        {SIRI_SHORTCUT_URL ? (
          <>
            No app? <a href={SIRI_SHORTCUT_URL}>Add Findway to Siri</a> as a shortcut, then say &ldquo;Hey Siri, Findway&rdquo;.
          </>
        ) : null}
      </p>

      <h2 id="grok">Findway in Grok</h2>
      <ol>
        <li>
          Open <a href="https://grok.com/connectors">grok.com/connectors</a>, choose <strong>New Connector</strong>, then <strong>Custom</strong>.
          Custom connectors come with Grok&apos;s paid plans.
        </li>
        <li>
          Enter the address <code>{mcp}</code>. There is no sign-in.
        </li>
        <li>Ask in your own words, for example &ldquo;Where is X-ray at St Thomas&apos; Hospital?&rdquo;, and open the directions link it gives you.</li>
      </ol>

      <h2 id="copilot">Findway in Microsoft 365 Copilot</h2>
      <p>
        Coming for hospital and NHS staff: Findway as an agent in Microsoft 365 Copilot at work, in Teams, Outlook and Copilot chat, so staff
        can tell patients where to go and send them the directions link. Once it is in Microsoft&apos;s Agent Store, your organisation&apos;s
        IT team turns it on.
      </p>

      <h2>Other AI apps</h2>
      <p>
        AI apps that connect to MCP servers (Perplexity, Mistral&apos;s Le Chat and others) can use Findway at <code>{mcp}</code>, with no
        sign-in. It only reads Findway&apos;s public maps.
      </p>

      <h2>What it knows</h2>
      <p>
        Where things are inside the hospitals Findway maps, and where every hospital in its directory is, with directions there. It gives
        directions only, never medical advice. In an emergency, call your local emergency number.
      </p>
      <p>
        Questions go to the form on the <Link href="/support#contact">Support</Link> page. What is sent when you ask is described under
        &ldquo;Findway in ChatGPT, Claude and other AI assistants&rdquo; on the <Link href="/privacy">Privacy</Link> page.
      </p>
    </InfoPage>
  )
}
