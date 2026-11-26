// GENERATED FILE — do not edit by hand.
//
// Written by scripts/nhs/generate-registry.mjs. Collects the venues built
// automatically from NHS trust site-map PDFs discovered by the ingestion
// pipeline, so src/lib/venues/index.ts doesn't need an import line per
// hospital as the batch grows.
//
// Placement for these is derived, not hand-tuned: the centre comes from the NHS
// ODS register and the scale from the site's OpenStreetMap footprint. They are
// left unverified until someone checks the sheet against the map.
//
// Source maps remain the copyright of the publishing trust; each sheet's origin
// URL is recorded in data/plan-sources.json.

import { Venue } from "../types"
import { A5_SITE_MAP_OF_STRATFORD_HOSPITAL_JULY_2025_UPDATE_VENUE } from "./a5-site-map-of-stratford-hospital-july-2025-update"
import { ALEX_MAP_A4_VENUE } from "./alex-map-a4"
import { BISHOP_AUCKLAND_FLOOR_PLAN_2023_VENUE } from "./bishop-auckland-floor-plan-2023"
import { CGH_COLOUR_MAP_1126_V1_MODEL_1_VENUE } from "./cgh-colour-map-1126-v1-model-1"
import { CH_HOSPITAL_SITEMAP_VENUE } from "./ch-hospital-sitemap"
import { CHELSEA_AND_WESTMINSTER_HOSPITAL_SITE_MAP_VENUE } from "./chelsea-and-westminster-hospital-site-map"
import { COMMUNITY_DIAGNOSTIC_CENTRE_SITE_MAP_VENUE } from "./community-diagnostic-centre-site-map"
import { DERRIFORD_HOSPITAL_SITE_MAPPDF_VENUE } from "./derriford-hospital-site-mappdf"
import { DIANA_PRINCESS_OF_WALES_HOSPITAL_INTERNAL_2D_2025_VENUE } from "./diana-princess-of-wales-hospital-internal-2d-2025"
import { DOWNLOAD_CFM_3_VENUE } from "./download-cfm-3"
import { DOWNLOAD_CFM_5_VENUE } from "./download-cfm-5"
import { DOWNLOAD_CFM_9_VENUE } from "./download-cfm-9"
import { DOWNLOAD_MAP_OF_ALL_FLOORS_AT_SIR_ROBERT_PEEL_COMMUNITY_HOSPITAL_OPENS_IN_NEW_WINDOW_VENUE } from "./download-map-of-all-floors-at-sir-robert-peel-community-hospital-opens-in-new-window"
import { EALING_HOSPITAL_SITE_MAP_VENUE } from "./ealing-hospital-site-map"
import { EXTERNAL_SITE_MAP_NORTH_TEES_2019_VENUE } from "./external-site-map-north-tees-2019"
import { FORDCOMBE_HOSPITAL_MAPPDF_VENUE } from "./fordcombe-hospital-mappdf"
import { FRIARAGE_SITE_MAP_JULY_2025_VENUE } from "./friarage-site-map-july-2025"
import { GRANTHAM_AND_DISTRICT_HOSPITAL_MAP_VENUE } from "./grantham-and-district-hospital-map"
import { GRH_COLOUR_MAP_1126_V1_VENUE } from "./grh-colour-map-1126-v1"
import { HGS_SOLIHULL_MAP_VENUE } from "./hgs-solihull-map"
import { HOSPITAL_MAP_EXTERNAL_2025_VENUE } from "./hospital-map-external-2025"
import { HULL_ROYAL_INFIRMARY_SITE_MAP_VENUE } from "./hull-royal-infirmary-site-map"
import { INTERNAL_SITE_MAP_HARTLEPOOL_2018_VENUE } from "./internal-site-map-hartlepool-2018"
import { INTERNAL_SITE_MAP_NORTH_TEES_2019_VENUE } from "./internal-site-map-north-tees-2019"
import { JAMES_COOK_CAMPUS_MAP_JUL25_VENUE } from "./james-cook-campus-map-jul25"
import { JR_HOSPITAL_SITEMAP_VENUE } from "./jr-hospital-sitemap"
import { LEVEL_3_FLOORPLAN_CUH_MAP_VENUE } from "./level-3-floorplan-cuh-map"
import { LINCOLN_COUNTY_HOSPITAL_VENUE } from "./lincoln-county-hospital"
import { LISTER_MAP_2026_VENUE } from "./lister-map-2026"
import { LOUTH_HOSPITAL_SITE_YOU_ARE_HERE_V2_VENUE } from "./louth-hospital-site-you-are-here-v2"
import { MACCLESFIELD_DISTRICT_GENERAL_HOSPITAL_VENUE } from "./macclesfield-district-general-hospital"
import { MAIDSTONE_HOSPITAL_MAPPDF_VENUE } from "./maidstone-hospital-mappdf"
import { MAP_HGS_GOOD_HOPE_VENUE } from "./map-hgs-good-hope"
import { MAP_HGS_HEARTLANDS_VENUE } from "./map-hgs-heartlands"
import { NGH_HOSPITAL_MAP_VENUE } from "./ngh-hospital-map"
import { NOC_SITE_MAP_VENUE } from "./noc-site-map"
import { NORTH_DEVON_2D_MAP_VENUE } from "./north-devon-2d-map"
import { NORTHWICK_PARK_HOSPITAL_SITE_MAP_VENUE } from "./northwick-park-hospital-site-map"
import { ORMSKIRK_SITE_MAP_A3_VENUE } from "./ormskirk-site-map-a3"
import { PILGRIM_GROUND_FLOOR_VENUE } from "./pilgrim-ground-floor"
import { PINDERFIELDS_HOSPITAL_MAP_VENUE } from "./pinderfields-hospital-map"
import { PRINCESS_ANNE_HOSPITAL_VENUE } from "./princess-anne-hospital"
import { PRINCESS_OF_WALES_COMMUNITY_HOSPITAL_SITE_MAP_VENUE } from "./princess-of-wales-community-hospital-site-map"
import { QEH_SITE_MAP_WITH_WARDSSEP2026PDF_VENUE } from "./qeh-site-map-with-wardssep2026pdf"
import { RUH_DIRECTORY_MAP_VENUE } from "./ruh-directory-map"
import { SGH_SITE_MAP_VENUE } from "./sgh-site-map"
import { SITE_1253769_HULL_TEACHING_CASTLE_HILL_MAP_VENUE } from "./site-1253769-hull-teaching-castle-hill-map"
import { SITE_6458_WEST_PARK_REHABILITATION_HOSPITAL_VENUE } from "./site-6458-west-park-rehabilitation-hospital"
import { SOUTHPORT_HOSPITAL_SITE_MAP_A3_SEPT_2024_VENUE } from "./southport-hospital-site-map-a3-sept-2024"
import { SPRINGFIELD_SITE_MAP_VENUE } from "./springfield-site-map"
import { STOKE_MANDEVILLE_HOSPITAL_MAP_OF_SITE_DECEMBER_2023_2_VENUE } from "./stoke-mandeville-hospital-map-of-site-december-2023-2"
import { THE_SHREWSBURY_AND_TELFORD_HOSPITAL_NHS_TRUST_MAP_VENUE } from "./the-shrewsbury-and-telford-hospital-nhs-trust-map"
import { TORBAY_HOSPITAL_MAP_VENUE } from "./torbay-hospital-map"
import { TRUST_MAP_JUNE_2026_VENUE } from "./trust-map-june-2026"
import { TUNBRIDGE_WELLS_HOSPITAL_MAPPDF_VENUE } from "./tunbridge-wells-hospital-mappdf"
import { WEST_MIDDLESEX_UNIVERSITY_HOSPITAL_SITE_MAP_VENUE } from "./west-middlesex-university-hospital-site-map"
import { WHISTON_SITE_MAP_FULL_SITE_VENUE } from "./whiston-site-map-full-site"
import { WYCOMBE_HOSPITAL_SITE_MAP_VENUE } from "./wycombe-hospital-site-map"

