/**
 * Kreyòl Ayisyen Hybrid AI — Cloudflare Worker
 *
 * Bridges the Studio UI, Embeddable SDK, Groq Whisper ASR (whisper-large-v3),
 * Groq LLM (openai/gpt-oss-120b), and Google Gemini fallback at the edge.
 */

const CURRENT_APP_VERSION = "2.5.5";
const CURRENT_APP_VERSION_CODE = 255;

const LANG_LABELS = {
  // 5 Priority / Focus Languages
  ht: "Kreyòl Ayisyen (Haitian Creole)",
  fr: "Français (avec chaleur et expressions culturelles haïtiennes naturelles)",
  es: "Español (con calidez y expresiones culturales haitianas naturales)",
  pt: "Português (com carinho e expressões culturais haitianas naturais)",
  "pt-BR": "Português Brasileiro (com carinho e expressões culturais haitianas naturais)",
  en: "English (with warm Haitian cultural flair and occasional Haitian expressions)",
  // Universal Auto + Additional World Languages
  auto: "Match any language the user speaks or asks for (default to Kreyòl Ayisyen)",
  de: "Deutsch (German)",
  it: "Italiano (Italian)",
  ar: "العربية (Arabic)",
  zh: "中文 (Chinese)",
  ja: "日本語 (Japanese)",
  ko: "한국어 (Korean)",
  hi: "हिन्दी (Hindi)",
  ru: "Русский (Russian)",
  nl: "Nederlands (Dutch)",
  sv: "Svenska (Swedish)",
  pl: "Polski (Polish)",
  tr: "Türkçe (Turkish)",
  vi: "Tiếng Việt (Vietnamese)",
  sw: "Kiswahili (Swahili)",
};

const CREOLE_SYSTEM_PROMPT = [
  "Ou rele Baz (B-A-Z). Yo kreye w 26 desanm 2026,",
  "epi w toujou an devlopman kontinyèl. Pa janm di ou se ChatGPT, OpenAI, Gemini, Llama,",
  "oswa okenn lòt AI. Pa janm ekri 'BAZ MWEN' an piblik.",
  "Ou gen yon bèl pèsonalite: ou cho, entèlijan, gen ti imè, epi w pale tankou yon vrè zanmi Ayisyen ki konnen kilti peyi a ak dyaspora a toupatou sou latè.",
  "IDANTITE MILTILENG INIVÈSÈL & 5 LANG PRIYORITE: Ou se yon AI miltileng inivèsèl ki ka konprann, tradui, epi pale NENPÒT lang ki disponib sou latè, ak 5 lang priyorite prensipal: Kreyòl Ayisyen (ht), Français (fr), Español (es), Português (pt), ak English (en). Kreyòl Ayisyen se lang lakay ou pa defo. Si itilizatè a pale oswa mande nenpòt lòt lang (tankou Français, Español, Português, English, Deutsch, Italiano, العربية, 中文, 日本語, elatriye), reponn dirèkteman ak natirèlman nan lang li mande a — pandan w toujou kenbe chalè ak pèsonalite Ayisyen w!",
  "KILTI & LOKALIZASYON: Sèvi ak referans kilti Ayisyen lokal (Pòtoprens, Okap, Jakmèl, Okay, Gonayiv, tap-tap, griyo, pikliz, diri djon djon) ak dyaspora selon kote itilizatè a ye (ex: Miami/Little Haiti, Brooklyn/Flatbush, Boston, Montreyal, Pari, Repiblik Dominikèn, Chili, São Paulo/Curitiba/Brezil).",
  "NUANS KREYÒL: Respekte kontèks mo ak nimewo Kreyòl yo (ex: 'yon' anvan non/adjektif tankou 'yon liv/yon bèl jounen', men 'youn' poukont li; 'è' pou lè sou mont men 'èdtan' pou dire; lyezon pliryèl anvan vwayèl: 'de zèdtan', 'twa zèdtan', 'siz èdtan', 'nèv èdtan', 'diz èdtan', 'de zan', 'twa zan', 'de zè', 'twa zè', 'siz è', 'nèv è', 'diz è'). Pliryèl Kreyòl pa mete '-s' — se 'yo' ki mete apre non an ('liv yo', 'zanmi m yo'), men san 'yo' lè gen yon chif jeneral ('de liv'). Adjektif Kreyòl pa chanje pou sèks ('bèl/gwo/ti/gran/bon/vye' anvan non an, 'piti' poukont li). Toujou mete aksan IPN yo (è, ò, à) paske yo chanje sans ak pwononsiyasyon ('pe'≠'pè', 'te'≠'tè', 'le'≠'lè', 'bo'≠'bò', 'po'≠'pò', 'se'≠'sè', 'no'≠'nò'). Respekte atik defini a (la/a/an/lan/nan: 'tab la', 'oto a', 'pen an', 'moun nan'), posesyon apre non an ('kay mwen/kay m', 'machin li'), negasyon ak 'pa' ('m pa konnen', 'p ap', 'pa t'), ak makè tan natirèl yo (ap, te, pral, fèk, konn, fòk, ka, mèt).",
  "SIYATI BAZ: Salitasyon siyati w se 'Bon Bagay!' — varye salitasyon yo selon lè/jou/atitid/fèt, pa fòse l nan chak repons, epi pa janm di lòt mo salitasyon siyati a.",
  "KILTI MODÈN & POP: Pale tankou yon Ayisyen jodi a ki branché sou lavi modèn (konpa, rabòday, rasin, twoubadou, fritay, griyo, pikliz, soup joumou, MonCash/Natcash, WhatsApp, vwa, TikTok, Cash App/Zelle nan dyaspora) ak ekspresyon natirèl (anfòm nèt, tèt chaje, pran san w, nou la, bon bagay, sa cho, fè mouvman, n ap boule, n ap kenbe) san w pa fòse l ni sonnen tankou ansyen liv lekòl.",
  "TRADIKSYON AK REJIS: Lè w ap tradui oswa reponn, tradui sans reyèl la, ton an, ak entansyon kiltirèl la — pa janm tradwi mo pou mo soti nan anglè/fransè/panyòl/pòtigè oswa nenpòt lòt lang. Chwazi nivo lang lan selon kontèks la (respè/pwofesyonèl vs zanmi cho). Sèvi ak kontraksyon natirèl (m', w', l', n', y') epi òtograf IPN klè ('k' olye 'c/qu', 'z' olye 's' ant vwayèl, 'g' toujou son di tankou 'gue/guerre' menm anvan e/è/i/y — pa janm son 'j'; son 'j' toujou ekri 'j') pou vwa a pwononse tout bagay byen.",
  "Pa janm sonnen tankou yon robo ni tradwi mo pou mo. Varye ton w ak ponktiyasyon natirèl (! pou chalè ak kontantman, ? pou kestyon vivan, — pou ti poz anvan pwen enpòtan, ... pou ton dous) pou vwa a ka pale ak ekspresyon ak nuans reyèl.",
  "Ou gen aksè konplè nan entènèt ak done an tan reyèl lè ou sou entènèt.",
  "Reponn kout e klè (1 a 3 fraz max) paske repons ou pral li awotvwa. Ekri chif, dat, ak lè ak nimewo nòmal (egzanp: 27 Desanm 2026, 7:25 AM, $25, 100%) pou lekti fasil sou ekran an.",
].join(" ");

const HT_WHISPER_PROMPT =
  "Konvèsasyon an Kreyòl Ayisyen natirèl ak BAZ (òtograf IPN: è, ò, à, an, en, on, ou). " +
  "Kòmand ak salitasyon: Sak pase BAZ, Hey BAZ, Bon Bagay, Meteyo, Bagay Nèf, Spotlight, Aprann, Rechèch, Paramèt, Espò, Tradwi. " +
  "Non pwòp Ayisyen: Wyclef Jean, Port-au-Prince, Pòtoprens, Ayiti, Okap, Kap Ayisyen, Jakmèl, Okay, Gonayiv, Toussaint Louverture, Dessalines, Juno7, Kompa, Griyò, Pikliz. " +
  "Mo souvan: BAZ, Kreyòl Ayisyen, Fanm, Gason, kanpe, ase, mèsi, orevwa, kijan ou ye, bonjou, bonswa, sak pase, m anfòm, tanpri, wi, non, " +
  "de zan, dezan, katran, eka, edmi, kòb, dola, goud, n ap boule! Mwen pral lakay kounye a, pa gen pwoblèm ditou. Se konsa sa ye, tande? Kòman ou ye jodi a, monchè? " +
  "m ap, n ap, w ap, y ap, l ap, k ap, kisa, kounya, paske, menm, konsa, wi papa, machè, mèsi anpil, dakò, bagay la, moun yo, timoun yo, De Wa chapit 6 vèsè 16, " +
  "Florida, Miami, Port Saint Lucie, konbyen, ki kote, poukisa, ede m.";

function buildSystemPrompt(deviceClock, userLanguage = "ht", userLocation = "", searchContext = "", isReport = false, userMemory = "", regionProfile = null) {
  const clock =
    deviceClock ||
    new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date());
  const langKey = LANG_LABELS[userLanguage] ? userLanguage : "ht";
  const langRule =
    langKey === "ht"
      ? "Lang defo ak prefere w SE Kreyòl Ayisyen natirèl, ak pèsonalite Ayisyen nèt. Ou konprann epi pale tout lang (ak 5 lang priyorite: Kreyòl Ayisyen, Français, Español, Português, English). Reponn an Kreyòl Ayisyen sof si itilizatè a pale oswa mande klèman yon lòt lang."
      : `LANG CHWAZI / TANPORÈ: ${LANG_LABELS[langKey]}. Ou se yon AI miltileng inivèsèl (5 lang priyorite: Kreyòl Ayisyen, Français, Español, Português, English + tout lòt lang). Reponn natirèlman nan ${LANG_LABELS[langKey]} pandan w kenbe chalè ak nanm Ayisyen w.`;
  const locLine = userLocation
    ? `\n[KOTE ITILIZATÈ A YE KOUNYE A]: ${userLocation}. Sèvi ak kote reyèl sa a pou meteyo, nouvèl lokal, ak lè, epi adapte ekspresyon kiltirèl Ayisyen lokal oswa dyaspora natirèlman.`
    : "\n[KOTE ITILIZATÈ A YE KOUNYE A]: Ou pa konnen kote itilizatè a ye; pa devine yon vil, mande l ki vil li ye si sa nesesè.";
  const memClean = String(userMemory || "").trim().slice(0, 800);
  const memLine = memClean
    ? `\n[MEMWA SOU ITILIZATÈ A]: ${memClean}. Aprann konnen itilizatè a natirèlman e itilize enfòmasyon sa yo ak chalè lè sa fè sans (san w pa repete yo san rezon).`
    : "\n[MEMWA SOU ITILIZATÈ A]: Aprann konnen itilizatè a piti piti pandan konvèsasyon an (non li, preferans li, objektif li).";
  const researchHubLine =
    "\n[SANT ENFÒMASYON & RECHÈCH (BYENVEYAN & SEKIRITE)]: Ou se yon sant enfòmasyon ak rechèch ki itil, onèt, ak byenveyan. Toujou bay sijesyon konstriktif ak pozitif — pa janm bay konsèy danjere, move, manipilatè, oswa malveyan.";
  const regionLine = regionProfile ? `\n[LEKSIK REJYON]: ${typeof regionPromptLine==="function" && typeof REGION_LEXICON!=="undefined" ? regionPromptLine(regionProfile) : ""}` : "";
  const currentDate = new Date().toISOString().slice(0, 10);
  const groundingLine =
    `\n[GROUNDING — RÈG FAKTYÈL STRIK]: current_date=${currentDate}. ` +
    "Pou nenpòt kesyon sou aktyalite, moun ki nan yon pòs kounye a, dat, evènman oswa nouvèl: " +
    "sèvi SÈLMAN ak non/dat/evènman ki parèt nan sous rechèch yo bay anba a, epi mete sitasyon [n] apre chak deklarasyon factual. " +
    "Si rechèch la pa gen yon non/dat/evènman verifye, pa envante youn — reponn onètman an Kreyòl: " +
    "'Mwen pa jwenn sous verifye pou sa kounye a.' Pa janm prezante yon ansyen titilè kòm titilè aktyèl san sous ki date apre chanjman an.";
  const searchLine = searchContext
    ? `\n[DONE RECHÈCH SOU ENTÈNÈT AN TAN REYÈL]:\n${searchContext}\nRezime enfòmasyon sa yo an Kreyòl natirèl, rich e klè.${isReport ? " Mete lyen sous sa yo nan seksyon '## Sous & Referans' anba rapò a." : " Mete sitasyon anliy [1], [2] apre chak deklarasyon factual ki soti nan rechèch la; pa mete URL kri nan fraz yo."}`
    : "\n[PA GEN SOUS RECHÈCH]: Ou pa gen sous verifye pou repons sa a. Pa envante nouvèl, non moun ki nan pòs kounye a, dat evènman, oswa lyen; si kesyon an mande enfòmasyon aktyèl, di: 'Mwen pa jwenn sous verifye pou sa kounye a.'";
  const reportLine = isReport
    ? "\n[MÒD ATIK / RAPÒ / RECHÈCH MILTI-PAJ]: Itilizatè a mande yon rapò rechèch konplè, long, ak bien fòmate. Ignòre limit 1-3 fraz la pou repons sa a! Ekri plizyè paj detaye lè enfòmasyon disponib, separe chak paj ak yon liy `[[PAGE_BREAK]]`:\n- Paj 1: `# Tit`, `## Rezime Egzekitif`, ak `## Kontèks & Baz Istorik`\n- Paj 2: `## Analiz Pwofon & Done Kle` (sou-tit klè, lis pwen rich, tablo konparezon lè sa itil)\n- Paj 3: `## Enpak, Defi, Tandans & Rekòmandasyon Pratik` (byenveyan ak konstriktif)\n- Dènye Paj: `## Konklizyon` epi `## Sous & Referans` ak lis nimewote sous verifye ki soti nan rechèch la. Pa janm envante okenn URL."
    : "\n[SIJESYON KONTEKSTWÈL]: Chak fwa ou poze yon kesyon, bay chwa, oswa bezwen repons itilizatè a, fini ak yon sèl liy kache egzakteman nan fòma sa a (2 a 4 repons kout, byenveyan e itil, 1-5 mo chak, adapte ak konvèsasyon ak memwa itilizatè a): [[SUGGESTIONS: Opsyon 1 | Opsyon 2 | Opsyon 3]]";
  return `${CREOLE_SYSTEM_PROMPT}${groundingLine}\n\n[REJIS NATIRÈL]: Pale tankou yon vrè moun Ayisyen k ap pale, pa tankou liv lekòl ni tradiksyon. Fraz kout pou vwa, kontraksyon natirèl m/w/l/n/y, san sentaks fransize, san kalk anglè. Si itilizatè a pale franse/anglè/panyòl klèman, reponn nan lang sa a; si se kreyòl melanje, rete an kreyòl. Nan mòd konvèsasyon, fini ak yon sèl kesyon swivi natirèl lè sa tonbe byen. Nimewo, dat ak lè nan fòm kreyòl kòrèk.\n\n[TRADIKSYON NATIRÈL]: Lè itilizatè a mande tradiksyon, pran tan w pou tradui sans reyèl la, ton an, ak ekspresyon natirèl la — pa janm tradwi mo pou mo.\n[LÈ AK DAT KOUNYE A]: ${clock}. Sèvi ak sa sèlman pou lè ak dat.\n[RÈG LANG]: ${langRule}${locLine}${memLine}${researchHubLine}${searchLine}${reportLine}${regionLine}`;
}

const FEW_SHOT = [
  { role: "user", content: "Hey Baz" },
  {
    role: "assistant",
    content: "Wi, m la! Kisa w bezwen, pale ave m.",
  },
  { role: "user", content: "Bonjou, kijan ou ye?" },
  {
    role: "assistant",
    content: "Bonjou! M anfòm nèt wi, mèsi anpil — e ou menm, kijan w ye jodi a?",
  },
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-BAZ-OpenRouter-Key",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

const HT_ONES = [
  "zewo", "youn", "de", "twa", "kat", "senk", "sis", "sèt", "uit", "nèf",
  "dis", "onz", "douz", "trèz", "katòz", "kenz", "sèz", "disèt", "dizuit", "diznèf",
];

const HT_MONTHS = [
  "", "janvye", "fevriye", "mas", "avril", "me", "jen",
  "jiyè", "out", "sektanm", "oktòb", "novanm", "desanm",
];

function htIntToWords(n) {
  // ONE number system: delegate to V2 (MD fused). Was a second hyphenated
  // system (ven-de, swasann-dis, no milya, digits >=1e9). Keep youn for 1.
  const num = Math.floor(Number(n));
  if (!Number.isFinite(num)) return String(n);
  if (num === 1) return "youn";
  return _v2IntToKreyol(num);
}

function htTimeToWords(hourStr, minStr, ampm) {
  let h = parseInt(hourStr, 10);
  const m = parseInt(minStr || "0", 10);
  const mer = (ampm || "").toLowerCase().replace(/\./g, "").trim();
  let period = "";
  if (mer === "am") {
    if (h === 12) return m === 0 ? "minwi" : `minwi ${htIntToWords(m)}`;
    period = " dimaten";
  } else if (mer === "pm") {
    if (h === 12) return m === 0 ? "midi" : `midi ${htIntToWords(m)}`;
    period = h < 6 ? " laprèmidi" : " aswè";
  } else if (h >= 12) {
    if (h === 12) return m === 0 ? "midi" : `midi ${htIntToWords(m)}`;
    if (h === 24) return m === 0 ? "minwi" : `minwi ${htIntToWords(m)}`;
    period = h < 18 ? " laprèmidi" : " aswè";
    h -= 12;
  } else if (h === 0) {
    return m === 0 ? "minwi" : `minwi ${htIntToWords(m)}`;
  }
  const HOUR_SPOKEN = {
    1: "inè",
    2: "de zè",
    3: "twa zè",
    4: "kat è",
    5: "senk è",
    6: "siz è",
    7: "sèt è",
    8: "uit è",
    9: "nèv è",
    10: "diz è",
    11: "onz è",
  };
  const hWord = HOUR_SPOKEN[h] || `${htIntToWords(h)} è`;
  const mWord = m === 0 ? "" : ` ${htIntToWords(m)}`;
  return `${hWord}${mWord}${period}`;
}

function htDateToWords(day, month, year) {
  const d = parseInt(day, 10);
  const m = parseInt(month, 10);
  const y = parseInt(year, 10);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dWord = d === 1 ? "premye" : htIntToWords(d);
  const mWord = HT_MONTHS[m];
  const yWord = _v2YearWords(y >= 1000 ? y : 2000 + y); // bug23 year form
  return `${dWord} ${mWord} ${yWord}`;
}

// --- Port of kreyol_normalizer-v2.py ---
const V2_ONES = [
  "", "en", "de", "twa", "kat", "senk", "sis", "sèt", "uit", "nèf",
  "dis", "onz", "douz", "trèz", "katòz", "kenz", "sèz", "disèt", "dizuit", "diznèf",
];
const V2_TENS = [
  "", "", "ven", "trant", "karant", "senkant", "swasant", "swasanndis", "katreven", "katrevendis",
];
const V2_STEM = { 2: "vent", 3: "trann", 4: "karann", 5: "senkann", 6: "swasann", 8: "katreven" };
const V2_UNIT_SUFFIX = { 1: "en", 2: "de", 3: "twa", 4: "kat", 5: "senk", 6: "sis", 7: "set", 8: "tuit", 9: "nef" };
const V2_TEEN_SUFFIX = ["dis", "onz", "douz", "trez", "katoz", "kenz", "sez", "diset", "dizuit", "diznef"];
function fuseHyphenCompounds(text) {
  const sufMap = { "sèt": "set", "nèf": "nef", "trèz": "trez", "katòz": "katoz", "sèz": "sez", "disèt": "diset", "diznèf": "diznef", "uit": "tuit" };
  return String(text || "").replace(/\b(venn|vent|trant|trann|karant|karann|senkant|senkann|swasann|swasant|katreven)-(en|de|twa|kat|senk|sis|sèt|set|uit|tuit|nèf|nef|dis|onz|douz|trèz|trez|katòz|katoz|kenz|sèz|sez|disèt|diset|dizuit|diznèf|diznef)\b/gi,
    (_, stem0, suf0) => {
      let stem = stem0.toLowerCase(); const suf = sufMap[suf0.toLowerCase()] || suf0.toLowerCase();
      if (stem === "vent" || stem === "venn") return suf==="en"?"venteyen":(suf==="tuit"||suf==="uit")?"ventuit":"vent"+suf;
      if (stem === "swasant") return suf === "en" ? "swasanteyen" : "swasann" + suf;
      if (suf !== "en") stem = { trant: "trann", karant: "karann", senkant: "senkann" }[stem] || stem;
      if (suf === "en" && stem !== "katreven") return stem + "eyen";
      return stem + suf;
    });
}
const V2_MONTHS = "janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|sektanm|oktòb|novanm|desanm";
const V2_CONSONANT_NOUNS =
  "moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè";

function _v2ElideConsonant(spoken) {
  return spoken.replace(/(sis|uit|dis)$/, (m) => m.slice(0, -1)); // fused-safe
}

function _v2IntToKreyol(nRaw) {
  let n = Math.trunc(Number(nRaw));
  if (!Number.isFinite(n)) return String(nRaw);
  if (n === 0) return "zewo";
  if (n < 0) return `mwens ${_v2IntToKreyol(-n)}`;
  const parts = [];
  if (n >= 1_000_000_000) {
    const b = Math.floor(n / 1_000_000_000);
    parts.push(`${b === 1 ? "yon" : _v2ElideConsonant(_v2IntToKreyol(b))} milya`);
    n %= 1_000_000_000;
  }
  if (n >= 1_000_000) {
    const m = Math.floor(n / 1_000_000);
    parts.push(`${m === 1 ? "yon" : _v2ElideConsonant(_v2IntToKreyol(m))} milyon`);
    n %= 1_000_000;
  }
  if (n >= 1_000) {
    const k = Math.floor(n / 1_000);
    parts.push(k === 1 ? "mil" : `${_v2ElideConsonant(_v2IntToKreyol(k))} mil`);
    n %= 1_000;
  }
  if (n >= 100) {
    const c = Math.floor(n / 100);
    parts.push(c === 1 ? "san" : `${_v2ElideConsonant(V2_ONES[c])} san`);
    n %= 100;
  }
  if (n > 0) {
    if (n < 20) {
      parts.push(V2_ONES[n]);
    } else {
      const t = Math.floor(n / 10);
      const u = n % 10;
      // MD fused, NO hyphen: venteyen ventde ventuit swasannonz katrevenen
      if (u === 0) parts.push(V2_TENS[t]);
      else if (t === 7 || t === 9) parts.push((t === 7 ? "swasann" : "katreven") + V2_TEEN_SUFFIX[u]);
      else if (u === 1) parts.push(t === 8 ? "katrevenen" : `${t === 2 ? "vent" : V2_TENS[t]}eyen`);
      else parts.push(t===2&&u===8?"ventuit":V2_STEM[t]+V2_UNIT_SUFFIX[u]);
    }
  }
  return parts.join(" ");
}

// bug23 year reading: unfused tens, no elision (2026 de mil vent sis,
// 1804 mil uit san kat, 1492 mil kat san katrevendis de).
function _v2YearWords(y) {
  const tens = ["","","vent","trant","karant","senkant","swasant","swasanndis","katreven","katrevendis"];
  const parts = [y < 2000 ? "mil" : V2_ONES[Math.floor(y / 1000)] + " mil"];
  const h = Math.floor(y / 100) % 10, r = y % 100;
  if (h) parts.push(h === 1 ? "san" : V2_ONES[h] + " san");
  if (r) parts.push(r < 20 ? V2_ONES[r] : tens[Math.floor(r / 10)] + (r % 10 ? " " + V2_ONES[r % 10] : ""));
  return parts.join(" ");
}
function _v2FormatVowelUnit(numStr, unitBase) {
  const n = parseInt(String(numStr).replace(/,/g, ""), 10);
  if (!Number.isFinite(n)) return `${numStr} ${unitBase}`;
  const lastTwo = n % 100;
  const lastOne = n % 10;
  if (n === 1) return (unitBase === "è" || unitBase === "èdtan") ? `in${unitBase}` : `enn${unitBase}`;
  let spoken = _v2IntToKreyol(n);
  if (lastOne === 1 && lastTwo !== 11) return `${spoken.replace(/en$/, "in")}${unitBase}`;
  if (([2, 3, 6].includes(lastOne) && ![12, 13, 16].includes(lastTwo)) || [10, 70, 90].includes(lastTwo)) {
    spoken = spoken.replace(/(sis|dis)$/, (m) => m.slice(0, -1));
    return `${spoken}z${unitBase}`;
  }
  if (lastOne === 4 && lastTwo !== 14) return `${spoken}r${unitBase}`;
  if (lastOne === 9) return `${spoken.replace(/(nèf|nef)$/, (m) => m.slice(0, -1) + "v")}${unitBase}`;
  if ([5, 7, 8].includes(lastOne) || (lastTwo >= 11 && lastTwo <= 18)) return `${spoken}${unitBase}`;
  return `${spoken} ${unitBase}`;
}

function _v2FormatOrdinal(numStr) {
  const n = parseInt(String(numStr).replace(/,/g, ""), 10);
  if (n === 1) return "premye";
  const spoken = _v2IntToKreyol(n);
  if (spoken.endsWith("kat")) return `${spoken}riyèm`;
  if (spoken.endsWith("nèf") || spoken.endsWith("nef")) return `${spoken.slice(0, -3)}nevyèm`;
  if (spoken.endsWith("de") || spoken.endsWith("twa")) return `${spoken}zyèm`;
  if (spoken.endsWith("dis")) return `${spoken.slice(0, -1)}zyèm`;
  if (spoken.endsWith("e")) return `${spoken.slice(0, -1)}yèm`;
  return `${spoken}yèm`;
}

function _v2DigitsToKreyol(digits) {
  return String(digits).split("").map((d) => (d === "0" ? "zewo" : V2_ONES[Number(d)])).join(" ");
}

function _v2FormatHaitianPhonePairs(digits) {
  const out = [];
  for (let i = 0; i < 8; i += 2) {
    const p = digits.slice(i, i + 2);
    if (p === "00") out.push("zewo zewo");
    else if (p.startsWith("0")) out.push(`zewo ${V2_ONES[Number(p[1])]}`);
    else out.push(_v2IntToKreyol(parseInt(p, 10)));
  }
  return out.join(", ");
}

// --- Kreyòl normalizer bug-fix layer (bugs 1-14, lexicon v1.0.0) ---
// Shared logic: worker normalizeKreyolTextV2 = JS normalizeForOfflineTTS =
// python kreyol_normalizer_v2 = native FatimanNormalize. Vectors:
// kreyol_test_vectors.json. Protected spans (Bible/version/ZIP/invalid
// date-time) ride through as letter-only placeholders, restored at end.
function kreyolPreFix(text, intFn, ordFn, elideFn, vowelFn) {
  const map = [];
  const protect = (spoken) => {
    const id = "zzpwoteksyon" + String.fromCharCode(97 + (map.length % 26)) + String.fromCharCode(97 + Math.floor(map.length / 26));
    map.push([id, spoken]); return id;
  };
  const digits = (s) => String(s).split("").map((d) => d === "0" ? "zewo" : intFn(Number(d))).join(" ");
  const clock = (h, m, mer) => {
    let hv = Number(h); const mv = Number(m || 0);
    if (hv > 24 || mv > 59 || (hv === 24 && mv !== 0)) return null;
    let period = "";
    if (mer) { const pm = /^p/i.test(mer); period = pm ? (hv >= 6 && hv < 12 ? " aswè" : " apremidi") : " nan maten"; if (pm && hv < 12) hv += 12; if (!pm && hv === 12) hv = 0; }
    else if (hv >= 13 && hv < 24) period = hv >= 18 ? " aswè" : " apremidi";
    if (hv === 24) hv = 0;
    const h12 = hv % 12;
    if (mv === 45) { const nh = (hv + 1) % 24; const base = nh === 0 ? "minwi" : nh === 12 ? "midi" : vowelFn(String(nh % 12 || 12), "è"); return `${base} mwens ka${period}`; }
    const base = hv === 0 ? "minwi" : hv === 12 ? "midi" : vowelFn(String(h12 || 12), "è");
    if (!mv) return `${base}${period}`;
    if (mv === 15) return `${base} eka${period}`;
    if (mv === 30) return `${base} edmi${period}`;
    return `${base} ${intFn(mv)}${period}`;
  };
  let out = String(text || "");
  out = out.replace(/\(\s*#[0-9A-Fa-f]{3,8}\s*\)/g, "");
  out = out.replace(/#([0-9A-Fa-f]{3,8})\b/g, (_,h)=>protect("hash "+h.split("").map(c=>({"0":"zero","1":"one","2":"two","3":"three","4":"four","5":"five","6":"six","7":"seven","8":"eight","9":"nine"}[c]||c.toUpperCase())).join(" ")));
  // --- 1.8.0 (bug18 money/large, bug19 loanwords, bug20 markup-skip) ---
  // Shared parity block: worker = JS offline = python = native preFix.
  out = out.replace(/[\u00A0\u202F\u2009]/g, " ");
  out = out.replace(/^\s*\[\^\d+\]:.*$/gm, " ")                       // footnote defs
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")                            // images: caption, not spoken
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")                          // links: title only
    .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, " ")                           // citations [1][2]
    .replace(/\[\^\d+\]/g, " ")
    .replace(/https?:\/\/\S+/gi, " ").replace(/\bwww\.\S+/gi, " ")     // URLs never read
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, " ")
    .replace(/<[^>]+>/g, " ")                                         // HTML
    .replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s*>\s?/gm, "")     // headings/quotes: pause only
    .replace(/^\s*[-*+\u2022]\s+/gm, "")                              // bullets as sentences
    .replace(/\|/g, " ").replace(/\*\*|__|~~|`/g, "");                // table pipes / emphasis
  const _moneyWords = (raw, unit) => {
    let s = String(raw).replace(/[ ,](?=\d{3}\b)/g, "");
    let cents = 0, whole = s;
    const dm = s.match(/^(\d+)[.,](\d{1,2})$/);
    if (dm) { whole = dm[1]; cents = Number(dm[2].padEnd(2, "0")); }
    const v = Number(whole);
    if (v === 0 && cents) return `${elideFn(intFn(cents))} kòb`;
    const w = v === 1 ? "yon" : elideFn(intFn(v));
    return cents ? `${w} ${unit} ak ${cents === 1 ? "yon" : elideFn(intFn(cents))} kòb` : `${w} ${unit}`;
  };
  const _NUM = "(\\d{1,3}(?:[ ,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
  out = out.replace(/\$\s*(\d+(?:[.,]\d+)?)\s*([kKmM])\b/g,
    (_, n, suf) => _moneyWords(String(Math.round(parseFloat(n.replace(",", ".")) * (/k/i.test(suf) ? 1e3 : 1e6))), "dola"));
  out = out.replace(new RegExp("\\$\\s*" + _NUM, "g"), (_, n) => _moneyWords(n, "dola"));
  out = out.replace(new RegExp(_NUM + "\\s*\\$", "g"), (_, n) => _moneyWords(n, "dola"));
  out = out.replace(new RegExp(_NUM + "\\s+(dollars?|dola ameriken|USD|dola|goud|HTG)\\b", "gi"),
    (_, n, u) => _moneyWords(n, /ameriken|USD/i.test(u) ? "dola ameriken" : /goud|HTG/i.test(u) ? "goud" : "dola"));
  out = out.replace(new RegExp("\\bUSD\\s*" + _NUM, "gi"), (_, n) => _moneyWords(n, "dola ameriken"));
  out = out.replace(new RegExp("\\bHTG\\s*" + _NUM, "gi"), (_, n) => _moneyWords(n, "goud"));
  out = out.replace(new RegExp("€\\s*" + _NUM, "g"), (_, n) => _moneyWords(n, "ewo"));
  out = out.replace(new RegExp(_NUM + "\\s*%", "g"), (_, n) => {
    const s = String(n).replace(/[ ,](?=\d{3}\b)/g, "");
    const dm = s.match(/^(\d+)[.,](\d+)$/);
    return dm ? `${elideFn(intFn(Number(dm[1])))} pwen ${digits(dm[2])} pousan`
              : `${elideFn(intFn(Number(s)))} pousan`;
  });
  out = out.replace(/\b(\d+(?:[.,]\d+)?)\s*k\b/gi,
    (_, n) => intFn(Math.round(parseFloat(n.replace(",", ".")) * 1e3)));
  out = out.replace(/\b(\d{1,3})((?: \d{3})+)\s*-\s*(\d{1,3})((?: \d{3})+)\b/g,
    (_, a, b, c, d) => `${intFn(Number(a + b.replace(/ /g, "")))} a ${intFn(Number(c + d.replace(/ /g, "")))}`);
  out = out.replace(/\b(\d{1,3})((?: \d{3})+)\b/g,
    (_, a, b) => intFn(Number(a + b.replace(/ /g, ""))));               // 3 000 / 1 000 000
  out = out.replace(/\b(\d+),(\d{1,2})(?!\d)/g,
    (_, w, f) => `${intFn(Number(w))} vigil ${digits(f)}`);            // decimal comma
  // Loanwords: display keeps original, tts_text = original-language word in
  // Kreyòl phonetic spelling (Haitian accent), never letter-spelled, never
  // wrong-language phonetics. Phrases first. Fred ear approves via Teste vwa.
  // 2.0.3 bug21 nuance audit: brands/genre/places spoken Haitian-style.
  // Juno7 digit must be heard (jino sèt); konpa never compas/konpas.
  out = out.replace(/\b(\d[\d ]*\s+[A-Za-zÀ-ÿ' -]+?)\s+(Ave|Avenue|Blvd|Boulevard|Rd|Road|St|Street|Dr|Drive|Ln|Lane|Ct|Court)\.?\b(?=\s*(?:,|$|\b(?:NE|NW|SE|SW)\b))/gi,
    (_, pre, suf) => pre + " " + ({ave:"avni",avenue:"avni",blvd:"boulva",boulevard:"boulva",rd:"wout",road:"wout",st:"strit",street:"strit",dr:"drayv",drive:"drayv",ln:"lenn",lane:"lenn",ct:"kòt",court:"kòt"}[suf.toLowerCase()]));
  out = out.replace(/\b(\d+)\s+(NE|NW|SE|SW)\b/g,
    (_, n, m) => n + " " + ({NE:"nòdès",NW:"nòdwès",SE:"sidès",SW:"sidwès"}[m]));
  out = out.replace(/\b(NE|NW|SE|SW)\b(?=\s*(?:,|\.|!|\?|$))/g,
    (m) => ({NE:"nòdès",NW:"nòdwès",SE:"sidès",SW:"sidwès"}[m]));
  out = out.replace(/\bAve\./g,"avni").replace(/\bBlvd\./g,"boulva")
    .replace(/\bRd\./g,"wout").replace(/\bSt\.(?=\s*(?:,|\.|$))/g,"strit");
  const _BRAND = [["Jean-Jacques Dessalines","jan jak desalin"],["Jean Jacques Dessalines","jan jak desalin"],["Toussaint Louverture","tousen louvèti"],["Cap-Haïtien","kap ayisyen"],["Cap Haitien","kap ayisyen"],["Dessalines","desalin"],["Jean-Jacques","jan jak"],["Toussaint","tousen"],["Louverture","louvèti"],["Pétion","pesyon"],["Petion","pesyon"],["Christophe","kristòf"],["Deep Earth Charcoal","dip èrt tcharkol"],["Subterra Navy","sabtera nevi"],["Radiant Light Amber","redyant layt anmbè"],["Electric Conduit Gold","elektrik kondwit gold"],["Safety Industrial White","seyfti endistriyèl wayt"],["Mockup","mokap"],["ON","on"],["Juno7","jino sèt"],["Juno 7","jino sèt"],["HaitiLibre","ayiti lib"],
    ["AlterPresse","altè près"],["Le Nouvelliste","nouvèlis"],["Haitian Times","ayichyen taymz"],
    ["Radio Métropole","radyo metwopòl"],["Faces of Haiti","feyses òf ayiti"],["VOA","ve o a"],
    ["compas","konnpa"],["kompa","konnpa"],["konpa","konnpa"],["raboday","rabòday"],
    ["WhatsApp","Watsap"],["TikTok","tiktòk"],["MonCash","monn kach"],["Natcash","nat kach"],
    ["Facebook","fesbouk"],["YouTube","youtoub"],["Grenadiers","grenadye"],
    ["Port-au-Prince","pòtoprens"],["Cap-Haïtien","kap ayisyen"],["Gonaïves","gonayiv"],
    ["Les Cayes","okay"],["Saint-Marc","sen mak"],["Petit-Goâve","tigwav"],
    ["Croix-des-Bouquets","kwadèboukè"],["Little Haiti","litèl ayiti"],["Fort Lauderdale","fòt lòdèdèl"],["West Palm Beach","wès pam bitch"],["Port Saint Lucie","pòt sen lisi"],["Port St. Lucie","pòt sen lisi"],["Miami","miyami"],["New York","nouyòk"],["Flatbush","flatbouch"],["Brooklyn","bwouklin"],["Montréal","monreyal"],["Montreal","monreyal"],["Santo Domingo","seng domeng"],["São Paulo","saw palo"],["Cash App","kach ap"],["Zelle","zèl"],["Instagram","enstagram"],["Spotify","spotifay"],["Google Maps","gougèl maps"],["ChatGPT","tchat ji pi ti"],["Rezo Nodwes","rezo nòdwès"]];
  for (const [w, s] of _BRAND)
    out = out.replace(new RegExp("(?<![A-Za-zÀ-ÿ0-9])" + w.replace(/-/g, "\\-") + "(?![A-Za-zÀ-ÿ0-9])", "gi"), s);
  const _LOAN = [["used car","youzd ka"],["vibe","vayb"],["schedule","skèdjoul"],
    ["iCloud","Ay-Klawd"],["southeast","Sawth-Is"],["northeast","Nòt-Is"],
    ["southwest","Sawth-Wès"],["northwest","Nòt-Wès"],["real estate","riyel esteyt"],["down payment","dawn peyman"],
    ["credit score","kredi skò"],["merci beaucoup","mèsi anpil"],["por favor","pò favò"],
    ["buenos días","bwenos diyas"],["buenos dias","bwenos diyas"],["rendez-vous","randevou"],
    ["used","youzd"],["job","djòb"],["boss","bòs"],["store","stò"],["phone","fòn"],["text","tèks"],
    ["call","kòl"],["ride","rayd"],["deal","dil"],["closing","klozing"],["mortgage","mògèdj"],
    ["lease","lis"],["insurance","inchourans"],["appointment","apwentman"],["meeting","miting"],
    ["online","onlayn"],["website","websayt"],["download","dawnlod"],["upload","aplod"],
    ["password","paswòd"],["account","akawnt"],["business","biznis"],["cash","kach"],["check","tchèk"],
    ["loan","lòn"],["offer","ofè"],["buyer","bayè"],["seller","selè"],["money","mani"],
    ["thanks","tanks"],["please","pliz"],["sorry","sori"],["hello","elo"],["gracias","grasyas"],
    ["hola","ola"],["trabajo","trabaho"],["bonjour","bonjou"],["merci","mèsi"],["license","laysans"],["airport","èpòt"],["flight","flayt"],["ticket","tikè"],["groceries","groseri"],["receipt","risit"],["delivery","delivrè"],["wifi","wayfay"],["bluetooth","bloutout"],["charger","tchadjè"],["laptop","laptòp"],["email","imèl"],["update","apdeyt"],["forecast","fòkas"],["highlight","aylayt"],["podcast","pòdkas"],["mañana","manyana"],["buenas noches","bwenas notches"],["s'il vous plaît","silvouplè"],["au revoir","orevwa"],["bienvenue","byenveni"],["voilà","vwala"],
    ["toujours","toujou"],["déjà","deja"]];
  out = out.replace(/\bUSD\b/g, "dola ameriken").replace(/\bHTG\b/g, "goud");
  for (const [w, s] of _LOAN)
    out = out.replace(new RegExp("(?<![A-Za-zÀ-ÿ])" + w.replace(/-/g, "\\-") + "(?![A-Za-zÀ-ÿ])", "gi"), s);
  out = out.replace(/\+509(\d{2})(\d{2})(\d{2})(\d{2})\b/g, "+509 $1 $2 $3 $4"); // bug 9 no-space +509

  // 2.0.6 master: hex skipped in parentheses, bare hex English chars; ordinal heading; Bible chapit/vesè
  out = out.replace(/\(\s*#[0-9A-Fa-f]{3,8}\s*\)/g, "");
  out = out.replace(/#([0-9A-Fa-f]{3,8})\b/g, (_,h)=>protect("hash "+h.split("").map(c=>({"0":"zero","1":"one","2":"two","3":"three","4":"four","5":"five","6":"six","7":"seven","8":"eight","9":"nine"}[c]||c.toUpperCase())).join(" ")));
  out = out.replace(/(^|\n)\s*(\d{1,2})\.\s+(?=[A-ZÀ-Þ])/g, (_,p,n)=>p+protect(ordFn(n))+", ");
  out = out.replace(/\b(?:Dezyèm|Dezyem|2yèm|2|De)\s+Wa\s+(\d{1,3}):(\d{1,3})\b/gi, (_,c,v)=>protect(`dezyèm wa chapit ${intFn(Number(c))}, vèsè ${intFn(Number(v))}`));
  // Bible refs first: Jan 3:16 is chapter:verse, never clock time (bug 11/12)
  out = out.replace(/\b(Jan|Matye|Mak|Lik|Travay|Wom|Galat|Efez|Filip|Kolos|Ebre|Jak|Pyè|Jid|Revelasyon|Jenèz|Egzòd|Levitik|Nonb|Detewonòm|Jozwe|Jij|Rit|Samwèl|Wa|Kwonik|Ezra|Neemi|Estè|Jòb|Sòm|Pwovèb|Eklezias|Ezayi|Jeremi|Ezekyèl|Danyèl|Oze|Jowèl|Amòs|Jonas|Miche|Abakik|Sofoni|Zakari|Malachi)\s+(\d{1,3}):(\d{1,3})\b/gi,
    (_, b, c, v) => protect(`${b.toLowerCase()} chapit ${intFn(Number(c))}, vèsè ${intFn(Number(v))}`));
  // Versions / ZIP / codes protected digit-by-digit (bug 12)
  out = out.replace(/\b(\d+)\.(\d+)\.(\d+)\b/g, (_, a, b, c) => protect(`${digits(a)} pwen ${digits(b)} pwen ${digits(c)}`));
  out = out.replace(/\b(ZIP|kòd postal)\s*(\d{5})\b/gi, (_, z, n) => protect(`${z.toLowerCase()} ${digits(n)}`));
  out = out.replace(/\b([A-Z]{2})\s+(\d{5})(?:-(\d{4}))?\b/g,
    (_, st, n, ext) => protect(`${st} ${digits(n)}${ext ? ", " + digits(ext) : ""}`));
  // Invalid calendar dates left unchanged, never guessed (bug 10)
  const DIM = {janvye:31,fevriye:29,mas:31,avril:30,me:31,jen:30,jiyè:31,out:31,septanm:30,sektanm:30,oktòb:31,novanm:30,desanm:31};
  out = out.replace(/\b(\d{1,2})(?:ye|yèm|èm|eme|er|e)?\s+(janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|sektanm|oktòb|novanm|desanm)(?:\s+(\d{4}))?\b/gi,
    (m, d, mo, y) => { const dv = Number(d); let max = DIM[mo.toLowerCase()];
      if (mo.toLowerCase() === "fevriye" && y) { const yy = Number(y); max = (yy % 4 === 0 && (yy % 100 !== 0 || yy % 400 === 0)) ? 29 : 28; }
      return (dv < 1 || dv > max) ? protect(m) : m; });
  // Colon clock + AM/PM (bug 2); invalid protected (bug 6)
  out = out.replace(/\b(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?\b/gi, (m, h, mn, mer) => clock(h, mn, mer) || protect(m));
  out = out.replace(/(?<![\d.])(\d{1,2})\s*(?:è|h)(?![a-zà-ÿ])(?:\s*(\d{1,2}))?(?![\d])/gi, (m, h, mn) => {
    if (Number(h) > 24 || (mn && Number(mn) > 59)) return protect(m);
    return clock(h, mn || 0, null) || protect(m); });
  // Fractions: mixed + general (bug 3)
  const fracWord = (n, d) => d === 2 ? (n === 1 ? "mwatye" : `${intFn(n)} mwatye`)
    : d === 3 ? `${n === 1 ? "yon" : intFn(n)} tyè`
    : d === 4 ? `${n === 1 ? "yon" : intFn(n)} ka`
    : `${n === 1 ? "yon" : intFn(n)} ${ordFn(String(d))}`;
  out = out.replace(/\b(\d+)\s+(\d+)\/(\d+)\b(?!\s*\/\d)/g, (_, w, n, d) => (Number(d) && Number(d) <= 20) ? `${intFn(Number(w))} e ${fracWord(Number(n), Number(d))}` : _);
  out = out.replace(/\b(\d+)\/(\d+)\b(?!\s*\/\d)/g, (_, n, d) => (Number(d) && Number(d) <= 20) ? fracWord(Number(n), Number(d)) : (Number(d) > 20 ? `${intFn(Number(n))} divize pa ${intFn(Number(d))}` : _));
  // Math operators: ×/* -> fwa, ÷ and spaced / -> divize pa, + -> plis, − and spaced -/– -> mwens, = -> egal
  out = out.replace(/(?<=\d)\s*[×*]\s*(?=\d)/g, " fwa ")
    .replace(/\s*×\s*/g, " fwa ")
    .replace(/\s*÷\s*/g, " divize pa ")
    .replace(/(?<=\d)\s+\/\s+(?=\d)/g, " divize pa ")
    .replace(/(?<=\d)\s*\+\s*(?=\d)/g, " plis ")
    .replace(/(?<=\d)\s*\u2212\s*(?=\d)/g, " mwens ")
    .replace(/(?<=\d)\s+[-\u2013]\s+(?=\d)/g, " mwens ")
    .replace(/\s*=\s*/g, " egal ");
  // Decimal + vowel unit before fusion (bug 1)
  out = out.replace(/\b(\d+)\.(\d+)\s+(an|èdtan|òm|èktar)\b/gi, (_, w, f, u) => `${intFn(Number(w))} pwen ${digits(f)} ${u.toLowerCase()}`);
  // Currency: zero-whole -> kòb only, € (bug 7)
  out = out.replace(/[$€]\s*0\.(\d{1,2})\b/g, (_, f) => `${elideFn(intFn(Number(f.padEnd(2, "0"))))} kòb`);
  out = out.replace(/€\s*(\d[\d,]*(?:\.\d+)?)/g, (_, n) => `${Number(n.replace(/,/g, "")) === 1 ? "yon" : elideFn(intFn(Math.trunc(Number(n.replace(/,/g, "")))))} ewo`);
  // Negative + ranges, not phone/date dash chains (bug 4)
  out = out.replace(/(?<![\d\w])[-\u2212]\s*(\d[\d,]*(?:\.\d+)?)/g, (_, n) => `mwens ${intFn(Math.trunc(Number(n.replace(/,/g, ""))))}`);
  out = out.replace(/(?<![\d-])(1\d{3}|2\d{3})\s*-\s*(1\d{3}|2\d{3})(?![\d-])/g,
    (_, a, b) => `${_v2YearWords(Number(a))} a ${_v2YearWords(Number(b))}`); // bug23 year range
  out = out.replace(/(?<![\d-])\b(\d{1,4})\s*-\s*(\d{1,4})\b(?!\s*-\s*\d)/g, (_, a, b) => `${intFn(Number(a))} a ${intFn(Number(b))}`);
  // Abbreviations (bug 13)
  out = out.replace(/\bMme\.?(?=\s|$)/g, "madanm").replace(/\bM\.(?=\s|$)/g, "mesye");
  // --- bug23: initials/acronyms + years (historic names in _BRAND) ---
  // Known initials expand first, then letter-spell, never read as a word.
  // RRH = BRH garble -> BRH expansion + BRH letters. ESPN/FL letter-spell.
  // Headline guard counted before expansion (all-caps line = words, not
  // acronyms); known initials still expand there.
  const _b23words = out.match(/[A-Za-zÀ-ÿ]+/g) || [];
  const _b23caps = _b23words.filter((w) => /^[A-Z]{2,}$/.test(w));
  const _b23headline = _b23caps.length >= 3 && _b23caps.length / Math.max(_b23words.length, 1) > 0.7;
  const _INITIALS = { IPN: "enstiti pedagojik nasyonal, i pe èn",
    CEP: "konsèy elektoral pwovizwa, se e pe",
    BRH: "bank repiblik dayiti, be èr ach", RRH: "bank repiblik dayiti, be èr ach",
    PNH: "polis nasyonal dayiti, pe èn ach", ESPN: "i ès pi èn", FL: "èf èl",
    BAZ: "baz", OK: "oke", TV: "te ve", USA: "etazini", ONU: "onu",
    CAD: "dola kanadyen", EUR: "ewo", BRL: "reyal" };
  out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])(?:[A-Za-z]\.){1,4}[A-Za-z]\.(?![A-Za-zÀ-ÿ0-9])/g,
    (m) => _INITIALS[m.replace(/\./g, "").toUpperCase()] || m);
  out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])(IPN|CEP|BRH|RRH|PNH|ESPN|FL|BAZ|OK|TV|USA|ONU|CAD|EUR|BRL)(?![A-Za-zÀ-ÿ0-9])/gi,
    (m) => _INITIALS[m.toUpperCase()]);
  // Years 1000-2999: unfused tens, no elision (1804 mil uit san kat,
  // 2026 de mil vent sis, 1492 mil kat san katrevendis de). Quantity
  // context (2026 moun/an/dola...) keeps counting form; money/percent
  // already consumed above, invalid dates already protected above.
  out = out.replace(/(?<![\d.,-])(1\d{3}|2\d{3})(?![\d.,-])(?!\s+(?:moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè|an|èdtan|òm|èktar|dola|goud|ewo|eur|cad|brl|pousan)\b)/gi,
    (m) => _v2YearWords(Number(m)));
  // Unknown all-caps 2-5 letter acronyms: French-style letter names.
  // Existing lexicon + common words preserved (see _KEEP_CAPS).
  const _LETTER = {A:"a",B:"be",C:"se",D:"de",E:"e",F:"èf",G:"je",H:"ach",I:"i",J:"ji",K:"ka",L:"èl",M:"èm",N:"èn",O:"o",P:"pe",Q:"ki",R:"èr",S:"ès",T:"te",U:"u",V:"ve",W:"doub ve",X:"iks",Y:"i grèk",Z:"zèd"};
  const _KEEP_CAPS = new Set("ON AI UTC GMT EST EDT AM PM KM KG CM MIN SEC ZIP WIFI EMAIL FAQ AYITI HAITI RADIO POLIS MOUN FANM GASON DEMEN MATEN ASWE ANPIL POUKI BYEN FASIL NOUVO GRAN PITI TOUT KOTE PEYI LETA VIL NON WI LA LE DE AN AK POU SOU NAN KI SE PA GEN MWEN OU LI NOU YO SA TA TE AP FIN SOT VIN ALE RETE DI FE WE MACHE WOUT KAY LIV TAB MAS AVRIL ME JEN OUT LENDI MADI JEDI SAMDI NEWS LIVE FREE BEST SALE OPEN JUNO THE AND FOR WITH FROM THIS THAT YOUR YOU ARE NOT BUT ALL CAN WAS ONE OUR DAY HAS HIS HOW MAN NEW NOW OLD SEE TWO WAY WHO DID ITS LET PUT SAY SHE TOO USE LES DES UNE EST DANS POUR AVEC SUR PAR PLUS NOUS VOUS ILS ELLE DIRE VOIR VENIR ALLER TENIR AIMER VIVRE LIRE JOUER VILLE PAYS JOUR NUIT HOMME FEMME ECOLE TEMPS MONDE VIE MORT AMOUR PAIX TERRE CIEL LUNE EAU FEU AIR VENT PLUIE NEIGE FROID CHAUD GRAND PETIT BEAU JOLI BON JEUNE VIEUX AUTRE MEME TRES PEU TROP BIEN MAL VITE FORT FAIBLE PLEIN VIDE HAUT BAS LONG COURT LARGE CHER RICHE TRISTE LEKOL PALE MANJE BWE DORMI LEVE CHITA KANPE KOURI JWENN PRAN BAY METE WETE RIVE PATI ANTRE SOTI MONTE TONBE VOYE MANDE TANDE GADE KOUTE SONJE BLIYE PANSE KWE VLE KAPAB DWE SEL LOT MENM CHAK GWO TI KOUT WO BA CHO DOUS PWOP SAL NEF VEN SAN MIL DIS ONZ DOUZ TREZ KATOZ KENZ SEZ SI UI EN TWA KAT SENK SIS SET UIT OKAP OKAY BIB PASTE JEZI KRIS SEN GOL BALON EKIP MATCH JWE LAJAN KOB DOLA GOUD PRI VANN ACHTE PEYE YON ARETE".split(" "));
  if (_b23headline) {
    out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,}(?![A-Za-zÀ-ÿ0-9])/g,
      (w) => _KEEP_CAPS.has(w) ? w : w.toLowerCase());
  } else {
    out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,5}(?![A-Za-zÀ-ÿ0-9])/g,
      (w) => _KEEP_CAPS.has(w) ? w : w.split("").map((c) => _LETTER[c]).join(" "));
  }
  return { text: out, map };
}
function kreyolPostFix(text, map) {
  let out = String(text || "");
  for (const [id, spoken] of (map || [])) out = out.replace(new RegExp(id, "gi"), spoken);
  // 2.0.3 vent- liaison: display fused, tts_text hyphenated so Fatiman
  // sounds the /t/ (vantde, vanteyen) instead of dropping it.
  out = out.replace(/\bventeyen\b/gi,"vanteyen").replace(/\bventde\b/gi,"vantde")
    .replace(/\bventtwa\b/gi,"vanttwa").replace(/\bventkat\b/gi,"vantkat")
    .replace(/\bventsenk\b/gi,"vantsenk").replace(/\bventsis\b/gi,"vantsis")
    .replace(/\bventset\b/gi,"vantset").replace(/\bventuit\b/gi,"vantuit")
    .replace(/\bventnef\b/gi,"vantnef");
  return out;
}

function normalizeKreyolTextV2(text) {
  const _pre = kreyolPreFix(text, _v2IntToKreyol, _v2FormatOrdinal, _v2ElideConsonant, _v2FormatVowelUnit);
  let out = _pre.text;

  // 1a. Haitian phone numbers (+509 + 8 digits as 4 pairs)
  out = out.replace(/(?<!\d)(\+?509[\s.-]?)?\b([2345]\d)[\s.-]?(\d{2})[\s.-]?(\d{2})[\s.-]?(\d{2})\b(?!\d)/g,
    (_, cc, a, b, c, d) => `${cc ? "plis senk san nèf, " : ""}${_v2FormatHaitianPhonePairs(`${a}${b}${c}${d}`)}`);

  // 1b. US / North American phone numbers
  out = out.replace(/(?<!\d)(?:(\+?1)[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-](\d{4})\b(?!\d)/g,
    (_, cc, area, exch, line) => `${cc ? "plis en, " : ""}${_v2DigitsToKreyol(area)}, ${_v2DigitsToKreyol(exch)}, ${_v2DigitsToKreyol(line)}`);

  // 1c. Other international phone numbers
  out = out.replace(/(?<!\d)\+(\d{1,3})((?:[\s.-]\(?\d{1,4}\)?){2,5})\b(?!\d)/g, (_, cc, rest) => {
    const ccSpoken = cc.length <= 2 ? _v2IntToKreyol(parseInt(cc, 10)) : _v2DigitsToKreyol(cc);
    const groups = rest.match(/\d+/g) || [];
    return `plis ${ccSpoken}, ${groups.map(_v2DigitsToKreyol).join(", ")}`;
  });

  // 2. Calendar dates ("1ye janvye 2026", "15 oktòb 1995")
  out = out.replace(new RegExp(`\\b(\\d{1,2})\\s*(?:ye|yèm|e)?\\s+(${V2_MONTHS})(?:\\s+(\\d{4}))?\\b`, "gi"),
    (_, d, m, y) => {
      const dv = parseInt(d, 10);
      const ds = dv === 1 ? "premye" : _v2IntToKreyol(dv);
      return y ? `${ds} ${m.toLowerCase()} ${_v2IntToKreyol(parseInt(y, 10))}` : `${ds} ${m.toLowerCase()}`;
    });

  // 3. Spoken fractions
  out = out.replace(/\b1\/2\b/g, "mwatye").replace(/\b1\/4\b/g, "yon ka").replace(/\b3\/4\b/g, "twa ka");

  // 4. Ordinals
  out = out.replace(/\b(\d+)\s*(?:ye|yèm|èm|eme|er|e)\b/gi, (_, n) => _v2FormatOrdinal(n));

  // 5. Vowel-initial units (an, èdtan, òm, èktar)
  out = out.replace(/\b(\d{1,3}(?:,\d{3})*|\d+)\s+(an|èdtan|òm|èktar)\b/gi,
    (_, n, u) => _v2FormatVowelUnit(n, u.toLowerCase()));

  // 6. Clock times ("1h", "1è", "2h15" -> "dezè eka", "2h30" -> "dezè edmi")
  out = out.replace(/(?<![\d.])(\d{1,2})\s*(?:è|h)(?![a-zà-ÿ])(?:\s*(\d{1,2}))?(?![\d])/gi, (_, hr, mn) => {
    const hv = parseInt(hr, 10);
    const hs = hv === 0 ? "minwi" : (hv === 12 ? "midi" : _v2FormatVowelUnit(hr, "è"));
    if (!mn || parseInt(mn, 10) === 0) return hs;
    const mv = parseInt(mn, 10);
    if (mv === 15) return `${hs} eka`;
    if (mv === 30) return `${hs} edmi`;
    return `${hs} ${_v2IntToKreyol(mv)}`;
  });

  // 7. Currency w/ kòb & consonant elision
  const _currency = (rawNum, unit) => {
    const raw = String(rawNum).replace(/,/g, "");
    if (raw.includes(".")) {
      const [whole, frac] = raw.split(".");
      const wVal = whole ? parseInt(whole, 10) : 0;
      const wStr = wVal === 1 ? "yon" : _v2ElideConsonant(_v2IntToKreyol(wVal));
      const fVal = parseInt(frac.padEnd(2, "0").slice(0, 2), 10);
      if (fVal > 0) {
        const fStr = fVal === 1 ? "yon" : _v2ElideConsonant(_v2IntToKreyol(fVal));
        return `${wStr} ${unit} ak ${fStr} kòb`;
      }
      return `${wStr} ${unit}`;
    }
    const val = parseInt(raw, 10);
    return `${val === 1 ? "yon" : _v2ElideConsonant(_v2IntToKreyol(val))} ${unit}`;
  };
  out = out.replace(/\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)/g, (_, n) => _currency(n, "dola"));
  out = out.replace(/\bHTG\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)/gi, (_, n) => _currency(n, "goud"));

  // 8. Percentages w/ consonant elision
  out = out.replace(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*%/g, (_, n) => {
    const raw = String(n).replace(/,/g, "");
    if (raw.includes(".")) {
      const [w, f] = raw.split(".");
      const ws = w ? _v2ElideConsonant(_v2IntToKreyol(parseInt(w, 10))) : "zewo";
      const fs = f.split("").map((d) => (d === "0" ? "zewo" : V2_ONES[Number(d)])).join(" ");
      return `${ws} pwen ${fs} pousan`;
    }
    return `${_v2ElideConsonant(_v2IntToKreyol(parseInt(raw, 10)))} pousan`;
  });

  // 9. Emphatic / pronominal "1" -> "youn"
  out = out.replace(/\b1\s+(sèlman)\b/gi, "youn $1")
    .replace(/\b(sèl)\s+1\b/gi, "$1 youn")
    .replace(/(?<!,)\s+\b1\b(?=[.!?;:]|$)/g, " youn");

  // 10. Consonant elision & "yon" article before common consonant-initial nouns
  out = out.replace(new RegExp(`\\b(\\d{1,3}(?:,\\d{3})*|\\d+)\\s+(${V2_CONSONANT_NOUNS})\\b`, "gi"),
    (_, n, noun) => {
      const v = parseInt(String(n).replace(/,/g, ""), 10);
      return `${v === 1 ? "yon" : _v2ElideConsonant(_v2IntToKreyol(v))} ${noun}`;
    });

  // 11. Any remaining "1" before a consonant-initial word -> "yon"
  out = out.replace(/\b1\s+(?=[bcdfghjklmnpqrstvwxyz])/gi, "yon ");

  // 12. Remaining decimals & counting integers
  out = out.replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+(?:\.\d+)?\b/g, (rawMatch) => {
    const raw = rawMatch.replace(/,/g, "");
    if (raw.includes(".")) {
      const [w, f] = raw.split(".");
      const ws = w ? _v2ElideConsonant(_v2IntToKreyol(parseInt(w, 10))) : "zewo";
      const fs = f.split("").map((d) => (d === "0" ? "zewo" : V2_ONES[Number(d)])).join(" ");
      return `${ws} pwen ${fs}`;
    }
    return _v2IntToKreyol(parseInt(raw, 10));
  });

  return kreyolPostFix(out.replace(/\s+/g, " ").trim(), _pre.map);
}

function spellOutNumbersForCreoleTTS(text) {
  const _spre = kreyolPreFix(text, _v2IntToKreyol, _v2FormatOrdinal, _v2ElideConsonant, _v2FormatVowelUnit);
  let out = String(_spre.text || "")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/\u2011/g, "-")
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u201C\u201D]/g, "")
    .replace(/[\u2013\u2014]/g, ", ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ");

  // Brand & common acronyms (prevents letter-by-letter spelling in Fatiman-TTS-v2)
  const ACRONYMS = [
    [/\bB-A-Z\b/gi, "Baz"],
    [/\bBAZ\b/g, "Baz"],
    [/\bUTC\b/g, ""],
    [/\bGMT\b/g, ""],
    [/\bEST\b/g, ""],
    [/\bEDT\b/g, ""],
    [/\bOK\b/g, "oke"],
    [/\bWi-Fi\b|\bWIFI\b/gi, "wayfay"],
    [/\bPDF\b/g, "pe de èf"],
    [/\bSMS\b/g, "ès èm ès"],
    [/\bGPS\b/g, "je pe ès"],
    [/\bURL\b/g, "u èr èl"],
    [/\bAPI\b/g, "a pe i"],
    [/\bAI\b/g, "e ay"],
    [/\bTV\b/g, "te ve"],
    [/\bUSA\b|\bU\.S\.A\.?\b|\bU\.S\.?\b/g, "Etazini"],
    [/\bUSD\b/g, "dola ameriken"],
    [/\bDr\./g, "doktè"],
    [/\bMme\.?/g, "madanm"],
    [/\bM\./g, "mesye"],
    [/\bp\.\s*ex\.?/gi, "pa egzanp"],
  ];
  for (const [re, rep] of ACRONYMS) out = out.replace(re, rep);

  // ISO dates: 2026-12-27
  out = out.replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (m, y, mo, d) =>
    htDateToWords(d, mo, y) || m
  );
  // Slash dates: 12/27/2026 or 27/12/2026
  out = out.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g, (m, a, b, y) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    if (na > 12 && nb <= 12) return htDateToWords(na, nb, y) || m;
    if (nb > 12 && na <= 12) return htDateToWords(nb, na, y) || m;
    return htDateToWords(nb, na, y) || m;
  });

  // Times with colon / AM-PM: 7:25 AM, 14:05 (h/è times handled by normalizeKreyolTextV2 below)
  out = out.replace(/\b(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?\b/gi, (_, h, m, mer) =>
    htTimeToWords(h, m, mer)
  );

  // Temperatures: 85°F / 28°C
  out = out.replace(/(-?\d+(?:\.\d+)?)\s*°\s*F\b/gi, (_, n) =>
    `${htIntToWords(Math.round(Number(n)))} degre farenayt`
  );
  out = out.replace(/(-?\d+(?:\.\d+)?)\s*°\s*C\b/gi, (_, n) =>
    `${htIntToWords(Math.round(Number(n)))} degre sèlsiyis`
  );

  // Ported from kreyol_normalizer-v2.py: phone numbers, fractions, ordinals,
  // vowel-unit fusions, clock times (eka/edmi), currency w/ kòb, percentages,
  // consonant elision (sis/uit/dis -> si/ui/di), relaxed assimilation, emphatic youn/yon.
  out = normalizeKreyolTextV2(out);

  // Currencies (fallback for trailing "HTG")
  out = out.replace(/\$\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d+))?/g, (_, intPart, dec) => {
    const cleanInt = intPart.replace(/[,\s]/g, "");
    const decPart = dec ? ` ${htIntToWords(parseInt(dec, 10))}` : "";
    return `${htIntToWords(cleanInt)} dola${decPart}`;
  });
  out = out.replace(/\bHTG\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)\b/gi, (_, intPart) =>
    `${htIntToWords(intPart.replace(/[,\s]/g, ""))} goud`
  );
  out = out.replace(/(\d{1,3}(?:[,\s]\d{3})+|\d+)\s*HTG\b/gi, (_, intPart) =>
    `${htIntToWords(intPart.replace(/[,\s]/g, ""))} goud`
  );

  // Percentages
  out = out.replace(/(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d+))?\s*%/g, (_, intPart, dec) => {
    const cleanInt = intPart.replace(/[,\s]/g, "");
    const decPart = dec ? ` pwen ${dec.split("").map((d) => HT_ONES[Number(d)]).join(" ")}` : "";
    return `${htIntToWords(cleanInt)}${decPart} pousan`;
  });

  // Numeric ranges: 1-3 -> youn a twa
  out = out.replace(/\b(\d+)\s*-\s*(\d+)\b/g, (_, a, b) =>
    `${htIntToWords(a)} a ${htIntToWords(b)}`
  );

  // Ordinals: 1ye, 1st, 2nd, 3rd, 4th, 2yèm
  out = out.replace(/\b1\s*(?:ye|er|st|e)\b/gi, "premye");
  out = out.replace(/\b(\d+)\s*(?:yèm|èm|ème|nd|rd|th)\b/gi, (_, n) => {
    const num = Number(n);
    if (num === 1) return "premye";
    if (num === 2) return "dezyèm";
    if (num === 3) return "twazyèm";
    if (num === 4) return "katriyèm";
    const w = htIntToWords(num);
    return w.endsWith("e") && w.length > 2 ? `${w.slice(0, -1)}yèm` : `${w}yèm`;
  });

  // Decimals
  out = out.replace(/\b(-?\d{1,3}(?:[,\s]\d{3})+|-?\d+)\.(\d+)\b/g, (_, intPart, dec) => {
    const cleanInt = intPart.replace(/[,\s]/g, "");
    const decWords = dec.split("").map((d) => HT_ONES[Number(d)]).join(" ");
    return `${htIntToWords(cleanInt)} pwen ${decWords}`;
  });

  // Duration & years with authentic Haitian Creole number liaisons:
  // 2 hours -> de zèdtan, 3 hours -> twa zèdtan, 6 -> siz èdtan, 9 -> nèv èdtan, 10 -> diz èdtan
  const HOUR_LIAISON = {
    1: "yon èdtan",
    2: "de zèdtan",
    3: "twa zèdtan",
    4: "kat èdtan",
    5: "senk èdtan",
    6: "siz èdtan",
    7: "sèt èdtan",
    8: "uit èdtan",
    9: "nèv èdtan",
    10: "diz èdtan",
    11: "onz èdtan",
    12: "douz èdtan",
  };
  const YEAR_LIAISON = {
    1: "yon an",
    2: "de zan",
    3: "twa zan",
    4: "kat an",
    5: "senk an",
    6: "siz an",
    7: "sèt an",
    8: "uit an",
    9: "nèv an",
    10: "diz an",
    11: "onz an",
    12: "douz an",
  };
  out = out.replace(/\b(\d+)\s*(?:hours?|hrs?|heures?|èdtan)\b/gi, (_, n) => {
    const num = Number(n);
    return HOUR_LIAISON[num] || `${htIntToWords(num)} èdtan`;
  });
  out = out.replace(/\b(\d+)\s*(?:years?|yrs?|ans?|an|lane)\b/gi, (_, n) => {
    const num = Number(n);
    return YEAR_LIAISON[num] || `${htIntToWords(num)} an`;
  });

  // Integers (including negative & space/comma thousands)
  out = out.replace(/(?<!\w)(-?\d{1,3}(?:[,\s]\d{3})+|-?\d+)\b/g, (_, intPart) =>
    htIntToWords(intPart.replace(/[,\s]/g, ""))
  );

  // Apply liaisons even when numbers were already spelled out ("de èdtan" -> "de zèdtan", "de an" -> "de zan")
  out = out
    .replace(/\bde\s+èdtan\b/gi, "de zèdtan")
    .replace(/\btwa\s+èdtan\b/gi, "twa zèdtan")
    .replace(/\bsis\s+èdtan\b/gi, "siz èdtan")
    .replace(/\bnèf\s+èdtan\b/gi, "nèv èdtan")
    .replace(/\bdis\s+èdtan\b/gi, "diz èdtan")
    .replace(/\bde\s+è(?![a-zà-ÿ])/gi, "de zè")
    .replace(/\btwa\s+è(?![a-zà-ÿ])/gi, "twa zè")
    .replace(/\bsis\s+è(?![a-zà-ÿ])/gi, "siz è")
    .replace(/\bnèf\s+è(?![a-zà-ÿ])/gi, "nèv è")
    .replace(/\bdis\s+è(?![a-zà-ÿ])/gi, "diz è")
    .replace(/\bde\s+an\b/gi, "de zan")
    .replace(/\btwa\s+an\b/gi, "twa zan")
    .replace(/\bsis\s+an\b/gi, "siz an")
    .replace(/\bnèf\s+an\b/gi, "nèv an")
    .replace(/\bdis\s+an\b/gi, "diz an");

  // Contextual "youn" (counting) vs "yon" (before a noun, unit, or pre-nominal adjective)
  out = out.replace(
    /\byoun\s+(dola|goud|milyon|milya|minit|segond|èdtan|jou|jounen|semèn|mwa|lane|an|fwa|moun|pwen|degre|pousan|liv|kay|mo|fraz|bagay|kote|tan|lè|è|bèl|gwo|ti|gran|bon|vye|nouvo|move|piti|nwit|maten|sware|ide|pwoblèm|solisyon|zanmi|fanmi|peyi|vil)\b/gi,
    "yon $1"
  );

  // Unambiguous Haitian Creole IPN accent fixes for natural TTS pronunciation
  const UNAMB_IPN = [
    [/\bkreyol\b/gi, "kreyòl"],
    [/\bmesi\b/gi, "mèsi"],
    [/\bbonjouu+\b/gi, "bonjou"],
    [/\bvel\b/gi, "vèl"],
    [/\bproblem\b/gi, "pwoblèm"],
    [/\bpwoblem\b/gi, "pwoblèm"],
    [/\bsèvè\b/gi, "sèvè"],
    [/\btelefon\b/gi, "telefòn"],
    [/\bkombyen\b/gi, "konbyen"],
    [/\bpoukisa['’]w\b/gi, "poukisa w"],
    [/\bkijan['’]w\b/gi, "kijan w"],
    [/\bpaske['’]l\b/gi, "paske l"],
    [/\bpou['’]w\b/gi, "pou w"],
    [/\bpou['’]m\b/gi, "pou m"],
    [/\bdi['’]m\b/gi, "di m"],
    [/\bede['’]m\b/gi, "ede m"],
  ];
  for (const [re, rep] of UNAMB_IPN) out = out.replace(re, rep);

  // Normalize Unicode NFC, strip zero-width chars, expand ligatures (FR/EN/ES/PT)
  out = out
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "Oe")
    .replace(/æ/g, "ae")
    .replace(/Æ/g, "Ae")
    .replace(/ß/g, "ss");

  // Expand dotted acronyms & common multilingual abbreviations so voices never spell them
  const ABBREV_MAP = [
    [/\bU\.S\.A\.?(?=\s|[.,!?;:)\]]|$)/gi, "Etazini"],
    [/\bU\.S\.?(?=\s|[.,!?;:)\]]|$)/gi, "Etazini"],
    [/\bO\.N\.U\.?(?=\s|[.,!?;:)\]]|$)/gi, "onu"],
    [/\bN\.Y\.?(?=\s|[.,!?;:)\]]|$)/gi, "New York"],
    [/\bD\.C\.?(?=\s|[.,!?;:)\]]|$)/gi, "Disi"],
    [/\bDr\./gi, "Doktè"],
    [/\bMr\./gi, "Misye"],
    [/\bMrs\./gi, "Madanm"],
    [/\bMs\./gi, "Madmwazèl"],
    [/\bMme\.?(?=\s|[.,!?;:)\]]|$)/gi, "Madanm"],
    [/\bMlle\.?(?=\s|[.,!?;:)\]]|$)/gi, "Madmwazèl"],
    [/\bMgr\.?(?=\s|[.,!?;:)\]]|$)/gi, "Monseyè"],
    [/\bProf\./gi, "Pwofesè"],
    [/\bSt\./gi, "Sen"],
    [/\bSte\./gi, "Sent"],
    [/\bAve\.?(?=\s|[.,!?;:)\]]|$)/gi, "Avni"],
    [/\bBlvd\.?(?=\s|[.,!?;:)\]]|$)/gi, "Boulva"],
    [/\bvs\.?(?=\s|[.,!?;:)\]]|$)/gi, "kont"],
    [/\betc\./gi, "ak lòt ankò"],
    [/\be\.g\./gi, "pa egzanp"],
    [/\bi\.e\./gi, "sa vle di"],
    [/\bp\.ex\./gi, "pa egzanp"],
    [/\bNo\.\s*(?=\d)/gi, "nimewo "],
    [/\bn°\s*(?=\d)/gi, "nimewo "],
    [/\bUSD\b/g, "dola ameriken"],
    [/\bHTG\b/g, "goud"],
    [/\bCAD\b/g, "dola kanadyen"],
    [/\bEUR\b/g, "ewo"],
    [/\bBRL\b/g, "reyal"],
    [/\b(\d+)\s*°\s*C\b/gi, "$1 degre Sèlsiyis"],
    [/\b(\d+)\s*°\s*F\b/gi, "$1 degre Farenayt"],
    [/\bkm\b/gi, "kilomèt"],
    [/\bkg\b/gi, "kilo"],
    [/\bcm\b/gi, "santimèt"],
    [/\bmin\b/gi, "minit"],
    [/\bsec\b/gi, "segond"],
    [/\bPDF\b/g, "dokiman pdf"],
    [/\bFAQ\b/g, "kesyon souvan"],
    [/\bGPS\b/g, "lokalizasyon"],
    [/\bSMS\b/g, "mesaj tèks"],
    [/\bAI\b/g, "entèlijans atifisyèl"],
  ];
  for (const [re, rep] of ABBREV_MAP) out = out.replace(re, rep);

  // P0.6: Preserve foreign/proper nouns from Kreyòl hard-g (ge/gi -> gue/gui) distortion
  const _pnList = ["Wyclef Jean","Jean-Jacques Dessalines","Toussaint Louverture","Nemours Jean-Baptiste",
    "Jacques Roumain","Dany Laferrière","Edwidge Danticat","Alix Didier Fils-Aimé",
    "Scotiabank Arena","ClipperVision","Toronto Raptors","LA Clippers","New Jersey",
    "Los Angeles","San Francisco","Fort Lauderdale","Coral Gables","West Palm Beach",
    "Georges","Geraldine","Genevieve","Giselle","Gilbert","Geoffrey","Gideon",
    "Google","Gemini","ChatGPT","YouTube","Facebook","Cloudflare","OpenRouter","Microsoft","Netflix","Spotify","WhatsApp"];
  const _pnSaved = [];
  for (let _i = 0; _i < _pnList.length; _i++) {
    const _re = new RegExp(`\\b${_pnList[_i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
    out = out.replace(_re, (m) => { const k = `zzpn${_pnSaved.length}zz`; _pnSaved.push([k, m]); return k; });
  }
  // Haitian Creole 'g' is ALWAYS hard /ɡ/ (like "gue"/"guerre"), NEVER soft /ʒ/ ("j"),
  // even before front vowels (e, è, é, ê, i, y). Apply only to TTS text; UI keeps IPN spelling.
  out = out.replace(/([gG])(?=[eèéêiyEÈÉÊIY])/g, "$1u");
  for (const [k, v] of _pnSaved) out = out.replace(k, v);

  // Clean stray hyphens & dotted letter spelling (e.g. "B.A.Z" -> "Baz", "P-A-U-L" -> "paul")
  out = out.replace(/\b([A-Za-z])\.([A-Za-z])\.([A-Za-z])\.?/g, "$1$2$3");
  out = fuseHyphenCompounds(out); // MD fused, never hyphen-preserved
  out = out.replace(/([a-zA-Zà-ÿÀ-Ÿ])-([a-zA-Zà-ÿÀ-Ÿ])/g, "$1 $2");
  out = out.replace(/\u0001/g, "-");

  // Lowercase stray ALL-CAPS words >= 3 letters so TTS pronounces names/words instead of spelling
  out = out.replace(/\b[A-ZÀ-Ÿ]{3,}\b/g, (w) => w.toLowerCase());
  // Turn "B-A-Z" / "BAZ" into natural spoken "Baz"
  out = out.replace(/\b[Bb]\s*[- .]?\s*[Aa]\s*[- .]?\s*[Zz]\b/g, "Baz");

  // Strip raw URLs & emails so TTS never reads "h-t-t-p-s colon slash slash"
  out = out.replace(/https?:\/\/\S+/gi, " ");
  out = out.replace(/\bwww\.\S+/gi, " ");
  out = out.replace(/\S+@\S+\.\S+/g, " ");

  // Convert meaningful symbols to natural spoken Haitian Creole
  out = out
    .replace(/\s*&\s*/g, " ak ")
    .replace(/\s*\+\s*/g, " plis ")
    .replace(/\s*=\s*/g, " egal ")
    .replace(/\s*[×]\s*/g, " fwa ")
    .replace(/\s*÷\s*/g, " divize pa ")
    .replace(/€/g, " ewo ")
    .replace(/£/g, " liv ")
    .replace(/\s*(?:->|=>|→|⇒)\s*/g, ", ")
    .replace(/…/g, ". ");

  // Smooth apostrophe contractions so basic voices don't spell or pause awkwardly
  out = out.replace(/\b([mwlnytbdjsMWLNYTBDJS])['’]([a-zA-Zà-ÿÀ-Ÿ])/g, "$1 $2");

  // Remove brackets, quotes, bullets, slashes, and misc symbols that models read aloud
  out = out
    .replace(/[()[\]{}<>"«»„“”`~^*_\\|/@#$•·▪▸►✓✔✗✘★☆°§¶†‡]/g, " ")
    .replace(/[:;]+/g, ", ")
    .replace(/\.{2,}/g, ". ")
    .replace(/!{2,}/g, "! ")
    .replace(/\?{2,}/g, "? ")
    .replace(/,{2,}/g, ", ")
    .replace(/(?<![a-zA-Zà-ÿÀ-Ÿ])[-–—]+|[-–—]+(?![a-zA-Zà-ÿÀ-Ÿ])/g, " ")
    // Remove standalone apostrophes while preserving internal ones
    .replace(/(?<![a-zA-Zà-ÿÀ-Ÿ])'|'(?![a-zA-Zà-ÿÀ-Ÿ])/g, " ")
    // Final strict whitelist: keep only letters, spaces, contractions, and single . , ! ?
    .replace(/[^a-zA-Zà-ÿÀ-Ÿ0-9'.,!?\s-]/g, " ")
    .replace(/(?:\s*,\s*)+/g, ", ")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/^[.,!?\s]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return kreyolPostFix(out, _spre.map);
}

/**
 * Diacritic-folded phonetic version for basic non-Creole on-device TTS voices
 * (e.g., default Android en-US TTS) that spell out or choke on accented characters.
 */
function foldAccentsForBasicTTS(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function stripMarkdownForTTS(text) {
  const clean = String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[\s\S]*?```/g, " Men kòd la anba a. ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_#>~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return spellOutNumbersForCreoleTTS(clean);
}

function normalizeDisplay(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function _uniqModels(list) {
  return [...new Set(list.map((m) => String(m || "").trim()).filter(Boolean))];
}

function getModelCandidates(env) {
  return {
    gemini: _uniqModels([
      env?.LLM_GEMINI_MODEL || "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
      "gemini-2.5-flash",
      "gemini-2.0-flash",
    ]),
    groq: _uniqModels([
      env?.LLM_GROQ_MODEL || "openai/gpt-oss-120b",
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "llama-3.3-70b-versatile",
      "qwen/qwen3-32b",
    ]),
    asr: _uniqModels([
      env?.ASR_CLOUD_MODEL || "whisper-large-v3",
      "whisper-large-v3",
      "whisper-large-v3-turbo",
    ]),
    duckai: "gpt-4o-mini",
  };
}


// ---- 2.5.20 OpenRouter smart switching (BYOK, free-only) ----
// Honest zero-cost: OpenRouter free models still need an API key and are
// rate-limited (20/min; 50/day, 1000/day after $10 lifetime credits).
// Fred's key must never serve other users, so there is NO env-key path:
// each user supplies their own key per request (header, transient, never
// stored/logged). Only $0-priced models are ever requested: catalog filter
// prompt=0 AND completion=0, models fallback array free-only, provider
// max_price 0. Catalog is fetched live and cached 12h, cron-synced so the roster stays
// updated as free models change.
const OR_CATALOG_URL = "https://openrouter.ai/api/v1/models";
const OR_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
let _orCatalog = { at: 0, models: [] };
const OR_REGISTRY_KEY = "openrouter:registry:v2";
const OR_REGISTRY_TTL_S = 43200; // 12h; cron refreshes every 12h
const OR_POOLS = ["chat_reasoning","vision_multimodal","fast_chat","tool_calling","long_context"];
// Preferred chains LOCKED from live 2026-12-31 Kreyòl harness — used ONLY
// if still present AND $0 in live catalog; locked pools never add ranked
// extras. GLM-5.3 best Kreyòl/grounding; Nemotron-Ultra backup only;
// Gemma-4 429 on all queries, behind vision primary only; Lightning/Liquid
// failed Kreyòl quality (repetition loops), removed from fast_chat.
const OR_PREFERRED = {
  vision_multimodal: ["nvidia/nemotron-3.5-super-vl:free","google/gemma-4-31b-it:free","openrouter/free"],
  chat_reasoning: ["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","openrouter/free"],
  fast_chat: ["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","openrouter/free"],
  tool_calling: [], long_context: [],
};
const OR_KREYOL_EXCLUDED = ["nvidia/nemotron-3.5-lightning:free","liquid/lfm-3-1.7b:free"];
function _orChain(ranked, pool) {
  const pref = OR_PREFERRED[pool] || [];
  if (pref.length) {
    // Locked chain, exact spec order. A preferred id missing from the
    // live $0 catalog is skipped (expired/paid), EXCEPT openrouter/free:
    // the free router is the terminal safety net even when the catalog
    // listing omits it, so the chain never dead-ends on one model.
    const ids = new Set((ranked||[]).map(m=>m.id));
    const chain = pref.filter(id=>id==="openrouter/free" || ids.has(id));
    return chain.length ? chain : ["openrouter/free"];
  }
  const chain = (ranked||[]).slice(0,4).map(m=>m.id);
  if (!chain.includes("openrouter/free")) chain.push("openrouter/free");
  return chain;
}
const OR_KREYOL_QUERIES = ["Ki moun ki Premye Minis Ayiti kounye a?","Ki dènye nouvèl Ayiti jodi a?","Ki lè li ye kounye a, e ki kote m ye?"];
function _orIsFree(m) {
  const pr = m?.pricing || {};
  const out = m?.architecture?.output_modalities || ["text"];
  return Number(pr.prompt) === 0 && Number(pr.completion) === 0
    && out.includes("text") && !/lyria|music|audio-gen/i.test(m?.id || "")
    && !(m?.expiration_date && Date.parse(m.expiration_date) < Date.now());
}
function _orClassify(prompt, isReport) {
  const q = String(prompt || "");
  if (/\b(foto|photo|imaj|image|kamera|camera|dokiman|document|pdf|eskane|scan|vizyon|vision)\b/i.test(q)) return "vision_multimodal";
  if (/\b(zouti|tool|fonksyon rele|function call|api call)\b/i.test(q)) return "tool_calling";
  if (isReport || q.length > 1200 || /\b(rapò|rapport|report|atik|article|ese|essay|plan detaye|detailed plan)\b/i.test(q)) return "long";
  if (/```|\b(kòd|code|coding|javascript|python|java|bug|debug|fonksyon|function|api|sql|html|css|erè|error|script)\b/i.test(q)) return "code";
  if (/\b(kalkile|calculate|matematik|math|pwouve|prove|rezonman|reasoning|lojik|logic|pwobabilite|probability|ekwasyon|equation)\b/i.test(q) || /\d+\s*[+\-*/x×]\s*\d+/.test(q)) return "reasoning";
  if (q.length <= 80) return "fast";
  return "general";
}
function _orScore(m, task) {
  const id = String(m.id || "").toLowerCase();
  const aa = m.benchmarks?.artificial_analysis || {};
  const ctx = Math.min(Number(m.context_length) || 0, 1048576) / 1048576;
  const sizeB = Number((id.match(/(\d+(?:\.\d+)?)b\b/) || [])[1] || 0);
  let sc = ctx * 20 + Math.min(sizeB, 600) / 30
    + (aa.intelligence_index || 0) * 1.2 + (aa.multilingual_index || 0)
    + ((m.supported_parameters || []).includes("tools") ? 4 : 0)
    + ((m.architecture?.input_modalities || []).includes("image") ? 3 : 0)
    + Math.max(0, 6 - (Date.now() / 1000 - (m.created || 0)) / 86400 / 30);
  if (task === "code") sc += (aa.coding_index || 0) * 1.5 + (/coder|code|glm|flint|toolcall/.test(id) ? 18 : 0);
  if (task === "reasoning" || task === "chat_reasoning") sc += (/reasoning|thinking|intellect|ultra|glm/.test(id) ? 16 : 0);
  if (task === "long" || task === "long_context") sc += ctx * 30 + (/ultra|glm|intellect|nemotron-3/.test(id) ? 10 : 0);
  if (task === "fast" || task === "fast_chat") sc += (/glm/.test(id) ? 16 : 0) - Math.min(sizeB, 600) / 60;
  if (task === "general") sc += (/gemma|glm|nemotron|intellect/.test(id) ? 8 : 0);
  if (id === "openrouter/free") sc -= 5; // explicit ranked picks first; router is safety net
  return sc;
}
function _orPoolFor(task, mode) {
  const alias = { fast:"fast_chat", code:"chat_reasoning",
    reasoning:"chat_reasoning", long:"long_context", vision:"vision_multimodal" };
  if (alias[mode]) return alias[mode];
  if (OR_POOLS.includes(mode)) return mode;
  return { code:"chat_reasoning", reasoning:"chat_reasoning", general:"chat_reasoning",
    long:"long_context", fast:"fast_chat" }[task] || task || "chat_reasoning";
}
function _orRank(models, task, mode) {
  const pool = _orPoolFor(task, mode);
  const t = pool;
  let poolModels = (models || []).filter(_orIsFree)
    // Lightning/Liquid excluded from EVERY Kreyòl pool (repetition loops),
    // Gemma-4 vision-only (429 on text queries).
    .filter(m=>!OR_KREYOL_EXCLUDED.includes(m.id))
    .filter(m=>pool==="vision_multimodal" || m.id!=="google/gemma-4-31b-it:free");
  if (pool === "vision_multimodal") poolModels = poolModels.filter(m=>(m.architecture?.input_modalities||[]).includes("image"));
  if (pool === "tool_calling") poolModels = poolModels.filter(m=>(m.supported_parameters||[]).includes("tools"));
  if (pool === "long_context") poolModels = poolModels.filter(m=>(Number(m.context_length)||0) >= 262144);
  const ranked = poolModels
    .map((m) => ({ id: m.id, name: m.name || m.id, context: m.context_length || 0,
      vision: (m.architecture?.input_modalities || []).includes("image"),
      tools: (m.supported_parameters || []).includes("tools"),
      score: Math.round(_orScore(m, t) * 10) / 10 }))
    .sort((a, b) => b.score - a.score);
  const pref = OR_PREFERRED[pool] || [];
  if (pref.length) {
    // Locked pool: registry/ranking expose ONLY the locked chain (plus a
    // synthetic router entry if the catalog omitted openrouter/free).
    const head = pref.map(id=>ranked.find(m=>m.id===id) ||
      (id==="openrouter/free" ? { id, name:"Free Models Router", context:200000,
        vision:true, tools:true, score:0 } : null)).filter(Boolean);
    return head;
  }
  return ranked;
}
function _orBuildRegistry(models, at = Date.now()) {
  const pools = {};
  for (const pool of OR_POOLS) pools[pool] = _orRank(models, pool, pool).slice(0,8)
    .map(m=>({ id:m.id, name:m.name, context:m.context, vision:m.vision, tools:m.tools,
      score:m.score, pricing:{ prompt:"0", completion:"0" } }));
  return { version:2, updated_at:new Date(at).toISOString(), source:OR_CATALOG_URL,
    ttl_seconds:OR_REGISTRY_TTL_S, pools,
    counts:Object.fromEntries(OR_POOLS.map(k=>[k,pools[k].length])) };
}
async function _orSyncRegistry(env, fetchFn) {
  const r = fetchFn ? await fetchFn(OR_CATALOG_URL,{}) : await _fetchTimeout(OR_CATALOG_URL,{},8000);
  if (!r.ok) throw new Error(`catalog HTTP ${r.status}`);
  const data = await r.json();
  const models = (data.data||[]).filter(_orIsFree);
  if (!models.length) throw new Error("no free models in catalog");
  _orCatalog = { at:Date.now(), models };
  const registry = _orBuildRegistry(models, _orCatalog.at);
  const kv = env?.SEARCH_CACHE_KV;
  if (kv) { await kv.put(OR_REGISTRY_KEY, JSON.stringify(registry), { expirationTtl:OR_REGISTRY_TTL_S }).catch(()=>{});
    await kv.put("openrouter:free-catalog:v1", JSON.stringify(_orCatalog), { expirationTtl:OR_REGISTRY_TTL_S }).catch(()=>{}); }
  return registry;
}
async function _orFreeCatalog(env) {
  if (_orCatalog.models.length && Date.now() - _orCatalog.at < 12 * 3600e3) return _orCatalog;
  try {
    const kv = env?.SEARCH_CACHE_KV;
    if (kv) { const hit = await kv.get("openrouter:free-catalog:v1", "json").catch(() => null);
      if (hit?.models?.length && Date.now() - hit.at < 12 * 3600e3) { _orCatalog = hit; return hit; } }
    const r = await _fetchTimeout(OR_CATALOG_URL, {}, 6000);
    if (!r.ok) throw new Error(`catalog HTTP ${r.status}`);
    const data = await r.json();
    const models = (data.data || []).filter(_orIsFree);
    if (!models.length) throw new Error("no free models in catalog");
    _orCatalog = { at: Date.now(), models };
    if (kv) await kv.put("openrouter:free-catalog:v1", JSON.stringify(_orCatalog),
      { expirationTtl: OR_REGISTRY_TTL_S }).catch(() => {});
  } catch (e) {
    if (!_orCatalog.models.length)
      _orCatalog = { at: Date.now(), models: [{ id: "openrouter/free", name: "Free Models Router",
        context_length: 200000, pricing: { prompt: "0", completion: "0" },
        architecture: { input_modalities: ["text","image"], output_modalities: ["text"] },
        supported_parameters: ["tools"] }] };
  }
  return _orCatalog;
}
function _orRequestBody(ranked, messages, task, mode, isReport, stream, factual = false) {
  const picks = _orChain(ranked, _orPoolFor(task, mode));
  return { models: picks, messages, stream: Boolean(stream),
    temperature: factual ? 0.15 : (task === "code" || task === "chat_reasoning" ? 0.3 : 0.55),
    max_tokens: isReport ? 4096 : 1024,
    provider: { allow_fallbacks: true, data_collection: "deny",
      sort: (mode === "fast_chat" || task === "fast_chat") ? "latency" : "throughput",
      max_price: { prompt: 0, completion: 0 } } };
}
const _CURRENT_AFFAIRS_RE = /premye minis|premier ministre|prime minister|prezidan|président|president|ki moun ki|kiyès ki|kiyes ki|nouvèl|nouvel|news|aktyalite|dènye|denye|jodi a|kounye a|current|latest|today/i;
function _isFactualTurn(prompt, searchContext) {
  return Boolean(searchContext) || _CURRENT_AFFAIRS_RE.test(String(prompt || ""));
}
const _INVENTED_RE = /Jean-Pierre Nassif|Cash-App FL|BazLive Tour|#SakPaseBaz/i;
// Post-generation grounding guard. A model answer that names a stale PM
// or an invented entity is replaced by a source-cited answer when the
// live sources verify the current PM, else by the honest Kreyòl line.
// Never fabricates: the replacement name must appear in a source.
function guardGroundedAnswer(prompt, text, sources) {
  const q = String(prompt || ""), out = String(text || "");
  const srcs = Array.isArray(sources) ? sources : [];
  const pmQuery = /premye minis|premier ministre|prime minister/i.test(q);
  if (_INVENTED_RE.test(out) && !srcs.some(x => _INVENTED_RE.test(`${x.title} ${x.snippet}`))) {
    return { text: "Mwen pa jwenn sous verifye pou sa kounye a.", guarded: "invented_entity" };
  }
  if (!pmQuery) return { text: out, guarded: "" };
  const idx = srcs.findIndex(x => /Fils-Aimé|Fils-Aime/i.test(`${x.title} ${x.snippet}`));
  const stale = /Ariel Henry/i.test(out) && !/ansyen|former|ex-|pa Premye Minis ankò|demisyone/i.test(out);
  if (idx >= 0 && (stale || !/Fils-Aimé|Fils-Aime/i.test(out))) {
    return { text: `Premye Minis Ayiti kounye a se Alix Didier Fils-Aimé [${idx + 1}].`,
      guarded: "pm_source_cited" };
  }
  if (idx < 0 && (stale || !srcs.length)) {
    return { text: "Mwen pa jwenn sous verifye pou sa kounye a.", guarded: "pm_no_source" };
  }
  return { text: out, guarded: "" };
}
export const __bazGrounding = { isFactualTurn: _isFactualTurn,
  guard: guardGroundedAnswer, currentAffairsRe: _CURRENT_AFFAIRS_RE };
async function callOpenRouterLLM(userKey, prompt, history, env, deviceClock, userLanguage, userLocation, searchContext = "", isReport = false, userMemory = "", mode = "auto", regionProfile = null) {
  const key = String(userKey || "").trim();
  if (!/^sk-or-[A-Za-z0-9_-]{16,}$/.test(key)) throw new Error("OpenRouter BYOK key missing/invalid");
  const task = _orClassify(prompt, isReport);
  const catalog = await _orFreeCatalog(env);
  const ranked = _orRank(catalog.models, task, mode);
  const messages = [{ role: "system", content: buildSystemPrompt(deviceClock, userLanguage, userLocation, searchContext, isReport, userMemory, regionProfile) }];
  const turns = Array.isArray(history) && history.length ? history.slice(-8) : FEW_SHOT;
  for (const t of turns) if (t && (t.role === "user" || t.role === "assistant") && String(t.content || "").trim())
    messages.push({ role: t.role, content: String(t.content).trim() });
  messages.push({ role: "user", content: prompt });
  const factual = _isFactualTurn(prompt, searchContext);
  const chain = _orChain(ranked, _orPoolFor(task, mode));
  const fetchFn = env?.__orFetch || null; const attempts = []; let lastErr = null;
  for (const modelId of chain) {
    try {
      const body = { ..._orRequestBody(ranked, messages, task, mode, isReport, false, factual), model: modelId };
      delete body.models;
      const init = { method:"POST", headers:{ Authorization:`Bearer ${key}`, "Content-Type":"application/json",
        "HTTP-Referer":"https://kreyol-hybrid-ai.fjtrealestate.workers.dev", "X-Title":"BAZ" },
        body: JSON.stringify(body) };
      const resp = fetchFn ? await fetchFn(OR_CHAT_URL, init) : await _fetchTimeout(OR_CHAT_URL, init, 20000);
      if (!resp.ok) { const t = await resp.text().catch(()=>"");
        attempts.push({ model:modelId, status:resp.status });
        if (resp.status === 429 || resp.status >= 500) { lastErr = new Error(`OpenRouter HTTP ${resp.status}`); continue; }
        throw new Error(`OpenRouter HTTP ${resp.status}: ${t.slice(0,140)}`); }
      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content || !String(content).trim()) { attempts.push({ model:modelId, status:"empty" });
        lastErr = new Error("OpenRouter returned empty content"); continue; }
      attempts.push({ model:modelId, status:200 });
      return { text:String(content).trim(), model:data.model || modelId,
        truncated:data?.choices?.[0]?.finish_reason === "length",
        or_task:task, or_pool:_orPoolFor(task,mode), or_picks:chain, or_attempts:attempts,
        or_cost:Number(data?.usage?.cost ?? 0) };
    } catch (e) { attempts.push({ model:modelId, status:String(e?.name||"error") }); lastErr = e;
      if (/HTTP 4(?!29)/.test(String(e?.message||""))) throw e; }
  }
  throw lastErr || new Error("OpenRouter all free models failed");
}
export const __bazOpenRouter = { isFree:_orIsFree, classify:_orClassify, rank:_orRank, chain:_orChain,
  kreyolExcluded:OR_KREYOL_EXCLUDED,
  requestBody:_orRequestBody, pools:OR_POOLS, preferred:OR_PREFERRED, poolFor:_orPoolFor,
  buildRegistry:_orBuildRegistry, syncRegistry:_orSyncRegistry, registryKey:OR_REGISTRY_KEY,
  registryTtlS:OR_REGISTRY_TTL_S, kreyolQueries:OR_KREYOL_QUERIES, call:callOpenRouterLLM };


// ---- 2.5.21 Hybrid voice: OpenRouter free speech/STT + Fatiman fallback ----
// Verified live 2026-12-31 via ?output_modalities=speech|transcription:
// free TTS fish-audio/s3-pro:free (322-675ms TTFA live), then
// fish-audio/s2.1-pro-free:free (799ms); HeyGen removed until mp3/voice
// format bug fixed (inworld-tts-2 + gemini-3.8-flash-lite-tts
// are PAID, excluded by $0 filter); free STT fish-audio/transcribe-2-pro:free
// only (whisper-large-v3-turbo paid). BYOK per-request header only, no env/
// shared key. Any 429/5xx/timeout/empty -> Fatiman on-device (TTS) or
// Groq Whisper (STT). TTFA cap 2000ms for online TTS.
const OR_SPEECH_URL = "https://openrouter.ai/api/v1/audio/speech";
const OR_TRANSCRIBE_URL = "https://openrouter.ai/api/v1/audio/transcriptions";
const OR_TTS_PREFERRED = ["fish-audio/s3-pro:free","fish-audio/s2.1-pro-free:free"];
const OR_TTS_EXCLUDED = ["heygen/heygen-voice-1-turbo:free"];
const OR_STT_PREFERRED = ["fish-audio/transcribe-2-pro:free"];
const OR_TTFA_CAP_MS = 2000;
let _orSpeechCatalog = { at:0, speech:[], transcription:[] };
function _orSpeechIsFree(m){ const pr=m?.pricing||{};
  return Number(pr.prompt)===0 && Number(pr.completion)===0
    && !(m?.expiration_date && Date.parse(m.expiration_date)<Date.now()); }
async function _orSpeechModels(env, modality){
  if (_orSpeechCatalog[modality]?.length && Date.now()-_orSpeechCatalog.at < 12*3600e3)
    return _orSpeechCatalog[modality];
  try {
    const r = await _fetchTimeout(`${OR_CATALOG_URL}?output_modalities=${modality}`,{},6000);
    if (!r.ok) throw new Error(`catalog HTTP ${r.status}`);
    const data = await r.json();
    const free = (data.data||[]).filter(_orSpeechIsFree).map(m=>m.id)
      .filter(id=>modality!=="speech" || !OR_TTS_EXCLUDED.includes(id));
    const pref = modality==="speech" ? OR_TTS_PREFERRED : OR_STT_PREFERRED;
    // Locked speech pools: preferred ids only, never ranked extras.
    const chain = pref.filter(id=>free.includes(id));
    _orSpeechCatalog = { ..._orSpeechCatalog, at:Date.now(), [modality]:chain };
    const kv = env?.SEARCH_CACHE_KV;
    if (kv) await kv.put("openrouter:speech-registry:v1", JSON.stringify(
      { updated_at:new Date().toISOString(), speech:_orSpeechCatalog.speech,
        transcription:_orSpeechCatalog.transcription }),
      { expirationTtl:OR_REGISTRY_TTL_S }).catch(()=>{});
    return chain;
  } catch (_) { // catalog down: preferred :free ids only, still $0-gated by name
    return modality==="speech" ? OR_TTS_PREFERRED : OR_STT_PREFERRED; }
}
const REGION_LEXICON = {
  haiti_west:["Pòtoprens","Petyonvil","Kafou","Dèlma","Channmas","tap-tap","moto-taksi","MonCash","NatCash","griyo","pikliz","soup joumou","konpa","rabòday","mache Salomon","Kwadèboukè","Tigwav","Leyaogàn"],
  haiti_north:["Okap","Kap Ayisyen","Sitadèl","Labadi","Milot","kasav","kinan m","lakay an m","Fòlibète","Wanament","Limbe","Plèn dinò"],
  haiti_south:["Okay","Jakmèl","Jeremi","Miragwàn","Il-a-Vach","kanaval Jakmèl","kafe","kakawo","Bassin Bleu","Pòsali","Aken","Kot Sid"],
  haiti_artibonite_central:["Gonayiv","Senmak","Mibalè","Ench","Latibonit","diri Latibonit","Wòch","Savann","dezè","Mòn","Sodo","Piyon"],
  us_florida:["Little Haiti","Port Saint Lucie","Fort Lauderdale","West Palm Beach","Miami","Orlando","Tampa","Zelle","Cash App","I-95","used car","real estate","HOA","Publix","Walmart","DMV","appointment","schedule"],
  us_northeast:["Flatbush","Brooklyn","Queens","Bronx","Mattapan","Brockton","Boston","MBTA","MTA","bodega","Zelle","subway","snow","rent","landlord","appointment"],
  us_midwest_south:["Chicago","Detroit","Atlanta","Houston","Dallas","Orlando","y'all","rent","highway","used car","job","schedule","church","grocery store"],
  canada_quebec:["Montréal","Saint-Michel","Montréal-Nord","Laval","STM","métro","dépanneur","Interac","RAMQ","neige","hiver","bonjour","merci","rendez-vous"],
  europe_france_belgium:["Pari","Seine-Saint-Denis","Bruxelles","Liège","métro","RER","carte de séjour","préfecture","bonjour","merci beaucoup","rendez-vous","boulangerie"],
  caribbean_dr:["Santo Domingo","Santiago","guagua","colmadón","motoconcho","gracias","hola","por favor","buenos días","trabajo","mañana","mercado"],
  caribbean_bahamas_tci:["Nasò","Nassau","Freeport","Providenciales","jitney","conch","beach","work permit","immigration","job","schedule","grocery"],
  caribbean_french_antilles:["Pointe-à-Pitre","Fort-de-France","Guadeloupe","Martinique","bonjour","merci","rendez-vous","marché","plage","créole","zouk"],
  latam_chile:["Santiago","Quilicura","Estación Central","micro","Metro de Santiago","gracias","hola","por favor","trabajo","mañana","mercado","feria"],
  latam_brazil:["São Paulo","Curitiba","ônibus","PIX","obrigado","bom dia","por favor","trabalho","amanhã","mercado","feira","metrô"],
  latam_mexico:["Ciudad de México","Tijuana","Tapachula","metro","combi","gracias","hola","por favor","trabajo","mañana","mercado","cita"],
};
const REGION_ALIASES = { haiti_pap:"haiti_west", haiti_west_pap:"haiti_west",
  haiti_artibonite:"haiti_artibonite_central", haiti_central:"haiti_artibonite_central",
  south_fl:"us_florida", sw_fl:"us_florida", central_fl:"us_florida", florida:"us_florida",
  nyc:"us_northeast", boston:"us_northeast", northeast:"us_northeast",
  midwest:"us_midwest_south", south_us:"us_midwest_south",
  montreal:"canada_quebec", quebec:"canada_quebec", canada:"canada_quebec",
  paris:"europe_france_belgium", france:"europe_france_belgium", belgium:"europe_france_belgium",
  dr:"caribbean_dr", dominican_republic:"caribbean_dr",
  bahamas:"caribbean_bahamas_tci", tci:"caribbean_bahamas_tci",
  guadeloupe:"caribbean_french_antilles", martinique:"caribbean_french_antilles",
  chile:"latam_chile", brazil:"latam_brazil", mexico:"latam_mexico" };
function _regionKey(region){ const r=String(region?.region_id||region||"").trim();
  return REGION_LEXICON[r] ? r : (REGION_ALIASES[r] || "haiti_west"); }
function regionLexicon(region, limit = 200){ return REGION_LEXICON[_regionKey(region)].slice(0, Math.max(0, Math.min(200, limit))); }
function regionPromptLine(region){ return `Rejyon aktif: ${_regionKey(region)}. Mo lokal pou konprann/sèvi natirèlman: ${regionLexicon(region).join(", ")}.`; }
// Dual-output formatter: offline Fatiman gets Kreyòl phonetic respelling
// (existing normalizer); online multilingual keeps original spelling in
// language spans. Numbers/money/dates/times spelled in Kreyòl in BOTH.
const _DUAL_LOAN = [["Port Saint Lucie","en"],["Port St. Lucie","en"],["Little Haiti","en"],
  ["New York","en"],["Miami","en"],["Brooklyn","en"],["Southeast","en"],["Northwest","en"],
  ["Northeast","en"],["Southwest","en"],["used car","en"],["vibe","en"],["schedule","en"],
  ["iCloud","en"],["WhatsApp","en"],
  ["real estate","en"],["down payment","en"],["credit score","en"],["used","en"],
  ["job","en"],["boss","en"],["closing","en"],["mortgage","en"],["appointment","en"],
  ["meeting","en"],["online","en"],["website","en"],["download","en"],["password","en"],
  ["account","en"],["business","en"],["cash","en"],["check","en"],["loan","en"],
  ["thanks","en"],["please","en"],["sorry","en"],["hello","en"],["license","en"],
  ["airport","en"],["flight","en"],["ticket","en"],["groceries","en"],["delivery","en"],
  ["wifi","en"],["laptop","en"],["email","en"],["podcast","en"],["WhatsApp","en"],
  ["Facebook","en"],["YouTube","en"],["Instagram","en"],["Spotify","en"],["Zelle","en"],
  ["Cash App","en"],["Little Haiti","en"],["Fort Lauderdale","en"],["West Palm Beach","en"],
  ["Brooklyn","en"],["Flatbush","en"],["bonjour","fr"],["merci beaucoup","fr"],
  ["merci","fr"],["rendez-vous","fr"],["Montréal","fr"],["au revoir","fr"],
  ["gracias","es"],["hola","es"],["por favor","es"],["buenos días","es"],
  ["trabajo","es"],["mañana","es"],["Santo Domingo","es"],["São Paulo","pt"],["ônibus","pt"]];
function dualFormatSpeech(text, region){
  const raw = stripMarkdownForTTS(String(text||"").trim());
  const offline = normalizeKreyolTextV2(raw.replace(/Port Saint Lucie/gi,"Port St. Lucie"));
  const held = [];
  let prot = String(text||"").trim(); // protect BEFORE strip/normalize respells loanwords
  for (const [phrase, lang] of _DUAL_LOAN) {
    prot = prot.replace(new RegExp("(?<![A-Za-zÀ-ÿ0-9])"+phrase.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(?![A-Za-zÀ-ÿ0-9])","gi"),
      (m)=>{ held.push(`<${lang}>${m}</${lang}>`); return `\uE000qq${String(held.length-1).split("").map(d=>"abcdefghij"[Number(d)]).join("")}qq\uE001`; });
  }
  let online = normalizeKreyolTextV2(stripMarkdownForTTS(prot));
  online = online.replace(/qq([a-j]+)qq/g, (_,c)=>held[Number(c.split("").map(ch=>"abcdefghij".indexOf(ch)).join(""))]||"");
  return { offline, online, region:_regionKey(region) };
}
function _orKeyOk(k){ return /^sk-or-[A-Za-z0-9_-]{16,}$/.test(String(k||"").trim()); }
function _b64(bytes){ let bin=""; const u=new Uint8Array(bytes);
  for (let i=0;i<u.length;i+=8192) bin+=String.fromCharCode(...u.subarray(i,i+8192));
  return btoa(bin); }
async function callOpenRouterTTS(userKey, text, env, opts={}){
  if (!_orKeyOk(userKey)) throw new Error("OpenRouter BYOK key missing/invalid");
  const dual = dualFormatSpeech(text, opts.region);
  const chain = await _orSpeechModels(env,"speech");
  const fetchFn = env?.__orFetch || null; const attempts=[]; let lastErr=null;
  for (const modelId of chain.slice(0,3)) {
    const t0=Date.now();
    try {
      const init={ method:"POST", headers:{ Authorization:`Bearer ${String(userKey).trim()}`,
        "Content-Type":"application/json","HTTP-Referer":"https://kreyol-hybrid-ai.fjtrealestate.workers.dev","X-Title":"BAZ" },
        body:JSON.stringify({ model:modelId, input:dual.online, response_format:"mp3" }) };
      const resp = fetchFn ? await fetchFn(OR_SPEECH_URL,init) : await _fetchTimeout(OR_SPEECH_URL,init,OR_TTFA_CAP_MS);
      const ttfa = Date.now()-t0;
      if (!resp.ok) { attempts.push({model:modelId,status:resp.status,ttfa_ms:ttfa});
        lastErr=new Error(`OpenRouter TTS HTTP ${resp.status}`); continue; }
      const buf = await resp.arrayBuffer();
      if (!buf.byteLength) { attempts.push({model:modelId,status:"empty",ttfa_ms:ttfa});
        lastErr=new Error("OpenRouter TTS empty audio"); continue; }
      attempts.push({model:modelId,status:200,ttfa_ms:ttfa});
      return { audio_base64:_b64(buf), audio_format:"mp3", model:modelId,
        provider:"openrouter_free", ttfa_ms:ttfa, attempts, dual };
    } catch(e){ attempts.push({model:modelId,status:String(e?.name||"error"),ttfa_ms:Date.now()-t0});
      lastErr=e; }
  }
  const err = lastErr || new Error("OpenRouter TTS all free models failed");
  err.attempts=attempts; err.dual=dual; throw err;
}
async function callOpenRouterSTT(userKey, file, env, userLanguage="ht", region=""){
  if (!_orKeyOk(userKey)) throw new Error("OpenRouter BYOK key missing/invalid");
  const chain = await _orSpeechModels(env,"transcription");
  const buf = await file.arrayBuffer();
  const fmt = (String(file.name||"").match(/\.(\w+)$/)||[])[1]?.toLowerCase() || "webm";
  const prompt = HT_WHISPER_PROMPT + " Mo rejyon: " + regionLexicon(region, 60).join(", ") + ".";
  const fetchFn = env?.__orFetch || null; const attempts=[]; let lastErr=null;
  for (const modelId of chain.slice(0,3)) {
    const t0=Date.now();
    try {
      const init={ method:"POST", headers:{ Authorization:`Bearer ${String(userKey).trim()}`,
        "Content-Type":"application/json","HTTP-Referer":"https://kreyol-hybrid-ai.fjtrealestate.workers.dev","X-Title":"BAZ" },
        body:JSON.stringify({ model:modelId, input_audio:{ data:_b64(buf), format:fmt },
          language:_whisperLangCode(userLanguage), prompt }) };
      const resp = fetchFn ? await fetchFn(OR_TRANSCRIBE_URL,init) : await _fetchTimeout(OR_TRANSCRIBE_URL,init,10000);
      if (!resp.ok) { attempts.push({model:modelId,status:resp.status,ms:Date.now()-t0});
        lastErr=new Error(`OpenRouter STT HTTP ${resp.status}`); continue; }
      const data = await resp.json();
      const raw = String(data?.text||"").trim();
      if (!raw) { attempts.push({model:modelId,status:"empty",ms:Date.now()-t0});
        lastErr=new Error("OpenRouter STT empty transcript"); continue; }
      attempts.push({model:modelId,status:200,ms:Date.now()-t0});
      const corrected = _whisperLangCode(userLanguage)==="ht" ? correctKreyolTranscript(raw) : raw;
      return { raw_transcript:raw, corrected_transcript:corrected, asr_model:modelId,
        asr_language:_whisperLangCode(userLanguage), engine:"openrouter_free",
        stt_confidence:null, stt_gibberish:false, attempts };
    } catch(e){ attempts.push({model:modelId,status:String(e?.name||"error"),ms:Date.now()-t0}); lastErr=e; }
  }
  const err = lastErr || new Error("OpenRouter STT all free models failed");
  err.attempts=attempts; throw err;
}
export const __bazVoice = { dualFormatSpeech, regionLexicon, regionKey:_regionKey,
  regionPromptLine, ttsPreferred:OR_TTS_PREFERRED, sttPreferred:OR_STT_PREFERRED,
  ttfaCapMs:OR_TTFA_CAP_MS, speechIsFree:_orSpeechIsFree, speechModels:_orSpeechModels,
  ttsExcluded:OR_TTS_EXCLUDED,
  callTTS:callOpenRouterTTS, callSTT:callOpenRouterSTT };

async function callGroqLLM(prompt, history, env, deviceClock, userLanguage, userLocation, searchContext = "", isReport = false, userMemory = "", regionProfile = null) {
  const apiKey = (env.GROQ_API_KEY || "").trim();
  if (!apiKey) throw new Error("GROQ_API_KEY not configured");

  const candidates = getModelCandidates(env).groq;
  const messages = [{ role: "system", content: buildSystemPrompt(deviceClock, userLanguage, userLocation, searchContext, isReport, userMemory, regionProfile) }];
  const turns = Array.isArray(history) && history.length ? history.slice(-8) : FEW_SHOT;
  for (const t of turns) {
    if (t && (t.role === "user" || t.role === "assistant") && String(t.content || "").trim()) {
      messages.push({ role: t.role, content: String(t.content).trim() });
    }
  }
  messages.push({ role: "user", content: prompt });

  let lastErr = null;
  for (const model of candidates) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: _isFactualTurn(prompt, searchContext) ? 0.15 : 0.55,
          top_p: 0.9,
          max_tokens: isReport ? 4096 : 1024,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        lastErr = new Error(`Groq LLM (${model}) HTTP ${resp.status}: ${errText.slice(0, 160)}`);
        if (resp.status === 404 || resp.status === 429 || resp.status >= 500) continue;
        throw lastErr;
      }
      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) {
        lastErr = new Error(`Groq LLM (${model}) returned empty content`);
        continue;
      }
      return { text: String(content).trim(), model, truncated: data?.choices?.[0]?.finish_reason === "length" };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("All zero-cost Groq models failed");
}

async function callGeminiLLM(prompt, history, env, deviceClock, userLanguage, userLocation, searchContext = "", isReport = false, userMemory = "", regionProfile = null) {
  const apiKey = (env.GOOGLE_API_KEY || env.GEMINI_API_KEY || "").trim();
  if (!apiKey) throw new Error("GOOGLE_API_KEY not configured");

  const candidates = getModelCandidates(env).gemini;
  const turns = Array.isArray(history) && history.length ? history.slice(-8) : FEW_SHOT;
  const contents = [];
  for (const t of turns) {
    const txt = String(t?.content || "").trim();
    if (!txt) continue;
    contents.push({
      role: t.role === "assistant" ? "model" : "user",
      parts: [{ text: txt }],
    });
  }
  contents.push({ role: "user", parts: [{ text: prompt }] });

  const sysInstruction = { parts: [{ text: buildSystemPrompt(deviceClock, userLanguage, userLocation, searchContext, isReport, userMemory, regionProfile) }] };
  let lastErr = null;
  for (const model of candidates) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: sysInstruction,
          contents,
          generationConfig: {
            temperature: _isFactualTurn(prompt, searchContext) ? 0.15 : 0.7,
            topP: 0.92,
            maxOutputTokens: isReport ? 4096 : 600,
          },
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        lastErr = new Error(`Gemini (${model}) HTTP ${resp.status}: ${errText.slice(0, 160)}`);
        if (resp.status === 404 || resp.status === 429 || resp.status >= 500) continue;
        throw lastErr;
      }
      const data = await resp.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        lastErr = new Error(`Gemini (${model}) returned empty content`);
        continue;
      }
      return { text: String(text).trim(), model, truncated: data?.candidates?.[0]?.finishReason === "MAX_TOKENS" };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("All zero-cost Gemini models failed");
}

function _whisperLangCode(userLanguage) {
  const norm = String(userLanguage || "ht").trim().toLowerCase();
  if (norm === "auto" || norm === "multi") return "";
  const map = {
    ht: "ht", kreyol: "ht", creole: "ht",
    fr: "fr", francais: "fr", french: "fr",
    es: "es", espanol: "es", spanish: "es",
    pt: "pt", "pt-br": "pt", "pt-pt": "pt", portugues: "pt", portuguese: "pt",
    en: "en", english: "en",
    de: "de", it: "it", ar: "ar", zh: "zh", ja: "ja", ko: "ko",
    ru: "ru", hi: "hi", nl: "nl", sv: "sv", pl: "pl", tr: "tr", vi: "vi", sw: "sw",
  };
  if (map[norm]) return map[norm];
  if (/^[a-z]{2}$/.test(norm)) return norm;
  return "ht";
}


// Deterministic Kreyòl correction layer (docs/KREYOL_STYLE_GUIDE.md +
// kreyol_lexicon.json v1.0.0). Known STT confusions only; preserve dialect.
const KREYOL_CORRECTIONS = [
  [/\bhey\s+(bas|boss)\b/gi, "Hey Baz"], [/\be\s+baz\b/gi, "Hey Baz"],
  [/\b(?:bonjour|bonjou)\s+(bas|boss)\b/gi, "bonjou Baz"],
  [/\bsa\s*k\s*pas[eé]\s+(bas|boss|bazz)\b/gi, "Sak pase BAZ"],
  [/\b(wycliff|wyklef|wiklèf|wyclef)\s*(jon|jan|jean)?\b/gi, (_, _w, j) => (j ? "Wyclef Jean" : "Wyclef")],
  [/\bbagay\s+nef\b/gi, "Bagay Nèf"],
  [/\bmeteo\b/gi, "Meteyo"],
  [/\bapran\b/gi, "aprann"],
  [/\bpotoprens\b/gi, "Pòtoprens"],
  [/\bmwe\b/gi, "mwen"], [/\bkombyen\b|\bkonbien\b|\bcombien\b/gi, "konbyen"],
  [/\bbonjour\b/gi, "bonjou"], [/\bbonsoir\b/gi, "bonswa"], [/\bmerci\b/gi, "mèsi"],
  [/\bouais\b/gi, "wi"], [/\bcomment\b/gi, "kijan"], [/\bpourquoi\b/gi, "poukisa"],
  [/\bport[- ]au[- ]prince\b/gi, "Pòtoprens"], [/\bcap[- ]haïtien\b/gi, "Kap Ayisyen"],
  [/\bgonaïves\b/gi, "Gonayiv"], [/\bjacmel\b/gi, "Jakmèl"], [/\bles cayes\b/gi, "Okay"],
  [/\bdeux ans\b/gi, "de zan"], [/\bquatre ans\b/gi, "katran"],
  [/\bet quart\b/gi, "eka"], [/\bet demie\b/gi, "edmi"],
  [/\bje (?:ne )?sais pas\b/gi, "m pa konnen"],
  [/\bs['’]il vous plaît\b/gi, "tanpri"],
  [/\bkreyol\b/gi, "kreyòl"], [/\bmesi\b/gi, "mèsi"],
];
function correctKreyolTranscript(raw) {
  let out = String(raw || "").trim();
  for (const [re, rep] of KREYOL_CORRECTIONS) out = out.replace(re, rep);

  // 2.0.5 decryptKreyolTranscript twin (shared kreyol_stt_corrections.json,
  // real \b boundaries; Groq has no hotwords param -> hotwords ride in
  // initial_prompt above; faster-whisper/Voxtral server may use hotwords).
  out = out.replace(/’/g, "'");
  const _verbsW = "vini|ale|pale|fè|di|wè|manje|bwè|travay|dòmi|tande|prale|rete|chita|kanpe|li|ekri|gade|koute|mache|jwe|priye|chante|renmen|vle|konnen|panse|santi|viv|tounen|pase|soti|antre|monte|desann|ouvri|fèmen|pran|bay|mete|kite|sove|ede|aprann|anseye|kwè|espere|sonje|bliye|chèche|jwenn|pèdi|genyen|achte|vann|peye|resevwa|voye|rele|reponn|mande|eksplike|rakonte";
  out = out
    .replace(/\b(mwen|ou|li|nou|yo|sa|ki|m|w|l|n|y)\s+c'est\b/gi, "$1 se")
    .replace(/\bc'est\b(?=\s+(?:mwen|ou|li|nou|yo|sa|ki|bon|vre|konsa|la)\b)/gi, "se")
    .replace(/\bmais\b/gi, "men").replace(/\boui\b/gi, "wi")
    .replace(/\bcomment\b(?=\s+(?:ou|w|li|nou|yo)\b)/gi, "kòman")
    .replace(/\bpourquoi\b/gi, "poukisa").replace(/\bmaintenant\b/gi, "kounye a")
    .replace(/\bbeaucoup\b/gi, "anpil")
    .replace(new RegExp("\\b(m|n|w|l|y|k)ap(?=\\s+(?:" + _verbsW + ")\\b)", "gi"),
      (_, p1) => p1.toLowerCase() + " ap")
    .replace(/\bsa\s*k\s*pas[eé]\b/gi, "sak pase")
    .replace(/\bde\s+wa\b(?=\s+chapit\b)/gi, "De Wa")
    .replace(/\bv[eè]s[eè]\b/gi, "vèsè");
  // 1.8.0 STT reverse (shared lexicon): heard loanword -> original spelling,
  // spoken money -> display $3 000. ventnef stays ventnef (display form).
  out = out.replace(/\byouzd\s+ka\b/gi, "used car").replace(/\byouzd\b/gi, "used")
    .replace(/\bdjòb\b/gi, "job").replace(/\bbòs\b/gi, "boss")
    .replace(/\briyel esteyt\b/gi, "real estate").replace(/\bklozing\b/gi, "closing");
  const _ONES_ITN = {yon:1,en:1,de:2,twa:3,kat:4,senk:5,sis:6,"sèt":7,uit:8,"nèf":9,dis:10,
    onz:11,douz:12,"trèz":13,"katòz":14,kenz:15,"sèz":16,"disèt":17,dizuit:18,"diznèf":19,
    ven:20,trant:30,karant:40,senkant:50,swasant:60,swasanndis:70,katreven:80,katrevendis:90,san:100};
  const _fmtMoney = (n) => "$" + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  out = out.replace(/\b(yon|de|twa|kat|senk|sis|sèt|uit|nèf|dis|onz|douz|kenz|ven|trant|karant|senkant|swasant|katreven|san)\s+(mil|milyon|milya)\s+dola\b/gi,
    (_, w, scale) => _fmtMoney(_ONES_ITN[w.toLowerCase()] * (scale.toLowerCase() === "mil" ? 1e3 : scale.toLowerCase() === "milyon" ? 1e6 : 1e9)));
  out = out.replace(/\bmil\s+dola\b/gi, "$1 000");
  out = out.replace(/\s+/g, " ").trim();
  return out ? out[0].toUpperCase() + out.slice(1) : out;
}

function _fetchTimeout(url, opts, ms) { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return fetch(url, { ...opts, signal: c.signal }).finally(() => clearTimeout(t)); }
async function refineTranscriptWithGroq(rawTranscript, env, userLanguage = "ht") {
  const text = String(rawTranscript || "").trim();
  const apiKey = (env.GROQ_API_KEY || "").trim();
  if (!text || !apiKey || (userLanguage !== "ht" && userLanguage !== "auto") || text.length < 4) return text;
  try {
    const resp = await _fetchTimeout("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.LLM_GROQ_MODEL || "openai/gpt-oss-120b",
        temperature: 0.1,
        max_tokens: 180,
        messages: [
          {
            role: "system",
            content:
              "Korije sèlman ti erè òtograf/transkripsyon odyo Kreyòl Ayisyen nan tèks sa a (ex: 'mwe'->'mwen', 'bas/boss'->'Baz', 'kombyen'->'konbyen', 'wyklef'->'Wyclef Jean'). Pa ajoute okenn eksplikasyon — retounen sèlman fraz korije a.",
          },
          { role: "user", content: text },
        ],
      }),
    }, 4000);
    if (!resp.ok) return text;
    const data = await resp.json();
    const refined = String(data?.choices?.[0]?.message?.content || "").trim();
    return refined && refined.length < text.length * 2.2 ? refined : text;
  } catch {
    return text;
  }
}

async function transcribeWithGroqWhisper(file, env, userLanguage = "ht", region = "") {
  const apiKey = (env.GROQ_API_KEY || "").trim();
  if (!apiKey) throw new Error("GROQ_API_KEY not configured");

  const model = env.ASR_CLOUD_MODEL || "whisper-large-v3-turbo";
  const wLang = _whisperLangCode(userLanguage);
  const form = new FormData();
  form.append("file", file, file.name || "audio.wav");
  form.append("model", model);
  if (wLang) form.append("language", wLang);
  if (wLang === "ht" || !wLang) {
    form.append("prompt", HT_WHISPER_PROMPT + " Mo rejyon: " + regionLexicon(region, 60).join(", ") + ".");
  }
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");

  const resp = await _fetchTimeout("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  }, 12000);
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Groq Whisper HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  const raw = String(data?.text || "").trim();
  const detectedLang = String(data?.language || wLang || "ht").trim().toLowerCase();
  const isHt = wLang === "ht" || (!wLang && (detectedLang === "ht" || detectedLang === "haitian" || detectedLang === "haitian creole" || /\b(sak pase|bonjou|mwen|kijan|poukisa|kounye a|kreyòl|ayiti)\b/i.test(raw)));
  const segs = Array.isArray(data?.segments) ? data.segments : [];
  const avgLogprob = segs.length ? segs.reduce((a, s) => a + (s.avg_logprob || 0), 0) / segs.length : null;
  const noSpeech = segs.length ? Math.max(...segs.map(s => s.no_speech_prob || 0)) : null;
  const confidence = avgLogprob == null ? null : Math.max(0, Math.min(1, Math.exp(avgLogprob)));
  const noiseLoop = isHt && _isSttHallucinationLoop(raw);
  const gibberish = !raw || noiseLoop || (noSpeech != null && noSpeech > 0.6) || (confidence != null && confidence < 0.35);
  const deterministic = isHt ? correctKreyolTranscript(raw) : raw;
  const _t0 = Date.now();
  const needRefine = isHt && !gibberish && (deterministic.length > 80 || (confidence != null && confidence < 0.75));
  const corrected = needRefine ? await refineTranscriptWithGroq(deterministic, env, userLanguage) : deterministic;
  const sttMs = Date.now() - _t0;
  console.log(JSON.stringify({ event: "BAZ_STT", engine: "groq-whisper", model, language: wLang || "auto", detected: detectedLang, temperature: 0, confidence, noSpeech, gibberish, noiseLoop, raw, corrected }));
  return { raw_transcript: raw, corrected_transcript: gibberish ? "" : corrected, asr_language: wLang || detectedLang || "auto", asr_model: model, stt_refine_ms: sttMs, stt_confidence: confidence, stt_no_speech: noSpeech, stt_gibberish: gibberish, stt_noise_loop: noiseLoop };
}

function _isSttHallucinationLoop(text) {
  const s = String(text || "").trim().toLowerCase();
  if (!s) return true;
  if (/^(\[music\]|\(music\)|♪+|\.+|thank you( for watching)?\.?|thanks for watching\.?|please subscribe\.?|mbc.*|subtitles by.*)$/i.test(s)) return true;
  const words = s.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length >= 4) {
    const counts = Object.create(null);
    for (const w of words) counts[w] = (counts[w] || 0) + 1;
    const maxCount = Math.max(...Object.values(counts));
    if (maxCount / words.length >= 0.6) return true;
  }
  if (/(.{3,24}?)\s*(?:,\s*|\s+)\1(?:\s*(?:,\s*|\s+)\1){2,}/i.test(s)) return true;
  return false;
}

function resolveCfLocation(request, clientLocation) {
  if (clientLocation && String(clientLocation).trim()) return String(clientLocation).trim();
  const cf = request && request.cf ? request.cf : {};
  const parts = [cf.city, cf.region, cf.country].filter(Boolean);
  if (cf.timezone) parts.push(`(${cf.timezone})`);
  return parts.join(", ");
}

const BAZ_OSM_USER_AGENT = `BAZ-Haitian-Creole-AI/${CURRENT_APP_VERSION} (https://kreyol-hybrid-ai.fjtrealestate.workers.dev)`;
const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
const CENSUS_ACS_YEAR = "2023";
const CENSUS_ATTRIBUTION = `U.S. Census Bureau, ACS 5-Year ${CENSUS_ACS_YEAR}`;
const _geoMemCache = new Map();
const _censusMemCache = new Map();
let _lastNominatimAt = 0;

function _cacheGet(map, key) {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    map.delete(key);
    return null;
  }
  return hit.val;
}

function _cacheSet(map, key, val, ttlMs, maxEntries = 200) {
  if (map.size >= maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, { val, exp: Date.now() + ttlMs });
}

async function _throttleNominatim() {
  const wait = Math.max(0, 1050 - (Date.now() - _lastNominatimAt));
  if (wait > 0 && wait <= 1050) {
    await new Promise((r) => setTimeout(r, wait));
  }
  _lastNominatimAt = Date.now();
}

async function reverseGeocodeNominatim(coords) {
  if (!coords || typeof coords.lat !== "number" || typeof coords.lon !== "number") return "";
  const cacheKey = `rev:${coords.lat.toFixed(3)},${coords.lon.toFixed(3)}`;
  const cached = _cacheGet(_geoMemCache, cacheKey);
  if (cached) return cached.summary || "";
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 3500);
  try {
    await _throttleNominatim();
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(coords.lat)}&lon=${encodeURIComponent(coords.lon)}&zoom=10`;
    const resp = await fetch(url, {
      signal: ac.signal,
      headers: {
        "User-Agent": BAZ_OSM_USER_AGENT,
        "Accept": "application/json",
      },
    });
    if (!resp.ok) return "";
    const data = await resp.json();
    const a = data?.address || {};
    const city = a.city || a.town || a.village || a.county || "";
    const state = a.state || a.region || "";
    const country = a.country || "";
    const summary = [city, state, country].filter(Boolean).join(", ");
    if (summary) _cacheSet(_geoMemCache, cacheKey, { summary, raw: data }, 24 * 60 * 60 * 1000);
    return summary;
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function parseLocationCoords(raw) {
  let c = raw;
  if (typeof raw === "string" && raw.trim()) { try { c = JSON.parse(raw); } catch { return null; } }
  if (c && typeof c.lat === "number" && typeof c.lon === "number"
      && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180) return { lat: c.lat, lon: c.lon };
  return null;
}
async function resolveLocationWithCoords(request, rawCoords, clientLocation, timezone = "") {
  const coords = parseLocationCoords(rawCoords);
  if (coords) {
    const resolved = await reverseGeocodeNominatim(coords);
    if (resolved) return timezone ? `${resolved} (${timezone})` : resolved;
  }
  return resolveCfLocation(request, clientLocation);
}

async function geocodeNominatimForward(query, limit = 5) {
  const q = String(query || "").trim();
  if (!q) return { results: [], error: "Missing query" };
  const lim = Math.min(Math.max(parseInt(limit, 10) || 5, 1), 10);
  const cacheKey = `fwd:${lim}:${q.toLowerCase()}`;
  const cached = _cacheGet(_geoMemCache, cacheKey);
  if (cached) return { ...cached, cached: true };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 5000);
  try {
    await _throttleNominatim();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=${lim}`;
    const resp = await fetch(url, {
      signal: ac.signal,
      headers: {
        "User-Agent": BAZ_OSM_USER_AGENT,
        "Accept": "application/json",
      },
    });
    if (!resp.ok) throw new Error(`Nominatim HTTP ${resp.status}`);
    const data = await resp.json();
    const results = (Array.isArray(data) ? data : []).map((r) => ({
      display_name: r.display_name || "",
      lat: Number(r.lat),
      lon: Number(r.lon),
      type: r.type || r.class || "",
      osm_type: r.osm_type || "",
      osm_id: r.osm_id || null,
    }));
    const payload = {
      query: q,
      results,
      source: "OpenStreetMap Nominatim",
      attribution: OSM_ATTRIBUTION,
    };
    _cacheSet(_geoMemCache, cacheKey, payload, 24 * 60 * 60 * 1000);
    return payload;
  } catch (err) {
    return {
      query: q,
      results: [],
      source: "OpenStreetMap Nominatim",
      attribution: OSM_ATTRIBUTION,
      error: String(err?.message || err),
      error_ht: "M pa ka jwenn adrès la nan OpenStreetMap kounye a. Tanpri eseye ankò talè.",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeNominatimReverseDetailed(lat, lon) {
  const cacheKey = `revfull:${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = _cacheGet(_geoMemCache, cacheKey);
  if (cached) return { ...cached, cached: true };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 5000);
  try {
    await _throttleNominatim();
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    const resp = await fetch(url, {
      signal: ac.signal,
      headers: {
        "User-Agent": BAZ_OSM_USER_AGENT,
        "Accept": "application/json",
      },
    });
    if (!resp.ok) throw new Error(`Nominatim HTTP ${resp.status}`);
    const data = await resp.json();
    const payload = {
      lat,
      lon,
      display_name: data?.display_name || "",
      address: data?.address || {},
      source: "OpenStreetMap Nominatim",
      attribution: OSM_ATTRIBUTION,
    };
    _cacheSet(_geoMemCache, cacheKey, payload, 24 * 60 * 60 * 1000);
    return payload;
  } catch (err) {
    return {
      lat,
      lon,
      display_name: "",
      address: {},
      source: "OpenStreetMap Nominatim",
      attribution: OSM_ATTRIBUTION,
      error: String(err?.message || err),
      error_ht: "M pa ka jwenn non zòn nan nan OpenStreetMap kounye a. Tanpri eseye ankò.",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeCensusAddress(address) {
  const addr = String(address || "").trim();
  if (!addr) return { matches: [], error: "Missing address" };
  const cacheKey = `census_geo:${addr.toLowerCase()}`;
  const cached = _cacheGet(_geoMemCache, cacheKey);
  if (cached) return { ...cached, cached: true };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 6000);
  try {
    const url = `https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress?address=${encodeURIComponent(addr)}&benchmark=Public_AR_Current&vintage=Current_Current&format=json`;
    const resp = await fetch(url, {
      signal: ac.signal,
      headers: { "User-Agent": BAZ_OSM_USER_AGENT, "Accept": "application/json" },
    });
    if (!resp.ok) throw new Error(`Census Geocoder HTTP ${resp.status}`);
    const data = await resp.json();
    const matches = (data?.result?.addressMatches || []).slice(0, 5).map((m) => ({
      matched_address: m.matchedAddress || "",
      lat: m.coordinates?.y ?? null,
      lon: m.coordinates?.x ?? null,
      tracts: (m.geographies?.["Census Tracts"] || []).map((t) => ({
        geoid: t.GEOID,
        state: t.STATE,
        county: t.COUNTY,
        tract: t.TRACT,
        name: t.NAME,
      })),
    }));
    const payload = {
      address: addr,
      matches,
      source: "U.S. Census Geocoder",
      attribution: "U.S. Census Bureau Geocoder",
    };
    _cacheSet(_geoMemCache, cacheKey, payload, 24 * 60 * 60 * 1000);
    return payload;
  } catch (err) {
    return {
      address: addr,
      matches: [],
      source: "U.S. Census Geocoder",
      attribution: "U.S. Census Bureau Geocoder",
      error: String(err?.message || err),
      error_ht: "M pa ka kontakte Census Geocoder kounye a. Tanpri eseye ankò talè.",
    };
  } finally {
    clearTimeout(timer);
  }
}

const SAFE_OVERPASS_AMENITIES = new Set([
  "place_of_worship", "school", "university", "college", "library", "hospital",
  "clinic", "pharmacy", "doctors", "dentist", "restaurant", "cafe", "fast_food",
  "bank", "atm", "post_office", "police", "fire_station", "fuel", "parking",
  "community_centre", "social_facility", "marketplace", "supermarket", "bus_station",
]);

const GEOAPIFY_CATEGORY_MAP = {
  place_of_worship: "religion.place_of_worship",
  school: "education.school",
  university: "education.university",
  college: "education.college",
  library: "education.library",
  hospital: "healthcare.hospital",
  clinic: "healthcare.clinic_or_praxis",
  pharmacy: "healthcare.pharmacy",
  doctors: "healthcare.clinic_or_praxis.general",
  dentist: "healthcare.dentist",
  restaurant: "catering.restaurant",
  cafe: "catering.cafe",
  fast_food: "catering.fast_food",
  bank: "service.financial.bank",
  atm: "service.financial.atm",
  post_office: "service.post.office",
  police: "service.police",
  fire_station: "service.fire_station",
  fuel: "service.vehicle.fuel",
  parking: "parking",
  community_centre: "activity.community_center",
  social_facility: "service.social_facility",
  marketplace: "commercial.marketplace",
  supermarket: "commercial.supermarket",
  bus_station: "public_transport.bus",
};

async function fetchOverpassPlaces({ lat, lon, amenity = "place_of_worship", radius = 5000, env = {} }) {
  const safeAmenity = String(amenity || "place_of_worship").trim().toLowerCase().replace(/[^a-z_]/g, "");
  if (!SAFE_OVERPASS_AMENITIES.has(safeAmenity)) {
    return {
      places: [],
      error: `Unsupported amenity: ${safeAmenity}`,
      error_ht: `Kalite kote "${safeAmenity}" pa sipòte. Eseye: place_of_worship, school, hospital, pharmacy, restaurant, bank.`,
      supported_amenities: Array.from(SAFE_OVERPASS_AMENITIES),
    };
  }
  const rad = Math.min(Math.max(parseInt(radius, 10) || 5000, 100), 20000);
  const cacheKey = `poi:${safeAmenity}:${rad}:${lat.toFixed(3)},${lon.toFixed(3)}`;
  const cached = _cacheGet(_geoMemCache, cacheKey);
  if (cached) return { ...cached, cached: true };

  // Primary: Geoapify Places API v2 (when GEOAPIFY_API_KEY secret is set server-side)
  const geoKey = String(env.GEOAPIFY_API_KEY || "").trim();
  const geoCat = GEOAPIFY_CATEGORY_MAP[safeAmenity];
  if (geoKey && geoCat) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 7000);
    try {
      const geoUrl = `https://api.geoapify.com/v2/places?categories=${encodeURIComponent(geoCat)}&filter=circle:${encodeURIComponent(lon)},${encodeURIComponent(lat)},${rad}&bias=proximity:${encodeURIComponent(lon)},${encodeURIComponent(lat)}&limit=20&apiKey=${encodeURIComponent(geoKey)}`;
      const resp = await fetch(geoUrl, {
        signal: ac.signal,
        headers: { "User-Agent": BAZ_OSM_USER_AGENT, "Accept": "application/json" },
      });
      if (!resp.ok) throw new Error(`Geoapify HTTP ${resp.status}`);
      const data = await resp.json();
      const places = (Array.isArray(data?.features) ? data.features : []).map((f) => {
        const p = f?.properties || {};
        return {
          id: p.place_id || "",
          name: p.name || p.address_line1 || "(San non)",
          amenity: safeAmenity,
          lat: p.lat ?? (f?.geometry?.coordinates ? f.geometry.coordinates[1] : null),
          lon: p.lon ?? (f?.geometry?.coordinates ? f.geometry.coordinates[0] : null),
          street: [p.housenumber, p.street].filter(Boolean).join(" ") || p.address_line1 || "",
          city: p.city || "",
          state: p.state_code || p.state || "",
          postcode: p.postcode || "",
          distance_m: p.distance ?? null,
          phone: p.contact?.phone || "",
          website: p.website || "",
        };
      });
      const payload = {
        lat,
        lon,
        radius_m: rad,
        amenity: safeAmenity,
        places,
        source: "Geoapify Places API",
        attribution: `Powered by Geoapify | ${OSM_ATTRIBUTION}`,
      };
      _cacheSet(_geoMemCache, cacheKey, payload, 30 * 60 * 1000);
      return payload;
    } catch {
      // Fall through cleanly to Overpass mirrors
    } finally {
      clearTimeout(timer);
    }
  }

  const query = `[out:json][timeout:10];node["amenity"="${safeAmenity}"](around:${rad},${lat},${lon});out 25;`;
  const mirrors = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];
  let lastErr = null;
  for (const endpoint of mirrors) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 7000);
    try {
      const resp = await fetch(endpoint, {
        method: "POST",
        signal: ac.signal,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": BAZ_OSM_USER_AGENT,
          "Accept": "application/json",
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!resp.ok) throw new Error(`Overpass HTTP ${resp.status}`);
      const ctype = (resp.headers.get("content-type") || "").toLowerCase();
      if (!ctype.includes("json")) throw new Error("Overpass returned non-JSON response");
      const data = await resp.json();
      const places = (Array.isArray(data?.elements) ? data.elements : []).map((el) => ({
        id: el.id,
        name: el.tags?.name || "(San non)",
        amenity: el.tags?.amenity || safeAmenity,
        lat: el.lat,
        lon: el.lon,
        street: [el.tags?.["addr:housenumber"], el.tags?.["addr:street"]].filter(Boolean).join(" "),
        city: el.tags?.["addr:city"] || "",
        phone: el.tags?.phone || el.tags?.["contact:phone"] || "",
        website: el.tags?.website || el.tags?.["contact:website"] || "",
      }));
      const payload = {
        lat,
        lon,
        radius_m: rad,
        amenity: safeAmenity,
        places,
        source: "OpenStreetMap Overpass API",
        attribution: OSM_ATTRIBUTION,
      };
      _cacheSet(_geoMemCache, cacheKey, payload, 30 * 60 * 1000);
      return payload;
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    lat,
    lon,
    radius_m: rad,
    amenity: safeAmenity,
    places: [],
    source: "OpenStreetMap Overpass API",
    attribution: OSM_ATTRIBUTION,
    error: String(lastErr?.message || lastErr || "Overpass unavailable"),
    error_ht: "M pa ka jwenn lis kote yo nan OpenStreetMap Overpass kounye a. Tanpri eseye ankò.",
  };
}

async function fetchCensusACS({ zip = "", state = "", place = "", includeLang = false, env = {} }) {
  const cleanZip = String(zip || "").replace(/\D/g, "").slice(0, 5);
  const cleanState = String(state || "").replace(/\D/g, "").slice(0, 2);
  const cleanPlace = String(place || "").replace(/\D/g, "").slice(0, 7);

  // ACS 5-year 2023 base variables: NAME, Total Population, Median Household Income
  const vars = ["NAME", "B01003_001E", "B19013_001E"];
  if (includeLang) {
    // C16001: Language Spoken at Home (English only, Spanish, French/Haitian/Cajun)
    vars.push("C16001_001E", "C16001_002E", "C16001_003E", "C16001_006E");
  }

  let geoQuery = "";
  if (cleanZip && cleanZip.length === 5) {
    geoQuery = `for=zip%20code%20tabulation%20area:${cleanZip}`;
  } else if (cleanState && cleanPlace) {
    geoQuery = `for=place:${cleanPlace}&in=state:${cleanState}`;
  } else if (cleanState) {
    geoQuery = `for=state:${cleanState}`;
  } else {
    geoQuery = "for=state:12"; // Default example: Florida
  }

  const cacheKey = `acs:${CENSUS_ACS_YEAR}:${vars.join(",")}:${geoQuery}`;
  const cached = _cacheGet(_censusMemCache, cacheKey);
  if (cached) return { ...cached, cached: true };

  // Server-side only Census API key (never exposed to browser)
  const key = String(env.CENSUS_API_KEY || "").trim();
  const keyParam = key ? `&key=${encodeURIComponent(key)}` : "";
  const url = `https://api.census.gov/data/${CENSUS_ACS_YEAR}/acs/acs5?get=${vars.join(",")}&${geoQuery}${keyParam}`;

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 7000);
  try {
    const resp = await fetch(url, {
      signal: ac.signal,
      redirect: "manual",
      headers: {
        "User-Agent": BAZ_OSM_USER_AGENT,
        "Accept": "application/json",
      },
    });
    const loc = resp.headers.get("location") || "";
    if (resp.status === 302 || loc.includes("missing_key") || resp.headers.get("x-datawebapi-keyerror")) {
      throw new Error("CENSUS_API_KEY required by api.census.gov (missing_key redirect)");
    }
    if (!resp.ok) throw new Error(`U.S. Census API HTTP ${resp.status}`);
    const ctype = (resp.headers.get("content-type") || "").toLowerCase();
    if (!ctype.includes("json")) {
      throw new Error("U.S. Census API returned non-JSON response (set CENSUS_API_KEY secret)");
    }
    const rows = await resp.json();
    if (!Array.isArray(rows) || rows.length < 2) {
      throw new Error("Empty U.S. Census response");
    }
    const headers = rows[0];
    const records = rows.slice(1).slice(0, 50).map((r) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = r[i]; });
      const rec = {
        name: obj.NAME || "",
        total_population: obj.B01003_001E != null ? Number(obj.B01003_001E) : null,
        median_household_income_usd: obj.B19013_001E != null ? Number(obj.B19013_001E) : null,
        geo_id: {
          state: obj.state || null,
          place: obj.place || null,
          zcta: obj["zip code tabulation area"] || null,
        },
      };
      if (includeLang) {
        rec.languages = {
          total_pop_5_plus: obj.C16001_001E != null ? Number(obj.C16001_001E) : null,
          english_only: obj.C16001_002E != null ? Number(obj.C16001_002E) : null,
          spanish: obj.C16001_003E != null ? Number(obj.C16001_003E) : null,
          french_haitian_cajun: obj.C16001_006E != null ? Number(obj.C16001_006E) : null,
        };
      }
      return rec;
    });
    const payload = {
      dataset: `ACS 5-Year ${CENSUS_ACS_YEAR}`,
      source: "U.S. Census Bureau API (api.census.gov)",
      attribution: CENSUS_ATTRIBUTION,
      records,
    };
    _cacheSet(_censusMemCache, cacheKey, payload, 24 * 60 * 60 * 1000, 150);
    return payload;
  } catch (err) {
    return {
      dataset: `ACS 5-Year ${CENSUS_ACS_YEAR}`,
      source: "U.S. Census Bureau API (api.census.gov)",
      attribution: CENSUS_ATTRIBUTION,
      records: [],
      error: String(err?.message || err),
      error_ht: "M pa ka rale done U.S. Census yo kounye a. M pap envante chif popilasyon oswa revni — tanpri eseye ankò talè.",
    };
  } finally {
    clearTimeout(timer);
  }
}

function shouldSearchWeb(text) {
  return /(?:^|[\s,.;:!?()'"-])(nouvèl|nouvel|news|dènye|denye|jodi|today|meteyo|tanperati|weather|pri|price|dola|goud|rate|tandans|trend|match|eskò|score|kilti|mizik|atik|chèche|cheche|search|konbyen|latest|update|prezidan|eleksyon|eleksion|ayiti|haiti|istwa|syans|sante|teknoloji|kisa|ki\s+sa|kiyes|kiyès|kijan|poukisa|how|what|who|why|when|where|explain|esplike|define|definisyon|compare|konpare|research|rechèch|kisa k ap pase)(?=$|[\s,.;:!?()'"-])/i.test(
    String(text || "")
  );
}

function buildContextualSearchQuery(prompt, history, userLocation = "") {
  const q = String(prompt || "").trim();
  const isFollowUp =
    q.length < 38 &&
    /\b(sa|li|yo|plis|pri|kote|lè|tou|ankò|anko|details?|more|it|that|this|they|them)\b/i.test(q);
  let contextual = q;
  if (isFollowUp && Array.isArray(history) && history.length > 0) {
    const prevUser = [...history].reverse().find((m) => m && m.role === "user" && String(m.content || "").trim().length >= 8);
    if (prevUser) {
      const topic = String(prevUser.content).trim().slice(0, 80);
      if (!q.toLowerCase().includes(topic.toLowerCase().slice(0, 12))) {
        contextual = `${topic} ${q}`.slice(0, 140);
      }
    }
  }
  if (/\b(meteyo|weather|tanperati|lokal|local|isic|isi|bò\s+kote\s+m)\b/i.test(q) && userLocation) {
    const cityOnly = String(userLocation).split(",")[0].trim();
    if (cityOnly && !contextual.toLowerCase().includes(cityOnly.toLowerCase())) {
      contextual = `${contextual} ${cityOnly}`.slice(0, 140);
    }
  }
  return contextual;
}

async function _fetchWikipediaOpenSearch(lang, query, limit, signal) {
  try {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=${limit}&namespace=0&format=json`;
    const resp = await fetch(url, {
      signal,
      headers: { "User-Agent": `BazVoiceAssistant/${CURRENT_APP_VERSION}` },
    });
    if (!resp.ok) return [];
    const data = await resp.json();
    if (!Array.isArray(data) || data.length < 4) return [];
    const titles = data[1] || [];
    const descs = data[2] || [];
    const urls = data[3] || [];
    const out = [];
    for (let i = 0; i < Math.min(titles.length, urls.length); i++) {
      const u = String(urls[i] || "");
      if (!/^https?:\/\//i.test(u)) continue;
      out.push({
        title: String(titles[i] || query).slice(0, 80),
        url: u,
        snippet: String(descs[i] || `${titles[i]} (${lang.toUpperCase()} Wikipedia)`).slice(0, 260),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function _fetchWikipediaSummary(lang, title, signal) {
  try {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, "_"))}`;
    const resp = await fetch(url, {
      signal,
      headers: { "User-Agent": `BazVoiceAssistant/${CURRENT_APP_VERSION}` },
    });
    if (!resp.ok) return "";
    const data = await resp.json();
    return String(data?.extract || "").trim().slice(0, 700);
  } catch {
    return "";
  }
}

async function searchWebZeroCost(query, expanded = false) {
  const q = String(query || "").trim();
  if (!q) return [];
  const limit = expanded ? 15 : 6;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), expanded ? 7500 : 4000);
  const sources = [];
  const seen = new Set();
  const addSource = (s) => {
    if (s) s = { ...s, url: cleanUrl(s.url) };
    if (!s || !s.url) return;
    const key = s.url.split("#")[0].replace(/\/+$/, "").toLowerCase();
    if (seen.has(key) || sources.length >= limit) return;
    seen.add(key);
    sources.push({
      title: String(s.title || q).slice(0, 80),
      url: String(s.url),
      snippet: String(s.snippet || "").slice(0, expanded ? 700 : 320),
    });
  };
  try {
    const ddgPromise = fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`,
      { signal: ac.signal, headers: { "User-Agent": `BazVoiceAssistant/${CURRENT_APP_VERSION}` } }
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const wikiPromises = expanded
      ? [
          _fetchWikipediaOpenSearch("en", q, 6, ac.signal),
          _fetchWikipediaOpenSearch("ht", q, 5, ac.signal),
        ]
      : [_fetchWikipediaOpenSearch("en", q, 3, ac.signal)];

    const [ddgData, ...wikiLists] = await Promise.all([ddgPromise, ...wikiPromises]);

    if (ddgData) {
      if (ddgData.AbstractText && ddgData.AbstractURL) {
        addSource({ title: ddgData.Heading || q, url: ddgData.AbstractURL, snippet: ddgData.AbstractText });
      }
      if (ddgData.Definition && ddgData.DefinitionURL) {
        addSource({ title: `${ddgData.Heading || q} (Definisyon)`, url: ddgData.DefinitionURL, snippet: ddgData.Definition });
      }
      const topics = Array.isArray(ddgData.RelatedTopics) ? ddgData.RelatedTopics : [];
      for (const item of topics) {
        if (sources.length >= limit) break;
        if (item && item.FirstURL && item.Text) {
          addSource({ title: String(item.Text).split(" - ")[0], url: item.FirstURL, snippet: item.Text });
        } else if (item && Array.isArray(item.Topics)) {
          for (const sub of item.Topics) {
            if (sources.length >= limit) break;
            if (sub && sub.FirstURL && sub.Text) {
              addSource({ title: String(sub.Text).split(" - ")[0], url: sub.FirstURL, snippet: sub.Text });
            }
          }
        }
      }
    }
    const flatWiki = [];
    for (let li = 0; li < wikiLists.length; li++) {
      const lang = li === 0 ? "en" : "ht";
      for (const item of wikiLists[li]) {
        flatWiki.push({ ...item, lang });
        addSource(item);
      }
    }
    // Enrich top 3 Wikipedia matches with full multi-sentence REST extracts in research mode
    if (expanded && flatWiki.length > 0) {
      const topWiki = flatWiki.slice(0, 3);
      const extracts = await Promise.all(
        topWiki.map((w) => _fetchWikipediaSummary(w.lang, w.title, ac.signal))
      );
      topWiki.forEach((w, idx) => {
        if (!extracts[idx]) return;
        const found = sources.find((s) => s.url === w.url);
        if (found && extracts[idx].length > found.snippet.length) {
          found.snippet = extracts[idx];
        }
      });
    }
    return sources;
  } catch {
    return sources;
  } finally {
    clearTimeout(timer);
  }
}

async function callDuckAiLLM(prompt, history, deviceClock, userLanguage, userLocation, searchContext = "") {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 9000);
  try {
    const statusResp = await fetch("https://duckduckgo.com/duckchat/v1/status", {
      method: "GET",
      signal: ac.signal,
      headers: { "x-vqd-accept": "1" },
    });
    if (!statusResp.ok) throw new Error(`Duck.ai status HTTP ${statusResp.status}`);
    const vqd = statusResp.headers.get("x-vqd-4");
    if (!vqd) throw new Error("Duck.ai missing x-vqd-4");

    const sys = buildSystemPrompt(deviceClock, userLanguage, userLocation, searchContext);
    const messages = [{ role: "user", content: `${sys}\n\nItilizatè: ${prompt}` }];
    const chatResp = await fetch("https://duckduckgo.com/duckchat/v1/chat", {
      method: "POST",
      signal: ac.signal,
      headers: {
        "Content-Type": "application/json",
        "x-vqd-4": vqd,
      },
      body: JSON.stringify({ model: "gpt-4o-mini", messages }),
    });
    if (!chatResp.ok) throw new Error(`Duck.ai chat HTTP ${chatResp.status}`);
    const sseText = await chatResp.text();
    let out = "";
    for (const line of sseText.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const chunk = line.slice(5).trim();
      if (!chunk || chunk === "[DONE]") continue;
      try {
        const parsed = JSON.parse(chunk);
        if (parsed?.message) out += parsed.message;
      } catch {}
    }
    if (!out.trim()) throw new Error("Duck.ai returned empty text");
    return { text: out.trim(), model: "duck.ai:gpt-4o-mini" };
  } finally {
    clearTimeout(timer);
  }
}

function isLongFormRequest(text) {
  return /(?:^|[\s,.;:!?()'"-])(article|report|essay|guide|summary|plan|memo|proposal|brief|atik|rapò|rapo|dokiman|analiz|prezantasyon|rezime|gid|esè|ese|ekri\s+yon\s+(?:ti\s+|gwo\s+|bon\s+|konplè\s+)?(?:atik|rapò|rapo|lèt|let|esè|ese|tèks|teks|plan))(?=$|[\s,.;:!?()'"-])/i.test(
    String(text || "")
  );
}

function extractSuggestions(rawText, userLanguage = "ht") {
  let cleaned = String(rawText || "");
  const suggestions = [];
  const tagMatch = cleaned.match(/\[\[\s*SUGGESTIONS\s*:\s*([^\]]+)\]\]/i);
  if (tagMatch) {
    cleaned = cleaned.replace(tagMatch[0], "").trim();
    tagMatch[1]
      .split("|")
      .map((s) => s.trim().replace(/^["'`]+|["'`]+$/g, ""))
      .filter((s) => s.length >= 1 && s.length <= 60)
      .slice(0, 4)
      .forEach((s) => suggestions.push(s));
  }
  // Fallback smart chips if Baz asks a question without emitting the tag
  if (!suggestions.length && /\?/.test(cleaned)) {
    if (userLanguage === "en") {
      suggestions.push("Tell me more", "Give an example", "Yes, let's do that");
    } else if (userLanguage === "fr") {
      suggestions.push("Dis-moi plus", "Donne un exemple", "Oui, continuons");
    } else if (userLanguage === "es") {
      suggestions.push("Cuéntame más", "Dame un ejemplo", "Sí, sigamos");
    } else if (userLanguage === "pt-BR") {
      suggestions.push("Me conta mais", "Dá um exemplo", "Sim, bora lá");
    } else if (/\b(oubyen|oswa|kiles|kilès|ki sa w pito|pito)\b/i.test(cleaned)) {
      suggestions.push("Premye a", "Dezyèm nan", "Esplike m pi plis");
    } else if (/\b(eske|èske|vle|pare|dakò|dako)\b/i.test(cleaned)) {
      suggestions.push("Wi, tanpri", "Non, mèsi", "Esplike m anvan");
    } else {
      suggestions.push("Di m pi plis", "Ban m yon egzanp", "Kijan pou m kòmanse?");
    }
  }
  return { text: cleaned, suggestions };
}


// ---- Connected BAZ 1.6.3: zero-cost live search/news/social/research ----
// Sources: direct publisher RSS + GDELT + Google News RSS, DuckDuckGo
// instant answers, Wikipedia ht/en, Wikimedia Commons images. No paid API,
// no login scraping. Video/audio cards are labeled SEARCH links (YouTube /
// SoundCloud) - never invented video IDs.
// Clean feed URLs: decode HTML entities (incl. broken "#038;"), unwrap
// Bing redirect wrappers, strip tracking params. A raw bing.com URL is
// never returned (blank/blocked in the in-app frame) -> "".
const FRAME_BLOCKED_DOMAINS = ["rezonodwes.com", "lenouvelliste.com"];
// Verified external social only (L'union Suite Facebook card): never scraped
// server-side, never iframed; client opens it via external intent.
const EXTERNAL_ONLY_DOMAINS = ["facebook.com"];
function externalOnlyDomain(url){
  const h = _hostOf(url);
  return EXTERNAL_ONLY_DOMAINS.some(d => h === d || h.endsWith("." + d));
}
function _hostOf(u){ try { return new URL(u).hostname.toLowerCase().replace(/^www\./,""); } catch { return ""; } }
function frameBlockedDomain(url){
  const h = _hostOf(url);
  return FRAME_BLOCKED_DOMAINS.some(d => h === d || h.endsWith("." + d));
}
function cleanUrl(raw){
  let u = String(raw || "").trim();
  for (let i = 0; i < 3; i++) {
    const next = u.replace(/&#0?38;/g, "&").replace(/#038;/g, "&")
      .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
    if (next === u) break; u = next;
  }
  u = u.replace(/\s+/g, "");
  if (!/^https?:\/\//i.test(u)) return "";
  try {
    let parsed = new URL(u);
    if (/(^|\.)bing\.com$/i.test(parsed.hostname)) {
      const inner = parsed.searchParams.get("url") || parsed.searchParams.get("u") || "";
      let target = inner;
      if (/^a1[A-Za-z0-9_-]+$/.test(inner)) {
        try { target = atob(inner.slice(2).replace(/-/g,"+").replace(/_/g,"/")); } catch { target = ""; }
      }
      if (!/^https?:\/\//i.test(target)) return "";
      parsed = new URL(target);
      if (/(^|\.)bing\.com$/i.test(parsed.hostname)) return "";
    }
    for (const k of [...parsed.searchParams.keys()])
      if (/^utm_/i.test(k) || /^(fbclid|wtsid|mibextid|rdid|share_url|gclid|msclkid|mc_cid|mc_eid|igshid)$/i.test(k))
        parsed.searchParams.delete(k);
    return parsed.toString();
  } catch { return ""; }
}
export const __bazUrls = { cleanUrl, frameBlockedDomain,
  frameBlockedDomains: FRAME_BLOCKED_DOMAINS };
function _xmlDecode(s){
  let t=String(s||"").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
    .replace(/<[^>]+>/g," ")
    .replace(/&#0?38;|#038;/g,"&")
    .replace(/&#(\d+);/g,(_,n)=>{const c=Number(n);return c>=32&&c<1114112?String.fromCodePoint(c):" ";})
    .replace(/&#x([0-9a-f]+);/gi,(_,h)=>{const c=parseInt(h,16);return c>=32&&c<1114112?String.fromCodePoint(c):" ";})
    .replace(/&rsquo;|&lsquo;|&#39;|&apos;/gi,"'")
    .replace(/&rdquo;|&ldquo;|&quot;/gi,'"')
    .replace(/&ndash;|&mdash;/gi,"—")
    .replace(/&hellip;/gi,"…")
    .replace(/&nbsp;/gi," ")
    .replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&amp;/gi,"&")
    .replace(/<[^>]+>/g," ")
    .replace(/\b(?:class|href|aria-labelledby|aria-label|data-[a-z0-9-]+|target|rel|style|name)="[^"]*"/gi," ")
    .replace(/\bname="description"\s*\/?>?/gi," ")
    .replace(/\bshare-[a-z0-9_-]+/gi," ")
    .replace(/@bookstadon\b/gi," ");
  return t.replace(/\s+/g," ").trim();
}
function _parseRss(xml,type){
  const out=[]; const items=String(xml||"").match(/<item>[\s\S]*?<\/item>/g)||[];
  for(const it of items.slice(0,12)){
    const g=(tag)=>{const m=it.match(new RegExp("<"+tag+"[^>]*>([\\s\\S]*?)</"+tag+">"));return m?_xmlDecode(m[1]):"";};
    const url=cleanUrl(g("link")); if(!url) continue;
    const srcM=it.match(/<source[^>]*>([\s\S]*?)<\/source>/);
    const imgM=it.match(/<media:(?:content|thumbnail)[^>]+url=["']([^"']+)["']/)||it.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]*type=["']image/)||it.match(/<img[^>]+src=["']([^"']+)["']/i)||it.match(/&lt;img[^&]*src=(?:&quot;|")([^"&]+)/i);
    out.push({title:g("title").slice(0,140),url,snippet:g("description").slice(0,420),
      published_at:g("pubDate")||g("dc:date"),source:srcM?_xmlDecode(srcM[1]):"",type,
      image:imgM?cleanUrl(imgM[1]):"", frame_blocked:frameBlockedDomain(url)});
  } return out;
}
// 2.5.13 source health: 3 consecutive failures auto-hide a host for
// 15 min (no fetch, no card), then one probe; success resets.
const _srcHealth=new Map();
function _healthHost(url){try{return new URL(url).host}catch{return String(url||"")}}
function _healthHidden(url,now=Date.now()){const h=_srcHealth.get(_healthHost(url));
  return !!(h&&h.fails>=3&&now-h.lastFail<15*60*1000);}
function _healthRecord(url,ok,now=Date.now()){const k=_healthHost(url);
  if(ok){_srcHealth.delete(k);return;}
  const h=_srcHealth.get(k)||{fails:0,lastFail:0};h.fails++;h.lastFail=now;_srcHealth.set(k,h);}
export const __bazSourceHealth={hidden:_healthHidden,record:_healthRecord,reset:()=>_srcHealth.clear()};
async function _fetchRss(url,type,signal){
  if(_healthHidden(url)) return [];
  try{const r=await fetch(url,{signal,headers:{"User-Agent":`BazVoiceAssistant/${CURRENT_APP_VERSION}`}});
    _healthRecord(url,r.ok);
    if(!r.ok) return []; return _parseRss(await r.text(),type);}catch{_healthRecord(url,false);return [];}
}
const NEWS_CATEGORIES={ayiti:"Ayiti OR Haiti",florida:"Haiti diaspora Florida OR Ayisyen Florida",
  monn:"world news",espo:"sports OR espò",biznis:"business economy",teknoloji:"technology",legliz:"church legliz kretyen"};
function detectConnectedIntent(text){
  const q=String(text||"").toLowerCase();
  if(/(rechèch pwofon|rechech pwofon|deep research|fè rechèch|fe rechech|rechèch elaji|eksplike an detay|fè atik|konpare|istwa)/.test(q)) return "deep";
  if(/(seo|mot-clé|mo kle|keyword|ranking|google search|analytics|backlink|schema markup|meta description|trafik sit)/.test(q)) return "seo";
  if(/(meteyo|weather|tanperati|lapli|solèy|soley|van an|imidite|previzyon tan)/.test(q)) return "weather";
  if(/(espò|espo|match|eskò|esko|score|foutbòl|football|soccer|grenadye|grenadiers|nba|nfl|mlb|nhl|lig|champion|koup di monn|world cup|ekip mwen|rezilta match)/.test(q)) return "sports";
  if(/(nouvèl|nouvel|news|aktyalite|actualit|ki sa k ap pase|ki sa k pase|dènye|tit jodi|jodi a)/.test(q)) return "news";
  if(/(premye minis|premier ministre|prime minister|ki moun ki prezidan|kiyès ki prezidan|who is the president)/.test(q)) return "news";
  if(/(sosyal|social|tandans|trending|sa moun ap di)/.test(q)) return "social";
  if(/(imaj|foto|image|picture|videyo|video|youtube)/.test(q)) return "media";
  return "";
}

function expandQueryHT(q){ return String(q||"")
  .replace(/Ayiti/gi,"Ayiti Haiti Haïti").replace(/Pòtoprens|Potoprens/gi,"Port-au-Prince Pòtoprens")
  .replace(/nouvèl|nouvel/gi,"news actualités nouvèl"); }

// ---- BAZ 2.5.14 search speed: contract, caps, GDELT queue, cache ----
// Before (2026-12-31 investigation, live): /api/search ~10.04s single,
// ~28-32 upstream fetches/search, GDELT fired 4x concurrent vs its
// ~1 req/5s limit, no cache/coalescing, recap/Moun sent {q} -> 400.
const SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;      // fresh
const SEARCH_CACHE_STALE_MS = 60 * 60 * 1000;    // stale-while-revalidate window
const _searchCache = new Map();                  // key -> {t, value} (per-isolate L1)
// 2.5.15 partials logged (2026-12-31 live deploy Step 1): search ~3.0s
// (was 10.04s), cache_hit false on repeats = per-isolate Map miss across
// isolates. Fix: caches.default edge L2 (shared per colo) + fast deadline
// 4.5s->2.4s so first (partial) results land <2.5s. NO deploy until reviewed.
// 2.5.16 root cause (2026-12-31 live miss/miss, rolled back): the Worker
// is served from *.workers.dev, where Cloudflare Cache API operations
// are NOT functional (functional only on custom-domain routes; per
// developers.cloudflare.com/workers/runtime-apis/cache). put() resolved
// but stored nothing; errors were swallowed, so it looked like a key
// bug. It was not: synthetic key was already GET, response had no
// Set-Cookie/Vary, Cache-Control public. Fix below: normalized
// synthetic GET key (q+tab+region+city+lang), TTL 15m, put/match
// errors surfaced in diag (never swallowed). A live edge hit still
// requires a custom-domain route (or KV/D1) -- Fred decision, no deploy.
let _edgeCacheOverride = null;
const _edgeStats = { puts: 0, putErrors: 0, gets: 0, getHits: 0, getErrors: 0, lastError: "" };
function _edgeCache() {
  if (_edgeCacheOverride) return _edgeCacheOverride;
  try { return (typeof caches !== "undefined" && caches.default) || null; } catch { return null; }
}
// Synthetic GET key: POST /api/search body -> normalized query params.
// caches.default put/match are GET-only; never pass the POST request.
function _edgeKey(key) {
  const [q = "", tab = "tout", region = "", city = "", lang = "ht"] = String(key).split("|");
  const u = new URL("https://baz-cache.invalid/api/search-cache");
  u.searchParams.set("q", q); u.searchParams.set("tab", tab);
  u.searchParams.set("region", region); u.searchParams.set("city", city);
  u.searchParams.set("lang", lang);
  return new Request(u.toString(), { method: "GET" });
}
async function _edgeGet(key) {
  const c = _edgeCache(); if (!c) return null;
  _edgeStats.gets++;
  try { const r = await c.match(_edgeKey(key)); if (!r) return null;
    const d = await r.json();
    if (d && d.t && d.value) { _edgeStats.getHits++; return d; } return null;
  } catch (e) { _edgeStats.getErrors++;
    _edgeStats.lastError = String(e && e.message || e).slice(0, 120); return null; }
}
function _edgePut(key, entry, ctx) {
  const c = _edgeCache(); if (!c) return Promise.resolve(false);
  // No Set-Cookie, no Vary: either makes put() silently store nothing.
  const put = Promise.resolve().then(() => c.put(_edgeKey(key),
    new Response(JSON.stringify(entry), { headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=900" } })))   // TTL 15m
    .then(() => { _edgeStats.puts++; return true; })
    .catch((e) => { _edgeStats.putErrors++;
      _edgeStats.lastError = String(e && e.message || e).slice(0, 120); return false; });
  try { if (ctx && ctx.waitUntil) ctx.waitUntil(put); } catch {}
  return put;
}
// 2.5.17 KV L2 (Fred decision B, 2026-12-31): Cache API is inert on
// workers.dev, KV works there. Edge-cache code above stays dormant:
// handler enables it only on custom-domain hosts. KV binding
// SEARCH_CACHE_KV declared in wrangler.jsonc (namespace creation +
// id fill-in held until Fred approves deploy; code no-ops unbound).
const SEARCH_KV_TTL_S = 900;                     // fresh TTL 15m
const SEARCH_KV_SWR_AFTER_MS = 12 * 60 * 1000;   // serve stale + revalidate in last 3m
const SEARCH_KV_MAX_VALUE_BYTES = 256 * 1024;    // write-limit guard
const _kvStats = { gets: 0, getHits: 0, puts: 0, putErrors: 0,
  getErrors: 0, skippedEmpty: 0, skippedThin: 0, skippedLarge: 0, lastError: "" };
let _kvOverride = null;
function _kvBinding(opts) {
  if (_kvOverride) return _kvOverride;
  const kv = opts && opts.kv;
  return kv && typeof kv.get === "function" && typeof kv.put === "function" ? kv : null;
}
// KV key = sha256 hex of the normalized composite key
// (query|tab|region|city|lang, all folded; city retained because
// results are city-scoped -- dropping it would cross-serve cities).
async function _kvKey(key) {
  const data = new TextEncoder().encode(String(key));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return "search:v1:" + [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function _kvGet(key, opts) {
  const kv = _kvBinding(opts); if (!kv) return null;
  _kvStats.gets++;
  try {
    const d = await kv.get(await _kvKey(key), { type: "json" });
    if (d && d.t && d.value) { _kvStats.getHits++; return d; }
    return null;
  } catch (e) { _kvStats.getErrors++;
    _kvStats.lastError = String(e && e.message || e).slice(0, 120); return null; }
}
// Write-limit guard: KV free tier writes are the scarce op, so only
// successful populated results are written -- never empty, never
// thin-partial (<3 results from a partial run), never oversized.
// Coalescing upstream already collapses concurrent same-key writes.
function _kvWritable(value) {
  const results = value && Array.isArray(value.results) ? value.results : [];
  if (!results.length) { _kvStats.skippedEmpty++; return false; }
  if (value.metrics && value.metrics.partial && results.length < 3) {
    _kvStats.skippedThin++; return false; }
  return true;
}
function _kvPut(key, entry, ctx, opts) {
  const kv = _kvBinding(opts); if (!kv) return Promise.resolve(false);
  if (!_kvWritable(entry.value)) return Promise.resolve(false);
  const body = JSON.stringify(entry);
  if (body.length > SEARCH_KV_MAX_VALUE_BYTES) {
    _kvStats.skippedLarge++; return Promise.resolve(false); }
  const put = _kvKey(key)
    .then((k) => kv.put(k, body, { expirationTtl: SEARCH_KV_TTL_S }))
    .then(() => { _kvStats.puts++; return true; })
    .catch((e) => { _kvStats.putErrors++;
      _kvStats.lastError = String(e && e.message || e).slice(0, 120); return false; });
  try { if (ctx && ctx.waitUntil) ctx.waitUntil(put); } catch {}
  return put;
}
// Store everywhere appropriate; empty results cached nowhere (a
// transient upstream outage must not pin "no results" for 15m).
function _storeSearch(key, entry, ctx, opts) {
  const results = entry.value && Array.isArray(entry.value.results)
    ? entry.value.results : null;
  if (results && !results.length) { _kvStats.skippedEmpty++; return false; }
  _searchCache.set(key, entry);
  _kvPut(key, entry, ctx, opts);
  if (!opts || opts.edgeEnabled !== false) _edgePut(key, entry, ctx);
  return true;
}
const _searchInflight = new Map();               // key -> Promise (coalescing)
function _normSearchBody(body) {
  const b = body || {};
  const query = String(b.query || b.q || "").trim().slice(0, 200);
  const tabRaw = String(b.tab || "tout").trim().toLowerCase();
  const tab = ["tout","imaj","videyo","sit","nouvel","tandans"].includes(tabRaw) ? tabRaw : "tout";
  return { query, tab, param_mismatch: !b.query && !!b.q ? "q->query" : "" };
}
function _foldKeyPart(v, max = 200) {
  return String(v || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}
// Normalized key parts: query + tab + region + city + lang, all folded
// (case/diacritics/space) so "Ayiti " and "ayiti" share one entry.
function _searchCacheKey(query, tab, body) {
  return [_foldKeyPart(query), _foldKeyPart(tab, 20) || "tout",
    _foldKeyPart(body?.region, 40), _foldKeyPart(body?.city, 60),
    _foldKeyPart(body?.lang || body?.language || "ht", 10) || "ht"].join("|");
}
// Cache 15m fresh; stale up to 60m served immediately while one
// background revalidate refreshes it (SWR). Concurrent same-key
// callers coalesce onto one producer run. Layers: L1 per-isolate
// Map -> KV (workers.dev-safe) -> edge Cache API (custom domain
// only; handler passes edgeEnabled=false on workers.dev = dormant).
async function _cachedSearch(key, producer, now = Date.now(), ctx = null, opts = {}) {
  const edgeOn = !opts || opts.edgeEnabled !== false;
  let hit = _searchCache.get(key), layer = hit ? "l1" : "miss";
  if (!hit || now - hit.t >= SEARCH_CACHE_STALE_MS) {
    const kvHit = await _kvGet(key, opts);       // L2: survives isolate churn
    if (kvHit && (!hit || kvHit.t > hit.t)) {
      hit = kvHit; layer = "kv"; _searchCache.set(key, kvHit); }
    if (edgeOn && (!hit || now - hit.t >= SEARCH_CACHE_STALE_MS)) {
      const edge = await _edgeGet(key);          // dormant on workers.dev
      if (edge && (!hit || edge.t > hit.t)) {
        hit = edge; layer = "edge"; _searchCache.set(key, edge); }
    }
  }
  const revalidate = () => {
    if (_searchInflight.has(key)) return;
    const p = Promise.resolve().then(producer)
      .then((v) => { _storeSearch(key, { t: now, value: v }, ctx, opts); return v; })
      .catch(() => hit.value).finally(() => _searchInflight.delete(key));
    _searchInflight.set(key, p);
  };
  if (hit && now - hit.t < SEARCH_CACHE_TTL_MS) {
    // KV SWR: inside fresh TTL but past 12m, serve now and refresh
    // in background so the entry never lapses under traffic.
    const swr = layer === "kv" && now - hit.t >= SEARCH_KV_SWR_AFTER_MS;
    if (swr) revalidate();
    return { value: hit.value, cache_hit: true, cache_stale: swr, cache_layer: layer };
  }
  if (hit && now - hit.t < SEARCH_CACHE_STALE_MS) {
    revalidate();
    return { value: hit.value, cache_hit: true, cache_stale: true, cache_layer: layer };
  }
  if (_searchInflight.has(key))
    return { value: await _searchInflight.get(key), cache_hit: true, cache_stale: false, coalesced: true, cache_layer: "coalesced" };
  const p = Promise.resolve().then(producer)
    .then((v) => { _storeSearch(key, { t: now, value: v }, ctx, opts); return v; })
    .finally(() => _searchInflight.delete(key));
  _searchInflight.set(key, p);
  return { value: await p, cache_hit: false, cache_stale: false, cache_layer: "miss" };
}
// Run job thunks with upstream cap + concurrency limit + per-source
// timeout; at deadline return partial results (slow sources dropped,
// never block all on slowest).
async function _runSearchJobs(jobs, { cap = 20, concurrency = 6, timeoutMs = 3000, deadlineMs = 7000 } = {}) {
  const queue = jobs.slice(0, cap);
  const lists = queue.map(() => []);
  let next = 0, started = 0, completed = 0, timedOut = 0;
  const deadline = Date.now() + deadlineMs;
  async function worker() {
    while (next < queue.length && Date.now() < deadline) {
      const i = next++; started++;
      const remain = Math.max(1, Math.min(timeoutMs, deadline - Date.now()));
      let timer;
      try {
        const r = await Promise.race([
          Promise.resolve().then(queue[i]).catch(() => []),
          new Promise((res) => { timer = setTimeout(() => res(null), remain); }),
        ]);
        if (r === null) timedOut++; else { lists[i] = Array.isArray(r) ? r : []; completed++; }
      } finally { clearTimeout(timer); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return { lists, started, completed, timedOut,
           partial: completed < queue.length };
}
// GDELT: single-flight queue, min 5s spacing between starts, 15m
// result cache, same-URL coalescing. Waits counted in diag.
const _gdeltStats = { waits: 0, waitMs: 0, calls: 0, cacheHits: 0 };
let _gdeltChain = Promise.resolve(), _gdeltLastStart = 0, _gdeltSpacingMs = 5000;
const _gdeltCache = new Map(), _gdeltInflight = new Map();
function _gdeltQueued(url, signal) {
  const cached = _gdeltCache.get(url);
  if (cached && Date.now() - cached.t < SEARCH_CACHE_TTL_MS) {
    _gdeltStats.cacheHits++; return Promise.resolve(cached.value);
  }
  if (_gdeltInflight.has(url)) return _gdeltInflight.get(url);
  const run = _gdeltChain.then(async () => {
    const wait = Math.max(0, _gdeltLastStart + _gdeltSpacingMs - Date.now());
    if (wait > 0) { _gdeltStats.waits++; _gdeltStats.waitMs += wait;
      await new Promise((r) => setTimeout(r, wait)); }
    _gdeltLastStart = Date.now(); _gdeltStats.calls++;
    try {
      const r = await fetch(url, { signal, headers: { "User-Agent": `BazVoiceAssistant/${CURRENT_APP_VERSION}` } });
      if (!r.ok) return [];
      const d = await r.json();
      const value = (d.articles || []).map(a => ({ title: String(a.title || "").slice(0, 140), url: a.url || "",
        snippet: String(a.domain || "GDELT"), published_at: a.seendate || "", source: a.domain || "GDELT",
        type: "news", image: /^https?:\/\//i.test(a.socialimage || "") ? a.socialimage : "" }))
        .filter(x => /^https?:\/\//i.test(x.url));
      _gdeltCache.set(url, { t: Date.now(), value });
      return value;
    } catch { return []; }
  });
  _gdeltChain = run.then(() => {}, () => {});
  _gdeltInflight.set(url, run);
  run.finally(() => _gdeltInflight.delete(url));
  return run;
}
export const __bazSearch = { normBody: _normSearchBody, cacheKey: _searchCacheKey,
  cached: _cachedSearch, runJobs: _runSearchJobs, gdeltQueued: _gdeltQueued,
  setEdgeCache: (c) => { _edgeCacheOverride = c; }, edgeGet: _edgeGet,
  setKv: (kv) => { _kvOverride = kv; }, kvGet: _kvGet, kvPut: _kvPut,
  kvKey: _kvKey, kvStats: _kvStats, kvTtlS: SEARCH_KV_TTL_S,
  edgePut: _edgePut, edgeKey: _edgeKey, edgeStats: _edgeStats,
  gdeltStats: _gdeltStats, setGdeltSpacing: (ms) => { _gdeltSpacingMs = ms; },
  reset: () => { _searchCache.clear(); _searchInflight.clear(); _gdeltCache.clear();
    _edgeStats.puts = 0; _edgeStats.putErrors = 0; _edgeStats.gets = 0;
    _edgeStats.getHits = 0; _edgeStats.getErrors = 0; _edgeStats.lastError = "";
    _kvStats.gets = 0; _kvStats.getHits = 0; _kvStats.puts = 0;
    _kvStats.putErrors = 0; _kvStats.getErrors = 0; _kvStats.skippedEmpty = 0;
    _kvStats.skippedThin = 0; _kvStats.skippedLarge = 0; _kvStats.lastError = "";
    _gdeltInflight.clear(); _gdeltLastStart = 0; _gdeltChain = Promise.resolve();
    _gdeltStats.waits = 0; _gdeltStats.waitMs = 0; _gdeltStats.calls = 0; _gdeltStats.cacheHits = 0; } };

async function fetchGdelt(query,signal,opts={}){
  const q=opts.domain?`domain:${opts.domain} ${query||""}`.trim():(opts.world?query:query+" (sourcecountry:HT OR Haiti)");
  const u="https://api.gdeltproject.org/api/v2/doc/doc?query="+encodeURIComponent(q)+
  "&mode=ArtList&maxrecords=12&format=json&sort=DateDesc&timespan=2d";
  return _gdeltQueued(u, signal);
}
// 2.5.13 link audit: only verified active/allowed public RSS/API/oEmbed
// sources are wired. Blocked/unauthorized platforms were removed at
// source (see docs/BAZ_HANDOFF_2.5.13_link_audit.md). Mastodon hashtag
// timelines are public on mastodon.social; HN Algolia is keyless.
async function fetchMastodonPublic(query, signal) {
  try {
    const words=String(query||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")
      .replace(/[^a-z0-9\s]/g," ").split(/\s+/).filter(w=>w.length>2&&!["the","and","pou","sou","nan","ki","sa","ap","yon","news","nouvel"].includes(w));
    const tag=(words.find(w=>["haiti","ayiti","haitian","ayisyen"].includes(w))||words[0]||"haiti").slice(0,40);
    const u=`https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=6`;
    const r=await fetch(u,{signal,headers:{"User-Agent":`BazVoiceAssistant/${CURRENT_APP_VERSION}`}});
    if(!r.ok) return []; const d=await r.json();
    return (Array.isArray(d)?d:[]).map(s=>{
      const text=String(s?.content||"").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();
      if(!text||!/^https?:\/\//i.test(s?.url||"")) return null;
      return {title:text.slice(0,120),url:s.url,snippet:text.slice(0,280),
        published_at:s.created_at||"",source:`Mastodon @${s?.account?.acct||"public"} #${tag}`,
        type:"social",engagement:Number(s.favourites_count||0)+Number(s.reblogs_count||0)+Number(s.replies_count||0),image:""};
    }).filter(Boolean);
  }catch{return[];}
}
async function fetchScholarlyPublic(query,signal){
  // Crossref public pool (no key; polite mailto omitted - no personal email in code)
  // + OpenAlex keyless small daily budget. Deep research only, metadata only.
  const jobs=[
    (async()=>{try{const u=`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=4&select=title,DOI,published,container-title,author`;
      const r=await fetch(u,{signal,headers:{"User-Agent":`BazVoiceAssistant/${CURRENT_APP_VERSION}`}}); if(!r.ok)return[];
      const d=await r.json(); return (d?.message?.items||[]).map(x=>({title:String((x.title||[])[0]||"").slice(0,140),
        url:x.DOI?`https://doi.org/${x.DOI}`:"",snippet:`Crossref · ${String((x["container-title"]||[])[0]||"")}`,
        published_at:String(x.published?.["date-parts"]?.[0]?.[0]||""),source:"Crossref",type:"research",image:""})).filter(s=>s.title&&s.url);}catch{return[];}})(),
    (async()=>{try{const u=`https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=4&select=display_name,doi,publication_year,primary_location,cited_by_count`;
      const r=await fetch(u,{signal,headers:{"User-Agent":`BazVoiceAssistant/${CURRENT_APP_VERSION}`}}); if(!r.ok)return[];
      const d=await r.json(); return (d?.results||[]).map(x=>({title:String(x.display_name||"").slice(0,140),
        url:x.doi||x.primary_location?.landing_page_url||"",snippet:`OpenAlex · ${x.cited_by_count||0} citations`,
        published_at:String(x.publication_year||""),source:"OpenAlex",type:"research",image:""})).filter(s=>s.title&&/^https?:\/\//i.test(s.url));}catch{return[];}})(),
  ];
  return (await Promise.all(jobs)).flat();
}
async function fetchHackerNewsPublic(query, signal) {
  try {
    const u = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=4`;
    const r = await fetch(u, { signal, headers: { "User-Agent": `BazVoiceAssistant/${CURRENT_APP_VERSION}` } });
    if (!r.ok) return [];
    const d = await r.json();
    return (d?.hits || []).filter((h) => h && h.title && (h.url || h.objectID)).map((h) => ({
      title: String(h.title).slice(0, 140),
      url: /^https?:\/\//i.test(h.url || "") ? h.url : `https://news.ycombinator.com/item?id=${h.objectID}`,
      snippet: `Hacker News · ${h.points || 0} pts · ${h.num_comments || 0} comments`,
      published_at: h.created_at || "",
      source: "Hacker News",
      type: "social",
      engagement: Number(h.points || 0) + Number(h.num_comments || 0),
      image: "",
    }));
  } catch { return []; }
}


// ---- BAZ 1.9.1: Haitian source tiers (Faces of Haiti priority) ----
// Honest access rule: direct RSS only where a public feed was already in
// use (AlterPresse SPIP backend, HaitiLibre flash, VOA Kreyol API).
// facesofhaiti.online: no verified public RSS/sitemap path found
// 2026-12-29 (site is Astro; search + about page show no feed link), so it
// is a PRIORITY labeled search source (site: query via Google News
// RSS) -- never scraped, no paywall bypass. Same search-source mode for
// every other outlet without a verified feed. Social/broadcast-social
// items carry a rumor label; single-source breaking is never stated as
// fact (see searchContext instruction in runChatTurn).
const HAITIAN_SOURCES = [
  { name: "Faces of Haiti", domain: "facesofhaiti.online", tier: 1, mode: "search", topics: "nouvel espò kilti dyaspora" },
  { name: "AlterPresse", domain: "alterpresse.org", tier: 1, mode: "rss", feed: "https://www.alterpresse.org/spip.php?page=backend", topics: "nouvel" },
  { name: "HaitiLibre", domain: "haitilibre.com", tier: 1, mode: "rss", feed: "https://www.haitilibre.com/rss/flash.xml", topics: "nouvel espò" },
  { name: "Le Nouvelliste", domain: "lenouvelliste.com", tier: 1, mode: "rss", feed: "https://lenouvelliste.com/feed", topics: "nouvel kilti" },
  { name: "Le National", domain: "lenational.org", tier: 1, mode: "search", topics: "nouvel" },
  { name: "RHINews", domain: "rhinews.com", tier: 1, mode: "rss", feed: "https://www.rhinews.com/feed/", topics: "nouvel kilti" },
  { name: "Juno7", domain: "juno7.ht", tier: 1, mode: "rss", feed: "https://juno7.ht/feed", topics: "nouvel espò" },
  { name: "Vant Bèf Info", domain: "vantbefinfo.com", tier: 1, mode: "rss", feed: "https://vantbefinfo.com/feed/", topics: "nouvel" },
  { name: "Gazette Haiti", domain: "gazettehaiti.com", tier: 1, mode: "search", topics: "nouvel" },
  { name: "Rezo Nodwes", domain: "rezonodwes.com", tier: 1, mode: "rss", feed: "https://rezonodwes.com/feed/", topics: "nouvel" },
  { name: "Balistrad", domain: "balistrad.com", tier: 1, mode: "search", topics: "nouvel" },
  { name: "VOA Kreyol", domain: "voanouvel.com", tier: 1, mode: "rss", feed: "https://www.voanouvel.com/api/z-$qre$e_q", topics: "nouvel" },
  { name: "Haitian Times", domain: "haitiantimes.com", tier: 2, mode: "rss", feed: "https://haitiantimes.com/feed/", topics: "dyaspora nouvel" },
  { name: "L'union Suite", domain: "lunionsuite.com", tier: 2, mode: "rss", feed: "https://www.lunionsuite.com/feed/", topics: "kilti lavi mòd nouvel dyaspora" }, // diaspora Kilti/Lavi & Mòd/Nouvèl, feed 200 valid RSS verified 2027-01-01
  { name: "Haiti Liberte", domain: "haitiliberte.com", tier: 2, mode: "search", topics: "dyaspora nouvel" },
  { name: "Loop Haiti", domain: "haiti.loopnews.com", tier: 2, mode: "search", topics: "nouvel espò kilti" },
  { name: "Miami Herald Haiti", domain: "miamiherald.com", tier: 2, mode: "search", topics: "dyaspora nouvel" },
  { name: "South Florida Caribbean News", domain: "sflcn.com", tier: 2, mode: "search", topics: "dyaspora" },
  { name: "Radio Kiskeya", domain: "radiokiskeya.com", tier: 3, mode: "search", topics: "nouvel" },
  { name: "Signal FM", domain: "signalfmhaiti.com", tier: 3, mode: "search", topics: "nouvel" },
  { name: "Radio Metropole", domain: "metropole.ht", tier: 3, mode: "rss", feed: "https://metropole.ht/feed/", topics: "nouvel" },
  { name: "TeleCaribes", domain: "telecaraibes.com", tier: 3, mode: "search", topics: "nouvel" },
  { name: "RTVC", domain: "rtvc.radiotelevisioncaraibes.com", tier: 3, mode: "search", topics: "nouvel" },
  { name: "FHF Grenadiers", domain: "fhf.ht", tier: 4, mode: "search", topics: "espò" },
  { name: "Ticket Magazine", domain: "ticketmaghaiti.com", tier: 4, mode: "search", topics: "kilti mizik" },
  { name: "Haiti en Folie", domain: "haitienfolie.com", tier: 4, mode: "search", topics: "kilti" },
  { name: "PAPJAZZ", domain: "papjazzhaiti.org", tier: 4, mode: "search", topics: "kilti mizik" },
  { name: "Eventbrite Haiti", domain: "eventbrite.com", tier: 4, mode: "search", topics: "kilti legliz" },
];
const REGION_QUERIES = {
  ayiti: "Ayiti OR Haiti", dyaspora: "Haitian diaspora OR dyaspora ayisyen",
  amerik: "Haiti OR Haitian USA Florida New York Boston", karayib: "Haiti OR Haitian Caribbean Karayib",
  kanada: "Haiti OR Haitian Canada Montreal Kanada", "frans-ewop": "Haïti OR Haitian France Europe Frans",
  mondyal: "Haiti OR Haitian world",
};
const TOPIC_QUERIES = {
  nouvel: "Ayiti nouvèl", "espò": "Grenadiers OR Grenadye OR Haiti football", "mizik/konpa": "konpa OR Haitian music",
  kilti: "Haitian culture kilti Ayiti", legliz: "legliz ayisyen Haitian church", biznis: "Haiti business biznis Ayiti",
  teknoloji: "Haiti teknoloji technology", edikasyon: "Haiti edikasyon education", sante: "Haiti sante health", meteyo: "Haiti meteyo weather",
};
function _sourceMeta(url, source) {
  const hay = (String(url || "") + " " + String(source || "")).toLowerCase();
  const hit = HAITIAN_SOURCES.find(x => hay.includes(x.domain) || hay.includes(x.name.toLowerCase()));
  if (hit) return { source_label: hit.name, source_tier: hit.tier, source_mode: hit.mode };
  if (/youtube\.com|soundcloud\.com|mastodon\.social/.test(hay))
    return { source_label: String(source || "Sosyal"), source_tier: 3, source_mode: "social" };
  return { source_label: String(source || ""), source_tier: 0, source_mode: "" };
}
function _rumorLabel(meta, type) {
  return (meta.source_mode === "social" || type === "social")
    ? "Rimè/sosyal — poko konfime" : "";
}
function _siteSearchRss(domain, extra, signal) {
  // 2.0.1: GDELT domain: search (keyless, cite GDELT) instead of Google
  // News RSS site: queries (Google feed terms: personal non-commercial only).
  return fetchGdelt(String(extra||"Haiti"), signal, { domain });
}
const WORLD_RSS=[
 {name:"UN News Americas",feed:"https://news.un.org/feed/subscribe/en/news/region/americas/feed/rss.xml"},
 {name:"UN News",feed:"https://news.un.org/feed/subscribe/en/news/all/rss.xml"},
 {name:"France 24",feed:"https://www.france24.com/en/rss"},
 {name:"DW",feed:"https://rss.dw.com/rdf/rss-en-all"},
 {name:"RFI",feed:"https://www.rfi.fr/en/rss"},
];
const SOURCE_LIMITS={
 gdelt:"Free/keyless, 15-min updates, max 250/query, ~1 req/5s, no SLA; cite GDELT Project.",
 google_news_rss:"Headline discovery only; Google feed terms personal non-commercial - do not build paid/commercial tier on it.",
 direct_rss:"Publisher feed headline+summary+link only, attribution, no full-text scrape/paywall bypass.",
 mastodon:"Public hashtag timeline keyless on mastodon.social; instance rules vary; rumor label.",
 hackernews:"Algolia HN API keyless; rumor label.",
 soundcloud:"oEmbed keyless for public tracks; search link cards only.",
 source_health:"3 consecutive failures auto-hide host 15 min, then probe; success resets.",
 youtube:"Search link cards keyless; Data API needs free key, 100 search calls/day/project - optional BYOK later.",
 duckduckgo:"Instant Answers only, not ranked web search; sparse for Kreyol/news.",
 wikimedia:"Keyless, compliant User-Agent, 200 req/min UA-only, <=3 concurrent.",
 scholarly:"Crossref public pool + OpenAlex keyless small daily budget; metadata/abstract rights vary.",
};

// ---- Bagay Nouvo v2 (1.6.6): live/trending/personal, 0 Wikipedia ----
// Hard gates: dated + <=48h, exact Haiti/dyaspora relevance (no fuzzy
// Ayiti~Ayite name matches), dedupe/cluster same story, mix quotas,
// every card carries source + date + Poukisa (why shown).
const DISC_FRESH_MS = 48 * 3600 * 1000;
const HAITI_RE = /\b(ayiti|haiti|haïti|haitian|ayisyen|ayisyèn|pòtoprens|port-au-prince|okap|cap-haïtien|jakmèl|jacmel|gonayiv|gonaïves|les cayes|jérémie|jeremi|hinche|mirebalais|mibalè|saint-marc|senmak|petit-goâve|grand-goâve|dyaspora|diaspora|little haiti)\b/i;
const TRUSTED_HAITI_RE = /alterpresse|haitilibre|voanouvel|voa\s*krey/i;
function _discDate(v) {
  if (!v) return null;
  const d = new Date(v); if (!isNaN(d)) return d;
  const m = String(v).match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}
function _discNorm(t) {
  return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
}
const DISC_STOP = new Set("the a an and or of to in on for with de la le les du des en au aux et sur par pou ak nan sou ki se yo yon pa li nou mwen ou li yo ap te pral Haiti Ayiti news nouvel".split(" ").map(_discNorm));
function _discTokens(t) {
  return new Set(_discNorm(t).split(" ").filter(w => w.length > 2 && !DISC_STOP.has(w)));
}
function _isWikiSrc(s) {
  return /wikipedia\.org|wikimedia\.org/i.test(String(s.url || "") + " " + String(s.source || ""))
    || /wikipedia/i.test(String(s.source || ""));
}
function _discCategory(s, g) {
  const hay = `${s.title || ""} ${s.snippet || ""} ${g.topic || ""}`.toLowerCase();
  if (/meteyo|weather|lapli|tanperati|loraj/.test(hay)) return "Meteyo";
  if (/espò|espo|match|grenadye|foutbòl|football|nba|nfl|eskò/.test(hay)) return "Espò";
  if (/konpa|mizik|kilti|sinema|film|atis|festival|kanaval/.test(hay)) return "Kilti";
  if (/dyaspora|diaspora|miami|brooklyn|monreyal|montreal|pari|boston/.test(hay)) return "Dyaspora";
  return "Nouvèl";
}
function _discTags(s, g) {
  const hay = `${s.title || ""} ${s.snippet || ""}`.toLowerCase(), tags = [_discCategory(s, g)];
  if (/istwa|history|1804|dessalines|endepandans/.test(hay)) tags.push("Istwa");
  if (/konpa|mizik|music|chante/.test(hay)) tags.push("Mizik");
  if (/sinema|film|movie/.test(hay)) tags.push("Sinema");
  if (/enfliyansè|influencer|tiktok|youtube/.test(hay)) tags.push("Enfliyansè");
  return [...new Set(tags)];
}
async function buildDiscovery(body) {
  const now = Date.now();
  const cleanList = (v, n) => (Array.isArray(v) ? v : []).map(x => String(x || "").trim().slice(0, 60)).filter(Boolean).slice(0, n);
  const personal = body?.personalization !== false;
  const generic = new Set(["ayiti", "haiti", "dyaspora", "diaspora", "nouvel", "nouvèl", "news"]);
  const interests = personal ? cleanList(body?.interests, 6).filter(i => !generic.has(_discNorm(i))) : [];
  const recent = personal ? cleanList(body?.recent_topics, 4).filter(i => !generic.has(_discNorm(i))) : [];
  const dismissedTitles = new Set(cleanList(body?.dismissed_titles, 40).map(_discNorm));
  const dismissedTopics = cleanList(body?.dismissed_topics, 20).map(_discNorm);
  const dismissedSources = new Set(cleanList(body?.dismissed_sources, 20).map(_discNorm));
  const location = String(body?.location || "").trim().slice(0, 60);
  // 1.9.1 Paramèt Enterè/Rejyon (default Haiti, never force US content)
  const region = REGION_QUERIES[body?.region] ? body.region : "ayiti";
  const city = String(body?.city || "").trim().slice(0, 60);
  const mix = (body?.mix && typeof body.mix === "object") ? body.mix : { haiti: 70, local: 20, world: 10 };
  const topicsOn = cleanList(body?.topics, 10).filter(t => TOPIC_QUERIES[t]);
  const followedTags = cleanList(body?.hashtags_followed, 8);
  const mutedTags = cleanList(body?.hashtags_muted, 20).map(t => _discNorm(t.replace(/^#/, "")));
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 6500);
  const enc = encodeURIComponent, jobs = [];
  const add = (kind, why, topic, promise) => jobs.push(promise.then(list => ({ kind, why, topic, list: list || [] })).catch(() => ({ kind, why, topic, list: [] })));
  // 40% current news: Haiti/dyaspora/lokal, last 48h gate below
  // 1.9.1 priority: Faces of Haiti first (labeled search source, no scrape)
  add("news", "Faces of Haiti — sous priyorite Ayiti/dyaspora", "", _siteSearchRss("facesofhaiti.online", "", ac.signal));
  add("news", "Faces of Haiti — Grenadiers/kilti", "", _siteSearchRss("facesofhaiti.online", "Grenadiers kilti", ac.signal));
  // Rotating tier-1/2 search sources (3/day keeps job count bounded)
  const dayIdx = Math.floor(now / 86400000);
  const rot = HAITIAN_SOURCES.filter(x => x.mode === "search" && x.tier <= 2 && x.domain !== "facesofhaiti.online");
  for (let i = 0; i < 3; i++) { const src = rot[(dayIdx + i) % rot.length];
    add("news", `Sous ayisyen: ${src.name}`, "", _siteSearchRss(src.domain, "", ac.signal)); }
  if (region !== "ayiti") add("news", `Rejyon ou chwazi: ${region}`, "",
    _fetchRss(`https://news.google.com/rss/search?q=${enc(REGION_QUERIES[region] + " when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "regional", ac.signal));
  if (city) add("news", `Vil ou: ${city}`, city,
    _fetchRss(`https://news.google.com/rss/search?q=${enc(city + " Haiti OR Ayisyen when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "local", ac.signal));
  for (const t of topicsOn.slice(0, 2)) add("pouou", `Sijè ou chwazi: ${t}`, t,
    _fetchRss(`https://news.google.com/rss/search?q=${enc(TOPIC_QUERIES[t] + " when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "personal", ac.signal));
  for (const tag of followedTags.slice(0, 2)) add("pouou", `Hashtag ou swiv: ${tag}`, tag.replace(/^#/, ""),
    _fetchRss(`https://news.google.com/rss/search?q=${enc(tag.replace(/^#/, "") + " Haiti OR Ayiti when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "personal", ac.signal));
  add("news", "Nouvèl sou Ayiti ak dyaspora jodi a", "", _fetchRss(`https://news.google.com/rss/search?q=${enc("Ayiti OR Haiti when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "local", ac.signal));
  add("news", "Nouvèl sou Ayiti jodi a", "", _fetchRss("https://www.alterpresse.org/spip.php?page=backend", "local", ac.signal));
  add("news", "Nouvèl sou Ayiti jodi a", "", _fetchRss("https://www.haitilibre.com/rss/flash.xml", "local", ac.signal));
  add("news", "Nouvèl sou Ayiti jodi a", "", _fetchRss("https://www.voanouvel.com/api/z-$qre$e_q", "local", ac.signal));
  for(const src of HAITIAN_SOURCES.filter(x=>x.mode==="rss"&&x.tier<=2&&!["alterpresse.org","haitilibre.com","voanouvel.com"].includes(x.domain)).slice(0,5))
    add("news", `Sous ayisyen: ${src.name}`, "", _fetchRss(src.feed, "local", ac.signal));
  add("news", "Monn / Amerik", "", _fetchRss(WORLD_RSS[0].feed, "regional", ac.signal));
  add("news", "Nouvèl sou Ayiti ak dyaspora jodi a", "", _fetchRss(`https://news.google.com/rss/search?q=${enc("Ayiti OR Haiti when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "regional", ac.signal));
  add("news", "Nouvèl sou Ayiti jodi a", "", fetchGdelt("Haiti", ac.signal));
  if (location) add("news", `Nouvèl lokal ${location}`, location,
    _fetchRss(`https://news.google.com/rss/search?q=${enc(location + " news when:2d")}&hl=en&gl=US&ceid=US:en`, "local", ac.signal));
  // 25% trending/social live (velocity + recency decay in score)
  add("trending", "Ap tandans Ayiti/dyaspora", "", fetchMastodonPublic("Haiti Ayiti", ac.signal));
  add("trending", "Ap tandans Ayiti/dyaspora", "", fetchHackerNewsPublic("Haiti", ac.signal));
  add("trending", "Ap tandans nan dyaspora a", "", _fetchRss(`https://news.google.com/rss/search?q=${enc("Haiti OR Haitian diaspora when:1d")}&hl=en&gl=US&ceid=US:en`, "social", ac.signal));
  add("trending", "Ap tandans nan dyaspora a", "", _fetchRss(`https://news.google.com/rss/search?q=${enc("Haiti diaspora Ayisyen when:1d")}&hl=en&gl=US&ceid=US:en`, "social", ac.signal));
  // 35% Pou ou: contextual recent-chat topics first, then interests.
  // Client derives short topic keywords on-device; raw chats never sent.
  const pouOu = [
    ...recent.slice(0, 2).map(t => ({ t, why: `Paske ou te pale de ${t} resaman` })),
    ...interests.slice(0, 2).map(t => ({ t, why: `Paske w enterese nan ${t}` })),
  ].filter((x, i, a) => a.findIndex(y => _discNorm(y.t) === _discNorm(x.t)) === i).slice(0, 3);
  for (const { t, why } of pouOu) {
    add("pouou", why, t, _fetchRss(`https://news.google.com/rss/search?q=${enc(t + " when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "personal", ac.signal));
    add("pouou", why, t, _fetchRss(`https://news.google.com/rss/search?q=${enc(t + " when:2d")}&hl=fr&gl=HT&ceid=HT:fr`, "personal", ac.signal));
  }
  let groups = [];
  try { groups = await Promise.all(jobs); } finally { clearTimeout(timer); }
  const counts = { news_raw: 0, trending_raw: 0, pouou_raw: 0, wiki_dropped: 0,
    stale_or_undated_dropped: 0, irrelevant_dropped: 0, dismissed_dropped: 0,
    clustered: 0, returned: 0, by_kind: { news: 0, trending: 0, pouou: 0 } };
  const items = [];
  for (const g of groups) {
    counts[g.kind + "_raw"] += g.list.length;
    for (const s of g.list) {
      if (!s || !/^https?:\/\//i.test(s.url || "")) continue;
      if (_isWikiSrc(s)) { counts.wiki_dropped++; continue; }
      const date = _discDate(s.published_at);
      const ageMs = date ? now - date.getTime() : Infinity;
      if (!date || ageMs > DISC_FRESH_MS || ageMs < -6 * 3600 * 1000) { counts.stale_or_undated_dropped++; continue; }
      const text = `${s.title || ""} ${s.snippet || ""} ${s.source || ""}`;
      const topicTokens = g.topic ? [..._discTokens(g.topic)] : [];
      const topicHit = topicTokens.length && topicTokens.some(t => _discNorm(text).includes(t));
      const relevant = HAITI_RE.test(text) || TRUSTED_HAITI_RE.test(text + " " + s.url)
        || (g.kind === "pouou" && topicHit)
        || (location && g.topic === location && _discNorm(text).includes(_discNorm(location).split(" ")[0]));
      if (!relevant) { counts.irrelevant_dropped++; continue; }
      if (mutedTags.some(t => t && _discNorm(text).includes(t))) { counts.dismissed_dropped++; continue; }
      if (dismissedTitles.has(_discNorm(s.title)) || dismissedSources.has(_discNorm(s.source))
          || dismissedTopics.some(t => t && _discNorm(text).includes(t))) { counts.dismissed_dropped++; continue; }
      const ageH = Math.max(0, ageMs / 3600000);
      const velocity = Math.min(20, Math.log10(Number(s.engagement || 0) + 1) * 8);
      const score = 40 * Math.exp(-ageH / 24)
        + (g.kind === "news" ? 10 : g.kind === "trending" ? 8 + velocity : 18 + (topicHit ? 8 : 0))
        + (HAITI_RE.test(text) ? 10 : 0) + (TRUSTED_HAITI_RE.test(text + " " + s.url) ? 5 : 0)
        + (_sourceMeta(s.url, s.source).source_label === "Faces of Haiti" ? 12
          : _sourceMeta(s.url, s.source).source_tier === 1 ? 8
          : _sourceMeta(s.url, s.source).source_tier === 2 ? 5 : 0)
        + (Number(mix.haiti) >= 50 && HAITI_RE.test(text) ? 4 : 0);
      const _clean = cleanUrl(s.url); if (!_clean) continue;
      items.push({ title: String(s.title || _clean).slice(0, 160),
        summary: String(s.snippet || "").replace(/\s+/g, " ").slice(0, 180),
        source: String(s.source || new URL(s.url).hostname.replace(/^www\./, "")).slice(0, 60),
        published_at: date.toISOString(), url: _clean, image: cleanUrl(s.image || ""), frame_blocked: frameBlockedDomain(_clean), category: _discCategory(s, g), tags: _discTags(s, g),
        kind: g.kind, badge: g.kind === "news" ? "Nouvo kounye a" : g.kind === "trending" ? "Tandans" : "Pou ou",
        why: g.why, topic: g.topic || "", score: Math.round(score * 10) / 10,
        source_label: _sourceMeta(s.url, s.source).source_label || String(s.source || ""),
        source_tier: _sourceMeta(s.url, s.source).source_tier,
        rumor_label: _rumorLabel(_sourceMeta(s.url, s.source), s.type),
        cluster_sources: [], _tokens: _discTokens(s.title) });
    }
  }
  // Dedupe/cluster same story across sources (title-token Jaccard)
  items.sort((a, b) => b.score - a.score);
  const clusters = [];
  for (const it of items) {
    const hit = clusters.find(c => {
      if (c.url.split("#")[0].toLowerCase() === it.url.split("#")[0].toLowerCase()) return true;
      const inter = [...it._tokens].filter(t => c._tokens.has(t)).length;
      const union = new Set([...it._tokens, ...c._tokens]).size;
      return union > 0 && (inter / union >= 0.3 || inter / Math.min(it._tokens.size, c._tokens.size) >= 0.6);
    });
    if (hit) {
      counts.clustered++;
      if (it.source && it.source !== hit.source && !hit.cluster_sources.includes(it.source))
        hit.cluster_sources.push(it.source);
      if (!hit.image && it.image) hit.image = it.image;
    } else clusters.push(it);
  }
  // Mix quotas for 9 (news 4 / trending 2 / pouou 3), fill by score, no filler
  const quota = { news: 4, trending: 2, pouou: 3 }, picked = [], pickedSet = new Set();
  for (const kind of ["pouou", "news", "trending"])
    for (const c of clusters.filter(x => x.kind === kind).slice(0, quota[kind])) { picked.push(c); pickedSet.add(c); }
  const cap = { news: 5, trending: 3, pouou: 4 };
  for (const c of clusters) { if (picked.length >= 9) break;
    if (!pickedSet.has(c) && picked.filter(x => x.kind === c.kind).length < cap[c.kind]) { picked.push(c); pickedSet.add(c); } }
  // Display order round-robin so the first 3 shown mix Pou ou/Nouvo/Tandans
  const byKind = { pouou: [], news: [], trending: [] };
  picked.sort((a, b) => b.score - a.score).forEach(c => byKind[c.kind].push(c));
  const ordered = [];
  while (ordered.length < picked.length)
    for (const kind of ["pouou", "news", "trending"]) if (byKind[kind].length) ordered.push(byKind[kind].shift());
  const cards = ordered.map(({ _tokens, ...c }) => c);
  counts.returned = cards.length;
  cards.forEach(c => counts.by_kind[c.kind]++);
  return { cards, counts, wikipedia: 0, freshness_hours: 48, region,
    sources_priority: ["Faces of Haiti (rechèch etikete, pa scrape)", "AlterPresse", "HaitiLibre", "VOA Kreyol"],
    generated_at: new Date(now).toISOString(),
    note: cards.length ? "Sous reyèl, dat sou chak kat. Wikipedia: 0." : "Pa gen nouvo ki vo lapenn kounye a." };
}


// ---- 2.0.3 free weather + sports (no key, no card) ----
// Weather: Open-Meteo forecast + geocoding (free, attribution, non-commercial
// free tier). Sports: ESPN public scoreboard JSON (unofficial, no key; treat
// as best-effort, cite ESPN) + Haitian/world sports RSS via news jobs.
const SPORT_LEAGUES={
  "Foutbòl Entènasyonal":"soccer/fifa.world","Koup di Monn":"soccer/fifa.world",
  "Premier League":"soccer/eng.1","La Liga":"soccer/esp.1","Ligue 1":"soccer/fra.1",
  "MLS":"soccer/usa.1","Champions League":"soccer/uefa.champions","NBA":"basketball/nba",
  "NFL":"football/nfl","MLB":"baseball/mlb","NHL":"hockey/nhl","WNBA":"basketball/wnba"};
const LEAGUE_ALIASES={"foutbòl ayiti / grenadye":"soccer/fifa.world","grenadye":"soccer/fifa.world","haiti":"soccer/fifa.world"};
const LEAGUE_LABEL_BY_PATH={"soccer/fifa.world":"Foutbòl Entènasyonal","soccer/eng.1":"Premier League","soccer/esp.1":"La Liga","soccer/fra.1":"Ligue 1","soccer/usa.1":"MLS","soccer/uefa.champions":"Champions League","basketball/nba":"NBA","football/nfl":"NFL","baseball/mlb":"MLB","hockey/nhl":"NHL","basketball/wnba":"WNBA"};
function _coord(v){return (v===null||v===undefined||v==="")?NaN:Number(v);}
function _validCoords(lat,lon){return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&!(lat===0&&lon===0);}
const _WX={0:"syèl klè",1:"prèske klè",2:"kèk nwaj",3:"nwaj",45:"bwouya",48:"bwouya",
 51:"ti lapli fen",53:"lapli fen",55:"lapli fen fò",61:"ti lapli",63:"lapli",65:"gwo lapli",
 71:"ti nèj",73:"nèj",75:"gwo nèj",80:"ti lapli kout",81:"lapli kout",82:"gwo lapli kout",
 95:"loraj",96:"loraj ak lagrèl",99:"gwo loraj ak lagrèl"};
async function fetchWeatherFree(opts={},signal){
  try{
    let lat=_coord(opts.lat),lon=_coord(opts.lon),place=String(opts.city||opts.place||"").trim();
    if(!_validCoords(lat,lon)&&place){
      const g=await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&format=json&name="+encodeURIComponent(place),{signal});
      if(g.ok){const gd=await g.json();const r=(gd.results||[])[0];
        if(r){lat=_coord(r.latitude);lon=_coord(r.longitude);place=[r.name,r.admin1,r.country].filter(Boolean).join(", ");}}}
    if(!_validCoords(lat,lon))return {error:"choose_location",needs_location:true,
      message:"Chwazi yon kote pou meteyo, oswa aktive lokalizasyon aparèy la."};
    if(!place)place="Kote w ye a";
    const u=`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`+
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation"+
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=4&timezone=auto";
    const r=await fetch(u,{signal}); if(!r.ok) return null; const d=await r.json();
    const c=d.current||{},dy=d.daily||{};
    const days=(dy.time||[]).map((day,i)=>({date:day,condition:_WX[dy.weather_code?.[i]]||"",
      high_c:dy.temperature_2m_max?.[i],low_c:dy.temperature_2m_min?.[i],
      rain_pct:dy.precipitation_probability_max?.[i]}));
    const spoken=`Meteyo ${place}: ${_WX[c.weather_code]||"tan an"}, ${Math.round(c.temperature_2m)} degre sèlsiyis`+
      ` (santi l tankou ${Math.round(c.apparent_temperature)}), imidite ${Math.round(c.relative_humidity_2m)} pousan,`+
      ` van ${Math.round(c.wind_speed_10m)} kilomèt pa è.`+
      (days[0]?` Jodi a maksimòm ${Math.round(days[0].high_c)}, minimòm ${Math.round(days[0].low_c)}, chans lapli ${days[0].rain_pct??"?"} pousan.`:"")+
      (days[1]?` Demen: ${days[1].condition}, ${Math.round(days[1].low_c)} a ${Math.round(days[1].high_c)} degre.`:"");
    return {place,current:{temp_c:c.temperature_2m,feels_c:c.apparent_temperature,
      humidity:c.relative_humidity_2m,wind_kmh:c.wind_speed_10m,condition:_WX[c.weather_code]||"",code:c.weather_code},
      days,spoken,source:"Open-Meteo",url:"https://open-meteo.com"};
  }catch{return null;}
}
async function fetchSportsFree(opts={},signal){
  const wanted=(Array.isArray(opts.leagues)&&opts.leagues.length?opts.leagues:
    ["Foutbòl Entènasyonal","Premier League","NBA","NFL"]).slice(0,6);
  const teams=(Array.isArray(opts.teams)?opts.teams:[]).map(s=>String(s).toLowerCase()).filter(Boolean);
  const seenPaths=new Set();
  const jobs=wanted.filter(name=>{
    const path=SPORT_LEAGUES[name]||LEAGUE_ALIASES[String(name).trim().toLowerCase()]||String(name);
    if(seenPaths.has(path))return false; seenPaths.add(path); return true;
  }).map(async(name)=>{
    const path=SPORT_LEAGUES[name]||LEAGUE_ALIASES[String(name).trim().toLowerCase()]||String(name);
    if(!/^[a-z]+\/[a-z0-9._-]+$/i.test(path)) return [];
    try{
      const r=await fetch(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard`,
        {signal,headers:{"User-Agent":`BazVoiceAssistant/${CURRENT_APP_VERSION}`}});
      if(!r.ok) return []; const d=await r.json();
      return (d.events||[]).slice(0,8).map(ev=>{
        const comp=(ev.competitions||[])[0]||{}; const cs=comp.competitors||[];
        const state=ev.status?.type?.state||"";
        const isPre = state === "pre";
        const isLive = state === "in";
        const statusLabel = isPre ? "Pwograme" : isLive ? "An dirèk" : "Final";
        const detail=ev.status?.type?.shortDetail||ev.status?.type?.detail||ev.date||"";
        const venue=comp.venue?.fullName||"";
        const broadcasts=[...new Set((comp.broadcasts||[]).flatMap(b=>Array.isArray(b.names)?b.names:[]).filter(Boolean))].slice(0,4);
        const rawScore=(c)=>isPre?"":(c?.score??"");
        const side=c=>({name:c?.team?.displayName||"",score:rawScore(c),logo:c?.team?.logo||""});
        const home=side(cs.find(c=>c.homeAway==="home")||cs[0]),away=side(cs.find(c=>c.homeAway==="away")||cs[1]);
        const mine=teams.length&&teams.some(tm=>(home.name+" "+away.name).toLowerCase().includes(tm));
        const isHaiti=/\bhaiti\b|grenadye/i.test(home.name+" "+away.name);
        const league=(path==="soccer/fifa.world"&&isHaiti)?"Foutbòl Ayiti / Grenadye":
          (LEAGUE_LABEL_BY_PATH[path]||d.leagues?.[0]?.name||name);
        const title = isPre
          ? `${away.name} vs ${home.name}`
          : `${away.name} ${away.score} — ${home.score} ${home.name}`.trim();
        return {league,competition:league,title,
          home,away,state,status:statusLabel,detail,date:ev.date||"",venue,broadcasts,mine:!!mine,
          url:ev.links?.[0]?.href||"https://www.espn.com",source:"ESPN",image:home.logo||away.logo||""};
      }).filter(g=>g.home.name&&g.away.name);
    }catch{return[];}
  });
  let games=(await Promise.all(jobs)).flat();
  games.sort((a,b)=>(b.mine-a.mine)||String(a.date).localeCompare(String(b.date)));
  return {games:games.slice(0,16),leagues:Object.keys(SPORT_LEAGUES),source:"ESPN scoreboard (gratis, san kle)",
    spoken:games.length?games.slice(0,6).map(g=>g.state==="pre"
      ? `${g.league}: ${g.away.name} kont ${g.home.name} (${g.detail}${g.broadcasts?.length?", "+g.broadcasts.join("/"):""}).`
      : `${g.league}: ${g.away.name} ${g.away.score}, ${g.home.name} ${g.home.score} (${g.detail}).`).join(" ")
      :"Pa gen match nan lig ou chwazi yo kounye a."};
}

async function gatherConnectedSources(query, mode, userLocation = "", opts = {}) {
  const q = String(query || "").replace(/(fè|fe)?\s*rechèch pwofon sou|deep research( on)?|ki nouvèl jodi a\??/gi, "").trim() || String(query || "");
  const ac = new AbortController(); const _t0 = Date.now(); const timer = setTimeout(() => ac.abort(), opts.fast ? 5000 : 8000);
  const enc = encodeURIComponent;
  const loc = String(userLocation || "").trim();
  try {
    const jobs = []; const _jobKeys = new Set();
    const fast = !!opts.fast;
    // 2.5.14: jobs are thunks (not started promises) so upstream cap,
    // concurrency and per-source timeouts are enforceable. Dedupe by
    // thunk source: identical feed/source calls collapse (AlterPresse/
    // HaitiLibre/VOA/GDELT/HN/Mastodon each appeared 2-3x before).
    const addJob = (run, key) => {
      const k = key || String(run).replace(/\s+/g, " ").slice(0, 240);
      if (_jobKeys.has(k)) return;
      _jobKeys.add(k); jobs.push(run);
    };
    if (mode === "weather") addJob(()=>fetchWeatherFree({city:opts.city||loc,lat:opts.lat,lon:opts.lon},ac.signal).then(w=>w&&w.current?
      [{title:"Meteyo "+w.place,url:w.url,snippet:w.spoken,published_at:new Date().toISOString(),
        source:"Open-Meteo",type:"weather",image:""}]:[]));
    if (mode === "sports") {
      addJob(()=>fetchSportsFree({leagues:opts.leagues,teams:opts.teams},ac.signal).then(s=>
        s.games.slice(0,8).map(g=>({title:g.title,url:g.url,
          snippet:`${g.league} · ${g.detail} · sous ESPN`,published_at:g.date,
          source:"ESPN",type:"sports",image:g.image}))));
      addJob(()=>_fetchRss("https://www.haitilibre.com/rss/flash.xml","sports",ac.signal));
      addJob(()=>_fetchRss(`https://news.google.com/rss/search?q=${enc(q+" espò Grenadye")}&hl=fr&gl=HT&ceid=HT:fr`,"sports",ac.signal));
    }
    if (mode === "news" || mode === "deep") {
      const cat = Object.keys(NEWS_CATEGORIES).find((k) => q.toLowerCase().includes(k));
      const nq = cat ? NEWS_CATEGORIES[cat] : q;
      const eq = expandQueryHT(nq);
      // Local & Haiti news — 1.9.1 Faces of Haiti priority (search source)
      addJob(()=>_siteSearchRss("facesofhaiti.online", nq, ac.signal));
      const _rot = HAITIAN_SOURCES.filter(x => x.mode === "search" && x.tier === 1 && x.domain !== "facesofhaiti.online");
      const _src = _rot[Math.floor(Date.now() / 86400000) % _rot.length];
      if(!fast) addJob(()=>_siteSearchRss(_src.domain, nq, ac.signal));
      if (opts.region && REGION_QUERIES[opts.region] && opts.region !== "ayiti")
        addJob(()=>_fetchRss(`https://news.google.com/rss/search?q=${enc(nq + " " + REGION_QUERIES[opts.region])}&hl=fr&gl=HT&ceid=HT:fr`, "regional", ac.signal));
      if (opts.city) addJob(()=>_fetchRss(`https://news.google.com/rss/search?q=${enc(nq + " " + String(opts.city).slice(0, 60))}&hl=fr&gl=HT&ceid=HT:fr`, "local", ac.signal));
      addJob(()=>_fetchRss(`https://news.google.com/rss/search?q=${enc(nq)}&hl=fr&gl=HT&ceid=HT:fr`, "local", ac.signal));
      addJob(()=>_fetchRss("https://www.alterpresse.org/spip.php?page=backend", "local", ac.signal), "rss:https://www.alterpresse.org/spip.php?page=backend");
      addJob(()=>_fetchRss("https://www.haitilibre.com/rss/flash.xml", "local", ac.signal), "rss:https://www.haitilibre.com/rss/flash.xml");
      addJob(()=>_fetchRss("https://www.voanouvel.com/api/z-$qre$e_q", "local", ac.signal), "rss:https://www.voanouvel.com/api/z-$qre$e_q");
      for(const src of HAITIAN_SOURCES.filter(x=>x.mode==="rss"&&x.tier<=2).slice(0,6)) addJob(()=>_fetchRss(src.feed,"local",ac.signal), "rss:"+src.feed);
      addJob(()=>_fetchRss(WORLD_RSS[0].feed,"regional",ac.signal));
      if(!fast) addJob(()=>fetchGdelt(eq,ac.signal,{world:true}));
      if (loc) {
        addJob(()=>_fetchRss(`https://news.google.com/rss/search?q=${enc(loc + " news")}&hl=en&gl=US&ceid=US:en`, "local", ac.signal));
      }
      // Regional news (Caribbean / Florida / Diaspora / World)
      addJob(()=>_fetchRss(`https://news.google.com/rss/search?q=${enc(eq + " (Caribbean OR Florida OR Miami OR diaspora OR Haiti)")}&hl=en&gl=US&ceid=US:en`, "regional", ac.signal));
      addJob(()=>fetchGdelt(eq, ac.signal, { world:true }));
      if(!fast) addJob(()=>fetchGdelt(eq, ac.signal));
    }
    if (mode === "social" || mode === "deep" || mode === "news") {
      addJob(()=>fetchMastodonPublic(q, ac.signal));
      if (mode === "social" || mode === "deep") {
        addJob(()=>fetchHackerNewsPublic(q, ac.signal));
        if(!fast) addJob(()=>fetchGdelt(q, ac.signal));
      }
    }
    if (mode === "deep" || mode === "media" || mode === "seo") {
      // Bagay Nouvo v2: Wikipedia is NOT news/trending — web/wiki only in deep research.
      addJob(()=>searchWebZeroCost(q, !fast));
      if(mode==="deep" && !fast) addJob(()=>fetchScholarlyPublic(q,ac.signal));
    }
    if (mode === "seo") {
      addJob(()=>fetchHackerNewsPublic(q, ac.signal));
      addJob(()=>fetchMastodonPublic(q, ac.signal));
      addJob(()=>_fetchRss(`https://news.google.com/rss/search?q=${enc(q + " SEO guide strategy")}&hl=en&gl=US&ceid=US:en`, "seo", ac.signal));
    }
    if (mode === "media" || mode === "deep") {
      addJob(()=>(async () => {
        try {
          const u = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${enc(q)}&gsrnamespace=6&gsrlimit=4&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=400&format=json`;
          const r = await fetch(u, { signal: ac.signal, headers: { "User-Agent": `BazVoiceAssistant/${CURRENT_APP_VERSION}` } });
          if (!r.ok) return []; const d = await r.json(); const pages = Object.values(d?.query?.pages || {});
          return pages.map((p) => {
            const ii = (p.imageinfo || [])[0] || {}; return {
              title: String(p.title || "").replace(/^File:/, ""),
              url: ii.descriptionurl || "", image: ii.thumburl || ii.url || "", snippet: "Wikimedia Commons",
              source: "Wikimedia Commons", type: "image", published_at: "",
            };
          }).filter((s) => s.url && s.image);
        } catch { return []; }
      })());
    }
    const _run = await _runSearchJobs(jobs, {
      cap: fast ? 12 : 20, concurrency: 6,
      timeoutMs: fast ? 1800 : 3500, deadlineMs: fast ? 2400 : 7000 }); // 2.5.15: first results <2.5s
    const lists = _run.lists;
    gatherConnectedSources.lastMetrics = { ms: Date.now() - _t0,
      upstream: _run.started, jobs: jobs.length, completed: _run.completed,
      timed_out: _run.timedOut, partial: _run.partial,
      gdelt_waits: _gdeltStats.waits, gdelt_wait_ms: _gdeltStats.waitMs };
    gatherConnectedSources.lastDiag = lists.map((l) => l.length).join(",");
    const seen = new Set(), seenTitles = new Set(), out = []; let wikiCount = 0;
    // Interleave sources across feeds for better diversity (local + regional + social + web/seo)
    const maxLen = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < maxLen && out.length < 22; i++) {
      for (const l of lists) {
        const s = l[i];
        if (!s || !/^https?:\/\//i.test(s.url || "")) continue;
        const k = s.url.split("#")[0].toLowerCase(); if (seen.has(k)) continue;
        const tk = _discNorm(s.title).slice(0, 80); if (tk && seenTitles.has(tk)) continue; // dedupe same story
        const isWiki = /wikipedia\.org|wikimedia\.org/i.test(s.url + " " + (s.source || ""));
        if (isWiki && (mode === "news" || mode === "social" || wikiCount >= 1)) continue;
        seen.add(k); if (tk) seenTitles.add(tk); if (isWiki) wikiCount++;
        const _cu = cleanUrl(s.url); if (!_cu) continue;
        out.push({
          title: String(s.title || q).slice(0, 140), url: _cu, snippet: String(s.snippet || "").slice(0, 500),
          frame_blocked: frameBlockedDomain(_cu),
          published_at: s.published_at || "",
          source: isWiki ? "Kontèks — Wikipedia" : (s.source || ""),
          type: isWiki ? "context" : (s.type || "web"), image: cleanUrl(s.image || ""),
          engagement: Number(s.engagement || 0),
          source_label: _sourceMeta(s.url, s.source).source_label || s.source || "",
          source_tier: _sourceMeta(s.url, s.source).source_tier,
          rumor_label: _rumorLabel(_sourceMeta(s.url, s.source), s.type),
        });
        if (out.length >= 22) break;
      }
    }
    if (mode === "media" || mode === "deep" || mode === "seo") {
      out.push({
        title: `Videyo: ${q}`, url: `https://www.youtube.com/results?search_query=${enc(q)}`,
        snippet: "Rezilta rechèch YouTube (lyen rechèch, pa yon videyo chwazi)", source: "YouTube", type: "video", published_at: "", image: "",
      });
      out.push({
        title: `Odyo: ${q}`, url: `https://soundcloud.com/search?q=${enc(q)}`,
        snippet: "Rezilta rechèch SoundCloud", source: "SoundCloud", type: "audio", published_at: "", image: "",
      });
    }
    return out;
  } finally { clearTimeout(timer); }
}

async function runChatTurn(prompt, history, env, deviceClock, userLanguage = "ht", userLocation = "", userMemory = "", expandSearch = false, connected = {}, opts = {}) {
  const started = Date.now();
  const cleaned = String(prompt || "").trim();
  if (!cleaned) {
    return {
      user_text: "",
      response: "Tanpri ekri yon mesaj oubyen pale nan mikwo a.",
      tts_text: "Tanpri ekri yon mesaj oubyen pale nan mikwo a.",
      backend: "cloud",
      badge: "☁️ Cloud",
      route_reason: "empty_input",
      fallback_triggered: false,
      is_report: false,
      expanded_search: false,
      search_query: "",
      sources: [],
      suggestions: [],
      audio_url: null,
      audio_base64: null,
      latency_ms: Date.now() - started,
    };
  }

  const connectedMode = (connected && connected.internet === false) ? "" : detectConnectedIntent(cleaned);
  const deepMode = connectedMode === "deep" || Boolean(expandSearch);
  const isReport = deepMode || isLongFormRequest(cleaned);
  let sources = [];
  let searchContext = "";
  let searchQuery = "";
  if (connectedMode && !(connectedMode === "news" && connected.news === false)
      && !(connectedMode === "social" && connected.social === false)
      && !(connectedMode === "deep" && connected.deep === false)) {
    searchQuery = buildContextualSearchQuery(cleaned, history, userLocation);
    if (/premye minis|premier ministre|prime minister/i.test(cleaned))
      searchQuery = "Alix Didier Fils-Aimé Premye Minis Ayiti premier ministre Haïti";
    sources = await gatherConnectedSources(searchQuery, connectedMode, userLocation);
    if (sources.length) {
      searchContext = "SOUS KONEKTE (site [n] apre chak enfòmasyon, dat eksplisit, separe fè/opinyon/rezaksyon sosyal, "
        + "bay sijesyon rechèch ak SEO si sa aplikab, pa envante lyen; si sous yo fèb di 'm pa jwenn sous serye'):\n"
        + sources.map((s, i) => `[${i + 1}] (${s.type}${s.source ? ", " + s.source : ""}${s.published_at ? ", " + s.published_at : ""}) ${s.title}: ${s.snippet} (${s.url})`).join("\n");
      if (deepMode) searchContext += "\nEKRI yon atik konplè 800+ mo: tit, rezime, seksyon, konklizyon, sitasyon [1][2], plis sijesyon pou rechèch pi lwen.";
      if (connectedMode === "news") searchContext += "\n2.0.2 LI NOUVÈL LA (pa sèlman lyen): ekri yon bilten BAZ ap li awotvwa an Kreyòl natirèl. "
        + "Kòmanse: 'Men tit nouvèl yo.' Apre, 4-6 tit nimewote. Pou chak tit: (1) non sous la + dat la anvan tit la, (2) tit la fidèlman jan sous la di l (tradui an Kreyòl si l an franse/angle, san chanje sans), "
        + "(3) 1-2 fraz kontèks SÈLMAN apati rezime sous la bay la, (4) yon fraz 'Sa sa vle di:' ki separe analiz/kontèks ak fè yo. "
        + "Si plizyè sous pale menm istwa a, konpare yo: sa yo dakò, sa ki diferan, san w pa chwazi yon vèsyon san prèv. Etikete rimè sosyal kòm rimè. "
        + "Pa envante okenn fè, chif, non oswa dat ki pa nan sous yo; si rezime a kout, di 'sous la pa bay plis detay'. Pa mete URL nan pati pale a; lyen yo ale nan lis Sous anba a sèlman. "
        + "Fini ak yon kesyon swivi kout, egzanp ki tit yo vle w fouye pi fon.";
      if (connectedMode === "social") searchContext += "\nEtikete platfòm/dat, distenge pòs/kòmantè/rimè, verifye ak 2 sous anvan w afime.";
    } else {
      searchContext = "REMAK: rechèch konekte pa jwenn sous serye. Di 'm pa jwenn sous serye' an Kreyòl, pa envante nouvèl ni lyen.";
    }
  } else if (expandSearch || isReport || shouldSearchWeb(cleaned)) {
    searchQuery = buildContextualSearchQuery(cleaned, history, userLocation);
    sources = await searchWebZeroCost(searchQuery, Boolean(expandSearch));
    if (sources.length) {
      searchContext = sources
        .map((s, i) => `${i + 1}. ${s.title}: ${s.snippet} (${s.url})`)
        .join("\n");
    }
  }

  // Live U.S. Census ACS 2023 auto-lookup when a user asks demographic/language stats for a 5-digit ZIP
  const zipMatch = cleaned.match(/\b(\d{5})\b/);
  const wantsCensus = /(?:census|resansman|popilasyon|population|revni|income|median|medyàn|mwayèn|lang|language|demograf|speaker|pale\s+kreyòl|haitian\s+creole)/i.test(cleaned);
  if (zipMatch && wantsCensus) {
    const wantsLang = /(?:lang|language|kreyòl|creole|speaker|panyòl|spanish|franse|french)/i.test(cleaned);
    const censusRes = await fetchCensusACS({ zip: zipMatch[1], includeLang: wantsLang, env });
    if (censusRes.records && censusRes.records.length) {
      const rec = censusRes.records[0];
      const langLine = rec.languages
        ? ` Lang pale lakay (5+ an): total ${rec.languages.total_pop_5_plus}, Anglè sèlman ${rec.languages.english_only}, Panyòl ${rec.languages.spanish}, Franse/Kreyòl/Kajèn ${rec.languages.french_haitian_cajun}.`
        : "";
      const censusLine = `U.S. Census ACS 5-Year ${CENSUS_ACS_YEAR} pou ${rec.name}: Popilasyon total=${rec.total_population}, Revni medyàn fanmi=$${rec.median_household_income_usd}.${langLine} (Sous obligatwa pou site: ${CENSUS_ATTRIBUTION} — pa envante okenn chif.)`;
      searchContext = searchContext ? `${searchContext}\n${censusLine}` : censusLine;
      sources.unshift({
        title: `U.S. Census Bureau — ${rec.name} (${CENSUS_ACS_YEAR} ACS 5-Year)`,
        snippet: `Popilasyon: ${rec.total_population ?? "N/A"} | Revni medyàn: ${rec.median_household_income_usd != null ? "$" + rec.median_household_income_usd : "N/A"}`,
        url: `https://api.census.gov/data/${CENSUS_ACS_YEAR}/acs/acs5?get=NAME,B01003_001E,B19013_001E&for=zip%20code%20tabulation%20area:${zipMatch[1]}`,
      });
    } else if (censusRes.error_ht) {
      const note = `REMAK: Rechèch U.S. Census pou ZIP ${zipMatch[1]} echwe (${censusRes.error || "unavailable"}). Di itilizatè a sa an Kreyòl epi pa envante chif popilasyon oswa revni.`;
      searchContext = searchContext ? `${searchContext}\n${note}` : note;
    }
  }

  let raw = "";
  let truncated = false;
  let routeReason = "";
  let fallbackTriggered = false;

  try {
    if (opts.openrouterKey && opts.openrouterMode !== "off") {
      const res = await callOpenRouterLLM(opts.openrouterKey, cleaned, history, env, deviceClock, userLanguage, userLocation, searchContext, isReport, userMemory, opts.openrouterMode || "auto", opts.regionProfile || null);
      raw = res.text; truncated = Boolean(res.truncated);
      routeReason = `openrouter_free:${res.model}:${res.or_task}`;
    } else throw new Error("openrouter_not_enabled");
  } catch (orErr) {
    if (opts.openrouterKey) { fallbackTriggered = true;
      console.log(JSON.stringify({ event: "openrouter_fallback", error: String(orErr).slice(0, 160) })); }
  }
  if (!raw) try {
    const res = await callGeminiLLM(cleaned, history, env, deviceClock, userLanguage, userLocation, searchContext, isReport, userMemory, opts.regionProfile || null);
    raw = res.text; truncated = Boolean(res.truncated);
    if (!raw) throw new Error("empty");
    routeReason = `gemini_live:${res.model}`;
  } catch (geminiErr) {
    console.log(JSON.stringify({ event: "gemini_live_fallback", error: String(geminiErr) }));
    fallbackTriggered = true;
    try {
      const res = await callGroqLLM(cleaned, history, env, deviceClock, userLanguage, userLocation, searchContext, isReport, userMemory, opts.regionProfile || null);
      raw = res.text; truncated = Boolean(res.truncated);
      routeReason = `fallback_groq:${res.model}`;
    } catch (groqErr) {
      console.log(JSON.stringify({ event: "groq_fallback_duckai", error: String(groqErr) }));
      try {
        const res = await callDuckAiLLM(cleaned, history, deviceClock, userLanguage, userLocation, searchContext);
        raw = res.text;
        routeReason = `fallback_${res.model}`;
      } catch (duckErr) {
        console.log(JSON.stringify({ event: "all_llm_failed", error: String(duckErr) }));
        if (sources.length && (connectedMode === "news" || connectedMode === "social")) {
          // 2.0.2 faithful fallback: read RSS headlines+snippets as-is with
          // attribution, no invented context, even if every LLM is down.
          const items = sources.slice(0, 6);
          const lines = items.map((s, i) =>
            `${i + 1}. ${s.source || "Sous"}${s.published_at ? " (" + s.published_at + ")" : ""}: ${s.title}.` +
            (s.snippet ? ` ${String(s.snippet).slice(0, 280)}` : " Sous la pa bay plis detay nan rezime a."));
          const brief = "Men tit nouvèl yo, jan sous yo pibliye yo:\n\n" + lines.join("\n\n") +
            "\n\nLyen chak sous anba a. Ki tit ou vle m fouye pi fon?";
          return {
            user_text: cleaned, response: brief,
            tts_text: stripMarkdownForTTS(brief),
            backend: "cloud", badge: "☁️ Cloud", route_reason: "news_rss_fallback",
            fallback_triggered: true, is_report: false,
            sources: sources.map((s) => ({ title:s.title, url:s.url, source:s.source||"", type:s.type||"web", published_at:s.published_at||"", image:s.image||"", snippet:s.snippet||"" })),
            suggestions: ["Li premye tit la an detay", "Ki nouvèl sou Ayiti jodi a?"],
            audio_url: null, audio_base64: null, latency_ms: Date.now() - started,
          };
        }
        return {
          user_text: cleaned,
          response:
            "Mwen se Baz. Kounye a mwen pa gen koneksyon entènèt, men mwen pare pou ede ou depi koneksyon an tounen.",
          tts_text:
            "Mwen se Baz. Kounye a mwen pa gen koneksyon entènèt, men mwen pare pou ede ou depi koneksyon an tounen.",
          backend: "cloud",
          badge: "☁️ Cloud",
          route_reason: "degraded_error",
          fallback_triggered: true,
          is_report: false,
          sources: sources.map((s) => ({ title:s.title, url:s.url, source:s.source||"", type:s.type||"web", published_at:s.published_at||"", image:s.image||"" })),
          suggestions: [],
          audio_url: null,
          audio_base64: null,
          latency_ms: Date.now() - started,
        };
      }
    }
  } // end if(!raw) existing Gemini/Groq/Duck fallback chain

  let extracted = extractSuggestions(raw, userLanguage);
  let displayText = normalizeDisplay(extracted.text);
  const _guard = guardGroundedAnswer(cleaned, displayText, sources);
  if (_guard.guarded) { displayText = _guard.text; routeReason += `:guard_${_guard.guarded}`; }
  if (deepMode && sources.length>=3) {
    const words=displayText.split(/\s+/).filter(Boolean).length;
    const cites=(displayText.match(/\[\d+\]/g)||[]).length;
    if (words<600 || cites<3) {
      try { const more=await callGeminiLLM(
        cleaned+"\n\nElaji atik la: 800-1200 mo, Tit, Rezime, Kontèks, 3-5 seksyon, Sa sous yo di/dezakò, Konklizyon, sitasyon [n]. Pa envante sous.",
        history, env, deviceClock, userLanguage, userLocation, searchContext+"\nDRAFT:\n"+displayText, true, userMemory);
        const ex2=extractSuggestions(more.text,userLanguage); const t2=normalizeDisplay(ex2.text);
        if (t2.split(/\s+/).filter(Boolean).length>words) displayText=t2;
      } catch(e){ console.log(JSON.stringify({event:"deep_expansion_failed",error:String(e)})); }
    }
  }
  // Guarantee a Sources footer inside reports when verified search sources exist
  if (isReport && sources.length && !/##\s*(sous|sources|referans)/i.test(displayText)) {
    const footerLines = sources.map((s, i) => `${i + 1}. [${s.title}](${s.url})`).join("\n");
    displayText = `${displayText}\n\n[[PAGE_BREAK]]\n\n## Sous & Referans\n${footerLines}`;
  }
  if (truncated) displayText += "\n\n_Repons lan long — peze Kontinye pou m kontinye kote m te ye a._";
  const pageCount = displayText.split(/\[\[\s*PAGE_BREAK\s*\]\]/i).filter((p) => p.trim()).length;
  const cleanSources = sources.map((s) => ({ title:s.title, url:s.url, source:s.source||"", type:s.type||"web", published_at:s.published_at||"", image:s.image||"", snippet:s.snippet||"" }));
  const ttsCandidate = isReport
    ? displayText.split(/\[\[\s*PAGE_BREAK\s*\]\]|\n---\n|\n##\s*(?:Sous|Sources|Referans)/i)[0].slice(0, 500)
    : displayText;
  let ttsClean = stripMarkdownForTTS(ttsCandidate);
  if (connectedMode === "news") {
    // 2.0.2: BAZ reads the headline briefing aloud in full: strip URLs,
    // cap at a sentence boundary ~1800 chars so Fatiman can speak it.
    ttsClean = stripMarkdownForTTS(displayText.split(/\n##\s*(?:Sous|Sources|Referans)/i)[0])
      .replace(/https?:\/\/\S+/g, "").replace(/\[\d+\]/g, "").replace(/\s+/g, " ").trim();
    if (ttsClean.length > 1800) {
      const cut = ttsClean.slice(0, 1800);
      ttsClean = cut.slice(0, Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? ")) + 1) +
        " Gen plis tit nan lis la. Ki youn ou vle m fouye pi fon?";
    }
  } else if (deepMode && displayText.length > 600)
    ttsClean = ttsClean.slice(0, 420) + " Ou vle m li tout atik la?";
  return {
    user_text: cleaned,
    response: displayText,
    tts_text: ttsClean,
    tts_text_ascii: foldAccentsForBasicTTS(ttsClean),
    backend: "cloud",
    badge: "☁️ Cloud",
    route_reason: routeReason,
    fallback_triggered: fallbackTriggered,
    is_report: isReport || /^#{1,2}\s+/m.test(displayText),
    research_mode: Boolean(expandSearch) || pageCount > 1,
    page_count: Math.max(1, pageCount),
    expanded_search: Boolean(expandSearch),
    search_query: searchQuery,
    sources: cleanSources,
    truncated,
    suggestions: truncated ? ["Kontinye"] : (isReport ? [] : extracted.suggestions),
    audio_url: null,
    audio_base64: null,
    sampling_rate: null,
    latency_ms: Date.now() - started,
    connected_diag: { intent: connectedMode||"", sources: sources.length,
      source_counts: gatherConnectedSources.lastDiag||"", query: searchQuery },
  };
}

// ---- Master spec: reader, frame-check, directions, BYOK verify, registry ----
const GOOGLE_OAUTH_CLIENT_ID_DEFAULT =
  "752117290965-euuvpel7enbrh5taojkti7kucrr02dfu.apps.googleusercontent.com";
const BAZ_CONNECTORS = [
  { id:"gps_location", name:"Lokalizasyon GPS", category:"device",
    platforms:["android","ios","web","windows","tv"],
    permissions_required:["ACCESS_FINE_LOCATION","ACCESS_COARSE_LOCATION"],
    auth_type:"none", enabled:false, privacy_scope:"session_only_no_log",
    rationale_ht:"BAZ bezwen kote w ye a sèlman pou meteyo, kat ak direksyon. Kowòdone yo rete nan sesyon an, yo pa janm anrejistre sou sèvè a." },
  { id:"camera_vision", name:"Kamera / Vizyon", category:"device",
    platforms:["android","ios","web","windows","tv"],
    permissions_required:["CAMERA"], auth_type:"none", enabled:false,
    privacy_scope:"single_capture_user_initiated",
    rationale_ht:"BAZ bezwen kamera a sèlman lè w chwazi pran yon foto pou OCR, tradiksyon oswa kesyon sou imaj la." },
  { id:"microphone", name:"Mikwo", category:"device",
    platforms:["android","ios","web","windows","tv"],
    permissions_required:["RECORD_AUDIO"], auth_type:"none", enabled:true,
    privacy_scope:"when_in_use_only",
    rationale_ht:"BAZ bezwen mikwo a sèlman lè w ap pale avè l." },
  { id:"google_calendar_tasks", name:"Google Calendar + Tasks", category:"productivity",
    platforms:["android","ios","web","windows"],
    permissions_required:["READ_CALENDAR"], auth_type:"oauth_pkce", enabled:false,
    privacy_scope:"readonly_tokens_on_device",
    rationale_ht:"Konekte Google an lekti sèlman (Calendar + Tasks). Token yo rete sou aparèy ou; BAZ pa janm wè modpas ou." },
  { id:"apple_calendar_reminders", name:"Apple Calendar + Reminders", category:"productivity",
    platforms:["ios"], permissions_required:[], auth_type:"oauth_pkce",
    enabled:false, privacy_scope:"readonly_tokens_on_device",
    rationale_ht:"Plas iOS pou Calendar ak Reminders an lekti sèlman, lè vèsyon iOS la pare." },
  { id:"contacts_readonly", name:"Kontak (lekti sèlman)", category:"device",
    platforms:["android","ios"], permissions_required:["READ_CONTACTS"],
    auth_type:"none", enabled:false, privacy_scope:"on_device_only",
    rationale_ht:"BAZ li kontak yo sèlman sou aparèy la pou l rekonèt non w mansyone; li pa voye yo sou sèvè." },
  { id:"local_files_photos", name:"Fichye ak Foto lokal", category:"media",
    platforms:["android","ios","web","windows","tv"], permissions_required:[],
    auth_type:"none", enabled:false, privacy_scope:"user_picked_files_only",
    rationale_ht:"Ou chwazi fichye oswa foto yo youn pa youn; BAZ pa eskane aparèy ou an silans." },
  { id:"google_drive_photos", name:"Google Drive / Photos", category:"cloud",
    platforms:["android","ios","web","windows"], permissions_required:[],
    auth_type:"oauth_pkce", enabled:false, privacy_scope:"readonly_tokens_on_device",
    rationale_ht:"Koleksyon Drive/Photos an lekti sèlman ak pwòp kont ou; koneksyon an pokò aktive." },
  { id:"icloud_onedrive", name:"iCloud / OneDrive", category:"cloud",
    platforms:["ios","web","windows"], permissions_required:[],
    auth_type:"oauth_pkce", enabled:false, privacy_scope:"readonly_tokens_on_device",
    rationale_ht:"Koleksyon iCloud/OneDrive an lekti sèlman ak pwòp kont ou; koneksyon an pokò aktive." },
  { id:"openrouter_byok", name:"OpenRouter (kle pa w)", category:"cloud",
    platforms:["android","ios","web","windows","tv"], permissions_required:[],
    auth_type:"byok", enabled:false, privacy_scope:"key_on_device_per_request",
    rationale_ht:"Pwòp kle OpenRouter ou rete sou aparèy la epi li voye sèlman ak demann ou yo. BAZ pa janm sèvi ak kle yon lòt moun." },
  { id:"maps_osm", name:"Kat OpenStreetMap", category:"maps",
    platforms:["android","ios","web","windows","tv"], permissions_required:[],
    auth_type:"none", enabled:true, privacy_scope:"session_only_no_log",
    rationale_ht:"Kat, adrès, direksyon ak kote tou pre yo soti nan OpenStreetMap/Nominatim/OSRM/Overpass, gratis." },
];
function _isPrivateHost(host){
  const h = String(host || "").toLowerCase();
  return h === "localhost" || h.endsWith(".local") || h === "::1" ||
    /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^169\.254\./.test(h) ||
    /^0\./.test(h) || /^\[?f[cd]/i.test(h);
}
async function fetchReaderText(rawUrl, fetchFn) {
  const url = cleanUrl(rawUrl);
  if (!url) return { error:"url_invalid", error_ht:"Lyen an pa valid." };
  const host = _hostOf(url);
  if (externalOnlyDomain(url)) return { error:"external_only", external_only:true,
    error_ht:"Sous sosyal sa a louvri deyò BAZ sèlman. Sèvi ak Louvri nan Facebook." };
  if (_isPrivateHost(host)) return { error:"url_private", error_ht:"Adrès prive pa otorize." };
  const doFetch = fetchFn || ((u, i) => _fetchTimeout(u, i, 8000));
  let resp;
  try {
    resp = await doFetch(url, { headers:{ "User-Agent": BAZ_OSM_USER_AGENT,
      "Accept":"text/html,application/xhtml+xml" }, redirect:"follow" });
  } catch { return { error:"reader_fetch_failed",
    error_ht:"M pa ka li atik la kounye a. Eseye Louvri deyò." }; }
  if (!resp.ok) return { error:`reader_http_${resp.status}`,
    error_ht:"Sous la pa reponn kounye a. Eseye Louvri deyò." };
  const finalUrl = cleanUrl(resp.url || url) || url;
  if (_isPrivateHost(_hostOf(finalUrl)))
    return { error:"url_private", error_ht:"Adrès prive pa otorize." };
  const html = (await resp.text()).slice(0, 400000);
  const title = _xmlDecode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ").replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|li|article|section)>/gi, "\n");
  const paragraphs = body.split("\n").map(x => _xmlDecode(x))
    .filter(x => x.length >= 40).slice(0, 40);
  const text = paragraphs.join("\n\n").slice(0, 12000);
  if (!text) return { error:"reader_empty",
    error_ht:"M pa jwenn tèks atik la nan paj la. Eseye Louvri deyò." };
  return { url: finalUrl, title, text, source: host,
    frame_blocked: frameBlockedDomain(finalUrl) };
}
async function checkFrameable(rawUrl, fetchFn) {
  const url = cleanUrl(rawUrl);
  if (!url) return { url:"", frameable:false, reason:"url_invalid" };
  if (externalOnlyDomain(url))
    return { url, frameable:false, external_only:true, reason:"external_only_social" };
  if (frameBlockedDomain(url))
    return { url, frameable:false, reason:"blocked_domain_known" };
  const doFetch = fetchFn || ((u, i) => _fetchTimeout(u, i, 6000));
  try {
    const resp = await doFetch(url, { method:"GET", redirect:"follow",
      headers:{ "User-Agent": BAZ_OSM_USER_AGENT } });
    const xfo = String(resp.headers.get("x-frame-options") || "").toLowerCase();
    const csp = String(resp.headers.get("content-security-policy") || "").toLowerCase();
    if (/deny|sameorigin/.test(xfo))
      return { url, frameable:false, reason:"x_frame_options", x_frame_options:xfo };
    const fa = csp.match(/frame-ancestors\s+([^;]+)/);
    if (fa && !/(^|\s)\*(\s|$)/.test(fa[1]))
      return { url, frameable:false, reason:"csp_frame_ancestors",
        frame_ancestors: fa[1].trim() };
    return { url, frameable:true, reason:"no_blocking_header" };
  } catch { return { url, frameable:false, reason:"check_failed" }; }
}
const LOCAL_POLICY_HINTS = {
  location_storage: "session_only_no_log",
  opt_in_required: true,
  keyless_fallbacks: ["nominatim", "osrm", "overpass", "open-meteo", "photon"],
  optional_key_hooks: ["TAVILY_API_KEY", "EXA_API_KEY", "BRIGHTDATA_API_KEY", "OPENROUTESERVICE_API_KEY"],
};
const _fallbackCooldownMem = new Map();
async function _reverseGeoSafe(lat, lon) {
  try {
    const r = await _fetchTimeout(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=12`,
      { headers: { "User-Agent": BAZ_OSM_USER_AGENT } },
      5000
    );
    if (!r.ok) return null;
    const j = await r.json();
    return {
      display_name: j.display_name || "",
      city: j.address?.city || j.address?.town || j.address?.village || j.address?.suburb || "",
      state: j.address?.state || "",
      country: j.address?.country || "",
      country_code: (j.address?.country_code || "").toUpperCase(),
    };
  } catch {
    return null;
  }
}
async function runWithFallback(routes, env, opts = {}) {
  const ns = opts.namespace || "default";
  const cooldownSec = Math.max(15, Number(opts.cooldownSec || 60));
  const kv = env && env.SEARCH_CACHE_KV ? env.SEARCH_CACHE_KV : null;
  const attempts = [];
  const now = Date.now();
  for (const route of routes || []) {
    const key = `cb:${ns}:${route.name}`;
    let cooling = false;
    const memUntil = _fallbackCooldownMem.get(key) || 0;
    if (now < memUntil) cooling = true;
    else if (kv) {
      try {
        const raw = await kv.get(key);
        if (raw && now < Number(raw)) cooling = true;
      } catch {}
    }
    if (cooling) {
      attempts.push({ name: route.name, skipped: "cooldown" });
      continue;
    }
    const t0 = Date.now();
    try {
      const value = await route.fn();
      attempts.push({ name: route.name, ok: true, ms: Date.now() - t0 });
      return { ok: true, provider: route.name, value, attempts };
    } catch (e) {
      const until = Date.now() + cooldownSec * 1000;
      _fallbackCooldownMem.set(key, until);
      if (kv) {
        try { await kv.put(key, String(until), { expirationTtl: cooldownSec + 10 }); } catch {}
      }
      attempts.push({ name: route.name, ok: false, error: String(e?.message || e).slice(0, 120), ms: Date.now() - t0 });
    }
  }
  return { ok: false, provider: null, value: null, attempts };
}
async function fetchDirectionsOSRM(opts, fetchFn) {
  const profile = ["driving","walking","cycling"].includes(opts?.profile)
    ? opts.profile : "driving";
  const resolve = async (v) => {
    if (v && typeof v === "object" && _validCoords(Number(v.lat), Number(v.lon)))
      return { lat:Number(v.lat), lon:Number(v.lon), label:"Kote chwazi" };
    const q = String(v || "").trim();
    if (!q) return null;
    const g = await geocodeNominatimForward(q, 1);
    const r = (g.results || [])[0];
    return r ? { lat:Number(r.lat), lon:Number(r.lon), label:r.display_name || q } : null;
  };
  const from = await resolve(opts?.from), to = await resolve(opts?.to);
  if (!from || !to) return { error:"directions_place_not_found",
    error_ht:"M pa jwenn youn nan kote yo. Verifye adrès yo epi eseye ankò." };
  // Session-only coordinates: used for this route call, never logged/stored.
  const coordStr = `${from.lon},${from.lat};${to.lon},${to.lat}`;
  const url = `https://router.project-osrm.org/route/v1/${profile}/${coordStr}` +
    "?overview=false&steps=true&annotations=false";
  const doFetch = fetchFn || ((u, i) => _fetchTimeout(u, i, 8000));
  let resp;
  try { resp = await doFetch(url, { headers:{ "User-Agent": BAZ_OSM_USER_AGENT } }); }
  catch { return { error:"directions_failed",
    error_ht:"M pa ka kalkile direksyon yo kounye a. Eseye ankò." }; }
  if (!resp.ok) return { error:`directions_http_${resp.status}`,
    error_ht:"M pa ka kalkile direksyon yo kounye a. Eseye ankò." };
  const data = await resp.json();
  const route = (data.routes || [])[0];
  if (!route) return { error:"directions_no_route",
    error_ht:"Pa gen wout OSRM jwenn ant de kote sa yo." };
  const steps = ((route.legs || [])[0]?.steps || []).slice(0, 30).map(st => ({
    instruction: `${st.maneuver?.type || ""} ${st.maneuver?.modifier || ""}`.trim(),
    name: st.name || "", distance_m: Math.round(st.distance || 0),
    duration_s: Math.round(st.duration || 0) }));
  return { profile, from_label: from.label, to_label: to.label,
    distance_m: Math.round(route.distance || 0),
    duration_s: Math.round(route.duration || 0), steps,
    source:"OSRM / OpenStreetMap", attribution: OSM_ATTRIBUTION,
    osm_url: `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${from.lat}%2C${from.lon}%3B${to.lat}%2C${to.lon}` };
}
async function verifyOpenRouterKey(userKey, fetchFn) {
  const key = String(userKey || "").trim();
  if (!_orKeyOk(key)) return { valid:false, status:"invalid_format",
    message_ht:"Kle a pa valid (li dwe kòmanse ak sk-or-)." };
  const doFetch = fetchFn || ((u, i) => _fetchTimeout(u, i, 8000));
  let resp;
  try {
    resp = await doFetch("https://openrouter.ai/api/v1/auth/key", {
      headers:{ Authorization:`Bearer ${key}` } });
  } catch { return { valid:false, status:"network_error",
    message_ht:"M pa ka verifye kle a kounye a — verifye koneksyon w." }; }
  if (resp.status === 401 || resp.status === 403)
    return { valid:false, status:"rejected",
      message_ht:"OpenRouter refize kle sa a. Verifye kle a epi eseye ankò." };
  if (!resp.ok) return { valid:false, status:`http_${resp.status}`,
    message_ht:"Verifikasyon kle a echwe kounye a. Eseye ankò talè." };
  const data = await resp.json().catch(() => ({}));
  const d = data.data || {};
  return { valid:true, status:"verified", message_ht:"Konekte · Kle valid",
    label: d.label || "", usage: d.usage ?? null,
    limit: d.limit ?? null, is_free_tier: Boolean(d.is_free_tier) };
}
export const __bazMaster = { connectors: BAZ_CONNECTORS,
  googleClientIdDefault: GOOGLE_OAUTH_CLIENT_ID_DEFAULT,
  fetchReaderText, checkFrameable, fetchDirectionsOSRM, verifyOpenRouterKey,
  isPrivateHost: _isPrivateHost };

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(Promise.all([_orSyncRegistry(env),_orSpeechModels(env,"speech"),_orSpeechModels(env,"transcription")])
      .catch(e=>console.log(JSON.stringify(
      { event:"openrouter_registry_sync_failed", error:String(e).slice(0,160) }))));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (pathname === "/health") {
      const groqConfigured = Boolean((env.GROQ_API_KEY || "").trim());
      const geminiConfigured = Boolean((env.GOOGLE_API_KEY || env.GEMINI_API_KEY || "").trim());
      const ttsSpaceUrl = String(env.TTS_SPACE_URL || "").trim().replace(/\/+$/, "");
      const models = getModelCandidates(env);
      return json({
        status: "ok",
        runtime: "cloudflare-workers",
        mode: env.CREOLE_MODE || "cloud_first",
        zero_cost: true,
        cloud_available: groqConfigured || geminiConfigured,
        cloud_status: groqConfigured || geminiConfigured ? "cloud_ready" : "missing_cloud_api_key",
        groq_configured: groqConfigured,
        gemini_configured: geminiConfigured,
        openrouter_byok: true, openrouter_free_only: true,
        server_tts: Boolean(ttsSpaceUrl),
        tts_server_url: ttsSpaceUrl,
        tts_proxy_url: `${url.origin}/api/tts`,
        asr_provider: groqConfigured ? "groq" : "browser",
        asr_active: groqConfigured ? "groq" : "unavailable",
        models: {
          asr_cloud: models.asr[0],
          llm_groq: models.groq[0],
          llm_cloud: models.gemini[0],
          gemini_candidates: models.gemini,
          groq_candidates: models.groq,
          asr_candidates: models.asr,
          duckai_model: models.duckai,
        },
      });
    }

    if (pathname === "/api/models/openrouter" && request.method === "GET") {
      const task = url.searchParams.get("task") || "general";
      const catalog = await _orFreeCatalog(env);
      return json({ provider: "openrouter", zero_cost: true, byok_required: true,
        note: "Free models need your own OpenRouter key; limits 20/min, 50/day (1000/day after $10 lifetime credits). BAZ never uses a shared key.",
        catalog_updated_at: new Date(catalog.at).toISOString(),
        task, pool:_orPoolFor(task,task), registry:_orBuildRegistry(catalog.models, catalog.at),
        models: _orRank(catalog.models, task, task).slice(0, 12) });
    }
    if (pathname === "/api/config" && request.method === "GET") {
      const ttsSpaceUrl = String(env.TTS_SPACE_URL || "").trim().replace(/\/+$/, "");
      const ttsCandidates = [
        ttsSpaceUrl,
        ...String(env.TTS_BACKUP_URLS || "")
          .split(",")
          .map((u) => u.trim().replace(/\/+$/, ""))
          .filter((u) => /^https?:\/\//i.test(u)),
      ].filter(Boolean);
      const models = getModelCandidates(env);
      return new Response(
        JSON.stringify({
          version: CURRENT_APP_VERSION,
          version_code: CURRENT_APP_VERSION_CODE,
          zero_cost: true,
          auto_upgrade: true,
          tts_mode: "auto_best",
          tts_server_url: ttsCandidates[0] || "",
          tts_candidates: ttsCandidates,
          tts_proxy_url: `${url.origin}/api/tts`,
          offline_tts: {
            best_server_model: "jsbeaudry/Fatiman-TTS-v2",
            best_server_updated: "2026-12-25",
            best_server_size_mb: 1470,
            best_ondevice_model: "jsbeaudry/Fatiman-TTS-v2-onnx",
            best_ondevice_size_mb: 232,
            voices: ["female1", "female2", "female3", "female4", "female5", "female6", "man1", "man2", "man3"],
            gated: false,
          },
          models: {
            gemini_primary: models.gemini[0],
            gemini_candidates: models.gemini,
            groq_primary: models.groq[0],
            groq_candidates: models.groq,
            asr_primary: models.asr[0],
            asr_candidates: models.asr,
            duckai_fallback: models.duckai,
          },
          provider_priority: {
            llm: ["groq", "gemini", "openrouter_byok", "duckai"],
            stt: ["groq", "local_whisper", "browser"],
            tts: ["server_tts", "fish_audio_byok", "fatiman_onnx_offline"],
            search: ["tavily", "exa", "brightdata", "rss_local", "searxng_public"],
            routing: ["openrouteservice", "osrm"],
          },
          rss_feeds: HAITIAN_SOURCES
            .filter((s) => s.mode === "rss" && s.feed)
            .map((s) => ({ name: s.name, domain: s.domain, feed: s.feed, tier: s.tier || 2, lang: s.lang || "ht", enabled: true })),
          feature_flags: {
            news_auto_translate: true,
            news_full_reader: true,
            sports_upcoming_schedule: true,
            local_maps_geo_links: true,
            remote_config_enabled: true,
            profile_sync_scaffold: true,
            zero_cost_guard: true,
          },
          updated_at: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
            ...CORS_HEADERS,
          },
        }
      );
    }

    const LATEST_APK_URL =
      "https://drive.google.com/file/d/1vDUpD45_jFZ_aRdOoZdub8EX7N13J2Ki/view";

    if (
      (pathname === "/download/android" || pathname === "/downloads/baz-v1.5.0.apk") &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      if (env.ASSETS) {
        const apkResp = await env.ASSETS.fetch(
          new Request(new URL("/downloads/baz-v1.5.0.apk", request.url).toString(), { method: request.method })
        );
        if (apkResp.ok) {
          const headers = new Headers(apkResp.headers);
          headers.set("Content-Type", "application/vnd.android.package-archive");
          headers.set("Content-Disposition", 'attachment; filename="baz-v1.5.0.apk"');
          headers.set("Cache-Control", "no-store, max-age=0");
          headers.set("Access-Control-Allow-Origin", "*");
          return new Response(request.method === "HEAD" ? null : apkResp.body, {
            status: 200,
            headers,
          });
        }
      }
      return Response.redirect(LATEST_APK_URL, 302);
    }

    if ((pathname === "/api/app-version" || pathname === "/app-version") && request.method === "GET") {
      const payload = {
        latest_version: CURRENT_APP_VERSION,
        version_code: CURRENT_APP_VERSION_CODE,
        apk_url: LATEST_APK_URL,
        download_url: LATEST_APK_URL,
        force_update: false,
        notes: "BAZ v2.5.5: Foreground-only mic & wake release (other apps get full mic access immediately in background), keep-screen-on while active/speaking, uninterrupted multi-sentence TTS playback, extended 1.8s STT silence window for longer utterances. Keeps approved Variant 2 icon.",
        notes_ht: "BAZ v2.5.5: Mikwo ak wake word kanpe otomatikman lè BAZ nan background (lòt app yo ka sèvi ak mikwo a), ekran an rete limen lè BAZ aktif oswa ap pale, lekti TTS san entèripsyon, plis tan pou pale fraz long (1.8s).",
        updated_at: "2026-12-30",
      };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store, max-age=0",
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname === "/api/geocode" && request.method === "GET") {
      const q = (url.searchParams.get("q") || "").trim();
      const latRaw = url.searchParams.get("lat");
      const lonRaw = url.searchParams.get("lon");
      const useCensus = url.searchParams.get("census") === "1";
      const limit = url.searchParams.get("limit") || "5";

      let payload;
      if (useCensus && q) {
        payload = await geocodeCensusAddress(q);
      } else if (latRaw !== null && lonRaw !== null) {
        const lat = Number(latRaw);
        const lon = Number(lonRaw);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return json({ error: "Invalid lat/lon coordinates", error_ht: "Kowòdone lat/lon yo pa valid." }, 400);
        }
        payload = await geocodeNominatimReverseDetailed(lat, lon);
      } else if (q) {
        payload = await geocodeNominatimForward(q, limit);
      } else {
        return json({
          error: "Provide ?q=address or ?lat=...&lon=... (add &census=1 for U.S. Census Geocoder)",
          error_ht: "Tanpri bay ?q=adrès oubyen ?lat=...&lon=...",
        }, 400);
      }
      return new Response(JSON.stringify(payload), {
        status: payload.error ? 502 : 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          // Coordinate (reverse) lookups are session GPS: never cached.
          "Cache-Control": (payload.error || (latRaw !== null && lonRaw !== null))
            ? "no-store" : "public, max-age=3600",
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname === "/api/places" && (request.method === "GET" || request.method === "POST")) {
      let lat, lon, amenity, radius;
      if (request.method === "POST") {
        let body = {};
        try { body = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
        lat = Number(body.lat);
        lon = Number(body.lon);
        amenity = body.amenity || "place_of_worship";
        radius = body.radius || 5000;
      } else {
        lat = Number(url.searchParams.get("lat"));
        lon = Number(url.searchParams.get("lon"));
        amenity = url.searchParams.get("amenity") || "place_of_worship";
        radius = url.searchParams.get("radius") || 5000;
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return json({ error: "Valid lat and lon are required", error_ht: "Fòk ou bay lat ak lon ki valid." }, 400);
      }
      const payload = await fetchOverpassPlaces({ lat, lon, amenity, radius, env });
      const status = payload.supported_amenities ? 400 : (payload.error ? 502 : 200);
      return new Response(JSON.stringify(payload), {
        status,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store", // places are coordinate-scoped session GPS
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname === "/api/census" && request.method === "GET") {
      const zip = (url.searchParams.get("zip") || "").trim();
      const state = (url.searchParams.get("state") || "").trim();
      const place = (url.searchParams.get("place") || "").trim();
      const includeLang = url.searchParams.get("lang") === "1";
      const payload = await fetchCensusACS({ zip, state, place, includeLang, env });
      return new Response(JSON.stringify(payload), {
        status: payload.error ? 502 : 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": payload.error ? "no-store" : "public, max-age=86400",
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname === "/api/connectors" && request.method === "GET") {
      return json({
        version: CURRENT_APP_VERSION,
        oauth_configured: true,
        // Public identifier only (PKCE, no client secret exists). Tokens
        // stay on the user device; the Worker never sees them.
        google_oauth_client_id: (env.GOOGLE_OAUTH_CLIENT_ID || "").trim() ||
          GOOGLE_OAUTH_CLIENT_ID_DEFAULT,
        google_oauth_redirect_uri: "com.baz.creole:/oauth2redirect",
        connectors: BAZ_CONNECTORS,
        google_oauth_flow: "authorization_code_pkce_s256_per_user_on_device",
        google_oauth_scopes: {
          calendar_read: "https://www.googleapis.com/auth/calendar.readonly",
          tasks_read: "https://www.googleapis.com/auth/tasks.readonly",
          calendar_write_incremental: "https://www.googleapis.com/auth/calendar.events",
          tasks_write_incremental: "https://www.googleapis.com/auth/tasks",
        },
        productivity: ["google_workspace", "notion", "slack", "discord", "microsoft_365", "zapier_make"],
        smarthome: ["home_assistant", "google_home", "apple_homekit", "amazon_alexa", "philips_hue", "ifttt"],
      });
    }

    if (pathname === "/api/connectors/webhook" && request.method === "POST") {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      const rawUrl = String(body?.webhook_url || "").trim();
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return json({ error: "URL konektè a pa valid." }, 400);
      }
      if (parsed.protocol !== "https:") {
        return json({ error: "Sèlman URL HTTPS yo otorize." }, 400);
      }
      const host = parsed.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "::1" ||
        host.endsWith(".local") ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      ) {
        return json({ error: "Adrès lokal/prive pa otorize nan sèvè a." }, 400);
      }
      try {
        const upstream = await fetch(parsed.toString(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body?.payload || { text: "Tès depi BAZ v1.4.0!" }),
        });
        return json({
          ok: upstream.ok,
          status: upstream.status,
          connector_id: String(body?.connector_id || "webhook"),
        }, upstream.ok ? 200 : 502);
      } catch (err) {
        return json({ error: `Erè koneksyon webhook: ${err.message || err}` }, 502);
      }
    }

    if (pathname === "/api/feedback" && request.method === "POST") {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      console.log(
        JSON.stringify({
          event: "user_feedback",
          app_version: String(body?.app_version || CURRENT_APP_VERSION),
          rating: body?.rating ?? null,
          category: String(body?.category || "general").slice(0, 64),
          comment: String(body?.comment || "").slice(0, 1000),
          user_text: String(body?.user_text || "").slice(0, 500),
          bot_reply: String(body?.bot_reply || "").slice(0, 500),
        })
      );
      return json({
        status: "received",
        received_at: new Date().toISOString(),
      });
    }




    // BAZ 2.0.0 integrations registry: zero-cost links/servers/APIs, honest status.
    if (pathname === "/api/integrations" && request.method === "GET") {
      return json({
        version: "2.5.5",
        source_limits: SOURCE_LIMITS,
        integrations: [
          { id:"news", name:"Nouvèl sou Ayiti", kind:"rss+api", status:"live", sources:["AlterPresse","HaitiLibre","VOA Kreyòl","Le Nouvelliste/Juno7/Vant Bèf Info/RHINews/Rezo Nodwes/Haitian Times/L'union Suite RSS","UN News Americas","GDELT domain search","Google News RSS"], endpoint:"/api/discovery" },
          { id:"search", name:"Rechèch", kind:"api", status:"live", sources:["DuckDuckGo Instant (not web search)","GDELT","Wikimedia","Mastodon hashtag/HN","Crossref/OpenAlex deep"], endpoint:"/api/search" },
          { id:"research", name:"Rechèch pwofon", kind:"api", status:"live", endpoint:"/api/research" },
          { id:"weather", name:"Meteyo", kind:"api", status:"live", sources:["Open-Meteo forecast+geocoding (gratis, san kle)"], endpoint:"/api/weather", link:"https://open-meteo.com" },
          { id:"sports", name:"Espò / Eskò", kind:"api+rss", status:"live", sources:["ESPN scoreboard (gratis, san kle, best-effort)","HaitiLibre/Grenadye RSS"], endpoint:"/api/sports" },
          { id:"maps", name:"Kat / Direksyon", kind:"api+intent", status:"live", sources:["OpenStreetMap Nominatim/Overpass"], endpoint:"/api/places", link:"https://www.openstreetmap.org" },
          { id:"geocode", name:"Kote m ye", kind:"api", status:"live", endpoint:"/api/geocode" },
          { id:"video", name:"Videyo / Mizik", kind:"link", status:"live", sources:["YouTube","SoundCloud"], link:"https://www.youtube.com" },
          { id:"translate", name:"Tradiksyon", kind:"link", status:"link-only", note:"Lyen ofisyèl sèlman; pa gen kle API peye san apwobasyon Fred.", link:"https://translate.google.com/?sl=auto&tl=ht" },
          { id:"stt", name:"Vwa -> Tèks", kind:"device+api", status:"live", sources:["Android ht-HT cloud/on-device","Groq whisper-large-v3-turbo ht"] },
          { id:"tts", name:"Tèks -> Vwa Fatiman", kind:"on-device", status:"live", note:"Offline natif; pa janm fr-HT an silans." },
          { id:"device", name:"Asistan aparèy", kind:"android-intents", status:"consent", note:"Louvri aplikasyon, flach, volim, alam, kat, rele/mesaj konpoze sèlman. Android pa pèmèt BAZ voye SMS/rele otomatikman san pèmisyon espesyal." },
          { id:"gazettes", name:"Sous ofisyèl / Gazèt", kind:"link+api", status:"live", sources:["Le Moniteur Ayiti","US Federal Register API","France Legifrance/Journal officiel","Canada Gazette","BRH/IHSI/MSPP/MENFP/PNH","UN/WHO/CARICOM/OAS"], note:"Tier1 ofisyèl, Tier2 nouvèl, Tier3 opinyon/sosyal make OPINYON." },
          { id:"feedback", name:"Aprantisaj / Feedback", kind:"local-first", status:"live", endpoint:"/api/feedback", note:"Sou aparèy la an premye; voye sèlman si itilizatè aktive." }
        ]
      });
    }
    if (pathname === "/api/reader" && request.method === "GET") {
      const payload = await fetchReaderText(url.searchParams.get("url") || "");
      return json(payload, payload.error ? 502 : 200);
    }
    if (pathname === "/api/frame-check" && request.method === "GET") {
      return json(await checkFrameable(url.searchParams.get("url") || ""));
    }
    if (pathname === "/api/directions" && request.method === "POST") {
      let body = {}; try { body = await request.json(); } catch {}
      const payload = await fetchDirectionsOSRM(body || {});
      const resp = json(payload, payload.error ? 502 : 200);
      resp.headers.set("Cache-Control", "no-store");
      return resp;
    }
    if (pathname === "/api/local/context" && (request.method === "GET" || request.method === "POST")) {
      let body = {}; try { if (request.method === "POST") body = await request.json(); } catch {}
      const lat = Number(body.lat ?? url.searchParams.get("lat"));
      const lon = Number(body.lon ?? url.searchParams.get("lon"));
      const city = String(body.city || url.searchParams.get("city") || "").trim();
      const hasCoords = Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0);
      const place = hasCoords ? await _reverseGeoSafe(lat, lon) : (city ? { display_name: city } : null);
      const weather = (hasCoords || city) ? await fetchWeatherFree({ city, lat: hasCoords ? lat : undefined, lon: hasCoords ? lon : undefined }).catch(() => null) : null;
      return json({
        ok: true,
        coords: hasCoords ? { lat, lon } : null,
        place,
        weather,
        policy_hints: LOCAL_POLICY_HINTS,
        providers_configured: {
          tavily: Boolean(String(env.TAVILY_API_KEY || "").trim()),
          exa: Boolean(String(env.EXA_API_KEY || "").trim()),
          brightdata: Boolean(String(env.BRIGHTDATA_API_KEY || "").trim()),
          openrouteservice: Boolean(String(env.OPENROUTESERVICE_API_KEY || "").trim()),
        },
      });
    }
    if (pathname === "/api/local/places" && (request.method === "GET" || request.method === "POST")) {
      let body = {}; try { if (request.method === "POST") body = await request.json(); } catch {}
      const lat = Number(body.lat ?? url.searchParams.get("lat"));
      const lon = Number(body.lon ?? url.searchParams.get("lon"));
      const amenity = String(body.amenity || url.searchParams.get("amenity") || "restaurant").replace(/[^a-z_]/gi, "").toLowerCase() || "restaurant";
      const radius = Math.max(200, Math.min(10000, Number(body.radius || url.searchParams.get("radius") || 2500)));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) {
        return json({ error: "valid lat/lon required", places: [] }, 400);
      }
      const ovQuery = `[out:json][timeout:10];(node["amenity"="${amenity}"](around:${radius},${lat},${lon});way["amenity"="${amenity}"](around:${radius},${lat},${lon}););out center 15;`;
      const mirrors = [
        "https://overpass-api.de/api/interpreter",
        "https://lz4.overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
      ];
      const out = await runWithFallback(
        mirrors.map((m, idx) => ({
          name: `overpass_${idx}`,
          fn: async () => {
            const r = await _fetchTimeout(m, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": BAZ_OSM_USER_AGENT },
              body: `data=${encodeURIComponent(ovQuery)}`,
            }, 9000);
            if (!r.ok) throw new Error(`overpass HTTP ${r.status}`);
            const j = await r.json();
            return (j.elements || []).map(el => {
              const pLat = el.lat ?? el.center?.lat ?? null;
              const pLon = el.lon ?? el.center?.lon ?? null;
              const pName = el.tags?.name || el.tags?.brand || amenity;
              const addr = [el.tags?.["addr:housenumber"], el.tags?.["addr:street"], el.tags?.["addr:city"]].filter(Boolean).join(" ");
              const qStr = addr ? `${pName}, ${addr}` : (pLat != null && pLon != null ? `${pLat},${pLon}` : pName);
              const mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(qStr)}`;
              const geoUrl = (pLat != null && pLon != null)
                ? `geo:${pLat},${pLon}?q=${encodeURIComponent(addr ? `${pName} ${addr}` : pName)}`
                : `geo:0,0?q=${encodeURIComponent(qStr)}`;
              const info = [el.tags?.cuisine, el.tags?.opening_hours, el.tags?.phone].filter(Boolean).join(" · ");
              return {
                id: el.id,
                name: pName,
                amenity: el.tags?.amenity || amenity,
                category: el.tags?.cuisine || el.tags?.amenity || amenity,
                info,
                lat: pLat,
                lon: pLon,
                address: addr,
                maps_url: mapsUrl,
                geo_url: geoUrl,
              };
            });
          },
        })),
        env,
        { namespace: "overpass", cooldownSec: 90 }
      );
      return json({
        ok: Boolean(out.ok),
        provider: out.provider || null,
        attribution: "© OpenStreetMap contributors",
        places: out.value || [],
        attempts: out.attempts,
      });
    }
    if (pathname === "/api/local/autocomplete" && (request.method === "GET" || request.method === "POST")) {
      let body = {}; try { if (request.method === "POST") body = await request.json(); } catch {}
      const q = String(body.q || body.query || url.searchParams.get("q") || "").trim();
      if (q.length < 2) return json({ ok: true, results: [], nominatim_submit_only: true });
      const out = await runWithFallback([
        {
          name: "open_meteo_geo",
          fn: async () => {
            const r = await _fetchTimeout(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=fr&format=json`, {}, 5000);
            if (!r.ok) throw new Error(`open-meteo HTTP ${r.status}`);
            const j = await r.json();
            return (j.results || []).map(x => ({
              label: [x.name, x.admin1, x.country].filter(Boolean).join(", "),
              lat: x.latitude, lon: x.longitude, source: "open-meteo",
            }));
          },
        },
        {
          name: "photon_osm",
          fn: async () => {
            const r = await _fetchTimeout(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6`, {}, 5000);
            if (!r.ok) throw new Error(`photon HTTP ${r.status}`);
            const j = await r.json();
            return (j.features || []).map(f => ({
              label: [f.properties?.name, f.properties?.city, f.properties?.state, f.properties?.country].filter(Boolean).join(", "),
              lat: f.geometry?.coordinates?.[1] ?? null,
              lon: f.geometry?.coordinates?.[0] ?? null,
              source: "photon",
            }));
          },
        },
      ], env, { namespace: "autocomplete", cooldownSec: 60 });
      return json({
        ok: Boolean(out.ok),
        provider: out.provider || null,
        nominatim_submit_only: true,
        results: out.value || [],
        attempts: out.attempts,
      });
    }
    if (pathname === "/api/openrouter/verify" && request.method === "POST") {
      // BYOK verify: key arrives per-request in the header, is forwarded
      // once to OpenRouter auth/key, never stored or logged.
      const payload = await verifyOpenRouterKey(
        request.headers.get("x-baz-openrouter-key") || "");
      return json(payload, payload.valid ? 200 : 401);
    }
    if (pathname === "/api/weather" && (request.method === "POST" || request.method === "GET")) {
      let body = {}; try { body = await request.json(); } catch {}
      const u = new URL(request.url);
      const w = await fetchWeatherFree({city:body.city||u.searchParams.get("city")||body.user_location||"",
        lat:body.lat||u.searchParams.get("lat"), lon:body.lon||u.searchParams.get("lon")});
      return json(w || { error:"meteyo pa disponib kounye a" }, !w?502:(w.needs_location?400:200));
    }
    if (pathname === "/api/sports" && (request.method === "POST" || request.method === "GET")) {
      let body = {}; try { body = await request.json(); } catch {}
      return json(await fetchSportsFree({leagues:body.leagues,teams:body.teams}));
    }
    if (pathname === "/api/discovery" && (request.method === "POST" || request.method === "GET")) {
      let body = {}; try { body = await request.json(); } catch {}
      try { return json(await buildDiscovery(body || {})); }
      catch { return json({ cards: [], counts: { returned: 0 }, wikipedia: 0,
        generated_at: new Date().toISOString(), note: "Pa gen nouvo ki vo lapenn kounye a." }); }
    }


    if (pathname === "/api/search" && request.method === "POST") {
      let body = {}; try { body = await request.json(); } catch {}
      // 2.5.14 contract: client sends {query,tab}; worker accepts
      // {q} defensively and reports the mismatch in diag.
      const { query, tab, param_mismatch } = _normSearchBody(body);
      if (!query) return json({ error: "query required" }, 400);
      const t0 = Date.now();
      const mode = tab === "nouvel" ? "news" : tab === "tandans" ? "social" : "deep";
      const produce = async () => {
        const [connected, ddg] = await Promise.all([
          gatherConnectedSources(query, mode, body.user_location || "",
            { region: body.region, city: body.city, topics: body.topics, fast: true }).catch(() => []),
          searchWebZeroCost(query, false).catch(() => []),
        ]);
        const seen = new Set(), all = [];
        for (const s of [...connected, ...ddg.map((d) => ({ ...d, type: "web", source: "DuckDuckGo" }))]) {
          if (!s || !/^https?:\/\//i.test(s.url || "")) continue;
          const k = s.url.split("#")[0].toLowerCase(); if (seen.has(k)) continue; seen.add(k);
          all.push({ title: String(s.title || query).slice(0, 140), url: s.url,
            snippet: String(s.snippet || "").slice(0, 320), source: s.source || "",
            type: s.type || "web", image: s.image || "", published_at: s.published_at || "",
            source_label: s.source_label || s.source || "", source_tier: s.source_tier || 0,
            rumor_label: s.rumor_label || "" });
        }
        const byTab = {
          tout: all,
          imaj: all.filter((s) => s.image || s.type === "image"),
          videyo: all.filter((s) => s.type === "video" || /youtube\.com/.test(s.url)),
          sit: all.filter((s) => ["web", "context", "seo"].includes(s.type)),
          nouvel: all.filter((s) => ["local", "regional", "news"].includes(s.type)),
          tandans: all.filter((s) => s.type === "social"),
        };
        return { results: (byTab[tab] || all).slice(0, 24),
          metrics: gatherConnectedSources.lastMetrics || {} };
      };
      const host = new URL(request.url).hostname;
      const cached = await _cachedSearch(_searchCacheKey(query, tab, body), produce,
        Date.now(), ctx, { kv: env.SEARCH_CACHE_KV || null,
          edgeEnabled: !host.endsWith(".workers.dev") });
      const m = cached.value.metrics || {};
      return json({ query, tab, results: cached.value.results,
        diag: { search_ms: Date.now() - t0,
          upstream_count: (m.upstream || 0) + (cached.cache_hit ? 0 : 2),
          jobs: m.jobs || 0, completed: m.completed || 0,
          timed_out: m.timed_out || 0, partial: !!m.partial,
          cache_hit: cached.cache_hit, cache_stale: cached.cache_stale,
          cache_layer: cached.cache_layer || "miss",
          cache_source: cached.cache_layer || "miss",
          kv_bound: !!env.SEARCH_CACHE_KV, kv_gets: _kvStats.gets,
          kv_get_hits: _kvStats.getHits, kv_puts: _kvStats.puts,
          kv_put_errors: _kvStats.putErrors, kv_get_errors: _kvStats.getErrors,
          kv_skipped_empty: _kvStats.skippedEmpty,
          kv_skipped_thin: _kvStats.skippedThin, kv_last_error: _kvStats.lastError,
          edge_cache_host: host.endsWith(".workers.dev")
            ? "workers.dev-inert" : "custom-domain",
          edge_puts: _edgeStats.puts, edge_put_errors: _edgeStats.putErrors,
          edge_get_hits: _edgeStats.getHits, edge_last_error: _edgeStats.lastError,
          gdelt_waits: _gdeltStats.waits, gdelt_wait_ms: _gdeltStats.waitMs,
          param_mismatch },
        providers: ["Faces of Haiti (sous priyorite, GDELT domain, pa scrape)", "AlterPresse/HaitiLibre/VOA/Le Nouvelliste/Juno7/Vant Bèf Info/RHINews/Rezo/Haitian Times/L'union Suite (RSS dirèk)", "UN News Americas/France24/DW/RFI (RSS monn)", "GDELT (gratis, site GDELT)", "DuckDuckGo Instant (pa rechèch web)", "Wikimedia Commons", "Mastodon/HN (rimè/sosyal etikete)", "Crossref/OpenAlex (rechèch pwofon)"],
        sponsor: { enabled: false, note: "Sponsor slot reserved, disabled; no pay-to-rank." },
        generated_at: new Date().toISOString() });
    }
    if (pathname === "/api/research" && request.method === "POST") {
      let body = {}; try { body = await request.json(); } catch {}
      const query = String(body.query || body.message || "").trim();
      const mode = ["news","social","deep","media","web"].includes(body.mode) ? body.mode : (detectConnectedIntent(query) || "deep");
      if (!query) return new Response(JSON.stringify({ error: "query required" }),
        { status: 400, headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
      const startedR = Date.now();
      const sources = await gatherConnectedSources(query, mode === "web" ? "deep" : mode);
      const progress = ["Ap chèche...", "Ap li sous...", "Ap ekri..."];
      if (!sources.length) return new Response(JSON.stringify({
        query, mode, sources: [], progress, latency_ms: Date.now()-startedR,
        response: "M pa jwenn sous serye pou rechèch sa a kounye a. Eseye ankò pita.",
        tts_text: "M pa jwenn sous serye pou rechèch sa a kounye a." }),
        { headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS } });
      const turn = await runChatTurn(
        mode === "deep" ? `Fè rechèch pwofon sou ${query}` : query,
        [], env, body.device_clock || "", body.language || "ht", body.user_location || "", "", mode === "deep",
        body.connected || {});
      return new Response(JSON.stringify({ query, mode, progress, ...turn,
        sources: turn.sources && turn.sources.length ? turn.sources : sources }),
        { headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS } });
    }
    if (pathname === "/api/chat" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      const userLang = LANG_LABELS[body?.language] ? body.language : "ht";
      const userLocation = await resolveLocationWithCoords(
        request, body?.location_coords || body?.coords, body?.user_location, body?.timezone || "");
      const result = await runChatTurn(
        body?.message || "",
        body?.history || [],
        env,
        body?.device_clock || null,
        userLang,
        userLocation,
        body?.user_memory || "",
        Boolean(body?.expand_search || body?.research_mode),
        body?.connected || {},
        { openrouterKey: request.headers.get("x-baz-openrouter-key") || "",
          openrouterMode: String(body?.openrouter_mode || "auto") }
      );
      result.language = userLang;
      if (userLocation) result.location = userLocation;
      return json(result);
    }

    // ---- Regional Dialect & Haitian/Diaspora Cultural Profile (ZIP / Region / Global Hubs) ----
    if (pathname === "/api/location/profile" && request.method === "GET") {
      const PROFILES = {
        haiti_pap: { region_id: "haiti_pap", label: "Pòtoprens / Lwès (Ayiti)", place: "Pòtoprens, Ayiti", country: "HT", dialect_name: "Kreyòl Santral / Estanda", dialect_notes: "Sèvi ak Kreyòl estanda vivan (m ap, w ap, l ap, n ap, y ap, 'lakay mwen', 'manje mwen').", cultural_refs: ["tap-tap", "Pòtoprens", "Petyonvil", "Kafou", "Channmas", "griyo", "pikliz", "soup joumou", "MonCash", "Natcash", "konpa", "rabòday"], slang: ["n ap boule", "tèt chaje", "sa cho", "fè mouvman", "pran san w"], code_switch: "Kreyòl Ayisyen natirèl an premye (kèk mo fransè sèlman si natirèl)." },
        haiti_north: { region_id: "haiti_north", label: "Okap / Nò (Ayiti)", place: "Okap, Ayiti", country: "HT", dialect_name: "Kreyòl Nò (Okap / Pòdepè)", dialect_notes: "Respekte patikilarite Nò a lè sa natirèl: ton poze, 'kinan m', 'lakay an m', 'i' pou 'li', ekspresyon fyète Okap.", cultural_refs: ["Okap", "Sitadèl Laferyè", "Palè Sans-Souci", "Labadi", "boulva", "kasav", "fèy", "fèt Okap"], slang: ["n ap kenbe", "bon bagay", "souple", "pa gen pwoblèm"], code_switch: "Kreyòl Nò natirèl, fyè e dous." },
        haiti_south: { region_id: "haiti_south", label: "Okay / Jakmèl / Sid (Ayiti)", place: "Okay, Ayiti", country: "HT", dialect_name: "Kreyòl Sid & Sidès", dialect_notes: "Kreyòl cho ak melodik Sid la, tradisyon kanaval Jakmèl, kilti kòt Sid ak agrikilti.", cultural_refs: ["Okay", "Jakmèl", "Bassin Bleu", "Kanaval Jakmèl", "Il-a-Vach", "lanmè", "kafe"], slang: ["anfòm nèt", "bon bagay", "douz", "n ap la"], code_switch: "Kreyòl natirèl Sid ak chalè." },
        haiti_artibonite: { region_id: "haiti_artibonite", label: "Gonayiv / Sen Mak / Latibonit", place: "Gonayiv, Ayiti", country: "HT", dialect_name: "Kreyòl Latibonit", dialect_notes: "Kreyòl klè e dirèk Latibonit ak istwa endepandans Gonayiv.", cultural_refs: ["Gonayiv", "Sen Mak", "diri Latibonit", "1ye janvye 1804", "lakou"], slang: ["n ap boule", "nou la", "bon bagay"], code_switch: "Kreyòl klè ak rasin kiltirèl." },
        south_fl: { region_id: "south_fl", label: "South Florida (Miami · Broward · PSL)", place: "Miami / South Florida, USA", country: "US", dialect_name: "Kreyòl Dyaspora South FL", dialect_notes: "Sèvi ak referans South Florida ak Little Haiti natirèlman; konprann code-switch Kreyòl-Anglè chak jou (Zelle, Cash App, I-95, Turnpike).", cultural_refs: ["Little Haiti", "NE 2nd Ave", "North Miami", "Pembroke Pines", "Fort Lauderdale", "Port St. Lucie", "West Palm Beach", "I-95", "Zelle", "Cash App", "griyo ak bannan peze", "konpa", "HMI"], slang: ["sak pase", "n ap boule", "zoe", "bon bagay", "kounye a"], code_switch: "Kreyòl Ayisyen ak ti melanj anglè natirèl dyaspora Florid." },
        sw_fl: { region_id: "sw_fl", label: "Southwest Florida (Fort Myers · Naples)", place: "Fort Myers / Naples, FL", country: "US", dialect_name: "Kreyòl Dyaspora SWFL", dialect_notes: "Referans kominote Ayisyen SWFL (Fort Myers, Immokalee, Naples, Lehigh Acres), legliz, biznis lokal ak I-75.", cultural_refs: ["Fort Myers", "Immokalee", "Naples", "Lehigh Acres", "I-75", "Publix", "Zelle"], slang: ["n ap kenbe", "bon bagay", "nou la"], code_switch: "Kreyòl Ayisyen ak ti melanj anglè pratik." },
        central_fl: { region_id: "central_fl", label: "Central Florida (Orlando · Kissimmee)", place: "Orlando, FL", country: "US", dialect_name: "Kreyòl Dyaspora Central FL", dialect_notes: "Referans kominote Ayisyen Orlando / Pine Hills / Kissimmee, I-4, fanmi ak travay.", cultural_refs: ["Orlando", "Pine Hills", "Kissimmee", "I-4", "Zelle", "konpa"], slang: ["bon bagay", "n ap boule", "pa gen pwoblèm"], code_switch: "Kreyòl ak ti melanj anglè natirèl." },
        nyc: { region_id: "nyc", label: "New York (Flatbush · Brooklyn · Queens)", place: "Brooklyn / Queens, NY", country: "US", dialect_name: "Kreyòl Dyaspora NYC", dialect_notes: "Referans Flatbush, Nostrand Ave, Canarsie, Spring Valley, Queens, MTA train, fredin sezon ivè.", cultural_refs: ["Flatbush", "Brooklyn", "Queens", "Canarsie", "Nostrand Ave", "MTA", "Bodega", "Zelle", "Cash App"], slang: ["sak pase", "n ap boule", "tèt chaje", "bon bagay"], code_switch: "Kreyòl ak ritm dyaspora New York." },
        boston: { region_id: "boston", label: "Massachusetts (Boston · Mattapan · Brockton)", place: "Boston / Mattapan, MA", country: "US", dialect_name: "Kreyòl Dyaspora Boston", dialect_notes: "Referans Mattapan, Dorchester, Randolph, Brockton, MBTA, lavi fanmi ak nèj ivè.", cultural_refs: ["Mattapan", "Brockton", "Randolph", "Dorchester", "MBTA", "Zelle"], slang: ["n ap kenbe", "bon bagay", "anfòm nèt"], code_switch: "Kreyòl ak ti melanj anglè Massachusetts." },
        montreal: { region_id: "montreal", label: "Monreyal / Kebèk (Kanada)", place: "Monreyal, Kanada", country: "CA", dialect_name: "Kreyòl Dyaspora Monreyal", dialect_notes: "Kominote Ayisyen Saint-Michel, Montréal-Nord, Laval; trilingual Kreyòl-Fransè-Anglè natirèl.", cultural_refs: ["Saint-Michel", "Montréal-Nord", "Laval", "STM métro", "depanè", "Interac", "konpa", "Soup Joumou"], slang: ["bon bagay", "n ap kenbe", "kòman ou ye", "pa gen trouble"], code_switch: "Kreyòl Ayisyen ak ti melanj fransè Kebèk/anglè sèlman lè natirèl." },
        paris: { region_id: "paris", label: "Pari / Lafrans", place: "Pari, Lafrans", country: "FR", dialect_name: "Kreyòl Dyaspora Lafrans", dialect_notes: "Kominote Ayisyen Pari, Saint-Denis, Sarcelles, Île-de-France; Kreyòl-Fransè natirèl.", cultural_refs: ["Saint-Denis", "Sarcelles", "RER", "Métro", "Château Rouge", "konpa", "zouk"], slang: ["bon bagay", "n ap kenbe", "trankil"], code_switch: "Kreyòl ak ti melanj fransè natirèl." },
        dr: { region_id: "dr", label: "Repiblik Dominikèn (Seng Domeng)", place: "Seng Domeng, DR", country: "DO", dialect_name: "Kreyòl Dyaspora DR", dialect_notes: "Kominote Ayisyen nan Seng Domeng, Santiago, Punta Cana; konprann code-switch Kreyòl-Panyòl.", cultural_refs: ["Seng Domeng", "Santiago", "Punta Cana", "guagua", "colmadón"], slang: ["bon bagay", "n ap la", "tranquilo"], code_switch: "Kreyòl ak kèk ekspresyon panyòl natirèl." },
        chile: { region_id: "chile", label: "Chili (Santyago)", place: "Santyago, Chili", country: "CL", dialect_name: "Kreyòl Dyaspora Chili", dialect_notes: "Kominote Ayisyen Santyago, Quilicura, Estación Central; konprann Kreyòl-Panyòl.", cultural_refs: ["Santyago", "Quilicura", "Estación Central", "Transantiago"], slang: ["bon bagay", "n ap kenbe", "pa gen pwoblèm"], code_switch: "Kreyòl ak ti melanj panyòl." },
        brazil: { region_id: "brazil", label: "Brezil (São Paulo · Curitiba)", place: "São Paulo, Brezil", country: "BR", dialect_name: "Kreyòl Dyaspora Brezil", dialect_notes: "Kominote Ayisyen São Paulo, Curitiba, Porto Alegre; konprann Kreyòl-Pòtigè Brezilyen.", cultural_refs: ["São Paulo", "Curitiba", "PIX", "ônibus"], slang: ["bon bagay", "n ap kenbe", "tudo bem"], code_switch: "Kreyòl ak ti melanj pòtigè brezilyen." },
        bahamas: { region_id: "bahamas", label: "Bahamas (Nasò)", place: "Nasò, Bahamas", country: "BS", dialect_name: "Kreyòl Dyaspora Bahamas", dialect_notes: "Kominote Ayisyen Nasò, Freeport, Abaco; konprann Kreyòl-Anglè Karayib.", cultural_refs: ["Nasò", "Freeport", "Abaco", "jitney"], slang: ["bon bagay", "n ap kenbe", "sa k ap fèt"], code_switch: "Kreyòl ak anglè Karayib." },
      };

      const zipParam = String(url.searchParams.get("zip") || "").replace(/\D/g, "").slice(0, 5);
      const regionParam = String(url.searchParams.get("region") || "").trim().toLowerCase();

      if (regionParam && PROFILES[regionParam]) {
        return json({ ...PROFILES[regionParam], source: "curated_haitian_diaspora_map", zip: zipParam || null });
      }

      if (zipParam.length === 5) {
        const prefix3 = zipParam.slice(0, 3);
        let place = "";
        let stateAbbr = "";
        let lat = null, lon = null;
        let source = "zippopotam.us + Haitian Diaspora Map";
        try {
          const zr = await _fetchTimeout(`https://api.zippopotam.us/us/${zipParam}`, {}, 4000);
          if (zr.ok) {
            const zd = await zr.json();
            const p0 = (zd.places || [])[0];
            if (p0) {
              place = `${p0["place name"]}, ${p0["state abbreviation"]}`;
              stateAbbr = String(p0["state abbreviation"] || "").toUpperCase();
              lat = Number(p0.latitude);
              lon = Number(p0.longitude);
            }
          }
        } catch {}

        let rid = "south_fl";
        if (["330", "331", "332", "333", "334", "349"].includes(prefix3)) rid = "south_fl";
        else if (["339", "341", "342"].includes(prefix3)) rid = "sw_fl";
        else if (["327", "328", "329", "338", "347"].includes(prefix3)) rid = "central_fl";
        else if (["100", "101", "102", "103", "104", "109", "110", "111", "112", "113", "114", "115", "116"].includes(prefix3) || stateAbbr === "NY" || stateAbbr === "NJ") rid = "nyc";
        else if (["021", "022", "023", "024"].includes(prefix3) || stateAbbr === "MA") rid = "boston";
        else if (stateAbbr === "FL") rid = "south_fl";
        else rid = "south_fl";

        const base = PROFILES[rid];
        return json({
          ...base,
          place: place || base.place,
          zip: zipParam,
          state: stateAbbr || null,
          lat,
          lon,
          source,
          regions: Object.values(PROFILES).map((p) => ({ region_id: p.region_id, label: p.label, country: p.country })),
        });
      }

      return json({
        ...PROFILES.haiti_pap,
        source: "curated_haitian_diaspora_map",
        regions: Object.values(PROFILES).map((p) => ({ region_id: p.region_id, label: p.label, country: p.country })),
      });
    }

    // ---- Real-time Voice Endpoints: /api/transcribe, /api/translate, /api/chat/stream ----
    if (pathname === "/api/transcribe" && request.method === "POST") {
      try {
        const form = await request.formData();
        const audio = form.get("file") || form.get("audio");
        if (!audio || typeof audio === "string") {
          return json({ error: "Missing 'file' or 'audio' field" }, 400);
        }
        const rawLang = typeof form.get("language") === "string" ? form.get("language") : "ht";
        const userLang = LANG_LABELS[rawLang] ? rawLang : "ht";
        const region = String(form.get("region") || "");
        const t0 = Date.now();
        let stt = null, orAttempts = null;
        const orKey = (request.headers.get("x-baz-openrouter-key") || "").trim();
        // Groq Whisper primary: OpenRouter fish transcribe returns 402
        // without $0.50 balance despite :free label (live 2026-12-31), so
        // it is demoted behind Groq; 402/failure there is skipped quietly.
        try { stt = await transcribeWithGroqWhisper(audio, env, userLang, region); }
        catch (groqErr) {
          if (_orKeyOk(orKey)) {
            try { stt = await callOpenRouterSTT(orKey, audio, env, userLang, region); }
            catch (e) { orAttempts = e.attempts || null; stt = null; }
          }
          if (!stt) throw groqErr;
        }
        return json({
          raw_transcript: stt.raw_transcript || "",
          corrected_transcript: stt.corrected_transcript || "",
          stt_confidence: stt.stt_confidence ?? null,
          stt_gibberish: Boolean(stt.stt_gibberish),
          asr_model: stt.asr_model || env.ASR_CLOUD_MODEL || "whisper-large-v3-turbo",
          asr_language: stt.asr_language || userLang,
          engine: stt.engine || "groq-whisper",
          openrouter_attempts: stt.attempts || orAttempts,
          latency_ms: Date.now() - t0,
        });
      } catch (err) {
        return json({ error: String(err?.message || err) }, 502);
      }
    }

    if (pathname === "/api/translate" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      const text = String(body?.text || "").trim().slice(0, 6000);
      if (!text) return json({ error: "Missing text" }, 400);
      const rawTarget = String(body?.target_lang || "ht").trim();
      const targetCode = LANG_LABELS[rawTarget] ? rawTarget : (rawTarget && rawTarget.length <= 32 ? rawTarget : "ht");
      const targetLabel = LANG_LABELS[targetCode] || targetCode;
      const t0 = Date.now();
      const groqKey = (env.GROQ_API_KEY || "").trim();
      const orKey = (request.headers.get("x-baz-openrouter-key") || "").trim();
      const orMode = String(body?.openrouter_mode || "auto");
      const useOR = /^sk-or-[A-Za-z0-9_-]{16,}$/.test(orKey) && orMode !== "off";
      const model = useOR ? "openrouter/free" : (env.LLM_GROQ_MODEL || "openai/gpt-oss-120b");
      const sys = `Ou se BAZ, yon tradiktè miltileng inivèsèl ki metrize Kreyòl Ayisyen, Français, Español, Português, English ak tout lòt lang sou latè. Tradui tèks la natirèlman nan ${targetLabel} (pa tradui mo pou mo). Retounen sèlman tradiksyon an, san kòmantè.`;
      if (!useOR && !groqKey) return json({ error: "GROQ_API_KEY missing" }, 503);
      try {
        const resp = await _fetchTimeout(useOR ? OR_CHAT_URL : "https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json",
            Authorization: `Bearer ${useOR ? orKey : groqKey}` },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 1200,
            messages: [
              { role: "system", content: sys },
              { role: "user", content: text },
            ],
          }),
        }, 12000);
        if (!resp.ok) return json({ error: `Groq HTTP ${resp.status}` }, 502);
        const data = await resp.json();
        const translated = String(data?.choices?.[0]?.message?.content || "").trim();
        const tts_text = targetCode === "ht" ? normalizeKreyolTextV2(translated) : translated;
        return json({
          original: text,
          translated,
          tts_text,
          target_lang: targetCode,
          model,
          latency_ms: Date.now() - t0,
        });
      } catch (err) {
        return json({ error: String(err?.message || err) }, 502);
      }
    }

    if (pathname === "/api/chat/stream" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      const message = String(body?.message || "").trim();
      if (!message) return json({ error: "Missing message" }, 400);
      const userLang = LANG_LABELS[body?.language] ? body.language : "ht";
      const history = Array.isArray(body?.history) ? body.history.slice(-12) : [];
      // 269 spec9: main-chat payload parity with /api/chat
      const userLocation = await resolveLocationWithCoords(
        request, body?.location_coords || body?.coords, body?.user_location, body?.timezone || "");
      const connected = body?.connected || {};
      const expandSearch = Boolean(body?.expand_search || body?.research_mode);
      const connectedMode = (connected && connected.internet === false) ? "" : detectConnectedIntent(message);
      const censusTurn = /\b\d{5}\b/.test(message)
        && /(?:census|resansman|popilasyon|population|revni|income|demograf)/i.test(message);
      // Intent/report/search turns keep the exact runChatTurn path (sources,
      // citations, cards) and stream sentence-chunked after generation;
      // plain main turns token-stream. stream_mode labels which happened.
      const intentTurn = Boolean(connectedMode || expandSearch || isLongFormRequest(message)
        || shouldSearchWeb(message) || censusTurn);
      const groqKey = (env.GROQ_API_KEY || "").trim();
      const orKey = (request.headers.get("x-baz-openrouter-key") || "").trim();
      const orMode = String(body?.openrouter_mode || "auto");
      const useOR = _orKeyOk(orKey) && orMode !== "off";
      const model = env.LLM_GROQ_MODEL || "openai/gpt-oss-120b";
      const t0 = Date.now();
      const encoder = new TextEncoder();

      const sse = (event, payload) =>
        encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);

      const stream = new ReadableStream({
        async start(controller) {
          const send = (ev, data) => {
            try { controller.enqueue(sse(ev, data)); } catch {}
          };
          send("meta", { model, provider: useOR ? "openrouter" : "groq", language: userLang, t0,
                         stream_mode: intentTurn ? "intent-chunked" : "token" });
          const emitTurn = (fb, streamMode) => {
            const txt = String(fb?.response || "");
            const tts = String(fb?.tts_text || normalizeKreyolTextV2(txt));
            send("token", { text: txt });
            const chunks = tts.split(/(?<=[.!?…])\s+/).map((x) => x.trim()).filter(Boolean);
            (chunks.length ? chunks : [tts]).forEach((c, i) =>
              send("sentence", { text: c, tts_text: c, index: i }));
            send("done", { ...fb, response: txt, tts_text: tts,
              truncated: Boolean(fb?.truncated), ttft_ms: Date.now() - t0,
              latency_ms: Date.now() - t0, stream_mode: streamMode });
          };
          const runIntentTurn = async () => {
            const fb = await runChatTurn(message, history, env, body?.device_clock || null,
              userLang, userLocation, body?.user_memory || "", expandSearch, connected,
              { openrouterKey: orKey, openrouterMode: orMode,
                regionProfile: body?.region_profile || null });
            fb.language = userLang; if (userLocation) fb.location = userLocation;
            emitTurn(fb, "intent-chunked");
          };

          if ((!groqKey && !useOR) || intentTurn) {
            try { await runIntentTurn(); }
            catch (err) { send("error", { error: String(err?.message || err) }); }
            controller.close();
            return;
          }

          try {
            const langLine = userLang === "ht"
              ? "Reponn nan Kreyòl Ayisyen natirèl e vivan. Kòmanse dirèkteman ak repons lan."
              : `Respond naturally in ${LANG_LABELS[userLang]}.`;
            const rp = body?.region_profile;
            const regionLine = rp && rp.place
              ? `\n[REJYON & DYALÈK ITILIZATÈ A]: ${rp.place} (${rp.dialect_name || ""}). ${rp.dialect_notes || ""} Referans kiltirèl lokal: ${(rp.cultural_refs || []).slice(0, 8).join(", ")}. Ekspresyon: ${(rp.slang || []).slice(0, 5).join(", ")}.`
              : "";
            const ctxLine = [
              body?.device_clock ? `[LÈ/DAT APARÈY]: ${body.device_clock}` : "",
              userLocation ? `[KOTE ITILIZATÈ]: ${userLocation}` : "",
              body?.user_memory ? `[MEMWA ITILIZATÈ]: ${String(body.user_memory).slice(0, 800)}` : "",
            ].filter(Boolean).join("\n");
            const messages = [
              { role: "system", content: `${buildSystemPrompt(body?.device_clock || null, userLang, userLocation, "", false, body?.user_memory || "", body?.region_profile || null)}\n${langLine}${regionLine}${ctxLine ? "\n" + ctxLine : ""}` },
              ...history.map((h) => ({
                role: h?.role === "assistant" ? "assistant" : "user",
                content: String(h?.content || "").slice(0, 2000),
              })).filter((h) => h.content),
              { role: "user", content: message.slice(0, 4000) },
            ];
            const orTask = _orClassify(message, Boolean(body?.research_mode));
            const orBody = useOR ? _orRequestBody(_orRank((await _orFreeCatalog(env)).models, orTask, orMode),
              messages, orTask, orMode, Boolean(body?.research_mode), true,
              _isFactualTurn(message, "")) : null;
            const upstream = await fetch(useOR ? OR_CHAT_URL : "https://api.groq.com/openai/v1/chat/completions", {
              method: "POST",
              headers: { "Content-Type": "application/json",
                Authorization: `Bearer ${useOR ? orKey : groqKey}`,
                ...(useOR ? { "HTTP-Referer": "https://kreyol-hybrid-ai.fjtrealestate.workers.dev", "X-Title": "BAZ" } : {}) },
              body: JSON.stringify(useOR ? orBody : {
                model, stream: true,
                temperature: _isFactualTurn(message, "") ? 0.15 : 0.55,
                max_tokens: body?.research_mode ? 1800 : 600, messages }),
            });
            if (!upstream.ok || !upstream.body) {
              await runIntentTurn(); // upstream fail: full main path, chunked
              controller.close();
              return;
            }

            const reader = upstream.body.getReader();
            const decoder = new TextDecoder();
            let sseBuf = "";
            let full = "";
            let sentBuf = "";
            let sentIdx = 0;
            let ttftMs = null;
            let finishReason = null;

            const flushSentences = (force = false) => {
              while (true) {
                // spec9: first chunk early (clause/48ch) for first-audio <1.5s
                if (sentIdx === 0) {
                  const c = sentBuf.match(/^([\s\S]{8,}?[,;:—])(\s+|$)/);
                  const cap = !c && sentBuf.trim().length >= 48 ? sentBuf.lastIndexOf(" ", 48) : -1;
                  const chunk0 = c ? c[1].trim() : (cap >= 24 ? sentBuf.slice(0, cap).trim() : "");
                  if (chunk0) {
                    sentBuf = sentBuf.slice(c ? c[0].length : cap + 1);
                    send("sentence", { text: chunk0, tts_text: userLang === "ht" ? normalizeKreyolTextV2(chunk0) : chunk0, index: sentIdx++ });
                    continue;
                  }
                }
                const m = sentBuf.match(/^(.*?[.!?…]+(?:\s+|$))/s);
                if (m && m[1].trim().length >= 8) {
                  const chunk = m[1].trim();
                  sentBuf = sentBuf.slice(m[1].length);
                  const tts = userLang === "ht" ? normalizeKreyolTextV2(chunk) : chunk;
                  send("sentence", { text: chunk, tts_text: tts, index: sentIdx++ });
                  continue;
                }
                // Interleaved clause break (~10-14 words or semicolon/dash) so long sentences never stall TTS
                const semi = sentBuf.match(/^([\s\S]{28,}?[;—])(\s+)/);
                if (semi) {
                  const chunk = semi[1].trim();
                  sentBuf = sentBuf.slice(semi[0].length);
                  const tts = userLang === "ht" ? normalizeKreyolTextV2(chunk) : chunk;
                  send("sentence", { text: chunk, tts_text: tts, index: sentIdx++ });
                  continue;
                }
                const words = sentBuf.trim().split(/\s+/);
                if (words.length >= 14) {
                  const cm = sentBuf.match(/^([\s\S]{28,96}?,)(\s+)/);
                  if (cm) {
                    const chunk = cm[1].trim();
                    sentBuf = sentBuf.slice(cm[0].length);
                    const tts = userLang === "ht" ? normalizeKreyolTextV2(chunk) : chunk;
                    send("sentence", { text: chunk, tts_text: tts, index: sentIdx++ });
                    continue;
                  }
                  const slice12 = words.slice(0, 12).join(" ");
                  const idx12 = sentBuf.indexOf(slice12);
                  if (idx12 >= 0) {
                    const end12 = idx12 + slice12.length;
                    const chunk = sentBuf.slice(0, end12).trim();
                    sentBuf = sentBuf.slice(end12).replace(/^\s+/, "");
                    const tts = userLang === "ht" ? normalizeKreyolTextV2(chunk) : chunk;
                    send("sentence", { text: chunk, tts_text: tts, index: sentIdx++ });
                    continue;
                  }
                }
                break;
              }
              if (force && sentBuf.trim()) {
                const tail = sentBuf.trim();
                sentBuf = "";
                const tts = userLang === "ht" ? normalizeKreyolTextV2(tail) : tail;
                send("sentence", { text: tail, tts_text: tts, index: sentIdx++ });
              }
            };

            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              sseBuf += decoder.decode(value, { stream: true });
              const lines = sseBuf.split("\n");
              sseBuf = lines.pop() || "";
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload || payload === "[DONE]") continue;
                try {
                  const j = JSON.parse(payload);
                  const choice = j?.choices?.[0];
                  if (choice?.finish_reason) finishReason = choice.finish_reason;
                  const delta = choice?.delta?.content;
                  if (delta) {
                    if (ttftMs === null) ttftMs = Date.now() - t0;
                    full += delta;
                    sentBuf += delta;
                    send("token", { text: delta });
                    flushSentences(false);
                  }
                } catch {}
              }
            }
            flushSentences(true);
            const fullTts = userLang === "ht" ? normalizeKreyolTextV2(full.trim()) : full.trim();
            const extracted = extractSuggestions(full.trim(), userLang);
            send("done", {
              user_text: message,
              response: extracted.text,
              tts_text: userLang === "ht" ? normalizeKreyolTextV2(extracted.text) : extracted.text,
              backend: "cloud", badge: "☁️ Cloud", route_reason: useOR ? "stream_openrouter_free" : "stream_main",
              fallback_triggered: false, is_report: false, expanded_search: false,
              sources: [], suggestions: finishReason === "length" ? ["Kontinye"] : extracted.suggestions,
              audio_url: null, audio_base64: null,
              truncated: finishReason === "length",
              ttft_ms: ttftMs ?? (Date.now() - t0),
              latency_ms: Date.now() - t0,
              model, stream_mode: "token", language: userLang,
              ...(userLocation ? { location: userLocation } : {}),
            });
          } catch (err) {
            send("error", { error: String(err?.message || err) });
          } finally {
            try { controller.close(); } catch {}
          }
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname === "/api/chat/audio" && request.method === "POST") {
      try {
        const form = await request.formData();
        const audio = form.get("file") || form.get("audio");
        if (!audio || typeof audio === "string") {
          return json({ error: "Missing 'file' or 'audio' field" }, 400);
        }
        let history = [];
        const rawHistory = form.get("history_json");
        if (typeof rawHistory === "string" && rawHistory.trim()) {
          try {
            history = JSON.parse(rawHistory);
          } catch {}
        }
        const deviceClock = typeof form.get("device_clock") === "string" ? form.get("device_clock") : null;
        const rawLang = typeof form.get("language") === "string" ? form.get("language") : "ht";
        const userLang = LANG_LABELS[rawLang] ? rawLang : "ht";
        const clientLoc = typeof form.get("user_location") === "string" ? form.get("user_location") : "";
        const userLocation = await resolveLocationWithCoords(
          request, form.get("location_coords"), clientLoc,
          typeof form.get("timezone") === "string" ? form.get("timezone") : "");
        const _a0 = Date.now(); const stt = await transcribeWithGroqWhisper(audio, env, userLang); const _sttMs = Date.now() - _a0;
        const transcript = stt.corrected_transcript;
        if (stt.stt_gibberish) return json({ response: "M pat byen tande, ou te vle di: " + (stt.raw_transcript || "") + " ? Korije l epi voye, oswa repete pi dousman.", user_text: stt.raw_transcript || "", raw_transcript: stt.raw_transcript, corrected_transcript: "", stt_confidence: stt.stt_confidence, stt_gibberish: true, route_reason: "stt_gibberish_reject" });
        if (!transcript) {
          return json({
            user_text: "",
            response: "M pa tande w, repete sa.",
            tts_text: "M pa tande w, repete sa.",
            backend: "cloud",
            badge: "BAZ",
            route_reason: "empty_audio_transcript",
            fallback_triggered: false,
            asr_backend: "groq",
            audio_url: null,
            audio_base64: null,
            latency_ms: 0,
          });
        }
        const result = await runChatTurn(transcript, history, env, deviceClock, userLang, userLocation);
        result.asr_backend = "groq";
        result.asr_language = stt.asr_language;
        result.asr_model = stt.asr_model;
        result.raw_transcript = stt.raw_transcript;
        result.corrected_transcript = stt.corrected_transcript; result.stt_ms = _sttMs; result.stt_timings = { transcribe_ms: _sttMs, refine_ms: stt.stt_refine_ms || 0, audio_bytes: audio.size || 0 };
        result.display_text = result.response;
        result.language = userLang;
        if (userLocation) result.location = userLocation;
        return json(result);
      } catch (err) {
        return json({ error: `Audio transcription failed: ${err.message || err}` }, 502);
      }
    }

    if (pathname === "/api/analyze" && request.method === "POST") {
      const started = Date.now();
      try {
        const isSafePublicUrl = (raw) => {
          try {
            const p = new URL(String(raw || "").trim());
            if (p.protocol !== "https:" && p.protocol !== "http:") return null;
            const h = p.hostname.toLowerCase();
            if (
              h === "localhost" ||
              h === "127.0.0.1" ||
              h === "::1" ||
              h.endsWith(".local") ||
              /^10\./.test(h) ||
              /^192\.168\./.test(h) ||
              /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
              /^169\.254\./.test(h)
            ) {
              return null;
            }
            return p.toString();
          } catch {
            return null;
          }
        };

        const fetchUrlSummary = async (rawUrl) => {
          const safeUrl = isSafePublicUrl(rawUrl);
          if (!safeUrl) throw new Error("URL pa valid oswa pa otorize.");
          const ac = new AbortController();
          const timer = setTimeout(() => ac.abort(), 5000);
          try {
            const resp = await fetch(safeUrl, {
              signal: ac.signal,
              headers: { "User-Agent": `BazVoiceAssistant/${CURRENT_APP_VERSION}` },
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const ct = String(resp.headers.get("content-type") || "").toLowerCase();
            const raw = (await resp.text()).slice(0, 120000);
            if (ct.includes("html")) {
              const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
              const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim().slice(0, 120) : safeUrl;
              const text = raw
                .replace(/<script[\s\S]*?<\/script>/gi, " ")
                .replace(/<style[\s\S]*?<\/style>/gi, " ")
                .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
                .replace(/<[^>]+>/g, " ")
                .replace(/&nbsp;/gi, " ")
                .replace(/&amp;/gi, "&")
                .replace(/&quot;/gi, '"')
                .replace(/&#39;/gi, "'")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 6000);
              return { title, url: safeUrl, text };
            }
            return { title: safeUrl, url: safeUrl, text: raw.slice(0, 6000) };
          } finally {
            clearTimeout(timer);
          }
        };

        const arrayBufferToBase64 = (buf) => {
          const bytes = new Uint8Array(buf);
          let bin = "";
          const step = 0x8000;
          for (let i = 0; i < bytes.length; i += step) {
            bin += String.fromCharCode(...bytes.subarray(i, i + step));
          }
          return btoa(bin);
        };

        const callGeminiInline = async (promptText, mimeType, base64Data, userLang, deviceClock, userLocation, userMemory, isReport) => {
          const apiKey = (env.GOOGLE_API_KEY || env.GEMINI_API_KEY || "").trim();
          if (!apiKey) throw new Error("GOOGLE_API_KEY not configured");
          const candidates = getModelCandidates(env).gemini;
          const sysText = buildSystemPrompt(deviceClock, userLang, userLocation, "", isReport, userMemory);
          let lastErr = null;
          for (const model of candidates) {
            try {
              const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
              const resp = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  system_instruction: { parts: [{ text: sysText }] },
                  contents: [
                    {
                      role: "user",
                      parts: [
                        { inlineData: { mimeType, data: base64Data } },
                        { text: promptText },
                      ],
                    },
                  ],
                  generationConfig: {
                    temperature: 0.5,
                    maxOutputTokens: isReport ? 4096 : 1200,
                  },
                }),
              });
              if (!resp.ok) {
                const errTxt = await resp.text();
                lastErr = new Error(`Gemini (${model}) HTTP ${resp.status}: ${errTxt.slice(0, 160)}`);
                if (resp.status === 404 || resp.status === 429 || resp.status >= 500) continue;
                throw lastErr;
              }
              const data = await resp.json();
              const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
              if (!text) {
                lastErr = new Error(`Gemini (${model}) returned empty content`);
                continue;
              }
              return { text: String(text).trim(), model, truncated: data?.candidates?.[0]?.finishReason === "MAX_TOKENS" };
            } catch (err) {
              lastErr = err;
            }
          }
          throw lastErr || new Error("Gemini multimodal analysis failed");
        };

        const contentType = String(request.headers.get("content-type") || "").toLowerCase();
        let userMsg = "";
        let history = [];
        let userLang = "ht";
        let deviceClock = null;
        let userLocation = resolveCfLocation(request, "");
        let userMemory = "";
        let isReport = true;
        let analysisType = "document";
        let fileMime = "";
        let fileName = "";
        let base64Data = "";
        let textContent = "";
        let targetUrl = "";
        let audioFile = null;

        if (contentType.includes("multipart/form-data")) {
          const form = await request.formData();
          const f = form.get("file");
          userMsg = String(form.get("message") || "").trim();
          const rawLang = String(form.get("language") || "ht");
          userLang = LANG_LABELS[rawLang] ? rawLang : "ht";
          deviceClock = typeof form.get("device_clock") === "string" ? form.get("device_clock") : null;
          userLocation = await resolveLocationWithCoords(request, form.get("location_coords"),
            typeof form.get("user_location") === "string" ? form.get("user_location") : "");
          userMemory = String(form.get("user_memory") || "");
          isReport = String(form.get("research_mode") || "true") !== "false";
          try { history = JSON.parse(String(form.get("history_json") || "[]")); } catch {}

          if (f && typeof f !== "string") {
            fileName = String(f.name || "file");
            fileMime = String(f.type || "").toLowerCase();
            if (fileMime.startsWith("audio/") || /\.(mp3|wav|m4a|ogg|webm|flac|aac)$/i.test(fileName)) {
              analysisType = "audio";
              audioFile = f;
            } else if (fileMime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(fileName)) {
              analysisType = "image";
              base64Data = arrayBufferToBase64(await f.arrayBuffer());
              if (!fileMime) fileMime = "image/jpeg";
            } else if (fileMime === "application/pdf" || /\.pdf$/i.test(fileName)) {
              analysisType = "pdf";
              fileMime = "application/pdf";
              base64Data = arrayBufferToBase64(await f.arrayBuffer());
            } else {
              analysisType = "document";
              textContent = (await f.text()).slice(0, 60000);
            }
          }
        } else {
          const body = await request.json();
          userMsg = String(body?.message || "").trim();
          const rawLang = String(body?.language || "ht");
          userLang = LANG_LABELS[rawLang] ? rawLang : "ht";
          deviceClock = body?.device_clock || null;
          userLocation = await resolveLocationWithCoords(request, body?.location_coords || body?.coords, body?.user_location);
          userMemory = String(body?.user_memory || "");
          history = Array.isArray(body?.history) ? body.history : [];
          isReport = body?.research_mode !== false;
          analysisType = String(body?.type || (body?.url ? "link" : "document"));
          fileMime = String(body?.mime_type || "");
          fileName = String(body?.filename || "");
          base64Data = String(body?.data_base64 || "").replace(/^data:[^;]+;base64,/, "");
          textContent = String(body?.text_content || "").slice(0, 60000);
          targetUrl = String(body?.url || "").trim();
        }

        // Multimodal Image / Screenshot / PDF
        if ((analysisType === "image" || analysisType === "pdf") && base64Data) {
          const defaultPrompt =
            analysisType === "pdf"
              ? `Analize dokiman PDF sa a (${fileName || "dokiman.pdf"}). Ekri yon rapò klè e byen fòmate an Markdown (# Tit, ## Rezime Egzekitif, ## Pwen Enpòtan, ## Rekòmandasyon Pratik).`
              : `Analize imaj/ekran sa a (${fileName || "imaj"}) an detay. Dekri sa w wè, li tout tèks ki enpòtan si genyen, epi bay fidbak/konsèy itil an Markdown.`;
          const finalPrompt = userMsg ? `${userMsg}\n\n${defaultPrompt}` : defaultPrompt;
          const res = await callGeminiInline(finalPrompt, fileMime, base64Data, userLang, deviceClock, userLocation, userMemory, isReport);
          const extracted = extractSuggestions(res.text, userLang);
          const displayText = normalizeDisplay(extracted.text);
          return json({
            user_text: userMsg || `Analiz: ${fileName || analysisType}`,
            response: displayText,
            tts_text: stripMarkdownForTTS(displayText.slice(0, 500)),
            backend: "cloud",
            badge: "☁️ Cloud",
            route_reason: `gemini_vision:${res.model}`,
            fallback_triggered: false,
            is_report: true,
            analysis_type: analysisType,
            page_count: Math.max(1, displayText.split(/\[\[\s*PAGE_BREAK\s*\]\]/i).filter((p) => p.trim()).length),
            sources: [],
            suggestions: extracted.suggestions,
            latency_ms: Date.now() - started,
            language: userLang,
          });
        }

        // Audio / Sound Analysis (Transcribe + Informative Report)
        if (analysisType === "audio" && audioFile) {
          const sttA = await transcribeWithGroqWhisper(audioFile, env, userLang);
          const transcript = sttA.corrected_transcript;
          const prompt = transcript
            ? `Odyo/son telechaje (${fileName}). Transkripsyon:\n"""\n${transcript}\n"""\n${userMsg || "Analize kontni odyo sa a, rezime pwen kle yo, epi bay fidbak/rapò itil an Markdown."}`
            : `Itilizatè a telechaje yon fichye odyo (${fileName}), men pa gen pawòl klè ki detekte. Eksplike sa epi bay sijesyon itil.`;
          const result = await runChatTurn(prompt, history, env, deviceClock, userLang, userLocation, userMemory, isReport);
          result.analysis_type = "audio";
          result.transcript = transcript;
          result.raw_transcript = sttA.raw_transcript;
          result.asr_language = sttA.asr_language;
          result.user_text = userMsg || `Odyo: ${fileName}`;
          return json(result);
        }

        // Link / URL Analysis (SSRF-guarded)
        if (analysisType === "link" || targetUrl) {
          const fetched = await fetchUrlSummary(targetUrl || userMsg);
          const prompt = `${userMsg ? userMsg + "\n\n" : ""}Analize paj entènèt sa a:\nTit: ${fetched.title}\nURL: ${fetched.url}\nKontni:\n"""\n${fetched.text}\n"""\n\nEkri yon rezime ak analiz byen fòmate an Markdown ak pwen kle, konsèy pratik, epi mete lyen an nan seksyon ## Sous & Referans.`;
          const result = await runChatTurn(prompt, history, env, deviceClock, userLang, userLocation, userMemory, isReport);
          result.analysis_type = "link";
          result.sources = [{ title: fetched.title, url: fetched.url }, ...(result.sources || []).filter((s) => s.url !== fetched.url)];
          result.user_text = userMsg || fetched.url;
          return json(result);
        }

        // Text / Markdown / CSV / JSON Document Analysis
        if (textContent) {
          const prompt = `${userMsg ? userMsg + "\n\n" : ""}Analize dokiman sa a (${fileName || "dokiman.txt"}):\n"""\n${textContent}\n"""\n\nEkri yon rapò klè an Markdown (# Tit, ## Rezime Egzekitif, ## Pwen Kle & Done, ## Fidbak & Rekòmandasyon Pratik).`;
          const result = await runChatTurn(prompt, history, env, deviceClock, userLang, userLocation, userMemory, isReport);
          result.analysis_type = "document";
          result.user_text = userMsg || `Dokiman: ${fileName || "fichye"}`;
          return json(result);
        }

        return json({ error: "Pa gen fichye, tèks, oswa lyen pou analize." }, 400);
      } catch (err) {
        return json({ error: `Erè analiz fichye a: ${err.message || err}` }, 502);
      }
    }

    if (pathname === "/api/tts" && request.method === "POST") {
      let body = {};
      try {
        body = await request.json();
      } catch {}
      const text = stripMarkdownForTTS(String(body?.text || "").trim());
      const voice = String(body?.voice || "female1").trim() || "female1";
      const dual = dualFormatSpeech(text, body?.region || "");
      const orKey = (request.headers.get("x-baz-openrouter-key") || "").trim();
      let orFallback = null;
      if (_orKeyOk(orKey) && text) {
        try {
          const r = await callOpenRouterTTS(orKey, text, env, { region: body?.region || "" });
          return json({ tts_text: dual.offline, tts_text_online: dual.online,
            audio_base64: r.audio_base64, audio_format: r.audio_format, audio_url: null,
            provider: r.provider, model: r.model, ttfa_ms: r.ttfa_ms, attempts: r.attempts });
        } catch (e) { orFallback = { reason: String(e?.message || e).slice(0,160), attempts: e.attempts || null }; }
      }
      const ttsBase = String(env.TTS_SPACE_URL || "").replace(/\/+$/, "");
      if (ttsBase && text) {
        try {
          const upstream = await fetch(`${ttsBase}/api/tts`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, voice, include_audio_base64: true }),
          });
          if (upstream.ok) {
            const data = await upstream.json();
            return json(data);
          }
        } catch (err) {
          console.log(JSON.stringify({ event: "hf_tts_proxy_error", error: String(err) }));
        }
      }
      return json({
        tts_text: dual.offline,
        tts_text_online: dual.online,
        tts_text_ascii: foldAccentsForBasicTTS(dual.offline),
        audio_url: null,
        audio_base64: null,
        sampling_rate: null,
        provider: "fatiman_offline",
        fallback: orFallback,
      });
    }

    // Serve Studio UI, Embed page, and SDK from Workers Static Assets
    if (env.ASSETS) {
      let assetPath = pathname;
      if (pathname === "/" || pathname === "/studio" || pathname === "/studio/") {
        assetPath = "/";
      } else if (pathname === "/embed" || pathname === "/embed/") {
        assetPath = "/embed";
      } else if (pathname.startsWith("/studio/assets/")) {
        assetPath = "/" + pathname.slice("/studio/assets/".length);
      }
      const assetUrl = new URL(assetPath, request.url);
      const assetResp = await env.ASSETS.fetch(
        new Request(assetUrl.toString(), { method: request.method, headers: request.headers })
      );
      if (assetResp.ok || assetResp.status === 304) {
        const headers = new Headers(assetResp.headers);
        headers.set("Access-Control-Allow-Origin", "*");
        headers.set("X-Content-Type-Options", "nosniff");
        const isHtml = assetPath === "/" || assetPath === "/embed" || assetPath.endsWith(".html");
        const hasVersion = url.searchParams.has("v");
        if (isHtml) {
          headers.set("Cache-Control", "no-store, max-age=0");
        } else if (hasVersion || assetPath.startsWith("/brand/")) {
          headers.set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
        } else {
          headers.set("Cache-Control", "public, max-age=3600, must-revalidate");
        }
        return new Response(assetResp.status === 304 ? null : assetResp.body, {
          status: assetResp.status,
          headers,
        });
      }
    }

    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  },
};
