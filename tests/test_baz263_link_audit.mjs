import assert from "node:assert"; import fs from "node:fs";
import {__bazSourceHealth as H} from "../cloudflare/src/index.js";
let n=0; const ok=(c,m)=>{assert.ok(c,m);n++;};
const code=["web/app.js","cloudflare/src/index.js"].map(f=>fs.readFileSync(f,"utf8")).join("\n");
ok(!/reddit|bluesky|bsky\.app|instagram\.com|tiktok\.com|reliefweb/i.test(code),"zero blocked refs in shipped code");
// Sole exception (Fred 2027-01-01): one verified L'union Suite Facebook card,
// external intent only -- no scraping, no iframe/reader fetch.
const fbHits=code.match(/facebook\.com[^"'\s]*/gi)||[];
ok(fbHits.filter(u=>u.includes("/share/")).length===1&&code.includes("https://www.facebook.com/share/1ABNCjv1nY/"),"exactly one verified facebook share link");
ok(code.includes("Louvri nan Facebook")&&code.includes("bazExternalOnly")&&code.includes("EXTERNAL_ONLY_DOMAINS"),"facebook external-only guards wired");
ok(!/site:x\.com/.test(code),"no blocked-platform site: proxy");
ok(code.includes("soundcloud.com/search")&&code.includes("mastodon.social")&&code.includes("hn.algolia.com"),"verified replacements wired");
ok(!code.includes("haiti24.net/feed"),"403 feed removed at source");
H.reset(); const u="https://example.com/feed", t=Date.now();
H.record(u,false,t);H.record(u,false,t); ok(!H.hidden(u,t),"2 fails still shown");
H.record(u,false,t); ok(H.hidden(u,t+1000),"3 fails auto-hide");
ok(!H.hidden(u,t+16*60*1000),"probe after 15min cooldown");
H.record(u,true,t); ok(!H.hidden(u,t),"success resets");
console.log(`baz263 link-audit ${n}/${n}`);