// 58 venue(s) built from published trust site maps.
export const GENERATED_SHEET_VENUES: Venue[] = [
  A5_SITE_MAP_OF_STRATFORD_HOSPITAL_JULY_2025_UPDATE_VENUE,
  ALEX_MAP_A4_VENUE,
  BISHOP_AUCKLAND_FLOOR_PLAN_2023_VENUE,
  CGH_COLOUR_MAP_1126_V1_MODEL_1_VENUE,
  CH_HOSPITAL_SITEMAP_VENUE,
  CHELSEA_AND_WESTMINSTER_HOSPITAL_SITE_MAP_VENUE,
  COMMUNITY_DIAGNOSTIC_CENTRE_SITE_MAP_VENUE,
  DERRIFORD_HOSPITAL_SITE_MAPPDF_VENUE,
  DIANA_PRINCESS_OF_WALES_HOSPITAL_INTERNAL_2D_2025_VENUE,
  DOWNLOAD_CFM_3_VENUE,
  DOWNLOAD_CFM_5_VENUE,
  DOWNLOAD_CFM_9_VENUE,
  DOWNLOAD_MAP_OF_ALL_FLOORS_AT_SIR_ROBERT_PEEL_COMMUNITY_HOSPITAL_OPENS_IN_NEW_WINDOW_VENUE,
  EALING_HOSPITAL_SITE_MAP_VENUE,
  EXTERNAL_SITE_MAP_NORTH_TEES_2019_VENUE,
  FORDCOMBE_HOSPITAL_MAPPDF_VENUE,
  FRIARAGE_SITE_MAP_JULY_2025_VENUE,
  GRANTHAM_AND_DISTRICT_HOSPITAL_MAP_VENUE,
  GRH_COLOUR_MAP_1126_V1_VENUE,
  HGS_SOLIHULL_MAP_VENUE,
  HOSPITAL_MAP_EXTERNAL_2025_VENUE,
  HULL_ROYAL_INFIRMARY_SITE_MAP_VENUE,
  INTERNAL_SITE_MAP_HARTLEPOOL_2018_VENUE,
  INTERNAL_SITE_MAP_NORTH_TEES_2019_VENUE,
  JAMES_COOK_CAMPUS_MAP_JUL25_VENUE,
  JR_HOSPITAL_SITEMAP_VENUE,
  LEVEL_3_FLOORPLAN_CUH_MAP_VENUE,
  LINCOLN_COUNTY_HOSPITAL_VENUE,
  LISTER_MAP_2026_VENUE,
  LOUTH_HOSPITAL_SITE_YOU_ARE_HERE_V2_VENUE,
  MACCLESFIELD_DISTRICT_GENERAL_HOSPITAL_VENUE,
  MAIDSTONE_HOSPITAL_MAPPDF_VENUE,
  MAP_HGS_GOOD_HOPE_VENUE,
  MAP_HGS_HEARTLANDS_VENUE,
  NGH_HOSPITAL_MAP_VENUE,
  NOC_SITE_MAP_VENUE,
  NORTH_DEVON_2D_MAP_VENUE,
  NORTHWICK_PARK_HOSPITAL_SITE_MAP_VENUE,
  ORMSKIRK_SITE_MAP_A3_VENUE,
  PILGRIM_GROUND_FLOOR_VENUE,
  PINDERFIELDS_HOSPITAL_MAP_VENUE,
  PRINCESS_ANNE_HOSPITAL_VENUE,
  PRINCESS_OF_WALES_COMMUNITY_HOSPITAL_SITE_MAP_VENUE,
  QEH_SITE_MAP_WITH_WARDSSEP2026PDF_VENUE,
  RUH_DIRECTORY_MAP_VENUE,
  SGH_SITE_MAP_VENUE,
  SITE_1253769_HULL_TEACHING_CASTLE_HILL_MAP_VENUE,
  SITE_6458_WEST_PARK_REHABILITATION_HOSPITAL_VENUE,
  SOUTHPORT_HOSPITAL_SITE_MAP_A3_SEPT_2024_VENUE,
  SPRINGFIELD_SITE_MAP_VENUE,
  STOKE_MANDEVILLE_HOSPITAL_MAP_OF_SITE_DECEMBER_2023_2_VENUE,
  THE_SHREWSBURY_AND_TELFORD_HOSPITAL_NHS_TRUST_MAP_VENUE,
  TORBAY_HOSPITAL_MAP_VENUE,
  TRUST_MAP_JUNE_2026_VENUE,
  TUNBRIDGE_WELLS_HOSPITAL_MAPPDF_VENUE,
  WEST_MIDDLESEX_UNIVERSITY_HOSPITAL_SITE_MAP_VENUE,
  WHISTON_SITE_MAP_FULL_SITE_VENUE,
  WYCOMBE_HOSPITAL_SITE_MAP_VENUE,
]
