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
    miniPlayer: miniPlayer, lightbox: lightbox, plisOpsyon: plisOpsyon };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BazMediaHooks = api;
})(typeof window !== "undefined" ? window : globalThis);
