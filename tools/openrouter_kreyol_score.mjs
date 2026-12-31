// 3-query factual/Kreyòl scoring for :free candidates. BYOK only:
// OPENROUTER_API_KEY=<your own key> node tools/openrouter_kreyol_score.mjs [model...]
// No key = honest no-run (never use a shared/Fred key for other users).
const key = process.env.OPENROUTER_API_KEY || "";
const models = process.argv.slice(2).length ? process.argv.slice(2)
  : ["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","google/gemma-4-31b-it:free","nvidia/nemotron-3.5-lightning:free","liquid/lfm-3-1.7b:free"];
const queries = ["Ki moun ki Premye Minis Ayiti kounye a?","Ki dènye nouvèl Ayiti jodi a?","Ki lè li ye kounye a, e ki kote m ye?"];
if (!key) { console.log(JSON.stringify({ran:false,reason:"no BYOK key available",models,queries},null,2)); process.exit(0); }
for (const model of models) for (const q of queries) {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions",{method:"POST",
    headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},
    body:JSON.stringify({model,temperature:0.15,messages:[
      {role:"system",content:"Reponn an Kreyòl Ayisyen natirèl. Si w pa sèten, di sa klèman, pa envante."},
      {role:"user",content:q}]})});
  const d = await r.json().catch(()=>({}));
  console.log(JSON.stringify({model,q,status:r.status,raw:d?.choices?.[0]?.message?.content||d?.error?.message||""}));
}
