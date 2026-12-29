# BAZ 1.8.1/181 — STT quality / mic gain / gibberish / Bagay shelf
Base e057e27a (1.8.0). No merge main, keystore untouched.
## Engine audit (actual)
- Tap/hold/follow-up: Android SpeechRecognizer ht-HT. WAS on-device preferred even online (weak ht, phone-to-mouth). NOW online=android-cloud-ht, offline/airplane=android-ondevice-ht, EXTRA_PREFER_OFFLINE matches, biasing strings (API33+) BAZ vocab/numbers/loanwords.
- Recording fallback/upload: Groq whisper-large-v3-turbo, language=ht forced, temp 0, Kreyol prompt. NOW verbose_json: confidence=exp(avg_logprob), no_speech_prob; gibberish (no_speech>0.6 or conf<0.35) rejected with clarification, never answered; refine LLM when >80 chars OR conf<0.75.
- Wake: native ht-HT wake only.
## Mic
- Recording: AGC on, EC off, NS OFF (was eating quiet/distant voice). Safe gain peak-normalize cap 8x soft-clip before WAV; diag peakDbFS/rmsDbFS/gainApplied.
- Native: rmsPeakDb/rmsAvgDb in event+diag (Paramèt), engine+online in diag.
## Gibberish/edit
- Native conf<0.6 or gibberish score>=2 (vowel ratio/repeat/clusters) -> transcript in composer editable, clarification, not submitted. Review-mode toggle remains.
## Bagay Nouvo shelved
- OFF default, hidden main/desktop, Paramèt opt-in baz_bagay_enabled only.
## Gates
Full Java compile, Java 212/212 leaks0, node 424/424, python 212/212, corpus 10/10, aapt2 compile+link, syntax.
## Antigravity
Build permanent-signed 1.8.1/181 over 1.8.0, verify diag app=1.8.1 engine=android-cloud-ht online / ondevice airplane, upload, bump /app-version 1.8.1.
Fred acceptance: arm length normal volume, 10 Kreyol sentences incl numbers/loanwords, no gibberish turns, mic levels in Paramet.
