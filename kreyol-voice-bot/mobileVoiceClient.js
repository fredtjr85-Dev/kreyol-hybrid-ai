/**
 * Single-Tap Hands-Free Mobile Mic & Offline Voice Client for BAZ.
 *
 * Solves mobile autoplay blocking, manual double-tap recording, slow uploads,
 * and offline TTS silence:
 *  - Pre-unlocks AudioContext + <audio> directly inside the user's tap gesture
 *  - Records compact audio/webm;codecs=opus with echoCancellation & noiseSuppression
 *  - Uses RMS Voice Activity Detection (1.8s silence timer) to auto-send & auto-resume
 *  - Plays Fatiman-TTS-v2 WAV when reachable, falling back to device speechSynthesis
 */
export class MobileKreyolVoiceClient {
  constructor({
    ttsUrl = "http://localhost:8000/tts",
    voice = "female1",
    silenceMs = 1800,
    rmsThreshold = 0.02,
    onAudioReady,
    onStatusChange = () => {},
  } = {}) {
    this.ttsUrl = ttsUrl;
    this.voice = voice;
    this.silenceMs = silenceMs;
    this.rmsThreshold = rmsThreshold;
    this.onAudioReady = onAudioReady;
    this.onStatusChange = onStatusChange;

    this.active = false;
    this.audioCtx = null;
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
    this.vadTimer = null;
    this.player = new Audio();
    this.player.preload = "auto";
  }

  /** Must be called directly inside the user's tap/click handler on mobile */
  async toggle() {
    if (this.active) {
      this.stop();
      return;
    }
    this.active = true;
    await this._unlockAudio();
    await this._startListeningLoop();
  }

  async _unlockAudio() {
    try {
      this.audioCtx = this.audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }
      this.player.src =
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      await this.player.play().catch(() => {});
    } catch {
      // Ignore unlock errors on restricted WebViews
    }
  }

  async _startListeningLoop() {
    if (!this.active) return;
    this.onStatusChange("listening");

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });

    const source = this.audioCtx.createMediaStreamSource(this.stream);
    const analyser = this.audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const mimeType =
      typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "";
    this.recorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType, audioBitsPerSecond: 24000 })
      : new MediaRecorder(this.stream);

    this.chunks = [];
    let heardSpeech = false;
    let lastSoundTime = Date.now();

    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };

    this.recorder.onstop = async () => {
      clearInterval(this.vadTimer);
      this._releaseStream();

      const blob = new Blob(this.chunks, { type: this.recorder.mimeType || "audio/webm" });
      if (!heardSpeech || blob.size < 1000) {
        if (this.active) this._startListeningLoop();
        return;
      }

      this.onStatusChange("processing");
      try {
        const replyText = await this.onAudioReady(blob);
        if (replyText) {
          this.onStatusChange("speaking");
          await this.speakWithFallback(replyText);
        }
      } catch (err) {
        console.error("[Baz VoiceClient] Turn failed:", err);
        await this.speakOffline("Eskize mwen, koneksyon an koupe. Tanpri eseye ankò.");
      }

      if (this.active) {
        this._startListeningLoop();
      }
    };

    this.recorder.start(250);

    const pcm = new Float32Array(analyser.fftSize);
    this.vadTimer = setInterval(() => {
      analyser.getFloatTimeDomainData(pcm);
      let sum = 0;
      for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
      const rms = Math.sqrt(sum / pcm.length);

      if (rms > this.rmsThreshold) {
        heardSpeech = true;
        lastSoundTime = Date.now();
      } else if (heardSpeech && Date.now() - lastSoundTime >= this.silenceMs) {
        clearInterval(this.vadTimer);
        if (this.recorder.state === "recording") {
          this.recorder.stop();
        }
      }
    }, 100);
  }

  /** Plays Fatiman-TTS-v2 WAV if reachable; otherwise falls back to on-device TTS */
  async speakWithFallback(text) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return this.speakOffline(text);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(this.ttsUrl, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice: this.voice }),
      });
      if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
      const wavBlob = await res.blob();
      const url = URL.createObjectURL(wavBlob);
      await new Promise((resolve) => {
        this.player.src = url;
        this.player.onended = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        this.player.onerror = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        this.player.play().catch(() => resolve());
      });
    } catch (err) {
      console.warn("[Baz VoiceClient] Fatiman server unreachable, using offline TTS:", err.message);
      await this.speakOffline(text);
    } finally {
      clearTimeout(timer);
    }
  }

  /** On-device fallback using device speechSynthesis (ht-HT -> fr-HT -> fr-FR) */
  speakOffline(text) {
    return new Promise((resolve) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return resolve();
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.toLowerCase().startsWith("ht")) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("fr-ht")) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("fr"));
      if (preferred) {
        utter.voice = preferred;
        utter.lang = preferred.lang;
      }
      utter.rate = 0.95;
      utter.volume = 1.0;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
  }

  _releaseStream() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }

  stop() {
    this.active = false;
    clearInterval(this.vadTimer);
    if (this.recorder && this.recorder.state === "recording") {
      this.recorder.stop();
    }
    this._releaseStream();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.player.pause();
    this.onStatusChange("idle");
  }
}
