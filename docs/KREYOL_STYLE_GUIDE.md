# Kreyòl Style Guide — BAZ (lexicon v1.0.0, 2026-12-29)
Single source of truth with `kreyol_lexicon.json`. Used by: Whisper prompt,
STT correction, LLM system prompt, display_text, tts_text normalization.
Fred is final judge of naturalness; his wording wins. Log raw -> corrected.

## Three texts, never mix
- `raw_transcript`: exactly what STT heard (debug/log only).
- `display_text`: natural Kreyòl, correct IPN orthography (ò è à), "de zan".
- `tts_text`: pronunciation only — hard-g (ge/gi -> gue/gui), numbers spelled,
  fused "dezan/katran/inè". Hacks never appear in display.

## Orthography
ò è à change meaning (pe/pè, te/tè, bo/bò). Pronouns mwen/m, ou/w, li/l,
nou/n, yo/y. Markers pa, ap, te, pral, fin, deja, se, ye, gen, ka, vle, dwe.
g always hard as in "guys" (never j sound); j = /ʒ/; ch, y, w as written.
k not c/qu, z not s between vowels. Plural = "yo" after noun, no -s.
Article la/a/an/lan/nan after noun; possession after noun (kay mwen).

## Grammar / questions
èskè/kijan/ki kote/poukisa/konbyen. Negation pa (m pa konnen, p ap, pa t).
Natural contractions m/w/l/n/y in speech register. Short sentences for voice.
One follow-up question only in conversation mode.

## Numbers / time / money / dates
Numbers MD fused NO hyphen: 21 venteyen 22 vennde 27 vennset 28 venntuit 29 vennnef, 31 tranteyen, 61 swasanteyen, 70 swasanndis 71 swasannonz 77 swasanndiset, 80 katreven 81 katrevenen (not katreven eyen), 90 katrevendis 91 katrevenonz 99 katrevendiznef; san/mil/milyon/milya; elision si/ui/di before consonant nouns (70 moun = swasanndi moun).
Display "de zan" (2 years) vs tts fused "dezan" — CONFIRM WITH FRED.
eka = quarter past, edmi = half past, mwens ka = quarter to (confirm).
kòb = cents/small money, dola, goud (HTG only; bare "G" is a letter).
+509 spoken "plis senk san nèf" + pairs (confirm). US phones digit groups.
Ambiguous numeric dates: US month-first if both <=12 (confirm). Year = full
cardinal (2026 = de mil vennsis, confirm). Invalid dates/times are left
unchanged, never guessed. Bible refs (Jan 3:16), versions (1.6.2), ZIP,
URLs/emails are protected from number normalization.

## Places / names
Pòtoprens, Kap Ayisyen (Okap), Okay, Gonayiv, Jakmèl, Ayiti; Miami,
Port Saint Lucie, Florida. Wake: Hey Baz / E Baz / Hey Bas = intent, not
content. Stop: kanpe, ase, orevwa.

## Frenchified / calque errors -> natural
bonjour->bonjou, merci->mèsi, comment->kijan, combien->konbyen,
pourquoi->poukisa, deux ans->de zan, et quart->eka, et demie->edmi.
Avoid calques: "sa fè sans" -> "sa gen sans"; "mwen gen bezwen de" -> "m bezwen".
Regional variants accepted, never corrected away: kounya, anfòm, sak pase,
n ap kenbe, tèt chaje. Preserve speaker dialect; fix recognition only.

## Response register
Natural spoken human Kreyòl by default, warm, short. Mirror French/English/
Spanish only when user clearly speaks it; mixed Kreyòl stays Kreyòl.
No Frenchified syntax, no English calques, no literal-translation feel.
Numbers/dates/times in correct Kreyòl forms in tts_text.

## Improvement loop (every build)
Collect Fred corrections + failed transcripts (raw->corrected, dated) ->
classify (hearing/spelling/grammar/phrasing/TTS/calque) -> fix at right
layer -> bump lexicon version -> add to corpus -> re-run full set, no
regression -> report before->after. Corpus grows 8+5 -> 50+ (greetings,
family, church, money, travel, weather, health, work, phones, dates,
questions, kanpe/ase, proverbs, code-switching). Target >=90% words,
zero French transcripts for Kreyòl speech. Zero-cost sources only;
Akademi Kreyòl Ayisyen orthography norms checked per pass.
