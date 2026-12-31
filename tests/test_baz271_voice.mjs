// 2.5.21 hybrid voice: OpenRouter free TTS/STT + Fatiman fallback.
import assert from "node:assert"; import fs from "node:fs";
const worker = fs.readFileSync(new URL("../cloudflare/src/index.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
const { __bazVoice: V } = await import("../cloudflare/src/index.js");
let n=0; const t=(name,fn)=>{return Promise.resolve().then(fn).then(()=>{n++;console.log("ok",name);});};
await t("dual formatter corpus",()=>{
  const d=V.dualFormatSpeech("Avèk $3 000 w ap pi fasil jwenn yon used car nan Port Saint Lucie, li gen 17 an, de zan pase.","us_florida");
  console.log(" offline:",d.offline); console.log(" online :",d.online);
  assert.ok(d.offline.includes("twa mil dola")); assert.ok(d.offline.includes("disèt"));
  assert.ok(d.offline.includes("de zan")); assert.ok(!d.offline.includes("<en>"));
  assert.ok(d.online.includes("twa mil dola")); assert.ok(d.online.includes("<en>used car</en>"));
  assert.ok(d.online.includes("<en>Port Saint Lucie</en>")); });
await t("region lexicon 7 + aliases",()=>{
  for(const r of ["haiti_west","haiti_north","haiti_south","us_florida","us_northeast","canada_quebec","latam_caribbean"])
    assert.ok(V.regionLexicon(r).length>=5,r);
  assert.equal(V.regionKey("south_fl"),"us_florida");
  assert.equal(V.regionKey({region_id:"montreal"}),"canada_quebec");
  assert.ok(V.regionPromptLine("us_florida").includes("Port Saint Lucie")); });
await t("free filter excludes paid inworld/gemini/whisper",()=>{
  assert.equal(V.speechIsFree({id:"fish-audio/s3-pro:free",pricing:{prompt:"0",completion:"0"}}),true);
  assert.equal(V.speechIsFree({id:"inworld/inworld-tts-2",pricing:{prompt:"0.00002",completion:"0"}}),false);
  assert.equal(V.speechIsFree({id:"google/gemini-3.8-flash-lite-tts",pricing:{prompt:"0.0000005",completion:"0.000006"}}),false);
  assert.equal(V.speechIsFree({id:"openai/whisper-large-v3-turbo",pricing:{prompt:"0.00000333",completion:"0"}}),false);
  assert.ok(!V.ttsPreferred.some(id=>id.includes("inworld")));
  assert.deepEqual(V.ttsPreferred,["fish-audio/s3-pro:free","fish-audio/s2.1-pro-free:free"]);
  assert.ok(!V.ttsPreferred.some(id=>id.includes("heygen")));
  assert.ok(V.ttsExcluded.includes("heygen/heygen-voice-1-turbo:free")); });
await t("TTS 429 failover simulated",async()=>{
  let calls=0;
  const env={__orFetch:async(url,init)=>{ calls++;
    if(url.includes("output_modalities")) return {ok:true,json:async()=>({data:V.ttsPreferred.map(id=>({id,pricing:{prompt:"0",completion:"0"}}))})};
    const body=JSON.parse(init.body);
    if(body.model===V.ttsPreferred[0]) return {ok:false,status:429,arrayBuffer:async()=>new ArrayBuffer(0)};
    assert.ok(body.input.includes("<en>used</en>"));
    return {ok:true,status:200,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer}; }};
  const r=await V.callTTS("sk-or-"+"a".repeat(24),"Avèk $3 000 jwenn yon used",env,{region:"us_florida"});
  assert.equal(r.model,V.ttsPreferred[1]); assert.equal(r.attempts[0].status,429);
  assert.ok(r.audio_base64); assert.ok(r.ttfa_ms>=0); });
await t("STT free + region prompt simulated",async()=>{
  const env={__orFetch:async(url,init)=>{
    if(url.includes("output_modalities")) return {ok:true,json:async()=>({data:[{id:"fish-audio/transcribe-2-pro:free",pricing:{prompt:"0",completion:"0"}}]})};
    const body=JSON.parse(init.body);
    assert.equal(body.model,"fish-audio/transcribe-2-pro:free");
    assert.ok(body.prompt.includes("Port Saint Lucie")); assert.equal(body.language,"ht");
    return {ok:true,status:200,json:async()=>({text:"sak pase, mwen nan Port Saint Lucie"})}; }};
  const file={name:"voice.webm",arrayBuffer:async()=>new Uint8Array([9,9]).buffer};
  const r=await V.callSTT("sk-or-"+"b".repeat(24),file,env,"ht","us_florida");
  assert.ok(r.corrected_transcript.toLowerCase().includes("sak pase")); });
await t("BYOK only, fallback wiring, no UI redesign",()=>{
  assert.ok(!worker.includes("env.OPENROUTER_API_KEY"));
  assert.ok(worker.includes("fatiman_offline")); assert.ok(worker.includes("OR_TTFA_CAP_MS = 2000"));
  assert.ok(app.includes("/api/tts")); assert.ok(app.includes("x-baz-openrouter-key"));
  // STT demoted behind Groq Whisper (402 balance gate live 2026-12-31)
  const groqAt=worker.indexOf("stt = await transcribeWithGroqWhisper");
  const orAt=worker.indexOf("stt = await callOpenRouterSTT");
  assert.ok(groqAt>0 && orAt>groqAt,"Groq STT must run before OpenRouter STT"); });
console.log(`baz271 ${n}/${n} PASS`);
