# BAZ pre-push checklist (permanent)
Before every push to feat/baz-native-tts-phase2, ALL gates must pass:
1. `javac` compile FatimanNormalize.java + Java vectors harness — 178/178, leaks 0. NEVER push Java without javac (stray-semicolon incident, 1.6.8).
2. Node vectors 356/356.
3. Python vectors 178/178.
4. Corpus 8/8.
5. node --check web/app.js cloudflare/src/index.js; bash -n build_offline_apk.sh.
No merge main, keystore untouched.
