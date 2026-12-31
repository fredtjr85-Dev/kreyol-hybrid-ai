# BAZ 2.5.18/268 spec 8-9 streaming auto-read (hold build/deploy)
- Auto-read FULL tts_text by default, never ask; explicit baz_auto_speak=false respected. Toggle-gating removed on chat/audio/analyze paths.
- web/sdk/baz-stream-tts.js: splitEarly (first clause >=8ch or 48ch cap), createPipeline lookahead prepare/prewarm N+1 while N plays, metrics ttft/firstSentence/firstAudio(<1500 flag)/gaps avg+max/underruns/lookahead hits, persisted baz268_stream_metrics.
- streamChat wired to pipeline; worker /api/chat/stream flushes first clause early.
- Metrics before/after SIMULATED: before first-audio 4600ms (full-gen wait) vs after 600ms. Live/device first-audio depends on LLM ttft + native synth; measure on device, target <1500ms not guaranteed by code alone.
- Partial: main /api/chat path still non-streaming (intents/sources preserved) but auto-reads full; streaming pipeline active on streamChat path. Native prewarm hook called if present, not implemented native-side.
- Gates: baz268 7/7, 260-267 all pass, STT 6/6, Ayibobo 0, blocked 0, syntax OK. Java/aapt2 Antigravity harness pending.
- Hold: no build, no deploy, app-version stays 2.5.5/255, no Treg/main.
