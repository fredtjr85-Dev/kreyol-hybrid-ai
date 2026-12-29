# Reviewed 2026-12-29 (static): stdlib only, no network/file/eval.
# Reference only, NOT executed in app/worker. Useful rules ported to
# web/app.js correction + expressive interjections; see handoff doc.
"""
============================================================================
KREYOL_VOICE_SUITE.PY — Unified Haitian Creole TTS + STT Engine (v5.0)
============================================================================
Drop-in, zero-dependency Python module for Cloudflare Python Workers,
FastAPI/Flask servers, and local Fatiman-TTS-v2 / Whisper pipelines.

INCLUDES:
1. TTS Text Normalizer (`normalize_full_kreyol_tts` & `parse_chunk_tags`):
   - Unicode/quotes, abbreviations, ALL-CAPS emphasis, Haitian/US/Intl phones
   - Calendar dates, fractions, ordinals, vowel-initial liaisons (an, è, èdtan)
   - Clock times, currency ($ / HTG), percentages, consonant elision
   - Contractions (m'ap -> map, n'a -> na, sa'k -> sak)
   - Cultural interjections (tchuiips, ayayay, mezami, enben, wouch, ayibobo)
   - Proverbs (pwovèb), regional banter, lodyans storytelling cues, reduplication
   - Structured prosody tag injection ([story], [proverb], [bright], [emphasis], [pause:XXX])
   - Tag parser (`parse_chunk_tags`) returning clean Kreyòl text + DSP metadata

2. STT Transcript Post-Processor & Inverse Text Normalizer (`post_process_kreyol_stt`):
   - Fixes common ASR/Whisper phonetic hallucinations in Kreyòl
     (e.g., "sak pasé" -> "sak pase", "m ap" -> "m'ap", "bon jour" -> "bonjou")
   - Restores proper Haitian Creole orthography (è, ò, an, en, on, oun)
   - Inverse Text Normalization (ITN): spoken currency/percentages -> digits
     ("venn-senk dola" -> "$25", "senk san goud" -> "HTG 500")
   - Auto-punctuation & sentence capitalization restoration

3. Pure-Python / Standard-Library .WAV Mastering & Stitching (`build_prosody_wav_bytes`):
   - Stitches float32/int16 PCM chunks with [pause:XXX] silences, gentle soft-knee
     peak limiting, and exports valid 16-bit mono RIFF .WAV bytes with zero external deps.
============================================================================
"""

import io
import math
import re
import struct
import unicodedata
from typing import Dict, List, Optional, Tuple, Union

# ============================================================================
# SHARED LEXICONS & CONSTANTS
# ============================================================================

ONES_COUNTING = [
    "", "en", "de", "twa", "kat", "senk", "sis", "sèt", "uit", "nèf",
    "dis", "onz", "douz", "trèz", "katòz", "kenz", "sèz", "disèt", "dizuit", "diznèf"
]

TENS = [
    "", "", "ven", "trant", "karant", "senkant", "swasant", "swasanndis", "katreven", "katrevendis"
]

KREYOL_MONTHS = r"janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|oktòb|novanm|desanm"

CONSONANT_ELISION_NOUNS = (
    r"moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit"
)

CAPS_EXCLUSIONS = {"HTG", "USD", "TTS", "STT", "ASR", "AI", "OK", "TV", "CD", "SMS", "GPS", "ONNX", "PWA"}

ABBREVIATIONS = [
    (r"\bDr\.", "Doktè"),
    (r"\bMdm\.", "Madanm"),
    (r"\bM\.", "Mesye"),
    (r"\bMsye\b", "Mesye"),
    (r"\bSen\.", "Senatè"),
    (r"\bDep\.", "Depite"),
    (r"\bSt\.", "Sen"),
    (r"\bSte\.", "Sent"),
    (r"\betc\.", "eksetera"),
    (r"\bP\.S\.", "Pòs skriptòm"),
]

CONTRACTIONS = [
    (r"\bm['’]ap\b", "map"),
    (r"\bw['’]ap\b", "wap"),
    (r"\bl['’]ap\b", "lap"),
    (r"\bn['’]ap\b", "nap"),
    (r"\by['’]ap\b", "yap"),
    (r"\bk['’]ap\b", "kap"),
    (r"\bm['’]a\b", "ma"),
    (r"\bn['’]a\b", "na"),
    (r"\bsa['’]k\b", "sak"),
    (r"\bki['’]sa\b", "kisa"),
    (r"\bp['’]ap\b", "pap"),
    (r"\bp['’]oko\b", "poko"),
    (r"\bd['’]lo\b", "dlo"),
    (r"\bm['’]pral\b", "m pral"),
    (r"\bn['’]pral\b", "n pral"),
]

