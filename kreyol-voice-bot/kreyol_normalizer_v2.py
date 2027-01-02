import re

ONES_COUNTING = [
    "", "en", "de", "twa", "kat", "senk", "sis", "sèt", "uit", "nèf",
    "dis", "onz", "douz", "trèz", "katòz", "kenz", "sèz", "disèt", "dizuit", "diznèf"
]

TENS = [
    "", "", "ven", "trant", "karant", "senkant", "swasant", "swasanndis", "katreven", "katrevendis"
]
# Compound stems/suffixes per MD NUMBERS (fused, unaccented suffix):
STEM = {2: "vent", 3: "trann", 4: "karann", 5: "senkann", 6: "swasann", 8: "katreven"}
UNIT_SUFFIX = {1: "en", 2: "de", 3: "twa", 4: "kat", 5: "senk", 6: "sis", 7: "set", 8: "tuit", 9: "nef"}
TEEN_SUFFIX = {0: "dis", 1: "onz", 2: "douz", 3: "trez", 4: "katoz", 5: "kenz",
               6: "sez", 7: "diset", 8: "dizuit", 9: "diznef"}

KREYOL_MONTHS = (
    r"janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|oktòb|novanm|desanm"
)

CONSONANT_ELISION_NOUNS = (
    r"moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè"
)

def _apply_consonant_elision(spoken_num: str) -> str:
    """Shortens trailing sis/uit/dis to si/ui/di before consonant-initial words."""
    # no \b: fused compounds end in sis/tuit/dis too (ventsis->vennsi moun)
    return re.sub(r'(sis|uit|dis)$', lambda m: m.group(1)[:-1], spoken_num)

def _int_to_kreyol(n: int) -> str:
    if n == 0:
        return "zewo"
    if n < 0:
        return "mwens " + _int_to_kreyol(-n)

    parts = []

    if n >= 1_000_000_000:
        b = n // 1_000_000_000
        prefix = "yon" if b == 1 else _apply_consonant_elision(_int_to_kreyol(b))
        parts.append(f"{prefix} milya")
        n %= 1_000_000_000

    if n >= 1_000_000:
        m = n // 1_000_000
        prefix = "yon" if m == 1 else _apply_consonant_elision(_int_to_kreyol(m))
        parts.append(f"{prefix} milyon")
        n %= 1_000_000

    if n >= 1_000:
        k = n // 1_000
        if k == 1:
            parts.append("mil")
        else:
            prefix = _apply_consonant_elision(_int_to_kreyol(k))
            parts.append(f"{prefix} mil")
        n %= 1_000

    if n >= 100:
        c = n // 100
        if c == 1:
            parts.append("san")
        else:
            # Elides final consonant before 'san': 600 -> si san, 800 -> ui san
            hundreds_prefix = _apply_consonant_elision(ONES_COUNTING[c])
            parts.append(f"{hundreds_prefix} san")
        n %= 100

    if n > 0:
        if n < 20:
            parts.append(ONES_COUNTING[n])
        else:
            t = n // 10
            u = n % 10
            # MD fused spellings, NO hyphen: 21 venteyen 22 ventde 28 ventuit
            # 71 swasannonz 81 katrevenen 91 katrevenonz 99 katrevendiznef.
            if u == 0:
                parts.append(TENS[t])
            elif t in (7, 9):
                stem = "swasann" if t == 7 else "katreven"
                parts.append(stem + TEEN_SUFFIX[u])
            elif u == 1:
                if t == 8:
                    parts.append("katrevenen")  # NOT katreven eyen (MD)
                else:  # venteyen / tranteyen / karanteyen / senkanteyen / swasanteyen
                    parts.append(("vent" if t == 2 else TENS[t]) + "eyen")
            else:
                parts.append("ventuit" if (t,u)==(2,8) else STEM[t]+UNIT_SUFFIX[u])

    return " ".join(parts)

