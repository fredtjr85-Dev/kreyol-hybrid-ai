# BAZ pre-push checklist (permanent)
Before every push to feat/baz-native-tts-phase2, ALL gates must pass:
1. `javac` compile FatimanNormalize.java + Java vectors harness — 226/226, leaks 0. NEVER push Java without javac (stray-semicolon incident, 1.6.8).
2. Node vectors 452/452.
3. Python vectors 226/226.
4. Corpus 10/10.
5. `aapt2 compile --dir android-app/app/src/main/res` + `aapt2 link` with AndroidManifest.xml + android.jar — full resource compile/link must pass (shortcuts.xml label incident: shortcutShortLabel/shortcutLongLabel must be @string refs, never literals). NEVER push res/ changes without aapt2.
6. FULL Java compile: `javac` ALL android-app Java sources (MainActivity, BazTextToSpeechService, FatimanNativeEngine, FatimanNormalize) against android.jar + ORT classes.jar/stubs — zero errors. NEVER push Java that only compiled FatimanNormalize (duplicate onNewIntent/@Override incident, 1.6.8).
7. node --check web/app.js cloudflare/src/index.js; bash -n build_offline_apk.sh.
No merge main, keystore untouched.
8. Splash/windowBackground: NEVER `<bitmap android:src="@mipmap/ic_launcher"/>` (API 26+ resolves to adaptive-icon XML -> BitmapDrawable inflate crash on open, 2.5.0 incident). Layer item drawable=vector foreground only.
9. Version single source: repo-root `version.json` only. Web source carries `__BAZ_VERSION__`/`__BAZ_VERSION_CODE__` tokens; build injects into staged assets/web and FAILS on any stale version-bearing string != current or leftover token. Never hardcode a release version in web/app.js, web/index.html, gradle, or build script.
