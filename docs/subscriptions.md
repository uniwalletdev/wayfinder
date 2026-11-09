# Hospital subscriptions

Findway is free for patients. Hospitals pay, per site, monthly or yearly, for
an **Official** listing: a badge and their branding on the site in the app, a
place at the front of the queue for map updates, and anonymous counts of how
visitors used the map. Any hospital the app knows can be listed: an NHS trust's,
a private group's, one abroad from the world data, or one people shared.

It runs on its own. A hospital signs up at `/for-hospitals`, pays through
Stripe and manages everything from `/for-hospitals/account`. Nobody at
Findway takes part unless a sign-up's email does not prove the person works
at that hospital.

## How a sign-up goes

1. **Find the hospital** at `/for-hospitals`, by country and name.
2. **Sign in with a work email** (Clerk). The claim is accepted at once when
   the address is at a domain the hospital is known by
   (`src/lib/billing/claim.ts`):
   - an NHS hospital: `nhs.net`, or the domain of its trust's website from the
     ODS register (`data/trust-websites.json`);
   - any hospital: the domain of its website, when known.

   Anything else (a free mail address, a hospital with no known website) goes
   to **Back office → Customers** as *Needs review*. Nothing is charged until
   someone approves it, after which the person pays from their account.
3. **Choose monthly or yearly.** Yearly is ten months' price. A site's first
   listing has a **30-day free trial** (`TRIAL_DAYS` in
   `src/lib/billing/plans.ts`): Official at once, first charged or invoiced
   when the trial ends. A site that lapsed and signs up again gets none. The tier (small,
   medium, large) comes from the site's map: how many floors and places it has
   (`tierFor` in `src/lib/billing/plans.ts`). Prices are in pounds in the UK,
   euros in the euro area and dollars elsewhere.
4. **Choose how to pay.**
   - *Online*: Stripe Checkout, by card or direct debit, renewed automatically.
   - *Invoice*: Stripe emails an invoice due in 30 days to the accounts
     address given, with the purchase order number on it. The hospital pays
     by bank transfer into account details Stripe gives that customer alone
     (VAT is added when Stripe Tax is on; see below),
     so payments are matched without anyone reconciling them. The site is live
     at once, as a trial, while the invoice is outstanding.
5. **Accept the terms** (`/for-hospitals/terms`). The version, who and when
   are stored on the site (`TERMS_VERSION` in `src/lib/billing/plans.ts`;
   bump it when the terms change).

From then on Stripe sends renewals, receipts and reminders, and its webhook
moves the site's status (`src/lib/billing/status.ts`):

| Status | Meaning | Official in the app |
| --- | --- | --- |
| `pending` | Signed up, not paid (a checkout closed) | No |
| `review` | Waiting for staff to confirm the person works there | No |
| `trial` | Live through the free trial, then while the first invoice or direct debit clears | Yes |
| `active` | Paid | Yes |
| `past_due` | A payment is late; Stripe is retrying | Yes |
| `lapsed` | Cancelled or never paid | No |

Whatever the status, the hospital's map never leaves Findway: a lapsed site
loses its badge and branding, not its map.

## What a hospital's account does

`/for-hospitals/account`, for the people the organisation adds by work email:

- **Managers**: billing and invoices (Stripe's customer portal: payment
  method, monthly or yearly, cancelling), logo and brand colour, adding
  sites, and adding or removing colleagues.
- **Viewers**: the sites, their status, and what visitors were guided to and
  searched for without finding (last 30 days, anonymous counts).

## Map editing

A manager of an Official listing edits the hospital's map directly, and
every visitor sees the change at once (`src/lib/official-edits.ts`):

- **Edit map** on the account page opens `/map?venue=<id>`, where the app
  checks `/api/official/edits/<id>/access` and, for a manager, publishes
  instead of saving on the device. A banner says so.
- Survey Mode and Upload plan publish their places, walked routes and floor
  plans (PNG, JPEG or WebP, up to 5 MB; a new plan replaces the one shown
  for its floor).
- Choosing a place, then **Edit this place**: rename it, change its type or
  details, move it (tap the new spot on the 2D map), or take it off.

The shipped map is never changed: edits are stored apart
(`db/migrations/0009_official_edits.sql`) and laid over it wherever the
hospital is shown, in the website and the apps (which read them, cached for
offline use; editing is on the website, where staff sign in). Edits show only
while the listing is Official: if it lapses, the map goes back to how it
shipped, and comes back with the edits if the hospital pays again.

Every change is in the audit log against the person who made it. In
**Back office → Customers**, a site with changes shows **N edits**: the list,
**Undo** on one, and **Undo all**. Undone changes are kept, marked removed.

Logos are uploaded (PNG, JPEG or WebP up to 100 KB) and served from
`/api/official/logo/<org>`, so showing one never sends a patient's address to
another server.

## Setting it up

Needs the database, Clerk (for work-email sign-in) and Stripe. Do it all in a
**sandbox** first (Stripe Dashboard → account menu → Sandboxes → Create), then
again in live mode: sandboxes keep their own settings, prices and tax
registrations, and nothing in one carries over.

### The quick way

Once the keys are in place (step 1), one command does the parts Stripe's API
can do (products and prices, the webhook endpoint, the customer portal)
and checks Tax, then prints what is left:

```bash
STRIPE_SECRET_KEY=sk_test_… npm run stripe:setup -- --site https://your-site.example
```

Run it on your own computer, once per mode (sandbox, then live). It is safe
to run again; add `--check` to see what it would do without changing
anything. It prints the webhook's signing secret for `STRIPE_WEBHOOK_SECRET`.
Steps 2 to 5 below say what each part is, and which settings only the
Dashboard has.

