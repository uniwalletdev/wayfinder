import Link from "next/link"
import QRCode from "qrcode"
import { Smartphone, MonitorSmartphone, Sparkles, ArrowRight, PlayCircle } from "lucide-react"
import { AppStoreBadge, GooglePlayBadge } from "./StoreBadges"
import CopyText from "./CopyText"
import { APP_STORE_URL, CHATGPT_APP_URL, MCP_PATH, PLAY_STORE_URL } from "@/lib/store-links"
import { siteUrl } from "@/lib/site-url"

// The home page's "Get Findway" section: the iPhone and Android apps, each
// with its store badge and, on a computer, a QR code to scan with a phone; and
// Findway in ChatGPT and Claude, with the MCP address other AI apps connect to. Rendered
// on the server, so the QR codes are plain SVG in the page.

async function qr(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 0, color: { dark: "#0B1B2E", light: "#0000" } })
}

export default async function GetFindway() {
  const [appQr, playQr] = await Promise.all([APP_STORE_URL ? qr(APP_STORE_URL) : Promise.resolve(""), qr(PLAY_STORE_URL)])
  const mcp = new URL(MCP_PATH, siteUrl()).toString()
  const card = "flex flex-col gap-4 rounded-[24px] border border-wf-border bg-white p-7 shadow-[0_10px_30px_rgba(11,27,46,0.06)]"
  const scan = (svg: string, label: string) =>
    svg ? (
      <div className="mt-1 hidden items-center gap-3.5 lg:flex">
        <div
          className="h-24 w-24 flex-shrink-0 rounded-[14px] border border-wf-border bg-white p-2 [&>svg]:h-full [&>svg]:w-full"
          role="img"
          aria-label={`QR code for ${label}`}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <span className="text-[13.5px] leading-snug text-wf-muted">Scan with your phone&apos;s camera to install</span>
      </div>
    ) : null

  return (
    <section id="get-findway" className="scroll-mt-6 bg-gradient-to-b from-wf-surface-2 to-white px-6 py-[88px] sm:px-10 lg:px-16 xl:px-24">
      <div className="mx-auto max-w-[1180px]">
        <p className="text-sm font-semibold uppercase tracking-[0.08em] text-wf-primary">Get Findway</p>
        <h2 className="mt-3 font-display text-[32px] font-bold leading-[1.1] text-wf-ink sm:text-[38px] lg:text-[44px]">
          Findway, <span className="wf-accent text-wf-primary">wherever you are</span>
        </h2>
        <p className="mt-3 max-w-[620px] text-[17px] text-wf-muted">
          On your phone, in your browser, or just ask ChatGPT or Claude. Free, with nothing to sign up for.
        </p>

        <div className="mt-9 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {APP_STORE_URL && (
            <div className={card}>
              <Smartphone size={28} className="text-wf-primary" aria-hidden="true" />
              <h3 className="font-display text-[22px] font-bold text-wf-ink">iPhone &amp; iPad</h3>
              <p className="text-[15px] leading-relaxed text-wf-muted">
                Maps that work with no signal, spoken directions, and a compass that turns the map with you.
              </p>
              <div>
                <AppStoreBadge />
              </div>
              {scan(appQr, "Findway on the App Store")}
            </div>
          )}
          <div className={card}>
            <MonitorSmartphone size={28} className="text-wf-teal" aria-hidden="true" />
            <h3 className="font-display text-[22px] font-bold text-wf-ink">Android</h3>
            <p className="text-[15px] leading-relaxed text-wf-muted">
              The same app on Google Play. Step-free routes, every floor, and your recent places.
            </p>
            <div>
              <GooglePlayBadge />
            </div>
            {scan(playQr, "Findway on Google Play")}
          </div>
          <div className="flex flex-col gap-4 rounded-[24px] bg-gradient-to-br from-wf-ink to-[#10335a] p-7 text-white shadow-[0_10px_30px_rgba(11,27,46,0.12)]">
            <Sparkles size={28} className="text-wf-route-cyan" aria-hidden="true" />
            <h3 className="font-display text-[22px] font-bold">Ask ChatGPT or Claude</h3>
            <div className="rounded-2xl bg-white/[0.08] p-3.5 text-[14px] leading-snug" aria-label="An example conversation">
              <p className="ml-auto max-w-[85%] rounded-[14px_14px_4px_14px] bg-wf-primary px-3 py-2">
                Where&apos;s the X-ray department at St George&apos;s Hospital?
              </p>
              <p className="mt-2.5 max-w-[90%] rounded-[14px_14px_14px_4px] bg-white/[0.12] px-3 py-2">
                Radiology is on the <b>Ground Floor, Lanesborough Wing</b>.{" "}
                <span className="text-wf-route-cyan underline">Step-by-step directions ↗</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {CHATGPT_APP_URL ? (
                <a
                  href={CHATGPT_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-[14.5px] font-semibold text-wf-ink"
                >
                  <Sparkles size={17} aria-hidden="true" /> Use in ChatGPT
                </a>
              ) : (
                <Link href="/ai#chatgpt" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-[14.5px] font-semibold text-wf-ink">
                  <Sparkles size={17} aria-hidden="true" /> Use in ChatGPT
                </Link>
              )}
              <Link
                href="/ai#claude"
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-4 py-2.5 text-[14.5px] font-semibold text-white hover:bg-white/10"
              >
                <Sparkles size={17} aria-hidden="true" /> Use in Claude
              </Link>
            </div>
            <Link href="/ai#demo" className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-wf-route-cyan hover:underline">
              <PlayCircle size={16} aria-hidden="true" /> Watch the 90-second demo
            </Link>
            <p className="text-[12.5px] text-white/60">
              Other AI apps: connect <CopyText text={mcp} label="Copy the Findway connector address" />
            </p>
          </div>
        </div>

        <p className="mt-6 text-center text-[15px] text-wf-muted">
          Or just{" "}
          <Link href="/navigate" className="inline-flex items-center gap-1 font-semibold text-wf-primary">
            open the map in your browser <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </p>
      </div>
    </section>
  )
}