EXPRESSIVE_RULES = [
    # 1. Sucking teeth / exasperation
    (r"\b(t?ch+u*i+p+s*)\b[!?.]*", "tchwiiiips... [pause:450] "),
    (r"\b(a+l+a+\s+t+r+a+k+a+)\b[!?.]*", "[emphasis] a-la tra-ka! "),
    (r"\b(g+a+d+e?\s+k+o+z+e+)\b[!?.]*", "[emphasis] ga-de ko-ze! "),

    # 2. Shock, pain & dramatic exclamation
    (r"\b(a+y+a+y+a+y+)\b[!?.]*", "[bright] a-ya-yay! "),
    (r"\b(w+o+u+y+|w+a+y+)\b[!?.]*", "[bright] wouuy! "),
    (r"\b(w+o+u+c+h+)\b[!?.]*", "[bright] wouch! "),
    (r"\b(t+o+n+n+è+)\b[!?.]*", "[emphasis] ton-nè! "),
    (r"\b(b+o+n+d+y+e+\s+p+a+p+a+)\b[!?.]*", "[emphasis] Bon-dye pa-pa! "),
    (r"\b(j+e+z+i+\s+m+a+r+i+\s+j+o+z+è+f+)\b[!?.]*", "[emphasis] Je-zi Ma-ri Jo-zèf! "),

    # 3. Conversational fillers, hesitation & irony
    (r"\b(e+n+b+e+n+|e+b+y+e+n+)\b[,]*", "en-ben, "),
    (r"\b(a+n+h+a+n+)\b[,]*", "an-han, "),
    (r"\b(e+n+f+e+n+)\b[,]*", "en-fen, "),
    (r"\b(k+ò+m+\s+k+w+a+)\b[,]*", "kòm kwa, "),
    (r"\b(a+n+n+\s+w+è+)\b[.,]*", "ann wè... [pause:400] "),
    (r"\b(s+a+\s+w+\s+t+a+n+d+e+\s+a+)\b[,]*", "sa w tan-de a, "),

    # 4. Classic Haitian Proverbs (Pwovèb)
    (r"\b(piti\s+piti\s+zwazo\s+fè\s+nich\s+li)\b[.!]*", "[proverb] pi-ti, pi-ti, zwa-zo fè nich li. [pause:450] "),
    (r"\b(dèyè\s+mòn\s+gen\s+mòn)\b[.!]*", "[proverb] dè-yè mòn, gen mòn. [pause:450] "),
    (r"\b(men\s+anpil\s+chay\s+pa\s+lou)\b[.!]*", "[proverb] men an-pil, chay pa lou! [pause:400] "),
    (r"\b(bèl\s+dan\s+pa\s+di\s+zanmi)\b[.!]*", "[proverb] bèl dan, pa di zan-mi. [pause:450] "),
    (r"\b(tout\s+bèt\s+jennen\s+mòde)\b[.!]*", "[proverb] tout bèt jen-nen, mò-de. [pause:400] "),

    # 5. Cultural vocatives, respect, street greetings & regional banter
    (r"\b(m+e+z+a+n*m+i+)\b[!?.]*", "[bright] me-zan-mi! "),
    (r"\b(m+o+n+c+h+è+)\b[,]*", "mon-chè, "),
    (r"\b(m+a+c+h+è+)\b[,]*", "ma-chè, "),
    (r"\b(b+ò+s+\s+m+w+e+n+)\b[,]*", "bòs mwen, "),
    (r"\b(s+a+k+\s+p+a+s+e+)\b[!?]*", "sak pase! [pause:260] "),
    (r"\b(s+a+\s+k\s*['’]?\s*a+p\s+fèt)\b[!?]*", "sa kap fèt? [pause:260] "),
    (r"\b(kòman\s+ou\s+ye|kòman\s+w\s+ye)\b[!?]*", "kò-man ou ye? [pause:260] "),
    (r"\b(n+['’]?a+p+\s+b+o+u+l+e+)\b[!.]*", "[bright] nap boule! "),
    (r"\b(k+e+n+b+e+\s+l+a+)\b[!.]*", "[emphasis] ken-be la! "),
    (r"\b(p+a+\s+l+a+g+e+)\b[!.]*", "[emphasis] pa la-ge! "),
    (r"\b(p+a+\s+g+e+n+\s+p+w+o+b+l+è+m+)\b[!.]*", "[bright] pa gen pwo-blèm! "),
    (r"\b(a+\s+p+a+p+a+)\b[!?.]*", "[bright] a pa-pa! "),
    (r"\b(a+n+v+e+r+i+t+e+)\b[!.,]*", "[emphasis] an-ve-ri-te! "),
    (r"\b(s+a+\s+w+\s+r+e+g+l+e+)\b[!?]*", "sa w re-gle? "),
    (r"\b(p+a+\s+b+l+i+y+e+)\b[,!]*", "[emphasis] pa bli-ye, "),

    # 6. Celebration, relief & Lodyans storytelling cues
    (r"\b(a+y+i+b+o+b+o+)\b[!?.]*", "[bright] a-yi-bo-bo! "),
    (r"\b(k+r+i+k+)\b[!?]*", "[story] Krik? [pause:450] "),
    (r"\b(k+r+a+k+)\b[!?]*", "[bright] Krak! "),
    (r"\b(t+i+m+\s*-?\s*t+i+m+)\b[!?]*", "[story] Tim-tim? [pause:450] "),
    (r"\b(b+w+a+\s+c+h+è+c+h+)\b[!?]*", "[bright] Bwa chèch! "),
    (r"\b(v+w+a+l+a+\s+y+o+n+\s+j+o+u+)\b[.,]*", "[story] vwa-la yon jou... [pause:500] "),
    (r"\b(k+o+u+t+e+\s+b+y+e+n+)\b[!.,]*", "[emphasis] kou-te byen! [pause:350] "),
    (r"\b(l+è+\s+s+a+\s+a+)\b[,]*", "[story] lè sa a, [pause:300] "),
    (r"\b(s+e+\s+k+o+n+s+a+)\b[,]*", "[story] se kon-sa, [pause:300] "),
    (r"\b(o+\s+o+)\b[!?]*", "[bright] o-o! "),
    (r"\b(e{2,}y+)\b[!?]*", "[bright] eeey! "),
    (r"\b(o+u+f+)\b[!?.]*", "ouuuf... [pause:450] "),

    # 7. Emphatic reduplication (custom syllable splits)
    (r"\b(anpil)\s+\1\b", "an-pil, an-pil"),
    (r"\b(piti)\s+\1\b", "pi-ti, pi-ti"),
    (r"\b(vit)\s+\1\b", "vit, vit"),
    (r"\b(dousman)\s+\1\b", "dous-man, dous-man"),
]

