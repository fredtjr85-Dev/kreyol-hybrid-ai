# BAZ Google Workspace (Calendar+Tasks) — publisher setup checklist

One-time setup by Fred (publisher). No client secret exists or is needed:
BAZ uses Authorization Code + PKCE S256 with a public Android client ID.
Tokens stay per-user on-device; the Worker only serves the public client ID.

## 1. Google Cloud project + APIs
- [ ] Create/select a Google Cloud project for BAZ (dedicated, not shared).
- [ ] APIs & Services > Library: enable **Google Calendar API**.
- [ ] APIs & Services > Library: enable **Google Tasks API**.

## 2. Google Auth platform > Branding (consent screen)
- [ ] App name: `BAZ`
- [ ] User support email: Fred's support email (shown to users).
- [ ] App logo: BAZ Variant 2 mark (optional now, required for verification).
- [ ] Application home page: public BAZ page URL (required for verification).
- [ ] Privacy policy URL: public page stating Calendar/Tasks data stays
      on-device, is never sold/shared, Limited Use disclosure (required
      for verification).
- [ ] Terms of service URL: optional.
- [ ] Authorized domains: domain(s) of home page / privacy policy.
- [ ] Developer contact email: Fred's email.

## 3. Google Auth platform > Audience
- [ ] User type: **External**.
- [ ] Publishing status: start **Testing**.
- [ ] Test users: add Fred's Google account (+ any testers, max 100).
      Non-test users get `403 access_denied` while in Testing.
- [ ] Known Testing limit: refresh tokens expire after 7 days; publishing
      to Production removes that. Unverified + sensitive scopes in
      Production = "unverified app" warning + 100-user lifetime cap until
      Google verification. Calendar/Tasks scopes are sensitive, not
      restricted — no CASA security assessment.

## 4. Google Auth platform > Data Access (scopes, exact)
Add exactly these four (must match code, or users see unverified warning):
- [ ] `https://www.googleapis.com/auth/calendar.readonly` (connect/read)
- [ ] `https://www.googleapis.com/auth/tasks.readonly` (connect/read)
- [ ] `https://www.googleapis.com/auth/calendar.events` (incremental,
      only after user confirms a write in-app)
- [ ] `https://www.googleapis.com/auth/tasks` (incremental, same rule)
- [ ] Scope justifications (for verification): read scopes show the user's
      own events/tasks in BAZ on-device; write scopes create/complete only
      items the user explicitly confirms in-app; no data leaves the device
      except Google API calls; no ads, no sharing, no server storage.

## 5. Google Auth platform > Clients (Android client)
- [ ] Create Client > Application type: **Android**.
- [ ] Name: `BAZ Android` (console-only label).
- [ ] Package name: `com.baz.creole` (exact, from AndroidManifest).
- [ ] SHA-1 certificate fingerprint: SHA-1 of the **permanent signing
      keystore** used for shipped APKs (Antigravity provides it, e.g.
      `keytool -list -v -keystore <permanent.keystore>` or
      `apksigner verify --print-certs baz.apk`). Debug-keystore SHA-1
      will NOT match installed permanent-signed builds. If distributed
      via Google Play later, also add the Play App Signing SHA-1
      (second Android client or additional fingerprint).
- [ ] If the client page shows Advanced Settings > **Custom URI scheme**,
      enable it. Redirect used by BAZ: `com.baz.creole:/oauth2redirect`.
- [ ] No Web client, no client secret — do not create/store one.
- [ ] Copy the client ID (`...apps.googleusercontent.com`, public).

## 6. Wire the public client ID (no secret)
- [ ] Set Worker env `GOOGLE_OAUTH_CLIENT_ID=<client id>` (plain var,
      served by `/api/connectors`; deploy is a separate Fred approval), OR
      for a pre-deploy device test set localStorage `baz_ws_client_id`.
- [ ] Until set: app honestly shows unconfigured / `CONFIG_MISSING`.

## 7. Live round-trip test plan (Fred's account, after build approval)
1. Fresh install, open Workspace connect: before client ID is set, verify
   honest unconfigured state (no fake connected).
2. Connect: Google consent shows BAZ + read-only Calendar/Tasks only.
3. Approve; redirect returns into BAZ (`com.baz.creole:/oauth2redirect`),
   status connected. Cold-start variant: kill app mid-flow, reopen.
4. Read: list next-7-days events + open tasks; compare against Google
   Calendar/Tasks apps for the same account.
5. Write guard: prepare a test task, cancel at confirmation — verify
   nothing was created in Google Tasks.
6. Confirm write: create test task + test event; incremental consent for
   write scopes appears once; verify both exist in Google apps.
7. Complete the test task from BAZ; delete test items in Google (cleanup).
8. Disconnect in BAZ; verify access removed at
   myaccount.google.com > Security > Third-party access, and BAZ status
   returns to disconnected.
9. Reconnect; verify refresh works after access-token expiry (or forced
   expiry) without re-consent. Note 7-day refresh expiry while Testing.

## 8. Verification (before public scale)
- [ ] Publish to Production, submit for verification: branding, verified
      domain, privacy policy with Limited Use disclosure, scope
      justifications, demo video of connect/read/confirm-write/disconnect.
- [ ] Sensitive-scope review only (no CASA). Until approved: warning
      screen + 100-user lifetime cap apply in Production.
