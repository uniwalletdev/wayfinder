# Store listings: Findway Map (App Store) and Findway (Google Play)

Everything the two consoles ask for before the app can go beyond internal
testing, written from what the code does. Paste the text fields as they are;
the form answers say which box to pick and why. Character limits are checked.

Screenshots and Play's feature graphic come from *Actions → Store screenshots
→ Run workflow*; download its `store-screenshots` artifact. Each folder is
named for the slot it fills: `app-store-iphone-6.3` for App Store Connect's
"iPhone with Dynamic Island (medium display)" (1206 × 2622), `app-store-iphone-6.9`
for the larger iPhones in its Media Manager (1320 × 2868), `app-store-ipad-13`
for iPad 13" (2048 × 2732), and `google-play-phone` for Play (1080 × 1920).

## Things to know first

- **Keep "NHS" out of the store text.** NHS England's identity rules bar
  non-NHS organisations from using the NHS name in a product's name or
  marketing without Department of Health permission, and Apple refuses
  trademarked terms in keywords. The copy below says "hospitals" throughout.
  Trust names inside the app are data, which is fine.
- **Floor plans are traced from trusts' published site maps.** Both consoles
  ask whether the app shows third-party content; the answer is yes. Before a
  public release, confirm each trust is content for its map to be reused in a
  commercial app, or limit the public build to venues you have permission
  for. `data/plan-sources.json` records where every map came from.
- **Launch in the United Kingdom first.** Every indoor map is in England;
  elsewhere the app lists hospitals and their grounds only. A UK-only release
  also sidesteps the EU Digital Services Act trader-status question in App
  Store Connect until you want EU distribution.
- **People can publish places, so the app is moderated.** App Store guideline
  1.2 asks apps with user content for a filter, reporting, blocking, published
  rules and a contact. Findway has all five (see docs/backoffice.md,
  "Moderating shared places"); someone on the team must answer reports in the
  back office Inbox within a day, as the support page promises.

## Text

| Field | Text |
| --- | --- |
| App Store name (30) | `Findway Map` |
| Google Play name (30) | `Findway` |
| App Store subtitle (30) | `Never get lost in a hospital` |
| Google Play short description (80) | `Never get lost in a hospital again: directions to any ward, clinic, department` |
| App Store promotional text (170) | `Never get lost in a hospital again. Search the ward, clinic or department you need and follow turn-by-turn directions, floor by floor and lift by lift. Free, no sign-in.` |
| App Store keywords (100) | `hospital,indoor,wayfinding,ward,clinic,directions,floor plan,map,step-free,accessible,lift,route` |
| Support URL (both stores) | `https://findway.ai/support` |
| Marketing URL (App Store, optional) | `https://findway.ai` |

### Description (both stores)

```
NEVER GET LOST IN A HOSPITAL AGAIN.

Findway is intelligent, turn-by-turn indoor navigation to every ward, clinic and department. It gets you from the front door to the right place, one clear step at a time.

Hospitals are hard to navigate: dozens of buildings, floors that don't line up, signs that change halfway down a corridor. Findway puts the whole building in your pocket.

SEARCH ANY WARD OR CLINIC
Type a ward, a clinic or a department. Every floor ranks in one list, nearest first.

FOLLOW THE LINE
Turn-by-turn guidance across floors and buildings, lifts included, with live re-routing the moment you take a wrong turn. A gentle vibration marks each turn, and spoken directions read every step aloud if you want them.

STEP-FREE BY DEFAULT
A change of floor goes by lift unless you choose otherwise. Where a faster route uses stairs, Findway offers both and says which is which.

WORKS WITHOUT SIGNAL
Basement corridors are where signal dies. The maps are inside the app, so search and routes keep working with no connection.

SCAN A POSTER, START WALKING
Scan a Findway QR code on a wall to place yourself on the map instantly, or share a destination with a relative as a link.

MORE THAN 60 NHS HOSPITALS
Over sixty NHS hospitals are mapped inside so far, every ward, clinic and department, and more are added all the time. Thousands more hospitals in the UK and around the world are on the map, with directions to the site.

PRIVATE BY DESIGN
No account, no adverts, no tracking. Your position is worked out on your phone. While you are guided, an anonymous outline of the corridors you walk helps improve the map: it is trimmed so your destination is never recorded, deleted after 30 days, and you can delete it yourself at any time. Findway also counts how the app is used, such as routes started and arrivals, with nothing that identifies you or your phone.
```

