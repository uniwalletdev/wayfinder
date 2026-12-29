import type { CapacitorConfig } from "@capacitor/cli"

// Native Android and iOS apps for Findway.
//
// The apps carry the interface inside them. `npm run mobile:build` makes a
// static export of the pages into out/ (scripts/app-shell-build.mjs), and
// `cap sync` copies that into both native projects. Only /api is remote, on the
// deployment named by FINDWAY_API_URL at build time. So the app opens straight
// onto the map, works on first launch with no signal for every venue it ships
// with, and asks for location, camera and motion through the system's own
// prompts with the reasons in Info.plist and AndroidManifest.xml.
//
// Capacitor's local file server hands every extensionless path to index.html,
// which is why the app's root page is the navigation screen (src/app/page.tsx).
const config: CapacitorConfig = {
  appId: "ai.findway.app",
  appName: "Findway",
  webDir: "out",
  backgroundColor: "#0A1626",
  plugins: {
    // With the keyboard up, the web view shrinks to the space above it, so the
    // search box and its results stay in view instead of the page being pushed
    // up and left there after the keyboard closes.
    Keyboard: { resize: "native", resizeOnFullScreen: true },
    // A notification that arrives while Findway is open waits quietly in the
    // phone's list rather than dropping over the map mid-walk.
    PushNotifications: { presentationOptions: [] },
    // Over-the-air updates of the app's screens (src/lib/live-update.ts,
    // docs/live-updates.md). Findway decides when: the plugin checks nothing
    // and sends nothing on its own (no Capgo servers, no statistics). A new
    // bundle that does not start within appReadyTimeout is rolled back, and a
    // store update of the app itself drops the downloaded ones.
    CapacitorUpdater: {
      autoUpdate: false,
      statsUrl: "",
      updateUrl: "",
      channelUrl: "",
      appReadyTimeout: 15000,
      resetWhenUpdate: true,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      disableJSLogging: true,
    },
  },
  ios: {
    contentInset: "never",
    // Pinch-zoom belongs to the map, not the page.
    scrollEnabled: false,
    limitsNavigationsToAppBoundDomains: false,
  },
}

export default config
