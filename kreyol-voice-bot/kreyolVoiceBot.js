/**
 * Zero-dependency Node.js / Cloudflare Worker compatible wrapper
 * for the 100% zero-cost Haitian Creole voice chatbot:
 *   Groq Whisper STT -> Groq / Gemini LLM -> Local Fatiman-TTS-v2 CPU server
 */

function _env(name, fallback = undefined) {
  if (typeof process !== "undefined" && process.env && process.env[name]) {
    return process.env[name];
  }
  return fallback;
}

export class KreyolVoiceBot {
  constructor(config = {}) {
    this.llmProvider = (config.llmProvider || _env("LLM_PROVIDER", "groq")).toLowerCase();

    this.groqKey = config.groqKey || _env("GROQ_API_KEY");
    this.groqSttModel = config.groqSttModel || _env("GROQ_STT_MODEL", "whisper-large-v3");
    this.groqLlmModel = config.groqLlmModel || _env("GROQ_LLM_MODEL", "openai/gpt-oss-120b");

    this.geminiKey = config.geminiKey || _env("GEMINI_API_KEY") || _env("GOOGLE_API_KEY");
    this.geminiLlmModel = config.geminiLlmModel || _env("GEMINI_LLM_MODEL", "gemini-3.5-flash-lite");

    this.fatimanUrl = config.fatimanUrl || _env("FATIMAN_API_URL", "http://localhost:8000/tts");
    this.fatimanVoice = config.fatimanVoice || _env("FATIMAN_VOICE", "female1");

    this.systemPrompt =
      "Ou se yon asistan vokal itil ki pale Kreyòl Ayisyen natirèl. " +
      "Reponn kout, klè, ak nan yon ton konvèsasyon (1 a 3 fraz max) " +
      "paske repons ou pral li awotvwa. Ekri chif yo an lèt.";
  }

  async transcribe(audioBlobOrBuffer, filename = "input.wav", language = "ht") {
    const form = new FormData();
    const blob =
      audioBlobOrBuffer instanceof Blob
        ? audioBlobOrBuffer
        : new Blob([audioBlobOrBuffer], { type: "audio/wav" });

    form.append("file", blob, filename);
    form.append("model", this.groqSttModel);
    form.append("language", language);
    form.append("response_format", "text");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.groqKey}` },
      body: form,
    });

    if (!res.ok) throw new Error(`Groq STT Error ${res.status}: ${await res.text()}`);
    return (await res.text()).trim();
  }

  async think(userText, history = []) {
    if (this.llmProvider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.geminiLlmModel)}:generateContent?key=${encodeURIComponent(this.geminiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: this.systemPrompt }] },
          contents: [
            ...history.map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            })),
            { role: "user", parts: [{ text: userText }] },
          ],
          generationConfig: { temperature: 0.6, maxOutputTokens: 180 },
        }),
      });
      if (!res.ok) throw new Error(`Gemini Error ${res.status}: ${await res.text()}`);
      const data = await res.json();
      return data.candidates[0].content.parts[0].text.trim();
    }

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.groqKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.groqLlmModel,
        temperature: 0.6,
        max_tokens: 180,
        messages: [
          { role: "system", content: this.systemPrompt },
          ...history,
          { role: "user", content: userText },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Groq LLM Error ${res.status}: ${await res.text()}`);
    const data = await res.json();
    return data.choices[0].message.content.trim();
  }

  async speak(text) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(this.fatimanUrl, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice: this.fatimanVoice }),
      });
      if (!res.ok) throw new Error(`Fatiman TTS Error ${res.status}: ${await res.text()}`);
      return await res.arrayBuffer();
    } finally {
      clearTimeout(timer);
    }
  }

  async chatVoice(audioBuffer, filename = "input.wav") {
    const userText = await this.transcribe(audioBuffer, filename);
    const replyText = await this.think(userText);
    const audioArrayBuffer = await this.speak(replyText);
    return { userText, replyText, audioArrayBuffer };
  }
}

// CLI entrypoint (Node.js only — safe to import inside Cloudflare Workers)
if (
  typeof process !== "undefined" &&
  process.argv &&
  process.argv[1] &&
  import.meta.url === `file://${process.argv[1]}`
) {
  const fs = await import("node:fs");
  const bot = new KreyolVoiceBot();
  const inputAudio = fs.readFileSync("./user_input.wav");
  const { userText, replyText, audioArrayBuffer } = await bot.chatVoice(inputAudio);
  fs.writeFileSync("./bot_reply.wav", Buffer.from(audioArrayBuffer));
  console.log({ userText, replyText, saved: "./bot_reply.wav" });
}
