// Hospital words in each language: shown beside the English sign wording in
// directions ("Radiology (রেডিওলজি)"), and used to find places when someone
// searches in their own language ("apteka" finds the Pharmacy). Pure.
//
// UK hospital signs are in English, so the English stays the main word and
// the translation helps the reader match it. Names (Kangaroo Ward, the Disney
// Reef) are never translated. Drafts until checked by native speakers
// (docs/languages.md).

import type { Lang, OtherLang } from "./languages"

type Words = Record<OtherLang, string>
interface Term {
  en: string
  // Other English wordings of the same thing found on maps and signs.
  also?: string[]
  t: Words
}

const w = (pl: string, ro: string, pa: string, ur: string, bn: string, ar: string): Words => ({ pl, ro, pa, ur, bn, ar })

export const GLOSSARY: Term[] = [
  { en: "Accident & Emergency", also: ["A&E", "A & E", "Emergency Department", "Emergency", "ED", "Casualty"], t: w("SOR (oddział ratunkowy)", "Urgențe", "ਐਮਰਜੈਂਸੀ ਵਿਭਾਗ", "ایمرجنسی", "জরুরি বিভাগ", "الطوارئ") },
  { en: "Urgent Treatment Centre", also: ["UTC"], t: w("Punkt pomocy doraźnej", "Centru de tratament de urgență", "ਤੁਰੰਤ ਇਲਾਜ ਕੇਂਦਰ", "فوری علاج کا مرکز", "জরুরি চিকিৎসা কেন্দ্র", "مركز العلاج العاجل") },
  { en: "Main Entrance", t: w("Wejście główne", "Intrarea principală", "ਮੁੱਖ ਦਰਵਾਜ਼ਾ", "مرکزی دروازہ", "প্রধান প্রবেশপথ", "المدخل الرئيسي") },
  { en: "Entrance", t: w("Wejście", "Intrare", "ਦਰਵਾਜ਼ਾ", "داخلی دروازہ", "প্রবেশপথ", "المدخل") },
  { en: "Exit", t: w("Wyjście", "Ieșire", "ਬਾਹਰ ਜਾਣ ਦਾ ਰਸਤਾ", "باہر نکلنے کا راستہ", "বাহির পথ", "المخرج") },
  { en: "Main Reception", t: w("Recepcja główna", "Recepția principală", "ਮੁੱਖ ਰਿਸੈਪਸ਼ਨ", "مرکزی استقبالیہ", "প্রধান অভ্যর্থনা", "الاستقبال الرئيسي") },
  { en: "Reception", t: w("Recepcja", "Recepție", "ਰਿਸੈਪਸ਼ਨ", "استقبالیہ", "অভ্যর্থনা", "الاستقبال") },
  { en: "Information", also: ["Information Desk", "Help Desk"], t: w("Informacja", "Informații", "ਜਾਣਕਾਰੀ", "معلومات", "তথ্য", "الاستعلامات") },
  { en: "Lift", also: ["Lifts", "Elevator", "Elevators", "Lift Lobby"], t: w("Winda", "Lift", "ਲਿਫ਼ਟ", "لفٹ", "লিফট", "المصعد") },
  { en: "Stairs", also: ["Stair", "Staircase", "Stairwell"], t: w("Schody", "Scări", "ਪੌੜੀਆਂ", "سیڑھیاں", "সিঁড়ি", "الدرج") },
  { en: "Accessible Toilet", also: ["Disabled Toilet", "Accessible WC", "Disabled WC"], t: w("Toaleta dla osób z niepełnosprawnościami", "Toaletă pentru persoane cu dizabilități", "ਅਪਾਹਜਾਂ ਲਈ ਪਖ਼ਾਨਾ", "معذور افراد کے لیے بیت الخلاء", "প্রতিবন্ধীদের জন্য টয়লেট", "دورة مياه لذوي الإعاقة") },
  { en: "Toilets", also: ["Toilet", "WC", "Lavatory", "Restroom", "Restrooms"], t: w("Toalety", "Toalete", "ਪਖ਼ਾਨੇ", "بیت الخلاء", "টয়লেট", "دورات المياه") },
  { en: "Baby Change", also: ["Baby Changing"], t: w("Przewijak", "Loc pentru schimbat bebelușul", "ਬੱਚੇ ਦਾ ਡਾਇਪਰ ਬਦਲਣ ਦੀ ਥਾਂ", "بچوں کا ڈائپر بدلنے کی جگہ", "শিশুর ডায়াপার বদলানোর জায়গা", "غرفة تغيير الحفاضات") },
  { en: "Pharmacy", also: ["Dispensary", "Chemist", "Outpatient Pharmacy"], t: w("Apteka", "Farmacie", "ਫ਼ਾਰਮੇਸੀ (ਦਵਾਈਆਂ)", "فارمیسی (دواخانہ)", "ফার্মেসি", "الصيدلية") },
  { en: "Radiology", also: ["Imaging", "Diagnostic Imaging", "Medical Imaging"], t: w("Radiologia (RTG)", "Radiologie", "ਐਕਸ-ਰੇ ਵਿਭਾਗ", "ایکسرے کا شعبہ", "রেডিওলজি (এক্স-রে)", "الأشعة") },
  { en: "X-ray", also: ["X-Ray", "Xray"], t: w("RTG", "Radiografie", "ਐਕਸ-ਰੇ", "ایکسرے", "এক্স-রে", "الأشعة السينية") },
  { en: "MRI", also: ["MRI Scan"], t: w("Rezonans magnetyczny", "RMN", "ਐਮਆਰਆਈ ਸਕੈਨ", "ایم آر آئی", "এমআরআই", "الرنين المغناطيسي") },
  { en: "CT", also: ["CT Scan", "CT Scanner"], t: w("Tomografia komputerowa", "Tomografie computerizată", "ਸੀਟੀ ਸਕੈਨ", "سی ٹی اسکین", "সিটি স্ক্যান", "الأشعة المقطعية") },
  { en: "Ultrasound", t: w("USG", "Ecografie", "ਅਲਟਰਾਸਾਊਂਡ", "الٹراساؤنڈ", "আল্ট্রাসাউন্ড", "الموجات فوق الصوتية") },
  { en: "Blood Tests", also: ["Blood Test", "Phlebotomy", "Blood Room"], t: w("Pobieranie krwi", "Recoltare sânge", "ਖ਼ੂਨ ਦੀ ਜਾਂਚ", "خون کے ٹیسٹ", "রক্ত পরীক্ষা", "تحاليل الدم") },
  { en: "Pathology", also: ["Laboratory", "Lab"], t: w("Laboratorium", "Laborator", "ਲੈਬ", "لیبارٹری", "ল্যাব", "المختبر") },
  { en: "Outpatients", also: ["Outpatient Department", "Outpatient Clinic", "Outpatients Department", "OPD"], t: w("Przychodnia przyszpitalna", "Ambulatoriu", "ਬਾਹਰੀ ਮਰੀਜ਼ ਵਿਭਾਗ", "او پی ڈی (بیرونی مریض)", "বহির্বিভাগ", "العيادات الخارجية") },
  { en: "Clinic", t: w("Poradnia", "Clinică", "ਕਲੀਨਿਕ", "کلینک", "ক্লিনিক", "العيادة") },
  { en: "Ward", t: w("Oddział", "Secție", "ਵਾਰਡ", "وارڈ", "ওয়ার্ড", "الجناح") },
  { en: "Maternity", also: ["Labour Ward", "Delivery Suite", "Birth Centre", "Birthing Centre"], t: w("Oddział położniczy", "Maternitate", "ਜਣੇਪਾ ਵਿਭਾਗ", "زچگی کا شعبہ", "প্রসূতি বিভাগ", "قسم الولادة") },
  { en: "Antenatal", also: ["Antenatal Clinic"], t: w("Poradnia dla kobiet w ciąży", "Consultații prenatale", "ਗਰਭਵਤੀ ਔਰਤਾਂ ਦਾ ਕਲੀਨਿਕ", "حاملہ خواتین کا کلینک", "প্রসবপূর্ব ক্লিনিক", "عيادة الحوامل") },
  { en: "Neonatal", also: ["Neonatal Unit", "NICU", "SCBU"], t: w("Oddział noworodkowy", "Neonatologie", "ਨਵਜੰਮੇ ਬੱਚਿਆਂ ਦਾ ਵਿਭਾਗ", "نوزائیدہ بچوں کا شعبہ", "নবজাতক বিভাগ", "قسم حديثي الولادة") },
  { en: "Children's", also: ["Paediatrics", "Paediatric", "Children's Ward", "Children's Outpatients"], t: w("Oddział dziecięcy", "Pediatrie", "ਬੱਚਿਆਂ ਦਾ ਵਿਭਾਗ", "بچوں کا شعبہ", "শিশু বিভাগ", "قسم الأطفال") },
  { en: "Cardiology", also: ["Heart Centre", "Cardiac"], t: w("Kardiologia", "Cardiologie", "ਦਿਲ ਦੇ ਰੋਗਾਂ ਦਾ ਵਿਭਾਗ", "امراضِ قلب", "হৃদরোগ বিভাগ", "أمراض القلب") },
  { en: "Oncology", also: ["Cancer Centre", "Cancer"], t: w("Onkologia", "Oncologie", "ਕੈਂਸਰ ਵਿਭਾਗ", "کینسر کا شعبہ", "ক্যান্সার বিভাগ", "الأورام") },
  { en: "Chemotherapy", also: ["Chemo"], t: w("Chemioterapia", "Chimioterapie", "ਕੀਮੋਥੈਰੇਪੀ", "کیموتھراپی", "কেমোথেরাপি", "العلاج الكيميائي") },
  { en: "Radiotherapy", t: w("Radioterapia", "Radioterapie", "ਰੇਡੀਓਥੈਰੇਪੀ", "ریڈیوتھراپی", "রেডিওথেরাপি", "العلاج الإشعاعي") },
  { en: "Dialysis", also: ["Renal Dialysis", "Renal Unit", "Renal", "Kidney"], t: w("Stacja dializ", "Dializă", "ਡਾਇਲਸਿਸ (ਗੁਰਦੇ)", "ڈائیلاسز (گردے)", "ডায়ালাইসিস (কিডনি)", "غسيل الكلى") },
  { en: "Eye", also: ["Eye Clinic", "Eye Unit", "Ophthalmology", "Eye Department"], t: w("Okulistyka", "Oftalmologie", "ਅੱਖਾਂ ਦਾ ਵਿਭਾਗ", "آنکھوں کا شعبہ", "চক্ষু বিভাগ", "العيون") },
  { en: "ENT", also: ["Ear, Nose and Throat", "Ear Nose and Throat", "Ear, Nose & Throat"], t: w("Laryngologia", "ORL", "ਕੰਨ, ਨੱਕ ਅਤੇ ਗਲਾ ਵਿਭਾਗ", "کان، ناک اور گلا", "নাক, কান ও গলা বিভাগ", "الأنف والأذن والحنجرة") },
  { en: "Dental", also: ["Dentist", "Dental Hospital", "Oral Surgery"], t: w("Stomatologia", "Stomatologie", "ਦੰਦਾਂ ਦਾ ਵਿਭਾਗ", "دانتوں کا شعبہ", "দন্ত বিভাগ", "طب الأسنان") },
  { en: "Fracture Clinic", t: w("Poradnia urazowa", "Clinica de fracturi", "ਟੁੱਟੀਆਂ ਹੱਡੀਆਂ ਦਾ ਕਲੀਨਿਕ", "فریکچر کلینک", "ভাঙা হাড়ের ক্লিনিক", "عيادة الكسور") },
  { en: "Orthopaedics", also: ["Orthopaedic", "Trauma and Orthopaedics"], t: w("Ortopedia", "Ortopedie", "ਹੱਡੀਆਂ ਦਾ ਵਿਭਾਗ", "ہڈیوں کا شعبہ", "অস্থি বিভাগ", "جراحة العظام") },
  { en: "Physiotherapy", also: ["Physio"], t: w("Fizjoterapia", "Fizioterapie", "ਫ਼ਿਜ਼ੀਓਥੈਰੇਪੀ", "فزیوتھراپی", "ফিজিওথেরাপি", "العلاج الطبيعي") },
  { en: "Dermatology", also: ["Skin Clinic"], t: w("Dermatologia", "Dermatologie", "ਚਮੜੀ ਦੇ ਰੋਗਾਂ ਦਾ ਵਿਭਾਗ", "جلد کا شعبہ", "চর্মরোগ বিভাগ", "الأمراض الجلدية") },
  { en: "Neurology", t: w("Neurologia", "Neurologie", "ਦਿਮਾਗ਼ ਅਤੇ ਨਸਾਂ ਦਾ ਵਿਭਾਗ", "دماغ اور اعصاب کا شعبہ", "স্নায়ুরোগ বিভাগ", "الأعصاب") },
  { en: "Respiratory", also: ["Chest Clinic", "Lung Function"], t: w("Pulmonologia", "Pneumologie", "ਫੇਫੜਿਆਂ ਦਾ ਵਿਭਾਗ", "پھیپھڑوں کا شعبہ", "ফুসফুস বিভাগ", "الأمراض التنفسية") },
  { en: "Diabetes", also: ["Diabetes Centre", "Endocrinology"], t: w("Poradnia diabetologiczna", "Diabet", "ਸ਼ੂਗਰ ਦਾ ਕਲੀਨਿਕ", "ذیابیطس (شوگر) کلینک", "ডায়াবেটিস বিভাগ", "السكري") },
  { en: "Endoscopy", t: w("Endoskopia", "Endoscopie", "ਐਂਡੋਸਕੋਪੀ", "اینڈوسکوپی", "এন্ডোস্কোপি", "التنظير") },
  { en: "Day Surgery", also: ["Day Surgery Unit", "Day Case Unit"], t: w("Chirurgia jednego dnia", "Chirurgie de zi", "ਇੱਕ ਦਿਨ ਦੀ ਸਰਜਰੀ", "ایک دن کی سرجری", "ডে সার্জারি", "جراحة اليوم الواحد") },
  { en: "Theatres", also: ["Operating Theatres", "Theatre"], t: w("Blok operacyjny", "Blocul operator", "ਓਪਰੇਸ਼ਨ ਥੀਏਟਰ", "آپریشن تھیٹر", "অপারেশন থিয়েটার", "غرف العمليات") },
  { en: "Intensive Care", also: ["ICU", "ITU", "Critical Care"], t: w("Oddział intensywnej terapii", "Terapie intensivă", "ਇੰਟੈਂਸਿਵ ਕੇਅਰ", "انتہائی نگہداشت", "নিবিড় পরিচর্যা (আইসিইউ)", "العناية المركزة") },
  { en: "Admissions", also: ["Admissions Lounge"], t: w("Izba przyjęć", "Internări", "ਦਾਖ਼ਲਾ", "داخلہ", "ভর্তি", "الدخول") },
  { en: "Discharge Lounge", t: w("Poczekalnia dla wypisywanych", "Sala de externare", "ਛੁੱਟੀ ਵਾਲਾ ਕਮਰਾ", "ڈسچارج لاؤنج", "ছুটির লাউঞ্জ", "صالة الخروج") },
  { en: "Waiting Room", also: ["Waiting Area"], t: w("Poczekalnia", "Sala de așteptare", "ਉਡੀਕ ਕਮਰਾ", "انتظار گاہ", "অপেক্ষা কক্ষ", "غرفة الانتظار") },
  { en: "Café", also: ["Cafe", "Restaurant", "Canteen", "Coffee Shop"], t: w("Kawiarnia", "Cafenea", "ਕੈਫ਼ੇ", "کیفے", "ক্যাফে", "المقهى") },
  { en: "Shop", t: w("Sklep", "Magazin", "ਦੁਕਾਨ", "دکان", "দোকান", "المتجر") },
  { en: "Car Park", also: ["Parking", "Multi-storey Car Park"], t: w("Parking", "Parcare", "ਕਾਰ ਪਾਰਕਿੰਗ", "کار پارکنگ", "গাড়ি পার্কিং", "موقف السيارات") },
  { en: "Cash Machine", also: ["ATM", "Cashpoint"], t: w("Bankomat", "Bancomat", "ਏਟੀਐਮ", "اے ٹی ایم", "এটিএম", "صراف آلي") },
  { en: "Prayer Room", also: ["Chapel", "Multi-faith Room", "Faith Centre", "Chaplaincy", "Multi-Faith Centre"], t: w("Pokój modlitwy / kaplica", "Cameră de rugăciune / capelă", "ਪ੍ਰਾਰਥਨਾ ਕਮਰਾ", "نماز / عبادت کا کمرہ", "প্রার্থনা কক্ষ", "غرفة الصلاة") },
  { en: "PALS", also: ["Patient Advice and Liaison Service", "Patient Advice"], t: w("Biuro obsługi pacjenta", "Biroul de consiliere a pacienților", "ਮਰੀਜ਼ ਸਲਾਹ ਸੇਵਾ", "مریضوں کی مشاورت سروس", "রোগী পরামর্শ সেবা", "خدمة استشارات المرضى") },
  { en: "Interpreting", also: ["Interpreter", "Interpreting Service", "Interpreters"], t: w("Tłumacz", "Interpret", "ਦੁਭਾਸ਼ੀਆ", "ترجمان", "দোভাষী", "المترجم") },
  { en: "Bereavement Office", also: ["Bereavement"], t: w("Biuro ds. zgonów", "Biroul pentru decese", "ਸੋਗ ਦਫ਼ਤਰ", "سوگ کا دفتر", "শোক দপ্তর", "مكتب شؤون الوفيات") },
  { en: "Sexual Health", also: ["GUM Clinic"], t: w("Poradnia zdrowia seksualnego", "Sănătate sexuală", "ਜਿਨਸੀ ਸਿਹਤ ਕਲੀਨਿਕ", "جنسی صحت کا کلینک", "যৌন স্বাস্থ্য ক্লিনিক", "الصحة الجنسية") },
  { en: "Audiology", also: ["Hearing"], t: w("Badanie słuchu", "Audiologie", "ਸੁਣਨ ਦੀ ਜਾਂਚ", "سماعت کا شعبہ", "শ্রবণ বিভাগ", "السمعيات") },
  { en: "Gynaecology", t: w("Ginekologia", "Ginecologie", "ਇਸਤਰੀ ਰੋਗ ਵਿਭਾਗ", "امراضِ نسواں", "স্ত্রীরোগ বিভাগ", "أمراض النساء") },
  { en: "Urology", t: w("Urologia", "Urologie", "ਪਿਸ਼ਾਬ ਦੇ ਰੋਗਾਂ ਦਾ ਵਿਭਾਗ", "یورولوجی (مثانہ)", "ইউরোলজি", "المسالك البولية") },
  { en: "Haematology", t: w("Hematologia", "Hematologie", "ਖ਼ੂਨ ਦੇ ਰੋਗਾਂ ਦਾ ਵਿਭਾਗ", "خون کے امراض", "রক্তরোগ বিভাগ", "أمراض الدم") },
  { en: "Rheumatology", t: w("Reumatologia", "Reumatologie", "ਜੋੜਾਂ ਦੇ ਦਰਦ ਦਾ ਵਿਭਾਗ", "جوڑوں کے امراض", "বাতরোগ বিভাগ", "الروماتيزم") },
  { en: "Gastroenterology", t: w("Gastroenterologia", "Gastroenterologie", "ਪੇਟ ਦੇ ਰੋਗਾਂ ਦਾ ਵਿਭਾਗ", "معدے کے امراض", "পরিপাকতন্ত্র বিভাগ", "الجهاز الهضمي") },
  { en: "Stroke Unit", also: ["Stroke"], t: w("Oddział udarowy", "Unitatea de AVC", "ਸਟ੍ਰੋਕ ਵਿਭਾਗ", "فالج کا شعبہ", "স্ট্রোক ইউনিট", "وحدة السكتة الدماغية") },
  { en: "Elderly Care", also: ["Care of the Elderly", "Older People"], t: w("Opieka geriatryczna", "Geriatrie", "ਬਜ਼ੁਰਗਾਂ ਦੀ ਦੇਖਭਾਲ", "بزرگوں کی نگہداشت", "বয়স্কদের সেবা", "رعاية المسنين") },
  { en: "Mental Health", t: w("Zdrowie psychiczne", "Sănătate mintală", "ਮਾਨਸਿਕ ਸਿਹਤ", "ذہنی صحت", "মানসিক স্বাস্থ্য", "الصحة النفسية") },
  { en: "Surgery", also: ["Surgical"], t: w("Chirurgia", "Chirurgie", "ਸਰਜਰੀ", "سرجری", "সার্জারি", "الجراحة") },
  { en: "Breast Clinic", also: ["Breast Unit", "Breast Screening", "Breast"], t: w("Poradnia chorób piersi", "Clinica de sân", "ਛਾਤੀ ਦਾ ਕਲੀਨਿਕ", "بریسٹ کلینک", "স্তন ক্লিনিক", "عيادة الثدي") },
  { en: "Nuclear Medicine", t: w("Medycyna nuklearna", "Medicină nucleară", "ਨਿਊਕਲੀਅਰ ਮੈਡੀਸਨ", "نیوکلیئر میڈیسن", "নিউক্লিয়ার মেডিসিন", "الطب النووي") },
  { en: "Vaccination", also: ["Vaccinations", "Vaccine Centre", "Immunisation"], t: w("Szczepienia", "Vaccinare", "ਟੀਕਾਕਰਨ", "ویکسینیشن", "টিকা", "التطعيم") },
  { en: "Medical Records", t: w("Dokumentacja medyczna", "Arhiva medicală", "ਮੈਡੀਕਲ ਰਿਕਾਰਡ", "طبی ریکارڈ", "মেডিকেল রেকর্ড", "السجلات الطبية") },
  { en: "Wheelchairs", also: ["Wheelchair"], t: w("Wózki inwalidzkie", "Scaune cu rotile", "ਵ੍ਹੀਲਚੇਅਰ", "وہیل چیئر", "হুইলচেয়ার", "الكراسي المتحركة") },
  { en: "Drop-off", also: ["Drop off", "Drop-off Point", "Drop Off Zone"], t: w("Miejsce wysiadania", "Loc de debarcare", "ਛੱਡਣ ਵਾਲੀ ਥਾਂ", "اتارنے کی جگہ", "নামিয়ে দেওয়ার জায়গা", "منطقة الإنزال") },
  { en: "Bus Stop", t: w("Przystanek autobusowy", "Stația de autobuz", "ਬੱਸ ਅੱਡਾ", "بس اسٹاپ", "বাস স্টপ", "موقف الحافلات") },
  { en: "Taxi", also: ["Taxi Rank"], t: w("Postój taksówek", "Stația de taxi", "ਟੈਕਸੀ", "ٹیکسی", "ট্যাক্সি", "سيارات الأجرة") },
  { en: "Corridor", t: w("Korytarz", "Coridor", "ਗਲਿਆਰਾ", "راہداری", "করিডোর", "الممر") },
  { en: "Garden", t: w("Ogród", "Grădină", "ਬਾਗ਼", "باغ", "বাগান", "الحديقة") },
]

