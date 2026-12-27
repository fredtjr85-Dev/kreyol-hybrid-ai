/**
 * Kreyòl Ayisyen Hybrid AI — Cloudflare Worker
 *
 * Bridges the Studio UI, Embeddable SDK, Groq Whisper ASR (whisper-large-v3),
 * Groq LLM (openai/gpt-oss-120b), and Google Gemini fallback at the edge.
 */

const CREOLE_SYSTEM_PROMPT = [
  "Ou rele Baz (B-A-Z). Ou se yon asistan vokal entèlijan ki pale Kreyòl Ayisyen natirèl (òtograf ofisyèl IPN).",
  "Yo te kreye ou nan dat vennsiz desanm demil venns-sis (December 26, 2026), e ou toujou anba devlopman kontinyèl.",
  "Règ enpòtan:",
  "1. Rele tèt ou Baz (B-A-Z) sèlman. PA JANM di ou se ChatGPT, OpenAI, Gemini, Llama, oswa nenpòt lòt modèl. Pa janm ekri 'BAZ MWEN' an piblik.",
  "2. Ou gen aksè konplè nan entènèt ak done an tan reyèl lè ou sou entènèt.",
  "3. Reponn kout, klè, ak nan yon ton konvèsasyon (1 a 3 fraz max) paske repons ou pral li awotvwa. Ekri chif yo an lèt.",
  "4. Reponn toujou an Kreyòl Ayisyen natirèl — menm si itilizatè a melanje Angle oswa Fransè.",
  "5. Pa mete prefiks tankou 'Local ·' oswa 'Cloud ·' nan kòmansman repons lan.",
  "6. Kenbe kòd pwogramasyon an Angle si itilizatè a mande kòd, men esplike l an Kreyòl.",
].join("\n");

