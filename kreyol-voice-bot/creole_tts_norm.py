"""Haitian Creole TTS text normalizer shared by fatiman_server.py and hf-space/app.py.

Fixes the two root causes of mispronounced TTS output in Fatiman-TTS-v2:
  1. Converts dates, times, currencies, percentages, temperatures, ranges, ordinals,
     decimals, and integers to space-separated Haitian Creole words (no hyphens).
  2. Replaces smart apostrophes, strips emojis/markdown, expands acronyms, and lowercases
     stray ALL-CAPS words so the Unigram tokenizer never spells words letter-by-letter.
"""

from __future__ import annotations

import re

try:
    from kreyol_normalizer_v2 import normalize_kreyol_text as _normalize_v2
except Exception:
    _normalize_v2 = None

HT_ONES = [
    "zewo", "youn", "de", "twa", "kat", "senk", "sis", "sèt", "uit", "nèf",
    "dis", "onz", "douz", "trèz", "katòz", "kenz", "sèz", "disèt", "dizuit", "diznèf",
]

HT_MONTHS = [
    "", "janvye", "fevriye", "mas", "avril", "me", "jen",
    "jiyè", "out", "sektanm", "oktòb", "novanm", "desanm",
]

_TENS_BASE = {2: "ven", 3: "trant", 4: "karant", 5: "senkant", 6: "swasant"}
_TENS_JOIN = {2: "ven", 3: "trann", 4: "karann", 5: "senkann", 6: "swasann"}

_ACRONYMS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bB-A-Z\b", re.IGNORECASE), "Baz"),
    (re.compile(r"\bBAZ\b"), "Baz"),
    (re.compile(r"\b(?:UTC|GMT|EST|EDT)\b"), ""),
    (re.compile(r"\bOK\b"), "oke"),
    (re.compile(r"\b(?:Wi-Fi|WIFI)\b", re.IGNORECASE), "wayfay"),
    (re.compile(r"\bPDF\b"), "pe de èf"),
    (re.compile(r"\bSMS\b"), "ès èm ès"),
    (re.compile(r"\bGPS\b"), "je pe ès"),
    (re.compile(r"\bURL\b"), "u èr èl"),
    (re.compile(r"\bAPI\b"), "a pe i"),
    (re.compile(r"\bAI\b"), "e ay"),
    (re.compile(r"\bTV\b"), "te ve"),
    (re.compile(r"\b(?:USA|U\.S\.A\.?|U\.S\.?)\b"), "Etazini"),
    (re.compile(r"\bUSD\b"), "dola ameriken"),
    (re.compile(r"\bDr\."), "doktè"),
    (re.compile(r"\bMme\.?"), "madanm"),
    (re.compile(r"\bM\."), "mesye"),
    (re.compile(r"\bp\.\s*ex\.?", re.IGNORECASE), "pa egzanp"),
]

_EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]+")


def ht_int_to_words(n: int | str) -> str:
    try:
        num = int(float(n))
    except (ValueError, TypeError):
        return str(n)
    if num < 0:
        return f"mwens {ht_int_to_words(abs(num))}"
    if num < 20:
        return HT_ONES[num]
    if num < 70:
        tens, rem = divmod(num, 10)
        base, join = _TENS_BASE[tens], _TENS_JOIN[tens]
        if rem == 0:
            return base
        if rem == 1:
            return f"{base}teyen"
        return f"{join} {HT_ONES[rem]}"
    if num < 80:
        rem = num - 60
        return "swasanndis" if rem == 10 else f"swasann {HT_ONES[rem]}"
    if num < 100:
        rem = num - 80
        if rem == 0:
            return "katre ven"
        if rem == 1:
            return "katre ven en"
        return f"katre ven {HT_ONES[rem]}"
    if num < 1000:
        hundreds, rem = divmod(num, 100)
        head = "san" if hundreds == 1 else f"{HT_ONES[hundreds]} san"
        return head if rem == 0 else f"{head} {ht_int_to_words(rem)}"
    if num < 1_000_000:
        thousands, rem = divmod(num, 1000)
        head = "mil" if thousands == 1 else f"{ht_int_to_words(thousands)} mil"
        return head if rem == 0 else f"{head} {ht_int_to_words(rem)}"
    if num < 1_000_000_000:
        millions, rem = divmod(num, 1_000_000)
        head = "yon milyon" if millions == 1 else f"{ht_int_to_words(millions)} milyon"
        return head if rem == 0 else f"{head} {ht_int_to_words(rem)}"
    return str(n)


