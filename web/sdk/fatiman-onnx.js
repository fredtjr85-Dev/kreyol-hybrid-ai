/**
 * BAZ — On-Device Haitian Creole TTS (`jsbeaudry/Fatiman-TTS-v2-onnx`)
 *
 * Zero-server, zero-cost, 100% offline-capable 24 kHz Haitian Creole speech
 * powered by ONNX Runtime Web + Cache API persistence.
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

  function _buildUnigramVocab(tokenizerJson) {
    const pieces = tokenizerJson?.model?.vocab || [];
    const map = new Map();
    for (let i = 0; i < pieces.length; i++) {
      const entry = pieces[i];
      const tok = Array.isArray(entry) ? entry[0] : entry;
      const score = Array.isArray(entry) ? Number(entry[1] || 0) : 0;
      if (typeof tok === "string") map.set(tok, { id: i, score });
    }
    return { map, unkId: 0, maxLen: 24 };
  }

  function _encodeText(text, vocab) {
    // SentencePiece-style whitespace normalization (▁ prefix)
    const normalized = (" " + String(text || "").trim().replace(/\s+/g, " ")).replace(/ /g, "\u2581");
    const chars = Array.from(normalized);
    const n = chars.length;
    const dp = new Array(n + 1).fill(-1e18);
    const back = new Array(n + 1).fill(0);
    const ids = new Array(n + 1).fill(vocab.unkId);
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
            ids[j + 1] = info.id;
          }
        }
      }
      // Fallback single char
      if (dp[i + 1] <= -1e17) {
        dp[i + 1] = dp[i] - 20;
        back[i + 1] = i;
        ids[i + 1] = vocab.unkId;
      }
    }

    const out = [];
    let pos = n;
    while (pos > 0) {
      out.push(ids[pos]);
      pos = back[pos];
    }
    return out.reverse();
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
      const ort = await _ensureOrt();
      const cache = await _openCache();
      if (onStatus) onStatus("Ap chaje modèl Kreyòl la...");

      const [bundleBuf, tokBuf, bosBuf, tcBuf, lmBuf, fhBuf, mimiBuf] = await Promise.all([
        _fetchAndCache(cache, "bundle.json"),
        _fetchAndCache(cache, "tokenizer.json"),
        _fetchAndCache(cache, "bos_before_voice.f32"),
        _fetchAndCache(cache, "text_conditioner_int8.onnx"),
        _fetchAndCache(cache, "flow_lm_main_kv_q4.onnx"),
        _fetchAndCache(cache, "flow_lm_flow_int8.onnx"),
        _fetchAndCache(cache, "mimi_decoder_int8.onnx"),
      ]);

      state.bundle = JSON.parse(new TextDecoder().decode(bundleBuf));
      state.tokenizerVocab = _buildUnigramVocab(JSON.parse(new TextDecoder().decode(tokBuf)));
      state.bosBeforeVoice = new Float32Array(bosBuf);

      const opts = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
      const [textCond, flowLm, flowHead, mimi] = await Promise.all([
        ort.InferenceSession.create(tcBuf, opts),
        ort.InferenceSession.create(lmBuf, opts),
        ort.InferenceSession.create(fhBuf, opts),
        ort.InferenceSession.create(mimiBuf, opts),
      ]);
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
    const tokenIds = _encodeText(text, state.tokenizerVocab);
    const idsArr = BigInt64Array.from(tokenIds, (x) => BigInt(x));
    const tcOut = await sessions.textCond.run({
      input_ids: new ort.Tensor("int64", idsArr, [1, tokenIds.length]),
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
    synthesizeWav,
  };
})(typeof window !== "undefined" ? window : globalThis);
