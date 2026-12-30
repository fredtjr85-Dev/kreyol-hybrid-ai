/* BAZ own lean Kreyòl STT engine — no bundled external model.
 * Fred: no need bundle, create own lean equivalent, not patched up.
 * Own parts: adaptive VAD (RMS + zero-crossing + autocorrelation voicing),
 * decryptKreyolTranscript, gibberish gate, stride chunking, corrections
 * store. Acoustic recognition stays Android ht-HT (on-device/cloud) +
 * Groq Whisper ht server fallback — no whisper-small-ht (967MB) and no
 * Voxtral 3B in the APK. ~zero size, works offline for VAD/decrypt. */
(function (global) {
  "use strict";
  var VERBS = "vini|ale|pale|fè|di|wè|manje|bwè|travay|dòmi|tande|prale|rete|chita|kanpe|li|ekri|gade|koute|mache|jwe|priye|chante|renmen|vle|konnen|panse|santi|viv|tounen|pase|soti|antre|monte|desann|ouvri|fèmen|pran|bay|mete|kite|sove|ede|aprann|anseye|kwè|espere|sonje|bliye|chèche|jwenn|pèdi|genyen|achte|vann|peye|resevwa|voye|rele|reponn|mande|eksplike|rakonte";
  var SHARED = { "sa k pase": "sak pase", "sak pasé": "sak pase",
    "n ap boulé": "n ap boule", "pa gen problèm": "pa gen pwoblèm",
    "m pa koné": "m pa konnen" };
  var CONFIG = { sampleRate: 16000, channels: 1, windowSamples: 512,
    windowMs: 32, minSpeechMs: 250, minSilenceMs: 500, maxSpeechS: 15,
    strideWindowS: 15, strideOverlapS: 2.5, engine: "baz-own-vad" };

  function userCorrections() {
    try { return JSON.parse(global.localStorage.getItem("baz_stt_corrections_user") || "{}"); }
    catch (_) { return {}; }
  }
  function decryptKreyolTranscript(raw, customMap) {
    var out = String(raw || "").replace(/’/g, "'").replace(/\s+/g, " ").trim();
    if (!out) return "";
    var map = Object.assign({}, SHARED, customMap || userCorrections());
    Object.keys(map).sort(function (a, b) { return b.length - a.length; })
      .forEach(function (wrong) {
        var esc = wrong.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        out = out.replace(new RegExp("\\b" + esc + "\\b", "gi"), map[wrong]);
      });
    out = out
      .replace(/\b(mwen|ou|li|nou|yo|sa|ki|m|w|l|n|y)\s+c'est\b/gi, "$1 se")
      .replace(/\bc'est\b(?=\s+(?:mwen|ou|li|nou|yo|sa|ki|bon|vre|konsa|la)\b)/gi, "se")
      .replace(/\bmais\b/gi, "men").replace(/\boui\b/gi, "wi")
      .replace(/\bcomment\b(?=\s+(?:ou|w|li|nou|yo)\b)/gi, "kòman")
      .replace(/\bpourquoi\b/gi, "poukisa")
      .replace(/\bmaintenant\b/gi, "kounye a")
      .replace(/\bbeaucoup\b/gi, "anpil")
      .replace(new RegExp("\\b(m|n|w|l|y|k)ap(?=\\s+(?:" + VERBS + ")\\b)", "gi"),
        function (_, p) { return p.toLowerCase() + " ap"; })
      .replace(/\bsa\s*k\s*pas[eé]\b/gi, "sak pase")
      .replace(/\bde\s+wa\b(?=\s+chapit\b)/gi, "De Wa")
      .replace(/\bv[eè]s[eè]\b/gi, "vèsè");
    return out.replace(/\s+/g, " ").trim();
  }
  function gibberishScore(text) {
    var t = String(text || "").trim().toLowerCase(); if (!t) return 9;
    var words = t.split(/\s+/), s = 0;
    var vowels = (t.match(/[aeiouàèéò]/g) || []).length;
    if (t.length >= 6 && vowels / t.replace(/\s/g, "").length < 0.18) s += 2;
    if (words.length >= 3 && new Set(words).size === 1) s += 2;
    if (/[^aeiouàèéò\s]{5,}/.test(t)) s += 1;
    if (words.length === 1 && t.length <= 2) s += 2;
    if (/\b(uh+|um+|hmm+|aaa+|eee+)\b/.test(t) && words.length <= 2) s += 2;
    return s;
  }
  /* Own VAD frame score: voiced speech = energy above adaptive floor +
   * moderate zero-crossing + autocorrelation pitch peak (70–400Hz).
   * TV/cough/click: high ZCR or no pitch peak -> rejected. */
  function frameVoiced(pcm, start, rate, floor) {
    var win = CONFIG.windowSamples, sum = 0, zc = 0, i, v;
    for (i = 0; i < win; i++) { v = pcm[start + i] || 0; sum += v * v;
      if (i && ((pcm[start + i - 1] < 0) !== (v < 0))) zc++; }
    var rms = Math.sqrt(sum / win);
    if (rms < Math.max(0.012, floor * 3.5)) return { voiced: false, rms: rms };
    var zcr = zc / win;
    if (zcr > 0.35) return { voiced: false, rms: rms }; // hiss/fricative burst
    var minLag = Math.floor(rate / 400), maxLag = Math.floor(rate / 70);
    var best = 0, e0 = sum || 1e-9;
    for (var lag = minLag; lag <= maxLag && lag < win; lag++) {
      var c = 0; for (i = 0; i + lag < win; i++) c += pcm[start + i] * pcm[start + i + lag];
      if (c / e0 > best) best = c / e0;
    }
    return { voiced: best > 0.3 || rms > Math.max(0.05, floor * 8), rms: rms, pitch: best };
  }
  function vadTrim(pcm, rate) {
    rate = rate || CONFIG.sampleRate;
    var win = CONFIG.windowSamples, floor = 0.004, first = -1, last = -1;
    for (var i = 0; i + win <= pcm.length; i += win) {
      var f = frameVoiced(pcm, i, rate, floor);
      if (f.voiced) { if (first < 0) first = i; last = i + win; }
      else if (first < 0) floor = floor * 0.95 + f.rms * 0.05;
    }
    if (first < 0) return { pcm: new Float32Array(0), speechMs: 0 };
    var pad = Math.round(rate * 0.25);
    return { pcm: pcm.slice(Math.max(0, first - pad),
             Math.min(pcm.length, last + pad)),
             speechMs: Math.round((last - first) / rate * 1000) };
  }
  /* Long audio: 15s windows, 2.5s overlap so final particles survive. */
  function strideChunks(pcm, rate) {
    rate = rate || CONFIG.sampleRate;
    var win = CONFIG.strideWindowS * rate,
        step = (CONFIG.strideWindowS - CONFIG.strideOverlapS) * rate, out = [];
    if (pcm.length <= win) return [pcm];
    for (var i = 0; i < pcm.length; i += step) {
      out.push(pcm.slice(i, Math.min(pcm.length, i + win)));
      if (i + win >= pcm.length) break;
    }
    return out;
  }
  var api = { CONFIG: CONFIG, decryptKreyolTranscript: decryptKreyolTranscript,
    gibberishScore: gibberishScore, vadTrim: vadTrim, strideChunks: strideChunks,
    frameVoiced: frameVoiced };
  global.BazKreyolSTT = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
