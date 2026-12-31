# BAZ 2.5.19/269 completion handoff (spec 1,2,3,9)

No build, no deploy, /app-version stays 2.5.5/255, no Treg, no main merge.
Order doc `BAZ-269-COMPLETION-ORDER.md` was not in repo/workspace;
implemented from Fred's named sections.

## 1 Play/pause resume — works in code/tests, device-pending
- One toggle `__bazTogglePlayback(owner)`: streaming pipeline, sentence
  session, and full-audio element all pause/resume in place.
- Pipeline `pause()/resume()/cancel()/state()`: queue+place kept, current
  sentence session paused (`pauseCurrent`), resume re-speaks that sentence
  then queue continues; pause span excluded from gap metrics; idempotent.
- Speak button owner-tracked by message index; pause icon while speaking;
  audio `currentTime` kept (reset only when ended). Kontinye chip/voice
  resume unchanged. Nothing restarts from the beginning.

## 2 Retry in place — works in code/tests, device-pending
- `Reeseye` on every assistant bubble (error label shown when streamError).
- `__bazRetryInPlace(idx)`: user bubble kept, assistant replaced at the
  same index via placeholder, history = messages before that user turn,
  expand-search state preserved. No duplicate user bubble.

## 3 Edit prompt in place — works in code/tests, device-pending
- `Modifye` on user bubbles: inline textarea + `Voye modifye`/`Anile`.
- Save truncates the old branch after the edited prompt, replaces prompt
  content in place, regenerates. Open edit box survives re-renders
  (`__bazEditingPrompt` render guard).

## 9 Main-chat streaming + native prewarm + metrics — works/partial
- Main `submitText` live path now streams `/api/chat/stream` with the full
  main payload (history/mode/language/location/memory/connected/clock/
  region). Placeholder bubble fills token-by-token in place; sentence
  events feed the TTS pipeline (auto-read full, never ask; no re-read
  after). Stream failure before any token falls back once to `/api/chat`;
  failure after partial keeps partial + Reeseye, no duplicate speech.
  Abort leaves partial marked `kanpe` with retry.
- Worker: plain main turns token-stream from Groq with memory/location/
  clock context, full done shape (sources/suggestions/backend/latency/
  ttft). Intent/report/search/census turns keep the exact `runChatTurn`
  path (sources/citations/cards) and emit sentence-chunked SSE after
  generation — labeled `stream_mode:"intent-chunked"` vs `"token"` in
  meta+done. First-audio <1.5s is therefore only expected on token turns;
  device measurement still pending (metrics persisted
  `baz269_stream_metrics`: ttft/firstSentence/firstAudio/gaps/underruns/
  lookahead/pauses/resumes).
- Native prewarm implemented: `NativeBridge.prewarm(text,voice,rate,pitch)`
  (+ text-only overload, `getPrewarmDiag()`); bounded PCM cache
  (8 entries / 8 MiB LRU, key chunk+voice+rate+pitch); `speakAsync`
  consumes hits; `stop()` cancels pending prewarm, keeps cache for
  resume/retry; diag reports prepared/hits/misses/cache/bytes. JS pipeline
  prepare passes current voice/rate/pitch. Device hit-rate unmeasured.

## Java harness — exact, run here
- Temurin JDK 21.0.13.1 fetched to workspace tools (apt mirror failed;
  /tmp tmpfs filled during extract — moved to workspace).
- `tests/java/BazJavaVectors.java` added: FatimanNormalize vs
  kreyol_test_vectors.json incl. idempotence + leak check.
  Result: **java: 263/263 pass, leaks 0**.
- Full 4-file compile vs android-all (API34) + ORT 1.20.0 jar (+2
  robolectric shadow stubs): **javac exit 0, 19 classes** (deprecation/
  unchecked notes only). aapt2 still Antigravity build lane; no APK here.

## Gates
baz269 8/8, baz260–268 10/22/12/8/28/9/15/21/7, STT 6/6, node vectors
526/526, python 263/263, corpus 10/10, java 263/263 leaks 0, syntax OK,
Ayibobo 0, blocked grep 0.

## Antigravity pass-off
Pull head, aapt2 + permanent-signed build only after Fred approval;
device-test: pause/resume mid-answer, retry, edit, main-stream first
audio + prewarm diag hits, intent turn sources intact.
