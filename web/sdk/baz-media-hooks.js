/* BAZ media function hooks — NO styling. Antigravity styles .baz260-* classes.
   Mini-player, lightbox, Plis opsyon: state + events + unstyled DOM only. */
(function (root) {
  "use strict";
  function emitter() {
    var map = {};
    return {
      on: function (ev, fn) { (map[ev] = map[ev] || []).push(fn); return this; },
      emit: function (ev, data) { (map[ev] || []).slice().forEach(function (f) { try { f(data); } catch (_) {} }); }
    };
  }
  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag); if (cls) n.className = cls;
    if (text != null) n.textContent = text; return n;
  }

  /* --- pure helpers (unit-tested) --- */
  function cacheState(entry, now, maxAgeMs) {
    if (!entry || !entry.t) return { state: "none", ageMs: null };
    var age = now - entry.t;
    return { state: age <= maxAgeMs ? "fresh" : "stale", ageMs: age, at: entry.t };
  }
  function embedBlocked(loaded, elapsedMs, timeoutMs) {
    return !loaded && elapsedMs >= (timeoutMs || 6000);
  }
  function rankSports(games, teams) {
    var t = (teams || []).map(function (s) { return String(s).toLowerCase(); }).filter(Boolean);
    return (games || []).map(function (g) {
      var mine = t.length && t.some(function (tm) {
        return ((g.home && g.home.name) + " " + (g.away && g.away.name)).toLowerCase().indexOf(tm) >= 0;
      });
      return Object.assign({}, g, { mine: !!mine });
    }).sort(function (a, b) {
      return (b.mine - a.mine) || String(a.date || "").localeCompare(String(b.date || ""));
    });
  }


  /* --- 2.5.11: recap ranking, cache TTLs, embed states (function only) --- */
  var CACHE_TTLS = { discovery: 30*60e3, weather: 30*60e3, sports: 5*60e3,
    search: 15*60e3, reply: 24*3600e3, ttsAudio: 7*24*3600e3 };
  function cacheStateFor(endpoint, entry, now) {
    var ttl = CACHE_TTLS[endpoint];
    if (ttl == null) return { state: "unknown-endpoint", ageMs: null, ttlMs: null };
    var st = cacheState(entry, now == null ? Date.now() : now, ttl);
    st.endpoint = endpoint; st.ttlMs = ttl; return st;
  }
  function staleLabel(st) {
    if (!st || st.state === "none") return "";
    var mins = Math.max(0, Math.round((st.ageMs || 0) / 60000));
    var age = mins < 60 ? mins + " min" : Math.round(mins / 60) + " èdtan";
    return st.state === "stale" ? "Done an kach (pa fre) · " + age + " pase"
                                 : "Done an kach · " + age + " pase";
  }
  function embedState(loaded, elapsedMs) {
    if (loaded) return "loaded";
    if (elapsedMs >= 6000) return "fallback";
    if (elapsedMs >= 3000) return "slow";
    return "loading";
  }
  /* Watch a frame: onState(state, frame) at 0s loading, 3s slow, 6s fallback,
     or loaded on load event. Timers injectable for tests. Returns cancel(). */
  function embedWatcher(frame, onState, timers) {
    var T = timers || { set: setTimeout, clear: clearTimeout };
    var loaded = false, ids = [];
    function fire(ms) { var st = embedState(loaded, ms);
      if (frame && frame.dataset) frame.dataset.bazEmbedState = st;
      if (onState) onState(st, frame); }
    fire(0);
    ids.push(T.set(function () { if (!loaded) fire(3000); }, 3000));
    ids.push(T.set(function () { if (!loaded) fire(6000); }, 6000));
    function onLoad() { loaded = true; ids.forEach(T.clear); fire(0); }
    if (frame && frame.addEventListener) frame.addEventListener("load", onLoad);
    return function cancel() { ids.forEach(T.clear);
      if (frame && frame.removeEventListener) frame.removeEventListener("load", onLoad); };
  }
  function ytIdOf(url) {
    var m = String(url || "").match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
    return m ? m[1] : null;
  }
  var OFFICIAL_RE = /official|ofisyèl|\bfifa\b|\buefa\b|\bnba\b|\bnfl\b|\bmlb\b|\bnhl\b|\bwnba\b|\bfhf\b|grenadye|premier league|la liga|ligue 1|concacaf|haiti football/i;
  var REPUTABLE_RE = /espn|bein|sky sports|bbc|fox sports|cbs sports|nbc sports|paramount|dazn|canal|rmc|lequipe|l'equipe|goal\.com|the athletic/i;
  function recapTier(it) {
    var url = String(it.url || it.link || ""), src = String(it.source || it.channel || "");
    var isYt = !!ytIdOf(url) || /youtube\.com|youtu\.be/i.test(url);
    var isEspn = /espn\./i.test(url) || /^espn$/i.test(src.trim());
    var isVideo = isYt || /\/video\/|watch|highlight/i.test(url) ||
      /video|highlight/i.test(String(it.kind || it.type || ""));
    if (isYt && (it.verified || it.official || OFFICIAL_RE.test(src + " " + (it.channel || "")))) return 0;
    if (isEspn && isVideo) return 1;
    if (isYt && REPUTABLE_RE.test(src)) return 2;
    if (isYt) return 2; /* any other YouTube still above text report per order */
    if (isEspn) return 3;
    return 4;
  }
  function tokens(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2; });
  }
  /* rankRecaps(items, {title}) -> max 2, deduped, tier then relevance then
     availability. Unavailable (no url / embeddable===false for video tiers)
     demoted below available same-tier, never silently dropped if <2 remain. */
  function rankRecaps(items, ctx) {
    var want = tokens(ctx && ctx.title), seen = {}, out = [];
    (items || []).forEach(function (it, i) {
      if (!it) return;
      var url = String(it.url || it.link || "");
      var key = ytIdOf(url) || url.toLowerCase().replace(/[?#].*$/, "").replace(/\/$/, "") ||
        tokens(it.title).join(" ");
      if (!key || seen[key]) return; seen[key] = 1;
      var hay = tokens((it.title || "") + " " + (it.snippet || it.summary || ""));
      var rel = want.filter(function (w) { return hay.indexOf(w) >= 0; }).length;
      var tier = recapTier(it);
      var avail = !!url && it.embeddable !== false && it.available !== false;
      out.push(Object.assign({}, it, { _tier: tier, _relevance: rel,
        _available: avail, _idx: i }));
    });
    out.sort(function (a, b) {
      return (a._tier - b._tier) || (b._available - a._available) ||
        (b._relevance - a._relevance) || (a._idx - b._idx);
    });
    return out.slice(0, 2);
  }

  /* --- mini-player: wraps an <audio>/<video> or a play/pause callback --- */
  function miniPlayer(doc) {
    var ev = emitter(), media = null, item = null, node = null;
    function render() {
      if (!node) {
        node = el(doc, "div", "baz260-miniplayer");
        node.setAttribute("role", "region"); node.setAttribute("aria-label", "Mini player");
        node.innerHTML = '<span class="baz260-mp-title"></span>' +
          '<button type="button" class="baz260-mp-toggle" aria-label="Play/Pause">▶</button>' +
          '<input type="range" class="baz260-mp-seek" min="0" max="100" value="0" aria-label="Seek">' +
          '<button type="button" class="baz260-mp-close" aria-label="Fèmen">✕</button>';
        node.querySelector(".baz260-mp-toggle").onclick = function () { api.toggle(); };
        node.querySelector(".baz260-mp-close").onclick = function () { api.close(); };
        node.querySelector(".baz260-mp-seek").oninput = function () { api.seek(+this.value / 100); };
        doc.body.appendChild(node);
      }
      node.querySelector(".baz260-mp-title").textContent = (item && item.title) || "";
      node.hidden = !item;
    }
    var api = {
      on: ev.on,
      open: function (it, mediaEl) {
        item = it || {}; media = mediaEl || null; render();
        ev.emit("open", item); return api;
      },
      play: function () { if (media && media.play) media.play(); ev.emit("play", item); },
      pause: function () { if (media && media.pause) media.pause(); ev.emit("pause", item); },
      toggle: function () {
        if (media && media.paused === false) api.pause(); else api.play();
      },
      seek: function (frac) {
        frac = Math.max(0, Math.min(1, +frac || 0));
        if (media && media.duration) media.currentTime = frac * media.duration;
        ev.emit("seek", { item: item, frac: frac });
      },
      close: function () { api.pause(); item = null; media = null; render(); ev.emit("close"); },
      state: function () { return { item: item, playing: !!(media && media.paused === false) }; }
    };
    return api;
  }

  /* --- lightbox: image/video list, next/prev, Esc/arrows, focus return --- */
  function lightbox(doc) {
    var ev = emitter(), items = [], idx = 0, node = null, lastFocus = null;
    function show() {
      if (!node) {
        node = el(doc, "div", "baz260-lightbox");
        node.setAttribute("role", "dialog"); node.setAttribute("aria-modal", "true");
        node.innerHTML = '<button type="button" class="baz260-lb-close" aria-label="Fèmen">✕</button>' +
          '<button type="button" class="baz260-lb-prev" aria-label="Anvan">‹</button>' +
          '<figure class="baz260-lb-fig"></figure>' +
          '<button type="button" class="baz260-lb-next" aria-label="Apre">›</button>' +
          '<span class="baz260-lb-count"></span>';
        node.querySelector(".baz260-lb-close").onclick = function () { api.close(); };
        node.querySelector(".baz260-lb-prev").onclick = function () { api.prev(); };
        node.querySelector(".baz260-lb-next").onclick = function () { api.next(); };
        node.addEventListener("click", function (e) { if (e.target === node) api.close(); });
        doc.addEventListener("keydown", function (e) {
          if (!node || node.hidden) return;
          if (e.key === "Escape") api.close();
          else if (e.key === "ArrowRight") api.next();
          else if (e.key === "ArrowLeft") api.prev();
        });
        doc.body.appendChild(node);
      }
      var it = items[idx] || {}, fig = node.querySelector(".baz260-lb-fig");
      fig.innerHTML = "";
      var m = el(doc, it.kind === "video" ? "video" : "img", "baz260-lb-media");
      m.src = it.src || it.url || ""; if (it.kind === "video") m.controls = true;
      else m.alt = it.title || "";
      fig.appendChild(m);
      if (it.title) fig.appendChild(el(doc, "figcaption", "baz260-lb-cap", it.title));
      node.querySelector(".baz260-lb-count").textContent = items.length ? (idx + 1) + "/" + items.length : "";
      node.hidden = !items.length;
      ev.emit("show", { item: it, index: idx });
    }
    var api = {
      on: ev.on,
      open: function (list, start) {
        items = Array.isArray(list) ? list.slice() : [list];
        idx = Math.max(0, Math.min(items.length - 1, start || 0));
        lastFocus = doc.activeElement || null; show();
        var c = node && node.querySelector(".baz260-lb-close"); if (c && c.focus) c.focus();
        return api;
      },
      next: function () { if (items.length) { idx = (idx + 1) % items.length; show(); } },
      prev: function () { if (items.length) { idx = (idx - 1 + items.length) % items.length; show(); } },
      close: function () {
        items = []; if (node) node.hidden = true; ev.emit("close");
        if (lastFocus && lastFocus.focus) lastFocus.focus();
      },
      state: function () { return { index: idx, count: items.length, item: items[idx] || null }; }
    };
    return api;
  }

  /* --- Plis opsyon: generic options menu, callbacks only --- */
  function plisOpsyon(doc) {
    var ev = emitter(), node = null, items = [];
    function close() { if (node) node.hidden = true; ev.emit("close"); }
    var api = {
      on: ev.on, close: close,
      open: function (list, anchor) {
        items = (list || []).filter(function (i) { return i && i.label; });
        if (!node) {
          node = el(doc, "div", "baz260-plis");
          node.setAttribute("role", "menu");
          doc.addEventListener("click", function (e) {
            if (node && !node.hidden && !node.contains(e.target) &&
                (!anchor || e.target !== anchor)) close();
          });
          doc.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
          doc.body.appendChild(node);
        }
        node.innerHTML = "";
        items.forEach(function (it) {
          var b = el(doc, "button", "baz260-plis-item", it.label);
          b.type = "button"; b.setAttribute("role", "menuitem");
          if (it.disabled) b.disabled = true;
          b.onclick = function () { close(); ev.emit("select", it); if (it.onSelect) it.onSelect(it); };
          node.appendChild(b);
        });
        node.hidden = false; ev.emit("open", items); return api;
      },
      state: function () { return { open: !!(node && !node.hidden), count: items.length }; }
    };
    return api;
  }

  var api = { cacheState: cacheState, embedBlocked: embedBlocked, rankSports: rankSports,
    CACHE_TTLS: CACHE_TTLS, cacheStateFor: cacheStateFor, staleLabel: staleLabel,
    embedState: embedState, embedWatcher: embedWatcher, rankRecaps: rankRecaps, recapTier: recapTier,
    miniPlayer: miniPlayer, lightbox: lightbox, plisOpsyon: plisOpsyon };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BazMediaHooks = api;
})(typeof window !== "undefined" ? window : globalThis);
