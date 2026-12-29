// Screen text in other languages, keyed by the English as written in the
// component (see src/lib/i18n/strings.ts). Drafts until checked by native
// speakers (docs/languages.md).
//
// The map's home sheet (ExploreSheet), a hospital's card (HospitalCard),
// hospital groups (HospitalGroups), the map's buttons (MapControls), the
// "get the app" bar (AppBar) and the app-update card (UpdatePrompt).

import type { OtherLang } from "../languages"
import type { Dict } from "../strings"

const w = (pl: string, ro: string, pa: string, ur: string, bn: string, ar: string): Record<OtherLang, string> => ({ pl, ro, pa, ur, bn, ar })

export const EXPLORE: Dict = {
  // ExploreSheet: search and chips
  "Find a hospital": w("Znajdź szpital", "Găsiți un spital", "ਹਸਪਤਾਲ ਲੱਭੋ", "ہسپتال تلاش کریں", "হাসপাতাল খুঁজুন", "ابحث عن مستشفى"),
  "Make the panel smaller": w("Zmniejsz panel", "Micșorați panoul", "ਪੈਨਲ ਛੋਟਾ ਕਰੋ", "پینل چھوٹا کریں", "প্যানেল ছোট করুন", "تصغير اللوحة"),
  "Make the panel bigger": w("Powiększ panel", "Măriți panoul", "ਪੈਨਲ ਵੱਡਾ ਕਰੋ", "پینل بڑا کریں", "প্যানেল বড় করুন", "تكبير اللوحة"),
  "Findway home": w("Findway – strona główna", "Findway – pagina principală", "Findway – ਮੁੱਖ ਪੰਨਾ", "Findway – مرکزی صفحہ", "Findway – মূল পাতা", "Findway – الصفحة الرئيسية"),
  "Search hospitals and places": w("Szukaj szpitali i miejsc", "Căutați spitale și locuri", "ਹਸਪਤਾਲ ਅਤੇ ਥਾਵਾਂ ਖੋਜੋ", "ہسپتال اور جگہیں تلاش کریں", "হাসপাতাল ও জায়গা খুঁজুন", "ابحث عن مستشفيات وأماكن"),
  "Clear the search": w("Wyczyść wyszukiwanie", "Ștergeți căutarea", "ਖੋਜ ਸਾਫ਼ ਕਰੋ", "تلاش صاف کریں", "খোঁজ মুছুন", "مسح البحث"),
  "Stop listening": w("Przestań słuchać", "Opriți ascultarea", "ਸੁਣਨਾ ਬੰਦ ਕਰੋ", "سننا بند کریں", "শোনা বন্ধ করুন", "إيقاف الاستماع"),
  "Search by voice": w("Szukaj głosowo", "Căutați vocal", "ਬੋਲ ਕੇ ਖੋਜੋ", "بول کر تلاش کریں", "কথা বলে খুঁজুন", "البحث بالصوت"),
  "Scan a hospital QR code": w("Zeskanuj kod QR szpitala", "Scanați codul QR al spitalului", "ਹਸਪਤਾਲ ਦਾ QR ਕੋਡ ਸਕੈਨ ਕਰੋ", "ہسپتال کا QR کوڈ اسکین کریں", "হাসপাতালের QR কোড স্ক্যান করুন", "امسح رمز QR الخاص بالمستشفى"),
  Cancel: w("Anuluj", "Anulați", "ਰੱਦ ਕਰੋ", "منسوخ کریں", "বাতিল", "إلغاء"),
  Emergency: w("SOR", "Urgențe", "ਐਮਰਜੈਂਸੀ", "ایمرجنسی", "জরুরি", "الطوارئ"),
  Hospitals: w("Szpitale", "Spitale", "ਹਸਪਤਾਲ", "ہسپتال", "হাসপাতাল", "المستشفيات"),
  Pharmacy: w("Apteka", "Farmacie", "ਫ਼ਾਰਮੇਸੀ", "فارمیسی", "ফার্মেসি", "الصيدلية"),
  Parking: w("Parking", "Parcare", "ਪਾਰਕਿੰਗ", "پارکنگ", "পার্কিং", "مواقف السيارات"),

  // ExploreSheet: emergency
  "In an emergency, call {number}": w("W nagłym wypadku dzwoń pod {number}", "În caz de urgență, sunați la {number}", "ਐਮਰਜੈਂਸੀ ਵਿੱਚ {number} 'ਤੇ ਫ਼ੋਨ ਕਰੋ", "ایمرجنسی میں {number} پر کال کریں", "জরুরি অবস্থায় {number} নম্বরে ফোন করুন", "في حالات الطوارئ، اتصل بالرقم {number}"),
  "Below: the nearest hospitals with an emergency department.": w(
    "Poniżej: najbliższe szpitale z SOR-em.",
    "Mai jos: cele mai apropiate spitale cu unitate de primiri urgențe.",
    "ਹੇਠਾਂ: ਐਮਰਜੈਂਸੀ ਵਿਭਾਗ ਵਾਲੇ ਸਭ ਤੋਂ ਨੇੜਲੇ ਹਸਪਤਾਲ।",
    "نیچے: ایمرجنسی شعبے والے قریب ترین ہسپتال۔",
    "নিচে: জরুরি বিভাগ আছে এমন সবচেয়ে কাছের হাসপাতাল।",
    "في الأسفل: أقرب المستشفيات التي فيها قسم طوارئ."
  ),
  "Not every hospital has an emergency department. Check before you go.": w(
    "Nie każdy szpital ma SOR. Sprawdź, zanim pojedziesz.",
    "Nu toate spitalele au unitate de primiri urgențe. Verificați înainte să mergeți.",
    "ਹਰ ਹਸਪਤਾਲ ਵਿੱਚ ਐਮਰਜੈਂਸੀ ਵਿਭਾਗ ਨਹੀਂ ਹੁੰਦਾ। ਜਾਣ ਤੋਂ ਪਹਿਲਾਂ ਪਤਾ ਕਰ ਲਓ।",
    "ہر ہسپتال میں ایمرجنسی شعبہ نہیں ہوتا۔ جانے سے پہلے معلوم کر لیں۔",
    "সব হাসপাতালে জরুরি বিভাগ থাকে না। যাওয়ার আগে জেনে নিন।",
    "ليس في كل مستشفى قسم طوارئ. تحقّق قبل أن تذهب."
  ),
  "Emergency department": w("SOR", "Primiri urgențe", "ਐਮਰਜੈਂਸੀ ਵਿਭਾਗ", "ایمرجنسی شعبہ", "জরুরি বিভাগ", "قسم الطوارئ"),
  "A&E": w("SOR", "Urgențe", "ਐਮਰਜੈਂਸੀ", "ایمرجنسی", "জরুরি বিভাগ", "الطوارئ"),

  // ExploreSheet: saved, recents, nearby
  Saved: w("Zapisane", "Salvate", "ਸੰਭਾਲੇ ਹੋਏ", "محفوظ", "সংরক্ষিত", "المحفوظة"),
  Recents: w("Ostatnie", "Recente", "ਹਾਲੀਆ", "حالیہ", "সাম্প্রতিক", "الأخيرة"),
  Hospital: w("Szpital", "Spital", "ਹਸਪਤਾਲ", "ہسپتال", "হাসপাতাল", "مستشفى"),
  "Remove {name} from recents": w("Usuń {name} z ostatnich", "Eliminați {name} din recente", "{name} ਨੂੰ ਹਾਲੀਆ ਵਿੱਚੋਂ ਹਟਾਓ", "{name} کو حالیہ سے ہٹائیں", "সাম্প্রতিক থেকে {name} সরান", "إزالة {name} من الأخيرة"),
  "Nearest hospitals": w("Najbliższe szpitale", "Cele mai apropiate spitale", "ਸਭ ਤੋਂ ਨੇੜਲੇ ਹਸਪਤਾਲ", "قریب ترین ہسپتال", "সবচেয়ে কাছের হাসপাতাল", "أقرب المستشفيات"),
  "Hospitals near you": w("Szpitale w pobliżu", "Spitale în apropiere", "ਤੁਹਾਡੇ ਨੇੜੇ ਹਸਪਤਾਲ", "آپ کے قریب ہسپتال", "আপনার কাছের হাসপাতাল", "مستشفيات قريبة منك"),
  "Hospitals near {place}": w("Szpitale w pobliżu: {place}", "Spitale lângă {place}", "{place} ਦੇ ਨੇੜੇ ਹਸਪਤਾਲ", "{place} کے قریب ہسپتال", "{place} এর কাছের হাসপাতাল", "مستشفيات قرب {place}"),
  "Near me": w("Blisko mnie", "Lângă mine", "ਮੇਰੇ ਨੇੜੇ", "میرے قریب", "আমার কাছে", "بالقرب مني"),
  "Couldn't load hospitals. Check your connection.": w(
    "Nie udało się wczytać szpitali. Sprawdź połączenie.",
    "Spitalele nu s-au putut încărca. Verificați conexiunea.",
    "ਹਸਪਤਾਲ ਲੋਡ ਨਹੀਂ ਹੋ ਸਕੇ। ਆਪਣਾ ਕਨੈਕਸ਼ਨ ਜਾਂਚੋ।",
    "ہسپتال لوڈ نہیں ہو سکے۔ اپنا کنکشن چیک کریں۔",
    "হাসপাতালের তালিকা লোড হয়নি। আপনার সংযোগ দেখুন।",
    "تعذّر تحميل المستشفيات. تحقّق من اتصالك."
  ),
  "Try again": w("Spróbuj ponownie", "Încercați din nou", "ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ", "دوبارہ کوشش کریں", "আবার চেষ্টা করুন", "حاول مرة أخرى"),
  "No hospitals on the map near here yet.": w(
    "W pobliżu nie ma jeszcze szpitali na mapie.",
    "Încă nu există spitale pe hartă în apropiere.",
    "ਇੱਥੇ ਨੇੜੇ ਅਜੇ ਨਕਸ਼ੇ 'ਤੇ ਕੋਈ ਹਸਪਤਾਲ ਨਹੀਂ ਹੈ।",
    "یہاں قریب ابھی نقشے پر کوئی ہسپتال نہیں ہے۔",
    "এখানে কাছাকাছি এখনও মানচিত্রে কোনো হাসপাতাল নেই।",
    "لا توجد مستشفيات على الخريطة قرب هذا المكان بعد."
  ),
  "Finding hospitals…": w("Szukam szpitali…", "Se caută spitale…", "ਹਸਪਤਾਲ ਲੱਭੇ ਜਾ ਰਹੇ ਹਨ…", "ہسپتال تلاش کیے جا رہے ہیں…", "হাসপাতাল খোঁজা হচ্ছে…", "جارٍ البحث عن المستشفيات…"),
  "Finding where you are…": w("Ustalam, gdzie jesteś…", "Se stabilește unde vă aflați…", "ਤੁਹਾਡਾ ਟਿਕਾਣਾ ਲੱਭਿਆ ਜਾ ਰਿਹਾ ਹੈ…", "آپ کا مقام معلوم کیا جا رہا ہے…", "আপনি কোথায় আছেন তা খোঁজা হচ্ছে…", "جارٍ تحديد موقعك…"),
  "Turn on location to see hospitals near you, or search for a city or hospital.": w(
    "Włącz lokalizację, aby zobaczyć szpitale w pobliżu, albo wyszukaj miasto lub szpital.",
    "Activați localizarea pentru a vedea spitalele din apropiere sau căutați un oraș ori un spital.",
    "ਨੇੜਲੇ ਹਸਪਤਾਲ ਦੇਖਣ ਲਈ ਟਿਕਾਣਾ ਚਾਲੂ ਕਰੋ, ਜਾਂ ਕੋਈ ਸ਼ਹਿਰ ਜਾਂ ਹਸਪਤਾਲ ਖੋਜੋ।",
    "قریبی ہسپتال دیکھنے کے لیے لوکیشن آن کریں، یا کوئی شہر یا ہسپتال تلاش کریں۔",
    "কাছের হাসপাতাল দেখতে লোকেশন চালু করুন, অথবা কোনো শহর বা হাসপাতাল খুঁজুন।",
    "شغّل خدمة الموقع لترى المستشفيات القريبة منك، أو ابحث عن مدينة أو مستشفى."
  ),
  "Inside maps for {n} hospitals": w("Mapy wnętrz {n} szpitali", "Hărți interioare pentru {n} spitale", "{n} ਹਸਪਤਾਲਾਂ ਦੇ ਅੰਦਰਲੇ ਨਕਸ਼ੇ", "{n} ہسپتالوں کے اندرونی نقشے", "{n}টি হাসপাতালের ভেতরের মানচিত্র", "خرائط داخلية لـ {n} مستشفى"),
  "Show {n} more groups": w("Pokaż jeszcze {n} grup", "Afișați încă {n} grupuri", "{n} ਹੋਰ ਸਮੂਹ ਦਿਖਾਓ", "مزید {n} گروپ دکھائیں", "আরও {n}টি গোষ্ঠী দেখান", "اعرض {n} مجموعات أخرى"),
  "See all {n}": w("Zobacz wszystkie ({n})", "Vedeți toate ({n})", "ਸਾਰੇ {n} ਵੇਖੋ", "تمام {n} دیکھیں", "সব {n}টি দেখুন", "اعرض الكل ({n})"),
  "Other hospitals near {place}": w("Inne szpitale w pobliżu: {place}", "Alte spitale lângă {place}", "{place} ਦੇ ਨੇੜੇ ਹੋਰ ਹਸਪਤਾਲ", "{place} کے قریب دوسرے ہسپتال", "{place}-এর কাছে অন্যান্য হাসপাতাল", "مستشفيات أخرى قرب {place}"),
  "Other hospitals near you": w("Inne szpitale w pobliżu", "Alte spitale în apropiere", "ਤੁਹਾਡੇ ਨੇੜੇ ਹੋਰ ਹਸਪਤਾਲ", "آپ کے قریب دوسرے ہسپتال", "আপনার কাছে অন্যান্য হাসপাতাল", "مستشفيات أخرى بالقرب منك"),
  "No inside map yet: directions to the hospital": w("Jeszcze bez mapy wnętrza: wskazówki dojazdu do szpitala", "Încă fără hartă interioară: indicații până la spital", "ਅਜੇ ਅੰਦਰਲਾ ਨਕਸ਼ਾ ਨਹੀਂ: ਹਸਪਤਾਲ ਤੱਕ ਦੇ ਦਿਸ਼ਾ-ਨਿਰਦੇਸ਼", "ابھی اندرونی نقشہ نہیں: ہسپتال تک ہدایات", "এখনও ভেতরের মানচিত্র নেই: হাসপাতাল পর্যন্ত দিকনির্দেশনা", "لا توجد خريطة داخلية بعد: اتجاهات إلى المستشفى"),
  "Show more": w("Pokaż więcej", "Afișați mai multe", "ਹੋਰ ਦਿਖਾਓ", "مزید دکھائیں", "আরও দেখান", "اعرض المزيد"),
  "Hospitals with inside maps": w("Szpitale z mapami wnętrz", "Spitale cu hărți ale interiorului", "ਅੰਦਰੂਨੀ ਨਕਸ਼ਿਆਂ ਵਾਲੇ ਹਸਪਤਾਲ", "اندرونی نقشوں والے ہسپتال", "ভেতরের মানচিত্রসহ হাসপাতাল", "مستشفيات لها خرائط داخلية"),
  "Hospitals in {country}": w("Szpitale – {country}", "Spitale din {country}", "{country} ਦੇ ਹਸਪਤਾਲ", "{country} کے ہسپتال", "{country} এর হাসপাতাল", "مستشفيات في {country}"),

  // ExploreSheet: footer links
  "About Findway": w("O Findway", "Despre Findway", "Findway ਬਾਰੇ", "Findway کے بارے میں", "Findway সম্পর্কে", "حول Findway"),
  Help: w("Pomoc", "Ajutor", "ਮਦਦ", "مدد", "সাহায্য", "المساعدة"),
  Feedback: w("Opinie", "Feedback", "ਸੁਝਾਅ", "رائے", "মতামত", "الملاحظات"),
  Privacy: w("Prywatność", "Confidențialitate", "ਪਰਦੇਦਾਰੀ", "رازداری", "গোপনীয়তা", "الخصوصية"),
  Terms: w("Warunki", "Termeni", "ਸ਼ਰਤਾਂ", "شرائط", "শর্তাবলি", "الشروط"),

  // ExploreSheet: hospital cards and search results
  "1 floor": w("1 piętro", "1 etaj", "1 ਮੰਜ਼ਿਲ", "1 منزل", "1 ফ্লোর", "طابق واحد"),
  "{n} floors": w("Piętra: {n}", "{n} etaje", "{n} ਮੰਜ਼ਿਲਾਂ", "{n} منزلیں", "{n} ফ্লোর", "الطوابق: {n}"),
  "Inside map": w("Mapa wnętrza", "Hartă interioară", "ਅੰਦਰ ਦਾ ਨਕਸ਼ਾ", "اندر کا نقشہ", "ভেতরের মানচিত্র", "خريطة داخلية"),
  "Show hospitals here": w("Pokaż szpitale tutaj", "Afișați spitalele de aici", "ਇੱਥੇ ਦੇ ਹਸਪਤਾਲ ਦਿਖਾਓ", "یہاں کے ہسپتال دکھائیں", "এখানকার হাসপাতাল দেখুন", "اعرض المستشفيات هنا"),
  "Hospital groups": w("Grupy szpitali", "Grupuri de spitale", "ਹਸਪਤਾਲ ਸਮੂਹ", "ہسپتالوں کے گروپ", "হাসপাতাল গোষ্ঠী", "مجموعات المستشفيات"),
  "Hospital group": w("Grupa szpitali", "Grup de spitale", "ਹਸਪਤਾਲ ਸਮੂਹ", "ہسپتالوں کا گروپ", "হাসপাতাল গোষ্ঠী", "مجموعة مستشفيات"),
  Cities: w("Miasta", "Orașe", "ਸ਼ਹਿਰ", "شہر", "শহর", "المدن"),
  Places: w("Miejsca", "Locuri", "ਥਾਵਾਂ", "جگہیں", "জায়গা", "الأماكن"),
  "Searching…": w("Szukam…", "Se caută…", "ਖੋਜ ਜਾਰੀ ਹੈ…", "تلاش جاری ہے…", "খোঁজা হচ্ছে…", "جارٍ البحث…"),
  "Nothing found for “{query}”. Try a hospital's name or a city.": w(
    "Nic nie znaleziono dla „{query}”. Wpisz nazwę szpitala lub miasta.",
    "Nu s-a găsit nimic pentru „{query}”. Încercați numele unui spital sau al unui oraș.",
    "“{query}” ਲਈ ਕੁਝ ਨਹੀਂ ਮਿਲਿਆ। ਕਿਸੇ ਹਸਪਤਾਲ ਜਾਂ ਸ਼ਹਿਰ ਦਾ ਨਾਮ ਲਿਖ ਕੇ ਦੇਖੋ।",
    "“{query}” کے لیے کچھ نہیں ملا۔ کسی ہسپتال یا شہر کا نام لکھ کر دیکھیں۔",
    "“{query}” এর জন্য কিছু পাওয়া যায়নি। কোনো হাসপাতাল বা শহরের নাম লিখে দেখুন।",
    "لم يُعثر على شيء لـ «{query}». جرّب اسم مستشفى أو مدينة."
  ),

  // HospitalCard
  Close: w("Zamknij", "Închideți", "ਬੰਦ ਕਰੋ", "بند کریں", "বন্ধ করুন", "إغلاق"),
  "Go inside": w("Wejdź do środka", "Intrați", "ਅੰਦਰ ਜਾਓ", "اندر جائیں", "ভেতরে যান", "ادخل"),
  Open: w("Otwórz", "Deschideți", "ਖੋਲ੍ਹੋ", "کھولیں", "খুলুন", "فتح"),
  Directions: w("Trasa", "Indicații", "ਰਾਹ", "راستہ", "দিকনির্দেশ", "الاتجاهات"),
  Save: w("Zapisz", "Salvați", "ਸੰਭਾਲੋ", "محفوظ کریں", "সংরক্ষণ", "حفظ"),
  Share: w("Udostępnij", "Distribuiți", "ਸਾਂਝਾ ਕਰੋ", "شیئر کریں", "শেয়ার", "مشاركة"),
  "Link copied": w("Skopiowano link", "Link copiat", "ਲਿੰਕ ਕਾਪੀ ਹੋ ਗਿਆ", "لنک کاپی ہو گیا", "লিংক কপি হয়েছে", "تم نسخ الرابط"),
  "Removed from saved": w("Usunięto z zapisanych", "Eliminat din salvate", "ਸੰਭਾਲੇ ਹੋਏ ਵਿੱਚੋਂ ਹਟਾਇਆ ਗਿਆ", "محفوظ سے ہٹا دیا گیا", "সংরক্ষিত থেকে সরানো হয়েছে", "أُزيل من المحفوظة"),
  "{name} on Findway": w("{name} w Findway", "{name} pe Findway", "Findway 'ਤੇ {name}", "Findway پر {name}", "Findway-এ {name}", "{name} على Findway"),
  "Open the map of {name}": w("Otwórz mapę: {name}", "Deschideți harta pentru {name}", "{name} ਦਾ ਨਕਸ਼ਾ ਖੋਲ੍ਹੋ", "{name} کا نقشہ کھولیں", "{name} এর মানচিত্র খুলুন", "افتح خريطة {name}"),
  "Floor {n}": w("Piętro {n}", "Etajul {n}", "ਮੰਜ਼ਿਲ {n}", "منزل {n}", "ফ্লোর {n}", "الطابق {n}"),
  Floors: w("Piętra", "Etaje", "ਮੰਜ਼ਿਲਾਂ", "منزلیں", "ফ্লোর", "الطوابق"),
  "Popular inside": w("Popularne w środku", "Populare în interior", "ਅੰਦਰ ਮਸ਼ਹੂਰ ਥਾਵਾਂ", "اندر مقبول جگہیں", "ভেতরের জনপ্রিয় জায়গা", "الأماكن الأكثر زيارة في الداخل"),
  Address: w("Adres", "Adresă", "ਪਤਾ", "پتہ", "ঠিকানা", "العنوان"),
  "Findway doesn't map the inside of this hospital yet. It can take you to the site; follow the signs inside.": w(
    "Findway nie ma jeszcze mapy wnętrza tego szpitala. Doprowadzi cię na miejsce, a w środku kieruj się oznaczeniami.",
    "Findway nu are încă harta interiorului acestui spital. Vă poate duce până la spital; înăuntru urmați indicatoarele.",
    "Findway ਕੋਲ ਅਜੇ ਇਸ ਹਸਪਤਾਲ ਦੇ ਅੰਦਰ ਦਾ ਨਕਸ਼ਾ ਨਹੀਂ ਹੈ। ਇਹ ਤੁਹਾਨੂੰ ਹਸਪਤਾਲ ਤੱਕ ਲੈ ਜਾ ਸਕਦਾ ਹੈ; ਅੰਦਰ ਨਿਸ਼ਾਨਾਂ ਦੀ ਪਾਲਣਾ ਕਰੋ।",
    "Findway کے پاس ابھی اس ہسپتال کے اندر کا نقشہ نہیں ہے۔ یہ آپ کو ہسپتال تک لے جا سکتا ہے؛ اندر نشانات کے مطابق چلیں۔",
    "Findway-এ এখনও এই হাসপাতালের ভেতরের মানচিত্র নেই। এটি আপনাকে হাসপাতাল পর্যন্ত নিয়ে যেতে পারে; ভেতরে চিহ্ন দেখে চলুন।",
    "لا يملك Findway خريطة داخلية لهذا المستشفى بعد. يمكنه إيصالك إلى المستشفى؛ وفي الداخل اتبع اللافتات."
  ),

  // HospitalGroups
  "Map soon": w("Mapa wkrótce", "Hartă în curând", "ਨਕਸ਼ਾ ਜਲਦੀ", "نقشہ جلد", "মানচিত্র শিগগিরই", "الخريطة قريبًا"),
  "{n} hospitals": w("Szpitale: {n}", "{n} spitale", "{n} ਹਸਪਤਾਲ", "{n} ہسپتال", "{n}টি হাসপাতাল", "المستشفيات: {n}"),
  "{n} hospitals · nearest {distance}": w(
    "Szpitale: {n} · najbliższy {distance}",
    "{n} spitale · cel mai apropiat la {distance}",
    "{n} ਹਸਪਤਾਲ · ਸਭ ਤੋਂ ਨੇੜੇ {distance}",
    "{n} ہسپتال · قریب ترین {distance}",
    "{n}টি হাসপাতাল · সবচেয়ে কাছেরটি {distance}",
    "المستشفيات: {n} · الأقرب على بعد {distance}"
  ),
  "All mapped": w("Wszystkie na mapie", "Toate cartografiate", "ਸਾਰਿਆਂ ਦਾ ਨਕਸ਼ਾ ਹੈ", "سب کا نقشہ موجود ہے", "সবগুলোর মানচিত্র আছে", "كلها لها خرائط"),
  "{n} mapped": w("Na mapie: {n}", "{n} cartografiate", "{n} ਦਾ ਨਕਸ਼ਾ ਹੈ", "{n} کا نقشہ موجود ہے", "{n}টির মানচিত্র আছে", "لها خرائط: {n}"),
  "All about {name} ›": w("Wszystko o {name} ›", "Totul despre {name} ›", "{name} ਬਾਰੇ ਸਭ ਕੁਝ ›", "{name} کے بارے میں سب کچھ ‹", "{name} সম্পর্কে সব ›", "كل شيء عن {name} ‹"),

  // MapControls
  "Switch to dark map": w("Przełącz na ciemną mapę", "Treceți la harta întunecată", "ਗੂੜ੍ਹਾ ਨਕਸ਼ਾ ਲਗਾਓ", "گہرا نقشہ لگائیں", "গাঢ় মানচিত্রে যান", "التبديل إلى الخريطة الداكنة"),
  "Switch to light map": w("Przełącz na jasną mapę", "Treceți la harta luminoasă", "ਹਲਕਾ ਨਕਸ਼ਾ ਲਗਾਓ", "ہلکا نقشہ لگائیں", "হালকা মানচিত্রে যান", "التبديل إلى الخريطة الفاتحة"),
  "Hide fixtures & assets": w("Ukryj wyposażenie i urządzenia", "Ascundeți echipamentele și dotările", "ਸਾਜ਼ੋ-ਸਾਮਾਨ ਲੁਕਾਓ", "سازوسامان چھپائیں", "সরঞ্জাম লুকান", "إخفاء التجهيزات والمعدات"),
  "Show fixtures & assets": w("Pokaż wyposażenie i urządzenia", "Afișați echipamentele și dotările", "ਸਾਜ਼ੋ-ਸਾਮਾਨ ਦਿਖਾਓ", "سازوسامان دکھائیں", "সরঞ্জাম দেখুন", "إظهار التجهيزات والمعدات"),
  "Hide fixtures and assets": w("Ukryj wyposażenie i urządzenia", "Ascundeți echipamentele și dotările", "ਸਾਜ਼ੋ-ਸਾਮਾਨ ਲੁਕਾਓ", "سازوسامان چھپائیں", "সরঞ্জাম লুকান", "إخفاء التجهيزات والمعدات"),
  "Show fixtures and assets": w("Pokaż wyposażenie i urządzenia", "Afișați echipamentele și dotările", "ਸਾਜ਼ੋ-ਸਾਮਾਨ ਦਿਖਾਓ", "سازوسامان دکھائیں", "সরঞ্জাম দেখুন", "إظهار التجهيزات والمعدات"),
  "Zoom in": w("Przybliż", "Măriți", "ਵੱਡਾ ਕਰੋ", "زوم ان", "জুম ইন", "تكبير"),
  "Zoom out": w("Oddal", "Micșorați", "ਛੋਟਾ ਕਰੋ", "زوم آؤٹ", "জুম আউট", "تصغير"),
  "Re-centre on my location": w("Wyśrodkuj na mojej lokalizacji", "Centrați pe locația mea", "ਮੇਰੇ ਟਿਕਾਣੇ 'ਤੇ ਕੇਂਦਰਿਤ ਕਰੋ", "میرے مقام پر مرکز کریں", "আমার অবস্থানে কেন্দ্র করুন", "التوسيط على موقعي"),
  "Re-centre": w("Wyśrodkuj", "Centrați", "ਕੇਂਦਰਿਤ ਕਰੋ", "مرکز کریں", "কেন্দ্র করুন", "توسيط"),
  "{view} view": w("Widok {view}", "Vedere {view}", "{view} ਦ੍ਰਿਸ਼", "{view} منظر", "{view} ভিউ", "عرض {view}"),

  // AppBar
  "Free on Google Play": w("Za darmo w Google Play", "Gratuit pe Google Play", "Google Play 'ਤੇ ਮੁਫ਼ਤ", "Google Play پر مفت", "Google Play-তে বিনামূল্যে", "مجانًا على Google Play"),
  "Free on the App Store": w("Za darmo w App Store", "Gratuit în App Store", "App Store 'ਤੇ ਮੁਫ਼ਤ", "App Store پر مفت", "App Store-এ বিনামূল্যে", "مجانًا على App Store"),
  Get: w("Pobierz", "Obțineți", "ਲਓ", "حاصل کریں", "নিন", "احصل عليه"),

  // UpdatePrompt
  "Please update Findway": w("Zaktualizuj Findway", "Vă rugăm să actualizați Findway", "ਕਿਰਪਾ ਕਰਕੇ Findway ਅੱਪਡੇਟ ਕਰੋ", "براہ کرم Findway اپ ڈیٹ کریں", "অনুগ্রহ করে Findway আপডেট করুন", "يُرجى تحديث Findway"),
  "This version no longer works properly. The update is free and takes a moment.": w(
    "Ta wersja nie działa już poprawnie. Aktualizacja jest darmowa i zajmie chwilę.",
    "Această versiune nu mai funcționează corect. Actualizarea este gratuită și durează doar o clipă.",
    "ਇਹ ਵਰਜਨ ਹੁਣ ਠੀਕ ਤਰ੍ਹਾਂ ਕੰਮ ਨਹੀਂ ਕਰਦਾ। ਅੱਪਡੇਟ ਮੁਫ਼ਤ ਹੈ ਅਤੇ ਕੁਝ ਪਲ ਹੀ ਲੈਂਦਾ ਹੈ।",
    "یہ ورژن اب ٹھیک سے کام نہیں کرتا۔ اپ ڈیٹ مفت ہے اور اس میں بس ایک لمحہ لگتا ہے۔",
    "এই সংস্করণটি আর ঠিকমতো কাজ করে না। আপডেট বিনামূল্যে এবং এতে অল্প সময় লাগে।",
    "لم يعد هذا الإصدار يعمل كما يجب. التحديث مجاني ولا يستغرق سوى لحظة."
  ),
  Update: w("Aktualizuj", "Actualizați", "ਅੱਪਡੇਟ ਕਰੋ", "اپ ڈیٹ کریں", "আপডেট করুন", "تحديث"),
  "A new version of Findway": w("Nowa wersja Findway", "O versiune nouă de Findway", "Findway ਦਾ ਨਵਾਂ ਵਰਜਨ", "Findway کا نیا ورژن", "Findway-এর নতুন সংস্করণ", "إصدار جديد من Findway"),
  "Version {version} is ready to install": w(
    "Wersja {version} jest gotowa do instalacji",
    "Versiunea {version} este gata de instalare",
    "ਵਰਜਨ {version} ਇੰਸਟਾਲ ਕਰਨ ਲਈ ਤਿਆਰ ਹੈ",
    "ورژن {version} انسٹال کرنے کے لیے تیار ہے",
    "সংস্করণ {version} ইনস্টল করার জন্য প্রস্তুত",
    "الإصدار {version} جاهز للتثبيت"
  ),
  "An update is ready to install": w("Aktualizacja jest gotowa do instalacji", "O actualizare este gata de instalare", "ਇੱਕ ਅੱਪਡੇਟ ਇੰਸਟਾਲ ਕਰਨ ਲਈ ਤਿਆਰ ਹੈ", "ایک اپ ڈیٹ انسٹال کرنے کے لیے تیار ہے", "একটি আপডেট ইনস্টল করার জন্য প্রস্তুত", "يوجد تحديث جاهز للتثبيت"),
  "Not now": w("Nie teraz", "Nu acum", "ਹੁਣ ਨਹੀਂ", "ابھی نہیں", "এখন নয়", "ليس الآن"),
}
