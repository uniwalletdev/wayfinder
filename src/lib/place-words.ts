// What people call hospital places, as against what the signs say. A visitor
// types "A&E" and the map has "Emergency Department"; "blood test" and the map
// has "Phlebotomy"; "echocardiogram" and the map has "Echo / ECG". Each group
// is words for the same kind of place: searching for one also searches for
// the others (src/lib/search.ts). Missed searches in the back office are where
// new ones come from.
export const PLACE_SYNONYMS: string[][] = [
  ["a&e", "a and e", "accident and emergency", "emergency department", "emergency", "casualty", "er", "emergency room"],
  ["urgent treatment centre", "utc", "minor injuries", "walk in centre", "urgent care"],
  ["same day emergency care", "sdec", "ambulatory care", "ambulatory"],
  ["x-ray", "xray", "x ray", "radiology", "imaging", "diagnostic imaging"],
  ["mri", "magnetic resonance", "mri scan", "radiology"],
  ["ct", "ct scan", "cat scan", "radiology"],
  ["ultrasound", "sonography", "ultrasound scan"],
  ["blood test", "blood tests", "bloods", "blood", "phlebotomy", "blood sampling"],
  ["echo", "echocardiogram", "echocardiography", "ecg", "ekg", "cardiology"],
  ["heart", "cardiology", "cardiac", "cardiothoracic"],
  ["toilet", "toilets", "loo", "wc", "bathroom", "restroom", "lavatory", "washroom"],
  ["cafe", "coffee", "food", "restaurant", "canteen", "cafeteria", "costa"],
  ["chemist", "pharmacy", "dispensary", "medicines"],
  ["childrens", "children", "child", "paediatrics", "paediatric", "pediatrics", "paeds", "peds", "kids"],
  ["maternity", "labour ward", "labor ward", "delivery suite", "birth centre", "antenatal", "postnatal", "obstetrics"],
  ["gynaecology", "gynecology", "gynae", "womens health"],
  ["endoscopy", "colonoscopy", "gastroscopy", "camera test", "bowel scope"],
  ["stomach", "gastroenterology", "gastro", "digestive"],
  ["diabetes", "diabetic", "endocrinology", "endocrine"],
  ["eye clinic", "eyes", "eye", "ophthalmology", "eye unit"],
  ["ent", "ear nose and throat", "ear nose throat", "otolaryngology"],
  ["hearing", "audiology"],
  ["skin", "dermatology"],
  ["cancer", "oncology", "chemotherapy", "chemo", "radiotherapy"],
  ["haematology", "hematology", "blood disorders"],
  ["kidney", "kidneys", "renal", "dialysis", "nephrology"],
  ["bones", "orthopaedics", "orthopedics", "fracture clinic", "trauma and orthopaedics"],
  ["lungs", "respiratory", "chest clinic", "breathing"],
  ["brain", "neurology", "neuro", "neurosciences"],
  ["mental health", "psychiatry", "psychiatric"],
  ["elderly", "older people", "care of the elderly", "geriatrics", "dementia", "memory clinic"],
  ["physio", "physiotherapy", "rehabilitation", "rehab"],
  ["surgery", "theatres", "operating theatre", "operating theatres"],
  ["day surgery", "day case", "day surgery unit"],
  ["outpatients", "outpatient", "out patients", "opd", "clinics"],
  ["entrance", "main entrance", "way in", "entry", "front door"],
  ["exit", "way out"],
  ["lift", "lifts", "elevator", "elevators"],
  ["stairs", "staircase", "stairwell"],
  ["car park", "car parking", "parking", "multi storey"],
  ["reception", "front desk", "information desk", "help desk", "enquiries"],
  ["chapel", "prayer room", "multi faith room", "multifaith", "quiet room", "chaplaincy"],
  ["cash machine", "atm", "cashpoint"],
  ["pals", "patient advice", "patient advice and liaison", "complaints"],
  ["fertility", "ivf", "assisted conception"],
  ["sexual health", "gum clinic"],
  ["shop", "shops", "wh smith", "whsmith", "retail"],
  ["intensive care", "icu", "itu", "critical care"],
  ["neonatal", "nicu", "scbu", "special care baby unit"],
]

// Words that say nothing about which place is meant, dropped from a search
// before matching: "Endoscopy department" is a search for Endoscopy.
// Words for a kind of place, not which one: in "Green clinic" or "Entrance 4"
// the other words say which, so a name that shares only this word ("Allergy
// Clinic", "Main Entrance") is not a match (src/lib/search.ts).
export const KIND_WORDS = new Set([
  "clinic", "clinics", "ward", "wards", "entrance", "entrances", "exit", "door", "gate", "lift", "lifts",
  "floor", "level", "wing", "block", "zone", "corridor", "office", "reception", "lounge", "bay",
])

export const FILLER_WORDS = new Set([
  "the", "a", "an", "of", "and", "to", "at", "in", "for", "on", "my", "me", "is", "where", "wheres", "find", "please",
  "department", "dept", "hospital", "nhs", "trust", "unit", "centre", "center", "area", "room", "suite", "building", "service", "services",
])
