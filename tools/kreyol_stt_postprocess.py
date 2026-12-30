"""decryptKreyolTranscript (Python twin). Shared map: kreyol_stt_corrections.json.
Word boundaries are real \b escapes (blueprint upload stripped them)."""
import json, re
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
_SHARED = json.loads((_ROOT / "kreyol_stt_corrections.json").read_text(encoding="utf-8"))
_VERBS = "|".join(map(re.escape, _SHARED["clitic_verbs"]))
_KREYOL_CTX = r"(?:mwen|ou|li|nou|yo|sa|ki|m|w|l|n|y)"

FRENCH = [
    (re.compile(rf"\b{_KREYOL_CTX}\s+c['’]est\b", re.I), lambda m: m.group(0).split()[0] + " se"),
    (re.compile(r"\bc['’]est\b(?=\s+(?:mwen|ou|li|nou|yo|sa|ki|bon|vre|konsa|la)\b)", re.I), "se"),
    (re.compile(r"\bmais\b", re.I), "men"),
    (re.compile(r"\boui\b", re.I), "wi"),
    (re.compile(r"\bcomment\b(?=\s+(?:ou|w|li|nou|yo)\b)", re.I), "kòman"),
    (re.compile(r"\bpourquoi\b", re.I), "poukisa"),
    (re.compile(r"\bmaintenant\b", re.I), "kounye a"),
    (re.compile(r"\bbeaucoup\b", re.I), "anpil"),
]
CLITIC = [
    (re.compile(rf"\b(m|n|w|l|y|k)ap(?=\s+(?:{_VERBS})\b)", re.I),
     lambda m: m.group(1).lower() + " ap"),
    (re.compile(r"\bsa\s*k\s*pas[eé]\b", re.I), "sak pase"),
    (re.compile(r"\bde\s+wa\b(?=\s+chapit\b)", re.I), "De Wa"),
    (re.compile(r"\bchapit\b", re.I), "chapit"),
    (re.compile(r"\bv[eè]s[eè]\b", re.I), "vèsè"),
]

def decrypt_kreyol_transcript(raw_text, custom_map=None):
    text = re.sub(r"\s+", " ", str(raw_text or "").replace("’", "'")).strip()
    if not text:
        return ""
    merged = dict(_SHARED.get("corrections", {}))
    if custom_map:
        merged.update(custom_map)
    for wrong, right in sorted(merged.items(), key=lambda x: len(x[0]), reverse=True):
        text = re.sub(rf"\b{re.escape(wrong)}\b", right, text, flags=re.I)
    for pat, rep in FRENCH + CLITIC:
        text = pat.sub(rep, text)
    return re.sub(r"\s+", " ", text).strip()

def gibberish_score(text):
    t = str(text or "").strip().lower()
    if not t:
        return 9
    words, s = t.split(), 0
    vowels = len(re.findall(r"[aeiouàèéò]", t))
    if len(t) >= 6 and vowels / max(1, len(t.replace(" ", ""))) < 0.18:
        s += 2
    if len(words) >= 3 and len(set(words)) == 1:
        s += 2
    if re.search(r"[^aeiouàèéò\s]{5,}", t):
        s += 1
    if len(words) == 1 and len(t) <= 2:
        s += 2
    if re.search(r"\b(uh+|um+|hmm+|aaa+|eee+)\b", t) and len(words) <= 2:
        s += 2
    return s

if __name__ == "__main__":
    cases = [
        ("De Wa chapit 6 vèsè 16", "De Wa chapit 6 vèsè 16"),
        ("map pale ak ou", "m ap pale ak ou"),
        ("sa c'est bon", "sa se bon"),
        ("nap vini demen", "n ap vini demen"),
        ("mais oui, pourquoi maintenant", "men wi, poukisa kounye a"),
    ]
    for raw, exp in cases:
        got = decrypt_kreyol_transcript(raw)
        assert got == exp, (raw, exp, got)
    assert gibberish_score("uh uh uh") >= 2
    assert gibberish_score("bonjou kijan ou ye") < 2
    print("kreyol_stt_postprocess: 5/5 + gibberish ok")