def ht_time_to_words(hour_str: str, min_str: str | None, ampm: str | None) -> str:
    h = int(hour_str)
    m = int(min_str or "0")
    mer = (ampm or "").lower().replace(".", "").strip()
    period = ""
    if mer == "am":
        if h == 12:
            return "minwi" if m == 0 else f"minwi {ht_int_to_words(m)}"
        period = " dimaten"
    elif mer == "pm":
        if h == 12:
            return "midi" if m == 0 else f"midi {ht_int_to_words(m)}"
        period = " laprèmidi" if h < 6 else " aswè"
    elif h >= 12:
        if h == 12:
            return "midi" if m == 0 else f"midi {ht_int_to_words(m)}"
        if h == 24:
            return "minwi" if m == 0 else f"minwi {ht_int_to_words(m)}"
        period = " laprèmidi" if h < 18 else " aswè"
        h -= 12
    elif h == 0:
        return "minwi" if m == 0 else f"minwi {ht_int_to_words(m)}"
    hour_spoken = {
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
    }
    h_word = hour_spoken.get(h, f"{ht_int_to_words(h)} è")
    m_word = "" if m == 0 else f" {ht_int_to_words(m)}"
    return f"{h_word}{m_word}{period}"


def ht_date_to_words(day: str, month: str, year: str) -> str | None:
    d, m, y = int(day), int(month), int(year)
    if not (1 <= m <= 12 and 1 <= d <= 31):
        return None
    d_word = "premye" if d == 1 else ht_int_to_words(d)
    y_word = ht_int_to_words(y if y >= 1000 else 2000 + y)
    return f"{d_word} {HT_MONTHS[m]} {y_word}"


