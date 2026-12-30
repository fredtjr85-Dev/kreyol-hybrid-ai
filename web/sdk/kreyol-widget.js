/**
 * Kreyòl Ayisyen Hybrid AI — Zero-Dependency Embeddable Web Component SDK
 *
 * Usage:
 *   <script src="https://your-host/sdk/kreyol-widget.js"></script>
 *   <kreyol-ai-widget
 *     api-url="http://localhost:7860"
 *     mode="local_first"
 *     theme="light"
 *     position="bottom-right"
 *     accent="#133B5C"
 *     title="Asistan Kreyòl"
 *     voice="true"
 *     autoplay="true"
 *   ></kreyol-ai-widget>
 *
 * Programmatic API:
 *   const el = document.querySelector("kreyol-ai-widget");
 *   el.open(); el.close(); el.sendMessage("Bonjou!");
 *   el.addEventListener("kreyol:response", (e) => console.log(e.detail));
 */
(function (global) {
  "use strict";

  const ESCALATION_KEYWORDS = [
    "chèche sou entènèt",
    "ekri kòd",
    "analize",
    "--cloud",
  ];

  const IPN_QUICK_KEYS = ["è", "ò", "à", "—"];

  const HT_ONES = [
    "zewo", "youn", "de", "twa", "kat", "senk", "sis", "sèt", "uit", "nèf",
    "dis", "onz", "douz", "trèz", "katòz", "kenz", "sèz", "disèt", "dizuit", "diznèf",
  ];

  const HT_MONTHS = [
    "", "janvye", "fevriye", "mas", "avril", "me", "jen",
    "jiyè", "out", "sektanm", "oktòb", "novanm", "desanm",
  ];

  function htIntToWords(n) {
    const num = Math.floor(Number(n));
    if (!Number.isFinite(num)) return String(n);
    if (num < 0) return `mwens ${htIntToWords(Math.abs(num))}`;
    if (num < 20) return HT_ONES[num];
    if (num < 70) {
      const tens = Math.floor(num / 10);
      const rem = num % 10;
      const base = { 2: "ven", 3: "trant", 4: "karant", 5: "senkant", 6: "swasant" }[tens];
      const join = { 2: "ven", 3: "trann", 4: "karann", 5: "senkann", 6: "swasann" }[tens];
      if (rem === 0) return base;
      if (rem === 1) return `${base}teyen`;
      return `${join} ${HT_ONES[rem]}`;
    }
    if (num < 80) {
      const rem = num - 60;
      return rem === 10 ? "swasanndis" : `swasann ${HT_ONES[rem]}`;
    }
    if (num < 100) {
      const rem = num - 80;
      if (rem === 0) return "katre ven";
      if (rem === 1) return "katre ven en";
      return `katre ven ${HT_ONES[rem]}`;
    }
    if (num < 1000) {
      const hundreds = Math.floor(num / 100);
      const rem = num % 100;
      const head = hundreds === 1 ? "san" : `${HT_ONES[hundreds]} san`;
      return rem === 0 ? head : `${head} ${htIntToWords(rem)}`;
    }
    if (num < 1000000) {
      const thousands = Math.floor(num / 1000);
      const rem = num % 1000;
      const head = thousands === 1 ? "mil" : `${htIntToWords(thousands)} mil`;
      return rem === 0 ? head : `${head} ${htIntToWords(rem)}`;
    }
    if (num < 1000000000) {
      const millions = Math.floor(num / 1000000);
      const rem = num % 1000000;
      const head = millions === 1 ? "yon milyon" : `${htIntToWords(millions)} milyon`;
      return rem === 0 ? head : `${head} ${htIntToWords(rem)}`;
    }
    return String(n);
  }

  function htTimeToWords(hourStr, minStr, ampm) {
    let h = parseInt(hourStr, 10);
    const m = parseInt(minStr || "0", 10);
    const mer = (ampm || "").toLowerCase().replace(/\./g, "").trim();
    let period = "";
    if (mer === "am") {
      if (h === 12) return m === 0 ? "minwi" : `minwi ${htIntToWords(m)}`;
      period = " dimaten";
    } else if (mer === "pm") {
      if (h === 12) return m === 0 ? "midi" : `midi ${htIntToWords(m)}`;
      period = h < 6 ? " laprèmidi" : " aswè";
    } else if (h >= 12) {
      if (h === 12) return m === 0 ? "midi" : `midi ${htIntToWords(m)}`;
      if (h === 24) return m === 0 ? "minwi" : `minwi ${htIntToWords(m)}`;
      period = h < 18 ? " laprèmidi" : " aswè";
      h -= 12;
    } else if (h === 0) {
      return m === 0 ? "minwi" : `minwi ${htIntToWords(m)}`;
    }
    const HOUR_SPOKEN = {
      1: "inè",
      2: "de zè",
      3: "twa zè",
      4: "kat è",
      5: "senk è",
      6: "siz è",
      7: "sèt è",
      8: "uit è",
      9: "nèv è",
      10: "diz è",
      11: "onz è",
    };
    const hWord = HOUR_SPOKEN[h] || `${htIntToWords(h)} è`;
    const mWord = m === 0 ? "" : ` ${htIntToWords(m)}`;
    return `${hWord}${mWord}${period}`;
  }

  function htDateToWords(day, month, year) {
    const d = parseInt(day, 10);
    const m = parseInt(month, 10);
    const y = parseInt(year, 10);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dWord = d === 1 ? "premye" : htIntToWords(d);
    const yWord = y >= 1000 ? htIntToWords(y) : htIntToWords(2000 + y);
    return `${dWord} ${HT_MONTHS[m]} ${yWord}`;
  }

  function spellOutNumbersForCreoleTTS(text) {
    let out = String(text || "")
      .replace(/[\u00A0\u202F]/g, " ")
      .replace(/\u2011/g, "-")
      .replace(/[\u2018\u2019\u02BC]/g, "'")
      .replace(/[\u201C\u201D]/g, "")
      .replace(/[\u2013\u2014]/g, ", ")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ");

    const ACRONYMS = [
      [/\bB-A-Z\b/gi, "Baz"],
      [/\bBAZ\b/g, "Baz"],
      [/\b(?:UTC|GMT|EST|EDT)\b/g, ""],
      [/\bOK\b/g, "oke"],
      [/\b(?:Wi-Fi|WIFI)\b/gi, "wayfay"],
      [/\bPDF\b/g, "pe de èf"],
      [/\bSMS\b/g, "ès èm ès"],
      [/\bGPS\b/g, "je pe ès"],
      [/\bURL\b/g, "u èr èl"],
      [/\bAPI\b/g, "a pe i"],
      [/\bAI\b/g, "e ay"],
      [/\bTV\b/g, "te ve"],
      [/\b(?:USA|U\.S\.A\.?|U\.S\.?)\b/g, "Etazini"],
      [/\bUSD\b/g, "dola ameriken"],
      [/\bDr\./g, "doktè"],
      [/\bMme\.?/g, "madanm"],
      [/\bM\./g, "mesye"],
      [/\bp\.\s*ex\.?/gi, "pa egzanp"],
    ];
    for (const [re, rep] of ACRONYMS) out = out.replace(re, rep);

    out = out.replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (m, y, mo, d) =>
      htDateToWords(d, mo, y) || m
    );
    out = out.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g, (m, a, b, y) => {
      const na = parseInt(a, 10);
      const nb = parseInt(b, 10);
      if (na > 12 && nb <= 12) return htDateToWords(na, nb, y) || m;
      return htDateToWords(nb, na, y) || m;
    });
    out = out.replace(/\b(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?\b/gi, (_, h, m, mer) =>
      htTimeToWords(h, m, mer)
    );
    out = out.replace(/\b(\d{1,2})\s*h\s*(\d{2})?\b/gi, (_, h, m) =>
      htTimeToWords(h, m || "0", "")
    );
    out = out.replace(/(-?\d+(?:\.\d+)?)\s*°\s*F\b/gi, (_, n) =>
      `${htIntToWords(Math.round(Number(n)))} degre farenayt`
    );
    out = out.replace(/(-?\d+(?:\.\d+)?)\s*°\s*C\b/gi, (_, n) =>
      `${htIntToWords(Math.round(Number(n)))} degre sèlsiyis`
    );
    out = out.replace(/\$\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d+))?/g, (_, intPart, dec) => {
      const cleanInt = intPart.replace(/[,\s]/g, "");
      const decPart = dec ? ` ${htIntToWords(parseInt(dec, 10))}` : "";
      return `${htIntToWords(cleanInt)} dola${decPart}`;
    });
    out = out.replace(/\bHTG\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)\b/gi, (_, intPart) =>
      `${htIntToWords(intPart.replace(/[,\s]/g, ""))} goud`
    );
    out = out.replace(/(\d{1,3}(?:[,\s]\d{3})+|\d+)\s*HTG\b/gi, (_, intPart) =>
      `${htIntToWords(intPart.replace(/[,\s]/g, ""))} goud`
    );
    out = out.replace(/(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d+))?\s*%/g, (_, intPart, dec) => {
      const cleanInt = intPart.replace(/[,\s]/g, "");
      const decPart = dec ? ` pwen ${dec.split("").map((d) => HT_ONES[Number(d)]).join(" ")}` : "";
      return `${htIntToWords(cleanInt)}${decPart} pousan`;
    });
    out = out.replace(/\b(\d+)\s*-\s*(\d+)\b/g, (_, a, b) =>
      `${htIntToWords(a)} a ${htIntToWords(b)}`
    );
    out = out.replace(/\b1\s*(?:ye|er|st|e)\b/gi, "premye");
    out = out.replace(/\b(\d+)\s*(?:yèm|èm|ème|nd|rd|th)\b/gi, (_, n) => {
      const num = Number(n);
      if (num === 1) return "premye";
      if (num === 2) return "dezyèm";
      if (num === 3) return "twazyèm";
      if (num === 4) return "katriyèm";
      const w = htIntToWords(num);
      return w.endsWith("e") && w.length > 2 ? `${w.slice(0, -1)}yèm` : `${w}yèm`;
    });
    out = out.replace(/\b(-?\d{1,3}(?:[,\s]\d{3})+|-?\d+)\.(\d+)\b/g, (_, intPart, dec) => {
      const cleanInt = intPart.replace(/[,\s]/g, "");
      const decWords = dec.split("").map((d) => HT_ONES[Number(d)]).join(" ");
      return `${htIntToWords(cleanInt)} pwen ${decWords}`;
    });
    const HOUR_LIAISON = {
      1: "yon èdtan", 2: "de zèdtan", 3: "twa zèdtan", 4: "kat èdtan",
      5: "senk èdtan", 6: "siz èdtan", 7: "sèt èdtan", 8: "uit èdtan",
      9: "nèv èdtan", 10: "diz èdtan", 11: "onz èdtan", 12: "douz èdtan",
    };
    const YEAR_LIAISON = {
      1: "yon an", 2: "de zan", 3: "twa zan", 4: "kat an",
      5: "senk an", 6: "siz an", 7: "sèt an", 8: "uit an",
      9: "nèv an", 10: "diz an", 11: "onz an", 12: "douz an",
    };
    out = out.replace(/\b(\d+)\s*(?:hours?|hrs?|heures?|èdtan)\b/gi, (_, n) => {
      const num = Number(n);
      return HOUR_LIAISON[num] || `${htIntToWords(num)} èdtan`;
    });
    out = out.replace(/\b(\d+)\s*(?:years?|yrs?|ans?|an|lane)\b/gi, (_, n) => {
      const num = Number(n);
      return YEAR_LIAISON[num] || `${htIntToWords(num)} an`;
    });
    out = out.replace(/(?<!\w)(-?\d{1,3}(?:[,\s]\d{3})+|-?\d+)\b/g, (_, intPart) =>
      htIntToWords(intPart.replace(/[,\s]/g, ""))
    );
    out = out
      .replace(/\bde\s+èdtan\b/gi, "de zèdtan")
      .replace(/\btwa\s+èdtan\b/gi, "twa zèdtan")
      .replace(/\bsis\s+èdtan\b/gi, "siz èdtan")
      .replace(/\bnèf\s+èdtan\b/gi, "nèv èdtan")
      .replace(/\bdis\s+èdtan\b/gi, "diz èdtan")
      .replace(/\bde\s+è\b/gi, "de zè")
      .replace(/\btwa\s+è\b/gi, "twa zè")
      .replace(/\bsis\s+è\b/gi, "siz è")
      .replace(/\bnèf\s+è\b/gi, "nèv è")
      .replace(/\bdis\s+è\b/gi, "diz è")
      .replace(/\bde\s+an\b/gi, "de zan")
      .replace(/\btwa\s+an\b/gi, "twa zan")
      .replace(/\bsis\s+an\b/gi, "siz an")
      .replace(/\bnèf\s+an\b/gi, "nèv an")
      .replace(/\bdis\s+an\b/gi, "diz an");
    out = out.replace(
      /\byoun\s+(dola|goud|milyon|milya|minit|segond|èdtan|jou|jounen|semèn|mwa|lane|an|fwa|moun|pwen|degre|pousan|liv|kay|mo|fraz|bagay|kote|tan|lè|è|bèl|gwo|ti|gran|bon|vye|nouvo|move|piti|nwit|maten|sware|ide|pwoblèm|solisyon|zanmi|fanmi|peyi|vil)\b/gi,
      "yon $1"
    );
    const UNAMB_IPN = [
      [/\bkreyol\b/gi, "kreyòl"],
      [/\bmesi\b/gi, "mèsi"],
      [/\bproblem\b/gi, "pwoblèm"],
      [/\bpwoblem\b/gi, "pwoblèm"],
      [/\btelefon\b/gi, "telefòn"],
      [/\bkombyen\b/gi, "konbyen"],
      [/\bpoukisa'w\b/gi, "poukisa w"],
      [/\bkijan'w\b/gi, "kijan w"],
      [/\bpaske'l\b/gi, "paske l"],
      [/\bpou'w\b/gi, "pou w"],
      [/\bpou'm\b/gi, "pou m"],
      [/\bdi'm\b/gi, "di m"],
      [/\bede'm\b/gi, "ede m"],
    ];
    for (const [re, rep] of UNAMB_IPN) out = out.replace(re, rep);

    // Haitian Creole 'g' is ALWAYS hard /ɡ/ (like "gue"/"guerre"), NEVER soft /ʒ/ ("j")
    out = out.replace(/([gG])(?=[eèéêiyEÈÉÊIY])/g, "$1u");

    out = out.replace(/([a-zA-Zà-ÿÀ-Ÿ])-([a-zA-Zà-ÿÀ-Ÿ])/g, "$1 $2");
    out = out.replace(/\b[A-ZÀ-Ÿ]{3,}\b/g, (w) => w.toLowerCase());
    out = out.replace(/\b[Bb]\s*[- ]?\s*[Aa]\s*[- ]?\s*[Zz]\b/g, "Baz");

    out = out.replace(/https?:\/\/\S+/gi, " lyen an ");
    out = out.replace(/\bwww\.\S+/gi, " ");
    out = out.replace(/\S+@\S+\.\S+/g, " imèl la ");
    out = out
      .replace(/\s*&\s*/g, " ak ")
      .replace(/\s*\+\s*/g, " plis ")
      .replace(/\s*=\s*/g, " egal ")
      .replace(/\s*[×]\s*/g, " fwa ")
      .replace(/\s*(?:->|=>|→|⇒)\s*/g, ", ")
      .replace(/…/g, ". ")
      .replace(/[()[\]{}<>"«»„“”`~^*_\\|/@#$•·▪▸►✓✔✗✘★☆°§¶†‡]/g, " ")
      .replace(/[:;]+/g, ", ")
      .replace(/\.{2,}/g, ". ")
      .replace(/!{2,}/g, "! ")
      .replace(/\?{2,}/g, "? ")
      .replace(/,{2,}/g, ", ")
      .replace(/[-–—]{1,}/g, " ")
      .replace(/(?<![a-zA-Zà-ÿÀ-Ÿ])'|'(?![a-zA-Zà-ÿÀ-Ÿ])/g, " ")
      .replace(/[^a-zA-Zà-ÿÀ-Ÿ0-9'.,!?\s]/g, " ")
      .replace(/(?:\s*,\s*)+/g, ", ")
      .replace(/\s+([.,!?])/g, "$1")
      .replace(/^[.,!?\s]+/, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    return out;
  }

  function stripMarkdownForTTS(text) {
    const clean = String(text || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .replace(/```[\s\S]*?```/g, " Men kòd la anba a. ")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[`*_#>~|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return spellOutNumbersForCreoleTTS(clean);
  }

  function predictRoute(prompt, mode, maxChars = 600) {
    const raw = (prompt || "").trim();
    const lowered = raw.toLowerCase();
    if (/(?:^|\s)--local(?=\s|$)/i.test(raw)) {
      return { backend: "local", reason: "explicit_local_flag" };
    }
    if (mode === "local_only") {
      return { backend: "local", reason: "mode=local_only" };
    }
    if (mode === "cloud_first") {
      return { backend: "cloud", reason: "mode=cloud_first" };
    }
    for (const kw of ESCALATION_KEYWORDS) {
      if (lowered.includes(kw)) {
        return { backend: "cloud", reason: `escalation_keyword:${kw}` };
      }
    }
    if (raw.length > maxChars) {
      return { backend: "cloud", reason: `prompt_length>${maxChars}` };
    }
    return { backend: "local", reason: "default_local_first" };
  }

  /**
   * Encode Float32 PCM samples into a mono 16-bit RIFF WAV Blob for /api/chat/audio.
   */
  function encodeWavBlob(floatSamples, sampleRate) {
    const buffer = new ArrayBuffer(44 + floatSamples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + floatSamples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, floatSamples.length * 2, true);

    let offset = 44;
    for (let i = 0; i < floatSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, floatSamples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([view], { type: "audio/wav" });
  }

  let _activeSpeechRun = 0;
  let _activeAudioEl = null;

  function _retainUtterance(utter) {
    if (typeof window === "undefined") return;
    if (!Array.isArray(window.__kreyolUtterances)) window.__kreyolUtterances = [];
    window.__kreyolUtterances.push(utter);
  }

  function _releaseUtterance(utter) {
    if (typeof window === "undefined" || !Array.isArray(window.__kreyolUtterances)) return;
    const idx = window.__kreyolUtterances.indexOf(utter);
    if (idx !== -1) window.__kreyolUtterances.splice(idx, 1);
  }

  function _splitSpeechChunks(text, maxChars = 180) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    const sentences = clean.split(/(?<=[.!?])\s+/);
    const chunks = [];
    let current = "";
    for (const s of sentences) {
      if ((current + " " + s).trim().length <= maxChars) {
        current = (current + " " + s).trim();
      } else {
        if (current) chunks.push(current);
        if (s.length <= maxChars) {
          current = s;
        } else {
          const words = s.split(" ");
          let part = "";
          for (const w of words) {
            if ((part + " " + w).trim().length <= maxChars) {
              part = (part + " " + w).trim();
            } else {
              if (part) chunks.push(part);
              part = w;
            }
          }
          current = part;
        }
      }
    }
    if (current) chunks.push(current);
    return chunks;
  }

  function planExpressiveProsody(text, opts = {}) {
    const baseRate = Number.isFinite(opts.baseRate) ? opts.baseRate : 0.95;
    const basePitch = Number.isFinite(opts.basePitch) ? opts.basePitch : 1.0;
    const personality = opts.personality || "vibrant";
    const scale = personality === "vibrant" ? 1.0 : personality === "natural" ? 0.55 : 0.35;
    const calmBias = personality === "calm" ? -0.05 : 0.0;

    // Split by sentence terminators and em-dash pauses while preserving punctuation
    const rawParts = String(text || "")
      .replace(/\s+—\s+/g, "— ")
      .split(/(?<=[.!?…—])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const parts = rawParts.length ? rawParts : [String(text || "").trim()].filter(Boolean);
    const out = [];

    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      const lower = seg.toLowerCase();
      let pitchDelta = calmBias;
      let rateDelta = calmBias;
      let pauseMs = 190;
      let mood = "normal";

      if (/[?]$/.test(seg)) {
        pitchDelta += 0.11 * scale;
        rateDelta += 0.02 * scale;
        pauseMs = 260;
        mood = "question";
      } else if (/[!]$/.test(seg) || /\b(bonjou|bonswa|sak pase|bon bagay|mèsi anpil|wi,?\s*m la|woy|o!)\b/i.test(lower)) {
        pitchDelta += 0.09 * scale;
        rateDelta += 0.05 * scale;
        pauseMs = 210;
        mood = "warm";
      } else if (/[…—]$|\.\.\.$/.test(seg) || /\b(enben|bon,|tande byen|gade|dousman)\b/i.test(lower)) {
        pitchDelta -= 0.04 * scale;
        rateDelta -= 0.05 * scale;
        pauseMs = 310;
        mood = "thoughtful";
      } else if (/\b(vreman|ekzateman|pafè|enpòtan|atansyon|sonje)\b/i.test(lower)) {
        pitchDelta += 0.04 * scale;
        rateDelta -= 0.03 * scale;
        pauseMs = 240;
        mood = "emphasis";
      } else {
        // Subtle natural cadence drift so consecutive sentences never sound flat
        const drift = i % 2 === 0 ? 0.025 : -0.02;
        pitchDelta += drift * scale;
        rateDelta += (i % 3 === 1 ? 0.015 : -0.01) * scale;
        pauseMs = 200;
      }

      out.push({
        text: seg.replace(/—/g, ",").trim(),
        rate: Number(Math.max(0.68, Math.min(1.4, baseRate + rateDelta)).toFixed(2)),
        pitch: Number(Math.max(0.78, Math.min(1.28, basePitch + pitchDelta)).toFixed(2)),
        pauseMs,
        mood,
      });
    }
    return out;
  }

  function loadVoicesAsync(timeoutMs = 1000) {
    return new Promise((resolve) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        resolve([]);
        return;
      }
      const existing = window.speechSynthesis.getVoices() || [];
      if (existing.length > 0) {
        resolve(existing);
        return;
      }
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve(window.speechSynthesis.getVoices() || []);
      };
      const onChanged = () => finish();
      if (typeof window.speechSynthesis.addEventListener === "function") {
        window.speechSynthesis.addEventListener("voiceschanged", onChanged, { once: true });
      }
      setTimeout(finish, timeoutMs);
    });
  }

  function pickCreoleVoice(voicesArg) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    const voices = Array.isArray(voicesArg) ? voicesArg : window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    const isRobotic = (v) => /\b(espeak|flite|festival|pico|mbrola|robot)\b/i.test(`${v.name || ""} ${v.voiceURI || ""}`);
    const isNatural = (v) => /\b(google|neural|natural|enhanced|premium|wavenet|samantha|am[eé]lie|thomas|paulina|luciana|monica|helena|audrey)\b/i.test(`${v.name || ""} ${v.voiceURI || ""}`);
    const pool = voices.filter((v) => !isRobotic(v));
    const list = pool.length ? pool : voices;
    const findBest = (re) =>
      list.find((v) => re.test(v.lang) && isNatural(v)) ||
      list.find((v) => re.test(v.lang));
    return (
      findBest(/^ht(-|$)/i) ||
      list.find((v) => /haiti|kreyol|creole/i.test(v.name) && isNatural(v)) ||
      list.find((v) => /haiti|kreyol|creole/i.test(v.name)) ||
      findBest(/^fr-HT$/i) ||
      findBest(/^fr-CA$/i) ||
      findBest(/^fr-FR$/i) ||
      findBest(/^fr(-|$)/i) ||
      list.find((v) => isNatural(v)) ||
      list.find((v) => v.default) ||
      list[0] ||
      null
    );
  }

  function _playAudioFallback(src, callbacks, label) {
    try {
      if (_activeAudioEl) {
        _activeAudioEl.pause();
        _activeAudioEl = null;
      }
      const audio = new Audio(src);
      audio.volume = 1.0;
      audio.muted = false;
      _activeAudioEl = audio;
      audio.onplay = () => callbacks.onStart && callbacks.onStart(label || "MMS-TTS Kreyòl");
      audio.onended = () => {
        if (_activeAudioEl === audio) _activeAudioEl = null;
        callbacks.onEnd && callbacks.onEnd();
      };
      audio.onerror = () => {
        if (_activeAudioEl === audio) _activeAudioEl = null;
        callbacks.onError && callbacks.onError("audio_play_failed");
      };
      const p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch((err) => {
          if (_activeAudioEl === audio) _activeAudioEl = null;
          callbacks.onError && callbacks.onError(err && err.message ? err.message : "autoplay_blocked");
        });
      }
      return true;
    } catch (err) {
      if (callbacks.onError) callbacks.onError(err.message || "audio_error");
      return false;
    }
  }

  function speakCreoleBrowser(text, callbacks = {}) {
    const clean = stripMarkdownForTTS(text);
    if (!clean) return false;

    const runId = ++_activeSpeechRun;
    if (_activeAudioEl) {
      _activeAudioEl.pause();
      _activeAudioEl = null;
    }

    const tryFallback = (reason) => {
      if (runId !== _activeSpeechRun) return;
      if (callbacks.fallbackAudioSrc) {
        _playAudioFallback(callbacks.fallbackAudioSrc, callbacks, "MMS-TTS Kreyòl");
        return;
      }
      if (callbacks.apiUrl) {
        fetch(`${String(callbacks.apiUrl).replace(/\/$/, "")}/api/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: clean, include_audio_base64: true }),
        })
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
          .then((d) => {
            if (runId !== _activeSpeechRun) return;
            const src = resolveAudioSrc(d, callbacks.apiUrl);
            if (src) {
              _playAudioFallback(src, callbacks, "MMS-TTS Kreyòl");
            } else if (callbacks.onError) {
              callbacks.onError(reason || "no_audio");
            }
          })
          .catch(() => {
            if (runId === _activeSpeechRun && callbacks.onError) {
              callbacks.onError(reason || "tts_unavailable");
            }
          });
        return;
      }
      if (callbacks.onError) callbacks.onError(reason || "tts_error");
    };

    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      tryFallback("Navigatè sa a pa sipòte lekti vwa.");
      return false;
    }

    try {
      window.speechSynthesis.cancel();
    } catch (_) {}

    const chunks = _splitSpeechChunks(clean, 180);
    if (!chunks.length) return false;
    const plan = planExpressiveProsody(clean, {
      baseRate: callbacks.rate || 0.95,
      basePitch: callbacks.pitch || 1.0,
      personality: callbacks.personality || "vibrant",
    });

    loadVoicesAsync(1000).then((voices) => {
      if (runId !== _activeSpeechRun) return;
      const voice = pickCreoleVoice(voices);
      let idx = 0;
      let startedAny = false;

      const speakNext = () => {
        if (runId !== _activeSpeechRun) return;
        if (idx >= plan.length) {
          if (callbacks.onEnd) callbacks.onEnd();
          return;
        }
        const seg = plan[idx++];
        const utter = new SpeechSynthesisUtterance(seg.text);
        if (voice) {
          utter.voice = voice;
          utter.lang = voice.lang;
        }
        utter.volume = 1.0;
        utter.rate = seg.rate;
        utter.pitch = seg.pitch;
        _retainUtterance(utter);

        let chunkStarted = false;
        const watchdog = setTimeout(() => {
          if (runId !== _activeSpeechRun || chunkStarted || startedAny) return;
          try {
            window.speechSynthesis.cancel();
          } catch (_) {}
          _releaseUtterance(utter);
          tryFallback("speech_watchdog_timeout");
        }, 1600);

        utter.onstart = () => {
          clearTimeout(watchdog);
          chunkStarted = true;
          if (!startedAny) {
            startedAny = true;
            if (callbacks.onStart) callbacks.onStart(voice ? voice.name : "Vwa navigatè");
          }
        };
        utter.onend = () => {
          clearTimeout(watchdog);
          _releaseUtterance(utter);
          if (runId === _activeSpeechRun) {
            if (seg.pauseMs > 0 && idx < plan.length) {
              setTimeout(() => {
                if (runId === _activeSpeechRun) speakNext();
              }, seg.pauseMs);
            } else {
              speakNext();
            }
          }
        };
        utter.onerror = (ev) => {
          clearTimeout(watchdog);
          _releaseUtterance(utter);
          if (runId !== _activeSpeechRun) return;
          if (ev && ev.error === "canceled") return;
          if (!startedAny) {
            tryFallback((ev && ev.error) || "tts_error");
          } else if (callbacks.onError) {
            callbacks.onError((ev && ev.error) || "tts_error");
          }
        };

        try {
          if (typeof window.speechSynthesis.resume === "function") {
            window.speechSynthesis.resume();
          }
          window.speechSynthesis.speak(utter);
        } catch (err) {
          clearTimeout(watchdog);
          _releaseUtterance(utter);
          tryFallback(err.message || "tts_error");
        }
      };

      setTimeout(speakNext, 90);
    });

    return true;
  }

  function stopBrowserSpeech() {
    _activeSpeechRun++;
    if (_activeAudioEl) {
      try {
        _activeAudioEl.pause();
      } catch (_) {}
      _activeAudioEl = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
      window.__kreyolUtterances = [];
    }
  }

  function resolveAudioSrc(data, apiUrl) {
    if (data && data.audio_base64) {
      return `data:audio/wav;base64,${data.audio_base64}`;
    }
    if (data && data.audio_url) {
      return apiUrl && data.audio_url.startsWith("/") ? `${apiUrl}${data.audio_url}` : data.audio_url;
    }
    return null;
  }

  function _evalSafeMath(prompt) {
    const match = String(prompt || "").match(/(-?\d+(?:\.\d+)?)\s*([+\-*/x×÷])\s*(-?\d+(?:\.\d+)?)/);
    if (!match) return null;
    const a = parseFloat(match[1]);
    const op = match[2];
    const b = parseFloat(match[3]);
    let res;
    if (op === "+") res = a + b;
    else if (op === "-") res = a - b;
    else if (op === "*" || op === "x" || op === "×") res = a * b;
    else if (op === "/" || op === "÷") {
      if (b === 0) return "Nou pa ka divize yon chif pa zewo.";
      res = a / b;
    } else return null;
    const formatted = Number.isInteger(res) ? String(res) : res.toFixed(4).replace(/\.?0+$/, "");
    return `Rezilta a se ${formatted}. (${a} ${op} ${b} = ${formatted})`;
  }

  function _creoleDateText() {
    const days = ["dimanch", "lendi", "madi", "mèkredi", "jedi", "vandredi", "samdi"];
    const months = ["janvye", "fevriye", "mas", "avril", "me", "jen", "jiyè", "out", "septanm", "oktòb", "novanm", "desanm"];
    const now = new Date();
    return `Jodi a se ${days[now.getDay()]} ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}.`;
  }

  function _creoleTimeText() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    return `Li ${hh}:${mm} kounye a.`;
  }

  function simulateReply(prompt, mode) {
    const route = predictRoute(prompt, mode);
    const cleaned = String(prompt || "").trim();
    const lower = cleaned.toLowerCase();
    const mathAnswer = _evalSafeMath(cleaned);
    let response;

    if (mathAnswer) {
      response = mathAnswer;
    } else if (/(^|\s)(bonjou|bonswa|alo|salut|sak pase|sa k pase|kijan ou ye|kòman ou ye|ki jan w ye)(\s|[!?.,]|$)/.test(lower)) {
      response = "Bonjou! Mwen anfòm wi, mèsi anpil. E ou menm, kijan w ye? Ki sa m ka ede w avè l jodi a?";
    } else if (/(mèsi|mesi|thanks|thank you)/.test(lower)) {
      response = "Pa gen pwoblèm ditou! Se plezi m. Si w gen lòt kesyon, di m lè w pare.";
    } else if (/(orevwa|bòn nwit|bon nwit|bye|n a wè|a pita)/.test(lower)) {
      response = "Orevwa! Pase yon bèl jounen, epi tounen nenpòt lè w bezwen èd.";
    } else if (/(kiyès ou ye|ki non w|koman ou rele|ki sa ou ye|who are you)/.test(lower)) {
      response = "Mwen se Asistan Kreyòl Ayisyen Hybrid AI. Mwen la pou m reponn kesyon w, esplike lide, epi ede w ekri oubyen tradui nan bon Kreyòl natirèl.";
    } else if (/(ki lè|kilè|what time)/.test(lower)) {
      response = _creoleTimeText();
    } else if (/(ki dat|dat jodi|jodi a ki jou|what date|what day)/.test(lower)) {
      response = _creoleDateText();
    } else if (lower.includes("fibonachi") || lower.includes("fibonacci") || (lower.includes("ekri kòd") && lower.includes("python"))) {
      response =
        "Men yon ti kòd Python byen senp pou kalkile sekans Fibonachi a:\n\n" +
        "```python\ndef fibonacci(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n```\n\n" +
        "Nou kòmanse ak zewo epi youn, epi nan chak etap nou ajoute de dènye chif yo ansanm pou jwenn sa k vin apre a.";
    } else if (lower.includes("ekri kòd") || lower.includes("javascript") || lower.includes("code")) {
      response =
        "Men yon egzanp kòd senp pou kòmanse:\n\n" +
        "```javascript\nfunction diBonjou(non) {\n  return `Bonjou ${non}! Byenvini.`;\n}\nconsole.log(diBonjou('Zanmi'));\n```\n\n" +
        "Di m ki lang pwogramasyon ak ki fonksyonalite egzak ou vle, m ap ekri l pou ou.";
    } else if (/(kapital ayiti|pòtoprens|potoprens)/.test(lower)) {
      response = "Kapital peyi d Ayiti se Pòtoprens. Se la gouvènman an ak pi gwo sant komèsyal peyi a ye.";
    } else if (/(drapo ayiti|koulè drapo)/.test(lower)) {
      response = "Drapo Ayiti a gen de koulè prensipal: ble anlè ak wouj anba, ak zam peyi a nan mitan. Yo te kreye l 18 me 1803 nan Akayè.";
    } else if (/(manje ayisyen|griot|griyo|soup joumou|diri djon djon|pikliz)/.test(lower)) {
      response = "Kizin Ayisyen an rich anpil! Pami manje ki pi popilè yo gen soup joumou (ki fete endepandans nou chak premye janvye), griyo ak bannann peze ak pikliz, diri djon djon, ak diri ak pwa wouj.";
    } else if (lower.includes("istwa") || lower.includes("ayiti") || lower.includes("1804") || lower.includes("desalin")) {
      response =
        "Ayiti se premye repiblik nwa lib nan lemonn. Zansèt nou yo, sou lidèchip Toussaint Louverture ak Jean-Jacques Dessalines, te goumen pou kraze lesklavaj epi pwoklame endepandans peyi a premye janvye 1804.";
    } else if (lower.includes("entèlijans atifisyèl") || /\bai\b/.test(lower)) {
      response =
        "Entèlijans atifisyèl se yon teknoloji ki pèmèt òdinatè aprann nan egzanp, konprann lang moun pale, epi ede w rezoud pwoblèm vit, tankou reponn kesyon oswa ekri tèks an Kreyòl.";
    } else if (/(kreyòl|òtograf|ipn|lang)/.test(lower)) {
      response =
        "Kreyòl Ayisyen se lang nasyonal tout Ayisyen pale. Nan òtograf ofisyèl IPN, chak lèt toujou gen menm son an, sa fè l pi fasil pou li ak ekri pase fransè.";
    } else if (/(tan an|lapli|solèy|cho|frèt|weather)/.test(lower)) {
      response =
        "Mwen pa konekte ak yon estasyon meteyo an dirèk kounye a, men si w ban m non vil ou a ak koneksyon entènèt sou sèvè a, ou ka tcheke previzyon pou jounen an.";
    } else if (/(ede m|kisa ou ka fè|ki sa w ka fè|help)/.test(lower)) {
      response =
        "Men sa m ka ede w avè l:\n• Reponn kesyon an Kreyòl Ayisyen natirèl\n• Tradui epi korije òtograf IPN\n• Fè kalkil matematik senp (tankou 12 * 8)\n• Ekri ti egzanp kòd Python oubyen JavaScript\n• Pale repons lan awotvwa ak bouton koute a.";
    } else {
      const topic = cleaned.replace(/[?!.]+$/, "");
      response =
        `Konsènan «${topic}»: sa se yon bon sijè. ` +
        "Mwen nan mòd san entènèt kounye a, kidonk mwen ka ba w repons rapid sou Kreyòl, istwa ak kilti Ayiti, matematik senp, dat/lè, ak ti kòd. " +
        "Lè sèvè a konekte, m ap bay yon repons konplè ak modèl lokal oswa Cloud la.";
    }

    return {
      user_text: prompt,
      response,
      tts_text: stripMarkdownForTTS(response),
      backend: route.backend,
      badge: route.backend === "local" ? "🟢 Local" : "☁️ Cloud",
      route_reason: `${route.reason} (offline)`,
      fallback_triggered: false,
      audio_url: null,
      audio_base64: null,
      latency_ms: route.backend === "cloud" ? 240 : 120,
    };
  }

  class KreyolAIWidget extends HTMLElement {
    static get observedAttributes() {
      return [
        "api-url",
        "mode",
        "theme",
        "position",
        "accent",
        "title",
        "subtitle",
        "placeholder",
        "launcher-label",
        "voice",
        "autoplay",
        "demo-fallback",
        "open",
      ];
    }

    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._messages = [];
      this._isOpen = false;
      this._busy = false;
      this._recording = false;
      this._audioCtx = null;
      this._stream = null;
      this._processor = null;
      this._pcmChunks = [];
      this._sampleRate = 16000;
      this._rendered = false;
    }

    connectedCallback() {
      this._isOpen = this.getAttribute("position") === "inline" || this.hasAttribute("open");
      this._render();
      this._syncState();
      this.dispatchEvent(new CustomEvent("kreyol:ready", { bubbles: true, composed: true }));
    }

    disconnectedCallback() {
      this._stopRecording(true);
    }

    attributeChangedCallback() {
      if (!this._rendered) return;
      if (this.getAttribute("position") === "inline") {
        this._isOpen = true;
      }
      this._applyThemeTokens();
      this._syncState();
    }

    get apiUrl() {
      return (this.getAttribute("api-url") || "").replace(/\/+$/, "");
    }
    get routingMode() {
      return this.getAttribute("mode") || "local_first";
    }
    get theme() {
      const t = this.getAttribute("theme") || "light";
      if (t === "auto") {
        return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
      }
      return t;
    }
    get position() {
      return this.getAttribute("position") || "bottom-right";
    }
    get accent() {
      return this.getAttribute("accent") || "#133B5C";
    }
    get voiceEnabled() {
      return this.getAttribute("voice") !== "false";
    }
    get autoplayEnabled() {
      return this.getAttribute("autoplay") !== "false";
    }
    get demoFallback() {
      return this.getAttribute("demo-fallback") !== "false";
    }

    open() {
      this._isOpen = true;
      this._syncState();
    }

    close() {
      if (this.position === "inline") return;
      this._isOpen = false;
      this._syncState();
    }

    toggle() {
      this._isOpen ? this.close() : this.open();
    }

    clear() {
      this._messages = [];
      this._renderMessages();
    }

    async sendMessage(text) {
      const cleaned = String(text || "").trim();
      if (!cleaned || this._busy) return null;
      this._isOpen = true;
      this._appendMessage({ role: "user", content: cleaned });
      this._setBusy(true);

      const historyPayload = this._messages
        .slice(-9, -1)
        .map((m) => ({ role: m.role, content: m.content }));

      let data = null;
      try {
        if (this.apiUrl) {
          const res = await fetch(`${this.apiUrl}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: cleaned,
              history: historyPayload,
              mode: this.routingMode,
              generate_audio: this.voiceEnabled,
              include_audio_base64: this.voiceEnabled,
            }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          data = await res.json();
        } else if (this.demoFallback) {
          await new Promise((r) => setTimeout(r, 380));
          data = simulateReply(cleaned, this.routingMode);
        } else {
          throw new Error("No api-url configured");
        }
      } catch (err) {
        if (this.demoFallback) {
          data = simulateReply(cleaned, this.routingMode);
          data.route_reason = `${data.route_reason} · offline-sim`;
        } else {
          data = {
            response: `Pa kapab konekte ak sèvè a (${err.message}). Verifye api-url la.`,
            tts_text: `Pa kapab konekte ak sèvè a. Verifye api-url la.`,
            backend: "local",
            badge: "🟢 Local",
            route_reason: "connection_error",
            audio_url: null,
            audio_base64: null,
            latency_ms: 0,
          };
        }
      } finally {
        this._setBusy(false);
      }

      const fullAudioUrl = resolveAudioSrc(data, this.apiUrl);

      const assistantMsg = {
        role: "assistant",
        content: data.response,
        ttsText: data.tts_text || stripMarkdownForTTS(data.response),
        backend: data.backend,
        reason: data.route_reason,
        latencyMs: data.latency_ms,
        audioUrl: fullAudioUrl,
      };
      this._appendMessage(assistantMsg);

      if (this.voiceEnabled && this.autoplayEnabled) {
        if (fullAudioUrl) {
          const audios = this.shadowRoot.querySelectorAll(".kw-audio");
          const lastAudio = audios[audios.length - 1];
          if (lastAudio) {
            lastAudio.volume = 1.0;
            lastAudio.muted = false;
            lastAudio.play().catch(() => {});
          }
        } else {
          speakCreoleBrowser(assistantMsg.ttsText, {
            apiUrl: this.apiUrl,
            fallbackAudioSrc: fullAudioUrl,
          });
        }
      }

      this.dispatchEvent(
        new CustomEvent("kreyol:response", {
          bubbles: true,
          composed: true,
          detail: data,
        })
      );
      return data;
    }

    async _sendAudioBlob(wavBlob) {
      if (this._busy) return;
      this._setBusy(true);
      try {
        if (!this.apiUrl) {
          throw new Error("Odyo an dirèk mande yon api-url aktif");
        }
        const form = new FormData();
        form.append("file", wavBlob, "recording.wav");
        form.append("mode", this.routingMode);
        form.append("generate_audio", String(this.voiceEnabled));
        form.append("include_audio_base64", String(this.voiceEnabled));
        const res = await fetch(`${this.apiUrl}/api/chat/audio`, {
          method: "POST",
          body: form,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.user_text) {
          this._appendMessage({ role: "user", content: `🎙 ${data.user_text}` });
        }
        const fullAudioUrl = resolveAudioSrc(data, this.apiUrl);
        this._appendMessage({
          role: "assistant",
          content: data.response,
          ttsText: data.tts_text || stripMarkdownForTTS(data.response),
          backend: data.backend,
          reason: data.route_reason,
          latencyMs: data.latency_ms,
          audioUrl: fullAudioUrl,
        });
        if (this.voiceEnabled && this.autoplayEnabled && fullAudioUrl) {
          const audios = this.shadowRoot.querySelectorAll(".kw-audio");
          const lastAudio = audios[audios.length - 1];
          if (lastAudio) lastAudio.play().catch(() => {});
        }
        this.dispatchEvent(
          new CustomEvent("kreyol:response", { bubbles: true, composed: true, detail: data })
        );
      } catch (err) {
        this._appendMessage({
          role: "assistant",
          content: `Anrejistreman vwa pa t kapab voye: ${err.message}.`,
          backend: "local",
          reason: "audio_error",
          latencyMs: 0,
        });
      } finally {
        this._setBusy(false);
      }
    }

    async _toggleRecording() {
      if (this._recording) {
        this._stopRecording(false);
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this._appendMessage({
          role: "assistant",
          content: "Navigatè sa a pa sipòte aksè mikwofòn. Ou ka ekri an Kreyòl Ayisyen anba a.",
          backend: "local",
          reason: "mic_unavailable",
          latencyMs: 0,
        });
        return;
      }
      try {
        this._stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this._audioCtx = new AudioCtx();
        this._sampleRate = this._audioCtx.sampleRate || 16000;
        const source = this._audioCtx.createMediaStreamSource(this._stream);
        this._processor = this._audioCtx.createScriptProcessor(4096, 1, 1);
        this._pcmChunks = [];
        this._processor.onaudioprocess = (e) => {
          if (!this._recording) return;
          this._pcmChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        };
        source.connect(this._processor);
        this._processor.connect(this._audioCtx.destination);
        this._recording = true;
        this._syncState();
      } catch (err) {
        this._appendMessage({
          role: "assistant",
          content: `Pèmisyon mikwofòn refize: ${err.message}`,
          backend: "local",
          reason: "mic_denied",
          latencyMs: 0,
        });
      }
    }

    _stopRecording(cancelOnly) {
      if (!this._recording) return;
      this._recording = false;
      try {
        if (this._processor) this._processor.disconnect();
        if (this._audioCtx) this._audioCtx.close();
        if (this._stream) this._stream.getTracks().forEach((t) => t.stop());
      } catch (_) {}
      this._processor = null;
      this._audioCtx = null;
      this._stream = null;
      this._syncState();

      if (!cancelOnly && this._pcmChunks.length > 0) {
        const total = this._pcmChunks.reduce((acc, c) => acc + c.length, 0);
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of this._pcmChunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        const wavBlob = encodeWavBlob(merged, this._sampleRate);
        this._sendAudioBlob(wavBlob);
      }
      this._pcmChunks = [];
    }

    _appendMessage(msg) {
      this._messages.push(msg);
      this._renderMessages();
    }

    _setBusy(flag) {
      this._busy = flag;
      this._syncState();
    }

    _applyThemeTokens() {
      const host = this.shadowRoot.host;
      const dark = this.theme === "dark";
      host.style.setProperty("--kw-accent", this.accent);
      host.style.setProperty("--kw-surface", dark ? "#141A21" : "#FFFFFF");
      host.style.setProperty("--kw-bg", dark ? "#0E1318" : "#F7F4EE");
      host.style.setProperty("--kw-border", dark ? "#26313D" : "#E5DFD3");
      host.style.setProperty("--kw-fg", dark ? "#EFF3F8" : "#151D26");
      host.style.setProperty("--kw-muted", dark ? "#93A1B1" : "#5B6673");
      host.style.setProperty("--kw-user-bg", this.accent);
      host.style.setProperty("--kw-bot-bg", dark ? "#1B232D" : "#FFFFFF");
      host.style.setProperty("--kw-local-bg", dark ? "#103224" : "#E8F6EE");
      host.style.setProperty("--kw-local-fg", dark ? "#68DDA5" : "#116B42");
      host.style.setProperty("--kw-cloud-bg", dark ? "#12294A" : "#E9F1FE");
      host.style.setProperty("--kw-cloud-fg", dark ? "#88B7FF" : "#1755B8");
    }

    _syncState() {
      if (!this._rendered) return;
      const root = this.shadowRoot;
      const shell = root.getElementById("kw-shell");
      const panel = root.getElementById("kw-panel");
      const launcher = root.getElementById("kw-launcher");
      const closeBtn = root.getElementById("kw-close");
      const titleEl = root.getElementById("kw-title");
      const subEl = root.getElementById("kw-subtitle");
      const launcherText = root.getElementById("kw-launcher-text");
      const inputEl = root.getElementById("kw-input");
      const sendBtn = root.getElementById("kw-send");
      const micBtn = root.getElementById("kw-mic");

      const pos = this.position;
      shell.className = `kw-shell kw-pos-${pos}`;
      const isInline = pos === "inline";
      panel.hidden = !isInline && !this._isOpen;
      launcher.hidden = isInline || this._isOpen;
      closeBtn.hidden = isInline;

      titleEl.textContent = this.getAttribute("title") || "Asistan Kreyòl";
      subEl.textContent =
        this.getAttribute("subtitle") ||
        (this.apiUrl ? `Konekte · ${this.routingMode}` : `Mòd Demo · ${this.routingMode}`);
      launcherText.textContent = this.getAttribute("launcher-label") || "Pale Kreyòl";
      inputEl.placeholder =
        this.getAttribute("placeholder") || "Ekri an Kreyòl Ayisyen...";
      sendBtn.disabled = this._busy;
      micBtn.hidden = !this.voiceEnabled;
      micBtn.classList.toggle("recording", this._recording);
      micBtn.setAttribute(
        "aria-label",
        this._recording ? "Kanpe anrejistreman" : "Pale nan mikwo"
      );
      this._updateRouteHint();
    }

    _updateRouteHint() {
      const hint = this.shadowRoot.getElementById("kw-route-hint");
      const input = this.shadowRoot.getElementById("kw-input");
      if (!hint || !input) return;
      if (this._busy) {
        hint.textContent = "Ap reponn...";
        hint.dataset.target = "busy";
        return;
      }
      const val = input.value.trim();
      if (!val) {
        hint.textContent =
          this.routingMode === "local_only" ? "Lokal sèlman" : "Lokal an premye";
        hint.dataset.target = "local";
        return;
      }
      const pred = predictRoute(val, this.routingMode);
      hint.textContent =
        pred.backend === "cloud" ? `Cloud (${pred.reason})` : `Local (${pred.reason})`;
      hint.dataset.target = pred.backend;
    }

    _renderMessages() {
      const list = this.shadowRoot.getElementById("kw-messages");
      if (!list) return;
      if (this._messages.length === 0) {
        list.innerHTML = `
          <div class="kw-empty">
            <p class="kw-empty-title">Bonjou! Kijan mwen kapab ede w?</p>
            <p class="kw-empty-sub">Poze yon kesyon an Kreyòl Ayisyen oubyen klike yon egzanp anba a.</p>
            <div class="kw-chips">
              <button type="button" class="kw-chip" data-q="Bonjou! Kijan ou ye jodi a?">Bonjou! Kijan ou ye?</button>
              <button type="button" class="kw-chip" data-q="Ekri kòd Python pou fibonachi">Ekri kòd (Cloud)</button>
            </div>
          </div>`;
        list.querySelectorAll(".kw-chip").forEach((btn) => {
          btn.addEventListener("click", () => this.sendMessage(btn.dataset.q));
        });
        return;
      }

      list.innerHTML = "";
      for (const m of this._messages) {
        const row = document.createElement("div");
        row.className = `kw-msg kw-msg-${m.role}`;
        if (m.role === "assistant") {
          const meta = document.createElement("div");
          meta.className = "kw-meta";
          const badge = document.createElement("span");
          badge.className = `kw-badge kw-badge-${m.backend || "local"}`;
          badge.textContent = m.backend === "cloud" ? "Cloud" : "Local";
          meta.appendChild(badge);
          if (m.latencyMs) {
            const lat = document.createElement("span");
            lat.className = "kw-lat";
            lat.textContent = `${Math.round(m.latencyMs)} ms`;
            meta.appendChild(lat);
          }
          row.appendChild(meta);
        }
        const body = document.createElement("div");
        body.className = "kw-bubble";
        body.textContent = m.content;
        row.appendChild(body);

        if (m.audioUrl) {
          const audio = document.createElement("audio");
          audio.className = "kw-audio";
          audio.controls = true;
          audio.src = m.audioUrl;
          row.appendChild(audio);
        } else if (m.role === "assistant" && this.voiceEnabled) {
          const speakBtn = document.createElement("button");
          speakBtn.type = "button";
          speakBtn.className = "kw-chip";
          speakBtn.textContent = "🔊 Koute Vwa";
          let playing = false;
          speakBtn.addEventListener("click", () => {
            if (playing) {
              stopBrowserSpeech();
              playing = false;
              speakBtn.textContent = "🔊 Koute Vwa";
              return;
            }
            playing = true;
            speakBtn.textContent = "⏹ Kanpe";
            speakCreoleBrowser(m.ttsText || m.content, {
              apiUrl: this.apiUrl,
              fallbackAudioSrc: m.audioUrl || null,
              onStart: () => {
                speakBtn.textContent = "⏹ Kanpe";
              },
              onEnd: () => {
                playing = false;
                speakBtn.textContent = "🔊 Koute Vwa";
              },
              onError: () => {
                playing = false;
                speakBtn.textContent = "⚠️ Pa gen vwa";
                setTimeout(() => {
                  if (!playing) speakBtn.textContent = "🔊 Koute Vwa";
                }, 2200);
              },
            });
          });
          row.appendChild(speakBtn);
        }
        list.appendChild(row);
      }
      list.scrollTop = list.scrollHeight;
    }

    _render() {
      this._applyThemeTokens();
      this.shadowRoot.innerHTML = `
        <style>
          :host {
            display: block;
            font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            font-size: 14px;
            color: var(--kw-fg);
            box-sizing: border-box;
          }
          *, *::before, *::after { box-sizing: border-box; }
          .kw-shell.kw-pos-bottom-right {
            position: fixed; right: 20px; bottom: 20px; z-index: 2147483000;
          }
          .kw-shell.kw-pos-bottom-left {
            position: fixed; left: 20px; bottom: 20px; z-index: 2147483000;
          }
          .kw-shell.kw-pos-inline {
            position: relative; width: 100%; height: 100%;
          }
          .kw-launcher {
            display: inline-flex; align-items: center; gap: 10px;
            padding: 12px 18px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14);
            background: var(--kw-accent); color: #ffffff; cursor: pointer;
            font: 600 14px/1 inherit; letter-spacing: -0.01em;
            box-shadow: 0 10px 28px rgba(15, 23, 42, 0.22);
            transition: transform 160ms ease, box-shadow 160ms ease;
          }
          .kw-launcher:hover { transform: translateY(-2px); box-shadow: 0 14px 32px rgba(15, 23, 42, 0.28); }
          .kw-launcher-dot {
            width: 8px; height: 8px; border-radius: 50%; background: #5CE1A4;
          }
          .kw-panel {
            width: min(390px, calc(100vw - 24px));
            height: min(560px, calc(100vh - 40px));
            background: var(--kw-bg); border: 1px solid var(--kw-border);
            border-radius: 18px; overflow: hidden;
            display: flex; flex-direction: column;
            box-shadow: 0 20px 48px rgba(15, 23, 42, 0.2);
          }
          .kw-pos-inline .kw-panel {
            width: 100%; height: 100%; min-height: 460px; box-shadow: none; border-radius: 16px;
          }
          .kw-panel[hidden], .kw-launcher[hidden], .kw-icon-btn[hidden] { display: none !important; }
          .kw-header {
            display: flex; align-items: center; justify-content: space-between;
            padding: 14px 16px; background: var(--kw-surface);
            border-bottom: 1px solid var(--kw-border);
          }
          .kw-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
          .kw-crest {
            width: 32px; height: 32px; border-radius: 10px; background: var(--kw-accent);
            color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 13px; flex-shrink: 0;
          }
          .kw-title { font-weight: 700; font-size: 14px; letter-spacing: -0.01em; margin: 0; }
          .kw-subtitle { font-size: 12px; color: var(--kw-muted); margin: 2px 0 0; }
          .kw-header-actions { display: flex; gap: 4px; }
          .kw-icon-btn {
            width: 32px; height: 32px; border-radius: 8px; border: 1px solid transparent;
            background: transparent; color: var(--kw-muted); cursor: pointer;
            display: grid; place-items: center; transition: background 140ms, color 140ms;
          }
          .kw-icon-btn:hover { background: var(--kw-bg); color: var(--kw-fg); }
          .kw-messages {
            flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px;
          }
          .kw-empty {
            margin: auto; text-align: center; max-width: 280px; padding: 16px 8px;
          }
          .kw-empty-title { font-weight: 600; font-size: 15px; margin: 0 0 6px; }
          .kw-empty-sub { font-size: 12.5px; color: var(--kw-muted); margin: 0 0 14px; line-height: 1.5; }
          .kw-chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
          .kw-chip {
            border: 1px solid var(--kw-border); background: var(--kw-surface); color: var(--kw-fg);
            padding: 6px 11px; border-radius: 999px; font-size: 12px; cursor: pointer;
            transition: border-color 140ms, transform 140ms;
          }
          .kw-chip:hover { border-color: var(--kw-accent); transform: translateY(-1px); }
          .kw-msg { display: flex; flex-direction: column; max-width: 88%; gap: 4px; }
          .kw-msg-user { align-self: flex-end; align-items: flex-end; }
          .kw-msg-assistant { align-self: flex-start; align-items: flex-start; }
          .kw-meta { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--kw-muted); }
          .kw-badge {
            padding: 2px 8px; border-radius: 999px; font-weight: 600; font-size: 11px;
          }
          .kw-badge-local { background: var(--kw-local-bg); color: var(--kw-local-fg); }
          .kw-badge-cloud { background: var(--kw-cloud-bg); color: var(--kw-cloud-fg); }
          .kw-bubble {
            padding: 10px 13px; border-radius: 14px; line-height: 1.5; white-space: pre-wrap; word-break: break-word;
          }
          .kw-msg-user .kw-bubble {
            background: var(--kw-user-bg); color: #fff; border-bottom-right-radius: 4px;
          }
          .kw-msg-assistant .kw-bubble {
            background: var(--kw-bot-bg); color: var(--kw-fg);
            border: 1px solid var(--kw-border); border-bottom-left-radius: 4px;
          }
          .kw-audio { width: 100%; max-width: 260px; height: 34px; margin-top: 2px; }
          .kw-footer {
            background: var(--kw-surface); border-top: 1px solid var(--kw-border); padding: 10px 12px 12px;
          }
          .kw-ipn-bar {
            display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; gap: 8px;
          }
          .kw-ipn-keys { display: flex; gap: 4px; }
          .kw-ipn-key {
            border: 1px solid var(--kw-border); background: var(--kw-bg); color: var(--kw-fg);
            border-radius: 6px; padding: 2px 7px; font-size: 12px; cursor: pointer;
          }
          .kw-ipn-key:hover { border-color: var(--kw-accent); }
          .kw-route-hint {
            font-size: 11px; color: var(--kw-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
          }
          .kw-route-hint[data-target="cloud"] { color: var(--kw-cloud-fg); font-weight: 600; }
          .kw-route-hint[data-target="local"] { color: var(--kw-local-fg); }
          .kw-form { display: flex; align-items: center; gap: 6px; }
          .kw-input {
            flex: 1; min-width: 0; border: 1px solid var(--kw-border); background: var(--kw-bg);
            color: var(--kw-fg); border-radius: 10px; padding: 9px 11px; font: inherit; outline: none;
          }
          .kw-input:focus { border-color: var(--kw-accent); }
          .kw-mic {
            width: 36px; height: 36px; border-radius: 10px; border: 1px solid var(--kw-border);
            background: var(--kw-bg); color: var(--kw-fg); cursor: pointer; display: grid; place-items: center; flex-shrink: 0;
          }
          .kw-mic.recording { background: #C84B31; color: #fff; border-color: #C84B31; }
          .kw-send {
            padding: 0 14px; height: 36px; border-radius: 10px; border: none;
            background: var(--kw-accent); color: #fff; font: 600 13px/1 inherit; cursor: pointer; flex-shrink: 0;
          }
          .kw-send:disabled { opacity: 0.55; cursor: default; }
        </style>
        <div id="kw-shell" class="kw-shell">
          <button id="kw-launcher" class="kw-launcher" type="button" aria-label="Louvri asistan Kreyòl">
            <span class="kw-launcher-dot"></span>
            <span id="kw-launcher-text">Pale Kreyòl</span>
          </button>
          <section id="kw-panel" class="kw-panel" aria-label="Asistan Kreyòl Ayisyen">
            <header class="kw-header">
              <div class="kw-brand">
                <div class="kw-crest">KR</div>
                <div>
                  <h2 id="kw-title" class="kw-title">Asistan Kreyòl</h2>
                  <p id="kw-subtitle" class="kw-subtitle">Lokal an premye</p>
                </div>
              </div>
              <div class="kw-header-actions">
                <button id="kw-clear" class="kw-icon-btn" type="button" title="Efase" aria-label="Efase konvèsasyon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>
                </button>
                <button id="kw-close" class="kw-icon-btn" type="button" title="Fèmen" aria-label="Fèmen">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                </button>
              </div>
            </header>
            <div id="kw-messages" class="kw-messages" role="log" aria-live="polite"></div>
            <footer class="kw-footer">
              <div class="kw-ipn-bar">
                <div class="kw-ipn-keys" aria-label="Klav Kreyòl IPN">
                  ${IPN_QUICK_KEYS.map((ch) => `<button type="button" class="kw-ipn-key" data-char="${ch}">${ch}</button>`).join("")}
                </div>
                <span id="kw-route-hint" class="kw-route-hint">Lokal an premye</span>
              </div>
              <form id="kw-form" class="kw-form">
                <button id="kw-mic" class="kw-mic" type="button" title="Pale nan mikwo">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0014 0M12 19v3M8 22h8"/></svg>
                </button>
                <input id="kw-input" class="kw-input" type="text" autocomplete="off" />
                <button id="kw-send" class="kw-send" type="submit">Voye</button>
              </form>
            </footer>
          </section>
        </div>
      `;

      const root = this.shadowRoot;
      root.getElementById("kw-launcher").addEventListener("click", () => this.open());
      root.getElementById("kw-close").addEventListener("click", () => this.close());
      root.getElementById("kw-clear").addEventListener("click", () => this.clear());
      root.getElementById("kw-mic").addEventListener("click", () => this._toggleRecording());

      const input = root.getElementById("kw-input");
      input.addEventListener("input", () => this._updateRouteHint());
      root.querySelectorAll(".kw-ipn-key").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ch = btn.dataset.char;
          const start = input.selectionStart ?? input.value.length;
          const end = input.selectionEnd ?? input.value.length;
          input.value = input.value.slice(0, start) + ch + input.value.slice(end);
          input.focus();
          input.setSelectionRange(start + ch.length, start + ch.length);
          this._updateRouteHint();
        });
      });

      root.getElementById("kw-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const text = input.value;
        input.value = "";
        this._updateRouteHint();
        this.sendMessage(text);
      });

      this._rendered = true;
      this._renderMessages();
    }
  }

  if (!customElements.get("kreyol-ai-widget")) {
    customElements.define("kreyol-ai-widget", KreyolAIWidget);
  }

  global.KreyolHybridSDK = {
    version: "0.3.0",
    predictRoute,
    stripMarkdownForTTS,
    planExpressiveProsody,
    encodeWavBlob,
    loadVoicesAsync,
    speakCreoleBrowser,
    stopBrowserSpeech,
    resolveAudioSrc,
    simulateReply,
    mount(target, options = {}) {
      const container = typeof target === "string" ? document.querySelector(target) : target;
      if (!container) throw new Error("KreyolHybridSDK.mount: target container not found");
      const el = document.createElement("kreyol-ai-widget");
      el.setAttribute("position", options.position || "inline");
      if (options.apiUrl) el.setAttribute("api-url", options.apiUrl);
      if (options.mode) el.setAttribute("mode", options.mode);
      if (options.theme) el.setAttribute("theme", options.theme);
      if (options.accent) el.setAttribute("accent", options.accent);
      if (options.title) el.setAttribute("title", options.title);
      if (options.subtitle) el.setAttribute("subtitle", options.subtitle);
      if (options.voice === false) el.setAttribute("voice", "false");
      if (options.autoplay === false) el.setAttribute("autoplay", "false");
      container.innerHTML = "";
      container.appendChild(el);
      return el;
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
