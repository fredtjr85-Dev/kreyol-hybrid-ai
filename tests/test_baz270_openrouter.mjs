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
console.log(`baz270 ${n}/${n} PASS`);
