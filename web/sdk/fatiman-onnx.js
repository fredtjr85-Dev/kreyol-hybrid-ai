/**
 * BAZ — On-Device Haitian Creole TTS (`jsbeaudry/Fatiman-TTS-v2-onnx`)
 *
 * Zero-server, zero-cost, 100% offline-capable 24 kHz Haitian Creole speech.
 * Web: ONNX Runtime Web + Cache API. Android APK (Phase 2): native
 * onnxruntime-android via NativeBridge.speak(text,voiceId,rate,pitch)
 * (AndroidTTS.speakNative = backward-compatible alias) — WASM path is NOT used
 * in the APK (dynamic import via shouldInterceptRequest failed on device:
 * APK=offline-embedded cached=8/8 loaded=false wasm=true app=1.5.15).
 *
 * Model files (~232 MB total incl. all 9 voices, public & non-gated):
 *   https://huggingface.co/jsbeaudry/Fatiman-TTS-v2-onnx/resolve/main/
 * Full PyTorch server model (~1.47 GB, updated 2026-12-25):
 *   https://huggingface.co/jsbeaudry/Fatiman-TTS-v2
 */
(function (global) {
  "use strict";

  const HF_BASE = "https://huggingface.co/jsbeaudry/Fatiman-TTS-v2-onnx/resolve/main/";
  const ORT_CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.min.js";
  const CACHE_NAME = "baz-fatiman-v2-onnx-v1";
  const CORE_FILES = [
    "bundle.json",
    "tokenizer.json",
    "bos_before_voice.f32",
    "voices/voices.json",
    "text_conditioner_int8.onnx",
    "flow_lm_flow_int8.onnx",
    "mimi_decoder_int8.onnx",
    "flow_lm_main_kv_q4.onnx",
  ];
  const ALLOWED_VOICES = [
    "female1", "female2", "female3", "female4", "female5", "female6",
    "man1", "man2", "man3",
  ];

  const state = {
    ortLoaded: false,
    loadingPromise: null,
    bundle: null,
    tokenizerVocab: null,
    bosBeforeVoice: null,
    sessions: null, // { textCond, flowLm, flowHead, mimi }
    voicePrefixes: {}, // voice -> { k: [...], v: [...], pastLen }
  };

  function _normalizeVoice(v) {
    return ALLOWED_VOICES.includes(v) ? v : "female1";
  }

  function _isEmbedded() {
    try {
      return Boolean(global.AndroidModel && typeof global.AndroidModel.hasEmbeddedModel === "function" && global.AndroidModel.hasEmbeddedModel());
    } catch (_) {
      return false;
    }
  }

  function _modelBase() {
    if (_isEmbedded()) {
      try {
        const b = String(global.AndroidModel.getBaseUrl() || "").trim();
        if (b) return b.endsWith("/") ? b : `${b}/`;
      } catch (_) {}
      return "https://baz-local-model.internal/fatiman-onnx/";
    }
    return HF_BASE;
  }

  function _ortBase() {
    return _isEmbedded()
      ? `${_modelBase()}ort/`
      : "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/";
  }

  function _fileUrl(name) {
    return `${_modelBase()}${name}`;
  }

  const ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/";
  const ORT_ASSETS = [
    "ort.min.js",
    "ort-wasm-simd-threaded.mjs",
    "ort-wasm-simd-threaded.wasm",
  ];

  async function _cacheOrtAssets(cache) {
    if (!cache || _isEmbedded()) return;
    for (const asset of ORT_ASSETS) {
      const url = `${ORT_BASE}${asset}`;
      try {
        const hit = await cache.match(url);
        if (hit) continue;
        const resp = await fetch(url, { mode: "cors" });
        if (resp.ok) await cache.put(url, resp.clone());
      } catch (_) {}
    }
  }

  async function _ensureOrt() {
    if (state.ortLoaded && global.ort) return global.ort;
    const embedded = _isEmbedded();
    const ortBase = _ortBase();
    const ortScriptUrl = `${ortBase}ort.min.js`;
    const cache = embedded ? null : await _openCache();
    if (typeof global.ort === "undefined") {
      let scriptUrl = ortScriptUrl;
      let revokeLater = false;
      try {
        if (cache) {
          const hit = await cache.match(ORT_CDN);
          if (hit) {
            scriptUrl = URL.createObjectURL(await hit.blob());
            revokeLater = true;
          }
        }
      } catch (_) {}
      await new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = scriptUrl;
        s.async = true;
        s.onload = () => {
          if (revokeLater) { try { URL.revokeObjectURL(scriptUrl); } catch (_) {} }
          resolve();
        };
        s.onerror = () => {
          if (revokeLater) { try { URL.revokeObjectURL(scriptUrl); } catch (_) {} }
          reject(new Error("Pa ka chaje ONNX Runtime Web"));
        };
        document.head.appendChild(s);
      });
    }
    // Avoid SharedArrayBuffer crashes in Android WebView / non-COOP/COEP contexts
    const isolated = Boolean(global.crossOriginIsolated);
    global.ort.env.wasm.wasmPaths = ortBase;
    global.ort.env.wasm.proxy = false;
    global.ort.env.wasm.numThreads = isolated
      ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1))
      : 1;
    global.ort.env.wasm.simd = true;
    if (!embedded) _cacheOrtAssets(cache).catch(() => {});
    state.ortLoaded = true;
    return global.ort;
  }

  async function _openCache() {
    if (!("caches" in global)) return null;
    return caches.open(CACHE_NAME);
  }

  async function checkStatus() {
    if (_isEmbedded()) {
      return {
        supported: typeof WebAssembly !== "undefined",
        downloaded: true,
        embedded: true,
        loaded: Boolean(state.sessions),
        native: Boolean((global.NativeBridge || global.AndroidTTS) && (global.NativeBridge || global.AndroidTTS).hasNativeModel && (global.NativeBridge || global.AndroidTTS).hasNativeModel()),
        nativeLoaded: Boolean((global.NativeBridge || global.AndroidTTS) && (global.NativeBridge || global.AndroidTTS).isNativeLoaded && (global.NativeBridge || global.AndroidTTS).isNativeLoaded()),
        cachedCount: CORE_FILES.length,
        totalCore: CORE_FILES.length,
      };
    }
    try {
      const cache = await _openCache();
      if (!cache) return { supported: false, downloaded: false, loaded: false, cachedCount: 0, totalCore: CORE_FILES.length };
      let cachedCount = 0;
      for (const f of CORE_FILES) {
        const match = await cache.match(_fileUrl(f));
        if (match) cachedCount++;
      }
      return {
        supported: typeof WebAssembly !== "undefined",
        downloaded: cachedCount === CORE_FILES.length,
        embedded: false,
        loaded: Boolean(state.sessions),
        cachedCount,
        totalCore: CORE_FILES.length,
      };
    } catch (_) {
      return { supported: typeof WebAssembly !== "undefined", downloaded: false, embedded: false, loaded: false, cachedCount: 0, totalCore: CORE_FILES.length };
    }
  }

  async function _fetchAndCache(cache, name, onChunk) {
    const url = _fileUrl(name);
    if (_isEmbedded()) {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`APK asset HTTP ${resp.status} pou ${name}`);
      const buf = await resp.arrayBuffer();
      if (onChunk) onChunk(buf.byteLength, name, true);
      return buf;
    }
    if (cache) {
      const hit = await cache.match(url);
      if (hit) {
        const buf = await hit.arrayBuffer();
        if (onChunk) onChunk(buf.byteLength, name, true);
        return buf;
      }
    }
    const resp = await fetch(url, { mode: "cors" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} pou ${name}`);
    const contentLen = parseInt(resp.headers.get("content-length") || "0", 10);
    if (!resp.body || !resp.body.getReader) {
      const buf = await resp.arrayBuffer();
      if (cache) await cache.put(url, new Response(buf, { headers: { "Content-Type": resp.headers.get("content-type") || "application/octet-stream" } }));
      if (onChunk) onChunk(buf.byteLength, name, false);
      return buf;
    }
    const reader = resp.body.getReader();
    const chunks = [];
    let got = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.byteLength;
      if (onChunk) onChunk(value.byteLength, name, false, got, contentLen);
    }
    const merged = new Uint8Array(got);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    if (cache) {
      await cache.put(
        url,
        new Response(merged.buffer, {
          headers: { "Content-Type": resp.headers.get("content-type") || "application/octet-stream" },
        })
      );
    }
    return merged.buffer;
  }

  async function downloadModel(voice = "female1", onProgress = null) {
    const chosen = _normalizeVoice(voice);
    const cache = await _openCache();
    const files = [...CORE_FILES, `voices/${chosen}.f32`];
    const approxTotal = 232 * 1024 * 1024;
    let totalBytes = 0;

    for (let i = 0; i < files.length; i++) {
      const name = files[i];
      if (onProgress) {
        onProgress({
          file: name,
          index: i + 1,
          totalFiles: files.length,
          bytes: totalBytes,
          percent: Math.min(99, Math.round((totalBytes / approxTotal) * 100)),
        });
      }
      await _fetchAndCache(cache, name, (delta) => {
        totalBytes += delta;
        if (onProgress) {
          onProgress({
            file: name,
            index: i + 1,
            totalFiles: files.length,
            bytes: totalBytes,
            percent: Math.min(99, Math.round((totalBytes / approxTotal) * 100)),
          });
        }
      });
    }
    await _cacheOrtAssets(cache);
    if (onProgress) {
      onProgress({ file: "done", index: files.length, totalFiles: files.length, bytes: totalBytes, percent: 100 });
    }
    return true;
  }

  async function downloadVoiceOnly(voice = "female1") {
    const chosen = _normalizeVoice(voice);
    const cache = await _openCache();
    await _fetchAndCache(cache, `voices/${chosen}.f32`);
    return chosen;
  }

  async function clearCache() {
    if (state.sessions) {
      for (const s of Object.values(state.sessions)) {
        try { if (s && typeof s.release === "function") await s.release(); } catch (_) {}
      }
      state.sessions = null;
    }
    state.voicePrefixes = {};
    state.bundle = null;
    state.tokenizerVocab = null;
    state.bosBeforeVoice = null;
    if ("caches" in global) {
      await caches.delete(CACHE_NAME);
    }
  }

  // --- Offline Haitian Creole Normalizer (kreyol_normalizer-v2 + punctuation/abbrev/hard-g) ---
  const _V2_ONES = [
    "", "en", "de", "twa", "kat", "senk", "sis", "sèt", "uit", "nèf",
    "dis", "onz", "douz", "trèz", "katòz", "kenz", "sèz", "disèt", "dizuit", "diznèf",
  ];
  const _V2_TENS = [
    "", "", "ven", "trant", "karant", "senkant", "swasant", "swasanndis", "katreven", "katrevendis",
  ];
  const _V2_STEM = { 2: "vent", 3: "trann", 4: "karann", 5: "senkann", 6: "swasann", 8: "katreven" };
  const _V2_UNIT_SUFFIX = { 1: "en", 2: "de", 3: "twa", 4: "kat", 5: "senk", 6: "sis", 7: "set", 8: "tuit", 9: "nef" };
  const _V2_TEEN_SUFFIX = ["dis", "onz", "douz", "trez", "katoz", "kenz", "sez", "diset", "dizuit", "diznef"];
  function _fuseHyphenCompounds(text) {
    const sufMap = { "sèt": "set", "nèf": "nef", "trèz": "trez", "katòz": "katoz", "sèz": "sez", "disèt": "diset", "diznèf": "diznef", "uit": "tuit" };
    return String(text || "").replace(/\b(venn|vent|trant|trann|karant|karann|senkant|senkann|swasann|swasant|katreven)-(en|de|twa|kat|senk|sis|sèt|set|uit|tuit|nèf|nef|dis|onz|douz|trèz|trez|katòz|katoz|kenz|sèz|sez|disèt|diset|dizuit|diznèf|diznef)\b/gi,
      (_, stem0, suf0) => {
        let stem = stem0.toLowerCase(); const suf = sufMap[suf0.toLowerCase()] || suf0.toLowerCase();
        if (stem === "vent" || stem === "venn") return suf==="en"?"venteyen":(suf==="tuit"||suf==="uit")?"ventuit":"vent"+suf;
        if (stem === "swasant") return suf === "en" ? "swasanteyen" : "swasann" + suf;
        if (suf !== "en") stem = { trant: "trann", karant: "karann", senkant: "senkann" }[stem] || stem;
        if (suf === "en" && stem !== "katreven") return stem + "eyen";
        return stem + suf;
      });
  }
  const _V2_MONTHS = "janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|sektanm|oktòb|novanm|desanm";
  const _V2_CONSONANT_NOUNS =
    "moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè";

  function _v2Elide(s) {
    return s.replace(/(sis|uit|dis)$/, (m) => m.slice(0, -1)); // fused-safe
  }

  function _v2Int(nRaw) {
    let n = Math.trunc(Number(nRaw));
    if (!Number.isFinite(n)) return String(nRaw);
    if (n === 0) return "zewo";
    if (n < 0) return `mwens ${_v2Int(-n)}`;
    const parts = [];
    if (n >= 1e9) {
      const b = Math.floor(n / 1e9);
      parts.push(`${b === 1 ? "yon" : _v2Elide(_v2Int(b))} milya`);
      n %= 1e9;
    }
    if (n >= 1e6) {
      const m = Math.floor(n / 1e6);
      parts.push(`${m === 1 ? "yon" : _v2Elide(_v2Int(m))} milyon`);
      n %= 1e6;
    }
    if (n >= 1e3) {
      const k = Math.floor(n / 1e3);
      parts.push(k === 1 ? "mil" : `${_v2Elide(_v2Int(k))} mil`);
      n %= 1e3;
    }
    if (n >= 100) {
      const c = Math.floor(n / 100);
      parts.push(c === 1 ? "san" : `${_v2Elide(_V2_ONES[c])} san`);
      n %= 100;
    }
    if (n > 0) {
      if (n < 20) parts.push(_V2_ONES[n]);
      else {
        const t = Math.floor(n / 10);
        const u = n % 10;
        // MD fused, NO hyphen: venteyen ventde ventuit swasannonz katrevenen
        if (u === 0) parts.push(_V2_TENS[t]);
        else if (t === 7 || t === 9) parts.push((t === 7 ? "swasann" : "katreven") + _V2_TEEN_SUFFIX[u]);
        else if (u === 1) parts.push(t === 8 ? "katrevenen" : `${t === 2 ? "vent" : _V2_TENS[t]}eyen`);
        else parts.push(t===2&&u===8?"ventuit":_V2_STEM[t]+_V2_UNIT_SUFFIX[u]);
      }
    }
    return parts.join(" ");
  }

  // bug23 year reading: unfused tens, no elision (2026 de mil vent sis,
  // 1804 mil uit san kat, 1492 mil kat san katrevendis de).
  function _v2YearWords(y) {
    const tens = ["","","vent","trant","karant","senkant","swasant","swasanndis","katreven","katrevendis"];
    const parts = [y < 2000 ? "mil" : _V2_ONES[Math.floor(y / 1000)] + " mil"];
    const h = Math.floor(y / 100) % 10, r = y % 100;
    if (h) parts.push(h === 1 ? "san" : _V2_ONES[h] + " san");
    if (r) parts.push(r < 20 ? _V2_ONES[r] : tens[Math.floor(r / 10)] + (r % 10 ? " " + _V2_ONES[r % 10] : ""));
    return parts.join(" ");
  }
  function _v2VowelUnit(numStr, unitBase) {
    const n = parseInt(String(numStr).replace(/,/g, ""), 10);
    if (!Number.isFinite(n)) return `${numStr} ${unitBase}`;
    const lastTwo = n % 100;
    const lastOne = n % 10;
    if (n === 1) return (unitBase === "è" || unitBase === "èdtan") ? `in${unitBase}` : `enn${unitBase}`;
    let spoken = _v2Int(n);
    if (lastOne === 1 && lastTwo !== 11) return `${spoken.replace(/en$/, "in")}${unitBase}`;
    if (([2, 3, 6].includes(lastOne) && ![12, 13, 16].includes(lastTwo)) || [10, 70, 90].includes(lastTwo)) {
      spoken = spoken.replace(/(sis|dis)$/, (m) => m.slice(0, -1));
      return `${spoken}z${unitBase}`;
    }
    if (lastOne === 4 && lastTwo !== 14) return `${spoken}r${unitBase}`;
    if (lastOne === 9) return `${spoken.replace(/(nèf|nef)$/, (m) => m.slice(0, -1) + "v")}${unitBase}`;
    if ([5, 7, 8].includes(lastOne) || (lastTwo >= 11 && lastTwo <= 18)) return `${spoken}${unitBase}`;
    return `${spoken} ${unitBase}`;
  }

  function _v2Digits(d) {
    return String(d).split("").map((ch) => (ch === "0" ? "zewo" : _V2_ONES[Number(ch)])).join(" ");
  }


  function _v2Ordinal(numStr) {
    const v = parseInt(numStr, 10);
    if (v === 1) return "premye";
    const w = _v2Int(v);
    if (w.endsWith("kat")) return `${w}riyèm`;
    if (w.endsWith("nèf") || w.endsWith("nef")) return `${w.slice(0, -3)}nevyèm`;
    if (w.endsWith("de") || w.endsWith("twa")) return `${w}zyèm`;
    if (w.endsWith("dis")) return `${w.slice(0, -1)}zyèm`;
    return w.endsWith("e") ? `${w.slice(0, -1)}yèm` : `${w}yèm`;
  }
// --- Kreyòl normalizer bug-fix layer (bugs 1-14, lexicon v1.0.0) ---
// Shared logic: worker normalizeKreyolTextV2 = JS normalizeForOfflineTTS =
// python kreyol_normalizer_v2 = native FatimanNormalize. Vectors:
// kreyol_test_vectors.json. Protected spans (Bible/version/ZIP/invalid
// date-time) ride through as letter-only placeholders, restored at end.
  function kreyolPreFix(text, intFn, ordFn, elideFn, vowelFn) {
  const map = [];
  const protect = (spoken) => {
    const id = "zzpwoteksyon" + String.fromCharCode(97 + (map.length % 26)) + String.fromCharCode(97 + Math.floor(map.length / 26));
    map.push([id, spoken]); return id;
  };
  const digits = (s) => String(s).split("").map((d) => d === "0" ? "zewo" : intFn(Number(d))).join(" ");
  const clock = (h, m, mer) => {
    let hv = Number(h); const mv = Number(m || 0);
    if (hv > 24 || mv > 59 || (hv === 24 && mv !== 0)) return null;
    let period = "";
    if (mer) { const pm = /^p/i.test(mer); period = pm ? (hv >= 6 && hv < 12 ? " aswè" : " apremidi") : " nan maten"; if (pm && hv < 12) hv += 12; if (!pm && hv === 12) hv = 0; }
    else if (hv >= 13 && hv < 24) period = hv >= 18 ? " aswè" : " apremidi";
    if (hv === 24) hv = 0;
    const h12 = hv % 12;
    if (mv === 45) { const nh = (hv + 1) % 24; const base = nh === 0 ? "minwi" : nh === 12 ? "midi" : vowelFn(String(nh % 12 || 12), "è"); return `${base} mwens ka${period}`; }
    const base = hv === 0 ? "minwi" : hv === 12 ? "midi" : vowelFn(String(h12 || 12), "è");
    if (!mv) return `${base}${period}`;
    if (mv === 15) return `${base} eka${period}`;
    if (mv === 30) return `${base} edmi${period}`;
    return `${base} ${intFn(mv)}${period}`;
  };
  let out = String(text || "");
  out = out.replace(/\(\s*#[0-9A-Fa-f]{3,8}\s*\)/g, "");
  out = out.replace(/#([0-9A-Fa-f]{3,8})\b/g, (_,h)=>protect("hash "+h.split("").map(c=>({"0":"zero","1":"one","2":"two","3":"three","4":"four","5":"five","6":"six","7":"seven","8":"eight","9":"nine"}[c]||c.toUpperCase())).join(" ")));
  // --- 1.8.0 (bug18 money/large, bug19 loanwords, bug20 markup-skip) ---
  // Shared parity block: worker = JS offline = python = native preFix.
  out = out.replace(/[\u00A0\u202F\u2009]/g, " ");
  out = out.replace(/^\s*\[\^\d+\]:.*$/gm, " ")                       // footnote defs
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")                            // images: caption, not spoken
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")                          // links: title only
    .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, " ")                           // citations [1][2]
    .replace(/\[\^\d+\]/g, " ")
    .replace(/https?:\/\/\S+/gi, " ").replace(/\bwww\.\S+/gi, " ")     // URLs never read
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, " ")
    .replace(/<[^>]+>/g, " ")                                         // HTML
    .replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s*>\s?/gm, "")     // headings/quotes: pause only
    .replace(/^\s*[-*+\u2022]\s+/gm, "")                              // bullets as sentences
    .replace(/\|/g, " ").replace(/\*\*|__|~~|`/g, "");                // table pipes / emphasis
  const _moneyWords = (raw, unit) => {
    let s = String(raw).replace(/[ ,](?=\d{3}\b)/g, "");
    let cents = 0, whole = s;
    const dm = s.match(/^(\d+)[.,](\d{1,2})$/);
    if (dm) { whole = dm[1]; cents = Number(dm[2].padEnd(2, "0")); }
    const v = Number(whole);
    if (v === 0 && cents) return `${elideFn(intFn(cents))} kòb`;
    const w = v === 1 ? "yon" : elideFn(intFn(v));
    return cents ? `${w} ${unit} ak ${cents === 1 ? "yon" : elideFn(intFn(cents))} kòb` : `${w} ${unit}`;
  };
  const _NUM = "(\\d{1,3}(?:[ ,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
  out = out.replace(/\$\s*(\d+(?:[.,]\d+)?)\s*([kKmM])\b/g,
    (_, n, suf) => _moneyWords(String(Math.round(parseFloat(n.replace(",", ".")) * (/k/i.test(suf) ? 1e3 : 1e6))), "dola"));
  out = out.replace(new RegExp("\\$\\s*" + _NUM, "g"), (_, n) => _moneyWords(n, "dola"));
  out = out.replace(new RegExp(_NUM + "\\s*\\$", "g"), (_, n) => _moneyWords(n, "dola"));
  out = out.replace(new RegExp(_NUM + "\\s+(dollars?|dola ameriken|USD|dola|goud|HTG)\\b", "gi"),
    (_, n, u) => _moneyWords(n, /ameriken|USD/i.test(u) ? "dola ameriken" : /goud|HTG/i.test(u) ? "goud" : "dola"));
  out = out.replace(new RegExp("\\bUSD\\s*" + _NUM, "gi"), (_, n) => _moneyWords(n, "dola ameriken"));
  out = out.replace(new RegExp("\\bHTG\\s*" + _NUM, "gi"), (_, n) => _moneyWords(n, "goud"));
  out = out.replace(new RegExp("€\\s*" + _NUM, "g"), (_, n) => _moneyWords(n, "ewo"));
  out = out.replace(new RegExp(_NUM + "\\s*%", "g"), (_, n) => {
    const s = String(n).replace(/[ ,](?=\d{3}\b)/g, "");
    const dm = s.match(/^(\d+)[.,](\d+)$/);
    return dm ? `${elideFn(intFn(Number(dm[1])))} pwen ${digits(dm[2])} pousan`
              : `${elideFn(intFn(Number(s)))} pousan`;
  });
  out = out.replace(/\b(\d+(?:[.,]\d+)?)\s*k\b/gi,
    (_, n) => intFn(Math.round(parseFloat(n.replace(",", ".")) * 1e3)));
  out = out.replace(/\b(\d{1,3})((?: \d{3})+)\s*-\s*(\d{1,3})((?: \d{3})+)\b/g,
    (_, a, b, c, d) => `${intFn(Number(a + b.replace(/ /g, "")))} a ${intFn(Number(c + d.replace(/ /g, "")))}`);
  out = out.replace(/\b(\d{1,3})((?: \d{3})+)\b/g,
    (_, a, b) => intFn(Number(a + b.replace(/ /g, ""))));               // 3 000 / 1 000 000
  out = out.replace(/\b(\d+),(\d{1,2})(?!\d)/g,
    (_, w, f) => `${intFn(Number(w))} vigil ${digits(f)}`);            // decimal comma
  // Loanwords: display keeps original, tts_text = original-language word in
  // Kreyòl phonetic spelling (Haitian accent), never letter-spelled, never
  // wrong-language phonetics. Phrases first. Fred ear approves via Teste vwa.
  // 2.0.3 bug21 nuance audit: brands/genre/places spoken Haitian-style.
  // Juno7 digit must be heard (jino sèt); konpa never compas/konpas.
  const _BRAND = [["Jean-Jacques Dessalines","jan jak desalin"],["Jean Jacques Dessalines","jan jak desalin"],["Toussaint Louverture","tousen louvèti"],["Cap-Haïtien","kap ayisyen"],["Cap Haitien","kap ayisyen"],["Dessalines","desalin"],["Jean-Jacques","jan jak"],["Toussaint","tousen"],["Louverture","louvèti"],["Pétion","pesyon"],["Petion","pesyon"],["Christophe","kristòf"],["Deep Earth Charcoal","dip èrt tcharkol"],["Subterra Navy","sabtera nevi"],["Radiant Light Amber","redyant layt anmbè"],["Electric Conduit Gold","elektrik kondwit gold"],["Safety Industrial White","seyfti endistriyèl wayt"],["Mockup","mokap"],["ON","on"],["Juno7","jino sèt"],["Juno 7","jino sèt"],["HaitiLibre","ayiti lib"],
    ["AlterPresse","altè près"],["Le Nouvelliste","nouvèlis"],["Haitian Times","ayichyen taymz"],
    ["Radio Métropole","radyo metwopòl"],["Faces of Haiti","feyses òf ayiti"],["VOA","ve o a"],
    ["compas","konnpa"],["kompa","konnpa"],["konpa","konnpa"],["raboday","rabòday"],
    ["WhatsApp","watsap"],["TikTok","tiktòk"],["MonCash","monn kach"],["Natcash","nat kach"],
    ["Facebook","fesbouk"],["YouTube","youtoub"],["Grenadiers","grenadye"],
    ["Port-au-Prince","pòtoprens"],["Cap-Haïtien","kap ayisyen"],["Gonaïves","gonayiv"],
    ["Les Cayes","okay"],["Saint-Marc","sen mak"],["Petit-Goâve","tigwav"],
    ["Croix-des-Bouquets","kwadèboukè"],["Rezo Nodwes","rezo nòdwès"],
    ["Little Haiti","litèl ayiti"],["Port Saint Lucie","pòt sen lisi"],["Port St. Lucie","pòt sen lisi"]];
  for (const [w, s] of _BRAND)
    out = out.replace(new RegExp("(?<![A-Za-zÀ-ÿ0-9])" + w.replace(/[.-]/g, "\\$&") + "(?![A-Za-zÀ-ÿ0-9])", "gi"), s);
  const _LOAN = [["used car","youzd ka"],["real estate","riyel esteyt"],["down payment","dawn peyman"],
    ["iCloud","Ay-Klawd"],["southeast","Sawth-Is"],["vibe","vayb"],["Boulevard","boulva"],["Blvd","boulva"],
    ["credit score","kredi skò"],["merci beaucoup","mèsi anpil"],["por favor","pò favò"],
    ["buenos días","bwenos diyas"],["buenos dias","bwenos diyas"],["rendez-vous","randevou"],
    ["used","youzd"],["job","djòb"],["boss","bòs"],["store","stò"],["phone","fòn"],["text","tèks"],
    ["call","kòl"],["ride","rayd"],["deal","dil"],["closing","klozing"],["mortgage","mògèdj"],
    ["lease","lis"],["insurance","inchourans"],["appointment","apwentman"],["meeting","miting"],
    ["online","onlayn"],["website","websayt"],["download","dawnlod"],["upload","aplod"],
    ["password","paswòd"],["account","akawnt"],["business","biznis"],["cash","kach"],["check","tchèk"],
    ["loan","lòn"],["offer","ofè"],["buyer","bayè"],["seller","selè"],["money","mani"],
    ["thanks","tanks"],["please","pliz"],["sorry","sori"],["hello","elo"],["gracias","grasyas"],
    ["hola","ola"],["trabajo","trabaho"],["bonjour","bonjou"],["merci","mèsi"],["voilà","vwala"],
    ["toujours","toujou"],["déjà","deja"]];
  out = out.replace(/\bUSD\b/g, "dola ameriken").replace(/\bHTG\b/g, "goud");
  for (const [w, s] of _LOAN)
    out = out.replace(new RegExp("(?<![A-Za-zÀ-ÿ])" + w.replace(/-/g, "\\-") + "(?![A-Za-zÀ-ÿ])", "gi"), s);
  out = out.replace(/\+509(\d{2})(\d{2})(\d{2})(\d{2})\b/g, "+509 $1 $2 $3 $4"); // bug 9 no-space +509

  // 2.0.6 master: hex skipped in parentheses, bare hex English chars; ordinal heading; Bible chapit/vesè
  out = out.replace(/\(\s*#[0-9A-Fa-f]{3,8}\s*\)/g, "");
  out = out.replace(/#([0-9A-Fa-f]{3,8})\b/g, (_,h)=>protect("hash "+h.split("").map(c=>({"0":"zero","1":"one","2":"two","3":"three","4":"four","5":"five","6":"six","7":"seven","8":"eight","9":"nine"}[c]||c.toUpperCase())).join(" ")));
  out = out.replace(/(^|\n)\s*(\d{1,2})\.\s+(?=[A-ZÀ-Þ])/g, (_,p,n)=>p+protect(ordFn(n))+", ");
  out = out.replace(/\b(?:Dezyèm|Dezyem|2yèm|2|De)\s+Wa\s+(\d{1,3}):(\d{1,3})\b/gi, (_,c,v)=>protect(`dezyèm wa chapit ${intFn(Number(c))}, vèsè ${intFn(Number(v))}`));
  // Bible refs first: Jan 3:16 is chapter:verse, never clock time (bug 11/12)
  out = out.replace(/\b(Jan|Matye|Mak|Lik|Travay|Wom|Galat|Efez|Filip|Kolos|Ebre|Jak|Pyè|Jid|Revelasyon|Jenèz|Egzòd|Levitik|Nonb|Detewonòm|Jozwe|Jij|Rit|Samwèl|Wa|Kwonik|Ezra|Neemi|Estè|Jòb|Sòm|Pwovèb|Eklezias|Ezayi|Jeremi|Ezekyèl|Danyèl|Oze|Jowèl|Amòs|Jonas|Miche|Abakik|Sofoni|Zakari|Malachi)\s+(\d{1,3}):(\d{1,3})\b/gi,
    (_, b, c, v) => protect(`${b.toLowerCase()} chapit ${intFn(Number(c))}, vèsè ${intFn(Number(v))}`));
  // Versions / ZIP / codes protected digit-by-digit (bug 12)
  out = out.replace(/\b(\d+)\.(\d+)\.(\d+)\b/g, (_, a, b, c) => protect(`${digits(a)} pwen ${digits(b)} pwen ${digits(c)}`));
  out = out.replace(/\b(ZIP|kòd postal)\s*(\d{5})\b/gi, (_, z, n) => protect(`${z.toLowerCase()} ${digits(n)}`));
  // Invalid calendar dates left unchanged, never guessed (bug 10)
  const DIM = {janvye:31,fevriye:29,mas:31,avril:30,me:31,jen:30,jiyè:31,out:31,septanm:30,sektanm:30,oktòb:31,novanm:30,desanm:31};
  out = out.replace(/\b(\d{1,2})(?:ye|yèm|èm|eme|er|e)?\s+(janvye|fevriye|mas|avril|me|jen|jiyè|out|septanm|sektanm|oktòb|novanm|desanm)(?:\s+(\d{4}))?\b/gi,
    (m, d, mo, y) => { const dv = Number(d); let max = DIM[mo.toLowerCase()];
      if (mo.toLowerCase() === "fevriye" && y) { const yy = Number(y); max = (yy % 4 === 0 && (yy % 100 !== 0 || yy % 400 === 0)) ? 29 : 28; }
      return (dv < 1 || dv > max) ? protect(m) : m; });
  // Colon clock + AM/PM (bug 2); invalid protected (bug 6)
  out = out.replace(/\b(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?\b/gi, (m, h, mn, mer) => clock(h, mn, mer) || protect(m));
  out = out.replace(/(?<![\d.])(\d{1,2})\s*(?:è|h)(?![a-zà-ÿ])(?:\s*(\d{1,2}))?(?![\d])/gi, (m, h, mn) => {
    if (Number(h) > 24 || (mn && Number(mn) > 59)) return protect(m);
    return clock(h, mn || 0, null) || protect(m); });
  // Fractions: mixed + general (bug 3)
  const fracWord = (n, d) => d === 2 ? (n === 1 ? "mwatye" : `${intFn(n)} mwatye`)
    : d === 3 ? `${n === 1 ? "yon" : intFn(n)} tyè`
    : d === 4 ? `${n === 1 ? "yon" : intFn(n)} ka`
    : `${n === 1 ? "yon" : intFn(n)} ${ordFn(String(d))}`;
  out = out.replace(/\b(\d+)\s+(\d+)\/(\d+)\b(?!\s*\/\d)/g, (_, w, n, d) => (Number(d) && Number(d) <= 20) ? `${intFn(Number(w))} e ${fracWord(Number(n), Number(d))}` : _);
  out = out.replace(/\b(\d+)\/(\d+)\b(?!\s*\/\d)/g, (_, n, d) => (Number(d) && Number(d) <= 20) ? fracWord(Number(n), Number(d)) : (Number(d) > 20 ? `${intFn(Number(n))} divize pa ${intFn(Number(d))}` : _));
  // Math operators: ×/* -> fwa, ÷ and spaced / -> divize pa, + -> plis, − and spaced -/– -> mwens, = -> egal
  out = out.replace(/(?<=\d)\s*[×*]\s*(?=\d)/g, " fwa ")
    .replace(/\s*×\s*/g, " fwa ")
    .replace(/\s*÷\s*/g, " divize pa ")
    .replace(/(?<=\d)\s+\/\s+(?=\d)/g, " divize pa ")
    .replace(/(?<=\d)\s*\+\s*(?=\d)/g, " plis ")
    .replace(/(?<=\d)\s*\u2212\s*(?=\d)/g, " mwens ")
    .replace(/(?<=\d)\s+[-\u2013]\s+(?=\d)/g, " mwens ")
    .replace(/\s*=\s*/g, " egal ");
  // Decimal + vowel unit before fusion (bug 1)
  out = out.replace(/\b(\d+)\.(\d+)\s+(an|èdtan|òm|èktar)\b/gi, (_, w, f, u) => `${intFn(Number(w))} pwen ${digits(f)} ${u.toLowerCase()}`);
  // Currency: zero-whole -> kòb only, € (bug 7)
  out = out.replace(/[$€]\s*0\.(\d{1,2})\b/g, (_, f) => `${elideFn(intFn(Number(f.padEnd(2, "0"))))} kòb`);
  out = out.replace(/€\s*(\d[\d,]*(?:\.\d+)?)/g, (_, n) => `${Number(n.replace(/,/g, "")) === 1 ? "yon" : elideFn(intFn(Math.trunc(Number(n.replace(/,/g, "")))))} ewo`);
  // Negative + ranges, not phone/date dash chains (bug 4)
  out = out.replace(/(?<![\d\w])[-\u2212]\s*(\d[\d,]*(?:\.\d+)?)/g, (_, n) => `mwens ${intFn(Math.trunc(Number(n.replace(/,/g, ""))))}`);
  out = out.replace(/(?<![\d-])(1\d{3}|2\d{3})\s*-\s*(1\d{3}|2\d{3})(?![\d-])/g,
    (_, a, b) => `${_v2YearWords(Number(a))} a ${_v2YearWords(Number(b))}`); // bug23 year range
  out = out.replace(/(?<![\d-])\b(\d{1,4})\s*-\s*(\d{1,4})\b(?!\s*-\s*\d)/g, (_, a, b) => `${intFn(Number(a))} a ${intFn(Number(b))}`);
  // Abbreviations (bug 13)
  out = out.replace(/\bMme\.?(?=\s|$)/g, "madanm").replace(/\bM\.(?=\s|$)/g, "mesye");
  // --- bug23: initials/acronyms + years (historic names in _BRAND) ---
  // Known initials expand first, then letter-spell, never read as a word.
  // RRH = BRH garble -> BRH expansion + BRH letters. ESPN/FL letter-spell.
  // Headline guard counted before expansion (all-caps line = words, not
  // acronyms); known initials still expand there.
  const _b23words = out.match(/[A-Za-zÀ-ÿ]+/g) || [];
  const _b23caps = _b23words.filter((w) => /^[A-Z]{2,}$/.test(w));
  const _b23headline = _b23caps.length >= 3 && _b23caps.length / Math.max(_b23words.length, 1) > 0.7;
  const _INITIALS = { IPN: "enstiti pedagojik nasyonal, i pe èn",
    CEP: "konsèy elektoral pwovizwa, se e pe",
    BRH: "bank repiblik dayiti, be èr ach", RRH: "bank repiblik dayiti, be èr ach",
    PNH: "polis nasyonal dayiti, pe èn ach", ESPN: "i ès pi èn", FL: "èf èl",
    BAZ: "baz", OK: "oke", TV: "te ve", USA: "etazini", ONU: "onu",
    CAD: "dola kanadyen", EUR: "ewo", BRL: "reyal" };
  out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])(?:[A-Za-z]\.){1,4}[A-Za-z]\.(?![A-Za-zÀ-ÿ0-9])/g,
    (m) => _INITIALS[m.replace(/\./g, "").toUpperCase()] || m);
  out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])(IPN|CEP|BRH|RRH|PNH|ESPN|FL|BAZ|OK|TV|USA|ONU|CAD|EUR|BRL)(?![A-Za-zÀ-ÿ0-9])/gi,
    (m) => _INITIALS[m.toUpperCase()]);
  // Years 1000-2999: unfused tens, no elision (1804 mil uit san kat,
  // 2026 de mil vent sis, 1492 mil kat san katrevendis de). Quantity
  // context (2026 moun/an/dola...) keeps counting form; money/percent
  // already consumed above, invalid dates already protected above.
  out = out.replace(/(?<![\d.,-])(1\d{3}|2\d{3})(?![\d.,-])(?!\s+(?:moun|mwa|jou|fwa|liv|pye|kòb|minit|segonn|segond|kilomèt|mèt|santimèt|kay|machin|timoun|fi|gason|bagay|paj|chapit|semèn|ane|lit|kilo|degre|vesè|an|èdtan|òm|èktar|dola|goud|ewo|eur|cad|brl|pousan)\b)/gi,
    (m) => _v2YearWords(Number(m)));
  // Unknown all-caps 2-5 letter acronyms: French-style letter names.
  // Existing lexicon + common words preserved (see _KEEP_CAPS).
  const _LETTER = {A:"a",B:"be",C:"se",D:"de",E:"e",F:"èf",G:"je",H:"ach",I:"i",J:"ji",K:"ka",L:"èl",M:"èm",N:"èn",O:"o",P:"pe",Q:"ki",R:"èr",S:"ès",T:"te",U:"u",V:"ve",W:"doub ve",X:"iks",Y:"i grèk",Z:"zèd"};
  const _KEEP_CAPS = new Set("ON AI UTC GMT EST EDT AM PM KM KG CM MIN SEC ZIP WIFI EMAIL FAQ AYITI HAITI RADIO POLIS MOUN FANM GASON DEMEN MATEN ASWE ANPIL POUKI BYEN FASIL NOUVO GRAN PITI TOUT KOTE PEYI LETA VIL NON WI LA LE DE AN AK POU SOU NAN KI SE PA GEN MWEN OU LI NOU YO SA TA TE AP FIN SOT VIN ALE RETE DI FE WE MACHE WOUT KAY LIV TAB MAS AVRIL ME JEN OUT LENDI MADI JEDI SAMDI NEWS LIVE FREE BEST SALE OPEN JUNO THE AND FOR WITH FROM THIS THAT YOUR YOU ARE NOT BUT ALL CAN WAS ONE OUR DAY HAS HIS HOW MAN NEW NOW OLD SEE TWO WAY WHO DID ITS LET PUT SAY SHE TOO USE LES DES UNE EST DANS POUR AVEC SUR PAR PLUS NOUS VOUS ILS ELLE DIRE VOIR VENIR ALLER TENIR AIMER VIVRE LIRE JOUER VILLE PAYS JOUR NUIT HOMME FEMME ECOLE TEMPS MONDE VIE MORT AMOUR PAIX TERRE CIEL LUNE EAU FEU AIR VENT PLUIE NEIGE FROID CHAUD GRAND PETIT BEAU JOLI BON JEUNE VIEUX AUTRE MEME TRES PEU TROP BIEN MAL VITE FORT FAIBLE PLEIN VIDE HAUT BAS LONG COURT LARGE CHER RICHE TRISTE LEKOL PALE MANJE BWE DORMI LEVE CHITA KANPE KOURI JWENN PRAN BAY METE WETE RIVE PATI ANTRE SOTI MONTE TONBE VOYE MANDE TANDE GADE KOUTE SONJE BLIYE PANSE KWE VLE KAPAB DWE SEL LOT MENM CHAK GWO TI KOUT WO BA CHO DOUS PWOP SAL NEF VEN SAN MIL DIS ONZ DOUZ TREZ KATOZ KENZ SEZ SI UI EN TWA KAT SENK SIS SET UIT OKAP OKAY BIB PASTE JEZI KRIS SEN GOL BALON EKIP MATCH JWE LAJAN KOB DOLA GOUD PRI VANN ACHTE PEYE YON ARETE".split(" "));
  if (_b23headline) {
    out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,}(?![A-Za-zÀ-ÿ0-9])/g,
      (w) => _KEEP_CAPS.has(w) ? w : w.toLowerCase());
  } else {
    out = out.replace(/(?<![A-Za-zÀ-ÿ0-9])[A-Z]{2,5}(?![A-Za-zÀ-ÿ0-9])/g,
      (w) => _KEEP_CAPS.has(w) ? w : w.split("").map((c) => _LETTER[c]).join(" "));
  }
  return { text: out, map };
}
  function kreyolPostFix(text, map) {
  let out = String(text || "");
  for (const [id, spoken] of (map || [])) out = out.replace(new RegExp(id, "gi"), spoken);
  // 2.0.3 vent- liaison: display fused, tts_text hyphenated so Fatiman
  // sounds the /t/ (vantde, vanteyen) instead of dropping it.
  out = out.replace(/\bventeyen\b/gi,"vanteyen").replace(/\bventde\b/gi,"vantde")
    .replace(/\bventtwa\b/gi,"vanttwa").replace(/\bventkat\b/gi,"vantkat")
    .replace(/\bventsenk\b/gi,"vantsenk").replace(/\bventsis\b/gi,"vantsis")
    .replace(/\bventset\b/gi,"vantset").replace(/\bventuit\b/gi,"vantuit")
    .replace(/\bventnef\b/gi,"vantnef");
  return out;
}

  function normalizeForOfflineTTS(text) {
    let out = String(text || "")
      .normalize("NFC")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .replace(/```[\s\S]*?```/g, " men kòd la anba a. ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, " ")
      .replace(/\[\^\d+\]/g, " ")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/\bwww\.\S+/gi, " ")
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, " ")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/[\u00A0\u202F]/g, " ")
      .replace(/[‘’ʼ]/g, "'")
      .replace(/[«»„“”"`~^_\\|@$•·▪▸►✓✔✗✘★☆§¶†‡[\]{}<>]/g, (ch) => (ch === "$" ? "$" : " "))
      .replace(/œ/g, "oe").replace(/Œ/g, "oe")
      .replace(/æ/g, "ae").replace(/Æ/g, "ae")
      .replace(/ß/g, "ss");

    // Strip emojis / pictographs
    try {
      out = out.replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, " ");
    } catch (_) {}

    const _pre = kreyolPreFix(out, _v2Int, _v2Ordinal, _v2Elide, _v2VowelUnit);
    out = _pre.text;

    // Common multilingual abbreviations
    const abbrevs = [
      [/\bU\.S\.A\.?(?=\s|[.,!?;:)\]]|$)/gi, "etazini"],
      [/\bU\.S\.?(?=\s|[.,!?;:)\]]|$)/gi, "etazini"],
      [/\bO\.N\.U\.?(?=\s|[.,!?;:)\]]|$)/gi, "onu"],
      [/\bDr\./gi, "doktè"],
      [/\bMr\./gi, "misye"],
      [/\bMrs\./gi, "madanm"],
      [/\bMs\./gi, "madmwazèl"],
      [/\bMme\.?(?=\s|[.,!?;:)\]]|$)/gi, "madanm"],
      [/\bMlle\.?(?=\s|[.,!?;:)\]]|$)/gi, "madmwazèl"],
      [/\bProf\./gi, "pwofesè"],
      [/\bSt\./gi, "sen"],
      [/\bSte\./gi, "sent"],
      [/\be\.g\./gi, "pa egzanp"],
      [/\bp\.ex\./gi, "pa egzanp"],
      [/\bi\.e\./gi, "sa vle di"],
      [/\betc\./gi, "ak lòt ankò"],
      [/\bvs\.?(?=\s|[.,!?;:)\]]|$)/gi, "kont"],
      [/\bNo\.\s*(?=\d)/gi, "nimewo "],
      [/\bn°\s*(?=\d)/gi, "nimewo "],
      [/\bUSD\b/g, "dola ameriken"],
      [/\bCAD\b/g, "dola kanadyen"],
      [/\bEUR\b/g, "ewo"],
      [/\bBRL\b/g, "reyal"],
      [/\b(\d+)\s*°\s*C\b/gi, "$1 degre sèlsiyis"],
      [/\b(\d+)\s*°\s*F\b/gi, "$1 degre farenayt"],
      [/\bkm\b/gi, "kilomèt"],
      [/\bkg\b/gi, "kilo"],
      [/\bcm\b/gi, "santimèt"],
      [/\bmin\b/gi, "minit"],
      [/\bsec\b/gi, "segond"],
      [/\bPDF\b/g, "pe de èf"],
      [/\bAI\b/g, "entèlijans atifisyèl"],
      [/\bB[.\-\s]?A[.\-\s]?Z\b/gi, "baz"],
    ];
    for (const [re, rep] of abbrevs) out = out.replace(re, rep);

    // Phone numbers (Haitian +509, US, international)
    out = out.replace(/(?<!\d)(\+?509[\s.-]?)?\b([2345]\d)[\s.-]?(\d{2})[\s.-]?(\d{2})[\s.-]?(\d{2})\b(?!\d)/g,
      (_, cc, a, b, c, d) => {
        const pairs = [a, b, c, d].map((p) => (p === "00" ? "zewo zewo" : (p[0] === "0" ? `zewo ${_V2_ONES[Number(p[1])]}` : _v2Int(parseInt(p, 10)))));
        return `${cc ? "plis senk san nèf, " : ""}${pairs.join(", ")}`;
      });
    out = out.replace(/(?<!\d)(?:(\+?1)[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-](\d{4})\b(?!\d)/g,
      (_, cc, a, b, c) => `${cc ? "plis en, " : ""}${_v2Digits(a)}, ${_v2Digits(b)}, ${_v2Digits(c)}`);

    // Fractions & ordinals
    out = out.replace(/\b1\/2\b/g, "mwatye").replace(/\b1\/4\b/g, "yon ka").replace(/\b3\/4\b/g, "twa ka");
    out = out.replace(new RegExp(`\\b(\\d{1,2})\\s*(?:ye|yèm|e)?\\s+(${_V2_MONTHS})(?:\\s+(\\d{4}))?\\b`, "gi"),
      (_, d, m, y) => {
        const ds = parseInt(d, 10) === 1 ? "premye" : _v2Int(parseInt(d, 10));
        return y ? `${ds} ${m.toLowerCase()} ${_v2Int(parseInt(y, 10))}` : `${ds} ${m.toLowerCase()}`;
      });
    out = out.replace(/\b(\d+)\s*(?:ye|yèm|èm|eme|er|e)\b/gi, (_, n) => {
      const v = parseInt(n, 10);
      if (v === 1) return "premye";
      const w = _v2Int(v);
      if (w.endsWith("kat")) return `${w}riyèm`;
      if (w.endsWith("nèf") || w.endsWith("nef")) return `${w.slice(0, -3)}nevyèm`;
      if (w.endsWith("de") || w.endsWith("twa")) return `${w}zyèm`;
      if (w.endsWith("dis")) return `${w.slice(0, -1)}zyèm`;
      return w.endsWith("e") ? `${w.slice(0, -1)}yèm` : `${w}yèm`;
    });

    // Vowel-initial units & clock times
    out = out.replace(/\b(\d{1,3}(?:,\d{3})*|\d+)\s+(an|èdtan|òm|èktar)\b/gi,
      (_, n, u) => _v2VowelUnit(n, u.toLowerCase()));
    out = out.replace(/(?<![\d.])(\d{1,2})\s*(?:è|h)(?![a-zà-ÿ])(?:\s*(\d{1,2}))?(?![\d])/gi, (_, hr, mn) => {
      const hv = parseInt(hr, 10);
      const hs = hv === 0 ? "minwi" : (hv === 12 ? "midi" : _v2VowelUnit(hr, "è"));
      if (!mn || parseInt(mn, 10) === 0) return hs;
      const mv = parseInt(mn, 10);
      if (mv === 15) return `${hs} eka`;
      if (mv === 30) return `${hs} edmi`;
      return `${hs} ${_v2Int(mv)}`;
    });

    // Currency & percentages
    const fmtCur = (rawNum, unit) => {
      const raw = String(rawNum).replace(/,/g, "");
      if (raw.includes(".")) {
        const [w, f] = raw.split(".");
        const wv = w ? parseInt(w, 10) : 0;
        const fv = parseInt(f.padEnd(2, "0").slice(0, 2), 10);
        const ws = wv === 1 ? "yon" : _v2Elide(_v2Int(wv));
        return fv > 0 ? `${ws} ${unit} ak ${fv === 1 ? "yon" : _v2Elide(_v2Int(fv))} kòb` : `${ws} ${unit}`;
      }
      const v = parseInt(raw, 10);
      return `${v === 1 ? "yon" : _v2Elide(_v2Int(v))} ${unit}`;
    };
    out = out.replace(/\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)/g, (_, n) => fmtCur(n, "dola"));
    out = out.replace(/\bHTG\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)/gi, (_, n) => fmtCur(n, "goud"));
    out = out.replace(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*%/g, (_, n) => {
      const raw = String(n).replace(/,/g, "");
      if (raw.includes(".")) {
        const [w, f] = raw.split(".");
        return `${w ? _v2Elide(_v2Int(parseInt(w, 10))) : "zewo"} pwen ${_v2Digits(f)} pousan`;
      }
      return `${_v2Elide(_v2Int(parseInt(raw, 10)))} pousan`;
    });

    out = out.replace(/\bHTG\b/g, "goud");
    // Emphatic 1 vs article yon + consonant elision before nouns
    out = out.replace(/\b1\s+(sèlman)\b/gi, "youn $1")
      .replace(/\b(sèl)\s+1\b/gi, "$1 youn")
      .replace(new RegExp(`\\b(\\d{1,3}(?:,\\d{3})*|\\d+)\\s+(${_V2_CONSONANT_NOUNS})\\b`, "gi"),
        (_, n, noun) => {
          const v = parseInt(String(n).replace(/,/g, ""), 10);
          return `${v === 1 ? "yon" : _v2Elide(_v2Int(v))} ${noun}`;
        })
      .replace(/\b1\s+(?=[bcdfghjklmnpqrstvwxyz])/gi, "yon ");

    // Remaining decimals & integers
    out = out.replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+(?:\.\d+)?\b/g, (rawMatch) => {
      const raw = rawMatch.replace(/,/g, "");
      if (raw.includes(".")) {
        const [w, f] = raw.split(".");
        return `${w ? _v2Int(parseInt(w, 10)) : "zewo"} pwen ${_v2Digits(f)}`;
      }
      return _v2Int(parseInt(raw, 10));
    });

    // P0.6: Preserve foreign/proper nouns from Kreyòl hard-g (ge/gi -> gue/gui) distortion
    const _pnList = ["Wyclef Jean","Jean-Jacques Dessalines","Toussaint Louverture","Nemours Jean-Baptiste",
      "Jacques Roumain","Dany Laferrière","Edwidge Danticat","Alix Didier Fils-Aimé",
      "Scotiabank Arena","ClipperVision","Toronto Raptors","LA Clippers","New Jersey",
      "Los Angeles","San Francisco","Fort Lauderdale","Coral Gables","West Palm Beach",
      "Georges","Geraldine","Genevieve","Giselle","Gilbert","Geoffrey","Gideon",
      "Google","Gemini","ChatGPT","YouTube","Facebook","Cloudflare","OpenRouter","Microsoft","Netflix","Spotify","WhatsApp"];
    const _pnSaved = [];
    for (let _i = 0; _i < _pnList.length; _i++) {
      const _re = new RegExp(`\\b${_pnList[_i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
      out = out.replace(_re, (m) => { const k = `zzpn${_pnSaved.length}zz`; _pnSaved.push([k, m]); return k; });
    }
    // Haitian Creole hard 'g' rule before front vowels
    out = out.replace(/([gG])(?=[eèéêiyEÈÉÊIY])/g, "$1u");
    for (const [k, v] of _pnSaved) out = out.replace(k, v);

    // Smooth punctuation, contractions, hyphens, and lowercase (avoids missing uppercase accented tokens like È/Ò/Ê/Ç)
    out = out
      .replace(/\b(venn|vent|trant|trann|karant|karann|senkant|senkann|swasann|swasant|katreven)-(en|de|twa|kat|senk|sis|sèt|set|uit|tuit|nèf|nef|dis|onz|douz|trèz|trez|katòz|katoz|kenz|sèz|sez|disèt|diset|dizuit|diznèf|diznef)\b/gi,
        (m) => _fuseHyphenCompounds(m))
      .replace(/([a-zA-Zà-ÿÀ-Ÿ])-([a-zA-Zà-ÿÀ-Ÿ])/g, "$1 $2")
      .replace(/\u0001/g, "-")
      .replace(/\b([mwlnytbdjsMWLNYTBDJS])[']([a-zA-Zà-ÿÀ-Ÿ])/g, "$1 $2")
      .replace(/&/g, " ak ")
      .replace(/\+/g, " plis ")
      .replace(/=/g, " egal ")
      .replace(/€/g, " ewo ")
      .replace(/£/g, " liv ")
      .replace(/…/g, ". ")
      .replace(/[^a-zA-Zà-ÿÀ-Ÿ0-9.,!?\s-]/g, " ")
      .replace(/\s+([.,!?])/g, "$1")
      .replace(/([.,!?]){2,}/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    return kreyolPostFix(out, _pre.map);
  }

  function _buildUnigramVocab(tokenizerJson) {
    const pieces = tokenizerJson?.model?.vocab || [];
    const map = new Map();
    const byteMap = new Map();
    for (let i = 0; i < pieces.length; i++) {
      const entry = pieces[i];
      const tok = Array.isArray(entry) ? entry[0] : entry;
      const score = Array.isArray(entry) ? Number(entry[1] || 0) : 0;
      if (typeof tok === "string") {
        map.set(tok, { id: i, score });
        const bm = tok.match(/^<0x([0-9A-Fa-f]{2})>$/);
        if (bm) byteMap.set(parseInt(bm[1], 16), i);
      }
    }
    return { map, byteMap, unkId: 0, maxLen: 24 };
  }

  const _utf8Encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

  function _encodeCharFallback(ch, vocab) {
    if (vocab.byteMap && vocab.byteMap.size && _utf8Encoder) {
      const bytes = _utf8Encoder.encode(ch);
      const ids = [];
      let ok = true;
      for (let k = 0; k < bytes.length; k++) {
        const bid = vocab.byteMap.get(bytes[k]);
        if (bid === undefined) { ok = false; break; }
        ids.push(bid);
      }
      if (ok && ids.length) return ids;
    }
    return [vocab.unkId];
  }

  function _encodeText(text, vocab) {
    // SentencePiece-style metaspace prepend (▁) with word splitting + UTF-8 <0xXX> byte fallback
    const clean = String(text || "").trim().replace(/\s+/g, " ");
    if (!clean) return [];
    const words = clean.split(" ");
    const allIds = [];

    for (const word of words) {
      const pieceStr = "\u2581" + word;
      const chars = Array.from(pieceStr);
      const n = chars.length;
      const dp = new Array(n + 1).fill(-1e18);
      const back = new Array(n + 1).fill(0);
      const tokIds = new Array(n + 1).fill(null);
      dp[0] = 0;

      for (let i = 0; i < n; i++) {
        if (dp[i] <= -1e17) continue;
        let piece = "";
        const limit = Math.min(n, i + vocab.maxLen);
        for (let j = i; j < limit; j++) {
          piece += chars[j];
          const info = vocab.map.get(piece);
          if (info) {
            const cand = dp[i] + info.score;
            if (cand > dp[j + 1]) {
              dp[j + 1] = cand;
              back[j + 1] = i;
              tokIds[j + 1] = [info.id];
            }
          }
        }
        // True SentencePiece UTF-8 byte fallback (<0xXX>) so accented chars like 'ò' never become <unk>
        if (dp[i + 1] <= -1e17) {
          dp[i + 1] = dp[i] - 20;
          back[i + 1] = i;
          tokIds[i + 1] = _encodeCharFallback(chars[i], vocab);
        }
      }

      const wordIds = [];
      let pos = n;
      while (pos > 0) {
        const arr = tokIds[pos] || [vocab.unkId];
        for (let k = arr.length - 1; k >= 0; k--) wordIds.push(arr[k]);
        pos = back[pos];
      }
      wordIds.reverse();
      for (const id of wordIds) allIds.push(id);
    }
    return allIds;
  }

  function _randn() {
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  function _encodePcm16Wav(floatSamples, sampleRate) {
    let sum = 0;
    for (let i = 0; i < floatSamples.length; i++) sum += floatSamples[i];
    const mean = floatSamples.length ? sum / floatSamples.length : 0;
    let peak = 0;
    for (let i = 0; i < floatSamples.length; i++) {
      const v = Math.abs(floatSamples[i] - mean);
      if (v > peak) peak = v;
    }
    const gain = peak > 1e-5 ? 0.95 / peak : 1.0;

    const buffer = new ArrayBuffer(44 + floatSamples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + floatSamples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, floatSamples.length * 2, true);
    let off = 44;
    for (let i = 0; i < floatSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, (floatSamples[i] - mean) * gain));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
    return new Blob([view], { type: "audio/wav" });
  }

  async function _ensureSessions(onStatus) {
    if (state.sessions) return state.sessions;
    if (state.loadingPromise) return state.loadingPromise;

    state.loadingPromise = (async () => {
      if (onStatus) onStatus("1/5 Ap chaje ONNX Runtime...");
      const ort = await _ensureOrt();
      const cache = _isEmbedded() ? null : await _openCache();
      const opts = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };

      // Load metadata first
      const bundleBuf = await _fetchAndCache(cache, "bundle.json");
      state.bundle = JSON.parse(new TextDecoder().decode(bundleBuf));
      const tokBuf = await _fetchAndCache(cache, "tokenizer.json");
      state.tokenizerVocab = _buildUnigramVocab(JSON.parse(new TextDecoder().decode(tokBuf)));
      const bosBuf = await _fetchAndCache(cache, "bos_before_voice.f32");
      state.bosBeforeVoice = new Float32Array(bosBuf);

      // Load 4 ONNX models sequentially & drop raw ArrayBuffers immediately to minimize WebView RAM
      if (onStatus) onStatus("2/5 Ap chaje text_conditioner...");
      let tcBuf = await _fetchAndCache(cache, "text_conditioner_int8.onnx");
      const textCond = await ort.InferenceSession.create(tcBuf, opts);
      tcBuf = null;

      if (onStatus) onStatus("3/5 Ap chaje flow_lm_flow...");
      let fhBuf = await _fetchAndCache(cache, "flow_lm_flow_int8.onnx");
      const flowHead = await ort.InferenceSession.create(fhBuf, opts);
      fhBuf = null;

      if (onStatus) onStatus("4/5 Ap chaje mimi_decoder...");
      let mimiBuf = await _fetchAndCache(cache, "mimi_decoder_int8.onnx");
      const mimi = await ort.InferenceSession.create(mimiBuf, opts);
      mimiBuf = null;

      if (onStatus) onStatus("5/5 Ap chaje flow_lm_main (182 MB)...");
      let lmBuf = await _fetchAndCache(cache, "flow_lm_main_kv_q4.onnx");
      const flowLm = await ort.InferenceSession.create(lmBuf, opts);
      lmBuf = null;

      state.sessions = { textCond, flowLm, flowHead, mimi };
      return state.sessions;
    })();

    try {
      return await state.loadingPromise;
    } finally {
      state.loadingPromise = null;
    }
  }

  function _emptyKvFeeds(ort, numLayers) {
    const feeds = {};
    for (let i = 0; i < numLayers; i++) {
      feeds[`past_k_${i}`] = new ort.Tensor("float32", new Float32Array(0), [1, 0, 16, 64]);
      feeds[`past_v_${i}`] = new ort.Tensor("float32", new Float32Array(0), [1, 0, 16, 64]);
    }
    return feeds;
  }

  async function _getVoicePrefix(voice) {
    const chosen = _normalizeVoice(voice);
    if (state.voicePrefixes[chosen]) return state.voicePrefixes[chosen];
    const ort = await _ensureOrt();
    const cache = await _openCache();
    const voiceBuf = await _fetchAndCache(cache, `voices/${chosen}.f32`);
    const voiceF32 = new Float32Array(voiceBuf);
    const dim = state.bundle.conditioning_dim || 1024;
    const voiceFrames = Math.floor(voiceF32.length / dim);
    const totalFrames = 1 + voiceFrames;
    const combined = new Float32Array(totalFrames * dim);
    combined.set(state.bosBeforeVoice.subarray(0, dim), 0);
    combined.set(voiceF32.subarray(0, voiceFrames * dim), dim);

    const numLayers = state.bundle.kv.layers || 24;
    const feeds = {
      sequence: new ort.Tensor("float32", new Float32Array(0), [1, 0, 32]),
      text_embeddings: new ort.Tensor("float32", combined, [1, totalFrames, dim]),
      ..._emptyKvFeeds(ort, numLayers),
    };
    const out = await state.sessions.flowLm.run(feeds);
    const prefix = { k: [], v: [], len: totalFrames };
    for (let i = 0; i < numLayers; i++) {
      prefix.k.push(out[`new_k_${i}`]);
      prefix.v.push(out[`new_v_${i}`]);
    }
    state.voicePrefixes[chosen] = prefix;
    return prefix;
  }

  function _initMimiState(ort, manifest) {
    const st = {};
    for (const item of manifest) {
      const shape = item.shape;
      const size = shape.reduce((a, b) => a * b, 1);
      if (item.dtype === "bool") {
        const arr = new Uint8Array(size);
        if (item.fill === "ones") arr.fill(1);
        st[item.input_name] = new ort.Tensor("bool", arr, shape);
      } else if (item.dtype === "int64") {
        st[item.input_name] = new ort.Tensor("int64", new BigInt64Array(size), shape);
      } else {
        const arr = new Float32Array(size);
        if (item.fill === "ones") arr.fill(1);
        if (item.fill === "nan") arr.fill(NaN);
        st[item.input_name] = new ort.Tensor("float32", arr, shape);
      }
    }
    return st;
  }

  async function synthesizeWav(text, voice = "female1", onStatus = null, options = null) {
    const sessions = await _ensureSessions(onStatus);
    const ort = await _ensureOrt();
    const numLayers = state.bundle.kv.layers || 24;
    const dim = state.bundle.conditioning_dim || 1024;
    const latentDim = state.bundle.latent_dim || 32;
    const sr = state.bundle.sample_rate || 24000;
    const flowTemp = options && Number.isFinite(options.temperature)
      ? Math.max(0.55, Math.min(0.92, options.temperature))
      : 0.78;

    if (onStatus) onStatus("Ap jenere vwa Kreyòl...");
    const spokenText = normalizeForOfflineTTS(text);
    if (!spokenText) throw new Error("Pa gen tèks pou li");
    const tokenIds = _encodeText(spokenText, state.tokenizerVocab);
    if (!tokenIds.length) throw new Error("Tokenizer pa pwodui okenn token");
    const idsArr = BigInt64Array.from(tokenIds, (x) => BigInt(x));
    const tcOut = await sessions.textCond.run({
      token_ids: new ort.Tensor("int64", idsArr, [1, tokenIds.length]),
    });
    const textEmb = tcOut[sessions.textCond.outputNames[0]];

    const prefix = await _getVoicePrefix(voice);
    let curK = prefix.k.slice();
    let curV = prefix.v.slice();

    const _concatKv = (prevT, newT) => {
      if (!prevT || !prevT.data || prevT.data.length === 0) return newT;
      if (!newT || !newT.data || newT.data.length === 0) return prevT;
      const pLen = prevT.dims[1] || 0;
      const nLen = newT.dims[1] || 0;
      const heads = prevT.dims[2] || 16;
      const headDim = prevT.dims[3] || 64;
      const merged = new Float32Array(prevT.data.length + newT.data.length);
      merged.set(prevT.data, 0);
      merged.set(newT.data, prevT.data.length);
      return new ort.Tensor("float32", merged, [1, pLen + nLen, heads, headDim]);
    };

    // Run text prompt chunk into append-only KV cache (keep voice prefix!)
    let feeds = {
      sequence: new ort.Tensor("float32", new Float32Array(0), [1, 0, latentDim]),
      text_embeddings: textEmb,
    };
    for (let i = 0; i < numLayers; i++) {
      feeds[`past_k_${i}`] = curK[i];
      feeds[`past_v_${i}`] = curV[i];
    }
    let out = await sessions.flowLm.run(feeds);
    for (let i = 0; i < numLayers; i++) {
      curK[i] = _concatKv(curK[i], out[`new_k_${i}`]);
      curV[i] = _concatKv(curV[i], out[`new_v_${i}`]);
    }

    const latents = [];
    const maxFrames = Math.min(260, Math.max(40, tokenIds.length * 6));
    let prevLatent = new Float32Array(latentDim);
    prevLatent.fill(NaN);
    let eosSeen = 0;

    for (let step = 0; step < maxFrames; step++) {
      feeds = {
        sequence: new ort.Tensor("float32", prevLatent, [1, 1, latentDim]),
        text_embeddings: new ort.Tensor("float32", new Float32Array(0), [1, 0, dim]),
      };
      for (let i = 0; i < numLayers; i++) {
        feeds[`past_k_${i}`] = curK[i];
        feeds[`past_v_${i}`] = curV[i];
      }
      out = await sessions.flowLm.run(feeds);
      for (let i = 0; i < numLayers; i++) {
        curK[i] = _concatKv(curK[i], out[`new_k_${i}`]);
        curV[i] = _concatKv(curV[i], out[`new_v_${i}`]);
      }

      const cond = out.conditioning;
      const eosLogit = out.eos_logit ? out.eos_logit.data[0] : -10;

      // One-step LSD flow head: expressive temperature modulation
      const x = new Float32Array(latentDim);
      for (let j = 0; j < latentDim; j++) x[j] = _randn() * flowTemp;
      const flowOut = await sessions.flowHead.run({
        c: cond,
        s: new ort.Tensor("float32", new Float32Array([0.0]), [1, 1]),
        t: new ort.Tensor("float32", new Float32Array([1.0]), [1, 1]),
        x: new ort.Tensor("float32", x, [1, latentDim]),
      });
      const vData = flowOut[sessions.flowHead.outputNames[0]].data;
      const nextLatent = new Float32Array(latentDim);
      for (let j = 0; j < latentDim; j++) nextLatent[j] = x[j] + vData[j];

      latents.push(nextLatent);
      prevLatent = nextLatent;

      if (eosLogit > -4) {
        eosSeen++;
        if (eosSeen >= 3) break;
      }
    }

    // Decode latents via Mimi streaming decoder
    const manifest = state.bundle.mimi_state_manifest || [];
    let mimiState = _initMimiState(ort, manifest);
    const pcmChunks = [];
    let totalSamples = 0;
    const latentInputName = sessions.mimi.inputNames[0];
    const audioOutputName = sessions.mimi.outputNames[0];

    for (let i = 0; i < latents.length; i++) {
      const mOut = await sessions.mimi.run({
        [latentInputName]: new ort.Tensor("float32", latents[i], [1, 1, latentDim]),
        ...mimiState,
      });
      const chunk = mOut[audioOutputName].data;
      pcmChunks.push(new Float32Array(chunk));
      totalSamples += chunk.length;
      const nextState = {};
      for (const item of manifest) {
        nextState[item.input_name] = mOut[item.output_name] || mimiState[item.input_name];
      }
      mimiState = nextState;
    }

    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const c of pcmChunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    return _encodePcm16Wav(merged, sr);
  }

  async function getCachedVoices() {
    if (_isEmbedded()) return ALLOWED_VOICES.slice();
    try {
      const cache = await _openCache();
      if (!cache) return [];
      const found = [];
      for (const v of ALLOWED_VOICES) {
        const hit = await cache.match(_fileUrl(`voices/${v}.f32`));
        if (hit) found.push(v);
      }
      return found;
    } catch (_) {
      return [];
    }
  }

  async function downloadAllVoices(onProgress) {
    const cache = await _openCache();
    let done = 0;
    for (const v of ALLOWED_VOICES) {
      await _fetchAndCache(cache, `voices/${v}.f32`);
      done += 1;
      if (onProgress) onProgress({ voice: v, done, total: ALLOWED_VOICES.length });
    }
    return { voices: ALLOWED_VOICES.length };
  }

  async function preload(voice = "female1") {
    const st = await checkStatus();
    if (!st.downloaded) return false;
    await _ensureSessions();
    const chosen = _normalizeVoice(voice);
    try {
      await _getVoicePrefix(chosen);
    } catch (_) {}
    return true;
  }

  /**
   * Seamless Web Audio API jitter-buffered playback scheduler.
   * Pre-rolls ~240ms before the first chunk of a turn, then schedules
   * consecutive AudioBuffers sample-accurately back-to-back (`nextAt`)
   * so there is zero dead air between streamed sentences.
   */
  function createAudioScheduler(opts = {}) {
    const preRollSec = Math.max(0.05, Math.min(0.45, (Number(opts.preRollMs) || 240) / 1000));
    let ctx = null;
    let nextAt = 0;
    let activeSources = [];
    let gen = 0;

    function _ensureCtx() {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      if (!ctx || ctx.state === "closed") ctx = new AC();
      return ctx;
    }

    async function enqueueBlob(blob, rate = 1.0, cbs = {}) {
      const c = _ensureCtx();
      if (!c) return false;
      const myGen = gen;
      try {
        if (c.state === "suspended") await c.resume();
        const ab = await blob.arrayBuffer();
        if (myGen !== gen) return true;
        const audioBuf = await c.decodeAudioData(ab.slice(0));
        if (myGen !== gen) return true;
        const src = c.createBufferSource();
        src.buffer = audioBuf;
        const r = Math.max(0.65, Math.min(1.5, Number(rate) || 1.0));
        src.playbackRate.value = r;
        src.connect(c.destination);
        const now = c.currentTime;
        const startAt = nextAt > now + 0.015 ? nextAt : now + preRollSec;
        const dur = audioBuf.duration / r;
        nextAt = startAt + dur;
        activeSources.push(src);
        const startDelayMs = Math.max(0, Math.round((startAt - now) * 1000));
        if (cbs.onStart) {
          setTimeout(() => { if (myGen === gen) { try { cbs.onStart(); } catch (_) {} } }, startDelayMs);
        }
        src.onended = () => {
          activeSources = activeSources.filter((s) => s !== src);
          if (myGen === gen && cbs.onEnd) { try { cbs.onEnd(); } catch (_) {} }
        };
        src.start(startAt);
        return true;
      } catch (_) {
        return false;
      }
    }

    function stop() {
      gen += 1;
      nextAt = 0;
      const list = activeSources.slice();
      activeSources = [];
      for (const s of list) {
        try { s.onended = null; s.stop(); s.disconnect(); } catch (_) {}
      }
    }

    function pause() {
      if (ctx && ctx.state === "running") { try { ctx.suspend(); } catch (_) {} }
    }

    function resume() {
      if (ctx && ctx.state === "suspended") { try { ctx.resume(); } catch (_) {} }
    }

    return { enqueueBlob, stop, pause, resume, preRollMs: Math.round(preRollSec * 1000) };
  }

  global.BazFatimanOnnx = {
    MODEL_ID: "jsbeaudry/Fatiman-TTS-v2-onnx",
    FULL_SERVER_MODEL_ID: "jsbeaudry/Fatiman-TTS-v2",
    ALLOWED_VOICES,
    HF_BASE,
    checkStatus,
    getCachedVoices,
    downloadModel,
    downloadVoiceOnly,
    downloadAllVoices,
    preload,
    clearCache,
    normalizeText: normalizeForOfflineTTS,
    synthesizeWav,
    createAudioScheduler,
  };
})(typeof window !== "undefined" ? window : globalThis);
