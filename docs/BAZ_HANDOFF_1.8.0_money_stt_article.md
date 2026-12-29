# BAZ 1.8.0/180 — money/large numbers, loanwords, STT regression, long article (Fred)

Base: `feat/baz-native-tts-phase2` past 9023360d (1.7.0) + fef741d (Worker
/app-version 1.7.0/170). No merge. Keystore untouched. Worker /app-version
STAYS 1.7.0/170 until the 1.8.0 APK is uploaded, then bump to 1.8.0/180.

## Money / large numbers (all layers: JS offline = Worker = Python = Java)
Root causes: (1) `$3 000` space-thousands split into `$3` + `000` digit-spell;
(2) currency regex alternation `\d{1,3}(?:,\d{3})*` matched `300` of `$3000`
leaving a stray `0` ("twa san dola0"). Shared preFix block now handles:
`$3000 $3,000 $3 000 3000$ 3000 dola 3000 dollars $3k 3.5k $3.5k $3 000.00
$3,000.50 HTG 3 000 3000 goud USD 3000` → twa mil dola etc.; plain
`10000` di mil, `100000` san mil, `1000000`/`1 000 000` yon milyon, milya;
decimal comma `3,5` → twa viguil senk (tts hard-g); `3 000%` pousan;
space-thousands ranges. Phone/code/year contexts unchanged (protected).
Fred vector: "Avèk $3 000, w ap pi fasil jwenn yon used" →
"avèk twa mil dola, w ap pi fasil jwenn yon youzd".

## Loanwords EN/FR/ES (display original, tts_text phonetic, STT reverse)
EN: used→youzd, used car→youzd ka, job→djòb, boss→bòs, store→stò,
phone→fòn, text→tèks, call→kòl, ride→rayd, deal→dil, closing→klozing,
real estate→riyel esteyt, mortgage→mòguèdj, lease→lis,
insurance→inchourans, appointment→apwentman, meeting→miting,
online→onlayn, website→websayt, download→dawnlod, upload→aplod,
password→paswòd, account→akawnt, business→biznis, cash→kach, check→tchèk,
loan→lòn, offer→ofè, buyer→bayè, seller→selè, money→mani,
down payment→dawn peyman, credit score→kredi skò.
FR: merci beaucoup→mèsi anpil, rendez-vous→randevou, voilà→vwala,
toujours→toujou, déjà→deja. ES: gracias→grasyas, por favor→pò favò,
buenos días→bwenos diyas, hola→ola, trabajo→trabaho.
STT reverse: youzd ka→used car, youzd→used, djòb→job, spoken
"twa mil dola"→display "$3 000", ventnef stays ventnef.
Lexicon: kreyol_lexicon.json v1.1.0 `loanwords_tts`. Fred ear: Teste vwa
Nimewo+Lajan in Paramèt (20-29 first, then money/loanwords).

## STT regression — root cause found + fixed
Native listener was created ONCE capturing the first turn's mic generation;
micTransition increments generation every turn (and wake stop/cancel too),
so partial/final/error of every later turn were silently dropped — JS
watchdog delivered empty after 15s. Same bug in wake listener across
restart cycles. Fix: per-turn `sttGen`/`wakeGen` fields.
Also: native empty/error now falls back ONCE to recording+server path
(1.6.8 behavior) instead of dead-ending (permission error excluded);
recording VAD adaptive (was fixed rms>0.02 = shout at distance; now
max(0.006, noiseFloor×2.5)), echoCancellation off (suppressed quiet voice;
TTS already stopped), silence default 1.2s tunable 0.8/1.2/1.8/2.5s in
Paramèt, 1.5× longer when partial ends incomplete (e/ak/pou/nan/ki…);
partials live in composer, silence finalizes → "Ap transkri" → processing;
review mode toggle (edit transcript before send) vs auto-send;
mic diag in Paramèt: engine, lang ht-HT, RMS peak (native onRmsChanged
dispatched throttled, drives B bars), threshold, sample rate, error code,
route label. Native silence extras 800→1200ms.
Acceptance (Fred device): normal volume + distance, quiet/loud, 20 turns,
airplane, partials while speaking, no shout.

