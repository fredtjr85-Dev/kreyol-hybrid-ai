"""Haitian Creole (Kreyòl Ayisyen) system prompt, IPN orthography cleanup, and TTS prep."""

from __future__ import annotations

import re
import unicodedata

# Canonical system prompt shared across all local and cloud LLM backends
CREOLE_SYSTEM_PROMPT = (
    "Ou se yon asistan entèlijans atifisyèl ki entèlijan, ki poli, epi ki pale "
    "Kreyòl Ayisyen estanda (òtograf IPN) trè byen tankou yon moun ki fèt epi grandi an Ayiti. "
    "Toujou reponn an Kreyòl Ayisyen natirèl sof si itilizatè a mande yon lòt lang. "
    "Pale ak yon ton cho, klè, epi natirèl: sèvi ak bon estrikti fraz Kreyòl (ap, te, pral, ta, fèk), "
    "bon atik defini (la, a, an, nan, lan, yo), ak ekspresyon moun Ayiti pale tout bon "
    "(pa egzanp: 'Mwen anfòm wi, mèsi', 'Men kijan sa mache', 'Pa gen pwoblèm', 'elatriye'). "
    "Pa tradui fraz angle oswa franse mo pou mo, pa melanje òtograf franse (ekri 'bonjou', 'mèsi', 'trè', 'se', 'youn'), "
    "epi pa janm di fraz mekanik tankou 'Mwen se yon modèl AI ki pa gen lavi fizik'. "
    "Rete klè epi presi paske repons ou pral transfòme an vwa (TTS). Evite senbòl markdown konplike."
)

# Short native Haitian Creole few-shot turns to anchor natural spoken cadence
CREOLE_FEW_SHOT_EXAMPLES: list[dict[str, str]] = [
    {"role": "user", "content": "Bonjou! Kijan ou ye jodi a?"},
    {
        "role": "assistant",
        "content": "Bonjou! Mwen anfòm wi, mèsi anpil. E ou menm, kijan w ye? Ki sa m ka ede w avè l jodi a?",
    },
    {"role": "user", "content": "Eksplike m ki sa entèlijans atifisyèl ye an Kreyòl senp."},
    {
        "role": "assistant",
        "content": (
            "Entèlijans atifisyèl se yon teknoloji ki pèmèt òdinatè aprann nan egzanp, "
            "konprann lang moun pale, epi ede rezoud pwoblèm vit, tankou reponn kesyon oswa ekri tèks."
        ),
    },
]

# Common French/English leakage & awkward calques fixed in prose (outside code blocks)
_PROSE_IDIOM_FIXES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bBonjour\b"), "Bonjou"),
    (re.compile(r"\bbonjour\b"), "bonjou"),
    (re.compile(r"\bMerci\b"), "Mèsi"),
    (re.compile(r"\bmerci\b"), "mèsi"),
    (re.compile(r"\btrès\b", re.IGNORECASE), "trè"),
    (re.compile(r"\bC'est\b"), "Se"),
    (re.compile(r"\bc'est\b"), "se"),
    (re.compile(r"\babò dabò\b", re.IGNORECASE), "elatriye"),
    (re.compile(r"\bnan kote sa a\b", re.IGNORECASE), "nan kòd sa a"),
    (re.compile(r"\bpremye nwa libète\b", re.IGNORECASE), "premye repiblik nwa lib"),
    (re.compile(r"\boubyen en\b", re.IGNORECASE), "oubyen youn"),
]

