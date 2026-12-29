# BAZ 1.6.7 (167) — Numbers MD fused + Teste vwa dynamic

Branch: `feat/baz-native-tts-phase2` (no merge). Base: 28b63ce (1.6.6
/app-version bump). Keystore untouched; Muse built/signed/uploaded no APK.
Worker `/app-version` intentionally STILL 1.6.6/166 pointing at the uploaded
1.6.6 APK — Antigravity: build permanent-signed 1.6.7 in-place, upload
baz-v1.6.7-offline.apk, THEN bump worker CURRENT_APP_VERSION to 1.6.7/167.

## Numbers (MD NUMBERS, fused, NO hyphen)
Canonical all layers: 21 venteyen 22 vennde 27 vennset 28 venntuit 29 vennnef,
31 tranteyen 32 trannde, 41 karanteyen, 61 swasanteyen 68 swasanntuit,
70 swasanndis 71 swasannonz 77 swasanndiset 78 swasanndizuit,
80 katreven 81 katrevenen (NOT katreven eyen) 88 katreventuit,
90 katrevendis 91 katrevenonz 99 katrevendiznef, 101 san en, 200 de san,
600 si san, mil/milyon/milya. Hyphenated input (venn-senk, swasant-onz,
katreven-en) fuses to MD form in every layer.
Root causes fixed: (1) every layer hyphenated compounds + accented suffixes
(venn-senk, katreven-diznèf) and cleanup regexes preserved hyphens;
(2) worker had a SECOND system htIntToWords (ven-de, swasann-dis, digits
>=1e9, no milya) — now delegates to V2, youn kept for 1;
(3) src/normalizer.py spaced forms (trant e en, swasann onz), cap 9999;
(4) Java no milya (mil milyon), no hundreds elision;
(5) elision regex \b broke on fused forms (vennsis moun) — now fused-safe;
(6) ordinal/vowel-unit nèf-only rules missed fused nef (99yèm, 29 an).

## Teste vwa dynamic (MD)
Was canned "27 desanm 2026, 7:25 AM". Now device clock/timezone every tap:
greeting by hour + "Jodi a se [jou] [dat] [mwa] [ane], li [lè]:[minit] AM/PM"
+ rotating line. Mode select: Rapid / Nimewo / Nuans difisil / Emosyon
(4 rotating lines each, numbers as digits through normalizer). Sentence
shown in #test-voice-text for replay/compare Fanm/Gason/pitch/rate.

## Tests
kreyol_test_vectors.json v2.0.0: 178 vectors (0-100 all + money/phone/time/
date/ordinal/percent/fraction/milya spots), idempotence checked.
python 178/178, node js-offline+worker 356/356, corpus 8/8,
test_normalizer 8/8. Java: no javac in Muse VM — Antigravity compile
harness against same JSON (FatimanNormalize.normalize + intWords).
Fred gate: airplane Teste vwa each mode (date/time correct, varies per tap),
numbers spoken venteyen/vennde/swasannonz/katrevenen.
