(function () {
  "use strict";

  const SDK = window.KreyolHybridSDK;
  const DEFAULT_ORIGIN =
    window.location.protocol.startsWith("http") ? window.location.origin : "http://localhost:7860";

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
      theme: "light",
      mode: "local_first",
      title: "Asistan Kreyòl",
      launcherLabel: "Pale Kreyòl",
      accent: "#133B5C",
      voice: true,
      autoplay: true,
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

  // Top-level view switching
  const tabStudio = $("tab-studio");
  const tabEmbed = $("tab-embed");
  const viewStudio = $("view-studio");
  const viewEmbed = $("view-embed");

  function switchView(target) {
    const isStudio = target === "studio";
    tabStudio.setAttribute("aria-selected", String(isStudio));
    tabEmbed.setAttribute("aria-selected", String(!isStudio));
    viewStudio.hidden = !isStudio;
    viewEmbed.hidden = isStudio;
    if (!isStudio) {
      renderEmbedPreview();
      renderEmbedCode();
    } else {
      // Remove any floating preview widget when returning to Testing Studio
      const floating = document.getElementById("floating-preview-widget");
      if (floating) floating.remove();
    }
  }

  tabStudio.addEventListener("click", () => switchView("studio"));
  tabEmbed.addEventListener("click", () => switchView("embed"));

  // Health Check
  async function pingServer() {
    state.apiUrl = (apiUrlInput.value || "").trim().replace(/\/+$/, "");
    connLabel.textContent = "Ap konekte...";
    try {
      if (!state.apiUrl) throw new Error("Pa gen URL");
      const res = await fetch(`${state.apiUrl}/health`, { method: "GET" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.isLive = true;
      state.health = data;
      connPill.dataset.state = "live";
      connLabel.textContent = data.cloud_available
        ? "Live · Local + Cloud"
        : "Live · Local sèlman";
      if (data.models) {
        activeModelsLabel.textContent = `Local: ${data.models.llm_local_gguf.split("/").pop()} · Cloud: ${data.models.llm_cloud}`;
      }
    } catch (_) {
      state.isLive = false;
      state.health = null;
      connPill.dataset.state = "demo";
      connLabel.textContent = "Mòd Demo (API pa reponn)";
      activeModelsLabel.textContent = "Similatè lokal pou tès rapid";
    }
    updateRoutePreview();
  }

  pingBtn.addEventListener("click", pingServer);
  apiUrlInput.addEventListener("change", pingServer);

  // Route Prediction Preview
  function updateRoutePreview() {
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

  // IPN quick insert buttons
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

  // Inspector subtabs
  const inspTabNorm = $("insp-tab-norm");
  const inspTabJson = $("insp-tab-json");
  const inspPanelNorm = $("insp-panel-norm");
  const inspPanelJson = $("insp-panel-json");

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

  function updateInspector(result) {
    if (!result) return;
    state.lastResult = result;
    $("insp-display").textContent = result.response || "—";
    $("insp-tts").textContent = result.tts_text || "—";
    $("insp-json").textContent = JSON.stringify(result, null, 2);
  }

  // Render Chat Messages
  function renderChat() {
    if (state.messages.length === 0) {
      chatStream.innerHTML = `
        <div class="empty-state">
          <h2>Teste Asistan Kreyòl Ayisyen an</h2>
          <p>
            Chak mesaj pase nan routè lokal-an-premye a. Teste konvèsasyon senp lokalman,
            eskalasyon Cloud, ak sentèz vwa MMS-TTS — oubyen ale nan onglet <strong>Embed &amp; Integrate</strong> pou mete l nan aplikasyon w lan.
          </p>
          <div class="starter-grid">
            <button type="button" class="starter-btn" data-prompt="Bonjou! Kijan ou ye jodi a?">
              <span class="starter-tag local">Local · Salitasyon</span>
              <span class="starter-text">Bonjou! Kijan ou ye jodi a?</span>
            </button>
            <button type="button" class="starter-btn" data-prompt="Ekri kòd Python pou kalkile fibonachi, epi eksplike l an Kreyòl senp.">
              <span class="starter-tag cloud">Cloud · Eskalasyon Mo-Kle</span>
              <span class="starter-text">Ekri kòd Python pou kalkile fibonachi</span>
            </button>
            <button type="button" class="starter-btn" data-prompt="Eksplike m ki sa entèlijans atifisyèl ye an Kreyòl Ayisyen senp.">
              <span class="starter-tag local">Local · Kreyòl IPN</span>
              <span class="starter-text">Ki sa entèlijans atifisyèl ye?</span>
            </button>
            <button type="button" class="starter-btn" data-prompt="Analize avantaj yon sistèm lokal-an-premye pou konfidansyalite done --cloud">
              <span class="starter-tag cloud">Cloud · Flag --cloud</span>
              <span class="starter-text">Analize konfidansyalite lokal-an-premye</span>
            </button>
          </div>
        </div>
      `;
      chatStream.querySelectorAll(".starter-btn").forEach((btn) => {
        btn.addEventListener("click", () => submitText(btn.dataset.prompt));
      });
      return;
    }

    chatStream.innerHTML = "";
    state.messages.forEach((msg) => {
      const el = document.createElement("div");
      el.className = `msg msg-${msg.role}`;

      if (msg.role === "assistant") {
        const meta = document.createElement("div");
        meta.className = "msg-meta";
        const badge = document.createElement("span");
        badge.className = `backend-badge ${msg.backend}`;
        badge.textContent = msg.backend === "cloud" ? "☁️ Cloud" : "🟢 Local";
        meta.appendChild(badge);

        const reason = document.createElement("span");
        reason.textContent = msg.route_reason || "";
        meta.appendChild(reason);

        if (typeof msg.latency_ms === "number") {
          const lat = document.createElement("span");
          lat.textContent = `· ${Math.round(msg.latency_ms)} ms`;
          meta.appendChild(lat);
        }
        el.appendChild(meta);
      }

      const bubble = document.createElement("div");
      bubble.className = "msg-bubble";
      bubble.textContent = msg.content;
      el.appendChild(bubble);

      if (msg.role === "assistant") {
        const actions = document.createElement("div");
        actions.className = "msg-actions";
        if (msg.fullAudioUrl) {
          const audio = document.createElement("audio");
          audio.className = "msg-audio";
          audio.controls = true;
          audio.src = msg.fullAudioUrl;
          actions.appendChild(audio);
        }
        if (msg.rawResult) {
          const inspBtn = document.createElement("button");
          inspBtn.type = "button";
          inspBtn.className = "inspect-link";
          inspBtn.textContent = "Enspekte JSON / TTS";
          inspBtn.addEventListener("click", () => updateInspector(msg.rawResult));
          actions.appendChild(inspBtn);
        }
        if (actions.childElementCount > 0) el.appendChild(actions);
      }
      chatStream.appendChild(el);
    });
    chatStream.scrollTop = chatStream.scrollHeight;
  }

  function simulateTurn(prompt) {
    const mode = modeSelect.value;
    const pred = SDK.predictRoute(prompt, mode);
    const lower = prompt.toLowerCase();
    let response;
    if (lower.includes("ekri kòd") || lower.includes("fibonachi")) {
      response =
        "Men yon kòd Python kout pou sekans Fibonacci a:\n\n" +
        "def fibonacci(n):\n    if n <= 1:\n        return n\n    return fibonacci(n - 1) + fibonacci(n - 2)\n\n" +
        "Chak nouvo nimewo se adisyon de nimewo ki vin anvan l yo.";
    } else if (lower.includes("bonjou") || lower.includes("kijan ou ye")) {
      response =
        "Bonjou! Mwen anfòm anpil, mèsi. Mwen se asistan Kreyòl Ayisyen ou ki travay lokalman an premye.";
    } else {
      response =
        pred.backend === "cloud"
          ? "Repons sa a pase sou Cloud pou analiz ki pi pwofon an Kreyòl Ayisyen estanda (òtograf IPN)."
          : "Mwen byen konprann mesaj ou a lokalman! Mwen prè pou ede w an Kreyòl Ayisyen natirèl.";
    }
    return {
      user_text: prompt,
      response,
      tts_text: SDK.stripMarkdownForTTS(response),
      backend: pred.backend,
      badge: pred.backend === "cloud" ? "☁️ Cloud" : "🟢 Local",
      route_reason: `${pred.reason} (demo)`,
      fallback_triggered: false,
      audio_url: null,
      latency_ms: pred.backend === "cloud" ? 890 : 380,
    };
  }

  async function submitText(text) {
    const cleaned = String(text || "").trim();
    if (!cleaned || state.busy) return;

    state.messages.push({ role: "user", content: cleaned });
    renderChat();

    state.busy = true;
    sendBtn.disabled = true;
    sendBtn.textContent = "Ap reponn...";

    const history = state.messages
      .slice(-9, -1)
      .map((m) => ({ role: m.role, content: m.content }));

    let data;
    try {
      if (state.isLive && state.apiUrl) {
        const res = await fetch(`${state.apiUrl}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: cleaned,
            history,
            mode: modeSelect.value,
            generate_audio: ttsToggle.checked,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      } else if (demoFallbackToggle.checked) {
        await new Promise((r) => setTimeout(r, 350));
        data = simulateTurn(cleaned);
      } else {
        throw new Error("Sèvè API pa konekte epi mòd Demo dezaktive");
      }
    } catch (err) {
      if (demoFallbackToggle.checked) {
        data = simulateTurn(cleaned);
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
          latency_ms: 0,
        };
      }
    } finally {
      state.busy = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Voye";
    }

    const fullAudioUrl =
      data.audio_url && state.apiUrl && data.audio_url.startsWith("/")
        ? `${state.apiUrl}${data.audio_url}`
        : data.audio_url;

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

    if (fullAudioUrl && autoplayToggle.checked) {
      const audios = chatStream.querySelectorAll("audio");
      const lastAudio = audios[audios.length - 1];
      if (lastAudio) lastAudio.play().catch(() => {});
    }
  }

  async function submitAudioFile(fileOrBlob, filename) {
    if (state.busy) return;
    if (!state.isLive || !state.apiUrl) {
      state.messages.push({
        role: "assistant",
        content:
          "Transkripsyon Whisper HT an dirèk mande koneksyon ak sèvè FastAPI a (egzanp http://localhost:7860).",
        backend: "local",
        route_reason: "audio_requires_live_api",
        latency_ms: 0,
      });
      renderChat();
      return;
    }

    state.busy = true;
    sendBtn.disabled = true;
    sendBtn.textContent = "Ap transkri...";
    try {
      const form = new FormData();
      form.append("file", fileOrBlob, filename || "recording.wav");
      form.append("mode", modeSelect.value);
      form.append("generate_audio", String(ttsToggle.checked));
      const res = await fetch(`${state.apiUrl}/api/chat/audio`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.user_text) {
        state.messages.push({ role: "user", content: `🎙 ${data.user_text}` });
      }
      const fullAudioUrl =
        data.audio_url && data.audio_url.startsWith("/")
          ? `${state.apiUrl}${data.audio_url}`
          : data.audio_url;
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
    } catch (err) {
      state.messages.push({
        role: "assistant",
        content: `Erè pandan tretman odyo a: ${err.message}`,
        backend: "local",
        route_reason: "audio_error",
        latency_ms: 0,
      });
      renderChat();
    } finally {
      state.busy = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Voye";
    }
  }

  // Microphone recording (WAV PCM)
  async function toggleMic() {
    if (state.recording) {
      state.recording = false;
      micBtn.classList.remove("recording");
      try {
        if (state.processor) state.processor.disconnect();
        if (state.audioCtx) state.audioCtx.close();
        if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
      } catch (_) {}
      const total = state.pcmChunks.reduce((acc, c) => acc + c.length, 0);
      if (total > 0) {
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of state.pcmChunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        const wav = SDK.encodeWavBlob(merged, state.sampleRate);
        await submitAudioFile(wav, "mic.wav");
      }
      state.pcmChunks = [];
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert("Mikwofòn pa disponib nan navigatè sa a. Ou ka chaje yon fichye .wav pito.");
      return;
    }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      state.audioCtx = new AudioCtx();
      state.sampleRate = state.audioCtx.sampleRate || 16000;
      const source = state.audioCtx.createMediaStreamSource(state.stream);
      state.processor = state.audioCtx.createScriptProcessor(4096, 1, 1);
      state.pcmChunks = [];
      state.processor.onaudioprocess = (e) => {
        if (!state.recording) return;
        state.pcmChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      };
      source.connect(state.processor);
      state.processor.connect(state.audioCtx.destination);
      state.recording = true;
      micBtn.classList.add("recording");
    } catch (err) {
      alert(`Pa kapab jwenn aksè mikwofòn: ${err.message}`);
    }
  }

  micBtn.addEventListener("click", toggleMic);
  audioUploadInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      submitAudioFile(file, file.name);
      e.target.value = "";
    }
  });

  $("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = promptInput.value;
    promptInput.value = "";
    updateRoutePreview();
    submitText(val);
  });

  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("chat-form").requestSubmit();
    }
  });

  $("clear-chat-btn").addEventListener("click", () => {
    state.messages = [];
    renderChat();
  });

  // One-click acceptance scenarios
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
  const embTitle = $("emb-title");
  const embLauncher = $("emb-launcher");
  const embVoice = $("emb-voice");
  const embAutoplay = $("emb-autoplay");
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
    state.embed.apiUrl = (embApiUrl.value || DEFAULT_ORIGIN).trim().replace(/\/+$/, "");
    state.embed.position = embPosition.value;
    state.embed.theme = embTheme.value;
    state.embed.mode = embMode.value;
    state.embed.title = embTitle.value || "Asistan Kreyòl";
    state.embed.launcherLabel = embLauncher.value || "Pale Kreyòl";
    state.embed.voice = embVoice.checked;
    state.embed.autoplay = embAutoplay.checked;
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

  // Boot
  apiUrlInput.value = DEFAULT_ORIGIN;
  embApiUrl.value = DEFAULT_ORIGIN;
  renderChat();
  updateRoutePreview();
  pingServer();
})();