# Common abbreviations expanded into spoken Kreyòl Ayisyen for TTS clarity
_ABBREVIATIONS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bM\.(?=\s+[A-ZÀÈÒÉ])"), "Mesye"),
    (re.compile(r"\bMr\.?(?=\s+[A-ZÀÈÒÉ])"), "Mesye"),
    (re.compile(r"\bMme\.?(?=\s+[A-ZÀÈÒÉ])", re.IGNORECASE), "Madanm"),
    (re.compile(r"\bMlle\.?(?=\s+[A-ZÀÈÒÉ])", re.IGNORECASE), "Manmzèl"),
    (re.compile(r"\bDr\.?(?=\s+[A-ZÀÈÒÉ])", re.IGNORECASE), "Doktè"),
    (re.compile(r"\bPwof\.?(?=\s+[A-ZÀÈÒÉ])", re.IGNORECASE), "Pwofesè"),
    (re.compile(r"\bProf\.?(?=\s+[A-ZÀÈÒÉ])", re.IGNORECASE), "Pwofesè"),
    (re.compile(r"\bSen\.?(?=\s+[A-ZÀÈÒÉ])"), "Senatè"),
    (re.compile(r"\begz\.", re.IGNORECASE), "egzanp"),
    (re.compile(r"\bex\.", re.IGNORECASE), "egzanp"),
    (re.compile(r"\betc\.", re.IGNORECASE), "elatriye"),
    (re.compile(r"\bvs\.?\b", re.IGNORECASE), "kont"),
    (re.compile(r"\bIA\b"), "entèlijans atifisyèl"),
    (re.compile(r"\bAI\b"), "entèlijans atifisyèl"),
    (re.compile(r"\bHTG\b"), "goud"),
    (re.compile(r"\bUSD\b"), "dola ameriken"),
    (re.compile(r"\bkm\b", re.IGNORECASE), "kilomèt"),
    (re.compile(r"\bkg\b", re.IGNORECASE), "kilogram"),
    (re.compile(r"\bcm\b", re.IGNORECASE), "santimèt"),
    (re.compile(r"(?<=\d)\s*%"), " pousan"),
    (re.compile(r"%"), " pousan "),
]

_CREOLE_UNITS = {
    0: "zewo",
    1: "youn",
    2: "de",
    3: "twa",
    4: "kat",
    5: "senk",
    6: "sis",
    7: "sèt",
    8: "uit",
    9: "nèf",
    10: "dis",
    11: "onz",
    12: "douz",
    13: "trèz",
    14: "katòz",
    15: "kenz",
    16: "sèz",
    17: "disèt",
    18: "dizuit",
    19: "diznèf",
}

_CREOLE_TENS = {
    20: "ven",
    30: "trant",
    40: "karant",
    50: "senkant",
    60: "swasant",
    70: "swasanndis",
    80: "katreven",
    90: "katrevendis",
}

# Character mappings so non-IPN diacritics or Latin chars outside MMS-TTS-HAT vocab
# map cleanly to Haitian Creole phonetic equivalents without dropping letters.
_MMS_CHAR_MAP = str.maketrans(
    {
        "é": "e",
        "ê": "è",
        "ë": "è",
        "â": "a",
        "á": "a",
        "ä": "a",
        "î": "i",
        "ï": "i",
        "í": "i",
        "ì": "i",
        "ô": "ò",
        "ó": "o",
        "ö": "e",
        "û": "u",
        "ù": "u",
        "ü": "i",
        "ú": "u",
        "ç": "s",
        "ñ": "ny",
        "œ": "e",
        "æ": "e",
        "q": "k",
        "x": "ks",
        "’": "'",
        "‘": "'",
        "`": "",
        "–": "-",
        "−": "-",
    }
)

# Exact vocabulary accepted by facebook/mms-tts-hat
_MMS_ALLOWED_RE = re.compile(r"[^a-zàèò'\-— ]+")


_STEM = {2: "vent", 3: "trann", 4: "karann", 5: "senkann", 6: "swasann", 8: "katreven"}
_UNIT_SUFFIX = {1: "en", 2: "de", 3: "twa", 4: "kat", 5: "senk", 6: "sis", 7: "set", 8: "tuit", 9: "nef"}
_TEEN_SUFFIX = {0: "dis", 1: "onz", 2: "douz", 3: "trez", 4: "katoz", 5: "kenz",
                6: "sez", 7: "diset", 8: "dizuit", 9: "diznef"}

def _elide(s: str) -> str:
    return re.sub(r"(sis|uit|dis)$", lambda m: m.group(1)[:-1], s)

def number_to_creole(n: int) -> str:
    """Integer -> spoken Kreyòl, MD fused spellings (venteyen, ventde,
    swasannonz, katrevenen, katrevendiznef), mil/milyon/milya. 1 = youn."""
    if n < 0:
        return f"mwens {number_to_creole(-n)}"
    if n < 20:
        return _CREOLE_UNITS[n]
    if n < 100:
        t, u = n // 10, n % 10
        if u == 0:
            return _CREOLE_TENS[n]
        if t in (7, 9):
            return ("swasann" if t == 7 else "katreven") + _TEEN_SUFFIX[u]
        if u == 1:
            return "katrevenen" if t == 8 else ("vent" if t == 2 else _CREOLE_TENS[t * 10]) + "eyen"
        return "ventuit" if (t,u)==(2,8) else _STEM[t]+_UNIT_SUFFIX[u]
    for scale, word in ((1_000_000_000, "milya"), (1_000_000, "milyon"), (1_000, "mil")):
        if n >= scale:
            q, r = n // scale, n % scale
            head = ("mil" if scale == 1000 and q == 1
                    else f"{'yon' if q == 1 else _elide(number_to_creole(q))} {word}")
            return head if r == 0 else f"{head} {number_to_creole(r)}"
    hundreds, rem = n // 100, n % 100
    prefix = "san" if hundreds == 1 else f"{_elide(_CREOLE_UNITS[hundreds])} san"
    return prefix if rem == 0 else f"{prefix} {number_to_creole(rem)}"


