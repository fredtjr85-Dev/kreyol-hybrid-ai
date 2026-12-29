import json, re, sys
sys.path.insert(0, "kreyol-voice-bot")
from kreyol_normalizer_v2 import normalize_kreyol_text
def norm(s): return re.sub(r"\s+", " ", s.lower().replace("-", " ")).strip()
vec = json.load(open("kreyol_test_vectors.json"))["vectors"]
fails = 0
for v in vec:
    got = normalize_kreyol_text(v["input"])
    ok = norm(got) == norm(v["expected"]) and "zzpwoteksyon" not in got
    # idempotence (bug 16)
    got2 = normalize_kreyol_text(got)
    idem = norm(got2) == norm(got) and "zzpwoteksyon" not in got2
    if not ok or not idem:
        fails += 1; print(f"FAIL bug{v['bug']} {v['input']!r} -> {got!r} expected {v['expected']!r} idem={idem} ({got2!r})")
print(f"python: {len(vec)-fails}/{len(vec)} pass")
sys.exit(1 if fails else 0)
