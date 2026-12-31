/* BAZ device bridge + connector registry (master spec §4).
   Capacitor-compatible interface for Android today, iOS/Windows/web/TV
   ports later: same method names a Capacitor plugin would expose.
   Rules: just-in-time Kreyòl rationale BEFORE every permission prompt,
   graceful denial with a link to app settings, session-only GPS
   (sessionStorage, never localStorage, never logged), opt-in toggles
   persisted per connector. No styling — Antigravity styles the cards. */
(function (root) {
  "use strict";

  var CONNECTORS = [
    { id: "gps_location", name: "Lokalizasyon GPS", category: "device",
      platforms: ["android", "ios", "web", "windows", "tv"],
      permissions_required: ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"],
      auth_type: "none", enabled: false, privacy_scope: "session_only_no_log",
      rationale_ht: "BAZ bezwen kote w ye a sèlman pou meteyo, kat ak direksyon. Kowòdone yo rete nan sesyon an, yo pa janm anrejistre sou sèvè a." },
    { id: "camera_vision", name: "Kamera / Vizyon", category: "device",
      platforms: ["android", "ios", "web", "windows", "tv"],
      permissions_required: ["CAMERA"], auth_type: "none", enabled: false,
      privacy_scope: "single_capture_user_initiated",
      rationale_ht: "BAZ bezwen kamera a sèlman lè w chwazi pran yon foto pou OCR, tradiksyon oswa kesyon sou imaj la." },
    { id: "microphone", name: "Mikwo", category: "device",
      platforms: ["android", "ios", "web", "windows", "tv"],
      permissions_required: ["RECORD_AUDIO"], auth_type: "none", enabled: false,
      privacy_scope: "when_in_use_only",
      rationale_ht: "BAZ bezwen mikwo a sèlman lè w ap pale avè l." },
    { id: "google_calendar_tasks", name: "Google Calendar + Tasks", category: "productivity",
      platforms: ["android", "ios", "web", "windows"],
      permissions_required: ["READ_CALENDAR"], auth_type: "oauth_pkce", enabled: false,
      privacy_scope: "readonly_tokens_on_device",
      rationale_ht: "Konekte Google an lekti sèlman (Calendar + Tasks). Token yo rete sou aparèy ou; BAZ pa janm wè modpas ou." },
    { id: "apple_calendar_reminders", name: "Apple Calendar + Reminders", category: "productivity",
      platforms: ["ios"], permissions_required: [], auth_type: "oauth_pkce",
      enabled: false, privacy_scope: "readonly_tokens_on_device",
      rationale_ht: "Plas iOS pou Calendar ak Reminders an lekti sèlman, lè vèsyon iOS la pare." },
    { id: "contacts_readonly", name: "Kontak (lekti sèlman)", category: "device",
      platforms: ["android", "ios"], permissions_required: ["READ_CONTACTS"],
      auth_type: "none", enabled: false, privacy_scope: "on_device_only",
      rationale_ht: "BAZ li kontak yo sèlman sou aparèy la pou l rekonèt non w mansyone; li pa voye yo sou sèvè." },
    { id: "local_files_photos", name: "Fichye ak Foto lokal", category: "media",
      platforms: ["android", "ios", "web", "windows", "tv"], permissions_required: [],
      auth_type: "none", enabled: false, privacy_scope: "user_picked_files_only",
      rationale_ht: "Ou chwazi fichye oswa foto yo youn pa youn; BAZ pa eskane aparèy ou an silans." },
    { id: "google_drive_photos", name: "Google Drive / Photos", category: "cloud",
      platforms: ["android", "ios", "web", "windows"], permissions_required: [],
      auth_type: "oauth_pkce", enabled: false, privacy_scope: "readonly_tokens_on_device",
      rationale_ht: "Koleksyon Drive/Photos an lekti sèlman ak pwòp kont ou; koneksyon an pokò aktive." },
    { id: "icloud_onedrive", name: "iCloud / OneDrive", category: "cloud",
      platforms: ["ios", "web", "windows"], permissions_required: [],
      auth_type: "oauth_pkce", enabled: false, privacy_scope: "readonly_tokens_on_device",
      rationale_ht: "Koleksyon iCloud/OneDrive an lekti sèlman ak pwòp kont ou; koneksyon an pokò aktive." },
    { id: "openrouter_byok", name: "OpenRouter (kle pa w)", category: "cloud",
      platforms: ["android", "ios", "web", "windows", "tv"], permissions_required: [],
      auth_type: "byok", enabled: false, privacy_scope: "key_on_device_per_request",
      rationale_ht: "Pwòp kle OpenRouter ou rete sou aparèy la epi li voye sèlman ak demann ou yo. BAZ pa janm sèvi ak kle yon lòt moun." },
    { id: "maps_osm", name: "Kat OpenStreetMap", category: "maps",
      platforms: ["android", "ios", "web", "windows", "tv"], permissions_required: [],
      auth_type: "none", enabled: true, privacy_scope: "session_only_no_log",
      rationale_ht: "Kat, adrès, direksyon ak kote tou pre yo soti nan OpenStreetMap/Nominatim/OSRM/Overpass, gratis." }
  ];
  var OPTIN_KEY = "baz_connector_optin_v1";
  var SESSION_COORDS_KEY = "baz_session_coords";

  function storage() {
    try { return root.localStorage || null; } catch (e) { return null; }
  }
  function session() {
    try { return root.sessionStorage || null; } catch (e) { return null; }
  }
  function optIns() {
    try { return JSON.parse((storage() || {}).getItem(OPTIN_KEY) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function isEnabled(id) {
    var c = CONNECTORS.filter(function (x) { return x.id === id; })[0];
    if (!c) return false;
    var o = optIns();
    return id in o ? Boolean(o[id]) : Boolean(c.enabled);
  }
  function setEnabled(id, on) {
    var o = optIns(); o[id] = Boolean(on);
    try { storage().setItem(OPTIN_KEY, JSON.stringify(o)); } catch (e) {}
    return isEnabled(id);
  }
  function platform() {
    if (root.Capacitor && root.Capacitor.getPlatform) return root.Capacitor.getPlatform();
    if (root.AndroidSystem || root.AndroidTTS) return "android";
    var ua = (root.navigator && root.navigator.userAgent) || "";
    if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
    if (/Windows/i.test(ua)) return "windows";
    if (/TV|SmartTV|Tizen|webOS/i.test(ua)) return "tv";
    return "web";
  }
  function rationale(id) {
    var c = CONNECTORS.filter(function (x) { return x.id === id; })[0];
    return c ? c.rationale_ht : "";
  }
  /* Show rationale first (opts.confirm(text)->Promise<boolean> or boolean),
     then run the native/web prompt. Denial resolves, never throws, with
     a Kreyòl message + settings hint. */
  function withRationale(id, opts, promptFn) {
    opts = opts || {};
    var text = rationale(id);
    var ask = opts.confirm
      ? Promise.resolve().then(function () { return opts.confirm(text); })
      : Promise.resolve(true);
    return ask.then(function (ok) {
      if (!ok) return { granted: false, reason: "rationale_declined",
        message_ht: "Pa gen pwoblèm — BAZ ap kontinye san pèmisyon sa a. Ou ka aktive l pita nan Paramèt > Konektè." };
      return Promise.resolve().then(promptFn).then(function (r) {
        if (r && r.granted) return r;
        return { granted: false, reason: (r && r.reason) || "denied",
          message_ht: "Pèmisyon an refize. Ou ka aktive l pita nan Paramèt aplikasyon an (Android: Paramèt > Aplikasyon > BAZ > Pèmisyon)." };
      });
    }).catch(function () {
      return { granted: false, reason: "error",
        message_ht: "M pa ka mande pèmisyon an kounye a. Ou ka aktive l nan Paramèt aplikasyon an." };
    });
  }
  function purgeLegacyCoords() {
    try { storage() && storage().removeItem("baz_last_coords"); } catch (e) {}
  }
  function saveSessionCoords(coords) {
    purgeLegacyCoords();
    if (!coords || !isFinite(coords.lat) || !isFinite(coords.lon)) return null;
    if (coords.lat === 0 && coords.lon === 0) return null;
    var v = { lat: +coords.lat, lon: +coords.lon, at: Date.now() };
    try { session() && session().setItem(SESSION_COORDS_KEY, JSON.stringify(v)); }
    catch (e) {}
    return v;
  }
  function sessionCoords() {
    purgeLegacyCoords();
    try {
      var v = JSON.parse((session() || {}).getItem(SESSION_COORDS_KEY) || "null");
      if (v && isFinite(v.lat) && isFinite(v.lon) && !(v.lat === 0 && v.lon === 0))
        return { lat: +v.lat, lon: +v.lon };
    } catch (e) {}
    return null;
  }
  function requestLocation(opts) {
    return withRationale("gps_location", opts, function () {
      return new Promise(function (resolve) {
        if (root.AndroidSystem && root.AndroidSystem.requestLocation)
          try { root.AndroidSystem.requestLocation(); } catch (e) {}
        if (root.AndroidSystem && root.AndroidSystem.getLocation) {
          try {
            var p = JSON.parse(root.AndroidSystem.getLocation() || "null");
            if (p && isFinite(p.lat)) {
              saveSessionCoords(p);
              return resolve({ granted: true, coords: sessionCoords() });
            }
          } catch (e) {}
        }
        if (!root.navigator || !root.navigator.geolocation)
          return resolve({ granted: false, reason: "unsupported" });
        root.navigator.geolocation.getCurrentPosition(
          function (pos) {
            saveSessionCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
            resolve({ granted: true, coords: sessionCoords() });
          },
          function () { resolve({ granted: false, reason: "denied" }); },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
      });
    });
  }
  function requestCamera(opts) {
    return withRationale("camera_vision", opts, function () {
      if (!root.navigator || !root.navigator.mediaDevices ||
          !root.navigator.mediaDevices.getUserMedia)
        return { granted: false, reason: "unsupported" };
      return root.navigator.mediaDevices
        .getUserMedia({ video: { facingMode: "environment" }, audio: false })
        .then(function (stream) { return { granted: true, stream: stream }; })
        .catch(function () { return { granted: false, reason: "denied" }; });
    });
  }
  function requestMic(opts) {
    return withRationale("microphone", opts, function () {
      if (!root.navigator || !root.navigator.mediaDevices ||
          !root.navigator.mediaDevices.getUserMedia)
        return { granted: false, reason: "unsupported" };
      return root.navigator.mediaDevices.getUserMedia({ audio: true })
        .then(function (stream) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          return { granted: true };
        })
        .catch(function () { return { granted: false, reason: "denied" }; });
    });
  }
  function requestCalendar(opts) {
    return withRationale("google_calendar_tasks", opts, function () {
      if (root.BazWorkspace && root.BazWorkspace.connect)
        return root.BazWorkspace.connect().then(function () {
          return { granted: true, pending_oauth: true };
        }).catch(function () { return { granted: false, reason: "oauth_failed" }; });
      return { granted: false, reason: "unsupported" };
    });
  }

  var api = {
    CONNECTORS: CONNECTORS, platform: platform, rationale: rationale,
    isEnabled: isEnabled, setEnabled: setEnabled,
    requestLocation: requestLocation, requestCamera: requestCamera,
    requestMic: requestMic, requestCalendar: requestCalendar,
    sessionCoords: sessionCoords, saveSessionCoords: saveSessionCoords,
    purgeLegacyCoords: purgeLegacyCoords,
    // Capacitor-shaped aliases for future ports.
    Geolocation: { getCurrentPosition: requestLocation },
    Camera: { getPhoto: requestCamera }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BazDeviceBridge = api;
  root.BazConnectors = api;
})(typeof window !== "undefined" ? window : globalThis);
