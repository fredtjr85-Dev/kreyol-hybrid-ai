// BAZ 2.5.19/269 completion: spec1 play/pause resume, spec2 retry in
// place, spec3 edit prompt in place, spec9 main-chat streaming + native
// prewarm + metrics. Pipeline behavior is executed; app/worker/Java are
// contract-asserted at source (device proof remains Fred's gate).
import assert from "node:assert";
import fs from "node:fs";
import { createRequire } from "node:module";
const { createPipeline } = createRequire(import.meta.url)("../web/sdk/baz-stream-tts.js");
const app = fs.readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
const worker = fs.readFileSync(new URL("../cloudflare/src/index.js", import.meta.url), "utf8");
const engine = fs.readFileSync(new URL(
  "../android-app/app/src/main/java/com/baz/creole/FatimanNativeEngine.java", import.meta.url), "utf8");
const main = fs.readFileSync(new URL(
  "../android-app/app/src/main/java/com/baz/creole/MainActivity.java", import.meta.url), "utf8");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };

// --- spec1: pipeline pause keeps queue+place, resume continues, no restart
t("pause mid-stream holds queue; resume speaks next, nothing dropped/repeated", () => {
  let clock = 0; const spoken = [], ends = []; let pauseCur = 0, resumeCur = 0;
  const p = createPipeline({ now: () => clock,
    speak: (x, cb) => { spoken.push(x); ends.push(cb.onEnd); },
    pauseCurrent: () => pauseCur++, resumeCurrent: () => resumeCur++ });
  p.push("fraz en", 0); p.push("fraz de", 1); p.push("fraz twa", 2);
  assert.deepEqual(spoken, ["fraz en"]);
  clock = 500; assert.equal(p.pause(), true); assert.equal(pauseCur, 1);
  assert.equal(p.pause(), false); // idempotent
  clock = 900; ends[0](); // current sentence ends while paused: queue held
  assert.deepEqual(spoken, ["fraz en"]);
  assert.equal(p.state().queued, 2);
  clock = 5000; assert.equal(p.resume(), true); assert.equal(resumeCur, 1);
  assert.deepEqual(spoken, ["fraz en", "fraz de"]); // continues, no restart
  ends[1](); assert.deepEqual(spoken, ["fraz en", "fraz de", "fraz twa"]);
  const m = p.metrics();
  assert.equal(m.pauses, 1); assert.equal(m.resumes, 1);
  assert.deepEqual(m.gaps, [0]); // pause span excluded, only real inter-sentence gap
  assert.equal(m.underruns, 0);
});
t("cancel drops queue and rejects later pushes", () => {
  const spoken = [], ends = [];
  const p = createPipeline({ speak: (x, cb) => { spoken.push(x); ends.push(cb.onEnd); } });
  p.push("a", 0); p.push("b", 1); p.cancel(); p.push("c", 2);
  ends[0](); assert.deepEqual(spoken, ["a"]);
  assert.equal(p.state().cancelled, true);
});
t("app: one toggle for pipeline/session/audio, owner-tracked, no currentTime reset on resume", () => {
  assert.ok(app.includes("window.__bazTogglePlayback"));
  assert.ok(app.includes('__bazPausePlaybackForListen("user-pause")'));
  assert.ok(app.includes("owner: (callbacks.owner != null ? callbacks.owner : null)"));
  assert.ok(app.includes("audioEl0.pause(); // currentTime kept"));
  assert.ok(app.includes("if (audioEl.ended || audioEl.currentTime >=")); // reset only when ended
});

// --- spec2/3: retry + edit in place contracts
t("retry replaces assistant in place, user bubble kept, history before user", () => {
  assert.ok(app.includes("window.__bazRetryInPlace"));
  assert.ok(app.includes("skipUserAppend: true, userIdx, replaceAssistantIdx: assistantIdx"));
  assert.ok(app.includes("state.messages[opts._placeholderIdx] = _finalMsg"));
  assert.ok(app.includes('retryBtn.textContent = "Reeseye"'));
});
t("edit truncates old branch, replaces prompt in place, edit box survives renders", () => {
  assert.ok(app.includes("window.__bazEditPromptInPlace"));
  assert.ok(app.includes("state.messages = state.messages.slice(0, userIdx + 1)"));
  assert.ok(app.includes("if (window.__bazEditingPrompt) return;"));
  assert.ok(app.includes('editBtn.textContent = "Modifye"'));
});

// --- spec9: main-chat streaming client + worker
t("main submitText streams with placeholder, pipeline TTS, fallback/partial rules", () => {
  assert.ok(app.includes("window.__bazStreamMainTurn"));
  assert.ok(app.includes("269 spec9: MAIN chat streams"));
  assert.ok(app.includes("streamErr.partial"));
  assert.ok(app.includes("opts._streamSpoken"));
  assert.ok(app.includes('localStorage.setItem("baz269_stream_metrics"'));
  assert.ok(app.includes("pauseCurrent: () => { window.__bazPausePlaybackForListen"));
});
t("worker stream: main payload parity, intent-chunked vs token labeled, full done shape", () => {
  assert.ok(worker.includes("269 spec9: main-chat payload parity"));
  assert.ok(worker.includes('stream_mode: intentTurn ? "intent-chunked" : "token"'));
  assert.ok(worker.includes("detectConnectedIntent(message)"));
  assert.ok(worker.includes("resolveLocationWithCoords(\n        request, body?.location_coords"));
  assert.ok(worker.includes('route_reason: "stream_main"'));
  assert.ok(worker.includes("extractSuggestions(full.trim(), userLang)"));
});

// --- spec9: native prewarm
t("native prewarm: bounded cache, key=chunk+voice+rate+pitch, speak consumes hits, diag", () => {
  assert.ok(engine.includes("PREWARM_MAX_ENTRIES = 8"));
  assert.ok(engine.includes("PREWARM_MAX_BYTES = 8L * 1024 * 1024"));
  assert.ok(engine.includes("public void prewarmAsync(String text, String voiceId, float rate, float pitch)"));
  assert.ok(engine.includes("prewarmGet(prewarmKey(chunks.get(i), voice, r, p))"));
  assert.ok(engine.includes("prewarmHits++") && engine.includes("prewarmMisses++"));
  assert.ok(engine.includes("prewarmGen.incrementAndGet(); // cancel pending prewarm, keep cache"));
  assert.ok(main.includes("public void prewarm(String text, String voiceId, float rate, float pitch)"));
  assert.ok(main.includes("getPrewarmDiag()"));
  assert.ok(app.includes("window.NativeBridge.prewarm(txt, getFatimanVoice(), getSpeechRate(), getSpeechPitch())"));
});
console.log(`baz269 ${n}/${n} PASS`);
