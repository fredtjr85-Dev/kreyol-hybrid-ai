/**
 * Offline-first user feedback collector, auto-sync queue & app update checker for Baz.
 */
const QUEUE_KEY = "baz_feedback_queue_v1";

export class FeedbackManager {
  constructor({
    feedbackUrl = "https://kreyol-hybrid-ai.fjtrealestate.workers.dev/api/feedback",
    versionUrl = "https://kreyol-hybrid-ai.fjtrealestate.workers.dev/api/app-version",
    currentVersion = "1.3.1",
    onUpdateAvailable = () => {},
  } = {}) {
    this.feedbackUrl = feedbackUrl;
    this.versionUrl = versionUrl;
    this.currentVersion = currentVersion;
    this.onUpdateAvailable = onUpdateAvailable;

    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        this.flushQueue();
        this.checkForUpdates();
      });
    }
  }

  _loadQueue() {
    try {
      return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    } catch {
      return [];
    }
  }

  _saveQueue(queue) {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    } catch {}
  }

  async submit({ category, userTranscript = "", botReply = "", correction = "" }) {
    const payload = {
      category,
      user_transcript: userTranscript,
      bot_reply: botReply,
      correction,
      device_info: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
      app_version: this.currentVersion,
      timestamp: new Date().toISOString(),
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const queue = this._loadQueue();
      queue.push(payload);
      this._saveQueue(queue);
      return { queued: true };
    }

    try {
      const res = await fetch(this.feedbackUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { sent: true };
    } catch {
      const queue = this._loadQueue();
      queue.push(payload);
      this._saveQueue(queue);
      return { queued: true };
    }
  }

  async flushQueue() {
    const queue = this._loadQueue();
    if (!queue.length || (typeof navigator !== "undefined" && !navigator.onLine)) return;

    const remaining = [];
    for (const item of queue) {
      try {
        const res = await fetch(this.feedbackUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item),
        });
        if (!res.ok) remaining.push(item);
      } catch {
        remaining.push(item);
      }
    }
    this._saveQueue(remaining);
  }

  async checkForUpdates() {
    if (typeof navigator !== "undefined" && !navigator.onLine) return null;
    try {
      const res = await fetch(this.versionUrl, { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.latest_version && data.latest_version !== this.currentVersion) {
        this.onUpdateAvailable(data);
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }
}
