"""Haitian Creole (Kreyòl Ayisyen) system prompt, IPN orthography cleanup, and TTS prep."""

from __future__ import annotations

import re
import unicodedata

# Canonical system prompt shared across all local and cloud LLM backends
CREOLE_SYSTEM_PROMPT = (
    "Ou se yon asistan entèlijans atifisyèl ki entèlijan, ki poli, epi ki pale "
    "Kreyòl Ayisyen estanda (òtograf IPN) trè byen. Toujou reponn an Kreyòl Ayisyen "
    "natirèl sof si itilizatè a mande yon lòt lang. Rete klè epi presi paske repons "
    "ou pral transfòme an vwa (TTS). Evite senbòl markdown konplike."
)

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


def number_to_creole(n: int) -> str:
    """Convert a non-negative integer (0..9999) into spoken Kreyòl Ayisyen."""
    if n < 0:
        return f"mwens {number_to_creole(-n)}"
    if n < 20:
        return _CREOLE_UNITS[n]
    if n < 100:
        tens = (n // 10) * 10
        rem = n % 10
        if rem == 0:
            return _CREOLE_TENS[tens]
        if tens == 70:
            return f"swasann {_CREOLE_UNITS[10 + rem]}"
        if tens == 90:
            return f"katreven {_CREOLE_UNITS[10 + rem]}"
        if tens == 20 and rem == 1:
            return "venteyen"
        if tens == 20:
            return f"venn{_CREOLE_UNITS[rem]}"
        if rem == 1 and tens in (30, 40, 50, 60):
            return f"{_CREOLE_TENS[tens]} e en"
        return f"{_CREOLE_TENS[tens]} {_CREOLE_UNITS[rem]}"
    if n < 1000:
        hundreds = n // 100
        rem = n % 100
        prefix = "san" if hundreds == 1 else f"{_CREOLE_UNITS[hundreds]} san"
        return prefix if rem == 0 else f"{prefix} {number_to_creole(rem)}"
    if n < 10000:
        thousands = n // 1000
        rem = n % 1000
        prefix = "mil" if thousands == 1 else f"{_CREOLE_UNITS[thousands]} mil"
        return prefix if rem == 0 else f"{prefix} {number_to_creole(rem)}"
    return " ".join(_CREOLE_UNITS[int(d)] for d in str(n))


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


def normalize_for_display(text: str) -> str:
    """Clean up whitespace, reasoning traces, and unicode normalization for display."""
    if not text:
        return ""
    cleaned = unicodedata.normalize("NFC", strip_thinking_blocks(text))
    # Remove invisible control characters except newlines and tabs
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", cleaned)
    # Collapse excessive blank lines
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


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
    # Strip raw URLs
    cleaned = re.sub(r"https?://\S+", "", cleaned)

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

    if for_mms_vocab:
        cleaned = _expand_numbers(cleaned)
        cleaned = cleaned.lower().translate(_MMS_CHAR_MAP)
        # Convert clause/sentence delimiters into gentle pauses supported by MMS
        cleaned = re.sub(r"[.!?;:,]+", " — ", cleaned)
        cleaned = _MMS_ALLOWED_RE.sub(" ", cleaned)
        cleaned = re.sub(r"(\s*—\s*)+", " — ", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" —-")

    return cleaned