# ============================================================================
# PART 1: TTS TEXT NORMALIZATION (NUMBERS, DATES, PHONES, PROSODY & SLANG)
# ============================================================================

def _apply_consonant_elision(spoken_num: str) -> str:
    return re.sub(r"\b(sis|uit|dis)$", lambda m: m.group(1)[:-1], spoken_num)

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
        parts.append("mil" if k == 1 else f"{_apply_consonant_elision(_int_to_kreyol(k))} mil")
        n %= 1_000

    if n >= 100:
        c = n // 100
        parts.append("san" if c == 1 else f"{_apply_consonant_elision(ONES_COUNTING[c])} san")
        n %= 100

    if n > 0:
        if n < 20:
            parts.append(ONES_COUNTING[n])
        else:
            t, u = divmod(n, 10)
            if t in (7, 9):
                rem = 10 + u
                if t == 7:
                    parts.append("swasant-onz" if rem == 11 else f"swasann-{ONES_COUNTING[rem]}")
                else:
                    parts.append(f"katreven-{ONES_COUNTING[rem]}")
            else:
                if u == 0:
                    parts.append(TENS[t])
                elif u == 1 and t != 8:
                    stem = "vent" if t == 2 else TENS[t]
                    parts.append(f"{stem}eyen")
                else:
                    if t == 2:
                        stem = "vent" if u in (1, 8, 9) else "venn"
                    elif t == 6:
                        stem = "swasant" if u in (1, 8, 9) else "swasann"
                    else:
                        stem = TENS[t]
                    parts.append(f"{stem}-{ONES_COUNTING[u]}")
    return " ".join(parts)

