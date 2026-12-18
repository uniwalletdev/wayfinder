import { Venue } from "../types"
import { GOSH_VENUE } from "./gosh"
import { ST_GEORGES_VENUE } from "./st-georges"
import { CUH_VENUE } from "./cuh"
import { CANNERY_TRAILS_VENUE } from "./cannery-trails"
import { JOHNS_HOPKINS_HOSPITAL_VENUE } from "./johns-hopkins-hospital"
import { ST_THOMAS_HOSPITAL_VENUE } from "./st-thomas-hospital"
import { CLEVELAND_CLINIC_MAIN_CAMPUS_VENUE } from "./cleveland-clinic-main-campus"
import { CEDARS_SINAI_MEDICAL_CENTER_VENUE } from "./cedars-sinai-medical-center"
import { BAPTIST_MEDICAL_CENTER_SAN_ANTONIO_VENUE } from "./baptist-medical-center-san-antonio"
import { MEDICAL_CITY_DALLAS_VENUE } from "./medical-city-dallas"
import { HOUSTON_METHODIST_HOSPITAL_VENUE } from "./houston-methodist-hospital"
import { KINGS_COLLEGE_HOSPITAL_VENUE } from "./kings-college-hospital"
import { LEICESTER_ROYAL_INFIRMARY_VENUE } from "./leicester-royal-infirmary"
import { MAYO_CLINIC_DOWNTOWN_CAMPUS_VENUE } from "./mayo-clinic-downtown-campus"
import { MAYO_CLINIC_SAINT_MARYS_CAMPUS_VENUE } from "./mayo-clinic-saint-marys-campus"
import { MAYO_CLINIC_SCOTTSDALE_CAMPUS_VENUE } from "./mayo-clinic-scottsdale-campus"
import { MAYO_CLINIC_PHOENIX_CAMPUS_VENUE } from "./mayo-clinic-phoenix-campus"
import { NEWYORK_PRESBYTERIAN_WEILL_CORNELL_VENUE } from "./newyork-presbyterian-weill-cornell"
import { PRINCESS_ROYAL_UNIVERSITY_HOSPITAL_VENUE } from "./princess-royal-university-hospital"
import { ORPINGTON_HOSPITAL_VENUE } from "./orpington-hospital"
import { UNIVERSITY_COLLEGE_HOSPITAL_VENUE } from "./university-college-hospital"
import { ROYAL_LONDON_HOSPITAL_FOR_INTEGRATED_MEDICINE_VENUE } from "./royal-london-hospital-for-integrated-medicine"
import { WASHINGTON_DC_VA_MEDICAL_CENTER_VENUE } from "./washington-dc-va-medical-center"
import { WEXHAM_PARK_HOSPITAL_VENUE } from "./wexham-park-hospital"
import { THE_WHITTINGTON_HOSPITAL_VENUE } from "./the-whittington-hospital"
import { GUYS_HOSPITAL_VENUE } from "./guys-hospital"
import { TRAFFORD_VENUE } from "./trafford"
import { SALFORD_ROYAL_HOSPITAL_VENUE } from "./salford-royal-hospital"
import { QEH_VENUE } from "./qeh"
import { UHL_VENUE } from "./uhl"
import { BARTS_VENUE } from "./barts"
import { ST_MARYS_VENUE } from "./st-marys"
import { RLH_VENUE } from "./rlh"
import { NUH_VENUE } from "./nuh"
import { MEH_VENUE } from "./meh"
import { WXH_VENUE } from "./wxh"
import { QUEENS_VENUE } from "./queens"
import { KGH_VENUE } from "./kgh"
import { BROOMFIELD_VENUE } from "./broomfield"
import { BASILDON_VENUE } from "./basildon"
import { QMH_VENUE } from "./qmh"
import { CHARING_CROSS_VENUE } from "./charing-cross"
import { HAMMERSMITH_VENUE } from "./hammersmith"
import { QCCH_VENUE } from "./qcch"
import { WESTERN_EYE_VENUE } from "./western-eye"
import { BWH_VENUE } from "./bwh"
import { QEHB_VENUE } from "./qehb"
import { NMGH_VENUE } from "./nmgh"
import { OXFORD_ROAD_VENUE } from "./oxford-road"
import { WYTHENSHAWE_VENUE } from "./wythenshawe"
import { GENERATED_SHEET_VENUES } from "./generated-sheets"
import { NHS_HOSPITAL_VENUES } from "./nhs-hospitals"

// Registry of every venue the app knows about, as full objects. Used on the
// server (the landing page, the sitemap) and by the pipeline scripts. The
// CLIENT must not import this: it pulls in every mapped hospital's interior.
// The app goes through catalog.ts, which lists venues from a generated summary
// and loads each one's module on demand. User-created venues are layered on
// top at runtime via the `extra` argument so this module stays free of
// browser/storage concerns.

