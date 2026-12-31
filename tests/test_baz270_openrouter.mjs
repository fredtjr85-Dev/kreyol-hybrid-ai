// 2.5.20 OpenRouter BYOK smart switching, free-only.
import assert from "node:assert"; import fs from "node:fs";
const worker = fs.readFileSync(new URL("../cloudflare/src/index.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
const { __bazOpenRouter: OR } = await import("../cloudflare/src/index.js");
let n=0; const t=(name,fn)=>{fn();n++;console.log("ok",name);};
const free=(id,extra={})=>({id,name:id,context_length:262144,created:1798000000,
  pricing:{prompt:"0",completion:"0"},
  architecture:{input_modalities:["text"],output_modalities:["text"]},
  supported_parameters:["tools"],...extra});
t("paid and music models filtered out",()=>{
  assert.equal(OR.isFree(free("a/b:free")),true);
  assert.equal(OR.isFree(free("a/b",{pricing:{prompt:"0.1",completion:"0"}})),false);
  assert.equal(OR.isFree(free("google/lyria-4")),false);
  assert.equal(OR.isFree(free("openrouter/free")),true);});
t("task classification",()=>{
  assert.equal(OR.classify("Ekri kòd JavaScript pou fonksyon sa"),"code");
  assert.equal(OR.classify("Kalkile 25 * 48"),"reasoning");
  assert.equal(OR.classify("Bonjou"),"fast");
  assert.equal(OR.classify("x",true),"long");});
t("ranking picks code model for code, all free",()=>{
  const cat=[free("google/gemma-4-31b-it:free"),free("z-ai/glm-5.3:free"),
    free("paid/model",{pricing:{prompt:"1",completion:"1"}}),free("openrouter/free")];
  const r=OR.rank(cat,"code","auto");
  assert.ok(r.every(m=>!m.id.startsWith("paid")));
  assert.equal(r[0].id,"z-ai/glm-5.3:free");});
t("request body free-only guardrails",()=>{
  const b=OR.requestBody(OR.rank([free("a/x:free")],"general","auto"),[{role:"user",content:"hi"}],"general","auto",false,false);
  assert.ok(b.models.includes("openrouter/free"));
  assert.equal(b.provider.max_price.prompt,0);
  assert.equal(b.provider.max_price.completion,0);
  assert.equal(b.provider.data_collection,"deny");
  assert.equal(b.provider.allow_fallbacks,true);});
t("no shared/env OpenRouter key path; BYOK header only",()=>{
  assert.ok(!worker.includes("env.OPENROUTER_API_KEY"));
  assert.ok(worker.includes("x-baz-openrouter-key"));
  assert.ok(app.includes("baz_openrouter_key"));
  assert.ok(!app.includes("openrouter_key:"));
  assert.ok(html.includes("baz270-or-key"));});
t("catalog live-updated + cached, fallback chain preserved",()=>{
  assert.ok(worker.includes("https://openrouter.ai/api/v1/models"));
  assert.ok(worker.includes("openrouter:free-catalog:v1"));
  assert.ok(worker.includes("callGeminiLLM")&&worker.includes("callGroqLLM")&&worker.includes("callDuckAiLLM"));
  assert.ok(worker.includes("/api/models/openrouter"));});
t("270 pools + preferred chains verified-shape",()=>{
  assert.deepEqual(OR.pools,["chat_reasoning","vision_multimodal","fast_chat","tool_calling","long_context"]);
  assert.equal(OR.preferred.vision_multimodal[0],"nvidia/nemotron-3.5-super-vl:free");
  assert.equal(OR.preferred.chat_reasoning[0],"z-ai/glm-5.3:free");
  assert.deepEqual(OR.preferred.chat_reasoning,["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","openrouter/free"]);
  assert.deepEqual(OR.preferred.fast_chat,["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","openrouter/free"],"master spec locked fast chain");
  assert.deepEqual(OR.preferred.vision_multimodal,["nvidia/nemotron-3.5-super-vl:free","google/gemma-4-31b-it:free","openrouter/free"]);
  assert.equal(OR.classify("Gade foto sa"),"vision_multimodal");
  const cat=[free("google/gemma-4-31b-it:free",{architecture:{input_modalities:["text","image"],output_modalities:["text"]}}),
    free("nvidia/nemotron-3.5-super-vl:free",{architecture:{input_modalities:["text","image"],output_modalities:["text"]}}),
    free("z-ai/glm-5.3:free"),free("openrouter/free",{architecture:{input_modalities:["text","image"],output_modalities:["text"]}})];
  assert.equal(OR.rank(cat,"vision_multimodal","auto")[0].id,"nvidia/nemotron-3.5-super-vl:free");
  const reg=OR.buildRegistry(cat,0);
  assert.equal(reg.version,2); assert.equal(reg.ttl_seconds,43200);
  for(const k of OR.pools) assert.ok(Array.isArray(reg.pools[k]),k);
  const lockCat=[...cat,free("nvidia/nemotron-3.5-lightning:free"),free("liquid/lfm-3-1.7b:free"),
    free("nvidia/nemotron-3-ultra-550b-a55b:free")];
  const fastIds=OR.rank(lockCat,"fast_chat","auto").map(m=>m.id);
  assert.ok(!fastIds.includes("nvidia/nemotron-3.5-lightning:free"));
  assert.ok(!fastIds.includes("liquid/lfm-3-1.7b:free"));
  assert.ok(!fastIds.includes("google/gemma-4-31b-it:free")); // gemma vision-only
  assert.deepEqual(OR.chain(OR.rank(lockCat,"fast_chat","auto"),"fast_chat"),["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","openrouter/free"],"locked fast chain, no ranked extras");
  assert.deepEqual(OR.chain(OR.rank(lockCat,"chat_reasoning","auto"),"chat_reasoning"),
    ["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free","openrouter/free"]);
  assert.ok(worker.includes("openrouter:registry:v2")&&worker.includes("scheduled"));
  assert.ok(fs.readFileSync(new URL("../cloudflare/wrangler.jsonc",import.meta.url),"utf8").includes("17 */12 * * *"));});
t("factual temperature 0.15 grounded",()=>{
  const b=OR.requestBody(OR.rank([free("z-ai/glm-5.3:free")],"chat_reasoning","auto"),
    [{role:"system",content:"x"}], "chat_reasoning","auto",false,false,true);
  assert.equal(b.temperature,0.15); assert.ok(worker.includes("sitasyon anliy [1]"));});
// simulated 429 -> next model -> success (no key, injected fetch)
{
  const cat=[free("z-ai/glm-5.3:free"),free("nvidia/nemotron-3-ultra-550b-a55b:free"),free("openrouter/free")];
  let calls=[];
  const fakeFetch=async(url,init)=>{
    if(String(url).includes("/models")) return {ok:true,json:async()=>({data:cat})};
    const body=JSON.parse(init.body); calls.push(body.model);
    if(body.model==="z-ai/glm-5.3:free") return {ok:false,status:429,text:async()=>"rate limited"};
    return {ok:true,status:200,json:async()=>({model:body.model,usage:{cost:0},
      choices:[{message:{content:"Wi, m la."},finish_reason:"stop"}]})};};
  const env={__orFetch:fakeFetch};
  // prime catalog via sync with injected fetch
  await OR.syncRegistry(env, fakeFetch);
  const res=await OR.call("sk-or-testtesttesttest1234","Ki dènye nouvèl Ayiti?",[],env,"","ht","","[1] sous",false,"","chat_reasoning");
  assert.deepEqual(calls,["z-ai/glm-5.3:free","nvidia/nemotron-3-ultra-550b-a55b:free"]);
  assert.equal(res.or_attempts[0].status,429); assert.equal(res.model,"nvidia/nemotron-3-ultra-550b-a55b:free");
  n++; console.log("ok simulated 429 fallback chain",JSON.stringify(res.or_attempts));}
console.log(`baz270 ${n}/${n} PASS`);
