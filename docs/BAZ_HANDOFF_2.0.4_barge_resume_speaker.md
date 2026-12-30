# BAZ 2.0.4/204 — barge-in pause/resume + speaker profile

Fred: mic overly sensitive, stops BAZ reading; slight interruption with
no new instruction must resume at the SAME spot, not restart. Plus voice
training speaker profile on-device with consent, differentiate his voice
from background noise, context relevance gate ignores unrelated speech.
No cloud biometric upload; delete profile anytime.

## Shipped
- Sentence-queued playback (`_playback.idx` = sentence being spoken,
  short fragments merged). Pause-for-listen (mic tap, wake, new
  instruction, reader Poz) stops audio but keeps session+idx.
- No instruction (5.5s silence, empty, gibberish, cancel, no-answer
  recording) -> auto-resume re-speaking only that sentence onward.
- New instruction -> reading session preserved (`_pausedPlayback`,
  survives the answer), "▶ Kontinye li kote m te ye a" chip (✕ discards)
  + voice "kontinye / reprann li" resumes in place. Explicit stop /
  kanpe clears the place.
- Article reader Poz/Kontinye resumes exact sentence; chunk advance on
  resumed finish. Conversation follow-up only after final sentence.
- Sustained-speech thresholds: native wake partial must repeat phrase
  in 2 partials spanning >=600ms (final result immediate); recording
  VAD floor 0.006->0.012, noise x2.5->x3.5, speech must sustain >=350ms.
- Speaker profile (Paramèt > Vwa mwen): consent checkbox required,
  3-phrase enrollment, mel-band + pitch template in localStorage only,
  gate toggle, delete button. Recording path computes similarity
  (diag `speakerSim`, log BAZ_SPEAKER).
- Relevance gate (`__bazRelevanceGate`): TTS-echo overlap >=50% with
  current sentence, unrelated background fragment while paused, or
  not-profile-voice (sim<0.5) with no instruction -> ignored + resume.
  Clear question/instruction/Hey Baz command NEVER blocked.

## Honest limits
- Lightweight mel+pitch template, NOT security-grade speaker ID; similar
  voices/TV may pass, Fred hoarse/far may score low (hence instruction
  override). Android native STT exposes no PCM to JS: similarity runs
  on recording path; echo/relevance/sustained-wake gates run everywhere.
- Resume granularity = current sentence (re-speaks that sentence), not
  mid-word. Server-audio (fullAudioUrl) playback not sentence-queued.

## Antigravity
Build permanent-signed 2.0.4/204 over 2.0.3, verify diag app=2.0.4
native loaded=true, upload APK, bump /app-version 2.0.4/204, size/sha256.
Fred device: read article -> cough/TV noise (keeps reading or resumes
same sentence), Hey Baz -> silence (resumes), Hey Baz + question
(answer + Kontinye chip -> resumes same sentence), enroll voice in
Paramèt, background voice fragment ignored, delete profile works.
