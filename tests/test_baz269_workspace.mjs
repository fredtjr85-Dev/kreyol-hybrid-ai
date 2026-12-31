import assert from "node:assert";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const WS = createRequire(import.meta.url)("../web/sdk/baz-workspace.js");
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };

function memStorage() { const m = new Map(); return {
  getItem: k => m.has(k) ? m.get(k) : null,
  setItem: (k, v) => m.set(k, String(v)),
  removeItem: k => m.delete(k), _m: m }; }
const jsonRes = (obj, status = 200) => ({ ok: status < 300, status,
  json: async () => obj });

await t("auth url: PKCE S256, read-only scopes, offline, no secret", async () => {
  const url = WS.buildAuthUrl({ clientId: "pub-client-id", state: "st", challenge: "ch" });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("access_type"), "offline");
  assert.equal(u.searchParams.get("redirect_uri"), "com.baz.creole:/oauth2redirect");
  const scopes = u.searchParams.get("scope");
  assert.ok(scopes.includes("calendar.readonly") && scopes.includes("tasks.readonly"));
  assert.ok(!/calendar\.events|auth\/tasks(\s|$)/.test(scopes), "no write scope on connect");
  assert.ok(!url.includes("secret"));
  assert.throws(() => WS.buildAuthUrl({}), /CONFIG_MISSING/);
});

await t("parseRedirect: state enforced, error surfaced", async () => {
  assert.deepEqual(WS.parseRedirect("com.baz.creole:/oauth2redirect?code=abc&state=st", "st").code, "abc");
  assert.equal(WS.parseRedirect("com.baz.creole:/oauth2redirect?code=abc&state=XX", "st").error, "state_mismatch");
  assert.equal(WS.parseRedirect("com.baz.creole:/oauth2redirect?error=access_denied&state=st", "st").error, "access_denied");
});

await t("full flow: connect -> exchange (PKCE verifier, no secret) -> read cal+tasks", async () => {
  const storage = memStorage(); const calls = [];
  const fetchFn = async (url, o = {}) => { calls.push({ url, o });
    if (url.includes("oauth2.googleapis.com/token")) {
      assert.ok(!String(o.body).includes("client_secret"), "never send a secret");
      assert.ok(String(o.body).includes("code_verifier="));
      return jsonRes({ access_token: "AT1", refresh_token: "RT1", expires_in: 3600,
        scope: WS.READ_SCOPES.join(" ") });
    }
    if (url.includes("/calendars/primary/events")) {
      assert.equal(o.headers.Authorization, "Bearer AT1");
      return jsonRes({ items: [{ id: "e1", summary: "Legliz",
        start: { dateTime: "2027-01-03T10:00:00-05:00" },
        end: { dateTime: "2027-01-03T12:00:00-05:00" } }] });
    }
    if (url.includes("/users/@me/lists")) return jsonRes({ items: [{ id: "L1", title: "Pèsonèl" }] });
    if (url.includes("/lists/L1/tasks")) return jsonRes({ items: [
      { id: "t1", title: "Peye bòdwo", status: "needsAction" }] });
    throw new Error("unexpected " + url);
  };
  const ws = WS.createWorkspace({ storage, fetch: fetchFn, clientId: "pub-client-id" });
  assert.equal(ws.status().connected, false);
  const authUrl = await ws.beginAuth();
  const state = new URL(authUrl).searchParams.get("state");
  await ws.completeAuth(`com.baz.creole:/oauth2redirect?code=CODE1&state=${state}`);
  assert.equal(ws.status().connected, true);
  assert.equal(ws.status().canWrite, false);
  const ev = await ws.listEvents();
  assert.equal(ev[0].title, "Legliz"); assert.equal(ev[0].allDay, false);
  const tk = await ws.listTasks();
  assert.equal(tk[0].title, "Peye bòdwo"); assert.equal(tk[0].listId, "L1");
  // tokens on-device only
  assert.ok(storage.getItem("baz_ws_tokens_v1").includes("RT1"));
});

