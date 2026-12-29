# BAZ 1.6.3/163 — Silent wake + Connected research (Muse -> Antigravity)
Base 64ee9b0 (past af24b829). No merge main. Keystore untouched.
Antigravity: build permanent-signed 1.6.3/163 in-place over 1.6.2, verify gates,
upload, THEN bump Worker /app-version (worker CURRENT_APP_VERSION intentionally
still 1.6.2 in this push so update prompt does not precede APK).

## A audit (root cause)
Native wake restarted SpeechRecognizer 800ms after every ERROR_NO_MATCH/
SPEECH_TIMEOUT/results; onReadyForSpeech reset retries -> infinite audible
cycling, system beep + transient audio-focus grab each cycle. Web wake
restarted 400ms, bare "baz/bas/boss" false-woke, chime on enable.
Side-button: no ACTION_ASSIST/VOICE_COMMAND/headset handling existed.

## A fix
On-device recognizer preferred (API31+, no beep), recognizer instance reused,
exponential silent backoff 3/6/12/24/30s, retries reset only on true wake or
>60s session, beep suppression (mute notif/system 700ms around start),
no per-cycle audio focus, long silence extras, 2s TTS echo cooldown
(notifyTtsFinished), strict Hey/Ok/Bonjou Baz phrase (web+native),
side-button/headset/assist ignored+logged unless Paramèt opt-in (default OFF),
BAZ_MIC logs trigger=wake/tap/hold/followup/sidebutton/system.
Device test Fred: 10min idle wake ON zero chimes; Hey Baz x10 one chime each;
side button x5 nothing; question follow-up mic once.

## B connected (zero-cost)
Worker: Google News RSS (HT/fr) + Bing News RSS, DDG instant, Wikipedia ht/en,
Wikimedia Commons images (real thumbs/credit), YouTube/SoundCloud labeled
search-link cards (no invented IDs). No paid API, no login scraping.
Modes: news (categories Ayiti/Florida/monn/espò/biznis/teknoloji/legliz),
social (site: queries, platform/date label, rumor/2-source instruction),
deep (multi-source, 800+ word structured article, [n] citations, sources
footer, MD/PDF export existing), media. Endpoint POST /api/research
{query,mode} with progress Ap chèche/Ap li sous/Ap ekri.
Grounding: cite [n], explicit dates, "m pa jwenn sous serye" if weak,
fact/opinion/social separated. Voice: short summary + "Ou vle m li tout atik la?"
UI: rich source cards (type/source/date/thumb), Paramèt toggles
Rechèch/Nouvèl/Sosyal/Pwofon, offline queue retry on reconnect.
Acceptance Fred: news today links/date, deep article cited, image+video opens,
social labeled, spoken summary, no fake links.