def _format_vowel_unit(num_str: str, unit_base: str) -> str:
    n = int(num_str.replace(",", ""))
    last_two, last_one = n % 100, n % 10
    if n == 1:
        return f"in{unit_base}" if unit_base in ("è", "èdtan") else f"enn{unit_base}"

    spoken = _int_to_kreyol(n)
    if last_one == 1 and last_two != 11:
        return f"{re.sub(r'en$', 'in', spoken)}{unit_base}"
    if (last_one in (2, 3, 6) and last_two not in (12, 13, 16)) or last_two in (10, 70, 90):
        spoken = re.sub(r"(sis|dis)$", lambda m: m.group(1)[:-1], spoken)
        return f"{spoken}z{unit_base}"
    if last_one == 4 and last_two != 14:
        return f"{spoken}r{unit_base}"
    if last_one == 9:
        return f"{re.sub(r'nèf$', 'nèv', spoken)}{unit_base}"
    if last_one in (5, 7, 8) or (11 <= last_two <= 18):
        return f"{spoken}{unit_base}"
    return f"{spoken} {unit_base}"

def _format_ordinal(num_str: str) -> str:
    n = int(num_str.replace(",", ""))
    if n == 1:
        return "premye"
    spoken = _int_to_kreyol(n)
    if spoken.endswith("kat"):
        return spoken + "riyèm"
    if spoken.endswith("nèf"):
        return spoken[:-3] + "nevyèm"
    if spoken.endswith(("de", "twa")):
        return spoken + "zyèm"
    if spoken.endswith("dis"):
        return spoken[:-1] + "zyèm"
    if spoken.endswith("e"):
        return spoken[:-1] + "yèm"
    return spoken + "yèm"

def _digits_to_kreyol(digits: str) -> str:
    return " ".join("zewo" if d == "0" else ONES_COUNTING[int(d)] for d in digits)

def _format_haitian_phone_pairs(digits: str) -> str:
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

def _apply_caps_emphasis(text: str) -> str:
    def _caps_repl(match: re.Match) -> str:
        word = match.group(1)
        if word in CAPS_EXCLUSIONS:
            return word
        return f"[emphasis] , {word.lower()}!"

    return re.sub(r"(?<![A-ZÀÈÒÇ])\b([A-ZÀÈÒÇ]{2,})\b(?![A-ZÀÈÒÇ])", _caps_repl, text)

def _apply_general_reduplication(text: str) -> str:
    return re.sub(r"\b([a-zàèòç]{3,})\s+\1\b", r"\1, \1", text, flags=re.IGNORECASE)

