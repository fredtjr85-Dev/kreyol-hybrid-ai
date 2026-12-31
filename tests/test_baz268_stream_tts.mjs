import assert from "node:assert";
import { createRequire } from "node:module";
const { autoReadEnabled, splitEarly, createPipeline } = createRequire(import.meta.url)("../web/sdk/baz-stream-tts.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
t("auto-read default on, never ask; explicit off respected", () => {
  assert.equal(autoReadEnabled(null), true);
  assert.equal(autoReadEnabled({ getItem: () => null }), true);
  assert.equal(autoReadEnabled({ getItem: () => "false" }), false);
});
t("early flush first clause before sentence end", () => {
  const r = splitEarly("Bonjou Fred, mwen pare pou m ede w jodi a ak tout kesyon", true, false);
  assert.equal(r.chunks[0], "Bonjou Fred,"); assert.ok(r.rest.length > 0);
});
t("early flush 48-char cap", () => {
  const r = splitEarly("a".repeat(20) + " " + "b".repeat(20) + " " + "c".repeat(20), true, false);
  assert.ok(r.chunks.length >= 1 && r.chunks[0].length <= 48);
});
t("full sentences + force tail, nothing dropped", () => {
  const r = splitEarly("Premye fraz la. Dezyèm fraz la! Rès san pwen", false, true);
  assert.deepEqual(r.chunks, ["Premye fraz la.", "Dezyèm fraz la!", "Rès san pwen"]);
});
t("lookahead prepares N+1 while N plays; metrics", () => {
  let clock = 0; const prepared = [], spoken = [], ends = [];
  const p = createPipeline({ now: () => clock,
    prepare: (x) => { prepared.push(x); return x.toUpperCase(); },
    speak: (x, cb) => { spoken.push(x); ends.push(cb.onEnd); } });
  clock = 300; p.token();
  clock = 600; p.push("fraz en", 0);
  clock = 700; p.push("fraz de", 1); // prepared while 1 plays
  assert.deepEqual(prepared, ["fraz en", "fraz de"]);
  clock = 1600; ends[0](); // gap measured to next start
  assert.deepEqual(spoken, ["FRAZ EN", "FRAZ DE"]);
  const m = p.metrics();
  assert.equal(m.ttft, 300); assert.equal(m.firstAudio, 600);
  assert.equal(m.firstAudioUnder1500, true); assert.deepEqual(m.gaps, [0]);
  assert.equal(m.lookaheadHits, 1); assert.equal(m.sentences, 2);
});
t("underrun counted when queue starves mid-stream", () => {
  let clock = 0; const ends = [];
  const p = createPipeline({ now: () => clock, speak: (x, cb) => ends.push(cb.onEnd) });
  p.push("a", 0); clock = 1000; ends[0]();
  assert.equal(p.metrics().underruns, 1);
  p.close(); assert.equal(p.metrics().endpoint, 1000);
});
t("before/after: serial full-wait vs streaming first-audio (simulated)", () => {
  // Before: speak only after full generation (sim 4200ms) + synth 400 = 4600.
  // After: ttft 300 + first clause 600 -> firstAudio 600 (<1500 target).
  let clock = 0; const p = createPipeline({ now: () => clock, speak: () => {} });
  clock = 300; p.token(); clock = 600; p.push("Bonjou Fred,", 0);
  assert.ok(p.metrics().firstAudio < 1500 && p.metrics().firstAudio < 4600);
  console.log(`  before first-audio=4600ms(sim) after=${p.metrics().firstAudio}ms(sim)`);
});
console.log(`baz268 ${n}/${n} PASS`);
