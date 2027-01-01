import assert from "node:assert"; import fs from "node:fs";
import {__bazSearch as S} from "../cloudflare/src/index.js";
let n=0; const ok=(c,m)=>{assert.ok(c,m);n++;};
const app=fs.readFileSync("web/app.js","utf8"), worker=fs.readFileSync("cloudflare/src/index.js","utf8");
// contract: recap + Moun + tabs send {query}, lowercase tab; no API {q}
ok(app.includes('{query:q,tab:"tout"}'),"Moun sends {query,tout}");
ok(app.includes('{query:title+suffix,tab:tab}')&&app.includes('q("videyo"')&&app.includes('q("tout"'),"recap sends {query,videyo/tout}");
ok(app.includes("{ query: q, tab: searchTab }"),"search tab sends {query,tab}");
ok(!/api\/search[\s\S]{0,200}?\{q:/.test(app),"zero {q} API payloads");
ok(app.includes("searchAbort.abort()")&&app.includes("seq !== searchSeq"),"cancel stale + seq guard");
ok(app.includes("deb = setTimeout"),"debounce typing");
// worker accepts both, normalizes tab case, flags mismatch
ok(S.normBody({q:"Ayiti",tab:"Tout"}).query==="Ayiti","worker accepts {q}");
ok(S.normBody({q:"Ayiti",tab:"Tout"}).tab==="tout","tab Tout->tout");
ok(S.normBody({query:"x",tab:"Videyo"}).tab==="videyo","tab Videyo->videyo");
ok(S.normBody({q:"x"}).param_mismatch==="q->query","mismatch diag");
ok(S.normBody({query:"x"}).param_mismatch==="","no mismatch for query");
ok(S.normBody({query:"x",tab:"bogus"}).tab==="tout","bogus tab -> tout");
// cache: fresh hit, SWR stale, coalescing
S.reset(); let calls=0;
const prod=async()=>{calls++;return {v:calls};};
let r=await S.cached("k",prod,1000); ok(!r.cache_hit&&r.value.v===1,"cache miss produces");
r=await S.cached("k",prod,2000); ok(r.cache_hit&&!r.cache_stale&&calls===1,"fresh hit 15m, no producer");
r=await S.cached("k",prod,1000+16*60*1000); ok(r.cache_hit&&r.cache_stale,"stale served SWR");
await new Promise(res=>setTimeout(res,20));
r=await S.cached("k",prod,1000+16*60*1000); ok(r.value.v===2,"background revalidate refreshed");
S.reset(); calls=0;
const slow=async()=>{calls++;await new Promise(res=>setTimeout(res,30));return calls;};
const [a,b]=await Promise.all([S.cached("c",slow),S.cached("c",slow)]);
ok(calls===1&&a.value===b.value,"concurrent coalesced to 1 producer");
// runner: cap, concurrency, timeout, partial deadline
let active=0,peak=0;
const jobs=Array.from({length:20},(_,i)=>async()=>{active++;peak=Math.max(peak,active);
  await new Promise(res=>setTimeout(res,i===0?200:10));active--;return [i];});
const run=await S.runJobs(jobs,{cap:12,concurrency:6,timeoutMs:50,deadlineMs:500});
ok(run.started===12,"upstream cap 12");
ok(peak<=6,"concurrency <=6 peak="+peak);
ok(run.timedOut===1&&run.completed===11&&run.partial,"slow source timed out, partial returned");
ok(run.lists.flat().length===11,"partial lists kept");
// GDELT queue spacing + cache + coalesce (mock fetch)
S.reset(); S.setGdeltSpacing(60);
let fetches=0; const realFetch=globalThis.fetch;
globalThis.fetch=async()=>{fetches++;return {ok:true,json:async()=>({articles:[
  {title:"T",url:"https://example.com/a",domain:"example.com"}]})};}
const t0=Date.now();
const [g1,g2]=await Promise.all([S.gdeltQueued("https://gdelt.test/1"),S.gdeltQueued("https://gdelt.test/2")]);
const elapsed=Date.now()-t0;
ok(g1.length===1&&g2.length===1,"gdelt queued both return");
ok(elapsed>=55,"gdelt spacing enforced elapsed="+elapsed);
ok(S.gdeltStats.waits>=1,"gdelt wait counted");
const before=fetches;
await S.gdeltQueued("https://gdelt.test/1");
ok(fetches===before&&S.gdeltStats.cacheHits>=1,"gdelt 15m cache hit, no fetch");
globalThis.fetch=realFetch; S.setGdeltSpacing(5000); S.reset();
// speed wiring present, blocked stays zero
ok(worker.includes("fast: true")&&worker.includes("cap: fast ? 12 : 20"),"search fast cap wired");
ok(worker.includes("timeoutMs: fast ? 1800 : 3500"),"per-source 1.8s fast timeout (2.5.15 <2.5s first results)");
ok(!/reddit|bluesky|instagram\.com|tiktok\.com|reliefweb/i.test(app+worker),"zero blocked refs");
ok((app.match(/facebook\.com\/share\//g)||[]).length===1&&app.includes("Louvri nan Facebook"),"only verified facebook external card");
console.log(`baz264 search-fix ${n}/${n}`);