def normalize_kreyol_text(text: str) -> str:
    """Normalizes phone numbers, dates, ordinals, fractions, clock times, currency, percentages, and numbers."""
    # 1a. Haitian Phone Numbers
    text = re.sub(
        r"(?<!\d)(\+?509[\s.-]?)?\b([2345]\d)[\s.-]?(\d{2})[\s.-]?(\d{2})[\s.-]?(\d{2})\b(?!\d)",
        lambda m: f"{'plis senk san nèf, ' if m.group(1) else ''}{_format_haitian_phone_pairs(''.join(m.group(2, 3, 4, 5)))}",
        text,
    )
    # 1b. US / North American Phone Numbers
    text = re.sub(
        r"(?<!\d)(?:(\+?1)[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-](\d{4})\b(?!\d)",
        lambda m: f"{'plis en, ' if m.group(1) else ''}{_digits_to_kreyol(m.group(2))}, {_digits_to_kreyol(m.group(3))}, {_digits_to_kreyol(m.group(4))}",
        text,
    )
    # 1c. Other International Phone Numbers
    def _intl_phone_repl(m: re.Match) -> str:
        cc = m.group(1)
        rest_groups = re.findall(r"\d+", m.group(2))
        cc_spoken = _int_to_kreyol(int(cc)) if len(cc) <= 2 else _digits_to_kreyol(cc)
        return f"plis {cc_spoken}, {', '.join(_digits_to_kreyol(g) for g in rest_groups)}"

    text = re.sub(r"(?<!\d)\+(\d{1,3})((?:[\s.-]\(?\d{1,4}\)?){2,5})\b(?!\d)", _intl_phone_repl, text)

    # 2. Calendar Dates
    def _date_repl(m: re.Match) -> str:
        day_val = int(m.group(1))
        day_spoken = "premye" if day_val == 1 else _int_to_kreyol(day_val)
        year_str = m.group(3)
        if year_str:
            return f"{day_spoken} {m.group(2).lower()} {_int_to_kreyol(int(year_str))}"
        return f"{day_spoken} {m.group(2).lower()}"

    text = re.sub(
        rf"\b(\d{{1,2}})\s*(?:ye|yèm|e)?\s+({KREYOL_MONTHS})(?:\s+(\d{{4}}))?\b",
        _date_repl,
        text,
        flags=re.IGNORECASE,
    )

    # 3. Fractions
    for pat, repl in ((r"\b1/2\b", "mwatye"), (r"\b1/4\b", "yon ka"), (r"\b3/4\b", "twa ka")):
        text = re.sub(pat, repl, text)

    # 4. Ordinals
    text = re.sub(r"\b(\d+)\s*(?:ye|yèm|e)\b", lambda m: _format_ordinal(m.group(1)), text, flags=re.IGNORECASE)

    # 5. Vowel-initial units
    text = re.sub(
        r"\b(\d{1,3}(?:,\d{3})*|\d+)\s+(an|èdtan|òm|èktar)\b",
        lambda m: _format_vowel_unit(m.group(1), m.group(2).lower()),
        text,
        flags=re.IGNORECASE,
    )

    # 6. Clock times
    def _clock_repl(m: re.Match) -> str:
        hr_val = int(m.group(1))
        hr_spoken = "minwi" if hr_val == 0 else ("midi" if hr_val == 12 else _format_vowel_unit(m.group(1), "è"))
        min_str = m.group(2)
        if not min_str or int(min_str) == 0:
            return hr_spoken
        min_val = int(min_str)
        if min_val == 15:
            return f"{hr_spoken} eka"
        if min_val == 30:
            return f"{hr_spoken} edmi"
        return f"{hr_spoken} {_int_to_kreyol(min_val)}"

    text = re.sub(r"\b(\d{1,2})\s*(?:è|h)(?:\s*(\d{2}))?\b", _clock_repl, text, flags=re.IGNORECASE)

    # 7. Currency
    def _currency_repl(m: re.Match, unit: str) -> str:
        raw = m.group(1).replace(",", "")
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
        return f"{'yon' if val == 1 else _apply_consonant_elision(_int_to_kreyol(val))} {unit}"

    text = re.sub(r"\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)", lambda m: _currency_repl(m, "dola"), text)
    text = re.sub(
        r"\b(?:HTG|G)\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)",
        lambda m: _currency_repl(m, "goud"),
        text,
        flags=re.IGNORECASE,
    )

    # 8. Percentages
    def _pct_repl(m: re.Match) -> str:
        raw = m.group(1).replace(",", "")
        if "." in raw:
            whole, frac = raw.split(".", 1)
            w_words = _int_to_kreyol(int(whole)) if whole else "zewo"
            return f"{w_words} pwen {_digits_to_kreyol(frac)} pousan"
        return f"{_apply_consonant_elision(_int_to_kreyol(int(raw)))} pousan"

    text = re.sub(r"(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*%", _pct_repl, text)

    # 9. Emphatic / pronominal "1" -> "youn"
    text = re.sub(r"\b1\s+(sèlman)\b", r"youn \1", text, flags=re.IGNORECASE)
    text = re.sub(r"\b(sèl)\s+1\b", r"\1 youn", text, flags=re.IGNORECASE)
    text = re.sub(r"(?<!,)\s+\b1\b(?=[.!?;:]|$)", " youn", text)

    # 10. Consonant elision & 'yon' article
    text = re.sub(
        rf"\b(\d{{1,3}}(?:,\d{{3}})*|\d+)\s+({CONSONANT_ELISION_NOUNS})\b",
        lambda m: f"{'yon' if int(m.group(1).replace(',', '')) == 1 else _apply_consonant_elision(_int_to_kreyol(int(m.group(1).replace(',', ''))))} {m.group(2)}",
        text,
        flags=re.IGNORECASE,
    )

    # 11. Remaining "1" before consonant -> "yon"
    text = re.sub(r"\b1\s+(?=[bcdfghjklmnpqrstvwxyz])", "yon ", text, flags=re.IGNORECASE)

    # 12. Remaining decimals & integers
    def _replace_number(m: re.Match) -> str:
        raw = m.group(0).replace(",", "")
        if "." in raw:
            whole, frac = raw.split(".", 1)
            return f"{_int_to_kreyol(int(whole)) if whole else 'zewo'} pwen {_digits_to_kreyol(frac)}"
        return _int_to_kreyol(int(raw))

    text = re.sub(r"\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+(?:\.\d+)?\b", _replace_number, text)
    return re.sub(r"\s+", " ", text).strip()

