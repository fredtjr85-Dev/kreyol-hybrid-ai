# BAZ 2.0.0/200 — Device assistant + integrations + learning (Muse -> Antigravity)
Past b31bee05 + Antigravity 1.9.2 bump 257a61f (worker /app-version stays 1.9.2/192 until APK upload, then bump 2.0.0/200).

## Shipped
- Native device bridge `AndroidSystem.deviceAction/deviceStatus/listApps`: open app by name, flashlight, volume, alarm/timer (UI shown), calendar insert, maps/directions, dial (compose), SMS/email (compose), web/YouTube search, settings panels (wifi/bluetooth/display/sound/apps/assistant), assistant-role request (RoleManager ROLE_ASSISTANT), clipboard, vibrate, battery/storage/online status.
- Manifest: FLASHLIGHT/VIBRATE/SET_ALARM normal permissions, ASSIST intent-filter, launcher queries. NO CALL_PHONE/SEND_SMS/contacts/files — Android limits, honest: user presses call/send; full default-assistant still needs Fred granting role in system UI; no silent control of other apps (accessibility not requested).
- JS intent parser Kreyòl/FR/EN (louvri X, flach, volim, alam 7:30, rele, voye mesaj, direksyon, kat, youtube, chèche sou entènèt, batri, paramèt wifi, asistan defo). Consent toggle Paramèt default OFF; confirm dialog for dial/sms/calendar/role.
- Integrations: worker `GET /api/integrations` registry (news/search/research/weather/maps/geocode/video/translate link-only/STT/TTS/device/feedback) + Paramèt panel with links/status.
- STT structured: learned corrections applied, contractions, capitalization/punctuation, sense gate — nonsense rejected with clarification, never answered.
- Learning/feedback: thumbs up/down on answers, correction prompt on down, on-device only, clear button. Dev/bug log on-device (errors, device, feedback, STT rejects), view + share in Paramèt; docs/BAZ_DEV_LOG.md in repo.

## Antigravity
Build permanent-signed 2.0.0/200 in-place over 1.9.2, verify diag app=2.0.0 native loaded=true, consent ON then: "louvri YouTube", "flach limen/etehn", "volim monte", "alam 7:30", "batri", "direksyon pou Miami", thumbs, Paramèt integrations/log, upload APK, bump /app-version 2.0.0/200. Fred decides assistant-role grant.
