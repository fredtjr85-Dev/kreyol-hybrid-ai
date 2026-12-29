// Shared vectors parity: worker spellOutNumbersForCreoleTTS (tts_text) +
// JS normalizeForOfflineTTS. Python: run_kreyol_vectors.py. Java: compile
// harness by Antigravity (no javac in Muse VM) against same JSON.
import fs from "fs";
const norm = (s) => String(s).toLowerCase().replace(/-/g, " ").replace(/\s+/g, " ").trim();
const vec = JSON.parse(fs.readFileSync("kreyol_test_vectors.json", "utf8")).vectors;
// JS offline
eval(fs.readFileSync("web/sdk/fatiman-onnx.js", "utf8"));
const jsFn = globalThis.BazFatimanOnnx.normalizeText;
// Worker: extract normalizer section (htIntToWords .. stripMarkdownForTTS)
const w = fs.readFileSync("cloudflare/src/index.js", "utf8");
const start = w.indexOf("const HT_ONES");
const end = w.indexOf("function normalizeDisplay");
if (start < 0 || end < 0) { console.error("worker extract failed"); process.exit(2); }
const workerFn = eval(w.slice(start, end) + "\n;spellOutNumbersForCreoleTTS");
let fails = 0;
for (const [name, fn] of [["js-offline", jsFn], ["worker-tts", workerFn]]) {
  for (const v of vec) {
    const got = fn(v.input), got2 = fn(got);
    const ok = norm(got) === norm(v.expected) && !got.includes("zzpwoteksyon") && !got2.includes("zzpwoteksyon"), idem = norm(got2) === norm(got);
    if (!ok || !idem) { fails++; console.log(`FAIL ${name} bug${v.bug} ${JSON.stringify(v.input)} -> ${JSON.stringify(got)} expected ${JSON.stringify(v.expected)} idem=${idem} (${JSON.stringify(got2)})`); }
  }
  console.log(`${name}: done`);
}
console.log(fails ? `${fails} FAILURES` : `node: ${vec.length * 2}/${vec.length * 2} pass (js+worker, incl idempotence)`);
process.exit(fails ? 1 : 0);