await t("confirm-before-write: no confirm / wrong hash / replay all refused, zero API writes", async () => {
  const storage = memStorage(); let writes = 0;
  storage.setItem("baz_ws_tokens_v1", JSON.stringify({ access_token: "AT",
    refresh_token: "RT", expires_at: Date.now() + 3600e3,
    scope: WS.READ_SCOPES.concat(WS.WRITE_SCOPES).join(" ") }));
  const ws = WS.createWorkspace({ storage, clientId: "pub",
    fetch: async () => { writes++; return jsonRes({ id: "new1" }); } });
  const draft = ws.prepareWrite("create_event",
    { title: "Randevou", start: "2027-01-05T09:00:00-05:00", end: "2027-01-05T10:00:00-05:00" });
  assert.ok(draft.summary.includes("Randevou"));
  await assert.rejects(ws.executeWrite(draft, {}), /confirmation_required/);
  await assert.rejects(ws.executeWrite(draft, { confirmed: true, hash: "wrong" }), /confirmation_required/);
  assert.equal(writes, 0);
  const r = await ws.executeWrite(draft, { confirmed: true, hash: draft.hash });
  assert.equal(r.ok, true); assert.equal(writes, 1);
  await assert.rejects(ws.executeWrite(draft, { confirmed: true, hash: draft.hash }), /draft_already_used/);
  assert.equal(writes, 1);
  assert.throws(() => ws.prepareWrite("create_event", { title: "x", start: "2027-01-05T10:00:00Z", end: "2027-01-05T09:00:00Z" }), /start<end/);
  assert.throws(() => ws.prepareWrite("create_task", {}), /title/);
});

await t("write without write-scope: incremental auth requested, API not called", async () => {
  const storage = memStorage(); let apiCalls = 0;
  storage.setItem("baz_ws_tokens_v1", JSON.stringify({ access_token: "AT",
    refresh_token: "RT", expires_at: Date.now() + 3600e3, scope: WS.READ_SCOPES.join(" ") }));
  const ws = WS.createWorkspace({ storage, clientId: "pub",
    fetch: async () => { apiCalls++; return jsonRes({}); } });
  const draft = ws.prepareWrite("create_task", { title: "Achte lèt" });
  const r = await ws.executeWrite(draft, { confirmed: true, hash: draft.hash });
  assert.equal(r.needsAuth, true);
  assert.ok(decodeURIComponent(r.authUrl).includes("calendar.events"));
  assert.equal(apiCalls, 0);
});

await t("expired access token refreshes; disconnect revokes + clears", async () => {
  const storage = memStorage(); const seen = [];
  storage.setItem("baz_ws_tokens_v1", JSON.stringify({ access_token: "OLD",
    refresh_token: "RT", expires_at: Date.now() - 1000, scope: WS.READ_SCOPES.join(" ") }));
  const ws = WS.createWorkspace({ storage, clientId: "pub", fetch: async (url, o) => {
    seen.push(url);
    if (url.includes("/token")) { assert.ok(String(o.body).includes("grant_type=refresh_token"));
      return jsonRes({ access_token: "NEW", expires_in: 3600 }); }
    if (url.includes("/revoke")) return jsonRes({});
    assert.equal(o.headers.Authorization, "Bearer NEW");
    return jsonRes({ items: [] });
  } });
  await ws.listEvents();
  const d = await ws.disconnect();
  assert.equal(d.revoked, true);
  assert.equal(storage.getItem("baz_ws_tokens_v1"), null);
  assert.equal(ws.status().connected, false);
});

await t("master spec: default public client ID configured; explicit empty = honest CONFIG_MISSING", async () => {
  assert.equal(WS.DEFAULT_CLIENT_ID,
    "752117290965-euuvpel7enbrh5taojkti7kucrr02dfu.apps.googleusercontent.com");
  const def = WS.createWorkspace({ storage: memStorage(), fetch: async () => jsonRes({}) });
  assert.equal(def.status().configured, true, "spec client ID wired by default");
  const ws = WS.createWorkspace({ clientId: "", storage: memStorage(), fetch: async () => jsonRes({}) });
  assert.equal(ws.status().configured, false);
  await assert.rejects(ws.beginAuth(), /CONFIG_MISSING/);
});

await t("android redirect alignment: manifest scheme-only, activity host-or-path", async () => {
  const manifest = readFileSync(new URL("../android-app/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
  assert.ok(manifest.includes('<data android:scheme="com.baz.creole" />'), "scheme-only data");
  assert.ok(!manifest.includes('android:host="oauth2redirect"'), "no host mismatch");
  const main = readFileSync(new URL("../android-app/app/src/main/java/com/baz/creole/MainActivity.java", import.meta.url), "utf8");
  assert.ok(main.includes('"/oauth2redirect".equals(data.getPath())'), "path form accepted");
});

console.log(`baz269-workspace ${n}/${n} PASS`);
