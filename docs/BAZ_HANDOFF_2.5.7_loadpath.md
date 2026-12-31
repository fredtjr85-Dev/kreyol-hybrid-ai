# BAZ 2.5.7/257 — load-path final (Muse review of Antigravity draft b4c5f1db)

Base: draft/baz-257-loadpath b4c5f1db (parent feat/baz-mockups-exact-ui 8fbcf5c7 / 2.5.6). Reviewed, not restarted.

## Root cause (Antigravity, verified in diff)
Remote-first WebView: online launch loaded workers.dev UI, so bundled 2.5.6 fixes never showed; hardcoded 2.5.3 strings in app.js/index.html.

## Draft verified
- Bundled-first intercept: non-API workers.dev paths served from assets/web online+offline; `webSource=bundled`.
- API passthrough: /api/, /health, /app-version, /download/ go to network online; offline /api returns 503 JSON queued message.
- clearCache(true) on version stamp change only — HTTP cache only, no WebStorage/localStorage/history clear, settings preserved. Stale web-* dirs deleted.
- Diag: `native=<ver> bundle=<ver> source=bundled|remote ... offline=...`, plus getBundleSource/getBundleVersion.
- SVG MIME image/svg+xml.

## Muse fixes on top
1. **Bridge mismatch (real bug):** JS calls `AndroidSystem.getBundleVersion/getBundleSource`, draft added them only to TTS bridge (NativeBridge/AndroidTTS) — would always fall back. Added to AndroidSystemBridge too.
2. **Version single source:** new repo-root `version.json` {version 2.5.7, code 257}. Build script + gradle read it; OUT_APK name derived. All hardcoded 2.5.7/257 in web/app.js + web/index.html replaced with `__BAZ_VERSION__`/`__BAZ_VERSION_CODE__` tokens, injected into staged assets/web at build.
3. **Build gate:** after injection, build FAILS on leftover token or any stale version-bearing string (app=, ?v=, BAZ v, >BAZ, VERSION=") != current. Historical comments (BAZ 2.0.1 section headers) excluded by pattern. Verified: clean staged passes, injected app=2.5.3 correctly detected stale.
4. Gradle versionCode/Name now read version.json (was stale 254/2.5.4).
5. PRE_PUSH_CHECKLIST gate 9 added.

## Honest limits
- allowRemoteWeb is never set true: remote UI never loads; updates arrive via APK + /app-version check. Intentional bundled-first.
- Non-API paths outside bundled map fall through to network (fallback only).
- Worker /app-version latest stays 2.5.5/255 until Antigravity uploads 2.5.7 APK, then bumps (existing pattern — no update prompt to missing APK).
- Remote/static web deploy must run same token injection before serving web/ (tokens are build-time).
- Device proof pending Fred: cold open diag native=2.5.7 bundle=2.5.7 source=bundled, settings/localStorage intact after upgrade, airplane opens bundled, online chat API works.

## Gates
Full Java compile (android-35 + ORT 1.20) OK; Java vectors 226/226 leaks 0; node 452/452; python 226/226; corpus 10/10; STT decrypt 6/6; aapt2 compile+link OK; node --check app/worker OK; bash -n OK; Ayibobo 0; splash <bitmap> element 0; staged version gate pass + stale-fail verified.

## Antigravity after Fred approval
Pull feat/baz-mockups-exact-ui final head, build permanent-signed 2.5.7/257, verify cold-open diag source=bundled, upload APK, bump Worker /app-version to 2.5.7/257, report size/sha256. No APK built by Muse.