## Categories, rating, price

| | App Store | Google Play |
| --- | --- | --- |
| Category | Primary **Navigation**, secondary **Utilities** | **Maps & Navigation** |
| Age / content rating | Answer *None* to every question; social-media questions *No*. Result: **4+** | IARC questionnaire, category *Utility, Productivity, Communication, or Other*; answer No throughout. Result: **Everyone / PEGI 3** |
| Price | Free | Free, no ads, no in-app purchases |
| Availability | United Kingdom | United Kingdom |

Avoid the App Store's Medical category: it invites App Review's question
about apps in regulated healthcare fields, which a navigation tool should
never have to answer.

## Privacy: what the app sends, and the form answers

What leaves the phone, from the code:

| Data | When | Kept | Tagged with |
| --- | --- | --- | --- |
| Corridor trace (precise location) | Only while guided, from Start to arrival; last 25 m cut off, rounded to ~1 m | 30 days | Random identifier made on first use |
| Text of searches that found nothing | When a search returns nothing | 90 days | Nothing |
| Approximate position with an address search | When typing an address | Not stored; forwarded to the map provider | Nothing |
| Camera frames or a plan image | Survey Mode and Upload plan, both started deliberately | Not stored; read by an AI model | Nothing |
| A photo of a hospital's wall map, the places read from it and where it was placed | Snap the hospital map, started deliberately | Until staff decide; deleted 30 days after rejection, 90 days after approval (the map made from it stays), 180 days if undecided | Nothing |
| Places a user maps and publishes | When they publish a place | Until deleted | A one-way hash of the random identifier, so staff can block an abusive publisher |
| A report about a published place | When they report one | 180 days after it is dealt with, a year at most | Nothing, unless they add an email for a reply |
| A support message | When they send one from the support page | 180 days after it is dealt with, a year at most | Nothing, unless they add an email for a reply |
| A Feedback rating (a face) and optional note | When they tap Feedback | A year at most | Nothing, unless they add an email for a reply |
| Usage counts: first open of the day, week or month; hospitals opened, routes planned, started and finished, QR scans, shares | On opening the app and at those moments (src/lib/usage.ts) | 400 days, as daily totals | Nothing: yes/no flags and counts, with the country the request came from; no identifier |
| The phone's notification address and the kinds chosen (only in builds with notifications on, docs/messages.md) | When they turn notifications on | Until they turn them off, or 400 days without opening the app | The address itself, from Apple or Google |
| Visits from an AI assistant | Opening a Findway link from ChatGPT, Claude and others | 400 days, as daily totals | The assistant's name only |

No analytics, crash-reporting or advertising SDKs are in the app: the usage
counts are Findway's own, with no identifier. Android carries Firebase Cloud
Messaging for notifications only, idle until someone turns them on. Before the
first release with notifications, add the purpose **Developer communications**
(Play) and **Developer's Advertising or Marketing** (Apple) to Device ID. Deletion:
*Help* (the ? button) → *Privacy* → **Delete my walks from the server**, which
deletes the device's traces and forgets its identifier. A published place is
deleted from the places list (the bin beside it).

### App Store Connect → App Privacy

- **Do you or your third-party partners collect data?** Yes.
- **Used for tracking?** No, for every type.
- Declare these, each with purpose **App Functionality**:

| Type | Linked to the user? | Why |
| --- | --- | --- |
| Location → Precise Location | Yes | Traces carry the device's random identifier, and Apple counts linkage to a device as linked. |
| Identifiers → Device ID | Yes | The random identifier itself, its hash on published places, and the notification address if notifications are on. |
| Contact Info → Email Address | Yes | Optional, on a report or support message, so the team can reply. |
| User Content → Customer Support | Yes | Support messages, with the email if given. |
| Search History | No | Stored with no identifier. |
| Photos or Videos | No | Survey Mode frames go to an AI provider; a hospital wall-map photo sent with Snap the hospital map is kept until staff review it. No identifier is sent with it. |
| Other User Content | No | Published places, reports and Feedback notes. |
| Usage Data → Product Interaction | No | The usage counts and Feedback ratings: yes/no flags and totals with no identifier. Purpose: **Analytics** (not App Functionality). |

Answering *linked* is the safe reading of Apple's definition: over-declaring
costs a slightly longer label, under-declaring can get the app pulled.