def normalize_full_kreyol_tts(raw_text: str) -> List[str]:
    """
    Full TTS text normalization pipeline returning prosody-tagged sentence chunks.
    """
    if not raw_text:
        return []

    # Step 1: Unicode & Quote Standardization
    text = unicodedata.normalize("NFC", raw_text)
    text = re.sub(r"[\u2018\u2019\u02BC]", "'", text)
    text = re.sub(r"[\u201C\u201D]", '"', text)
    text = re.sub(r"\s+", " ", text).strip()

    # Step 2: Expand Abbreviations
    for pat, repl in ABBREVIATIONS:
        text = re.sub(pat, repl, text, flags=re.IGNORECASE)

    # Step 3: ALL-CAPS Emphasis
    text = _apply_caps_emphasis(text)

    # Step 4: Numeric, date, currency, liaison & phone normalizer
    text = normalize_kreyol_text(text)

    # Step 5: Contractions
    for pat, repl in CONTRACTIONS:
        text = re.sub(pat, repl, text, flags=re.IGNORECASE)

    # Step 6a: Cultural Interjections, Proverbs, Regional Slang & Storytelling Cues
    for pat, repl in EXPRESSIVE_RULES:
        text = re.sub(pat, repl, text, flags=re.IGNORECASE)

    # Step 6b: General Reduplication
    text = _apply_general_reduplication(text)

    # Step 7: Whitelist prosody punctuation AND bracketed [tags:value]
    text = re.sub(r"[^a-zA-ZàèòÀÈÒçÇ0-9\s.,!?\-'\[\]:]", " ", text)
    text = re.sub(r",\s*,+", ",", text)
    text = re.sub(r"!+", "!", text)
    text = re.sub(r"\s+([,.!?])", r"\1", text)
    text = re.sub(r"\s+", " ", text).strip()

    # Split at sentence boundaries while keeping trailing ellipses and [pause:XXX] tags attached
    return [c.strip() for c in re.split(r"(?<=[.!?])\s+(?!\.\.\.|\[pause:\d+\])", text) if c.strip()]

def parse_chunk_tags(tagged_chunk: str) -> Dict[str, Union[str, float]]:
    """
    Strips [tags] so Fatiman-TTS-v2 receives pure Kreyòl text while returning
    exact prosody parameters (pause_sec, playback_rate, presence_db, warmth_db).
    """
    pause_ms = 220
    playback_rate = 1.0
    presence_db = 0.0
    warmth_db = 0.0

    pause_match = re.search(r"\[pause:(\d+)\]", tagged_chunk, flags=re.IGNORECASE)
    if pause_match:
        pause_ms = int(pause_match.group(1))
    elif tagged_chunk.strip().endswith("..."):
        pause_ms = 450
    elif tagged_chunk.strip().endswith("?"):
        pause_ms = 320
    elif tagged_chunk.strip().endswith("!"):
        pause_ms = 280

    if re.search(r"\[bright\]", tagged_chunk, flags=re.IGNORECASE):
        playback_rate = 1.04
        presence_db = 2.5
    elif re.search(r"\[emphasis\]", tagged_chunk, flags=re.IGNORECASE):
        playback_rate = 1.02
        presence_db = 2.0
        warmth_db = 1.0
    elif re.search(r"\[(story|proverb)\]", tagged_chunk, flags=re.IGNORECASE):
        playback_rate = 0.96
        warmth_db = 2.0

    clean_text = re.sub(r"\[[^\]]+\]", "", tagged_chunk)
    clean_text = re.sub(r"\s+", " ", clean_text).strip()

    return {
        "clean_text": clean_text,
        "pause_sec": pause_ms / 1000.0,
        "playback_rate": playback_rate,
        "presence_db": presence_db,
        "warmth_db": warmth_db,
    }

# ============================================================================
# PART 2: SPEECH-TO-TEXT (STT) POST-PROCESSOR & ORTHOGRAPHY RESTORER
# ============================================================================