// Fully-mapped venues (real interior floor plans) come first, then the located
// NHS hospital directory. The order drives the picker: mapped places first.
export const SEED_VENUES: Venue[] = [
  GOSH_VENUE,
  ST_GEORGES_VENUE,
  CUH_VENUE,
  QEH_VENUE,
  UHL_VENUE,
  BARTS_VENUE,
  ST_MARYS_VENUE,
  RLH_VENUE,
  NUH_VENUE,
  MEH_VENUE,
  WXH_VENUE,
  QUEENS_VENUE,
  KGH_VENUE,
  BROOMFIELD_VENUE,
  BASILDON_VENUE,
  QMH_VENUE,
  // Sheet-derived venues rebuilt from trusts' own published site maps
  // (scripts/maps/build-venues.mjs).
  CHARING_CROSS_VENUE,
  HAMMERSMITH_VENUE,
  QCCH_VENUE,
  WESTERN_EYE_VENUE,
  BWH_VENUE,
  QEHB_VENUE,
  NMGH_VENUE,
  OXFORD_ROAD_VENUE,
  WYTHENSHAWE_VENUE,
  CANNERY_TRAILS_VENUE,
  // Built from the hospital's own map by scripts/maps/curated-sheet.mjs
  // (data/curated/): the first mapped hospital outside the UK, then the maps
  // supplied in November 2026.
  JOHNS_HOPKINS_HOSPITAL_VENUE,
  ST_THOMAS_HOSPITAL_VENUE,
  CLEVELAND_CLINIC_MAIN_CAMPUS_VENUE,
  CEDARS_SINAI_MEDICAL_CENTER_VENUE,
  BAPTIST_MEDICAL_CENTER_SAN_ANTONIO_VENUE,
  MEDICAL_CITY_DALLAS_VENUE,
  HOUSTON_METHODIST_HOSPITAL_VENUE,
  KINGS_COLLEGE_HOSPITAL_VENUE,
  LEICESTER_ROYAL_INFIRMARY_VENUE,
  MAYO_CLINIC_DOWNTOWN_CAMPUS_VENUE,
  MAYO_CLINIC_SAINT_MARYS_CAMPUS_VENUE,
  MAYO_CLINIC_SCOTTSDALE_CAMPUS_VENUE,
  MAYO_CLINIC_PHOENIX_CAMPUS_VENUE,
  NEWYORK_PRESBYTERIAN_WEILL_CORNELL_VENUE,
  PRINCESS_ROYAL_UNIVERSITY_HOSPITAL_VENUE,
  ORPINGTON_HOSPITAL_VENUE,
  UNIVERSITY_COLLEGE_HOSPITAL_VENUE,
  ROYAL_LONDON_HOSPITAL_FOR_INTEGRATED_MEDICINE_VENUE,
  // From a visitor's photo of its Fourth Floor sign (December 2026).
  WASHINGTON_DC_VA_MEDICAL_CENTER_VENUE,
  // From a visitor's photo of its site sign (December 2026).
  WEXHAM_PARK_HOSPITAL_VENUE,
  // From a visitor's photo of its site map and directory (December 2026).
  THE_WHITTINGTON_HOSPITAL_VENUE,
  // From a visitor's photo of its campus map (December 2026).
  GUYS_HOSPITAL_VENUE,
  // From a visitor's photo of its site map and directory (December 2026);
  // it replaces the venue built from the trust's sheet, which sat 1 km east.
  TRAFFORD_VENUE,
  SALFORD_ROYAL_HOSPITAL_VENUE,
  // Venues built automatically from trust site maps found by the ingestion
  // pipeline (scripts/nhs/). Generated as one module so this list doesn't need
  // an import line per hospital as the batch grows. They come after the
  // hand-built venues — their placement is derived rather than checked by eye —
  // but ahead of the location-only directory, keeping "mapped places first".
  ...GENERATED_SHEET_VENUES,
  ...NHS_HOSPITAL_VENUES,
]

// The helpers the app uses (default venue, opening floor, creating a venue)
// live in core.ts so the client can import them without this registry.
export { DEFAULT_VENUE, openingFloor, slugify, createVenue, type NewVenueInput } from "./core"

export function getVenueBySlug(slug: string, extra: Venue[] = []): Venue | undefined {
  return [...SEED_VENUES, ...extra].find((v) => v.slug === slug)
}

export function getVenueById(id: string, extra: Venue[] = []): Venue | undefined {
  return [...SEED_VENUES, ...extra].find((v) => v.id === id)
}

// Public venues are discoverable by anyone. Unlisted/private venues are
// deliberately excluded here — they surface only to people with the link or an
// explicit grant (enforced for real once accounts land in a later phase).
export function listPublicVenues(extra: Venue[] = []): Venue[] {
  return [...SEED_VENUES, ...extra].filter((v) => v.visibility === "public")
}