def normalize_for_creole_tts(text: str) -> str:
    out = str(text or "")
    out = re.sub(r"<think>[\s\S]*?</think>", "", out, flags=re.IGNORECASE)
    out = re.sub(r"```[\s\S]*?```", " Men kòd la anba a. ", out)
    out = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", out)
    out = re.sub(r"[`*_#>~|]", " ", out)
    out = out.replace("\u00a0", " ").replace("\u202f", " ")
    out = out.replace("\u2011", "-")
    out = out.replace("\u2018", "'").replace("\u2019", "'").replace("\u02bc", "'")
    out = out.replace("\u201c", "").replace("\u201d", "")
    out = out.replace("\u2013", ", ").replace("\u2014", ", ")
    out = _EMOJI_RE.sub(" ", out)

    for pattern, repl in _ACRONYMS:
        out = pattern.sub(repl, out)

    # ISO dates: 2026-12-27
    out = re.sub(
        r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b",
        lambda m: ht_date_to_words(m.group(3), m.group(2), m.group(1)) or m.group(0),
        out,
    )
    # Slash dates: 12/27/2026 or 27/12/2026
    def _slash_date(m: re.Match[str]) -> str:
        a, b, y = m.group(1), m.group(2), m.group(3)
        na, nb = int(a), int(b)
        if na > 12 and nb <= 12:
            return ht_date_to_words(a, b, y) or m.group(0)
        return ht_date_to_words(b, a, y) or m.group(0)

    out = re.sub(r"\b(\d{1,2})/(\d{1,2})/(\d{2,4})\b", _slash_date, out)

    # Times: 7:25 AM, 14:05, 7h30
    out = re.sub(
        r"\b(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?\b",
        lambda m: ht_time_to_words(m.group(1), m.group(2), m.group(3)),
        out,
        flags=re.IGNORECASE,
    )
    if _normalize_v2 is None:
        out = re.sub(
            r"\b(\d{1,2})\s*h\s*(\d{2})?\b",
            lambda m: ht_time_to_words(m.group(1), m.group(2), ""),
            out,
            flags=re.IGNORECASE,
        )

    # Temperatures
    out = re.sub(
        r"(-?\d+(?:\.\d+)?)\s*°\s*F\b",
        lambda m: f"{ht_int_to_words(round(float(m.group(1))))} degre farenayt",
        out,
        flags=re.IGNORECASE,
    )
    out = re.sub(
        r"(-?\d+(?:\.\d+)?)\s*°\s*C\b",
        lambda m: f"{ht_int_to_words(round(float(m.group(1))))} degre sèlsiyis",
        out,
        flags=re.IGNORECASE,
    )

    # Apply native Haitian Creole normalizer v2 (phones, fractions, ordinals, vowel-unit
    # fusions, clock times, currency w/ kòb, percentages, consonant elision, assimilation)
    if _normalize_v2 is not None:
        out = _normalize_v2(out)

    # Currencies (fallback for trailing "HTG" or standalone symbols)
    def _usd(m: re.Match[str]) -> str:
        int_part = m.group(1).replace(",", "").replace(" ", "")
        dec = m.group(2)
        dec_part = f" {ht_int_to_words(int(dec))}" if dec else ""
        return f"{ht_int_to_words(int_part)} dola{dec_part}"

    out = re.sub(r"\$\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d+))?", _usd, out)
    out = re.sub(
        r"\bHTG\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)\b",
        lambda m: f"{ht_int_to_words(m.group(1).replace(',', '').replace(' ', ''))} goud",
        out,
        flags=re.IGNORECASE,
    )
    out = re.sub(
        r"(\d{1,3}(?:[,\s]\d{3})+|\d+)\s*HTG\b",
        lambda m: f"{ht_int_to_words(m.group(1).replace(',', '').replace(' ', ''))} goud",
        out,
        flags=re.IGNORECASE,
    )

    # Percentages
    def _pct(m: re.Match[str]) -> str:
        int_part = m.group(1).replace(",", "").replace(" ", "")
        dec = m.group(2)
        dec_part = f" pwen {' '.join(HT_ONES[int(d)] for d in dec)}" if dec else ""
        return f"{ht_int_to_words(int_part)}{dec_part} pousan"

    out = re.sub(r"(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d+))?\s*%", _pct, out)

    # Numeric ranges: 1-3 -> youn a twa
    out = re.sub(
        r"\b(\d+)\s*-\s*(\d+)\b",
        lambda m: f"{ht_int_to_words(m.group(1))} a {ht_int_to_words(m.group(2))}",
        out,
    )

    # Ordinals
    def _ordinal(m: re.Match[str]) -> str:
        num = int(m.group(1))
        if num == 1:
            return "premye"
        if num == 2:
            return "dezyèm"
        if num == 3:
            return "twazyèm"
        if num == 4:
            return "katriyèm"
        w = ht_int_to_words(num)
        return f"{w[:-1]}yèm" if w.endswith("e") and len(w) > 2 else f"{w}yèm"

    out = re.sub(r"\b1\s*(?:ye|er|st|e)\b", "premye", out, flags=re.IGNORECASE)
    out = re.sub(
        r"\b(\d+)\s*(?:yèm|èm|ème|nd|rd|th)\b",
        _ordinal,
        out,
        flags=re.IGNORECASE,
    )

    # Decimals
    def _dec(m: re.Match[str]) -> str:
        int_part = m.group(1).replace(",", "").replace(" ", "")
        dec_words = " ".join(HT_ONES[int(d)] for d in m.group(2))
        return f"{ht_int_to_words(int_part)} pwen {dec_words}"

    out = re.sub(r"\b(-?\d{1,3}(?:[,\s]\d{3})+|-?\d+)\.(\d+)\b", _dec, out)

    # Duration & years with authentic Haitian Creole number liaisons
    hour_liaison = {
        1: "yon èdtan", 2: "de zèdtan", 3: "twa zèdtan", 4: "kat èdtan",
        5: "senk èdtan", 6: "siz èdtan", 7: "sèt èdtan", 8: "uit èdtan",
        9: "nèv èdtan", 10: "diz èdtan", 11: "onz èdtan", 12: "douz èdtan",
    }
    year_liaison = {
        1: "yon an", 2: "de zan", 3: "twa zan", 4: "kat an",
        5: "senk an", 6: "siz an", 7: "sèt an", 8: "uit an",
        9: "nèv an", 10: "diz an", 11: "onz an", 12: "douz an",
    }
    out = re.sub(
        r"\b(\d+)\s*(?:hours?|hrs?|heures?|èdtan)\b",
        lambda m: hour_liaison.get(int(m.group(1)), f"{ht_int_to_words(m.group(1))} èdtan"),
        out,
        flags=re.IGNORECASE,
    )
    out = re.sub(
        r"\b(\d+)\s*(?:years?|yrs?|ans?|an|lane)\b",
        lambda m: year_liaison.get(int(m.group(1)), f"{ht_int_to_words(m.group(1))} an"),
        out,
        flags=re.IGNORECASE,
    )

    # Integers
    out = re.sub(
        r"(?<!\w)(-?\d{1,3}(?:[,\s]\d{3})+|-?\d+)\b",
        lambda m: ht_int_to_words(m.group(1).replace(",", "").replace(" ", "")),
        out,
    )

    # Apply liaisons even when numbers were already spelled out
    for pattern, repl in (
        (r"\bde\s+èdtan\b", "de zèdtan"),
        (r"\btwa\s+èdtan\b", "twa zèdtan"),
        (r"\bsis\s+èdtan\b", "siz èdtan"),
        (r"\bnèf\s+èdtan\b", "nèv èdtan"),
        (r"\bdis\s+èdtan\b", "diz èdtan"),
        (r"\bde\s+è\b", "de zè"),
        (r"\btwa\s+è\b", "twa zè"),
        (r"\bsis\s+è\b", "siz è"),
        (r"\bnèf\s+è\b", "nèv è"),
        (r"\bdis\s+è\b", "diz è"),
        (r"\bde\s+an\b", "de zan"),
        (r"\btwa\s+an\b", "twa zan"),
        (r"\bsis\s+an\b", "siz an"),
        (r"\bnèf\s+an\b", "nèv an"),
        (r"\bdis\s+an\b", "diz an"),
    ):
        out = re.sub(pattern, repl, out, flags=re.IGNORECASE)

    # Contextual "youn" (counting) vs "yon" (before a noun, unit, or pre-nominal adjective)
    out = re.sub(
        r"\byoun\s+(dola|goud|milyon|milya|minit|segond|èdtan|jou|jounen|semèn|mwa|lane|an|fwa|moun|pwen|degre|pousan|liv|kay|mo|fraz|bagay|kote|tan|lè|è|bèl|gwo|ti|gran|bon|vye|nouvo|move|piti|nwit|maten|sware|ide|pwoblèm|solisyon|zanmi|fanmi|peyi|vil)\b",
        r"yon \1",
        out,
        flags=re.IGNORECASE,
    )

    # Unambiguous Haitian Creole IPN accent fixes for natural TTS pronunciation
    for pattern, repl in (
        (r"\bkreyol\b", "kreyòl"),
        (r"\bmesi\b", "mèsi"),
        (r"\bproblem\b", "pwoblèm"),
        (r"\bpwoblem\b", "pwoblèm"),
        (r"\btelefon\b", "telefòn"),
        (r"\bkombyen\b", "konbyen"),
        (r"\bpoukisa'w\b", "poukisa w"),
        (r"\bkijan'w\b", "kijan w"),
        (r"\bpaske'l\b", "paske l"),
        (r"\bpou'w\b", "pou w"),
        (r"\bpou'm\b", "pou m"),
        (r"\bdi'm\b", "di m"),
        (r"\bede'm\b", "ede m"),
    ):
        out = re.sub(pattern, repl, out, flags=re.IGNORECASE)

    # Normalize Unicode NFC, strip zero-width chars, expand ligatures (FR/EN/ES/PT)
    import unicodedata
    out = unicodedata.normalize("NFC", out)
    out = re.sub(r"[\u200B-\u200D\uFEFF]", "", out)
    out = out.replace("œ", "oe").replace("Œ", "Oe").replace("æ", "ae").replace("Æ", "Ae").replace("ß", "ss")

    # Expand common multilingual abbreviations & units so voices never spell them out
    for pattern, repl in (
        (r"\bU\.S\.A\.?(?=\s|[.,!?;:)\]]|$)", "Etazini"),
        (r"\bU\.S\.?(?=\s|[.,!?;:)\]]|$)", "Etazini"),
        (r"\bO\.N\.U\.?(?=\s|[.,!?;:)\]]|$)", "onu"),
        (r"\bN\.Y\.?(?=\s|[.,!?;:)\]]|$)", "New York"),
        (r"\bD\.C\.?(?=\s|[.,!?;:)\]]|$)", "Disi"),
        (r"\bDr\.", "Doktè"),
        (r"\bMr\.", "Misye"),
        (r"\bMrs\.", "Madanm"),
        (r"\bMs\.", "Madmwazèl"),
        (r"\bMme\.?(?=\s|[.,!?;:)\]]|$)", "Madanm"),
        (r"\bMlle\.?(?=\s|[.,!?;:)\]]|$)", "Madmwazèl"),
        (r"\bMgr\.?(?=\s|[.,!?;:)\]]|$)", "Monseyè"),
        (r"\bProf\.", "Pwofesè"),
        (r"\bSt\.", "Sen"),
        (r"\bSte\.", "Sent"),
        (r"\bAve\.?(?=\s|[.,!?;:)\]]|$)", "Avni"),
        (r"\bBlvd\.?(?=\s|[.,!?;:)\]]|$)", "Boulva"),
        (r"\bvs\.?(?=\s|[.,!?;:)\]]|$)", "kont"),
        (r"\betc\.", "ak lòt ankò"),
        (r"\be\.g\.", "pa egzanp"),
        (r"\bi\.e\.", "sa vle di"),
        (r"\bp\.ex\.", "pa egzanp"),
        (r"\bNo\.\s*(?=\d)", "nimewo "),
        (r"\bn°\s*(?=\d)", "nimewo "),
        (r"\bUSD\b", "dola ameriken"),
        (r"\bHTG\b", "goud"),
        (r"\bCAD\b", "dola kanadyen"),
        (r"\bEUR\b", "ewo"),
        (r"\bBRL\b", "reyal"),
        (r"\bkm\b", "kilomèt"),
        (r"\bkg\b", "kilo"),
        (r"\bcm\b", "santimèt"),
        (r"\bmin\b", "minit"),
        (r"\bsec\b", "segond"),
        (r"\bPDF\b", "dokiman pdf"),
        (r"\bFAQ\b", "kesyon souvan"),
        (r"\bGPS\b", "lokalizasyon"),
        (r"\bSMS\b", "mesaj tèks"),
        (r"\bAI\b", "entèlijans atifisyèl"),
    ):
        out = re.sub(pattern, repl, out, flags=re.IGNORECASE)

    # Haitian Creole 'g' is ALWAYS hard /ɡ/ (like "gue"/"guerre"), NEVER soft /ʒ/ ("j"),
    # even before front vowels (e, è, é, ê, i, y). Idempotent.
    out = re.sub(r"([gG])(?=[eèéêiyEÈÉÊIY])", r"\1u", out)

    # Collapse dotted acronyms & clean hyphens between letters
    out = re.sub(r"\b([A-Za-z])\.([A-Za-z])\.([A-Za-z])\.?", r"\1\2\3", out)
    out = re.sub(r"([a-zA-Zà-ÿÀ-Ÿ])-([a-zA-Zà-ÿÀ-Ÿ])", r"\1 \2", out)

    # Lowercase stray ALL-CAPS words >= 3 chars so Fatiman pronounces instead of spelling
    out = re.sub(r"\b[A-ZÀ-Ÿ]{3,}\b", lambda m: m.group(0).lower(), out)
    # Turn "B-A-Z" / "BAZ" into natural spoken "Baz"
    out = re.sub(r"\b[Bb]\s*[- .]?\s*[Aa]\s*[- .]?\s*[Zz]\b", "Baz", out)
    # Smooth apostrophe contractions so basic voices never spell or pause awkwardly
    out = re.sub(r"\b([mwlnytbdjsMWLNYTBDJS])['’]([a-zA-Zà-ÿÀ-Ÿ])", r"\1 \2", out)

    # Strip raw URLs & emails so TTS never reads "http colon slash slash"
    out = re.sub(r"https?://\S+", " lyen an ", out, flags=re.IGNORECASE)
    out = re.sub(r"\bwww\.\S+", " ", out, flags=re.IGNORECASE)
    out = re.sub(r"\S+@\S+\.\S+", " imèl la ", out)

    # Convert meaningful symbols to natural spoken Haitian Creole
    out = re.sub(r"\s*&\s*", " ak ", out)
    out = re.sub(r"\s*\+\s*", " plis ", out)
    out = re.sub(r"\s*=\s*", " egal ", out)
    out = re.sub(r"\s*×\s*", " fwa ", out)
    out = re.sub(r"\s*(?:->|=>|→|⇒)\s*", ", ", out)
    out = out.replace("…", ". ")

    # Remove brackets, quotes, bullets, slashes, and misc symbols that models read aloud
    out = re.sub(r"[()\[\]{}<>\"«»„“”`~^*_\\|/@#$•·▪▸►✓✔✗✘★☆°§¶†‡]", " ", out)
    out = re.sub(r"[:;]+", ", ", out)
    out = re.sub(r"\.{2,}", ". ", out)
    out = re.sub(r"!{2,}", "! ", out)
    out = re.sub(r"\?{2,}", "? ", out)
    out = re.sub(r",{2,}", ", ", out)
    out = re.sub(r"[-–—]+", " ", out)
    # Keep apostrophes only inside words/contractions (m', w', l', n')
    out = re.sub(r"(?<![a-zA-Zà-ÿÀ-Ÿ])'|'(?![a-zA-Zà-ÿÀ-Ÿ])", " ", out)
    # Final strict whitelist: letters, digits, spaces, contractions, single . , ! ?
    out = re.sub(r"[^a-zA-Zà-ÿÀ-Ÿ0-9'.,!?\s]", " ", out)
    out = re.sub(r"(?:\s*,\s*)+", ", ", out)
    out = re.sub(r"\s+([.,!?])", r"\1", out)
    out = re.sub(r"^[.,!?\s]+", "", out)
    out = re.sub(r"\s{2,}", " ", out)
    return out.strip()