STT_PHONETIC_CORRECTIONS = [
    # 1. Common French-biased ASR / Whisper misspellings -> Official Haitian Kreyòl
    (r"\bbon\s*jour\b", "bonjou"),
    (r"\bbon\s*soir\b", "bonswa"),
    (r"\bmer\s*ci\b", "mèsi"),
    (r"\bsa\s*k\s*pas[eé]\b", "sak pase"),
    (r"\bn['’]?ap\s*boul[eé]\b", "n'ap boule"),
    (r"\bkom[ae]n\s*(ou|w)\s*y[eé]\b", r"kòman \1 ye"),
    (r"\bpas\s*ke\b", "paske"),
    (r"\bkon\s*sa\b", "konsa"),
    (r"\ban\s*pil\b", "anpil"),
    (r"\bti\s*moun\b", "timoun"),
    (r"\bgran\s*moun\b", "granmoun"),
    (r"\bme\s*zan\s*mi\b", "mezami"),
    (r"\bmon\s*ch[eè]\b", "monchè"),
    (r"\bma\s*ch[eè]\b", "machè"),
    (r"\ben\s*ben\b", "enben"),
    (r"\ba\s*yi\s*bo\s*bo\b", "ayibobo"),
    (r"\btch?u*i+p+s*\b", "tchuiips"),

    # 2. Restore official Kreyòl grave accents (è, ò) dropped by generic ASR models
    (r"\b([fpstmlvkbd])e\b", lambda m: f"{m.group(1).lower()}è"),
    (r"\b([bfkmpst])o\b", lambda m: f"{m.group(1).lower()}ò"),
    (r"\bprobl[eè]m\b", "pwoblèm"),
    (r"\bprob\s*lem\b", "pwoblèm"),
    (r"\bjam[eè]\b", "jamè"),

    # 3. Standardize split contractions from STT ("m ap" -> "m'ap", "n ap" -> "n'ap")
    (r"\b([mwlnyk])\s+ap\b", r"\1'ap"),
    (r"\b([mn])\s+a\b", r"\1'a"),
    (r"\bsa\s+k\b", "sa'k"),
    (r"\bp\s+ap\b", "p'ap"),
    (r"\bp\s+oko\b", "p'oko"),
]

SPOKEN_WORD_TO_DIGIT = {
    "zewo": 0, "en": 1, "youn": 1, "yon": 1, "de": 2, "twa": 3, "kat": 4,
    "senk": 5, "sis": 6, "si": 6, "sèt": 7, "uit": 8, "ui": 8, "nèf": 9,
    "dis": 10, "di": 10, "onz": 11, "douz": 12, "trèz": 13, "katòz": 14,
    "kenz": 15, "sèz": 16, "disèt": 17, "dizuit": 18, "diznèf": 19,
    "ven": 20, "vent": 20, "venn": 20, "trant": 30, "trann": 30,
    "karant": 40, "karann": 40, "senkant": 50, "senkann": 50,
    "swasant": 60, "swasann": 60, "katreven": 80,
}

def _parse_simple_kreyol_number(phrase: str) -> Optional[int]:
    cleaned = phrase.replace("-", " ").strip()
    if cleaned == "san":
        return 100
    if cleaned == "mil":
        return 1000
    if cleaned in SPOKEN_WORD_TO_DIGIT:
        return SPOKEN_WORD_TO_DIGIT[cleaned]

    tokens = cleaned.split()
    total = 0
    current = 0
    for tok in tokens:
        if tok == "eyen":
            current += 1
        elif tok == "san":
            current = (current or 1) * 100
        elif tok == "mil":
            total += (current or 1) * 1000
            current = 0
        elif tok in SPOKEN_WORD_TO_DIGIT:
            current += SPOKEN_WORD_TO_DIGIT[tok]
        else:
            return None
    return total + current

