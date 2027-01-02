/* BAZ 2.5.18/19 spec 8-9 + 269 pause/resume: streaming generation->TTS pipeline (function only).
   Auto-read FULL response, never ask. Lookahead synth: prepare sentence
   N+1 while N plays. Metrics: ttft/firstSentence/firstAudio/gaps/underruns. */
(function (root) {
  "use strict";
  function autoReadEnabled(storage) {
    try { return !storage || storage.getItem("baz_auto_speak") !== "false"; }
    catch (_) { return true; } // default ON, never prompt
  }
  /* Early flush: first chunk at clause break >=18 chars or 48 chars so
     first audio starts before full sentence/LLM completes; long mid-turn
     sentences (>12 words without terminal punctuation) also split at a
     natural clause/10-14 word boundary for continuous overlapped TTS. */
  function splitEarly(buf, isFirst, force) {
    var out = [], rest = String(buf || "");
    while (rest.trim()) {
      var m = rest.match(/^([\s\S]*?[.!?…]+)(\s+|$)/);
      if (m && m[1].trim().length >= 8) { out.push(m[1].trim()); rest = rest.slice(m[0].length); continue; }
      if (isFirst && !out.length) {
        var c = rest.match(/^([\s\S]{8,}?[,;:—])(\s+|$)/);
        if (c) { out.push(c[1].trim()); rest = rest.slice(c[0].length); continue; }
        if (rest.trim().length >= 48) {
          var cut = rest.lastIndexOf(" ", 48);
          if (cut >= 24) { out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut + 1); continue; }
        }
      } else {
        var semi = rest.match(/^([\s\S]{28,}?[;—:])(\s+|$)/);
        if (semi) { out.push(semi[1].trim()); rest = rest.slice(semi[0].length); continue; }
        var words = rest.trim().split(/\s+/);
        if (words.length >= 14) {
          var commaCut = rest.match(/^([\s\S]{28,96}?,)(\s+)/);
          if (commaCut) { out.push(commaCut[1].trim()); rest = rest.slice(commaCut[0].length); continue; }
          var slice12 = words.slice(0, 12).join(" ");
          var idx12 = rest.indexOf(slice12);
          if (idx12 >= 0) {
            var end12 = idx12 + slice12.length;
            out.push(rest.slice(0, end12).trim());
            rest = rest.slice(end12).replace(/^\s+/, "");
            continue;
          }
        }
      }
      break;
    }
    if (force && rest.trim()) { out.push(rest.trim()); rest = ""; }
    return { chunks: out, rest: rest };
  }
  function createPipeline(opts) {
    opts = opts || {};
    var speak = opts.speak, prepare = opts.prepare || function (t) { return t; };
    var now = opts.now || function () { return Date.now(); };
    var preRollMs = Math.max(0, Number(opts.preRollMs) || 0);
    var lookaheadDepth = Math.max(1, Math.min(3, Number(opts.lookaheadDepth) || 1));
    var t0 = now(), queue = [], playing = false, streamOpen = true, prepared = {};
    var lastEnd = null, started = false, paused = false, cancelled = false, preRollTimer = null;
    var metrics = { ttft: null, firstSentence: null, firstAudio: null, gaps: [],
      underruns: 0, sentences: 0, lookaheadPrepared: 0, lookaheadHits: 0, endpoint: null,
      pauses: 0, resumes: 0, preRollMs: preRollMs };
    function lookahead() {
      // Synth/prepare next 1..lookaheadDepth chunks while current plays or pre-rolls.
      for (var i = 0; i < Math.min(lookaheadDepth, queue.length); i++) {
        var q = queue[i];
        if (q && prepared[q.index] === undefined) {
          prepared[q.index] = prepare(q.text);
          metrics.lookaheadPrepared++;
        }
      }
    }
    function pump() {
      if (playing || paused || cancelled || !queue.length) return;
      if (!started && preRollMs > 0) {
        lookahead();
        if (!preRollTimer) {
          preRollTimer = setTimeout(function () {
            preRollTimer = null;
            if (paused || cancelled || !queue.length) return;
            started = true;
            pump();
          }, preRollMs);
        }
        return;
      }
      var item = queue.shift(); playing = true;
      if (prepared[item.index] !== undefined) metrics.lookaheadHits++;
      var text = prepared[item.index] !== undefined ? prepared[item.index] : prepare(item.text);
      delete prepared[item.index];
      lookahead();
      var startedAt = now();
      if (lastEnd !== null) metrics.gaps.push(startedAt - lastEnd);
      if (metrics.firstAudio === null) metrics.firstAudio = startedAt - t0;
      started = true;
      var done = function () {
        playing = false; lastEnd = now();
        if (!queue.length && streamOpen && started && !paused && !cancelled) metrics.underruns++;
        if (opts.onMetrics) opts.onMetrics(snapshot());
        pump();
      };
      try { speak(text, { onEnd: done, onError: done }); } catch (_) { done(); }
    }
    function snapshot() {
      var g = metrics.gaps;
      return { ttft: metrics.ttft, firstSentence: metrics.firstSentence,
        firstAudio: metrics.firstAudio, firstAudioUnder1500: metrics.firstAudio !== null && metrics.firstAudio < 1500,
        gaps: g.slice(), gapAvg: g.length ? Math.round(g.reduce(function (a, b) { return a + b; }, 0) / g.length) : null,
        gapMax: g.length ? Math.max.apply(null, g) : null,
        underruns: metrics.underruns, sentences: metrics.sentences,
        lookaheadPrepared: metrics.lookaheadPrepared, lookaheadHits: metrics.lookaheadHits,
        endpoint: metrics.endpoint, pauses: metrics.pauses, resumes: metrics.resumes,
        preRollMs: metrics.preRollMs, paused: paused, cancelled: cancelled, queued: queue.length };
    }
    return {
      token: function () { if (metrics.ttft === null) metrics.ttft = now() - t0; },
      push: function (text, index) {
        if (cancelled || !text || !String(text).trim()) return;
        if (metrics.firstSentence === null) metrics.firstSentence = now() - t0;
        metrics.sentences++;
        queue.push({ text: String(text), index: index != null ? index : metrics.sentences });
        if (playing) lookahead(); else pump();
      },
      close: function () { streamOpen = false; metrics.endpoint = now() - t0;
        if (preRollTimer && queue.length) {
          clearTimeout(preRollTimer); preRollTimer = null; started = true; pump();
        }
        if (opts.onMetrics) opts.onMetrics(snapshot()); },
      /* 269 spec1: pause keeps queue+place; current sentence session is
         paused via opts.pauseCurrent, resume re-speaks that sentence then
         the queue continues. Nothing is dropped or restarted. */
      pause: function () {
        if (paused || cancelled) return false;
        paused = true; metrics.pauses++;
        if (preRollTimer) { clearTimeout(preRollTimer); preRollTimer = null; }
        if (opts.pauseCurrent) { try { opts.pauseCurrent(); } catch (_) {} }
        if (opts.onMetrics) opts.onMetrics(snapshot());
        return true;
      },
      resume: function () {
        if (!paused || cancelled) return false;
        paused = false; metrics.resumes++; lastEnd = null; // pause gap is not an underrun gap
        if (opts.resumeCurrent) { try { opts.resumeCurrent(); } catch (_) {} }
        if (opts.onMetrics) opts.onMetrics(snapshot());
        pump();
        return true;
      },
      cancel: function () {
        cancelled = true; paused = false; queue.length = 0; prepared = {};
        if (preRollTimer) { clearTimeout(preRollTimer); preRollTimer = null; }
        if (opts.onMetrics) opts.onMetrics(snapshot());
      },
      state: function () { return { paused: paused, cancelled: cancelled, playing: playing, queued: queue.length }; },
      metrics: snapshot,
      _queueLength: function () { return queue.length; }
    };
  }
  var api = { autoReadEnabled: autoReadEnabled, splitEarly: splitEarly, createPipeline: createPipeline };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BazStreamTTS = api;
})(typeof window !== "undefined" ? window : globalThis);
