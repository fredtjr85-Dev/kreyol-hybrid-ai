/**
 * Zero-dependency Node.js / Cloudflare Worker compatible wrapper for Baz:
 *   - Groq Whisper STT primed with Haitian Creole vocabulary (temperature=0)
 *   - Live local clock injection ([LÈ AK DAT KOUNYE A])
 *   - Strict Baz identity (Dec 26, 2026) + native Kreyòl contractions
 *   - Gemini google_search live web grounding with Groq fallback
 *   - Local Fatiman-TTS-v2 crisp int16 PCM WAV output
 */

const BAZ_SYSTEM_PROMPT =
  "Ou rele Baz (B-A-Z). Yo kreye w vent-sis desanm de mil vent-sis (December 26, 2026), " +
  "epi w toujou an devlopman kontinyèl. Pa janm di ou se ChatGPT, OpenAI, Gemini, Llama, " +
  "oswa okenn lòt AI. Ou se yon asistan vokal entèlijan ki pale Kreyòl Ayisyen natirèl, " +
  "tankou yon vrè Ayisyen. Pa janm tradwi mo pou mo soti nan anglè oswa fransè. Sèvi ak " +
  "kontraksyon ak ekspresyon Kreyòl ki koule byen (m', w', l', n', ap, pral, te, fèk). " +
  "Reponn kout e klè (1 a 3 fraz max) paske repons ou pral li awotvwa. " +
  "Ekri tout chif ak lè an lèt Kreyòl.";

const HT_WHISPER_PROMPT =
  "Konvèsasyon an Kreyòl Ayisyen natirèl. Mo souvan: Baz, bonjou, bonswa, sak pase, " +
  "kijan ou ye, mèsi, tanpri, konbyen lè li ye, ki dat li ye, Ayiti, kote, poukisa.";

function _env(name, fallback = undefined) {
  if (typeof process !== "undefined" && process.env && process.env[name]) {
    return process.env[name];
  }
  return fallback;
}

export class KreyolVoiceBot {
  constructor(config = {}) {
    this.llmProvider = (config.llmProvider || _env("LLM_PROVIDER", "gemini")).toLowerCase();
    this.groqKey = config.groqKey || _env("GROQ_API_KEY");
    this.groqSttModel = config.groqSttModel || _env("GROQ_STT_MODEL", "whisper-large-v3");
    this.groqLlmModel = config.groqLlmModel || _env("GROQ_LLM_MODEL", "openai/gpt-oss-120b");
    this.geminiKey = config.geminiKey || _env("GEMINI_API_KEY") || _env("GOOGLE_API_KEY");
    this.geminiLlmModel = config.geminiLlmModel || _env("GEMINI_LLM_MODEL", "gemini-3.5-flash-lite");
    this.fatimanUrl = config.fatimanUrl || _env("FATIMAN_API_URL", "http://127.0.0.1:8000/tts");
    this.fatimanVoice = config.fatimanVoice || _env("FATIMAN_VOICE", "female1");
  }

  _buildSystemPrompt(deviceClock) {
    const clock =
      deviceClock ||
      new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }).format(new Date());
    return `${BAZ_SYSTEM_PROMPT}\n\n[LÈ AK DAT KOUNYE A]: ${clock}. Sèvi ak sa sèlman pou lè ak dat.`;
  }

  async transcribe(audioBlobOrBuffer, filename = "input.webm", language = "ht") {
    const form = new FormData();
    const blob =
      audioBlobOrBuffer instanceof Blob
        ? audioBlobOrBuffer
        : new Blob([audioBlobOrBuffer], { type: "audio/webm" });

    form.append("file", blob, filename);
    form.append("model", this.groqSttModel);
    form.append("language", language);
    form.append("prompt", HT_WHISPER_PROMPT);
    form.append("temperature", "0");
    form.append("response_format", "text");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.groqKey}` },
      body: form,
    });
    if (!res.ok) throw new Error(`Groq STT Error ${res.status}: ${await res.text()}`);
    return (await res.text()).trim();
  }

  async think(userText, history = [], deviceClock = null) {
    const systemInstruction = this._buildSystemPrompt(deviceClock);

    if ((this.llmProvider === "gemini" || this.llmProvider === "auto") && this.geminiKey) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.geminiLlmModel)}:generateContent?key=${encodeURIComponent(this.geminiKey)}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemInstruction }] },
            contents: [
              ...history.map((m) => ({
                role: m.role === "assistant" ? "model" : "user",
                parts: [{ text: m.content }],
              })),
              { role: "user", parts: [{ text: userText }] },
            ],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.6, maxOutputTokens: 256 },
          }),
        });
        if (!res.ok) throw new Error(`Gemini Error ${res.status}: ${await res.text()}`);
        const data = await res.json();
        return data.candidates[0].content.parts[0].text.trim();
      } catch (err) {
        if (this.llmProvider === "gemini") throw err;
      }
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
        max_tokens: 200,
        messages: [
          { role: "system", content: systemInstruction },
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
    const res = await fetch(this.fatimanUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice: this.fatimanVoice }),
    });
    if (!res.ok) throw new Error(`Fatiman TTS Error ${res.status}: ${await res.text()}`);
    return await res.arrayBuffer();
  }

  async chatVoice(audioBuffer, filename = "input.webm", deviceClock = null) {
    const userText = await this.transcribe(audioBuffer, filename);
    const replyText = await this.think(userText, [], deviceClock);
    const audioArrayBuffer = await this.speak(replyText);
    return { assistant: "Baz", userText, replyText, audioArrayBuffer };
  }
}

if (
  typeof process !== "undefined" &&
  process.argv &&
  process.argv[1] &&
  import.meta.url === `file://${process.argv[1]}`
) {
  const fs = await import("node:fs");
  const bot = new KreyolVoiceBot();
  const inputAudio = fs.readFileSync("./user_input.wav");
  const { assistant, userText, replyText, audioArrayBuffer } =
    await bot.chatVoice(inputAudio, "user_input.wav");
  fs.writeFileSync("./bot_reply.wav", Buffer.from(audioArrayBuffer));
  console.log({ assistant, userText, replyText, saved: "./bot_reply.wav" });
}