def post_process_kreyol_stt(
    raw_transcript: str,
    inverse_normalize_numbers: bool = True,
    auto_punctuate: bool = True,
) -> str:
    """
    Post-processes raw Speech-to-Text (STT) transcripts into clean, idiomatic Haitian Creole.
    Fixes ASR phonetic hallucinations, restores accents/contractions, converts spoken
    currency/percentages to digits (ITN), and restores punctuation/capitalization.
    """
    if not raw_transcript or not raw_transcript.strip():
        return ""

    text = unicodedata.normalize("NFC", raw_transcript)
    text = re.sub(r"[\u2018\u2019\u02BC]", "'", text)
    text = re.sub(r"\s+", " ", text).strip()

    # 1. Phonetic & orthographic Kreyòl restorations
    for pat, repl in STT_PHONETIC_CORRECTIONS:
        text = re.sub(pat, repl, text, flags=re.IGNORECASE)

    # 2. Inverse Text Normalization (ITN) for spoken currency & percentages
    if inverse_normalize_numbers:
        def _itn_repl(m: re.Match) -> str:
            val = _parse_simple_kreyol_number(m.group(1).lower())
            if val is None:
                return m.group(0)
            unit = m.group(2).lower()
            if unit == "dola":
                return f"${val}"
            if unit == "goud":
                return f"HTG {val}"
            if unit == "pousan":
                return f"{val}%"
            return m.group(0)

        text = re.sub(
            r"\b(san|mil|[a-zàèò-]+)\s+(dola|goud|pousan)\b",
            _itn_repl,
            text,
            flags=re.IGNORECASE,
        )

    # 3. Auto-punctuation & sentence capitalization
    if auto_punctuate:
        text = re.sub(
            r"\b(sak pase|sa kap fèt|kòman ou ye|kòman w ye|ki lè li ye|konbyen sa koute)(?![?!.])\b",
            r"\1?",
            text,
            flags=re.IGNORECASE,
        )
        text = re.sub(
            r"(^|[.!?]\s+)([a-zàèòç])",
            lambda m: m.group(1) + m.group(2).upper(),
            text,
        )
        if not re.search(r"[.!?]$", text):
            text += "."

    return re.sub(r"\s+", " ", text).strip()

# ============================================================================
# PART 3: ZERO-DEPENDENCY SERVER/WORKER .WAV MASTERING & STITCHING
# ============================================================================

def apply_soft_knee_limiter(
    samples: List[float],
    target_peak: float = 0.96,
    knee_threshold: float = 0.82,
) -> List[float]:
    """
    Applies gentle peak normalization followed by a tanh soft-knee limiter
    so boosted chunks never clip in 16-bit PCM WAV export.
    """
    if not samples:
        return samples

    max_peak = max(abs(x) for x in samples)
    if max_peak < 1e-6:
        return samples

    pre_gain = min(2.0, 0.92 / max_peak)
    headroom = target_peak - knee_threshold
    output = []

    for s in samples:
        x = s * pre_gain
        abs_x = abs(x)
        if abs_x <= knee_threshold:
            output.append(x)
        else:
            excess = abs_x - knee_threshold
            compressed = knee_threshold + headroom * math.tanh(excess / headroom)
            output.append(math.copysign(compressed, x))

    return output

def build_prosody_wav_bytes(
    rendered_chunks: List[Tuple[str, List[float]]],
    sample_rate: int = 22050,
) -> bytes:
    """
    Stitches `(tagged_text, float32_samples)` pairs with exact [pause:XXX] silences,
    applies soft-knee peak limiting, and returns complete 16-bit mono RIFF .WAV bytes.
    Ideal for returning audio directly from Cloudflare Python Workers or FastAPI.
    """
    if not rendered_chunks:
        raise ValueError("No audio chunks provided for WAV export.")

    stitched: List[float] = []
    for tagged_text, pcm in rendered_chunks:
        prosody = parse_chunk_tags(tagged_text)
        stitched.extend(pcm)
        silence_samples = int(round(prosody["pause_sec"] * sample_rate))
        if silence_samples > 0:
            stitched.extend([0.0] * silence_samples)

    mastered = apply_soft_knee_limiter(stitched, target_peak=0.96, knee_threshold=0.82)

    data_size = len(mastered) * 2
    buf = io.BytesIO()
    buf.write(b"RIFF")
    buf.write(struct.pack("<I", 36 + data_size))
    buf.write(b"WAVE")
    buf.write(b"fmt ")
    buf.write(struct.pack("<IHHIIHH", 16, 1, 1, sample_rate, sample_rate * 2, 2, 16))
    buf.write(b"data")
    buf.write(struct.pack("<I", data_size))

    for s in mastered:
        clamped = max(-1.0, min(1.0, s))
        int16_val = int(clamped * 32768.0) if clamped < 0 else int(clamped * 32767.0)
        int16_val = max(-32768, min(32767, int16_val))
        buf.write(struct.pack("<h", int16_val))

    return buf.getvalue()