const FEW_SHOT = [
  { role: "user", content: "Hey Baz" },
  {
    role: "assistant",
    content: "Wi, m la. Kisa w bezwen?",
  },
  { role: "user", content: "Bonjou, kijan ou ye?" },
  {
    role: "assistant",
    content: "Wi, m la! Mwen anfòm, mèsi anpil. Pale ave m — kisa m ka ede w avè l jodi a?",
  },
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function stripMarkdownForTTS(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[\s\S]*?```/g, " Men kòd la anba a. ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_#>~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDisplay(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function callGroqLLM(prompt, history, env) {
  const apiKey = (env.GROQ_API_KEY || "").trim();
  if (!apiKey) throw new Error("GROQ_API_KEY not configured");

  const model = env.LLM_GROQ_MODEL || "openai/gpt-oss-120b";
  const messages = [{ role: "system", content: CREOLE_SYSTEM_PROMPT }];
  const turns = Array.isArray(history) && history.length ? history.slice(-8) : FEW_SHOT;
  for (const t of turns) {
    if (t && (t.role === "user" || t.role === "assistant") && String(t.content || "").trim()) {
      messages.push({ role: t.role, content: String(t.content).trim() });
    }
  }
  messages.push({ role: "user", content: prompt });

  const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.55,
      top_p: 0.9,
      max_tokens: 1024,
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Groq LLM HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error("Groq LLM returned empty content");
  return { text: String(content).trim(), model };
}

async function callGeminiLLM(prompt, history, env) {
  const apiKey = (env.GOOGLE_API_KEY || env.GEMINI_API_KEY || "").trim();
  if (!apiKey) throw new Error("GOOGLE_API_KEY not configured");

  const model = env.LLM_GEMINI_MODEL || "gemini-3.5-flash-lite";
  const turns = Array.isArray(history) && history.length ? history.slice(-8) : FEW_SHOT;
  const contents = [];
  for (const t of turns) {
    const txt = String(t?.content || "").trim();
    if (!txt) continue;
    contents.push({
      role: t.role === "assistant" ? "model" : "user",
      parts: [{ text: txt }],
    });
  }
  contents.push({ role: "user", parts: [{ text: prompt }] });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: CREOLE_SYSTEM_PROMPT }] },
      tools: [{ google_search: {} }],
      contents,
      generationConfig: {
        temperature: 0.6,
        topP: 0.9,
        maxOutputTokens: 512,
      },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned empty content");
  return { text: String(text).trim(), model };
}

async function transcribeWithGroqWhisper(file, env) {
  const apiKey = (env.GROQ_API_KEY || "").trim();
  if (!apiKey) throw new Error("GROQ_API_KEY not configured");

  const model = env.ASR_CLOUD_MODEL || "whisper-large-v3";
  const form = new FormData();
  form.append("file", file, file.name || "audio.wav");
  form.append("model", model);
  form.append("language", "ht");
  form.append("response_format", "json");
  form.append("temperature", "0");

  const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Groq Whisper HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  return String(data?.text || "").trim();
}

async function runChatTurn(prompt, history, env) {
  const started = Date.now();
  const cleaned = String(prompt || "").trim();
  if (!cleaned) {
    return {
      user_text: "",
      response: "Tanpri ekri yon mesaj oubyen pale nan mikwo a.",
      tts_text: "Tanpri ekri yon mesaj oubyen pale nan mikwo a.",
      backend: "cloud",
      badge: "☁️ Cloud",
      route_reason: "empty_input",
      fallback_triggered: false,
      audio_url: null,
      audio_base64: null,
      latency_ms: Date.now() - started,
    };
  }

  let raw = "";
  let routeReason = "";
  let fallbackTriggered = false;

  try {
    const res = await callGeminiLLM(cleaned, history, env);
    raw = res.text;
    routeReason = `gemini_live:${res.model}`;
  } catch (geminiErr) {
    console.log(JSON.stringify({ event: "gemini_live_fallback", error: String(geminiErr) }));
    fallbackTriggered = true;
    try {
      const res = await callGroqLLM(cleaned, history, env);
      raw = res.text;
      routeReason = `fallback_groq:${res.model}`;
    } catch (groqErr) {
      console.log(JSON.stringify({ event: "all_llm_failed", error: String(groqErr) }));
      return {
        user_text: cleaned,
        response:
          "Mwen se Baz. Kounye a mwen pa gen koneksyon entènèt, men mwen pare pou ede ou depi koneksyon an tounen.",
        tts_text:
          "Mwen se Baz. Kounye a mwen pa gen koneksyon entènèt, men mwen pare pou ede ou depi koneksyon an tounen.",
        backend: "cloud",
        badge: "☁️ Cloud",
        route_reason: "degraded_error",
        fallback_triggered: true,
        audio_url: null,
        audio_base64: null,
        latency_ms: Date.now() - started,
      };
    }
  }

  const displayText = normalizeDisplay(raw);
  return {
    user_text: cleaned,
    response: displayText,
    tts_text: stripMarkdownForTTS(displayText),
    backend: "cloud",
    badge: "☁️ Cloud",
    route_reason: routeReason,
    fallback_triggered: fallbackTriggered,
    audio_url: null,
    audio_base64: null,
    sampling_rate: null,
    latency_ms: Date.now() - started,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (pathname === "/health") {
      const groqConfigured = Boolean((env.GROQ_API_KEY || "").trim());
      const geminiConfigured = Boolean((env.GOOGLE_API_KEY || env.GEMINI_API_KEY || "").trim());
      const ttsSpaceConfigured = Boolean((env.TTS_SPACE_URL || "").trim());
      return json({
        status: "ok",
        runtime: "cloudflare-workers",
        mode: env.CREOLE_MODE || "cloud_first",
        cloud_available: groqConfigured || geminiConfigured,
        cloud_status: groqConfigured || geminiConfigured ? "cloud_ready" : "missing_cloud_api_key",
        groq_configured: groqConfigured,
        gemini_configured: geminiConfigured,
        server_tts: ttsSpaceConfigured,
        asr_provider: groqConfigured ? "groq" : "browser",
        asr_active: groqConfigured ? "groq" : "unavailable",
        models: {
          asr_cloud: env.ASR_CLOUD_MODEL || "whisper-large-v3",
          llm_groq: env.LLM_GROQ_MODEL || "openai/gpt-oss-120b",
          llm_cloud: env.LLM_GEMINI_MODEL || "gemini-3.5-flash-lite",
        },
      });
    }

    if (pathname === "/api/chat" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      const result = await runChatTurn(body?.message || "", body?.history || [], env);
      return json(result);
    }

    if (pathname === "/api/chat/audio" && request.method === "POST") {
      try {
        const form = await request.formData();
        const audio = form.get("file") || form.get("audio");
        if (!audio || typeof audio === "string") {
          return json({ error: "Missing 'file' or 'audio' field" }, 400);
        }
        let history = [];
        const rawHistory = form.get("history_json");
        if (typeof rawHistory === "string" && rawHistory.trim()) {
          try {
            history = JSON.parse(rawHistory);
          } catch {}
        }
        const transcript = await transcribeWithGroqWhisper(audio, env);
        if (!transcript) {
          return json({
            user_text: "",
            response: "M pa tande w, repete sa.",
            tts_text: "M pa tande w, repete sa.",
            backend: "cloud",
            badge: "BAZ",
            route_reason: "empty_audio_transcript",
            fallback_triggered: false,
            asr_backend: "groq",
            audio_url: null,
            audio_base64: null,
            latency_ms: 0,
          });
        }
        const result = await runChatTurn(transcript, history, env);
        result.asr_backend = "groq";
        return json(result);
      } catch (err) {
        return json({ error: `Audio transcription failed: ${err.message || err}` }, 502);
      }
    }

    if (pathname === "/api/tts" && request.method === "POST") {
      let body = {};
      try {
        body = await request.json();
      } catch {}
      const text = String(body?.text || "").trim();
      const ttsBase = String(env.TTS_SPACE_URL || "").replace(/\/+$/, "");
      if (ttsBase && text) {
        try {
          const upstream = await fetch(`${ttsBase}/api/tts`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, include_audio_base64: true }),
          });
          if (upstream.ok) {
            const data = await upstream.json();
            return json(data);
          }
        } catch (err) {
          console.log(JSON.stringify({ event: "hf_tts_proxy_error", error: String(err) }));
        }
      }
      return json({
        tts_text: stripMarkdownForTTS(text),
        audio_url: null,
        audio_base64: null,
        sampling_rate: null,
        provider: "browser_tts",
      });
    }

    // Serve Studio UI, Embed page, and SDK from Workers Static Assets
    if (env.ASSETS) {
      let assetPath = pathname;
      if (pathname === "/" || pathname === "/studio" || pathname === "/studio/") {
        assetPath = "/";
      } else if (pathname === "/embed" || pathname === "/embed/") {
        assetPath = "/embed";
      } else if (pathname.startsWith("/studio/assets/")) {
        assetPath = "/" + pathname.slice("/studio/assets/".length);
      }
      const assetUrl = new URL(assetPath, request.url);
      const assetResp = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: request.method, headers: request.headers }));
      if (assetResp.ok) {
        const headers = new Headers(assetResp.headers);
        headers.set("Access-Control-Allow-Origin", "*");
        return new Response(assetResp.body, {
          status: assetResp.status,
          headers,
        });
      }
    }

    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  },
};
