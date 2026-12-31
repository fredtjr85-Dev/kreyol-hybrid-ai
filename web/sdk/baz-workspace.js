/**
 * BAZ 2.5.19/269 — Google Workspace (Calendar + Tasks) per-user OAuth.
 *
 * Security model (Fred app-security rule, 2026-12-22):
 *  - Authorization Code + PKCE (S256) with a PUBLIC client id only.
 *    There is NO client secret anywhere: not in this file, not in the
 *    Worker, not in the APK. A client id is a public identifier, supplied
 *    via config (Worker /api/connectors -> GOOGLE_OAUTH_CLIENT_ID env, or
 *    per-user override in localStorage baz_ws_client_id).
 *  - Tokens live ONLY on the user's device (storage adapter, default
 *    localStorage). Nothing is sent to the BAZ Worker; Fred's keys never
 *    serve other users.
 *  - Connect requests READ-ONLY scopes (calendar.readonly, tasks.readonly).
 *  - Writes are confirm-before-write: prepareWrite() makes a frozen draft
 *    with a human summary + hash; executeWrite() refuses unless the caller
 *    passes confirmed:true with the exact hash, consumes the draft once
 *    (no replay / double-submit), and only then — if write scopes are not
 *    yet granted — asks for incremental OAuth (calendar.events + tasks).
 *  - Disconnect revokes the token at Google and clears local storage.
 *
 * Redirect: Android public client -> com.baz.creole:/oauth2redirect
 * (reverse-DNS scheme, handled in MainActivity -> __bazWorkspaceOAuth).
 * Web callers may pass their own redirectUri.
 */
