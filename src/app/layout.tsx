import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import { ClerkProvider } from "@clerk/nextjs"
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar"
import AppLinkListener from "@/components/AppLinkListener"
import AiVisitBeacon from "@/components/AiVisitBeacon"
import UsagePing from "@/components/UsagePing"
import PushListener from "@/components/PushListener"
import UpdatePrompt from "@/components/UpdatePrompt"
import LiveUpdate from "@/components/LiveUpdate"
import { siteUrl } from "@/lib/site-url"
import { IS_APP_SHELL } from "@/lib/app-shell"
import { APP_STORE_ID } from "@/lib/store-links"
import "./globals.css"

// The typefaces ship in the repo (src/app/fonts) rather than coming from
// next/font/google. That variant downloads the files from Google at build time,
// and the download fails often enough on CI to take an app build down with it.
// They are Google's own latin-subset files; the unicode-range matches what
// Google's stylesheet declares, so other scripts fall through to the system
// font. The range is written out per font because next/font only accepts
// literal values.
//
// Instrument Sans (variable, 400 to 700) sets everything: headings bold and
// tight, body text at regular weight. Instrument Serif italic is an accent,
// for a word or two in a headline.

const instrumentSans = localFont({
  src: "./fonts/instrument-sans-latin.woff2",
  weight: "400 700",
  variable: "--font-body",
  display: "swap",
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" }],
})

const instrumentSerif = localFont({
  src: "./fonts/instrument-serif-italic-latin.woff2",
  weight: "400",
  style: "italic",
  variable: "--font-accent",
  display: "swap",
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" }],
})

const DESCRIPTION =
  "Intelligent, turn-by-turn indoor navigation to every ward, clinic and department. Findway maps hospitals floor by floor and guides patients, visitors and staff from the front door to the right place, one clear step at a time."

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: {
    default: "Findway — never get lost in a hospital again",
    template: "%s · Findway",
  },
  description: DESCRIPTION,
  applicationName: "Findway",
  manifest: "/manifest.json",
  // A shared link — a ward sent to a relative, a poster's URL — unfurls with
  // the app's name and purpose rather than a bare address.
  openGraph: {
    type: "website",
    siteName: "Findway",
    title: "Findway — never get lost in a hospital again",
    description: DESCRIPTION,
    locale: "en_GB",
    images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "Findway" }],
  },
  twitter: {
    card: "summary",
    title: "Findway — never get lost in a hospital again",
    description: DESCRIPTION,
    images: ["/icon-512.png"],
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: { capable: true, title: "Findway", statusBarStyle: "black-translucent" },
  // Safari on an iPhone offers the App Store app at the top of the website, or
  // Open once it is installed. Not inside the apps, which are the app.
  ...(IS_APP_SHELL ? {} : { itunes: { appId: APP_STORE_ID } }),
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Page zoom stays on (WCAG 1.4.4). The map does not need it switched off:
  // Leaflet sets touch-action: none on its container, so a pinch there zooms
  // the map rather than the page.
  themeColor: "#0A1626",
  viewportFit: "cover",
}

// Sign-in is optional and additive: it exists to carry saved places and venue
// ownership across devices, never to stand between someone and a route. So when
// no Clerk publishable key is configured the provider is left out entirely and
// the app renders exactly as it always has — the same "no key → feature quietly
// off" contract the Mapbox and Anthropic integrations follow.
const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full ${instrumentSans.variable} ${instrumentSerif.variable}`}>
      <body className="h-full">
        <ServiceWorkerRegistrar />
        <AppLinkListener />
        <AiVisitBeacon />
        <UsagePing />
        <UpdatePrompt />
        <LiveUpdate />
        <PushListener />
        {clerkEnabled ? <ClerkProvider>{children}</ClerkProvider> : children}
      </body>
    </html>
  )
}
