// Simulated deterministic corpus (no device/LLM): lexicon simulated_raw ->
// worker correctKreyolTranscript -> corrected; response = lexicon example.
import fs from "fs";
const lex = JSON.parse(fs.readFileSync("kreyol_lexicon.json", "utf8"));
const w = fs.readFileSync("cloudflare/src/index.js", "utf8");
const a = w.indexOf("const KREYOL_CORRECTIONS"), b = w.indexOf("async function refineTranscriptWithGroq");
const correct = eval(w.slice(a, b) + "\n;correctKreyolTranscript");
let fails = 0;
for (const c of lex.test_corpus) {
  const got = correct(c.simulated_raw);
  const ok = got === c.corrected;
  if (!ok) fails++;
  console.log(`${c.id}. raw=${JSON.stringify(c.simulated_raw)} -> corrected=${JSON.stringify(got)} ${ok ? "OK" : "EXPECTED " + JSON.stringify(c.corrected)} | response(simulated)=${JSON.stringify(c.response_example)}`);
}
console.log(fails ? `${fails} FAIL` : `corpus: ${lex.test_corpus.length}/${lex.test_corpus.length} corrected exact (simulated raw, deterministic)`);
process.exit(fails ? 1 : 0);