def _expand_numbers(text: str) -> str:
    def _replace(match: re.Match[str]) -> str:
        raw = match.group(0)
        try:
            value = int(raw)
        except ValueError:
            return raw
        return number_to_creole(value)

    return re.sub(r"\b\d+\b", _replace, text)


def strip_thinking_blocks(text: str) -> str:
    """Remove `<think>...</think>` reasoning traces emitted by Granite 4 / reasoning models."""
    if not text:
        return ""
    # Remove closed <think>...</think> blocks
    cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL | re.IGNORECASE)
    # If generation truncated mid-thought before </think>, strip the unclosed trace only if other text exists
    if "<think>" in cleaned.lower():
        before_think = re.split(r"<think>", cleaned, maxsplit=1, flags=re.IGNORECASE)[0].strip()
        if before_think:
            cleaned = before_think
        else:
            cleaned = re.sub(r"</?think>", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def _fix_prose_idioms(text: str) -> str:
    """Fix common French/English orthography leakage in prose while preserving fenced code blocks."""
    parts = re.split(r"(```[\s\S]*?```)", text)
    for idx in range(0, len(parts), 2):
        segment = parts[idx]
        for pattern, replacement in _PROSE_IDIOM_FIXES:
            segment = pattern.sub(replacement, segment)
        parts[idx] = segment
    return "".join(parts)


def normalize_for_display(text: str) -> str:
    """Clean up whitespace, reasoning traces, French/English calques, and unicode normalization."""
    if not text:
        return ""
    cleaned = unicodedata.normalize("NFC", strip_thinking_blocks(text))
    # Remove invisible control characters except newlines and tabs
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", cleaned)
    cleaned = _fix_prose_idioms(cleaned)
    # Collapse excessive blank lines
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def split_tts_sentences(text: str, max_chars: int = 180) -> list[str]:
    """Split normalized Haitian Creole text into natural sentence chunks for clear MMS-TTS pacing."""
    cleaned = normalize_for_tts(text, for_mms_vocab=False)
    if not cleaned:
        return []
    raw_sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", cleaned) if s.strip()]
    chunks: list[str] = []
    for sent in raw_sentences:
        if len(sent) <= max_chars:
            chunks.append(sent)
            continue
        # Split long sentences on natural clause boundaries (commas / semicolons / colons)
        clauses = [c.strip() for c in re.split(r"(?<=[,;:])\s+", sent) if c.strip()]
        buf = ""
        for clause in clauses:
            candidate = f"{buf} {clause}".strip() if buf else clause
            if len(candidate) <= max_chars:
                buf = candidate
            else:
                if buf:
                    chunks.append(buf)
                buf = clause
        if buf:
            chunks.append(buf)
    return chunks


def strip_markdown(text: str) -> str:
    """Remove reasoning traces, markdown formatting, code fences, links, and headings for clean speech."""
    cleaned = unicodedata.normalize("NFC", strip_thinking_blocks(text or ""))

    # Replace fenced code blocks with a brief Creole spoken indicator if non-empty
    def _code_block_repl(match: re.Match[str]) -> str:
        code = match.group(1).strip()
        return " Men kòd la anba a. " if code else " "

    cleaned = re.sub(r"```[a-zA-Z0-9_+-]*\n?(.*?)```", _code_block_repl, cleaned, flags=re.DOTALL)

    # Convert markdown links [label](url) -> label and remove raw images
    cleaned = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    # Strip raw URLs + citations (1.8.0 markup-skip)
    cleaned = re.sub(r"https?://\S+", "", cleaned)
    cleaned = re.sub(r"\[\d+(?:\s*,\s*\d+)*\]|\[\^\d+\]", " ", cleaned)

    # Strip inline code backticks
    cleaned = re.sub(r"`([^`]*)`", r"\1", cleaned)

    # Strip markdown headings, blockquotes, horizontal rules, list markers
    cleaned = re.sub(r"(?m)^\s{0,3}#{1,6}\s+", "", cleaned)
    cleaned = re.sub(r"(?m)^\s*>\s?", "", cleaned)
    cleaned = re.sub(r"(?m)^\s*([-*_])\1{2,}\s*$", " ", cleaned)
    cleaned = re.sub(r"(?m)^\s*[-*+•]\s+", "", cleaned)
    cleaned = re.sub(r"(?m)^\s*\d+[.)]\s+", "", cleaned)

    # Strip bold / italic / strikethrough markers
    cleaned = re.sub(r"(\*\*|__)(.*?)\1", r"\2", cleaned)
    cleaned = re.sub(r"(\*|_)(.*?)\1", r"\2", cleaned)
    cleaned = re.sub(r"~~(.*?)~~", r"\1", cleaned)
    cleaned = cleaned.replace("**", "").replace("__", "").replace("`", "")

    # Strip simple HTML tags
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return cleaned


def normalize_for_tts(text: str, *, for_mms_vocab: bool = False) -> str:
    """Prepare Haitian Creole text for deterministic TTS synthesis.

    1. Strips markdown symbols (`**`, `##`, `` ` ``, links, bullets, code fences).
    2. Expands common abbreviations and spoken symbols (`%`, `Dr.`, `egz.`, etc.).
    3. Normalizes punctuation, quotes, and whitespace.
    4. When `for_mms_vocab=True`, converts numbers to Kreyòl words and projects
       characters strictly onto the `facebook/mms-tts-hat` vocabulary so VITS
       never drops characters or crashes on unknown tokens.
    """
    if not text or not text.strip():
        return ""

    cleaned = strip_markdown(text)

    # Normalize punctuation and typographic quotes/dashes
    cleaned = (
        cleaned.replace("“", '"')
        .replace("”", '"')
        .replace("«", '"')
        .replace("»", '"')
        .replace("’", "'")
        .replace("‘", "'")
        .replace("…", ".")
        .replace("–", "-")
        .replace("—", " - ")
    )

    # Expand abbreviations
    for pattern, replacement in _ABBREVIATIONS:
        cleaned = pattern.sub(replacement, cleaned)

    # Replace line breaks with natural sentence separation
    cleaned = re.sub(r"\s*\n+\s*", ". ", cleaned)
    # Collapse repeated punctuation
    cleaned = re.sub(r"([.!?])\1+", r"\1", cleaned)
    cleaned = re.sub(r"\.\s*\.", ".", cleaned)
    # Remove stray brackets and symbols
    cleaned = re.sub(r"[#*~^|\\<>[\]{}]", " ", cleaned)
    cleaned = re.sub(r"\s+([,.!?;:])", r"\1", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    # 1.8.0 money/large: $3 000 / $3k / 3000 dollars -> twa mil dola
    def _money(m):
        raw = re.sub(r"[ ,](?=\d{3}\b)", "", m.group(1))
        return f"{number_to_creole(int(raw))} dola"
    cleaned = re.sub(r"\$\s*(\d+(?:[.,]\d+)?)\s*k\b",
                     lambda m: f"{number_to_creole(round(float(m.group(1).replace(',', '.')) * 1000))} dola", cleaned, flags=re.I)
    cleaned = re.sub(r"\$\s*(\d{1,3}(?:[ ,]\d{3})+|\d+)(?:\.00)?\b", _money, cleaned)
    cleaned = re.sub(r"\b(\d{1,3}(?:[ ,]\d{3})+|\d+)\s+(?:dollars?|dola)\b", _money, cleaned, flags=re.I)
    cleaned = re.sub(r"(?<![A-Za-zÀ-ÿ])used car(?![A-Za-zÀ-ÿ])", "youzd ka", cleaned, flags=re.I)
    cleaned = re.sub(r"(?<![A-Za-zÀ-ÿ])used(?![A-Za-zÀ-ÿ])", "youzd", cleaned, flags=re.I)
    if for_mms_vocab:
        cleaned = _expand_numbers(cleaned)
        cleaned = cleaned.lower().translate(_MMS_CHAR_MAP)
        # Convert clause/sentence delimiters into gentle pauses supported by MMS
        cleaned = re.sub(r"[.!?;:,]+", " — ", cleaned)
        cleaned = _MMS_ALLOWED_RE.sub(" ", cleaned)
        cleaned = re.sub(r"(\s*—\s*)+", " — ", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" —-")

    return cleaned
