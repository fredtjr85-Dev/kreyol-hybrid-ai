# BAZ 269 section 5 — Google Workspace Calendar+Tasks OAuth (complete, no build/deploy)

Base: 2f86ae15 (2.5.18/268). Version bump left to the 269 completion commit
(coordinate: this patch does not touch version.json or web/app.js).

## Works (harness-proven, tests/test_baz269_workspace.mjs 7/7)
- Authorization Code + PKCE S256, public client id only. NO client secret
  anywhere (test asserts token request never contains client_secret).
- Connect = read-only scopes: calendar.readonly + tasks.readonly.
- Tokens per-user on-device only (localStorage baz_ws_tokens_v1); Worker
  never sees tokens. Refresh 60s before expiry; disconnect revokes at
  Google + clears storage.
- Read: listEvents (primary, 7d default, normalized), listTasks
  (all lists, open tasks, normalized).
- Confirm-before-write: prepareWrite -> frozen draft + Kreyòl summary +
  hash; executeWrite refuses without confirmed:true + exact hash, draft
  single-use (replay refused, zero API writes in tests). Write scopes
  (calendar.events + tasks) requested incrementally ONLY after a confirmed
  write; if not granted, returns needsAuth authUrl, API not called.
  Kinds: create_event, create_task, complete_task (validated payloads).
- Android redirect com.baz.creole:/oauth2redirect: manifest intent-filter
  + MainActivity routes full URL to window.__bazWorkspaceOAuth, stored in
  localStorage for cold start. Glue in web/sdk/baz-workspace.js
  (BazWorkspace.connect()/instance(), baz-workspace CustomEvent).
- Worker /api/connectors exposes public google_oauth_client_id from env
  GOOGLE_OAUTH_CLIENT_ID (null if unset) + correct read/write scope names.
- Staged in APK assets list (build_offline_apk.sh) + index.html script tag.

## Partial / missing (honest)
- One-time publisher setup still required before any user can connect:
  create Google Cloud project OAuth client type Android (package
  com.baz.creole + signing SHA-1), enable Calendar + Tasks APIs, set
  GOOGLE_OAUTH_CLIENT_ID env on the Worker (public id, not a secret).
  Until then status().configured=false and connect fails honestly with
  CONFIG_MISSING — no fake connected state. Fred does NOT enter a secret;
  per-user override possible via localStorage baz_ws_client_id (BYOK-style).
- Google verification: calendar/tasks scopes are sensitive; unverified app
  = 100-user cap + warning screen until Google verification. Read-only
  first keeps verification scope minimal.
- Connect button placement/styling: Antigravity design lane (function
  hooks ready: BazWorkspace.connect, instance().status/listEvents/
  listTasks/prepareWrite/executeWrite/disconnect).
- Live OAuth round-trip + device proof pending Fred approval + client id.
- Java/aapt2: MainActivity/manifest edits need Antigravity harness.

## Gates
baz269-workspace 7/7; baz260-268 suites all pass (10/22/12/8/28/9/15/21/7);
STT 6/6; node vectors 526/526; python 263/263; Ayibobo 0; syntax OK.
No build, no deploy, /app-version stays 2.5.5/255, no Treg/main.
