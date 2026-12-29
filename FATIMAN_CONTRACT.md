# Fatiman native contract (Phase 2) — do not diverge

Shared contract from Handoff 1/2. Zero-cost, no OAuth, no secrets.
Device proof = Fred; nothing here is "should work" until his gate passes.

## Interface (JS <-> native)

- JS -> native: `NativeBridge.speak(text, voiceId, rate, pitch)`
  (returns utterance id string). `NativeBridge.stop()`,
  `hasNativeModel()`, `isNativeLoaded()`, `getNativeDiag()`,
  `preloadNative()`, `getNativeVoices()` are on the same bridge.
- Backward compatibility: the same bridge instance is also registered as
  `AndroidTTS`; `AndroidTTS.speakNative(text, voiceId, rate, pitch)` is an
  alias of the 4-arg `speak`. `AndroidTTS.speak(text)` (1-arg) remains the
  system-TTS path and is not the Fatiman contract.
- Native -> JS: `window.__bazNativeTtsEvent({id, type, voiceId, error})`
  with `type` = `started` | `finished` | `error`; on error, `error` carries
  the reason. No silent fr-HT fallback: when the native bridge + embedded
  model are present, `web/app.js` takes native or surfaces the error —
  it does not fall through to WebView WASM or system fr-HT.
- Test sentence: `Bonjou, kijan ou ye? Li de zan depi m ap tann ou.`
- Gate to Fred (all 3 or do not ship): version != 1.5.15 (this build
  1.6.0 / versionCode 160), diag contains `native loaded=true` (not wasm),
  voice label is not fr-HT (native label: `ht-HT native Fatiman female2 …`).

## Expected diag string (Settings, after preload completes)

```
APK=offline-embedded | cached=8/8 | native loaded=true loading=false embedded=true voice=female2 | app=1.6.0
```

While sessions load it reads `native loaded=false loading=true …` and the
web diag re-polls every 3 s (max 40) until `loaded=true` or `error=…`.

## 4-model graph (Fatiman-TTS-v2-onnx, assets/fatiman-onnx/)

Session load order (sequential, largest last, low-RAM):
`text_conditioner_int8.onnx` -> `flow_lm_flow_int8.onnx` ->
`mimi_decoder_int8.onnx` -> `flow_lm_main_kv_q4.onnx` (~182 MB, mmap from
app storage after one-time asset staging copy).

Inference order per utterance:

1. Normalize text (JS `normalizeText` in WebView; native subset
   `FatimanNormalize` for system TTS: hard-g, `de zan` two words,
   `dezan`/`katran` fused, +509 pairs, eka/edmi, currency, lowercase).
2. Tokenize (below) -> `token_ids` int64 tensor, shape `[1, N]`
   (handoff ref: token_ids a3c6682) into `text_conditioner_int8.onnx`;
   first output = text embeddings.
3. Voice prefix: `bos_before_voice.f32` frame + `voices/<voiceId>.f32`
   frames (conditioning_dim from `bundle.json`, default 1024) run through
   `flow_lm_main_kv_q4.onnx` once per voice; KV prefix cached.
4. `flow_lm_main_kv_q4.onnx` append-only KV loop: feeds `sequence`
   (prev latent `[1,1,32]`, empty first), `text_embeddings`,
   `past_k_i`/`past_v_i` per layer (bundle `kv.layers`, default 24);
   outputs `new_k_i`/`new_v_i`, `conditioning`, `eos_logit`.
   Stop when `eos_logit > -4` three times; hard cap 260 frames.
5. `flow_lm_flow_int8.onnx` one-step head per frame: feeds `c`=conditioning,
   `s`=0, `t`=1, `x`=Gaussian noise x temperature (0.82 bridge path);
   first output = latent frame (latent_dim 32).
6. `mimi_decoder_int8.onnx` streaming decode: latent input + state tensors
   from `bundle.json` `mimi_state_manifest` (input_name/output_name/shape/
   dtype/fill); first output = float PCM, `sample_rate` from bundle
   (default 24000 Hz mono).

## Tokenizer

SentencePiece unigram from `tokenizer.json` (`model.vocab` [piece, score]):
metaspace `▁` prepended per word, max piece length 24 chars, DP by score.
Byte fallback: a character with no piece is UTF-8 encoded and emitted as
`<0xXX>` byte pieces, so ò/è/ç never become `<unk>`; id 0 is last resort
only if a byte piece is missing. Empty token list = error event, not silence.

## Voices (9)

`female1` Fanm 1, `female2` Fanm 2 (default), `female3` Fanm 3,
`female4` Fanm 4, `female5` Fanm 5, `female6` Fanm 6,
`man1` Gason 1, `man2` Gason 2, `man3` Gason 3.
Unknown voiceId normalizes to `female2` natively (JS SDK default female1
only applies to the web/WASM path). System engine registers ht-HT with
these 9 voices (`BazTextToSpeechService`).

## Rate / pitch (native application)

Defaults rate 0.95, pitch 0.90. Bridge clamps: rate 0.6–1.5, pitch 0.7–1.3
(<=0 means default). Pitch = linear resample of float PCM before PCM16
conversion (mean removal + peak normalize 0.95). Rate = AudioTrack
`setPlaybackRate(sampleRate * rate)` on the bridge path, so rate and pitch
stay independent. System-TTS path has one sample-rate knob, so there rate
folds into the resample factor (`pitch * rate`).

## Log spec (logcat tag BAZ_TTS)

`staged <file> bytes=… ms=…`, `session <file> bytes=… ms=… inputs=… outputs=…`
per model, `native sessions loaded ms=… sr=… vocab=…`,
`synthesize voice=… chars=… tokens=…`, `latents=… genMs=…`,
`synthesize done samples=… totalMs=…`; failures:
`native load FAILED …` / `speak FAILED voice=…` with stack trace.
