/**
 * Wake Word ("Baz") + Always-Listening VAD + 3-Tier TTS + Native Android Clock Bridge
 */
const WAKE_WORD_REGEX = /\b(baz|báz|bas|boss|hey baz|bonjou baz|ok baz)\b/i;

export class MobileKreyolVoiceClient {
  constructor({
    ttsUrl = "http://192.168.1.50:8000/tts",
    voice = "female1",
    silenceMs = 1600,
    rmsThreshold = 0.018,
    requireWakeWord = true,
    onAudioReady,
    onStatusChange = () => {},
  } = {}) {
    this.ttsUrl = ttsUrl;
    this.voice = voice;
    this.silenceMs = silenceMs;
    this.rmsThreshold = rmsThreshold;
    this.requireWakeWord = requireWakeWord;
    this.onAudioReady = onAudioReady;
    this.onStatusChange = onStatusChange;

    this.active = false;
    this.audioCtx = null;
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
    this.vadTimer = null;
    this.wakeRec = null;
    this.player = new Audio();
    this.player.preload = "auto";
  }

  getDeviceClockString() {
    if (
      typeof window !== "undefined" &&
      window.AndroidSystem &&
      typeof window.AndroidSystem.getLocalDateTime === "function"
    ) {
      try {
        return window.AndroidSystem.getLocalDateTime();
      } catch {}
    }
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date());
  }

  async startAlwaysListening() {
    this.active = true;
    await this._unlockAudio();
    if (this.requireWakeWord && this._supportsSpeechRecognition()) {
      this._startWakeWordListener();
    } else {
      await this._startListeningLoop();
    }
  }

  async toggle() {
    if (this.active) {
      this.stop();
      return;
    }
    this.active = true;
    await this._unlockAudio();
    await this._startListeningLoop();
  }

  _supportsSpeechRecognition() {
    return typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  }

  _startWakeWordListener() {
    if (!this.active) return;
    this._stopWakeWordListener();

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.wakeRec = new SpeechRec();
    this.wakeRec.continuous = true;
    this.wakeRec.interimResults = true;
    this.wakeRec.lang = "fr-FR";

    this.onStatusChange("waiting_wake_word");

    this.wakeRec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript.trim();
        if (WAKE_WORD_REGEX.test(transcript)) {
          this._stopWakeWordListener();
          this._startListeningLoop();
          break;
        }
      }
    };

    this.wakeRec.onend = () => {
      if (this.active && !this.recorder) {
        setTimeout(() => this._startWakeWordListener(), 250);
      }
    };

    try {
      this.wakeRec.start();
    } catch {
      this._startListeningLoop();
    }
  }

  _stopWakeWordListener() {
    if (this.wakeRec) {
      try {
        this.wakeRec.onend = null;
        this.wakeRec.stop();
      } catch {}
      this.wakeRec = null;
    }
  }

  async _unlockAudio() {
    try {
      this.audioCtx = this.audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (this.audioCtx.state === "suspended") await this.audioCtx.resume();
      this.player.src =
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      await this.player.play().catch(() => {});
    } catch {}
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
      ? new MediaRecorder(this.stream, { mimeType, audioBitsPerSecond: 32000 })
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
      const recordedMime = this.recorder?.mimeType || "audio/webm";
      this.recorder = null;

      const blob = new Blob(this.chunks, { type: recordedMime });
      if (!heardSpeech || blob.size < 1000) {
        if (this.active) {
          this.requireWakeWord && this._supportsSpeechRecognition()
            ? this._startWakeWordListener()
            : this._startListeningLoop();
        }
        return;
      }

      this.onStatusChange("processing");
      try {
        const replyText = await this.onAudioReady(blob, this.getDeviceClockString());
        if (replyText) {
          this.onStatusChange("speaking");
          await this.speakWithFallback(replyText);
        }
      } catch (err) {
        console.error("[Baz VoiceClient] Turn failed:", err);
        await this.speakOffline("Eskize m, koneksyon an koupe. Tanpri eseye ankò.");
      }

      if (this.active) {
        this.requireWakeWord && this._supportsSpeechRecognition()
          ? this._startWakeWordListener()
          : this._startListeningLoop();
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
        if (this.recorder && this.recorder.state === "recording") {
          this.recorder.stop();
        }
      }
    }, 100);
  }

  async speakWithFallback(text) {
    if (typeof navigator !== "undefined" && navigator.onLine) {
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
        return;
      } catch (err) {
        console.warn("[Baz] Fatiman TTS unreachable, falling back to on-system TTS:", err.message);
      } finally {
        clearTimeout(timer);
      }
    }
    await this.speakOffline(text);
  }

  speakOffline(text) {
    if (
      typeof window !== "undefined" &&
      window.AndroidTTS &&
      typeof window.AndroidTTS.speak === "function"
    ) {
      try {
        window.AndroidTTS.speak(text);
        return Promise.resolve();
      } catch {}
    }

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
    this._stopWakeWordListener();
    clearInterval(this.vadTimer);
    if (this.recorder && this.recorder.state === "recording") this.recorder.stop();
    this._releaseStream();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.player.pause();
    this.onStatusChange("idle");
  }
}