## Long article + sources/media + markup-skip
Reader bar on long assistant messages (>500 chars): ▶ Li atik la reads
whole article in ~300-char sentence chunks continuously until done/stop/
barge-in (mic stops TTS), progress bar + chunk count, pause/resume,
speed 1×/1.25×/1.5×/0.85×, paragraph highlight + scroll-follow.
Sources collapsed in <details> "Sous (n)"; inline [n] → tappable
superscript opening the source list; YouTube source → thumbnail button →
nocookie embed on tap; audio source → inline player preload=none;
never autoplay. TTS never reads [1][2], footnotes, URLs, markdown
** # > `, HTML, table pipes, bullets (all layers, vectors bug20);
links spoken as title only.

## Suggested upgrades — ranked, safe wins implemented / rest roadmap
Implemented (no bloat, ~11KB JS): article reader+highlight+progress,
sources collapse+superscript, media tap-to-play, follow-up chips
(Eksplike pi senp/Bay egzanp/Kontinye), tap-a-number to hear it,
mic diag + silence/review settings, Teste vwa Nimewo+Lajan.
Roadmap (rejected for 1.8.0, size/perf/risk): on-device embeddings search,
proactive reminders, offline packs manager, gesture swipe cards, theme
ambient, streaming first-sentence voice (needs worker streaming contract),
tap-word define (needs dictionary data), quiz voice mode, settings search.
Already present from prior versions: waveform/B amplitude, skeleton/cache/
lazy media, data-saver/low-end mode, crash/perf diag, memory Pou ou.

## Gates (this build)
Vectors 212 (was 178): node 424/424 js+worker incl idempotence,
python 212/212, corpus 10/10, Java harness + full javac compile + aapt2
(see report), diff audit no mass deletions, keystore untouched, no merge.

## Antigravity handoff
1. Build permanent-signed 1.8.0/180 (build_offline_apk.sh), install over
   1.7.0, verify diag app=1.8.0 native loaded=true.
2. Device test: STT 20 turns normal/distance/quiet, partials, 1.2s
   silence, airplane; Teste vwa Nimewo+Lajan (Fred ear); long article
   read start→finish + interrupt; sources/media tap.
3. Deploy Worker (normalizer/STT reverse) — /app-version stays 1.7.0/170
   until APK uploaded, then bump to 1.8.0/180 pointing at
   baz-v1.8.0-offline.apk + update notes.

## MD __5__ additions (incorporated before push)
- Prosody: meaning-chunking (; : — splits), mood setting (kalm/nouvèl/
  konvèsasyon/eksite/solanèl/komik -> rate), punctuation torture test in
  Paramèt. Existing expressive plan (pitch/pause per sentence) retained.
- Declutter: action pills -> icon row (speaker/copy/share kept) + ⭐ +
  ··· bottom sheet (Ekspòte Word/PDF/MD, Drive, Elaji, Tradwi, Rezime,
  Li awotvwa). + menu (Foto/Dokiman/Odyo/Kole lyen/Rechèch toggle);
  B mic always visible (CSS); follow-up chips one row scroll-x max.
- + upload ROOT CAUSE: WebChromeClient had no onShowFileChooser, so file
  input taps did nothing in WebView. Fixed bridge (OPEN_DOCUMENT,
  accept types, multiple) + onActivityResult; accept expanded
  doc/docx/xls/xlsx/ppt/pptx, multiple. Analyze/create/learn via existing
  attachment pipeline + Tradwi/Rezime actions; private docs never trained/
  shared without consent (local only). Device test: tap +, photo+PDF.
- Favorites/Collections/Notebook: ⭐ per answer -> collection prompt,
  side panel (history sidebar) Favori/Koleksyon/Nòt with search, create
  collection, tap to continue research; localStorage offline/private.
  Export via existing Word/PDF/MD sheet. Roadmap: tags/sort/sync, branch,
  pin chat, canvas, thumbs feedback, share link, voice full-screen.
- Status first person (supersedes BAZ ap): M ap koute w / M ap reflechi /
  M ap chèche pou ou / M ap li l pou ou / M ap pale / M ap transkri sa w
  di a. Waiting phrase unchanged: Pale ak Baz ou, m'ap tandew!