**Privacy Policy URL:** `https://findway.ai/privacy`. Google Play's Data
safety deletion link is `https://findway.ai/privacy#delete-your-data`.

The first submissions used `https://wayfinder-theta.vercel.app`, which still
serves the same pages; move each store field to findway.ai when that store
next allows an edit (not while a version is waiting for review).

### Google Play → Data safety

- **Collects or shares user data?** Yes. **Encrypted in transit?** Yes.
- **Users can request deletion?** Yes, in the app, as described above.
- **Shared with third parties?** No. Sending frames or an address to a
  service that processes them for you is not sharing in Play's sense.

| Data type | Collected | Processed ephemerally | Required or optional | Purposes |
| --- | --- | --- | --- | --- |
| Location → Precise location | Yes | No | Optional (only while guided) | App functionality, Analytics |
| Location → Approximate location | Yes | Yes | Optional | App functionality |
| Personal info → Email address | Yes | No | Optional (to get a reply to a report or support message) | App functionality |
| App activity → In-app search history | Yes | No | Optional | App functionality, Analytics |
| App activity → Other user-generated content | Yes | No | Optional | App functionality |
| App activity → App interactions | Yes | No | Required (counted whenever the app is used) | Analytics |
| Photos and videos → Photos | Yes | No (a wall-map photo is kept for review; Survey Mode frames are not) | Optional | App functionality |
| Device or other IDs | Yes | No | Optional | App functionality |

### Google Play → other App content forms

| Form | Answer |
| --- | --- |
| Privacy policy | `https://findway.ai/privacy` |
| App access | All functionality is available without special access |
| Ads | No, the app contains no ads |
| Target audience | 18 and over. Patients and visitors of every age benefit, but choosing under-13s brings in the Families policy. |
| Health apps declaration | Healthcare services and management |
| News, government, financial features, COVID-19 | No |

## App Review notes (App Store)

Paste into *App Review Information → Notes*. Sign-in required: **No**.

```
Findway is indoor navigation for hospitals. No account is needed.

Our indoor maps are of hospitals in England, and the app opens on a hospital in the country the device is set to. To see indoor routing from outside the UK:
1. Open the app and allow location when asked.
2. Tap the hospital name (the card with the building icon). In "Search hospitals & places", type "United Kingdom" and tap "Hospitals in United Kingdom".
3. Type "Great Ormond Street" and tap Great Ormond Street Hospital.
4. Tap the search bar, type "Kangaroo Ward" and tap the result.
5. Because you are far from the hospital, the app offers "Preview from Great Ormond Street Hospital". Tap it: the route draws from the Main Entrance to the ward. (With location off, the route starts at the Main Entrance straight away.)
6. Tap Start for turn-by-turn guidance, one step at a time.
Try "Ear, Nose and Throat" for a route that changes floor by lift, or the floor button (top right) to browse the levels.

What the app does natively:
- All maps and the interface are bundled in the app, so search and routing work with no connection.
- Location, motion and camera are requested through the system permission prompts, for the blue dot, indoor step-and-compass positioning, and scanning Findway QR posters.
- Turn cues use the system haptics engine; directions can be spoken aloud.

Places people publish (guideline 1.2):
- Anyone can map a place and publish it. Names with offensive words are refused when published.
- Any place someone else published can be reported (Report under the place's name, or the flag beside it in the places list) and hidden from the user's own list at once.
- Reports reach our moderation inbox; we review them within 24 hours, remove places that break the rules and block publishers who break them deliberately.
- The rules, a contact form and help are on the Help (?) page in the app and at https://findway.ai/support.

Location leaves the device only while the user is being guided, as an anonymous corridor trace with the destination trimmed off, deleted after 30 days. Users can delete it in the app: Help (the ? button), then Privacy.
```

## Before each public release

1. Run *Store screenshots* and upload the new set if the interface changed.
2. Run *Mobile apps* with **Upload** ticked; the build number rises with each run.
3. Install from TestFlight and Play internal testing and walk the checklist:
   opens on the map in flight mode; location prompt shows its reason; search
   finds a ward; a route draws; address search returns results (proves the
   live API accepts the app); a shared link is a website link; the phone
   buzzes on each step; the ? button opens Help and support, and a test
   message sent from it arrives in the back office Inbox.
4. In App Store Connect, add the build to the version, then *Add for Review*.
   In Play Console, promote the internal release to production.
