// Siri in other languages: what someone whose iPhone speaks Spanish, French,
// German, Italian, Portuguese, Dutch, Arabic, Japanese or Chinese says to reach
// Findway, what Siri asks and answers, and the places it knows by name.
//
// Siri only matches phrases in the language Siri itself is set to, so English
// phrases alone reach English speakers only. These are languages Siri speaks;
// Findway's other screen languages (Polish, Romanian, Punjabi, Urdu, Bengali)
// are not Siri languages, so phrases in them would never be heard.
//
// scripts/siri-phrases.mjs writes them into the iPhone app's <lang>.lproj
// files (AppShortcuts.strings, Localizable.strings); the app's Siri tip
// (src/components/SiriTip.tsx) shows the same phrases. Every English phrase
// here is one the app ships; {app}, {hospital} and {facility} stand for the
// app's name, the hospital and the place.

export const SIRI_LANGS = ["es", "fr", "de", "it", "pt", "nl", "ar", "ja", "zh-Hans"] as const
export type SiriLang = (typeof SIRI_LANGS)[number]

// The English phrases that are translated (a selection of the 91 general asks,
// and every phrase that names a hospital or a place).
export const SIRI_PHRASE_KEYS = [
  "{app} find a ward",
  "{app} find a place",
  "{app} find a clinic",
  "{app} find a department",
  "{app} where is my ward",
  "{app} where is my appointment",
  "{app} where do I go",
  "{app} I'm lost",
  "{app} help me find my way",
  "{app} directions",
  "{app} hospital directions",
  "{app} take me to a ward",
  "{app} find a hospital",
  "Find a ward with {app}",
  "Directions with {app}",
  "Ask {app} where to go",
  "{app} {hospital}",
  "{app} at {hospital}",
  "Directions at {hospital} with {app}",
  "{app} find the {facility}",
  "{app} {facility}",
  "Where is the {facility} with {app}",
] as const
export type SiriPhraseKey = (typeof SIRI_PHRASE_KEYS)[number]

// What Siri asks and says (the app's FindwayIntents.swift uses these English
// texts as keys). %1$@, %2$@… are the place, the hospital and where it is.
export const SIRI_DIALOG_KEYS = [
  "Which ward, clinic or department?",
  "Which hospital?",
  "%1$@, %2$@: %3$@. Opening directions in Findway.",
  "Here are directions to %1$@ at %2$@.",
  "Findway's map of %1$@ has nothing called %2$@. I'll open the hospital so you can look.",
  "Findway doesn't have an inside map of %@ yet. I'll open directions to the hospital; once there, follow the signs or ask at reception.",
  "Findway couldn't find a hospital called %@.",
  "I couldn't reach Findway just now. Please follow the hospital's signs, or ask at reception.",
] as const
export type SiriDialogKey = (typeof SIRI_DIALOG_KEYS)[number]

// The places Siri knows by name, as people say them in each language. Keys
// are the English names the app ships; names left out stay in English (A&E,
// ER, PALS…). Within a language every name is different, so Siri never has
// two places to choose between.
export const SIRI_FACILITY_KEYS = [
  "pharmacy", "emergency department", "X-ray", "radiology", "toilets", "café", "restaurant", "main entrance", "entrance",
  "reception", "car park", "outpatients", "maternity", "children's ward", "blood tests", "lifts", "chapel", "cash machine",
  "MRI", "CT scan", "ultrasound", "day surgery", "cancer centre", "eye clinic",
] as const
export type SiriFacilityKey = (typeof SIRI_FACILITY_KEYS)[number]

export interface SiriLocale {
  // How Siri is woken in this language, for the tip.
  wake: string
  phrases: Record<SiriPhraseKey, string>
  dialogs: Record<SiriDialogKey, string>
  facilities: Record<SiriFacilityKey, string>
}

