import { createRequire } from "module";
const stt = createRequire(import.meta.url)("../web/sdk/kreyol-stt.js");
const cases = [
  ["De Wa chapit 6 vèsè 16", "De Wa chapit 6 vèsè 16"],
  ["map pale ak ou", "m ap pale ak ou"],
  ["sa c'est bon", "sa se bon"],
  ["nap vini demen", "n ap vini demen"],
  ["mais oui, pourquoi maintenant", "men wi, poukisa kounye a"],
  ["sak pase, n ap boule", "sak pase, n ap boule"],
];
let pass = 0;
for (const [raw, exp] of cases) {
  const got = stt.decryptKreyolTranscript(raw, {});
  if (got !== exp) { console.error("FAIL", raw, exp, got); process.exit(1); }
  pass++;
}
if (stt.gibberishScore("uh uh uh") < 2) throw new Error("gibberish not rejected");
if (stt.gibberishScore("bonjou kijan ou ye") >= 2) throw new Error("good speech rejected");
// own VAD: 0.5s silence + 1s 150Hz voiced tone + 0.5s silence @16k
const pcm = new Float32Array(32000);
for (let i = 8000; i < 24000; i++) pcm[i] = 0.3 * Math.sin(2 * Math.PI * 150 * i / 16000);
const v = stt.vadTrim(pcm, 16000);
if (v.speechMs < 800 || v.pcm.length >= pcm.length) throw new Error("vadTrim " + JSON.stringify(v.speechMs));
const sil = stt.vadTrim(new Float32Array(16000), 16000);
if (sil.speechMs !== 0) throw new Error("silence not empty");
const chunks = stt.strideChunks(new Float32Array(16000 * 40), 16000);
if (chunks.length < 3) throw new Error("stride chunks");
console.log(`stt_decrypt: ${pass}/${cases.length} + gibberish + own VAD + stride ok`);
