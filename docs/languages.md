# Directions in other languages

Findway gives walking directions in English and, since stage 1, in **Polish, Romanian, Punjabi (Gurmukhi), Urdu, Bengali and Arabic**, six of the languages most spoken in England and Wales after English (2021 Census).

## What a visitor sees

- **Choosing:** Findway starts in the phone's language when it is one of these, else English. The 🌐 button on the route card and the navigation card, and *Language* at the foot of the home sheet, change it. The choice stays on the phone (`wayfinder.lang` in local storage) and nowhere else.
- **Directions:** each step is written in the chosen language. Hospital signs in the UK are in English, so a place keeps its English name, with the translation beside it: `Radiology (রেডিওলজি (এক্স-রে))`. Ward and building names (Kangaroo Ward, Variety Club Building) are names and stay as they are; a hospital's own floor numbering ("Level 2") stays too, since it is on the signs.
- **English underneath:** the current step also shows the English, so staff can read the same screen.
- **Spoken directions:** read in the chosen language when the phone has a voice for it; otherwise in English, and the language picker says so.
- **Search:** a place can be searched for in any of the languages: "apteka", "farmacie", "ফার্মেসি" and "الصيدلية" all find the Pharmacy.
- **Right to left:** Urdu and Arabic text runs right to left; English names inside it are kept whole.

## Where it lives

| What | File |
| --- | --- |
| The languages | `src/lib/i18n/languages.ts` |
| Direction wording, floors, spoken phrasing | `src/lib/i18n/directions.ts` |
| Hospital words (about 80 terms) | `src/lib/i18n/glossary.ts` |
| The words around the directions (picker, step card) | `src/lib/i18n/ui.ts` |
| Every other visitor screen (about 380 phrases) | `src/lib/i18n/strings/*.ts`, through `tr()` from `useT()` in `src/lib/i18n/strings.ts` |
| The chosen language on the device | `src/lib/i18n/lang-store.ts` |
| Picker, step text | `src/components/LanguagePicker.tsx`, `src/components/StepText.tsx` |
| Tests | `scripts/lib-test/languages.test.mjs` |

Routing (`src/lib/routing.ts`) gives every step a `say`: what it means (head towards a place, take the lift to a floor, arrive). The English `instruction` is still written as before; the test checks that English written from `say` is word for word the same.

## Review before relying on them

Every translation is a **draft written by Claude** and must be checked by a native speaker before Findway is promoted in that language. In order of importance:

1. `directions.ts`: the phrases for each language (about 30 lines each).
2. `glossary.ts`: the hospital words, one column per language.
3. `ui.ts`: the picker and step card (about 12 lines each).
4. `strings/explore.ts`, `strings/route.ts`, `strings/app.ts`: the screens (home, hospital cards, route and navigation, live camera, sharing, search, feedback, reporting a place, messages).

`node scripts/lib-test/screen-text.test.mjs` checks every `tr("…")` on a screen has all six languages with the same `{placeholders}`.

A reviewer edits the strings directly (or returns a spreadsheet of English | translation | correction) and `node scripts/lib-test/languages.test.mjs` checks nothing is missing. Points to check especially:

- **Punjabi:** Gurmukhi script is used. Many Pakistani Punjabi speakers read Urdu (offered separately) or Shahmukhi.
- **Bengali:** Sylheti speakers (much of the UK's Bangladeshi community) usually read standard Bengali, which is used here.
- **Arabic:** Modern Standard Arabic.
- **Polish:** the informal *ty* form is used in directions, as in most Polish navigation apps; Romanian uses the polite *dumneavoastră* form.

## Next

- **Left in English on purpose:** staff and venue-owner tools (mapping, survey, Official map editing, back office), the printed QR poster (it hangs beside English signs), and what is sent to the team in feedback.
- **To check with native speakers besides the wording:** plurals are written as "Hospitals: 5" in Polish, Romanian and Arabic to avoid number agreement; "Lost" on the feedback faces is masculine in Polish, Urdu and Punjabi.
- **Languages by area:** suggest each hospital's most spoken languages from the 2021 Census (main language by local authority, ONS table TS024) matched through each hospital's postcode. This needs the Census download, which could not be fetched where stage 1 was built; it belongs in the data pipeline (`scripts/nhs/`).
- **Stage 2:** German, Dutch, French, Danish and Arabic for the countries Findway lists, with the glossary also turning local map labels into English ("Notaufnahme" → Emergency).
