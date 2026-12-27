/**
 * BAZ v1.4.0 — Rich Text Formatting, Office/PDF/Docs Export, Google Drive Save,
 * and Popular Productivity / Smart Home Connectors SDK.
 * Zero external dependencies — works offline, in mobile browsers, and inside the Android APK.
 */
(function (global) {
  "use strict";

  const CONNECTORS_KEY = "baz_connectors_v1";
  const GDRIVE_TOKEN_KEY = "baz_gdrive_token";

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function _formatInline(escaped) {
    const inlineCodes = [];
    const protectedText = escaped.replace(/`([^`]+)`/g, (_, code) => {
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="md-inline-code">${code}</code>`);
      return `\u0000ICODE_${idx}\u0000`;
    });
    return protectedText
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/\u0000ICODE_(\d+)\u0000/g, (_, i) => inlineCodes[Number(i)] || "");
  }

  /**
   * Safe Markdown-to-HTML renderer (escapes raw HTML first to prevent XSS).
   */
  function formatMarkdownToHtml(rawText) {
    const src = String(rawText || "").replace(/\r\n/g, "\n");
    const codeBlocks = [];
    const withPlaceholders = src.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      codeBlocks.push(`<pre class="md-pre"><code${cls}>${escapeHtml(code.trimEnd())}</code></pre>`);
      return `\u0000CODE_${idx}\u0000`;
    });

    const lines = withPlaceholders.split("\n");
    const out = [];
    let inUl = false;
    let inOl = false;
    let inTable = false;

    const closeLists = () => {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (inOl) { out.push("</ol>"); inOl = false; }
    };
    const closeTable = () => {
      if (inTable) { out.push("</tbody></table></div>"); inTable = false; }
    };

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      const codeMatch = trimmed.match(/^\u0000CODE_(\d+)\u0000$/);
      if (codeMatch) {
        closeLists();
        closeTable();
        out.push(codeBlocks[Number(codeMatch[1])] || "");
        continue;
      }

      if (!trimmed) {
        closeLists();
        closeTable();
        continue;
      }

      // Markdown table detection
      if (/^\|(.+)\|$/.test(trimmed)) {
        const nextTrim = (lines[i + 1] || "").trim();
        const cells = trimmed.slice(1, -1).split("|").map((c) => _formatInline(escapeHtml(c.trim())));
        if (!inTable && /^\|[\s:-]+\|/.test(nextTrim)) {
          closeLists();
          out.push('<div class="md-table-wrap"><table class="md-table"><thead><tr>');
          for (const c of cells) out.push(`<th>${c}</th>`);
          out.push("</tr></thead><tbody>");
          inTable = true;
          i++; // skip separator row
          continue;
        }
        if (inTable) {
          out.push("<tr>" + cells.map((c) => `<td>${c}</td>`).join("") + "</tr>");
          continue;
        }
      } else {
        closeTable();
      }

      if (/^\[\[\s*PAGE_BREAK\s*\]\]$/i.test(trimmed)) {
        closeLists();
        closeTable();
        out.push('<div class="report-page-break" style="page-break-before:always;break-before:page;border-top:1px dashed rgba(245,158,11,0.4);margin:14px 0;"></div>');
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        closeLists();
        const level = Math.min(4, hMatch[1].length + 1);
        out.push(`<h${level} class="md-h">${_formatInline(escapeHtml(hMatch[2]))}</h${level}>`);
        continue;
      }

      if (/^>\s?/.test(trimmed)) {
        closeLists();
        out.push(`<blockquote class="md-quote">${_formatInline(escapeHtml(trimmed.replace(/^>\s?/, "")))}</blockquote>`);
        continue;
      }

      if (/^[-*•]\s+/.test(trimmed)) {
        if (inOl) { out.push("</ol>"); inOl = false; }
        if (!inUl) { out.push('<ul class="md-list">'); inUl = true; }
        out.push(`<li>${_formatInline(escapeHtml(trimmed.replace(/^[-*•]\s+/, "")))}</li>`);
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        if (!inOl) { out.push('<ol class="md-list">'); inOl = true; }
        out.push(`<li>${_formatInline(escapeHtml(trimmed.replace(/^\d+\.\s+/, "")))}</li>`);
        continue;
      }

      closeLists();
      out.push(`<p class="md-p">${_formatInline(escapeHtml(trimmed))}</p>`);
    }

    closeLists();
    closeTable();
    return out.join("\n");
  }

  function _normalizeMessages(input) {
    if (Array.isArray(input)) {
      return input
        .filter((m) => m && m.content)
        .map((m) => ({
          role: m.role === "user" ? "Ou" : "BAZ",
          content: String(m.content || ""),
        }));
    }
    return [{ role: "BAZ", content: String(input || "") }];
  }

  function _slugify(title) {
    return String(title || "baz-export")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "baz-export";
  }

  function _triggerDownload(filename, content, mimeType) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 300);
  }

  function buildWordHtml(title, input) {
    const msgs = _normalizeMessages(input);
    const dateStr = new Date().toLocaleString();
    const sections = msgs
      .map(
        (m) => `
        <div style="margin:14px 0;padding:12px 14px;border-left:4px solid ${m.role === "BAZ" ? "#0B4F6C" : "#F59E0B"};background:${m.role === "BAZ" ? "#F4F8FA" : "#FFF8EE"};">
          <div style="font-weight:700;font-size:11pt;color:#071826;margin-bottom:4px;">${escapeHtml(m.role)}</div>
          <div style="font-size:11pt;line-height:1.5;color:#111827;">${formatMarkdownToHtml(m.content)}</div>
        </div>`
      )
      .join("\n");

    return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="ht">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title || "BAZ Dokiman")}</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #071826; margin: 28px; }
    h1 { color: #0B4F6C; border-bottom: 2px solid #F59E0B; padding-bottom: 8px; margin-bottom: 6px; }
    .meta { color: #4B5563; font-size: 10pt; margin-bottom: 18px; }
    pre { background: #071826; color: #FFF8EE; padding: 10px; border-radius: 6px; font-family: Consolas, monospace; font-size: 9.5pt; white-space: pre-wrap; }
    code { background: #E5E7EB; padding: 1px 4px; border-radius: 3px; font-family: Consolas, monospace; }
    table { border-collapse: collapse; width: 100%; margin: 8px 0; }
    th, td { border: 1px solid #CBD5E1; padding: 6px 8px; text-align: left; }
    th { background: #0B4F6C; color: #FFFFFF; }
    blockquote { border-left: 3px solid #D21034; margin: 6px 0; padding: 4px 10px; color: #374151; }
  </style>
</head>
<body>
  <h1>BAZ — ${escapeHtml(title || "Dokiman Kreyòl")}</h1>
  <div class="meta">Pale ak Baz ou. · Ekspòte: ${escapeHtml(dateStr)}</div>
  ${sections}
</body>
</html>`;
  }

  function exportDoc(title, input) {
    const html = "\uFEFF" + buildWordHtml(title, input);
    const filename = `${_slugify(title)}.doc`;
    _triggerDownload(filename, html, "application/msword;charset=utf-8");
    return filename;
  }

  function exportHtmlForDocs(title, input) {
    const html = buildWordHtml(title, input);
    const filename = `${_slugify(title)}.html`;
    _triggerDownload(filename, html, "text/html;charset=utf-8");
    return filename;
  }

  function exportMarkdown(title, input) {
    const msgs = _normalizeMessages(input);
    const lines = [`# BAZ — ${title || "Konvèsasyon"}`, `_Ekspòte: ${new Date().toLocaleString()}_`, ""];
    for (const m of msgs) {
      lines.push(`### ${m.role}`, m.content, "");
    }
    const filename = `${_slugify(title)}.md`;
    _triggerDownload(filename, lines.join("\n"), "text/markdown;charset=utf-8");
    return filename;
  }

  function exportPlainText(title, input) {
    const msgs = _normalizeMessages(input);
    const lines = [`BAZ — ${title || "Konvèsasyon"}`, `Ekspòte: ${new Date().toLocaleString()}`, ""];
    for (const m of msgs) {
      lines.push(`[${m.role}]`, m.content, "");
    }
    const filename = `${_slugify(title)}.txt`;
    _triggerDownload(filename, lines.join("\n"), "text/plain;charset=utf-8");
    return filename;
  }

  function _csvEscape(val) {
    const s = String(val || "").replace(/"/g, '""');
    return `"${s}"`;
  }

  function exportCsv(title, input) {
    const msgs = _normalizeMessages(input);
    const rows = [];
    // Try extracting Markdown table rows first
    for (const m of msgs) {
      const tableLines = m.content.split("\n").filter((l) => /^\|(.+)\|$/.test(l.trim()) && !/^\|[\s:-]+\|/.test(l.trim()));
      for (const tl of tableLines) {
        const cols = tl.trim().slice(1, -1).split("|").map((c) => _csvEscape(c.trim()));
        rows.push(cols.join(","));
      }
    }
    if (!rows.length) {
      rows.push('"Moun","Mesaj"');
      for (const m of msgs) {
        rows.push(`${_csvEscape(m.role)},${_csvEscape(m.content.replace(/\n/g, " "))}`);
      }
    }
    const filename = `${_slugify(title)}.csv`;
    _triggerDownload(filename, "\uFEFF" + rows.join("\r\n"), "text/csv;charset=utf-8");
    return filename;
  }

  function exportJson(title, input) {
    const msgs = _normalizeMessages(input);
    const payload = {
      app: "BAZ",
      version: "1.4.0",
      title: title || "Konvèsasyon BAZ",
      exported_at: new Date().toISOString(),
      messages: msgs,
    };
    const filename = `${_slugify(title)}.json`;
    _triggerDownload(filename, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    return filename;
  }

  function exportPdf(title, input) {
    const html = buildWordHtml(title, input);
    if (global.AndroidSystem && typeof global.AndroidSystem.printHtml === "function") {
      try {
        global.AndroidSystem.printHtml(title || "BAZ Dokiman", html);
        return { method: "android_print" };
      } catch (_) {}
    }
    const win = window.open("", "_blank");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 300);
      return { method: "browser_print" };
    }
    // Fallback download if popup blocked
    const filename = exportHtmlForDocs(title, input);
    return { method: "html_download", filename };
  }

  async function saveToGoogleDrive(title, input, accessToken) {
    const token = (accessToken || _getSavedDriveToken() || "").trim();
    const docHtml = buildWordHtml(title, input);

    if (token) {
      const metadata = {
        name: title || `BAZ — ${new Date().toISOString().slice(0, 10)}`,
        mimeType: "application/vnd.google-apps.document",
      };
      const boundary = "baz_drive_boundary_140";
      const body =
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: text/html; charset=UTF-8\r\n\r\n` +
        `${docHtml}\r\n` +
        `--${boundary}--`;

      const resp = await fetch(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": `multipart/related; boundary=${boundary}`,
          },
          body,
        }
      );
      if (!resp.ok) {
        const err = await resp.text();
        throw new Error(`Google Drive HTTP ${resp.status}: ${err.slice(0, 140)}`);
      }
      const created = await resp.json();
      return {
        ok: true,
        id: created.id,
        url: `https://docs.google.com/document/d/${created.id}/edit`,
      };
    }

    // Zero-auth fallback: save Word/Docs-ready file and open Drive / Android Sharesheet
    const filename = exportDoc(title, input);
    if (global.AndroidSystem && typeof global.AndroidSystem.shareText === "function") {
      try {
        const plain = _normalizeMessages(input).map((m) => `${m.role}: ${m.content}`).join("\n\n");
        global.AndroidSystem.shareText(title || "BAZ Dokiman", plain);
        return { ok: true, mode: "android_share", filename };
      } catch (_) {}
    }
    return {
      ok: true,
      mode: "download_for_drive",
      filename,
      driveUrl: "https://drive.google.com/drive/my-drive",
    };
  }

  function _getSavedDriveToken() {
    try { return localStorage.getItem(GDRIVE_TOKEN_KEY) || ""; } catch (_) { return ""; }
  }

  // Popular Productivity & Smart Home Connectors Catalog
  const CONNECTOR_CATALOG = [
    { id: "google_workspace", category: "productivity", name: "Google Workspace", desc: "Drive, Docs, Calendar, Gmail", icon: "☁️", fieldLabel: "OAuth Access Token (opsyonèl)", placeholder: "ya29.a0..." },
    { id: "notion", category: "productivity", name: "Notion", desc: "Sove nòt ak paj via webhook", icon: "📝", fieldLabel: "Webhook / Zap URL", placeholder: "https://..." },
    { id: "slack", category: "productivity", name: "Slack", desc: "Voye mesaj nan chanèl ekip", icon: "💬", fieldLabel: "Incoming Webhook URL", placeholder: "https://hooks.slack.com/services/..." },
    { id: "discord", category: "productivity", name: "Discord", desc: "Pataje repons nan sèvè Discord", icon: "🎮", fieldLabel: "Discord Webhook URL", placeholder: "https://discord.com/api/webhooks/..." },
    { id: "microsoft_365", category: "productivity", name: "Microsoft 365", desc: "Word (.doc), OneDrive, Teams", icon: "📘", fieldLabel: "Power Automate / Teams Webhook", placeholder: "https://..." },
    { id: "zapier_make", category: "productivity", name: "Zapier / Make", desc: "Otomatize 5,000+ aplikasyon", icon: "⚡", fieldLabel: "Webhook URL", placeholder: "https://hooks.zapier.com/..." },
    { id: "home_assistant", category: "smarthome", name: "Home Assistant", desc: "Limyè, klima, sekirite lakay", icon: "🏠", fieldLabel: "HA Webhook URL", placeholder: "https://ha.example.com/api/webhook/..." },
    { id: "google_home", category: "smarthome", name: "Google Home", desc: "Woutin ak kòmand kay", icon: "🔊", fieldLabel: "Routine Webhook / IFTTT URL", placeholder: "https://..." },
    { id: "apple_homekit", category: "smarthome", name: "Apple HomeKit", desc: "Shortcuts webhook bridge", icon: "🍏", fieldLabel: "Shortcuts Webhook URL", placeholder: "https://..." },
    { id: "amazon_alexa", category: "smarthome", name: "Amazon Alexa", desc: "Voice Monkey / routine trigger", icon: "🔵", fieldLabel: "Alexa Routine Webhook", placeholder: "https://..." },
    { id: "philips_hue", category: "smarthome", name: "Philips Hue", desc: "Kontwòl limyè entelijan", icon: "💡", fieldLabel: "Hue Remote / Bridge Webhook", placeholder: "https://..." },
    { id: "ifttt", category: "smarthome", name: "IFTTT", desc: "Maker Webhooks pou tout bagay", icon: "🔗", fieldLabel: "IFTTT Maker URL", placeholder: "https://maker.ifttt.com/trigger/..." },
  ];

  function loadConnectors() {
    try {
      return JSON.parse(localStorage.getItem(CONNECTORS_KEY) || "{}");
    } catch (_) {
      return {};
    }
  }

  function saveConnector(id, patch) {
    const all = loadConnectors();
    all[id] = { ...(all[id] || {}), ...patch };
    try { localStorage.setItem(CONNECTORS_KEY, JSON.stringify(all)); } catch (_) {}
    if (id === "google_workspace" && typeof patch.endpoint === "string") {
      try { localStorage.setItem(GDRIVE_TOKEN_KEY, patch.endpoint.trim()); } catch (_) {}
    }
    return all[id];
  }

  async function sendConnectorWebhook(connectorId, apiUrl, payload) {
    const cfg = loadConnectors()[connectorId] || {};
    const endpoint = String(cfg.endpoint || "").trim();
    if (!endpoint) throw new Error("Antre URL konektè a anvan.");
    if (connectorId === "google_workspace") {
      return saveToGoogleDrive(payload.title || "BAZ Tès", payload.text || "Bonjou depi BAZ v1.4.0!", endpoint);
    }
    const resp = await fetch(`${String(apiUrl || "").replace(/\/+$/, "")}/api/connectors/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        connector_id: connectorId,
        webhook_url: endpoint,
        payload: {
          text: payload.text || "Tès konektè depi BAZ v1.4.0!",
          content: payload.text || "Tès konektè depi BAZ v1.4.0!",
          title: payload.title || "BAZ",
          source: "baz-v1.4.0",
        },
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
    return data;
  }

  global.BazExportConnectors = {
    CONNECTOR_CATALOG,
    escapeHtml,
    formatMarkdownToHtml,
    buildWordHtml,
    exportDoc,
    exportHtmlForDocs,
    exportMarkdown,
    exportPlainText,
    exportCsv,
    exportJson,
    exportPdf,
    saveToGoogleDrive,
    loadConnectors,
    saveConnector,
    sendConnectorWebhook,
  };
})(typeof window !== "undefined" ? window : globalThis);
