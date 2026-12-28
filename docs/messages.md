# Messages

`/admin/messages` is where Findway writes to its customers and users: a
Christmas greeting, a thank you, news. Admins and owners only. Nothing goes out
until a person approves it.

| Kind | Reaches | Needs |
| --- | --- | --- |
| Email | The managers of each hospital's account | Resend (below) |
| Banner | Everyone who opens the app or website while it is up | Nothing |
| Notification | Phones whose owner turned that kind on | Apple and Google keys, and an app release (below) |

## Rules built in

- One email per person, however many hospitals they manage. Sign-ups that never
  finished are not customers and get none.
- Personal addresses (gmail.com and so on) are left out: UK rules (PECR) want
  an individual's consent before marketing. Work addresses do not need it, but
  every email says who it is from and has an Unsubscribe link that works at once.
- An address that unsubscribes, bounces for good or reports spam is never
  written to from here again.
- Emails given with support messages and reports are never used.
- A banner never shows during a walk, leaves after 20 seconds and shows once.
- Notifications are off until someone turns them on (Help, Notifications), and
  the two kinds are separate. Apple requires this for promotional ones.
- Banners and notifications in the apps cannot link to `/for-hospitals`: Apple
  does not let the app lead people to pay on a website.

## Email: setting it up

1. Create an account at resend.com and add a domain to send from. Use a
   subdomain such as `news.findway.ai`, so a problem there never affects
   everyday email. Add the DNS records it shows, and wait for Verified.
2. Create an API key with sending access only.
3. Add a webhook to `https://<site>/api/messages/webhook` with the events
   `email.delivered`, `email.bounced` and `email.complained`. Use the address
   that answers itself, not one that redirects. It reports on every domain in
   the Resend account; anything not sent from the `MESSAGES_FROM` domain is
   ignored.
4. In the host's environment variables set `RESEND_API_KEY`, `MESSAGES_FROM`
   (`Findway <hello@news.findway.ai>`), `MESSAGES_REPLY_TO` (an inbox someone
   reads) and `RESEND_WEBHOOK_SECRET`, and redeploy.
5. `NEXT_PUBLIC_SITE_URL` must also be the address that answers itself: mail
   apps' own Unsubscribe button does not follow a redirect.
6. Write a draft and press **Send me a test**.

## Notifications: setting them up

They stay out of the apps until both halves are ready, because an Android app
without Firebase's file crashes when it asks for notifications, and an iPhone
app that asks before Apple allows it cannot be signed.

**iPhone**

1. developer.apple.com, Identifiers, `ai.findway.app`: tick Push Notifications.
2. Keys: create a key with Apple Push Notifications service. Set `APNS_KEY_ID`,
   `APNS_KEY_P8` and `APPLE_TEAM_ID` on the host.
3. Set the GitHub repository variable `IOS_PUSH` to `1`.

**Android**

1. In a Firebase project, add an Android app `ai.findway.app`. Leave Google
   Analytics off.
2. Save its `google-services.json` as the GitHub secret `GOOGLE_SERVICES_JSON`.
3. Project settings, Service accounts: generate a key and set it on the host as
   `FCM_SERVICE_ACCOUNT_JSON`, on one line.

**Then** update the privacy answers in both stores (docs/store-listing.md),
raise the version and release the apps (docs/mobile.md). Only people who install
that version, and turn notifications on, can get one.

## Scheduling

A message sent now starts at once. A scheduled one, or the rest of a long or
interrupted send, goes out from `.github/workflows/messages.yml` every quarter
of an hour, which needs the same `SOCIAL_SECRET` as social posts, on the host
and in GitHub. GitHub can run it some minutes late. Without it, press Continue.

## How it works

`src/lib/messages/`: `rules.ts` (who, what is allowed, the email's look),
`store.ts`, `email.ts`, `push.ts`, `send.ts` (sending, a recipient at a time, so
an interruption never sends twice), `webhook.ts`. Tables:
`db/migrations/0019_messages.sql`. Tests: `scripts/lib-test/messages.test.mjs`.