### 1. Keys

Use a **restricted key** (`rk_…`) rather than the secret key. Developers → API
keys → Create restricted key, with **Write** on: Products, Prices, Customers,
Checkout Sessions, Subscriptions, Invoices, Customer portal; and **Read** on
Charges (for disputes and refunds). Put it in the hosting project's
environment variables as `STRIPE_SECRET_KEY`. Never paste it into a chat, an
issue or the repository.

### 2. Payment methods

- Settings → Payment methods: turn on what hospitals should be offered
  online: cards, Bacs Direct Debit (UK), SEPA Direct Debit (euro area).
  Findway never lists payment methods in its API calls, so Checkout shows
  whatever is on here that suits the customer.
- Settings → Billing → Invoices → **Payment methods**: turn on **Bank
  transfer** (and cards if you like) for invoices. Each invoice customer gets
  their own account details, so transfers are matched to invoices by Stripe.

### 3. Tax (Stripe Tax)

Prices are set **excluding** tax. Stripe Tax adds VAT on top, or applies the
reverse charge to a business that gives its VAT number.

1. Tax → **Settings**: set your origin address and turn on Stripe Tax. The
   product tax code is already set on Findway's products: `txcd_10103001`,
   software as a service for business use.
2. Tax → **Registrations**: add every registration you hold, starting with UK
   VAT. Selling to EU hospitals usually needs the EU One Stop Shop (OSS) too.
   Ask your accountant which ones apply: **with no registration for a
   customer's location, Stripe collects nothing and says nothing.**
3. Only then set `STRIPE_TAX=1` in the environment and redeploy. Checkout and
   invoice subscriptions then ask Stripe to work the tax out. Invoice sign-ups
   give a postcode and, optionally, a VAT number for this; Checkout asks for
   both itself.

Most NHS trusts are VAT-registered and many can recover VAT on services like
this, so do not leave tax off to look cheaper.

### 4. Subscriptions, invoices and the portal

- Settings → Billing → **Subscriptions and emails**: email invoices and
  reminders for overdue ones; send receipts; and decide what happens when an
  invoice stays unpaid (cancel the subscription after 30 days is a good
  default; that is when the listing lapses). Turn on Smart Retries for card
  payments, and the reminder email 7 days before a free trial ends.
- Settings → Billing → **Customer portal**: allow updating payment methods
  and billing details, switching between the monthly and yearly prices of the
  same plan, cancelling (at the end of the period), and viewing invoices.

### 5. Webhook

Developers → Webhooks → Add endpoint: `https://<your site>/api/stripe/webhook`,
API version `2026-10-28.endive` (the version Findway's calls pin, in
`src/lib/billing/stripe.ts`), with these events:

| Event | What Findway does |
| --- | --- |
| `checkout.session.completed` | Site goes Official (active, or trial while a direct debit clears) |
| `checkout.session.async_payment_succeeded` | Direct debit cleared: active |
| `checkout.session.async_payment_failed` | Direct debit failed: payment late |
| `invoice.paid` | Active, renewal date updated |
| `invoice.overdue`, `invoice.payment_failed` | Payment late |
| `customer.subscription.created`, `.updated`, `.deleted` | Renewal date; late or lapsed |
| `customer.updated` | Billing email follows |
| `charge.dispute.created`, `charge.refunded`, `radar.early_fraud_warning.created` | Recorded in the audit log against the hospital, for you to handle in Stripe |

Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET` and redeploy.

### 6. Prices

Nothing to set up: Findway creates one product per tier and its monthly and
yearly prices in each currency on first use, from `src/lib/billing/plans.ts`,
found again by product id and price lookup key. To change prices, edit the
amounts there and bump `PRICE_VERSION`; existing subscribers keep their price
until they are moved in Stripe.

### 7. Test, then go live

With sandbox keys, run `stripe listen --forward-to localhost:3000/api/stripe/webhook`
and sign a hospital up both ways: online with the test card 4242 4242 4242
4242, and by invoice (then pay the test invoice from its hosted page). Check
the site goes Official, the invoice shows VAT, and the Customers page in the
back office shows the plan and renewal date. Then repeat steps 1 to 5 in live
mode, with live registrations, and work through Stripe's go-live checklist:
https://docs.stripe.com/get-started/checklist/go-live

Put the procurement pack (supplier details, insurance, DTAC, DCB0129, DSPT,
DPIA template) in `public/procurement/`, under the names listed in
`public/procurement/README.md`, and each one is offered for download on
`/for-hospitals`.

## For Findway's staff

**Back office → Customers** (admins and owners): every site, its plan,
billing method, PO number and renewal date, what listed sites bring in a
year, renewals due in 90 days, a CSV export, a link to each customer in
Stripe, and the sign-ups waiting for review (approve, or turn down to free
the hospital for someone else). Every status change from Stripe and every
review is in the audit log.

## Where it lives

| | |
| --- | --- |
| `src/lib/billing/plans.ts` | Tiers, prices, currencies, terms version |
| `src/lib/billing/claim.ts` | Which emails prove someone works at a hospital |
| `src/lib/billing/status.ts` | Stripe events → site status; webhook signature check |
| `src/lib/billing/org-roles.ts` | Managers and viewers in a hospital's account |
| `src/lib/billing/stripe.ts` | The Stripe API calls |
| `src/lib/billing/signup.ts` | Sign-up and payment, end to end |
| `src/lib/billing/store.ts` | The database |
| `db/migrations/0008_subscriptions.sql` | The tables |
| `scripts/lib-test/billing.test.mjs` | The tests |
