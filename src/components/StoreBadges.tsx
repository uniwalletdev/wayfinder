import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/store-links"

// "Download on the App Store" and "Get it on Google Play", drawn in the stores'
// own badge style: black, the store's mark, two lines of text. Each opens the
// store's Findway page in a new tab.

const APPLE_MARK = (
  <svg viewBox="0 0 384 512" width="22" height="26" fill="currentColor" aria-hidden="true">
    <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
  </svg>
)

const PLAY_MARK = (
  <svg viewBox="0 0 512 512" width="22" height="24" aria-hidden="true">
    <path fill="#34A853" d="M48 432V80c0-12 7-22 17-27l209 203L65 459c-10-5-17-15-17-27z" />
    <path fill="#FBBC04" d="M338 320 274 256l64-64 72 41c21 12 21 34 0 46z" />
    <path fill="#4285F4" d="M65 53c4-2 9-3 14-2 5 0 10 2 14 4l245 137-64 64z" />
    <path fill="#EA4335" d="m274 256 64 64-245 137c-4 2-9 4-14 4-5 1-10 0-14-2z" />
  </svg>
)

const badge =
  "inline-flex h-[52px] items-center gap-2.5 rounded-[14px] border border-white/35 bg-black pl-3.5 pr-[18px] text-white transition-transform active:scale-95 hover:bg-[#111]"

function Badge({ href, mark, small, big }: { href: string; mark: React.ReactNode; small: string; big: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={badge} aria-label={`${small} ${big}`}>
      {mark}
      <span className="flex flex-col leading-[1.05]">
        <span className="text-[11px] tracking-[0.02em]">{small}</span>
        <span className="text-[19px] font-semibold -tracking-[0.01em]">{big}</span>
      </span>
    </a>
  )
}

export function AppStoreBadge() {
  if (!APP_STORE_URL) return null
  return <Badge href={APP_STORE_URL} mark={APPLE_MARK} small="Download on the" big="App Store" />
}

export function GooglePlayBadge() {
  return <Badge href={PLAY_STORE_URL} mark={PLAY_MARK} small="GET IT ON" big="Google Play" />
}