(function (root) {
  "use strict";

  var AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
  var TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
  var REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
  var CAL_API = "https://www.googleapis.com/calendar/v3";
  var TASKS_API = "https://tasks.googleapis.com/tasks/v1";
  var DEFAULT_REDIRECT = "com.baz.creole:/oauth2redirect";
  // Public PKCE client id (BAZ Creole project). Not a secret; env/local
  // override still wins. Read-only scopes only for connect.
  var DEFAULT_CLIENT_ID =
    "752117290965-euuvpel7enbrh5taojkti7kucrr02dfu.apps.googleusercontent.com";
  var TOKENS_KEY = "baz_ws_tokens_v1";
  var PENDING_KEY = "baz_ws_pending_v1";
  var CLIENT_ID_KEY = "baz_ws_client_id";

  var READ_SCOPES = [
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/tasks.readonly",
  ];
  var WRITE_SCOPES = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/tasks",
  ];

  function b64url(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function randomToken(n) {
    var a = new Uint8Array(n || 32);
    (root.crypto || require("crypto").webcrypto).getRandomValues(a);
    return b64url(a);
  }
  function sha256B64url(text) {
    var enc = new TextEncoder().encode(text);
    return (root.crypto || require("crypto").webcrypto).subtle
      .digest("SHA-256", enc)
      .then(function (buf) { return b64url(new Uint8Array(buf)); });
  }
  // Small stable hash for draft confirmation (not a security boundary;
  // the boundary is: user saw the summary, caller passes hash back).
  function draftHash(s) {
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) {
      h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 + s.charCodeAt(i), 0x85ebca6b) >>> 0;
    }
    return h1.toString(16) + "-" + h2.toString(16);
  }

  function buildAuthUrl(opts) {
    if (!opts || !opts.clientId) throw new Error("CONFIG_MISSING: Google client id not configured");
    var p = new URLSearchParams({
      client_id: opts.clientId,
      redirect_uri: opts.redirectUri || DEFAULT_REDIRECT,
      response_type: "code",
      scope: (opts.scopes || READ_SCOPES).join(" "),
      code_challenge: opts.challenge,
      code_challenge_method: "S256",
      state: opts.state,
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "consent",
    });
    if (opts.loginHint) p.set("login_hint", opts.loginHint);
    return AUTH_ENDPOINT + "?" + p.toString();
  }

  function parseRedirect(url, expectedState) {
    var u = new URL(url);
    var q = u.searchParams;
    if (q.get("error")) return { error: q.get("error") };
    if (!expectedState || q.get("state") !== expectedState)
      return { error: "state_mismatch" };
    if (!q.get("code")) return { error: "missing_code" };
    return { code: q.get("code"), scope: q.get("scope") || "" };
  }

  function createWorkspace(opts) {
    opts = opts || {};
    var storage = opts.storage || root.localStorage;
    var fetchFn = opts.fetch || root.fetch.bind(root);
    var now = opts.now || Date.now;
    var redirectUri = opts.redirectUri || DEFAULT_REDIRECT;
    var clientId = ("clientId" in opts ? opts.clientId :
      ((storage && storage.getItem(CLIENT_ID_KEY)) ||
       root.__BAZ_GOOGLE_CLIENT_ID__ || DEFAULT_CLIENT_ID)) || "";

    function tokens() {
      try { return JSON.parse(storage.getItem(TOKENS_KEY) || "null"); }
      catch (e) { return null; }
    }
    function saveTokens(t) { storage.setItem(TOKENS_KEY, JSON.stringify(t)); }
    function status() {
      var t = tokens();
      return {
        configured: Boolean(clientId),
        connected: Boolean(t && (t.access_token || t.refresh_token)),
        scopes: t ? t.scope || "" : "",
        canWrite: Boolean(t && /calendar\.events/.test(t.scope || "") &&
          /auth\/tasks(\s|$)/.test(t.scope || "")),
        expiresAt: t ? t.expires_at || 0 : 0,
      };
    }

    function beginAuth(scopes) {
      if (!clientId) return Promise.reject(new Error(
        "CONFIG_MISSING: mete Google OAuth client id (public) nan konfigirasyon anvan koneksyon."));
      var verifier = randomToken(48), state = randomToken(24);
      return sha256B64url(verifier).then(function (challenge) {
        storage.setItem(PENDING_KEY, JSON.stringify(
          { verifier: verifier, state: state, scopes: scopes || READ_SCOPES, at: now() }));
        return buildAuthUrl({ clientId: clientId, redirectUri: redirectUri,
          scopes: scopes || READ_SCOPES, state: state, challenge: challenge });
      });
    }

    function tokenRequest(params) {
      // PKCE public client: client_id only, NEVER a client_secret.
      var body = new URLSearchParams(params);
      body.set("client_id", clientId);
      return fetchFn(TOKEN_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok || j.error) throw new Error("token: " + (j.error_description || j.error || r.status));
          return j;
        });
      });
    }
    function storeTokenResponse(j, prev) {
      var t = {
        access_token: j.access_token,
        refresh_token: j.refresh_token || (prev && prev.refresh_token) || "",
        scope: j.scope || (prev && prev.scope) || "",
        expires_at: now() + (Number(j.expires_in || 3600) * 1000),
      };
      saveTokens(t);
      return t;
    }

    function completeAuth(redirectUrl) {
      var pending;
      try { pending = JSON.parse(storage.getItem(PENDING_KEY) || "null"); } catch (e) {}
      if (!pending) return Promise.reject(new Error("no_pending_auth"));
      if (now() - pending.at > 10 * 60 * 1000) {
        storage.removeItem(PENDING_KEY);
        return Promise.reject(new Error("auth_expired"));
      }
      var parsed = parseRedirect(redirectUrl, pending.state);
      storage.removeItem(PENDING_KEY);
      if (parsed.error) return Promise.reject(new Error("auth: " + parsed.error));
      return tokenRequest({
        grant_type: "authorization_code",
        code: parsed.code,
        code_verifier: pending.verifier,
        redirect_uri: redirectUri,
      }).then(function (j) { return storeTokenResponse(j, tokens()); });
    }

    function accessToken() {
      var t = tokens();
      if (!t) return Promise.reject(new Error("not_connected"));
      if (t.access_token && t.expires_at - now() > 60000)
        return Promise.resolve(t.access_token);
      if (!t.refresh_token) return Promise.reject(new Error("not_connected"));
      return tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token })
        .then(function (j) { return storeTokenResponse(j, t).access_token; });
    }

    function api(method, url, payload) {
      return accessToken().then(function (at) {
        return fetchFn(url, {
          method: method,
          headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" },
          body: payload ? JSON.stringify(payload) : undefined,
        });
      }).then(function (r) {
        if (r.status === 204) return {};
        return r.json().then(function (j) {
          if (!r.ok) throw new Error("google " + r.status + ": " +
            ((j.error && j.error.message) || "request failed"));
          return j;
        });
      });
    }

    // ---- Read: Calendar + Tasks ----
    function listEvents(o) {
      o = o || {};
      var cal = encodeURIComponent(o.calendarId || "primary");
      var p = new URLSearchParams({
        timeMin: o.timeMin || new Date(now()).toISOString(),
        timeMax: o.timeMax || new Date(now() + 7 * 864e5).toISOString(),
        singleEvents: "true", orderBy: "startTime",
        maxResults: String(o.maxResults || 50),
      });
      return api("GET", CAL_API + "/calendars/" + cal + "/events?" + p).then(function (j) {
        return (j.items || []).map(function (e) {
          return { id: e.id, title: e.summary || "(san tit)",
            start: (e.start && (e.start.dateTime || e.start.date)) || "",
            end: (e.end && (e.end.dateTime || e.end.date)) || "",
            allDay: Boolean(e.start && e.start.date), location: e.location || "" };
        });
      });
    }
    function listTasks(o) {
      o = o || {};
      return api("GET", TASKS_API + "/users/@me/lists?maxResults=20").then(function (j) {
        var lists = (j.items || []).slice(0, o.maxLists || 5);
        return Promise.all(lists.map(function (l) {
          return api("GET", TASKS_API + "/lists/" + encodeURIComponent(l.id) +
            "/tasks?showCompleted=false&maxResults=50").then(function (tj) {
            return (tj.items || []).map(function (t) {
              return { id: t.id, listId: l.id, listTitle: l.title,
                title: t.title || "(san tit)", due: t.due || "",
                status: t.status || "needsAction", notes: t.notes || "" };
            });
          });
        })).then(function (groups) { return [].concat.apply([], groups); });
      });
    }

    // ---- Confirm-before-write ----
    var consumed = {};
    function prepareWrite(kind, payload) {
      payload = payload || {};
      var summary;
      if (kind === "create_event") {
        if (!payload.title) throw new Error("title required");
        if (!payload.start || !payload.end || !(new Date(payload.end) > new Date(payload.start)))
          throw new Error("valid start<end required");
        summary = "Kreye evènman «" + payload.title + "» " + payload.start + " → " + payload.end +
          (payload.location ? " nan " + payload.location : "") + " sou Google Calendar ou.";
      } else if (kind === "create_task") {
        if (!payload.title) throw new Error("title required");
        summary = "Kreye tach «" + payload.title + "»" +
          (payload.due ? " pou " + payload.due : "") + " sou Google Tasks ou.";
      } else if (kind === "complete_task") {
        if (!payload.listId || !payload.taskId) throw new Error("listId+taskId required");
        summary = "Make tach «" + (payload.title || payload.taskId) + "» kòm fini sou Google Tasks ou.";
      } else throw new Error("unknown write kind: " + kind);
      var draft = { id: randomToken(12), kind: kind,
        payload: Object.freeze(JSON.parse(JSON.stringify(payload))), summary: summary };
      draft.hash = draftHash(kind + "|" + JSON.stringify(draft.payload));
      return Object.freeze(draft);
    }

    function executeWrite(draft, confirm) {
      if (!draft || !confirm || confirm.confirmed !== true || confirm.hash !== draft.hash)
        return Promise.reject(new Error("confirmation_required: montre rezime a, tann wi itilizatè a"));
      if (consumed[draft.id]) return Promise.reject(new Error("draft_already_used"));
      if (!status().canWrite)
        return beginAuth(WRITE_SCOPES).then(function (url) {
          return { needsAuth: true, authUrl: url, scopes: WRITE_SCOPES };
        });
      consumed[draft.id] = true;
      var p = draft.payload, req;
      if (draft.kind === "create_event") {
        req = api("POST", CAL_API + "/calendars/" +
          encodeURIComponent(p.calendarId || "primary") + "/events", {
            summary: p.title, location: p.location || undefined,
            description: p.description || undefined,
            start: { dateTime: p.start, timeZone: p.timeZone || undefined },
            end: { dateTime: p.end, timeZone: p.timeZone || undefined },
          });
      } else if (draft.kind === "create_task") {
        req = api("POST", TASKS_API + "/lists/" +
          encodeURIComponent(p.listId || "@default") + "/tasks",
          { title: p.title, notes: p.notes || undefined, due: p.due || undefined });
      } else {
        req = api("PATCH", TASKS_API + "/lists/" + encodeURIComponent(p.listId) +
          "/tasks/" + encodeURIComponent(p.taskId), { status: "completed" });
      }
      return req.then(function (j) { return { ok: true, id: j.id || p.taskId || "" }; });
    }

    function disconnect() {
      var t = tokens();
      storage.removeItem(TOKENS_KEY);
      storage.removeItem(PENDING_KEY);
      var tok = t && (t.refresh_token || t.access_token);
      if (!tok) return Promise.resolve({ ok: true, revoked: false });
      return fetchFn(REVOKE_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: tok }).toString(),
      }).then(function () { return { ok: true, revoked: true }; })
        .catch(function () { return { ok: true, revoked: false }; });
    }

    return {
      status: status, beginAuth: beginAuth, completeAuth: completeAuth,
      listEvents: listEvents, listTasks: listTasks,
      prepareWrite: prepareWrite, executeWrite: executeWrite,
      disconnect: disconnect,
    };
  }

  var api = { READ_SCOPES: READ_SCOPES, WRITE_SCOPES: WRITE_SCOPES,
    DEFAULT_REDIRECT: DEFAULT_REDIRECT, DEFAULT_CLIENT_ID: DEFAULT_CLIENT_ID,
    buildAuthUrl: buildAuthUrl,
    parseRedirect: parseRedirect, createWorkspace: createWorkspace };

  // Browser glue (function only; Antigravity places the connect button).
  // Client id resolution: localStorage override -> /api/connectors public
  // config. No secret is fetched or stored at any point.
  if (typeof window !== "undefined" && window.localStorage) {
    var _ws = null;
    api.instance = function () {
      if (!_ws) _ws = createWorkspace({});
      return _ws;
    };
    api.connect = function (scopes) {
      var go = function () {
        return api.instance().beginAuth(scopes || READ_SCOPES).then(function (url) {
          window.location.href = url;
          return url;
        });
      };
      if (api.instance().status().configured) return go();
      var base = "";
      try {
        base = (document.getElementById("api-url-input") || {}).value || "";
      } catch (e) {}
      if (!base) base = "https://kreyol-hybrid-ai.fjtrealestate.workers.dev";
      return fetch(base.replace(/\/+$/, "") + "/api/connectors")
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j.google_oauth_client_id)
            window.localStorage.setItem(CLIENT_ID_KEY, j.google_oauth_client_id);
          _ws = null;
          return go();
        });
    };
    window.__bazWorkspaceOAuth = function (url) {
      return api.instance().completeAuth(url).then(function () {
        window.dispatchEvent(new CustomEvent("baz-workspace", { detail: { connected: true } }));
      }).catch(function (e) {
        window.dispatchEvent(new CustomEvent("baz-workspace",
          { detail: { connected: false, error: String(e && e.message || e) } }));
      });
    };
    // Cold start: MainActivity may have stored the redirect before JS loaded.
    try {
      var saved = window.localStorage.getItem("baz_ws_redirect");
      if (saved) {
        window.localStorage.removeItem("baz_ws_redirect");
        window.__bazWorkspaceOAuth(saved);
      }
    } catch (e) {}
  }
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BazWorkspace = api;
})(typeof window !== "undefined" ? window : globalThis);