const P = (...t: string[]) => Object.fromEntries(SIRI_PHRASE_KEYS.map((k, i) => [k, t[i]])) as Record<SiriPhraseKey, string>
const D = (...t: string[]) => Object.fromEntries(SIRI_DIALOG_KEYS.map((k, i) => [k, t[i]])) as Record<SiriDialogKey, string>
const F = (...t: string[]) => Object.fromEntries(SIRI_FACILITY_KEYS.map((k, i) => [k, t[i]])) as Record<SiriFacilityKey, string>

export const SIRI_LOCALES: Record<SiriLang, SiriLocale> = {
  es: {
    wake: "Oye Siri",
    phrases: P(
      "{app} busca una sala", "{app} busca un lugar", "{app} busca una consulta", "{app} busca un servicio",
      "{app} dónde está mi sala", "{app} dónde es mi cita", "{app} adónde voy", "{app} estoy perdido",
      "{app} ayúdame a encontrar el camino", "{app} indicaciones", "{app} cómo llegar en el hospital", "{app} llévame a una sala",
      "{app} busca un hospital", "Busca una sala con {app}", "Indicaciones con {app}", "Pregunta a {app} adónde ir",
      "{app} {hospital}", "{app} en {hospital}", "Indicaciones en {hospital} con {app}",
      "{app} busca {facility}", "{app} {facility}", "Dónde está {facility} con {app}",
    ),
    dialogs: D(
      "¿Qué sala, consulta o servicio?",
      "¿Qué hospital?",
      "%1$@, %2$@: %3$@. Abriendo las indicaciones en Findway.",
      "Aquí tienes las indicaciones para %1$@ en %2$@.",
      "El mapa de Findway de %1$@ no tiene nada llamado %2$@. Abriré el hospital para que lo busques.",
      "Findway aún no tiene un mapa interior de %@. Abriré cómo llegar al hospital; una vez allí, sigue las señales o pregunta en recepción.",
      "Findway no ha encontrado ningún hospital llamado %@.",
      "No he podido conectar con Findway. Sigue las señales del hospital o pregunta en recepción.",
    ),
    facilities: F(
      "farmacia", "urgencias", "rayos X", "radiología", "aseos", "cafetería", "restaurante", "entrada principal", "entrada",
      "recepción", "aparcamiento", "consultas externas", "maternidad", "pediatría", "análisis de sangre", "ascensores", "capilla", "cajero",
      "resonancia", "TAC", "ecografía", "cirugía ambulatoria", "oncología", "oftalmología",
    ),
  },
  fr: {
    wake: "Dis Siri",
    phrases: P(
      "{app} trouve un service", "{app} trouve un endroit", "{app} trouve une consultation", "{app} trouve une unité",
      "{app} où est mon service", "{app} où est mon rendez-vous", "{app} où dois-je aller", "{app} je suis perdu",
      "{app} aide-moi à trouver mon chemin", "{app} itinéraire", "{app} itinéraire dans l'hôpital", "{app} emmène-moi à un service",
      "{app} trouve un hôpital", "Trouve un service avec {app}", "Itinéraire avec {app}", "Demande à {app} où aller",
      "{app} {hospital}", "{app} à {hospital}", "Itinéraire à {hospital} avec {app}",
      "{app} trouve {facility}", "{app} {facility}", "Où est {facility} avec {app}",
    ),
    dialogs: D(
      "Quel service, quelle consultation ou quelle unité ?",
      "Quel hôpital ?",
      "%1$@, %2$@ : %3$@. J'ouvre l'itinéraire dans Findway.",
      "Voici l'itinéraire vers %1$@ à %2$@.",
      "Le plan de %1$@ dans Findway ne contient rien qui s'appelle %2$@. J'ouvre l'hôpital pour que vous puissiez chercher.",
      "Findway n'a pas encore de plan intérieur de %@. J'ouvre l'itinéraire vers l'hôpital ; sur place, suivez les panneaux ou demandez à l'accueil.",
      "Findway n'a trouvé aucun hôpital nommé %@.",
      "Je n'arrive pas à joindre Findway. Suivez les panneaux de l'hôpital ou demandez à l'accueil.",
    ),
    facilities: F(
      "pharmacie", "urgences", "radiographie", "radiologie", "toilettes", "cafétéria", "restaurant", "entrée principale", "entrée",
      "accueil", "stationnement", "consultations externes", "maternité", "pédiatrie", "prise de sang", "ascenseurs", "chapelle", "distributeur",
      "IRM", "scanner", "échographie", "chirurgie ambulatoire", "cancérologie", "ophtalmologie",
    ),
  },
  de: {
    wake: "Hey Siri",
    phrases: P(
      "{app} finde eine Station", "{app} finde einen Ort", "{app} finde eine Ambulanz", "{app} finde eine Abteilung",
      "{app} wo ist meine Station", "{app} wo ist mein Termin", "{app} wohin muss ich", "{app} ich habe mich verlaufen",
      "{app} hilf mir den Weg zu finden", "{app} Wegbeschreibung", "{app} Weg im Krankenhaus", "{app} bring mich zu einer Station",
      "{app} finde ein Krankenhaus", "Finde eine Station mit {app}", "Wegbeschreibung mit {app}", "Frag {app} wohin ich muss",
      "{app} {hospital}", "{app} im {hospital}", "Weg im {hospital} mit {app}",
      "{app} finde {facility}", "{app} {facility}", "Wo ist {facility} mit {app}",
    ),
    dialogs: D(
      "Welche Station, Ambulanz oder Abteilung?",
      "Welches Krankenhaus?",
      "%1$@, %2$@: %3$@. Die Wegbeschreibung öffnet sich in Findway.",
      "Hier ist der Weg zu %1$@ im %2$@.",
      "Findways Plan von %1$@ enthält nichts namens %2$@. Ich öffne das Krankenhaus, damit du suchen kannst.",
      "Findway hat noch keinen Innenplan von %@. Ich öffne den Weg zum Krankenhaus; folge dort den Schildern oder frag am Empfang.",
      "Findway hat kein Krankenhaus namens %@ gefunden.",
      "Ich kann Findway gerade nicht erreichen. Folge den Schildern im Krankenhaus oder frag am Empfang.",
    ),
    facilities: F(
      "Apotheke", "Notaufnahme", "Röntgen", "Radiologie", "Toiletten", "Cafeteria", "Restaurant", "Haupteingang", "Eingang",
      "Empfang", "Parkhaus", "ambulante Sprechstunde", "Geburtshilfe", "Kinderstation", "Blutabnahme", "Aufzüge", "Kapelle", "Geldautomat",
      "MRT", "CT", "Ultraschall", "Tageschirurgie", "Krebszentrum", "Augenklinik",
    ),
  },
  it: {
    wake: "Ehi Siri",
    phrases: P(
      "{app} trova un reparto", "{app} trova un luogo", "{app} trova un ambulatorio", "{app} trova un servizio",
      "{app} dov'è il mio reparto", "{app} dov'è il mio appuntamento", "{app} dove devo andare", "{app} mi sono perso",
      "{app} aiutami a trovare la strada", "{app} indicazioni", "{app} indicazioni in ospedale", "{app} portami a un reparto",
      "{app} trova un ospedale", "Trova un reparto con {app}", "Indicazioni con {app}", "Chiedi a {app} dove andare",
      "{app} {hospital}", "{app} al {hospital}", "Indicazioni al {hospital} con {app}",
      "{app} trova {facility}", "{app} {facility}", "Dov'è {facility} con {app}",
    ),
    dialogs: D(
      "Quale reparto, ambulatorio o servizio?",
      "Quale ospedale?",
      "%1$@, %2$@: %3$@. Apro le indicazioni in Findway.",
      "Ecco le indicazioni per %1$@ al %2$@.",
      "La mappa di Findway di %1$@ non ha nulla chiamato %2$@. Apro l'ospedale così puoi cercare.",
      "Findway non ha ancora una mappa interna di %@. Apro le indicazioni per l'ospedale; una volta lì, segui i cartelli o chiedi all'accettazione.",
      "Findway non ha trovato nessun ospedale chiamato %@.",
      "Non riesco a raggiungere Findway. Segui i cartelli dell'ospedale o chiedi all'accettazione.",
    ),
    facilities: F(
      "farmacia", "pronto soccorso", "raggi X", "radiologia", "bagni", "caffetteria", "ristorante", "ingresso principale", "ingresso",
      "accettazione", "parcheggio", "ambulatori", "maternità", "pediatria", "prelievi", "ascensori", "cappella", "bancomat",
      "risonanza magnetica", "TAC", "ecografia", "chirurgia diurna", "oncologia", "oculistica",
    ),
  },
  pt: {
    wake: "E aí, Siri",
    phrases: P(
      "{app} encontra uma enfermaria", "{app} encontra um lugar", "{app} encontra um consultório", "{app} encontra um setor",
      "{app} onde fica minha enfermaria", "{app} onde é minha consulta", "{app} para onde eu vou", "{app} estou perdido",
      "{app} me ajuda a achar o caminho", "{app} direções", "{app} direções no hospital", "{app} me leva para uma enfermaria",
      "{app} encontra um hospital", "Encontre uma enfermaria com {app}", "Direções com {app}", "Pergunte ao {app} para onde ir",
      "{app} {hospital}", "{app} no {hospital}", "Direções no {hospital} com {app}",
      "{app} encontra {facility}", "{app} {facility}", "Onde fica {facility} com {app}",
    ),
    dialogs: D(
      "Qual enfermaria, consultório ou setor?",
      "Qual hospital?",
      "%1$@, %2$@: %3$@. Abrindo as direções no Findway.",
      "Aqui estão as direções para %1$@ no %2$@.",
      "O mapa do Findway de %1$@ não tem nada chamado %2$@. Vou abrir o hospital para você procurar.",
      "O Findway ainda não tem um mapa interno de %@. Vou abrir as direções até o hospital; lá, siga as placas ou pergunte na recepção.",
      "O Findway não encontrou nenhum hospital chamado %@.",
      "Não consegui acessar o Findway agora. Siga as placas do hospital ou pergunte na recepção.",
    ),
    facilities: F(
      "farmácia", "pronto-socorro", "raio-X", "radiologia", "banheiros", "cafeteria", "restaurante", "entrada principal", "entrada",
      "recepção", "estacionamento", "ambulatório", "maternidade", "pediatria", "exames de sangue", "elevadores", "capela", "caixa eletrônico",
      "ressonância", "tomografia", "ultrassom", "cirurgia ambulatorial", "oncologia", "oftalmologia",
    ),
  },
  nl: {
    wake: "Hé Siri",
    phrases: P(
      "{app} zoek een afdeling", "{app} zoek een plek", "{app} zoek een polikliniek", "{app} zoek een specialisme",
      "{app} waar is mijn afdeling", "{app} waar is mijn afspraak", "{app} waar moet ik heen", "{app} ik ben verdwaald",
      "{app} help me de weg te vinden", "{app} routebeschrijving", "{app} route in het ziekenhuis", "{app} breng me naar een afdeling",
      "{app} zoek een ziekenhuis", "Zoek een afdeling met {app}", "Routebeschrijving met {app}", "Vraag {app} waar ik heen moet",
      "{app} {hospital}", "{app} in {hospital}", "Route in {hospital} met {app}",
      "{app} zoek {facility}", "{app} {facility}", "Waar is {facility} met {app}",
    ),
    dialogs: D(
      "Welke afdeling, polikliniek of welk specialisme?",
      "Welk ziekenhuis?",
      "%1$@, %2$@: %3$@. De route opent in Findway.",
      "Hier is de route naar %1$@ in %2$@.",
      "De kaart van %1$@ in Findway heeft niets dat %2$@ heet. Ik open het ziekenhuis zodat je kunt zoeken.",
      "Findway heeft nog geen binnenkaart van %@. Ik open de route naar het ziekenhuis; volg daar de borden of vraag het bij de receptie.",
      "Findway vond geen ziekenhuis met de naam %@.",
      "Ik kan Findway nu niet bereiken. Volg de borden in het ziekenhuis of vraag het bij de receptie.",
    ),
    facilities: F(
      "apotheek", "spoedeisende hulp", "röntgen", "radiologie", "toiletten", "koffiecorner", "restaurant", "hoofdingang", "ingang",
      "receptie", "parkeergarage", "poliklinieken", "verloskunde", "kinderafdeling", "bloedafname", "liften", "stiltecentrum", "geldautomaat",
      "MRI", "CT-scan", "echo", "dagbehandeling", "oncologie", "oogheelkunde",
    ),
  },
  ar: {
    wake: "يا Siri",
    phrases: P(
      "{app} ابحث عن جناح", "{app} ابحث عن مكان", "{app} ابحث عن عيادة", "{app} ابحث عن قسم",
      "{app} أين جناحي", "{app} أين موعدي", "{app} إلى أين أذهب", "{app} أنا تائه",
      "{app} ساعدني في إيجاد طريقي", "{app} الاتجاهات", "{app} الاتجاهات في المستشفى", "{app} خذني إلى جناح",
      "{app} ابحث عن مستشفى", "ابحث عن جناح باستخدام {app}", "الاتجاهات باستخدام {app}", "اسأل {app} إلى أين أذهب",
      "{app} {hospital}", "{app} في {hospital}", "الاتجاهات في {hospital} باستخدام {app}",
      "{app} ابحث عن {facility}", "{app} {facility}", "أين {facility} باستخدام {app}",
    ),
    dialogs: D(
      "أي جناح أو عيادة أو قسم؟",
      "أي مستشفى؟",
      "%1$@، %2$@: %3$@. جارٍ فتح الاتجاهات في Findway.",
      "إليك الاتجاهات إلى %1$@ في %2$@.",
      "خريطة Findway لـ %1$@ لا تحتوي على شيء باسم %2$@. سأفتح المستشفى لتبحث بنفسك.",
      "لا تتوفر لدى Findway خريطة داخلية لـ %@ بعد. سأفتح الاتجاهات إلى المستشفى؛ وعند وصولك اتبع اللافتات أو اسأل في الاستقبال.",
      "لم يعثر Findway على مستشفى باسم %@.",
      "تعذّر الوصول إلى Findway الآن. اتبع لافتات المستشفى أو اسأل في الاستقبال.",
    ),
    facilities: F(
      "الصيدلية", "الطوارئ", "الأشعة السينية", "قسم الأشعة", "دورات المياه", "المقهى", "المطعم", "المدخل الرئيسي", "المدخل",
      "الاستقبال", "موقف السيارات", "العيادات الخارجية", "قسم الولادة", "جناح الأطفال", "تحاليل الدم", "المصاعد", "المصلى", "الصراف الآلي",
      "الرنين المغناطيسي", "الأشعة المقطعية", "الموجات فوق الصوتية", "جراحة اليوم الواحد", "مركز الأورام", "عيادة العيون",
    ),
  },
  ja: {
    wake: "Hey Siri",
    phrases: P(
      "{app}で病棟を探す", "{app}で場所を探す", "{app}で外来を探す", "{app}で診療科を探す",
      "{app}私の病棟はどこ", "{app}予約の場所はどこ", "{app}どこに行けばいい", "{app}道に迷った",
      "{app}道案内して", "{app}道順", "{app}病院内の道順", "{app}病棟に連れて行って",
      "{app}で病院を探す", "{app}を使って病棟を探す", "{app}で道順を調べる", "{app}にどこへ行くか聞く",
      "{app} {hospital}", "{app} {hospital}で", "{hospital}の道順を{app}で",
      "{app}で{facility}を探す", "{app} {facility}", "{app}で{facility}はどこ",
    ),
    dialogs: D(
      "どの病棟、外来、または診療科ですか?",
      "どの病院ですか?",
      "%1$@、%2$@:%3$@。Findwayで道順を開きます。",
      "%2$@の%1$@への道順です。",
      "Findwayの%1$@の地図には%2$@という場所がありません。病院のページを開きますので、探してみてください。",
      "Findwayには%@の院内地図がまだありません。病院までの道順を開きます。到着したら案内表示に従うか、受付でお尋ねください。",
      "Findwayで%@という病院が見つかりませんでした。",
      "今Findwayに接続できません。病院の案内表示に従うか、受付でお尋ねください。",
    ),
    facilities: F(
      "薬局", "救急外来", "レントゲン", "放射線科", "トイレ", "カフェ", "レストラン", "正面玄関", "入口",
      "受付", "駐車場", "外来", "産科", "小児病棟", "採血", "エレベーター", "礼拝堂", "ATM",
      "MRI検査", "CT検査", "超音波検査", "日帰り手術", "がんセンター", "眼科",
    ),
  },
  "zh-Hans": {
    wake: "嘿 Siri",
    phrases: P(
      "{app}找病房", "{app}找地方", "{app}找门诊", "{app}找科室",
      "{app}我的病房在哪里", "{app}我的预约在哪里", "{app}我该去哪里", "{app}我迷路了",
      "{app}帮我找路", "{app}路线", "{app}医院内路线", "{app}带我去病房",
      "{app}找医院", "用{app}找病房", "用{app}查路线", "问{app}该去哪里",
      "{app} {hospital}", "{app}在{hospital}", "用{app}查{hospital}的路线",
      "{app}找{facility}", "{app} {facility}", "用{app}找{facility}在哪里",
    ),
    dialogs: D(
      "哪个病房、门诊或科室?",
      "哪家医院?",
      "%1$@,%2$@:%3$@。正在 Findway 中打开路线。",
      "这是前往%2$@%1$@的路线。",
      "Findway 的%1$@地图上没有叫%2$@的地方。我会打开这家医院,方便你查找。",
      "Findway 还没有%@的室内地图。我会打开前往医院的路线;到达后请按指示牌走,或询问前台。",
      "Findway 找不到名为%@的医院。",
      "现在无法连接 Findway。请按医院指示牌走,或询问前台。",
    ),
    facilities: F(
      "药房", "急诊", "X光", "放射科", "洗手间", "咖啡厅", "餐厅", "正门", "入口",
      "前台", "停车场", "门诊部", "产科", "儿科病房", "抽血", "电梯", "礼拜堂", "取款机",
      "核磁共振", "CT检查", "B超", "日间手术", "肿瘤中心", "眼科",
    ),
  },
}

// The language Siri most likely speaks on this phone (the device's own
// language), when it is one of these; null for English and the rest.
export function siriLangOf(deviceLang: string | null | undefined): SiriLang | null {
  const l = (deviceLang ?? "").toLowerCase()
  if (l.startsWith("zh")) return /hant|tw|hk|mo/.test(l) ? null : "zh-Hans"
  const base = l.split(/[-_]/)[0]
  return (SIRI_LANGS as readonly string[]).includes(base) ? (base as SiriLang) : null
}

// A phrase to say, as the tip shows it: "Oye Siri, Findway busca una sala".
export function siriTipPhrase(lang: SiriLang | null, key: "ward" | "pharmacy"): string {
  if (!lang) return key === "ward" ? "Hey Siri, Findway find a ward" : "Hey Siri, Findway find the pharmacy"
  const loc = SIRI_LOCALES[lang]
  const said =
    key === "ward"
      ? loc.phrases["{app} find a ward"].replace("{app}", "Findway")
      : loc.phrases["{app} find the {facility}"].replace("{app}", "Findway").replace("{facility}", loc.facilities.pharmacy)
  return `${loc.wake}, ${said}`
}
