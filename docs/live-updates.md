# Over-the-air updates of the apps' screens

Almost everything people see in the iPhone and Android apps is web code: the app shell built by `npm run mobile:build` (`scripts/app-shell-build.mjs`). That part reaches every app without a store release; only native changes (new plugins, Siri phrases, icons, permissions) need one.

## How it works

1. **Publish.** On every merge to main that changes what the apps show, `.github/workflows/app-bundle.yml` builds the screens for iPhone and Android and publishes a GitHub release tagged `app-bundle-<commit time>`: every file once, named by its sha256 (`scripts/app-bundle-files.mjs`), and `manifest.json` (the commit time, each platform's files with their sha256, and the oldest app that can run them). The release stays a draft until every file is up. The newest 8 are kept.
2. **Offer.** `/api/app-bundle?platform=ios&native=1.0.12&stamp=<the phone's bundle>` reads the newest release (cached 5 minutes) and answers with it only when it is newer than what the phone runs and the phone's app is at least `minNative` (`src/lib/live-update-rules.ts`).
3. **Download.** On each start, the app (`src/lib/live-update.ts`) first tells the updater that the bundle it is running started, then asks for an offer, downloads from GitHub, in the background, only the files it does not already have (the rest are reused from what is on the phone, the store build included), and sets it for the next start. The screens are about 50 MB with their floor plans, but an update is usually a few hundred kilobytes. Nothing changes under someone using the app.
4. **Safety.** A new bundle that does not report a start within 15 seconds is rolled back automatically. A store update of the app drops downloaded bundles, so the store build (which has the newest screens anyway) runs.

The plugin is `@capgo/capacitor-updater`, set up in `capacitor.config.ts` with automatic checks, Capgo's servers and statistics all off: Findway's own server and GitHub are the only places the app talks to for updates.

## When a change needs the store

Raise `mobile/bundle-min-native.txt` to the next app version whenever the screens start to rely on something native that older apps lack (a new Capacitor plugin, a new Siri intent the screens call, a new permission). Bundles built after that only go to apps at that version or later; older apps keep the last bundle they could run and see the existing "Update available" prompt (`APP_MIN_VERSION` can make it required).

## Stopping updates

Set `APP_LIVE_UPDATES=off` on the deployment: every phone is told there is nothing new, and keeps what it has. To go back to an earlier bundle, delete the newer `app-bundle-…` releases on GitHub; phones already on the newer one keep it until the next publish.