def _year_words(y: int) -> str:
    """bug23 year reading: unfused tens, no elision (2026 de mil vent sis,
    1804 mil uit san kat, 1492 mil kat san katrevendis de)."""
    tens = ["", "", "vent", "trant", "karant", "senkant", "swasant",
            "swasanndis", "katreven", "katrevendis"]
    parts = ["mil" if y < 2000 else f"{ONES_COUNTING[y // 1000]} mil"]
    h, r = (y // 100) % 10, y % 100
    if h:
        parts.append("san" if h == 1 else f"{ONES_COUNTING[h]} san")
    if r:
        parts.append(ONES_COUNTING[r] if r < 20 else
                     tens[r // 10] + (f" {ONES_COUNTING[r % 10]}" if r % 10 else ""))
    return " ".join(parts)

def _format_vowel_unit(num_str: str, unit_base: str) -> str:
    """Fuses numbers with vowel-initial units ('an', 'è', 'èdtan', 'òm', 'èktar')."""
    n = int(num_str.replace(",", ""))
    last_two = n % 100
    last_one = n % 10

    if n == 1:
        if unit_base in ("è", "èdtan"):
            return f"in{unit_base}"
        return f"enn{unit_base}"

    spoken = _int_to_kreyol(n)

    # Numbers > 1 ending in 1 (except 11): '-en' contracts to '-in' and fuses directly
    if last_one == 1 and last_two != 11:
        shifted = re.sub(r'en$', 'in', spoken)
        return f"{shifted}{unit_base}"

    # Numbers ending in 2, 3, 6 (not 12, 13, 16) or 10, 70, 90 -> fused z-liaison
    if (last_one in (2, 3, 6) and last_two not in (12, 13, 16)) or last_two in (10, 70, 90):
        spoken = re.sub(r'(sis|dis)$', lambda m: m.group(1)[:-1], spoken)  # fused-safe
        return f"{spoken}z{unit_base}"

    # Numbers ending in 4 (except 14) -> fused r-liaison
    if last_one == 4 and last_two != 14:
        return f"{spoken}r{unit_base}"

    # Numbers ending in 9 (including 19) -> f becomes v
    if last_one == 9:
        spoken = re.sub(r'(nèf|nef)$', lambda m: m.group(1)[:-1] + 'v', spoken)
        return f"{spoken}{unit_base}"

    # Numbers ending in 5, 7, 8 or 11-18 -> direct fusion
    if last_one in (5, 7, 8) or (11 <= last_two <= 18):
        return f"{spoken}{unit_base}"

    return f"{spoken} {unit_base}"

def _format_ordinal(num_str: str) -> str:
    """Converts 1ye, 2yèm, 3yèm, etc. into spoken Haitian Creole ordinals."""
    n = int(num_str.replace(",", ""))
    if n == 1:
        return "premye"
    spoken = _int_to_kreyol(n)
    if spoken.endswith("kat"):
        return spoken + "riyèm"
    if spoken.endswith(("nèf", "nef")):
        return spoken[:-3] + "nevyèm"
    if spoken.endswith(("de", "twa")):
        return spoken + "zyèm"
    if spoken.endswith("dis"):
        return spoken[:-1] + "zyèm"
    if spoken.endswith("e"):
        return spoken[:-1] + "yèm"
    return spoken + "yèm"

def _digits_to_kreyol(digits: str) -> str:
    """Reads a string of digits one-by-one in Haitian Creole using natural 'en' (e.g. '305' -> 'twa zewo senk')."""
    return " ".join("zewo" if d == "0" else ONES_COUNTING[int(d)] for d in digits)

def _format_haitian_phone_pairs(digits: str) -> str:
    """Reads an 8-digit Haitian phone number as 4 two-digit pairs."""
    pairs = [digits[i:i + 2] for i in range(0, 8, 2)]
    spoken_pairs = []
    for p in pairs:
        if p == "00":
            spoken_pairs.append("zewo zewo")
        elif p.startswith("0"):
            spoken_pairs.append(f"zewo {ONES_COUNTING[int(p[1])]}")
        else:
            spoken_pairs.append(_int_to_kreyol(int(p)))
    return ", ".join(spoken_pairs)


# --- Kreyòl normalizer bug-fix layer (bugs 1-14, lexicon v1.0.0) ---
# Parity: worker normalizeKreyolTextV2 = JS normalizeForOfflineTTS =
# python normalize_kreyol_text = native FatimanNormalize.
# Vectors: kreyol_test_vectors.json
def _kreyol_pre_fix(text):
    _map = []
    def protect(spoken):
        i = len(_map)
        pid = "zzpwoteksyon" + chr(97 + i % 26) + chr(97 + i // 26)
        _map.append((pid, spoken)); return pid
    def digits(s):
        return " ".join("zewo" if d == "0" else _int_to_kreyol(int(d)) for d in str(s))
    def clock(h, m, mer):
        hv, mv = int(h), int(m or 0)
        if hv > 24 or mv > 59 or (hv == 24 and mv != 0):
            return None
        period = ""
        if mer:
            pm = mer.lower().startswith("p")
            period = (" aswè" if 6 <= hv < 12 else " apremidi") if pm else " nan maten"
            if pm and hv < 12: hv += 12
            if not pm and hv == 12: hv = 0
        elif 13 <= hv < 24:
            period = " aswè" if hv >= 18 else " apremidi"
        if hv == 24: hv = 0
        if mv == 45:
            nh = (hv + 1) % 24
            base = "minwi" if nh == 0 else "midi" if nh == 12 else _format_vowel_unit(str(nh % 12 or 12), "è")
            return f"{base} mwens ka{period}"
        base = "minwi" if hv == 0 else "midi" if hv == 12 else _format_vowel_unit(str(hv % 12 or 12), "è")
        if not mv: return f"{base}{period}"
        if mv == 15: return f"{base} eka{period}"
        if mv == 30: return f"{base} edmi{period}"
        return f"{base} {_int_to_kreyol(mv)}{period}"
    out = str(text or "")
    # --- 1.8.0 (bug18 money/large, bug19 loanwords, bug20 markup-skip) ---
    out = re.sub(r"[\u00A0\u202F\u2009]", " ", out)
    out = re.sub(r"^\s*\[\^\d+\]:.*$", " ", out, flags=re.M)
    out = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", out)
    out = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", out)
    out = re.sub(r"\[\d+(?:\s*,\s*\d+)*\]", " ", out)
    out = re.sub(r"\[\^\d+\]", " ", out)
    out = re.sub(r"https?://\S+", " ", out, flags=re.I)
    out = re.sub(r"\bwww\.\S+", " ", out, flags=re.I)
    out = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", " ", out)
    out = re.sub(r"<[^>]+>", " ", out)
    out = re.sub(r"^\s{0,3}#{1,6}\s+", "", out, flags=re.M)
    out = re.sub(r"^\s*>\s?", "", out, flags=re.M)
    out = re.sub(r"^\s*[-*+\u2022]\s+", "", out, flags=re.M)
    out = out.replace("|", " ")
    out = re.sub(r"\*\*|__|~~|`", "", out)
    def _money_words(raw, unit):
        s = re.sub(r"[ ,](?=\d{3}\b)", "", str(raw))
        cents, whole = 0, s
        dm = re.match(r"^(\d+)[.,](\d{1,2})$", s)
        if dm:
            whole, cents = dm.group(1), int(dm.group(2).ljust(2, "0"))
        v = int(whole)
        if v == 0 and cents:
            return f"{_apply_consonant_elision(_int_to_kreyol(cents))} kòb"
        w = "yon" if v == 1 else _apply_consonant_elision(_int_to_kreyol(v))
        if cents:
            c = "yon" if cents == 1 else _apply_consonant_elision(_int_to_kreyol(cents))
            return f"{w} {unit} ak {c} kòb"
        return f"{w} {unit}"
    _NUM = r"(\d{1,3}(?:[ ,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)"
    out = re.sub(r"\$\s*(\d+(?:[.,]\d+)?)\s*([kKmM])\b",
                 lambda m: _money_words(str(round(float(m.group(1).replace(",", ".")) * (1000 if m.group(2) in "kK" else 1000000))), "dola"), out)
    out = re.sub(r"\$\s*" + _NUM, lambda m: _money_words(m.group(1), "dola"), out)
    out = re.sub(_NUM + r"\s*\$", lambda m: _money_words(m.group(1), "dola"), out)
    out = re.sub(_NUM + r"\s+(dollars?|dola ameriken|USD|dola|goud|HTG)\b",
                 lambda m: _money_words(m.group(1), "dola ameriken" if re.search(r"ameriken|USD", m.group(2), re.I) else "goud" if re.search(r"goud|HTG", m.group(2), re.I) else "dola"), out, flags=re.I)
    out = re.sub(r"\bUSD\s*" + _NUM, lambda m: _money_words(m.group(1), "dola ameriken"), out, flags=re.I)
    out = re.sub(r"\bHTG\s*" + _NUM, lambda m: _money_words(m.group(1), "goud"), out, flags=re.I)
    out = re.sub(r"€\s*" + _NUM, lambda m: _money_words(m.group(1), "ewo"), out)
    def _pct(m):
        s = re.sub(r"[ ,](?=\d{3}\b)", "", m.group(1))
        dm = re.match(r"^(\d+)[.,](\d+)$", s)
        if dm:
            return f"{_apply_consonant_elision(_int_to_kreyol(int(dm.group(1))))} pwen {digits(dm.group(2))} pousan"
        return f"{_apply_consonant_elision(_int_to_kreyol(int(s)))} pousan"
    out = re.sub(_NUM + r"\s*%", _pct, out)
    out = re.sub(r"\b(\d+(?:[.,]\d+)?)\s*k\b",
                 lambda m: _int_to_kreyol(round(float(m.group(1).replace(",", ".")) * 1000)), out, flags=re.I)
    out = re.sub(r"\b(\d{1,3})((?: \d{3})+)\s*-\s*(\d{1,3})((?: \d{3})+)\b",
                 lambda m: f"{_int_to_kreyol(int(m.group(1) + m.group(2).replace(' ', '')))} a {_int_to_kreyol(int(m.group(3) + m.group(4).replace(' ', '')))}", out)
    out = re.sub(r"\b(\d{1,3})((?: \d{3})+)\b",
                 lambda m: _int_to_kreyol(int(m.group(1) + m.group(2).replace(" ", ""))), out)
    out = re.sub(r"\b(\d+),(\d{1,2})(?!\d)",
                 lambda m: f"{_int_to_kreyol(int(m.group(1)))} vigil {digits(m.group(2))}", out)
    _BRAND = [("Jean-Jacques Dessalines","jan jak desalin"),("Jean Jacques Dessalines","jan jak desalin"),("Toussaint Louverture","tousen louvèti"),("Cap-Haïtien","kap ayisyen"),("Cap Haitien","kap ayisyen"),("Dessalines","desalin"),("Jean-Jacques","jan jak"),("Toussaint","tousen"),("Louverture","louvèti"),("Pétion","pesyon"),("Petion","pesyon"),("Christophe","kristòf"),("Deep Earth Charcoal","dip èrt tcharkol"),("Subterra Navy","sabtera nevi"),("Radiant Light Amber","redyant layt anmbè"),("Electric Conduit Gold","elektrik kondwit gold"),("Safety Industrial White","seyfti endistriyèl wayt"),("Mockup","mokap"),("ON","on"),("Juno7","jino sèt"),("Juno 7","jino sèt"),("HaitiLibre","ayiti lib"),
        ("AlterPresse","altè près"),("Le Nouvelliste","nouvèlis"),("Haitian Times","ayichyen taymz"),
        ("Radio Métropole","radyo metwopòl"),("Faces of Haiti","feyses òf ayiti"),("VOA","ve o a"),
        ("compas","konnpa"),("kompa","konnpa"),("konpa","konnpa"),("raboday","rabòday"),
        ("WhatsApp","watsap"),("TikTok","tiktòk"),("MonCash","monn kach"),("Natcash","nat kach"),
        ("Facebook","fesbouk"),("YouTube","youtoub"),("Grenadiers","grenadye"),
        ("Port-au-Prince","pòtoprens"),("Cap-Haïtien","kap ayisyen"),("Gonaïves","gonayiv"),
        ("Les Cayes","okay"),("Saint-Marc","sen mak"),("Petit-Goâve","tigwav"),
        ("Croix-des-Bouquets","kwadèboukè"),("Rezo Nodwes","rezo nòdwès")]
    for _w, _s in _BRAND:
        out = re.sub(r"(?<![A-Za-zÀ-ÿ0-9])" + re.escape(_w) + r"(?![A-Za-zÀ-ÿ0-9])", _s, out, flags=re.I)
    _LOAN = [("used car","youzd ka"),("real estate","riyel esteyt"),("down payment","dawn peyman"),
        ("credit score","kredi skò"),("merci beaucoup","mèsi anpil"),("por favor","pò favò"),
        ("buenos días","bwenos diyas"),("buenos dias","bwenos diyas"),("rendez-vous","randevou"),
        ("used","youzd"),("job","djòb"),("boss","bòs"),("store","stò"),("phone","fòn"),("text","tèks"),
        ("call","kòl"),("ride","rayd"),("deal","dil"),("closing","klozing"),("mortgage","mògèdj"),
        ("lease","lis"),("insurance","inchourans"),("appointment","apwentman"),("meeting","miting"),
        ("online","onlayn"),("website","websayt"),("download","dawnlod"),("upload","aplod"),
        ("password","paswòd"),("account","akawnt"),("business","biznis"),("cash","kach"),("check","tchèk"),
        ("loan","lòn"),("offer","ofè"),("buyer","bayè"),("seller","selè"),("money","mani"),
        ("thanks","tanks"),("please","pliz"),("sorry","sori"),("hello","elo"),("gracias","grasyas"),
        ("hola","ola"),("trabajo","trabaho"),("bonjour","bonjou"),("merci","mèsi"),("voilà","vwala"),
        ("toujours","toujou"),("déjà","deja")]
    out = re.sub(r"\bUSD\b", "dola ameriken", out)
    out = re.sub(r"\bHTG\b", "goud", out)
    for _w, _s in _LOAN:
        out = re.sub(r"(?<![A-Za-zÀ-ÿ])" + re.escape(_w) + r"(?![A-Za-zÀ-ÿ])", _s, out, flags=re.I)
    out = re.sub(r"\+509(\d{2})(\d{2})(\d{2})(\d{2})\b", r"+509 \1 \2 \3 \4", out)  # bug 9
    out = re.sub(r"\(\s*#[0-9A-Fa-f]{3,8}\s*\)", "", out)
    out = re.sub(r"#([0-9A-Fa-f]{3,8})\b", lambda m: protect("hash "+" ".join({"0":"zero","1":"one","2":"two","3":"three","4":"four","5":"five","6":"six","7":"seven","8":"eight","9":"nine"}.get(c,c.upper()) for c in m.group(1))), out)
    out = re.sub(r"(^|\n)\s*(\d{1,2})\.\s+(?=[A-ZÀ-Þ])", lambda m: m.group(1)+protect(_format_ordinal(m.group(2)))+", ", out)
    out = re.sub(r"\b(?:Dezyèm|Dezyem|2yèm|2|De)\s+Wa\s+(\d{1,3}):(\d{1,3})\b", lambda m: protect(f"dezyèm wa chapit {_int_to_kreyol(int(m.group(1)))}, vèsè {_int_to_kreyol(int(m.group(2)))}"), out, flags=re.I)
    out = re.sub(r'\b(Jan|Matye|Mak|Lik|Travay|Wom|Galat|Efez|Filip|Kolos|Ebre|Jak|Pyè|Jid|Revelasyon|Jenèz|Egzòd|Levitik|Nonb|Detewonòm|Jozwe|Jij|Rit|Samwèl|Wa|Kwonik|Ezra|Neemi|Estè|Jòb|Sòm|Pwovèb|Eklezias|Ezayi|Jeremi|Ezekyèl|Danyèl|Oze|Jowèl|Amòs|Jonas|Miche|Abakik|Sofoni|Zakari|Malachi)\s+(\d{1,3}):(\d{1,3})\b',
                 lambda m: protect(f"{m.group(1).lower()} chapit {_int_to_kreyol(int(m.group(2)))}, vèsè {_int_to_kreyol(int(m.group(3)))}"), out, flags=re.I)
    out = re.sub(r'\b(\d+)\.(\d+)\.(\d+)\b', lambda m: protect(f"{digits(m.group(1))} pwen {digits(m.group(2))} pwen {digits(m.group(3))}"), out)
    out = re.sub(r'\b(ZIP|kòd postal)\s*(\d{5})\b', lambda m: protect(f"{m.group(1).lower()} {digits(m.group(2))}"), out, flags=re.I)
    _dim = {"janvye":31,"fevriye":29,"mas":31,"avril":30,"me":31,"jen":30,"jiyè":31,"out":31,"septanm":30,"sektanm":30,"oktòb":31,"novanm":30,"desanm":31}
    def _date_guard(m):
        dv, mo, y = int(m.group(1)), m.group(2).lower(), m.group(3)
        mx = _dim[mo]
        if mo == "fevriye" and y:
            yy = int(y); mx = 29 if (yy % 4 == 0 and (yy % 100 != 0 or yy % 400 == 0)) else 28
        return protect(m.group(0)) if dv < 1 or dv > mx else m.group(0)
    out = re.sub(r'\b(\d{1,2})(?:ye|yèm|èm|eme|er|e)?\s+(janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|sektanm|oktòb|novanm|desanm)(?:\s+(\d{4}))?\b', _date_guard, out, flags=re.I)
    out = re.sub(r'\b(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?\b', lambda m: clock(m.group(1), m.group(2), m.group(3)) or protect(m.group(0)), out, flags=re.I)
    def _h_clock(m):
        if int(m.group(1)) > 24 or (m.group(2) and int(m.group(2)) > 59):
            return protect(m.group(0))
        return clock(m.group(1), m.group(2) or 0, None) or protect(m.group(0))
    out = re.sub(r'\b(\d{1,2})\s*(?:è|h)(?:\s*(\d{1,2}))?\b', _h_clock, out, flags=re.I)
    def frac_word(n, d):
        if d == 2: return "mwatye" if n == 1 else f"{_int_to_kreyol(n)} mwatye"
        if d == 3: return f"{'yon' if n == 1 else _int_to_kreyol(n)} tyè"
        if d == 4: return f"{'yon' if n == 1 else _int_to_kreyol(n)} ka"
        return f"{'yon' if n == 1 else _int_to_kreyol(n)} {_format_ordinal(str(d))}"
    out = re.sub(r'\b(\d+)\s+(\d+)/(\d+)\b(?!\s*/\d)', lambda m: f"{_int_to_kreyol(int(m.group(1)))} e {frac_word(int(m.group(2)), int(m.group(3)))}" if 0 < int(m.group(3)) <= 20 else m.group(0), out)
    out = re.sub(r'\b(\d+)/(\d+)\b(?!\s*/\d)', lambda m: frac_word(int(m.group(1)), int(m.group(2))) if 0 < int(m.group(2)) <= 20 else (f"{_int_to_kreyol(int(m.group(1)))} divize pa {_int_to_kreyol(int(m.group(2)))}" if int(m.group(2)) > 20 else m.group(0)), out)
    # Math operators: ×/* -> fwa, ÷ and spaced / -> divize pa, + -> plis, − and spaced -/– -> mwens, = -> egal
    out = re.sub(r'(?<=\d)\s*[×*]\s*(?=\d)', ' fwa ', out)
    out = re.sub(r'\s*×\s*', ' fwa ', out)
    out = re.sub(r'\s*÷\s*', ' divize pa ', out)
    out = re.sub(r'(?<=\d)\s+/\s+(?=\d)', ' divize pa ', out)
    out = re.sub(r'(?<=\d)\s*\+\s*(?=\d)', ' plis ', out)
    out = re.sub(r'(?<=\d)\s*\u2212\s*(?=\d)', ' mwens ', out)
    out = re.sub(r'(?<=\d)\s+[-\u2013]\s+(?=\d)', ' mwens ', out)
    out = re.sub(r'\s*=\s*', ' egal ', out)
    out = re.sub(r'\b(\d+)\.(\d+)\s+(an|èdtan|òm|èktar)\b', lambda m: f"{_int_to_kreyol(int(m.group(1)))} pwen {digits(m.group(2))} {m.group(3).lower()}", out, flags=re.I)
    out = re.sub(r'[$€]\s*0\.(\d{1,2})\b', lambda m: f"{_apply_consonant_elision(_int_to_kreyol(int(m.group(1).ljust(2, '0'))))} kòb", out)
    out = re.sub(r'€\s*(\d[\d,]*(?:\.\d+)?)', lambda m: f"{'yon' if float(m.group(1).replace(',', '')) == 1 else _apply_consonant_elision(_int_to_kreyol(int(float(m.group(1).replace(',', '')))))} ewo", out)
    out = re.sub(r'(?<![\d\w])[-\u2212]\s*(\d[\d,]*(?:\.\d+)?)', lambda m: f"mwens {_int_to_kreyol(int(float(m.group(1).replace(',', ''))))}", out)
    out = re.sub(r'(?<![\d-])(1\d{3}|2\d{3})\s*-\s*(1\d{3}|2\d{3})(?![\d-])',
                 lambda m: f"{_year_words(int(m.group(1)))} a {_year_words(int(m.group(2)))}", out)  # bug23 year range
    out = re.sub(r'(?<![\d-])\b(\d{1,4})\s*-\s*(\d{1,4})\b(?!\s*-\s*\d)', lambda m: f"{_int_to_kreyol(int(m.group(1)))} a {_int_to_kreyol(int(m.group(2)))}", out)
    out = re.sub(r'\bMme\.?(?=\s|$)', 'madanm', out)
    out = re.sub(r'\bM\.(?=\s|$)', 'mesye', out)
    # --- bug23: initials/acronyms + years (historic names in _BRAND) ---
    # Known initials expand first, then letter-spell, never read as a word.
    # RRH = BRH garble -> BRH expansion + BRH letters. ESPN/FL letter-spell.
    _b23words = re.findall(r"[A-Za-zÀ-ÿ]+", out)
    _b23caps = [w for w in _b23words if re.fullmatch(r"[A-Z]{2,}", w)]
    _b23headline = len(_b23caps) >= 3 and len(_b23caps) / max(len(_b23words), 1) > 0.7
    _INITIALS = {"IPN": "enstiti pedagojik nasyonal, i pe èn",
        "CEP": "konsèy elektoral pwovizwa, se e pe",
        "BRH": "bank repiblik dayiti, be èr ach", "RRH": "bank repiblik dayiti, be èr ach",
        "PNH": "polis nasyonal dayiti, pe èn ach", "ESPN": "i ès pi èn", "FL": "èf èl",
        "BAZ": "baz", "OK": "oke", "TV": "te ve", "USA": "etazini", "ONU": "onu",
        "CAD": "dola kanadyen", "EUR": "ewo", "BRL": "reyal"}
    out = re.sub(r"(?<![A-Za-zÀ-ÿ0-9])(?:[A-Za-z]\.){1,4}[A-Za-z]\.(?![A-Za-zÀ-ÿ0-9])",
                 lambda m: _INITIALS.get(m.group(0).replace(".", "").upper(), m.group(0)), out)
    out = re.sub(r"(?<![A-Za-zÀ-ÿ0-9])(IPN|CEP|BRH|RRH|PNH|ESPN|FL|BAZ|OK|TV|USA|ONU|CAD|EUR|BRL)(?![A-Za-zÀ-ÿ0-9])",
                 lambda m: _INITIALS[m.group(0).upper()], out, flags=re.I)
    # Years 1000-2999 unfused/no elision; quantity context keeps counting
    # form; money/percent consumed above, invalid dates protected above.
    out = re.sub(r"(?<![\d.,-])(1\d{3}|2\d{3})(?![\d.,-])(?!\s+(?:moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè|an|èdtan|òm|èktar|dola|goud|ewo|eur|cad|brl|pousan)\b)",
                 lambda m: _year_words(int(m.group(0))), out, flags=re.I)
    _LETTER = {"A":"a","B":"be","C":"se","D":"de","E":"e","F":"èf","G":"je","H":"ach","I":"i","J":"ji","K":"ka","L":"èl","M":"èm","N":"èn","O":"o","P":"pe","Q":"ki","R":"èr","S":"ès","T":"te","U":"u","V":"ve","W":"doub ve","X":"iks","Y":"i grèk","Z":"zèd"}
    _KEEP_CAPS = set("ON AI UTC GMT EST EDT AM PM KM KG CM MIN SEC ZIP WIFI EMAIL FAQ AYITI HAITI RADIO POLIS MOUN FANM GASON DEMEN MATEN ASWE ANPIL POUKI BYEN FASIL NOUVO GRAN PITI TOUT KOTE PEYI LETA VIL NON WI LA LE DE AN AK POU SOU NAN KI SE PA GEN MWEN OU LI NOU YO SA TA TE AP FIN SOT VIN ALE RETE DI FE WE MACHE WOUT KAY LIV TAB MAS AVRIL ME JEN OUT LENDI MADI JEDI SAMDI NEWS LIVE FREE BEST SALE OPEN JUNO THE AND FOR WITH FROM THIS THAT YOUR YOU ARE NOT BUT ALL CAN WAS ONE OUR DAY HAS HIS HOW MAN NEW NOW OLD SEE TWO WAY WHO DID ITS LET PUT SAY SHE TOO USE LES DES UNE EST DANS POUR AVEC SUR PAR PLUS NOUS VOUS ILS ELLE DIRE VOIR VENIR ALLER TENIR AIMER VIVRE LIRE JOUER VILLE PAYS JOUR NUIT HOMME FEMME ECOLE TEMPS MONDE VIE MORT AMOUR PAIX TERRE CIEL LUNE EAU FEU AIR VENT PLUIE NEIGE FROID CHAUD GRAND PETIT BEAU JOLI BON JEUNE VIEUX AUTRE MEME TRES PEU TROP BIEN MAL VITE FORT FAIBLE PLEIN VIDE HAUT BAS LONG COURT LARGE CHER RICHE TRISTE LEKOL PALE MANJE BWE DORMI LEVE CHITA KANPE KOURI JWENN PRAN BAY METE WETE RIVE PATI ANTRE SOTI MONTE TONBE VOYE MANDE TANDE GADE KOUTE SONJE BLIYE PANSE KWE VLE KAPAB DWE SEL LOT MENM CHAK GWO TI KOUT WO BA CHO DOUS PWOP SAL NEF VEN SAN MIL DIS ONZ DOUZ TREZ KATOZ KENZ SEZ SI UI EN TWA KAT SENK SIS SET UIT OKAP OKAY BIB PASTE JEZI KRIS SEN GOL BALON EKIP MATCH JWE LAJAN KOB DOLA GOUD PRI VANN ACHTE PEYE YON ARETE".split())
    if _b23headline:  # all-caps line = words, not acronyms (idempotent)
        out = re.sub(r"(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,}(?![A-Za-zÀ-ÿ0-9])",
                     lambda m: m.group(0) if m.group(0) in _KEEP_CAPS else m.group(0).lower(), out)
    else:  # unknown all-caps 2-5 letters: French-style letter names
        out = re.sub(r"(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,5}(?![A-Za-zÀ-ÿ0-9])",
                     lambda m: m.group(0) if m.group(0) in _KEEP_CAPS else
                     " ".join(_LETTER[c] for c in m.group(0)), out)
    return out, _map

def _kreyol_post_fix(text, _map):
    out = str(text or "")
    for pid, spoken in (_map or []):
        out = re.sub(pid, spoken, out, flags=re.I)
    for _a,_b in [("venteyen","vanteyen"),("ventde","vantde"),("venttwa","vanttwa"),
        ("ventkat","vantkat"),("ventsenk","vantsenk"),("ventsis","vantsis"),
        ("ventset","vantset"),("ventuit","vantuit"),("ventnef","vantnef")]:
        out = re.sub(r"\b"+_a+r"\b", _b, out, flags=re.I)
    return out


_HYPH_SUFFIX = {"sèt": "set", "nèf": "nef", "trèz": "trez", "katòz": "katoz",
                "sèz": "sez", "disèt": "diset", "diznèf": "diznef", "uit": "tuit"}
def _fuse_hyphen_compounds(text):
    """LLM/display hyphenated compounds -> MD fused: venn-senk->ventsenk,
    swasant-onz->swasannonz, vent-en->venteyen, katreven-en->katrevenen."""
    def rep(m):
        stem, suf = m.group(1).lower(), m.group(2).lower()
        suf = _HYPH_SUFFIX.get(suf, suf)
        if stem in ("vent","venn"):
            return "venteyen" if suf=="en" else "ventuit" if suf in ("tuit","uit") else "vent"+suf
        if stem == "swasant":
            return "swasanteyen" if suf == "en" else "swasann" + suf
        if stem in ("trant", "karant", "senkant") and suf != "en":
            stem = stem[:-1] + "nn" if stem == "trant" else stem[:-2] + "ann"
            stem = {"trann": "trann", "karaann": "karann", "senkaann": "senkann"}.get(stem, stem)
        if suf == "en" and stem != "katreven":
            return stem + "eyen"
        return stem + suf
    return re.sub(r"\b(venn|vent|trant|trann|karant|karann|senkant|senkann|swasann|swasant|katreven)-"
                  r"(en|de|twa|kat|senk|sis|sèt|set|uit|tuit|nèf|nef|dis|onz|douz|trèz|trez|katòz|katoz|kenz|sèz|sez|disèt|diset|dizuit|diznèf|diznef)\b",
                  rep, text, flags=re.I)

def normalize_kreyol_text(text: str) -> str:
    """Normalizes phone numbers, dates, ordinals, fractions, time/durations, currency, percentages, and numbers into native Haitian Creole."""
    text = _fuse_hyphen_compounds(str(text or ""))
    text, _pre_map = _kreyol_pre_fix(text)
    # 1a. Haitian Phone Numbers: optional +509 followed by 8 digits (2xxx, 3xxx, 4xxx, 5xxx)
    def _ht_phone_repl(match: re.Match) -> str:
        prefix = "plis senk san nèf, " if match.group(1) else ""
        digits = "".join(match.group(2, 3, 4, 5))
        return f"{prefix}{_format_haitian_phone_pairs(digits)}"

    text = re.sub(
        r'(?<!\d)(\+?509[\s.-]?)?\b([2345]\d)[\s.-]?(\d{2})[\s.-]?(\d{2})[\s.-]?(\d{2})\b(?!\d)',
        _ht_phone_repl,
        text
    )

    # 1b. US / North American Phone Numbers: e.g. "(305) 555-1234", "772-555-0199", "+1 305 555 1234"
    def _us_phone_repl(match: re.Match) -> str:
        has_cc = match.group(1) is not None
        area, exch, line = match.group(2), match.group(3), match.group(4)
        spoken = f"{_digits_to_kreyol(area)}, {_digits_to_kreyol(exch)}, {_digits_to_kreyol(line)}"
        return f"plis en, {spoken}" if has_cc else spoken

    text = re.sub(
        r'(?<!\d)(?:(\+?1)[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-](\d{4})\b(?!\d)',
        _us_phone_repl,
        text
    )

    # 1c. Other International Phone Numbers: e.g. "+33 1 42 68 55 22"
    def _intl_phone_repl(match: re.Match) -> str:
        cc = match.group(1)
        rest_groups = re.findall(r'\d+', match.group(2))
        cc_spoken = _int_to_kreyol(int(cc)) if len(cc) <= 2 else _digits_to_kreyol(cc)
        body_spoken = ", ".join(_digits_to_kreyol(g) for g in rest_groups)
        return f"plis {cc_spoken}, {body_spoken}"

    text = re.sub(
        r'(?<!\d)\+(\d{1,3})((?:[\s.-]\(?\d{1,4}\)?){2,5})\b(?!\d)',
        _intl_phone_repl,
        text
    )

    # 2. Calendar Dates: e.g., "1ye janvye 2026", "1 janvye 2026", "15 oktòb 1995"
    def _date_repl(match: re.Match) -> str:
        day_val = int(match.group(1))
        month_str = match.group(2).lower()
        year_str = match.group(3)

        day_spoken = "premye" if day_val == 1 else _int_to_kreyol(day_val)
        if year_str:
            year_spoken = _int_to_kreyol(int(year_str))
            return f"{day_spoken} {month_str} {year_spoken}"
        return f"{day_spoken} {month_str}"

    text = re.sub(
        rf'\b(\d{{1,2}})\s*(?:ye|yèm|èm|eme|er|e)?\s+({KREYOL_MONTHS})(?:\s+(\d{{4}}))?\b',
        _date_repl,
        text,
        flags=re.IGNORECASE
    )

    # 3. Common spoken fractions (1/2, 1/4, 3/4)
    fractions = {
        r'\b1/2\b': 'mwatye',
        r'\b1/4\b': 'yon ka',
        r'\b3/4\b': 'twa ka',
    }
    for pat, repl in fractions.items():
        text = re.sub(pat, repl, text)

    # 4. Ordinals (1ye, 1e, 2yèm, 3yèm, 21yèm)
    text = re.sub(
        r'\b(\d+)\s*(?:ye|yèm|èm|eme|er|e)\b',
        lambda m: _format_ordinal(m.group(1)),
        text,
        flags=re.IGNORECASE
    )

    # 5. Vowel-initial units: an, èdtan, òm, èktar
    text = re.sub(
        r'\b(\d{1,3}(?:,\d{3})*|\d+)\s+(an|èdtan|òm|èktar)\b',
        lambda m: _format_vowel_unit(m.group(1), m.group(2).lower()),
        text,
        flags=re.IGNORECASE
    )

    # 6. Clock times with optional minutes: "1h", "1è", "2h15", "2h30", "21è"
    def _clock_repl(match: re.Match) -> str:
        hr_str = match.group(1)
        min_str = match.group(2)
        hr_val = int(hr_str)
        if hr_val == 0:
            hr_spoken = "minwi"
        elif hr_val == 12:
            hr_spoken = "midi"
        else:
            hr_spoken = _format_vowel_unit(hr_str, "è")

        if not min_str or int(min_str) == 0:
            return hr_spoken
        min_val = int(min_str)
        if min_val == 15:
            return f"{hr_spoken} eka"
        if min_val == 30:
            return f"{hr_spoken} edmi"
        return f"{hr_spoken} {_int_to_kreyol(min_val)}"

    text = re.sub(
        r'\b(\d{1,2})\s*(?:è|h)(?:\s*(\d{1,2}))?\b',
        _clock_repl,
        text,
        flags=re.IGNORECASE
    )

    # 7. Currency ($25 -> venn-senk dola, HTG 6 -> si goud, $1 -> yon dola)
    def _currency_repl(match: re.Match, unit: str) -> str:
        raw = match.group(1).replace(",", "")
        if "." in raw:
            whole, frac = raw.split(".", 1)
            w_val = int(whole) if whole else 0
            w_str = "yon" if w_val == 1 else _apply_consonant_elision(_int_to_kreyol(w_val))
            f_val = int(frac.ljust(2, "0")[:2])
            if f_val > 0:
                f_str = "yon" if f_val == 1 else _apply_consonant_elision(_int_to_kreyol(f_val))
                return f"{w_str} {unit} ak {f_str} kòb"
            return f"{w_str} {unit}"
        val = int(raw)
        spoken = "yon" if val == 1 else _apply_consonant_elision(_int_to_kreyol(val))
        return f"{spoken} {unit}"

    text = re.sub(
        r'\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)',
        lambda m: _currency_repl(m, "dola"),
        text
    )
    text = re.sub(
        r'\bHTG\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)',
        lambda m: _currency_repl(m, "goud"),
        text,
        flags=re.IGNORECASE
    )

    # 8. Percentages (e.g., 6% -> si pousan, 15% -> kenz pousan)
    def _pct_repl(match: re.Match) -> str:
        raw = match.group(1).replace(",", "")
        if "." in raw:
            whole, frac = raw.split(".", 1)
            w_words = _apply_consonant_elision(_int_to_kreyol(int(whole))) if whole else "zewo"
            f_words = " ".join("zewo" if d == "0" else ONES_COUNTING[int(d)] for d in frac)
            return f"{w_words} pwen {f_words} pousan"
        spoken = _apply_consonant_elision(_int_to_kreyol(int(raw)))
        return f"{spoken} pousan"

    text = re.sub(
        r'(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*%',
        _pct_repl,
        text
    )

    # 9. Emphatic / pronominal "1" -> "youn" ("1 sèlman", "sèl 1", or "1" at the end of a clause/sentence)
    text = re.sub(r'\b1\s+(sèlman)\b', r'youn \1', text, flags=re.IGNORECASE)
    text = re.sub(r'\b(sèl)\s+1\b', r'\1 youn', text, flags=re.IGNORECASE)
    text = re.sub(r'(?<!,)\s+\b1\b(?=[.!?;:]|$)', ' youn', text)

    # 10. Consonant elision & 'yon' article before common consonant-initial nouns
    text = re.sub(
        rf'\b(\d{{1,3}}(?:,\d{{3}})*|\d+)\s+({CONSONANT_ELISION_NOUNS})\b',
        lambda m: f"{'yon' if int(m.group(1).replace(',', '')) == 1 else _apply_consonant_elision(_int_to_kreyol(int(m.group(1).replace(',', ''))))} {m.group(2)}",
        text,
        flags=re.IGNORECASE
    )

    # 11. Any remaining "1" before a consonant-initial word (indefinite article "yon")
    text = re.sub(
        r'\b1\s+(?=[bcdfghjklmnpqrstvwxyz])',
        'yon ',
        text,
        flags=re.IGNORECASE
    )

    # 12. Remaining decimals & counting integers ("1, 2, 3" -> "en, de, twa")
    def _replace_number(match: re.Match) -> str:
        raw = match.group(0).replace(",", "")
        if "." in raw:
            whole, frac = raw.split(".", 1)
            whole_words = _int_to_kreyol(int(whole)) if whole else "zewo"
            frac_words = " ".join("zewo" if d == "0" else ONES_COUNTING[int(d)] for d in frac)
            return f"{whole_words} pwen {frac_words}"
        return _int_to_kreyol(int(raw))

    text = re.sub(r'\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+(?:\.\d+)?\b', _replace_number, text)
    text = re.sub(r'([gG])(?=[eèéêiyEÈÉÊIY])', r'\1u', text)  # hard-g, tts only
    return _kreyol_post_fix(re.sub(r'\s+', ' ', text).strip(), _pre_map)
