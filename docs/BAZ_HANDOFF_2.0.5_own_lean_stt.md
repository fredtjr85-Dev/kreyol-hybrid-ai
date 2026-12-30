# BAZ 2.0.5/205 — own lean Kreyòl STT engine, no bundled model

Fred: merge STT blueprint, verify license/size/runtime before bundling —
then: **no need bundle, create own lean equivalent, not patched up.**

## Model verdict (verified, none bundled)
- `clementzach/whisper-small-ht`: Apache-2.0, 244M, 967MB fp32
  (~242MB int8 est.), card WER weak (~36). APK bloat. NOT bundled.
- `chendren/voxtral-creole-lora-v3`: Apache-2.0 adapter 118MB on
  `mistralai/Voxtral-Mini-3B-2507`, WER 9.7 CMU — server/GPU only. NOT bundled.
- Silero VAD: MIT, ~0.64–2.3MB — feasible but Fred said no bundle;
  replaced by own VAD below.

## Own lean equivalent: `web/sdk/kreyol-stt.js` (BazKreyolSTT)
Clean standalone module, zero external model, ~6KB:
- Own VAD: adaptive noise floor + RMS + zero-crossing + autocorrelation
  pitch voicing (70–400Hz), 512-sample/32ms frames @16kHz mono,
  min speech 250ms, silence trim with 250ms pad. TV/cough/hiss rejected.
- `decryptKreyolTranscript`: shared corrections + user Correct & Save
  phrases, French-artifact repair (c'est→se in Kreyòl context, mais→men,
  oui→wi, comment→kòman, pourquoi→poukisa, maintenant→kounye a,
  beaucoup→anpil), clitic re-stitch (map pale→m ap pale, nap/wap/yap/lap/kap
  + verb list), Bible refs preserved (De Wa chapit 6 vèsè 16).
  Real `\b` word boundaries restored (blueprint upload had stripped them).
- Gibberish gate, stride chunking 15s window / 2.5s overlap.
- Acoustic recognition unchanged: Android ht-HT on-device/cloud first,
  Groq whisper-large-v3-turbo ht forced server fallback, initial_prompt
  now carries blueprint seed + hotwords (Groq has no hotwords param;
  faster-whisper/Voxtral server may use the hotwords list in
  `kreyol_stt_corrections.json`).
- 16kHz mono enforced in recording path; VAD trim before gain/upload;
  <250ms speech = noise → resume reading / quiet close (2.0.4 pipeline).
- Correct & Save Phrase UI in Paramèt: misheard→corrected saved
  on-device only (`baz_stt_corrections_user`), list/delete/export JSON.
- Python twin `tools/kreyol_stt_postprocess.py`, shared
  `kreyol_stt_corrections.json` (prompt/hotwords/corrections/verbs/VAD).
- Speaker profile + relevance gate from 2.0.4 unchanged.

## Gates
- node --check app.js/worker/kreyol-stt.js ✅
- STT decrypt tests 6/6 + gibberish + own VAD + stride ✅
  (`tests/test_stt_decrypt.mjs`), Python twin 5/5 ✅
- Node vectors 438/438, Python 219/219, corpus 10/10 ✅
- Java vectors 219/219 leaks 0, FatimanNormalize javac ✅
  (Java/res unchanged this pass; full Java compile = Antigravity build)
- aapt2 compile res ✅; link blocked locally only by ic_launcher binary
  absent from snapshot (placeholder PNG segfaults aapt2) — real icon
  in repo, Antigravity full build verifies.
- Diff vs 2.0.4: 9 files, no mass deletions.

## Antigravity
Build permanent-signed 2.0.5/205 over 2.0.4, verify diag app=2.0.5
native loaded=true, bundled web assets now 22 files (sdk/kreyol-stt.js),
upload APK, bump /app-version 2.0.5/205, size/sha256.
Fred device: map pale → m ap pale; De Wa chapit 6 vèsè 16 exact;
gibberish rejected; Correct & Save a phrase, say it again, applied;
noise during reading still resumes same sentence.
