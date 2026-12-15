# Findway and Siri

## In the iPhone app (iOS 16 and later)

The app ships Siri actions (`ios/App/App/FindwayIntents.swift`). The phrases Siri listens for, and the hospitals and places it knows by name, are generated into `ios/App/App/FindwaySiriPhrases.swift` by `node scripts/siri-phrases.mjs` from the mapped hospitals (every country). Run it again when hospitals are mapped; a new app version carries the new names. `scripts/lib-test/siri.test.mjs` checks the result keeps to Apple's limit (1,000 phrases, counting each hospital or place filled into a phrase).

- General asks: "Hey Siri, Findway find a ward", "Findway, I'm lost", "Where is my ward with Findway". Siri asks which place and which hospital.
- A hospital in the phrase: "Findway, Great Ormond Street", "Findway at Johns Hopkins". Siri asks which place.
- A place in the phrase: "Findway, find the pharmacy", "Findway A&E", "Where is the X-ray with Findway". Siri asks which hospital.

Siri says where it is and the app opens the directions. Phrases start with "Findway" because Siri treats "Find a…" as a web search, and `INAlternativeAppNames` in `Info.plist` lets Siri take "Find Way" as Findway. Siri learns the phrases once the app has been opened after installing or updating it.

### In other languages

Siri only matches phrases in the language Siri is set to. `src/lib/siri-locales.ts` holds Siri's phrases, questions, answers and place names in Spanish, French, German, Italian, Portuguese, Dutch, Arabic, Japanese and Chinese (Simplified); `scripts/siri-phrases.mjs` writes them into `ios/App/App/<lang>.lproj/AppShortcuts.strings` and `Localizable.strings`. Hospital names stay as they are. Findway's other screen languages (Polish, Romanian, Punjabi, Urdu, Bengali) are not Siri languages.

Because the app now carries these language folders, the App Store lists those languages for Findway; the screens themselves follow Findway's own language picker.

### The Siri tip

In the iPhone app, a hospital's screen shows once: "Try it with Siri: 'Hey Siri, Findway find a ward'", in the phone's language when Siri has Findway phrases in it (`src/components/SiriTip.tsx`).

## Without the app: the "Findway directions" shortcut

A shortcut in Apple's built-in Shortcuts app, shared as an iCloud link. It asks `https://findway.ai/api/siri?place=…&hospital=…`, which answers `{ status, spoken, url }` (`src/app/api/siri/route.ts`), says `spoken` and opens `url` in Safari. Once made, put its link in `SIRI_SHORTCUT_URL` (`src/lib/store-links.ts`) and `/ai` shows "Add Findway to Siri".

It is named "Findway directions", not "Findway": on a phone with the app, "Hey Siri, Findway" opens the app.

### Making it (on an iPhone, about 10 minutes)

1. Open **Shortcuts**, tap **+**. Tap the name at the top, **Rename**, and call it `Findway directions`.
2. Add **Ask for Input**. Input: **Text**. Prompt: `Which ward, clinic or department?`
3. Add **URL Encode**. It encodes **Provided Input**.
4. Add **Ask for Input**. Input: **Text**. Prompt: `Which hospital?`
5. Add **URL Encode**. Tap its input and pick the second **Provided Input** (the hospital).
6. Add **URL** and type `https://findway.ai/api/siri?place=`, then insert the first **URL Encoded Text** (tap above the keyboard, Select Variable), type `&hospital=`, and insert the second **URL Encoded Text**.
7. Add **Get Contents of URL** (method GET; it uses the URL above).
8. Add **Get Dictionary Value**: Get **Value** for `spoken` in **Contents of URL**.
9. Add **Show Result** with **Dictionary Value**. Siri reads it aloud.
10. Add **Get Dictionary Value**: Get **Value** for `url`, and tap its input to pick **Contents of URL** again (not the previous Dictionary Value).
11. Add **Open URLs** with that **Dictionary Value**.
12. Tap **Done**. Try it: "Hey Siri, Findway directions", answer "Kangaroo Ward" and "Great Ormond Street". The first time, allow it to connect to findway.ai (**Always Allow**).
13. Share it: press and hold the shortcut, **Share**, **Copy iCloud Link**. The link looks like `https://www.icloud.com/shortcuts/…`.