// Lowercased, accents and punctuation folded, for matching either way.
function fold(s: string): string {
  return ` ${s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `
}

// Every English wording, longest first, so "Main Reception" wins over
// "Reception" and "Accessible Toilet" over "Toilet".
const WORDINGS = GLOSSARY.flatMap((term) => [term.en, ...(term.also ?? [])].map((en) => ({ key: fold(en), term })))
  .filter((x) => x.key.trim().length > 1)
  .sort((a, b) => b.key.length - a.key.length)

// The translation to show beside a place's English name, or null. Only when
// the name contains a known wording and is not that wording translated
// already.
export function glossPlace(name: string, lang: Lang): string | null {
  if (lang === "en") return null
  const n = fold(name)
  const hit = WORDINGS.find((x) => n.includes(x.key))
  if (!hit) return null
  const t = hit.term.t[lang]
  return fold(t) === n ? null : t
}

// The English wordings someone means when they search in another language:
// "apteka" → Pharmacy, "এক্স-রে" → X-ray. Empty when nothing matches.
export function englishFor(query: string): string[] {
  const q = fold(query).trim()
  if (q.length < 2) return []
  const out = new Set<string>()
  for (const term of GLOSSARY) {
    for (const t of Object.values(term.t)) {
      const f = fold(t)
      if (f.includes(` ${q}`) || (q.length >= 4 && f.includes(q))) {
        out.add(term.en)
        for (const a of term.also ?? []) out.add(a)
        break
      }
    }
  }
  return [...out]
}
