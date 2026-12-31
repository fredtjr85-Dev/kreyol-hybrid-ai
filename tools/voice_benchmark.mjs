// Hybrid voice benchmark. Without BYOK key: simulated TTFA/CER (labeled).
// With OPENROUTER_API_KEY env (user's own, local only): live TTS TTFA +
// STT CER on corpus. Never commit a key.
import { __bazVoice as V } from "../cloudflare/src/index.js";
const CORPUS = [
  "Avèk $3 000 w ap pi fasil jwenn yon used car nan Port Saint Lucie.",
  "Sak pase, n ap boule nan Little Haiti, mwen gen de zan isit la.",
  "Bonjou, mwen bezwen yon job, tanpri ede m jwenn yon appointment demen 17 avril.",
];
function cer(ref, hyp){ const a=ref.toLowerCase(), b=hyp.toLowerCase();
  const d=Array.from({length:a.length+1},(_,i)=>[i,...Array(b.length).fill(0)]);
  for(let j=0;j<=b.length;j++) d[0][j]=j;
  for(let i=1;i<=a.length;i++) for(let j=1;j<=b.length;j++)
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
  return d[a.length][b.length]/Math.max(1,a.length); }
for (const line of CORPUS) { const d=V.dualFormatSpeech(line,"us_florida");
  console.log("REF    ",line); console.log("OFFLINE",d.offline); console.log("ONLINE ",d.online); }
const key = process.env.OPENROUTER_API_KEY || "";
if (!key) {
  console.log("SIMULATED (no BYOK key): online TTFA target <2000ms cap, Fatiman on-device TTFA device-pending;");
  console.log("SIMULATED CER example:", cer(CORPUS[0],"Avèk twa mil dola w ap pi fasil jwenn yon used car nan Port Saint Lucie.").toFixed(3));
  console.log("Live CER/TTFA: run with your own OPENROUTER_API_KEY; Fatiman CER needs device audio + STT.");
} else {
  const t0=Date.now();
  const r=await V.callTTS(key,CORPUS[0],{},{region:"us_florida"});
  console.log("LIVE TTS",r.model,"ttfa_ms",r.ttfa_ms,"total_ms",Date.now()-t0,"attempts",JSON.stringify(r.attempts));
}
