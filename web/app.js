
/* BAZ __BAZ_VERSION__ localized errors: chosen UI language only */
window.__bazErr=function(key){var lang="ht";try{lang=localStorage.getItem("baz_lang")||document.getElementById("language-select")?.value||"ht"}catch(_){}
 var M={mic:{ht:"Mikwofòn pa disponib nan navigatè sa a. Ou ka chaje yon fichye .wav pito.",fr:"Le microphone n'est pas disponible dans ce navigateur. Vous pouvez charger un fichier .wav.",en:"Microphone is not available in this browser. You can upload a .wav file instead.",es:"El micrófono no está disponible en este navegador. Puedes subir un archivo .wav.","pt-BR":"O microfone não está disponível neste navegador. Você pode enviar um arquivo .wav."},
 offline:{ht:"Pa gen koneksyon. Mwen sove kesyon an sou aparèy la.",fr:"Pas de connexion. J'ai enregistré la question sur l'appareil.",en:"No connection. I saved your question on this device.",es:"Sin conexión. Guardé tu pregunta en este dispositivo.","pt-BR":"Sem conexão. Salvei sua pergunta neste aparelho."}};
 return (M[key]&&(M[key][lang]||M[key].ht))||key;};

(function () {
  "use strict";

  const SDK = window.KreyolHybridSDK;
  const DEFAULT_ORIGIN =
    (window.location.protocol.startsWith("http") && window.location.origin && window.location.origin !== "null")
      ? window.location.origin
      : "https://kreyol-hybrid-ai.fjtrealestate.workers.dev";

  const state = {
    apiUrl: DEFAULT_ORIGIN,
    isLive: false,
    health: null,
    messages: [],
    lastResult: null,
    busy: false,
    recording: false,
    audioCtx: null,
    stream: null,
    processor: null,
    pcmChunks: [],
    sampleRate: 16000,
    embed: {
      apiUrl: DEFAULT_ORIGIN,
      position: "inline",
      theme: "dark",
      mode: "cloud_first",
      title: "BAZ",
      launcherLabel: "Hey Baz",
      accent: "#0B4F6C",
      voice: true,
      autoplay: false,
      snippetKind: "webcomponent",
    },
  };

  // DOM References
  const $ = (id) => document.getElementById(id);
  const apiUrlInput = $("api-url-input");
  const pingBtn = $("ping-btn");
  const connPill = $("conn-pill");
  const connLabel = $("conn-label");
  const activeModelsLabel = $("active-models-label");
  const chatStream = $("chat-stream");
  const promptInput = $("prompt-input");
  const sendBtn = $("send-btn");
  const micBtn = $("mic-btn");
  const audioUploadInput = $("audio-upload-input");
  const routePreview = $("route-preview");
  const modeSelect = $("mode-select");
  const ttsToggle = $("tts-toggle");
  const autoplayToggle = $("autoplay-toggle");
  const demoFallbackToggle = $("demo-fallback-toggle");

  const APP_VERSION = "__BAZ_VERSION__";
  const APP_VERSION_CODE = __BAZ_VERSION_CODE__;

  /**
   * Global VoiceController — hard-stops EVERY active audio path simultaneously
   * (in-flight TTS fetch, HTML5 <audio>, AndroidTTS native bridge, speechSynthesis)
   * and uses playbackToken to discard stale async fetches after Stop / barge-in.
   */
  class VoiceController {
    constructor() {
      this.activeAudio = null;
      this.activeAbort = null;
      this.androidTimer = null;
      this.playbackToken = 0;
      this.activeObjectUrl = null;
    }

    stopAll() {
      this.playbackToken += 1;
      if (this.activeAbort) {
        try { this.activeAbort.abort(); } catch (_) {}
        this.activeAbort = null;
      }
      if (this.androidTimer) {
        clearTimeout(this.androidTimer);
        this.androidTimer = null;
      }
      if (this.activeAudio) {
        try {
          this.activeAudio.onended = null;
          this.activeAudio.onerror = null;
          this.activeAudio.pause();
          this.activeAudio.currentTime = 0;
          this.activeAudio.src = "";
        } catch (_) {}
        this.activeAudio = null;
      }
      if (this.activeObjectUrl) {
        try { URL.revokeObjectURL(this.activeObjectUrl); } catch (_) {}
        this.activeObjectUrl = null;
      }
      try {
        document.querySelectorAll("#chat-stream audio").forEach((a) => {
          a.pause();
          a.currentTime = 0;
        });
      } catch (_) {}
      try { window.__bazWebAudioScheduler && typeof window.__bazWebAudioScheduler.stop === "function" && window.__bazWebAudioScheduler.stop(); } catch (_) {}
      try { window.NativeBridge && typeof window.NativeBridge.stop === "function" && window.NativeBridge.stop(); } catch (_) {}
      try { window.AndroidTTS && typeof window.AndroidTTS.stop === "function" && window.AndroidTTS.stop(); } catch (_) {}
      try { if (SDK && typeof SDK.stopBrowserSpeech === "function") SDK.stopBrowserSpeech(); } catch (_) {}
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (_) {}
      try {
        document.querySelectorAll(".speak-btn").forEach((b) => { b.textContent = "🔊"; b.dataset.playing = "false"; });
      } catch (_) {}
      const stopBtn = document.getElementById("stop-voice-btn");
      if (stopBtn) stopBtn.hidden = true;
    }

    registerAudio(audio, objectUrl) {
      this.activeAudio = audio;
      this.activeObjectUrl = objectUrl || null;
      const stopBtn = document.getElementById("stop-voice-btn");
      if (stopBtn) stopBtn.hidden = false;
    }

    markSpeakingUi(active) {
      const stopBtn = document.getElementById("stop-voice-btn");
      if (stopBtn) stopBtn.hidden = !active;
    }
  }

  const voiceController = new VoiceController();
  window.bazVoiceController = voiceController;

  /* ===== 2.0.6 barge-in pause/resume (Fred: mic too sensitive, reading
     must resume at the SAME sentence, never restart) =====
     Playback is sentence-queued: _playback.idx is the sentence being
     spoken. Pause-for-listen stops audio but KEEPS the session+idx;
     no new instruction -> resume re-speaks only that sentence onward.
     A new instruction moves the session to _pausedPlayback (survives the
     answer's own playback) and offers a Kontinye chip + voice command. */
  let _playback = null;        // active speaking session
  let _pausedPlayback = null;  // interrupted session awaiting resume
  function _splitSentences(text) {
    const raw = String(text || "").trim();
    if (!raw) return [];
    let parts = raw.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const p of parts) {
      if (p.length > 260) { // long sentence: split on clause breaks
        let buf = "";
        for (const seg of p.split(/(?<=[,;:])\s+/)) {
          if ((buf + " " + seg).length > 240 && buf) { out.push(buf.trim()); buf = seg; }
          else buf = buf ? buf + " " + seg : seg;
        }
        if (buf.trim()) out.push(buf.trim());
      } else if (out.length && out[out.length - 1].length < 45 && (out[out.length - 1] + " " + p).length <= 110) {
        out[out.length - 1] += " " + p; // merge short fragments, keep prosody
      } else out.push(p);
    }
    return out.length ? out : [raw];
  }
  window.__bazPlaybackState = () => {
    const s = _playback || _pausedPlayback;
    return s ? { idx: s.idx, total: s.sentences.length, speaking: Boolean(s.speaking),
                 paused: Boolean(s.paused), owner: (s.owner != null ? s.owner : null),
                 sentence: s.sentences[s.idx] || "" } : null;
  };
  window.__bazPausePlaybackForListen = (reason) => {
    if (!_playback || !_playback.speaking || _playback.paused) return false;
    _playback.paused = true; _playback.speaking = false;
    _playback.pauseReason = reason || "listen"; _playback.pausedAt = Date.now();
    _pausedPlayback = _playback; _playback = null;
    voiceController.stopAll();
    console.log(`BAZ_BARGE paused reason=${_pausedPlayback.pauseReason} sentence=${_pausedPlayback.idx + 1}/${_pausedPlayback.sentences.length}`);
    if (window.__setBazState) window.__setBazState("listening", "M ap koute w...");
    return true;
  };
  function _hideResumeChip() { const c = document.getElementById("baz-resume-chip"); if (c) c.remove(); }
  window.__bazResumePlayback = () => {
    const s = _pausedPlayback;
    if (!s || s.idx >= s.sentences.length) { _pausedPlayback = null; _hideResumeChip(); return false; }
    _pausedPlayback = null; _hideResumeChip();
    s.paused = false; _playback = s;
    console.log(`BAZ_BARGE resume sentence=${s.idx + 1}/${s.sentences.length}`);
    setTimeout(() => speakBazText(s.sentences[s.idx], { ...(s.callbacks || {}), _session: s }), 220);
    return true;
  };
  window.__bazClearPlayback = () => { _playback = null; _pausedPlayback = null; _hideResumeChip(); };
  window.__bazOfferResume = () => {
    if (!_pausedPlayback || document.getElementById("baz-resume-chip")) return;
    const chip = document.createElement("button");
    chip.id = "baz-resume-chip"; chip.type = "button";
    chip.textContent = "▶ Kontinye li kote m te ye a";
    chip.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:96px;z-index:60;" +
      "padding:10px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.25);" +
      "background:rgba(20,24,40,.82);color:#fff;backdrop-filter:blur(10px);font-weight:700;box-shadow:0 8px 24px rgba(0,0,0,.35)";
    chip.addEventListener("click", () => { voiceController.stopAll(); window.__bazResumePlayback(); });
    const x = document.createElement("span"); x.textContent = "  ✕"; x.title = "Pa kontinye";
    x.addEventListener("click", (e) => { e.stopPropagation(); window.__bazClearPlayback(); });
    chip.appendChild(x); document.body.appendChild(chip);
  };
  /* 269 spec1: one toggle for every play/pause surface. Pause keeps the
     session+sentence; resume re-speaks that sentence onward, never restart.
     Streaming pipeline (if live) pauses/resumes its queue the same way. */
  window.__bazTogglePlayback = (owner) => {
    const pipe = window.__baz269Pipeline;
    if (pipe && window.__baz269PipelineOwner === owner && pipe.state && !pipe.state().cancelled) {
      if (pipe.state().paused) return pipe.resume() ? "resumed" : "noop";
      return pipe.pause() ? "paused" : "noop";
    }
    if (_playback && _playback.speaking && (owner == null || _playback.owner === owner)) {
      if (window.__bazPausePlaybackForListen("user-pause")) { window.__bazOfferResume(); return "paused"; }
    }
    if (_pausedPlayback && (owner == null || _pausedPlayback.owner === owner)) {
      return window.__bazResumePlayback() ? "resumed" : "noop";
    }
    return "idle";
  };
  let activeChatAbort = null;

  function scrollChatIfNearBottom(force = false) {
    if (!chatStream) return;
    const dist = chatStream.scrollHeight - chatStream.scrollTop - chatStream.clientHeight;
    if (force || dist < 140) {
      chatStream.scrollTop = chatStream.scrollHeight;
    }
  }

  function setSendBusy(busy) {
    state.busy = busy;
    // Keep Send enabled so user can interrupt/barge-in with a new prompt at any time
    sendBtn.disabled = false;
    const label = sendBtn.querySelector("span");
    if (label) label.textContent = busy ? "..." : "Voye";
  }

  function hasServerTTS() {
    if (!state.isLive || !state.health) return false;
    if (typeof state.health.server_tts === "boolean") return state.health.server_tts;
    return Boolean(state.health.models && state.health.models.tts_local);
  }

  function autoResizeInput() {
    promptInput.style.height = "auto";
    promptInput.style.height = `${Math.min(promptInput.scrollHeight, 140)}px`;
  }

  // Top-level view switching
  const tabStudio = $("tab-studio");
  const tabConnectors = $("tab-connectors");
  const tabEmbed = $("tab-embed");
  const viewStudio = $("view-studio");
  const viewConnectors = $("view-connectors");
  const viewEmbed = $("view-embed");

  function switchView(target) {
    const isStudio = target === "studio";
    const isConn = target === "connectors";
    const isEmbed = target === "embed";
    tabStudio.setAttribute("aria-selected", String(isStudio));
    if (tabConnectors) tabConnectors.setAttribute("aria-selected", String(isConn));
    tabEmbed.setAttribute("aria-selected", String(isEmbed));
    viewStudio.hidden = !isStudio;
    if (viewConnectors) viewConnectors.hidden = !isConn;
    viewEmbed.hidden = !isEmbed;
    const saveBarEl = $("settings-save-bar");
    if (saveBarEl) saveBarEl.hidden = !(isStudio || isEmbed);
    if (isEmbed) {
      renderEmbedPreview();
      renderEmbedCode();
    } else {
      const floating = document.getElementById("floating-preview-widget");
      if (floating) floating.remove();
    }
    if (isConn && typeof renderConnectorsUI === "function") {
      renderConnectorsUI();
    }
  }

  tabStudio.addEventListener("click", () => switchView("studio"));
  if (tabConnectors) tabConnectors.addEventListener("click", () => switchView("connectors"));
  tabEmbed.addEventListener("click", () => switchView("embed"));

  // Health Check (works safely for BOTH Cloudflare Workers and FastAPI backends)
  let _pingRetryTimer = null;
  let _pingRetryStep = 0;
  const _PING_BACKOFFS = [2500, 6000, 15000];

  function markLiveOnline(data) {
    if (_pingRetryTimer) {
      clearTimeout(_pingRetryTimer);
      _pingRetryTimer = null;
    }
    _pingRetryStep = 0;
    const wasOffline = !state.isLive;
    state.isLive = true;
    if (data) state.health = data;
    if (connPill) connPill.dataset.state = "live";
    if (connLabel) connLabel.textContent = "Pale ak Baz ou.";
    try {
      const ob = document.getElementById("baz-offline-banner");
      if (ob) ob.remove();
    } catch (_) {}
    if (wasOffline && !data) {
      setTimeout(() => pingServer(true), 200);
    }
  }
  window.__bazMarkLive = markLiveOnline;

  async function pingServer(resetBackoff) {
    if (resetBackoff) {
      if (_pingRetryTimer) { clearTimeout(_pingRetryTimer); _pingRetryTimer = null; }
      _pingRetryStep = 0;
    }
    let rawUrl = (apiUrlInput && apiUrlInput.value ? apiUrlInput.value : "").trim().replace(/\/+$/, "");
    const isLocalHost = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || "");
    if (!rawUrl || (!isLocalHost && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawUrl))) {
      rawUrl = DEFAULT_ORIGIN;
      if (apiUrlInput) apiUrlInput.value = rawUrl;
    }
    state.apiUrl = rawUrl;
    if (connLabel && !state.isLive) connLabel.textContent = "Ap konekte...";
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), 7000);
    try {
      const res = await fetch(`${state.apiUrl}/health`, {
        method: "GET",
        cache: "no-store",
        signal: ac.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      markLiveOnline(data);
      const m = data.models || {};
      const parts = [];
      if (m.llm_local_gguf) parts.push(`Local: ${String(m.llm_local_gguf).split("/").pop()}`);
      if (m.llm_groq) parts.push(`Groq: ${String(m.llm_groq).split("/").pop()}`);
      else if (m.llm_cloud) parts.push(`Cloud: ${m.llm_cloud}`);
      if (m.asr_cloud) parts.push(`ASR: ${m.asr_cloud}`);
      activeModelsLabel && (activeModelsLabel.textContent = parts.join(" · ") || "BAZ konekte");
    } catch (_) {
      state.isLive = false;
      state.health = null;
      if (connPill) connPill.dataset.state = "demo";
      if (connLabel) connLabel.textContent = "Mòd lokal";
      if (activeModelsLabel) activeModelsLabel.textContent = "API pa reponn — mòd lokal aktif";
      if (navigator.onLine !== false && !_pingRetryTimer) {
        const delay = _PING_BACKOFFS[Math.min(_pingRetryStep, _PING_BACKOFFS.length - 1)];
        _pingRetryStep += 1;
        _pingRetryTimer = setTimeout(() => {
          _pingRetryTimer = null;
          if (!state.isLive && navigator.onLine !== false) pingServer(false);
        }, delay);
      }
    } finally {
      clearTimeout(to);
    }
    updateRoutePreview();
  }
  window.__bazPingServer = pingServer;

  pingBtn.addEventListener("click", () => pingServer(true));
  apiUrlInput.addEventListener("change", () => pingServer(true));

  // Route Prediction Preview (optional if hidden/removed)
  function updateRoutePreview() {
    if (!routePreview) return;
    const mode = modeSelect.value;
    const text = promptInput.value;
    const pred = SDK.predictRoute(text, mode);
    if (pred.backend === "cloud" && state.isLive && state.health && !state.health.cloud_available) {
      routePreview.dataset.target = "local";
      routePreview.textContent = "Route: local (missing_cloud_api_key)";
      return;
    }
    routePreview.dataset.target = pred.backend;
    routePreview.textContent = `Route: ${pred.backend} (${pred.reason})`;
  }

  promptInput.addEventListener("input", updateRoutePreview);
  modeSelect.addEventListener("change", updateRoutePreview);

  // IPN quick insert buttons (if present)
  document.querySelectorAll(".ipn-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const insert = btn.dataset.insert;
      const start = promptInput.selectionStart ?? promptInput.value.length;
      const end = promptInput.selectionEnd ?? promptInput.value.length;
      promptInput.value =
        promptInput.value.slice(0, start) + insert + promptInput.value.slice(end);
      promptInput.focus();
      promptInput.setSelectionRange(start + insert.length, start + insert.length);
      updateRoutePreview();
    });
  });

  // Inspector subtabs (if present)
  const inspTabNorm = $("insp-tab-norm");
  const inspTabJson = $("insp-tab-json");
  const inspPanelNorm = $("insp-panel-norm");
  const inspPanelJson = $("insp-panel-json");

  if (inspTabNorm && inspTabJson && inspPanelNorm && inspPanelJson) {
    inspTabNorm.addEventListener("click", () => {
      inspTabNorm.setAttribute("aria-selected", "true");
      inspTabJson.setAttribute("aria-selected", "false");
      inspPanelNorm.hidden = false;
      inspPanelJson.hidden = true;
    });

    inspTabJson.addEventListener("click", () => {
      inspTabNorm.setAttribute("aria-selected", "false");
      inspTabJson.setAttribute("aria-selected", "true");
      inspPanelNorm.hidden = true;
      inspPanelJson.hidden = false;
    });
  }

  function updateInspector(result) {
    if (!result) return;
    state.lastResult = result;
    const d = $("insp-display");
    const t = $("insp-tts");
    const j = $("insp-json");
    if (d) d.textContent = result.response || "—";
    if (t) t.textContent = result.tts_text || "—";
    if (j) j.textContent = JSON.stringify(result, null, 2);
  }

  let __bazWakeLock=null;
  async function bazWakeLock(on){try{if(on&&navigator.wakeLock&&!__bazWakeLock){__bazWakeLock=await navigator.wakeLock.request("screen");__bazWakeLock.addEventListener("release",()=>__bazWakeLock=null);}else if(!on&&__bazWakeLock){await __bazWakeLock.release();__bazWakeLock=null;}}catch(e){}}
  window.__bazWakeLock=bazWakeLock;
  document.addEventListener("click",e=>{const b=e.target.closest("[data-cap]");if(b&&typeof submitText==="function")submitText(b.dataset.cap);});
  // Render Chat Messages
  function renderChat() {
    if (window.__bazEditingPrompt) return; // 269: never wipe an open edit box
    if (state.messages.length === 0) {
      const greeting = typeof window.__bazGreeting === "function"
        ? window.__bazGreeting()
        : "Wi, m la. Kisa w bezwen?";
      chatStream.innerHTML = `
        <div class="empty-state">
          <div class="empty-hero">
            <h2 id="baz-empty-greeting"></h2>
            <p>Pale, ekri, oswa voye yon foto an Kreyòl Ayisyen.</p>
          </div>

          <div class="baz-cap-carousel" role="region" aria-label="Sa BAZ ka fè" tabindex="0">
            <button type="button" data-cap="Ki nouvèl sou Ayiti jodi a?">Nouvèl sou Ayiti</button>
            <button type="button" data-cap="Ki meteyo jodi a?">Meteyo</button>
            <button type="button" data-cap="Ki eskò espò yo?">Espò</button>
            <button type="button" data-cap="Fè rechèch pwofon sou istwa Ayiti">Rechèch pwofon</button>
            <button type="button" data-cap="Ede m ak devwa m etap pa etap">Devwa</button>
            <button type="button" data-cap="Ban m yon blag an Kreyòl">Blag</button>
            <button type="button" data-cap="Kòmanse yon quiz sou Ayiti">Quiz</button>
          </div>
          <div class="baz-bento" role="group" aria-label="Aksyon rapid">
            <button type="button" class="baz-bento-card baz-bento-primary" data-bento="talk">
              <span class="baz-bento-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </span>
              <span>
                <strong>Eksplore</strong>
                <small>Bagay Nèf, nouvèl, espò, meteyo ak rechèch an Kreyòl.</small>
              </span>
              <span class="baz-bento-cta">Kòmanse</span>
            </button>

            <div class="baz-bento-stack">
              <button type="button" class="baz-bento-card" data-bento="news">
                <span class="baz-bento-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
                    <path d="M18 14h-8M15 18h-5M10 6h8v4h-8V6Z" />
                  </svg>
                </span>
                <span>
                  <strong>Nouvèl Jodi a</strong>
                  <small>Ayiti, dyaspora &amp; monn nan</small>
                </span>
              </button>

              <button type="button" class="baz-bento-card" data-bento="photo">
                <span class="baz-bento-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="9" cy="9" r="2" />
                    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                  </svg>
                </span>
                <span>
                  <strong>Chèche ak Foto</strong>
                  <small>Analize imaj, PDF, oswa son</small>
                </span>
              </button>
            </div>
          </div>

          <div class="baz-topic-section">
            <span class="baz-section-label">Sijè rapid</span>
            <div class="starter-chips">
              <button type="button" class="starter-chip" data-prompt="Ki nouvèl jodi a Ayiti?">📰 Nouvèl sou Ayiti</button>
              <button type="button" class="starter-chip" data-prompt="Ki lè ak ki dat li ye kounye a?">🕒 Ki lè li ye?</button>
              <button type="button" class="starter-chip" data-prompt="Kiyès ou ye?">✨ Kiyès ou ye?</button>
              <button type="button" class="starter-chip" data-prompt="Di m yon ti blag kreyòl.">😄 Yon ti blag</button>
            </div>
          </div>
        </div>
      `;
      const greetEl = $("baz-empty-greeting");
      if (greetEl) greetEl.textContent = greeting;
      chatStream.querySelectorAll(".starter-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          const p = chip.getAttribute("data-prompt");
          if (p) submitText(p);
        });
      });
      chatStream.querySelectorAll("[data-bento]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const action = btn.getAttribute("data-bento");
          if (action === "talk" && promptInput) {
            promptInput.focus();
          } else if (action === "news") {
            submitText("Ki nouvèl jodi a Ayiti?");
          } else if (action === "photo") {
            const fileEl = $("file-upload-input");
            if (fileEl) fileEl.click();
          }
        });
      });
      return;
    }

    chatStream.innerHTML = "";
    state.messages.forEach((msg, msgIdx) => {
      const el = document.createElement("div");
      el.className = `msg msg-${msg.role}${msg.streaming ? " msg-streaming" : ""}`;
      el.setAttribute("data-msg-idx", String(msgIdx));

      const bubble = document.createElement("div");
      bubble.className = "msg-bubble";
      const validSources = (msg.role === "assistant" && Array.isArray(msg.sources))
        ? msg.sources.filter((s) => s && s.url && /^https?:\/\//i.test(s.url))
        : [];
      const cleanDisplayText = (raw) => {
        let t = String(raw || "");
        if (validSources.length > 0 && !msg.isReport) {
          // Strip raw URL clutter from body prose; verified links live inside the collapsible Sous (N) drawer
          t = t.replace(/\s*\(https?:\/\/[^)\s]+\)/gi, "")
               .replace(/(^|\s)https?:\/\/\S+/gi, "$1")
               .replace(/\n{3,}/g, "\n\n")
               .trim();
        }
        return t;
      };
      if (msg.role === "assistant" && window.BazExportConnectors) {
        const displayBody = cleanDisplayText(msg.content);
        const parts = displayBody.split(/\[\[\s*PAGE_BREAK\s*\]\]/i).filter((p) => p.trim());
        if (parts.length > 1) {
          bubble.innerHTML = parts
            .map((p, idx) => `<div class="report-page"><span class="report-page-badge">Paj ${idx + 1} / ${parts.length}</span>${window.BazExportConnectors.formatMarkdownToHtml(p.trim())}</div>`)
            .join('<hr class="report-page-break" />');
        } else {
          bubble.innerHTML = window.BazExportConnectors.formatMarkdownToHtml(displayBody);
        }
      } else {
        bubble.textContent = msg.content;
      }
      el.appendChild(bubble);

      if (msg.role === "user") { // 269 spec3: edit prompt in place
        const uActions = document.createElement("div");
        uActions.className = "msg-actions";
        const editBtn = document.createElement("button");
        editBtn.type = "button"; editBtn.className = "action-chip";
        editBtn.textContent = "Modifye"; editBtn.title = "Modifye kesyon an epi revoye l";
        editBtn.addEventListener("click", () => {
          window.__bazEditingPrompt = true;
          const ta = document.createElement("textarea");
          ta.className = "baz269-edit"; ta.value = msg.content; ta.rows = 3;
          ta.style.cssText = "width:100%;box-sizing:border-box";
          const row = document.createElement("div"); row.className = "msg-actions";
          const save = document.createElement("button");
          save.type = "button"; save.className = "action-chip"; save.textContent = "Voye modifye";
          const cancel = document.createElement("button");
          cancel.type = "button"; cancel.className = "action-chip"; cancel.textContent = "Anile";
          const closeEdit = () => { window.__bazEditingPrompt = false; renderChat(); };
          cancel.addEventListener("click", closeEdit);
          save.addEventListener("click", () => {
            const next = ta.value.trim(); if (!next) return;
            window.__bazEditingPrompt = false;
            window.__bazEditPromptInPlace(msgIdx, next);
          });
          row.appendChild(save); row.appendChild(cancel);
          bubble.textContent = ""; bubble.appendChild(ta); bubble.appendChild(row);
          ta.focus();
        });
        uActions.appendChild(editBtn);
        el.appendChild(uActions);
      }

      if (msg.role === "assistant" && validSources.length > 0) {
        const maxPills = msg.expandedSearch ? 15 : 8;
        const shownSources = validSources.slice(0, maxPills);
        const wrap = document.createElement("div");
        wrap.className = "baz-src-collapse";
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "baz-src-toggle";
        toggle.setAttribute("aria-expanded", "false");
        toggle.innerHTML = `<span>Sous (${shownSources.length})</span><span class="baz-src-chev" aria-hidden="true">▾</span>`;
        const drawer = document.createElement("div");
        drawer.className = "baz-src-drawer";
        drawer.hidden = true;
        shownSources.forEach((src, sIdx) => {
          const cleanHref = typeof window.__bazCleanUrl === "function" ? (window.__bazCleanUrl(src.url) || src.url) : src.url;
          let domain = src.source || "";
          if (!domain) {
            try { domain = new URL(cleanHref).hostname.replace(/^www\./, ""); } catch (_) { domain = "Sous"; }
          }
          const a = document.createElement("a");
          a.className = "baz-src-row";
          a.href = cleanHref;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.addEventListener("click", (ev) => {
            if (window.__baz258 && typeof window.__baz258.openMediaFrame === "function"
                && !(window.__bazExternalOnly && window.__bazExternalOnly(cleanHref))) {
              ev.preventDefault();
              window.__baz258.openMediaFrame({
                title: String(src.title || domain).slice(0, 120),
                url: cleanHref,
                src: domain,
                text: src.snippet || "",
                summary: src.snippet || "",
              });
            }
          });
          const num = document.createElement("span");
          num.className = "baz-src-num";
          num.textContent = String(sIdx + 1);
          const info = document.createElement("span");
          info.className = "baz-src-info";
          const titleEl = document.createElement("strong");
          titleEl.textContent = String(src.title || domain).slice(0, 110);
          const domEl = document.createElement("span");
          domEl.className = "baz-src-dom";
          domEl.textContent = domain + " ↗";
          info.appendChild(titleEl);
          info.appendChild(domEl);
          a.appendChild(num);
          a.appendChild(info);
          drawer.appendChild(a);
        });
        toggle.addEventListener("click", () => {
          const open = drawer.hidden;
          drawer.hidden = !open;
          toggle.setAttribute("aria-expanded", String(open));
        });
        wrap.appendChild(toggle);
        wrap.appendChild(drawer);
        el.appendChild(wrap);
      }

      if (msg.role === "assistant") {
        const actions = document.createElement("div");
        actions.className = "msg-actions";
        if (msg.fullAudioUrl) {
          const audio = document.createElement("audio");
          audio.className = "msg-audio";
          audio.controls = true;
          audio.src = msg.fullAudioUrl;
          audio.onplay = () => {
            voiceController.registerAudio(audio, null);
            window.__setBazState && window.__setBazState("speaking", "");
          };
          audio.onended = () => {
            voiceController.markSpeakingUi(false);
            window.__setBazState && window.__setBazState("idle", "");
          };
          audio.onpause = () => {
            voiceController.markSpeakingUi(false);
            window.__setBazState && window.__setBazState("idle", "");
          };
          actions.appendChild(audio);
        }

        const speakBtn = document.createElement("button");
        speakBtn.type = "button";
        speakBtn.className = "speak-btn";
        speakBtn.setAttribute("aria-label", "Koute / Poz / Kontinye");
        speakBtn.title = "Koute / Poz / Kontinye kote l te ye a";
        const _svgSpk = '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/></svg>';
        const _svgPause = '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
        const _pb = window.__bazPlaybackState ? window.__bazPlaybackState() : null;
        const _mine = _pb && _pb.owner === msgIdx;
        speakBtn.innerHTML = (_mine && _pb.speaking && !_pb.paused) ? _svgPause : _svgSpk;
        speakBtn.dataset.playing = (_mine && _pb.speaking && !_pb.paused) ? "true" : "false";
        speakBtn.addEventListener("click", async () => {
          // 269 spec1: pause/resume in place first (pipeline or session or audio)
          const audioEl0 = el.querySelector("audio");
          if (msg.fullAudioUrl && audioEl0 && !audioEl0.paused) {
            audioEl0.pause(); // currentTime kept: resume continues here
            speakBtn.dataset.playing = "false"; speakBtn.innerHTML = _svgSpk;
            return;
          }
          const toggled = window.__bazTogglePlayback ? window.__bazTogglePlayback(msgIdx) : "idle";
          if (toggled === "paused") { speakBtn.dataset.playing = "false"; speakBtn.innerHTML = _svgSpk; return; }
          if (toggled === "resumed") { speakBtn.dataset.playing = "true"; speakBtn.innerHTML = _svgPause; return; }
          voiceController.stopAll();
          if (msg.fullAudioUrl) {
            const audioEl = el.querySelector("audio");
            if (audioEl) {
              if (audioEl.ended || audioEl.currentTime >= (audioEl.duration || 0) - 0.1) audioEl.currentTime = 0;
              speakBtn.dataset.playing = "true"; speakBtn.innerHTML = _svgPause;
              audioEl.onpause = () => { speakBtn.dataset.playing = "false"; speakBtn.innerHTML = _svgSpk; };
              audioEl.onended = () => { speakBtn.dataset.playing = "false"; speakBtn.innerHTML = _svgSpk; };
              audioEl.play().catch(() => {});
              return;
            }
          }
          const ttsText = (msg.rawResult && msg.rawResult.tts_text) || SDK.stripMarkdownForTTS(msg.content);
          speakBtn.dataset.playing = "true"; speakBtn.innerHTML = _svgPause;
          voiceController.markSpeakingUi(true);
          const _reset = () => { speakBtn.dataset.playing = "false"; speakBtn.innerHTML = _svgSpk; voiceController.markSpeakingUi(false); };
          speakBazText(ttsText, { owner: msgIdx, onEnd: _reset, onError: _reset });
        });
        actions.appendChild(speakBtn);

        if (window.BazExportConnectors) {
          const copyBtn = document.createElement("button");
          copyBtn.type = "button";
          copyBtn.className = "action-chip";
          copyBtn.textContent = "📋";
          copyBtn.title = "Kopye";
          copyBtn.addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(msg.content); copyBtn.textContent = "✓"; } catch (_) {}
            setTimeout(() => { copyBtn.textContent = "📋"; }, 1200);
          });
          actions.appendChild(copyBtn);

          const formatWithSources = (text) => {
            if (!Array.isArray(msg.sources) || !msg.sources.length) return text;
            if (/##\s*(sous|sources|referans)/i.test(text)) return text;
            const list = msg.sources
              .filter((s) => s && s.url && /^https?:\/\//i.test(s.url))
              .map((s, i) => `${i + 1}. [${s.title || s.url}](${s.url})`)
              .join("\n");
            return list ? `${text}\n\n---\n## Sous & Referans\n${list}` : text;
          };
          const exportContent = formatWithSources(msg.content);
          const docTitle = (msg.content.match(/^#{1,2}\s+(.+)$/m) || [])[1] || "BAZ Atik / Rapò";

          if (msg.isReport || /^#{1,2}\s+/m.test(msg.content)) {
            el.classList.add("msg-report");
          }

          const docBtn = document.createElement("button");
          docBtn.type = "button";
          docBtn.className = "action-chip";
          docBtn.textContent = "Word";
          docBtn.title = "Ekspòte Word (.doc)";
          docBtn.addEventListener("click", () => window.BazExportConnectors.exportDoc(docTitle, exportContent));
          actions.appendChild(docBtn);

          const pdfBtn = document.createElement("button");
          pdfBtn.type = "button";
          pdfBtn.className = "action-chip";
          pdfBtn.textContent = "PDF / Enprime";
          pdfBtn.title = "Ekspòte PDF / Enprime";
          pdfBtn.addEventListener("click", () => window.BazExportConnectors.exportPdf(docTitle, exportContent));
          actions.appendChild(pdfBtn);

          const mdBtn = document.createElement("button");
          mdBtn.type = "button";
          mdBtn.className = "action-chip";
          mdBtn.textContent = "MD";
          mdBtn.title = "Ekspòte Markdown (.md)";
          mdBtn.addEventListener("click", () => {
            if (typeof window.BazExportConnectors.exportMarkdown === "function") {
              window.BazExportConnectors.exportMarkdown(docTitle, exportContent);
            }
          });
          actions.appendChild(mdBtn);

          const shareBtn = document.createElement("button");
          shareBtn.type = "button";
          shareBtn.className = "action-chip";
          shareBtn.textContent = "📤 Pataje";
          shareBtn.title = "Pataje";
          shareBtn.addEventListener("click", async () => {
            if (window.AndroidSystem && typeof window.AndroidSystem.shareText === "function") {
              window.AndroidSystem.shareText(docTitle, exportContent);
              return;
            }
            if (navigator.share) {
              try {
                await navigator.share({ title: docTitle, text: exportContent });
                return;
              } catch (_) {}
            }
            try {
              await navigator.clipboard.writeText(exportContent);
              shareBtn.textContent = "✓ Kopye";
              setTimeout(() => { shareBtn.textContent = "📤 Pataje"; }, 1400);
            } catch (_) {}
          });
          actions.appendChild(shareBtn);

          const driveBtn = document.createElement("button");
          driveBtn.type = "button";
          driveBtn.className = "action-chip";
          driveBtn.textContent = "☁️ Drive";
          driveBtn.title = "Sove nan Google Drive";
          driveBtn.addEventListener("click", async () => {
            driveBtn.textContent = "⏳";
            try {
              const res = await window.BazExportConnectors.saveToGoogleDrive(docTitle, exportContent);
              driveBtn.textContent = res && res.url ? "✓ Docs" : "✓ Drive";
            } catch (_) {
              driveBtn.textContent = "Erè";
            }
            setTimeout(() => { driveBtn.textContent = "☁️ Drive"; }, 2000);
          });
          if (!msg.expandedSearch && msg.userText) {
            const expandBtn = document.createElement("button");
            expandBtn.type = "button";
            expandBtn.className = "action-chip";
            expandBtn.textContent = "🔍 Elaji rechèch";
            expandBtn.title = "Fè yon rechèch pi pwofon ak plis sous";
            expandBtn.addEventListener("click", () => {
              submitText(msg.userText, { expandSearch: true });
            });
            actions.appendChild(expandBtn);
          }

          actions.appendChild(driveBtn);
        }

        // 269 spec2: retry in place — same user bubble, assistant replaced
        const retryBtn = document.createElement("button");
        retryBtn.type = "button"; retryBtn.className = "action-chip";
        retryBtn.textContent = "Reeseye"; retryBtn.title = "Reeseye repons lan an plas";
        retryBtn.addEventListener("click", () => window.__bazRetryInPlace(msgIdx));
        actions.appendChild(retryBtn);
        if (msg.streamError) {
          const rawErr = String(msg.streamError || "");
          const lowErr = rawErr.toLowerCase();
          let htErr = "repons lan pa t fini";
          if (lowErr.includes("timeout") || lowErr.includes("timed out")) htErr = "koneksyon pran twòp tan";
          else if (lowErr.includes("network") || lowErr.includes("fetch") || lowErr.includes("offline")) htErr = "pwoblèm koneksyon rezo";
          else if (lowErr.includes("abort") || lowErr.includes("cancel")) htErr = "kanpe";
          else if (lowErr.includes("429") || lowErr.includes("rate")) htErr = "twòp demann, tann yon ti moman";
          else if (lowErr.includes("401") || lowErr.includes("403")) htErr = "aksè refize";
          else if (/5\d\d/.test(lowErr)) htErr = "sèvè a pa disponib";
          const errEl = document.createElement("span");
          errEl.className = "action-chip";
          errEl.textContent = htErr === "kanpe" ? "Kanpe" : ("Erè: " + htErr);
          actions.appendChild(errEl);
        }

        el.appendChild(actions);

        const isLastMsg = msg === state.messages[state.messages.length - 1];
        if (isLastMsg) {
          const chipsWrap = document.createElement("div");
          chipsWrap.className = "suggestion-chips";
          const seenChips = new Set();
          const addChip = (label, promptText, opts = {}) => {
            const key = String(promptText || label).trim().toLowerCase();
            if (!key || seenChips.has(key)) return;
            seenChips.add(key);
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "suggestion-chip";
            chip.textContent = label;
            chip.addEventListener("click", () => submitText(promptText, opts));
            chipsWrap.appendChild(chip);
          };
          if (Array.isArray(msg.suggestions)) {
            msg.suggestions.slice(0, 4).forEach((s) => {
              const txt = String(s || "").trim();
              if (txt) addChip(txt, txt);
            });
          }
          const topic = String(msg.userText || "").trim().slice(0, 90);
          if (topic && topic.length > 3) {
            addChip("Rechèch pwofon", `Fè rechèch pwofon sou ${topic}`, { expandSearch: true });
            if (!/sosyal|trending/i.test(topic)) {
              addChip("Sa moun ap di", `Sa moun ap di sou rezo sosyal yo sou ${topic}`);
            }
          }
          if (chipsWrap.children.length) el.appendChild(chipsWrap);
        }
      }
      chatStream.appendChild(el);
    });
    scrollChatIfNearBottom(true);
  }

  function simulateTurn(prompt) {
    return SDK.simulateReply(prompt, modeSelect.value);
  }

  const CACHE_KEY = "baz_reply_cache_v1";
  const CACHE_MAX = 50;

  function _cacheNormalize(text) {
    return String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function _cacheLoad() {
    try {
      return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
    } catch (_) {
      return {};
    }
  }

  function _cacheGet(prompt) {
    const key = _cacheNormalize(prompt);
    const entry = _cacheLoad()[key];
    if (entry && entry.t && Date.now() - entry.t > 24 * 3600e3) return null; // TTL reply 24h
    return entry && entry.response ? { ...entry, route_reason: `${entry.route_reason || "cloud"} · cached` } : null;
  }

  function _cacheSet(prompt, data) {
    if (!data || !data.response || data.fallback_triggered) return;
    const key = _cacheNormalize(prompt);
    if (!key) return;
    try {
      const store = _cacheLoad();
      delete store[key];
      store[key] = {
        user_text: data.user_text,
        response: data.response,
        tts_text: data.tts_text,
        backend: data.backend,
        badge: data.badge,
        route_reason: data.route_reason,
        fallback_triggered: false,
        t: Date.now(),
        audio_url: null,
        audio_base64: null,
        latency_ms: 0,
      };
      const keys = Object.keys(store);
      while (keys.length > CACHE_MAX) {
        delete store[keys.shift()];
      }
      localStorage.setItem(CACHE_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  function getDeviceClockString() {
    try {
      if (window.AndroidSystem && typeof window.AndroidSystem.getLocalDateTime === "function") {
        const v = String(window.AndroidSystem.getLocalDateTime() || "").trim();
        if (v) return v;
      }
    } catch (_) {}
    try {
      return new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }).format(new Date());
    } catch (_) {
      return new Date().toISOString();
    }
  }

  const LANGUAGE_KEY = "baz_language";
  function getUserLanguage() {
    try { return localStorage.getItem(LANGUAGE_KEY) || "ht"; } catch (_) { return "ht"; }
  }
  function getApproxLocationHint() {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      if (!tz) return "";
      const city = tz.split("/").pop().replace(/_/g, " ");
      return `${city} (${tz})`;
    } catch (_) {
      return "";
    }
  }

  // On-device User Memory (private in localStorage) — Baz learns user preferences over time
  const USER_MEMORY_KEY = "baz_user_memory_v1";
  function loadUserMemory() {
    try {
      const m = JSON.parse(localStorage.getItem(USER_MEMORY_KEY) || "{}");
      return {
        name: typeof m.name === "string" ? m.name : "",
        prefs: Array.isArray(m.prefs) ? m.prefs.slice(0, 12) : [],
        facts: Array.isArray(m.facts) ? m.facts.slice(0, 12) : [],
      };
    } catch (_) {
      return { name: "", prefs: [], facts: [] };
    }
  }
  function saveUserMemory(mem) {
    try { localStorage.setItem(USER_MEMORY_KEY, JSON.stringify(mem)); } catch (_) {}
  }
  function learnFromUserMessage(text) {
    const t = String(text || "").trim();
    if (!t || t.length < 4) return;
    const mem = loadUserMemory();
    let changed = false;
    const nameMatch = t.match(/\b(?:mwen\s+rele|m\s+rele|non\s+mwen\s+se|my\s+name\s+is|i['’]?m|je\s+m['’]appelle|me\s+llamo)\s+([A-ZÀ-Ÿa-zà-ÿ][a-zà-ÿ'-]{1,22})/i);
    if (nameMatch && !/^(la|an|yon|nan|pou|ak|nan|ap|pa)$/i.test(nameMatch[1])) {
      mem.name = nameMatch[1];
      changed = true;
    }
    const prefMatch = t.match(/\b(?:mwen\s+renmen|m\s+renmen|mwen\s+prefere|i\s+like|i\s+love|i\s+prefer|j['’]aime)\s+([^.!?\n]{3,42})/i);
    if (prefMatch) {
      const item = prefMatch[1].trim();
      if (item && !mem.prefs.includes(item)) {
        mem.prefs.unshift(item);
        mem.prefs = mem.prefs.slice(0, 12);
        changed = true;
      }
    }
    const locMatch = t.match(/\b(?:mwen\s+rete|m\s+rete|mwen\s+ap\s+viv|i\s+live\s+in|j['’]habite)\s+(?:nan\s+|a\s+|à\s+)?([^.!?\n]{2,36})/i);
    if (locMatch) {
      const fact = `Rete: ${locMatch[1].trim()}`;
      if (!mem.facts.includes(fact)) {
        mem.facts.unshift(fact);
        mem.facts = mem.facts.slice(0, 12);
        changed = true;
      }
    }
    if (changed) saveUserMemory(mem);
  }
  function buildUserMemorySummary() {
    const mem = loadUserMemory();
    const parts = [];
    if (mem.name) parts.push(`Non: ${mem.name}`);
    if (mem.facts.length) parts.push(mem.facts.slice(0, 4).join("; "));
    if (mem.prefs.length) parts.push(`Renmen: ${mem.prefs.slice(0, 5).join(", ")}`);
    return parts.join(" | ").slice(0, 800);
  }

  window.submitText = submitText;
  /* 269 spec2: retry replaces the assistant bubble in place; the user
     bubble and everything before it stay exactly where they were. */
  /* 269 spec9: main-turn SSE client. Tokens -> bubble, sentences -> TTS
     pipeline (pause/resume via __bazTogglePlayback, native prewarm of
     sentence N+1 while N plays, metrics persisted). */
  window.__bazStreamMainTurn = async (payload, signal, ownerIdx, onTokenText) => {
    const autoRead = localStorage.getItem("baz_auto_speak") !== "false";
    let pipe = null;
    if (autoRead && window.BazStreamTTS) {
      try {
        if (window.BazFatimanOnnx && typeof window.BazFatimanOnnx.preload === "function") {
          window.BazFatimanOnnx.preload(getFatimanVoice()).catch(() => {});
        }
      } catch (_) {}
      pipe = window.BazStreamTTS.createPipeline({
        preRollMs: 240,
        lookaheadDepth: 2,
        speak: (txt, cb) => speakBazText(txt, {
          owner: ownerIdx,
          lang: payload && payload.language,
          _streaming: true,
          onEnd: cb.onEnd,
          onError: cb.onError,
        }),
        prepare: (txt) => {
          try {
            if (window.NativeBridge && window.NativeBridge.prewarm) {
              window.NativeBridge.prewarm(txt, getFatimanVoice(), getSpeechRate(), getSpeechPitch());
            }
          } catch (_) {}
          return txt;
        },
        pauseCurrent: () => { window.__bazPausePlaybackForListen("user-pause"); },
        resumeCurrent: () => { window.__bazResumePlayback(); },
        onMetrics: (m) => { try {
          localStorage.setItem("baz269_stream_metrics", JSON.stringify(m));
          localStorage.setItem("baz268_stream_metrics", JSON.stringify(m));
        } catch (_) {} },
      });
      window.__baz269Pipeline = pipe;
      window.__baz269PipelineOwner = ownerIdx;
    }
    let sawToken = false, spoken = false, finalData = null;
    try {
      const r = await fetch(`${state.apiUrl}/api/chat/stream`, {
        method: "POST", signal,
        headers: Object.assign({ "Content-Type": "application/json", Accept: "text/event-stream" },
          window.__bazORHeaders ? window.__bazORHeaders() : {}),
        body: JSON.stringify(Object.assign({}, payload,
          { openrouter_mode: localStorage.getItem("baz_openrouter_mode") || "auto" })),
      });
      if (!r.ok || !r.body) throw new Error(`stream HTTP ${r.status}`);
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = "", evName = "message";
      while (true) {
        const chunk = await reader.read(); if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop() || "";
        for (const rawLine of lines) {
          const ln = rawLine.trim();
          if (!ln) { evName = "message"; continue; }
          if (ln.indexOf("event:") === 0) { evName = ln.slice(6).trim(); continue; }
          if (ln.indexOf("data:") !== 0) continue;
          let data; try { data = JSON.parse(ln.slice(5).trim()); } catch (_) { continue; }
          if (evName === "token") { sawToken = true; if (pipe) pipe.token(); if (onTokenText) onTokenText(data.text || ""); }
          else if (evName === "sentence") { if (pipe) { spoken = true; pipe.push(data.tts_text || data.text || "", data.index); } }
          else if (evName === "done") { finalData = data; if (pipe) pipe.close(); }
          else if (evName === "error") throw new Error(data.error || "stream error");
        }
      }
    } catch (err) {
      if (err && err.name === "AbortError") { if (pipe) pipe.cancel(); throw err; }
      err.partial = sawToken; err.spoken = spoken;
      throw err;
    }
    if (!finalData) {
      const e = new Error("stream ended without done"); e.partial = sawToken; e.spoken = spoken; throw e;
    }
    return { data: finalData, spoken };
  };
  window.__bazRetryInPlace = (assistantIdx) => {
    const msg = state.messages[assistantIdx];
    if (!msg || msg.role !== "assistant") return false;
    let userIdx = -1;
    for (let i = assistantIdx - 1; i >= 0; i--) if (state.messages[i].role === "user") { userIdx = i; break; }
    const prompt = String(msg.userText || (userIdx >= 0 ? state.messages[userIdx].content : "") || "")
      .replace(/^🔍\s*/, "").replace(/\s*\(Rechèch elaji\)$/, "").trim();
    if (!prompt || userIdx < 0) return false;
    submitText(prompt, { skipUserAppend: true, userIdx, replaceAssistantIdx: assistantIdx,
                         inPlace: true, expandSearch: Boolean(msg.expandedSearch) });
    return true;
  };
  /* 269 spec3: edit replaces the prompt in place; the old branch after it
     is dropped and a fresh answer is generated from the edited prompt. */
  window.__bazEditPromptInPlace = (userIdx, nextText) => {
    const next = String(nextText || "").trim();
    if (!next || !state.messages[userIdx] || state.messages[userIdx].role !== "user") return false;
    state.messages = state.messages.slice(0, userIdx + 1);
    state.messages[userIdx] = { ...state.messages[userIdx], content: next };
    if (typeof window.__saveBazConversation === "function") window.__saveBazConversation();
    renderChat();
    submitText(next, { skipUserAppend: true, userIdx, inPlace: true });
    return true;
  };
  function scrollAssistantToTop(msgIdx) {
    if (!chatStream) return;
    requestAnimationFrame(() => {
      const target = chatStream.querySelector(`.msg[data-msg-idx="${msgIdx}"]`);
      if (target) {
        const topOffset = Math.max(0, target.offsetTop - 10);
        chatStream.scrollTo({ top: topOffset, behavior: "smooth" });
      }
    });
  }
  async function submitText(text, opts = {}) {
    if (window.__bazConversationStopCheck && window.__bazConversationStopCheck(text)) return;
    const cleaned = String(text || "").trim();
    if (!cleaned) return;
    // 2.0.6: "kontinye / reprann li" resumes interrupted reading in place.
    if (_pausedPlayback && /^(kontinye( li)?|reprann( li)?|kontinye kote w te ye|continue( reading)?)[!.?]*$/i.test(cleaned)) {
      voiceController.stopAll(); window.__bazResumePlayback(); return;
    }
    if (/^(kanpe|stop|ase)[!.?]*$/i.test(cleaned)) window.__bazClearPlayback();
    const researchBtnEl = $("research-mode-btn");
    const researchToggleOn = Boolean(researchBtnEl && researchBtnEl.getAttribute("aria-pressed") === "true");
    const expandSearch = Boolean((opts && opts.expandSearch) || (!(opts && opts.inPlace) && researchToggleOn));
    if (!(opts && opts.inPlace)) learnFromUserMessage(cleaned);

    // 2.0.6 barge-in: new instruction pauses reading (session kept for
    // Kontinye chip), it does not throw the place away.
    if (!window.__bazPausePlaybackForListen("new-instruction")) voiceController.stopAll();
    if (_pausedPlayback) window.__bazOfferResume();
    if (activeChatAbort) {
      try { activeChatAbort.abort(); } catch (_) {}
      activeChatAbort = null;
    }
    const myAbort = new AbortController();
    activeChatAbort = myAbort;

    let userIdx = (opts && opts.userIdx != null) ? opts.userIdx : -1;
    if (!(opts && opts.skipUserAppend)) {
      state.messages.push({ role: "user", content: expandSearch ? `🔍 ${cleaned} (Rechèch elaji)` : cleaned });
      userIdx = state.messages.length - 1;
    }
    renderChat();
    scrollChatIfNearBottom(true);

    setSendBusy(true);
    if (typeof window.__setBazState === "function") {
      window.__setBazState("thinking", /nouvèl|nouvel|news/i.test(cleaned) ? "M ap chèche nouvèl pou ou..."
              : expandSearch || /rechèch pwofon/i.test(cleaned) ? "M ap chèche... M ap li sous yo... M ap ekri..."
              : "M ap reflechi...");
    }

    const history = state.messages
      .slice(0, userIdx >= 0 ? userIdx : state.messages.length - 1)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    let data;
    try {
      if (!expandSearch && /^\s*hey\s+baz[!.?]*\s*$/i.test(cleaned)) {
        if (typeof window.__setBazState === "function") {
          window.__setBazState("wake", "Wi, m la. Kisa w bezwen?");
        }
        data = {
          user_text: cleaned,
          response: "Wi, m la. Kisa w bezwen?",
          tts_text: "Wi, m la. Kisa w bezwen?",
          backend: "local",
          badge: "BAZ",
          route_reason: "wake_word",
          fallback_triggered: false,
          suggestions: ["Ki lè li ye?", "Nouvèl sou Ayiti", "Ede m ekri yon rapò"],
          audio_url: null,
          audio_base64: null,
          latency_ms: 10,
        };
      } else if ((state.apiUrl || DEFAULT_ORIGIN) && modeSelect.value !== "local_only" && navigator.onLine !== false) {
        if (!state.apiUrl) state.apiUrl = DEFAULT_ORIGIN;
        const liveLoc = await getLiveLocationContext();
        const payload = {
          message: cleaned, history, mode: modeSelect.value,
          language: getUserLanguage(), user_location: getApproxLocationHint(),
          location_coords: liveLoc.coords, user_memory: buildUserMemorySummary(),
          expand_search: expandSearch, research_mode: expandSearch,
          connected: window.__bazConnectedSettings ? window.__bazConnectedSettings() : {},
          timezone: liveLoc.timeZone, coords: liveLoc.coords,
          generate_audio: ttsToggle.checked, include_audio_base64: ttsToggle.checked,
          device_clock: getDeviceClockString(),
          region_profile: (() => { try { return JSON.parse(localStorage.getItem("baz_region_profile") || "null"); } catch (_) { return null; } })(),
        };
        /* 269 spec9: MAIN chat streams. Placeholder assistant bubble fills
           token-by-token in place; sentence events feed the TTS pipeline
           (auto-read full, lookahead prewarm) while generation continues.
           Stream failure before any token falls back once to /api/chat;
           failure after partial keeps the partial + Reeseye, no dup speech. */
        const replaceIdx = (opts && opts.replaceAssistantIdx != null) ? opts.replaceAssistantIdx : -1;
        const placeholder = { role: "assistant", content: "", streaming: true, userText: cleaned,
                              sources: [], suggestions: [] };
        if (replaceIdx >= 0) state.messages[replaceIdx] = placeholder;
        else state.messages.push(placeholder);
        const ownerIdx = replaceIdx >= 0 ? replaceIdx : state.messages.length - 1;
        opts._placeholderIdx = ownerIdx;
        renderChat();
        // Top-anchored streaming: position the TOP of the assistant's reply at the top
        // of the viewport and NEVER force-scroll to bottom while tokens arrive.
        scrollAssistantToTop(ownerIdx);
        let streamRaf = null;
        let anchoredFirstToken = false;
        const paintStreamBubble = () => {
          streamRaf = null;
          if (window.__bazEditingPrompt) return;
          const msgEl = chatStream && chatStream.querySelector(`.msg[data-msg-idx="${ownerIdx}"]`);
          const bubbleEl = msgEl && msgEl.querySelector(".msg-bubble");
          if (!bubbleEl) { renderChat(); return; }
          if (window.BazExportConnectors) {
            bubbleEl.innerHTML = window.BazExportConnectors.formatMarkdownToHtml(placeholder.content);
          } else {
            bubbleEl.textContent = placeholder.content;
          }
          if (!anchoredFirstToken && placeholder.content.trim().length > 0) {
            anchoredFirstToken = true;
            scrollAssistantToTop(ownerIdx);
          }
        };
        const onTokenText = (txt) => {
          placeholder.content += txt;
          if (!streamRaf) streamRaf = requestAnimationFrame(paintStreamBubble);
        };
        try {
          const streamed = await window.__bazStreamMainTurn(payload, myAbort.signal, ownerIdx, onTokenText);
          if (streamRaf) { cancelAnimationFrame(streamRaf); streamRaf = null; }
          data = streamed.data; opts._streamSpoken = streamed.spoken;
          markLiveOnline();
        } catch (streamErr) {
          if (streamRaf) { cancelAnimationFrame(streamRaf); streamRaf = null; }
          if (streamErr && streamErr.name === "AbortError") throw streamErr;
          if (streamErr && streamErr.partial) {
            data = { user_text: cleaned, response: placeholder.content || "Repons lan koupe nan mitan.",
              tts_text: "", backend: "local", badge: "BAZ", route_reason: "stream_partial",
              fallback_triggered: true, sources: [], suggestions: [],
              stream_error: String(streamErr.message || streamErr), latency_ms: 0 };
            opts._streamSpoken = Boolean(streamErr.spoken);
          } else {
            const res = await fetch(`${state.apiUrl}/api/chat`, {
              method: "POST", headers: Object.assign({ "Content-Type": "application/json" },
                window.__bazORHeaders ? window.__bazORHeaders() : {}),
              signal: myAbort.signal, body: JSON.stringify(Object.assign({}, payload,
                { openrouter_mode: localStorage.getItem("baz_openrouter_mode") || "auto" })),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            data = await res.json();
            markLiveOnline();
          }
        }
        _cacheSet(cleaned, data);
      } else if (demoFallbackToggle.checked) {
        const cached = _cacheGet(cleaned);
        if (cached) {
          data = cached;
        } else {
          await new Promise((r) => setTimeout(r, 250));
          data = simulateTurn(cleaned);
        }
      } else {
        throw new Error("Sèvè API pa konekte epi mòd Demo dezaktive");
      }
    } catch (err) {
      if (err && err.name === "AbortError") {
        const ph = (opts && opts._placeholderIdx != null) ? state.messages[opts._placeholderIdx] : null;
        if (ph && ph.streaming) { ph.streaming = false; ph.streamError = "kanpe"; renderChat(); }
        return;
      }
      if (demoFallbackToggle.checked) {
        data = _cacheGet(cleaned) || simulateTurn(cleaned);
        data.route_reason = `${data.route_reason} · fallback`;
      } else {
        data = {
          user_text: cleaned,
          response: `Erè koneksyon ak API a: ${err.message}`,
          tts_text: "",
          backend: "local",
          badge: "🟢 Local",
          route_reason: "connection_error",
          fallback_triggered: true,
          audio_url: null,
          audio_base64: null,
          latency_ms: 0,
        };
      }
    } finally {
      if (activeChatAbort === myAbort) {
        activeChatAbort = null;
        setSendBusy(false);
        if (typeof window.__setBazState === "function") {
          window.__setBazState("idle", "");
        }
      }
    }
    if (myAbort.signal.aborted) return;

    const fullAudioUrl = SDK.resolveAudioSrc(data, state.apiUrl);

    const _finalMsg = {
      role: "assistant",
      content: data.response,
      backend: data.backend,
      route_reason: data.route_reason,
      latency_ms: data.latency_ms,
      fullAudioUrl,
      isReport: Boolean(data.is_report),
      expandedSearch: Boolean(data.expanded_search),
      userText: cleaned,
      sources: Array.isArray(data.sources) ? data.sources : [],
      suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
      rawResult: data,
      streamError: data.stream_error || "",
    };
    let _finalIdx = state.messages.length - 1;
    if (opts && opts._placeholderIdx != null && state.messages[opts._placeholderIdx]) {
      state.messages[opts._placeholderIdx] = _finalMsg;
      _finalIdx = opts._placeholderIdx;
    } else if (opts && opts.replaceAssistantIdx != null && state.messages[opts.replaceAssistantIdx]) {
      state.messages[opts.replaceAssistantIdx] = _finalMsg;
      _finalIdx = opts.replaceAssistantIdx;
    } else {
      state.messages.push(_finalMsg);
      _finalIdx = state.messages.length - 1;
    }
    if (typeof window.__saveBazConversation === "function") window.__saveBazConversation();
    const _savedScrollTop = chatStream ? chatStream.scrollTop : 0;
    const _wasPlaceholder = opts && opts._placeholderIdx != null;
    renderChat();
    if (_wasPlaceholder && chatStream) {
      chatStream.scrollTop = _savedScrollTop;
    } else {
      scrollAssistantToTop(_finalIdx);
    }
    updateInspector(data);

    if (!(opts && opts._streamSpoken) && localStorage.getItem("baz_auto_speak")!=="false") { // spec8 auto-read full, never ask; 269 pipeline already spoke it
      const voiceStatus = $("voice-status");
      if (fullAudioUrl) {
        if (voiceStatus) voiceStatus.textContent = "Vwa: MMS-TTS (WAV)";
        const audios = chatStream.querySelectorAll("audio");
        const lastAudio = audios[audios.length - 1];
        if (lastAudio) lastAudio.play().catch(() => {});
      } else if (data.tts_text) {
        speakBazText(data.tts_text, { owner: _finalIdx, lang: data.language || getUserLanguage() });
      }
    }
  }

  async function submitAudioFile(fileOrBlob, filename) {
    if (state.busy) return;
    if (!state.apiUrl) state.apiUrl = DEFAULT_ORIGIN;
    if (navigator.onLine === false) {
      state.messages.push({
        role: "assistant",
        content:
          "Pa gen koneksyon entènèt kounye a pou transkri vwa a. Rekonekte epi eseye ankò.",
        backend: "local",
        route_reason: "audio_requires_live_api",
        latency_ms: 0,
      });
      renderChat();
      return;
    }

    state.busy = true;
    sendBtn.disabled = true;
    if (window.__setBazState) window.__setBazState("thinking", "M ap transkri vwa w...");
    try {
      const form = new FormData();
      form.append("file", fileOrBlob, filename || "recording.wav");
      form.append("mode", modeSelect.value);
      form.append("generate_audio", String(ttsToggle.checked));
      form.append("include_audio_base64", String(ttsToggle.checked));
      form.append("device_clock", getDeviceClockString());
      form.append("language", getUserLanguage());
      form.append("user_location", getApproxLocationHint());
      const liveLocAudio = await getLiveLocationContext();
      if (liveLocAudio.coords) form.append("location_coords", JSON.stringify(liveLocAudio.coords));
      if (liveLocAudio.timeZone) form.append("timezone", liveLocAudio.timeZone);
      const _tUp = performance.now();
      const _ac = new AbortController(); const _to = setTimeout(() => _ac.abort(), 20000);
      let res; try { res = await fetch(`${state.apiUrl}/api/chat/audio`, { method: "POST", body: form, signal: _ac.signal }); }
      finally { clearTimeout(_to); }
      console.log(`BAZ_STT_TIMING upload+stt+llm_ms=${Math.round(performance.now()-_tUp)} bytes=${fileOrBlob.size||0}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      markLiveOnline();
      const data = await res.json();
      if (data.user_text && window.__bazRelevanceGate
          && typeof window.__bazLastSpeakerSim === "number") {
        const _rel2 = window.__bazRelevanceGate(data.user_text, window.__bazLastSpeakerSim);
        window.__bazLastSpeakerSim = null;
        if (_rel2.ignore) { console.log(`BAZ_BARGE ignored reason=${_rel2.reason}`);
          if (window.__bazResumePlayback()) return;
          if (window.__setBazState) window.__setBazState("idle", ""); return; } }
      if (data.user_text) {
        state.messages.push({ role: "user", content: `🎙 ${data.user_text}` });
      }
      const fullAudioUrl = SDK.resolveAudioSrc(data, state.apiUrl);
      state.messages.push({
        role: "assistant",
        content: data.response,
        backend: data.backend,
        route_reason: data.route_reason,
        latency_ms: data.latency_ms,
        fullAudioUrl,
        rawResult: data,
      });
      renderChat();
      updateInspector(data);
      // Bug 3: voice reply must speak even when audio_url is null.
      try { if (state.audioCtx && state.audioCtx.state === "suspended") await state.audioCtx.resume(); } catch (_) {}
      if (fullAudioUrl && localStorage.getItem("baz_auto_speak")!=="false") {
        const audios = chatStream.querySelectorAll("audio");
        const lastAudio = audios[audios.length - 1];
        if (lastAudio) lastAudio.play().catch(() => {});
      } else if (data.tts_text && localStorage.getItem("baz_auto_speak")!=="false") {
        speakBazText(data.tts_text);
      }
    } catch (err) {
      try { console.warn("BAZ_AUDIO_ERR:", err && err.message || err); } catch (_) {}
      state.messages.push({
        role: "assistant",
        content: "M pa t ka trete odyo a. Eseye ankò.",
        backend: "local",
        route_reason: "audio_error",
        latency_ms: 0,
      });
      renderChat();
    } finally {
      setSendBusy(false);
      if (window.__setBazState) window.__setBazState("idle", "");
    }
  }

  // Real amplitude-reactive bar loop (8 header BAZ bars + live bottom-bar waveform canvas)
  let _meterRaf = null;
  let _analyser = null;
  let _nativeWaveRaf = null;
  const _nativeWaveBuf = new Array(28).fill(0.14);
  let _nativeWaveTarget = 0.14;

  function _drawWaveBars(canvas, levels) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width || 220;
    const h = canvas.height || 30;
    ctx.clearRect(0, 0, w, h);
    const n = levels.length;
    const gap = 3;
    const bw = Math.max(2.5, (w - gap * (n - 1)) / n);
    let accent = "#0ABA7A";
    try {
      const cs = getComputedStyle(document.documentElement);
      const a = cs.getPropertyValue("--baz-t-accent-ink") || cs.getPropertyValue("--baz-t-accent");
      if (a && a.trim()) accent = a.trim();
    } catch (_) {}
    ctx.fillStyle = accent;
    for (let i = 0; i < n; i++) {
      const amp = Math.max(0.1, Math.min(1, levels[i] || 0.1));
      const bh = Math.max(4, amp * (h - 4));
      const x = i * (bw + gap);
      const y = (h - bh) / 2;
      const r = Math.min(bw / 2, bh / 2);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, r);
      else ctx.rect(x, y, bw, bh);
      ctx.fill();
    }
  }

  function _setBarWaveListening(active, label) {
    const form = $("chat-form");
    const wrap = $("baz-bar-wave-wrap");
    const lbl = $("baz-bar-wave-lbl");
    const canvas = $("baz-bar-wave-canvas");
    if (form) form.classList.toggle("is-listening", Boolean(active));
    if (wrap) wrap.hidden = !active;
    if (lbl && label) lbl.textContent = label;
    if (!active) {
      if (_nativeWaveRaf) {
        cancelAnimationFrame(_nativeWaveRaf);
        _nativeWaveRaf = null;
      }
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }
  window.__bazSetBarWaveListening = _setBarWaveListening;

  function _startNativeWaveLoop() {
    if (_nativeWaveRaf) cancelAnimationFrame(_nativeWaveRaf);
    const canvas = $("baz-bar-wave-canvas");
    if (!canvas) return;
    let phase = 0;
    const step = () => {
      if (!_stt.active && !state.recording) {
        _nativeWaveRaf = null;
        return;
      }
      phase += 0.16;
      const v = Math.max(0.12, Math.min(1, _nativeWaveTarget + Math.sin(phase) * 0.06));
      _nativeWaveBuf.shift();
      _nativeWaveBuf.push(v);
      _nativeWaveTarget = Math.max(0.14, _nativeWaveTarget * 0.9);
      _drawWaveBars(canvas, _nativeWaveBuf);
      _nativeWaveRaf = requestAnimationFrame(step);
    };
    _nativeWaveRaf = requestAnimationFrame(step);
  }

  function _pushNativeWaveRms(rmsDb) {
    const norm = Math.max(0.12, Math.min(1, (Number(rmsDb) + 2) / 11));
    _nativeWaveTarget = Math.max(_nativeWaveTarget * 0.35, norm);
  }
  window.__bazPushNativeWaveRms = _pushNativeWaveRms;

  function _stopMicMeter() {
    if (_meterRaf) {
      cancelAnimationFrame(_meterRaf);
      _meterRaf = null;
    }
    if (_nativeWaveRaf) {
      cancelAnimationFrame(_nativeWaveRaf);
      _nativeWaveRaf = null;
    }
    _analyser = null;
    _setBarWaveListening(false);
    const logo = $("baz-header-logo");
    if (logo) {
      logo.removeAttribute("data-baz-driven");
      logo.querySelectorAll(".baz-bar").forEach((bar) => {
        bar.style.transform = "";
      });
    }
  }

  function _startMicMeter(audioCtx, source) {
    try {
      _setBarWaveListening(true, "Ap koute...");
      _analyser = audioCtx.createAnalyser();
      _analyser.fftSize = 128;
      _analyser.smoothingTimeConstant = 0.72;
      source.connect(_analyser);
      const freqBins = new Uint8Array(_analyser.frequencyBinCount);
      const timeBins = new Uint8Array(_analyser.fftSize);
      const logo = $("baz-header-logo");
      const bars = logo ? Array.from(logo.querySelectorAll(".baz-bar")) : [];
      if (logo) logo.setAttribute("data-baz-driven", "true");
      const canvas = $("baz-bar-wave-canvas");
      const waveLevels = new Array(28).fill(0.14);

      const tick = () => {
        if (!state.recording || !_analyser) {
          _stopMicMeter();
          return;
        }
        _analyser.getByteFrequencyData(freqBins);
        _analyser.getByteTimeDomainData(timeBins);
        for (let i = 0; i < bars.length; i++) {
          const val = freqBins[(i * 2) % freqBins.length] / 255;
          const scale = 0.48 + Math.min(1.05, val * 1.35);
          bars[i].style.transform = `scaleY(${scale.toFixed(2)})`;
        }
        if (canvas) {
          const step = Math.max(1, Math.floor(timeBins.length / waveLevels.length));
          for (let i = 0; i < waveLevels.length; i++) {
            const td = Math.abs((timeBins[i * step] - 128) / 128);
            const fd = (freqBins[i % freqBins.length] || 0) / 255;
            const target = Math.min(1, Math.max(0.1, td * 2.2 + fd * 0.65));
            waveLevels[i] = waveLevels[i] * 0.45 + target * 0.55;
          }
          _drawWaveBars(canvas, waveLevels);
        }
        _meterRaf = requestAnimationFrame(tick);
      };
      _meterRaf = requestAnimationFrame(tick);
    } catch (_) {}
  }

  // Single-tap microphone recording with mobile audio unlock & 1.8s RMS VAD auto-send
  let _vadHeardSpeech = false;
  let _vadLastSound = 0;

  function _unlockMobileAudio() {
    try {
      const unlockEl = new Audio(
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA"
      );
      unlockEl.play().catch(() => {});
    } catch (_) {}
  }

  // MIC STATE MACHINE (single owner): IDLE, WAKE_ARMED, LISTENING, THINKING,
  // SPEAKING, HANDSFREE_LISTENING. Every mic start/stop goes through
  // toggleMic(); generation counter makes stale callbacks harmless,
  // transitions debounced 400ms, errors back off 800ms (see catch below).
  // Android mic indicator = real state: on only while state.recording.
  const MicOwner = { state: "IDLE", generation: 0, lastTransitionAt: 0, retries: 0,
    transition(to, reason) {
      const now = Date.now();
      if (to !== this.state && now - this.lastTransitionAt < 400 && to !== "IDLE") {
        console.log(`BAZ_MIC: ${this.state}->${to} debounced reason=${reason} gen=${this.generation}`);
        return false;
      }
      console.log(`BAZ_MIC: ${this.state}->${to} reason=${reason} gen=${++this.generation}`);
      this.state = to; this.lastTransitionAt = now; return true;
    } };
  window.__bazMicOwner = MicOwner;
  // Deterministic Kreyòl correction (lexicon v1.0.0) for native/wake transcripts
  window.__correctKreyolTranscript = function correctKreyolTranscript(raw) {
    let out = String(raw || "").trim();
    if (window.BazKreyolSTT) out = window.BazKreyolSTT.decryptKreyolTranscript(out);

    // 2.0.6 decryptKreyolTranscript (blueprint merge): shared corrections
    // (kreyol_stt_corrections.json twin) + user Correct & Save phrases
    // (localStorage baz_stt_corrections_user, on-device only). Real \b
    // word boundaries restored (upload had stripped them).
    out = out.replace(/’/g, "'");
    try {
      const _shared = {"sa k pase":"sak pase","sak pasé":"sak pase","n ap boulé":"n ap boule","pa gen problèm":"pa gen pwoblèm","m pa koné":"m pa konnen"};
      const _user = JSON.parse(localStorage.getItem("baz_stt_corrections_user") || "{}");
      const _map = Object.assign({}, _shared, _user);
      for (const [wrong, right] of Object.entries(_map).sort((a,b)=>b[0].length-a[0].length)) {
        const esc = wrong.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        out = out.replace(new RegExp("\\b" + esc + "\\b", "gi"), right);
      }
    } catch (_) {}
    const _verbs = "vini|ale|pale|fè|di|wè|manje|bwè|travay|dòmi|tande|prale|rete|chita|kanpe|li|ekri|gade|koute|mache|jwe|priye|chante|renmen|vle|konnen|panse|santi|viv|tounen|pase|soti|antre|monte|desann|ouvri|fèmen|pran|bay|mete|kite|sove|ede|aprann|anseye|kwè|espere|sonje|bliye|chèche|jwenn|pèdi|genyen|achte|vann|peye|resevwa|voye|rele|reponn|mande|eksplike|rakonte";
    out = out
      .replace(/\b(mwen|ou|li|nou|yo|sa|ki|m|w|l|n|y)\s+c'est\b/gi, "$1 se")
      .replace(/\bc'est\b(?=\s+(?:mwen|ou|li|nou|yo|sa|ki|bon|vre|konsa|la)\b)/gi, "se")
      .replace(/\bmais\b/gi, "men").replace(/\boui\b/gi, "wi")
      .replace(/\bcomment\b(?=\s+(?:ou|w|li|nou|yo)\b)/gi, "kòman")
      .replace(/\bpourquoi\b/gi, "poukisa")
      .replace(/\bmaintenant\b/gi, "kounye a")
      .replace(/\bbeaucoup\b/gi, "anpil")
      .replace(new RegExp("\\b(m|n|w|l|y|k)ap(?=\\s+(?:" + _verbs + ")\\b)", "gi"),
        (_, p1) => p1.toLowerCase() + " ap")
      .replace(/\bde\s+wa\b(?=\s+chapit\b)/gi, "De Wa")
      .replace(/\bv[eè]s[eè]\b/gi, "vèsè");
    const rules = [[/\bhey\s+(bas|boss)\b/gi,"Hey Baz"],
      [/\bsa\s*k\s*pas[eé]\s+(bas|boss|bazz)\b/gi,"Sak pase BAZ"],
      [/\b(wycliff|wyklef|wiklèf|wyclef)\s*(jon|jan|jean)?\b/gi,(_, _w, j) => (j ? "Wyclef Jean" : "Wyclef")],
      [/\bbagay\s+nef\b/gi,"Bagay Nèf"],[/\bmeteo\b/gi,"Meteyo"],[/\bapran\b/gi,"aprann"],[/\bpotoprens\b/gi,"Pòtoprens"],
      [/\bmwe\b/gi,"mwen"],
      [/\bkombyen\b|\bcombien\b/gi,"konbyen"],[/\bbonjour\b/gi,"bonjou"],
      [/\bbonsoir\b/gi,"bonswa"],[/\bmerci\b/gi,"mèsi"],[/\bcomment\b/gi,"kijan"],
      [/\bpourquoi\b/gi,"poukisa"],[/\bport[- ]au[- ]prince\b/gi,"Pòtoprens"],
      [/\bdeux ans\b/gi,"de zan"],[/\bet quart\b/gi,"eka"],[/\bet demie\b/gi,"edmi"],
      [/\bsa\s*k\s*pas[eé]\b/gi,"sak pase"],[/\bpas\s*ke\b/gi,"paske"],[/\bkon\s*sa\b/gi,"konsa"],[/\ban\s*pil\b/gi,"anpil"],[/\bti\s*moun\b/gi,"timoun"],[/\bgran\s*moun\b/gi,"granmoun"],[/\bme\s*zan\s*mi\b/gi,"mezami"],[/\bmon\s*ch[eè]\b/gi,"monchè"],[/\bma\s*ch[eè]\b/gi,"machè"],[/\ben\s*ben\b/gi,"enben"],[/\bprobl[eè]m\b/gi,"pwoblèm"],[/\bjam[eè]\b/gi,"jamè"],[/\bkom[ae]n\s+(ou|w)\s+y[eé]\b/gi,"kòman $1 ye"]];
    for (const [re, rep] of rules) out = out.replace(re, rep);
    // 1.9.0 STT reverse: heard loanword -> original, spoken money -> $3 000
    out = out.replace(/\byouzd\s+ka\b/gi, "used car").replace(/\byouzd\b/gi, "used")
      .replace(/\bdjòb\b/gi, "job").replace(/\briyel esteyt\b/gi, "real estate");
    const _ONES_ITN = {yon:1,de:2,twa:3,kat:4,senk:5,sis:6,"sèt":7,uit:8,"nèf":9,dis:10,ven:20,trant:30,karant:40,senkant:50,swasant:60,katreven:80,san:100};
    out = out.replace(/\b(yon|de|twa|kat|senk|sis|sèt|uit|nèf|dis|ven|trant|karant|senkant|swasant|katreven|san)\s+(mil|milyon)\s+dola\b/gi,
      (_, w, s) => "$" + String(_ONES_ITN[w.toLowerCase()] * (s.toLowerCase() === "mil" ? 1e3 : 1e6)).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
    out = out.replace(/\s+/g, " ").trim();
    if (out !== String(raw || "").trim()) console.log(`BAZ_STT raw->corrected: ${JSON.stringify(raw)} -> ${JSON.stringify(out)}`);
    return out;
  };

  window.decryptKreyolTranscript = window.__correctKreyolTranscript;
  // 2.0.6 own lean VAD (Fred: no bundle, own equivalent, not patched):
  // web/sdk/kreyol-stt.js BazKreyolSTT — adaptive floor + RMS/ZCR/pitch
  // voicing, 512/32ms @16k mono, min speech 250ms. No external model
  // bundled. Inline fallback below only if module failed to load.
  window.__bazVadConfig = { sampleRate: 16000, channels: 1, windowSamples: 512,
    threshold: 0.5, minSpeechMs: 250, minSilenceMs: 500, maxSpeechS: 15,
    strideWindowS: 15, strideOverlapS: 2.5, engine: "baz-own-vad" };
  window.__bazVadTrim = function (pcm, rate) {
    if (window.BazKreyolSTT) return window.BazKreyolSTT.vadTrim(pcm, rate);
    const win = 512, thr = 0.012; let first = -1, last = -1;
    for (let i = 0; i + win <= pcm.length; i += win) {
      let s = 0; for (let j = i; j < i + win; j++) s += pcm[j] * pcm[j];
      if (Math.sqrt(s / win) > thr) { if (first < 0) first = i; last = i + win; }
    }
    if (first < 0) return { pcm: new Float32Array(0), speechMs: 0 };
    const pad = Math.round(rate * 0.25);
    const a = Math.max(0, first - pad), b = Math.min(pcm.length, last + pad);
    return { pcm: pcm.slice(a, b), speechMs: Math.round((last - first) / rate * 1000) };
  };
  // ===== 1.7.0 STT speed: on-device-first hybrid + streaming partials =====
  // Native draft (partials <500ms target) shown live in composer; final
  // submits immediately via submitText (no WAV upload, no serial Whisper+
  // refine+LLM). Server path remains fallback (upload / native error).
  // Stage timings: window.__bazSttTimings + BAZ_STT_TIMING log + diag.
  const _stt = { active: false, t0: 0, firstPartialMs: 0, partial: "", watchdog: null, gen: 0, silenceTimer: null, noAnswerTimer: null, rmsPeak: -99, engine: "native-ht", lastError: 0 };
  let _forceRecordOnce = false; // 1.9.0: native empty/error -> recording fallback
  window.__bazMicDiag = { engine: "?", lang: "ht-HT", rmsPeak: null, threshold: null, sampleRate: null, error: 0, route: "" };
  function _silenceMs(text) { let base = 1200; try { base = Math.min(2500, Math.max(800, Number(localStorage.getItem("baz_silence_ms")) || 1200)); } catch (_) {}
    return /\b(e|ak|pou|nan|ki|se|ap|te|pral|men|oswa|paske)\s*$/i.test(String(text || "")) ? Math.round(base * 1.5) : base; }
  window.__bazSttTimings = [];
  function _sttBridge() { const b = window.NativeBridge || window.AndroidTTS;
    return (b && b.startNativeStt && b.isNativeSttAvailable && b.isNativeSttAvailable()) ? b : null; }
  window.__bazGibberishScore = function (text) {
    const t = String(text || "").trim().toLowerCase(); if (!t) return 9;
    const words = t.split(/\s+/); let s = 0;
    const vowels = (t.match(/[aeiouàèéò]/g) || []).length;
    if (t.length >= 6 && vowels / t.replace(/\s/g, "").length < 0.18) s += 2;
    if (words.length >= 3 && new Set(words).size === 1) s += 2;
    if (/([^aeiouàèéò\s]{5,})/.test(t)) s += 1;
    if (words.length === 1 && t.length <= 2) s += 2;
    if (/\b(uh+|um+|hmm+|aaa+|eee+)\b/.test(t) && words.length <= 2) s += 2;
    return s; };
  function _sttFinish(text, conf, err) {
    if (!_stt.active) return; _stt.active = false; clearTimeout(_stt.watchdog); clearTimeout(_stt.silenceTimer); clearTimeout(_stt.noAnswerTimer);
    _stt.lastError = err || 0;
    window.__bazMicDiag = { engine: _stt.engine, lang: "ht-HT", rmsPeak: _stt.rmsPeak, error: err || 0,
      threshold: window.__bazMicDiag.threshold, sampleRate: window.__bazMicDiag.sampleRate, route: window.__bazMicDiag.route };
    state.recording = false; micBtn.classList.remove("recording"); _stopMicMeter();
    const finalMs = Math.round(performance.now() - _stt.t0);
    const cleaned = window.__correctKreyolTranscript ? window.__correctKreyolTranscript(text || "") : String(text||"").trim();
    const rec = { first_partial_ms: _stt.firstPartialMs || null, final_ms: finalMs,
      confidence: conf, error: err || 0, chars: cleaned.length, engine: _stt.engine, rmsPeakDb: _stt.rmsPeak, rmsAvgDb: _stt.rmsAvg };
    window.__bazSttTimings.push(rec); if (window.__bazSttTimings.length > 20) window.__bazSttTimings.shift();
    try { localStorage.setItem("baz_stt_timings", JSON.stringify(window.__bazSttTimings)); } catch (_) {}
    console.log(`BAZ_STT_TIMING ${JSON.stringify(rec)}`);
    if (promptInput) promptInput.value = "";
    if (!cleaned) {
      // 2.0.2 wake/no-answer: quiet close, no fallback recording, no prompt,
      // no repeat chime; wake listener rearms silently until called again.
      if (err === -98 || window.__bazWakeSession) {
        window.__bazWakeSession = false; _forceRecordOnce = false;
        // 2.0.6: slight interruption, no instruction -> resume reading
        // at the same sentence instead of stopping for good.
        if (window.__bazResumePlayback()) return;
        if (window.__setBazState) window.__setBazState("idle", "");
        try { if (window.AndroidSystem && window.AndroidSystem.resumeWakeWord) window.AndroidSystem.resumeWakeWord(); } catch (_) {}
        return;
      }
      // 1.9.0 regression fix: native recognizer heard nothing/errored ->
      // fall back ONCE to the recording+server path (1.6.8 behavior)
      // instead of dead-ending. Permission errors (9) do not fallback.
      if (_pausedPlayback && err !== 9) { // interrupted reading, said nothing
        _forceRecordOnce = false; if (window.__bazResumePlayback()) return; }
      if (err !== 9 && !_forceRecordOnce) { _forceRecordOnce = true;
        if (window.__setBazState) window.__setBazState("listening", "M ap koute w... pale ankò.");
        setTimeout(() => toggleMic(), 250); return; }
      _forceRecordOnce = false;
      if (window.__setBazState) window.__setBazState("idle", "M pa tande w, repete sa.");
      setTimeout(() => { if (!state.busy && window.__setBazState) window.__setBazState("idle", ""); }, 2200); return; }
    if (window.__bazConversationStopCheck && window.__bazConversationStopCheck(cleaned)) return;
    // 2.0.6 relevance: echo/unrelated background while reading -> ignore
    // + resume same sentence. Clear instruction/question never blocked.
    if (_pausedPlayback && window.__bazRelevanceGate) {
      const _rel = window.__bazRelevanceGate(cleaned, null);
      if (_rel.ignore) { console.log(`BAZ_BARGE ignored reason=${_rel.reason} text=${JSON.stringify(cleaned.slice(0,60))}`);
        if (window.__bazResumePlayback()) return; } }
    // 1.9.0 gibberish gate: reject noise/nonsense, edit-before-send.
    const _gib = window.__bazGibberishScore ? window.__bazGibberishScore(cleaned) : 0;
    if (_gib >= 2 || (typeof conf === "number" && conf >= 0 && conf < 0.6 && cleaned.length >= 3)) {
      // 2.0.6: noise/gibberish is not an instruction -> resume reading.
      if (_pausedPlayback && _gib >= 2) { if (window.__bazResumePlayback()) return; }
      if (promptInput) { promptInput.value = cleaned; autoResizeInput(); promptInput.focus(); }
      if (window.__setBazState) window.__setBazState("idle", "M pat byen tande, ou te vle di: " + cleaned + " ? Korije l epi voye, oswa repete.");
      return;
    }
    _forceRecordOnce = false;
    let review = false; try { review = localStorage.getItem("baz_voice_review") === "1"; } catch (_) {}
    if (review && promptInput) { promptInput.value = cleaned; autoResizeInput(); promptInput.focus();
      if (window.__setBazState) window.__setBazState("idle", "Verifye tèks la, epi voye."); return; }
    if (window.__setBazState) window.__setBazState("thinking", "M ap reflechi...");
    submitText(cleaned);
  }
  window.__bazSttEvent = function (ev) {
    if (!_stt.active || !ev) return;
    if (ev.type === "rms") { // 1.9.0 mic level: B bars + live bottom-bar waveform + diag peak
      const rms = Number(ev.confidence); if (rms > _stt.rmsPeak) _stt.rmsPeak = rms;
      _pushNativeWaveRms(rms);
      const logo = $("baz-header-logo");
      if (logo) { const lvl = Math.max(0, Math.min(1, (rms + 2) / 12));
        logo.querySelectorAll(".baz-bar").forEach((bar, i) => {
          bar.style.transform = `scaleY(${(0.48 + lvl * (0.6 + 0.4 * Math.sin(i))).toFixed(2)})`; }); }
      return;
    }
    if (typeof ev.rmsPeak === "number" && ev.rmsPeak > _stt.rmsPeak) _stt.rmsPeak = ev.rmsPeak;
    if (typeof ev.rmsAvg === "number") _stt.rmsAvg = ev.rmsAvg;
    if (ev.engine) { _stt.engine = ev.engine; window.__bazMicDiag.engine = ev.engine; }
    if (ev.type === "partial" && ev.text) {
      if (!_stt.firstPartialMs) _stt.firstPartialMs = Math.round(performance.now() - _stt.t0);
      _stt.partial = ev.text;
      if (promptInput) { promptInput.value = ev.text; autoResizeInput(); }
      _setBarWaveListening(true, ev.text.slice(-24));
      if (window.__setBazState) window.__setBazState("listening", "M ap koute w... " + ev.text.slice(-60));
      // 1.9.0 flow: silence ~1.2s (1.8s if sentence looks incomplete)
      // after last partial -> finalize now, processing starts at silence.
      clearTimeout(_stt.silenceTimer);
      _stt.silenceTimer = setTimeout(() => { if (!_stt.active) return;
        _setBarWaveListening(true, "Ap transkri...");
        if (window.__setBazState) window.__setBazState("thinking", "M ap transkri sa w di a...");
        const b = _sttBridge(); try { b && b.stopNativeStt(); } catch (_) {}
        setTimeout(() => _sttFinish(_stt.partial, -1, 0), 900); }, _silenceMs(ev.text));
    } else if (ev.type === "final") _sttFinish(ev.text || _stt.partial, ev.confidence, ev.error);
    else if (ev.type === "error") _sttFinish(_stt.partial, -1, ev.error);
    else if (ev.type === "end" && _stt.partial) {
      _setBarWaveListening(true, "Ap transkri...");
      if (window.__setBazState) window.__setBazState("thinking", "M ap transkri sa w di a..."); }
  };
  function _startNativeStt() {
    const b = _sttBridge(); if (!b) return false;
    if (!window.__bazPausePlaybackForListen("mic-tap")) voiceController.stopAll();
    _unlockMobileAudio();
    _stt.active = true; _stt.t0 = performance.now(); _stt.firstPartialMs = 0; _stt.partial = ""; _stt.gen++;
    _stt.rmsPeak = -99; _stt.engine = "android-ht"; _stt.rmsAvg = null;
    state.recording = true; micBtn.classList.add("recording");
    _setBarWaveListening(true, "Ap koute...");
    _startNativeWaveLoop();
    MicOwner.transition(window.__bazHandsFree ? "HANDSFREE_LISTENING" : "LISTENING", "native-stt");
    if (window.__setBazState) window.__setBazState("listening", "Pale ak Baz ou, m'ap tandew!");
    // Watchdog: never hang. 15s cap, deliver partial as draft.
    clearTimeout(_stt.watchdog);
    _stt.watchdog = setTimeout(() => { try { b.stopNativeStt(); } catch (_) {}
      setTimeout(() => _sttFinish(_stt.partial, -1, -99), 1200); }, 15000);
    // 2.0.2: no instruction within 5.5s -> mic closes quietly.
    clearTimeout(_stt.noAnswerTimer);
    _stt.noAnswerTimer = setTimeout(() => { if (_stt.active && !_stt.partial) {
      try { b.cancelNativeStt(); } catch (_) {} _sttFinish("", -1, -98); } }, 5500);
    try { b.startNativeStt(); } catch (_) { _stt.active = false; state.recording = false; _stopMicMeter(); return false; }
    return true;
  }
  window.__bazCancelStt = function () { if (!_stt.active) return;
    const b = _sttBridge(); try { b && b.cancelNativeStt(); } catch (_) {}
    _stt.active = false; clearTimeout(_stt.watchdog); clearTimeout(_stt.silenceTimer); clearTimeout(_stt.noAnswerTimer);
    state.recording = false; _stopMicMeter();
    micBtn.classList.remove("recording"); if (promptInput) promptInput.value = "";
    if (window.__bazResumePlayback()) return;
    if (window.__setBazState) window.__setBazState("idle", ""); };
  window.__bazStopActiveMic = function () {
    if (_stt.active) { window.__bazCancelStt(); return; }
    if (state.recording) {
      state.recording = false;
      state.pcmChunks = [];
      micBtn.classList.remove("recording");
      _stopMicMeter();
      try {
        if (state.processor) { state.processor.disconnect(); state.processor = null; }
        if (state.audioCtx) { state.audioCtx.close(); state.audioCtx = null; }
        if (state.stream) { state.stream.getTracks().forEach((t) => t.stop()); state.stream = null; }
      } catch (_) {}
      if (window.__setBazState) window.__setBazState("idle", "");
    }
  };
  async function toggleMic() {
    if (_stt.active) { const b = _sttBridge(); try { b && b.stopNativeStt(); } catch (_) {}
      setTimeout(() => _sttFinish(_stt.partial, -1, 0), 1500); return; }
    if (state.recording) {
      MicOwner.transition("THINKING", "stop/process");
      state.recording = false;
      micBtn.classList.remove("recording");
      _stopMicMeter();
      try {
        if (state.processor) { state.processor.disconnect(); state.processor = null; }
        if (state.audioCtx) { state.audioCtx.close(); state.audioCtx = null; }
        if (state.stream) { state.stream.getTracks().forEach((t) => t.stop()); state.stream = null; }
      } catch (_) {}
      const total = state.pcmChunks.reduce((acc, c) => acc + c.length, 0);
      if (window.__bazNoAnswerClose) {
        window.__bazNoAnswerClose = false;
        state.pcmChunks = [];
        if (window.__bazResumePlayback()) return; // no instruction: resume
        if (window.__setBazState) window.__setBazState("idle", "");
        if (window.__bazConversationStopCheck) window.__bazConversationStopCheck("");
        return;
      }
      if (total > 0) {
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of state.pcmChunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        const _ds = (() => { const r = state.sampleRate || 16000; if (r <= 16000) return { d: merged, r };
          const ratio = r / 16000, n = Math.floor(merged.length / ratio), out = new Float32Array(n);
          for (let i = 0; i < n; i++) out[i] = merged[Math.floor(i * ratio)]; return { d: out, r: 16000 }; })();
        // 2.0.6 VAD trim (16k mono already): strip dead air, reject
        // <250ms speech as noise -> resume reading / quiet close.
        const _vad = window.__bazVadTrim(_ds.d, _ds.r);
        window.__bazMicDiag.vadSpeechMs = _vad.speechMs;
        window.__bazMicDiag.vadEngine = window.__bazVadConfig.engine;
        if (_vad.speechMs < 250) { state.pcmChunks = [];
          if (window.__bazResumePlayback && window.__bazResumePlayback()) return;
          if (window.__setBazState) window.__setBazState("idle", "M pa tande w, repete sa.");
          return; }
        _ds.d = _vad.pcm;
        // 1.9.0 safe gain: peak-normalize quiet/distant speech (cap 8x, soft clip)
        let _pk = 0; for (let i = 0; i < _ds.d.length; i++) _pk = Math.max(_pk, Math.abs(_ds.d[i]));
        let _rms = 0; for (let i = 0; i < _ds.d.length; i++) _rms += _ds.d[i] * _ds.d[i];
        _rms = Math.sqrt(_rms / Math.max(1, _ds.d.length));
        window.__bazMicDiag.peakDbfs = _pk > 0 ? Number((20 * Math.log10(_pk)).toFixed(1)) : null;
        window.__bazMicDiag.rmsDbfs = _rms > 0 ? Number((20 * Math.log10(_rms)).toFixed(1)) : null;
        const _gain = _pk > 0.001 ? Math.min(8, 0.89 / _pk) : 1;
        window.__bazMicDiag.gainApplied = Number(_gain.toFixed(2));
        if (_gain > 1.05) for (let i = 0; i < _ds.d.length; i++) _ds.d[i] = Math.tanh(_ds.d[i] * _gain);
        try { window.__bazLastSpeakerSim = window.__bazSpeakerSim
          ? window.__bazSpeakerSim(_ds.d, _ds.r) : null; } catch (_) { window.__bazLastSpeakerSim = null; }
        const wav = SDK.encodeWavBlob(_ds.d, _ds.r);
        if (window.__setBazState) window.__setBazState("thinking", "M ap reflechi...");
        await submitAudioFile(wav, "mic.wav");
      } else {
        if (window.__setBazState) window.__setBazState("idle", "M pa tande w, repete sa.");
        setTimeout(() => { if (!state.busy && !state.recording && window.__setBazState) window.__setBazState("idle", ""); }, 2200);
      }
      state.pcmChunks = [];
      return;
    }

    if (!_forceRecordOnce && _startNativeStt()) return; // on-device-first; recording = fallback
    _forceRecordOnce = false;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert(window.__bazErr("mic"));
      return;
    }
    if (!window.__bazPausePlaybackForListen("mic-record")) voiceController.stopAll();
    _unlockMobileAudio();
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true, // P0-3: suppress speaker/TV echo before Whisper STT
          noiseSuppression: true, // P0-3: suppress background music/noise hallucinations
          autoGainControl: true,
          channelCount: 1,
          sampleRate: { ideal: 16000 },
        },
      });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new AudioCtx();
      if (state.audioCtx.state === "suspended") {
        await state.audioCtx.resume();
      }
      state.sampleRate = state.audioCtx.sampleRate || 16000;
      const source = state.audioCtx.createMediaStreamSource(state.stream);
      state.processor = state.audioCtx.createScriptProcessor(4096, 1, 1);
      state.pcmChunks = [];
      _vadHeardSpeech = false;
      _vadLastSound = Date.now();
      let _noiseFloor = 0.004, _peakRms = 0, _vadAboveSince = 0;
      try { const tr = state.stream.getAudioTracks()[0];
        window.__bazMicDiag.route = (tr && tr.label) || "";
        window.__bazMicDiag.sampleRate = state.sampleRate; } catch (_) {}
      state.processor.onaudioprocess = (e) => {
        if (!state.recording) return;
        const samples = e.inputBuffer.getChannelData(0);
        state.pcmChunks.push(new Float32Array(samples));
        let sum = 0;
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
        const rms = Math.sqrt(sum / samples.length);
        if (rms > _peakRms) _peakRms = rms;
        // 2.0.6 barge-in threshold: was 0.006/noise*2.5 (any noise cut
        // reading). Now higher floor + sustained speech (below).
        const thresh = Math.max(0.012, _noiseFloor * 3.5);
        window.__bazMicDiag.threshold = Number(thresh.toFixed(4));
        window.__bazMicDiag.rmsPeak = Number(_peakRms.toFixed(4));
        window.__bazMicDiag.engine = "record-server";
        if (rms > thresh) {
          if (!_vadAboveSince) _vadAboveSince = Date.now();
          // Sustained speech >=350ms only: a cough/click/TV blip is not
          // an instruction and must not end the turn or the reading.
          if (Date.now() - _vadAboveSince >= 350) _vadHeardSpeech = true;
          if (_vadHeardSpeech) _vadLastSound = Date.now();
        } else {
          _vadAboveSince = 0;
          if (!_vadHeardSpeech) _noiseFloor = _noiseFloor * 0.95 + rms * 0.05;
          if (_vadHeardSpeech && Date.now() - _vadLastSound >= _silenceMs(promptInput && promptInput.value)) {
          if (window.__setBazState) window.__setBazState("thinking", "M ap transkri sa w di a...");
          toggleMic(); // silence ~1.2s: auto process, release mic
          } else if (!_vadHeardSpeech && Date.now() - _vadLastSound >= 5500) {
          // 5-6s no-answer: close mic, idle, do not submit silence
          window.__bazNoAnswerClose = true;
          toggleMic();
          }
        }
      };
      source.connect(state.processor);
      state.processor.connect(state.audioCtx.destination);
      state.recording = true;
      MicOwner.retries = 0;
      MicOwner.transition(window.__bazHandsFree ? "HANDSFREE_LISTENING" : "LISTENING", "mic-start");
      micBtn.classList.add("recording");
      if (window.__setBazState) window.__setBazState("listening", "Pale ave m.");
      _startMicMeter(state.audioCtx, source);
    } catch (_) {
      if (window.__setBazState) window.__setBazState("idle", "M pa tande w, repete sa.");
      setTimeout(() => { if (!state.busy && !state.recording && window.__setBazState) window.__setBazState("idle", ""); }, 2200);
    }
  }

  micBtn.addEventListener("click", toggleMic);
  if (audioUploadInput) {
    audioUploadInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) {
        submitAudioFile(file, file.name);
        e.target.value = "";
      }
    });
  }

  // Multimodal Attachments: Photos, Screenshots, PDFs, Documents, Sounds & Links
  const attachBtn = $("attach-btn");
  const fileUploadInput = $("file-upload-input");
  const attachmentBar = $("attachment-bar");
  const attachmentThumb = $("attachment-thumb");
  const attachmentName = $("attachment-name");
  const attachmentRemoveBtn = $("attachment-remove-btn");
  let pendingAttachment = null;

  function clearPendingAttachment() {
    pendingAttachment = null;
    if (attachmentBar) attachmentBar.hidden = true;
    if (attachmentThumb) {
      attachmentThumb.hidden = true;
      attachmentThumb.src = "";
    }
    if (attachmentName) attachmentName.textContent = "";
    if (fileUploadInput) fileUploadInput.value = "";
  }

  function setPendingAttachment(file) {
    if (!file) return;
    pendingAttachment = file;
    const isImg = /^image\//i.test(file.type || "") || /\.(png|jpe?g|webp|gif)$/i.test(file.name || "");
    const isAudio = /^audio\//i.test(file.type || "") || /\.(mp3|wav|m4a|ogg|webm|flac|aac)$/i.test(file.name || "");
    const icon = isImg ? "🖼 " : isAudio ? "🎧 " : /\.pdf$/i.test(file.name || "") ? "📕 " : "📄 ";
    if (attachmentName) attachmentName.textContent = `${icon}${file.name || "fichye"}`;
    if (attachmentThumb) {
      if (isImg) {
        const reader = new FileReader();
        reader.onload = () => {
          attachmentThumb.src = String(reader.result || "");
          attachmentThumb.hidden = false;
        };
        reader.readAsDataURL(file);
      } else {
        attachmentThumb.hidden = true;
        attachmentThumb.src = "";
      }
    }
    if (attachmentBar) attachmentBar.hidden = false;
  }

  async function compressImageIfNeeded(file) {
    if (!/^image\//i.test(file.type || "") || file.size < 450 * 1024) return file;
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
      return blob ? new File([blob], (file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
    } catch (_) {
      return file;
    }
  }

  async function submitAnalyze({ file, url, message }) {
    voiceController.stopAll();
    const apiBase = (state.apiUrl || DEFAULT_ORIGIN).replace(/\/+$/, "");
    const userLabel = message || (file ? `📎 Analize: ${file.name}` : `🔗 Analize lyen: ${url}`);
    state.messages.push({ role: "user", content: userLabel });
    renderChat();
    scrollChatIfNearBottom(true);
    setSendBusy(true);
    if (typeof window.__setBazState === "function") {
      window.__setBazState("thinking", file ? "M ap analize fichye a pou ou..." : "M ap analize lyen an pou ou...");
    }
    try {
      const liveLoc = await getLiveLocationContext();
      const history = state.messages.slice(-7, -1).map((m) => ({ role: m.role, content: m.content }));
      const researchBtnEl = $("research-mode-btn");
      const researchOn = Boolean(researchBtnEl && researchBtnEl.getAttribute("aria-pressed") === "true");
      let resp;
      if (file) {
        const prepared = await compressImageIfNeeded(file);
        const fd = new FormData();
        fd.append("file", prepared, prepared.name || "file");
        fd.append("message", message || "");
        fd.append("history_json", JSON.stringify(history));
        fd.append("language", getUserLanguage());
        fd.append("user_location", getApproxLocationHint());
        if (liveLoc.coords) fd.append("location_coords", JSON.stringify(liveLoc.coords));
        fd.append("user_memory", buildUserMemorySummary());
        fd.append("device_clock", getDeviceClockString());
        fd.append("research_mode", String(researchOn || true));
        resp = await fetch(`${apiBase}/api/analyze`, { method: "POST", body: fd });
      } else {
        resp = await fetch(`${apiBase}/api/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "link",
            url,
            message: message || "",
            history,
            language: getUserLanguage(),
            user_location: getApproxLocationHint(),
            location_coords: liveLoc.coords,
            user_memory: buildUserMemorySummary(),
            device_clock: getDeviceClockString(),
            research_mode: researchOn || true,
          }),
        });
      }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      state.lastResult = data;
      state.messages.push({
        role: "assistant",
        content: data.response || "Analiz fini.",
        backend: data.backend || "cloud",
        route_reason: data.route_reason,
        latency_ms: data.latency_ms,
        isReport: Boolean(data.is_report),
        expandedSearch: true,
        userText: message || userLabel,
        sources: Array.isArray(data.sources) ? data.sources : [],
        suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
        rawResult: data,
      });
      if (typeof window.__saveBazConversation === "function") window.__saveBazConversation();
      renderChat();
      if (localStorage.getItem("baz_auto_speak")!=="false" && data.tts_text) {
        speakBazText(data.tts_text);
      }
    } catch (err) {
      state.messages.push({
        role: "assistant",
        content: `Erè pandan analiz la: ${err.message || err}`,
        backend: "local",
      });
      renderChat();
    } finally {
      setSendBusy(false);
      if (typeof window.__setBazState === "function") window.__setBazState("idle", "");
    }
  }

  if (attachBtn && fileUploadInput) {
    attachBtn.addEventListener("click", () => fileUploadInput.click());
    fileUploadInput.addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) setPendingAttachment(f);
    });
  }
  if (attachmentRemoveBtn) attachmentRemoveBtn.addEventListener("click", clearPendingAttachment);

  // Paste screenshots directly from clipboard
  promptInput.addEventListener("paste", (e) => {
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (const item of items) {
      if (item.kind === "file" && /^image\//i.test(item.type)) {
        const f = item.getAsFile();
        if (f) {
          setPendingAttachment(new File([f], `screenshot-${Date.now()}.png`, { type: f.type }));
          break;
        }
      }
    }
  });

  // Drag-and-drop photos, PDFs, documents & sounds onto the chat window
  if (chatStream) {
    chatStream.addEventListener("dragover", (e) => {
      e.preventDefault();
      chatStream.classList.add("drag-over");
    });
    chatStream.addEventListener("dragleave", () => chatStream.classList.remove("drag-over"));
    chatStream.addEventListener("drop", (e) => {
      e.preventDefault();
      chatStream.classList.remove("drag-over");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) setPendingAttachment(f);
    });
  }

  $("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = promptInput.value.trim();
    promptInput.value = "";
    autoResizeInput();
    updateRoutePreview();
    if (pendingAttachment) {
      const file = pendingAttachment;
      clearPendingAttachment();
      submitAnalyze({ file, message: val });
      return;
    }
    const urlMatch = val.match(/https?:\/\/[^\s)]+/i);
    if (urlMatch && navigator.onLine !== false && modeSelect.value !== "local_only") {
      submitAnalyze({ url: urlMatch[0], message: val });
      return;
    }
    submitText(val);
  });

  promptInput.addEventListener("input", autoResizeInput);

  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("chat-form").requestSubmit();
    }
  });

  $("clear-chat-btn").addEventListener("click", () => {
    voiceController.stopAll();
    if (activeChatAbort) {
      try { activeChatAbort.abort(); } catch (_) {}
      activeChatAbort = null;
    }
    state.messages = [];
    renderChat();
  });

  // ================================================================
  // 4-TIER VOICE ENGINE: Fatiman Kreyòl -> Server -> AndroidTTS -> Browser
  // ================================================================
  const FATIMAN_URL_KEY = "baz_fatiman_url";
  const FATIMAN_VOICE_KEY = "baz_fatiman_voice";
  const SPEECH_RATE_KEY = "baz_speech_rate";
  const SPEECH_PITCH_KEY = "baz_speech_pitch";
  const PERSONALITY_KEY = "baz_personality";
  const FONT_SIZE_KEY = "baz_font_size";
  const CURRENT_APP_VERSION = "__BAZ_VERSION__";

  const fatimanUrlInput = $("fatiman-url-input");
  const pingFatimanBtn = $("ping-fatiman-btn");
  const fatimanStatus = $("fatiman-status");
  const fatimanVoiceSelect = $("fatiman-voice-select");
  const personalitySelect = $("personality-select");
  const speechRateRange = $("speech-rate-range");
  const speechRateLabel = $("speech-rate-label");
  const speechPitchRange = $("speech-pitch-range");
  const speechPitchLabel = $("speech-pitch-label");
  const fontSizeSelect = $("font-size-select");
  const clearCacheBtn = $("clear-cache-btn");
  const checkUpdateBtn = $("check-update-btn");
  const updateStatus = $("update-status");
  const fbGoodBtn = $("fb-good-btn");
  const fbBadBtn = $("fb-bad-btn");
  const feedbackComment = $("feedback-comment");
  const sendFeedbackBtn = $("send-feedback-btn");
  const feedbackStatus = $("feedback-status");

  let selectedFeedbackRating = null;

  function getFatimanUrl() {
    try { return (localStorage.getItem(FATIMAN_URL_KEY) || "").trim().replace(/\/+$/, ""); } catch (_) { return ""; }
  }
  function getFatimanVoice() {
    try { return localStorage.getItem(FATIMAN_VOICE_KEY) || "female2"; } catch (_) { return "female2"; }
  }
  function getSpeechRate() {
    try {
      const r = parseFloat(localStorage.getItem(SPEECH_RATE_KEY) || "0.95");
      return Number.isFinite(r) ? Math.max(0.7, Math.min(1.3, r)) : 0.95;
    } catch (_) { return 0.95; }
  }
  function getSpeechPitch() {
    try {
      const p = parseFloat(localStorage.getItem(SPEECH_PITCH_KEY) || "0.90");
      return Number.isFinite(p) ? Math.max(0.8, Math.min(1.2, p)) : 0.90;
    } catch (_) { return 1.0; }
  }
  function getPersonality() {
    try { return localStorage.getItem(PERSONALITY_KEY) || "vibrant"; } catch (_) { return "vibrant"; }
  }
  function getExpressiveTemperature() {
    const p = getPersonality();
    return p === "vibrant" ? 0.82 : p === "natural" ? 0.72 : 0.62;
  }

  function formatAndroidVoiceStatus() {
    try {
      if (window.AndroidTTS && typeof window.AndroidTTS.getVoiceInfo === "function") {
        const info = String(window.AndroidTTS.getVoiceInfo() || "");
        if (/^ht/i.test(info)) return `Android Kreyòl (${info})`;
        if (info && info !== "unavailable") return `Android (${info} backup — konekte Fatiman pou vwa Kreyòl)`;
      }
    } catch (_) {}
    return "Android TTS";
  }

  const _TTS_BCP47 = {
    ht: "ht-HT", fr: "fr-FR", es: "es-ES", pt: "pt-BR", "pt-BR": "pt-BR", en: "en-US",
    de: "de-DE", it: "it-IT", ar: "ar-SA", zh: "zh-CN", ja: "ja-JP", ko: "ko-KR",
    hi: "hi-IN", ru: "ru-RU", nl: "nl-NL", sv: "sv-SE", pl: "pl-PL", tr: "tr-TR", vi: "vi-VN", sw: "sw-KE",
  };
  function _detectSpeechLang(text, explicitLang) {
    const raw = String(explicitLang || getUserLanguage() || "ht").trim();
    const lc = raw.toLowerCase();
    if (lc && lc !== "auto" && lc !== "ht") return lc === "pt-br" ? "pt-BR" : lc;
    const s = String(text || "");
    if (/[\u0600-\u06FF]/.test(s)) return "ar";
    if (/[\u4E00-\u9FFF]/.test(s)) return "zh";
    if (/[\u3040-\u30FF]/.test(s)) return "ja";
    if (/[\uAC00-\uD7AF]/.test(s)) return "ko";
    if (/[\u0900-\u097F]/.test(s)) return "hi";
    if (/[\u0400-\u04FF]/.test(s)) return "ru";
    const htHits = (s.match(/\b(mwen|kreyòl|ayiti|bonjou|mèsi|kijan|kounye a|paske|bagay|anpil|poukisa|pou|nan|ak|yo)\b/gi) || []).length;
    if (lc === "ht" && htHits >= 1) return "ht";
    if (htHits >= 2) return "ht";
    const esHits = (s.match(/\b(el|la|los|las|para|con|una|qué|cómo|pero|también|gracias|hola|está|están)\b/gi) || []).length;
    const ptHits = (s.match(/\b(não|você|para|com|uma|obrigado|olá|está|estão|também|isso|muito|como|tudo)\b/gi) || []).length;
    const frHits = (s.match(/\b(le|la|les|des|est|sont|avec|pour|dans|merci|bonjour|très|mais|c'est|vous|nous)\b/gi) || []).length;
    const enHits = (s.match(/\b(the|and|that|have|with|this|from|your|about|what|when|where|thank|hello|there)\b/gi) || []).length;
    const maxHit = Math.max(esHits, ptHits, frHits, enHits);
    if (maxHit >= 3 && maxHit > htHits * 2) {
      if (ptHits === maxHit) return "pt-BR";
      if (esHits === maxHit) return "es";
      if (frHits === maxHit) return "fr";
      if (enHits === maxHit) return "en";
    }
    return "ht";
  }

  async function speakBazText(rawText, callbacks = {}) {
    window.__bazSpeakBazText = speakBazText;
    const speechLang = _detectSpeechLang(rawText, callbacks.lang);
    const isKreyolSpeech = speechLang === "ht";
    const _stripped = SDK.stripMarkdownForTTS(rawText);
    const _baseTts = isKreyolSpeech
      ? (window.__bazPronApply ? window.__bazPronApply(window.__bazExpressiveText ? window.__bazExpressiveText(_stripped) : _stripped) : _stripped)
      : _stripped;
    const ttsText = isKreyolSpeech && window.__bazPrepPronounce ? window.__bazPrepPronounce(_baseTts) : _baseTts;
    if (!ttsText) return;
    // 2.0.6 sentence queue: idx = sentence being spoken, so a barge-in
    // pause resumes at THIS sentence, not the article start.
    let _session = callbacks._session || null;
    if (!_session) {
      const _sents = _splitSentences(ttsText);
      _session = { sentences: _sents, idx: 0, speaking: false, paused: false,
                   owner: (callbacks.owner != null ? callbacks.owner : null),
                   callbacks: { onStart: callbacks.onStart, onEnd: callbacks.onEnd, onError: callbacks.onError, lang: speechLang, _streaming: Boolean(callbacks._streaming) } };
      _playback = _session;
      if (_sents.length > 1) return speakBazText(_sents[0], { ...callbacks, lang: speechLang, _session });
    }
    _session.speaking = true; _session.startedAt = Date.now();
    if (_session.idx === 0) {
      try { if (typeof bazWakeLock === "function") bazWakeLock(true); } catch (_) {}
      try { if (window.AndroidSystem && window.AndroidSystem.notifyTtsStarted) window.AndroidSystem.notifyTtsStarted(); } catch (_) {}
      if (typeof pauseWakeListener === "function") pauseWakeListener();
    }
    const _cb = _session.callbacks || {};
    callbacks = { ...callbacks,
      onStart: (n) => { if (_session.idx === 0 && _cb.onStart) _cb.onStart(n); },
      onEnd: () => {
        if (_session.paused) return; // paused mid-sentence: idx stays put
        _session.idx += 1;
        if (_session.idx < _session.sentences.length) {
          speakBazText(_session.sentences[_session.idx], { ..._cb, _session });
        } else {
          _session.speaking = false;
          if (_playback === _session) _playback = null;
          try { if (window.AndroidSystem && window.AndroidSystem.notifyTtsFinished) window.AndroidSystem.notifyTtsFinished(); } catch (_) {}
          if (typeof wakeEnabled !== "undefined" && wakeEnabled && !document.hidden && !state.recording && !state.busy) {
            setTimeout(() => {
              if (wakeEnabled && !document.hidden && !state.recording && !state.busy && !(_playback && _playback.speaking)) {
                if (typeof startWakeListener === "function") startWakeListener();
              }
            }, 450);
          }
          if (_cb.onEnd) _cb.onEnd();
        }
      },
      onError: (e) => { _session.speaking = false;
        if (_playback === _session) _playback = null;
        try { if (window.AndroidSystem && window.AndroidSystem.notifyTtsFinished) window.AndroidSystem.notifyTtsFinished(); } catch (_) {}
        if (_cb.onError) _cb.onError(e); } };
    const rate = getSpeechRate();
    const pitch = getSpeechPitch();
    const personality = getPersonality();
    const plan = typeof SDK.planExpressiveProsody === "function"
      ? SDK.planExpressiveProsody(ttsText, { baseRate: rate, basePitch: pitch, personality })
      : [{ text: ttsText, rate, pitch, pauseMs: 180 }];
    const voiceStatus = $("voice-status");
    const fatimanUrl = getFatimanUrl();

    if (!callbacks._streaming) voiceController.stopAll();
    const myToken = voiceController.playbackToken;
    const isStale = () => myToken !== voiceController.playbackToken;

    // Non-Kreyòl target-language TTS routing (native Android TTS or browser BCP-47 voice)
    // so French, Spanish, Portuguese, English, and other languages use natural target phonetics.
    if (!isKreyolSpeech) {
      const bcp47 = _TTS_BCP47[speechLang] || speechLang || "en-US";
      if (window.AndroidTTS && typeof window.AndroidTTS.speakLang === "function") {
        const playedNativeLang = await new Promise((resolve) => {
          let settled = false;
          const finish = (ok) => { if (!settled) { settled = true; resolve(ok); } };
          const guard = setTimeout(() => finish(false), 18000);
          window.__bazNativeTtsEvent = (ev) => {
            if (!ev || settled) return;
            if (ev.type === "started") {
              voiceController.markSpeakingUi(true);
              if (window.__setBazState) window.__setBazState("speaking", "");
              if (voiceStatus && !isStale()) voiceStatus.textContent = `Vwa: ${bcp47}`;
              try { callbacks.onStart && callbacks.onStart(`Android (${bcp47})`); } catch (_) {}
            } else if (ev.type === "finished") {
              clearTimeout(guard);
              if (!isStale()) {
                try { callbacks.onEnd && callbacks.onEnd(); } catch (_) {}
                if (!(_playback && _playback.speaking)) {
                  voiceController.markSpeakingUi(false);
                  if (window.__setBazState) window.__setBazState("idle", "");
                }
              }
              finish(true);
            } else if (ev.type === "error") {
              clearTimeout(guard);
              finish(false);
            }
          };
          let accepted = false;
          try { accepted = Boolean(window.AndroidTTS.speakLang(ttsText, bcp47, rate, pitch)); } catch (_) {}
          if (!accepted) { clearTimeout(guard); finish(false); }
        });
        if (playedNativeLang || isStale()) return;
      }
      if (typeof window.speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined") {
        const voices = window.speechSynthesis.getVoices() || [];
        const prefix = bcp47.split("-")[0].toLowerCase();
        const match = voices.find((v) => String(v.lang || "").toLowerCase() === bcp47.toLowerCase())
          || voices.find((v) => String(v.lang || "").toLowerCase().startsWith(prefix));
        if (match) {
          const playedWebLang = await new Promise((resolve) => {
            try {
              const u = new SpeechSynthesisUtterance(ttsText);
              u.voice = match;
              u.lang = match.lang || bcp47;
              u.rate = rate;
              u.pitch = pitch;
              u.onstart = () => {
                if (isStale()) return;
                voiceController.markSpeakingUi(true);
                if (window.__setBazState) window.__setBazState("speaking", "");
                if (voiceStatus) voiceStatus.textContent = `Vwa: ${match.lang}`;
                callbacks.onStart && callbacks.onStart(match.name || bcp47);
              };
              u.onend = () => {
                if (!isStale()) {
                  voiceController.markSpeakingUi(false);
                  if (window.__setBazState) window.__setBazState("idle", "");
                  callbacks.onEnd && callbacks.onEnd();
                }
                resolve(true);
              };
              u.onerror = () => resolve(false);
              window.speechSynthesis.speak(u);
            } catch (_) { resolve(false); }
          });
          if (playedWebLang || isStale()) return;
        }
      }
    }

    const voiceId = getFatimanVoice();
    const audioCacheKey = `/__baz_tts_cache__/${encodeURIComponent(voiceId)}/${encodeURIComponent(ttsText.slice(0, 220))}`;

    const playWavBlob = async (blob, labelText, startName) => {
      if (isStale()) return;
      // Seamless Web Audio API pre-roll jitter buffer (~240ms) for streamed chunks
      if (callbacks._streaming && window.BazFatimanOnnx && typeof window.BazFatimanOnnx.createAudioScheduler === "function") {
        if (!window.__bazWebAudioScheduler) {
          window.__bazWebAudioScheduler = window.BazFatimanOnnx.createAudioScheduler({ preRollMs: 240 });
        }
        const ok = await window.__bazWebAudioScheduler.enqueueBlob(blob, plan[0]?.rate || rate, {
          onStart: () => {
            if (isStale()) return;
            voiceController.markSpeakingUi(true);
            if (window.__setBazState) window.__setBazState("speaking", "");
            if (voiceStatus) voiceStatus.textContent = labelText;
            callbacks.onStart && callbacks.onStart(startName);
          },
          onEnd: () => {
            if (!isStale()) {
              if (!(_playback && _playback.speaking)) {
                voiceController.markSpeakingUi(false);
                if (window.__setBazState) window.__setBazState("idle", "");
                if (voiceStatus) voiceStatus.textContent = "Vwa Kreyòl OK";
              }
              callbacks.onEnd && callbacks.onEnd();
            }
          },
        });
        if (ok) return;
      }
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = plan[0]?.rate || rate;
      voiceController.registerAudio(audio, url);
      audio.onplay = () => {
        if (isStale()) { voiceController.stopAll(); return; }
        if (window.__setBazState) window.__setBazState("speaking", "");
        if (voiceStatus) voiceStatus.textContent = labelText;
        callbacks.onStart && callbacks.onStart(startName);
      };
      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (voiceController.activeAudio === audio) voiceController.activeAudio = null;
        if (!isStale()) {
          voiceController.markSpeakingUi(false);
          if (window.__setBazState) window.__setBazState("idle", "");
          if (voiceStatus) voiceStatus.textContent = "Vwa Kreyòl OK";
          callbacks.onEnd && callbacks.onEnd();
        }
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        if (voiceController.activeAudio === audio) voiceController.activeAudio = null;
        voiceController.markSpeakingUi(false);
      };
      await audio.play();
    };

    const readCachedClip = async () => {
      try {
        if ("caches" in window) {
          const ac = await caches.open("baz-tts-audio-cache-v1");
          const hit = await ac.match(audioCacheKey);
          if (hit) return await hit.blob();
        }
      } catch (_) {}
      return null;
    };

    const saveCachedClip = async (blob) => {
      try {
        if ("caches" in window && blob && blob.size > 0 && blob.size < 4 * 1024 * 1024) {
          const ac = await caches.open("baz-tts-audio-cache-v1");
          await ac.put(audioCacheKey, new Response(blob, { headers: { "Content-Type": "audio/wav" } }));
        }
      } catch (_) {}
    };

    // Instant cached audio clip check (works for both on-device and server voices!)
    const cachedBlob = await readCachedClip();
    if (isStale()) return;
    if (cachedBlob) {
      try {
        await playWavBlob(cachedBlob, `Vwa: Fatiman Kreyòl (${voiceId} · kach)`, "Fatiman Kreyòl");
        return;
      } catch (_) {}
      if (isStale()) return;
    }

    let fallbackReason = "";

    // 2.5.21 hybrid: OpenRouter free TTS first ONLY with user's own key +
    // online; Worker caps TTFA 2s. 60s circuit breaker prevents per-sentence
    // stalls when free tier returns 402/429/5xx/empty.
    try {
      var _orKey = (localStorage.getItem("baz_openrouter_key") || "").trim();
      var _orCool = Number(window.__bazOrTtsCooldownUntil || 0);
      if (_orKey && navigator.onLine !== false && Date.now() >= _orCool) {
        var apiBase = ((typeof state!=="undefined" && state.apiUrl) || DEFAULT_ORIGIN).replace(/\/+$/,"");
        var _rp = {}; try { _rp = JSON.parse(localStorage.getItem("baz_region_profile") || "{}"); } catch (_) {}
        var _ctl = new AbortController(); var _tm = setTimeout(function(){ try { _ctl.abort(); } catch (_) {} }, 2400);
        try {
          var _r = await fetch(apiBase + "/api/tts", { method:"POST", signal:_ctl.signal,
            headers:{ "Content-Type":"application/json", "x-baz-openrouter-key":_orKey },
            body: JSON.stringify({ text: ttsText, voice: voiceId, region: _rp.region_id || "" }) });
          if (_r.ok && !isStale()) {
            var _d = await _r.json();
            if (_d && _d.audio_base64) {
              var _bin = atob(_d.audio_base64), _bytes = new Uint8Array(_bin.length);
              for (var _i=0;_i<_bin.length;_i++) _bytes[_i]=_bin.charCodeAt(_i);
              var _mime = (_d.audio_format === "wav") ? "audio/wav" : "audio/mpeg";
              window.__bazOrTtsCooldownUntil = 0;
              await playWavBlob(new Blob([_bytes],{type:_mime}),
                "Vwa: OpenRouter gratis (" + (_d.model||"") + ")", "OpenRouter");
              return;
            }
            window.__bazOrTtsCooldownUntil = Date.now() + 60000;
            fallbackReason = "OpenRouter TTS: " + ((_d && _d.fallback && _d.fallback.reason) || "pa gen odyo");
          } else {
            window.__bazOrTtsCooldownUntil = Date.now() + 60000;
            fallbackReason = "OpenRouter TTS HTTP " + _r.status;
          }
        } finally {
          clearTimeout(_tm);
        }
      }
    } catch (_e) {
      window.__bazOrTtsCooldownUntil = Date.now() + 60000;
      fallbackReason = "OpenRouter TTS: " + String(_e && _e.name || _e);
    }
    if (isStale()) return;

    // Phase 2 Tier 0: native Fatiman (onnxruntime-android) inside the APK.
    // WebView WASM is never attempted when the native bridge + embedded
    // model are present; native errors surface visibly, never silently.
    // Shared contract: JS -> NativeBridge.speak(text,voiceId,rate,pitch);
    // native -> __bazNativeTtsEvent started/finished/error(reason).
    // AndroidTTS.speakNative is the backward-compatible alias only.
    const nativeBridge = (window.NativeBridge && typeof window.NativeBridge.speak === "function")
      ? window.NativeBridge
      : (window.AndroidTTS && typeof window.AndroidTTS.speakNative === "function" ? window.AndroidTTS : null);
    const nativePresent = Boolean(nativeBridge
      && typeof nativeBridge.hasNativeModel === "function" && nativeBridge.hasNativeModel());
    const tryNativeFatiman = async () => {
      if (!nativePresent) return false;
      const spoken = window.BazFatimanOnnx && typeof window.BazFatimanOnnx.normalizeText === "function"
        ? window.BazFatimanOnnx.normalizeText(ttsText) : ttsText;
      if (voiceStatus) voiceStatus.textContent = `Ap jenere vwa Kreyòl natif sou aparèy la (${voiceId})...`;
      return await new Promise((resolve) => {
        let settled = false;
        const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
        const timer = setTimeout(() => {
          fallbackReason = "Fatiman natif: tan fini (180s)";
          done(false);
        }, 180000);
        window.__bazNativeTtsEvent = (ev) => {
          if (!ev || settled) return;
          if (ev.type === "started") {
            if (voiceStatus && !isStale()) voiceStatus.textContent = `Vwa: Fatiman Natif Offline (${ev.voiceId || voiceId})`;
            voiceController.markSpeakingUi(true);
            if (window.__setBazState) window.__setBazState("speaking", "");
            try { callbacks.onStart && callbacks.onStart("Fatiman Natif"); } catch (_) {}
          } else if (ev.type === "finished") {
            clearTimeout(timer);
            if (!isStale()) {
              try { callbacks.onEnd && callbacks.onEnd(); } catch (_) {}
              const _more = typeof _playback !== "undefined" && _playback && _playback.speaking;
              if (!_more) {
                voiceController.markSpeakingUi(false);
                if (window.__setBazState) window.__setBazState("idle", "");
                if (voiceStatus) voiceStatus.textContent = "Vwa Kreyòl OK (natif)";
                if (window.__bazConversationFollowUp) window.__bazConversationFollowUp(ttsText);
              }
            }
            done(true);
          } else if (ev.type === "cancelled") {
            clearTimeout(timer);
            if (!isStale()) {
              voiceController.markSpeakingUi(false);
              if (window.__setBazState) window.__setBazState("idle", "Kanpe.");
              if (voiceStatus) voiceStatus.textContent = "Vwa kanpe.";
            }
            done(true);
          } else if (ev.type === "error") {
            clearTimeout(timer);
            fallbackReason = `Fatiman natif erè: ${String(ev.error || "enkoni").slice(0, 120)}`;
            if (voiceStatus && !isStale()) voiceStatus.textContent = fallbackReason;
            const diagEl = $("onnx-diag");
            if (diagEl && nativeBridge.getNativeDiag) diagEl.textContent = `APK=offline-embedded | ${nativeBridge.getNativeDiag()} | app=__BAZ_VERSION__`;
            done(false);
          }
        };
        try {
          if (window.NativeBridge && typeof window.NativeBridge.speak === "function") {
            window.NativeBridge.speak(spoken, voiceId, rate, pitch);
          } else {
            window.AndroidTTS.speakNative(spoken, voiceId, rate, pitch);
          }
        } catch (err) {
          clearTimeout(timer);
          fallbackReason = `Fatiman natif erè: ${String(err?.message || err).slice(0, 120)}`;
          done(false);
        }
      });
    };

    const tryOnDeviceFatiman = async () => {
      if (!window.BazFatimanOnnx) { fallbackReason = "ONNX pa chaje"; return false; }
      try {
        const st = await window.BazFatimanOnnx.checkStatus();
        if (isStale()) return true;
        if (!st.downloaded) {
          fallbackReason = st.cachedCount > 0
            ? `ONNX enkonplè ${st.cachedCount}/${st.totalCore}`
            : "ONNX pa telechaje";
          return false;
        }
        if (voiceStatus) voiceStatus.textContent = `Ap jenere vwa Kreyòl sou aparèy la (${voiceId})...`;
        const wavBlob = await window.BazFatimanOnnx.synthesizeWav(
          ttsText,
          voiceId,
          (msg) => { if (voiceStatus && !isStale()) voiceStatus.textContent = msg; },
          { temperature: getExpressiveTemperature() }
        );
        if (isStale()) return true;
        await saveCachedClip(wavBlob);
        await playWavBlob(wavBlob, `Vwa: Fatiman Sou Aparèy (${voiceId})`, "Fatiman Offline");
        return true;
      } catch (err) {
        const msg = String(err?.message || err || "erè").slice(0, 120);
        fallbackReason = `ONNX erè: ${msg}`;
        if (voiceStatus && !isStale()) {
          voiceStatus.textContent = `Erè vwa sou aparèy la: ${msg}`;
        }
        const onnxStEl = $("onnx-status");
        if (onnxStEl) onnxStEl.textContent = `Erè ONNX: ${msg}`;
        return false;
      }
    };

    const tryRemoteFatiman = async () => {
      if (!fatimanUrl) {
        if (!fallbackReason) fallbackReason = "pa gen sèvè Fatiman";
        return false;
      }
      if (voiceStatus) voiceStatus.textContent = `Ap chaje vwa Fatiman (${voiceId})...`;
      let timer = null;
      try {
        const ab = new AbortController();
        voiceController.activeAbort = ab;
        timer = setTimeout(() => { try { ab.abort(); } catch (_) {} }, 4500);
        const resp = await fetch(`${fatimanUrl}/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ab.signal,
          body: JSON.stringify({ text: ttsText, voice: voiceId }),
        });
        if (voiceController.activeAbort === ab) voiceController.activeAbort = null;
        if (isStale()) return true;
        if (resp.ok) {
          const blob = await resp.blob();
          if (isStale()) return true;
          await saveCachedClip(blob);
          await playWavBlob(blob, `Vwa: Fatiman Kreyòl (${voiceId})`, "Fatiman Kreyòl");
          return true;
        }
        fallbackReason = `sèvè HTTP ${resp.status}`;
      } catch (err) {
        if (isStale()) return true;
        fallbackReason = (fallbackReason ? `${fallbackReason} · ` : "") + "sèvè pa reponn";
      } finally {
        if (timer) clearTimeout(timer);
      }
      return false;
    };

    // Default to on-device Fatiman FIRST when downloaded (fastest, avoids slow tunnels & eSpeak)
    let preferOnDevice = true;
    try {
      const savedPref = localStorage.getItem("baz_tts_prefer_ondevice");
      if (savedPref === "false") preferOnDevice = false;
    } catch (_) {}

    if (nativePresent) {
      // Native APK: native Fatiman or a visible error. Never WebView WASM,
      // never silent fr-HT/system fallback (Handoff 1/2 gate).
      if (await tryNativeFatiman()) return;
      if (isStale()) return;
      voiceController.markSpeakingUi(false);
      if (window.__setBazState) window.__setBazState("idle", "");
      if (voiceStatus) voiceStatus.textContent = fallbackReason || "Fatiman natif erè: enkoni";
      callbacks.onError && callbacks.onError(fallbackReason || "native-tts-error");
      return;
    }
    if (preferOnDevice) {
      if (await tryOnDeviceFatiman()) return;
      if (isStale()) return;
      if (await tryRemoteFatiman()) return;
      if (isStale()) return;
    } else {
      if (await tryRemoteFatiman()) return;
      if (isStale()) return;
      if (await tryOnDeviceFatiman()) return;
      if (isStale()) return;
    }

    // Tier 3: Native Android TTS bridge inside APK (expressive per-sentence pitch, rate & pauses)
    if (window.AndroidTTS && typeof window.AndroidTTS.speak === "function") {
      try {
        let activeTag = "";
        try {
          if (typeof window.AndroidTTS.getVoiceInfo === "function") {
            activeTag = String(window.AndroidTTS.getVoiceInfo() || "").toLowerCase();
          }
        } catch (_) {}
        const needsAsciiFold = !activeTag.startsWith("ht") && !activeTag.startsWith("fr");
        const foldBasic = (txt) => String(txt || "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/['’]/g, " ")
          .replace(/\s{2,}/g, " ")
          .trim();
        const androidPlan = needsAsciiFold
          ? plan.map((seg) => ({ ...seg, text: foldBasic(seg.text) }))
          : plan;
        const androidText = needsAsciiFold ? foldBasic(ttsText) : ttsText;

        if (typeof window.AndroidTTS.speakExpressive === "function") {
          window.AndroidTTS.speakExpressive(JSON.stringify(androidPlan));
        } else {
          if (typeof window.AndroidTTS.setSpeechRate === "function") {
            window.AndroidTTS.setSpeechRate(rate);
          }
          if (typeof window.AndroidTTS.setPitch === "function") {
            window.AndroidTTS.setPitch(pitch);
          }
          window.AndroidTTS.speak(androidText);
        }
        const label = formatAndroidVoiceStatus();
        if (voiceStatus) {
          voiceStatus.textContent = fallbackReason ? `Vwa: ${label} [${fallbackReason}]` : `Vwa: ${label}`;
        }
        voiceController.markSpeakingUi(true);
        if (window.__setBazState) window.__setBazState("speaking", "");
        callbacks.onStart && callbacks.onStart(label);
        const totalMs = androidPlan.reduce((acc, seg) => acc + seg.pauseMs, Math.max(1500, androidText.length * 65));
        voiceController.androidTimer = setTimeout(() => {
          if (isStale()) return;
          voiceController.markSpeakingUi(false);
          if (window.__setBazState) window.__setBazState("idle", "");
          callbacks.onEnd && callbacks.onEnd();
        }, Math.min(14000, totalMs));
        return;
      } catch (_) {}
    }

    // Tier 4: Server TTS or Browser speechSynthesis fallback with expressive prosody
    voiceController.markSpeakingUi(true);
    SDK.speakCreoleBrowser(ttsText, {
      apiUrl: hasServerTTS() ? state.apiUrl : null,
      rate,
      pitch,
      personality,
      onStart: (name) => {
        if (isStale()) { voiceController.stopAll(); return; }
        if (voiceStatus) voiceStatus.textContent = `M ap li l pou ou (${name})`;
        voiceController.markSpeakingUi(true);
        if (window.__setBazState) window.__setBazState("speaking", "");
        callbacks.onStart && callbacks.onStart(name);
      },
      onEnd: () => {
        if (isStale()) return;
        voiceController.markSpeakingUi(false);
        if (voiceStatus) voiceStatus.textContent = "Vwa OK";
        if (window.__setBazState) window.__setBazState("idle", "");
        callbacks.onEnd && callbacks.onEnd();
      },
      onError: (err) => {
        if (isStale()) return;
        voiceController.markSpeakingUi(false);
        if (voiceStatus) {
          voiceStatus.textContent = `Pa gen vwa sou aparèy la (${err || "erè"})`;
        }
        callbacks.onError && callbacks.onError(err);
      },
    });
  }

  // Hydrate new Settings controls
  const languageSelect = $("language-select");
  if (languageSelect) {
    languageSelect.value = getUserLanguage();
    languageSelect.addEventListener("change", () => {
      const val = languageSelect.value || "ht";
      try { localStorage.setItem(LANGUAGE_KEY, val); } catch (_) {}
      if (window.AndroidTTS && typeof window.AndroidTTS.setLanguageTag === "function") {
        try { window.AndroidTTS.setLanguageTag(val); } catch (_) {}
      }
    });
  }
  if (personalitySelect) {
    personalitySelect.value = getPersonality();
    personalitySelect.addEventListener("change", () => {
      try { localStorage.setItem(PERSONALITY_KEY, personalitySelect.value); } catch (_) {}
    });
  }
  if (speechPitchRange && speechPitchLabel) {
    const initialPitch = getSpeechPitch();
    speechPitchRange.value = String(initialPitch);
    speechPitchLabel.textContent = initialPitch.toFixed(2);
    speechPitchRange.addEventListener("input", () => {
      const p = parseFloat(speechPitchRange.value) || 1.0;
      speechPitchLabel.textContent = p.toFixed(2);
      try { localStorage.setItem(SPEECH_PITCH_KEY, String(p)); } catch (_) {}
      if (window.AndroidTTS && typeof window.AndroidTTS.setPitch === "function") {
        try { window.AndroidTTS.setPitch(p); } catch (_) {}
      }
    });
  }
  if (fatimanUrlInput) {
    fatimanUrlInput.value = getFatimanUrl();
    fatimanUrlInput.addEventListener("change", () => {
      const val = fatimanUrlInput.value.trim().replace(/\/+$/, "");
      try { localStorage.setItem(FATIMAN_URL_KEY, val); } catch (_) {}
    });
  }
  if (pingFatimanBtn && fatimanUrlInput && fatimanStatus) {
    pingFatimanBtn.addEventListener("click", async () => {
      const val = fatimanUrlInput.value.trim().replace(/\/+$/, "");
      try { localStorage.setItem(FATIMAN_URL_KEY, val); } catch (_) {}
      if (!val) {
        fatimanStatus.textContent = "Antre URL sèvè Fatiman-TTS-v2 a pou vrè vwa Kreyòl.";
        return;
      }
      fatimanStatus.textContent = "Ap verifye sèvè vwa Kreyòl la...";
      try {
        const res = await fetch(`${val}/health`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = await res.json();
        fatimanStatus.textContent = `Konekte! (${d.model || "Fatiman-TTS-v2"} · ${d.sample_rate || 24000} Hz)`;
      } catch (err) {
        fatimanStatus.textContent = `Pa ka konekte ak Fatiman URL la (${err.message}).`;
      }
    });
  }
  if (fatimanVoiceSelect) {
    fatimanVoiceSelect.value = getFatimanVoice();
    fatimanVoiceSelect.addEventListener("change", () => {
      try { localStorage.setItem(FATIMAN_VOICE_KEY, fatimanVoiceSelect.value); } catch (_) {}
    });
  }
  if (speechRateRange && speechRateLabel) {
    const initialRate = getSpeechRate();
    speechRateRange.value = String(initialRate);
    speechRateLabel.textContent = `${initialRate.toFixed(2)}×`;
    speechRateRange.addEventListener("input", () => {
      const r = parseFloat(speechRateRange.value) || 0.95;
      speechRateLabel.textContent = `${r.toFixed(2)}×`;
      try { localStorage.setItem(SPEECH_RATE_KEY, String(r)); } catch (_) {}
      if (window.AndroidTTS && typeof window.AndroidTTS.setSpeechRate === "function") {
        try { window.AndroidTTS.setSpeechRate(r); } catch (_) {}
      }
    });
  }
  if (fontSizeSelect) {
    try {
      const savedSize = localStorage.getItem(FONT_SIZE_KEY) || "md";
      fontSizeSelect.value = savedSize;
      document.documentElement.setAttribute("data-font-size", savedSize);
    } catch (_) {}
    fontSizeSelect.addEventListener("change", () => {
      const val = fontSizeSelect.value;
      document.documentElement.setAttribute("data-font-size", val);
      try { localStorage.setItem(FONT_SIZE_KEY, val); } catch (_) {}
    });
  }
  if (clearCacheBtn) {
    clearCacheBtn.addEventListener("click", () => {
      try { localStorage.removeItem(CACHE_KEY); } catch (_) {}
      state.messages = [];
      renderChat();
      clearCacheBtn.textContent = "Kach efase ✓";
      setTimeout(() => (clearCacheBtn.textContent = "Efase kach & istwa lokal"), 1600);
    });
  }
  if (checkUpdateBtn && updateStatus) {
    checkUpdateBtn.addEventListener("click", async () => {
      checkUpdateBtn.disabled = true;
      updateStatus.textContent = "Ap verifye mizajou...";
      try {
        const apiBase = (state.apiUrl || DEFAULT_ORIGIN).replace(/\/+$/, "");
        const res = await fetch(`${apiBase}/app-version`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = await res.json();
        const latest = String(d.latest_version || APP_VERSION);
        const latestCode = Number(d.version_code || 0);
        let installedCode = APP_VERSION_CODE;
        if (window.AndroidSystem && typeof window.AndroidSystem.getAppVersionCode === "function") {
          const nc = Number(window.AndroidSystem.getAppVersionCode());
          if (nc > 0) installedCode = nc;
        }
        const apkUrl = d.apk_url || d.download_url || `${apiBase}/downloads/baz-v1.5.0.apk`;
        if (latestCode > installedCode) {
          updateStatus.textContent = `Nouvo vèsyon v${latest} disponib! ${d.notes_ht || ""} Ap louvri telechajman an...`;
          if (typeof window.__saveBazResumeState === "function") window.__saveBazResumeState();
          setTimeout(() => {
            if (window.AndroidSystem && typeof window.AndroidSystem.openUrl === "function") {
              window.AndroidSystem.openUrl(apkUrl);
            } else {
              window.open(apkUrl, "_blank", "noopener");
            }
          }, 400);
        } else {
          updateStatus.textContent = `Ou deja gen dènye vèsyon an (v${APP_VERSION}). Peze "Telechaje APK" pou rafrechi san pèdi done.`;
        }
      } catch (_) {
        updateStatus.textContent = "Pa ka verifye mizajou kounye a. Verifye koneksyon w.";
      } finally {
        checkUpdateBtn.disabled = false;
      }
    });
  }
  const reloadAppBtn = $("reload-app-btn");
  if (reloadAppBtn) {
    reloadAppBtn.addEventListener("click", () => {
      if (typeof window.__bazSafeReload === "function") {
        window.__bazSafeReload();
      } else {
        location.reload();
      }
    });
  }
  function selectRating(val) {
    selectedFeedbackRating = val;
    if (fbGoodBtn) fbGoodBtn.setAttribute("aria-pressed", String(val === 5));
    if (fbBadBtn) fbBadBtn.setAttribute("aria-pressed", String(val === 1));
  }
  if (fbGoodBtn) fbGoodBtn.addEventListener("click", () => selectRating(5));
  if (fbBadBtn) fbBadBtn.addEventListener("click", () => selectRating(1));
  if (sendFeedbackBtn && feedbackStatus) {
    sendFeedbackBtn.addEventListener("click", async () => {
      const comment = feedbackComment ? feedbackComment.value.trim() : "";
      if (!selectedFeedbackRating && !comment) {
        feedbackStatus.textContent = "Chwazi 👍 / 👎 oswa ekri yon kòmantè anvan.";
        return;
      }
      feedbackStatus.textContent = "Ap voye...";
      const payload = {
        app_version: CURRENT_APP_VERSION,
        rating: selectedFeedbackRating,
        category: selectedFeedbackRating === 1 ? "creole_quality" : "general",
        comment,
        bot_reply: state.lastResult ? state.lastResult.response : "",
      };
      try {
        const res = await fetch(`${state.apiUrl}/api/feedback`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        feedbackStatus.textContent = "Mèsi! Nou resevwa kòmantè w la.";
        if (feedbackComment) feedbackComment.value = "";
        selectRating(null);
      } catch (_) {
        try {
          const q = JSON.parse(localStorage.getItem("baz_feedback_queue_v1") || "[]");
          q.push(payload);
          localStorage.setItem("baz_feedback_queue_v1", JSON.stringify(q.slice(-20)));
        } catch (_) {}
        feedbackStatus.textContent = "Sove lokalman — ap voye l lè w rekonekte.";
      }
    });
  }

  // On-device Fatiman-TTS-v2-onnx UI controls
  const onnxStatus = $("onnx-status");
  const onnxProgressWrap = $("onnx-progress-wrap");
  const onnxProgressBar = $("onnx-progress-bar");
  const onnxDownloadBtn = $("onnx-download-btn");
  const onnxClearBtn = $("onnx-clear-btn");

  async function refreshOnnxStatus() {
    if (!onnxStatus || !window.BazFatimanOnnx) return;
    try {
      const st = await window.BazFatimanOnnx.checkStatus();
      const diagEl = $("onnx-diag");
      if (diagEl) {
        const hasBridge = Boolean(window.AndroidModel && typeof window.AndroidModel.hasEmbeddedModel === "function");
        const isEmb = Boolean(st.embedded);
        const nb = (window.NativeBridge && typeof window.NativeBridge.getNativeDiag === "function")
          ? window.NativeBridge
          : (window.AndroidTTS && typeof window.AndroidTTS.getNativeDiag === "function" ? window.AndroidTTS : null);
        if (nb) {
          // Gate diag: "native loaded=true" (not wasm), app=__BAZ_VERSION__.
          const nd = String(nb.getNativeDiag() || "");
          diagEl.textContent = `APK=${isEmb ? "offline-embedded" : "bridge-no-model"} | cached=${st.cachedCount}/${st.totalCore} | ${nd} | app=__BAZ_VERSION__`;
          // Preload is async: keep refreshing until loaded=true (or error)
          // so the gate diag never sticks on a stale loaded=false.
          const polls = Number(diagEl.dataset.nativePolls || 0);
          if (!nd.includes("loaded=true") && !nd.includes("error=") && polls < 40) {
            diagEl.dataset.nativePolls = String(polls + 1);
            setTimeout(refreshOnnxStatus, 3000);
          }
        } else {
          diagEl.textContent = `APK=${hasBridge ? (isEmb ? "offline-embedded" : "bridge-no-model") : "thin/web"} | cached=${st.cachedCount}/${st.totalCore} | loaded=${Boolean(st.loaded)} | wasm=${Boolean(st.supported)} | native loaded=false | app=__BAZ_VERSION__`;
        }
      }
      if (!st.supported) {
        onnxStatus.textContent = "Aparèy sa a pa sipòte WebAssembly pou modèl offline.";
        if (onnxDownloadBtn) onnxDownloadBtn.disabled = true;
      } else if (st.embedded) {
        onnxStatus.textContent = "Entegre nan APK a! (9 vwa Kreyòl natif offline — pa bezwen telechaje)";
        if (onnxDownloadBtn) {
          onnxDownloadBtn.hidden = true;
          onnxDownloadBtn.disabled = true;
        }
        if (onnxClearBtn) onnxClearBtn.hidden = true;
        if (onnxProgressWrap) onnxProgressWrap.hidden = true;
        const hasNative = Boolean(window.AndroidTTS && window.AndroidTTS.hasNativeModel && window.AndroidTTS.hasNativeModel());
        if (hasNative && window.AndroidTTS.preloadNative) window.AndroidTTS.preloadNative();
        else if (typeof window.BazFatimanOnnx.preload === "function" && !st.loaded) {
          setTimeout(() => {
            window.BazFatimanOnnx.preload(getFatimanVoice()).catch(() => {});
          }, 800);
        }
      } else if (st.downloaded) {
        onnxStatus.textContent = "Prè sou aparèy la! Vrè vwa Kreyòl offline aktif.";
        if (onnxDownloadBtn) {
          onnxDownloadBtn.hidden = false;
          onnxDownloadBtn.disabled = false;
          onnxDownloadBtn.textContent = "Telechaje vwa ankò";
        }
        if (onnxClearBtn) onnxClearBtn.hidden = false;
        const hasNative = Boolean(window.AndroidTTS && window.AndroidTTS.hasNativeModel && window.AndroidTTS.hasNativeModel());
        if (hasNative && window.AndroidTTS.preloadNative) window.AndroidTTS.preloadNative();
        else if (typeof window.BazFatimanOnnx.preload === "function" && !st.loaded) {
          setTimeout(() => {
            window.BazFatimanOnnx.preload(getFatimanVoice()).catch(() => {});
          }, 800);
        }
      } else if (st.cachedCount > 0) {
        onnxStatus.textContent = `Telechaje an pati (${st.cachedCount}/${st.totalCore}) — peze pou kontinye.`;
        if (onnxDownloadBtn) onnxDownloadBtn.hidden = false;
        if (onnxClearBtn) onnxClearBtn.hidden = false;
      } else {
        onnxStatus.textContent = "Pa telechaje ankò — 100% gratis, san sèvè.";
        if (onnxDownloadBtn) onnxDownloadBtn.hidden = false;
        if (onnxClearBtn) onnxClearBtn.hidden = false;
      }
    } catch (_) {}
  }

  if (onnxDownloadBtn && window.BazFatimanOnnx) {
    onnxDownloadBtn.addEventListener("click", async () => {
      onnxDownloadBtn.disabled = true;
      if (onnxProgressWrap) onnxProgressWrap.hidden = false;
      if (onnxProgressBar) onnxProgressBar.style.width = "2%";
      if (onnxStatus) onnxStatus.textContent = "Ap telechaje modèl Fatiman-TTS-v2-onnx...";
      try {
        await window.BazFatimanOnnx.downloadModel(getFatimanVoice(), (prog) => {
          if (onnxProgressBar) onnxProgressBar.style.width = `${prog.percent}%`;
          if (onnxStatus) {
            const mb = (prog.bytes / (1024 * 1024)).toFixed(1);
            onnxStatus.textContent =
              prog.file === "done"
                ? `Prè sou aparèy la! (${mb} MB sove offline)`
                : `Ap telechaje (${prog.percent}% · ${mb} MB) — ${prog.file}`;
          }
        });
      } catch (err) {
        if (onnxStatus) onnxStatus.textContent = `Erè telechajman: ${err.message || err}`;
      } finally {
        onnxDownloadBtn.disabled = false;
        refreshOnnxStatus();
        if (typeof window.__refreshBazVoices === "function") window.__refreshBazVoices();
      }
    });
  }

  if (onnxClearBtn && window.BazFatimanOnnx) {
    onnxClearBtn.addEventListener("click", async () => {
      try {
        await window.BazFatimanOnnx.clearCache();
        if (onnxProgressWrap) onnxProgressWrap.hidden = true;
        if (onnxProgressBar) onnxProgressBar.style.width = "0%";
        if (onnxStatus) onnxStatus.textContent = "Modèl offline efase.";
        if (typeof window.__refreshBazVoices === "function") window.__refreshBazVoices();
      } catch (_) {}
    });
  }
  refreshOnnxStatus();

  const testVoiceBtn = $("test-voice-btn");
  if (testVoiceBtn) {
    // Teste vwa dynamic (MD): current device date/time every tap, rotating
    // content, modes Rapid/Nimewo/Nuans/Emosyon. Display text shown verbatim;
    // digits go through the normalizer (venteyen/swasannonz/katrevenen...).
    const TV_JOU = ["dimanch", "lendi", "madi", "mèkredi", "jedi", "vandredi", "samdi"];
    const TV_MWA = ["janvye", "fevriye", "mas", "avril", "me", "jen", "jiyè", "out", "septanm", "oktòb", "novanm", "desanm"];
    const TV_ROT = {
      rapid: ["Mwen se Baz, e vwa m ap mache byen!", "Kijan ou ye jodi a? Mwen pare pou m ede w.",
        "Pwovèb jodi a: ti pa ti pa, zwazo fè nich li.", "Devinèt: kisa ki gen dan men ki pa janm mòde? Yon peny!"],
      nimewo: ["Konte avè m: 20, 21, 22, 23, 24, 25, 26, 27, 28, 29. Apre: 70, 71, 77, 79, 80, 81, 88, 89, 90, 91, 97, 98, 99, 100.",
        "Sa koute $71.50, men lòt la se $81. Rele m nan +509 37 12 34 56.",
        "Li gen 21 an, li fèt 21 janvye, epi li rive a 9:21 PM.",
        "Nou gen 70 moun, 1000 goud, yon milyon rèv, epi yon milya rezon pou n souri."],
      nuans: ["Gade gason an: manman l ap pale, pen an cho, bon jan bon.",
        "M ap vini, w ap tann, l ap ri — nou tout ansanm nan Pòtoprens, Ayiti.",
        "Èske ou wè liv yo? De zan pase, venteyen jou, swasanndis minit, katrevenen segonn.",
        "Chak jou, Jan mande: kijan w ye? Epi tout moun reponn ansanm: nou anfòm!"],
      emosyon: ["Wi! Jodi a se yon bèl jou — mwen kontan anpil wè w!",
        "O... mwen regrèt sa anpil. Pran kouraj, mwen la avè w.",
        "Atansyon! Sa enpòtan anpil — koute byen, tanpri.",
        "Chhh... ann pale dousman. Tout bagay ap byen pase, zanmi m."],
    };
    const tvIdx = { rapid: 0, nimewo: 0, nuans: 0, emosyon: 0 };
    testVoiceBtn.addEventListener("click", () => {
      const now = new Date(); // device clock/timezone, never canned
      const h = now.getHours();
      const salitasyon = h < 12 ? "Bonjou" : h < 18 ? "Bon apremidi" : "Bonswa";
      const hh = h % 12 || 12;
      const mm = String(now.getMinutes()).padStart(2, "0");
      const mer = h < 12 ? "AM" : "PM";
      const dat = `${salitasyon}! Jodi a se ${TV_JOU[now.getDay()]} ${now.getDate()} ${TV_MWA[now.getMonth()]} ${now.getFullYear()}, li ${hh}:${mm} ${mer}.`;
      const mode = ($("test-voice-mode") || {}).value || "rapid";
      const set = TV_ROT[mode] || TV_ROT.rapid;
      const sample = `${dat} ${set[tvIdx[mode]++ % set.length]}`;
      const el = $("test-voice-text");
      if (el) el.textContent = sample; // replay/compare same sentence: text stays visible
      speakBazText(sample);
    });
  }

  // One-click acceptance scenarios (only if present)
  const SCENARIOS = {
    greeting: "Bonjou! Kijan ou ye jodi a? Reponn an Kreyòl Ayisyen senp.",
    code: "Ekri kòd Python kout pou kalkile fibonachi, epi eksplike l an Kreyòl senp.",
    long:
      "Eksplike m istwa endepandans Ayiti an 2 fraz klè an Kreyòl Ayisyen. " +
      "Mwen renmen aprann kilti ak istwa peyi d Ayiti. ".repeat(14),
    local_flag: "Ekri kòd senp pou di bonjou --local",
  };

  document.querySelectorAll(".scenario-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const prompt = SCENARIOS[btn.dataset.scenario];
      if (prompt) submitText(prompt);
    });
  });

  // ================================================================
  // VIEW 2: EMBED & INTEGRATION STUDIO
  // ================================================================
  const embApiUrl = $("emb-api-url");
  const embPosition = $("emb-position");
  const embTheme = $("emb-theme");
  const embMode = $("emb-mode");
  const embLang = $("emb-lang");
  const embRadius = $("emb-radius");
  const embTitle = $("emb-title");
  const embLauncher = $("emb-launcher");
  const embGreeting = $("emb-greeting");
  const embPlaceholder = $("emb-placeholder");
  const embVoice = $("emb-voice");
  const embAutoplay = $("emb-autoplay");
  const embSuggestions = $("emb-suggestions");
  const embMemory = $("emb-memory");
  const embBranding = $("emb-branding");
  const embAccentHex = $("emb-accent-hex");
  const embResetBtn = $("emb-reset-btn");
  const embDownloadHtmlBtn = $("emb-download-html-btn");
  const embedPreviewMount = $("embed-preview-mount");
  const embedCodeBox = $("embed-code-box");
  const embedEventLog = $("embed-event-log");
  const stageModeBadge = $("stage-mode-badge");

  function logEmbedEvent(name, detail) {
    const ts = new Date().toLocaleTimeString();
    const line = `[${ts}] ${name}${detail ? " " + JSON.stringify(detail).slice(0, 140) : ""}`;
    embedEventLog.textContent = `${line}\n${embedEventLog.textContent}`.slice(0, 1200);
  }

  function syncEmbedStateFromInputs() {
    state.embed.apiUrl = (embApiUrl?.value || DEFAULT_ORIGIN).trim().replace(/\/+$/, "");
    state.embed.position = embPosition?.value || "inline";
    state.embed.theme = embTheme?.value || "dark";
    state.embed.mode = embMode?.value || "cloud_first";
    state.embed.lang = embLang?.value || "ht";
    state.embed.radius = embRadius?.value || "rounded";
    state.embed.title = embTitle?.value || "BAZ";
    state.embed.launcherLabel = embLauncher?.value || "Hey Baz";
    state.embed.greeting = embGreeting?.value || "Bon Bagay! Kijan m ka ede w jodi a?";
    state.embed.placeholder = embPlaceholder?.value || "Ekri yon mesaj an Kreyòl...";
    state.embed.voice = embVoice ? Boolean(embVoice.checked) : true;
    state.embed.autoplay = embAutoplay ? Boolean(embAutoplay.checked) : false;
    state.embed.suggestions = embSuggestions ? Boolean(embSuggestions.checked) : true;
    state.embed.memory = embMemory ? Boolean(embMemory.checked) : true;
    state.embed.branding = embBranding ? Boolean(embBranding.checked) : true;
    if (embAccentHex) embAccentHex.textContent = state.embed.accent || "#0B4F6C";
    renderEmbedPreview();
    renderEmbedCode();
  }

  function renderEmbedPreview() {
    const e = state.embed;
    stageModeBadge.textContent =
      e.position === "inline" ? "Inline" : `Floating (${e.position})`;

    const prevFloating = document.getElementById("floating-preview-widget");
    if (prevFloating) prevFloating.remove();
    embedPreviewMount.innerHTML = "";

    const widget = document.createElement("kreyol-ai-widget");
    widget.setAttribute("api-url", e.apiUrl);
    widget.setAttribute("position", e.position);
    widget.setAttribute("theme", e.theme);
    widget.setAttribute("mode", e.mode);
    widget.setAttribute("accent", e.accent);
    widget.setAttribute("title", e.title);
    widget.setAttribute("launcher-label", e.launcherLabel);
    widget.setAttribute("voice", String(e.voice));
    widget.setAttribute("autoplay", String(e.autoplay));
    widget.setAttribute("demo-fallback", "true");

    widget.addEventListener("kreyol:ready", () => logEmbedEvent("kreyol:ready"));
    widget.addEventListener("kreyol:response", (ev) =>
      logEmbedEvent("kreyol:response", {
        backend: ev.detail.backend,
        reason: ev.detail.route_reason,
        latency_ms: ev.detail.latency_ms,
      })
    );

    if (e.position === "inline") {
      embedPreviewMount.style.display = "block";
      embedPreviewMount.appendChild(widget);
    } else {
      embedPreviewMount.style.display = "none";
      widget.id = "floating-preview-widget";
      document.body.appendChild(widget);
    }
  }

  function buildSnippet(kind) {
    const e = state.embed;
    const base = e.apiUrl || "https://your-kreyol-ai-host";
    if (kind === "webcomponent") {
      return `<!-- 1. Load zero-dependency Kreyòl AI Shadow-DOM widget -->
<script src="${base}/sdk/kreyol-widget.js"></script>

<!-- 2. Drop anywhere in your HTML -->
<kreyol-ai-widget
  api-url="${base}"
  mode="${e.mode}"
  theme="${e.theme}"
  position="${e.position}"
  accent="${e.accent}"
  title="${e.title}"
  launcher-label="${e.launcherLabel}"
  voice="${e.voice}"
  autoplay="${e.autoplay}">
</kreyol-ai-widget>

<script>
  const widget = document.querySelector("kreyol-ai-widget");
  widget.addEventListener("kreyol:response", (e) => {
    console.log("Backend:", e.detail.backend, "Reply:", e.detail.response);
  });
</script>`;
    }

    if (kind === "iframe") {
      const qs = new URLSearchParams({
        api: base,
        mode: e.mode,
        theme: e.theme,
        accent: e.accent,
        title: e.title,
        voice: String(e.voice),
        autoplay: String(e.autoplay),
      }).toString();
      return `<iframe
  src="${base}/embed?${qs}"
  title="${e.title}"
  allow="microphone; autoplay"
  style="width:100%;max-width:440px;height:560px;border:none;border-radius:16px;">
</iframe>`;
    }

    if (kind === "react") {
      return `import { useEffect, useRef } from "react";

export function KreyolAssistant() {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!document.querySelector('script[data-kreyol-sdk]')) {
      const s = document.createElement("script");
      s.src = "${base}/sdk/kreyol-widget.js";
      s.dataset.kreyolSdk = "true";
      document.body.appendChild(s);
    }
    const el = ref.current;
    const onReply = (ev: Event) => console.log((ev as CustomEvent).detail);
    el?.addEventListener("kreyol:response", onReply);
    return () => el?.removeEventListener("kreyol:response", onReply);
  }, []);

  return (
    <kreyol-ai-widget
      ref={ref}
      api-url="${base}"
      mode="${e.mode}"
      theme="${e.theme}"
      position="${e.position}"
      accent="${e.accent}"
      title="${e.title}"
      voice="${e.voice}"
    />
  );
}`;
    }

    return `// Direct REST integration (browser or Node.js)
const res = await fetch("${base}/api/chat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    message: "Bonjou! Kijan ou ye jodi a?",
    mode: "${e.mode}",
    generate_audio: ${e.voice}
  })
});
const data = await res.json();
console.log(data.backend, data.response, data.audio_url);`;
  }

  function renderEmbedCode() {
    embedCodeBox.textContent = buildSnippet(state.embed.snippetKind);
  }

  [embApiUrl, embPosition, embTheme, embMode, embTitle, embLauncher, embVoice, embAutoplay].forEach(
    (el) => {
      el.addEventListener("input", syncEmbedStateFromInputs);
      el.addEventListener("change", syncEmbedStateFromInputs);
    }
  );

  document.querySelectorAll("#accent-swatches .swatch").forEach((btn) => {
    btn.addEventListener("click", () => {
      document
        .querySelectorAll("#accent-swatches .swatch")
        .forEach((s) => s.setAttribute("aria-pressed", "false"));
      btn.setAttribute("aria-pressed", "true");
      state.embed.accent = btn.dataset.color;
      renderEmbedPreview();
      renderEmbedCode();
    });
  });

  document.querySelectorAll(".snippet-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document
        .querySelectorAll(".snippet-tab")
        .forEach((t) => t.setAttribute("aria-selected", "false"));
      btn.setAttribute("aria-selected", "true");
      state.embed.snippetKind = btn.dataset.snippet;
      renderEmbedCode();
    });
  });

  $("copy-snippet-btn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(embedCodeBox.textContent);
      $("copy-snippet-btn").textContent = "Kopye!";
      setTimeout(() => ($("copy-snippet-btn").textContent = "Kopye Kòd"), 1400);
    } catch (_) {
      $("copy-snippet-btn").textContent = "Chwazi tèks la";
    }
  });

  // Settings slide-over drawer
  const settingsBtn = $("settings-btn");
  const settingsDrawer = $("settings-drawer");
  const drawerBackdrop = $("drawer-backdrop");
  const drawerCloseBtn = $("drawer-close-btn");

  function openSettingsDrawer() {
    if (!settingsDrawer || !drawerBackdrop) return;
    settingsDrawer.hidden = false;
    drawerBackdrop.hidden = false;
    if (settingsBtn) settingsBtn.setAttribute("aria-expanded", "true");
  }

  function closeSettingsDrawer() {
    if (!settingsDrawer || !drawerBackdrop) return;
    settingsDrawer.hidden = true;
    drawerBackdrop.hidden = true;
    if (settingsBtn) settingsBtn.setAttribute("aria-expanded", "false");
  }

  if (settingsBtn) settingsBtn.addEventListener("click", openSettingsDrawer);
  if (drawerCloseBtn) drawerCloseBtn.addEventListener("click", closeSettingsDrawer);
  if (drawerBackdrop) drawerBackdrop.addEventListener("click", closeSettingsDrawer);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && settingsDrawer && !settingsDrawer.hidden) {
      closeSettingsDrawer();
    }
  });

  // BAZ Logo state controller & Navy/Off-White theme toggle
  const bazLogo = $("baz-header-logo");
  const bazBgWatermark = $("baz-bg-watermark");
  const chatMainEl = $("chat-main");
  const bazStatusBanner = $("baz-status-banner");
  const bazStatusText = $("baz-status-text");
  const bazHomeBtn = $("baz-home-btn");
  const uiThemeSelect = $("ui-theme-select");
  const themeQuickBtn = $("theme-quick-btn");

  window.__setBazState = function setBazState(mode, statusMsg) {
    const nextState = mode || "idle";
    if (bazLogo) bazLogo.setAttribute("data-baz-state", nextState);
    if (bazBgWatermark) bazBgWatermark.setAttribute("data-baz-state", nextState);
    if (chatMainEl) chatMainEl.setAttribute("data-baz-state", nextState);
    if (bazStatusBanner && bazStatusText) {
      if (statusMsg) {
        bazStatusText.textContent = statusMsg;
        bazStatusBanner.hidden = false;
      } else {
        bazStatusBanner.hidden = true;
      }
    }
  };

  const BAZ_VALID_THEMES = ["navy","light","nwa-vet","lavann-kle","ve-lannwit","ayiti-ble-wouj","soley-leve","lanme-karayib","kafe-kreyol","bwa-kayiman","kanaval","papye-ansyen","nwa-pi"];
  const BAZ_THEME_LABELS = {
    "navy":"BAZ Navy","light":"Off-White","nwa-vet":"Nwa Vèt","lavann-kle":"Lavann Klè",
    "ve-lannwit":"Vè Lannwit","ayiti-ble-wouj":"Ayiti Ble-Wouj","soley-leve":"Solèy Leve",
    "lanme-karayib":"Lanmè Karayib","kafe-kreyol":"Kafe Kreyòl","bwa-kayiman":"Bwa Kayiman",
    "kanaval":"Kanaval","papye-ansyen":"Papye Ansyen","nwa-pi":"Nwa Pi OLED"
  };
  function applyBazTheme(theme) {
    const val = BAZ_VALID_THEMES.includes(theme) ? theme : "navy";
    const h = document.documentElement;
    h.setAttribute("data-theme", val);
    h.style.backgroundColor = "";
    h.style.color = "";
    h.style.removeProperty("--accent");
    if (uiThemeSelect) uiThemeSelect.value = val;
    document.querySelectorAll(".baz-theme-card").forEach((c) => c.setAttribute("aria-checked", String(c.dataset.t === val)));
    const pThemeVal = document.querySelector("#p-theme .val");
    if (pThemeVal) pThemeVal.textContent = BAZ_THEME_LABELS[val] || val;
    try { localStorage.setItem("baz_theme", val); } catch (_) {}
    try {
      const raw = localStorage.getItem("baz_settings_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.theme !== val) {
          parsed.theme = val;
          localStorage.setItem("baz_settings_v1", JSON.stringify(parsed));
        }
      }
    } catch (_) {}
    try { window.NativeBridge && window.NativeBridge.setThemePref && window.NativeBridge.setThemePref(val); } catch (_) {}
    try { window.AndroidSystem && window.AndroidSystem.setThemePref && window.AndroidSystem.setThemePref(val); } catch (_) {}
  }

  try {
    let saved = localStorage.getItem("baz_theme") || localStorage.getItem("baz_ui_theme") || localStorage.getItem("theme");
    if ((!saved || !BAZ_VALID_THEMES.includes(saved)) && window.NativeBridge && window.NativeBridge.getThemePref) {
      saved = window.NativeBridge.getThemePref();
    }
    if (saved && BAZ_VALID_THEMES.includes(saved)) applyBazTheme(saved);
  } catch (_) {}

  if (uiThemeSelect) {
    uiThemeSelect.addEventListener("change", () => applyBazTheme(uiThemeSelect.value));
  }
  if (themeQuickBtn) {
    themeQuickBtn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") || "navy";
      const idx = BAZ_VALID_THEMES.indexOf(cur);
      applyBazTheme(BAZ_VALID_THEMES[(idx + 1) % BAZ_VALID_THEMES.length]);
    });
  }
  if (bazHomeBtn) {
    bazHomeBtn.addEventListener("click", () => {
      playWakeChime();
      window.__setBazState("wake", "Wi, m la. Kisa w bezwen?");
      if (!state.recording && !state.busy) {
        pauseWakeListener();
        setTimeout(() => {
          if (!state.recording && !state.busy) toggleMic();
        }, 250);
      } else {
        setTimeout(() => {
          if (!state.busy && !state.recording) window.__setBazState("idle", "");
        }, 1200);
      }
    });
  }

  // ================================================================
  // HANDS-FREE WAKE WORD ENGINE ("Hey Baz" / "Baz")
  // ================================================================
  const WAKE_WORD_KEY = "baz_wake_word_enabled";
  const WAKE_WORD_REGEX = /\b(hey\s+baz|ok\s+baz|bonjou\s+baz)\b[,!?.:\s]*(.*)/i; // strict phrase, no bare baz/bas
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const wakeWordBtn = $("wake-word-btn");
  const wakeWordToggle = $("wake-word-toggle");
  const wakeWordStatus = $("wake-word-status");
  const WAKE_LANGS = ["ht-HT", "fr-FR", "en-US"];

  let wakeEnabled = false;
  let wakeRecognition = null;
  let wakePaused = false;
  let wakeLangIndex = 0;
  let wakeRestartTimer = null;
  let lastWakeTriggerAt = 0;

  function playWakeChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const notes = [523.25, 783.99]; // 2.0.2 soft single wake chime
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
        gain.gain.setValueAtTime(0.001, now + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.035, now + idx * 0.08 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.08);
        osc.stop(now + idx * 0.08 + 0.18);
      });
      setTimeout(() => ctx.close().catch(() => {}), 500);
    } catch (_) {}
  }

  function updateWakeUI(statusText) {
    if (wakeWordBtn) wakeWordBtn.setAttribute("aria-pressed", String(wakeEnabled));
    if (wakeWordToggle) wakeWordToggle.checked = wakeEnabled;
    if (wakeWordStatus && statusText) wakeWordStatus.textContent = statusText;
  }

  const hasNativeWake = () => Boolean(window.AndroidSystem
    && typeof window.AndroidSystem.setWakeWordEnabled === "function");
  window.__bazWakeWord = (type, trailing) => {
    if (type === "error") { updateWakeUI(String(trailing || "Wake word natif pa disponib")); return; }
    if (state.recording || state.busy) return;
    // 2.0.6: wake during reading PAUSES at the same sentence; silence
    // after it resumes, a real instruction offers Kontinye.
    if (!window.__bazPausePlaybackForListen("wake")) voiceController.stopAll();
    window.__bazWakeSession = true; // 2.0.2: one soft chime, wait, quiet close
    playWakeChime();
    if (window.__setBazState) window.__setBazState("wake", "M ap koute w");
    const cmd = String(trailing || "").trim();
    if (cmd.length >= 4) {
      submitText(window.__correctKreyolTranscript(cmd)).finally(() => { if (wakeEnabled && window.AndroidSystem.resumeWakeWord) window.AndroidSystem.resumeWakeWord(); });
    } else {
      setTimeout(() => {
        if (!state.recording && !state.busy) {
          toggleMic().finally(() => { if (wakeEnabled && window.AndroidSystem.resumeWakeWord) window.AndroidSystem.resumeWakeWord(); });
        }
      }, 220);
    }
  };

  window.__bazWakePause = function () { try { pauseWakeListener(); } catch (_) {} };
  window.__bazWakeResume = function () {
    try {
      if (wakeEnabled && !document.hidden && !state.recording && !state.busy &&
          !(_playback && _playback.speaking)) startWakeListener();
    } catch (_) {}
  };
  function pauseWakeListener() {
    wakePaused = true;
    if (hasNativeWake() && window.AndroidSystem.pauseWakeWord) {
      try { window.AndroidSystem.pauseWakeWord(); } catch (_) {}
    }
    if (wakeRestartTimer) {
      clearTimeout(wakeRestartTimer);
      wakeRestartTimer = null;
    }
    if (wakeRecognition) {
      try { wakeRecognition.onend = null; wakeRecognition.stop(); } catch (_) {}
      wakeRecognition = null;
    }
  }

  let wakeBackoffMs = 3000;
  function scheduleWakeRestart(delayMs) { delayMs = delayMs || wakeBackoffMs; wakeBackoffMs = Math.min(30000, wakeBackoffMs * 2); console.log(`BAZ_MIC: WAKE_ARMED silent-restart delayMs=${delayMs} trigger=system`);
    if (!wakeEnabled || wakePaused || state.recording || state.busy) return;
    if (wakeRestartTimer) clearTimeout(wakeRestartTimer);
    wakeRestartTimer = setTimeout(() => {
      if (wakeEnabled && !wakePaused && !state.recording && !state.busy) {
        startWakeListener();
      }
    }, delayMs);
  }

  function startWakeListener() {
    if (!wakeEnabled || state.recording || state.busy) return;
    if (hasNativeWake()) {
      // Bug 4: native SpeechRecognizer owns the mic; JS is UI toggle only.
      wakePaused = false;
      try { window.AndroidSystem.setWakeWordEnabled(true); } catch (_) {}
      updateWakeUI('Ap veye "Hey Baz" (natif)...');
      return;
    }
    if (!SpeechRec) {
      wakeEnabled = false;
      try { localStorage.setItem(WAKE_WORD_KEY, "false"); } catch (_) {}
      updateWakeUI("Navigatè sa a pa sipòte wake word otomatik — tape bouton mikwo a.");
      return;
    }
    pauseWakeListener();
    wakePaused = false;
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = WAKE_LANGS[wakeLangIndex] || "en-US";
      rec.maxAlternatives = 2;

      rec.onstart = () => {
        updateWakeUI(`Ap veye "Hey Baz"... (${rec.lang})`);
      };

      rec.onresult = (event) => {
        if (state.recording || state.busy) return;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = String(result[0]?.transcript || "").trim();
          const match = transcript.match(WAKE_WORD_REGEX);
          if (!match) continue;

          const now = Date.now();
          if (now - lastWakeTriggerAt < 2200) return;
          lastWakeTriggerAt = now;

          const trailing = String(match[2] || "").trim();
          if (!window.__bazPausePlaybackForListen("wake-web")) voiceController.stopAll();
          window.__bazWakeSession = true;
          playWakeChime();
          pauseWakeListener();
          window.__setBazState("wake", "Wi, m la. Kisa w bezwen?");

          if (result.isFinal && trailing.length >= 4) {
            submitText(window.__correctKreyolTranscript(trailing)).finally(() => {
              wakePaused = false;
              scheduleWakeRestart(800);
            });
          } else {
            // Release mic cleanly, then open active recording with 1.8s VAD auto-send
            setTimeout(() => {
              if (!state.recording && !state.busy) {
                toggleMic().finally(() => {
                  wakePaused = false;
                  scheduleWakeRestart();
                });
              }
            }, 220);
          }
          return;
        }
      };

      rec.onerror = (ev) => {
        const err = ev?.error || "";
        if (err === "not-allowed" || err === "service-not-allowed") {
          wakeEnabled = false;
          updateWakeUI("Pèmisyon mikwo bloke — aktive l nan navigatè a. Paramèt ou a rete sove.");
          pauseWakeListener();
          return;
        }
        if (err === "language-not-supported" && wakeLangIndex < WAKE_LANGS.length - 1) {
          wakeLangIndex += 1;
        }
      };

      rec.onend = () => {
        if (wakeEnabled && !wakePaused && !state.recording && !state.busy) {
          scheduleWakeRestart();
        }
      };

      wakeRecognition = rec;
      rec.start();
    } catch (_) {
      scheduleWakeRestart();
    }
  }

  function setWakeWordEnabled(enabled) {
    wakeEnabled = Boolean(enabled);
    try { localStorage.setItem(WAKE_WORD_KEY, String(wakeEnabled)); } catch (_) {}
    if (wakeEnabled) {
      _unlockMobileAudio(); // silent arm: NO chime until true wake/tap
      updateWakeUI('Ap veye "Hey Baz"...');
      startWakeListener();
      if (window.__setBazState) window.__setBazState("idle", ""); // 2.0.2 silent arm, no flash/chime
    } else {
      pauseWakeListener();
      if (hasNativeWake()) { try { window.AndroidSystem.setWakeWordEnabled(false); } catch (_) {} }
      updateWakeUI('Aktive Hey Baz isit la, oubyen tape/kenbe B a.');
    }
  }

  if (wakeWordBtn) {
    wakeWordBtn.addEventListener("click", () => setWakeWordEnabled(!wakeEnabled));
  }
  if (wakeWordToggle) {
    wakeWordToggle.addEventListener("change", () => setWakeWordEnabled(wakeWordToggle.checked));
  }

  // Resume wake listener after manual mic turns finish
  const _origToggleMic = toggleMic;
  micBtn.removeEventListener("click", toggleMic);
  micBtn.addEventListener("click", async () => {
    if (!state.recording) pauseWakeListener();
    await _origToggleMic();
    if (!state.recording && wakeEnabled) {
      wakePaused = false;
      scheduleWakeRestart(1000);
    }
  });

  // ================================================================
  // v1.4.0: GOOGLE WORKSPACE EXPORTS & PRODUCTIVITY / SMART HOME CONNECTORS
  // ================================================================
  const exportStatus = $("export-status");
  function _getExportSource() {
    return state.messages.length ? state.messages : [{ role: "assistant", content: "Bon Bagay! Mwen se Baz. Baz ou, toujou la." }];
  }
  function _setExportMsg(msg) {
    if (exportStatus) exportStatus.textContent = msg;
  }

  const EC = window.BazExportConnectors;
  if (EC) {
    const expBindings = [
      ["exp-pdf-btn", () => { EC.exportPdf("BAZ Konvèsasyon", _getExportSource()); _setExportMsg("Fenèt enprimant / PDF louvri!"); }],
      ["exp-doc-btn", () => { const f = EC.exportDoc("BAZ Konvèsasyon", _getExportSource()); _setExportMsg(`Word ekspòte: ${f}`); }],
      ["exp-gdoc-btn", () => { const f = EC.exportHtmlForDocs("BAZ Konvèsasyon", _getExportSource()); _setExportMsg(`Fichye Google Docs pare: ${f}`); }],
      ["exp-csv-btn", () => { const f = EC.exportCsv("BAZ Konvèsasyon", _getExportSource()); _setExportMsg(`CSV ekspòte: ${f}`); }],
      ["exp-md-btn", () => { const f = EC.exportMarkdown("BAZ Konvèsasyon", _getExportSource()); _setExportMsg(`Markdown ekspòte: ${f}`); }],
      ["exp-txt-btn", () => { const f = EC.exportPlainText("BAZ Konvèsasyon", _getExportSource()); _setExportMsg(`Tèks ekspòte: ${f}`); }],
      ["exp-json-btn", () => { const f = EC.exportJson("BAZ Konvèsasyon", _getExportSource()); _setExportMsg(`JSON ekspòte: ${f}`); }],
    ];
    for (const [id, fn] of expBindings) {
      const btn = $(id);
      if (btn) btn.addEventListener("click", fn);
    }
    const driveBtn = $("exp-drive-btn");
    if (driveBtn) {
      driveBtn.addEventListener("click", async () => {
        _setExportMsg("M ap prepare Google Drive...");
        try {
          const res = await EC.saveToGoogleDrive("BAZ Konvèsasyon", _getExportSource());
          if (res.url) {
            _setExportMsg(`Sove nan Google Docs! (${res.url})`);
          } else if (res.mode === "android_share") {
            _setExportMsg(`Fichye ${res.filename} sove — chwazi Google Drive nan meni pataj la!`);
          } else {
            _setExportMsg(`Fichye ${res.filename} pare pou telechaje nan Google Drive.`);
          }
        } catch (err) {
          _setExportMsg(`Erè Drive: ${err.message}`);
        }
      });
    }
  }

  function renderConnectorsUI() {
    if (!EC) return;
    const prodEl = $("connectors-productivity-list");
    const homeEl = $("connectors-smarthome-list");
    if (!prodEl || !homeEl) return;
    const saved = EC.loadConnectors();

    const buildCard = (c) => {
      const cfg = saved[c.id] || {};
      const connected = Boolean(cfg.endpoint && String(cfg.endpoint).trim());
      const card = document.createElement("div");
      card.className = "connector-card";
      card.innerHTML = `
        <div class="connector-head">
          <div class="connector-title"><span>${c.icon}</span><span>${EC.escapeHtml(c.name)}</span></div>
          <span class="connector-dot" data-connected="${connected}" title="${connected ? "Konfigire" : "Pa konekte"}"></span>
        </div>
        <div class="connector-desc">${EC.escapeHtml(c.desc)}</div>
        <div class="connector-controls">
          <input type="text" value="${EC.escapeHtml(cfg.endpoint || "")}" placeholder="${EC.escapeHtml(c.placeholder)}" aria-label="${EC.escapeHtml(c.fieldLabel)}" />
          <button type="button" class="btn">Teste</button>
        </div>
        <div class="helper-text conn-msg"></div>
      `;
      const input = card.querySelector("input");
      const btn = card.querySelector("button");
      const dot = card.querySelector(".connector-dot");
      const msgEl = card.querySelector(".conn-msg");

      input.addEventListener("change", () => {
        const val = input.value.trim();
        EC.saveConnector(c.id, { endpoint: val });
        dot.setAttribute("data-connected", String(Boolean(val)));
        msgEl.textContent = val ? "Sove ✓" : "";
      });

      btn.addEventListener("click", async () => {
        const val = input.value.trim();
        EC.saveConnector(c.id, { endpoint: val });
        dot.setAttribute("data-connected", String(Boolean(val)));
        msgEl.textContent = "Ap teste...";
        try {
          const lastText = state.messages.length ? state.messages[state.messages.length - 1].content : "Tès depi BAZ v1.4.0!";
          await EC.sendConnectorWebhook(c.id, state.apiUrl, { title: "BAZ v1.4.0", text: lastText });
          msgEl.textContent = "Konektè mache OK ✓";
        } catch (err) {
          msgEl.textContent = err.message || "Erè konektè";
        }
      });
      return card;
    };

    prodEl.innerHTML = "";
    homeEl.innerHTML = "";
    for (const c of EC.CONNECTOR_CATALOG) {
      if (c.category === "productivity") prodEl.appendChild(buildCard(c));
      else homeEl.appendChild(buildCard(c));
    }
  }

  // Unified permanent settings store (never reset on reload until user changes & saves)
  const SETTINGS_KEY = "baz_settings_v1";
  const saveSettingsBtn = $("save-settings-btn");
  const settingsSaveStatus = $("settings-save-status");

  const DEFAULT_EMBED_SETTINGS = {
    apiUrl: DEFAULT_ORIGIN,
    position: "inline",
    theme: "dark",
    mode: "cloud_first",
    lang: "ht",
    radius: "rounded",
    title: "BAZ",
    launcherLabel: "Hey Baz",
    accent: "#0B4F6C",
    greeting: "Bon Bagay! Kijan m ka ede w jodi a?",
    placeholder: "Ekri yon mesaj an Kreyòl...",
    voice: true,
    autoplay: false,
    suggestions: true,
    memory: true,
    branding: true,
  };

  function readSavedSettings() {
    let stored = {};
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) stored = JSON.parse(raw) || {};
    } catch (_) {}
    const safeGet = (k, d) => {
      try { const v = localStorage.getItem(k); return v !== null ? v : d; } catch (_) { return d; }
    };
    const storedEmbed = (stored.embed && typeof stored.embed === "object") ? stored.embed : {};
    const _isLocalHost = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || "");
    const _rawStoredApi = (typeof stored.apiUrl === "string" && stored.apiUrl.trim()) ? stored.apiUrl.trim().replace(/\/+$/, "") : "";
    const apiUrl = (_rawStoredApi && (_isLocalHost || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(_rawStoredApi)))
      ? _rawStoredApi
      : DEFAULT_ORIGIN;
    return {
      language: stored.language || safeGet(LANGUAGE_KEY, "ht"),
      wakeWord: typeof stored.wakeWord === "boolean" ? stored.wakeWord : safeGet(WAKE_WORD_KEY, "false") === "true",
      ttsEnabled: typeof stored.ttsEnabled === "boolean" ? stored.ttsEnabled : true,
      autoplay: typeof stored.autoplay === "boolean" ? stored.autoplay : true,
      fatimanVoice: stored.fatimanVoice || safeGet(FATIMAN_VOICE_KEY, "female1"),
      personality: stored.personality || safeGet(PERSONALITY_KEY, "vibrant"),
      speechRate: typeof stored.speechRate === "number" ? stored.speechRate : parseFloat(safeGet(SPEECH_RATE_KEY, "0.95")) || 0.95,
      speechPitch: typeof stored.speechPitch === "number" ? stored.speechPitch : parseFloat(safeGet(SPEECH_PITCH_KEY, "1.0")) || 1.0,
      fatimanUrl: typeof stored.fatimanUrl === "string" ? stored.fatimanUrl : String(safeGet(FATIMAN_URL_KEY, "")).trim().replace(/\/+$/, ""),
      theme: (function () {
        const live = safeGet("baz_theme", "");
        if (BAZ_VALID_THEMES.includes(live)) return live;
        if (BAZ_VALID_THEMES.includes(stored.theme)) return stored.theme;
        return "navy";
      })(),
      fontSize: stored.fontSize || safeGet(FONT_SIZE_KEY, "md"),
      apiUrl,
      mode: stored.mode === "local_only" ? "local_only" : "cloud_first",
      demoFallback: typeof stored.demoFallback === "boolean" ? stored.demoFallback : true,
      embed: {
        ...DEFAULT_EMBED_SETTINGS,
        apiUrl: (typeof storedEmbed.apiUrl === "string" && storedEmbed.apiUrl.trim()) ? storedEmbed.apiUrl.trim().replace(/\/+$/, "") : apiUrl,
        ...storedEmbed,
      },
    };
  }

  function markSettingsDirty() {
    if (settingsSaveStatus) {
      settingsSaveStatus.textContent = "Gen chanjman ki pa sove";
      settingsSaveStatus.dataset.dirty = "true";
      settingsSaveStatus.dataset.saved = "false";
    }
    if (saveSettingsBtn) saveSettingsBtn.textContent = "Aplike & Sove *";
  }

  function applyEmbedSettingsToUI(emb) {
    if (!emb) return;
    const e = { ...DEFAULT_EMBED_SETTINGS, ...emb };
    if (embApiUrl) embApiUrl.value = e.apiUrl || DEFAULT_ORIGIN;
    if (embPosition) embPosition.value = e.position || "inline";
    if (embTheme) embTheme.value = e.theme || "dark";
    if (embMode) embMode.value = e.mode || "cloud_first";
    if (embLang) embLang.value = e.lang || "ht";
    if (embRadius) embRadius.value = e.radius || "rounded";
    if (embTitle) embTitle.value = e.title || "BAZ";
    if (embLauncher) embLauncher.value = e.launcherLabel || "Hey Baz";
    if (embGreeting) embGreeting.value = e.greeting || DEFAULT_EMBED_SETTINGS.greeting;
    if (embPlaceholder) embPlaceholder.value = e.placeholder || DEFAULT_EMBED_SETTINGS.placeholder;
    if (embVoice) embVoice.checked = Boolean(e.voice);
    if (embAutoplay) embAutoplay.checked = Boolean(e.autoplay);
    if (embSuggestions) embSuggestions.checked = e.suggestions !== false;
    if (embMemory) embMemory.checked = e.memory !== false;
    if (embBranding) embBranding.checked = e.branding !== false;
    if (embAccentHex) embAccentHex.textContent = e.accent || "#0B4F6C";
    document.querySelectorAll("#accent-swatches .swatch").forEach((sw) => {
      const active = (sw.dataset.color || "").toLowerCase() === String(e.accent || "#0B4F6C").toLowerCase();
      sw.setAttribute("aria-pressed", String(active));
    });
    state.embed = { ...state.embed, ...e };
  }

  function applySettingsToUI(s) {
    if (languageSelect) languageSelect.value = s.language;
    if (wakeWordToggle) wakeWordToggle.checked = s.wakeWord;
    if (ttsToggle) ttsToggle.checked = s.ttsEnabled;
    if (autoplayToggle) autoplayToggle.checked = s.autoplay;
    if (fatimanVoiceSelect) fatimanVoiceSelect.value = s.fatimanVoice;
    if (personalitySelect) personalitySelect.value = s.personality;
    if (speechRateRange && speechRateLabel) {
      speechRateRange.value = String(s.speechRate);
      speechRateLabel.textContent = `${Number(s.speechRate).toFixed(2)}×`;
    }
    if (speechPitchRange && speechPitchLabel) {
      speechPitchRange.value = String(s.speechPitch);
      speechPitchLabel.textContent = Number(s.speechPitch).toFixed(2);
    }
    if (fatimanUrlInput) fatimanUrlInput.value = s.fatimanUrl;
    if (fontSizeSelect) {
      fontSizeSelect.value = s.fontSize;
      document.documentElement.setAttribute("data-font-size", s.fontSize);
    }
    applyBazTheme(s.theme);
    if (apiUrlInput) apiUrlInput.value = s.apiUrl;
    state.apiUrl = s.apiUrl;
    if (modeSelect) modeSelect.value = s.mode;
    if (demoFallbackToggle) demoFallbackToggle.checked = s.demoFallback;
    applyEmbedSettingsToUI(s.embed || DEFAULT_EMBED_SETTINGS);
    if (window.AndroidTTS) {
      try { if (typeof window.AndroidTTS.setLanguageTag === "function") window.AndroidTTS.setLanguageTag(s.language); } catch (_) {}
      try { if (typeof window.AndroidTTS.setSpeechRate === "function") window.AndroidTTS.setSpeechRate(s.speechRate); } catch (_) {}
      try { if (typeof window.AndroidTTS.setPitch === "function") window.AndroidTTS.setPitch(s.speechPitch); } catch (_) {}
    }
  }

  function collectSettingsFromUI() {
    const prev = readSavedSettings();
    const cleanApi = (apiUrlInput && apiUrlInput.value.trim().replace(/\/+$/, "")) || DEFAULT_ORIGIN;
    const cleanFatiman = fatimanUrlInput ? fatimanUrlInput.value.trim().replace(/\/+$/, "") : prev.fatimanUrl;
    const activeSwatch = document.querySelector('#accent-swatches .swatch[aria-pressed="true"]');
    const embedAccent = (activeSwatch && activeSwatch.dataset.color) || state.embed.accent || "#0B4F6C";
    return {
      language: (languageSelect && languageSelect.value) || prev.language,
      wakeWord: wakeWordToggle ? Boolean(wakeWordToggle.checked) : prev.wakeWord,
      ttsEnabled: ttsToggle ? Boolean(ttsToggle.checked) : prev.ttsEnabled,
      autoplay: autoplayToggle ? Boolean(autoplayToggle.checked) : prev.autoplay,
      fatimanVoice: (fatimanVoiceSelect && fatimanVoiceSelect.value) || prev.fatimanVoice,
      personality: (personalitySelect && personalitySelect.value) || prev.personality,
      speechRate: speechRateRange ? (parseFloat(speechRateRange.value) || 0.95) : prev.speechRate,
      speechPitch: speechPitchRange ? (parseFloat(speechPitchRange.value) || 1.0) : prev.speechPitch,
      fatimanUrl: cleanFatiman,
      theme: (uiThemeSelect && BAZ_VALID_THEMES.includes(uiThemeSelect.value)) ? uiThemeSelect.value : (document.documentElement.getAttribute("data-theme") || "navy"),
      fontSize: (fontSizeSelect && fontSizeSelect.value) || prev.fontSize,
      apiUrl: cleanApi,
      mode: (modeSelect && modeSelect.value === "local_only") ? "local_only" : "cloud_first",
      demoFallback: demoFallbackToggle ? Boolean(demoFallbackToggle.checked) : prev.demoFallback,
      embed: {
        apiUrl: (embApiUrl && embApiUrl.value.trim().replace(/\/+$/, "")) || cleanApi,
        position: (embPosition && embPosition.value) || "inline",
        theme: (embTheme && embTheme.value) || "dark",
        mode: (embMode && embMode.value) || "cloud_first",
        lang: (embLang && embLang.value) || "ht",
        radius: (embRadius && embRadius.value) || "rounded",
        title: (embTitle && embTitle.value.trim()) || "BAZ",
        launcherLabel: (embLauncher && embLauncher.value.trim()) || "Hey Baz",
        accent: embedAccent,
        greeting: (embGreeting && embGreeting.value.trim()) || DEFAULT_EMBED_SETTINGS.greeting,
        placeholder: (embPlaceholder && embPlaceholder.value.trim()) || DEFAULT_EMBED_SETTINGS.placeholder,
        voice: embVoice ? Boolean(embVoice.checked) : true,
        autoplay: embAutoplay ? Boolean(embAutoplay.checked) : false,
        suggestions: embSuggestions ? Boolean(embSuggestions.checked) : true,
        memory: embMemory ? Boolean(embMemory.checked) : true,
        branding: embBranding ? Boolean(embBranding.checked) : true,
      },
    };
  }

  function saveAndApplySettings() {
    const s = collectSettingsFromUI();
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
      localStorage.setItem(LANGUAGE_KEY, s.language);
      localStorage.setItem(WAKE_WORD_KEY, String(s.wakeWord));
      localStorage.setItem(FATIMAN_VOICE_KEY, s.fatimanVoice);
      localStorage.setItem(PERSONALITY_KEY, s.personality);
      localStorage.setItem(SPEECH_RATE_KEY, String(s.speechRate));
      localStorage.setItem(SPEECH_PITCH_KEY, String(s.speechPitch));
      localStorage.setItem(FATIMAN_URL_KEY, s.fatimanUrl);
      localStorage.setItem("baz_theme", s.theme);
      localStorage.setItem(FONT_SIZE_KEY, s.fontSize);
    } catch (_) {}
    const apiChanged = s.apiUrl !== state.apiUrl;
    applySettingsToUI(s);
    if (Boolean(wakeEnabled) !== s.wakeWord) {
      setWakeWordEnabled(s.wakeWord);
    }
    updateRoutePreview();
    if (viewEmbed && !viewEmbed.hidden) {
      renderEmbedPreview();
      renderEmbedCode();
    }
    if (apiChanged) pingServer();
    if (settingsSaveStatus) {
      settingsSaveStatus.textContent = "Paramèt yo sove pou toutan ✓";
      settingsSaveStatus.dataset.dirty = "false";
      settingsSaveStatus.dataset.saved = "true";
    }
    if (saveSettingsBtn) {
      saveSettingsBtn.textContent = "Sove ✓";
      setTimeout(() => {
        if (saveSettingsBtn && settingsSaveStatus && settingsSaveStatus.dataset.dirty !== "true") {
          saveSettingsBtn.textContent = "Aplike & Sove";
        }
      }, 1800);
    }
  }

  [
    languageSelect, wakeWordToggle, ttsToggle, autoplayToggle,
    fatimanVoiceSelect, personalitySelect, speechRateRange, speechPitchRange,
    fatimanUrlInput, uiThemeSelect, fontSizeSelect, apiUrlInput,
    modeSelect, demoFallbackToggle,
    embApiUrl, embPosition, embTheme, embMode, embLang, embRadius,
    embTitle, embLauncher, embGreeting, embPlaceholder,
    embVoice, embAutoplay, embSuggestions, embMemory, embBranding,
  ].forEach((el) => {
    if (!el) return;
    el.addEventListener("change", markSettingsDirty);
    if (el.type === "range" || el.type === "url" || el.type === "text") {
      el.addEventListener("input", markSettingsDirty);
    }
  });
  document.querySelectorAll("#accent-swatches .swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      if (embAccentHex && sw.dataset.color) embAccentHex.textContent = sw.dataset.color;
      markSettingsDirty();
    });
  });
  if (embResetBtn) {
    embResetBtn.addEventListener("click", () => {
      applyEmbedSettingsToUI(DEFAULT_EMBED_SETTINGS);
      saveAndApplySettings();
      logEmbedEvent("reset", { ok: true });
    });
  }
  if (embDownloadHtmlBtn) {
    embDownloadHtmlBtn.addEventListener("click", () => {
      const code = embedCodeBox ? embedCodeBox.textContent : "";
      const html = `<!doctype html>\n<html lang="ht">\n<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>BAZ Demo</title></head>\n<body style="margin:0;padding:24px;font-family:system-ui,sans-serif;background:#071826;color:#fff;">\n${code}\n</body>\n</html>\n`;
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "baz-demo.html";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      logEmbedEvent("download", { file: "baz-demo.html" });
    });
  }
  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener("click", saveAndApplySettings);
  }

  const stopVoiceBtn = $("stop-voice-btn"); // explicit stop = clear place
  if (stopVoiceBtn) {
    stopVoiceBtn.addEventListener("click", () => {
      window.__bazClearPlayback(); // explicit stop: do not resume later
      voiceController.stopAll();
      if (activeChatAbort) {
        try { activeChatAbort.abort(); } catch (_) {}
        activeChatAbort = null;
      }
      setSendBusy(false);
      if (window.__setBazState) window.__setBazState("idle", "");
    });
  }

  async function checkWebAppUpdateBanner() {
    const banner = $("update-banner");
    const bannerText = $("update-banner-text");
    const dlBtn = $("update-banner-dl-btn");
    const dismissBtn = $("update-banner-dismiss-btn");
    if (!banner || !bannerText || !dlBtn) return;
    if (dismissBtn) dismissBtn.addEventListener("click", () => { banner.hidden = true; });
    try {
      const apiBase = (state.apiUrl || DEFAULT_ORIGIN).replace(/\/+$/, "");
      const res = await fetch(`${apiBase}/app-version`, { cache: "no-store" });
      if (!res.ok) return;
      const info = await res.json();
      const latestCode = Number(info.version_code || 0);
      let installedCode = APP_VERSION_CODE;
      if (window.AndroidSystem && typeof window.AndroidSystem.getAppVersionCode === "function") {
        const nativeCode = Number(window.AndroidSystem.getAppVersionCode());
        if (nativeCode > 0) installedCode = nativeCode;
      }
      if (latestCode > installedCode) {
        const apkUrl = info.apk_url || info.download_url || `${apiBase}/downloads/baz-v1.5.0.apk`;
        bannerText.textContent = `Mizajou BAZ v${info.latest_version || APP_VERSION} disponib!`;
        dlBtn.href = apkUrl;
        dlBtn.onclick = (e) => {
          if (window.AndroidSystem && typeof window.AndroidSystem.openUrl === "function") {
            e.preventDefault();
            window.AndroidSystem.openUrl(apkUrl);
          }
        };
        banner.hidden = false;
      }
    } catch (_) {}
  }

  // Real-time device location & timezone (5-minute cache, never hardcoded New York)
  let _cachedCoords = null;
  let _cachedCoordsAt = 0;
  async function getLiveLocationContext() {
    let timeZone = "";
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_) {}
    if (_cachedCoords && Date.now() - _cachedCoordsAt < 300000) {
      return { timeZone, coords: _cachedCoords };
    }
    let coords = null;
    try {
      const saved = JSON.parse(sessionStorage.getItem("baz_session_coords") || "null");
      if (saved && typeof saved.lat === "number" && typeof saved.lon === "number") coords = { lat: saved.lat, lon: saved.lon };
    } catch (_) {}
    if (window.AndroidSystem && typeof window.AndroidSystem.requestLocation === "function") {
      try { window.AndroidSystem.requestLocation(); } catch (_) {}
    }
    if (window.AndroidSystem && typeof window.AndroidSystem.getLocation === "function") {
      try {
        const parsed = JSON.parse(window.AndroidSystem.getLocation() || "null");
        if (parsed && typeof parsed.lat === "number" && typeof parsed.lon === "number") {
          coords = { lat: parsed.lat, lon: parsed.lon };
        }
      } catch (_) {}
    }
    if (!coords && navigator.geolocation) {
      coords = await new Promise((resolve) => {
        try {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
            () => resolve(null),
            { enableHighAccuracy: false, timeout: 2500, maximumAge: 300000 }
          );
        } catch (_) {
          resolve(null);
        }
      });
    }
    if (coords) {
      _cachedCoords = coords;
      _cachedCoordsAt = Date.now();
      try { localStorage.removeItem("baz_last_coords"); sessionStorage.setItem("baz_session_coords", JSON.stringify({ ...coords, at: Date.now() })); } catch (_) {}
    }
    return { timeZone, coords };
  }

  // Gemini-style Left Sidebar: Search History & Pinned Chats
  const CONVS_KEY = "baz_conversations_v1";
  const historyBtn = $("history-btn");
  const historySidebar = $("history-sidebar");
  const historyBackdrop = $("history-backdrop");
  const historyCloseBtn = $("history-close-btn");
  const historyNewBtn = $("history-new-btn");
  const historySearch = $("history-search");
  const historyList = $("history-list");
  const historySettingsBtn = $("history-settings-btn");
  let activeConvId = `conv_${Date.now()}`;

  function loadConversations() {
    try {
      const arr = JSON.parse(localStorage.getItem(CONVS_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function persistConversations(arr) {
    try {
      localStorage.setItem(CONVS_KEY, JSON.stringify(arr.slice(0, 60)));
    } catch (_) {}
  }

  const COLLECTIONS_KEY = "baz_collections_v1";
  let activeCollectionFilter = "all";

  function loadCollections() {
    try {
      const arr = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || "[]");
      return Array.isArray(arr) ? arr.filter((x) => x && x.id && x.name) : [];
    } catch (_) {
      return [];
    }
  }

  function persistCollections(arr) {
    try {
      localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(arr.slice(0, 24)));
    } catch (_) {}
  }

  function generateSmartTitle(userText, assistantText) {
    const u = String(userText || "").replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
    const a = String(assistantText || "").replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
    const hay = (u + " " + a.slice(0, 140)).toLowerCase();
    const topicRules = [
      [/\b(meteyo|tanperati|lapli|weather|forecast|siklòn|hurrican)/, "Meteyo"],
      [/\b(grenadye|nba|foutbòl|match|eskò|score|clippers|raptors|espò|sports)/, "Espò & Match"],
      [/\b(batay vètyè|desalin|toussaint|bwa kayiman|istwa|endepandans|fèt zansèt|fèt drapo)/, "Istwa Ayiti"],
      [/\b(resèt|soup joumou|griyo|bannann|pikliz|manje|kizin|recipe)/, "Resèt & Kizin"],
      [/\b(devwa|matematik|kalkil|homework|egzèsis|quiz)/, "Aprann & Devwa"],
      [/\b(tradwi|translate|tradiksyon|angle|franse|panyòl)/, "Tradiksyon"],
      [/\b(konpa|mizik|wyclef|chanpyon|videyo|film|atis)/, "Kilti & Mizik"],
      [/\b(nouvèl|dènye|news|ayiti|haiti|dyaspora|miami|imigrasyon|tps)/, "Nouvèl & Dyaspora"],
      [/\b(direksyon|restoran|adrès|kote m ye|route|eta|maps)/, "Kote & Direksyon"],
    ];
    let prefix = "";
    for (const [re, label] of topicRules) {
      if (re.test(hay)) { prefix = label; break; }
    }
    const cleaned = u
      .replace(/^(bonjou|bonswa|hey|hi|hello|yo|tanpri|please|baz|sa se manti[,.!\s]*|di m|ban m|mwen vle konnen|eske ou ka|ou ka|can you|could you|you could|tell me about|tell me)\s+/gi, "")
      .replace(/^(m\s+vle|mwen\s+bezwen|kijan\s+m\s+ka|what\s+is|who\s+is|ki\s+sa|ki\s+kote|ki\s+lè)\s+/gi, "")
      .replace(/[?!.]+$/g, "")
      .trim();
    const stop = new Set(["ak","nan","pou","sou","yon","les","des","the","and","for","with","your","you","that","this","se","pa","te","ap","mwen","ou","li","yo","ki","sa","m","w"]);
    const words = cleaned.split(/\s+/).filter((w) => w.length > 2 && !stop.has(w.toLowerCase()));
    const detail = words.slice(0, 4).join(" ");
    const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
    if (prefix && detail && detail.toLowerCase() !== prefix.toLowerCase()) {
      const combined = `${prefix}: ${cap(detail)}`;
      return combined.length <= 42 ? combined : `${prefix}`;
    }
    if (prefix) return prefix;
    if (detail) return cap(detail).slice(0, 42);
    if (a) {
      const firstSent = a.split(/[.!?\n]/)[0].trim();
      if (firstSent.length >= 6) return cap(firstSent).slice(0, 40);
    }
    return "Nouvo Konvèsasyon";
  }

  function saveCurrentConversation() {
    if (!state.messages || state.messages.length === 0) return;
    const convs = loadConversations();
    const firstUser = state.messages.find((m) => m.role === "user");
    const firstAsst = state.messages.find((m) => m.role === "assistant");
    const smartTitle = generateSmartTitle(firstUser?.content || "", firstAsst?.content || "");
    const trimmedMsgs = state.messages.slice(-40).map((m) => ({
      role: m.role,
      content: m.content,
      backend: m.backend,
      sources: Array.isArray(m.sources) ? m.sources : [],
    }));
    const idx = convs.findIndex((c) => c.id === activeConvId);
    if (idx >= 0) {
      if (!convs[idx].customTitle) convs[idx].title = smartTitle;
      convs[idx].messages = trimmedMsgs;
      convs[idx].updatedAt = Date.now();
    } else {
      convs.unshift({
        id: activeConvId,
        title: smartTitle,
        customTitle: false,
        collectionId: null,
        pinned: false,
        updatedAt: Date.now(),
        messages: trimmedMsgs,
      });
    }
    persistConversations(convs);
    if (historySidebar && !historySidebar.hidden) renderHistoryList();
  }
  window.__saveBazConversation = saveCurrentConversation;

  function renderHistoryList() {
    if (!historyList) return;
    const q = String(historySearch?.value || "").trim().toLowerCase();
    const collections = loadCollections();
    let convs = loadConversations();
    if (activeCollectionFilter !== "all" && !collections.some((col) => col.id === activeCollectionFilter)) {
      activeCollectionFilter = "all";
    }
    if (q) {
      convs = convs.filter((c) => {
        if (String(c.title || "").toLowerCase().includes(q)) return true;
        return (c.messages || []).some((m) => String(m.content || "").toLowerCase().includes(q));
      });
    }
    if (activeCollectionFilter !== "all") {
      convs = convs.filter((c) => c.collectionId === activeCollectionFilter);
    }
    convs.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const pinned = convs.filter((c) => c.pinned);
    const unpinned = convs.filter((c) => !c.pinned);

    historyList.innerHTML = "";

    /* Collections toolbar */
    const colBar = document.createElement("div");
    colBar.className = "history-col-bar";
    const mkChip = (label, val, colObj) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "history-col-chip" + (activeCollectionFilter === val ? " on" : "");
      b.textContent = label;
      b.addEventListener("click", () => {
        activeCollectionFilter = val;
        renderHistoryList();
      });
      if (colObj) {
        b.title = "Tape pou filtre · Kenbe/doub-klike pou chanje non";
        b.addEventListener("dblclick", (ev) => {
          ev.stopPropagation();
          const next = window.prompt("Chanje non koleksyon an (vid pou efase):", colObj.name);
          if (next === null) return;
          const allCols = loadCollections();
          const clean = String(next).trim().slice(0, 24);
          if (!clean) {
            persistCollections(allCols.filter((x) => x.id !== colObj.id));
            const allC = loadConversations();
            allC.forEach((cv) => { if (cv.collectionId === colObj.id) cv.collectionId = null; });
            persistConversations(allC);
            if (activeCollectionFilter === colObj.id) activeCollectionFilter = "all";
          } else {
            const target = allCols.find((x) => x.id === colObj.id);
            if (target) target.name = clean;
            persistCollections(allCols);
          }
          renderHistoryList();
        });
      }
      return b;
    };
    colBar.appendChild(mkChip("Tout", "all", null));
    collections.forEach((col) => colBar.appendChild(mkChip(col.name, col.id, col)));
    const addColBtn = document.createElement("button");
    addColBtn.type = "button";
    addColBtn.className = "history-col-chip add";
    addColBtn.textContent = "+ Dosye";
    addColBtn.addEventListener("click", () => {
      const name = window.prompt("Non nouvo koleksyon/dosye a:");
      const clean = String(name || "").trim().slice(0, 24);
      if (!clean) return;
      const allCols = loadCollections();
      allCols.push({ id: `col_${Date.now()}`, name: clean });
      persistCollections(allCols);
      renderHistoryList();
    });
    colBar.appendChild(addColBtn);
    historyList.appendChild(colBar);

    if (!convs.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = q ? "Pa gen rezilta pou rechèch sa a." : "Pa gen konvèsasyon sove ankò.";
      historyList.appendChild(empty);
      return;
    }

    const renderGroup = (label, items) => {
      if (!items.length) return;
      const h = document.createElement("div");
      h.className = "history-section-title";
      h.textContent = label;
      historyList.appendChild(h);
      items.forEach((c) => {
        const row = document.createElement("div");
        row.className = "history-item";
        row.dataset.active = String(c.id === activeConvId);

        const titleBtn = document.createElement("button");
        titleBtn.type = "button";
        titleBtn.className = "history-item-title";
        const displayTitle = c.customTitle ? c.title : (c.title || generateSmartTitle(c.messages?.[0]?.content, c.messages?.[1]?.content));
        titleBtn.textContent = displayTitle;
        titleBtn.addEventListener("click", () => {
          voiceController.stopAll();
          activeConvId = c.id;
          state.messages = (c.messages || []).map((m) => ({ ...m }));
          renderChat();
          toggleHistorySidebar(false);
        });

        const folderBtn = document.createElement("button");
        folderBtn.type = "button";
        folderBtn.className = "history-action-btn";
        folderBtn.title = "Mete nan dosye";
        folderBtn.setAttribute("aria-label", "Mete nan dosye");
        folderBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
        folderBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          let allCols = loadCollections();
          if (!allCols.length) {
            const name = window.prompt("Kreye premye dosye w la (egz. Vwayaj, Travay, Istwa):");
            const clean = String(name || "").trim().slice(0, 24);
            if (!clean) return;
            allCols = [{ id: `col_${Date.now()}`, name: clean }];
            persistCollections(allCols);
          }
          const curIdx = c.collectionId ? allCols.findIndex((x) => x.id === c.collectionId) : -1;
          const nextCol = curIdx < allCols.length - 1 ? allCols[curIdx + 1] : null;
          const all = loadConversations();
          const t = all.find((x) => x.id === c.id);
          if (t) {
            t.collectionId = nextCol ? nextCol.id : null;
            persistConversations(all);
            renderHistoryList();
          }
        });

        const pinBtn = document.createElement("button");
        pinBtn.type = "button";
        pinBtn.className = "history-action-btn";
        pinBtn.dataset.pinned = String(Boolean(c.pinned));
        pinBtn.title = c.pinned ? "Retire epeng" : "Epengle";
        pinBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>';
        pinBtn.setAttribute("aria-label", c.pinned ? "Retire epeng" : "Epengle");
        pinBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const all = loadConversations();
          const t = all.find((x) => x.id === c.id);
          if (t) {
            t.pinned = !t.pinned;
            persistConversations(all);
            renderHistoryList();
          }
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "history-action-btn";
        delBtn.title = "Efase";
        delBtn.setAttribute("aria-label", "Efase");
        delBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>';
        delBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const all = loadConversations().filter((x) => x.id !== c.id);
          persistConversations(all);
          if (c.id === activeConvId) {
            activeConvId = `conv_${Date.now()}`;
            state.messages = [];
            renderChat();
          }
          renderHistoryList();
        });

        row.appendChild(titleBtn);
        row.appendChild(folderBtn);
        row.appendChild(pinBtn);
        row.appendChild(delBtn);
        historyList.appendChild(row);
      });
    };

    renderGroup("Epengle", pinned);
    if (activeCollectionFilter === "all") {
      collections.forEach((col) => {
        renderGroup(col.name, unpinned.filter((c) => c.collectionId === col.id));
      });
      renderGroup("Resan", unpinned.filter((c) => !c.collectionId || !collections.some((col) => col.id === c.collectionId)));
    } else {
      const activeCol = collections.find((col) => col.id === activeCollectionFilter);
      renderGroup(activeCol ? activeCol.name : "Resan", unpinned);
    }
  }

  function toggleHistorySidebar(open) {
    if (!historySidebar || !historyBackdrop) return;
    historySidebar.hidden = !open;
    historyBackdrop.hidden = !open;
    if (historyBtn) historyBtn.setAttribute("aria-expanded", String(open));
    if (open) renderHistoryList();
  }

  if (historyBtn) historyBtn.addEventListener("click", () => toggleHistorySidebar(historySidebar.hidden));
  if (historyCloseBtn) historyCloseBtn.addEventListener("click", () => toggleHistorySidebar(false));
  if (historyBackdrop) historyBackdrop.addEventListener("click", () => toggleHistorySidebar(false));
  if (historySearch) historySearch.addEventListener("input", renderHistoryList);
  if (historyNewBtn) {
    historyNewBtn.addEventListener("click", () => {
      voiceController.stopAll();
      activeConvId = `conv_${Date.now()}`;
      state.messages = [];
      renderChat();
      toggleHistorySidebar(false);
    });
  }
  if (historySettingsBtn) {
    historySettingsBtn.addEventListener("click", () => {
      toggleHistorySidebar(false);
      const sBtn = $("settings-btn");
      if (sBtn) sBtn.click();
    });
  }

  // State-preserving reload & auto-update: return user to EXACTLY where they left off
  const RESUME_STATE_KEY = "baz_resume_state_v1";
  const autoUpdateToggle = $("auto-update-toggle");
  const AUTO_UPDATE_KEY = "baz_auto_update_v1";
  if (autoUpdateToggle) {
    try {
      const savedAuto = localStorage.getItem(AUTO_UPDATE_KEY);
      autoUpdateToggle.checked = savedAuto === null ? true : savedAuto === "true";
    } catch (_) {}
    autoUpdateToggle.addEventListener("change", () => {
      try { localStorage.setItem(AUTO_UPDATE_KEY, String(autoUpdateToggle.checked)); } catch (_) {}
    });
  }

  function saveBazResumeState() {
    try {
      saveCurrentConversation();
      const drawer = $("settings-drawer");
      const activeTab = tabConnectors && tabConnectors.getAttribute("aria-selected") === "true"
        ? "connectors"
        : (tabEmbed && tabEmbed.getAttribute("aria-selected") === "true" ? "embed" : "studio");
      const snap = {
        activeConvId,
        draftText: promptInput ? promptInput.value : "",
        scrollTop: chatStream ? chatStream.scrollTop : 0,
        drawerOpen: drawer ? !drawer.hidden : false,
        activeTab,
        historyOpen: historySidebar ? !historySidebar.hidden : false,
        savedAt: Date.now(),
      };
      localStorage.setItem(RESUME_STATE_KEY, JSON.stringify(snap));
    } catch (_) {}
  }
  window.__saveBazResumeState = saveBazResumeState;

  function restoreBazResumeState() {
    let snap = null;
    try {
      const raw = localStorage.getItem(RESUME_STATE_KEY);
      if (!raw) return false;
      snap = JSON.parse(raw);
      localStorage.removeItem(RESUME_STATE_KEY);
    } catch (_) {
      return false;
    }
    if (!snap || Date.now() - (snap.savedAt || 0) > 10 * 60 * 1000) return false;
    try {
      if (snap.activeConvId) {
        const conv = loadConversations().find((c) => c.id === snap.activeConvId);
        if (conv && Array.isArray(conv.messages)) {
          activeConvId = conv.id;
          state.messages = conv.messages.map((m) => ({ ...m }));
        }
      }
      renderChat();
      if (typeof snap.scrollTop === "number" && chatStream) {
        chatStream.scrollTop = snap.scrollTop;
      }
      if (snap.draftText && promptInput) {
        promptInput.value = snap.draftText;
        autoResizeInput();
      }
      if (snap.drawerOpen) {
        const sBtn = $("settings-btn");
        if (sBtn) sBtn.click();
        if (snap.activeTab) switchView(snap.activeTab);
      } else if (snap.historyOpen) {
        toggleHistorySidebar(true);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function bazSafeReload() {
    voiceController.stopAll();
    if (typeof window.__bazStopActiveMic === "function") window.__bazStopActiveMic();
    saveBazResumeState();
    try {
      localStorage.removeItem("baz_offline_banner");
      localStorage.removeItem("baz_tts_cooldown_until");
      const ob = document.getElementById("baz-offline-banner");
      if (ob) ob.remove();
    } catch (_) {}
    if (window.AndroidSystem && typeof window.AndroidSystem.reloadLatest === "function") {
      try {
        window.AndroidSystem.reloadLatest();
        return;
      } catch (_) {}
    }
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete("offline");
    nextUrl.searchParams.set("v", APP_VERSION);
    nextUrl.searchParams.set("r", String(Date.now()));
    window.location.replace(nextUrl.toString());
  }
  window.__bazSafeReload = bazSafeReload;
  window.bazReload = bazSafeReload;

  async function syncBestEndpointsAndModels() {
    try {
      const apiBase = (state.apiUrl || DEFAULT_ORIGIN).replace(/\/+$/, "");
      const res = await fetch(`${apiBase}/api/config`, { cache: "no-store" });
      if (!res.ok) return;
      const cfg = await res.json();
      const advertisedTts = String(cfg.tts_server_url || "").trim().replace(/\/+$/, "");
      const savedTts = getFatimanUrl();
      if (advertisedTts && !savedTts) {
        try { localStorage.setItem(FATIMAN_URL_KEY, advertisedTts); } catch (_) {}
        if (fatimanUrlInput) fatimanUrlInput.value = advertisedTts;
        if (fatimanStatus) fatimanStatus.textContent = `Otomatik konekte ak sèvè TTS: ${advertisedTts}`;
      } else if (!savedTts && fatimanStatus) {
        const m = cfg.models || {};
        fatimanStatus.textContent = `Mòd oto aktif (${m.gemini_primary || "gemini"} → ${m.groq_primary || "groq"} → Duck.ai · $0 gratis). Mete yon URL Fatiman oswa telechaje vwa offline anba a.`;
      }
      if (activeModelsLabel && cfg.models) {
        const m = cfg.models;
        activeModelsLabel.textContent = `Auto ($0): ${m.gemini_primary} → ${m.groq_primary} → ${m.duckai_fallback} · ASR: ${m.asr_primary}`;
      }
    } catch (_) {}
  }

  const ALL_VOICE_OPTIONS = [
    { value: "female1", label: "Fanm 1" },
    { value: "female2", label: "Fanm 2 (Nòmal)" },
    { value: "female3", label: "Fanm 3" },
    { value: "female4", label: "Fanm 4" },
    { value: "female5", label: "Fanm 5" },
    { value: "female6", label: "Fanm 6" },
    { value: "man1", label: "Gason 1" },
    { value: "man2", label: "Gason 2" },
    { value: "man3", label: "Gason 3" },
    { value: "alba", label: "Alba (Casual · Kyutai)" },
  ];

  async function refreshVoiceOptionsForNetwork() {
    if (!fatimanVoiceSelect) return;
    const isOnline = navigator.onLine !== false;
    const preferred = getFatimanVoice();
    const voiceStatus = $("voice-status");
    const hasCustomServer = Boolean(getFatimanUrl());

    let allowed = [];
    if (isOnline) {
      allowed = hasCustomServer
        ? ALL_VOICE_OPTIONS
        : ALL_VOICE_OPTIONS.filter((v) => v.value !== "alba");
    } else {
      let cachedVoices = [];
      let onnxReady = false;
      if (window.AndroidTTS && window.AndroidTTS.hasNativeModel && window.AndroidTTS.hasNativeModel()) {
        allowed = ALL_VOICE_OPTIONS.filter((v) => v.value !== "alba");
        if (voiceStatus) voiceStatus.textContent = "Offline · 9 vwa Kreyòl natif pare";
        fatimanVoiceSelect.innerHTML = "";
        for (const opt of allowed) {
          const el = document.createElement("option");
          el.value = opt.value; el.textContent = opt.label;
          fatimanVoiceSelect.appendChild(el);
        }
        fatimanVoiceSelect.value = allowed.some((o) => o.value === preferred) ? preferred : "female2";
        fatimanVoiceSelect.disabled = false;
        return;
      }
      if (window.BazFatimanOnnx) {
        try {
          const st = await window.BazFatimanOnnx.checkStatus();
          onnxReady = Boolean(st && st.downloaded);
          if (onnxReady && typeof window.BazFatimanOnnx.getCachedVoices === "function") {
            cachedVoices = await window.BazFatimanOnnx.getCachedVoices();
          }
        } catch (_) {}
      }
      if (onnxReady && cachedVoices.length > 0) {
        allowed = ALL_VOICE_OPTIONS.filter((v) => cachedVoices.includes(v.value));
        if (voiceStatus) voiceStatus.textContent = `Offline · ${allowed.length} vwa Kreyòl pare`;
      } else if (window.AndroidTTS && typeof window.AndroidTTS.isReady === "function" && window.AndroidTTS.isReady()) {
        allowed = [{ value: "system_offline", label: "Vwa sistèm aparèy la (Offline)" }];
        if (voiceStatus) voiceStatus.textContent = "Offline · vwa sistèm aparèy la aktif";
      } else {
        const localVoices = typeof speechSynthesis !== "undefined"
          ? speechSynthesis.getVoices().filter((v) => v.localService)
          : [];
        if (localVoices.length > 0) {
          allowed = [{ value: "system_offline", label: `Vwa lokal (${localVoices[0].name.slice(0, 22)})` }];
          if (voiceStatus) voiceStatus.textContent = "Offline · vwa lokal aparèy la";
        } else {
          allowed = [{ value: "system_offline", label: "Pa gen vwa offline disponib" }];
          if (voiceStatus) voiceStatus.textContent = "Offline · konekte pou vwa Kreyòl";
        }
      }
    }

    fatimanVoiceSelect.innerHTML = "";
    for (const opt of allowed) {
      const el = document.createElement("option");
      el.value = opt.value;
      el.textContent = opt.label;
      fatimanVoiceSelect.appendChild(el);
    }
    const canRestorePreferred = allowed.some((o) => o.value === preferred);
    fatimanVoiceSelect.value = canRestorePreferred ? preferred : allowed[0].value;
    fatimanVoiceSelect.disabled = !isOnline && allowed.length === 1 && allowed[0].value === "system_offline";

    if (isOnline && voiceStatus) {
      voiceStatus.textContent = canRestorePreferred ? `Anliy · ${preferred} aktif` : "Anliy · pi bon vwa aktif";
    }
  }
  window.__refreshBazVoices = refreshVoiceOptionsForNetwork;

  function handleNetworkRecovered() {
    try {
      const ob = document.getElementById("baz-offline-banner");
      if (ob) ob.remove();
    } catch (_) {}
    refreshVoiceOptionsForNetwork();
    syncBestEndpointsAndModels();
    pingServer(true);
    try {
      const q = JSON.parse(localStorage.getItem("baz_offline_queue") || "[]");
      if (q.length) {
        localStorage.removeItem("baz_offline_queue");
        submitText(q[0]);
      }
    } catch (_) {}
  }
  window.__bazOnNetworkOnline = handleNetworkRecovered;

  window.addEventListener("online", handleNetworkRecovered);
  window.addEventListener("offline", () => {
    refreshVoiceOptionsForNetwork();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !state.isLive && navigator.onLine !== false) {
      pingServer(true);
    }
  });
  window.addEventListener("focus", () => {
    if (!state.isLive && navigator.onLine !== false) {
      pingServer(true);
    }
  });

  // Boot — hydrate ALL saved permanent settings and restore exact resume position if reloading
  const initialSettings = readSavedSettings();
  applySettingsToUI(initialSettings);
  try {
    const savedSens = localStorage.getItem("baz_wake_sensitivity") || "normal";
    if (window.AndroidSystem && window.AndroidSystem.setWakeSensitivity) {
      window.AndroidSystem.setWakeSensitivity(savedSens);
    }
  } catch (_) {}
  const restored = restoreBazResumeState();
  if (!restored) renderChat();
  renderConnectorsUI();
  updateRoutePreview();
  pingServer(true);
  syncBestEndpointsAndModels();
  refreshVoiceOptionsForNetwork();
  checkWebAppUpdateBanner();

  const researchModeBtn = $("research-mode-btn");
  if (researchModeBtn) {
    researchModeBtn.addEventListener("click", () => {
      const next = researchModeBtn.getAttribute("aria-pressed") !== "true";
      researchModeBtn.setAttribute("aria-pressed", String(next));
      researchModeBtn.textContent = next ? "📚 Rechèch ON" : "📚 Rechèch";
    });
  }

  if (initialSettings.wakeWord && (SpeechRec || hasNativeWake())) {
    wakeEnabled = true;
    if (hasNativeWake()) startWakeListener();
    else updateWakeUI('Di "Hey Baz" pou Baz koute w.');
  }


  // 1.6.4 connected + side-button settings (Paramèt only, persisted)
  window.__bazConnectedSettings = () => {
    const g = (id, dflt) => { const el = $(id); return el ? Boolean(el.checked) : dflt; };
    return { internet: g("connected-internet-toggle", true), news: g("connected-news-toggle", true),
             social: g("connected-social-toggle", true), deep: g("connected-deep-toggle", true) };
  };
  ["connected-internet-toggle","connected-news-toggle","connected-social-toggle","connected-deep-toggle","side-button-toggle"]
    .forEach((id) => { const el = $(id); if (!el) return;
      try { const v = localStorage.getItem("baz_" + id); if (v !== null) el.checked = v === "true"; } catch (_) {}
      el.addEventListener("change", () => { try { localStorage.setItem("baz_" + id, String(el.checked)); } catch (_) {}
        if (id === "side-button-toggle" && window.AndroidSystem && window.AndroidSystem.setSideButtonEnabled)
          window.AndroidSystem.setSideButtonEnabled(Boolean(el.checked)); });
    });
  // Offline queue for connected queries
  window.addEventListener("online", () => { try {
    const q = JSON.parse(localStorage.getItem("baz_offline_queue") || "[]");
    if (q.length) { localStorage.removeItem("baz_offline_queue"); submitText(q[0]); } } catch (_) {} });
  // Hold-B (1.6.4): NO main-screen Konvèsasyon/Hands-free chips, NO top
  // Hey Baz pill. Paramèt toggles only (separate keys, defaults unchanged:
  // Konvèsasyon ON, Hands-free OFF). Tap B = one turn; hold B 600ms =
  // toggle Hands-free (haptic + chime, long-press never fires tap).
  // Gemini-style slim bar above composer: Ap koute / Ap reflechi / BAZ ap pale.
  (function bazHoldB() {
    const offline = new URLSearchParams(location.search).get("offline") === "1" || !navigator.onLine;
    const composerWrap = document.querySelector(".composer-wrap");
    const composerBox = document.getElementById("chat-form");
    const style = document.createElement("style");
    style.textContent = `
      #baz-listen-bar{display:none;align-items:center;gap:10px;margin:0 auto 8px;padding:7px 16px;
        border-radius:999px;width:fit-content;max-width:92%;font-size:14px;font-weight:600;
        background:linear-gradient(90deg,rgba(27,122,67,.22),rgba(210,16,52,.22));
        border:1px solid rgba(245,158,11,.55);backdrop-filter:blur(8px)}
      #baz-listen-bar.on{display:flex}
      #baz-listen-bar .baz-bar-wave{display:inline-flex;gap:3px;align-items:flex-end;height:16px}
      #baz-listen-bar .baz-bar-wave i{width:4px;border-radius:2px;background:#F59E0B;animation:bazWave 0.9s ease-in-out infinite}
      #baz-listen-bar .baz-bar-wave i:nth-child(2){background:#D21034;animation-delay:.15s;height:16px}
      #baz-listen-bar .baz-bar-wave i:nth-child(1){height:10px}
      #baz-listen-bar .baz-bar-wave i:nth-child(3){background:#1B7A43;animation-delay:.3s;height:12px}
      @keyframes bazWave{0%,100%{transform:scaleY(.5)}50%{transform:scaleY(1.15)}}
      #mic-btn.baz-handsfree-glow{box-shadow:0 0 0 3px rgba(245,158,11,.75),0 0 22px 6px rgba(27,122,67,.65),0 0 34px 10px rgba(210,16,52,.45);border-radius:50%}
      .baz-chip-row,.baz-conversation-chip{display:none!important}`;
    document.head.appendChild(style);
    const bar = document.createElement("div");
    bar.id = "baz-listen-bar"; bar.setAttribute("role", "status"); bar.setAttribute("aria-live", "polite");
    bar.innerHTML = '<span class="baz-bar-wave" aria-hidden="true"><i></i><i></i><i></i></span><span id="baz-listen-label">Pale ak Baz ou, m\'ap tandew!</span>';
    if (composerWrap && composerBox) composerWrap.insertBefore(bar, composerBox);
    else if (composerWrap) composerWrap.appendChild(bar);
    if (offline && !document.getElementById("baz-offline-banner")) {
      const b = document.createElement("div");
      b.id = "baz-offline-banner"; b.className = "baz-offline-banner"; b.setAttribute("role", "status");
      b.textContent = navigator.onLine?"Konekte — sous an dirèk disponib":"Òflayn — vwa Fatiman aktif";
      bar.parentNode.insertBefore(b, bar);
    }
    let conversationMode = true; try { const v = localStorage.getItem("baz_conversation_mode"); conversationMode = v === null ? true : v === "true"; } catch (_) {}
    let keepListening = false; try { keepListening = localStorage.getItem("baz_keep_listening") === "true"; } catch (_) {}
    window.__bazHandsFree = keepListening;
    let emptyListens = 0;
    const convToggle = document.getElementById("conversation-toggle");
    const hfToggle = document.getElementById("handsfree-toggle");
    const paint = () => {
      if (convToggle) convToggle.checked = conversationMode;
      if (hfToggle) hfToggle.checked = keepListening;
      window.__bazHandsFree = keepListening;
      micBtn.classList.toggle("baz-handsfree-glow", keepListening);
      micBtn.setAttribute("aria-pressed", String(keepListening));
      if (!keepListening && !state.recording && !state.busy) bar.classList.remove("on");
    };
    const chime = (on) => { try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ctx = new AC(); const notes = on ? [587.33, 880] : [880, 587.33];
      notes.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + i * 0.14); o.stop(ctx.currentTime + i * 0.14 + 0.16); });
    } catch (_) {} };
    const setHandsFree = (on, reason) => {
      keepListening = Boolean(on);
      try { localStorage.setItem("baz_keep_listening", String(keepListening)); } catch (_) {}
      paint(); chime(keepListening);
      if (navigator.vibrate) navigator.vibrate(keepListening ? [40, 40, 40] : 60);
      console.log(`BAZ_MIC: handsfree=${keepListening} reason=${reason}`);
      if (keepListening && !state.recording && !state.busy) toggleMic();
      if (!keepListening && state.recording) toggleMic();
      if (!keepListening) bar.classList.remove("on");
    };
    window.__bazSetHandsFree = setHandsFree;
    if (convToggle) convToggle.addEventListener("change", () => {
      conversationMode = convToggle.checked;
      try { localStorage.setItem("baz_conversation_mode", String(conversationMode)); } catch (_) {}
      paint(); if (!conversationMode && !keepListening && state.recording) toggleMic();
    });
    if (hfToggle) hfToggle.addEventListener("change", () => setHandsFree(hfToggle.checked, "paramet"));
    // Hold B 600ms (or Push-to-Talk when baz_ptt_mode is enabled).
    let holdTimer = null, longPressed = false, pttActive = false;
    const isPttMode = () => { try { return localStorage.getItem("baz_ptt_mode") === "true"; } catch (_) { return false; } };
    micBtn.addEventListener("pointerdown", () => {
      longPressed = false;
      pttActive = false;
      if (isPttMode()) {
        pttActive = true;
        longPressed = true;
        if (!state.recording && !_stt.active) {
          pauseWakeListener();
          toggleMic();
        }
        return;
      }
      holdTimer = setTimeout(() => { longPressed = true; setHandsFree(!keepListening, "hold-B"); }, 600);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
      micBtn.addEventListener(ev, () => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        if (pttActive) {
          pttActive = false;
          if (state.recording || _stt.active) toggleMic();
        }
      }));
    micBtn.addEventListener("click", (e) => {
      if (longPressed) { e.preventDefault(); e.stopImmediatePropagation(); longPressed = false; }
    }, true);
    // Bar + state sync: wrap __setBazState (wake indicator is transient:
    // wake -> chime/glow -> listening replaces it, bar shows Ap koute).
    const origSetState = window.__setBazState;
    window.__setBazState = function (mode, msg) {
      if (origSetState) origSetState(mode, msg);
      const label = document.getElementById("baz-listen-label");
      const labels = { listening: "Pale ak Baz ou, m'ap tandew!", thinking: "M ap reflechi...", speaking: "M ap pale...", wake: "Pale ak Baz ou, m'ap tandew!" };
      if (labels[mode]) { if (label) label.textContent = labels[mode]; bar.classList.add("on"); }
      else if (!keepListening) bar.classList.remove("on");
      if (mode === "idle" && window.__bazMicOwner && !state.recording)
        window.__bazMicOwner.transition(keepListening ? "HANDSFREE_LISTENING" : "IDLE", "ui-idle");
    };
    paint();
    window.__bazConversationFollowUp = (spokenText) => {
      const isQuestion = /\?\s*$/.test(String(spokenText || "").trim());
      if (!(conversationMode && isQuestion) && !keepListening) { if (window.__setBazState) window.__setBazState("idle", ""); return; }
      setTimeout(() => { // 350ms echo guard after TTS
        if (!state.busy && !state.recording) toggleMic();
      }, 350);
    };
    window.__bazConversationStopCheck = (text) => {
      const t = String(text || "").trim().toLowerCase();
      if (!t) { if (++emptyListens >= 2 && !keepListening) { if (window.__setBazState) window.__setBazState("idle", ""); } return true; }
      emptyListens = 0;
      if (["stop", "kanpe", "ase", "mèsi", "mesi", "bye", "orevwa"].some(w => t === w || t.startsWith(w + " "))) {
        conversationMode = false; keepListening = false;
        try { localStorage.setItem("baz_conversation_mode", "false"); localStorage.setItem("baz_keep_listening", "false"); } catch (_) {}
        paint(); bar.classList.remove("on");
        if (window.NativeBridge && window.NativeBridge.stop) window.NativeBridge.stop();
        if (state.recording) toggleMic();
        if (window.__setBazState) window.__setBazState("idle", "Orevwa!");
        return true;
      }
      return false;
    };
  })();

  // 1.6.4 themes/desktop/greetings
  (function baz164(){
    const THEMES=[["navy","BAZ Navy"],["light","Off-White"],["nwa-vet","Nwa Vèt"],["lavann-kle","Lavann Klè"],["ve-lannwit","Vè Lannwit"],["ayiti-ble-wouj","Ayiti Ble-Wouj"],["soley-leve","Solèy Leve"],["lanme-karayib","Lanmè Karayib"],["kafe-kreyol","Kafe Kreyòl"],["bwa-kayiman","Bwa Kayiman"],["kanaval","Kanaval"],["papye-ansyen","Papye Ansyen"],["nwa-pi","Nwa Pi OLED"]];
    const apply=(t)=>{ applyBazTheme(t); };
    window.__bazApplyTheme=apply;
    const box=document.getElementById("baz-theme-previews");
    if(box){ THEMES.forEach(([t,label])=>{ const b=document.createElement("button");
      b.type="button"; b.className="baz-theme-card"; b.dataset.t=t; b.setAttribute("role","radio"); b.textContent=label;
      b.addEventListener("click",()=>apply(t)); box.appendChild(b); }); }
    const sel=document.getElementById("ui-theme-select");
    [["baz-glow-range","--baz-glow"],["baz-glass-range","--baz-glass"]].forEach(([id,v])=>{
      const el=document.getElementById(id); if(!el) return;
      try{ const saved=localStorage.getItem("baz_"+id); if(saved!==null) el.value=saved; }catch(_){}
      const set=()=>{ document.documentElement.style.setProperty(v,String(el.value/100));
        try{localStorage.setItem("baz_"+id,el.value);}catch(_){} };
      el.addEventListener("input",set); set(); });
    let savedTheme="navy"; try{savedTheme=localStorage.getItem("baz_theme")||"navy";}catch(_){}
    apply(savedTheme);
    // Greetings cycle (time/day, no repeat consecutively)
    window.__bazGreeting=()=>{ const now=new Date(), h=now.getHours(), d=now.getDay();
      const pool=h<5?["Ou poko dòmi? M la pou ou.","Bonswa, m la si w bezwen m."]:
        h<12?["Bon Bagay! Bonjou maten, kijan m ka ede w?","Bonjou! Sa n ap fè jodi a?","Bon Bagay! M la pou ou."]:
        h<18?["Bon apre midi, kijan m ka ede w?","Bon apre midi! Pale ak Baz ou."]:
        ["Bonswa, kijan m ka ede w?","Bonswa! Sa k ap pase?"];
      if(d===0||d===6) pool.push("Bon wikenn! Kijan m ka ede w?");
      let last=""; try{last=localStorage.getItem("baz_last_greeting")||"";}catch(_){}
      const choices=pool.filter(g=>g!==last); const g=choices[Math.floor(Math.random()*choices.length)]||pool[0];
      try{localStorage.setItem("baz_last_greeting",g);}catch(_){} return g; };
    const greetEl=document.getElementById("baz-empty-greeting");
    if(greetEl) greetEl.textContent=window.__bazGreeting();
    // Desktop nav + right news panel (CSS shows >=1024px only)
    const shell=document.querySelector(".app-shell");
    if(shell && !document.querySelector(".baz-desktop-nav")){
      const nav=document.createElement("nav"); nav.className="baz-desktop-nav"; nav.setAttribute("aria-label","BAZ");
      nav.innerHTML='<strong style="font-size:20px">BAZ</strong><small>Asistan AI an Kreyòl</small>';
      [["Akèy",()=>window.scrollTo(0,0)],["Konvèsasyon",()=>{const i=document.getElementById("prompt-input"); if(i)i.focus();}],
       ["Nouvèl",()=>{if(typeof window.submitText==="function")window.submitText("Ki nouvèl jodi a Ayiti?");}],
       ["Rechèch",()=>{const i=document.getElementById("prompt-input"); if(i){i.value="Fè rechèch pwofon sou "; autoResizeInput(); i.focus();}}],
       ["Paramèt",()=>{const b=document.getElementById("settings-btn"); if(b)b.click();}]]
       .forEach(([label,fn])=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",fn);nav.appendChild(b);});
      shell.insertBefore(nav,shell.firstChild);
      const right=document.createElement("aside"); right.className="baz-desktop-right";
      right.style.display=(function(){try{return JSON.parse(localStorage.getItem('baz_bagay_enabled')||'false')===true?'':'none';}catch(_){return 'none';}})(); right.innerHTML='<h3>Bagay nèf</h3><p><small>Nouvèl, tandans ak Pou ou — san Wikipedia. Li chaje sèlman lè w peze.</small></p>';
      const rb=document.createElement("button"); rb.type="button"; rb.textContent="Louvri Bagay nèf";
      rb.addEventListener("click",()=>{ if(window.__bazDiscovery) window.__bazDiscovery.open(); });
      right.appendChild(rb);
      shell.appendChild(right);
    }
    document.addEventListener("keydown",(e)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();const i=document.getElementById("prompt-input");if(i)i.focus();}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="n"){e.preventDefault();const b=document.getElementById("clear-chat-btn");if(b)b.click();}
    });
  })();
})();

/* BAZ 1.6.5 — fluid adaptive, festive calendar, discovery, humor/games/
   homework, plugins registry, translation clarification, expressive
   voice/SFX. Zero-cost, offline-capable, no core/mic/TTS breakage:
   every feature is additive and plugin-gated. */
(function baz165(){
  "use strict";
  const LS={get(k,d){try{const v=localStorage.getItem(k);return v===null?d:JSON.parse(v);}catch(_){return d;}},
            set(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(_){}}};
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const safeUrl=u=>/^https?:\/\//i.test(String(u||""))?String(u):"";

  /* ---------- Plugins registry (official first, sandboxed by design) ---------- */
  const PLUGINS=[
    {id:"nouvel",name:"Nouvèl",desc:"Nouvèl sou Ayiti/dyaspora/monn ak sous",perms:["search","cards"]},
    {id:"meteo",name:"Meteo",desc:"Meteyo lokal",perms:["search","cards"]},
    {id:"mizik",name:"Mizik",desc:"Mizik/videyo (lyen ofisyèl)",perms:["search","cards"]},
    {id:"bib",name:"Bib",desc:"Vèsè ak lekti",perms:["search","tts"]},
    {id:"tradiksyon",name:"Tradiksyon",desc:"Tradiksyon + klarifikasyon",perms:["tts","cards"]},
    {id:"devwa",name:"Devwa",desc:"Èd devwa etap pa etap",perms:["cards","storage"]},
    {id:"jwet",name:"Jwèt",desc:"Blag, devinèt, quiz, konte",perms:["tts","storage"]},
    {id:"biznis",name:"Biznis/Imobilye",desc:"Ide biznis ak imobilye",perms:["search","cards"]}];
  const pluginState=LS.get("baz_plugins_v1",{});
  const pluginOn=id=>pluginState[id]!==false;
  window.__bazPlugins={list:()=>PLUGINS.map(p=>({...p,enabled:pluginOn(p.id)})),
    set:(id,on)=>{pluginState[id]=!!on;LS.set("baz_plugins_v1",pluginState);renderDiscovery();}};

  /* ---------- Festive calendar (embedded fallback = kreyol_calendar.json) ---------- */
  const CALENDAR={version:"1.0.0",entries:[
    {m:1,d:1,name:"Endepandans + Soup Joumou",tone:"celebration",greeting:"Bòn fèt Endepandans! Soup joumou pare?",accent:"#d21034",card:"1 janvye 1804 — Ayiti vin premye repiblik nwa endepandan. Soup joumou se senbòl libète nou."},
    {m:1,d:2,name:"Jou Zansèt",tone:"solemn",greeting:"Jodi a se Jou Zansèt — nou sonje yo ak respè.",accent:"#00209f",card:"2 janvye: nou onore zansèt ki te batay pou libète a."},
    {m:2,d:0,range:"kanaval",name:"Kanaval",tone:"celebration",greeting:"Se sezon Kanaval — mizik ak koulè!",accent:"#f59e0b",card:"Kanaval: defile, mizik, kostim. Fete ak respè."},
    {m:5,d:1,name:"Fèt Travay/Agrikilti",tone:"celebration",greeting:"Bòn fèt Travay! Respè pou tout travayè.",accent:"#16a34a",card:"1 me: travay ak agrikilti, fondasyon peyi a."},
    {m:5,d:0,range:"heritage",name:"Haitian Heritage Month",tone:"celebration",greeting:"Mwa Eritaj Ayisyen nan dyaspora a!",accent:"#00209f",card:"Me: dyaspora a selebre kilti ayisyen."},
    {m:5,d:18,name:"Fèt Drapo",tone:"celebration",greeting:"Bòn Fèt Drapo! Ble ak wouj nou fyè.",accent:"#00209f",card:"18 me 1803, Akayè: drapo a fèt. L'union fait la force."},
    {m:8,d:14,name:"Bwa Kayiman",tone:"solemn",greeting:"14 out — nou sonje Bwa Kayiman ak respè.",accent:"#7c2d12",card:"14 out 1791: seremoni Bwa Kayiman, etensèl revolisyon an."},
    {m:10,d:17,name:"Desalin — remembrance",tone:"solemn",greeting:"17 oktòb — jou remembrance Desalin, ak respè.",accent:"#374151",card:"17 oktòb 1806: lanmò Jean-Jacques Dessalines. Ton solanèl, pa fèt."},
    {m:11,d:1,name:"Fèt Gede",tone:"cultural",greeting:"Fèt Gede — kilti nou, ak respè.",accent:"#6d28d9",card:"1-2 novanm: Fèt Gede, tradisyon kiltirèl ak respè pou mò yo."},
    {m:11,d:2,name:"Fèt Gede",tone:"cultural",greeting:"Fèt Gede — kilti nou, ak respè.",accent:"#6d28d9",card:"1-2 novanm: Fèt Gede."},
    {m:11,d:18,name:"Batay Vètyè",tone:"celebration",greeting:"Bòn fèt Batay Vètyè!",accent:"#d21034",card:"18 novanm 1803: viktwa Vètyè, dènye batay endepandans lan."},
    {m:12,d:25,name:"Nwèl",tone:"celebration",greeting:"Jwaye Nwèl! Lapè ak lanmou pou fanmi w.",accent:"#16a34a",card:"25 desanm: Nwèl, fanmi, pataj."},
    {m:12,d:31,name:"Vèy 31 Desanm",tone:"celebration",greeting:"Dènye jou ane a — soup joumou demen!",accent:"#f59e0b",card:"31 desanm: preparasyon soup joumou ak nouvo ane."}]};
  let calendar=CALENDAR;
  fetch("kreyol_calendar.json").then(r=>r.ok?r.json():null).then(j=>{if(j&&j.entries){calendar=j;renderFestive();}}).catch(()=>{});
  function festiveFor(date){
    const m=date.getMonth()+1,d=date.getDate();
    let hit=calendar.entries.find(e=>e.m===m&&e.d===d);
    if(!hit&&m===2)hit=calendar.entries.find(e=>e.range==="kanaval");
    if(!hit&&m===5)hit=calendar.entries.find(e=>e.range==="heritage");
    return hit||null;
  }
  window.__bazFestive=festiveFor;
  function renderFestive(){
    const old=document.getElementById("baz-festive-banner"); if(old)old.remove();
    if(LS.get("baz_festive_enabled",true)===false)return;
    const test=LS.get("baz_festive_test_date","");
    const date=test?new Date(test+"T12:00:00"):new Date();
    const f=festiveFor(date); if(!f)return;
    document.documentElement.style.setProperty("--baz-festive-accent",f.accent||"#f59e0b");
    /* 2.5.8: static festive banner deleted; content lives in golden nugget carousel */
    const greet=document.getElementById("baz-empty-greeting");
    if(greet&&!test)greet.textContent=f.greeting;
  }

  /* ---------- Fluid adaptive content type ---------- */
  function classify(text){
    const t=String(text||"").toLowerCase();
    if(/nouvèl|nouvel|news|aktyalite/.test(t))return"news";
    if(/rechèch pwofon|deep research|atik|sous \[|konpare/.test(t))return"research";
    if(/meteyo|lapli|tanperati|weather/.test(t))return"weather";
    if(/tradwi|tradiksyon|translate/.test(t))return"translation";
    if(/mizik|chante|videyo|youtube|soundcloud/.test(t))return"music";
    const h=new Date().getHours();
    if(h<11)return"morning"; if(h>=19)return"evening"; return"chat";
  }
  window.__bazClassify=classify;
  const stream=document.getElementById("chat-stream");
  if(stream&&window.MutationObserver){
    let timer=null;
    new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(()=>{
      const last=stream.lastElementChild;
      document.body.dataset.bazContent=classify(last?last.textContent:"");
    },250);}).observe(stream,{childList:true,subtree:false});
  }

  /* ---------- Humor / games / homework (offline pools) ---------- */
  const JOKES=[
    "Poukisa kòk la travèse wout la? Pou l al wè lòt bò a — men li te bliye poukisa nan mitan wout!",
    "Ki sa yon pwason di lè l wè yon lòt pwason? — Sak pase, frè m, dlo a bon jodi a?",
    "Pwofesè a mande: kisa ki pi rapid, panse oswa limyè? Elèv la reponn: panse — paske m deja panse repons lan anvan w fin poze kesyon an!",
    "Dèyè mòn gen mòn — men si w monte mòn lan ak yon bon blag, wout la vin pi kout!"];
  const RIDDLES=[
    {q:"M gen dan men m pa mòde. Kisa m ye?",a:"Yon peny!"},
    {q:"Plis ou retire ladan m, plis m vin gwo. Kisa m ye?",a:"Yon twou!"},
    {q:"M pale san bouch, m tande san zòrèy. Kisa m ye?",a:"Yon eko!"}];
  const QUIZ=[
    {q:"Ki ane Ayiti te pran endepandans li?",opts:["1804","1791","1915"],a:0},
    {q:"Ki dat Fèt Drapo?",opts:["18 me","1 janvye","18 novanm"],a:0},
    {q:"Ki soup tradisyonèl 1 janvye?",opts:["Soup joumou","Soup pwa","Bouyon"],a:0}];
  let jokeIdx=LS.get("baz_joke_idx",0), score=LS.get("baz_game_score",0);
  window.__bazJoke=()=>{const j=JOKES[jokeIdx%JOKES.length];jokeIdx++;LS.set("baz_joke_idx",jokeIdx);return j;};
  function card(html){const c=document.createElement("section");c.className="baz165-card";c.innerHTML=html;return c;}
  function playGame(kind,mount){
    mount.innerHTML="";
    if(kind==="blag"){const j=window.__bazJoke();
      mount.appendChild(card("<h4>Blag</h4><p>"+esc(j)+"</p><div class='baz165-row'><button data-r='bon'>Bon 😄</button><button data-r='pa'>Pa bon</button><button data-r='next'>Yon lòt</button></div>"));
      mount.querySelectorAll("button").forEach(b=>b.onclick=()=>{if(b.dataset.r==="next")playGame("blag",mount);
        else{const r=LS.get("baz_joke_ratings",[]);r.push({joke:j,rating:b.dataset.r});LS.set("baz_joke_ratings",r);b.textContent="Mèsi!";}});}
    else if(kind==="devinet"||kind==="quiz"){
      const item=kind==="quiz"?QUIZ[Math.floor(Math.random()*QUIZ.length)]:RIDDLES[Math.floor(Math.random()*RIDDLES.length)];
      const opts=item.opts||[item.a,"M pa konnen"];
      mount.appendChild(card("<h4>"+(kind==="quiz"?"Quiz Ayiti":"Devinèt")+"</h4><p>"+esc(item.q)+"</p><div class='baz165-row'>"+
        opts.map((o,i)=>"<button data-i='"+i+"'>"+esc(o)+"</button>").join("")+"</div><p class='baz165-score'>Skò: "+score+"</p>"));
      mount.querySelectorAll("button").forEach(b=>b.onclick=()=>{
        const ok=kind==="quiz"?Number(b.dataset.i)===item.a:b.textContent===item.a;
        mount.querySelectorAll("button").forEach(x=>x.disabled=true);
        if(ok){score+=10;LS.set("baz_game_score",score);b.textContent="Bravo! +10 🎉";playSfx("win");}
        else{b.textContent="Non — repons lan: "+(item.opts?item.opts[item.a]:item.a);playSfx("lose");}
        const row=document.createElement("div");row.className="baz165-row";
        row.innerHTML="<button data-next='1'>Yon lòt</button><button data-close='1'>Fèmen</button>";
        mount.firstChild.appendChild(row);
        row.querySelector("[data-next]").onclick=()=>playGame(kind,mount);
        row.querySelector("[data-close]").onclick=()=>{mount.innerHTML="";};
        const cardEl=mount.firstChild;
        setTimeout(()=>{if(mount.firstChild===cardEl)mount.innerHTML="";},6000); // auto move-on
      });}
    else if(kind==="konte"){const a=2+Math.floor(Math.random()*20),b=2+Math.floor(Math.random()*20);
      mount.appendChild(card("<h4>Konte</h4><p>Konbyen "+a+" + "+b+" ye?</p><div class='baz165-row'><input inputmode='numeric' aria-label='Repons'><button>Verifye</button></div>"));
      const inp=mount.querySelector("input"),btn=mount.querySelector("button");
      btn.onclick=()=>{if(Number(inp.value)===a+b){score+=10;LS.set("baz_game_score",score);btn.textContent="Bravo! +10";playSfx("win");}else btn.textContent="Eseye ankò";};}}
  window.__bazHomework=(topic,level)=>"Ede m ak devwa sa a etap pa etap, pa ban m repons lan sèlman: "+topic+
    ". Nivo: "+(level||"lekòl")+". Eksplike chak etap an Kreyòl senp, poze m yon kesyon pratik apre chak etap, epi site sous si se rechèch.";

  /* ---------- Translation clarification (never process gibberish) ---------- */
  function senseCheck(text){
    const t=String(text||"").trim(); if(t.length<4)return{ok:true};
    const words=t.split(/\s+/); const letters=t.replace(/[^a-zà-ÿ]/gi,"");
    const vowels=(letters.match(/[aeiouyàèéò]/gi)||[]).length;
    const ratio=letters.length?vowels/letters.length:0;
    const longNoVowel=words.some(w=>w.length>6&&!/[aeiouyàèéò]/i.test(w));
    if(ratio<0.18||longNoVowel)return{ok:false,reason:"low-sense",
      prompt:"M pat byen tande, ou te vle di...? Tanpri repete l dousman, oswa ekri l."};
    return{ok:true};
  }
  window.__bazClarifyCheck=senseCheck;

  /* ---------- Expressive voice + SFX (own WebAudio tones, zero-cost) ---------- */
  const EMOTIONS={kontan:{rate:1.03,pitch:1.06},kalm:{rate:.96,pitch:.98},serye:{rate:.94,pitch:.95},
    eksite:{rate:1.08,pitch:1.1},konpasyon:{rate:.93,pitch:.97},reflechi:{rate:.95,pitch:1},
    komik:{rate:1.02,pitch:1.05},solanel:{rate:.9,pitch:.94},nouvel:{rate:1,pitch:1},net:{rate:1,pitch:1}};
  function detectEmotion(text){
    const t=String(text||"").toLowerCase();
    if(/nouvèl|nouvel|news/.test(t))return"nouvel";
    if(/desalin|remembrance|lanmò|tragedi|matye/.test(t))return"solanel";
    if(/blag|😄|haha/.test(t))return"komik";
    if(/bravo|felisitasyon|bòn fèt|jwaye/.test(t))return"kontan";
    if(/mèsi|padon|kouraj|pa dekouraje/.test(t))return"konpasyon";
    return LS.get("baz_voice_emotion","net");
  }
  window.__bazExpressive=(text)=>{
    const mode=LS.get("baz_voice_emotion","auto");
    const emotion=mode==="off"?"net":(mode==="auto"?detectEmotion(text):mode);
    const intensity=Number(LS.get("baz_voice_intensity",50))/100;
    const base=EMOTIONS[emotion]||EMOTIONS.net;
    return{emotion,rate:1+(base.rate-1)*intensity*2,pitch:1+(base.pitch-1)*intensity*2,
      ttsText:String(text||"").replace(/\.\.\./g,"… ")};
  };
  let audioCtx=null;
  function playSfx(kind){
    if(LS.get("baz_sfx_enabled",true)===false)return;
    try{audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();
      const vol=Number(LS.get("baz_sfx_volume",40))/100*0.15;
      const notes={wake:[660,880],listen:[520],success:[660,880,990],win:[523,659,784],lose:[330,262],notify:[880]}[kind]||[660];
      notes.forEach((f,i)=>{const o=audioCtx.createOscillator(),g=audioCtx.createGain();
        o.frequency.value=f;o.type="sine";g.gain.value=vol;
        o.connect(g);g.connect(audioCtx.destination);
        o.start(audioCtx.currentTime+i*0.12);o.stop(audioCtx.currentTime+i*0.12+0.11);});
    }catch(_){}
  }
  window.__bazSfx=playSfx;

  /* ---------- Bagay Nèf v2 (1.6.6): collapsed inline, lazy, max 3 ----------
     Popup-freeze fix: NEVER popup/overlay/auto-expand/auto-fetch on chat
     open. One collapsed row in normal flow above the composer; fetch only
     on user tap, async + abortable, renders max 3 compact cards first. */
  const disc={open:false,loaded:false,loading:false,cards:[],shown:3,ctrl:null,generatedAt:"",fromCache:false};
  function discPersonal(){return LS.get("baz_personalization",true)!==false;}
  function discTopics(){
    if(!discPersonal())return{interests:[],recent:[]};
    const generic=["ayiti","haiti","dyaspora","diaspora","nouvel","nouvèl","news"];
    const interests=LS.get("baz_interests",[]).filter(i=>i&&!generic.includes(String(i).toLowerCase())).slice(-6);
    // Recent-chat topics derived ON-DEVICE from local history; only short
    // topic keywords are sent, never raw conversation text.
    const stop=new Set("mwen ou li nou yo ki sa kisa kijan pou ak nan sou de la yon pa ap te pral mande di pale ban bonjou bonswa mesi mèsi tanpri".split(" "));
    const recent=[];
    try{
      const convs=JSON.parse(localStorage.getItem("baz_conversations_v1")||"[]")
        .sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).slice(0,4);
      for(const c of convs){
        const firstUser=(c.messages||[]).find(m=>m.role==="user");
        const words=String(firstUser?firstUser.content:(c.title||"")).toLowerCase()
          .replace(/[^a-zà-ÿ0-9\s-]/gi," ").split(/\s+/)
          .filter(w=>w.length>2&&!stop.has(w)&&!generic.includes(w));
        if(words.length){const t=words.slice(0,3).join(" ");
          if(!recent.includes(t))recent.push(t);}
        if(recent.length>=3)break;
      }
    }catch(_){}
    return{interests,recent};
  }
  function discAge(iso){
    const d=new Date(iso); if(isNaN(d))return"";
    const mins=Math.max(0,Math.round((Date.now()-d.getTime())/60000));
    if(mins<60)return"ilè a "+Math.max(1,mins)+" min";
    const today=new Date(); today.setHours(0,0,0,0);
    const day=new Date(d); day.setHours(0,0,0,0);
    const hh=String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
    if(day.getTime()===today.getTime())return"jodi a "+hh;
    if(today.getTime()-day.getTime()===86400000)return"yè "+hh;
    return Math.round(mins/60)+"è de sa";
  }
  function discDraw(){
    const box=document.getElementById("baz-discovery-cards"); if(!box)return;
    box.innerHTML="";
    const dismissed=LS.get("baz_discovery_dismissed",[]);
    const cards=disc.cards.filter(c=>!dismissed.includes(c.title));
    if(!cards.length){
      box.innerHTML="<small>Pa gen nouvo ki vo lapenn kounye a.</small> "+
        "<button type='button' class='baz166-mini' id='baz-disc-refresh2'>Rafrechi</button>";
      const r=document.getElementById("baz-disc-refresh2");
      if(r)r.onclick=()=>discLoad(true);
      return;
    }
    if(disc.fromCache&&disc.generatedAt){
      const note=document.createElement("small");
      note.textContent="Kach: "+discAge(disc.generatedAt)+" — ap rafrechi...";
      box.appendChild(note);
    }
    const frag=document.createDocumentFragment();
    cards.slice(0,disc.shown).forEach(c=>{
      const el=card("");
      el.className="baz165-card baz166-card";
      el.innerHTML="<div class='baz166-meta'><span class='baz166-badge baz166-"+esc(c.kind||"news")+"'>"+
        esc(c.badge||"Nouvo kounye a")+"</span><small>"+esc(discAge(c.published_at))+"</small></div>"+
        "<strong class='baz166-title' title='"+esc(c.title)+"'>"+esc(c.title)+"</strong>"+
        (c.summary?"<p class='baz166-summary'>"+esc(c.summary)+"</p>":"")+
        "<small>"+esc(c.source||"")+(c.cluster_sources&&c.cluster_sources.length?
          " · Lòt sous: "+esc(c.cluster_sources.join(", ")):"")+"</small>"+
        "<small class='baz166-why'>Poukisa m we sa: "+esc(c.why||"Nouvèl sou Ayiti/dyaspora")+"</small>"+
        "<div class='baz165-row baz166-actions'>"+
        (safeUrl(c.url)?"<a target='_blank' rel='noopener noreferrer' href='"+esc(safeUrl(c.url))+"'>Louvri</a>":"")+
        "<button type='button' data-a='save'>Sove</button>"+
        "<button type='button' data-a='more'>Plis konsa</button>"+
        "<button type='button' data-a='dismiss'>Pa enterese</button></div>";
      el.querySelectorAll("button").forEach(b=>b.onclick=()=>{
        if(b.dataset.a==="dismiss"){
          const d=LS.get("baz_discovery_dismissed",[]); d.push(c.title);
          LS.set("baz_discovery_dismissed",d.slice(-40));
          if(c.topic){const dt=LS.get("baz_discovery_dismissed_topics",[]);
            dt.push(c.topic); LS.set("baz_discovery_dismissed_topics",dt.slice(-20));}
          if(c.source){const ds=LS.get("baz_discovery_dismissed_sources",[]);
            ds.push(c.source); LS.set("baz_discovery_dismissed_sources",ds.slice(-20));}
          el.remove();
        }
        if(b.dataset.a==="save"){
          const saved=LS.get("baz_discovery_saved",[]);
          if(!saved.some(x=>x.url===c.url))saved.push(c);
          LS.set("baz_discovery_saved",saved.slice(-30)); b.textContent="Sove ✓";
        }
        if(b.dataset.a==="more"){
          const interests=LS.get("baz_interests",[]);
          const t=c.topic||c.title.split(/\s+/).slice(0,3).join(" ");
          if(t&&!interests.includes(t))interests.push(t);
          LS.set("baz_interests",interests.slice(-12)); b.textContent="N ap sonje ✓";
        }});
      frag.appendChild(el);
    });
    box.appendChild(frag);
    if(cards.length>disc.shown){
      const more=document.createElement("button");
      more.type="button"; more.className="baz166-mini";
      more.textContent="Plis ("+(cards.length-disc.shown)+")";
      more.onclick=()=>{disc.shown+=3;discDraw();};
      box.appendChild(more);
    }
  }
  function discLoad(force){
    if(disc.loading||(disc.loaded&&!force))return;
    disc.loading=true;
    const box=document.getElementById("baz-discovery-cards");
    if(box&&!disc.cards.length)box.innerHTML="<small>M ap chèche nouvèl, tandans ak Pou ou...</small>";
    const topics=discTopics();
    let location=""; try{location=(Intl.DateTimeFormat().resolvedOptions().timeZone||"")
      .split("/").pop().replace(/_/g," ");}catch(_){}
    const ctrl=("AbortController" in window)?new AbortController():null;
    disc.ctrl=ctrl;
    const timer=ctrl?setTimeout(()=>ctrl.abort(),9000):null;
    const run=()=>fetch("/api/discovery",{method:"POST",
      headers:{"Content-Type":"application/json"},
      signal:ctrl?ctrl.signal:undefined,
      body:JSON.stringify({interests:topics.interests,recent_topics:topics.recent,
        personalization:discPersonal(),location,
        dismissed_titles:LS.get("baz_discovery_dismissed",[]),
        dismissed_topics:LS.get("baz_discovery_dismissed_topics",[]),
        dismissed_sources:LS.get("baz_discovery_dismissed_sources",[])})})
      .then(r=>r.json()).then(d=>{
        disc.cards=Array.isArray(d.cards)?d.cards:[]; disc.shown=3;
        disc.loaded=true; disc.fromCache=false; disc.generatedAt=d.generated_at||"";
        LS.set("baz_discovery_cache_v2",{cards:disc.cards,generated_at:disc.generatedAt});
        if(disc.open)discDraw();
      }).catch(()=>{ if(disc.open&&!disc.cards.length)discDraw(); })
      .finally(()=>{disc.loading=false; if(timer)clearTimeout(timer);});
    // Idle-scheduled so opening the panel never blocks composer/mic/TTS.
    if(window.requestIdleCallback)requestIdleCallback(run,{timeout:1200});
    else setTimeout(run,0);
  }
  function discToggle(open){
    const panel=document.getElementById("baz-discovery"); if(!panel)return;
    disc.open=(open===undefined)?!disc.open:!!open;
    const body=document.getElementById("baz-discovery-body");
    const head=document.getElementById("baz-discovery-head");
    if(body)body.hidden=!disc.open;
    if(head)head.setAttribute("aria-expanded",String(disc.open));
    const chev=document.getElementById("baz-discovery-chev");
    if(chev)chev.textContent=disc.open?"▾":"▸";
    if(disc.open){
      if(!disc.cards.length){
        const cache=LS.get("baz_discovery_cache_v2",null);
        if(cache&&Array.isArray(cache.cards)&&cache.cards.length){
          disc.cards=cache.cards; disc.generatedAt=cache.generated_at||"";
          disc.fromCache=true; discDraw();
        }
      }
      discLoad(false);
    }else if(disc.ctrl){try{disc.ctrl.abort();}catch(_){} disc.loading=false;}
  }
  function renderDiscovery(){
    if(LS.get("baz_bagay_enabled",true)!==true){const p0=document.getElementById("baz-discovery");if(p0)p0.remove();return;} // 1.9.0 shelved OFF default
    let panel=document.getElementById("baz-discovery");
    const main=document.getElementById("chat-main"); if(!main)return;
    if(!pluginOn("nouvel")){if(panel)panel.remove();return;}
    if(panel)return; // collapsed by default; never auto-expand, never auto-fetch
    panel=document.createElement("section"); panel.id="baz-discovery";
    panel.className="baz165-discovery baz166-discovery";
    panel.innerHTML="<button type='button' id='baz-discovery-head' class='baz166-disc-head' "+
      "aria-expanded='false' aria-controls='baz-discovery-body'>"+
      "<span>Bagay nèf</span><small>Nouvèl · Tandans · Pou ou</small>"+
      "<span id='baz-discovery-chev' aria-hidden='true'>▸</span></button>"+
      "<div id='baz-discovery-body' class='baz166-disc-body' hidden>"+
      "<div id='baz-discovery-cards'></div>"+
      "<div class='baz165-row baz166-chips'><button type='button' data-act='blag'>Blag</button>"+
      "<button type='button' data-act='devinet'>Devinèt</button>"+
      "<button type='button' data-act='quiz'>Quiz Ayiti</button>"+
      "<button type='button' data-act='konte'>Konte</button>"+
      "<button type='button' data-act='devwa'>Devwa</button>"+
      "<button type='button' data-act='refresh'>Rafrechi</button></div>"+
      "<div id='baz-game-mount'></div></div>";
    const composer=document.querySelector(".composer-wrap");
    if(composer&&composer.parentNode===main)main.insertBefore(panel,composer);
    else main.appendChild(panel);
    document.getElementById("baz-discovery-head").onclick=()=>discToggle();
    panel.querySelectorAll("[data-act]").forEach(b=>b.onclick=()=>{
      if(b.dataset.act==="refresh"){discLoad(true);return;}
      const mount=document.getElementById("baz-game-mount");
      if(b.dataset.act==="devwa"){const i=document.getElementById("prompt-input");
        if(i){i.value="Devwa mwen: ";i.focus();} return;}
      if(pluginOn("jwet"))playGame(b.dataset.act,mount);});
  }
  window.__bazDiscovery={open:()=>{discToggle(true);
      const p=document.getElementById("baz-discovery");
      if(p)p.scrollIntoView({block:"nearest"});},
    close:()=>discToggle(false),refresh:()=>discLoad(true),
    state:()=>({open:disc.open,loaded:disc.loaded,loading:disc.loading,count:disc.cards.length})};

  /* ---------- Settings section (Paramèt drawer) ---------- */
  function renderSettings(){
    const host=document.getElementById("view-studio"); if(!host||document.getElementById("baz165-settings"))return;
    const s=document.createElement("div");s.id="baz165-settings";s.className="group settings-card";
    s.innerHTML="<h3>Eksperyans 1.6.6</h3>"+
      "<label><input type='checkbox' id='baz165-festive'> Mòd festif/kiltirèl</label>"+
      "<label>Teste dat festif <input type='date' id='baz165-festive-date'></label>"+
      "<label>Vwa ekspresif <select id='baz165-emotion'>"+
      ["auto","off","kontan","kalm","serye","eksite","konpasyon","reflechi","komik","solanel","nouvel"]
        .map(e=>"<option value='"+e+"'>"+e+"</option>").join("")+"</select></label>"+
      "<label>Entansite <input type='range' id='baz165-intensity' min='0' max='100'></label>"+
      "<label><input type='checkbox' id='baz165-sfx'> Efè son (SFX)</label>"+
      "<label>Volim SFX <input type='range' id='baz165-sfx-vol' min='0' max='100'></label>"+
      "<h4>Sa BAZ konnen sou enterè mwen</h4><div id='baz166-interests'></div>"+
      "<label><input type='checkbox' id='baz166-personal'> Pèsonalizasyon Bagay Nèf (sou aparèy la sèlman)</label>"+
      "<button type='button' id='baz166-clear-interests'>Efase enterè mwen yo</button>"+
      "<h4>Plugins</h4><div id='baz165-plugins'></div>"+
      "<small>Plugins ofisyèl sèlman pou kounye a. Pèmisyon yo parèt anvan w aktive.</small>";
    host.appendChild(s);
    const bind=(id,key,prop,def)=>{const el=document.getElementById(id);if(!el)return;
      el[prop]=LS.get(key,def);el.addEventListener("change",()=>{LS.set(key,el[prop]);renderFestive();});};
    bind("baz165-festive","baz_festive_enabled","checked",true);
    bind("baz165-festive-date","baz_festive_test_date","value","");
    bind("baz165-emotion","baz_voice_emotion","value","auto");
    bind("baz165-intensity","baz_voice_intensity","value",50);
    bind("baz165-sfx","baz_sfx_enabled","checked",true);
    bind("baz165-sfx-vol","baz_sfx_volume","value",40);
    bind("baz166-personal","baz_personalization","checked",true);
    const paintInterests=()=>{const el=document.getElementById("baz166-interests"); if(!el)return;
      const list=LS.get("baz_interests",[]);
      el.textContent=list.length?list.join(" · "):"Pa gen enterè sove ankò. Peze Plis konsa sou yon kat.";};
    paintInterests();
    const clearBtn=document.getElementById("baz166-clear-interests");
    if(clearBtn)clearBtn.onclick=()=>{LS.set("baz_interests",[]);
      LS.set("baz_discovery_dismissed_topics",[]);LS.set("baz_discovery_cache_v2",null);
      disc.cards=[];disc.loaded=false;paintInterests();clearBtn.textContent="Efase ✓";};
    const box=document.getElementById("baz165-plugins");
    PLUGINS.forEach(p=>{const row=document.createElement("label");row.className="baz165-plugin";
      row.innerHTML="<input type='checkbox' "+(pluginOn(p.id)?"checked":"")+"> <strong>"+esc(p.name)+
        "</strong> — "+esc(p.desc)+" <small>("+esc(p.perms.join(", "))+")</small>";
      row.querySelector("input").addEventListener("change",e=>window.__bazPlugins.set(p.id,e.target.checked));
      box.appendChild(row);});
  }

  /* Wrap submitText: clarification gate + homework expansion, core untouched */
  const origSubmit=window.submitText;
  if(typeof origSubmit==="function"&&!window.__baz165Wrapped){
    window.__baz165Wrapped=true;
    window.submitText=function(text){
      const t=String(text||"");
      if(/^devwa mwen:/i.test(t.trim())&&pluginOn("devwa"))
        return origSubmit(window.__bazHomework(t.replace(/^devwa mwen:/i,"").trim()));
      const check=senseCheck(t);
      if(!check.ok){const mount=document.getElementById("chat-stream"); // never inside collapsed discovery
        if(mount){const c=card("<p>"+esc(check.prompt)+"</p>");mount.appendChild(c);} return;}
      return origSubmit(text);
    };
  }

  renderFestive(); renderDiscovery(); renderSettings();
  window.__baz165={calendar:()=>calendar,festiveFor,classify,senseCheck,playGame};
})();
/* ===== BAZ 1.7.0: crash log/recovery, offline-first, watchdog, lean =====
   Self-contained layer: no core rewrite. All state on-device only. */
(function baz168() {
  "use strict";
  if (window.__baz168) return;
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
    raw: function (k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    rawSet: function (k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (_) {} }
  };
  var VERSION = "__BAZ_VERSION__";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function diag() {
    var c = navigator.connection || {};
    return "app=" + VERSION + " online=" + navigator.onLine +
      " net=" + (c.effectiveType || "?") + " saveData=" + !!c.saveData +
      " ua=" + String(navigator.userAgent || "").slice(0, 90);
  }

  /* ---- 1. Crash log (JS errors + native log merged in Paramet) ---- */
  function logCrash(kind, msg, stack) {
    var list = LS.get("baz_crash_log_v1", []);
    list.push({ at: new Date().toISOString(), kind: kind, version: VERSION,
      msg: String(msg || "").slice(0, 300), stack: String(stack || "").slice(0, 1200), diag: diag() });
    LS.set("baz_crash_log_v1", list.slice(-5));
  }
  window.addEventListener("error", function (e) {
    logCrash("js", e.message || "error", e.error && e.error.stack);
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason || {};
    logCrash("promise", r.message || String(r), r.stack);
  });
  function crashLogText() {
    var out = [];
    try {
      if (window.AndroidSystem && window.AndroidSystem.getCrashLog) {
        var nat = window.AndroidSystem.getCrashLog();
        if (nat) out.push("=== Natif (Android) ===\n" + nat);
      }
    } catch (_) {}
    var list = LS.get("baz_crash_log_v1", []);
    if (list.length) out.push("=== Web (JS) ===\n" + list.map(function (c) {
      return c.at + " [" + c.kind + "] v" + c.version + " " + c.msg + "\n" + c.diag +
        (c.stack ? "\n" + c.stack : "");
    }).join("\n---\n"));
    return out.join("\n\n") || "Pa gen crash anrejistre. BAZ ap mache byen.";
  }

  /* ---- 2. State recovery: clean-exit flag + continuous draft snapshot ---- */
  var prevClean = LS.raw("baz_clean_exit");
  LS.rawSet("baz_clean_exit", "0");
  window.addEventListener("pagehide", function () {
    LS.rawSet("baz_clean_exit", "1"); saveDraft();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      saveDraft();
      try { if (window.__bazWakePause) window.__bazWakePause(); } catch (_) {}
      try { if (window.__bazWakeLock) window.__bazWakeLock(false); } catch (_) {}
    } else {
      try { if (window.__bazWakeLock) window.__bazWakeLock(true); } catch (_) {}
      try { if (window.__bazWakeResume) window.__bazWakeResume(); } catch (_) {}
    }
  });
  var promptEl = document.getElementById("prompt-input");
  var draftTimer = null;
  function saveDraft() {
    if (promptEl && promptEl.value) LS.set("baz_recovery_v1",
      { draft: promptEl.value.slice(0, 2000), at: Date.now() });
  }
  if (promptEl) promptEl.addEventListener("input", function () {
    clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 600);
  });
  function toast(html) {
    var mount = document.getElementById("chat-stream");
    if (!mount) return;
    var d = document.createElement("div");
    d.className = "baz168-card"; d.setAttribute("role", "status");
    d.innerHTML = html; mount.appendChild(d);
    d.scrollIntoView({ block: "nearest" });
  }
  var rec = LS.get("baz_recovery_v1", null);
  if (prevClean === "0" && rec && rec.draft && promptEl && !promptEl.value &&
      Date.now() - (rec.at || 0) < 7 * 24 * 3600 * 1000) {
    promptEl.value = rec.draft;
    toast("<strong>BAZ te fèmen sanzatann.</strong> Mwen restore tèks ou t ap ekri a — " +
      "konvèsasyon w yo sove sou aparèy la. Log crash la nan Paramèt &gt; Dyagnostik.");
    logCrash("recovery", "unclean exit, draft restored", "");
  }

  /* ---- 3. Offline-first: badge, data-saver, slow-net, queue ---- */
  var conn = navigator.connection || null;
  function slowNet() {
    return !!(conn && (conn.saveData || /^(slow-)?2g$/.test(conn.effectiveType || "")));
  }
  function dataSaver() {
    var pref = LS.raw("baz_data_saver");
    return pref === null ? slowNet() : pref === "true";
  }
  // Migrate legacy queue (old drain submitted only q[0] and deleted the rest).
  var legacy = LS.get("baz_offline_queue", []);
  if (Array.isArray(legacy) && legacy.length) {
    var q0 = LS.get("baz_offline_queue_v2", []);
    legacy.forEach(function (t) { if (t && q0.indexOf(t) < 0) q0.push(String(t)); });
    LS.set("baz_offline_queue_v2", q0.slice(-20)); LS.del("baz_offline_queue");
  }
  function queue() { return LS.get("baz_offline_queue_v2", []); }
  var badge = document.createElement("div");
  badge.id = "baz168-badge"; badge.className = "baz168-badge";
  badge.setAttribute("role", "status"); badge.hidden = true;
  var composerWrap = document.querySelector(".composer-wrap");
  if (composerWrap) composerWrap.insertBefore(badge, composerWrap.firstChild);
  function paintBadge() {
    var n = queue().length, parts = [];
    if (!navigator.onLine) parts.push("Offline — vwa ak zouti lokal aktif");
    else if (slowNet()) parts.push("Koneksyon ralanti (" + (conn.effectiveType || "2g") + ")");
    if (dataSaver()) parts.push("Ekonomi done ON");
    if (n) parts.push(n + " kesyon ap tann koneksyon");
    badge.hidden = !parts.length;
    badge.textContent = parts.join(" · ");
    document.body.classList.toggle("baz-data-saver", dataSaver());
    var low = dataSaver() || (navigator.hardwareConcurrency || 8) <= 4 ||
      (navigator.deviceMemory || 8) <= 3;
    document.body.classList.toggle("baz-lowperf", !!low);
  }
  paintBadge();
  window.addEventListener("online", function () { paintBadge(); drainQueue(); });
  window.addEventListener("offline", paintBadge);
  if (conn && conn.addEventListener) conn.addEventListener("change", paintBadge);

  /* Data-saver: discovery serves its on-device cache, zero network. */
  var origFetch = window.fetch;
  if (origFetch) window.fetch = function (input, init) {
    var url = String((input && input.url) || input || "");
    if (dataSaver() && url.indexOf("/api/discovery") >= 0) {
      var cache = LS.get("baz_discovery_cache_v2", null);
      var body = JSON.stringify({ cards: (cache && cache.cards) || [],
        generated_at: (cache && cache.generated_at) || "", data_saver: true });
      return Promise.resolve(new Response(body,
        { status: 200, headers: { "Content-Type": "application/json" } }));
    }
    return origFetch.apply(this, arguments);
  };

  /* Offline basics answered on-device; everything else queues honestly. */
  function offlineAnswer(t) {
    var s = t.toLowerCase();
    if (/ki l[eè]|l[eè] li ye|ki dat|jodi a se/.test(s)) {
      var d = new Date();
      return "Kounye a se " + d.toLocaleString("fr-HT",
        { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) +
        " (lè aparèy la).";
    }
    var m = s.replace(/,/g, ".").match(/(-?\d+(?:\.\d+)?)\s*([+\-*/x×])\s*(-?\d+(?:\.\d+)?)/);
    if (m && /konbyen|kalkil|\+|\-|\*|\/|x|×/.test(s)) {
      var a = parseFloat(m[1]), b = parseFloat(m[3]), r = null;
      if (m[2] === "+") r = a + b; else if (m[2] === "-") r = a - b;
      else if (m[2] === "/" ) r = b === 0 ? null : a / b; else r = a * b;
      if (r !== null && isFinite(r)) return a + " " + m[2] + " " + b + " = " +
        (Math.round(r * 10000) / 10000) + " (kalkil offline).";
    }
    var cv = s.match(/(-?\d+(?:[.,]\d+)?)\s*(km|mi|kg|lb|°?c|°?f)\b/);
    if (cv) {
      var v = parseFloat(cv[1].replace(",", ".")), u = cv[2];
      var out = u === "km" ? (v * 0.621371).toFixed(2) + " mi" :
        u === "mi" ? (v * 1.60934).toFixed(2) + " km" :
        u === "kg" ? (v * 2.20462).toFixed(2) + " lb" :
        u === "lb" ? (v * 0.453592).toFixed(2) + " kg" :
        /c$/.test(u) ? (v * 9 / 5 + 32).toFixed(1) + " °F" :
        ((v - 32) * 5 / 9).toFixed(1) + " °C";
      return v + " " + u + " = " + out + " (konvèsyon offline).";
    }
    return null;
  }
  var draining = false;
  function drainQueue() {
    if (draining || !navigator.onLine) return;
    var q = queue(); if (!q.length) { paintBadge(); return; }
    draining = true;
    var next = q[0];
    Promise.resolve(window.__baz168Submit(next)).catch(function () {})
      .then(function () {
        var q2 = queue(); q2.shift(); LS.set("baz_offline_queue_v2", q2);
        draining = false; paintBadge();
        if (q2.length) setTimeout(drainQueue, 800);
      });
  }
  var innerSubmit = window.submitText;
  window.__baz168Submit = innerSubmit;
  if (typeof innerSubmit === "function") {
    window.submitText = function (text) {
      var t = String(text || "").trim();
      if (t && !navigator.onLine) {
        var ans = offlineAnswer(t);
        if (ans) { toast("<strong>Offline:</strong> " + esc(ans)); return Promise.resolve(); }
        var q = queue();
        if (q.indexOf(t) < 0) { q.push(t); LS.set("baz_offline_queue_v2", q.slice(-20)); }
        paintBadge();
        toast("<strong>Pa gen koneksyon.</strong> Mwen sove kesyon an sou aparèy la (" +
          queue().length + " ap tann). L ap pati otomatikman lè entènèt la retounen. " +
          "Vwa Fatiman, kalkil, konvèsyon ak lè/dat mache offline.");
        return Promise.resolve();
      }
      return innerSubmit.apply(this, arguments);
    };
  }
  if (navigator.onLine) setTimeout(drainQueue, 4000);

  /* ---- 4. Watchdog: TTS stuck speaking / mic stuck listening ---- */
  var speakSince = 0, listenSince = 0;
  setInterval(function () {
    var stopBtn = document.getElementById("stop-voice-btn");
    var speaking = stopBtn && !stopBtn.hidden;
    if (speaking && !speakSince) speakSince = Date.now();
    if (!speaking) speakSince = 0;
    if (speakSince && Date.now() - speakSince > 90000) {
      speakSince = 0;
      try { window.bazVoiceController && window.bazVoiceController.stopAll(); } catch (_) {}
      if (window.__setBazState) window.__setBazState("idle", "");
      logCrash("watchdog", "TTS speaking >90s, stopped", "");
      toast("Vwa a te bloke — mwen kanpe l. Ou ka peze 🔊 ankò.");
    }
    var mic = window.__bazMicOwner;
    var listening = mic && /LISTENING/.test(mic.state) && mic.state !== "HANDSFREE_LISTENING";
    if (listening && !listenSince) listenSince = Date.now();
    if (!listening) listenSince = 0;
    if (listenSince && Date.now() - listenSince > 75000) {
      listenSince = 0;
      try { mic.transition("IDLE", "watchdog"); } catch (_) {}
      if (window.__setBazState) window.__setBazState("idle", "M pa tande w, repete sa.");
      logCrash("watchdog", "mic LISTENING >75s, reset to IDLE", "");
    }
  }, 5000);

  /* ---- 5. Lean: lazy images (incl. discovery cards added later) ---- */
  function lazyImgs(root) {
    (root || document).querySelectorAll("img:not([loading])").forEach(function (img) {
      img.loading = "lazy"; img.decoding = "async";
    });
  }
  lazyImgs();
  if (window.MutationObserver) {
    var moTimer = null;
    new MutationObserver(function () {
      clearTimeout(moTimer); moTimer = setTimeout(function () { lazyImgs(); }, 400);
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---- 6. Android share-in + shortcuts deep links ---- */
  function handleShared() {
    var shared = LS.raw("baz_shared_text");
    if (shared && promptEl) {
      LS.del("baz_shared_text");
      promptEl.value = shared.slice(0, 2000); promptEl.focus();
      toast("Tèks ou pataje a pare — peze voye lè w pare.");
    }
  }
  handleShared();
  window.__bazDeepLink = function (action) {
    if (action === "nouvel") window.submitText("Ki nouvèl jodi a Ayiti?");
    else if (action === "bagay" && window.__bazDiscovery) window.__bazDiscovery.open();
    else if (action === "pale" && promptEl) promptEl.focus();
    else if (action === "shared") handleShared();
  };
  try {
    var dl = new URLSearchParams(location.search).get("baz_action");
    if (dl) setTimeout(function () { window.__bazDeepLink(dl); }, 600);
  } catch (_) {}

  /* ---- 7. Paramet: Dyagnostik + Ekonomi done + Pèmisyon (lazy render) ---- */
  var settingsRendered = false;
  function render168Settings() { return; /* deleted in 2.5.6 — consolidated into V.paramet */
    if (settingsRendered) return;
    var host = document.getElementById("view-studio");
    if (!host) return;
    settingsRendered = true;
    var s = document.createElement("div");
    s.id = "baz168-settings"; s.className = "group settings-card";
    s.innerHTML = "<h3>Dyagnostik &amp; Ekonomi done (1.9.1)</h3>" +
      "<label><input type='checkbox' id='baz168-saver'> Ekonomi done (data-saver) — " +
      "mwens blur, Bagay Nèf soti nan kach, tèks anvan</label>" +
      "<small>Otomatik sou 2G / save-data si w pa chwazi. Kounye a: " +
      (dataSaver() ? "ON" : "OFF") + " · " + esc(diag()) + "</small>" +
      "<h4>Ke offline</h4><div id='baz168-queue'></div>" +
      "<button type='button' id='baz168-drain'>Voye kesyon yo kounye a</button>" +
      "<h4>Log crash (sou aparèy la sèlman)</h4>" +
      "<pre id='baz168-crash' class='baz168-pre'></pre>" +
      "<button type='button' id='baz168-share-crash'>Pataje log la</button> " +
      "<button type='button' id='baz168-clear-crash'>Efase log la</button>" +
      "<h4>Pèmisyon — poukisa BAZ mande yo</h4><ul class='baz168-perms'>" +
      "<li><strong>Mikwo</strong> — pou w pale ak BAZ (Hey Baz, konvèsasyon). San li, ekri sèlman.</li>" +
      "<li><strong>Lokalizasyon</strong> — nouvèl/meteo lokal. Opsyonèl, BAZ mache san li.</li>" +
      "<li><strong>Entènèt</strong> — nouvèl, rechèch, chat anliy. Offline: vwa Fatiman + zouti lokal.</li>" +
      "<li><strong>Enstale mizajou</strong> — sèlman lè w peze Mete ajou.</li></ul>" +
      "<div id='baz168-perm-status'><small>Ap verifye eta pèmisyon yo...</small></div>";
    host.appendChild(s);
    var saver = document.getElementById("baz168-saver");
    saver.checked = dataSaver();
    saver.addEventListener("change", function () {
      LS.rawSet("baz_data_saver", String(saver.checked)); paintBadge();
    });
    var paintQueue = function () {
      var el = document.getElementById("baz168-queue");
      var q = queue();
      el.textContent = q.length ? q.length + " kesyon ap tann: " + q.join(" · ").slice(0, 200)
        : "Pa gen kesyon k ap tann.";
    };
    paintQueue();
    document.getElementById("baz168-drain").onclick = function () {
      drainQueue(); setTimeout(paintQueue, 1200);
    };
    var pre = document.getElementById("baz168-crash");
    pre.textContent = crashLogText();
    document.getElementById("baz168-share-crash").onclick = function () {
      var txt = crashLogText();
      try {
        if (window.AndroidSystem && window.AndroidSystem.shareText)
          return window.AndroidSystem.shareText("BAZ crash log v" + VERSION, txt);
      } catch (_) {}
      if (navigator.share) navigator.share({ title: "BAZ crash log", text: txt }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(txt);
    };
    document.getElementById("baz168-clear-crash").onclick = function () {
      LS.del("baz_crash_log_v1");
      try { window.AndroidSystem && window.AndroidSystem.clearCrashLog &&
        window.AndroidSystem.clearCrashLog(); } catch (_) {}
      pre.textContent = crashLogText();
    };
    if (navigator.permissions && navigator.permissions.query) {
      Promise.all(["microphone", "geolocation"].map(function (name) {
        return navigator.permissions.query({ name: name })
          .then(function (st) { return name + ": " + st.state; })
          .catch(function () { return name + ": ?"; });
      })).then(function (parts) {
        var el = document.getElementById("baz168-perm-status");
        if (el) el.innerHTML = "<small>Eta: " + esc(parts.join(" · ")) + "</small>";
      });
    }
  }
  var settingsBtn = document.getElementById("settings-btn");
  if (settingsBtn) settingsBtn.addEventListener("click", function () {
    setTimeout(render168Settings, 50);
  });
  window.__baz168 = { crashLogText: crashLogText, queue: queue,
    drainQueue: drainQueue, dataSaver: dataSaver, paintBadge: paintBadge,
    renderSettings: render168Settings };
})();

/* ===== BAZ 1.7.0: TTS/STT capability upgrade =====
   - User pronunciation lexicon (names/places), tts_text only, never display.
   - STT stage timings + confidence visible in Paramèt (diag).
   - Correction learning: user lexicon entries persist on-device only.
   - Teste vwa A/B: same sentence Fanm vs Gason (voice select respected
     via existing settings; buttons set voice then speak). */
(function () {
  "use strict";
  var KEY = "baz_pron_lexicon_v1";
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) { return {}; } }
  function save(m) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (_) {} }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  window.__bazPronApply = function (text) {
    var m = load(), out = String(text || "");
    Object.keys(m).sort(function (a, b) { return b.length - a.length; }).forEach(function (k) {
      if (!k || !m[k]) return;
      out = out.replace(new RegExp("\\b" + escRe(k) + "\\b", "gi"), m[k]);
    });
    return out;
  };
  window.__bazPronLexicon = { load: load, save: save };
  var rendered = false;
  function render() {
    if (rendered) return;
    var host = document.getElementById("view-studio");
    if (!host) return;
    rendered = true; return; /* deleted in 2.5.6 */
    var s = document.createElement("div");
    s.id = "baz170-settings"; s.className = "group settings-card";
    var timings = [];
    try { timings = JSON.parse(localStorage.getItem("baz_stt_timings") || "[]"); } catch (_) {}
    var last = timings[timings.length - 1];
    var timingTxt = last
      ? ("Dènye pale: premye mo " + (last.first_partial_ms == null ? "?" : last.first_partial_ms + "ms") +
         " · final " + last.final_ms + "ms · konfyans " +
         (typeof last.confidence === "number" && last.confidence >= 0 ? Math.round(last.confidence * 100) + "%" : "?") +
         " · " + last.engine + " (sib: premye <500ms, final <1500ms)")
      : "Pokò gen mezi pale. Pale ak BAZ, mezi yo ap parèt isit la.";
    s.innerHTML = "<h3>Vwa &amp; Pale (1.9.1)</h3>" +
      "<p><small>" + timingTxt + "</small></p>" +
      "<h4>Leksik pwononsyasyon pa w</h4>" +
      "<p><small>Non kote/moun BAZ pwononse mal: ekri mo a, jan w vle l sonnen. " +
      "Sa chanje vwa a sèlman, pa tèks ki parèt la. Rete sou aparèy la.</small></p>" +
      "<div id='baz170-lex-list'></div>" +
      "<label>Mo <input id='baz170-lex-word' type='text' placeholder='Egzanp: Port St Lucie'></label> " +
      "<label>Sonnen <input id='baz170-lex-say' type='text' placeholder='Egzanp: Pòt Sent Lisi'></label> " +
      "<button type='button' id='baz170-lex-add'>Ajoute</button>" +
      "<h4>Teste vwa A/B</h4>" +
      "<p><small>Menm fraz la, de vwa. Chwazi sa w pi renmen nan Paramèt Vwa.</small></p>" +
      "<button type='button' id='baz170-ab'>Koute fraz tès la</button>";
    host.appendChild(s);
    function paint() {
      var m = load(), el = document.getElementById("baz170-lex-list");
      var keys = Object.keys(m);
      el.innerHTML = keys.length ? "" : "<small>Pa gen mo ankò.</small>";
      keys.forEach(function (k) {
        var row = document.createElement("div");
        row.textContent = k + " → " + m[k] + " ";
        var del = document.createElement("button");
        del.type = "button"; del.textContent = "Efase";
        del.onclick = function () { var mm = load(); delete mm[k]; save(mm); paint(); };
        row.appendChild(del); el.appendChild(row);
      });
    }
    paint();
    document.getElementById("baz170-lex-add").onclick = function () {
      var w = document.getElementById("baz170-lex-word").value.trim();
      var say = document.getElementById("baz170-lex-say").value.trim();
      if (!w || !say) return;
      var m = load(); m[w] = say; save(m); paint();
      document.getElementById("baz170-lex-word").value = "";
      document.getElementById("baz170-lex-say").value = "";
    };
    document.getElementById("baz170-ab").onclick = function () {
      if (window.__bazSpeakBazText) window.__bazSpeakBazText(
        "Bonjou, kijan ou ye jodi a? Li de zan depi m ap tann ou, gason an gade gwo gato a.");
    };
  }
  var btn = document.getElementById("settings-btn");
  if (btn) btn.addEventListener("click", function () { setTimeout(render, 80); });
  window.__baz170 = { renderSettings: render };
})();

/* 1.7.0 voice-suite review: cultural interjections -> spoken emphasis.
   tts_text only. Rejected from suite: single-letter accent restoration
   (breaks words), m'ap display contractions (BAZ style is m ap), single-
   token ITN (venn-senk dola fails), WAV mastering (native engine owns PCM). */
(function () {
  "use strict";
  var RULES = [
    [/\bayayay+\b/gi, "a-ya-yay!"], [/\bwouy+\b/gi, "wouuy!"],
    [/\bmezami\b/gi, "me-za-mi!"],
    [/\btchui+ps?\b/gi, "tchwiiiips..."], [/\bgade\s+koze\b/gi, "ga-de ko-ze!"]
  ];
  window.__bazExpressiveText = function (text) {
    var out = String(text || "");
    RULES.forEach(function (r) { out = out.replace(r[0], r[1]); });
    return out;
  };
})();

/* ===== BAZ 1.9.0: long-article reader, sources/media, mic diag =====
   Safe-win upgrades only (ranked list + rejects in docs handoff):
   continuous read with progress/pause/resume/speed/highlight, sources
   collapsed with tappable superscript numbers, media inline tap-to-play
   (never autoplay), follow-up chips, tap-a-number to hear it. */
(function () {
  "use strict";
  if (window.__baz180) return;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var style = document.createElement("style");
  style.textContent =
    ".baz180-reader{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0}" +
    ".baz180-reader button{border-radius:999px;padding:6px 12px}" +
    ".baz180-progress{flex:1;min-width:80px;height:6px;border-radius:3px;background:rgba(127,127,127,.3);overflow:hidden}" +
    ".baz180-progress i{display:block;height:100%;width:0;background:currentColor;opacity:.7}" +
    ".baz180-hl{outline:2px solid rgba(255,190,0,.85);outline-offset:2px;border-radius:6px}" +
    ".baz180-src{margin:6px 0}.baz180-src summary{cursor:pointer;font-size:.85em;opacity:.85}" +
    ".baz180-media{margin:8px 0}.baz180-media img{max-width:100%;border-radius:10px}" +
    ".baz180-media iframe{width:100%;aspect-ratio:16/9;border:0;border-radius:10px}" +
    ".baz180-chips{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}" +
    "sup.baz180-cite{cursor:pointer;color:#e8a200;font-weight:700;padding:0 2px}";
  document.head.appendChild(style);

  function chunksOf(text) {
    var clean = String(text || "").replace(/\[\d+(?:\s*,\s*\d+)*\]/g, " ")
      .replace(/https?:\/\/\S+/g, " ").replace(/[#>*`|]/g, " ");
    var sents = clean.split(/(?<=[.!?])\s+|(?<=[;:])\s+(?=[A-ZÀ-Ÿ])/).filter(function (s) { return s.trim().length > 1; });
    var out = [], buf = "";
    sents.forEach(function (s) {
      if ((buf + " " + s).length > 300 && buf) { out.push(buf.trim()); buf = s; }
      else buf = buf ? buf + " " + s : s;
    });
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function decorate(msgEl) {
    if (!msgEl || msgEl.dataset.baz180) return;
    msgEl.dataset.baz180 = "1";
    var bubble = msgEl.querySelector(".msg-bubble");
    if (!bubble) return;
    // Sources: collapse cards into <details>, superscript [n] tappable
    var cards = msgEl.querySelector(".baz-source-cards");
    var links = cards ? Array.from(cards.querySelectorAll("a.baz-source-card")) : [];
    if (cards && links.length) {
      var det = document.createElement("details"); det.className = "baz180-src";
      var sum = document.createElement("summary");
      sum.textContent = "Sous (" + links.length + ") — peze pou wè";
      det.appendChild(sum); cards.parentNode.insertBefore(det, cards); det.appendChild(cards);
      bubble.innerHTML = bubble.innerHTML.replace(/\[(\d+)\]/g, function (m, n) {
        return links[Number(n) - 1] ? '<sup class="baz180-cite" data-n="' + n + '">[' + n + "]</sup>" : m;
      });
      bubble.querySelectorAll("sup.baz180-cite").forEach(function (sup) {
        sup.addEventListener("click", function () {
          var a = links[Number(sup.dataset.n) - 1];
          det.open = true; if (a) a.scrollIntoView({ block: "nearest" });
        });
      });
      // Media inline: YouTube thumbnail -> embed on tap; audio/image sources
      links.forEach(function (a) {
        var href = a.href || "";
        var yt = href.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{6,})/);
        var media = document.createElement("div"); media.className = "baz180-media";
        if (yt) {
          var ytIdInline = esc(yt[1]);
          var ytWatchUrl = "https://www.youtube.com/watch?v=" + ytIdInline;
          var btn = document.createElement("button"); btn.type = "button";
          btn.innerHTML = "▶ Videyo: " + esc((a.textContent || "YouTube").trim().slice(0, 70));
          btn.addEventListener("click", function () {
            media.classList.add("is-open");
            var closeInline = function () {
              media.classList.remove("is-open");
              media.innerHTML = "";
              media.appendChild(btn);
            };
            media._bazCloseInline = closeInline;
            media.innerHTML = '<div class="baz180-yt-bar">' +
              '<button type="button" class="baz180-yt-back" aria-label="Retounen">← Retounen</button>' +
              '<a class="baz180-yt-ext" href="' + esc(ytWatchUrl) + '" target="_blank" rel="noopener noreferrer">YouTube ↗</a>' +
              '<button type="button" class="baz180-yt-close" aria-label="Fèmen">✕ Fèmen</button></div>' +
              '<iframe loading="lazy" allowfullscreen title="Videyo" src="https://www.youtube-nocookie.com/embed/' +
              ytIdInline + '?autoplay=1"></iframe>';
            var backHandler = function () {
              if (typeof window.__bazBack === "function") window.__bazBack();
              else closeInline();
            };
            media.querySelector(".baz180-yt-back").addEventListener("click", backHandler);
            media.querySelector(".baz180-yt-close").addEventListener("click", backHandler);
          });
          media.appendChild(btn);
        } else if (/\.(mp3|wav|m4a|ogg)(\?|$)/i.test(href)) {
          media.innerHTML = '<audio controls preload="none" src="' + esc(href) + '"></audio>';
        } else return;
        msgEl.appendChild(media);
      });
    }
    var text = bubble.textContent || "";
    if (text.length < 500) return; // long article only
    return; /* 2.5.6: duplicate baz180-reader & white follow-up pills deleted — unified 1-row .msg-actions used */
    var bar = document.createElement("div"); bar.className = "baz180-reader";
    bar.innerHTML = '<button type="button" data-a="play">▶ Li atik la</button>' +
      '<button type="button" data-a="pause" hidden>⏸ Poz</button>' +
      '<button type="button" data-a="stop" hidden>⏹ Kanpe</button>' +
      '<button type="button" data-a="speed">Vitès 1×</button>' +
      '<span class="baz180-progress"><i></i></span><small data-a="pos"></small>';
    bubble.parentNode.insertBefore(bar, bubble.nextSibling);
    var chunks = chunksOf(text), idx = 0, playing = false, speeds = [1, 1.25, 1.5, 0.85], si = 0;
    var blocks = Array.from(bubble.querySelectorAll("p,li,h1,h2,h3,h4,blockquote"));
    if (!blocks.length) blocks = [bubble];
    var playBtn = bar.querySelector('[data-a="play"]'), pauseBtn = bar.querySelector('[data-a="pause"]'),
        stopBtn = bar.querySelector('[data-a="stop"]'), speedBtn = bar.querySelector('[data-a="speed"]'),
        fill = bar.querySelector(".baz180-progress i"), pos = bar.querySelector('[data-a="pos"]');
    function paint() {
      fill.style.width = chunks.length ? Math.round(idx / chunks.length * 100) + "%" : "0";
      pos.textContent = chunks.length ? (Math.min(idx + 1, chunks.length) + "/" + chunks.length) : "";
      blocks.forEach(function (b) { b.classList.remove("baz180-hl"); });
      if (playing && blocks.length) {
        var b = blocks[Math.min(blocks.length - 1, Math.floor(idx * blocks.length / Math.max(1, chunks.length)))];
        b.classList.add("baz180-hl");
        try { b.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {}
      }
    }
    function speakNext() {
      if (!playing) return;
      if (idx >= chunks.length) { stop(true); return; }
      paint();
      if (window.__bazSpeakBazText) window.__bazSpeakBazText(chunks[idx], {
        onEnd: function () { if (playing) { idx++; speakNext(); } },
        onError: function () { stop(false); }
      });
    }
    function stop(done) {
      playing = false;
      if (window.bazVoiceController) window.bazVoiceController.stopAll();
      playBtn.hidden = false; pauseBtn.hidden = true; stopBtn.hidden = true;
      playBtn.textContent = done || idx >= chunks.length ? "▶ Li atik la" : "▶ Kontinye li";
      if (done) idx = 0;
      paint();
    }
    playBtn.addEventListener("click", function () {
      playing = true; playBtn.hidden = true; pauseBtn.hidden = false; stopBtn.hidden = false;
      // 2.0.6: resume the exact sentence paused, else next chunk.
      if (!(window.__bazResumePlayback && window.__bazResumePlayback())) speakNext();
    });
    pauseBtn.addEventListener("click", function () {
      // Pause in place (sentence kept); Kontinye resumes same spot.
      if (window.__bazPausePlaybackForListen && window.__bazPausePlaybackForListen("reader-pause")) {
        playing = false; playBtn.hidden = false; pauseBtn.hidden = true;
        playBtn.textContent = "▶ Kontinye li menm kote a"; paint();
      } else stop(false);
    });
    stopBtn.addEventListener("click", function () { idx = 0;
      if (window.__bazClearPlayback) window.__bazClearPlayback(); stop(true); });
    speedBtn.addEventListener("click", function () {
      si = (si + 1) % speeds.length;
      speedBtn.textContent = "Vitès " + speeds[si] + "×";
      var rateEl = document.getElementById("speech-rate");
      if (rateEl) { rateEl.value = speeds[si]; rateEl.dispatchEvent(new Event("input")); }
    });
    // Follow-up chips + tap-a-number
    var chips = document.createElement("div"); chips.className = "baz180-chips";
    ["Eksplike pi senp", "Bay yon egzanp", "Kontinye"].forEach(function (label) {
      var c = document.createElement("button"); c.type = "button"; c.textContent = label;
      c.addEventListener("click", function () { if (window.submitText) window.submitText(label); });
      chips.appendChild(c);
    });
    bar.parentNode.insertBefore(chips, bar.nextSibling);
    bubble.addEventListener("click", function (e) {
      var sel = String(window.getSelection && window.getSelection() || "").trim();
      if (/^\$?[\d][\d ,.]*$/.test(sel) && window.__bazSpeakBazText) window.__bazSpeakBazText(sel);
    });
    paint();
  }

  function scan() {
    document.querySelectorAll(".msg-assistant").forEach(decorate);
  }
  var stream = document.getElementById("chat-stream");
  if (stream && window.MutationObserver) {
    var timer = null;
    new MutationObserver(function () { clearTimeout(timer); timer = setTimeout(scan, 350); })
      .observe(stream, { childList: true });
  }
  scan();

  /* Paramèt 1.9.0: mic diag, silence, review mode, Teste vwa */
  var rendered = false;
  function renderSettings() {
    if (rendered) return;
    var host = document.getElementById("view-studio"); if (!host) return;
    rendered = true;
    var d = window.__bazMicDiag || {};
    var nativeDiag = "";
    try { if (window.NativeBridge && window.NativeBridge.getSttDiag) nativeDiag = window.NativeBridge.getSttDiag(); } catch (_) {}
    var silence = 1200, review = false;
    try { silence = Number(localStorage.getItem("baz_silence_ms")) || 1200;
          review = localStorage.getItem("baz_voice_review") === "1"; } catch (_) {}
    var s = document.createElement("div"); if (s) return; /* deleted in 2.5.6 */
    s.id = "baz180-settings"; s.className = "group settings-card";
    s.innerHTML = "<h3>Mikwo &amp; Li Atik (1.9.1)</h3>" +
      "<label><input type='checkbox' id='baz181-bagay'> Bagay Nèf (sou etajè — aktive sèlman si w vle)</label><br>" +
      "<p><small>Dyagnostik mikwo: motè=" + esc(d.engine || "?") + " lang=" + esc(d.lang || "ht-HT") +
      " nivo max=" + esc(d.rmsPeak == null ? "?" : d.rmsPeak) + " papòt=" + esc(d.threshold == null ? "?" : d.threshold) +
      " echantiyon=" + esc(d.sampleRate || "?") + " erè=" + esc(d.error || 0) +
      (d.peakDbfs != null ? " peakDbFS=" + esc(d.peakDbfs) + " rmsDbFS=" + esc(d.rmsDbfs) + " gain=" + esc(d.gainApplied || 1) : "") +
      (d.route ? " wout=" + esc(String(d.route).slice(0, 40)) : "") +
      (nativeDiag ? "<br>Natif: " + esc(nativeDiag) : "") + "</small></p>" +
      "<label>Silans anvan BAZ reponn <select id='baz180-silence'>" +
      [800, 1200, 1800, 2500].map(function (v) {
        return "<option value='" + v + "'" + (v === silence ? " selected" : "") + ">" + (v / 1000) + "s</option>";
      }).join("") + "</select></label><br>" +
      "<label><input type='checkbox' id='baz180-review'" + (review ? " checked" : "") +
      "> Verifye tèks vwa a anvan voye (review mode)</label>" +
      "<h4>Teste vwa Nimewo + Lajan</h4>" +
      "<p><small>20-29 vent-, epi $3 000 / $3k / used car. Fred: apwouve zòrèy ou.</small></p>" +
      "<button type='button' id='baz180-test'>Koute tès la</button>";
    host.appendChild(s);
    try { var _bg = document.getElementById("baz181-bagay");
      _bg.checked = JSON.parse(localStorage.getItem("baz_bagay_enabled") || "false") === true;
      _bg.addEventListener("change", function () { localStorage.setItem("baz_bagay_enabled", JSON.stringify(_bg.checked)); location.reload(); }); } catch (_) {}
    document.getElementById("baz180-silence").addEventListener("change", function (e) {
      try { localStorage.setItem("baz_silence_ms", e.target.value); } catch (_) {}
    });
    document.getElementById("baz180-review").addEventListener("change", function (e) {
      try { localStorage.setItem("baz_voice_review", e.target.checked ? "1" : "0"); } catch (_) {}
    });
    document.getElementById("baz180-test").addEventListener("click", function () {
      if (window.__bazSpeakBazText) window.__bazSpeakBazText(
        "Ven, 21, 22, 23, 24, 25, 26, 27, 28, 29. Juno7 pale konpa. Dezyèm Wa 6:16. Deep Earth Charcoal (#1C2026), Mockup ON, $3 000, 50%. " +
        "Avèk $3 000, w ap pi fasil jwenn yon used car. $3k se twa mil dola. " +
        "Job la, boss la, store a, phone nan. Merci beaucoup, gracias por favor.");
    });
  }
  var btn = document.getElementById("settings-btn");
  if (btn) btn.addEventListener("click", function () { setTimeout(renderSettings, 90); });
  window.__baz180 = { renderSettings: renderSettings, chunksOf: chunksOf };
})();

/* ===== BAZ 1.9.0b (MD __5__): declutter menu, + menu, favorites/
   collections/notebook, prosody moods. Local-only, private default. ===== */
(function () {
  "use strict";
  if (window.__baz180b) return;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  var style = document.createElement("style");
  style.textContent =
    ".baz180-sheet{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0;padding:8px;border-radius:12px;background:rgba(127,127,127,.14)}" +
    ".baz180-sheet[hidden]{display:none}.baz180-iconrow{display:flex;gap:4px;align-items:center}" +
    ".baz180-iconrow button{border-radius:999px;padding:6px 10px}" +
    ".baz180-chips{overflow-x:auto;flex-wrap:nowrap!important;scrollbar-width:none}" +
    ".baz180-chips button{flex:0 0 auto}" +
    "#mic-btn{display:inline-flex!important;visibility:visible!important}" +
    ".baz180-plusmenu{position:absolute;bottom:64px;left:8px;z-index:60;display:flex;flex-direction:column;gap:4px;padding:8px;border-radius:14px;background:var(--panel,#222);box-shadow:0 8px 30px rgba(0,0,0,.35)}" +
    ".baz180-plusmenu[hidden]{display:none}.baz180-plusmenu button{text-align:left;border-radius:10px;padding:9px 12px}" +
    ".baz180-fav-item{display:block;width:100%;text-align:left;margin:4px 0;border-radius:10px;padding:8px}";
  document.head.appendChild(style);

  /* Favorites / collections / notebook (localStorage, offline, private) */
  var FAV_KEY = "baz_favorites_v1", COL_KEY = "baz_collections_v1";
  function favorites() { return load(FAV_KEY, []); }
  function collections() { return load(COL_KEY, []); }
  function addFavorite(title, text, collection) {
    var favs = favorites();
    favs.unshift({ id: Date.now(), title: String(title || "San tit").slice(0, 90),
      text: String(text || "").slice(0, 20000), collection: collection || "Favori", at: new Date().toISOString() });
    save(FAV_KEY, favs.slice(0, 200));
    var cols = collections();
    if (collection && cols.indexOf(collection) < 0) { cols.push(collection); save(COL_KEY, cols); }
    renderPanel();
  }
  function renderPanel() { return; /* deleted in 2.5.6 — replaced by clean dark history drawer */
    var host = document.getElementById("history-list");
    if (!host) return;
    var panel = document.getElementById("baz180-panel");
    if (!panel) {
      panel = document.createElement("div"); panel.id = "baz180-panel";
      host.parentNode.insertBefore(panel, host.nextSibling);
    }
    var favs = favorites(), cols = collections();
    var html = "<h4>⭐ Favori / Koleksyon / Nòt</h4>" +
      "<button type='button' id='baz180-newcol'>+ Nouvo koleksyon</button> " +
      "<input id='baz180-favsearch' type='search' placeholder='Chèche favori...' aria-label='Chèche favori'>";
    if (cols.length) html += "<p><small>Koleksyon: " + cols.map(esc).join(" · ") + "</small></p>";
    if (!favs.length) html += "<p><small>Pokò gen favori. Peze ⭐ sou yon repons pou sove l isit la, offline, prive.</small></p>";
    favs.slice(0, 30).forEach(function (f) {
      html += "<button type='button' class='baz180-fav-item' data-id='" + f.id + "'>⭐ " +
        esc(f.title) + " <small>(" + esc(f.collection) + ")</small></button>";
    });
    panel.innerHTML = html;
    var nc = document.getElementById("baz180-newcol");
    if (nc) nc.addEventListener("click", function () {
      var name = window.prompt("Non koleksyon an:"); if (!name) return;
      var c = collections(); if (c.indexOf(name) < 0) { c.push(name); save(COL_KEY, c); }
      renderPanel();
    });
    panel.querySelectorAll(".baz180-fav-item").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var f = favorites().find(function (x) { return String(x.id) === btn.dataset.id; });
        if (f && window.submitText) window.submitText("Kontinye rechèch sa a: " + f.title + "\n\n" + f.text.slice(0, 3000));
      });
    });
    var search = document.getElementById("baz180-favsearch");
    if (search) search.addEventListener("input", function () {
      var q = search.value.toLowerCase();
      panel.querySelectorAll(".baz180-fav-item").forEach(function (btn) {
        btn.style.display = btn.textContent.toLowerCase().indexOf(q) >= 0 ? "" : "none";
      });
    });
  }

  /* Declutter: action pills -> speaker/copy/share/⭐/... sheet */
  function declutter(msgEl) { return; /* deleted in 2.5.6 — unified 1-row SVG .msg-actions */
    if (!msgEl || msgEl.dataset.baz180b) return;
    var actions = msgEl.querySelector(".msg-actions");
    if (!actions) return;
    msgEl.dataset.baz180b = "1";
    var chips = Array.from(actions.querySelectorAll(".action-chip"));
    if (chips.length < 3) return;
    var sheet = document.createElement("div"); sheet.className = "baz180-sheet"; sheet.hidden = true;
    var group = document.createElement("small");
    group.textContent = "Ekspòte / Sove / Elaji / Tradwi / Rezime / Li awotvwa:";
    sheet.appendChild(group);
    chips.forEach(function (c) { sheet.appendChild(c); });
    var bubble = msgEl.querySelector(".msg-bubble");
    var text = bubble ? bubble.textContent : "";
    [["🌐 Tradwi", "Tradwi repons sa a: "], ["📝 Rezime", "Rezime repons sa a: "],
     ["🔊 Li awotvwa", null]].forEach(function (pair) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = pair[0];
      b.addEventListener("click", function () {
        if (pair[1] && window.submitText) window.submitText(pair[1] + text.slice(0, 3000));
        else if (window.__bazSpeakBazText) window.__bazSpeakBazText(text);
      });
      sheet.appendChild(b);
    });
    var star = document.createElement("button"); star.type = "button";
    star.textContent = "⭐"; star.title = "Sove nan Favori/Koleksyon"; star.setAttribute("aria-label", "Favori");
    star.addEventListener("click", function () {
      var col = window.prompt("Koleksyon (kite vid pou Favori):", "Favori");
      if (col === null) return;
      addFavorite(text.slice(0, 70), text, col || "Favori");
      star.textContent = "★";
    });
    var dots = document.createElement("button"); dots.type = "button";
    dots.textContent = "···"; dots.title = "Plis aksyon"; dots.setAttribute("aria-label", "Plis aksyon");
    dots.addEventListener("click", function () { sheet.hidden = !sheet.hidden; });
    actions.classList.add("baz180-iconrow");
    actions.appendChild(star); actions.appendChild(dots);
    actions.parentNode.insertBefore(sheet, actions.nextSibling);
  }
  function scan() { document.querySelectorAll(".msg-assistant").forEach(declutter); renderPanel(); }
  var stream = document.getElementById("chat-stream");
  if (stream && window.MutationObserver) {
    var timer = null;
    new MutationObserver(function () { clearTimeout(timer); timer = setTimeout(scan, 400); })
      .observe(stream, { childList: true });
  }
  scan();

  /* + menu: foto/fichye/lyen/vwa note + Rechèch toggle compact */
  var attachBtn = document.getElementById("attach-btn");
  var fileInput = document.getElementById("file-upload-input");
  if (attachBtn && fileInput) {
    var menu = document.createElement("div"); menu.className = "baz180-plusmenu"; menu.hidden = true;
    menu.innerHTML =
      "<button type='button' data-a='photo'>📷 Foto / imaj</button>" +
      "<button type='button' data-a='doc'>📄 Dokiman (PDF/Word/MD/txt/xlsx)</button>" +
      "<button type='button' data-a='audio'>🎧 Odyo / vwa note</button>" +
      "<button type='button' data-a='link'>🔗 Kole yon lyen</button>" +
      "<button type='button' data-a='research'>📚 Rechèch pwofon ON/OFF</button>";
    document.body.appendChild(menu);
    attachBtn.addEventListener("click", function (e) {
      e.stopImmediatePropagation(); e.preventDefault();
      menu.hidden = !menu.hidden;
    }, true);
    menu.addEventListener("click", function (e) {
      var a = e.target && e.target.dataset && e.target.dataset.a;
      menu.hidden = true;
      if (!a) return;
      if (a === "photo") { fileInput.accept = "image/*"; fileInput.click(); }
      else if (a === "doc") { fileInput.accept = ".pdf,.doc,.docx,.md,.txt,.csv,.xls,.xlsx,.ppt,.pptx"; fileInput.click(); }
      else if (a === "audio") { fileInput.accept = "audio/*"; fileInput.click(); }
      else if (a === "link") {
        var url = window.prompt("Kole lyen an:");
        var input = document.getElementById("prompt-input");
        if (url && input) { input.value = (input.value + " " + url).trim(); input.focus(); }
      } else if (a === "research") {
        var rb = document.getElementById("research-mode-btn");
        if (rb) rb.click();
      }
    });
    document.addEventListener("click", function (e) {
      if (!menu.hidden && !menu.contains(e.target) && e.target !== attachBtn) menu.hidden = true;
    });
  }

  /* Prosody moods + punctuation torture test (Paramèt) */
  var MOODS = { kalm: 0.92, nouvel: 1.0, konvesasyon: 0.97, eksite: 1.08, solanel: 0.88, komik: 1.03 };
  var rendered = false;
  function renderSettings() {
    if (rendered) return;
    var host = document.getElementById("view-studio"); if (!host) return;
    rendered = true; return; /* deleted in 2.5.6 — consolidated into V.paramet */
    var mood = "konvesasyon";
    try { mood = localStorage.getItem("baz_mood") || mood; } catch (_) {}
    var s = document.createElement("div");
    s.className = "group settings-card";
    s.innerHTML = "<h3>Delivrans Vwa (1.9.1)</h3>" +
      "<label>Ambyans <select id='baz180-mood'>" +
      Object.keys(MOODS).map(function (m) {
        return "<option value='" + m + "'" + (m === mood ? " selected" : "") + ">" + m + "</option>";
      }).join("") + "</select></label>" +
      "<p><small>M ap li tankou moun k ap pale: vigil ti poz, pwen souf, ? monte, ! enèji, paragraf nouvo souf.</small></p>" +
      "<button type='button' id='baz180-prosody'>Teste ponktiyasyon</button>";
    host.appendChild(s);
    document.getElementById("baz180-mood").addEventListener("change", function (e) {
      try { localStorage.setItem("baz_mood", e.target.value); } catch (_) {}
      var rateEl = document.getElementById("speech-rate");
      if (rateEl && MOODS[e.target.value]) { rateEl.value = MOODS[e.target.value]; rateEl.dispatchEvent(new Event("input")); }
    });
    document.getElementById("baz180-prosody").addEventListener("click", function () {
      if (window.__bazSpeakBazText) window.__bazSpeakBazText(
        "Bonjou, kijan ou ye? Mwen anfòm wi, mèsi anpil! Koute byen: si w gen $3 000, " +
        "ou ka jwenn yon used car ki bon... men verifye l anvan, paske (jan yo di a) " +
        "prekosyon pa kapon. Demen, n ap pale ankò; prepare kesyon w yo.");
    });
  }
  var btn = document.getElementById("settings-btn");
  if (btn) btn.addEventListener("click", function () { setTimeout(renderSettings, 100); });
  window.__baz180b = { addFavorite: addFavorite, renderPanel: renderPanel, renderSettings: renderSettings };
})();

/* ================================================================
   BAZ 1.9.0 — multilingual read-original, upload+send, mute/pause,
   Bagay Nèf baked-in, clean Gemini-style home, Chat/Rechèch split
   with visual search (DDG instant + free RSS/commons chain).
   ================================================================ */
(function () {
  "use strict";
  var LANGS = {
    ht: { bcp: "ht-HT", words: " mwen ou li nou yo pa ap te pral fin deja se ye gen ka vle dwe kijan ki kote poukisa konbyen mèsi bonjou ayiti kreyòl zanmi " },
    fr: { bcp: "fr-FR", words: " je tu il elle nous vous ils les des une est dans que qui pour avec sur pas plus merci bonjour français maison " },
    es: { bcp: "es-ES", words: " yo tú él ella nosotros los las una está en que por para con gracias hola español casa mañana " },
    en: { bcp: "en-US", words: " the and you are with for this that have from thank hello english house morning " },
    pt: { bcp: "pt-BR", words: " eu você ele ela nós os as uma está em que por para com obrigado olá português casa manhã " }
  };
  function detectLang(text) {
    var t = " " + String(text || "").toLowerCase().replace(/[^\p{L}\s']/gu, " ") + " ";
    var best = "ht", bestScore = 0;
    Object.keys(LANGS).forEach(function (k) {
      var s = 0;
      LANGS[k].words.trim().split(/\s+/).forEach(function (w) { if (t.indexOf(" " + w + " ") >= 0) s++; });
      if (k === "ht" && /[òè]/.test(t)) s += 2;
      if (k === "pt" && /[ãõç]/.test(t)) s += 2;
      if (k === "es" && /[ñ¡¿]/.test(String(text))) s += 2;
      if (s > bestScore) { bestScore = s; best = k; }
    });
    return best;
  }
  window.__bazDetectLang = detectLang;
  var readToken = 0, paused = false;
  function pickVoice(bcp) {
    try {
      var vs = speechSynthesis.getVoices() || [];
      return vs.find(function (v) { return v.lang && v.lang.toLowerCase() === bcp.toLowerCase(); })
        || vs.find(function (v) { return v.lang && v.lang.toLowerCase().indexOf(bcp.slice(0, 2)) === 0; }) || null;
    } catch (_) { return null; }
  }
  /* Read ORIGINAL language, never translate: per-paragraph detect,
     native voice per segment (ht/fr/es/en/pt-BR), sequential. */
  window.__bazReadOriginal = function (text) {
    var clean = String(text || "").replace(/\[[0-9]+\]/g, "").replace(/https?:\/\/\S+/g, "").trim();
    if (!clean) return;
    if (window.bazVoiceController) window.bazVoiceController.stopAll();
    var my = ++readToken; paused = false;
    var segs = clean.split(/\n{2,}|(?<=[.!?])\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
    var i = 0;
    var stopBtn = document.getElementById("stop-voice-btn");
    if (stopBtn) stopBtn.hidden = false;
    (function next() {
      if (my !== readToken || i >= segs.length) {
        if (stopBtn && my === readToken) stopBtn.hidden = true;
        if (window.__setBazState) window.__setBazState("idle", "");
        return;
      }
      var seg = segs[i++], lang = detectLang(seg);
      if (lang === "ht" && window.__bazSpeakBazText) { /* Kreyòl = Fatiman path */
        window.__bazSpeakBazText(seg, { onEnd: next, onError: next });
        return;
      }
      try {
        var u = new SpeechSynthesisUtterance(seg);
        u.lang = LANGS[lang].bcp; u.rate = 0.95;
        var v = pickVoice(u.lang); if (v) u.voice = v;
        u.onend = next; u.onerror = next;
        if (window.__setBazState) window.__setBazState("speaking", "M ap li l nan lang orijinal la (" + lang + ")...");
        speechSynthesis.speak(u);
      } catch (_) { next(); }
    })();
  };
  window.__bazMuteToggle = function () {
    try {
      if (paused) { speechSynthesis.resume(); paused = false; }
      else if (speechSynthesis.speaking) { speechSynthesis.pause(); paused = true; }
      var a = window.bazVoiceController && window.bazVoiceController.activeAudio;
      if (a) { if (a.paused) a.play().catch(function () {}); else a.pause(); }
    } catch (_) {}
    return paused;
  };
  /* Inject: Li orijinal + pause buttons, upload Voye, mode toggle, home */
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; }
  function injectMsgButtons() { return; /* deleted in 2.5.6 — zero emoji in .msg-actions */
    document.querySelectorAll(".msg-actions").forEach(function (bar) {
      if (bar.dataset.baz190) return; bar.dataset.baz190 = "1";
      var b = el("button", "action-chip", "🌐 Li orijinal"); b.type = "button";
      b.title = "Li nan lang orijinal la, san tradui";
      b.addEventListener("click", function () {
        var bubble = bar.closest(".msg, .message, article, div");
        var txt = bubble ? bubble.innerText.replace(/🌐 Li orijinal/g, "").trim() : "";
        window.__bazReadOriginal(txt);
      });
      bar.appendChild(b);
    });
  }
  function injectComposer() {
    var bar = document.getElementById("attachment-bar");
    if (bar && !document.getElementById("baz190-attach-send")) {
      var s = el("button", "btn-send", "Voye fichye a"); s.type = "button"; s.id = "baz190-attach-send";
      s.addEventListener("click", function () {
        var f = document.getElementById("chat-form"); if (f) f.requestSubmit();
      });
      bar.appendChild(s);
      var hint = el("small", "", "Ajoute kesyon w nan bwat la (opsyonèl), apre peze Voye.");
      bar.appendChild(hint);
    }
    var stop = document.getElementById("stop-voice-btn");
    if (stop && stop.parentNode && !document.getElementById("baz190-pause")) {
      var p = el("button", "icon-square", "⏸"); p.type = "button"; p.id = "baz190-pause";
      p.title = "Poz / Kontinye"; p.setAttribute("aria-label", "Poz oswa kontinye vwa a");
      p.addEventListener("click", function () { p.textContent = window.__bazMuteToggle() ? "▶" : "⏸"; });
      stop.parentNode.insertBefore(p, stop.nextSibling);
    }
  }
  /* Chat / Rechèch split: visual search panel, results NOT in chat */
  var searchPanel = null, searchTab = "tout", lastQuery = "";
  function apiBase() {
    try { return (localStorage.getItem("baz_api_url") || location.origin).replace(/\/+$/, ""); }
    catch (_) { return location.origin; }
  }
  function renderSearch(data) {
    var grid = document.getElementById("baz190-results"); if (!grid) return;
    grid.innerHTML = "";
    var items = (data && data.results) || [];
    if (!items.length) { grid.textContent = "M pa jwenn rezilta serye pou rechèch sa a kounye a."; return; }
    items.forEach(function (r) {
      var card = el("div", "baz190-card");
      if (r.image) { var img = el("img"); img.src = r.image; img.alt = ""; img.loading = "lazy"; card.appendChild(img); }
      var a = el("a", "", r.title || r.url); a.href = r.url; a.target = "_blank"; a.rel = "noopener";
      card.appendChild(a);
      card.appendChild(el("small", "", [r.source, r.published_at ? String(r.published_at).slice(0, 10) : "", r.type].filter(Boolean).join(" · ")));
      if (r.snippet) card.appendChild(el("p", "", String(r.snippet).slice(0, 180)));
      var ask = el("button", "action-chip", "Mande BAZ sou sa"); ask.type = "button";
      ask.addEventListener("click", function () {
        toggleMode("chat");
        var input = document.getElementById("prompt-input");
        if (input) { input.value = "Eksplike m sa an kreyòl: " + (r.title || "") + " " + r.url; input.focus(); }
      });
      card.appendChild(ask);
      grid.appendChild(card);
    });
    var sp = el("div", "baz190-sponsor", "Sponsor — espas rezève, dezaktive (pa gen piblisite kounye a).");
    grid.appendChild(sp);
  }
  var searchAbort = null, searchSeq = 0;
  function doSearch(q) {
    lastQuery = q;
    var grid = document.getElementById("baz190-results");
    if (grid) grid.textContent = "M ap chèche pou ou...";
    if (searchAbort) searchAbort.abort(); // cancel stale query/tab
    searchAbort = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var seq = ++searchSeq, t0 = Date.now();
    fetch(apiBase() + "/api/search", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q, tab: searchTab }),
      signal: searchAbort ? searchAbort.signal : undefined
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (seq !== searchSeq) return; // stale response, newer search owns UI
      window.__bazSearchDiag = { ms: Date.now() - t0, diag: (d && d.diag) || null };
      renderSearch(d);
    }).catch(function (e) {
      if (seq !== searchSeq || (e && e.name === "AbortError")) return;
      if (grid) grid.textContent = "M pa ka chèche kounye a — verifye koneksyon w, apre eseye ankò.";
    });
  }
  function buildSearchPanel() {
    if (searchPanel) return searchPanel;
    searchPanel = el("section", "baz190-search"); searchPanel.id = "baz190-search"; searchPanel.hidden = true;
    searchPanel.innerHTML = "<h3>Rechèch</h3>";
    var row = el("div", "baz190-tabs");
    [["tout", "Tout"], ["imaj", "Imaj"], ["videyo", "Videyo"], ["sit", "Sit"], ["nouvel", "Nouvèl"], ["tandans", "Tandans"]]
      .forEach(function (t) {
        var b = el("button", "action-chip", t[1]); b.type = "button"; b.dataset.tab = t[0];
        if (t[0] === searchTab) b.setAttribute("aria-pressed", "true");
        b.addEventListener("click", function () {
          searchTab = t[0];
          row.querySelectorAll("button").forEach(function (x) { x.removeAttribute("aria-pressed"); });
          b.setAttribute("aria-pressed", "true");
          if (lastQuery) doSearch(lastQuery);
        });
        row.appendChild(b);
      });
    searchPanel.appendChild(row);
    var form = el("form", "baz190-searchform");
    var input = el("input"); input.type = "search"; input.placeholder = "Chèche sou entènèt..."; input.id = "baz190-q";
    var go = el("button", "btn-send", "Chèche"); go.type = "submit";
    form.appendChild(input); form.appendChild(go);
    form.addEventListener("submit", function (e) { e.preventDefault(); if (input.value.trim()) doSearch(input.value.trim()); });
    var deb = null;
    input.addEventListener("input", function () {
      clearTimeout(deb);
      var v = input.value.trim();
      if (v.length < 3) return;
      deb = setTimeout(function () { doSearch(v); }, 350); // debounce typing
    });
    searchPanel.appendChild(form);
    var grid = el("div", "baz190-grid"); grid.id = "baz190-results";
    grid.textContent = "Ekri sa w ap chèche a — rezilta yo ap parèt isit la, pa nan chat la.";
    searchPanel.appendChild(grid);
    var stream = document.getElementById("chat-stream");
    if (stream && stream.parentNode) stream.parentNode.insertBefore(searchPanel, stream);
    return searchPanel;
  }
  function toggleMode(mode) {
    var panel = buildSearchPanel();
    var stream = document.getElementById("chat-stream");
    var isSearch = mode === "rechech";
    panel.hidden = !isSearch;
    if (stream) stream.style.display = isSearch ? "none" : "";
    document.querySelectorAll(".baz190-mode button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    });
    try { localStorage.setItem("baz190_mode", mode); } catch (_) {}
  }
  function injectModeToggle() {
    if (document.querySelector(".baz190-mode")) return;
    var wrap = document.querySelector(".composer-wrap"); if (!wrap) return;
    var row = el("div", "baz190-mode");
    [["chat", "💬 Chat"], ["rechech", "🔎 Rechèch"]].forEach(function (m) {
      var b = el("button", "action-chip", m[1]); b.type = "button"; b.dataset.mode = m[0];
      b.setAttribute("aria-pressed", String(m[0] === "chat"));
      b.addEventListener("click", function () { toggleMode(m[0]); });
      row.appendChild(b);
    });
    wrap.insertBefore(row, wrap.firstChild);
  }
  /* Clean home + Bagay Nèf brief (only when chat empty, tap to load) */
  function injectHome() {
    var stream = document.getElementById("chat-stream"); if (!stream) return;
    if (document.getElementById("baz190-home")) return;
    if (stream.querySelector(".msg, .message")) return;
    var h = new Date().getHours();
    var greet = h < 12 ? "Bonjou" : h < 18 ? "Bon apre midi" : "Bonswa";
    var home = el("section", "baz190-home"); home.id = "baz190-home";
    home.innerHTML = "<h2>" + greet + ", se tou pa w!</h2><p>Kisa n ap fè jodi a?</p>";
    var list = el("div", "baz190-suggest");
    ["📰 Ki nouvèl sou Ayiti jodi a?", "🎙 Pale ak mwen an kreyòl", "🔎 Rechèch pwofon sou yon sijè"]
      .forEach(function (s) {
        var b = el("button", "baz190-suggest-item", s); b.type = "button";
        b.addEventListener("click", function () {
          var input = document.getElementById("prompt-input");
          if (input) { input.value = s.replace(/^[^ ]+ /, ""); }
          var f = document.getElementById("chat-form"); if (f) f.requestSubmit();
        });
        list.appendChild(b);
      });
    home.appendChild(list);
    var nef = el("div", "baz190-nef");
    nef.innerHTML = "<h3>Bagay Nèf</h3><p><small>Sa k ap pase kounye a — peze pou w wè 3 dènye yo.</small></p>";
    var load = el("button", "action-chip", "Wè Bagay Nèf"); load.type = "button";
    var nefList = el("div", "baz190-nef-list");
    load.addEventListener("click", function () {
      nefList.textContent = "M ap chèche sa k nèf...";
      fetch(apiBase() + "/api/discovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          nefList.innerHTML = "";
          ((d && d.cards) || []).slice(0, 3).forEach(function (c) {
            var item = el("div", "baz190-nef-item");
            var a = el("a", "", c.title || ""); a.href = c.url || "#"; a.target = "_blank"; a.rel = "noopener";
            item.appendChild(a);
            item.appendChild(el("small", "", [c.source, c.why || c.poukisa || ""].filter(Boolean).join(" · ")));
            var read = el("button", "action-chip", "🔊 Li l"); read.type = "button";
            read.addEventListener("click", function () { window.__bazReadOriginal((c.title || "") + ". " + (c.snippet || c.summary || "")); });
            item.appendChild(read);
            nefList.appendChild(item);
          });
          if (!nefList.children.length) nefList.textContent = "Pa gen bagay nèf ki vo lapenn kounye a.";
        })
        .catch(function () { nefList.textContent = "M pa ka chaje Bagay Nèf kounye a."; });
    });
    nef.appendChild(load); nef.appendChild(nefList);
    home.appendChild(nef);
    stream.appendChild(home);
  }
  var style = el("style");
  style.textContent = ".baz190-mode{display:flex;gap:8px;justify-content:center;padding:6px}" +
    ".baz190-mode button[aria-pressed=true]{outline:2px solid currentColor;font-weight:700}" +
    ".baz190-search{padding:12px;overflow:auto}.baz190-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}" +
    ".baz190-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-top:10px}" +
    ".baz190-card{display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid rgba(127,127,127,.35);border-radius:14px}" +
    ".baz190-card img{width:100%;height:110px;object-fit:cover;border-radius:10px}" +
    ".baz190-home{text-align:center;padding:28px 16px}.baz190-suggest{display:flex;flex-direction:column;gap:8px;max-width:420px;margin:14px auto}" +
    ".baz190-suggest-item{text-align:left;padding:12px 16px;border-radius:14px;border:1px solid rgba(127,127,127,.35);background:transparent;color:inherit}" +
    ".baz190-nef{max-width:520px;margin:18px auto;text-align:left}.baz190-nef-item{display:flex;flex-direction:column;gap:4px;padding:10px 0;border-bottom:1px solid rgba(127,127,127,.25)}" +
    ".baz190-sponsor{opacity:.65;font-size:.85em;padding:10px}";
  document.head.appendChild(style);
  function boot() { injectComposer(); injectModeToggle(); injectHome(); injectMsgButtons(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  new MutationObserver(function () { injectMsgButtons(); }).observe(document.body, { childList: true, subtree: true });
  window.__baz190 = { detectLang: detectLang, toggleMode: toggleMode, doSearch: doSearch };
})();

/* BAZ 1.9.0 theme tweaks: global 13-theme CSS variables now live in styles.css;
   keep drawer scroll helper and opt-in custom accent picker. */
(function () {
  "use strict";
  var css = ".drawer-body{overflow-y:auto;-webkit-overflow-scrolling:touch}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  function tweaks() {
    var host = document.getElementById("baz-theme-previews");
    if (!host || document.getElementById("baz190-tweaks")) return;
    var box = document.createElement("div"); box.id = "baz190-tweaks";
    box.innerHTML =
      "<label>Koulè aksan <input type='color' id='baz190-accent' value='#f59e0b'></label>" +
      "<label>Animasyon <select id='baz190-anim'><option value='full'>Konplè</option><option value='reduced'>Dousman</option><option value='off'>Fèmen</option></select></label>" +
      "<label>Otomatik <select id='baz190-auto'><option value='off'>Fèmen</option><option value='system'>Swiv aparèy la</option><option value='time'>Swiv lè a</option><option value='festive'>Fèt Ayiti</option></select></label>" +
      "<div id='baz190-preview' style='border:1px solid rgba(127,127,127,.4);border-radius:14px;padding:10px;margin:8px 0'>" +
      "<strong>BAZ</strong> Bonjou, kijan m ka ede w?<br><small>Apèsi tèm aktyèl la</small></div>" +
      "<button type='button' id='baz190-theme-reset'>Remete defo</button> " +
      "<button type='button' id='baz190-theme-export'>Ekspòte tèm</button> " +
      "<button type='button' id='baz190-theme-import'>Enpòte tèm</button>" +
      "<p><small>Tèm ou sove otomatikman — fèmen epi relouvri, l ap rete.</small></p>";
    host.parentNode.appendChild(box);
    var accent = document.getElementById("baz190-accent");
    var customAccent = "";
    try { customAccent = localStorage.getItem("baz_accent_custom") || ""; } catch (_) {}
    if (customAccent) {
      accent.value = customAccent;
      document.documentElement.style.setProperty("--baz-t-accent", customAccent);
      document.documentElement.style.setProperty("--accent", customAccent);
    }
    var applyAccent = function () {
      document.documentElement.style.setProperty("--baz-t-accent", accent.value);
      document.documentElement.style.setProperty("--accent", accent.value);
      try { localStorage.setItem("baz_accent_custom", accent.value); } catch (_) {}
    };
    accent.addEventListener("input", applyAccent);
    var anim = document.getElementById("baz190-anim");
    try { anim.value = localStorage.getItem("baz_anim") || "full"; } catch (_) {}
    anim.addEventListener("change", function () {
      document.documentElement.dataset.anim = anim.value;
      try { localStorage.setItem("baz_anim", anim.value); } catch (_) {}
    });
    document.documentElement.dataset.anim = anim.value;
    var auto = document.getElementById("baz190-auto");
    try { auto.value = localStorage.getItem("baz_theme_auto") || "off"; } catch (_) {}
    auto.addEventListener("change", function () {
      try { localStorage.setItem("baz_theme_auto", auto.value); } catch (_) {}
      if (auto.value === "system" && window.__bazApplyTheme)
        window.__bazApplyTheme(matchMedia("(prefers-color-scheme: light)").matches ? "light" : "navy");
      if (auto.value === "time" && window.__bazApplyTheme) {
        var h = new Date().getHours();
        window.__bazApplyTheme(h >= 7 && h < 19 ? "light" : "ve-lannwit");
      }
    });
    document.getElementById("baz190-theme-reset").addEventListener("click", function () {
      if (window.__bazApplyTheme) window.__bazApplyTheme("navy");
    });
    document.getElementById("baz190-theme-export").addEventListener("click", function () {
      var data = JSON.stringify({ theme: document.documentElement.getAttribute("data-theme"),
        accent: accent.value, anim: anim.value });
      if (navigator.clipboard) navigator.clipboard.writeText(data);
      window.prompt("Kopye tèm ou a:", data);
    });
    document.getElementById("baz190-theme-import").addEventListener("click", function () {
      var raw = window.prompt("Kole tèm ou te ekspòte a:");
      try {
        var d = JSON.parse(raw || "{}");
        if (d.theme && window.__bazApplyTheme) window.__bazApplyTheme(d.theme);
        if (d.accent) { accent.value = d.accent; applyAccent(); }
      } catch (_) {}
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tweaks); else tweaks();
})();


/* ================================================================
   BAZ 1.9.1 — Faces of Haiti priority labels, hashtag
   recommendations, dynamic chat cards (max 1/answer), Paramèt
   Enterè/Rejyon (default Ayiti), Golden Nugget ti trezo istwa.
   ================================================================ */
(function () {
  "use strict";
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; }

  /* ---- 4. Default Haiti + Paramèt Enterè/Rejyon ---- */
  var REGIONS = [["ayiti", "Ayiti (defo)"], ["dyaspora", "Dyaspora"], ["amerik", "Amerik / USA"],
    ["karayib", "Karayib"], ["kanada", "Kanada"], ["frans-ewop", "Frans / Ewòp"], ["mondyal", "Mondyal"]];
  var TOPICS = ["nouvel", "espò", "mizik/konpa", "kilti", "legliz", "biznis", "teknoloji", "edikasyon", "sante", "meteyo"];
  function regionPrefs() {
    var p = lsGet("baz_region_prefs", null) || {};
    return { region: REGIONS.some(function (r) { return r[0] === p.region; }) ? p.region : "ayiti",
      topics: Array.isArray(p.topics) ? p.topics.filter(function (t) { return TOPICS.indexOf(t) >= 0; }) : ["nouvel", "espò", "kilti"],
      city: String(p.city || "").slice(0, 60),
      mix: { haiti: Number(p.mix && p.mix.haiti) || 70, local: Number(p.mix && p.mix.local) || 20, world: Number(p.mix && p.mix.world) || 10 } };
  }
  window.__bazRegionPrefs = regionPrefs;
  function renderRegionSettings() {
    var host = document.getElementById("view-studio");
    if (!host || document.getElementById("baz191-region")) return;
    var p = regionPrefs();
    var box = el("div", "group settings-card"); box.id = "baz191-region";
    box.innerHTML = "<h3>Enterè / Rejyon</h3>" +
      "<p><small>Defo se Ayiti. BAZ pa janm fòse kontni ameriken sou ou.</small></p>" +
      "<label>Rejyon <select id='baz191-region-sel'>" +
      REGIONS.map(function (r) { return "<option value='" + r[0] + "'" + (r[0] === p.region ? " selected" : "") + ">" + r[1] + "</option>"; }).join("") +
      "</select></label>" +
      "<label>Vil ou (opsyonèl, ekri l ou menm) <input type='text' id='baz191-city' maxlength='60' placeholder='Egzanp: Okap, Miami, Montreal'></label>" +
      "<h4>Sijè</h4><div id='baz191-topics'>" +
      TOPICS.map(function (t) { return "<label><input type='checkbox' value='" + t + "'" + (p.topics.indexOf(t) >= 0 ? " checked" : "") + "> " + t + "</label> "; }).join("") +
      "</div>" +
      "<label>Melanj Ayiti <input type='range' id='baz191-mix-haiti' min='0' max='100'></label>" +
      "<label>Melanj lokal <input type='range' id='baz191-mix-local' min='0' max='100'></label>" +
      "<label>Melanj mondyal <input type='range' id='baz191-mix-world' min='0' max='100'></label>" +
      "<button type='button' id='baz191-region-save'>Sove Enterè/Rejyon</button> <small id='baz191-region-status'></small>";
    host.appendChild(box);
    document.getElementById("baz191-city").value = p.city;
    document.getElementById("baz191-mix-haiti").value = p.mix.haiti;
    document.getElementById("baz191-mix-local").value = p.mix.local;
    document.getElementById("baz191-mix-world").value = p.mix.world;
    document.getElementById("baz191-region-save").addEventListener("click", function () {
      var topics = Array.prototype.map.call(box.querySelectorAll("#baz191-topics input:checked"), function (i) { return i.value; });
      lsSet("baz_region_prefs", { region: document.getElementById("baz191-region-sel").value,
        city: document.getElementById("baz191-city").value.trim(), topics: topics,
        mix: { haiti: +document.getElementById("baz191-mix-haiti").value,
          local: +document.getElementById("baz191-mix-local").value,
          world: +document.getElementById("baz191-mix-world").value } });
      document.getElementById("baz191-region-status").textContent = "Sove ✓ — Bagay Nèf/Rechèch ap swiv chwa w.";
    });
  }

  /* ---- 2. Hashtag recommendations ---- */
  var HASHTAG_SEED = "#Ayiti #Haiti #Haitian #Kreyol #KreyolAyisyen #Grenadiers #Grenadye #AyitiCheri #HaitianDiaspora #Dyaspora #Konpa #Kompa #HaitianMusic #HaitiNews #NouvelAyiti #PortAuPrince #Potoprens #CapHaitien #Okai #Jacmel #HaitianCulture #HaitianFood #SoupJoumou #HaitianFlag #DapoAyiti #HaitianExcellence #FacesOfHaiti #HaitiEnFolie #Kanaval #Rara #Twoubadou #HaitianChurch #LeglizAyisyen".split(" ");
  function seasonalTags(d) {
    var m = d.getMonth() + 1, out = [];
    if (m === 1) out.push(["#SoupJoumou", "Sezon Soup Joumou (1ye janvye, endepandans)"]);
    if (m === 5) out.push(["#HaitianFlag", "Me se mwa Drapo (18 me)"], ["#DapoAyiti", "Me se mwa Drapo (18 me)"]);
    if (m === 2 || m === 3) out.push(["#Kanaval", "Sezon Kanaval"]);
    if (m === 11) out.push(["#Ayiti", "18 novanm — Batay Vètyè"]);
    if (m === 8) out.push(["#BwaKayiman", "14 out — seremoni Bwa Kayiman (tradisyon)"]);
    return out;
  }
  function hashtagRecs() {
    var followed = lsGet("baz_hashtag_follow", []), muted = lsGet("baz_hashtag_mute", []);
    var seasonal = seasonalTags(new Date());
    var why = {};
    seasonal.forEach(function (s) { why[s[0]] = s[1]; });
    followed.forEach(function (t) { why[t] = "Ou swiv li"; });
    var prefs = regionPrefs();
    if (prefs.topics.indexOf("espò") >= 0) { why["#Grenadiers"] = why["#Grenadiers"] || "Ou chwazi sijè espò"; why["#Grenadye"] = why["#Grenadye"] || "Ou chwazi sijè espò"; }
    if (prefs.topics.indexOf("mizik/konpa") >= 0) why["#Konpa"] = why["#Konpa"] || "Ou chwazi sijè mizik/konpa";
    if (prefs.topics.indexOf("legliz") >= 0) why["#LeglizAyisyen"] = why["#LeglizAyisyen"] || "Ou chwazi sijè legliz";
    if (prefs.region === "dyaspora" || prefs.region === "amerik") why["#HaitianDiaspora"] = why["#HaitianDiaspora"] || "Rejyon ou: dyaspora";
    var all = seasonal.map(function (s) { return s[0]; }).concat(followed, HASHTAG_SEED);
    var seen = {}, out = [];
    all.forEach(function (t) {
      if (seen[t] || muted.indexOf(t) >= 0) return; seen[t] = 1;
      out.push({ tag: t, why: why[t] || "Popilè nan kominote ayisyen an", followed: followed.indexOf(t) >= 0 });
    });
    return out.slice(0, 14);
  }
  window.__bazHashtags = hashtagRecs;
  function openHashtagSearch(tag) {
    var q = tag.replace(/^#/, "") + " Ayiti Haiti";
    if (window.__baz190 && window.__baz190.toggleMode) {
      window.__baz190.toggleMode("rechech");
      var input = document.getElementById("baz190-q"); if (input) input.value = q;
      window.__baz190.doSearch(q);
    }
  }
  function renderHashtags(host, id) {
    if (!host || document.getElementById(id)) return;
    var box = el("div", "baz191-tags"); box.id = id;
    box.appendChild(el("h4", "", "Hashtag pou ou"));
    hashtagRecs().forEach(function (r) {
      var row = el("span", "baz191-tag");
      var b = el("button", "action-chip", r.tag); b.type = "button";
      b.title = "Poukisa: " + r.why;
      b.addEventListener("click", function () { openHashtagSearch(r.tag); });
      var f = el("button", "baz191-mini", r.followed ? "Swiv ✓" : "Swiv"); f.type = "button";
      f.addEventListener("click", function () {
        var list = lsGet("baz_hashtag_follow", []);
        if (list.indexOf(r.tag) < 0) list.push(r.tag); else list = list.filter(function (x) { return x !== r.tag; });
        lsSet("baz_hashtag_follow", list.slice(-30)); box.remove(); renderHashtags(host, id);
      });
      var m = el("button", "baz191-mini", "Mute"); m.type = "button";
      m.addEventListener("click", function () {
        var list = lsGet("baz_hashtag_mute", []); if (list.indexOf(r.tag) < 0) list.push(r.tag);
        lsSet("baz_hashtag_mute", list.slice(-30)); box.remove(); renderHashtags(host, id);
      });
      row.appendChild(b); row.appendChild(f); row.appendChild(m);
      row.appendChild(el("small", "", r.why));
      box.appendChild(row);
    });
    host.appendChild(box);
  }

  /* ---- 5. Golden Nugget: ti trezo istwa Ayiti ---- */
  var NUGGETS = [
    { t: "1ye janvye 1804, Ayiti vin premye repiblik nwa endepandan nan mond lan, apre sèl revòlt esklav ki reyisi nan listwa.", s: "Encyclopaedia Britannica — Haiti independence", d: "01-01" },
    { t: "Soup joumou, senbòl libète 1ye janvye, antre nan lis patrimwàn kiltirèl UNESCO an 2021.", s: "UNESCO — Soup Joumou", d: "01-01" },
    { t: "18 me 1803, nan Akayè, Catherine Flon koud drapo ble-wouj la — se konsa drapo Ayiti fèt.", s: "Tradisyon / istwa Ayiti — Kongrè Akayè", d: "05-18", tradisyon: true },
    { t: "18 novanm 1803, Batay Vètyè: lame endijèn nan bat lame franse a, dènye gwo batay anvan endepandans.", s: "Encyclopaedia Britannica — Battle of Vertières", d: "11-18" },
    { t: "14 out 1791, seremoni Bwa Kayiman make kòmansman revòlt esklav Sen Domeng lan dapre tradisyon an.", s: "Tradisyon oral ayisyen / istoryen", d: "08-14", tradisyon: true },
    { t: "An 1779, volontè ayisyen (Chasseurs-Volontaires de Saint-Domingue) goumen bò kote ameriken nan Syèj Savannah.", s: "National Park Service — Siege of Savannah" },
    { t: "Ayiti te bay Simon Bolivar refij ak sipò an 1816, ak kondisyon pou l libere esklav yo — sa ede endepandans Amerik Latin.", s: "Encyclopaedia Britannica — Pétion & Bolívar" },
    { t: "Polonè ki te refize goumen kont ayisyen yo rete viv ann Ayiti; desandan yo, Cazale, toujou la jodi a.", s: "Istwa Ayiti — Polish Haitians, Cazale" },
    { t: "Toussaint Louverture, ansyen esklav, vin jeneral epi gouvènè Sen Domeng, epi li aboli esklavaj nan konstitisyon 1801 an.", s: "Encyclopaedia Britannica — Toussaint Louverture" },
    { t: "Jean-Jacques Dessalines pwoklame endepandans Ayiti epi li chwazi non 'Ayiti' — non orijinal tayino a, 'tè mòn yo'.", s: "Istwa Ayiti — Dessalines" },
    { t: "Citadelle Laferrière, pi gwo fò nan Amerik yo, konstwi sou lòd Henri Christophe apre endepandans; UNESCO klase l patrimwàn mondyal.", s: "UNESCO — Citadelle Laferrière" },
    { t: "Konpa, mizik Nemours Jean-Baptiste kreye an 1955, vin son dyaspora ayisyen an nan tout mond lan.", s: "Istwa mizik ayisyen — Nemours Jean-Baptiste" },
    { t: "Wyclef Jean, fèt ann Ayiti, pote kilti ayisyen nan mizik mondyal ak Fugees epi an solo.", s: "Biografi Wyclef Jean" },
    { t: "Melchie Dumornay, foutbolèz ayisyèn, briye nan pi gwo klèb Ewòp yo epi li mennen Grenadye yo nan Koup di Mond 2023.", s: "FIFA — Haiti women's football" },
    { t: "Grenadiers yo kalifye pou Koup di Mond 1974 an Almay — premye patisipasyon Ayiti nan Mondyal gason.", s: "FIFA — Haiti 1974" },
    { t: "Jacques Roumain, otè 'Gouverneurs de la rosée' (1944), se youn nan pi gwo ekriven kreyòl/franse Karayib la.", s: "Literati ayisyen — Jacques Roumain" },
    { t: "Edwidge Danticat, ekriven ayisyen-ameriken, pote istwa Ayiti ak dyaspora a nan literati mondyal.", s: "Biografi Edwidge Danticat" },
    { t: "Pentire ayisyen (atizay nayif) rekonèt nan tout mond lan; Hector Hyppolite se youn nan pi gwo non yo.", s: "Atizay ayisyen — Hector Hyppolite" },
    { t: "An 1825, Lafrans fòse Ayiti peye yon 'dèt endepandans' — Ayiti peye l pandan plis pase yon syèk.", s: "New York Times / istoryen — Haiti independence debt" },
    { t: "Ayiti se dezyèm peyi endepandan nan Amerik yo, apre Etazini.", s: "Encyclopaedia Britannica — Haiti" },
    { t: "Kreyòl ayisyen vin lang ofisyèl Ayiti an 1987, bò kote franse.", s: "Konstitisyon Ayiti 1987" },
    { t: "Michaëlle Jean, fèt Pòtoprens, vin Gouvènè Jeneral Kanada (2005-2010).", s: "Biografi Michaëlle Jean" },
    { t: "Jean Baptiste Point du Sable, komèsan ki gen rasin ayisyen, konsidere kòm fondatè Chicago.", s: "Encyclopaedia Britannica — Jean Baptiste Point du Sable" },
    { t: "Rara ak twoubadou se mizik tradisyonèl ki pote istwa, relijyon ak rezistans pèp ayisyen an.", s: "Kilti ayisyen — Rara/Twoubadou" }
  ];
  function nuggetForToday() {
    var now = new Date();
    var mmdd = String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
    var today = now.toISOString().slice(0, 10);
    var state = lsGet("baz_nugget_state", { seen: [], date: "", idx: -1 });
    if (state.date === today && state.idx >= 0) return NUGGETS[state.idx];
    var festive = NUGGETS.findIndex(function (n) { return n.d === mmdd; });
    var idx;
    if (festive >= 0) idx = festive;
    else {
      var seen = Array.isArray(state.seen) ? state.seen : [];
      if (seen.length >= NUGGETS.length) seen = []; /* no-repeat until cycle ends */
      do { idx = Math.floor(Math.random() * NUGGETS.length); } while (seen.indexOf(idx) >= 0);
      seen.push(idx); state.seen = seen;
    }
    state.date = today; state.idx = idx; lsSet("baz_nugget_state", state);
    return NUGGETS[idx];
  }
  window.__bazNugget = nuggetForToday;
  function renderNugget() { return; /* deleted in 2.5.6 — replaced by #baz255-nugget carousel */
    var home = document.getElementById("baz190-home");
    if (!home || document.getElementById("baz191-nugget")) return;
    var n = nuggetForToday();
    var card = el("section", "baz191-nugget baz191-glass"); card.id = "baz191-nugget";
    card.innerHTML = "<h3>✨ Ti trezo istwa Ayiti</h3><p></p><small></small>" +
      "<div class='baz191-row'><button type='button' data-a='expand'>Plis</button>" +
      "<button type='button' data-a='voice'>🔊 Koute</button>" +
      "<button type='button' data-a='save'>Sove</button>" +
      "<button type='button' data-a='share'>Pataje</button></div>" +
      "<div class='baz191-nugget-more' hidden></div>";
    card.querySelector("p").textContent = n.t;
    card.querySelector("small").textContent = "Sous: " + n.s + (n.tradisyon ? " · Etikèt: tradisyon" : "");
    card.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        if (b.dataset.a === "expand") {
          var more = card.querySelector(".baz191-nugget-more");
          more.hidden = !more.hidden;
          more.textContent = "Mande BAZ: 'Eksplike m istwa sa a an detay' pou w aprann plis. Sous: " + n.s;
        }
        if (b.dataset.a === "voice" && window.__bazReadOriginal) window.__bazReadOriginal(n.t);
        if (b.dataset.a === "save") {
          var saved = lsGet("baz_nugget_saved", []);
          if (!saved.some(function (x) { return x.t === n.t; })) saved.push(n);
          lsSet("baz_nugget_saved", saved.slice(-50)); b.textContent = "Sove ✓";
        }
        if (b.dataset.a === "share") {
          var txt = "✨ Ti trezo istwa Ayiti: " + n.t + " (Sous: " + n.s + ")";
          if (navigator.share) navigator.share({ text: txt }).catch(function () {});
          else if (navigator.clipboard) { navigator.clipboard.writeText(txt); b.textContent = "Kopye ✓"; }
        }
      });
    });
    home.appendChild(card);
  }

  /* ---- 3. Dynamic chat cards: max 1 per answer, only when useful ---- */
  var CARD_TYPES = [
    ["meteyo", "🌦 Meteyo", /(meteyo|tanperati|lapli|solèy|weather|degre|°)/i],
    ["nouvel", "📰 Nouvèl", /(nouvèl|nouvel|aktyalite|dènye tit|news)/i],
    ["evenman", "🎉 Evènman", /(evènman|evenman|kanaval|fèt|konsè|festival|match|grenadiers|grenadye)/i],
    ["lajan", "💵 Lajan", /(dola|goud|konvèti|konveti|to echanj|\$|HTG|USD)/i],
    ["bib", "📖 Bib", /(bib|vèsè|vese|psòm|psom| Bondye|Jezi|Levanjil)/i],
    ["quiz", "🧩 Quiz/Devwa", /(quiz|devwa|devinèt|devinet|kesyon pou ou)/i]
  ];
  function detectCardType(text) {
    var t = String(text || "");
    if (t.length < 60) return null; /* don't clutter short answers */
    for (var i = 0; i < CARD_TYPES.length; i++) if (CARD_TYPES[i][2].test(t)) return CARD_TYPES[i];
    return null;
  }
  window.__bazCardType = detectCardType;
  function decorateAnswer(msg) { return; /* deleted in 2.5.6 — replaced by 1-row SVG .msg-actions */
    if (!msg || msg.dataset.baz191card) return;
    var text = (msg.innerText || "").trim();
    var type = detectCardType(text);
    msg.dataset.baz191card = type ? type[0] : "none";
    if (!type) return;
    var card = el("section", "baz191-card baz191-glass baz191-skeleton baz191-card-" + type[0]);
    card.setAttribute("aria-label", "Kat " + type[1]);
    card.innerHTML = "<button type='button' class='baz191-card-head' aria-expanded='true'></button>" +
      "<div class='baz191-card-body'><p></p><small></small>" +
      "<div class='baz191-row'><button type='button' data-a='save'>Sove</button>" +
      "<button type='button' data-a='share'>Pataje</button>" +
      "<button type='button' data-a='read'>🔊 Li tout</button></div></div>";
    var head = card.querySelector(".baz191-card-head");
    head.textContent = type[1] + " ▾";
    var summary = text.replace(/\s+/g, " ").slice(0, 180);
    card.querySelector("p").textContent = summary + (text.length > 180 ? "…" : "");
    var srcMatch = text.match(/(Faces of Haiti|AlterPresse|HaitiLibre|VOA Kreyol|Le Nouvelliste|AyiboPost)/);
    card.querySelector("small").textContent = srcMatch ? "Sous: " + srcMatch[1] : "Rezime repons BAZ la";
    head.addEventListener("click", function () {
      var body = card.querySelector(".baz191-card-body");
      body.hidden = !body.hidden;
      head.textContent = type[1] + (body.hidden ? " ▸" : " ▾");
      head.setAttribute("aria-expanded", String(!body.hidden));
    });
    card.querySelectorAll("[data-a]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (b.dataset.a === "save") {
          var saved = lsGet("baz_cards_saved", []);
          saved.push({ type: type[0], summary: summary, at: new Date().toISOString() });
          lsSet("baz_cards_saved", saved.slice(-50)); b.textContent = "Sove ✓";
        }
        if (b.dataset.a === "share") {
          if (navigator.share) navigator.share({ text: summary }).catch(function () {});
          else if (navigator.clipboard) { navigator.clipboard.writeText(summary); b.textContent = "Kopye ✓"; }
        }
        if (b.dataset.a === "read" && window.__bazReadOriginal) window.__bazReadOriginal(text);
      });
    });
    msg.appendChild(card);
    requestAnimationFrame(function () { card.classList.remove("baz191-skeleton"); });
  }

  /* Pass region/topics/city/mix/hashtags to discovery + search */
  var prevFetch = window.fetch;
  if (prevFetch && !window.__baz191Fetch) {
    window.__baz191Fetch = true;
    window.fetch = function (input, init) {
      try {
        var url = String((input && input.url) || input || "");
        if ((url.indexOf("/api/discovery") >= 0 || url.indexOf("/api/search") >= 0) && init && init.body) {
          var body = JSON.parse(init.body);
          var p = regionPrefs();
          body.region = p.region; body.topics = p.topics; body.city = p.city; body.mix = p.mix;
          body.hashtags_followed = lsGet("baz_hashtag_follow", []);
          body.hashtags_muted = lsGet("baz_hashtag_mute", []);
          init = Object.assign({}, init, { body: JSON.stringify(body) });
        }
      } catch (_) {}
      return prevFetch.apply(this, [input, init]);
    };
  }

  var style = el("style");
  style.textContent =
    ".baz191-glass{border:1px solid rgba(127,127,127,.35);border-radius:16px;padding:12px;margin:10px auto;max-width:560px;backdrop-filter:blur(10px);background:rgba(127,127,127,.08);text-align:left}" +
    ".baz191-card{margin:10px 0;max-width:none}.baz191-card-head{background:none;border:0;color:inherit;font-weight:700;cursor:pointer;padding:0}" +
    ".baz191-skeleton{opacity:.55}.baz191-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}" +
    ".baz191-tags{margin:12px 0}.baz191-tag{display:inline-flex;gap:4px;align-items:center;margin:3px;flex-wrap:wrap}" +
    ".baz191-mini{font-size:.78em;padding:3px 7px;border-radius:999px;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;cursor:pointer}" +
    /* 1.9.1 subtle Haiti-accent tints: low-alpha bg + accent edge only;
       text always inherits theme fg (AA on dark/light), never tint-on-tint */
    ".baz191-nugget{background:linear-gradient(135deg,rgba(245,158,11,.14),rgba(210,16,52,.07));border-left:4px solid #d4a017}" +
    ".baz191-card-meteyo{background:rgba(56,150,220,.12);border-left:4px solid #2b7bbb}" +
    ".baz191-card-nouvel{background:rgba(0,47,167,.12);border-left:4px solid #2456c8}" +
    ".baz191-card-evenman{background:rgba(210,16,52,.10);border-left:4px solid #c2183f}" +
    ".baz191-card-lajan{background:rgba(27,122,67,.12);border-left:4px solid #1b7a43}" +
    ".baz191-card-bib{background:rgba(138,109,59,.14);border-left:4px solid #8a6d3b}" +
    ".baz191-card-quiz{background:rgba(124,58,237,.12);border-left:4px solid #7c3aed}" +
    ".baz191-tag .action-chip{background:rgba(0,47,167,.10);border:1px solid rgba(36,86,200,.45)}" +
    ".baz191-tag:nth-child(3n) .action-chip{background:rgba(210,16,52,.09);border-color:rgba(194,24,63,.45)}" +
    ".baz191-tag:nth-child(3n+1) .action-chip{background:rgba(245,158,11,.12);border-color:rgba(180,120,10,.5)}" +
    ".baz166-card,.baz190-card{background:linear-gradient(135deg,rgba(0,47,167,.07),rgba(210,16,52,.05));border-left:3px solid var(--accent,#2456c8)}" +
    ".baz190-nef-item{border-left:3px solid rgba(212,160,23,.65);padding-left:10px}" +
    "@media (prefers-color-scheme:light){.baz191-nugget{background:linear-gradient(135deg,rgba(245,158,11,.18),rgba(210,16,52,.08))}}";
  document.head.appendChild(style);

  function boot() {
    renderRegionSettings(); renderNugget();
    var discBody = document.getElementById("baz-discovery-body");
    if (discBody) renderHashtags(discBody, "baz191-tags-disc");
    var searchPanel = document.getElementById("baz190-search");
    if (searchPanel) renderHashtags(searchPanel, "baz191-tags-search");
    document.querySelectorAll(".msg-assistant").forEach(decorateAnswer);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  var settingsBtn = document.getElementById("settings-btn");
  if (settingsBtn) settingsBtn.addEventListener("click", function () { setTimeout(renderRegionSettings, 120); });
  new MutationObserver(function () {
    renderNugget();
    var discBody = document.getElementById("baz-discovery-body");
    if (discBody) renderHashtags(discBody, "baz191-tags-disc");
    var searchPanel = document.getElementById("baz190-search");
    if (searchPanel) renderHashtags(searchPanel, "baz191-tags-search");
    document.querySelectorAll(".msg-assistant:not([data-baz191card])").forEach(decorateAnswer);
  }).observe(document.body, { childList: true, subtree: true });
  window.__baz191 = { regionPrefs: regionPrefs, hashtagRecs: hashtagRecs, nugget: nuggetForToday, cardType: detectCardType };
})();


/* ================================================================
   BAZ 1.9.2 — declutter + top bar + B logo (Fred screenshot 1.9.1)
   Top bar: hamburger | BAZ small | ... only. Sun/+/gear live in
   the ... popover (same IDs/handlers). Thinking/listening shows
   subtle 3-bar waveform + first-person text in the top-bar
   subtitle only while active. Bottom B smaller/subtle in composer,
   real waveform-of-3, glow/animate only listening/hands-free.
   Permanent stack removed: Bagay nef/mode pills/status pill/
   Tape B footer/pause/Rechèch chip hidden; home empty-state only.
   ================================================================ */
(function baz192(){
  "use strict";
  var css =
    ".topbar{display:flex;align-items:center;gap:10px;padding-left:14px;padding-right:14px;min-height:52px}" +
    ".topbar .brand{display:flex;align-items:center;gap:8px;background:none;border:0;color:inherit;cursor:pointer;padding:4px 2px;text-align:left}" +
    ".brand-title{font-size:17px;font-weight:800;letter-spacing:.02em;line-height:1.1}" +
    ".brand-text{display:flex;flex-direction:column;gap:1px}" +
    ".status-pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;opacity:.75;line-height:1.2}" +
    ".topbar-actions{margin-left:auto;position:relative}" +
    ".baz-overflow-menu{position:absolute;right:0;top:calc(100% + 8px);z-index:80;min-width:210px;padding:6px;border-radius:16px;" +
    "background:var(--card,rgba(20,32,44,.97));border:1px solid rgba(127,127,127,.3);box-shadow:0 18px 44px rgba(0,0,0,.35);" +
    "display:flex;flex-direction:column;gap:2px;animation:baz192fade .18s ease}" +
    ".baz-overflow-menu[hidden]{display:none!important}" +
    ".baz-overflow-menu button{display:flex;align-items:center;gap:10px;width:100%;padding:11px 12px;border:0;border-radius:11px;" +
    "background:transparent;color:inherit;font:inherit;font-size:14px;cursor:pointer;text-align:left}" +
    ".baz-overflow-menu button:hover{background:rgba(245,158,11,.14)}" +
    "@keyframes baz192fade{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}" +
    ".baz-top-wave{display:inline-flex;gap:2.5px;align-items:flex-end;height:12px}" +
    ".baz-top-wave[hidden]{display:none!important}" +
    ".baz-top-wave i{width:3px;border-radius:2px;background:#F59E0B;animation:bazWave .9s ease-in-out infinite}" +
    ".baz-top-wave i:nth-child(1){height:7px;background:#D21034}" +
    ".baz-top-wave i:nth-child(2){height:12px;animation-delay:.15s}" +
    ".baz-top-wave i:nth-child(3){height:9px;background:#1B7A43;animation-delay:.3s}" +
    /* declutter permanent stack */
    "#baz-status-banner,#baz-listen-bar,#baz190-pause,#research-mode-btn,.composer-hint{display:none!important}" +
    ".baz190-mode{display:none!important}" +
    "body.baz192-chatting .baz190-nef,body.baz192-chatting .baz190-home,body.baz192-chatting #baz191-hashtags{display:none!important}" +
    /* bottom B: smaller, subtle, integrated */
    "#mic-btn{width:38px;height:38px;min-width:38px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;" +
    "background:transparent;border:1px solid rgba(127,127,127,.35);box-shadow:none;transition:box-shadow .25s ease,border-color .25s ease}" +
    "#mic-btn .mic-badge{display:none}" +
    "#mic-btn .baz-bar-4,#mic-btn .baz-bar-5,#mic-btn .baz-bar-6,#mic-btn .baz-bar-7,#mic-btn .baz-bar-8{display:none}" +
    "#chat-main[data-baz-state='listening'] #mic-btn,#chat-main[data-baz-state='wake'] #mic-btn," +
    "body.baz192-handsfree #mic-btn{border-color:rgba(245,158,11,.75);box-shadow:0 0 0 4px rgba(245,158,11,.16),0 0 18px rgba(245,158,11,.4)}" +
    "#chat-main[data-baz-state='listening'] #mic-btn .baz-bar,#chat-main[data-baz-state='wake'] #mic-btn .baz-bar," +
    "body.baz192-handsfree #mic-btn .baz-bar{animation:bazWave .9s ease-in-out infinite;transform-origin:center}" +
    ".composer-box{border-radius:26px}.composer-input{font-size:15.5px;line-height:1.45}" +
    /* minimal plain icons (Antigravity/Muse): icon-only send/attach, no emoji/labels */
    ".btn-send span{display:none}.btn-send{width:38px;height:38px;min-width:38px;border-radius:50%;padding:0;" +
    "display:inline-flex;align-items:center;justify-content:center}" +
    ".btn-send:disabled{opacity:.45}" +
    "#attach-btn{width:38px;height:38px;border-radius:50%;background:transparent;border:0;box-shadow:none}" +
    "@media (prefers-reduced-motion:reduce){.baz-top-wave i,#mic-btn .baz-bar{animation:none!important}.baz-overflow-menu{animation:none}}";
  var st=document.createElement("style"); st.id="baz192-style"; st.textContent=css; document.head.appendChild(st);

  /* ... popover: tap outside / Esc / item closes */
  var btn=document.getElementById("baz-overflow-btn"), menu=document.getElementById("baz-overflow-menu");
  function closeMenu(){ if(menu) menu.hidden=true; if(btn) btn.setAttribute("aria-expanded","false"); }
  if(btn && menu){
    btn.addEventListener("click",function(e){ e.stopPropagation();
      var open=menu.hidden; menu.hidden=!open; btn.setAttribute("aria-expanded",String(open)); });
    menu.addEventListener("click",function(){ closeMenu(); });
    document.addEventListener("click",function(e){ if(!menu.hidden && !menu.contains(e.target)) closeMenu(); });
    document.addEventListener("keydown",function(e){ if(e.key==="Escape") closeMenu(); });
  }

  /* Top-bar state subtitle: waveform + M ap... only while active */
  var wave=document.getElementById("baz-top-wave"), label=document.getElementById("conn-label");
  var idleText="M ap tann ou.", restoreTimer=null;
  var STATES={listening:"M ap koute w",thinking:"M ap reflechi",transcribing:"M ap transkri",
              speaking:"M ap pale",wake:"M ap koute w"};
  var prev=window.__setBazState;
  window.__setBazState=function(mode,msg){
    if(prev) prev(mode,msg);
    var banner=document.getElementById("baz-status-banner"); if(banner) banner.hidden=true;
    var bar=document.getElementById("baz-listen-bar"); if(bar) bar.classList.remove("on");
    if(restoreTimer){ clearTimeout(restoreTimer); restoreTimer=null; }
    if(STATES[mode]){
      if(label) label.textContent=STATES[mode];
      if(wave) wave.hidden=false;
      /* failsafe: never stuck */
      restoreTimer=setTimeout(function(){ if(wave) wave.hidden=true; if(label) label.textContent=idleText; },45000);
    } else {
      if(wave) wave.hidden=true;
      if(label) label.textContent=idleText;
    }
    try{ document.body.classList.toggle("baz192-handsfree",
      localStorage.getItem("baz_keep_listening")==="true"); }catch(_){}
  };

  /* Home empty-state only: hide nef/home/hashtags once chat starts */
  var stream=document.getElementById("chat-stream");
  function syncChatting(){
    var chatting=!!(stream && stream.children && stream.children.length>0);
    document.body.classList.toggle("baz192-chatting",chatting);
  }
  if(stream && window.MutationObserver) new MutationObserver(syncChatting).observe(stream,{childList:true});
  syncChatting();
  window.__baz192={closeMenu:closeMenu,syncChatting:syncChatting};
})();

/* ===== BAZ 2.0.1: device assistant + integrations + learning/feedback + structured STT + dev log =====
   Privacy: device actions OFF until consent in Paramèt; dial/SMS/email are compose-only
   (Android requires user press / special permissions BAZ does not request); learning,
   feedback and logs stay on-device unless user exports/shares. */
(function baz200(){
  "use strict"; if(window.__baz200) return;
  var LS={get:function(k,d){try{var v=localStorage.getItem(k);return v===null?d:JSON.parse(v);}catch(_){return d;}},
          set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(_){}}};
  function esc(s){return String(s||"").replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function log(kind,msg){var l=LS.get("baz_dev_log",[]);l.unshift({at:new Date().toISOString(),v:"2.0.1",kind:kind,msg:String(msg).slice(0,300)});LS.set("baz_dev_log",l.slice(0,200));}
  window.addEventListener("error",function(e){log("bug",(e.message||"error")+" @"+(e.filename||"")+":"+(e.lineno||""));});
  // --- structured sentence cleanup: only sensible, well-formed Kreyòl reaches chat ---
  function structureSentence(raw){
    var t=String(raw||"").trim().replace(/\s+/g," ");
    var fixes=LS.get("baz_learn_corrections",{});
    Object.keys(fixes).forEach(function(k){ t=t.replace(new RegExp("\\b"+k.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\b","gi"),fixes[k]); });
    t=t.replace(/\b(mwen|m)\s+(ap|te|pral|pa)\b/gi,function(m,p,v){return (p.toLowerCase()==="mwen"?"m":"m")+" "+v.toLowerCase();});
    if(t) t=t.charAt(0).toUpperCase()+t.slice(1);
    if(t && !/[.!?…]$/.test(t)) t+=/\b(kijan|ki kote|poukisa|konbyen|èske|eske|ki lè|ki moun)\b/i.test(t)?"?":".";
    return t;
  }
  function sensible(t){
    var w=t.trim().split(/\s+/).filter(Boolean);
    if(w.length<2) return {ok:false,why:"twò kout"};
    var vowels=(t.match(/[aeiouàèéò]/gi)||[]).length;
    if(vowels/Math.max(t.length,1)<0.18) return {ok:false,why:"pa sonnen tankou yon fraz"};
    if(/(.)\1{4,}/.test(t)) return {ok:false,why:"bri repete"};
    return {ok:true};
  }
  // --- device intent parser (Kreyòl / FR / EN) ---
  function parseDevice(raw){
    var t=" "+String(raw||"").toLowerCase().trim()+" ";
    var m;
    if(/\b(flach|flashlight|torche|lanp)\b/.test(t)) return {action:"flashlight",arg:"",arg2:/\b(etehn|etenn|fèmen|off|éteins)\b/.test(t)?"off":"on",label:"Flach"};
    if(/\b(volim|volume|son)\b/.test(t)&&/\b(monte|ogmante|up|plus|wo)\b/.test(t)) return {action:"volume",arg:"",arg2:"up",label:"Volim monte"};
    if(/\b(volim|volume|son)\b/.test(t)&&/\b(desann|bese|down|moins|ba)\b/.test(t)) return {action:"volume",arg:"",arg2:"down",label:"Volim desann"};
    if((m=t.match(/\b(?:alam|revèy|revey|alarm|réveil)\b[^0-9]*([0-9]{1,2})(?:[:h]([0-9]{2}))?/))) return {action:"alarm",arg:m[1]+":"+(m[2]||"00"),arg2:"BAZ",label:"Alam "+m[1]+":"+(m[2]||"00")};
    if((m=t.match(/\b(?:minitè|timer|minuteur)\b[^0-9]*([0-9]+)\s*(minit|min|segonn|sec)?/))) return {action:"timer",arg:String(parseInt(m[1],10)*(/segonn|sec/.test(m[2]||"")?1:60)),arg2:"",label:"Minitè"};
    if(/\b(batri|battery|batterie)\b/.test(t)) return {action:"status",label:"Batri / aparèy"};
    if(/\b(asistan defo|default assistant|assistant par défaut)\b/.test(t)) return {action:"assistant_role",arg:"",arg2:"",label:"Asistan defo",confirm:true};
    if((m=t.match(/\b(?:paramèt|paramet|settings|réglages)\s+(wifi|bluetooth|ekran|display|son|sound|aplikasyon|apps|asistan)\b/)))
      return {action:"settings",arg:{ekran:"display",aplikasyon:"apps",asistan:"assistant"}[m[1]]||m[1],arg2:"",label:"Paramèt "+m[1]};
    if((m=t.match(/\b(?:rele|call|appelle)\s+([+0-9][0-9 .()-]{5,})/))) return {action:"dial",arg:m[1].trim(),arg2:"",label:"Rele "+m[1].trim(),confirm:true};
    if((m=t.match(/\b(?:voye mesaj|mesaj|text|sms)\s+(?:bay|to|a)?\s*([+0-9][0-9 .()-]{5,})/))) return {action:"sms",arg:m[1].trim(),arg2:"",label:"Mesaj bay "+m[1].trim(),confirm:true};
    if((m=t.match(/\b(?:direksyon|directions|itinéraire)\s+(?:pou|to|vers)?\s+(.+?)[.?!]?$/))) return {action:"directions",arg:m[1].trim(),arg2:"",label:"Direksyon: "+m[1].trim()};
    if((m=t.match(/\b(?:kat|maps?|carte)\s+(?:pou|de)?\s+(.+?)[.?!]?$/))) return {action:"maps",arg:m[1].trim(),arg2:"",label:"Kat: "+m[1].trim()};
    if((m=t.match(/\b(?:youtube)\s+(?:chèche|search|cherche)?\s*(.+?)[.?!]?$/))&&m[1]) return {action:"youtube",arg:m[1].trim(),arg2:"",label:"YouTube: "+m[1].trim()};
    if((m=t.match(/\b(?:chèche sou entènèt|search the web|cherche sur internet)\s+(.+?)[.?!]?$/))) return {action:"web_search",arg:m[1].trim(),arg2:"",label:"Rechèch: "+m[1].trim()};
    if((m=t.match(/\b(?:kalandriye|calendar|calendrier)\b.*?\b(?:ajoute|add|ajouter)\s+(.+?)[.?!]?$/))) return {action:"calendar",arg:m[1].trim(),arg2:"",label:"Kalandriye: "+m[1].trim(),confirm:true};
    if((m=t.match(/\b(?:louvri|ouvri|open|ouvre|lance)\s+(?:aplikasyon\s+|app\s+)?(.+?)[.?!]?$/))&&m[1].trim().length>1)
      return {action:"open_app",arg:m[1].trim(),arg2:"",label:"Louvri "+m[1].trim()};
    return null;
  }
  function say(text){
    var mount=document.getElementById("chat-stream"); if(!mount) return;
    var d=document.createElement("div"); d.className="msg msg-assistant baz200-card";
    d.innerHTML="<p>"+esc(text)+"</p>"; mount.appendChild(d); d.scrollIntoView({block:"nearest"});
  }
  function runDevice(intent){
    if(!LS.get("baz_device_consent",false)){ say("Asistan aparèy la poko aktive. Ale Paramèt > Asistan aparèy, li sa l ka fè, epi aktive l si w dakò."); return true; }
    var bridge=window.AndroidSystem;
    if(intent.action==="status"){
      var s=""; try{ s=bridge&&bridge.deviceStatus?bridge.deviceStatus():""; }catch(_){}
      var o={}; try{o=JSON.parse(s);}catch(_){}
      say(o.battery>=0?("Batri: "+o.battery+"%. Espas lib: "+o.freeGb+" GB. Entènèt: "+(o.online?"wi":"non")+"."): "M pa ka li eta aparèy la isit la (navigatè).");
      log("device","status"); return true;
    }
    if(intent.confirm && !window.confirm("BAZ pral: "+intent.label+".\nOu menm w ap peze rele/voye nan aplikasyon an. Kontinye?")){ log("device","cancelled "+intent.action); return true; }
    if(bridge&&bridge.deviceAction){ bridge.deviceAction(intent.action,intent.arg||"",intent.arg2||""); say("Dakò — "+intent.label+"."); }
    else say("M konprann: "+intent.label+". Sa mache nan aplikasyon Android BAZ la; isit la nan navigatè m pa ka kontwole aparèy la.");
    log("device",intent.action); return true;
  }
  // wrap submit: structured STT gate + device intents first
  var prev=window.submitText;
  if(typeof prev==="function"){
    window.submitText=function(text,opts){
      var raw=String(text||"");
      var intent=parseDevice(raw);
      if(intent) return runDevice(intent);
      var structured=structureSentence(raw);
      var check=sensible(structured);
      if(!check.ok){ say("M pat byen tande yon fraz ki fè sans ("+check.why+"). Ou te vle di: «"+structured+"»? Repete l dousman, oswa korije l epi voye ankò.");
        log("stt-reject",check.why); return; }
      return prev(structured,opts);
    };
  }
  // thumbs up/down learning handled inline by unified one-row SVG .msg-actions bar
  function decorateThumbs(){ return;
    document.querySelectorAll(".msg-assistant:not([data-baz200fb])").forEach(function(el){
      el.setAttribute("data-baz200fb","1");
      var bar=document.createElement("div"); bar.className="baz200-fb";
      bar.innerHTML="<button type='button' aria-label='Bon repons'>👍</button><button type='button' aria-label='Move repons'>👎</button>";
      bar.querySelectorAll("button").forEach(function(b,i){
        b.onclick=function(){
          var fb=LS.get("baz_feedback",[]); fb.unshift({at:new Date().toISOString(),good:i===0,text:(el.textContent||"").slice(0,240)});
          LS.set("baz_feedback",fb.slice(0,300)); log("feedback",i===0?"up":"down");
          b.textContent=i===0?"👍 Mèsi!":"👎 M ap aprann";
          if(i===1){ var fix=window.prompt("Ki jan BAZ te dwe di l? (opsyonèl — l ap aprann sou aparèy la)");
            if(fix){ var c=LS.get("baz_learn_notes",[]); c.unshift(fix.slice(0,300)); LS.set("baz_learn_notes",c.slice(0,100)); } }
        };
      });
      el.appendChild(bar);
    });
  }
  var stream=document.getElementById("chat-stream");
  if(stream) new MutationObserver(function(){decorateThumbs();}).observe(stream,{childList:true,subtree:true});
  // Paramèt panel: consent, integrations, learning, dev log
  function renderPanel(){ return; /* deleted in 2.5.6 — consolidated into V.paramet */
    var host=document.getElementById("view-studio"); if(!host||document.getElementById("baz200-settings")) return;
    var s=document.createElement("div"); s.id="baz200-settings"; s.className="group settings-card";
    s.innerHTML="<h3>Asistan aparèy &amp; Entegrasyon</h3>"+
      "<p><small>BAZ ka louvri aplikasyon, flach, volim, alam/minitè, kat/direksyon, paramèt, epi prepare apèl/mesaj/imèl. "+
      "Android pa pèmèt BAZ rele oswa voye SMS otomatikman — ou peze bouton an ou menm. Pa gen aksè kontak/mesaj/fichye san pèmisyon Android.</small></p>"+
      "<label><input type='checkbox' id='baz200-consent'> Aktive asistan aparèy (mwen dakò)</label>"+
      "<button type='button' id='baz200-role'>Fè BAZ asistan defo</button> "+
      "<button type='button' id='baz200-apps'>Wè aplikasyon mwen yo</button><div id='baz200-apps-list'></div>"+
      "<h4>Entegrasyon</h4><div id='baz200-integrations'>Ap chaje…</div>"+
      "<h4>Aprantisaj mwen</h4><div id='baz200-learn'></div>"+
      "<button type='button' id='baz200-clear-learn'>Efase aprantisaj + feedback</button>"+
      "<h4>Log devlopman / bug</h4><div id='baz200-devlog' style='max-height:160px;overflow:auto;font-size:.8em'></div>"+
      "<button type='button' id='baz200-export-log'>Pataje log la</button>";
    host.appendChild(s);
    var consent=document.getElementById("baz200-consent");
    consent.checked=!!LS.get("baz_device_consent",false);
    consent.onchange=function(){LS.set("baz_device_consent",consent.checked);log("consent",String(consent.checked));};
    document.getElementById("baz200-role").onclick=function(){runDevice({action:"assistant_role",arg:"",arg2:"",label:"Asistan defo",confirm:true});};
    document.getElementById("baz200-apps").onclick=function(){
      var el=document.getElementById("baz200-apps-list"); var apps=[];
      try{apps=JSON.parse(window.AndroidSystem.listApps());}catch(_){}
      el.textContent=apps.length?apps.map(function(a){return a.name;}).slice(0,80).join(" · "):"Lis aplikasyon disponib nan aplikasyon Android la sèlman.";
    };
    fetch("/api/integrations").then(function(r){return r.json();}).then(function(d){
      document.getElementById("baz200-integrations").innerHTML=(d.integrations||[]).map(function(i){
        return "<div><strong>"+esc(i.name)+"</strong> — "+esc(i.status)+(i.link?" <a href='"+esc(i.link)+"' target='_blank' rel='noopener'>Louvri</a>":"")+
          (i.note?"<br><small>"+esc(i.note)+"</small>":"")+"</div>";}).join("");
    }).catch(function(){document.getElementById("baz200-integrations").textContent="Entegrasyon yo disponib lè w sou entènèt.";});
    var fb=LS.get("baz_feedback",[]), notes=LS.get("baz_learn_notes",[]);
    document.getElementById("baz200-learn").textContent="Feedback: "+fb.length+" ("+fb.filter(function(f){return f.good;}).length+" bon) · Nòt koreksyon: "+notes.length+". Tout rete sou aparèy la.";
    document.getElementById("baz200-clear-learn").onclick=function(){LS.set("baz_feedback",[]);LS.set("baz_learn_notes",[]);LS.set("baz_learn_corrections",{});renderPanelRefresh();};
    function renderPanelRefresh(){var el=document.getElementById("baz200-learn"); if(el)el.textContent="Efase ✓";}
    var dl=document.getElementById("baz200-devlog");
    dl.innerHTML=LS.get("baz_dev_log",[]).slice(0,30).map(function(e){return "<div>"+esc(e.at.slice(0,16))+" ["+esc(e.kind)+"] "+esc(e.msg)+"</div>";}).join("")||"Pa gen log ankò.";
    document.getElementById("baz200-export-log").onclick=function(){
      var text=LS.get("baz_dev_log",[]).map(function(e){return e.at+" ["+e.kind+"] "+e.msg;}).join("\n");
      if(window.AndroidSystem&&window.AndroidSystem.shareText)window.AndroidSystem.shareText("BAZ dev log",text);
      else if(navigator.share)navigator.share({title:"BAZ dev log",text:text});
    };
  }
  renderPanel(); decorateThumbs(); log("boot","2.0.1");
  window.__baz200={parseDevice:parseDevice,structureSentence:structureSentence,sensible:sensible,log:log};
})();

/* ================================================================
   BAZ 2.0.2 — always-visible + new chat; Bagay = sliding ticker;
   Paramèt declutter (grouped, collapsible, searchable); wake subtle
   (soft chime in core, quiet no-answer close); news read aloud.
   Ticker: one slim bar above composer, home only, rotates trending/
   news/quiz, tap opens detail, X closes, auto-disappears after one
   full cycle or when chat starts. Never blocks composer/mic/TTS.
   ================================================================ */
(function baz202() {
  "use strict"; if (window.__baz202) return;
  function esc(s){return String(s||"").replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
  var css =
    ".topbar-actions{display:flex;align-items:center;gap:4px;margin-left:auto;position:relative}" +
    ".baz-new-chat-btn{width:38px;height:38px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:transparent;border:1px solid rgba(127,127,127,.35);color:inherit;cursor:pointer}" +
    ".baz-new-chat-btn:active{transform:scale(.94)}" +
    /* static Bagay blocks superseded by ticker */
    ".baz190-nef,#baz-discovery,#baz191-hashtags,.baz191-nugget{display:none!important}" +
    ".baz202-ticker{display:flex;align-items:center;gap:8px;margin:6px 12px;padding:8px 10px;border-radius:14px;" +
    "border:1px solid rgba(245,158,11,.35);background:linear-gradient(135deg,rgba(0,47,167,.10),rgba(210,16,52,.06));" +
    "font-size:13.5px;overflow:hidden;transition:opacity .45s ease,transform .45s ease}" +
    ".baz202-ticker.out{opacity:0;transform:translateY(6px);pointer-events:none}" +
    ".baz202-tick-badge{flex:none;font-size:11px;font-weight:800;letter-spacing:.04em;padding:3px 8px;border-radius:999px;background:rgba(245,158,11,.2)}" +
    ".baz202-tick-main{flex:1;min-width:0;text-align:left;background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:2px 0}" +
    ".baz202-tick-text{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:baz202slide .5s ease}" +
    ".baz202-tick-src{display:block;font-size:11.5px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "@keyframes baz202slide{from{opacity:0;transform:translateX(26px)}to{opacity:1;transform:none}}" +
    ".baz202-tick-x{flex:none;width:30px;height:30px;border-radius:50%;border:0;background:transparent;color:inherit;cursor:pointer;font-size:15px;opacity:.75}" +
    ".baz202-tick-detail{margin:0 12px 6px;padding:12px;border-radius:14px;border:1px solid rgba(127,127,127,.35);font-size:14px;line-height:1.5}" +
    ".baz202-tick-detail .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}" +
    ".baz202-tick-detail button,.baz202-tick-detail a{padding:8px 12px;border-radius:999px;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;font:inherit;font-size:13px;cursor:pointer;text-decoration:none}" +
    /* Paramèt declutter */
    ".baz202-set-search{width:100%;box-sizing:border-box;padding:11px 14px;border-radius:12px;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;font:inherit;margin:4px 0 10px}" +
    "details.baz202-group{border:1px solid rgba(127,127,127,.28);border-radius:16px;margin:0 0 10px;overflow:hidden}" +
    "details.baz202-group>summary{list-style:none;cursor:pointer;padding:14px 16px;font-weight:750;font-size:15px;display:flex;justify-content:space-between;align-items:center}" +
    "details.baz202-group>summary::-webkit-details-marker{display:none}" +
    "details.baz202-group>summary::after{content:'›';font-size:20px;opacity:.6;transition:transform .2s}" +
    "details.baz202-group[open]>summary::after{transform:rotate(90deg)}" +
    "details.baz202-group>.group{border:0!important;margin:0!important;padding:0 14px 14px!important;box-shadow:none!important;background:transparent!important}" +
    "details.baz202-group .group-title{display:none}" +
    ".drawer-tabs .drawer-tab{font-size:13.5px}" +
    "@media (prefers-reduced-motion:reduce){.baz202-tick-text{animation:none}.baz202-ticker{transition:none}}";
  var st=document.createElement("style"); st.id="baz202-style"; st.textContent=css; document.head.appendChild(st);

  /* ---------- sliding ticker ---------- */
  var QUIZ=[
    {q:"Ki ane Ayiti te pran endepandans li?",opts:["1804","1791","1915"],a:0},
    {q:"Ki dat Fèt Drapo Ayiti?",opts:["18 me","1 janvye","18 novanm"],a:0},
    {q:"Ki soup tradisyonèl 1 janvye?",opts:["Soup joumou","Soup pwa","Bouyon"],a:0}];
  var tick={items:[],i:0,shown:0,timer:null,el:null,detail:null,paused:false,done:false};
  function chatStarted(){ var s=document.getElementById("chat-stream");
    return !!(s && s.querySelector(".msg,.message")); }
  function tickStop(){ if(tick.timer){clearInterval(tick.timer);tick.timer=null;} }
  function tickRemove(){ tickStop(); tick.done=true;
    if(tick.detail)tick.detail.remove(); if(tick.el)tick.el.remove(); tick.el=null; tick.detail=null; }
  function tickShow(){
    if(!tick.el||!tick.items.length)return;
    var it=tick.items[tick.i%tick.items.length];
    tick.el.querySelector(".baz202-tick-badge").textContent=it.badge;
    var main=tick.el.querySelector(".baz202-tick-main");
    main.innerHTML="<span class='baz202-tick-text'></span><span class='baz202-tick-src'></span>";
    main.querySelector(".baz202-tick-text").textContent=it.title;
    main.querySelector(".baz202-tick-src").textContent=it.source||"";
  }
  function tickAdvance(){
    if(tick.paused||document.hidden)return;
    if(chatStarted()){tickRemove();return;}
    tick.shown++;
    if(tick.shown>=tick.items.length){ /* one full cycle -> slide away */
      if(tick.el)tick.el.classList.add("out");
      setTimeout(tickRemove,500); tickStop(); return; }
    tick.i++; tickShow();
  }
  function tickDetail(it){
    tick.paused=true;
    if(tick.detail)tick.detail.remove();
    var d=document.createElement("section"); d.className="baz202-tick-detail";
    d.setAttribute("aria-label",it.badge);
    if(it.quiz){
      d.innerHTML="<strong>🧩 Quiz Ayiti</strong><p>"+esc(it.q)+"</p><div class='row'>"+
        it.opts.map(function(o,i){return "<button type='button' data-i='"+i+"'>"+esc(o)+"</button>";}).join("")+
        "<button type='button' data-close='1'>Fèmen</button></div><p class='baz202-quiz-fb'></p>";
      d.querySelectorAll("[data-i]").forEach(function(b){ b.onclick=function(){
        d.querySelectorAll("button").forEach(function(x){x.disabled=true;});
        var ok=Number(b.dataset.i)===it.a;
        d.querySelector(".baz202-quiz-fb").textContent=ok?"Bravo! 🎉":"Non — repons lan: "+it.opts[it.a];
        setTimeout(function(){ d.remove(); tick.detail=null; tick.paused=false; tick.i++; tick.shown++; tickShow(); },1800);
      };});
    } else {
      d.innerHTML="<strong>"+esc(it.title)+"</strong>"+
        (it.snippet?"<p>"+esc(it.snippet)+"</p>":"<p>Sous la pa bay plis detay nan rezime a.</p>")+
        "<small>"+esc([it.source,it.date].filter(Boolean).join(" · "))+"</small>"+
        "<div class='row'><button type='button' data-read='1'>🔊 Li l pou mwen</button>"+
        "<button type='button' data-deep='1'>Eksplike m kontèks la</button>"+
        (it.url?"<a href='"+esc(it.url)+"' target='_blank' rel='noopener'>Louvri sous la</a>":"")+
        "<button type='button' data-close='1'>Fèmen</button></div>";
      d.querySelector("[data-read]").onclick=function(){
        if(window.__bazReadOriginal)window.__bazReadOriginal((it.source?it.source+": ":"")+it.title+". "+(it.snippet||"")); };
      d.querySelector("[data-deep]").onclick=function(){
        tickRemove();
        if(window.submitText)window.submitText("Li nouvèl sa a pou mwen epi eksplike kontèks la fidèlman, san w pa chanje sans sous la: «"+it.title+"» ("+(it.source||"sous")+")"); };
    }
    var close=d.querySelector("[data-close]");
    if(close)close.onclick=function(){ d.remove(); tick.detail=null; tick.paused=false; };
    tick.detail=d;
    tick.el.parentNode.insertBefore(d,tick.el.nextSibling);
  }
  function tickMount(items){
    if(tick.done||chatStarted()||!items.length)return;
    return; /* deleted in 2.5.6 */
    try{ if(sessionStorage.getItem("baz202_ticker_closed")==="1")return; }catch(_){}
    var wrap=document.querySelector(".composer-wrap"); if(!wrap)return;
    tick.items=items; tick.i=0; tick.shown=0;
    var bar=document.createElement("div"); bar.className="baz202-ticker"; bar.id="baz202-ticker";
    bar.innerHTML="<span class='baz202-tick-badge'></span>"+
      "<button type='button' class='baz202-tick-main' aria-label='Louvri sa k ap pase a'></button>"+
      "<button type='button' class='baz202-tick-x' aria-label='Fèmen ticker a'>✕</button>";
    bar.querySelector(".baz202-tick-main").onclick=function(){ tickDetail(tick.items[tick.i%tick.items.length]); };
    bar.querySelector(".baz202-tick-x").onclick=function(){
      try{sessionStorage.setItem("baz202_ticker_closed","1");}catch(_){} tickRemove(); };
    ["pointerdown","focusin"].forEach(function(ev){bar.addEventListener(ev,function(){tick.paused=true;});});
    bar.addEventListener("pointerup",function(){ if(!tick.detail)tick.paused=false; });
    wrap.parentNode.insertBefore(bar,wrap);
    tick.el=bar; tickShow();
    tick.timer=setInterval(tickAdvance,6500);
  }
  function tickBoot(){
    if(chatStarted())return;
    var quiz=QUIZ[Math.floor(Math.random()*QUIZ.length)];
    var fallback=[{badge:"Quiz",title:quiz.q,source:"Tape pou w reponn",quiz:true,q:quiz.q,opts:quiz.opts,a:quiz.a}];
    var base=""; try{base=(document.getElementById("api-url-input")||{}).value||"";}catch(_){}
    var ac=("AbortController" in window)?new AbortController():null;
    var to=setTimeout(function(){ if(ac)ac.abort(); },6000);
    fetch(base+"/api/discovery",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}",
      signal:ac?ac.signal:undefined})
      .then(function(r){return r.json();})
      .then(function(d){ clearTimeout(to);
        var cards=((d&&d.cards)||[]).slice(0,5).map(function(c){
          return {badge:c.badge||(c.kind==="trending"?"Tandans":c.kind==="pouou"?"Pou ou":"Nouvèl"),
            title:c.title||"",source:[c.source,c.why||c.poukisa||""].filter(Boolean).join(" · "),
            snippet:c.snippet||c.summary||"",url:c.url||"",date:c.published_at||c.date||""};})
          .filter(function(c){return c.title;});
        tickMount(cards.length?cards.concat(fallback):fallback); })
      .catch(function(){ clearTimeout(to); tickMount(fallback); });
  }
  setTimeout(tickBoot,1200);
  var stream=document.getElementById("chat-stream");
  if(stream&&window.MutationObserver)new MutationObserver(function(){
    if(chatStarted())tickRemove(); }).observe(stream,{childList:true});

  /* ---------- Paramèt declutter: grouped collapsible + search ---------- */
  var OPEN_FIRST=/lang|vwa/i;
  function wrapGroups(){
    var host=document.getElementById("view-studio"); if(!host)return;
    host.querySelectorAll(":scope > .group:not([data-baz202])").forEach(function(g){
      g.setAttribute("data-baz202","1");
      var h=g.querySelector(".group-title,h3");
      var title=h?h.textContent.trim():"Paramèt";
      var det=document.createElement("details"); det.className="baz202-group";
      if(OPEN_FIRST.test(title)&&!host.querySelector("details.baz202-group[open]"))det.open=true;
      var sum=document.createElement("summary"); sum.textContent=title;
      det.appendChild(sum);
      host.insertBefore(det,g); det.appendChild(g);
    });
  }
  function settingsSearch(){
    var host=document.getElementById("view-studio");
    if(!host||document.getElementById("baz202-set-search"))return;
    var inp=document.createElement("input");
    inp.id="baz202-set-search"; inp.className="baz202-set-search"; inp.type="search";
    inp.placeholder="Chèche yon paramèt… (egzanp: vwa, tèm, mikwo)";
    inp.setAttribute("aria-label","Chèche yon paramèt");
    host.insertBefore(inp,host.firstChild);
    inp.addEventListener("input",function(){
      var q=inp.value.trim().toLowerCase();
      host.querySelectorAll("details.baz202-group").forEach(function(d){
        var hit=!q||d.textContent.toLowerCase().indexOf(q)>=0;
        d.style.display=hit?"":"none";
        if(q&&hit)d.open=true;
      });
    });
  }
  function declutter(){ wrapGroups(); settingsSearch(); }
  declutter();
  var drawer=document.getElementById("settings-drawer");
  if(drawer&&window.MutationObserver)new MutationObserver(function(){declutter();})
    .observe(drawer,{childList:true,subtree:true});
  /* tabs: plain names */
  var tabMap={"tab-studio":"Jeneral","tab-connectors":"Konektè","tab-embed":"Avanse"};
  Object.keys(tabMap).forEach(function(id){var b=document.getElementById(id);if(b)b.textContent=tabMap[id];});

  window.__baz202={ticker:tick,tickRemove:tickRemove,declutter:declutter};
})();

/* ================================================================
   BAZ 2.0.3 — home news carousel (thumbnails, sliding feed),
   Pale-ak-Baz block removed, free weather (Open-Meteo) + sports
   scores (ESPN) with location/league/team preferences, frosted
   unified menus. Pronunciation: Juno7=jino sèt, konpa, vent-
   liaison respelling in normalizers (bug21 vectors).
   ================================================================ */
(function baz203(){
  "use strict"; return; /* deleted in 2.5.6 — zero baz203 DOM */ if(window.__baz203) return;
  function esc(s){return String(s||"").replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
  function apiBase(){try{return (document.getElementById("api-url-input")||{}).value||"";}catch(_){return "";}}
  function ls(k,d){try{var v=localStorage.getItem(k);return v===null?d:JSON.parse(v);}catch(_){return d;}}
  function save(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(_){}}
  var css=
    /* frosted, smaller, unified menus matching chat surface */
    ".baz180-plusmenu,.baz-overflow-menu,.baz202-tick-detail,#attachment-bar{"+
    "background:color-mix(in srgb,var(--card,#16222e) 72%,transparent)!important;"+
    "backdrop-filter:blur(18px) saturate(1.5);-webkit-backdrop-filter:blur(18px) saturate(1.5);"+
    "border:1px solid rgba(255,255,255,.14)!important;border-radius:18px!important;"+
    "box-shadow:0 16px 40px rgba(0,0,0,.32)!important;color:inherit!important}"+
    ".baz180-plusmenu{max-width:min(280px,86vw)!important;padding:6px!important}"+
    ".baz180-plusmenu button,.baz-overflow-menu button{display:flex;align-items:center;gap:10px;"+
    "width:100%;padding:10px 12px;border:0;border-radius:12px;background:transparent;color:inherit;"+
    "font:inherit;font-size:14px;cursor:pointer;text-align:left}"+
    ".baz180-plusmenu button:hover,.baz-overflow-menu button:hover{background:rgba(245,158,11,.14)}"+
    ".baz203-ic{flex:none;width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.7;"+
    "stroke-linecap:round;stroke-linejoin:round;opacity:.85}"+
    /* carousel */
    "#baz202-ticker{display:none!important}"+
    ".baz203-car{margin:14px auto 4px;max-width:640px;text-align:left}"+
    ".baz203-car-head{display:flex;align-items:center;gap:8px;padding:0 4px 8px}"+
    ".baz203-car-head h3{margin:0;font-size:15px;font-weight:800}"+
    ".baz203-car-head small{opacity:.7}"+
    ".baz203-car-x{margin-left:auto;width:30px;height:30px;border-radius:50%;border:0;"+
    "background:transparent;color:inherit;cursor:pointer;opacity:.75;font-size:15px}"+
    ".baz203-track{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;"+
    "padding:2px 4px 10px;scrollbar-width:none;-webkit-overflow-scrolling:touch}"+
    ".baz203-track::-webkit-scrollbar{display:none}"+
    ".baz203-card{flex:0 0 min(78%,340px);scroll-snap-align:start;border-radius:18px;overflow:hidden;"+
    "border:1px solid rgba(255,255,255,.13);background:color-mix(in srgb,var(--card,#16222e) 78%,transparent);"+
    "backdrop-filter:blur(14px) saturate(1.4);-webkit-backdrop-filter:blur(14px) saturate(1.4);"+
    "color:inherit;font:inherit;text-align:left;cursor:pointer;padding:0}"+
    ".baz203-thumb{width:100%;height:150px;object-fit:cover;display:block;background:"+
    "linear-gradient(135deg,rgba(0,47,167,.55),rgba(210,16,52,.45))}"+
    ".baz203-noimg{height:150px;display:flex;align-items:center;justify-content:center;"+
    "font-weight:900;letter-spacing:.06em;font-size:20px;color:rgba(255,255,255,.9);"+
    "background:linear-gradient(135deg,rgba(0,47,167,.75),rgba(27,122,67,.55),rgba(210,16,52,.65))}"+
    ".baz203-body{padding:12px 14px 14px}"+
    ".baz203-badge{font-size:11px;font-weight:800;letter-spacing:.05em;padding:3px 8px;"+
    "border-radius:999px;background:rgba(245,158,11,.2)}"+
    ".baz203-title{display:block;margin-top:8px;font-size:15.5px;font-weight:750;line-height:1.35;"+
    "display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}"+
    ".baz203-src{display:block;margin-top:6px;font-size:12px;opacity:.72;white-space:nowrap;"+
    "overflow:hidden;text-overflow:ellipsis}"+
    ".baz203-dots{display:flex;gap:6px;justify-content:center;padding:2px}"+
    ".baz203-dots i{width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.25}"+
    ".baz203-dots i.on{opacity:.9;width:18px;border-radius:99px}"+
    ".baz203-detail{margin:8px 4px;padding:14px;border-radius:16px;font-size:14px;line-height:1.55;"+
    "border:1px solid rgba(255,255,255,.13);background:color-mix(in srgb,var(--card,#16222e) 78%,transparent);"+
    "backdrop-filter:blur(14px)}"+
    ".baz203-detail .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}"+
    ".baz203-detail button,.baz203-detail a{padding:8px 12px;border-radius:999px;"+
    "border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;font:inherit;"+
    "font-size:13px;cursor:pointer;text-decoration:none}"+
    "body.baz192-chatting .baz203-car{display:none!important}"+
    "@media (prefers-reduced-motion:reduce){.baz203-track{scroll-behavior:auto}}";
  var st=document.createElement("style"); st.id="baz203-style"; st.textContent=css;
  document.head.appendChild(st);

  /* remove redundant Pale ak Baz suggestion (composer B is that) */
  function dropPale(){
    document.querySelectorAll(".baz190-suggest-item").forEach(function(b){
      if(/Pale ak mwen/i.test(b.textContent)) b.remove(); });
  }
  /* plain unified icons in + menu (no emoji) */
  var ICONS={
    photo:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.6"/><path d="M21 15l-5-5-9 9"/>',
    doc:'<path d="M6 2h8l4 4v16H6z"/><path d="M14 2v4h4"/>',
    audio:'<path d="M12 3v10"/><path d="M8 7v6M16 7v6M4 10v2M20 10v2"/>',
    link:'<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 1 0-6-6l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 1 0 6 6L12.5 17.5"/>',
    research:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'};
  function plainIcons(){
    document.querySelectorAll(".baz180-plusmenu button[data-a]").forEach(function(b){
      if(b.dataset.baz203) return; b.dataset.baz203="1";
      var label=b.textContent.replace(/^[^\p{L}]+/u,"").trim();
      b.innerHTML='<svg class="baz203-ic" viewBox="0 0 24 24" aria-hidden="true">'+
        (ICONS[b.dataset.a]||ICONS.doc)+"</svg><span></span>";
      b.querySelector("span").textContent=label;
    });
  }

  /* ---------- carousel ---------- */
  var car={el:null,track:null,items:[],timer:null,paused:false,done:false};
  function chatStarted(){var s=document.getElementById("chat-stream");
    return !!(s&&s.querySelector(".msg,.message"));}
  function carRemove(){ if(car.timer)clearInterval(car.timer); car.timer=null; car.done=true;
    if(car.el)car.el.remove(); car.el=null; }
  function detail(it){
    car.paused=true;
    var old=car.el.querySelector(".baz203-detail"); if(old)old.remove();
    var d=document.createElement("section"); d.className="baz203-detail";
    d.innerHTML="<strong>"+esc(it.title)+"</strong>"+
      (it.snippet?"<p>"+esc(it.snippet)+"</p>":"")+
      "<small>"+esc([it.source,it.date].filter(Boolean).join(" · "))+"</small>"+
      "<div class='row'><button type='button' data-r='1'>Li l pou mwen</button>"+
      "<button type='button' data-d='1'>Eksplike kontèks la</button>"+
      (it.url?"<a href='"+esc(it.url)+"' target='_blank' rel='noopener'>Louvri sous la</a>":"")+
      "<button type='button' data-c='1'>Fèmen</button></div>";
    d.querySelector("[data-r]").onclick=function(){
      if(window.__bazReadOriginal)window.__bazReadOriginal((it.source?it.source+": ":"")+it.title+". "+(it.snippet||""));};
    d.querySelector("[data-d]").onclick=function(){ carRemove();
      if(window.submitText)window.submitText("Li nouvèl sa a pou mwen epi eksplike kontèks la fidèlman: «"+it.title+"» ("+(it.source||"sous")+")");};
    d.querySelector("[data-c]").onclick=function(){ d.remove(); car.paused=false; };
    car.el.appendChild(d);
  }
  function mount(items){
    if(car.done||chatStarted()||!items.length)return;
    try{ if(sessionStorage.getItem("baz203_car_closed")==="1")return; }catch(_){}
    var home=document.getElementById("baz190-home");
    var host=home||document.getElementById("chat-stream"); if(!host)return;
    car.items=items;
    var sec=document.createElement("section"); sec.className="baz203-car"; sec.id="baz203-car";
    sec.setAttribute("aria-label","Nouvèl k ap pase");
    sec.innerHTML="<div class='baz203-car-head'><h3>Nouvèl k ap pase</h3>"+
      "<small>glise oswa tann li glise</small>"+
      "<button type='button' class='baz203-car-x' aria-label='Fèmen nouvèl yo'>✕</button></div>"+
      "<div class='baz203-track'></div><div class='baz203-dots'></div>";
    var track=sec.querySelector(".baz203-track"), dots=sec.querySelector(".baz203-dots");
    items.forEach(function(it,i){
      var c=document.createElement("button"); c.type="button"; c.className="baz203-card";
      c.innerHTML=(it.image?"<img class='baz203-thumb' loading='lazy' alt='' src='"+esc(it.image)+"'>"
                            :"<span class='baz203-noimg'>BAZ</span>")+
        "<span class='baz203-body'><span class='baz203-badge'>"+esc(it.badge||"Nouvèl")+"</span>"+
        "<span class='baz203-title'></span><span class='baz203-src'></span></span>";
      var img=c.querySelector("img");
      if(img)img.onerror=function(){ var s=document.createElement("span");
        s.className="baz203-noimg"; s.textContent="BAZ"; img.replaceWith(s); };
      c.querySelector(".baz203-title").textContent=it.title;
      c.querySelector(".baz203-src").textContent=[it.source,it.date].filter(Boolean).join(" · ");
      c.onclick=function(){ detail(it); };
      track.appendChild(c);
      var dot=document.createElement("i"); if(i===0)dot.className="on"; dots.appendChild(dot);
    });
    sec.querySelector(".baz203-car-x").onclick=function(){
      try{sessionStorage.setItem("baz203_car_closed","1");}catch(_){} carRemove(); };
    ["pointerdown","touchstart","focusin"].forEach(function(ev){
      sec.addEventListener(ev,function(){car.paused=true;},{passive:true});});
    sec.addEventListener("pointerup",function(){
      setTimeout(function(){ if(!sec.querySelector(".baz203-detail"))car.paused=false; },4000);});
    track.addEventListener("scroll",function(){
      var w=track.children[0]?track.children[0].offsetWidth+12:300;
      var idx=Math.round(track.scrollLeft/w);
      dots.querySelectorAll("i").forEach(function(d,i){d.className=i===idx?"on":"";});
    },{passive:true});
    host.appendChild(sec); car.el=sec; car.track=track;
    car.timer=setInterval(function(){
      if(car.paused||document.hidden||!car.track)return;
      if(chatStarted()){carRemove();return;}
      var w=car.track.children[0]?car.track.children[0].offsetWidth+12:300;
      var max=car.track.scrollWidth-car.track.clientWidth-4;
      car.track.scrollTo({left:car.track.scrollLeft>=max?0:car.track.scrollLeft+w,behavior:"smooth"});
    },5000);
  }
  function boot(){
    dropPale(); plainIcons();
    if(chatStarted())return;
    var leagues=ls("baz_sports_leagues",["foutbòl Ayiti / Grenadye","Premier League","NBA"]);
    var teams=String(ls("baz_sports_teams","")).split(",").map(function(s){return s.trim();}).filter(Boolean);
    var city=ls("baz_weather_city","");
    if(!city){try{var _st=JSON.parse(localStorage.getItem("baz_setup")||"{}");city=_st.city||"";}catch(_){}}
    var _coords=null;try{var _sv=JSON.parse(sessionStorage.getItem("baz_session_coords")||"null");
      if(_sv&&isFinite(_sv.lat)&&isFinite(_sv.lon)&&!(_sv.lat===0&&_sv.lon===0))_coords=_sv;}catch(_){}
    var post=function(path,body){return fetch(apiBase()+path,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify(body||{})})
      .then(function(r){return r.json();}).catch(function(){return null;});};
    Promise.all([post("/api/discovery",{}),
                 post("/api/weather",{city:city,lat:_coords?_coords.lat:null,lon:_coords?_coords.lon:null}),
                 post("/api/sports",{leagues:leagues,teams:teams})])
    .then(function(res){
      var items=[];
      var w=res[1];
      if(w&&w.current&&w.spoken)items.push({badge:"Meteyo",title:w.place+" — "+(w.current?w.current.condition:"")+
        " "+Math.round(w.current?w.current.temp_c:0)+"°C",source:"Open-Meteo",
        snippet:w.spoken,url:w.url,image:""});
      var sp=res[2];
      if(sp&&sp.games&&sp.games[0]){var g=sp.games[0];
        items.push({badge:"Espò",title:g.title,source:"ESPN · "+g.league,
          snippet:sp.spoken,url:g.url,image:g.image||""});}
      var cards=((res[0]&&res[0].cards)||[]).slice(0,9).map(function(c){
        return {badge:c.badge||(c.kind==="trending"?"Tandans":c.kind==="pouou"?"Pou ou":"Nouvèl"),
          title:c.title||"",source:c.source||"",snippet:c.snippet||c.summary||"",
          url:c.url||"",date:c.published_at||c.date||"",image:c.image||""};})
        .filter(function(c){return c.title;});
      mount(items.concat(cards));
    }).catch(function(){});
  }

  /* ---------- Paramèt: meteyo + espò preferences ---------- */
  var LEAGUES=["foutbòl Ayiti / Grenadye","Koup di Monn","Premier League","La Liga","Ligue 1",
    "MLS","Champions League","NBA","NFL","MLB","NHL","WNBA"];
  function prefsSettings(){
    var host=document.getElementById("view-studio");
    if(!host||document.getElementById("baz203-prefs"))return;
    var chosen=ls("baz_sports_leagues",["foutbòl Ayiti / Grenadye","Premier League","NBA"]);
    var g=document.createElement("div"); g.className="group settings-card"; g.id="baz203-prefs";
    g.innerHTML="<h3 class='group-title'>Meteyo &amp; Espò</h3>"+
      "<label>Vil meteyo <input id='baz203-city' type='text' placeholder='Egzanp: Port St. Lucie, Pòtoprens, Okap'></label>"+
      "<p><small>Lig ou vle swiv (eskò ESPN, gratis):</small></p>"+
      LEAGUES.map(function(l){return "<label style='display:inline-block;margin:3px 10px 3px 0'>"+
        "<input type='checkbox' class='baz203-league' value='"+esc(l)+"'"+
        (chosen.indexOf(l)>=0?" checked":"")+"> "+esc(l)+"</label>";}).join("")+
      "<label style='display:block;margin-top:8px'>Ekip ou yo (separe ak vigil) "+
      "<input id='baz203-teams' type='text' placeholder='Egzanp: Haiti, Miami Heat, Inter Miami'></label>"+
      "<button type='button' id='baz203-save' class='action-chip'>Sove meteyo &amp; espò</button>"+
      "<p><small id='baz203-status'></small></p>";
    host.appendChild(g);
    g.querySelector("#baz203-city").value=ls("baz_weather_city","");
    g.querySelector("#baz203-teams").value=ls("baz_sports_teams","");
    g.querySelector("#baz203-save").onclick=function(){
      save("baz_weather_city",g.querySelector("#baz203-city").value.trim());
      save("baz_sports_teams",g.querySelector("#baz203-teams").value.trim());
      save("baz_sports_leagues",Array.prototype.map.call(
        g.querySelectorAll(".baz203-league:checked"),function(x){return x.value;}));
      g.querySelector("#baz203-status").textContent="Sove ✓ — carousel la ap swiv chwa w yo.";
    };
  }
  setTimeout(boot,900);
  var tries=0; var iv=setInterval(function(){ dropPale(); plainIcons(); prefsSettings();
    if(++tries>20)clearInterval(iv); },700);
  var stream=document.getElementById("chat-stream");
  if(stream&&window.MutationObserver)new MutationObserver(function(){
    dropPale(); if(chatStarted())carRemove(); }).observe(stream,{childList:true,subtree:true});
  window.__baz203={carousel:car,carRemove:carRemove,prefsSettings:prefsSettings};
})();

/* ===== BAZ 2.0.6 speaker profile + context relevance gate =====
   On-device ONLY, consent-gated, deletable. No audio/template ever
   leaves the phone (no cloud biometric upload). Honest limits: this is
   a lightweight mel+pitch template, NOT security-grade speaker ID;
   Android native STT gives JS no PCM, so similarity applies to the
   recording path, while echo/relevance gating applies everywhere.
   A clear question/instruction or "Hey Baz" command is NEVER blocked. */
(function baz204Speaker() {
  "use strict"; if (window.__baz204Speaker) return;
  var KEY = "baz_speaker_profile", GATE = "baz_speaker_gate";
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) { return null; } }
  function gateOn() { try { return localStorage.getItem(GATE) === "1" && !!load(); } catch (_) { return false; } }

  function fft(re, im) {
    var n = re.length, j = 0, i, k, len, ang, wr, wi, tr, ti;
    for (i = 1; i < n; i++) { var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { tr = re[i]; re[i] = re[j]; re[j] = tr; ti = im[i]; im[i] = im[j]; im[j] = ti; } }
    for (len = 2; len <= n; len <<= 1) {
      ang = -2 * Math.PI / len;
      for (i = 0; i < n; i += len) for (k = 0; k < len / 2; k++) {
        wr = Math.cos(ang * k); wi = Math.sin(ang * k);
        var a = i + k, b = i + k + len / 2;
        tr = re[b] * wr - im[b] * wi; ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } }
  }
  // Mel-band log-energy embedding + median pitch from raw PCM.
  window.__bazVoiceFeatures = function (samples, sr) {
    if (!samples || samples.length < sr * 0.4) return null;
    var N = 2048, bands = 16, acc = new Array(bands).fill(0), frames = 0, pitches = [];
    var mel = function (f) { return 2595 * Math.log10(1 + f / 700); };
    var inv = function (m) { return 700 * (Math.pow(10, m / 2595) - 1); };
    var lo = mel(250), hi = mel(Math.min(3800, sr / 2));
    var edges = []; for (var e = 0; e <= bands + 1; e++) edges.push(inv(lo + (hi - lo) * e / (bands + 1)));
    for (var off = 0; off + N <= samples.length; off += N / 2) {
      var re = new Float64Array(N), im = new Float64Array(N), energy = 0;
      for (var i = 0; i < N; i++) { var v = samples[off + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
        re[i] = v; energy += v * v; }
      if (Math.sqrt(energy / N) < 0.008) continue; // silence frame
      fft(re, im); frames++;
      for (var b = 0; b < bands; b++) {
        var f0 = Math.max(1, Math.floor(edges[b] * N / sr)), f1 = Math.min(N / 2, Math.ceil(edges[b + 2] * N / sr)), s = 0;
        for (var f = f0; f < f1; f++) s += re[f] * re[f] + im[f] * im[f];
        acc[b] += Math.log(s / Math.max(1, f1 - f0) + 1e-9); }
      if (frames % 4 === 0) { // pitch by autocorrelation, 70-350Hz
        var best = 0, bl = 0;
        for (var lag = Math.floor(sr / 350); lag <= Math.floor(sr / 70); lag++) {
          var c = 0; for (var t = 0; t < 1024; t++) c += samples[off + t] * samples[off + t + lag];
          if (c > best) { best = c; bl = lag; } }
        if (bl && best > 0.02) pitches.push(sr / bl); }
    }
    if (!frames) return null;
    var emb = acc.map(function (v) { return v / frames; });
    var mean = emb.reduce(function (a, v) { return a + v; }, 0) / bands;
    emb = emb.map(function (v) { return v - mean; });
    var norm = Math.sqrt(emb.reduce(function (a, v) { return a + v * v; }, 0)) || 1;
    emb = emb.map(function (v) { return +(v / norm).toFixed(4); });
    pitches.sort(function (a, b) { return a - b; });
    return { emb: emb, pitch: pitches.length ? Math.round(pitches[Math.floor(pitches.length / 2)]) : 0, frames: frames };
  };
  window.__bazSpeakerSim = function (samples, sr) {
    var prof = load(); if (!prof || !gateOn()) return null;
    var f = window.__bazVoiceFeatures(samples, sr); if (!f) return null;
    var dot = 0; for (var i = 0; i < Math.min(f.emb.length, prof.emb.length); i++) dot += f.emb[i] * prof.emb[i];
    var sim = dot; // cosine, embeddings are unit-norm
    if (prof.pitch && f.pitch) sim -= Math.min(0.25, Math.abs(Math.log2(f.pitch / prof.pitch)) * 0.18);
    sim = Math.max(0, Math.min(1, sim));
    window.__bazMicDiag = window.__bazMicDiag || {};
    window.__bazMicDiag.speakerSim = +sim.toFixed(2);
    console.log("BAZ_SPEAKER sim=" + sim.toFixed(2) + " pitch=" + f.pitch + "/" + prof.pitch);
    return sim;
  };

  var INSTRUCT = /\b(hey baz|ok baz|bonjou baz|kontinye|reprann|kanpe|stop|ase|kisa|kijan|poukisa|konbyen|ki lè|ki kote|ki moun|eske|ban m|di m|eksplike|li |louvri|fèmen|mete|chèche|rechèch|nouvèl|meteyo|eskò|match|tradui|ekri|rele|voye|what|why|how|when|where|who|open|close|play|tell me|pourquoi|comment|combien)\b|\?\s*$/i;
  function words(t) { return String(t || "").toLowerCase().replace(/[^a-zà-ÿ0-9 ]/gi, " ").split(/\s+/).filter(function (w) { return w.length > 2; }); }
  // Ignore = echo of BAZ's own reading, or unrelated background fragment
  // with no instruction/question while reading was interrupted.
  window.__bazRelevanceGate = function (text, speakerSim) {
    var t = String(text || "").trim(); if (!t) return { ignore: true, reason: "empty" };
    if (INSTRUCT.test(t)) return { ignore: false, reason: "instruction" };
    var st = window.__bazPlaybackState && window.__bazPlaybackState();
    if (st && st.sentence) {
      var said = words(t), cur = {};
      words(st.sentence).forEach(function (w) { cur[w] = 1; });
      var hit = said.filter(function (w) { return cur[w]; }).length;
      if (said.length >= 3 && hit / said.length >= 0.5) return { ignore: true, reason: "tts-echo" };
    }
    if (typeof speakerSim === "number" && speakerSim < 0.5)
      return { ignore: true, reason: "not-profile-voice sim=" + speakerSim.toFixed(2) };
    if (st && st.paused && words(t).length >= 2)
      return { ignore: true, reason: "unrelated-background" };
    return { ignore: false, reason: "relevant" };
  };

  function recordOnce(ms) {
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true,
      noiseSuppression: true, autoGainControl: true, channelCount: 1 } }).then(function (stream) {
      return new Promise(function (resolve, reject) {
        var ctx = new (window.AudioContext || window.webkitAudioContext)();
        var src = ctx.createMediaStreamSource(stream);
        var proc = ctx.createScriptProcessor(4096, 1, 1), chunks = [];
        proc.onaudioprocess = function (e) { chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
        src.connect(proc); proc.connect(ctx.destination);
        setTimeout(function () {
          try { proc.disconnect(); stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
          var total = chunks.reduce(function (a, c) { return a + c.length; }, 0);
          var merged = new Float32Array(total), o = 0;
          chunks.forEach(function (c) { merged.set(c, o); o += c.length; });
          var sr = ctx.sampleRate; ctx.close().catch(function () {});
          resolve({ samples: merged, sr: sr });
        }, ms);
      });
    });
  }
  function settings() {
    var host = document.getElementById("view-studio");
    if (!host || document.getElementById("baz204-speaker")) return;
    var prof = load(), d = document.createElement("div");
    d.id = "baz204-speaker"; d.className = "group settings-card";
    d.innerHTML = "<h3>Vwa mwen — pwofil sou aparèy la</h3>" +
      "<p><small>BAZ aprann vwa w pou l distenge w ak bri/background. Tout rete <b>sou telefòn ou</b>: " +
      "pa gen odyo ni modèl ki voye nan cloud. Se pa sekirite/byometrik fò — se yon filtè pratik. " +
      "Kesyon/enstriksyon klè pa janm bloke.</small></p>" +
      "<label><input type='checkbox' id='baz204-consent'> Mwen dakò BAZ kreye pwofil vwa mwen sou aparèy la</label><br>" +
      "<label><input type='checkbox' id='baz204-gate'" + (gateOn() ? " checked" : "") +
      "> Itilize pwofil la pou inyore bri ki pa vwa mwen</label><br>" +
      "<button type='button' id='baz204-enroll'>Antrene vwa mwen (3 fraz)</button> " +
      "<button type='button' id='baz204-delete'>Efase pwofil la</button>" +
      "<p><small id='baz204-status'>" + (prof ? "Pwofil sove sou aparèy la (" + prof.samples + " echantiyon, pitch ~" + prof.pitch + "Hz)." : "Pa gen pwofil ankò.") + "</small></p>";
    host.appendChild(d);
    var status = d.querySelector("#baz204-status");
    d.querySelector("#baz204-gate").addEventListener("change", function (e) {
      try { localStorage.setItem(GATE, e.target.checked ? "1" : "0"); } catch (_) {} });
    d.querySelector("#baz204-delete").addEventListener("click", function () {
      try { localStorage.removeItem(KEY); localStorage.setItem(GATE, "0"); } catch (_) {}
      d.querySelector("#baz204-gate").checked = false;
      status.textContent = "Pwofil efase ✓ — anyen pa rete."; });
    d.querySelector("#baz204-enroll").addEventListener("click", function () {
      if (!d.querySelector("#baz204-consent").checked) {
        status.textContent = "Koche konsantman an anvan, tanpri."; return; }
      var phrases = ["Hey Baz, pale ak Baz ou, m ap tandew.",
                     "Ki nouvèl sou Ayiti jodi a, eksplike m kontèks la.",
                     "Kontinye li kote w te ye a, mèsi anpil."];
      var feats = [], i = 0;
      function next() {
        if (i >= phrases.length) {
          var emb = feats[0].emb.map(function (_, k) {
            return feats.reduce(function (a, f) { return a + f.emb[k]; }, 0) / feats.length; });
          var norm = Math.sqrt(emb.reduce(function (a, v) { return a + v * v; }, 0)) || 1;
          var pitch = Math.round(feats.reduce(function (a, f) { return a + f.pitch; }, 0) / feats.length);
          try { localStorage.setItem(KEY, JSON.stringify({ v: 1, samples: feats.length,
            emb: emb.map(function (v) { return +(v / norm).toFixed(4); }), pitch: pitch,
            created: new Date().toISOString() }));
            localStorage.setItem(GATE, "1"); } catch (_) {}
          d.querySelector("#baz204-gate").checked = true;
          status.textContent = "Pwofil sove sou aparèy la ✓ (" + feats.length + " echantiyon). Ou ka efase l nenpòt lè.";
          return; }
        status.textContent = "Fraz " + (i + 1) + "/3 — li byen fò: «" + phrases[i] + "»";
        recordOnce(4000).then(function (r) {
          var f = window.__bazVoiceFeatures(r.samples, r.sr);
          if (!f) { status.textContent = "M pa tande ase — eseye ankò pi pre / pi fò."; return; }
          feats.push(f); i++; next();
        }).catch(function () { status.textContent = "Mikwo bloke — aktive pèmisyon an."; });
      }
      next();
    });
  }
  var btn = document.getElementById("settings-btn");
  if (btn) btn.addEventListener("click", function () { setTimeout(settings, 120); });
  setTimeout(settings, 1500);
  window.__baz204Speaker = { settings: settings, hasProfile: function () { return !!load(); } };
})();

/* ===== BAZ 2.0.6 Correct & Save Phrase (STT blueprint) =====
   Misheard phrase -> corrected Kreyòl, saved on-device only
   (baz_stt_corrections_user), applied by decryptKreyolTranscript on
   every future transcript. Export shares the shared-JSON shape. */
(function () {
  function build() {
    var host = document.querySelector("#settings-panel, .settings-panel, #paramet-panel") || document.body;
    if (!host || document.getElementById("baz205-correct-save")) return;
    var d = document.createElement("div");
    d.id = "baz205-correct-save"; d.className = "group settings-card";
    d.innerHTML = "<h3>Korije &amp; Sove Fraz — aprann vwa w</h3>" +
      "<p>Si BAZ mal tande yon fraz, ekri sa l te tande a ak sa w te vle di a. L ap sonje l sou aparèy la sèlman.</p>" +
      "<input id='baz205-wrong' placeholder='Sa BAZ te tande (ex: map pale)' style='width:100%;margin:4px 0'>" +
      "<input id='baz205-right' placeholder='Sa w te vle di (ex: m ap pale)' style='width:100%;margin:4px 0'>" +
      "<button type='button' id='baz205-save'>Korije &amp; Sove</button> " +
      "<button type='button' id='baz205-export'>Ekspòte JSON</button>" +
      "<div id='baz205-list'></div>";
    host.appendChild(d);
    function render() {
      var map = {}; try { map = JSON.parse(localStorage.getItem("baz_stt_corrections_user") || "{}"); } catch (_) {}
      var el = document.getElementById("baz205-list");
      el.innerHTML = Object.keys(map).map(function (k) {
        return "<div>" + k.replace(/</g, "&lt;") + " → " + String(map[k]).replace(/</g, "&lt;") +
          " <button type='button' data-del='" + k.replace(/'/g, "") + "'>Efase</button></div>";
      }).join("") || "<p>Pa gen fraz sove ankò.</p>";
      el.querySelectorAll("[data-del]").forEach(function (b) { b.onclick = function () {
        var m = {}; try { m = JSON.parse(localStorage.getItem("baz_stt_corrections_user") || "{}"); } catch (_) {}
        delete m[b.getAttribute("data-del")];
        localStorage.setItem("baz_stt_corrections_user", JSON.stringify(m)); render(); }; });
    }
    document.getElementById("baz205-save").onclick = function () {
      var w = document.getElementById("baz205-wrong").value.trim().toLowerCase();
      var r = document.getElementById("baz205-right").value.trim();
      if (!w || !r) return;
      var m = {}; try { m = JSON.parse(localStorage.getItem("baz_stt_corrections_user") || "{}"); } catch (_) {}
      m[w] = r; localStorage.setItem("baz_stt_corrections_user", JSON.stringify(m));
      document.getElementById("baz205-wrong").value = ""; document.getElementById("baz205-right").value = "";
      render();
    };
    document.getElementById("baz205-export").onclick = function () {
      var m = {}; try { m = JSON.parse(localStorage.getItem("baz_stt_corrections_user") || "{}"); } catch (_) {}
      var blob = new Blob([JSON.stringify({ version: "1.0.0", corrections: m }, null, 2)], { type: "application/json" });
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = "kreyol_stt_corrections.json"; a.click();
    };
    render();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();

/* ===== BAZ 2.0.6 SINGLE MASTER: frosted, preview, speed, learn, setup ===== */
(function baz206(){"use strict"; if(window.__baz206)return; window.__baz206={};
 var css=".baz180-plusmenu,.baz-overflow-menu,.baz202-tick-detail,#attachment-bar,#settings-drawer,.baz203-detail{"+
 "background:color-mix(in srgb,var(--card,#16222e) 94%,transparent)!important;backdrop-filter:blur(22px) saturate(1.6)!important}"+
 "@media (prefers-reduced-transparency:reduce){.baz180-plusmenu,.baz-overflow-menu,#settings-drawer{background:var(--card,#16222e)!important;backdrop-filter:none!important}}"+
 ".baz206-wave{display:flex;gap:3px;align-items:center;height:22px}.baz206-wave i{width:3px;background:currentColor;border-radius:2px;animation:baz206w .7s ease-in-out infinite alternate}"+
 "@keyframes baz206w{from{height:5px}to{height:20px}} .baz206-foreign{border-bottom:1px dotted #f59e0b;cursor:pointer}.baz206-foreign sup{color:#f59e0b}";
 var st=document.createElement("style");st.textContent=css;document.head.appendChild(st);
 function ls(k,d){try{var v=localStorage.getItem(k);return v===null?d:JSON.parse(v)}catch(_){return d}}
 function save(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(_){}}
 // Speed instrumentation p50/p95 (stage timings already in baz_stt_timings)
 window.__baz206.speed=function(){var t=ls("baz_stt_timings",[]).map(function(x){return x.final_ms}).filter(Number.isFinite).sort(function(a,b){return a-b});
  if(!t.length)return{count:0};var q=function(p){return t[Math.min(t.length-1,Math.floor(p*t.length))]};return{count:t.length,p50:q(.5),p95:q(.95)}};
 // Transcript preview setting default ON; composer holds editable text, send submits.
 if(localStorage.getItem("baz_preview_transcript")===null)save("baz_preview_transcript",true);
 window.__baz206.preview=function(text){var c=document.querySelector("textarea,input[type=text]");if(c&&ls("baz_preview_transcript",true)){c.value=text;c.focus();return true}return false};
 // Foreign-word learn card + opinion label helpers
 window.__baz206.learn=function(word,lang,meaning){var v=ls("baz_vocab",[]);v.push({word:word,lang:lang,meaning:meaning,at:Date.now(),due:Date.now()+864e5});save("baz_vocab",v);return v.length};
 window.__baz206.opinion="ENTÈPRETASYON: Sa se entèpretasyon mwen, se pa definisyon ofisyèl/popilè. Èske sa fè sans pou ou?";
 // Voice-guided setup state (language/personality/region/interests/teams), skippable
 window.__baz206.setup=function(p){var s=Object.assign(ls("baz_setup",{}),p||{});save("baz_setup",s);return s};
 // Settings panel additions
 function render(){var host=document.getElementById("view-studio");if(!host||document.getElementById("baz206-set"))return;
  var d=document.createElement("div");d.id="baz206-set";d.className="group settings-card";var sp=window.__baz206.speed();
  d.innerHTML="<h3>BAZ __BAZ_VERSION__</h3><p><small>Vitès pale: "+(sp.count?("p50 "+sp.p50+"ms · p95 "+sp.p95+"ms ("+sp.count+" mezi)"):"pokò gen mezi")+"</small></p>"+
  "<label><input type='checkbox' id='baz206-preview' "+(ls("baz_preview_transcript",true)?"checked":"")+"> Toujou montre transkripsyon anvan voye</label>"+
  "<p><small>Aprann: "+ls("baz_vocab",[]).length+" mo sove · Sous ofisyèl/gazèt nan entegrasyon yo · Kat lokal: OpenStreetMap</small></p>"+
  "<button type='button' id='baz206-setup'>Konfigirasyon gide (lang/rejyon/enterè)</button>";
  host.appendChild(d);
  d.querySelector("#baz206-preview").onchange=function(e){save("baz_preview_transcript",e.target.checked)};
  d.querySelector("#baz206-setup").onclick=function(){var lang=prompt("Lang: ht/fr/es/en","ht");if(!lang)return;
   var region=prompt("Rejyon/dyaspora (Ayiti, Miami, New York, Montreal, Paris...)","Ayiti")||"Ayiti";
   window.__baz206.setup({lang:lang,region:region,done:true});alert("Sove: "+lang+" · "+region)};}
 var b=document.getElementById("settings-btn");if(b)b.addEventListener("click",function(){setTimeout(render,90)});
})();

/* ===== BAZ 2.5.5 FIX SPEC (MARKINGS): PANELS, SLIM PARAMÈT, CAROUSELS, QUIZ, SPORTS, WEATHER, POU OU ===== */
(function baz253(){"use strict";if(window.__baz253)return;window.__baz253={};
var APP_VER=(function(){try{return(window.AndroidSystem&&window.AndroidSystem.getBundleVersion&&window.AndroidSystem.getBundleVersion())||"__BAZ_VERSION__"}catch(_){return"__BAZ_VERSION__"}})();
/* ===== 6. PRONUNCIATION LEXICON: CEP/BRH/PNH/Me/Dr/Mgr/St + strip [1]/[6] citations ===== */
window.__bazPrepPronounce = function(input){
  var t = String(input || "");
  if (!t) return "";
  // Fix common Kreyòl typos before reading
  t = t.replace(/Kons[eè]y\s+Electoral\s+P[eè]manan/gi, "Konsèy Elektoral Pwovizwa");
  t = t.replace(/K[oò]\s+Epektoral\s+Pwovizwa/gi, "Konsèy Elektoral Pwovizwa");
  // Strip citation markers [1], [2], [6], [1,2] so NEVER spoken
  t = t.replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, "");
  // Titles in Kreyòl/French flow
  t = t.replace(/\bMe\.?\s+(?=[A-ZÀÈÉÒ])/g, "Mèt ");
  t = t.replace(/\bDr\.?\s+(?=[A-ZÀÈÉÒ])/g, "Doktè ");
  t = t.replace(/\bMgr\.?\s+(?=[A-ZÀÈÉÒ])/g, "Monseyè ");
  t = t.replace(/\bSt\.?\s+(?=[A-ZÀÈÉÒ])/g, "Sen ");
  // CEP: first use expanded, subsequent French-style letters (se-e-pe)
  var cepSeen = false;
  t = t.replace(/\bCEP\b/g, function(){
    if (!cepSeen) { cepSeen = true; return "Konsèy Elektoral Pwovizwa"; }
    return "se-e-pe";
  });
  // Haitian institutional acronyms (French letter pronunciation)
  var ACRO = {
    BRH: "be-èr-ach", PNH: "pe-èn-ach", MSPP: "èm-ès-pe-pe",
    DGI: "de-je-i", ONI: "o-èn-i", EDH: "e-de-ach",
    MENFP: "èm-e-èn-èf-pe", OAVCT: "o-a-ve-se-te", APN: "a-pe-èn"
  };
  Object.keys(ACRO).forEach(function(k){
    t = t.replace(new RegExp("\\b" + k + "\\b", "g"), ACRO[k]);
  });
  // Clean raw sigils/brackets
  t = t.replace(/[*_#`~<>]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return t;
};
var KREYOL_MONTHS = ["janvye","fevriye","mas","avril","me","jen","jiyè","out","septanm","oktòb","novanm","desanm"];
function fmtKreyolDate(raw){
  if (!raw) return "";
  var d = new Date(raw);
  if (isNaN(d.getTime())) return String(raw).slice(0, 16);
  var h = d.getHours(), ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  var mm = String(d.getMinutes()).padStart(2, "0");
  return d.getDate() + " " + KREYOL_MONTHS[d.getMonth()] + " " + d.getFullYear() + ", " + h + ":" + mm + " " + ampm;
}
function recordCrash(kind, msg, stack){
  try {
    var list = JSON.parse(localStorage.getItem("baz_crash_log_v1") || "[]");
    list.unshift({ at: new Date().toISOString(), kind: kind, version: APP_VER, screen: (typeof activeNavKey !== "undefined" ? activeNavKey : "home"), msg: String(msg || "").slice(0, 300), stack: String(stack || "").slice(0, 500) });
    localStorage.setItem("baz_crash_log_v1", JSON.stringify(list.slice(0, 20)));
  } catch (_) {}
}
window.addEventListener("error", function(e){ recordCrash("js-error", e.message, e.error && e.error.stack); });
window.addEventListener("unhandledrejection", function(e){ recordCrash("promise", e.reason && (e.reason.message || e.reason), e.reason && e.reason.stack); });
var apiBase=(typeof API_BASE==="string"&&API_BASE)?API_BASE:"https://kreyol-hybrid-ai.fjtrealestate.workers.dev";
var ICO={
  home:'<svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
  search:'<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  spark:'<svg viewBox="0 0 24 24"><path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/></svg>',
  book:'<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16"/></svg>',
  sliders:'<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  news:'<svg viewBox="0 0 24 24"><path d="M4 5h14v14H6a2 2 0 0 1-2-2z"/><path d="M18 8h2v9a2 2 0 0 1-2 2"/><path d="M8 9h6M8 13h6M8 16h4"/></svg>',
  video:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="14" height="12" rx="2"/><path d="M17 10l4-2.5v9L17 14z"/></svg>',
  img:'<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>',
  sound:'<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/></svg>',
  task:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l2.8 2.8L16 9.5"/></svg>',
  star:'<svg viewBox="0 0 24 24"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>',
  copy:'<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  share:'<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.3 10.7l7.4-4.4M8.3 13.3l7.4 4.4"/></svg>',
  up:'<svg viewBox="0 0 24 24"><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.3a2 2 0 0 0 2-1.7l1.4-9A2 2 0 0 0 19.7 9H14z"/></svg>',
  down:'<svg viewBox="0 0 24 24"><path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"/><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.7a2 2 0 0 0-2 1.7l-1.4 9A2 2 0 0 0 4.3 15H10z"/></svg>',
  dots:'<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/></svg>',
  folder:'<svg viewBox="0 0 24 24"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H10l2 2.5h7.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/></svg>',
  help:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.8-2.5 2-2.5 3.5"/><circle cx="12" cy="17" r=".6"/></svg>',
  sun:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  globe:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></svg>',
  mic:'<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/></svg>',
  user:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>',
  wifi:'<svg viewBox="0 0 24 24"><path d="M5 12.5a11 11 0 0 1 14 0M8.5 16a6 6 0 0 1 7 0M12 19.5h.01M2 9a15.5 15.5 0 0 1 20 0"/></svg>',
  trash:'<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
  plus:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  cal:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
  sport:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/></svg>'
};
function esc(s){return String(s||"").replace(/[&<>"]/g,function(m){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]})}
function toast(msg){
  var old=document.querySelector(".baz255-toast");if(old)old.remove();
  var t=document.createElement("div");t.className="baz255-toast";t.textContent=msg;document.body.appendChild(t);
  setTimeout(function(){if(t.parentNode)t.remove()},2100);
}
function lsGet(k,fb){try{var v=localStorage.getItem(k);return v?JSON.parse(v):fb}catch(_){return fb}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(_){}}

/* ===== A. UNIFIED PANEL MANAGER (one open at a time, 180ms slide-out, never under nav/composer) ===== */
var activeNavKey="home", activePanelKey=null, scrimEl=null, closingTimer=null;
var _backStack=[], _rootBackAt=0, _backNav=false;
function setActiveNav(key){
  activeNavKey=key||"home";
  try{localStorage.setItem("baz_last_screen",activeNavKey);}catch(_){}
  document.querySelectorAll(".baz253-nav button").forEach(function(b){
    b.classList.toggle("on",b.dataset.v===activeNavKey);
  });
}
function ensureScrim(){
  if(scrimEl&&scrimEl.parentNode)return scrimEl;
  scrimEl=document.createElement("div");scrimEl.className="baz255-scrim";
  scrimEl.onclick=function(){closeAllPanels(true)};
  document.body.appendChild(scrimEl);
  return scrimEl;
}
function removeScrim(){
  if(!scrimEl)return;
  var s=scrimEl;scrimEl=null;s.classList.add("is-closing");
  setTimeout(function(){if(s.parentNode)s.remove()},180);
}
function closeExternalDrawers(){
  var sd=document.getElementById("settings-drawer");
  if(sd&&!sd.hidden){sd.hidden=true;}
  var hs=document.getElementById("history-sidebar");
  if(hs&&!hs.hidden){hs.hidden=true;}
  var om=document.getElementById("baz-overflow-menu");
  if(om&&!om.hidden){om.hidden=true;var ob=document.getElementById("baz-overflow-btn");if(ob)ob.setAttribute("aria-expanded","false");}
  var bd=document.getElementById("drawer-backdrop");
  if(bd)bd.hidden=true;
}
function closeAllPanels(resetNav,cb){
  if(closingTimer){clearTimeout(closingTimer);closingTimer=null;}
  closeExternalDrawers();
  var v=document.querySelector(".baz253-view");
  removeScrim();
  activePanelKey=null;
  if(resetNav)setActiveNav("home");
  if(v){
    v.classList.add("is-closing");
    closingTimer=setTimeout(function(){
      if(v.parentNode)v.remove();
      closingTimer=null;
      if(cb)cb();
    },180);
  } else if(cb){cb();}
}
function close(){closeAllPanels(true);}
function openView(key,html){
  if(typeof window.__bazStopBarSearchAndMic==="function")window.__bazStopBarSearchAndMic();
  if(activePanelKey===key&&!_backNav){closeAllPanels(true);return null;}
  if(activePanelKey&&activePanelKey!==key&&!_backNav){
    _backStack.push(activePanelKey);
    if(_backStack.length>20)_backStack.shift();
  }
  try{history.pushState({bazPanel:key},"");}catch(_){}
  syncLayoutBounds();
  var target=document.createElement("section");
  target.className="baz253-view";
  target.dataset.panel=key;
  target.innerHTML='<div class="baz253-view-inner">'+html+"</div>";
  // Retract current panel first (180ms), then mount new one
  var prev=document.querySelector(".baz253-view");
  closeExternalDrawers();
  if(prev){
    prev.classList.add("is-closing");
    setTimeout(function(){if(prev.parentNode)prev.remove();},180);
  }
  ensureScrim();
  document.body.appendChild(target);
  activePanelKey=key;
  setActiveNav(["recherche","bagay","aprann","settings","paramet"].indexOf(key)>=0?(key==="paramet"?"settings":key):"home");
  var cb=target.querySelector(".baz253-close");
  if(cb)cb.onclick=function(){closeAllPanels(true)};
  // Swipe down/left to dismiss on mobile
  var sy=0;target.addEventListener("touchstart",function(e){sy=e.touches[0].clientY},{passive:true});
  target.addEventListener("touchend",function(e){
    if(target.scrollTop<=0&&e.changedTouches[0].clientY-sy>110)closeAllPanels(true);
  },{passive:true});
  return target;
}
function openModal(html){
  var old=document.querySelector(".baz255-modal-wrap");if(old)old.remove();
  var w=document.createElement("div");w.className="baz255-modal-wrap";
  w.innerHTML='<div class="baz255-modal" role="dialog" aria-modal="true">'+html+'</div>';
  w.addEventListener("click",function(e){if(e.target===w)w.remove()});
  document.body.appendChild(w);
  var cl=w.querySelector("[data-mclose]");if(cl)cl.onclick=function(){w.remove()};
  return w;
}
function ask(q){
  closeAllPanels(true);
  var i=document.getElementById("prompt-input");if(!i)return;
  i.value=q;i.dispatchEvent(new Event("input",{bubbles:true}));
  var f=document.getElementById("chat-form");
  if(f)f.requestSubmit?f.requestSubmit():f.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));
}
function head(eyebrow,title,sub){return '<div class="baz253-head"><div><div class="baz253-eyebrow"><span class="dot"></span>'+eyebrow+'</div><h1>'+title+'</h1></div><button class="baz253-close" type="button" aria-label="Fèmen">✕</button></div>'+(sub?'<p class="baz253-sub">'+sub+'</p>':'');}
function wire(d){d.querySelectorAll("[data-q]").forEach(function(b){b.onclick=function(){ask(b.dataset.q)}});}

/* ===== C.2 GOLDEN NUGGET CAROUSEL (8 facts, anniversary-aware, no repeat in session, auto-rotate 6s) ===== */
var NUGGETS=[
  {mmdd:"01-01",tag:"1ye Janvye 1804",text:"Endepandans Ayiti: premye repiblik nwa lib nan monn nan.",q:"Pale m de endepandans Ayiti 1ye janvye 1804"},
  {mmdd:"05-18",tag:"18 Me 1803",text:"Drapo Ayisyen an te koud nan Akayè pa Catherine Flon.",q:"Istwa drapo Ayisyen an 18 me 1803"},
  {mmdd:"11-18",tag:"18 Novanm 1803",text:"Batay Vètyè: viktwa ki te louvri chemen pou libète Ayiti.",q:"Istwa batay Vètyè 18 novanm 1803"},
  {mmdd:"",tag:"Kilti Ayisyen",text:"Sitadèl Laferyè se pi gwo fòtrès nan tout Amerik yo.",q:"Rakonte m istwa Sitadèl Laferyè"},
  {mmdd:"",tag:"Lang Kreyòl",text:"Kreyòl Ayisyen se lang nasyonal tout Ayisyen pale ak fyète.",q:"Istwa ak richès lang Kreyòl Ayisyen"},
  {mmdd:"",tag:"Mizik & Tradisyon",text:"Konpa dirèk te fèt an 1955 gras ak Nemours Jean-Baptiste.",q:"Istwa mizik konpa dirèk nan Ayiti"},
  {mmdd:"",tag:"Jeyografi",text:"Ayiti vle di 'tè montay' nan lang pèp Tayino a.",q:"Sa non Ayiti vle di nan lang Tayino"},
  {mmdd:"",tag:"Kizin Ayisyen",text:"Soup joumou anrejistre kòm patrimwàn kiltirèl imateryèl UNESCO.",q:"Poukisa soup joumou enpòtan pou Ayisyen"}
];
var nugTimer=null, nugIdx=0, nugOrder=[];
function buildNugOrder(){
  var now=new Date(),mmdd=String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
  var ann=NUGGETS.filter(function(n){return n.mmdd===mmdd});
  var rest=NUGGETS.filter(function(n){return n.mmdd!==mmdd}).sort(function(){return Math.random()-0.5});
  nugOrder=ann.concat(rest);
}
function mountNuggetCarousel(){
  var stream=document.getElementById("chat-stream");
  if(!stream)return;
  var hasMsgs=Boolean(stream.querySelector(".msg"));
  document.body.classList.toggle("baz-has-chat",hasMsgs);
  if(hasMsgs)return;
  var empty=stream.querySelector(".empty-state");
  if(!empty||empty.querySelector(".baz255-nugget"))return;
  if(!nugOrder.length)buildNugOrder();
  var box=document.createElement("section");box.className="baz255-nugget";box.id="baz255-nugget";
  function paint(){
    var n=nugOrder[nugIdx%nugOrder.length];
    box.innerHTML='<div class="baz255-nugget-top"><span class="baz255-nugget-tag">★ '+esc(n.tag)+'</span>'+
      '<button type="button" class="baz255-act-btn" id="nug-spk" aria-label="Li awotvwa" style="width:28px!important;height:28px!important;min-width:28px!important">'+ICO.sound+'</button></div>'+
      '<div class="baz255-nugget-body" id="nug-open">'+esc(n.text)+'</div>'+
      '<div class="baz255-nugget-dots">'+nugOrder.map(function(_,i){return '<i data-ni="'+i+'" class="'+(i===nugIdx?"on":"")+'"></i>'}).join("")+'</div>';
    box.querySelector("#nug-open").onclick=function(){ask(n.q)};
    box.querySelector("#nug-spk").onclick=function(e){e.stopPropagation();if(window.__bazSpeakBazText)window.__bazSpeakBazText(n.tag+". "+n.text);};
    box.querySelectorAll("[data-ni]").forEach(function(dot){dot.onclick=function(){nugIdx=+dot.dataset.ni;paint()}});
  }
  paint();
  var sx=0;
  box.addEventListener("touchstart",function(e){sx=e.touches[0].clientX},{passive:true});
  box.addEventListener("touchend",function(e){
    var dx=e.changedTouches[0].clientX-sx;
    if(Math.abs(dx)>40){nugIdx=(nugIdx+(dx<0?1:nugOrder.length-1))%nugOrder.length;paint();}
  },{passive:true});
  empty.insertBefore(box,empty.firstChild);
  if(nugTimer)clearInterval(nugTimer);
  nugTimer=setInterval(function(){
    if(!document.getElementById("baz255-nugget"))return;
    nugIdx=(nugIdx+1)%nugOrder.length;paint();
  },6000);
}

/* ===== C.3 GEMINI-CLEAN ONE-ROW ACTION BAR (no stacked pills/bubbles) ===== */
function _openMsgMoreSheet(anchorBtn, msgEl, rawText, withSourcesFn){
  var old=document.getElementById("baz-msg-more-sheet");
  if(old)old.remove();
  var backdrop=document.getElementById("baz-msg-more-bd");
  if(backdrop)backdrop.remove();

  var bd=document.createElement("div");
  bd.id="baz-msg-more-bd";
  bd.className="baz-msg-more-bd";
  var sheet=document.createElement("div");
  sheet.id="baz-msg-more-sheet";
  sheet.className="baz-msg-more-sheet";
  sheet.setAttribute("role","menu");
  var modelUsed=(msgEl&&msgEl.dataset&&msgEl.dataset.model)||
    (window.__bazLastModel)||"z-ai/glm-5.3:free";
  var wsConnected=false;
  try{wsConnected=Boolean(window.BazWorkspace&&window.BazWorkspace.instance&&window.BazWorkspace.instance().status().connected);}catch(_){}

  function close(){sheet.remove();bd.remove();}
  bd.onclick=close;

  var items=[
    {label:"Kòmanse nouvo chat apati sa a",sub:"Branch in new chat",act:function(){
      close();
      var inp=document.getElementById("prompt-input");
      if(inp){inp.value="Apati repons sa a:\n"+rawText.slice(0,400)+"\n\n";inp.focus();}
      toast("Nouvo chat pare apati repons lan.");
    }},
    {label:"Ekspòte: Word / PDF / MD / Google Docs",sub:"Ouvri ekspòtasyon konplè",act:function(){
      close();
      if(window.BazExport&&window.BazExport.open)window.BazExport.open(withSourcesFn());
      else if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(withSourcesFn()).then(function(){toast("Tèks kopye pou Word / PDF / MD / Docs");}).catch(function(){});
      }
    }},
    {label:"Sove nan Drive / Pataje",sub:"Voye oswa sove tèks + sous yo",act:function(){
      close();
      var p=withSourcesFn();
      if(navigator.share)navigator.share({title:"BAZ",text:p.slice(0,950)}).catch(function(){});
      else if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(p).then(function(){toast("Kopye pou Drive / pataje");}).catch(function(){});
      }
    }}
  ];
  if(wsConnected){
    items.push({label:"Brouyon nan Gmail",sub:"Draft in Gmail (Google Workspace)",act:function(){
      close();
      window.open("https://mail.google.com/mail/?view=cm&su="+encodeURIComponent("BAZ")+"&body="+encodeURIComponent(withSourcesFn().slice(0,1200)),"_blank");
    }});
  }
  items.forEach(function(it){
    var b=document.createElement("button");
    b.type="button";b.className="baz-more-item";b.setAttribute("role","menuitem");
    b.innerHTML='<span>'+esc(it.label)+'</span><small>'+esc(it.sub)+'</small>';
    b.onclick=it.act;
    sheet.appendChild(b);
  });
  var foot=document.createElement("div");
  foot.className="baz-more-model";
  foot.innerHTML='<span>Modèl</span><code>'+esc(modelUsed)+'</code>';
  sheet.appendChild(foot);
  sheet.classList.add("baz-more-popup");
  if(anchorBtn&&anchorBtn.getBoundingClientRect){
    var r=anchorBtn.getBoundingClientRect();
    var popW=Math.min(276,Math.max(220,window.innerWidth-24));
    var left=Math.max(12,Math.min(window.innerWidth-popW-12,r.left-popW+r.width));
    var spaceBelow=window.innerHeight-r.bottom-12;
    sheet.style.width=popW+"px";
    sheet.style.left=left+"px";
    sheet.style.right="auto";
    if(spaceBelow>=210){
      sheet.style.top=(r.bottom+6)+"px";
      sheet.style.bottom="auto";
    }else{
      sheet.style.bottom=(window.innerHeight-r.top+6)+"px";
      sheet.style.top="auto";
    }
  }
  document.body.appendChild(bd);
  document.body.appendChild(sheet);
}

function upgradeMsgActions(){
  document.querySelectorAll(".msg-assistant .msg-actions").forEach(function(bar){
    if(bar.dataset.baz255==="1")return;
    bar.dataset.baz255="1";
    var msgEl=bar.closest(".msg-assistant");
    var rawText=msgEl?(msgEl.innerText||"").trim():"";
    var oldSpk=bar.querySelector(".speak-btn");
    var oldRetry=bar.querySelector("button.action-chip[title*='Reeseye'], button.action-chip");
    var errChips=[].slice.call(bar.querySelectorAll("span.action-chip"));
    bar.innerHTML="";
    bar.classList.add("baz-gemini-act-row");
    function withSources(){
      var srcLinks=Array.from(msgEl?msgEl.querySelectorAll(".msg-sources a, .baz256-src-card a"):[]).map(function(a){
        var dt=a.dataset&&a.dataset.date?(" ("+fmtKreyolDate(a.dataset.date)+")"):"";
        return "- "+(a.textContent||"").trim()+" — "+a.href+dt;
      });
      return rawText+(srcLinks.length?"\n\nSous:\n"+srcLinks.join("\n"):"");
    }
    var left=document.createElement("div");left.className="baz-act-left";
    var right=document.createElement("div");right.className="baz-act-right";

    var up=document.createElement("button");up.type="button";up.className="baz255-act-btn";up.setAttribute("aria-label","Bon repons");up.innerHTML=ICO.up;
    var down=document.createElement("button");down.type="button";down.className="baz255-act-btn bad";down.setAttribute("aria-label","Move repons");down.innerHTML=ICO.down;
    up.onclick=function(){up.classList.add("on");down.classList.remove("on");toast("Mèsi pou fidbak la!");};
    down.onclick=function(){down.classList.add("on");up.classList.remove("on");toast("M ap aprann pou m fè pi byen.");};

    var regen=document.createElement("button");regen.type="button";regen.className="baz255-act-btn";regen.setAttribute("aria-label","Reeseye");regen.title="Rejenere repons lan";
    regen.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
    regen.onclick=function(){
      if(oldRetry&&typeof oldRetry.click==="function"){oldRetry.click();return;}
      var prevUser=msgEl?msgEl.previousElementSibling:null;
      while(prevUser&&!prevUser.classList.contains("msg-user"))prevUser=prevUser.previousElementSibling;
      var q=prevUser?(prevUser.innerText||"").replace(/Modifye$/,"").trim():"";
      if(q&&window.__bazSubmitText)window.__bazSubmitText(q);
      else toast("Ap prepare nouvo repons...");
    };

    var share=document.createElement("button");share.type="button";share.className="baz255-act-btn";share.setAttribute("aria-label","Pataje");share.innerHTML=ICO.share;
    share.onclick=function(){
      var payload=withSources();
      if(navigator.share)navigator.share({title:"BAZ",text:payload.slice(0,900)}).catch(function(){});
      else if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(payload).then(function(){toast("Kopye pou pataje");}).catch(function(){});}
    };

    var copy=document.createElement("button");copy.type="button";copy.className="baz255-act-btn";copy.setAttribute("aria-label","Kopye");copy.innerHTML=ICO.copy;
    copy.onclick=function(){
      var payload=withSources();
      if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(payload).then(function(){toast("Kopye");}).catch(function(){toast("Kopye");});
      } else {toast("Kopye");}
    };

    var more=document.createElement("button");more.type="button";more.className="baz255-act-btn";more.setAttribute("aria-label","Plis opsyon");more.innerHTML=ICO.dots;
    more.onclick=function(){_openMsgMoreSheet(more,msgEl,rawText,withSources);};

    [up,down,regen,share,copy,more].forEach(function(b){left.appendChild(b);});

    if(oldSpk){
      oldSpk.innerHTML=ICO.sound;
      oldSpk.className="speak-btn baz255-act-btn";
      oldSpk.title="Koute / Kanpe";
      right.appendChild(oldSpk);
    } else {
      var sb=document.createElement("button");sb.type="button";sb.className="baz255-act-btn";sb.setAttribute("aria-label","Koute");sb.innerHTML=ICO.sound;
      sb.onclick=function(){if(window.__bazSpeakBazText)window.__bazSpeakBazText(rawText.slice(0,1200));};
      right.appendChild(sb);
    }
    bar.appendChild(left);
    bar.appendChild(right);

    if(errChips.length&&msgEl&&!msgEl.querySelector(".baz269-retry-wrap")){
      var rw=document.createElement("div");
      rw.className="baz269-retry-wrap";
      errChips.forEach(function(ch){rw.appendChild(ch);});
      if(bar.parentNode)bar.parentNode.insertBefore(rw,bar.nextSibling);
    }
  });
}

/* ===== C.6 VISUAL IMAGE/VIDEO CARDS IN CHAT (never says "M pa ka voye imaj") ===== */
function showVisualResultsInChat(query,tab){
  var stream=document.getElementById("chat-stream");if(!stream)return;
  var wrap=document.createElement("div");wrap.className="msg msg-assistant";
  wrap.innerHTML='<div class="msg-bubble"><b>'+esc(tab==="videyo"?"Videyo":"Imaj")+': '+esc(query)+'</b><div class="baz255-img-grid"><small class="baz253-sub" style="margin:0">Ap chèche...</small></div></div>';
  stream.appendChild(wrap);wrap.scrollIntoView({block:"end",behavior:"smooth"});
  fetch(apiBase+"/api/search",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({query:query,tab:tab||"imaj"})
  }).then(function(r){return r.json()}).then(function(d){
    var items=((d&&d.results)||[]).filter(function(x){return x.image||x.url}).slice(0,6);
    var grid=wrap.querySelector(".baz255-img-grid");
    if(!items.length){grid.innerHTML='<small class="baz253-sub">Pa jwenn imaj pou rechèch sa a.</small>';return;}
    grid.innerHTML=items.map(function(x,i){
      var img=x.image?'<img src="'+esc(x.image)+'" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'"/>':'<div style="height:80px;display:flex;align-items:center;justify-content:center;background:#0a2a24">↗</div>';
      return '<button type="button" class="baz255-img-card" data-vi="'+i+'">'+img+'<span>'+esc(x.title||x.source||"Sous")+'</span></button>';
    }).join("");
    grid.querySelectorAll("[data-vi]").forEach(function(b){
      b.onclick=function(){
        var it=items[+b.dataset.vi];
        openModal('<h3 style="margin:0 0 10px;font-size:15px">'+esc(it.title||"")+'</h3>'+
          (it.image?'<img src="'+esc(it.image)+'" alt="" style="width:100%;max-height:52vh;object-fit:contain;border-radius:12px;background:#000" referrerpolicy="no-referrer"/>':'')+
          '<p class="baz253-sub" style="margin:10px 0">'+esc(it.source||"")+'</p>'+
          '<div class="baz253-row"><a class="baz253-btn grad-warm" href="'+esc(it.url)+'" target="_blank" rel="noopener noreferrer">Louvri sous ↗</a><button class="baz253-btn alt" type="button" data-mclose="1">Fèmen</button></div>');
      };
    });
  }).catch(function(){
    var grid=wrap.querySelector(".baz255-img-grid");
    if(grid)grid.innerHTML='<small class="baz253-sub">M pa t ka chèche imaj kounye a. Eseye ankò.</small>';
  });
}

/* ===== D. APRANN QUIZ BANK (18 questions, 6 categories, shuffled, no repeat until exhausted) ===== */
var QUIZ_BANK=[
  /* LANG (10) */
  {cat:"lang",q:"Kijan ou di “thank you” an Kreyòl?",opts:["Mèsi","Bonjou","Orevwa","Padon"],a:0},
  {cat:"lang",q:"Kijan ou di “good morning” an Kreyòl?",opts:["Bonswa","Bonjou","Dòmi byen","Kòman w ye"],a:1},
  {cat:"lang",q:"Kisa “souple” vle di an Kreyòl?",opts:["Paske","Silvouplè / tanpri","Anpil","Byenveni"],a:1},
  {cat:"lang",q:"Ki mo Kreyòl ki vle di “water”?",opts:["Lèt","Dlo","Ji","Te"],a:1},
  {cat:"lang",q:"Kijan ou di “house” an Kreyòl?",opts:["Lekòl","Machin","Kay","Lari"],a:2},
  {cat:"lang",q:"Kisa “kòb” vle di an Kreyòl?",opts:["Lajan","Rad","Manje","Liv"],a:0},
  {cat:"lang",q:"Kijan ou di “friend” an Kreyòl?",opts:["Frè","Zanmi","Vwazen","Mèt"],a:1},
  {cat:"lang",q:"Kisa pwovèb “Men anpil, chay pa lou” vle di?",opts:["Manje ansanm","Travay nan tèt ansanm pi fasil","Kouri vit","Dòmi bonè"],a:1},
  {cat:"lang",q:"Kijan ou di “tomorrow” an Kreyòl?",opts:["Yè","Jodi a","Demen","Aswè a"],a:2},
  {cat:"lang",q:"Kisa “moun” vle di an Kreyòl?",opts:["Pèsonn / èt imen","Zannimo","Pye bwa","Wòch"],a:0},
  /* ISTWA (10) */
  {cat:"istwa",q:"Ki dat Ayiti te pran endepandans li?",opts:["18 me 1803","1ye janvye 1804","18 novanm 1803","14 out 1791"],a:1},
  {cat:"istwa",q:"Kiyès ki te koud premye drapo Ayisyen an?",opts:["Sanite Bélair","Catherine Flon","Cécile Fatiman","Marie-Jeanne"],a:1},
  {cat:"istwa",q:"Ki kote batay Vètyè te fèt?",opts:["Pòtoprens","Okay","Okap (Vètyè)","Jakmèl"],a:2},
  {cat:"istwa",q:"Kiyès ki te pwoklame endepandans Ayiti an 1804?",opts:["Toussaint Louverture","Jean-Jacques Dessalines","Henri Christophe","Alexandre Pétion"],a:1},
  {cat:"istwa",q:"Ki seremoni ki te lanse revolisyon Ayisyen an out 1791?",opts:["Bwa Kayiman","Akayè","Gonayiv","Milo"],a:0},
  {cat:"istwa",q:"Ki vil kote yo te siyen lwa endepandans lan?",opts:["Pòtoprens","Gonayiv","Jakmèl","Okay"],a:1},
  {cat:"istwa",q:"Kiyès ki te bati Sitadèl Laferyè?",opts:["Dessalines","Henri Christophe","Pétion","Boyer"],a:1},
  {cat:"istwa",q:"Ki dat fèt Drapo Ayisyen an ye?",opts:["1ye me","18 me","18 novanm","1ye janvye"],a:1},
  {cat:"istwa",q:"Kiyès ki te dirije batay Krèt-a-Pyewo?",opts:["Dessalines","Kapwa Lamò","Mackandal","Boukman"],a:0},
  {cat:"istwa",q:"An ki ane Ayiti te kòmanse okipasyon amerikèn nan?",opts:["1895","1905","1915","1934"],a:2},
  /* JEWOGRAFI (10) */
  {cat:"jewografi",q:"Ki kapital peyi Ayiti?",opts:["Okap","Gonayiv","Pòtoprens","Jakmèl"],a:2},
  {cat:"jewografi",q:"Ki kote Sitadèl Laferyè ye?",opts:["Milo (Nò)","Sidès","Latibonit","Grandans"],a:0},
  {cat:"jewografi",q:"Ki oseyan ki bò kote nò Ayiti? (Oseyan pi gwo pase lanmè)",opts:["Lanmè Karayib","Oseyan Atlantik","Lanmè Mediterane","Oseyan Pasifik"],a:1,src:"Oseyan Atlantik la (océan Atlantique) bò nò Ayiti; Lanmè Karayib la (mer des Caraïbes) bò sid."},
  {cat:"jewografi",q:"Ki peyi ki pataje zile Ispanyola ak Ayiti?",opts:["Kiba","Jamayik","Repiblik Dominikèn","Pòtoriko"],a:2},
  {cat:"jewografi",q:"Ki pi gwo rivyè nan peyi Ayiti?",opts:["Rivyè Latibonit","Rivyè Griz","Rivyè Gwayamouk","Rivyè Kavaillon"],a:0},
  {cat:"jewografi",q:"Ki pi gwo zile ki depann de Ayiti?",opts:["Latòti","Lagonav","Il-a-Vach","Navas"],a:1},
  {cat:"jewografi",q:"Ki pik mòn ki pi wo nan Ayiti?",opts:["Pik Makaya","Pik Lasèl","Mòn Kaba","Mòn Oul"],a:1},
  {cat:"jewografi",q:"Ki depatman kote vil Okay ye?",opts:["Nò","Sid","Lwès","Sant"],a:1},
  {cat:"jewografi",q:"Ki depatman kote vil Jeremi ye?",opts:["Grandans","Nip","Sidès","Nòdwès"],a:0},
  {cat:"jewografi",q:"Konbyen depatman ki genyen nan peyi Ayiti?",opts:["8","9","10","12"],a:2},
  /* KILTI (10) */
  {cat:"kilti",q:"Ki soup tradisyonèl Ayisyen yo manje chak 1ye janvye?",opts:["Soup joumou","Bannann peze","Griyo","Mayi moulen"],a:0},
  {cat:"kilti",q:"Kiyès yo rekonèt kòm papa konpa dirèk la?",opts:["Wyclef Jean","Nemours Jean-Baptiste","Sweet Micky","Boukman Eksperyans"],a:1},
  {cat:"kilti",q:"Ki vil ki selèb pou kanaval atistik ak papye mache?",opts:["Jakmèl","Jeremi","Hinche","Pòdepè"],a:0},
  {cat:"kilti",q:"Ki manje yo souvan sèvi ansanm ak griyo?",opts:["Bannann peze ak pikliz","Pèn","Fwomaj","Pàt"],a:0},
  {cat:"kilti",q:"Ki enstriman tanbou tradisyonèl nan mizik rasin?",opts:["Kòne","Tanbou","Gita","Pyano"],a:1},
  {cat:"kilti",q:"Ki otè Ayisyen ki te ekri “Gouverneurs de la rosée”?",opts:["Jacques Roumain","Frankétienne","Jean Price-Mars","Dany Laferrière"],a:0},
  {cat:"kilti",q:"Ki atis Ayisyen ki te manm gwoup Fugees?",opts:["Wyclef Jean","T-Vice","Nu Look","Kreyòl La"],a:0},
  {cat:"kilti",q:"Ki bwason cho tradisyonèl yo bwè maten nan Ayiti?",opts:["Kafe Ayisyen","Soda","Dlo kokoye","Limonad"],a:0},
  {cat:"kilti",q:"Ki gwo fèt relijye ak kiltirèl ki fèt nan mwa jiyè nan Sodo?",opts:["Sodo / Nòtredam","Kanaval","Rara","Fèt Gede"],a:0},
  {cat:"kilti",q:"Ki dans tradisyonèl Ayisyen ki soti nan lakou yo?",opts:["Yanvalou","Tango","Salsa","Waltz"],a:0},
  /* MATEMATIK (10) */
  {cat:"matematik",q:"Konbyen 12 × 8 ye?",opts:["84","96","108","88"],a:1},
  {cat:"matematik",q:"Si yon liv koute 250 goud, konbyen 4 liv ap koute?",opts:["750 goud","900 goud","1 000 goud","1 250 goud"],a:2},
  {cat:"matematik",q:"Ki mwatye nan 150?",opts:["65","70","75","80"],a:2},
  {cat:"matematik",q:"Konbyen 45 + 37 ye?",opts:["72","82","84","78"],a:1},
  {cat:"matematik",q:"Konbyen 100 − 38 ye?",opts:["52","62","68","58"],a:1},
  {cat:"matematik",q:"Konbyen 9 × 9 ye?",opts:["72","81","90","79"],a:1},
  {cat:"matematik",q:"Si w gen 500 goud ou depanse 175 goud, konbyen ki rete?",opts:["225 goud","300 goud","325 goud","350 goud"],a:2},
  {cat:"matematik",q:"Konbyen 144 ÷ 12 ye?",opts:["10","11","12","14"],a:2},
  {cat:"matematik",q:"Konbyen minit ki genyen nan 2 èdtan edmi?",opts:["120","140","150","160"],a:2},
  {cat:"matematik",q:"Ki 25% nan 200?",opts:["25","40","50","75"],a:2},
  /* SYANS (10) */
  {cat:"syans",q:"Ki planèt ki pi pre solèy la?",opts:["Venis","Mèki","Mas","Latè"],a:1},
  {cat:"syans",q:"Ki gaz moun bezwen respire pou viv?",opts:["Oksijèn","Azòt","Elyòm","Diyoksid kabòn"],a:0},
  {cat:"syans",q:"A ki tanperati dlo bouyi (Sèlsiyis)?",opts:["80°C","90°C","100°C","120°C"],a:2},
  {cat:"syans",q:"Konbyen planèt ki genyen nan sistèm solè nou an?",opts:["7","8","9","10"],a:1},
  {cat:"syans",q:"Ki ògàn ki ponpe san nan kò moun?",opts:["Fwa","Poumon","Kè","Ren"],a:2},
  {cat:"syans",q:"Ki senbòl chimik dlo ye?",opts:["CO2","H2O","O2","NaCl"],a:1},
  {cat:"syans",q:"Ki sous enèji ki fè plant fè fotosentèz?",opts:["Solèy","Van","Dife","Lalin"],a:0},
  {cat:"syans",q:"A ki tanperati dlo tounen glas?",opts:["−10°C","0°C","4°C","10°C"],a:1},
  {cat:"syans",q:"Konbyen jou latè pran pou l fè yon tounen konplè alantou solèy la?",opts:["30","180","365","400"],a:2},
  {cat:"syans",q:"Ki metal ki likid nan tanperati chanm?",opts:["Fè","Mèki","Kwiv","Lajan"],a:1}
];
var QUIZ_SOURCES={
  istwa:"Sous: Encyclopaedia Britannica — Haiti; UNESCO",
  jewografi:"Sous: Encyclopaedia Britannica — Haiti (jewografi)",
  kilti:"Sous: UNESCO — patrimwàn kiltirèl Ayiti",
  lang:"Sous: Akademi Kreyòl Ayisyen; IPN",
  matematik:"Sous: matematik debaz (verifye kalkil la)",
  syans:"Sous: syans debaz — NASA / Britannica"
};
function nextQuizItem(cat){
  var seen=lsGet("baz_quiz_seen",[]);
  var pool=QUIZ_BANK.map(function(q,i){return i})
    .filter(function(i){return !cat||cat==="tout"||QUIZ_BANK[i].cat===cat;});
  if(!pool.length)pool=QUIZ_BANK.map(function(_,i){return i});
  var avail=pool.filter(function(i){return seen.indexOf(i)<0});
  if(!avail.length){
    seen=seen.filter(function(i){return pool.indexOf(i)<0});
    avail=pool;
  }
  var pick=avail[Math.floor(Math.random()*avail.length)];
  seen.push(pick);lsSet("baz_quiz_seen",seen);
  var q=Object.assign({},QUIZ_BANK[pick]);
  q.src=q.src||QUIZ_SOURCES[q.cat]||"Sous: BAZ Aprann";
  return q;
}
function bazCelebrationSound(ok){
  try{
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!AC)return;
    var ctx=bazCelebrationSound._ctx||(bazCelebrationSound._ctx=new AC());
    var vol=Number(localStorage.getItem("baz_sfx_volume")||40)/100*0.15;
    var notes=ok?[523.25,659.25,783.99,1046.5]:[330,262];
    notes.forEach(function(freq,i){
      var o=ctx.createOscillator(),g=ctx.createGain();
      o.type="sine";o.frequency.value=freq;
      g.gain.setValueAtTime(vol,ctx.currentTime+i*0.12);
      g.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+i*0.12+0.22);
      o.connect(g);g.connect(ctx.destination);
      o.start(ctx.currentTime+i*0.12);o.stop(ctx.currentTime+i*0.12+0.25);
    });
  }catch(_){}
}
window.__bazCelebrationSound=bazCelebrationSound;

/* ===== F. METEYO (MAX 3 WORLD LOCATIONS, ADD/REMOVE/REORDER, SWIPE/DOTS, °F/°C) ===== */
function getWxCities(){
  var list=lsGet("baz_wx_cities",null);
  if(Array.isArray(list)){list=list.filter(function(c){return String(c||"").trim();});if(list.length)return list.slice(0,3);}
  var def="";try{def=localStorage.getItem("baz_weather_city")||"";}catch(_){}
  if(!def){try{var st=JSON.parse(localStorage.getItem("baz_setup")||"{}");if(st.city)def=st.city;}catch(_){}}
  if(!def){try{var rp=JSON.parse(localStorage.getItem("baz_region_profile")||"{}");if(rp.place)def=rp.place;}catch(_){}}
  return def?[def]:[];
}
function wxDeviceCoords(){
  try{var sv=JSON.parse(sessionStorage.getItem("baz_session_coords")||"null");
    if(sv&&isFinite(sv.lat)&&isFinite(sv.lon)&&!(sv.lat===0&&sv.lon===0))return{lat:+sv.lat,lon:+sv.lon};}catch(_){}
  try{if(window.AndroidSystem&&window.AndroidSystem.getLocation){
    var p=JSON.parse(window.AndroidSystem.getLocation()||"null");
    if(p&&isFinite(p.lat)&&isFinite(p.lon)&&!(p.lat===0&&p.lon===0))return{lat:+p.lat,lon:+p.lon};}}catch(_){}
  return null;
}
function wxSvg(code){
 var c=+code||0;
 if(c===0)return '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="14" fill="#FFC24B"/><g stroke="#FFC24B" stroke-width="4" stroke-linecap="round"><line x1="32" y1="6" x2="32" y2="12"/><line x1="32" y1="52" x2="32" y2="58"/><line x1="6" y1="32" x2="12" y2="32"/><line x1="52" y1="32" x2="58" y2="32"/></g></svg>';
 if(c>=95)return '<svg viewBox="0 0 64 64"><path d="M18 40h28a10 10 0 0 0 1-20 14 14 0 0 0-27-3 9 9 0 0 0-2 23z" fill="#94a3b8"/><polygon points="30,38 23,51 31,51 27,60 40,45 32,45" fill="#FFC24B"/></svg>';
 if(c>=51)return '<svg viewBox="0 0 64 64"><path d="M18 38h28a10 10 0 0 0 1-20 14 14 0 0 0-27-3 9 9 0 0 0-2 23z" fill="#cbd5e1"/><g stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round"><line x1="22" y1="44" x2="19" y2="53"/><line x1="32" y1="44" x2="29" y2="55"/><line x1="42" y1="44" x2="39" y2="53"/></g></svg>';
 if(c===1||c===2)return '<svg viewBox="0 0 64 64"><circle cx="24" cy="24" r="11" fill="#FFC24B"/><path d="M22 46h24a9 9 0 0 0 1-18 12 12 0 0 0-23-2 8 8 0 0 0-2 20z" fill="#e2e8f0"/></svg>';
 return '<svg viewBox="0 0 64 64"><path d="M18 44h28a10 10 0 0 0 1-20 14 14 0 0 0-27-3 9 9 0 0 0-2 23z" fill="#cbd5e1"/></svg>';
}
function wxBgKind(code){
  var c=+code||0;
  if(c>=95)return "storm";
  if(c>=71&&c<=77||c===85||c===86)return "snow";
  if(c>=51)return "rain";
  if(c===45||c===48)return "fog";
  if(c===0)return "clear";
  return "cloud";
}
function loadWeatherCard(slot){
  if(!slot)return;
  if(slot._bazWxTimer){clearInterval(slot._bazWxTimer);slot._bazWxTimer=null;}
  var cities=getWxCities(), idx=0, useF=localStorage.getItem("baz_wx_unit")==="F";
  var wxPaused=false;
  var deviceCoords=wxDeviceCoords();
  if(deviceCoords && !cities.includes("__gps__")) cities=["__gps__"].concat(cities.filter(function(c){return c!=="__gps__";}));
  if(!cities.length&&!deviceCoords){
    slot.innerHTML='<div class="baz-wx-card"><small class="baz253-sub">Chwazi yon kote pou meteyo, oswa aktive lokalizasyon aparèy la.</small>'+
      '<div style="margin-top:8px"><button type="button" class="baz253-btn alt" id="b262-wx-choose">Chwazi kote</button></div></div>';
    var cb=slot.querySelector("#b262-wx-choose");
    if(cb)cb.onclick=function(){openWxManager(function(){loadWeatherCard(slot);});};
    return;
  }
  function fmt(c){if(c==null||!isFinite(c))return"—";return useF?Math.round(c*9/5+32)+"°":Math.round(c)+"°";}
  function showCity(){
    var city=cities[idx]==="__gps__"?"":(cities[idx]||"");
    function draw(w){
      var cur=w.current||{},days=Array.isArray(w.days)?w.days:[];
      var lows=days.map(function(d){return +d.low_c||0}),highs=days.map(function(d){return +d.high_c||0});
      var minT=lows.length?Math.min.apply(null,lows):20,maxT=highs.length?Math.max.apply(null,highs):34,span=Math.max(1,maxT-minT);
      slot.innerHTML='<div class="baz-wx-card" data-wx-bg="'+wxBgKind(cur.code)+'" role="button" tabindex="0" aria-label="Louvri detay meteyo">'+
       '<div class="baz255-wx-head"><div class="baz255-wx-dots">'+cities.map(function(c,i){return '<button type="button" data-wi="'+i+'" title="'+esc(c)+'" aria-label="Meteyo '+esc(c)+'" class="'+(i===idx?"on":"")+'"></button>'}).join("")+'</div>'+
       '<button type="button" class="baz253-btn alt" id="b255-wx-spk" aria-label="Koute meteyo" style="padding:4px 8px;font-size:11.5px;margin-right:4px">Koute</button>'+
       '<button type="button" class="baz253-btn alt" id="b255-wx-mgr" style="padding:4px 10px;font-size:11.5px">+ Kote ('+cities.length+'/3)</button></div>'+
       '<div class="baz-wx-top"><div><div class="baz-wx-place">'+esc(w.place||city||"Kote w ye a")+'</div>'+
       '<div class="baz-wx-temp">'+fmt(cur.temp_c)+'<button class="baz-wx-unit-btn" type="button" id="b253-wxu">'+(useF?"°F":"°C")+'</button></div>'+
       '<div class="baz-wx-cond">'+esc(cur.condition||"syèl klè")+'</div>'+
       (days[0]?'<div class="baz-wx-hl">Mak '+fmt(days[0].high_c)+' · Min '+fmt(days[0].low_c)+'</div>':'')+'</div>'+
       '<div class="baz-wx-icon">'+wxSvg(cur.code)+'</div></div>'+
       '<div class="baz-wx-stats">'+
       '<div class="baz-wx-stat"><small>Santi tankou</small><b>'+fmt(cur.feels_c)+'</b></div>'+
       '<div class="baz-wx-stat"><small>Imidite</small><b>'+(cur.humidity!=null?Math.round(cur.humidity)+"%":"—")+'</b></div>'+
       '<div class="baz-wx-stat"><small>Van</small><b>'+(cur.wind_kmh!=null?Math.round(cur.wind_kmh)+" km/h":"—")+'</b></div></div>'+
       (days.length?'<div class="baz-wx-days">'+days.slice(0,4).map(function(d,i){
         var lbl=i===0?"Jodi":i===1?"Demen":String(d.date||"").slice(5);
         var lPct=Math.max(0,Math.min(100,((+d.low_c||minT)-minT)/span*100));
         var wPct=Math.max(12,Math.min(100-lPct,(((+d.high_c||maxT)-(+d.low_c||minT))/span*100)));
         return '<div class="baz-wx-day"><b>'+esc(lbl)+'</b>'+wxSvg(d.rain_pct>50?61:2)+'<span class="baz-wx-rain">'+(d.rain_pct!=null?d.rain_pct+"%":"")+'</span><span>'+fmt(d.low_c)+'</span><div class="baz-wx-bar"><i style="left:'+lPct+'%;width:'+wPct+'%"></i></div><b>'+fmt(d.high_c)+'</b></div>';
       }).join("")+'</div>':'')+'</div>';
      function buildWxSpeech(){
        var unitWord=useF?"degre Farenhayt":"degre Sèlsiyis";
        var parts=["Meteyo pou "+(w.place||city||"kote w ye a")+": kounye a li fè "+fmt(cur.temp_c).replace("°","")+" "+unitWord];
        if(cur.condition)parts.push("ak "+cur.condition);
        if(cur.feels_c!=null)parts.push("Santi tankou "+fmt(cur.feels_c).replace("°","")+" "+unitWord);
        if(cur.humidity!=null)parts.push("imidite "+Math.round(cur.humidity)+" pousan");
        if(cur.wind_kmh!=null)parts.push("van "+Math.round(cur.wind_kmh)+" kilomèt pa è");
        if(days[0])parts.push("Maksimòm jodi a "+fmt(days[0].high_c).replace("°","")+" e minimòm "+fmt(days[0].low_c).replace("°",""));
        return parts.join(". ")+".";
      }
      var wxSpk=slot.querySelector("#b255-wx-spk");
      if(wxSpk)wxSpk.onclick=function(ev){ev.stopPropagation();if(window.__bazSpeakBazText)window.__bazSpeakBazText(buildWxSpeech());};
      slot.querySelectorAll("[data-wi]").forEach(function(dt){dt.onclick=function(ev){ev.stopPropagation();idx=+dt.dataset.wi;showCity()}});
      var wxCard=slot.querySelector(".baz-wx-card");
      function openWxDetail(){
        openModal('<div class="baz253-eyebrow"><span class="dot"></span>METEYO DETAYE</div>'+
          '<h3 style="margin:6px 0 8px">'+esc(w.place||city||"Kote w ye a")+' — '+fmt(cur.temp_c)+(useF?"°F":"°C")+'</h3>'+
          '<p class="baz253-sub">'+esc(cur.condition||"")+' · Santi tankou '+fmt(cur.feels_c)+
          ' · Imidite '+(cur.humidity!=null?Math.round(cur.humidity)+"%":"—")+
          ' · Van '+(cur.wind_kmh!=null?Math.round(cur.wind_kmh)+" km/h":"—")+'</p>'+
          (days.length?'<div class="baz-wx-days">'+days.map(function(d){
            return '<div class="baz-wx-day"><b>'+esc(String(d.date||"").slice(5))+'</b>'+wxSvg(d.rain_pct>50?61:2)+
              '<span class="baz-wx-rain">'+(d.rain_pct!=null?d.rain_pct+"%":"")+'</span>'+
              '<span>'+fmt(d.low_c)+'</span><span>'+esc(d.condition||"")+'</span><b>'+fmt(d.high_c)+'</b></div>';
          }).join("")+'</div>':"")+
          '<p class="baz253-sub" style="margin-top:10px">Sous: Open-Meteo</p>'+
          '<div class="baz253-row" style="margin-top:8px"><button type="button" class="baz253-btn alt" id="wx-detail-spk">Koute</button>'+
          '<button type="button" class="baz253-btn grad-warm" id="wx-detail-ask">Mande BAZ</button>'+
          '<button type="button" class="baz253-btn alt" data-mclose="1">Fèmen</button></div>');
        var dSpk=document.getElementById("wx-detail-spk");
        if(dSpk)dSpk.onclick=function(){if(window.__bazSpeakBazText)window.__bazSpeakBazText(buildWxSpeech());};
        var askBtn=document.getElementById("wx-detail-ask");
        if(askBtn)askBtn.onclick=function(){
          var mw=document.querySelector(".baz255-modal-wrap");if(mw)mw.remove();
          ask("Ban m rapò meteyo detaye pou "+(w.place||city||"kote m ye a")+" jodi a ak demen, ak sous.");};
      }
      if(wxCard){
        wxCard.onclick=function(ev){
          if(ev.target.closest("button"))return;
          openWxDetail();
        };
        wxCard.onkeydown=function(ev){
          if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();openWxDetail();}
        };
        wxCard.addEventListener("pointerdown",function(){wxPaused=true;});
        wxCard.addEventListener("pointerup",function(){wxPaused=false;});
        wxCard.addEventListener("pointerleave",function(){wxPaused=false;});
      }
      var ub=slot.querySelector("#b253-wxu");if(ub)ub.onclick=function(ev){ev.stopPropagation();useF=!useF;localStorage.setItem("baz_wx_unit",useF?"F":"C");draw(w)};
      var mg=slot.querySelector("#b255-wx-mgr");if(mg)mg.onclick=function(ev){ev.stopPropagation();openWxManager(function(){cities=getWxCities();idx=Math.min(idx,cities.length-1);showCity();})};
      var sx=0,card=slot.querySelector(".baz-wx-card");
      if(card&&cities.length>1){
        card.addEventListener("touchstart",function(e){sx=e.touches[0].clientX},{passive:true});
        card.addEventListener("touchend",function(e){var dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>45){idx=(idx+(dx<0?1:cities.length-1))%cities.length;showCity();}},{passive:true});
      }
    }
    var _wxUrl=deviceCoords?apiBase+"/api/weather?lat="+encodeURIComponent(deviceCoords.lat)+"&lon="+encodeURIComponent(deviceCoords.lon)
      :apiBase+"/api/weather?city="+encodeURIComponent(city);
    var _wxKey=city||"device";
    fetch(_wxUrl).then(function(r){return r.ok?r.json():null}).then(function(d){
      if(d&&d.current){try{localStorage.setItem("baz_wx_cache_"+_wxKey,JSON.stringify({t:Date.now(),d:d}))}catch(_){}draw(d);}
      else{var c=null;try{c=JSON.parse(localStorage.getItem("baz_wx_cache_"+_wxKey)||"null")}catch(_){}
        if(c&&c.d){draw(c.d);var _st=window.BazMediaHooks?window.BazMediaHooks.cacheStateFor("weather",c):null;
          if(_st&&_st.state==="stale"){var _n=document.createElement("small");_n.className="baz253-sub baz261-stale";
          _n.textContent=window.BazMediaHooks.staleLabel(_st);slot.appendChild(_n);}}else slot.innerHTML='<div class="baz-wx-card"><small class="baz253-sub">Meteyo pa disponib kounye a — koneksyon nesesè. Pa gen done envante.</small></div>';}
    }).catch(function(){
      var c=null;try{c=JSON.parse(localStorage.getItem("baz_wx_cache_"+_wxKey)||"null")}catch(_){}
      if(c&&c.d)draw(c.d);else slot.innerHTML='<div class="baz-wx-card"><small class="baz253-sub">Meteyo pa disponib kounye a — koneksyon nesesè. Pa gen done envante.</small></div>';
    });
  }
  showCity();
  if(cities.length>1){
    slot._bazWxTimer=setInterval(function(){
      if(wxPaused||document.hidden||!document.body.contains(slot))return;
      if(localStorage.getItem("baz_reduced_motion")==="true")return;
      idx=(idx+1)%cities.length;showCity();
    },6000);
  }
}
function openWxManager(onChange){
  var list=getWxCities();
  var m=openModal('<h3 style="margin:0 0 8px">Meteyo — jiska 3 kote</h3>'+
    '<div id="wx-list" style="margin-bottom:10px"></div>'+
    '<div class="baz253-row"><input class="baz253-input" id="wx-add-in" placeholder="Ajoute vil (egz: Miami, Pari, Tokyo)" style="flex:1;padding-left:12px"/>'+
    '<button type="button" class="baz253-btn grad-warm" id="wx-add-btn">Ajoute</button></div>'+
    '<div class="baz253-row" style="margin-top:10px"><button type="button" class="baz253-btn alt" data-mclose="1">Fèmen</button></div>');
  function paintList(){
    var host=m.querySelector("#wx-list");
    host.innerHTML=(list.length?list.map(function(c,i){
      return '<div class="baz255-row" style="padding:8px 10px"><span class="lbl">'+esc(c)+'</span>'+
        (i>0?'<button type="button" data-wup="'+i+'" style="background:0;border:0;color:inherit;cursor:pointer">↑</button>':'')+
        (list.length>=1?'<button type="button" data-wrm="'+i+'" style="background:0;border:0;color:#ff6b4a;cursor:pointer">✕</button>':'')+'</div>';
    }).join(""):'<small class="baz253-sub">Pa gen kote chwazi ankò.</small>');
    host.querySelectorAll("[data-wup]").forEach(function(b){b.onclick=function(){var i=+b.dataset.wup;var t=list[i-1];list[i-1]=list[i];list[i]=t;lsSet("baz_wx_cities",list);paintList();if(onChange)onChange();}});
    host.querySelectorAll("[data-wrm]").forEach(function(b){b.onclick=function(){list.splice(+b.dataset.wrm,1);lsSet("baz_wx_cities",list);paintList();if(onChange)onChange();}});
  }
  paintList();
  m.querySelector("#wx-add-btn").onclick=function(){
    var v=String(m.querySelector("#wx-add-in").value||"").trim();
    if(!v)return;
    if(list.length>=3){toast("Maksimòm 3 kote — retire youn anvan.");return;}
    if(list.indexOf(v)<0){list.push(v);lsSet("baz_wx_cities",list);m.querySelector("#wx-add-in").value="";paintList();if(onChange)onChange();}
  };
}

/* ===== E. ESPÒ (correct league label, Haiti pinned first, live pulsing dot, tap = recap + links) ===== */
function loadSportsCards(slot){
  if(!slot)return;
  fetch(apiBase+"/api/sports").then(function(r){return r.ok?r.json():null}).then(function(d){
    var evs=(d&&(d.games||d.events||d.items))||[];
    evs.sort(function(a,b){
      var ah=/haiti|grenadye/i.test(JSON.stringify(a))?1:0;
      var bh=/haiti|grenadye/i.test(JSON.stringify(b))?1:0;
      return bh-ah;
    });
    if(!evs.length){slot.innerHTML='<div class="baz-sp-card"><div class="baz-sp-meta"><span class="baz-lg-badge">Espò</span><span>Pa gen match an dirèk</span></div><small class="baz253-sub" style="margin:0">Tape pou mande dènye rezilta Grenadye, Premier League, La Liga, NBA oswa NFL.</small></div>';return;}
    slot.innerHTML=evs.slice(0,6).map(function(g,idx){
      var h=g.home||{},a=g.away||{};
      var isHaiti=/haiti|grenadye/i.test((h.name||"")+" "+(a.name||""));
      var rawLg=g.competition||g.league||"";
      var lgLbl=(!isHaiti && /ayiti|haiti|grenadye/i.test(rawLg)) ? "Foutbòl Entènasyonal" : (rawLg || (isHaiti?"Foutbòl Ayiti / Grenadye":"Match"));
      var st=String(g.status||"");
      var isLive=/live|in progress|'\s*$|q[1-4]|halftime|1h|2h/i.test(st);
      function team(t){
        var nm=t.name||"Ekip";
        var init=esc(nm.split(/\s+/).map(function(w){return w[0]||""}).join("").slice(0,2).toUpperCase()||"EK");
        var lg=t.logo?'<img class="baz-sp-logo" src="'+esc(t.logo)+'" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML=\'<span class=&quot;baz-sp-logo&quot;>'+init+'</span>\'"/>':'<span class="baz-sp-logo">'+init+'</span>';
        var isPre=g.state==="pre"||/pwograme|schedul/i.test(String(g.status||""));
        var dispScore=isPre?"":(t.score??"-");
        return '<div class="baz-sp-row"><div class="baz-sp-team">'+lg+'<b>'+esc(nm)+'</b></div><span class="baz-sp-score">'+esc(dispScore)+'</span></div>';
      }
      var isPreCard=g.state==="pre"||/pwograme|schedul/i.test(String(g.status||""));
      var localWhen="";
      if(isPreCard&&g.date){
        try{localWhen=new Date(g.date).toLocaleString(undefined,{weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});}catch(_){}
      }
      var bcast=Array.isArray(g.broadcasts)&&g.broadcasts.length?g.broadcasts.slice(0,2).join(" · "):"";
      return '<div class="baz-sp-card" data-gi="'+idx+'"><div class="baz-sp-meta"><span class="baz-lg-badge">'+esc(lgLbl)+'</span>'+(isLive?'<span class="baz255-live">'+esc(st)+'</span>':'<span>'+esc(isPreCard&&localWhen?localWhen:st)+'</span>')+'</div>'+team(h)+team(a)+(isPreCard&&bcast?'<div class="baz-sp-bcast" style="font-size:11px;opacity:.72;margin-top:4px">'+esc(bcast)+'</div>':'')+'</div>';
    }).join("");
    slot.querySelectorAll("[data-gi]").forEach(function(card){
      card.onclick=function(){
        var g=evs[+card.dataset.gi];if(!g)return;
        var h=g.home||{},a=g.away||{};
        var isPre=g.state==="pre"||/pwograme|schedul/i.test(String(g.status||""));
        var isLive=g.state==="in"||/dirèk|live|in_progress/i.test(String(g.status||""));
        var localWhen="";
        if(g.date){
          try{localWhen=new Date(g.date).toLocaleString(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});}catch(_){}
        }
        var bcast=Array.isArray(g.broadcasts)&&g.broadcasts.length?g.broadcasts.join(", "):"";
        var title=isPre
          ? ((a.name||"Ekip")+" vs "+(h.name||"Ekip"))
          : ((h.name||"Ekip")+" "+String(h.score??"-")+" - "+String(a.score??"-")+" "+(a.name||"Ekip"));
        var yt="https://www.youtube.com/results?search_query="+encodeURIComponent((h.name||"")+" vs "+(a.name||"")+" highlights");
        var espn=g.link||("https://www.espn.com/search/_/q/"+encodeURIComponent((h.name||"")+" "+(a.name||"")));
        var isH=/haiti|grenadye/i.test((h.name||"")+" "+(a.name||""));
        var rawM=g.competition||g.league||"";
        var mLg=(!isH && /ayiti|haiti|grenadye/i.test(rawM)) ? "Foutbòl Entènasyonal" : (rawM || (isPre?"MATCH PWOGRAME":"REZIME MATCH"));
        var metaLine=isPre
          ? ("Pwograme"+(localWhen?" · "+localWhen:"")+(g.venue?" · "+g.venue:""))
          : ("Eta: "+(isLive?"An dirèk":(g.status||"Final"))+(g.venue?" · "+g.venue:""));
        openModal('<div class="baz253-eyebrow"><span class="dot"></span>'+esc(mLg)+'</div>'+
          '<h3 style="margin:6px 0 8px">'+esc(title)+'</h3>'+
          '<p class="baz253-sub" style="margin:0 0 8px">'+esc(metaLine)+'</p>'+
          (bcast?'<p class="baz253-sub" style="margin:0 0 12px"><b>Transmisyon:</b> '+esc(bcast)+'</p>':'')+
          '<div class="baz253-grp" style="margin-bottom:12px">'+
          '<div class="baz255-row"><span class="lbl">'+(isPre?"Analiz &amp; Enfòmasyon Match":"Rezime &amp; Stats")+'</span><button type="button" class="baz253-btn alt" style="padding:5px 10px;font-size:12px" id="sp-ask">Mande BAZ</button></div>'+
          '</div>'+
          '<div class="baz253-row">'+(isPre?'':'<a class="baz253-btn grad-warm" href="'+esc(yt)+'" target="_blank" rel="noopener noreferrer">YouTube Highlights ↗</a>')+
          '<a class="baz253-btn alt" href="'+esc(espn)+'" target="_blank" rel="noopener noreferrer">ESPN Stats ↗</a></div>'+
          '<div class="baz253-row" style="margin-top:8px"><button type="button" class="baz253-btn alt" data-mclose="1">Fèmen</button></div>');
        var askBtn=document.getElementById("sp-ask");
        if(askBtn)askBtn.onclick=function(){var mw=document.querySelector(".baz255-modal-wrap");if(mw)mw.remove();ask(isPre?("Ban m enfòmasyon ak analiz anvan match "+title+(localWhen?" ("+localWhen+")":"")):("Ban m rezime, stats ak moun ki make gòl/pwen pou match "+title));};
      };
    });
  }).catch(function(){slot.innerHTML='<div class="baz-sp-card"><small class="baz253-sub" style="margin:0">Eskò espò disponib lè w sou entènèt.</small></div>';});
}

/* ===== G. POU OU WIDGET POOL (10 choices, display 4, reorder/persist, zero duplicate labels) ===== */
var POU_POOL=[
  {id:"sport",label:"Espò",sub:"Grenadye, NBA, foutbòl",ic:"sport",q:"Ki eskò match yo? Grenadye an premye."},
  {id:"weather",label:"Meteyo",sub:"Jiska 3 kote nan monn",ic:"sun",q:"Ki meteyo jodi a kote m ye a?"},
  {id:"culture",label:"Kilti & Mizik",sub:"Konpa, festival, atis",ic:"sound",q:"Ki bagay nèf nan kilti ak mizik Ayiti?"},
  {id:"diaspora",label:"Dyaspora",sub:"Miami · NY · Monreyal · Pari",ic:"globe",q:"Ki nouvèl dyaspora Ayisyen jodi a?"},
  {id:"news",label:"Nouvèl",sub:"Ayiti ak entènasyonal",ic:"news",q:"Ki nouvèl jodi a Ayiti? Bay sous ak dat."},
  {id:"learn",label:"Aprann",sub:"Quiz ak devwa chak jou",ic:"book",q:"Kòmanse yon quiz sou Ayiti"},
  {id:"calendar",label:"Kalendriye Ayisyen",sub:"Dat istorik ak fèt",ic:"cal",q:"Ki dat istorik oswa fèt Ayisyen ki pwòch?"},
  {id:"recipes",label:"Resèt & Kizin",sub:"Manje lakay etap pa etap",ic:"spark",q:"Ban m yon bon resèt Ayisyen"},
  {id:"economy",label:"Ekonomi",sub:"Goud, dola, pri mache",ic:"task",q:"Ki dènye nouvèl ekonomi Ayiti?"},
  {id:"transport",label:"Transpò",sub:"Vòl, wout ak trafik",ic:"globe",q:"Ki nouvèl vòl ak transpò pou Ayiti?"}
];
function getPou4(){
  var ids=lsGet("baz_pou_ou_4",["sport","weather","culture","diaspora"]);
  var valid=ids.filter(function(id){return POU_POOL.some(function(p){return p.id===id})});
  while(valid.length<4){for(var i=0;i<POU_POOL.length;i++){if(valid.indexOf(POU_POOL[i].id)<0){valid.push(POU_POOL[i].id);break;}}}
  return valid.slice(0,4);
}
function openPouPicker(onDone){
  var sel=getPou4().slice();
  var m=openModal('<h3 style="margin:0 0 6px">Chwazi 4 widget Pou ou</h3><p class="baz253-sub" style="margin:0 0 10px">Chwazi egzakteman 4. Seleksyon w sove sou aparèy la.</p><div id="pou-list" class="baz255-grp"></div><div class="baz253-row" style="margin-top:12px"><button type="button" class="baz253-btn grad-warm" id="pou-save">Sove</button><button type="button" class="baz253-btn alt" data-mclose="1">Fèmen</button></div>');
  function paint(){
    var h=m.querySelector("#pou-list");
    h.innerHTML=POU_POOL.map(function(p){
      var on=sel.indexOf(p.id)>=0;
      return '<button type="button" class="baz255-row" data-pid="'+p.id+'">'+ICO[p.ic]+'<span class="lbl"><b>'+esc(p.label)+'</b><br><small style="color:#8fb8ad">'+esc(p.sub)+'</small></span><span class="baz255-switch'+(on?" on":"")+'"></span></button>';
    }).join("");
    h.querySelectorAll("[data-pid]").forEach(function(b){
      b.onclick=function(){
        var id=b.dataset.pid,pos=sel.indexOf(id);
        if(pos>=0){if(sel.length>1)sel.splice(pos,1);}
        else{if(sel.length>=4)sel.shift();sel.push(id);}
        paint();
      };
    });
  }
  paint();
  m.querySelector("#pou-save").onclick=function(){
    if(sel.length!==4){toast("Chwazi 4 widget.");return;}
    lsSet("baz_pou_ou_4",sel);m.remove();toast("4 widget Pou ou sove ✓");if(onDone)onDone();
  };
}
function renderPouGrid(slot){
  if(!slot)return;
  var items=getPou4().map(function(id){return POU_POOL.find(function(p){return p.id===id})}).filter(Boolean);
  slot.innerHTML='<div class="baz253-grid">'+items.map(function(p){
    return '<button type="button" class="baz255-pou-card" data-q="'+esc(p.q)+'"><span class="baz255-pou-ic">'+(ICO[p.ic]||ICO.spark)+'</span><span><b>'+esc(p.label)+'</b><small>'+esc(p.sub)+'</small></span></button>';
  }).join("")+'</div>';
  wire(slot);
}

/* ===== Dynamic Carousel & Social ===== */
function bazCleanUrlClient(raw){
  var u=String(raw||"").trim();
  for(var i=0;i<3;i++){
    var next=u.replace(/&#0?38;/g,"&").replace(/#038;/g,"&")
      .replace(/&amp;/gi,"&").replace(/&quot;/gi,'"');
    if(next===u)break;u=next;
  }
  try{
    var parsed=new URL(u);
    if(/(^|\.)bing\.com$/i.test(parsed.hostname)){
      var inner=parsed.searchParams.get("url")||"";
      if(!/^https?:\/\//i.test(inner))return "";
      parsed=new URL(inner);
      if(/(^|\.)bing\.com$/i.test(parsed.hostname))return "";
    }
    [].slice.call(parsed.searchParams.keys()).forEach(function(k){
      if(/^utm_/i.test(k)||/^(fbclid|wtsid|mibextid|rdid|share_url|gclid|msclkid)$/i.test(k))
        parsed.searchParams.delete(k);
    });
    return parsed.toString();
  }catch(_){return "";}
}
function bazFrameBlocked(url){
  try{
    var h=new URL(url).hostname.toLowerCase().replace(/^www\./,"");
    return h==="rezonodwes.com"||h.endsWith(".rezonodwes.com")||
           h==="lenouvelliste.com"||h.endsWith(".lenouvelliste.com");
  }catch(_){return false;}
}
window.__bazCleanUrl=bazCleanUrlClient;
window.__bazFrameBlocked=bazFrameBlocked;
/* Verified external social (L'union Suite Facebook): external intent only.
   No server scraping, no in-app iframe/reader fetch (Facebook blocks both). */
function bazExternalOnly(url){
  try{var h=new URL(url).hostname.toLowerCase().replace(/^www\./,"");
    return h==="facebook.com"||h.endsWith(".facebook.com");
  }catch(_){return false;}
}
window.__bazExternalOnly=bazExternalOnly;
function _bazCleanNewsHtml(s){
  if(!s)return "";
  var t=String(s)
    .replace(/<script[\s\S]*?<\/script>/gi," ")
    .replace(/<style[\s\S]*?<\/style>/gi," ")
    .replace(/<[^>]+>/g," ")
    .replace(/\b(?:class|href|src|aria-labelledby|aria-label|rel|target|data-[a-z0-9-]+|name)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi," ")
    .replace(/\bshare-(?:twitter|facebook|linkedin|whatsapp|telegram|email|pocket|print)[a-z0-9_-]*/gi," ")
    .replace(/\b(?:mastodon|bookstadon)@[a-z0-9._-]+|@[a-z0-9._-]+@[a-z0-9._-]+/gi," ")
    .replace(/#038;/g,"&").replace(/&amp;/gi,"&").replace(/&#8217;|&rsquo;/gi,"’")
    .replace(/&#8216;|&lsquo;/gi,"‘").replace(/&#8220;|&ldquo;/gi,"“")
    .replace(/&#8221;|&rdquo;/gi,"”").replace(/&#8211;|&ndash;/gi,"–")
    .replace(/&#8212;|&mdash;/gi,"—").replace(/&#8230;|&hellip;/gi,"…")
    .replace(/&nbsp;/gi," ").replace(/&quot;/gi,'"').replace(/&#0*39;/gi,"'")
    .replace(/&#(\d+);/g,function(_,n){var c=parseInt(n,10);return(c>=32&&c<1114112)?String.fromCodePoint(c):" ";})
    .replace(/&#x([0-9a-f]+);/gi,function(_,h){var c=parseInt(h,16);return(c>=32&&c<1114112)?String.fromCodePoint(c):" ";})
    .replace(/https?:\/\/\S+/gi," ")
    .replace(/\s{2,}/g," ").trim();
  return t;
}
window.__bazCleanNewsHtml=_bazCleanNewsHtml;
function openInTabReader(slot,item,onBack){
  item=Object.assign({},item,{
    title:_bazCleanNewsHtml(item.title||""),
    summary:_bazCleanNewsHtml(item.summary||item.snippet||""),
    url:bazCleanUrlClient(item.url||""),
    image:bazCleanUrlClient(item.image||"")
  });
  if(!slot)return;
  var place=item.place||(item.source&&/haiti|ayiti|alterpresse|lenouvelliste|voa|juno7/i.test(item.source)?"Pòtoprens, Ayiti":"Miami, Etazini");
  var dt=fmtKreyolDate(item.published_at||new Date().toISOString());
  var full=item.summary||item.title||"";
  var expanded=false;
  var targetLang=localStorage.getItem("baz_news_lang")||"ht";
  var srcLabel=_bazCleanNewsHtml(item.source||"BAZ")||"Sous orijinal";
  var preview=full.length>360?full.slice(0,360)+"…":full;
  slot.innerHTML='<button type="button" class="baz256-back" id="b256-back">← Retounen</button>'+
    '<div class="baz253-card" style="padding:14px">'+
    '<small class="baz253-eyebrow">'+esc(_bazCleanNewsHtml(item.tag||"NOUVÈL"))+'</small>'+
    '<h2 style="margin:6px 0 8px;font-size:17px;line-height:1.3">'+esc(item.title||"")+'</h2>'+
    (item.image?'<img src="'+esc(item.image)+'" alt="" referrerpolicy="no-referrer" style="width:100%;max-height:200px;object-fit:cover;border-radius:12px;margin-bottom:10px" onerror="this.remove()"/>':'')+
    '<div class="baz253-row" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">'+
    '<button type="button" class="baz253-btn alt" id="r-tr" style="padding:4px 10px;font-size:11.5px">Tradwi ('+esc(targetLang.toUpperCase())+')</button>'+
    '<select id="r-tr-lang" aria-label="Lang tradiksyon" style="background:var(--baz-t-btn-bg, rgba(255,255,255,.08));color:var(--baz-t-ink, #fff);border:1px solid var(--baz-t-line, rgba(255,255,255,.16));border-radius:8px;padding:4px 6px;font-size:11.5px">'+
    '<optgroup label="★ 5 Lang Priyorite">'+
    '<option value="ht"'+(targetLang==="ht"?" selected":"")+'>🇭🇹 Kreyòl Ayisyen</option>'+
    '<option value="fr"'+(targetLang==="fr"?" selected":"")+'>🇫🇷 Français</option>'+
    '<option value="es"'+(targetLang==="es"?" selected":"")+'>🇪🇸 Español</option>'+
    '<option value="pt"'+(targetLang==="pt"||targetLang==="pt-BR"?" selected":"")+'>🇧🇷 Português</option>'+
    '<option value="en"'+(targetLang==="en"?" selected":"")+'>🇺🇸 English</option></optgroup>'+
    '<option disabled>──────────</option>'+
    '<optgroup label="🌐 Lòt Lang">'+
    '<option value="de"'+(targetLang==="de"?" selected":"")+'>🇩🇪 Deutsch</option>'+
    '<option value="it"'+(targetLang==="it"?" selected":"")+'>🇮🇹 Italiano</option>'+
    '<option value="ar"'+(targetLang==="ar"?" selected":"")+'>🇸🇦 العربية</option>'+
    '<option value="zh"'+(targetLang==="zh"?" selected":"")+'>🇨🇳 中文</option>'+
    '<option value="ja"'+(targetLang==="ja"?" selected":"")+'>🇯🇵 日本語</option>'+
    '<option value="ko"'+(targetLang==="ko"?" selected":"")+'>🇰🇷 한국어</option>'+
    '<option value="hi"'+(targetLang==="hi"?" selected":"")+'>🇮🇳 हिन्दी</option>'+
    '<option value="ru"'+(targetLang==="ru"?" selected":"")+'>🇷🇺 Русский</option>'+
    '<option value="nl"'+(targetLang==="nl"?" selected":"")+'>🇳🇱 Nederlands</option>'+
    '<option value="sw"'+(targetLang==="sw"?" selected":"")+'>🇰🇪 Kiswahili</option></optgroup></select></div>'+
    '<p id="r-body" style="font-size:14px;line-height:1.55;margin:0 0 8px">'+esc(preview)+'</p>'+
    (full.length>360?'<button type="button" class="baz253-btn alt" id="r-expand" style="padding:4px 10px;font-size:12px;margin-bottom:8px">Li tout atik la</button>':'')+
    '<div class="msg-actions" style="border-top:1px solid rgba(255,255,255,.08)">'+
    '<button type="button" class="baz255-act-btn" id="r-spk" aria-label="Li">'+ICO.sound+'</button>'+
    '<button type="button" class="baz255-act-btn star" id="r-fav" aria-label="Sere">'+ICO.star+'</button>'+
    '<button type="button" class="baz255-act-btn" id="r-cp" aria-label="Kopye">'+ICO.copy+'</button>'+
    '<button type="button" class="baz255-act-btn" id="r-sh" aria-label="Pataje">'+ICO.share+'</button>'+
    '</div>'+
    '<div class="baz256-src-card"><small>LOKAL · '+esc(place.toUpperCase())+'</small>'+
    (item.url?'<a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer" style="color:#5eeab8;font-size:13px;font-weight:600;margin-top:2px;text-decoration:none">'+esc(srcLabel)+' ↗</a>':'<b>'+esc(srcLabel)+'</b>')+
    '<span>'+esc(dt)+'</span></div></div>';
  var payload=(item.title||"")+"\n"+full+"\n\nSous: "+srcLabel+" ("+dt+")";
  var bodyEl=slot.querySelector("#r-body");
  var expBtn=slot.querySelector("#r-expand");
  if(expBtn)expBtn.onclick=function(){
    expanded=!expanded;
    if(bodyEl)bodyEl.textContent=expanded?full:(full.length>360?full.slice(0,360)+"…":full);
    expBtn.textContent=expanded?"Redwi atik la":"Li tout atik la";
  };
  var langSel=slot.querySelector("#r-tr-lang");
  var trBtn=slot.querySelector("#r-tr");
  if(langSel)langSel.onchange=function(){
    targetLang=langSel.value;localStorage.setItem("baz_news_lang",targetLang);
    if(trBtn)trBtn.textContent="Tradwi ("+targetLang.toUpperCase()+")";
  };
  if(trBtn)trBtn.onclick=function(){
    var langNames={ht:"Kreyòl Ayisyen",fr:"Français",es:"Español",pt:"Português","pt-BR":"Português Brasileiro",en:"English",de:"Deutsch",it:"Italiano",ar:"Arabic",zh:"Chinese",ja:"Japanese",ko:"Korean",hi:"Hindi",ru:"Russian",nl:"Nederlands",sw:"Kiswahili"};
    ask("Tradwi epi rezime atik sa a nan "+(langNames[targetLang]||targetLang)+", ak yon ti analiz klè (pa mete lyen brit): "+item.title+". "+full.slice(0,900));
  };
  slot.querySelector("#b256-back").onclick=function(){if(onBack)onBack();};
  slot.querySelector("#r-spk").onclick=function(){if(window.__bazSpeakBazText)window.__bazSpeakBazText((item.title||"")+". "+full);};
  slot.querySelector("#r-fav").onclick=function(){this.classList.toggle("on");var s=lsGet("baz_favorites",[]);s.unshift({text:payload.slice(0,1200),at:new Date().toISOString()});lsSet("baz_favorites",s.slice(0,80));toast("Sove nan Pi Renmen");};
  slot.querySelector("#r-cp").onclick=function(){if(navigator.clipboard)navigator.clipboard.writeText(payload).catch(function(){});toast("Kopye");};
  slot.querySelector("#r-sh").onclick=function(){if(navigator.share)navigator.share({title:item.title||"BAZ",text:payload}).catch(function(){});else if(navigator.clipboard)navigator.clipboard.writeText(payload).catch(function(){});};
  if(item.url){
    fetch(apiBase+"/api/reader?url="+encodeURIComponent(item.url))
      .then(function(r){return r.ok?r.json():null})
      .then(function(d){
        if(d&&d.text&&bodyEl&&document.body.contains(bodyEl)){
          var clean=_bazCleanNewsHtml(d.text);
          if(clean.length>full.length){
            full=clean;
            bodyEl.textContent=expanded?full:(full.length>420?full.slice(0,420)+"…":full);
            if(full.length>420&&!slot.querySelector("#r-expand")){
              var nb=document.createElement("button");
              nb.type="button";nb.id="r-expand";nb.className="baz253-btn alt";
              nb.style.cssText="padding:4px 10px;font-size:12px;margin-bottom:8px";
              nb.textContent="Li tout atik la";
              nb.onclick=function(){
                expanded=!expanded;
                bodyEl.textContent=expanded?full:full.slice(0,420)+"…";
                nb.textContent=expanded?"Redwi atik la":"Li tout atik la";
              };
              bodyEl.insertAdjacentElement("afterend",nb);
            }
          }
        }
      }).catch(function(){});
  }
}
function dynMatches(x,filter){
  if(!filter||filter==="Tout")return true;
  var cat=x.category||"",tags=x.tags||[];
  if(cat===filter||tags.indexOf(filter)>=0)return true;
  var hay=((x.title||"")+" "+(x.summary||x.snippet||"")+" "+(x.source||"")).toLowerCase();
  var re={ "Nouvèl":/nouvèl|nouvel|news|ayiti|haiti/,
    "Espò":/espò|match|grenadye|foutbòl|nba|nfl/,
    "Meteyo":/meteyo|weather|lapli|tanperati/,
    "Kilti":/konpa|mizik|kilti|sinema|festival|kanaval/,
    "Dyaspora":/dyaspora|diaspora|miami|brooklyn|monreyal|boston/,
    "Istwa":/istwa|1804|dessalines/, "Mizik":/konpa|mizik|chante/,
    "Sinema":/sinema|film/, "Enfliyansè":/enfliyansè|tiktok|youtube/ }[filter];
  return re?re.test(hay):true;
}
function loadDynCarousel(slot,filter){
  if(!slot)return;
  slot._bazDynFilter=filter||slot._bazDynFilter||"Tout";
  var cached=null;try{cached=JSON.parse(localStorage.getItem("baz_discovery_cache")||"null")}catch(_){}
  var fallback=(cached&&cached.cards)||[];
  var curList=fallback;
  function paint(allItems){
    curList=allItems;
    var items=allItems.filter(function(x){return dynMatches(x,slot._bazDynFilter);});
    if(!items.length){
      slot.innerHTML='<small class="baz253-sub">Pa gen kat nan kategori '+
        esc(slot._bazDynFilter)+' kounye a — eseye Tout.</small>';
      return;
    }
    var list=items.concat(items);
    slot.innerHTML='<div class="baz-dyn-wrap"><div class="baz-dyn-track">'+list.map(function(x,i){
      var img=x.image?'<img src="'+esc(x.image)+'" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"/>':'';
      return '<button type="button" class="baz-dyn-card" data-ci="'+(i%items.length)+'" data-cat="'+esc(x.category||"")+'"><div class="baz-dyn-media">'+img+'<span class="baz-dyn-badge">'+esc(x.tag||x.category||"NOUVÒ")+'</span></div><div class="baz-dyn-body"><b>'+esc(x.title||"")+'</b><small>'+esc(x.source||"BAZ")+(x.published_at?" · "+esc(fmtKreyolDate(x.published_at)):"")+'</small></div></button>';
    }).join("")+'</div></div>';
    slot.querySelectorAll("[data-ci]").forEach(function(b){
      b.onclick=function(){
        if(slot._bazDragged){slot._bazDragged=false;return;}
        var shown=curList.filter(function(x){return dynMatches(x,slot._bazDynFilter);});
        var it=shown[+b.dataset.ci]||shown[0];
        if(it)openInTabReader(slot,it,function(){paint(curList);});
      };
    });
    /* Touch-drag left/right: pause auto-slide on touch-down, resume on release */
    var wrap=slot.querySelector(".baz-dyn-wrap"),track=slot.querySelector(".baz-dyn-track");
    if(wrap&&track){
      var startX=0,startScroll=0,dragging=false;
      wrap.style.overflowX="auto";
      wrap.addEventListener("pointerdown",function(ev){
        dragging=true;startX=ev.clientX;startScroll=wrap.scrollLeft;
        wrap.classList.add("is-paused");slot._bazDragged=false;
      });
      wrap.addEventListener("pointermove",function(ev){
        if(!dragging)return;
        var dx=ev.clientX-startX;
        if(Math.abs(dx)>8)slot._bazDragged=true;
        wrap.scrollLeft=startScroll-dx;
      });
      function endDrag(){
        if(!dragging)return;dragging=false;
        setTimeout(function(){wrap.classList.remove("is-paused");},1200);
      }
      wrap.addEventListener("pointerup",endDrag);
      wrap.addEventListener("pointercancel",endDrag);
      wrap.addEventListener("pointerleave",endDrag);
    }
  }
  if(fallback.length>=2){paint(fallback);
    var _ds=window.BazMediaHooks?window.BazMediaHooks.cacheStateFor("discovery",cached):null;
    if(_ds&&_ds.state==="stale"){var _dn=document.createElement("small");
      _dn.className="baz253-sub baz261-stale";_dn.textContent=window.BazMediaHooks.staleLabel(_ds);
      slot.appendChild(_dn);}}
  else slot.innerHTML='<small class="baz253-sub">Ap chaje nouvèl an dirèk...</small>';
  fetch(apiBase+"/api/discovery").then(function(r){return r.ok?r.json():null}).then(function(d){
    var cardsArr=(d&&(d.cards||d.items||d.results))||[];
    if(cardsArr.length>=2){try{localStorage.setItem("baz_discovery_cache",JSON.stringify({t:Date.now(),cards:cardsArr.slice(0,8)}))}catch(_){}paint(cardsArr.slice(0,8));}
    else if(fallback.length<2)slot.innerHTML='<small class="baz253-sub">Nouvèl pa disponib kounye a — koneksyon nesesè.</small>';
  }).catch(function(){if(fallback.length<2)slot.innerHTML='<small class="baz253-sub">Nouvèl pa disponib kounye a — koneksyon nesesè.</small>';});
}
function trackTopic(tag){
  if(!tag)return;
  var m=lsGet("baz_topic_clicks",{}),key=String(tag).replace(/^#/,"").trim();
  if(!key)return;m[key]=(+m[key]||0)+1;lsSet("baz_topic_clicks",m);
}
function getRankedHashtags(){
  var base=["Ayiti","Grenadye","Dyaspora","NouvèlSouAyiti","Konpa","Meteyo","NBA","KiltiAyisyen","Teknoloji","Biznis"];
  var scores={};base.forEach(function(t,i){scores[t]=Math.max(1,10-i)});
  var setup=lsGet("baz_setup",{});if(setup.city)scores[setup.city]=(scores[setup.city]||0)+14;if(setup.interest)scores[setup.interest]=(scores[setup.interest]||0)+16;
  var clicks=lsGet("baz_topic_clicks",{});Object.keys(clicks).forEach(function(t){scores[t]=(scores[t]||0)+clicks[t]*6});
  return Object.keys(scores).sort(function(a,b){return scores[b]-scores[a]}).slice(0,10);
}
function loadPersonalizedSocial(tagSlot,socSlot){
  var tags=getRankedHashtags(),topTag=tags[0]||"Ayiti",q=encodeURIComponent(topTag+" Haiti");
  if(tagSlot){
    tagSlot.innerHTML='<div class="baz-tag-row">'+tags.map(function(t,i){return '<button type="button" class="baz-tag-pill'+(i<2?' top':'')+'" data-tag="'+esc(t)+'">#'+esc(t)+'</button>'}).join("")+'</div>';
    tagSlot.querySelectorAll("[data-tag]").forEach(function(b){
      b.onclick=function(){
        var tg=b.dataset.tag;trackTopic(tg);
        var dyn=document.getElementById("b253-dyn-slot");
        if(dyn)openInTabReader(dyn,{title:"Koleksyon #"+tg,tag:"#"+tg,source:"Bagay Nèf · Koleksyon",place:tg==="Dyaspora"?"Miami · NY · Monreyal":"Pòtoprens, Ayiti",summary:"Filtre an dirèk pou #"+tg+" anndan Bagay Nèf. Tape sous anba a oswa retounen pou wè tout nouvèl yo.",url:"https://hn.algolia.com/?query="+encodeURIComponent(tg+" Haiti")},function(){loadDynCarousel(dyn);});
      };
    });
  }
  if(!socSlot)return;
  var links=[
    {cls:"fb",icon:"f",live:false,external:true,verified:true,group:"L'union Suite",title:"L'union Suite — Facebook",sub:"Sous sosyal verifye · Louvri nan Facebook ↗",url:"https://www.facebook.com/share/1ABNCjv1nY/"},
    {cls:"yt",icon:"YT",live:true,title:"Videyo an dirèk — #"+topTag,sub:"YouTube · Dènye videyo ak dirèk",url:"https://www.youtube.com/results?search_query="+q+"&sp=CAI%253D"},
    {cls:"sc",icon:"♪",live:false,title:"Mizik ki t ap pase — Konpa & "+topTag,sub:"YouTube Music · Pi cho kounye a",url:"https://music.youtube.com/search?q="+encodeURIComponent("Konpa "+topTag+" Haiti")},
    {cls:"tt",icon:"♫",live:true,title:"Videyo sosyal & kout — #"+topTag,sub:"Reels & Shorts pou enterè w",url:"https://www.youtube.com/results?search_query="+encodeURIComponent(topTag+" Haiti shorts")},
    {cls:"sp",icon:"SC",live:false,title:"Podcast & Son — "+topTag,sub:"SoundCloud · Emisyon ak mizik",url:"https://soundcloud.com/search?q="+q}
  ];
  socSlot.innerHTML='<div class="baz-soc-grid">'+links.map(function(l){
    return '<a class="baz-soc-card"'+(l.external?' data-baz-external-social="1" data-baz-group="'+esc(l.group||"")+'"':"")+' href="'+esc(l.url)+'" target="_blank" rel="noopener noreferrer"><span class="baz-soc-icon '+l.cls+'">'+l.icon+'</span><div class="baz-soc-body"><b>'+esc(l.title)+'</b><small>'+esc(l.sub)+'</small></div>'+(l.live?'<span class="baz-live-dot">LIVE</span>':'<span style="opacity:.5">↗</span>')+'</a>';
  }).join("")+'</div>';
}

/* ===== VIEWS: RECHÈCH, BAGAY NÈF, APRANN, PARAMÈT (SLIM), SETUP, ARTICLE ===== */
var V={
 recherche:function(){
  var d=openView("recherche",head("BAZ · EKSPLORE","Rechèch","Chat · Rechèch · Tach — sous Ayiti ak ofisyèl an premye.")+
   '<div class="baz253-seg"><button type="button" data-mode="Chat">Chat</button><button type="button" data-mode="Rechèch" class="on">Rechèch</button><button type="button" data-mode="Tach">Tach</button></div>'+
   '<div class="baz253-search-wrap">'+ICO.search+'<input class="baz253-input" id="b253q" placeholder="Chèche nouvèl, videyo, imaj, atik..."></div>'+
   '<div class="baz253-chips">'+["Tout","Nouvèl","Videyo","Son","Imaj","Atik"].map(function(t,i){return '<button type="button" data-tab="'+t+'" class="'+(i?"":"on")+'">'+t+"</button>"}).join("")+"</div>"+
   '<div id="b253-res-slot" style="margin:8px 0 12px"></div>'+
   '<div class="baz253-grid">'+[
    ["Nouvèl","Nouvèl sou Ayiti","Ki nouvèl jodi a Ayiti? Bay tit, sous ak dat.","news"],
    ["Videyo","Videyo Ayiti","Videyo resan sou Ayiti.","video"],
    ["Imaj","Imaj Pòtoprens","Pòtoprens Ayiti","img"],
    ["Atik","Rechèch pwofon","Fè rechèch pwofon site sou Ayiti jodi a.","book"]
   ].map(function(x){return '<button class="baz255-pou-card" type="button" data-rk="'+x[0]+'" data-q="'+esc(x[2])+'"><span class="baz255-pou-ic">'+ICO[x[3]]+'</span><span><b>'+x[1]+'</b><small>'+x[0]+'</small></span></button>'}).join("")+'</div>');
  if(!d)return;
  var tab="Tout", resSlot=d.querySelector("#b253-res-slot");
  function ytIdFrom(u){
    var m=String(u||"").match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/i);
    return m?m[1]:"";
  }
  function runInlineSearch(qv, modeTab){
    if(!resSlot||!qv)return;
    resSlot.innerHTML='<div class="baz253-card" style="padding:12px"><small class="baz253-sub">Ap chèche '+esc(modeTab)+': '+esc(qv)+'…</small></div>';
    var qSend=modeTab==="Videyo"?qv+" youtube":modeTab==="Son"?qv+" audio podcast":qv;
    fetch(apiBase+"/api/search",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({query:qSend,max_results:6})
    }).then(function(r){return r.ok?r.json():null;}).then(function(data){
      var list=(data&&(data.results||data.items))||[];
      if(!list.length){
        resSlot.innerHTML='<div class="baz253-card" style="padding:12px"><small class="baz253-sub">Pa gen rezilta an dirèk kounye a — tape pou mande BAZ.</small></div>';
        return;
      }
      var sum=data.summary||"";
      resSlot.innerHTML=(sum?'<div class="baz253-card" style="padding:11px 13px;margin-bottom:8px"><small class="baz253-eyebrow">REZIME IA</small><p class="baz253-sub" style="margin:4px 0 0;color:#eef2ff">'+esc(_bazCleanNewsHtml(sum).slice(0,320))+'</p></div>':"")+
        list.slice(0,6).map(function(it,i){
          var u=bazCleanUrlClient(it.url||""), img=bazCleanUrlClient(it.image||it.thumbnail||"");
          var ytId=ytIdFrom(u), isAudio=/\.(mp3|m4a|ogg|wav)(\?|$)/i.test(u);
          var title=_bazCleanNewsHtml(it.title||"Rezilta");
          var snip=_bazCleanNewsHtml(it.snippet||it.content||"").slice(0,180);
          var src=_bazCleanNewsHtml(it.source||"Sous")||"Sous";
          return '<div class="baz253-card baz-rc-card" data-ri="'+i+'" style="padding:12px;margin-bottom:8px">'+
            '<div style="display:flex;gap:10px;align-items:flex-start">'+
            (img||ytId?'<img src="'+esc(img||("https://i.ytimg.com/vi/"+ytId+"/hqdefault.jpg"))+'" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:84px;height:60px;object-fit:cover;border-radius:10px;flex:0 0 auto" onerror="this.remove()"/>':'')+
            '<div style="min-width:0;flex:1"><b style="display:block;font-size:13.5px;line-height:1.3">'+esc(title)+'</b>'+
            (snip?'<small class="baz253-sub" style="display:block;margin:4px 0 6px;line-height:1.4">'+esc(snip)+'</small>':'')+
            '<div class="baz253-row" style="gap:6px;flex-wrap:wrap">'+
            (ytId?'<button type="button" class="baz253-btn grad-warm" data-play-yt="'+esc(ytId)+'" style="padding:4px 9px;font-size:11.5px">▶ Apèsi videyo</button>':'')+
            (isAudio?'<audio controls preload="none" src="'+esc(u)+'" style="width:100%;height:32px;margin-top:4px"></audio>':'')+
            (u?'<a class="baz253-btn alt" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" style="padding:4px 9px;font-size:11.5px;text-decoration:none">'+esc(src)+' ↗</a>':'')+
            '</div></div></div><div class="baz-rc-embed"></div></div>';
        }).join("");
      resSlot.querySelectorAll("[data-play-yt]").forEach(function(btn){
        btn.onclick=function(){
          var id=btn.dataset.playYt, card=btn.closest(".baz-rc-card"), host=card&&card.querySelector(".baz-rc-embed");
          if(!host)return;
          var closePreview=function(){host.classList.remove("is-open");host.innerHTML="";btn.textContent="▶ Apèsi videyo";};
          if(host.innerHTML){closePreview();return;}
          host.classList.add("is-open");
          host._bazClosePreview=closePreview;
          host.innerHTML='<div style="margin-top:8px;border-radius:12px;overflow:hidden;border:1px solid var(--baz-t-line-hi,rgba(255,255,255,.16))">'+
            '<div class="baz180-yt-bar">'+
            '<button type="button" class="baz180-yt-back baz-rc-back" aria-label="Retounen">← Retounen</button>'+
            '<a class="baz180-yt-ext" href="https://www.youtube.com/watch?v='+esc(id)+'" target="_blank" rel="noopener noreferrer">YouTube ↗</a>'+
            '<button type="button" class="baz180-yt-close baz-rc-close" aria-label="Fèmen">✕ Fèmen</button></div>'+
            '<iframe src="https://www.youtube-nocookie.com/embed/'+esc(id)+'" style="width:100%;aspect-ratio:16/9;border:0;display:block" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>';
          btn.textContent="✕ Fèmen apèsi";
          var backFn=function(){if(typeof window.__bazBack==="function")window.__bazBack();else closePreview();};
          var bk=host.querySelector(".baz-rc-back");if(bk)bk.onclick=backFn;
          var cl=host.querySelector(".baz-rc-close");if(cl)cl.onclick=backFn;
        };
      });
    }).catch(function(){
      resSlot.innerHTML='<div class="baz253-card" style="padding:12px"><small class="baz253-sub">Koneksyon pa t disponib — eseye ankò.</small></div>';
    });
  }
  d.querySelectorAll("[data-tab]").forEach(function(b){b.onclick=function(){tab=b.dataset.tab;d.querySelectorAll("[data-tab]").forEach(function(x){x.classList.toggle("on",x===b)})}});
  d.querySelectorAll("[data-mode]").forEach(function(b){b.onclick=function(){
    d.querySelectorAll("[data-mode]").forEach(function(x){x.classList.toggle("on",x===b)});
    if(b.dataset.mode==="Chat"){closeAllPanels(true);var pi=document.getElementById("prompt-input");if(pi)pi.focus();}
    else if(b.dataset.mode==="Tach"){ask("Montre tach mwen yo epi ede m òganize jounen an.");}
  }});
  d.querySelector("#b253q").onkeydown=function(e){
    if(e.key==="Enter"&&e.target.value.trim()){
      var qv=e.target.value.trim();
      if(tab==="Imaj"){closeAllPanels(true);showVisualResultsInChat(qv,"imaj");}
      else runInlineSearch(qv,tab);
    }
  };
  d.querySelectorAll("[data-rk]").forEach(function(b){
    b.onclick=function(){
      if(b.dataset.rk==="Imaj"){closeAllPanels(true);showVisualResultsInChat(b.dataset.q,"imaj");}
      else if(b.dataset.rk==="Videyo"){runInlineSearch(b.dataset.q,"Videyo");}
      else runInlineSearch(b.dataset.q,b.dataset.rk);
    };
  });
 },
 bagay:function(){
  var d=openView("bagay",head("AN DIRÈK","Bagay Nèf","Nouvèl fre, sosyal, meteyo ak espò selon enterè w.")+
   '<div id="b253-tags-slot"></div>'+
   '<div class="baz253-chips">'+["Tout","Nouvèl","Espò","Meteyo","Kilti","Dyaspora"].map(function(t,i){return '<button type="button" class="'+(i?"":"on")+'" data-tagtrack="'+t+'" data-dynfilter="'+t+'">'+t+"</button>"}).join("")+"</div>"+
   '<div id="b253-dyn-slot"></div>'+
   '<h2>Sosyal &amp; Videyo an dirèk</h2><div id="b253-soc-slot"></div>'+
   '<h2>Meteyo</h2><div id="b253-wx-slot"></div>'+
   '<h2>Espò</h2><div id="b253-sp-slot"></div>'+
   '<div style="display:flex;align-items:center;justify-content:space-between;margin:14px 0 8px"><h2 style="margin:0">Pou ou</h2><button type="button" class="baz253-btn alt" id="b255-pou-edit" style="padding:5px 10px;font-size:11.5px">Chwazi 4</button></div>'+
   '<div id="b255-pou-slot"></div>');
  if(!d)return;
  wire(d);
  d.querySelectorAll("[data-tagtrack]").forEach(function(b){b.addEventListener("click",function(){
    trackTopic(b.dataset.tagtrack);
    d.querySelectorAll("[data-dynfilter]").forEach(function(x){x.classList.toggle("on",x===b)});
    var dyn=d.querySelector("#b253-dyn-slot");
    if(dyn)loadDynCarousel(dyn,b.dataset.dynfilter);
  })});
  d.querySelector("#b255-pou-edit").onclick=function(){openPouPicker(function(){renderPouGrid(d.querySelector("#b255-pou-slot"))})};
  loadPersonalizedSocial(d.querySelector("#b253-tags-slot"),d.querySelector("#b253-soc-slot"));
  loadDynCarousel(d.querySelector("#b253-dyn-slot"));
  loadWeatherCard(d.querySelector("#b253-wx-slot"));
  loadSportsCards(d.querySelector("#b253-sp-slot"));
  renderPouGrid(d.querySelector("#b255-pou-slot"));
 },
 aprann:function(){
  var score=+(localStorage.getItem("baz_quiz_score")||0);
  var item=nextQuizItem();
  var diffs=["Fasil","Mwayen","Difisil"];
  var lvl=localStorage.getItem("baz_quiz_diff")||(score>=100?"Difisil":score>=40?"Mwayen":"Fasil");
  if(diffs.indexOf(lvl)<0)lvl="Fasil";
  var gameShowOn=localStorage.getItem("baz_quiz_gameshow")==="1";
  var gsStreak=0;
  var CAT_LABELS={tout:"Konesans Jeneral",istwa:"Istwa Ayiti",jewografi:"Jewografi",kilti:"Kilti Ayisyen",lang:"Lang Kreyòl",matematik:"Matematik",syans:"Syans"};
  var HOST_INTROS=[
    function(cat,lv){return "Animatè BAZ: Benvini nan emisyon konesans! Men yon bèl kesyon "+cat+" (nivo "+lv+") — reflechi byen anvan w chwazi.";},
    function(cat,lv){return "Animatè BAZ: Limyè yo limen pou wonn "+cat+" sa a (nivo "+lv+"). Ann wè si w ka pran pwen yo!";},
    function(cat,lv){return "Animatè BAZ: Piblik la prè! Nou nan kategori "+cat+" (nivo "+lv+") — ki repons ou chwazi?";}
  ];
  function bazGameShowCue(ok){
    try{
      var AC=window.AudioContext||window.webkitAudioContext;
      if(!AC)return;
      var ctx=bazCelebrationSound._ctx||(bazCelebrationSound._ctx=new AC());
      if(ctx.state==="suspended"&&ctx.resume)ctx.resume();
      var baseVol=Number(localStorage.getItem("baz_sfx_volume")||40)/100;
      if(baseVol<=0)return;
      var vol=Math.min(0.18,baseVol*0.16);
      if(ok){
        // Celebratory host chime + brief soft applause shimmer (offline Web Audio)
        [523.25,659.25,783.99,1046.5,1318.5].forEach(function(freq,i){
          var o=ctx.createOscillator(),g=ctx.createGain();
          o.type="triangle";o.frequency.value=freq;
          g.gain.setValueAtTime(vol,ctx.currentTime+i*0.08);
          g.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+i*0.08+0.24);
          o.connect(g);g.connect(ctx.destination);
          o.start(ctx.currentTime+i*0.08);o.stop(ctx.currentTime+i*0.08+0.26);
        });
        var dur=0.55,buf=ctx.createBuffer(1,Math.floor(ctx.sampleRate*dur),ctx.sampleRate),ch=buf.getChannelData(0);
        for(var k=0;k<ch.length;k++){ch[k]=(Math.random()*2-1)*Math.sin(Math.PI*k/ch.length)*0.4;}
        var src=ctx.createBufferSource(),flt=ctx.createBiquadFilter(),ng=ctx.createGain();
        src.buffer=buf;flt.type="bandpass";flt.frequency.value=1400;flt.Q.value=0.9;
        ng.gain.setValueAtTime(vol*0.45,ctx.currentTime+0.12);
        ng.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+0.12+dur);
        src.connect(flt);flt.connect(ng);ng.connect(ctx.destination);
        src.start(ctx.currentTime+0.12);
      }else{
        [349.23,311.13,261.63].forEach(function(freq,i){
          var o=ctx.createOscillator(),g=ctx.createGain();
          o.type="sine";o.frequency.value=freq;
          g.gain.setValueAtTime(vol*0.85,ctx.currentTime+i*0.14);
          g.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+i*0.14+0.22);
          o.connect(g);g.connect(ctx.destination);
          o.start(ctx.currentTime+i*0.14);o.stop(ctx.currentTime+i*0.14+0.24);
        });
      }
    }catch(_){}
  }
  function burstConfetti(host){
    if(!host)return;
    var wrap=document.createElement("div");wrap.className="baz-gs-confetti";
    var cols=["#0ABA7A","#186BFF","#FFC24B","#FF5A2A","#e84393","#38bdf8"];
    for(var i=0;i<16;i++){
      var p=document.createElement("i");
      p.style.left=(6+Math.random()*88)+"%";
      p.style.background=cols[i%cols.length];
      p.style.animationDelay=(Math.random()*0.25).toFixed(2)+"s";
      wrap.appendChild(p);
    }
    host.appendChild(wrap);
    setTimeout(function(){wrap.remove();},1500);
  }
  var d=openView("aprann",head("APRANN & DEVWA","Aprann jodi a","Quiz ki chanje chak fwa, devwa etap pa etap, mo ak blag.")+
   '<div class="baz253-row" style="margin-bottom:10px;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">'+
   '<div class="baz-gs-controls">'+
   '<button type="button" class="baz253-score-pill" id="b255-q-score" title="Gade revizyon eskò" style="cursor:pointer;border:1px solid var(--baz-t-line-hi,rgba(255,255,255,.16))">★ Eskò: <b id="b253score">'+score+'</b></button>'+
   '<button type="button" class="baz-gs-toggle" id="b255-q-diff" title="Chanje nivo difikilte"><span id="b255-q-lvl">'+lvl+'</span> ▾</button>'+
   '<button type="button" class="baz-gs-toggle'+(gameShowOn?" on":"")+'" id="b255-q-gameshow" aria-pressed="'+gameShowOn+'" title="Aktive mòd emisyon jwèt">🎙️ Game-Show: <span id="b255-q-gs-lbl">'+(gameShowOn?"ON":"OFF")+'</span></button>'+
   '</div>'+
   '<button type="button" class="baz255-act-btn" id="b255-q-spk" aria-label="Li kesyon">'+ICO.sound+'</button></div>'+
   '<div class="baz253-chips" id="b255-q-cats">'+
     [["tout","Tout"],["istwa","Istwa"],["jewografi","Jewografi"],["kilti","Kilti"],
      ["lang","Lang"],["matematik","Matematik"],["syans","Syans"]]
     .map(function(c,i){return '<button type="button" data-qcat="'+c[0]+'" class="'+(i?"":"on")+'">'+c[1]+"</button>"}).join("")+"</div>"+
   '<div class="baz253-card baz253-quiz" id="b255-q-box"></div>'+
   '<h2>Kontinye aprann</h2><div id="b255-learn-detail"></div>'+
   '<div class="baz253-grid">'+[
    ["Devwa etap pa etap","Matematik · syans · lang","Ede m ak devwa m etap pa etap, pa ban m repons la touswit.","book"],
    ["Mo etranje","Pwononsyasyon ak egzanp","Aprann mwen yon mo etranje ak egzanp.","star"],
    ["Blag Kreyòl","Pwòp pou tout fanmi","Di m yon blag Kreyòl pwòp.","spark"],
    ["Istwa Ayiti","Kilti & jewografi","Rakonte m yon ti istwa sou Ayiti.","globe"]
   ].map(function(x){return '<button class="baz255-pou-card" type="button" data-learn="'+esc(x[0])+'" data-learn-q="'+esc(x[2])+'"><span class="baz255-pou-ic">'+ICO[x[3]]+'</span><span><b>'+x[0]+'</b><small>'+x[1]+'</small></span></button>'}).join("")+'</div>');
  if(!d)return;
  var qCat="tout",speakerOn=false,answered=false,currentQ=item;
  var diffBtn=d.querySelector("#b255-q-diff");
  if(diffBtn)diffBtn.onclick=function(){
    var ni=(diffs.indexOf(lvl)+1)%diffs.length;
    lvl=diffs[ni];
    localStorage.setItem("baz_quiz_diff",lvl);
    var le=d.querySelector("#b255-q-lvl");if(le)le.textContent=lvl;
    toast("Nivo: "+lvl);
    paintQ(nextQuizItem(qCat));
  };
  var gsBtn=d.querySelector("#b255-q-gameshow");
  if(gsBtn)gsBtn.onclick=function(){
    gameShowOn=!gameShowOn;
    try{localStorage.setItem("baz_quiz_gameshow",gameShowOn?"1":"0");}catch(_){}
    gsBtn.classList.toggle("on",gameShowOn);
    gsBtn.setAttribute("aria-pressed",String(gameShowOn));
    var lbl=d.querySelector("#b255-q-gs-lbl");if(lbl)lbl.textContent=gameShowOn?"ON":"OFF";
    toast(gameShowOn?"Mòd Game-Show aktive!":"Mòd Game-Show fèmen.");
    paintQ(currentQ||nextQuizItem(qCat));
  };
  function speakQ(qObj,hostIntro){
    if(window.__bazSpeakBazText)window.__bazSpeakBazText(
      (hostIntro?(hostIntro+" "):"")+qObj.q+" "+qObj.opts.map(function(o,i){
        return String.fromCharCode(65+i)+", "+o;}).join(". "));
  }
  function paintQ(qObj){
    currentQ=qObj;
    answered=false;
    var box=d.querySelector("#b255-q-box");if(!box)return;
    var catName=CAT_LABELS[qObj.cat]||qObj.cat;
    var hostIntro=gameShowOn?HOST_INTROS[Math.floor(Math.random()*HOST_INTROS.length)](catName,lvl):"";
    box.innerHTML=(gameShowOn?'<div class="baz-gs-host-banner" id="b255-gs-host">🎙️ '+esc(hostIntro)+'</div>':"")+
      '<small class="baz253-eyebrow" style="margin-bottom:4px">'+esc(qObj.cat.toUpperCase()+" · "+lvl.toUpperCase()+(gameShowOn?" · EMISYON":""))+'</small><b>'+esc(qObj.q)+'</b>'+
      qObj.opts.map(function(o,i){return '<button type="button" data-a="'+i+'"><span>'+String.fromCharCode(65+i)+". "+esc(o)+'</span></button>'}).join("")+
      '<div id="b255-gs-react"></div>'+
      '<p class="baz253-sub" id="b253fb" style="margin:8px 0 0"></p>';
    box.querySelectorAll("[data-a]").forEach(function(b){
      b.onclick=function(){
        if(answered)return;answered=true;
        var ok=+b.dataset.a===qObj.a;
        b.classList.add(ok?"good":"bad");
        if(!ok){
          var rightBtn=box.querySelector('[data-a="'+qObj.a+'"]');
          if(rightBtn)rightBtn.classList.add("good");
        }
        if(ok){
          gsStreak++;
          var pts=lvl==="Difisil"?20:lvl==="Mwayen"?15:10;
          score+=pts;
          localStorage.setItem("baz_quiz_score",score);
          d.querySelector("#b253score").textContent=score;
        }else{
          gsStreak=0;
        }
        var expl=qObj.src?(" "+qObj.src):"";
        var fbText;
        if(gameShowOn){
          fbText=ok
            ?("🎙️ Animatè BAZ: Bon Bagay! Se "+qObj.opts[qObj.a]+" toutbon — ou ranpòte "+(lvl==="Difisil"?20:lvl==="Mwayen"?15:10)+" pwen!"+(gsStreak>=2?" Seri "+gsStreak+" bon repons anfile!":"")+expl)
            :("🎙️ Animatè BAZ: Bon esè! Bon repons lan se "+qObj.opts[qObj.a]+"."+expl+" Kenbe tèt ou wo pou pwochen kesyon an.");
          var react=box.querySelector("#b255-gs-react");
          if(react){
            react.innerHTML='<div class="baz-gs-audience '+(ok?"ok":"bad")+'">'+(ok?("👏 Piblik la ap bat bravo!"+(gsStreak>=2?" · 🔥 Seri "+gsStreak:"")):"😮 Ooooh! Piblik la ankouraje w — pwochen an se pa w!")+'</div>';
            if(ok)burstConfetti(react);
          }
          bazGameShowCue(ok);
        }else{
          var praise=ok?["Bon Bagay! Se sa.","Bravo! Ou jwenn li.","Ekselan! Kontinye konsa."][Math.floor(Math.random()*3)]
                       :"Se pa sa — repons lan se "+qObj.opts[qObj.a]+".";
          fbText=praise+expl;
          bazCelebrationSound(ok);
        }
        d.querySelector("#b253fb").textContent=fbText;
        if(speakerOn&&window.__bazSpeakBazText)
          window.__bazSpeakBazText(fbText.replace(/^🎙️\s*/,""));
        box.querySelectorAll("[data-a]").forEach(function(x){x.disabled=true});
        setTimeout(function(){paintQ(nextQuizItem(qCat))},gameShowOn?4200:3200);
      };
    });
    var qs=d.querySelector("#b255-q-spk");
    if(qs){
      qs.setAttribute("aria-pressed",String(speakerOn));
      qs.onclick=function(){
        speakerOn=!speakerOn;
        qs.setAttribute("aria-pressed",String(speakerOn));
        qs.classList.toggle("on",speakerOn);
        if(speakerOn)speakQ(qObj,hostIntro);
        else if(window.__bazClearPlayback)window.__bazClearPlayback();
      };
      if(speakerOn&&!answered)speakQ(qObj,hostIntro);
    }
  }
  d.querySelectorAll("[data-qcat]").forEach(function(b){
    b.onclick=function(){
      qCat=b.dataset.qcat;
      d.querySelectorAll("[data-qcat]").forEach(function(x){
        x.classList.toggle("on",x===b);});
      paintQ(nextQuizItem(qCat));
    };
  });
  var HISTORY_DECK=[
    {d:"14 out 1791",t:"Seremoni Bwa Kayiman",b:"Bwa Kayiman te lanse revolisyon Ayisyen an kont esklavaj, dirije pa Boukman Dutty ak Cécile Fatiman."},
    {d:"18 novanm 1803",t:"Batay Vètyè",b:"Lame endijèn nan te bat lame franse a nan Okap, sa ki te louvri chemen pou endepandans Ayiti."},
    {d:"1ye janvye 1804",t:"Endepandans Ayiti",b:"Jean-Jacques Dessalines pwoklame endepandans Ayiti nan Gonayiv — premye repiblik nwa lib nan mond lan."},
    {d:"2 janvye",t:"Fèt Zansèt yo",b:"Chak 2 janvye, Ayiti selebre Fèt Zansèt yo (Jou Desandan) pou onore ewo ak zansèt ki te goumen pou libète."},
    {d:"18 me 1803",t:"Fèt Drapo",b:"Nan Akayè, Catherine Flon te koud premye drapo ble ak wouj Ayiti — senbòl inite ak diyite."}
  ];
  var histIdx=0;
  var LEARN_INLINE={
    "Devwa etap pa etap":"Ann fè devwa a etap pa etap: 1) Li kesyon an oswa voye yon foto/nòt vwa. 2) Di sa w konprann. 3) Eseye premye etap la. BAZ ap gide w san l pa ba w repons la touswit.",
    "Mo etranje":"Mo jodi a: schedule — pwononsyasyon Kreyòl: skèdjoul. Egzanp: M gen yon skèdjoul chaje demen. Tape Koute pou tande l, apre repete l awotvwa.",
    "Blag Kreyòl":"Poukisa pwason an pa janm ale lekòl? Paske li pè yo pran l nan filè devwa! Yon ti blag pwòp pou tout fanmi an.",
    "Istwa Ayiti":HISTORY_DECK[0].d+" — "+HISTORY_DECK[0].t+": "+HISTORY_DECK[0].b
  };
  var LEARN_SPEECH={
    "Mo etranje":"Mo jodi a se skèdjoul. Egzanp: M gen yon skèdjoul chaje demen. Repete l awotvwa: skèdjoul."
  };
  function renderHistoryDeck(detail){
    var h=HISTORY_DECK[histIdx%HISTORY_DECK.length];
    detail.innerHTML='<div class="baz253-card baz-hist-deck" id="b255-hist-card" style="padding:14px;touch-action:pan-y">'+
      '<small class="baz253-eyebrow">ISTWA AYITI · '+(histIdx%HISTORY_DECK.length+1)+'/'+HISTORY_DECK.length+' (Glise ← →)</small>'+
      '<b style="display:block;margin-top:4px">'+esc(h.d+" — "+h.t)+'</b>'+
      '<p class="baz253-sub" style="margin:8px 0">'+esc(h.b)+'</p>'+
      '<div class="baz253-row" style="gap:6px;flex-wrap:wrap">'+
      '<button type="button" class="baz253-btn alt" id="h-prev" style="padding:4px 10px">←</button>'+
      '<button type="button" class="baz253-btn grad-warm" id="b255-learn-speak">Koute</button>'+
      '<button type="button" class="baz253-btn alt" id="h-next" style="padding:4px 10px">→</button>'+
      '<button type="button" class="baz253-btn alt" id="b255-learn-ask">Plis detay</button></div></div>';
    var card=detail.querySelector("#b255-hist-card"),sx=0;
    if(card){
      card.addEventListener("touchstart",function(e){sx=e.touches[0].clientX;},{passive:true});
      card.addEventListener("touchend",function(e){
        var dx=e.changedTouches[0].clientX-sx;
        if(Math.abs(dx)>40){histIdx=(histIdx+(dx<0?1:HISTORY_DECK.length-1))%HISTORY_DECK.length;renderHistoryDeck(detail);}
      },{passive:true});
    }
    var hp=detail.querySelector("#h-prev"),hn=detail.querySelector("#h-next");
    if(hp)hp.onclick=function(){histIdx=(histIdx+HISTORY_DECK.length-1)%HISTORY_DECK.length;renderHistoryDeck(detail);};
    if(hn)hn.onclick=function(){histIdx=(histIdx+1)%HISTORY_DECK.length;renderHistoryDeck(detail);};
    var sp=detail.querySelector("#b255-learn-speak");
    if(sp)sp.onclick=function(){if(window.__bazSpeakBazText)window.__bazSpeakBazText(h.d+", "+h.t+". "+h.b);};
    var ak=detail.querySelector("#b255-learn-ask");
    if(ak)ak.onclick=function(){ask("Rakonte m plis detay sou "+h.t+" ("+h.d+") nan istwa Ayiti.");};
  }
  d.querySelectorAll("[data-learn]").forEach(function(b){
    b.onclick=function(){
      var detail=d.querySelector("#b255-learn-detail");
      var title=b.dataset.learn,text=LEARN_INLINE[title]||b.dataset.learnQ;
      if(!detail)return;
      if(title==="Istwa Ayiti"){
        renderHistoryDeck(detail);
        detail.scrollIntoView({behavior:"smooth",block:"nearest"});
        return;
      }
      var isDevwa=title==="Devwa etap pa etap";
      detail.innerHTML='<div class="baz253-card" style="padding:14px">'+
        '<b>'+esc(title)+'</b><p class="baz253-sub" style="margin:8px 0">'+esc(text)+'</p>'+
        (isDevwa?'<div class="baz253-row" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">'+
          '<button type="button" class="baz253-btn alt" id="b255-devwa-mic">Nòt Vwa</button>'+
          '<button type="button" class="baz253-btn alt" id="b255-devwa-cam">Foto Devwa</button>'+
          '<input type="file" id="b255-devwa-file" accept="image/*" capture="environment" style="display:none"/></div>':'')+
        '<div class="baz253-row"><button type="button" class="baz253-btn grad-warm" id="b255-learn-speak">Koute</button>'+
        '<button type="button" class="baz253-btn alt" id="b255-learn-ask">Mande BAZ plis</button></div></div>';
      var sp=detail.querySelector("#b255-learn-speak");
      if(sp)sp.onclick=function(){
        if(window.__bazSpeakBazText)window.__bazSpeakBazText(LEARN_SPEECH[title]||text);};
      var ak=detail.querySelector("#b255-learn-ask");
      if(ak)ak.onclick=function(){ask(b.dataset.learnQ);};
      if(isDevwa){
        var dm=detail.querySelector("#b255-devwa-mic");
        if(dm)dm.onclick=function(){
          closeAllPanels(true);
          var mb=document.getElementById("mic-btn")||document.querySelector("[data-action='mic']");
          if(mb)mb.click();
          toast("Pale devwa w la pou BAZ analize l etap pa etap.");
        };
        var dc=detail.querySelector("#b255-devwa-cam"),df=detail.querySelector("#b255-devwa-file");
        if(dc&&df){
          dc.onclick=function(){df.click();};
          df.onchange=function(){
            var f=df.files&&df.files[0];if(!f)return;
            toast("Foto devwa chwazi: "+f.name+" — ap voye bay BAZ...");
            var inp=document.getElementById("prompt-input");
            if(inp){inp.value="Ede m rezoud devwa ki nan foto sa a ("+f.name+") etap pa etap.";closeAllPanels(true);inp.focus();}
          };
        }
      }
      detail.scrollIntoView({behavior:"smooth",block:"nearest"});
    };
  });
  paintQ(item);
  wire(d);
 },
 settings:function(){V.paramet()},
 paramet:function(){
  var setup=lsGet("baz_setup",{}),rp=lsGet("baz_region_profile",{});
  var theme=document.documentElement.getAttribute("data-theme")||"navy";
  var unit=localStorage.getItem("baz_wx_unit")||"C";
  var autoSpeak=localStorage.getItem("baz_auto_speak")!=="false";
  var wakeOn=localStorage.getItem("baz_wake_word_enabled")==="true";
  var handsOn=localStorage.getItem("baz_handsfree_enabled")==="true";
  var redMotion=localStorage.getItem("baz_reduced_motion")==="true";
  var rate=localStorage.getItem("baz_speech_rate")||"0.95";
  var voice=localStorage.getItem("baz_fatiman_voice")||"female2";
  var wxCities=getWxCities();
  var netTxt=navigator.onLine?"Konekte":"Òflayn";
  var d=openView("paramet",head("PARAMÈT","Paramèt","Tout paramèt sove otomatikman sou aparèy la.")+
   '<div class="baz255-grp-title">Pwofil &amp; Lang</div><div class="baz255-grp">'+
    '<button type="button" class="baz255-row" id="p-lang">'+ICO.globe+'<span class="lbl">Lang</span><span class="val">'+esc(setup.lang||"Kreyòl")+'</span><span class="chev">›</span></button>'+
    '<button type="button" class="baz255-row" id="p-reg">'+ICO.user+'<span class="lbl">Pèsonalite &amp; Rejyon</span><span class="val">'+esc(rp.place||setup.city||"Ayiti")+'</span><span class="chev">›</span></button>'+
    '<button type="button" class="baz255-row" id="p-name">'+ICO.user+'<span class="lbl">Non ou</span><span class="val">'+esc(localStorage.getItem("baz_user_name")||"Ajoute")+'</span><span class="chev">›</span></button>'+
   '</div>'+
   '<div class="baz255-grp-title">Vwa &amp; Pale</div><div class="baz255-grp">'+
    '<button type="button" class="baz255-row" id="p-voice">'+ICO.sound+'<span class="lbl">Vwa chwazi</span><span class="val">'+esc(voice)+'</span><span class="chev">›</span></button>'+
    '<button type="button" class="baz255-row" id="p-auto">'+ICO.book+'<span class="lbl">Li atik otomatik</span><span class="baz255-switch'+(autoSpeak?" on":"")+'"></span></button>'+
   '</div>'+
   '<div class="baz255-grp-title">Mikwo &amp; Koute</div><div class="baz255-grp">'+
    '<button type="button" class="baz255-row" id="p-wake">'+ICO.mic+'<span class="lbl">Hey Baz wake word</span><span class="baz255-switch'+(wakeOn?" on":"")+'"></span></button>'+
    '<button type="button" class="baz255-row" id="p-hf">'+ICO.mic+'<span class="lbl">Men lib (hold B)</span><span class="baz255-switch'+(handsOn?" on":"")+'"></span></button>'+
   '</div>'+
   '<div class="baz255-grp-title">Aparans</div><div class="baz255-grp">'+
    '<button type="button" class="baz255-row" id="p-theme">'+ICO.sun+'<span class="lbl">Tèm</span><span class="val">'+esc(theme)+'</span><span class="chev">›</span></button>'+
    '<button type="button" class="baz255-row" id="p-mot">'+ICO.spark+'<span class="lbl">Animasyon redui</span><span class="baz255-switch'+(redMotion?" on":"")+'"></span></button>'+
   '</div>'+
   '<div class="baz255-grp-title">Kontni &amp; Rejyon</div><div class="baz255-grp">'+
    '<button type="button" class="baz255-row" id="p-pou">'+ICO.task+'<span class="lbl">Widget Pou ou</span><span class="val">4 chwazi</span><span class="chev">›</span></button>'+
    '<button type="button" class="baz255-row" id="p-wx">'+ICO.sun+'<span class="lbl">Meteyo kote</span><span class="val">'+wxCities.length+'/3</span><span class="chev">›</span></button>'+
    '<button type="button" class="baz255-row" id="p-unit">'+ICO.sun+'<span class="lbl">Inite tanperati</span><span class="val">°'+esc(unit)+'</span><span class="chev">›</span></button>'+
   '</div>'+
   '<div class="baz255-grp-title">Koneksyon</div><div class="baz255-grp">'+
    '<div class="baz255-row">'+ICO.wifi+'<span class="lbl">Eta rezo</span><span class="val">'+netTxt+'</span></div>'+
    '<div class="baz255-row">'+ICO.sound+'<span class="lbl">Vwa Fatiman offline</span><span class="val">Pare</span></div>'+
    '<button type="button" class="baz255-row" id="p-upd">'+ICO.spark+'<span class="lbl">Mizajou aplikasyon</span><span class="val" style="color:#5eeab8">Mete ajou</span></button>'+
   '</div>'+
   '<div class="baz255-grp-title">Avanse</div><div class="baz255-grp">'+
    '<button type="button" class="baz255-row" id="p-adv">'+ICO.help+'<span class="lbl">Dyagnostik &amp; Reset</span><span class="chev">›</span></button>'+
   '</div>');
  if(!d)return;
  d.querySelector("#p-lang").onclick=function(){V.setup()};
  d.querySelector("#p-reg").onclick=function(){V.setup()};
  d.querySelector("#p-name").onclick=function(){var n=window.prompt("Non ou:",localStorage.getItem("baz_user_name")||"");if(n!==null){localStorage.setItem("baz_user_name",n.trim());V.paramet();}};
  d.querySelector("#p-voice").onclick=function(){
    var vs=["female2","female1","female3","man1","man2"],cur=localStorage.getItem("baz_fatiman_voice")||"female2";
    var nx=vs[(vs.indexOf(cur)+1)%vs.length];localStorage.setItem("baz_fatiman_voice",nx);toast("Vwa: "+nx);V.paramet();
  };
  d.querySelector("#p-auto").onclick=function(){var v=!autoSpeak;localStorage.setItem("baz_auto_speak",String(v));autoSpeak=v;this.querySelector(".baz255-switch").classList.toggle("on",v);};
  d.querySelector("#p-wake").onclick=function(){var v=!wakeOn;localStorage.setItem("baz_wake_word_enabled",String(v));wakeOn=v;this.querySelector(".baz255-switch").classList.toggle("on",v);try{if(window.AndroidSystem&&window.AndroidSystem.setWakeWordEnabled)window.AndroidSystem.setWakeWordEnabled(v);}catch(_){}};
  d.querySelector("#p-hf").onclick=function(){var v=!handsOn;localStorage.setItem("baz_handsfree_enabled",String(v));handsOn=v;this.querySelector(".baz255-switch").classList.toggle("on",v);};
  d.querySelector("#p-theme").onclick=function(){
    var ts=["navy","emerald","light"],cur=document.documentElement.getAttribute("data-theme")||"navy";
    var nx=ts[(ts.indexOf(cur)+1)%ts.length];document.documentElement.setAttribute("data-theme",nx);localStorage.setItem("baz_theme",nx);try{if(window.AndroidSystem&&window.AndroidSystem.setThemePref)window.AndroidSystem.setThemePref(nx);}catch(_){}
    toast("Tèm: "+nx);V.paramet();
  };
  d.querySelector("#p-mot").onclick=function(){var v=!redMotion;localStorage.setItem("baz_reduced_motion",String(v));redMotion=v;this.querySelector(".baz255-switch").classList.toggle("on",v);};
  d.querySelector("#p-pou").onclick=function(){openPouPicker()};
  d.querySelector("#p-wx").onclick=function(){openWxManager()};
  d.querySelector("#p-unit").onclick=function(){var nx=unit==="F"?"C":"F";localStorage.setItem("baz_wx_unit",nx);unit=nx;toast("Inite: °"+nx);V.paramet();};
  d.querySelector("#p-upd").onclick=function(){try{if(window.AndroidSystem&&window.AndroidSystem.checkForUpdates){window.AndroidSystem.checkForUpdates();toast("Ap verifye mizajou...");return;}}catch(_){}toast("Ou sou dènye vèsyon an.");};
  d.querySelector("#p-adv").onclick=function(){
    var bSrc="web";try{if(window.AndroidSystem&&window.AndroidSystem.getBundleSource)bSrc=window.AndroidSystem.getBundleSource();}catch(_){}
    var nat="native="+APP_VER+" bundle="+APP_VER+" source="+bSrc;
    try{if(window.AndroidTTS&&window.AndroidTTS.getNativeDiag)nat=window.AndroidTTS.getNativeDiag();}catch(_){}
    openModal('<h3 style="margin:0 0 8px">Avanse &amp; Dyagnostik</h3><p class="baz253-sub" style="word-break:break-word">'+esc(nat)+'</p><div class="baz253-row" style="margin-top:10px"><button type="button" class="baz253-btn alt" id="adv-rst">Reset setup</button><button type="button" class="baz253-btn grad-warm" data-mclose="1">Fèmen</button></div>');
    var rb=document.getElementById("adv-rst");if(rb)rb.onclick=function(){localStorage.removeItem("baz_setup_done");toast("Setup reset");};
  };
 },
 setup:function(){
  var s=lsGet("baz_setup",{}),rp=lsGet("baz_region_profile",{});
  var REG=[["haiti_pap","Ayiti · Pòtoprens"],["haiti_north","Ayiti · Okap / Nò"],["haiti_south","Ayiti · Okay / Jakmèl"],["south_fl","South FL (Miami)"],["sw_fl","SWFL (Fort Myers)"],["nyc","New York (Flatbush)"],["boston","Boston"],["montreal","Monreyal (CA)"],["paris","Pari (FR)"],["dr","Seng Domeng (DR)"],["chile","Santyago (CL)"],["brazil","São Paulo (BR)"],["bahamas","Nasò (BS)"]];
  var d=openView("setup",head("KONFIGIRASYON & DYALÈK","Bon Bagay!","Baz ou, toujou la. Chwazi rejyon Ayiti, dyaspora oswa ZIP.")+
   '<div class="baz253-setup-card"><h2>Kòd postal (ZIP)</h2><div class="baz253-row"><input class="baz253-input" id="b253zip" inputmode="numeric" maxlength="5" placeholder="Egz: 33150, 11226" value="'+esc(rp.zip||"")+'" style="flex:1;padding-left:14px"/><button class="baz253-btn" type="button" id="b253ziplk">Jwenn</button></div><p class="baz253-sub" id="b253rpinfo" style="margin:6px 0 0">'+(rp.dialect_notes?esc(rp.dialect_notes):"Tape ZIP ou oswa chwazi yon rejyon.")+'</p></div>'+
   '<div class="baz253-setup-card"><h2>Rejyon Ayiti &amp; Dyaspora</h2><div class="baz253-chips">'+REG.map(function(x){return '<button type="button" data-reg="'+x[0]+'" class="'+(rp.region_id===x[0]?"on":"")+'">'+x[1]+"</button>"}).join("")+"</div></div>"+
   '<div class="baz253-setup-card"><h2>Lang</h2><div class="baz253-chips">'+["Kreyòl","Français","English","Español","Português"].map(function(x){return '<button type="button" data-lang="'+x+'" class="'+(s.lang===x?"on":"")+'">'+x+"</button>"}).join("")+"</div></div>"+
   '<div class="baz253-row"><button class="baz253-btn grad-warm" type="button" id="b253done">Sove &amp; Kontinye</button></div>');
  if(!d)return;
  function applyProfile(p){rp=p;lsSet("baz_region_profile",p);s.city=p.place||s.city;lsSet("baz_setup",s);d.querySelector("#b253rpinfo").textContent="✓ "+(p.place||"")+" ("+(p.dialect_name||"")+")";d.querySelectorAll("[data-reg]").forEach(function(x){x.classList.toggle("on",x.dataset.reg===p.region_id)});}
  d.querySelector("#b253ziplk").onclick=function(){var z=String(d.querySelector("#b253zip").value||"").replace(/\D/g,"").slice(0,5);if(z.length!==5){d.querySelector("#b253rpinfo").textContent="Antre 5 chif (egz: 33150).";return;}fetch(apiBase+"/api/location/profile?zip="+z).then(function(r){return r.ok?r.json():null}).then(function(p){if(p)applyProfile(p)}).catch(function(){toast("Pa ka konekte kounye a.")});};
  d.querySelectorAll("[data-reg]").forEach(function(b){b.onclick=function(){fetch(apiBase+"/api/location/profile?region="+encodeURIComponent(b.dataset.reg)).then(function(r){return r.ok?r.json():null}).then(function(p){if(p)applyProfile(p)}).catch(function(){s.city=b.textContent;lsSet("baz_setup",s);});}});
  d.querySelectorAll("[data-lang]").forEach(function(b){b.onclick=function(){s.lang=b.dataset.lang;lsSet("baz_setup",s);d.querySelectorAll("[data-lang]").forEach(function(x){x.classList.toggle("on",x===b)});}});
  d.querySelector("#b253done").onclick=function(){localStorage.setItem("baz_setup_done","1");closeAllPanels(true);};
 },
 article:function(){
  var last=document.querySelector("#chat-stream .msg-assistant:last-of-type");
  var txt=last?last.innerText:"Mande BAZ yon kesyon oswa ouvri yon atik pou li l an antye isit la.";
  var d=openView("article",head("ATIK","Atik BAZ","Lekti pwòp ak sous anba.")+
   '<div class="baz253-article-body">'+esc(txt.slice(0,6000))+'</div>'+
   '<div class="baz253-row" style="margin-top:12px"><button class="baz253-btn grad-warm" type="button" data-q="Li atik sa a awotvwa an antye">Li awotvwa</button><button class="baz253-btn alt" type="button" id="art-copy">Kopye</button></div>');
  if(!d)return;
  var cp=d.querySelector("#art-copy");if(cp)cp.onclick=function(){try{navigator.clipboard.writeText(txt);toast("Kopye ✓");}catch(_){}};
  wire(d);
 }
};

/* ===== C.1 WIRE TOP-RIGHT ... OVERFLOW MENU (Nouvo diskisyon / Sere / Pataje / Efase / Paramèt) ===== */
function syncLayoutBounds(){
  try{
    var r=document.documentElement.style;
    var tb=document.querySelector(".topbar");
    var cw=document.querySelector(".composer-wrap");
    var nv=document.querySelector(".baz253-nav");
    if(tb)r.setProperty("--header-h",Math.ceil(tb.getBoundingClientRect().height)+"px");
    if(cw&&nv){
      var cwTop=cw.getBoundingClientRect().top;
      var gap=Math.max(180,Math.ceil(window.innerHeight-cwTop)+10);
      r.setProperty("--nav-h","0px");
      r.setProperty("--composer-h",gap+"px");
    }
  }catch(_){}
}
function wireOverflowMenu(){
  var btn=document.getElementById("baz-overflow-btn"), menu=document.getElementById("baz-overflow-menu");
  if(!btn||!menu||menu.dataset.baz255==="1")return;
  menu.dataset.baz255="1";
  menu.innerHTML=
    '<button type="button" role="menuitem" data-ov="new">'+ICO.plus+'<span>Nouvo diskisyon</span></button>'+
    '<button type="button" role="menuitem" data-ov="save">'+ICO.star+'<span>Sere</span></button>'+
    '<button type="button" role="menuitem" data-ov="share">'+ICO.share+'<span>Pataje</span></button>'+
    '<button type="button" role="menuitem" data-ov="clear">'+ICO.trash+'<span>Efase</span></button>'+
    '<button type="button" role="menuitem" data-ov="settings">'+ICO.sliders+'<span>Paramèt</span></button>';
  btn.addEventListener("click",function(e){
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    var wasHidden=menu.hidden;
    closeAllPanels(false);
    menu.hidden=!wasHidden;
    btn.setAttribute("aria-expanded",String(wasHidden));
  },true);
  menu.querySelectorAll("[data-ov]").forEach(function(it){
    it.addEventListener("click",function(e){
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      menu.hidden=true;btn.setAttribute("aria-expanded","false");
      var act=it.dataset.ov;
      if(act==="new"||act==="clear"){var cb=document.getElementById("clear-chat-btn");if(cb)cb.click();toast(act==="new"?"Nouvo diskisyon":"Efase ✓");}
      else if(act==="save"){var last=document.querySelector("#chat-stream .msg-assistant:last-of-type");var fav=lsGet("baz_favorites",[]);if(last)fav.unshift({text:last.innerText.slice(0,500),at:new Date().toISOString()});lsSet("baz_favorites",fav.slice(0,80));toast("Sere nan Pi Renmen ★");}
      else if(act==="share"){var t=document.getElementById("chat-stream")?.innerText||"BAZ";if(navigator.share)navigator.share({title:"BAZ",text:t.slice(0,400)}).catch(function(){});else toast("Kopye pou pataje");}
      else if(act==="settings"){V.paramet();}
    },true);
  });
}

function initFloatPP(){
  if(document.getElementById("baz-float-pp"))return;
  var btn=document.createElement("button");btn.id="baz-float-pp";btn.className="baz-float-pp";btn.type="button";btn.setAttribute("aria-label","Poz oswa rekòmanse vwa BAZ");
  var paused=false;
  function draw(){btn.classList.toggle("paused",paused);btn.innerHTML='<span class="pp-dot"></span>'+(paused?'<svg viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"/></svg><span>Rekòmanse</span>':'<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg><span>Poz</span>');}
  draw();
  btn.onclick=function(){
    if(window.__bazTogglePlayback){
      var r=window.__bazTogglePlayback();
      if(r==="paused"){paused=true;draw();return;}
      if(r==="resumed"){paused=false;draw();return;}
    }
    var aud=document.querySelector("audio");
    if(aud&&!aud.paused){aud.pause();paused=true;draw();return;}
    if(aud&&aud.paused&&aud.currentTime>0){
      aud.currentTime=Math.max(0,aud.currentTime-1);
      aud.play().catch(function(){});paused=false;draw();return;
    }
    if(window.speechSynthesis&&(speechSynthesis.speaking||speechSynthesis.paused)){
      if(speechSynthesis.paused){speechSynthesis.resume();paused=false;}else{speechSynthesis.pause();paused=true;}draw();return;
    }
    var sb=document.getElementById("stop-voice-btn");if(sb&&!sb.hidden){sb.click();paused=false;draw();}
  };
  document.body.appendChild(btn);
  setInterval(function(){
    var cm=document.getElementById("chat-main"),st=(cm&&cm.getAttribute("data-baz-state"))||"idle";
    var sb=document.getElementById("stop-voice-btn");
    var active=(st==="speaking")||(sb&&!sb.hidden)||(window.speechSynthesis&&(speechSynthesis.speaking||speechSynthesis.paused));
    if(!active)paused=false;
    btn.classList.toggle("visible",Boolean(active));
    if(active)draw();
  },320);
}
function nav(){
  if(document.querySelector(".baz253-nav"))return;
  var n=document.createElement("nav");n.className="baz253-nav";n.setAttribute("aria-label","Navigasyon BAZ");
  var items=[["home","Akèy",ICO.home],["recherche","Rechèch",ICO.search],["bagay","Bagay Nèf",ICO.spark],["aprann","Aprann",ICO.book],["settings","Paramèt",ICO.sliders]];
  n.innerHTML=items.map(function(x,i){return '<button type="button" data-v="'+x[0]+'" class="'+(i?"":"on")+'">'+x[2]+'<span>'+x[1]+'</span></button>'}).join("");
  document.body.appendChild(n);
  n.querySelectorAll("button").forEach(function(b){b.onclick=function(){
    var k=b.dataset.v;
    if(k==="home"){closeAllPanels(true);window.scrollTo({top:0,behavior:"smooth"});}
    else if(k==="settings"){V.paramet();}
    else V[k]();
  }});
}
function rail(){
  if(document.querySelector(".baz253-rail"))return;
  var r=document.createElement("aside");r.className="baz253-rail";
  r.innerHTML='<div class="baz253-eyebrow"><span class="dot"></span>Sous &amp; Kat</div><div id="b253-rail-wx"></div>';
  document.body.appendChild(r);
  if(window.innerWidth>=1024)loadWeatherCard(r.querySelector("#b253-rail-wx"));
}
function side(){
  var h=document.getElementById("history-list");if(!h||document.getElementById("baz253-side"))return;
  var d=document.createElement("div");d.id="baz253-side";d.className="baz253-side-group";
  var links=[["Pi Renmen",ICO.star],["Koleksyon",ICO.folder],["Bagay Nèf",ICO.spark],["Paramèt",ICO.sliders]];
  d.innerHTML=links.map(function(x){return '<button class="baz253-side-item" type="button" data-sl="'+x[0]+'">'+x[1]+'<span>'+x[0]+'</span></button>'}).join("");
  h.parentNode.insertBefore(d,h);
  d.querySelectorAll("[data-sl]").forEach(function(b){
    b.onclick=function(){
      var s=b.dataset.sl;
      if(s==="Bagay Nèf")V.bagay();
      else if(s==="Paramèt"||s==="Koleksyon"||s==="Pi Renmen")V.paramet();
      else ask("Montre "+s+" mwen yo");
    };
  });
}

/* Close any open panel when tapping composer or pressing Escape */
function wireGlobalRetract(){
  var cw=document.querySelector(".composer-wrap");
  if(cw)cw.addEventListener("pointerdown",function(){if(activePanelKey)closeAllPanels(true);});
  var hb=document.getElementById("history-btn");
  if(hb)hb.addEventListener("click",function(){
    var v=document.querySelector(".baz253-view");if(v)v.remove();
    removeScrim();activePanelKey=null;
    var sd=document.getElementById("settings-drawer");if(sd)sd.hidden=true;
    var om=document.getElementById("baz-overflow-menu");if(om)om.hidden=true;
    setTimeout(side,120);
  },true);
  document.addEventListener("keydown",function(e){if(e.key==="Escape")closeAllPanels(true);});
  // Intercept image/video queries in chat so BAZ returns visual cards, never "pa ka voye imaj"
  var cf=document.getElementById("chat-form");
  if(cf&&!cf.dataset.baz255img){
    cf.dataset.baz255img="1";
    cf.addEventListener("submit",function(e){
      var pi=document.getElementById("prompt-input");
      var q=(pi&&pi.value||"").trim();
      if(/^(chèche |montre |voye |jwenn |ban m )?(yon )?(imaj|foto|videyo)\b/i.test(q)){
        e.preventDefault();e.stopImmediatePropagation();
        var isVid=/videyo/i.test(q);
        pi.value="";
        showVisualResultsInChat(q,isVid?"videyo":"imaj");
      }
    },true);
  }
}

/* Real-Time Streaming Voice Client */
window.__bazStreamVoice = {
  apiBase: apiBase,
  async transcribeFast(audioBlob, language) {
    var lang = (!language || language === "auto") ? "ht" : language;
    var fd = new FormData(); fd.append("file", audioBlob, "voice.webm"); fd.append("language", lang);
    try { var _rp2 = JSON.parse(localStorage.getItem("baz_region_profile") || "{}"); if (_rp2.region_id) fd.append("region", _rp2.region_id); } catch (_) {}
    var _h = {}; try { var _k2 = (localStorage.getItem("baz_openrouter_key") || "").trim(); if (_k2) _h["x-baz-openrouter-key"] = _k2; } catch (_) {}
    var ctl = new AbortController(); var tm = setTimeout(function(){ try { ctl.abort(); } catch (_) {} }, 8000);
    try {
      var r = await fetch(apiBase + "/api/transcribe", { method: "POST", body: fd, headers: _h, signal: ctl.signal });
      if (!r.ok) throw new Error("transcribe HTTP " + r.status);
      var d = await r.json();
      var txt = String((d && (d.corrected_transcript || d.raw_transcript)) || "").trim();
      var loop = /^(\[music\]|\(music\)|♪+|\.+|thank you( for watching)?\.?|thanks for watching\.?|please subscribe\.?)$/i.test(txt)
        || /(.{3,24}?)\s*(?:,\s*|\s+)\1(?:\s*(?:,\s*|\s+)\1){2,}/i.test(txt);
      if (d && (d.stt_gibberish || d.stt_noise_loop || loop)) {
        d.corrected_transcript = "";
        d.stt_gibberish = true;
      }
      return d;
    } finally {
      clearTimeout(tm);
    }
  },
  async translateFast(text, targetLang) {
    var r = await fetch(apiBase + "/api/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text, target_lang: targetLang || "ht" }) });
    if (!r.ok) throw new Error("translate HTTP " + r.status);
    return r.json();
  },
  async streamChat(opts) {
    opts = opts || {};
    var autoRead = opts.autoSpeak !== false && (!window.BazStreamTTS || window.BazStreamTTS.autoReadEnabled(localStorage));
    var pipe = (autoRead && window.BazStreamTTS) ? window.BazStreamTTS.createPipeline({
      speak: function (txt, cb) { if (typeof window.__bazSpeakBazText === "function") window.__bazSpeakBazText(txt, cb); else cb.onEnd(); },
      prepare: function (txt) { try { if (window.NativeBridge && window.NativeBridge.prewarm) window.NativeBridge.prewarm(txt, localStorage.getItem("baz_fatiman_voice") || "female2", parseFloat(localStorage.getItem("baz_speech_rate") || "0.95"), parseFloat(localStorage.getItem("baz_speech_pitch") || "0.90")); } catch (_) {} return txt; },
      pauseCurrent: function () { if (window.__bazPausePlaybackForListen) window.__bazPausePlaybackForListen("user-pause"); },
      resumeCurrent: function () { if (window.__bazResumePlayback) window.__bazResumePlayback(); },
      onMetrics: function (m) { try { localStorage.setItem("baz269_stream_metrics", JSON.stringify(m)); localStorage.setItem("baz268_stream_metrics", JSON.stringify(m)); } catch (_) {} if (opts.onMetrics) opts.onMetrics(m); }
    }) : null;
    window.__baz268Pipeline = pipe;
    var r = await fetch(apiBase + "/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(Object.assign({ message: opts.message || "", history: opts.history || [], language: opts.language || "ht", research_mode: Boolean(opts.research_mode), region_profile: lsGet("baz_region_profile", null) }, opts.payload || {})), signal: opts.signal });
    if (!r.ok || !r.body) throw new Error("stream HTTP " + r.status);
    var reader = r.body.getReader(), dec = new TextDecoder(), buf = "", evName = "message", finalData = null;
    while (true) {
      var chunk = await reader.read(); if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true }); var lines = buf.split("\n"); buf = lines.pop() || "";
      for (var i = 0; i < lines.length; i++) {
        var ln = lines[i].trim(); if (!ln) { evName = "message"; continue; }
        if (ln.indexOf("event:") === 0) { evName = ln.slice(6).trim(); continue; }
        if (ln.indexOf("data:") === 0) { try { var data = JSON.parse(ln.slice(5).trim()); if (evName === "token") { if (pipe) pipe.token(); if (opts.onToken) opts.onToken(data.text || ""); } else if (evName === "sentence") { if (opts.onSentence) opts.onSentence(data); if (pipe) pipe.push(data.tts_text || data.text || "", data.index); } else if (evName === "done") { finalData = data; if (pipe) pipe.close(); if (opts.onDone) opts.onDone(data); } else if (evName === "error" && opts.onError) opts.onError(data); } catch (_) {} }
      }
    }
    return finalData;
  }
};

function init(){
  nav();rail();side();initFloatPP();wireOverflowMenu();wireGlobalRetract();
  syncLayoutBounds();
  window.addEventListener("resize",syncLayoutBounds);
  var pi=document.getElementById("prompt-input");
  if(pi){
    try{var savedDraft=localStorage.getItem("baz_composer_draft")||"";if(savedDraft&&!pi.value)pi.value=savedDraft;}catch(_){}
    pi.addEventListener("input",function(){try{localStorage.setItem("baz_composer_draft",pi.value.slice(0,1500));}catch(_){}});
  }
  mountNuggetCarousel();upgradeMsgActions();
  var st=document.getElementById("chat-stream");
  if(st)new MutationObserver(function(){mountNuggetCarousel();upgradeMsgActions();}).observe(st,{childList:true,subtree:true});
  try{
    var lastScr=localStorage.getItem("baz_last_screen");
    if(lastScr&&lastScr!=="home"&&V[lastScr])setTimeout(function(){V[lastScr]()},80);
  }catch(_){}
}
window.__baz253.open=function(k){if(V[k])V[k]()};
window.__baz253.backStack=function(){return _backStack.slice();};
window.__bazBack=function(){
  var barSug=document.getElementById("baz-bar-suggest");
  if(barSug&&!barSug.hidden){if(typeof window.__bazCloseBarSuggest==="function")window.__bazCloseBarSuggest();else barSug.hidden=true;return "bar-suggest";}
  var more=document.getElementById("baz-msg-more-sheet");
  if(more){more.remove();var mbd=document.getElementById("baz-msg-more-bd");if(mbd)mbd.remove();return "more";}
  var sheet=document.querySelector(".baz258-sheet-wrap");
  if(sheet){sheet.remove();return "sheet";}
  var lb=document.querySelector(".baz260-lightbox");
  if(lb){lb.remove();return "lightbox";}
  var frame=document.querySelector(".baz258-frame-wrap");
  if(frame){frame.remove();return "frame";}
  var rcEmbed=document.querySelector(".baz-rc-embed.is-open");
  if(rcEmbed){if(typeof rcEmbed._bazClosePreview==="function")rcEmbed._bazClosePreview();else{rcEmbed.classList.remove("is-open");rcEmbed.innerHTML="";}return "rc-yt";}
  var modal=document.querySelector(".baz255-modal-wrap");
  if(modal){modal.remove();return "modal";}
  var det=document.querySelector(".baz203-detail");
  if(det){det.remove();return "detail";}
  var inlineYt=document.querySelector(".baz180-media.is-open");
  if(inlineYt){if(typeof inlineYt._bazCloseInline==="function")inlineYt._bazCloseInline();else{inlineYt.classList.remove("is-open");inlineYt.innerHTML="";}return "inline-yt";}
  var drawer=document.getElementById("settings-drawer");
  if(drawer&&!drawer.hidden){drawer.hidden=true;return "drawer";}
  if(activePanelKey){
    var prev=_backStack.pop();
    if(prev&&V[prev]){
      _backNav=true;
      try{V[prev]();}finally{_backNav=false;}
      return "panel:"+prev;
    }
    _backStack.length=0;
    closeAllPanels(true);
    return "home";
  }
  var now=Date.now();
  if(now-_rootBackAt<2500){_rootBackAt=0;return "exit";}
  _rootBackAt=now;
  toast("Glise/peze ankò pou sòti nan BAZ");
  return "toast";
};
window.addEventListener("popstate",function(){
  var r=window.__bazBack();
  if(r!=="exit"){
    try{history.pushState({bazPanel:activePanelKey||"home"},"");}catch(_){}
  }
});
window.__baz253.ask=ask;
window.__baz253.close=function(){closeAllPanels(true)};
window.__baz253.loadWeather=loadWeatherCard;
window.__baz253.loadCarousel=loadDynCarousel;
window.__baz253.showVisual=showVisualResultsInChat;
window.__baz253.openPouPicker=openPouPicker;
window.__baz253.openWxManager=openWxManager;
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();


/* ===== BAZ 2.5.8/258 consolidated: full-page tabs, panel law, drawer,
   dropdowns, score review, interest rotation, Moun k ap fè bagay,
   in-app media frames, sports 1-2 recap rule, cleanup. ===== */
(function baz258(){"use strict";if(window.__baz258)return;window.__baz258={};
function esc(s){return String(s||"").replace(/[&<>\"]/g,function(m){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]})}
function lsGet(k,fb){try{var v=localStorage.getItem(k);return v?JSON.parse(v):fb}catch(_){return fb}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(_){}}
var STAR='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.8-4.4 4.2 1.1 6L12 16.7 6.5 19.6l1.1-6L3.2 9.4l6.1-.8z"/></svg>';

/* --- Cleanup at source level (DOM proof): banner, pencil FAB, emoji --- */
function cleanup(){
  document.querySelectorAll("#baz-festive-banner,.baz-festive,[id*='pencil'],.edit-fab,.pencil-fab").forEach(function(e){e.remove()});
  var hb=document.getElementById("history-settings-btn");
  if(hb&&!hb.dataset.b258){hb.dataset.b258="1";hb.innerHTML="Paramèt &amp; Konektè";
    hb.onclick=function(){var hs=document.getElementById("history-sidebar");if(hs)hs.hidden=true;
      var bd=document.getElementById("history-backdrop");if(bd)bd.hidden=true;
      var nav=document.querySelector('.baz253-nav button[data-v="settings"]');if(nav)nav.click();
      setTimeout(function(){var v=document.querySelector('.baz253-view[data-panel="paramet"]');
        if(v){var rows=v.querySelectorAll(".baz255-grp-title");rows.forEach(function(r){if(/Koneksyon/.test(r.textContent))r.scrollIntoView({block:"start"})});}},350);};}
  /* Offline pill: show once on change, then header status only */
  var pill=document.getElementById("baz-offline-banner");
  if(pill&&!pill.dataset.b258){pill.dataset.b258="1";
    pill.textContent=navigator.onLine?"Konekte — sous an dirèk disponib":"Òflayn — vwa Fatiman aktif";
    setTimeout(function(){pill.remove()},4000);}
  /* Kreyol proofread + wording in visible text */
  document.querySelectorAll(".baz253-view .val,.baz255-row .lbl").forEach(function(e){
    if(e.textContent.trim()==="man1")e.textContent="Gason 1";
    if(e.textContent.trim()==="female2")e.textContent="Fanm 2";
    if(e.textContent.trim()==="female1")e.textContent="Fanm 1";
    if(e.textContent.trim()==="female3")e.textContent="Fanm 3";
    if(e.textContent.trim()==="man2")e.textContent="Gason 2";});
}

/* --- Full-page law: view open => body class, composer/chat hidden (CSS) --- */
function syncPage(){
  var v=document.querySelector(".baz253-view");
  var key=v?v.dataset.panel:"";
  document.body.classList.toggle("baz258-page",!!v&&key!=="paramet"&&key!=="setup");
  document.body.classList.toggle("baz258-paramet",!!v&&(key==="paramet"||key==="setup"));
  if(v&&key==="bagay")enhanceBagay(v);
  if(v&&key==="aprann")enhanceAprann(v);
  if(v&&key==="paramet")enhanceParamet(v);
  cleanup();
}
new MutationObserver(function(){syncPage()}).observe(document.body,{childList:true,subtree:false});
setInterval(cleanup,3000);

/* --- Choice sheets S/M/L: anchored dropdown or larger scrollable sheet --- */
function choiceSheet(title,options,current,onPick,size){
  var old=document.querySelector(".baz258-sheet-wrap");if(old)old.remove();
  var w=document.createElement("div");w.className="baz258-sheet-wrap";
  w.innerHTML='<div class="baz258-sheet baz258-'+(size||"s")+'" role="dialog" aria-modal="true" aria-label="'+esc(title)+'">'+
    '<div class="baz258-sheet-head"><b>'+esc(title)+'</b><button type="button" class="baz258-x" aria-label="Fèmen">✕</button></div>'+
    '<div class="baz258-sheet-body">'+options.map(function(o){
      return '<button type="button" class="baz258-choice'+(o[0]===current?" on":"")+'" data-v="'+esc(o[0])+'"><span>'+esc(o[1])+'</span>'+
      (o[2]?'<button type="button" class="baz258-preview" data-pv="'+esc(o[0])+'" aria-label="Tande egzanp">▶</button>':"")+
      '<span class="baz258-check">'+(o[0]===current?"✓":"")+'</span></button>'}).join("")+'</div></div>';
  document.body.appendChild(w);
  function close(){w.remove()}
  w.addEventListener("click",function(e){if(e.target===w)close()});
  w.querySelector(".baz258-x").onclick=close;
  w.querySelectorAll(".baz258-preview").forEach(function(b){b.onclick=function(e){e.stopPropagation();
    try{localStorage.setItem("baz_fatiman_voice",b.dataset.pv)}catch(_){}
    if(window.__bazSpeakBazText)window.__bazSpeakBazText("Bon Bagay! Mwen se Baz ou, toujou la.");};});
  w.querySelectorAll(".baz258-choice").forEach(function(b){b.onclick=function(){onPick(b.dataset.v);close()}});
  var sel=w.querySelector(".baz258-choice.on");if(sel)sel.scrollIntoView({block:"center"});
  return w;
}
var VOICES=[["female2","Fanm 2 (defò)",1],["female1","Fanm 1",1],["female3","Fanm 3",1],["man1","Gason 1",1],["man2","Gason 2",1]];
var THEMES=[["nwa-vet","Nwa Vèt"],["lavann-kle","Lavann Klè"],["ve-lannwit","Vè Lannwit"],["navy","BAZ Navy"],["light","Off-White"],["ayiti-ble-wouj","Ayiti Ble-Wouj"],["soley-leve","Solèy Leve"],["lanme-karayib","Lanmè Karayib"],["kafe-kreyol","Kafe Kreyòl"],["bwa-kayiman","Bwa Kayiman"],["kanaval","Kanaval"],["papye-ansyen","Papye Ansyen"],["nwa-pi","Nwa Pi OLED"]];
function enhanceParamet(v){
  if(v.dataset.b258)return;v.dataset.b258="1";
  function row(id){return v.querySelector("#"+id)}
  function setVal(id,txt){var r=row(id);if(r){var s=r.querySelector(".val");if(s)s.textContent=txt}}
  var LANG_CHOICES=[
    ["ht","🇭🇹 Kreyòl Ayisyen (Defo)"],
    ["fr","🇫🇷 Français"],
    ["es","🇪🇸 Español"],
    ["pt","🇧🇷 Português"],
    ["en","🇺🇸 English"],
    ["__div__","— Tout Lòt Lang (Inivèsèl) —"],
    ["auto","🌐 Otomatik (Tout lang)"],
    ["de","🇩🇪 Deutsch"],
    ["it","🇮🇹 Italiano"],
    ["ar","🇸🇦 العربية (Arabic)"],
    ["zh","🇨🇳 中文 (Chinese)"],
    ["ja","🇯🇵 日本語 (Japanese)"],
    ["ko","🇰🇷 한국어 (Korean)"],
    ["hi","🇮🇳 हिन्दी (Hindi)"],
    ["ru","🇷🇺 Русский"],
    ["nl","🇳🇱 Nederlands"],
    ["sw","🇰🇪 Kiswahili"]
  ];
  var lang=row("p-lang");if(lang){
    var curCode=localStorage.getItem("baz_lang")||"ht";
    var curHit=LANG_CHOICES.find(function(x){return x[0]===curCode;});
    if(curHit)setVal("p-lang",curHit[1].replace(/^[^\wÀ-ÿ]+\s*/,""));
    lang.onclick=function(e){e.stopPropagation();
      var cur=localStorage.getItem("baz_lang")||"ht";
      var sheet=choiceSheet("Lang (5 Priyorite + Tout Lang)",LANG_CHOICES.filter(function(x){return x[0]!=="__div__";}),cur,function(val){
        if(!val||val==="__div__")return;
        try{localStorage.setItem("baz_lang",val);}catch(_){}
        var sel=document.getElementById("language-select");
        if(sel){sel.value=val;sel.dispatchEvent(new Event("change",{bubbles:true}));}
        var hit=LANG_CHOICES.find(function(x){return x[0]===val;});
        var lbl=hit?hit[1].replace(/^[^\wÀ-ÿ]+\s*/,""):val;
        var s=lsGet("baz_setup",{});s.lang=lbl;lsSet("baz_setup",s);setVal("p-lang",lbl);},"l");
      if(sheet){
        var btns=sheet.querySelectorAll(".baz258-choice");
        if(btns.length>5){
          var div=document.createElement("div");
          div.className="baz-lang-div";
          div.textContent="Tout Lòt Lang (Inivèsèl)";
          btns[5].parentNode.insertBefore(div,btns[5]);
        }
      }
    };
  }
  var voice=row("p-voice");if(voice)voice.onclick=function(e){e.stopPropagation();
    choiceSheet("Vwa",VOICES,localStorage.getItem("baz_fatiman_voice")||"female2",function(val){
      localStorage.setItem("baz_fatiman_voice",val);
      setVal("p-voice",(VOICES.find(function(x){return x[0]===val})||[])[1]||val);},"m");};
  var theme=row("p-theme");if(theme){
    var curT=document.documentElement.getAttribute("data-theme")||"navy";
    setVal("p-theme",(THEMES.find(function(x){return x[0]===curT})||[])[1]||curT);
    theme.onclick=function(e){e.stopPropagation();
      choiceSheet("Tèm",THEMES,document.documentElement.getAttribute("data-theme")||"navy",function(val){
        try{localStorage.removeItem("baz_accent_custom");document.documentElement.style.removeProperty("--baz-t-accent");}catch(_){}
        if(window.__bazApplyTheme)window.__bazApplyTheme(val);
        else{document.documentElement.setAttribute("data-theme",val);localStorage.setItem("baz_theme",val);}
        try{if(window.AndroidSystem&&window.AndroidSystem.setThemePref)window.AndroidSystem.setThemePref(val)}catch(_){}
        setVal("p-theme",(THEMES.find(function(x){return x[0]===val})||[])[1]||val);},"l");};}
  var name=row("p-name");if(name)name.onclick=function(e){e.stopPropagation();
    var w=choiceSheet("Non ou",[],"",function(){},"s");
    w.querySelector(".baz258-sheet-body").innerHTML=
      '<input class="baz258-input" id="b258-name" maxlength="40" placeholder="Non ou" value="'+esc(localStorage.getItem("baz_user_name")||"")+'">'+
      '<button type="button" class="baz253-btn grad-warm" id="b258-name-save" style="margin-top:10px;width:100%">Sove</button>';
    w.querySelector("#b258-name-save").onclick=function(){
      var n=w.querySelector("#b258-name").value.trim();localStorage.setItem("baz_user_name",n);
      setVal("p-name",n||"Ajoute");w.remove();};};
  var pou=row("p-pou");if(pou){var lbl=pou.querySelector(".val");
    if(lbl)lbl.textContent=(lsGet("baz_pou_ou_all",[]).length||4)+" chwazi · ap vire";}
}

/* --- Aprann score review --- */
function enhanceAprann(v){
  var pill=v.querySelector(".baz253-score-pill");
  if(pill&&!pill.dataset.b258){pill.dataset.b258="1";pill.style.cursor="pointer";
    pill.title="Gade revizyon eskò";
    pill.onclick=function(){
      var hist=lsGet("baz_quiz_history",[]),score=+(localStorage.getItem("baz_quiz_score")||0);
      var ok=hist.filter(function(h){return h.ok}).length;
      var cats={};hist.forEach(function(h){cats[h.cat]=cats[h.cat]||[0,0];cats[h.cat][1]++;if(h.ok)cats[h.cat][0]++});
      var streak=0;for(var i=hist.length-1;i>=0;i--){if(hist[i].ok)streak++;else break}
      var w=choiceSheet("Revizyon Eskò",[],"",function(){},"m");
      w.querySelector(".baz258-sheet-body").innerHTML=
        '<p class="baz253-sub">Eskò: <b>'+score+'</b> · Bon: '+ok+'/'+hist.length+' · Seri: '+streak+'</p>'+
        Object.keys(cats).map(function(c){return '<div class="baz258-choice"><span>'+esc(c)+'</span><span>'+cats[c][0]+'/'+cats[c][1]+'</span></div>'}).join("")+
        (hist.length?hist.slice(-8).reverse().map(function(h){return '<div class="baz258-choice"><span>'+(h.ok?"✓":"✕")+" "+esc(h.q)+'</span></div>'}).join(""):'<p class="baz253-sub">Pokò gen istwa — reponn kèk kesyon.</p>')+
        '<button type="button" class="baz253-btn alt" id="b258-qreset" style="margin-top:10px">Reset eskò</button>';
      w.querySelector("#b258-qreset").onclick=function(){localStorage.setItem("baz_quiz_score","0");lsSet("baz_quiz_history",[]);w.remove();
        var s=v.querySelector("#b253score");if(s)s.textContent="0";};};}
  /* record answers */
  if(!v.dataset.b258q){v.dataset.b258q="1";
    v.addEventListener("click",function(e){
      var b=e.target.closest&&e.target.closest("#b255-q-box [data-a]");if(!b)return;
      setTimeout(function(){var fb=v.querySelector("#b253fb");var box=v.querySelector("#b255-q-box");
        var q=box?box.querySelector("b"):null;var cat=box?box.querySelector(".baz253-eyebrow"):null;
        var hist=lsGet("baz_quiz_history",[]);
        hist.push({q:q?q.textContent:"",cat:cat?cat.textContent.toLowerCase():"jeneral",
          ok:b.classList.contains("good")||!!(fb&&/Bon Bagay|Bravo|Ekselan/.test(fb.textContent)),t:Date.now()});
        lsSet("baz_quiz_history",hist.slice(-200));},60);});}
}

/* --- Interest cards: choose ALL, 4 slots rotate staggered, pin max 3 --- */
var POU_ALL_KEY="baz_pou_ou_all",POU_PIN_KEY="baz_pou_ou_pins";
function pouSelected(){
  var all=lsGet(POU_ALL_KEY,null);
  if(!all){all=lsGet("baz_pou_ou_4",["sport","weather","culture","diaspora"]);lsSet(POU_ALL_KEY,all)}
  return all;
}
var rotIdx=0,rotTimer=null;
function enhanceBagay(v){
  if(v.dataset.b258)return;v.dataset.b258="1";
  /* Moun k ap fè bagay section */
  if(!v.querySelector("#b258-moun")){
    var sec=document.createElement("div");sec.id="b258-moun";
    sec.innerHTML='<h2>Spotlight</h2><p class="baz253-sub" style="margin:-6px 0 8px">Moun k ap Fè Diferans &amp; Trend</p>'+
      '<div class="baz253-chips">'+["Tout","Istwa","Mizik","Sinema","Enfliyansè","Espò","Lafwa","Mòd","Biznis","Dyaspora"].map(function(c,i){
        return '<button type="button" data-mcat="'+c+'" class="'+(i?"":"on")+'">'+c+'</button>'}).join("")+'</div>'+
      '<div class="baz258-moun-row" id="b258-moun-row"></div>';
    var wx=v.querySelector("#b253-wx-slot");
    if(wx&&wx.parentNode)wx.parentNode.insertBefore(sec,wx.previousSibling&&wx.previousSibling.tagName==="H2"?wx.previousSibling:wx);
    else v.querySelector(".baz253-view-inner").appendChild(sec);
    loadMoun(sec.querySelector("#b258-moun-row"),"Tout");
    sec.querySelectorAll("[data-mcat]").forEach(function(b){b.onclick=function(){
      sec.querySelectorAll("[data-mcat]").forEach(function(x){x.classList.toggle("on",x===b)});
      loadMoun(sec.querySelector("#b258-moun-row"),b.dataset.mcat);};});
  }
  /* Pou ou rotation note + timer */
  var edit=v.querySelector("#b255-pou-edit");
  if(edit)edit.textContent="Chwazi tout";
  startRotation(v);
}
function startRotation(v){
  if(rotTimer)clearInterval(rotTimer);
  var reduced=localStorage.getItem("baz_reduced_motion")==="true";
  rotTimer=setInterval(function(){
    if(!document.body.contains(v)||document.hidden)return;
    if(localStorage.getItem("baz_reduced_motion")==="true"&&reduced)return;
    var sel=pouSelected(),pins=lsGet(POU_PIN_KEY,[]);
    if(sel.length<=4)return;
    var slot=v.querySelector("#b255-pou-slot");if(!slot)return;
    var cards=slot.querySelectorAll(".baz255-pou-card");if(cards.length<4)return;
    /* rotate one non-pinned slot at a time (staggered) */
    var idx=rotIdx%4;rotIdx++;
    if(pins.length>=4)return;
    var card=cards[idx];if(card&&card.dataset.pinned)return;
    card.classList.add("baz258-flip");
    setTimeout(function(){card.classList.remove("baz258-flip")},450);
  },7000);
}
function loadMoun(row,cat){
  if(!row)return;
  row.innerHTML='<small class="baz253-sub">Ap chèche moun k ap fè bagay...</small>';
  var q=cat==="Tout"?"Haitian personalities trending positive culture music diaspora":
    "Haitian "+cat+" personalities trending positive";
  fetch(((document.getElementById("api-url-input")||{}).value||"")+"/api/search",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({query:q,tab:"tout"})}).then(function(r){return r.ok?r.json():null})
  .then(function(d){
    var items=((d&&(d.results||d.items))||[]).slice(0,8);
    if(!items.length){row.innerHTML='<small class="baz253-sub">Pa gen rezilta kounye a — eseye yon lòt kategori.</small>';return}
    row.innerHTML=items.map(function(it,i){
      var img=it.image||it.thumbnail||"";
      return '<button type="button" class="baz258-moun-card" data-mi="'+i+'">'+
        (img?'<img src="'+esc(img)+'" alt="" loading="lazy" onerror="this.remove()">':'<span class="baz258-moun-ph">'+STAR+'</span>')+
        '<b>'+esc(it.title||"")+'</b><small>'+esc(it.source||"")+(it.date?" · "+esc(it.date):"")+'</small></button>'}).join("");
    row.querySelectorAll("[data-mi]").forEach(function(b){b.onclick=function(){
      openMediaFrame(items[+b.dataset.mi]);};});
  }).catch(function(){row.innerHTML='<small class="baz253-sub">Koneksyon nesesè pou Moun k ap fè bagay.</small>'});
}

/* --- In-app media frame: embed -> framed webview -> explicit Louvri --- */
function ytId(url){var m=String(url||"").match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);return m?m[1]:null}
function openMediaFrame(item){
  if(!item)return;
  var url=bazCleanUrlClient(item.url||item.link||""),id=ytId(url);
  var externalOnly=!id&&url&&bazExternalOnly(url);
  var frameBlocked=!externalOnly&&!id&&url&&(item.frame_blocked||bazFrameBlocked(url));
  var old=document.querySelector(".baz258-frame-wrap");if(old)old.remove();
  var w=document.createElement("div");w.className="baz258-frame-wrap";
  var body=id?'<div class="baz258-yt"><iframe src="https://www.youtube-nocookie.com/embed/'+id+'?rel=0" title="Videyo" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>'
    :externalOnly?'<p class="baz253-sub">'+esc(item.snippet||item.summary||"Sous sosyal verifye — li louvri deyò BAZ, nan Facebook.")+'</p>'
    :frameBlocked?'<div class="baz258-reader" data-reader-url="'+esc(url)+'"><p class="baz253-sub">Ap chaje tèks atik la anndan BAZ...</p></div>'
    :url?'<iframe class="baz258-webframe" src="'+esc(url)+'" title="'+esc(item.title||"Sous")+'" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups"></iframe>'
    :'<p class="baz253-sub">'+esc(item.snippet||item.summary||"")+'</p>';
  var ytUrl=id?("https://www.youtube.com/watch?v="+id):url;
  w.innerHTML='<div class="baz258-frame"><div class="baz258-sheet-head baz-nav-topbar">'+
    '<button type="button" class="baz258-back" aria-label="Retounen">← Retounen</button>'+
    '<span class="baz258-head-txt"><b>'+esc(item.title||"Sous")+'</b>'+
    '<small class="baz253-sub" style="display:block">'+esc(item.source||"")+(url?" · "+esc(url.replace(/^https?:\/\//,"").split("/")[0]):"")+'</small></span>'+
    '<button type="button" class="baz258-x" aria-label="Fèmen">✕ Fèmen</button></div>'+
    '<div class="baz258-frame-body">'+body+
    (item.snippet?'<p class="baz253-sub">'+esc(item.snippet)+'</p>':"")+
    '<div class="baz253-row" style="margin-top:10px">'+
    '<button type="button" class="baz253-btn grad-warm" id="b258-listen">Koute</button>'+
    (id?'<a class="baz253-btn alt" href="'+esc(ytUrl)+'" target="_blank" rel="noopener noreferrer">Louvri nan YouTube ↗</a>'
       :(url?'<a class="baz253-btn alt" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+(externalOnly?"Louvri nan Facebook ↗":"Louvri deyò ↗")+'</a>':""))+
    '<button type="button" class="baz253-btn alt" id="b258-fav">'+STAR+' Pi renmen</button></div>'+
    '</div></div>';
  document.body.appendChild(w);
  var closeFrame=function(){if(typeof window.__bazBack==="function")window.__bazBack();else w.remove();};
  w.querySelector(".baz258-back").onclick=closeFrame;
  w.querySelector(".baz258-x").onclick=closeFrame;
  w.addEventListener("click",function(e){if(e.target===w)closeFrame();});
  if(frameBlocked){
    var readerEl=w.querySelector(".baz258-reader");
    fetch(((document.getElementById("api-url-input")||{}).value||
      "https://kreyol-hybrid-ai.fjtrealestate.workers.dev")+
      "/api/reader?url="+encodeURIComponent(url))
      .then(function(r){return r.ok?r.json():null})
      .then(function(d){
        if(!readerEl||!document.body.contains(readerEl))return;
        readerEl.innerHTML=d&&d.text?
          '<p class="baz253-sub" style="white-space:pre-wrap">'+esc(d.text)+'</p>':
          '<p class="baz253-sub">'+esc(item.snippet||item.summary||
            "M pa ka li atik la anndan BAZ kounye a — sèvi ak Louvri deyò.")+'</p>';
      }).catch(function(){
        if(readerEl)readerEl.innerHTML='<p class="baz253-sub">'+
          esc(item.snippet||item.summary||"M pa ka li atik la kounye a.")+'</p>';
      });
  }
  w.querySelector("#b258-listen").onclick=function(){
    if(window.__bazSpeakBazText)window.__bazSpeakBazText((item.title||"")+". "+(item.snippet||item.summary||""));};
  w.querySelector("#b258-fav").onclick=function(){
    var favs=lsGet("baz_favorites",[]);favs.push({title:item.title,url:url,t:Date.now()});
    lsSet("baz_favorites",favs.slice(-100));this.innerHTML=STAR+" Sove";};
}
window.__baz258.openMediaFrame=openMediaFrame;
window.__baz258.choiceSheet=choiceSheet;

/* --- Sports/weather/news: Sous auto-open + graphical emphasis (DOM) --- */
new MutationObserver(function(){
  document.querySelectorAll(".msg-assistant .msg-sources").forEach(function(s){
    if(s.dataset.b258)return;s.dataset.b258="1";
    var txt=(s.closest(".msg-assistant")||{}).textContent||"";
    if(/espò|match|eskò|meteyo|nouvèl/i.test(txt)){s.classList.add("baz258-sous-open");
      var det=s.querySelector("details");if(det)det.open=true;}
  });
  /* strip raw URLs + SPORTS label in cards */
  document.querySelectorAll(".baz-sp-card .baz-lg-badge").forEach(function(b){
    if(/^SPORTS$/i.test(b.textContent.trim()))b.textContent="ESPÒ";});
}).observe(document.body,{childList:true,subtree:true});

/* --- Realtime diag counters (honest measured, shown in Paramèt Avanse) --- */
window.__baz258.diag=function(){
  var t=lsGet("baz258_voice_diag",{});
  return "ttft="+(t.ttft||"-")+" first-audio="+(t.firstAudio||"-")+" gaps="+(t.gaps||"-")+
    " underruns="+(t.underruns||0)+" endpoint="+(t.endpoint||"-")+" mode="+(navigator.onLine?"online":"offline");
};
document.addEventListener("DOMContentLoaded",function(){syncPage();cleanup()});
syncPage();cleanup();
})();

/* ===== BAZ 2.5.9 technical lane only: real data, no design decisions.
   Routing/scroll/sheet logic from 2.5.8 preserved untouched. ===== */
(function baz259(){"use strict";if(window.__baz259)return;
function lsGet(k,fb){try{var v=localStorage.getItem(k);return v?JSON.parse(v):fb}catch(_){return fb}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(_){}}
function apiBase(){return (document.getElementById("api-url-input")||{}).value||""}
function esc(s){return String(s||"").replace(/[&<>"]/g,function(m){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]})}

/* --- Realtime metrics: actually measured + persisted (was read-only) --- */
var metrics={ttft:null,firstAudio:null,gaps:[],underruns:0,endpoint:null,sentences:0};
function saveMetrics(){lsSet("baz258_voice_diag",{ttft:metrics.ttft,firstAudio:metrics.firstAudio,
  gaps:metrics.gaps.length?Math.round(metrics.gaps.reduce(function(a,b){return a+b},0)/metrics.gaps.length):null,
  underruns:metrics.underruns,endpoint:metrics.endpoint,sentences:metrics.sentences,t:Date.now()});}
if(window.__bazStreamVoice&&window.__bazStreamVoice.streamChat){
  var origStream=window.__bazStreamVoice.streamChat;
  window.__bazStreamVoice.streamChat=function(opts){
    opts=opts||{};var t0=performance.now(),lastSentence=0;
    metrics={ttft:null,firstAudio:null,gaps:[],underruns:0,endpoint:null,sentences:0};
    var oTok=opts.onToken,oSen=opts.onSentence,oDone=opts.onDone;
    opts.onToken=function(t){if(metrics.ttft===null){metrics.ttft=Math.round(performance.now()-t0);saveMetrics()}if(oTok)oTok(t)};
    opts.onSentence=function(d){var now=performance.now();metrics.sentences++;
      if(metrics.firstAudio===null)metrics.firstAudio=Math.round(now-t0);
      if(lastSentence)metrics.gaps.push(Math.round(now-lastSentence));
      lastSentence=now;saveMetrics();if(oSen)oSen(d)};
    opts.onDone=function(d){metrics.endpoint=Math.round(performance.now()-t0);saveMetrics();if(oDone)oDone(d)};
    return origStream.call(window.__bazStreamVoice,opts).catch(function(e){
      metrics.endpoint=Math.round(performance.now()-t0);metrics.underruns++;saveMetrics();throw e});
  };
}

/* --- Interest rotation: real content swap, staggered, pins respected --- */
var POOL=[
 {id:"sport",label:"Espò",sub:"Grenadye, NBA, foutbòl",q:"Ki eskò match yo? Grenadye an premye."},
 {id:"weather",label:"Meteyo",sub:"Jiska 3 kote nan monn",q:"Ki meteyo jodi a kote m ye a?"},
 {id:"culture",label:"Kilti & Mizik",sub:"Konpa, festival, atis",q:"Ki bagay nèf nan kilti ak mizik Ayiti?"},
 {id:"diaspora",label:"Dyaspora",sub:"Miami · NY · Monreyal · Pari",q:"Ki nouvèl dyaspora Ayisyen jodi a?"},
 {id:"news",label:"Nouvèl",sub:"Ayiti ak entènasyonal",q:"Ki nouvèl jodi a Ayiti? Bay sous ak dat."},
 {id:"learn",label:"Aprann",sub:"Quiz ak devwa chak jou",q:"Kòmanse yon quiz sou Ayiti"},
 {id:"calendar",label:"Kalendriye Ayisyen",sub:"Dat istorik ak fèt",q:"Ki dat istorik oswa fèt Ayisyen ki pwòch?"},
 {id:"recipes",label:"Resèt & Kizin",sub:"Manje lakay etap pa etap",q:"Ban m yon bon resèt Ayisyen"},
 {id:"economy",label:"Ekonomi",sub:"Goud, dola, pri mache",q:"Ki dènye nouvèl ekonomi Ayiti?"},
 {id:"transport",label:"Transpò",sub:"Vòl, wout ak trafik",q:"Ki nouvèl vòl ak transpò pou Ayiti?"}];
var rotState={slot:0,next:4};
setInterval(function(){
  if(document.hidden||localStorage.getItem("baz_reduced_motion")==="true")return;
  var sel=lsGet("baz_pou_ou_all",null)||lsGet("baz_pou_ou_4",[]);
  var pins=lsGet("baz_pou_ou_pins",[]);
  if(!sel||sel.length<=4)return;
  var slot=document.querySelector("#b255-pou-slot");if(!slot)return;
  var cards=slot.querySelectorAll(".baz255-pou-card");if(cards.length<4)return;
  var shown=Array.prototype.map.call(cards,function(c){return c.dataset.pid||""});
  var queue=sel.filter(function(id){return shown.indexOf(id)<0&&pins.indexOf(id)<0});
  if(!queue.length)return;
  var idx=rotState.slot%4;rotState.slot++;
  var card=cards[idx];if(!card||card.dataset.pinned)return;
  var item=POOL.filter(function(p){return p.id===queue[0]})[0];if(!item)return;
  card.dataset.pid=item.id;card.dataset.q=item.q;
  var b=card.querySelector("b"),sm=card.querySelector("small");
  if(b)b.textContent=item.label;if(sm)sm.textContent=item.sub;
  card.onclick=function(){if(window.__baz253&&window.__baz253.ask)window.__baz253.ask(item.q)};
},7000);

/* --- Sports 1-2 recap: rankRecaps tier/relevance/availability,
   dedupe, max 2, BOTH open in one in-app frame wrap (function only). --- */
function baz261OpenRecaps(items){
  var old=document.querySelector(".baz258-frame-wrap");if(old)old.remove();
  var w=document.createElement("div");w.className="baz258-frame-wrap baz261-recaps";
  w.innerHTML='<div class="baz258-frame"><div class="baz258-sheet-head baz-nav-topbar">'+
    '<button type="button" class="baz258-back" aria-label="Retounen">← Retounen</button>'+
    '<span class="baz258-head-txt"><b>Rezime match</b></span>'+
    '<button type="button" class="baz258-x" aria-label="Fèmen">✕ Fèmen</button></div>'+
    '<div class="baz258-frame-body">'+items.map(function(it){
      var url=bazCleanUrlClient(it.url||it.link||"");
      var m=String(url).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
      var body=m?'<div class="baz258-yt"><iframe src="https://www.youtube-nocookie.com/embed/'+m[1]+'?rel=0" title="Videyo" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>'
        :url&&!(it.frame_blocked||bazFrameBlocked(url))?'<iframe class="baz258-webframe" src="'+esc(url)+'" title="'+esc(it.title||"Sous")+'" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups"></iframe>'
        :'<p class="baz253-sub">'+esc(it.snippet||it.summary||"")+'</p>';
      return '<section class="baz261-recap" data-tier="'+it._tier+'"><b>'+esc(it.title||"Sous")+'</b>'+
        '<small class="baz253-sub" style="display:block">'+esc(it.source||"")+'</small>'+body+
        (url?'<a class="baz253-btn alt" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Louvri deyò ↗</a>':"")+'</section>';
    }).join("")+'</div></div>';
  document.body.appendChild(w);
  var closeRecap=function(){if(typeof window.__bazBack==="function")window.__bazBack();else w.remove();};
  w.querySelector(".baz258-back").onclick=closeRecap;
  w.querySelector(".baz258-x").onclick=closeRecap;
  w.addEventListener("click",function(e){if(e.target===w)closeRecap();});
}
document.addEventListener("click",function(e){
  var a=e.target.closest&&e.target.closest(".baz255-modal-wrap a[href*='youtube.com/results'],.baz255-modal-wrap a[href*='espn.com/search']");
  if(!a)return;e.preventDefault();
  var title=(document.querySelector(".baz255-modal-wrap h3")||{}).textContent||"Match";
  var q=function(tab,suffix){return fetch(apiBase()+"/api/search",{method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({query:title+suffix,tab:tab})})
    .then(function(r){return r.ok?r.json():null})
    .then(function(d){return (d&&(d.results||d.items))||[]}).catch(function(){return[]})};
  Promise.all([q("videyo"," highlights video"),q("tout"," stats recap")]).then(function(lists){
    var ranked=window.BazMediaHooks?window.BazMediaHooks.rankRecaps(lists[0].concat(lists[1]),{title:title})
      :lists[0].concat(lists[1]).slice(0,2);
    if(ranked.length)baz261OpenRecaps(ranked);
    else if(window.__baz253&&window.__baz253.ask)window.__baz253.ask("Ban m rezime match "+title+" ak sous");
  });
},true);

/* --- Media frame: detect blocked embed, honest fallback (no blank proof) --- */
new MutationObserver(function(){
  document.querySelectorAll(".baz258-webframe:not([data-b259])").forEach(function(f){
    f.dataset.b259="1";
    var onState=function(st){
      if(st==="fallback"&&document.body.contains(f)&&!f.dataset.b261note){
        f.dataset.b261note="1";
        var note=document.createElement("p");note.className="baz253-sub baz261-embed-fallback";
        note.textContent="Sous la pa kite l parèt anndan app la — sèvi ak Louvri deyò oswa Koute.";
        f.parentNode.insertBefore(note,f.nextSibling);}};
    if(window.BazMediaHooks&&window.BazMediaHooks.embedWatcher)window.BazMediaHooks.embedWatcher(f,onState);
    else{var loaded=false;f.addEventListener("load",function(){loaded=true});
      setTimeout(function(){if(!loaded)onState("fallback")},6000);}
  });
}).observe(document.body,{childList:true,subtree:true});

/* --- Data proof diag: what is real/cached, with timestamps --- */
window.__baz259={diag:function(){
  var disc=lsGet("baz_discovery_cache",null);
  return {version:"__BAZ_VERSION__",discoveryCacheAt:disc?disc.t:null,
    discoveryCards:disc&&disc.cards?disc.cards.length:0,
    voice:lsGet("baz258_voice_diag",{}),online:navigator.onLine};
}};
})();

/* ===== BAZ 2.5.10 hooks wiring: function only, Antigravity styles .baz260-*.
   Delegation: [data-baz-lightbox] JSON list, [data-baz-miniplayer] JSON item,
   [data-baz-plis] JSON [{label,action}] -> window.__baz260.onAction(action,item). */
(function baz260(){"use strict";if(window.__baz260||!window.BazMediaHooks)return;
var mp=window.BazMediaHooks.miniPlayer(document),lb=window.BazMediaHooks.lightbox(document),
    pl=window.BazMediaHooks.plisOpsyon(document);
window.__baz260={miniPlayer:mp,lightbox:lb,plisOpsyon:pl,
  cacheState:window.BazMediaHooks.cacheState,embedBlocked:window.BazMediaHooks.embedBlocked,
  rankSports:window.BazMediaHooks.rankSports,rankRecaps:window.BazMediaHooks.rankRecaps,
  CACHE_TTLS:window.BazMediaHooks.CACHE_TTLS,cacheStateFor:window.BazMediaHooks.cacheStateFor,
  staleLabel:window.BazMediaHooks.staleLabel,embedState:window.BazMediaHooks.embedState,
  embedWatcher:window.BazMediaHooks.embedWatcher,onAction:null};
document.addEventListener("click",function(e){
  var t=e.target.closest&&e.target.closest("[data-baz-lightbox],[data-baz-miniplayer],[data-baz-plis]");
  if(!t)return;
  try{
    if(t.dataset.bazLightbox)lb.open(JSON.parse(t.dataset.bazLightbox),+(t.dataset.bazIndex||0));
    else if(t.dataset.bazMiniplayer)mp.open(JSON.parse(t.dataset.bazMiniplayer));
    else if(t.dataset.bazPlis)pl.open(JSON.parse(t.dataset.bazPlis).map(function(i){
      return {label:i.label,disabled:!!i.disabled,onSelect:function(){
        if(window.__baz260.onAction)window.__baz260.onAction(i.action,i);}};}),t);
  }catch(_){}
});
window.__baz260.onAction=function(action,item){
  if(action==="speak"&&typeof window.speakText==="function")window.speakText(item&&item.text||"");
  else if(action==="open"&&item&&item.url)window.open(item.url,"_blank","noopener,noreferrer");
  else if(action==="share"&&navigator.share)navigator.share({title:item&&item.title||"BAZ",url:item&&item.url||location.href}).catch(function(){});
  else if(action==="save"&&item&&item.url){try{var fav=JSON.parse(localStorage.getItem("baz_favorites")||"[]");fav.unshift({title:item.title||"BAZ",url:item.url,t:Date.now()});localStorage.setItem("baz_favorites",JSON.stringify(fav.slice(0,50)));}catch(_){}}
};
function attachBaz260Triggers(){
  var view=document.querySelector('.baz253-view[data-panel="bagay-nef"], .baz253-view');
  if(!view)return;
  /* 1. Lightbox trigger on Moun k ap fè bagay thumbnails */
  var imgs=[].slice.call(view.querySelectorAll(".baz258-moun-card img, .baz-dyn-media img"));
  if(imgs.length){
    var gallery=imgs.map(function(im){
      var card=im.closest("button,a,article,.baz258-moun-card,.baz-dyn-card");
      var t=(card&&card.querySelector("b,h3,h4"))?card.querySelector("b,h3,h4").textContent.trim():"BAZ";
      return {src:im.currentSrc||im.src,title:t};
    });
    var galJson=JSON.stringify(gallery);
    imgs.forEach(function(im,i){
      if(im.dataset.bazLbBound)return;
      im.dataset.bazLbBound="1";
      im.setAttribute("data-baz-lightbox",galJson);
      im.setAttribute("data-baz-index",String(i));
      im.style.cursor="zoom-in";
      im.addEventListener("click",function(ev){ev.preventDefault();ev.stopPropagation();lb.open(JSON.parse(galJson),i);});
    });
  }
  /* 2. Plis opsyon trigger on sports cards */
  view.querySelectorAll(".baz-sp-card").forEach(function(card){
    if(card.querySelector(".baz260-plis-trigger"))return;
    var badge=card.querySelector(".baz-lg-badge")||card.firstElementChild;
    if(!badge)return;
    var title=(card.textContent||"").replace(/\s+/g," ").trim().slice(0,80);
    var url=(card.querySelector("a")&&card.querySelector("a").href)||card.dataset.url||"https://www.espn.com";
    var plisItems=[
      {label:"Louvri sou ESPN",action:"open",url:url,title:title},
      {label:"Pataje lyen an",action:"share",url:url,title:title},
      {label:"Sove nan Koleksyon",action:"save",url:url,title:title},
      {label:"Li rezime awotvwa",action:"speak",text:title}
    ];
    var btn=document.createElement("button");
    btn.type="button";
    btn.className="baz260-plis-trigger";
    btn.setAttribute("aria-label","Plis opsyon");
    btn.textContent="Plis ⋯";
    btn.setAttribute("data-baz-plis",JSON.stringify(plisItems));
    btn.addEventListener("click",function(ev){
      ev.preventDefault();ev.stopPropagation();
      pl.open(plisItems.map(function(i){
        return {label:i.label,onSelect:function(){if(window.__baz260.onAction)window.__baz260.onAction(i.action,i);}};
      }),btn);
    });
    var hdr=card.querySelector(".baz-sp-head")||badge.parentNode;
    if(hdr){hdr.appendChild(btn);}else{card.appendChild(btn);}
  });
  /* 3. Mini-player trigger on first social/live row */
  var firstSoc=view.querySelector(".baz253-list .baz253-item, .baz-soc-card, #b253-soc-slot button, #b253-soc-slot a");
  if(firstSoc&&!view.querySelector(".baz260-mp-trigger")){
    var mpItem={title:"Videyo an dirèk — #Ayiti",src:""};
    var mpBtn=document.createElement("button");
    mpBtn.type="button";
    mpBtn.className="baz260-mp-trigger";
    mpBtn.textContent="▶ Koute";
    mpBtn.setAttribute("aria-label","Louvri mini-player");
    mpBtn.setAttribute("data-baz-miniplayer",JSON.stringify(mpItem));
    mpBtn.addEventListener("click",function(ev){ev.preventDefault();ev.stopPropagation();mp.open(mpItem);});
    firstSoc.parentNode&&firstSoc.parentNode.insertBefore(mpBtn,firstSoc);
  }
}
new MutationObserver(function(){attachBaz260Triggers();}).observe(document.body,{childList:true,subtree:true});
setTimeout(attachBaz260Triggers,800);
})();

/* ===== BAZ 269 PARAMÈT: Pitch/Speed + Test Voice + Google Calendar/Tasks Connect ===== */
(function baz269ParametPolish(){
  "use strict";
  function mount(){
    var pv=document.querySelector('.baz253-view[data-panel="paramet"]');
    if(!pv)return;
    /* 1. Pitch/Speed sliders + Test Voice inside Vwa & Pale */
    var voiceRow=pv.querySelector("#p-voice");
    if(voiceRow&&voiceRow.parentNode&&!pv.querySelector(".baz269-voice-ctrl")){
      var rateVal=parseFloat(localStorage.getItem("baz_speech_rate")||"1")||1;
      var pitchVal=parseFloat(localStorage.getItem("baz_speech_pitch")||"1")||1;
      var pttOn=localStorage.getItem("baz_ptt_mode")==="true";
      var wakeSens=localStorage.getItem("baz_wake_sensitivity")||"normal";
      var vc=document.createElement("div");
      vc.className="baz269-voice-ctrl";
      vc.innerHTML=
        '<div class="baz269-slider-row"><span class="baz269-slider-head"><span>Vitès pale</span><b id="b269-rate-lbl">'+rateVal.toFixed(2)+'x</b></span>'+
          '<input type="range" class="baz269-slider" id="b269-rate-rng" min="0.75" max="1.5" step="0.05" value="'+rateVal+'" aria-label="Vitès pale"></div>'+
        '<div class="baz269-slider-row"><span class="baz269-slider-head"><span>Ton vwa (pitch)</span><b id="b269-pitch-lbl">'+pitchVal.toFixed(2)+'</b></span>'+
          '<input type="range" class="baz269-slider" id="b269-pitch-rng" min="0.75" max="1.35" step="0.05" value="'+pitchVal+'" aria-label="Ton vwa"></div>'+
        '<div class="baz-ptt-row"><span><b>Kenbe pou pale (Push-to-Talk)</b><br><small style="opacity:.75">Kenbe bouton mikwo a pandan w ap pale, lage l pou voye</small></span>'+
          '<button type="button" id="b269-ptt-btn" class="baz255-switch'+(pttOn?" on":"")+'" aria-pressed="'+pttOn+'" aria-label="Kenbe pou pale"></button></div>'+
        '<div class="baz-ptt-row"><span><b>Sansiblite "Hey Baz"</b><br><small style="opacity:.75">Ajiste si gen bri alantou w</small></span>'+
          '<div class="baz-sens-pills" id="b269-wake-sens">'+
            '<button type="button" class="baz-sens-pill'+(wakeSens==="easy"?" on":"")+'" data-sens="easy">Fasil</button>'+
            '<button type="button" class="baz-sens-pill'+(wakeSens==="normal"?" on":"")+'" data-sens="normal">Nòmal</button>'+
            '<button type="button" class="baz-sens-pill'+(wakeSens==="strict"?" on":"")+'" data-sens="strict">Strik</button>'+
          '</div></div>'+
        '<button type="button" class="baz269-test-voice" id="b269-test-voice">▶ Teste vwa</button>';
      voiceRow.parentNode.insertBefore(vc,voiceRow.nextSibling);
      var rr=vc.querySelector("#b269-rate-rng"),pr=vc.querySelector("#b269-pitch-rng");
      rr.oninput=function(){localStorage.setItem("baz_speech_rate",rr.value);vc.querySelector("#b269-rate-lbl").textContent=parseFloat(rr.value).toFixed(2)+"x";};
      pr.oninput=function(){localStorage.setItem("baz_speech_pitch",pr.value);vc.querySelector("#b269-pitch-lbl").textContent=parseFloat(pr.value).toFixed(2);};
      var pttBtn=vc.querySelector("#b269-ptt-btn");
      if(pttBtn)pttBtn.onclick=function(){
        pttOn=!pttOn;
        try{localStorage.setItem("baz_ptt_mode",String(pttOn));}catch(_){}
        pttBtn.classList.toggle("on",pttOn);
        pttBtn.setAttribute("aria-pressed",String(pttOn));
      };
      vc.querySelectorAll("#b269-wake-sens .baz-sens-pill").forEach(function(pill){
        pill.onclick=function(){
          var lvl=pill.dataset.sens||"normal";
          try{localStorage.setItem("baz_wake_sensitivity",lvl);}catch(_){}
          vc.querySelectorAll("#b269-wake-sens .baz-sens-pill").forEach(function(x){x.classList.toggle("on",x===pill);});
          try{if(window.AndroidSystem&&window.AndroidSystem.setWakeSensitivity)window.AndroidSystem.setWakeSensitivity(lvl);}catch(_){}
        };
      });
      vc.querySelector("#b269-test-voice").onclick=function(){
        var sample="Bonjou! Mwen se Baz ou, toujou la pou ede w an Kreyòl Ayisyen.";
        if(window.__bazSpeakBazText)window.__bazSpeakBazText(sample);
        else if(window.speechSynthesis){var u=new SpeechSynthesisUtterance(sample);u.rate=parseFloat(rr.value)||1;u.pitch=parseFloat(pr.value)||1;speechSynthesis.speak(u);}
      };
    }
    /* 2. Connect Google Calendar + Tasks card inside Koneksyon */
    var updRow=pv.querySelector("#p-upd");
    if(updRow&&updRow.parentNode&&!pv.querySelector(".baz269-ws-card")){
      var st={configured:false,connected:false};
      try{if(window.BazWorkspace&&BazWorkspace.instance)st=BazWorkspace.instance().status()||st;}catch(_){}
      var card=document.createElement("div");
      card.className="baz269-ws-card";
      var badgeCls=st.connected?"connected":"missing";
      var badgeTxt=st.connected?"Konekte":(st.configured?"Pa konekte":"Konfigirasyon manke");
      var subTxt=st.connected?"Lekti Kalandriye ak Tach Google aktif (konfimasyon anvan ekri).":
        (st.configured?"Konekte kont Google ou an lekti sèlman (Calendar + Tasks).":
          "OAuth Client ID pokò konfigire sou sèvè a — pa gen eta konekte fo.");
      card.innerHTML=
        '<div class="baz269-ws-top">'+
          '<span class="baz269-ws-title"><span class="baz269-ws-ic">G</span><span>Kalandriye &amp; Tach Google</span></span>'+
          '<span class="baz269-ws-badge '+badgeCls+'">'+badgeTxt+'</span>'+
        '</div>'+
        '<p class="baz269-ws-sub">'+subTxt+'</p>'+
        '<button type="button" class="baz269-ws-btn" id="b269-ws-connect">'+(st.connected?"Dekonekte Google":"Konekte Google Calendar + Tasks")+'</button>';
      updRow.parentNode.appendChild(card);
      var wsBtn=card.querySelector("#b269-ws-connect");
      var wsSub=card.querySelector(".baz269-ws-sub");
      var wsBadge=card.querySelector(".baz269-ws-badge");
      function paintWs(st2,msg){
        st=st2||st;
        if(wsBadge){wsBadge.textContent=st.connected?"Konekte":"Pa konekte";
          wsBadge.className="baz269-ws-badge "+(st.connected?"connected":"missing");}
        if(wsBtn)wsBtn.textContent=st.connected?"Dekonekte Google":"Konekte Google Calendar + Tasks";
        if(wsSub&&msg)wsSub.textContent=msg;
      }
      wsBtn.onclick=function(){
        if(!window.BazWorkspace){
          paintWs(st,"Modil Google la pokò chaje — peze Rechaje nan Paramèt, apre eseye ankò.");
          return;
        }
        var cur={configured:true,connected:false};
        try{cur=window.BazWorkspace.instance().status()||cur;}catch(_){}
        if(cur.connected){
          wsBtn.disabled=true;
          Promise.resolve(window.BazWorkspace.instance().disconnect())
            .then(function(){paintWs({configured:true,connected:false},
              "Google dekonekte. Token yo efase sou aparèy la.");})
            .catch(function(){paintWs(cur,"Dekoneksyon an echwe — eseye ankò.");})
            .then(function(){wsBtn.disabled=false;});
          return;
        }
        wsBtn.disabled=true;
        paintWs(cur,"Ap louvri koneksyon Google an lekti sèlman (Calendar + Tasks)...");
        Promise.resolve(window.BazWorkspace.connect())
          .catch(function(e){
            paintWs(cur,"Koneksyon Google la echwe: "+
              String(e&&e.message||e||"erè enkoni").slice(0,140)+
              " — eseye ankò.");
          })
          .then(function(){wsBtn.disabled=false;});
      };
      window.addEventListener("baz-workspace",function(ev){
        var d=(ev&&ev.detail)||{};
        var cur={configured:true,connected:Boolean(d.connected)};
        try{cur=window.BazWorkspace.instance().status()||cur;}catch(_){}
        paintWs(cur,d.connected?
          "Lekti Kalandriye ak Tach Google aktif (konfimasyon anvan ekri).":
          "Koneksyon Google la pa fini"+(d.error?": "+String(d.error).slice(0,120):"."));
      });
    }
    /* 2b. Cross-device Profile Sync (Google OAuth active; Apple/Facebook upcoming hooks) + Reload + Build Stamp at very bottom */
    var pRoot=pv.querySelector(".baz253-view-inner")||pv;
    if(pRoot&&!pv.querySelector("#baz-profile-sync-card")){
      var syncGrp=document.createElement("div");
      syncGrp.id="baz-profile-sync-card";syncGrp.className="baz255-grp";
      syncGrp.style.marginTop="14px";
      syncGrp.innerHTML='<div class="baz255-grp-title" style="padding:10px 14px 4px;margin:0">Senkwonizasyon Pwofil (Aparèy miltip)</div>'+
        '<button type="button" class="baz255-row" id="baz-sync-google"><span class="lbl">Google (baz-creole OAuth)<br><small style="opacity:.75" id="baz-sync-g-sub">Senkwonize pwofil ak preferans an sekirite via PKCE</small></span><span class="baz-sync-badge" id="baz-sync-g-val">Konekte ↗</span></button>'+
        '<div class="baz255-row baz-sync-upcoming" id="baz-sync-apple" role="note" aria-disabled="true"><span class="lbl">Apple ID (Opsyonèl)<br><small style="opacity:.72">Hook pare pou pwochen mizajou san frè</small></span><span class="baz-sync-badge">Byento</span></div>'+
        '<div class="baz255-row baz-sync-upcoming" id="baz-sync-fb" role="note" aria-disabled="true" style="border-bottom:0"><span class="lbl">Facebook (Opsyonèl)<br><small style="opacity:.72">Hook pare pou pwochen mizajou san frè</small></span><span class="baz-sync-badge">Byento</span></div>'+
        '<p class="baz253-sub" id="baz-sync-status" style="margin:0;padding:0 14px 10px;font-size:11.5px;display:none"></p>';
      pRoot.appendChild(syncGrp);
      var sg=syncGrp.querySelector("#baz-sync-google");
      var sgv=syncGrp.querySelector("#baz-sync-g-val");
      var sgSub=syncGrp.querySelector("#baz-sync-g-sub");
      var sgNote=syncGrp.querySelector("#baz-sync-status");
      function setSyncNote(msg){
        if(sgNote){sgNote.textContent=msg||"";sgNote.style.display=msg?"block":"none";}
        try{if(typeof window.toast==="function"&&msg)window.toast(msg);}catch(_){}
      }
      function refreshSyncLbl(msg){
        var st={configured:false,connected:false};
        try{if(window.BazWorkspace&&window.BazWorkspace.instance)st=window.BazWorkspace.instance().status()||st;}catch(_){}
        if(sgv){
          sgv.textContent=st.connected?"Konekte ✓":"Konekte ↗";
          sgv.classList.toggle("ok",Boolean(st.connected));
        }
        if(sgSub){
          sgSub.textContent=st.connected
            ?"Kont Google konekte — tape pou dekonekte oswa rafrechi."
            :"Senkwonize pwofil ak preferans an sekirite via PKCE";
        }
        if(msg)setSyncNote(msg);
      }
      refreshSyncLbl();
      if(sg)sg.onclick=function(){
        if(!window.BazWorkspace){
          setSyncNote("Modil Google OAuth pokò chaje — peze Rechaje BAZ anba a.");
          return;
        }
        var cur={configured:true,connected:false};
        try{cur=window.BazWorkspace.instance().status()||cur;}catch(_){}
        if(cur.connected){
          sg.disabled=true;
          Promise.resolve(window.BazWorkspace.instance().disconnect())
            .then(function(){refreshSyncLbl("Google dekonekte sou aparèy sa a.");})
            .catch(function(){refreshSyncLbl("Dekoneksyon echwe — eseye ankò.");})
            .then(function(){sg.disabled=false;});
          return;
        }
        sg.disabled=true;
        setSyncNote("Ap louvri Google OAuth (PKCE san sekrè)...");
        Promise.resolve(window.BazWorkspace.connect())
          .catch(function(e){
            refreshSyncLbl("Koneksyon Google la echwe: "+String(e&&e.message||e||"erè").slice(0,120));
          })
          .then(function(){sg.disabled=false;});
      };
      window.addEventListener("baz-workspace",function(ev){
        var det=(ev&&ev.detail)||{};
        refreshSyncLbl(det.connected?"Pwofil Google konekte avèk siksè.":"Koneksyon Google la pa fini.");
      });
    }
    if(pRoot&&!pv.querySelector("#b269-reload")){
      var rlWrap=document.createElement("div");
      rlWrap.className="baz255-grp";rlWrap.style.marginTop="10px";
      var rl=document.createElement("button");
      rl.type="button";rl.className="baz255-row";rl.id="b269-reload";rl.style.borderBottom="0";
      rl.innerHTML='<span class="lbl">Rechaje BAZ</span><span class="val">↻ Rechaje</span>';
      rl.onclick=function(){
        try{
          if(typeof window.__bazSafeReload==="function"){window.__bazSafeReload();return;}
        }catch(_){}
        location.reload();
      };
      rlWrap.appendChild(rl);
      pRoot.appendChild(rlWrap);
    }
    if(pRoot&&!pv.querySelector("#baz-build-stamp")){
      var _vTok="__BAZ_VERSION__",_sTok="__BAZ_BUILD_SHA__";
      var _verLabel=_vTok.indexOf("__BAZ_")===0?(typeof APP_VER==="string"&&APP_VER.indexOf("__BAZ_")!==0?APP_VER:"dev"):_vTok;
      var _shaLabel=_sTok.indexOf("__BAZ_")===0?"web":_sTok;
      var stamp=document.createElement("div");
      stamp.id="baz-build-stamp";
      stamp.className="baz-build-stamp";
      stamp.textContent="v"+_verLabel+" · "+_shaLabel;
      pRoot.appendChild(stamp);
    }
    /* 2c. Connector registry toggles + collections path (opt-in only) */
    if(updRow&&updRow.parentNode&&window.BazConnectors&&
       !pv.querySelector(".baz269-connectors")){
      var host=document.createElement("div");
      host.className="baz269-connectors";
      host.innerHTML='<div class="baz255-grp-title">Konektè ak Koleksyon</div>'+
        window.BazConnectors.CONNECTORS.map(function(c){
          var on=window.BazConnectors.isEnabled(c.id);
          return '<button type="button" class="baz255-row" data-conn="'+c.id+'" '+
            'aria-pressed="'+on+'" title="'+String(c.rationale_ht).replace(/"/g,"&quot;")+'">'+
            '<span class="lbl">'+c.name+'<br><small style="opacity:.75">'+
            c.category+" · "+c.auth_type+" · "+c.privacy_scope+'</small></span>'+
            '<span class="baz255-switch'+(on?" on":"")+'"></span></button>';
        }).join("")+
        '<div class="baz255-row"><span class="lbl">Koleksyon lokal (Drive/Photos/iCloud/OneDrive: chwazi fichye)</span>'+
        '<label class="baz253-btn alt" style="padding:5px 10px;font-size:12px;cursor:pointer">Chwazi'+
        '<input type="file" id="b269-col-files" multiple hidden></label></div>'+
        '<p class="baz253-sub" id="b269-col-status" style="margin:6px 2px"></p>';
      updRow.parentNode.appendChild(host);
      var PERM_MAP={gps_location:"location",camera_vision:"camera",microphone:"mic",contacts_readonly:"contacts",google_calendar_tasks:"calendar"};
      function applyToggle(id,on){
        window.BazConnectors.setEnabled(id,on);
        var btn=host.querySelector('[data-conn="'+id+'"]');
        if(btn){btn.setAttribute("aria-pressed",String(on));var sw=btn.querySelector(".baz255-switch");if(sw)sw.classList.toggle("on",on);}
      }
      window.__bazPermissionResult=function(id,granted){
        if(granted){
          applyToggle(id,true);
          if(id==="google_calendar_tasks"){var gb=pv.querySelector("#b269-ws-connect");if(gb)gb.click();}
          if(id==="gps_location"&&window.BazDeviceBridge){window.BazDeviceBridge.requestLocation({confirm:function(){return true;}});}
        }else{
          applyToggle(id,false);
          var stEl=host.querySelector("#b269-col-status");
          if(stEl)stEl.textContent="Pèmisyon refize — "+id+" rete fèmen. Ou ka aktive l nan Paramèt > Aplikasyon > BAZ > Pèmisyon.";
          try{if(window.toast)window.toast("Pèmisyon refize — switch la tounen fèmen.");}catch(_){}
        }
      };
      host.querySelectorAll("[data-conn]").forEach(function(b){
        b.onclick=function(){
          var id=b.dataset.conn;
          var next=!window.BazConnectors.isEnabled(id);
          if(!next){applyToggle(id,false);return;}
          var rationale=window.BazConnectors.rationale(id);
          var permKey=PERM_MAP[id];
          if(permKey&&window.AndroidSystem&&typeof window.AndroidSystem.requestPermission==="function"){
            var has=false;
            try{has=window.AndroidSystem.hasPermission(permKey);}catch(_){}
            if(has){window.__bazPermissionResult(id,true);return;}
            try{window.AndroidSystem.requestPermission(permKey);}catch(_){window.__bazPermissionResult(id,false);}
            return;
          }
          if(rationale&&!window.confirm(rationale))return;
          applyToggle(id,true);
          if(id==="google_calendar_tasks"){
            var gb=pv.querySelector("#b269-ws-connect");if(gb)gb.click();
          }
          if(id==="gps_location"&&window.BazDeviceBridge){
            window.BazDeviceBridge.requestLocation({confirm:function(){return true;}}).then(function(r){
              if(!r||!r.granted)window.__bazPermissionResult(id,false);
            });
          }
          if(id==="camera_vision"&&window.BazDeviceBridge&&window.BazDeviceBridge.requestCamera){
            window.BazDeviceBridge.requestCamera({confirm:function(){return true;}}).then(function(r){
              if(!r||!r.granted)window.__bazPermissionResult(id,false);
              else if(r.stream)r.stream.getTracks().forEach(function(t){t.stop();});
            });
          }
          if(id==="microphone"&&window.BazDeviceBridge&&window.BazDeviceBridge.requestMic){
            window.BazDeviceBridge.requestMic({confirm:function(){return true;}}).then(function(r){
              if(!r||!r.granted)window.__bazPermissionResult(id,false);
            });
          }
        };
      });
      var fileIn=host.querySelector("#b269-col-files");
      if(fileIn)fileIn.onchange=function(){
        var names=[].slice.call(fileIn.files||[]).map(function(f){return f.name;});
        var cols=[];
        try{cols=JSON.parse(localStorage.getItem("baz_collections_v1")||"[]");}catch(_){}
        names.forEach(function(n){if(cols.indexOf(n)<0)cols.push(n);});
        try{localStorage.setItem("baz_collections_v1",JSON.stringify(cols.slice(0,200)));}catch(_){}
        var stEl=host.querySelector("#b269-col-status");
        if(stEl)stEl.textContent=names.length?
          names.length+" fichye ajoute nan Koleksyon (non sèlman, sou aparèy la).":
          "Pa gen fichye chwazi.";
      };
    }
    /* 3. Move OpenRouter BYOK card inside Koneksyon (no duplicate IDs) */
    var orCard=document.getElementById("baz270-openrouter-card");
    if(updRow&&updRow.parentNode&&orCard&&orCard.parentNode!==updRow.parentNode){
      updRow.parentNode.appendChild(orCard);
    }
    /* 4. Zero-cost Audio/Video ID slot (local MediaSession + optional BYOK ACRCloud / AudD) */
    if(updRow&&updRow.parentNode&&!pv.querySelector("#baz-mediaid-card")){
      var mid=document.createElement("div");
      mid.id="baz-mediaid-card";
      mid.className="baz269-ws-card";
      mid.innerHTML=
        '<div class="baz269-ws-top">'+
          '<span class="baz269-ws-title"><span class="baz269-ws-ic">♪</span><span>Idantifye Odyo / Videyo ($0)</span></span>'+
          '<span class="baz269-ws-badge connected">Lokal gratis</span>'+
        '</div>'+
        '<p class="baz269-ws-sub">Li tit/atis lokal atravè MediaSession ($0). Pou rekonesans son ekstèn, ou ka mete pwòp kle BYOK ACRCloud oswa AudD ou — rete sou aparèy la sèlman.</p>'+
        '<button type="button" class="baz269-ws-btn" id="baz-mediaid-read">Li mizik k ap jwe kounye a</button>'+
        '<span id="baz-mediaid-out" class="baz269-ws-sub" role="status"></span>'+
        '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cfe6de">ACRCloud Host/Key (BYOK opsyonèl)'+
          '<input id="baz-acrcloud-key" type="password" autocomplete="off" placeholder="host:access_key:access_secret" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(130,255,222,.20);background:rgba(6,16,24,.78);color:#f2fbf8"></label>'+
        '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cfe6de">AudD API Token (BYOK opsyonèl)'+
          '<input id="baz-audd-key" type="password" autocomplete="off" placeholder="audd token pa w" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(130,255,222,.20);background:rgba(6,16,24,.78);color:#f2fbf8"></label>';
      updRow.parentNode.appendChild(mid);
      var acr=mid.querySelector("#baz-acrcloud-key"), audd=mid.querySelector("#baz-audd-key"), out=mid.querySelector("#baz-mediaid-out");
      try{if(localStorage.getItem("baz_byok_acrcloud"))acr.placeholder="•••••••• (kle sove sou aparèy la)";}catch(_){}
      try{if(localStorage.getItem("baz_byok_audd"))audd.placeholder="•••••••• (kle sove sou aparèy la)";}catch(_){}
      acr.onchange=function(){var v=acr.value.trim();if(!v)return;try{localStorage.setItem("baz_byok_acrcloud",v);}catch(_){}acr.value="";acr.placeholder="•••••••• (kle sove sou aparèy la)";out.textContent="Kle ACRCloud sove sou aparèy la sèlman.";};
      audd.onchange=function(){var v=audd.value.trim();if(!v)return;try{localStorage.setItem("baz_byok_audd",v);}catch(_){}audd.value="";audd.placeholder="•••••••• (kle sove sou aparèy la)";out.textContent="Kle AudD sove sou aparèy la sèlman.";};
      mid.querySelector("#baz-mediaid-read").onclick=function(){
        var md=null;
        try{md=(navigator.mediaSession&&navigator.mediaSession.metadata)||null;}catch(_){}
        if(md&&(md.title||md.artist)){
          out.textContent="Kounye a: "+[md.title,md.artist,md.album].filter(Boolean).join(" — ");
        }else{
          out.textContent="Pa gen metadata MediaSession aktif kounye a (asire yon mizik/videyo ap jwe).";
        }
      };
    }
    /* 5. Collapsed-by-default BYOK Search & Routing card (Tavily, Exa, Keenable, Brave Search, OpenRouteService) */
    if(updRow&&updRow.parentNode&&!pv.querySelector("#baz-byok-search-card")){
      var fields=[
        ["tavily","Tavily API Key","baz_byok_tavily"],
        ["exa","Exa API Key","baz_byok_exa"],
        ["keenable","Keenable API Key","baz_byok_keenable"],
        ["brave","Brave Search API Key","baz_byok_brave"],
        ["ors","OpenRouteService API Key","baz_byok_ors"]
      ];
      var det=document.createElement("details");
      det.id="baz-byok-search-card";
      det.className="baz269-ws-card";
      det.innerHTML=
        '<summary style="cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:8px">'+
          '<span class="baz269-ws-title"><span class="baz269-ws-ic">K</span><span>Rechèch &amp; Kat BYOK (opsyonèl)</span></span>'+
          '<span class="baz269-ws-badge missing" id="baz-byok-route-lbl">Route: san kle (gratis)</span>'+
        '</summary>'+
        '<p class="baz269-ws-sub" style="margin-top:8px">Kle yo rete sou aparèy ou sèlman (zero kle devlopè). San kle, BAZ sèvi ak route gratis yo (Open-Meteo, Photon, Nominatim, Overpass, OSRM).</p>'+
        fields.map(function(f){
          return '<label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#cfe6de;margin-top:6px">'+f[1]+
            '<input id="baz-byok-in-'+f[0]+'" data-ls="'+f[2]+'" type="password" autocomplete="off" placeholder="kle '+f[0]+' pa w" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid rgba(130,255,222,.20);background:rgba(6,16,24,.78);color:#f2fbf8"></label>';
        }).join("");
      updRow.parentNode.appendChild(det);
      function refreshByokRoute(){
        var active=[];
        fields.forEach(function(f){try{if(localStorage.getItem(f[2]))active.push(f[0]);}catch(_){}});
        var lbl=det.querySelector("#baz-byok-route-lbl");
        if(lbl){
          lbl.textContent=active.length?("Route: BYOK ("+active.join(", ")+")"):"Route: san kle (gratis)";
          lbl.className="baz269-ws-badge "+(active.length?"connected":"missing");
        }
      }
      fields.forEach(function(f){
        var inp=det.querySelector("#baz-byok-in-"+f[0]);
        if(!inp)return;
        try{if(localStorage.getItem(f[2]))inp.placeholder="•••••••• (kle sove sou aparèy la)";}catch(_){}
        inp.onchange=function(){
          var v=inp.value.trim();
          if(!v){try{localStorage.removeItem(f[2]);}catch(_){}inp.placeholder="kle "+f[0]+" pa w";}
          else{try{localStorage.setItem(f[2],v);}catch(_){}inp.value="";inp.placeholder="•••••••• (kle sove sou aparèy la)";}
          refreshByokRoute();
        };
      });
      refreshByokRoute();
    }
  }
  new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});
  setTimeout(mount,600);
})();

/* 2.5.20 OpenRouter BYOK: key stays on-device, sent per-request header
   only, never in payload/history/logs. Function only; Antigravity styles. */
(function(){
  window.__bazORHeaders=function(){
    try{ var k=(localStorage.getItem("baz_openrouter_key")||"").trim();
      return /^sk-or-[A-Za-z0-9_-]{16,}$/.test(k)?{"X-BAZ-OpenRouter-Key":k}:{}; }catch(_){return{};}
  };
  function wire(){
    var mode=document.getElementById("baz270-or-mode"),
        key=document.getElementById("baz270-or-key"),
        clear=document.getElementById("baz270-or-clear"),
        status=document.getElementById("baz270-or-status");
    if(!mode||!key) return;
    mode.value=localStorage.getItem("baz_openrouter_mode")||"auto";
    function paintOr(txt,ok){
      if(!status)return;
      status.textContent=txt;
      status.className="baz270-or-badge "+(ok===true?"ok":ok===false?"bad":"pending");
      status.setAttribute("data-or-verified",ok===true?"1":ok===false?"0":"");
    }
    function verifyOr(k){
      if(!k){paintOr("",null);return Promise.resolve(false);}
      paintOr("Ap verifye kle a...",null);
      var base="";
      try{base=(document.getElementById("api-url-input")||{}).value||"";}catch(_){}
      if(!base)base="https://kreyol-hybrid-ai.fjtrealestate.workers.dev";
      function verifyDirect(k){
        return fetch("https://openrouter.ai/api/v1/auth/key",{
          method:"GET",headers:{"Authorization":"Bearer "+k}})
          .then(function(r){
            return r.text().then(function(t){
              var d={}; try{d=JSON.parse(t);}catch(_){}
              if(r.ok&&d&&d.data){
                paintOr("Konekte · Kle valid"+(d.data.is_free_tier?" · gratis":""),true);
                return true;
              }
              if(r.status===401||r.status===403){
                paintOr("Kle a pa valid — verifye l epi eseye ankò.",false);
                return false;
              }
              paintOr("M pa ka verifye kle a kounye a — verifye koneksyon w.",false);
              return false;
            });
          })
          .catch(function(){
            paintOr("M pa ka verifye kle a kounye a — verifye koneksyon w.",false);
            return false;
          });
      }
      return fetch(base.replace(/\/+$/,"")+"/api/openrouter/verify",{
        method:"POST",headers:{"x-baz-openrouter-key":k}})
        .then(function(r){
          if(r.status===404||r.status===405) return verifyDirect(k);
          return r.text().then(function(t){
            var d=null; try{d=JSON.parse(t);}catch(_){}
            if(!d) return verifyDirect(k);
            if(r.ok&&d.valid){
              paintOr("Konekte · Kle valid"+(d.is_free_tier?" · gratis":""),true);
              return true;
            }
            paintOr(d.message_ht||"Kle a pa valid — verifye l epi eseye ankò.",false);
            return false;
          });
        })
        .catch(function(){ return verifyDirect(k); });
    }
    window.__bazVerifyOpenRouterKey=verifyOr;
    var saved=localStorage.getItem("baz_openrouter_key")||"";
    if(saved){ key.placeholder="•••••••• (kle sove sou aparèy la)"; verifyOr(saved); }
    mode.addEventListener("change",function(){localStorage.setItem("baz_openrouter_mode",mode.value);});
    key.addEventListener("change",function(){
      var v=key.value.trim();
      if(!v) return;
      if(!/^sk-or-[A-Za-z0-9_-]{16,}$/.test(v)){
        paintOr("Kle a pa valid (li dwe kòmanse ak sk-or-).",false); return; }
      localStorage.setItem("baz_openrouter_key",v); key.value="";
      key.placeholder="•••••••• (kle sove sou aparèy la)";
      verifyOr(v);
    });
    if(clear)clear.addEventListener("click",function(){
      localStorage.removeItem("baz_openrouter_key"); key.value="";
      key.placeholder="sk-or-..."; paintOr("Kle efase",null);
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",wire); else wire();
})();

/* ===== BAZ COMPACT EXPANDING BOTTOM BAR, SOFT KEYBOARD & INSTANT BAR SEARCH ===== */
(function bazCompactBarAndSearch(){
  "use strict";
  if(window.__bazCompactBarInit)return;
  window.__bazCompactBarInit=true;
  var searchAbort=null,searchTimer=null,searchForced=false;
  var LOCAL_JUMPS=[
    {id:"meteyo",ic:"☀",title:"Meteyo an dirèk",sub:"Tan, lapli ak previzyon zòn ou",keys:"meteyo weather tan lapli soley van siklon",action:function(){if(window.__baz253&&window.__baz253.open)window.__baz253.open("bagay");}},
    {id:"espo",ic:"⚽",title:"Espò & Rezilta",sub:"Foutbòl, NBA, NFL ak klasman",keys:"espo sport football foutbol nba nfl match gòl gol",action:function(){if(window.__baz253&&window.__baz253.open)window.__baz253.open("bagay");}},
    {id:"spotlight",ic:"★",title:"Spotlight · Bagay Nèf",sub:"Nouvèl Ayiti, dyaspora ak atis",keys:"spotlight nouyel nouvel ayiti haiti bagay nef sosyal",action:function(){if(window.__baz253&&window.__baz253.open)window.__baz253.open("bagay");}},
    {id:"aprann",ic:"🎓",title:"Aprann & Quiz",sub:"Quiz entèaktif, Game-Show ak devwa",keys:"aprann quiz devwa mat lekol istwa jwet game",action:function(){if(window.__baz253&&window.__baz253.open)window.__baz253.open("aprann");}},
    {id:"recherche",ic:"🔎",title:"Rechèch Pwofon",sub:"Eksplore entènèt ak sous verifye",keys:"rechech rechèch search chèche cheche",action:function(){if(window.__baz253&&window.__baz253.open)window.__baz253.open("recherche");}}
  ];
  function escH(s){return String(s||"").replace(/[&<>"]/g,function(m){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m];});}
  function wireBar(){
    var form=document.getElementById("chat-form");
    var input=document.getElementById("prompt-input");
    var sBtn=document.getElementById("bar-search-btn");
    var drop=document.getElementById("baz-bar-suggest");
    if(!form||!input||!drop)return;

    function abortSearch(){
      if(searchTimer){clearTimeout(searchTimer);searchTimer=null;}
      if(searchAbort){try{searchAbort.abort();}catch(_){}searchAbort=null;}
    }
    function closeSuggest(){
      abortSearch();
      searchForced=false;
      drop.hidden=true;
      drop.innerHTML="";
      if(sBtn)sBtn.setAttribute("aria-pressed","false");
    }
    function updateExpanded(force){
      var hasVal=Boolean((input.value||"").trim());
      var focused=(document.activeElement===input);
      var expanded=Boolean(force||focused||hasVal||!drop.hidden||searchForced);
      form.classList.toggle("is-expanded",expanded);
      if(!expanded&&!hasVal){input.style.height="";}
    }
    window.__bazCloseBarSuggest=function(){closeSuggest();updateExpanded(false);};
    window.__bazStopBarSearchAndMic=function(){
      closeSuggest();
      updateExpanded(false);
      if(typeof window.__bazStopActiveMic==="function")window.__bazStopActiveMic();
    };

    function openResultItem(item){
      closeSuggest();
      input.blur();
      updateExpanded(false);
      var cleanUrl=typeof window.__bazCleanUrl==="function"?window.__bazCleanUrl(item.url||""):String(item.url||"");
      if(cleanUrl&&window.__baz258&&typeof window.__baz258.openMediaFrame==="function"){
        window.__baz258.openMediaFrame({
          title:item.title||"Rezilta",
          url:cleanUrl,
          src:item.source||item.domain||"Web",
          text:item.snippet||item.description||"",
          summary:item.snippet||item.description||""
        });
      }else if(cleanUrl){
        window.open(cleanUrl,"_blank","noopener,noreferrer");
      }else if(window.__baz253&&window.__baz253.ask){
        window.__baz253.ask(item.title||input.value);
      }
    }

    function renderSuggestions(q,liveItems,loading){
      var ql=String(q||"").trim().toLowerCase();
      var locals=LOCAL_JUMPS.filter(function(j){
        if(!ql)return true;
        return j.title.toLowerCase().indexOf(ql)>=0||j.keys.indexOf(ql)>=0;
      }).slice(0,ql?2:4);
      var html='<div class="baz-bs-head"><span>'+(loading?"Ap chèche an dirèk...":(ql?"Rezilta rapid pou “"+escH(q.slice(0,28))+"”":"Aksè rapid BAZ"))+'</span>'+
        '<button type="button" class="baz-bs-close" aria-label="Fèmen">✕</button></div>';
      var liveList=Array.isArray(liveItems)?liveItems.slice(0,4):[];
      liveList.forEach(function(it,idx){
        var dom=it.source||"";
        if(!dom&&it.url){try{dom=new URL(it.url).hostname.replace(/^www\./,"");}catch(_){}}
        html+='<button type="button" class="baz-bs-item" data-live-idx="'+idx+'" role="option">'+
          '<span class="baz-bs-ic">↗</span>'+
          '<span class="baz-bs-txt"><b>'+escH(it.title||dom||"Sous")+'</b>'+
          '<small>'+escH((dom?dom+" · ":"")+(it.snippet||it.description||""))+'</small></span></button>';
      });
      locals.forEach(function(j){
        html+='<button type="button" class="baz-bs-item" data-jump="'+j.id+'" role="option">'+
          '<span class="baz-bs-ic">'+j.ic+'</span>'+
          '<span class="baz-bs-txt"><b>'+escH(j.title)+'</b><small>'+escH(j.sub)+'</small></span></button>';
      });
      if(ql&&!liveList.length&&!loading&&!locals.length){
        html+='<button type="button" class="baz-bs-item" data-ask-now="1" role="option">'+
          '<span class="baz-bs-ic">→</span>'+
          '<span class="baz-bs-txt"><b>Mande BAZ: '+escH(q.slice(0,52))+'</b><small>Peze Voye pou repons konplè</small></span></button>';
      }
      drop.innerHTML=html;
      drop.hidden=false;
      var cl=drop.querySelector(".baz-bs-close");
      if(cl)cl.onclick=function(){closeSuggest();updateExpanded(false);};
      drop.querySelectorAll("[data-jump]").forEach(function(b){
        b.onclick=function(){
          var j=LOCAL_JUMPS.find(function(x){return x.id===b.dataset.jump;});
          closeSuggest();input.blur();updateExpanded(false);
          if(j&&j.action)j.action();
        };
      });
      drop.querySelectorAll("[data-live-idx]").forEach(function(b){
        b.onclick=function(){
          var it=liveList[Number(b.dataset.liveIdx)];
          if(it)openResultItem(it);
        };
      });
      var askBtn=drop.querySelector("[data-ask-now]");
      if(askBtn)askBtn.onclick=function(){closeSuggest();form.requestSubmit?form.requestSubmit():form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));};
    }

    function triggerSuggest(){
      var q=(input.value||"").trim();
      abortSearch();
      if(!q&&!searchForced){drop.hidden=true;return;}
      if(q.length<2){
        if(searchForced)renderSuggestions(q,[],false);
        else drop.hidden=true;
        return;
      }
      if(!searchForced&&q.length>80){drop.hidden=true;return;}
      renderSuggestions(q,[],navigator.onLine!==false);
      if(navigator.onLine===false)return;
      searchTimer=setTimeout(function(){
        var ac=new AbortController();
        searchAbort=ac;
        var base="";
        try{base=(document.getElementById("api-url-input")||{}).value||"";}catch(_){}
        if(!base||/^http:\/\/localhost/i.test(base))base="https://kreyol-hybrid-ai.fjtrealestate.workers.dev";
        fetch(base.replace(/\/+$/,"")+"/api/search",{
          method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({query:q,limit:4,language:localStorage.getItem("baz_lang")||"ht"}),
          signal:ac.signal
        }).then(function(r){return r.ok?r.json():null;})
          .then(function(d){
            if(ac.signal.aborted||searchAbort!==ac)return;
            var arr=(d&&(d.results||d.items||d.sources))||[];
            renderSuggestions(q,arr,false);
          })
          .catch(function(){
            if(ac.signal.aborted||searchAbort!==ac)return;
            renderSuggestions(q,[],false);
          });
      },280);
    }

    input.addEventListener("focus",function(){updateExpanded(true);if(searchForced)triggerSuggest();});
    input.addEventListener("input",function(){updateExpanded(true);triggerSuggest();});
    input.addEventListener("blur",function(){
      setTimeout(function(){
        if(document.activeElement!==input&&!drop.contains(document.activeElement)){
          if(!(input.value||"").trim()&&!searchForced)closeSuggest();
          updateExpanded(false);
        }
      },140);
    });
    if(sBtn){
      sBtn.addEventListener("click",function(){
        searchForced=!searchForced;
        sBtn.setAttribute("aria-pressed",String(searchForced));
        if(searchForced){
          updateExpanded(true);
          input.focus();
          triggerSuggest();
        }else{
          closeSuggest();
          updateExpanded(false);
        }
      });
    }
    form.addEventListener("submit",function(){
      closeSuggest();
      setTimeout(function(){updateExpanded(false);},40);
    },true);

    /* Soft-keyboard visualViewport listener: float bar & dropdown above Android IME */
    var baseH=window.innerHeight||0;
    function syncKb(){
      var vv=window.visualViewport;
      if(vv){
        if(vv.height>baseH)baseH=vv.height;
        var kbOpen=(baseH-vv.height)>140&&(document.activeElement===input||Boolean(document.activeElement&&/INPUT|TEXTAREA/.test(document.activeElement.tagName)));
        document.body.classList.toggle("baz-kb-open",kbOpen);
      }else{
        document.body.classList.toggle("baz-kb-open",document.activeElement===input);
      }
    }
    if(window.visualViewport){
      window.visualViewport.addEventListener("resize",syncKb);
    }
    input.addEventListener("focus",function(){setTimeout(syncKb,120);});
    input.addEventListener("blur",function(){setTimeout(function(){document.body.classList.remove("baz-kb-open");},120);});
    window.addEventListener("pagehide",function(){abortSearch();if(typeof window.__bazStopActiveMic==="function")window.__bazStopActiveMic();});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",wireBar);else wireBar();
})();
