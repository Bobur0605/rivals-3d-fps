const DEFAULT_INTERVAL_MS = 9 * 60 * 1000; // 9 minutes (< Render's 15-minute idle spin-down)
const MIN_INTERVAL_MS = 60 * 1000;
const MAX_INTERVAL_MS = 14 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_TZ_OFFSET_HOURS = 5; // Asia/Tashkent (UTC+5, no DST)
const DEFAULT_START_HOUR = 8; // 08:00 local
const DEFAULT_END_HOUR = 19; // 19:00 local (~11h/day per service => ~687h/mo total for 2 services <= 750h Render free limit)
const DEFAULT_RENDER_EXTRA_URLS = 'https://bilimkids.uz';

function parseHour(raw, fallback, allow24 = false) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  const max = allow24 ? 24 : 23;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(max, Math.floor(n)));
}

function parseTzOffset(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(-12, Math.min(14, n));
}

function formatHour(h) {
  return `${String(h).padStart(2, '0')}:00`;
}

function formatTz(offset) {
  return `UTC${offset >= 0 ? `+${offset}` : offset}`;
}

function normalizeBaseUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function isLocalUrl(rawUrl) {
  try {
    const { hostname } = new URL(rawUrl);
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0' ||
      hostname === '::1'
    );
  } catch {
    return true;
  }
}

function parseExtraUrls(raw) {
  return String(raw || '')
    .split(',')
    .map((item) => normalizeBaseUrl(item))
    .filter((u) => Boolean(u) && !isLocalUrl(u));
}

function resolveIntervalMs() {
  const parsed = Number(process.env.KEEP_ALIVE_INTERVAL_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_INTERVAL_MS;
  return Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, Math.round(parsed)));
}

/**
 * Keeps the Render web service and cloud PostgreSQL database awake by
 * periodically pinging the service's external public /health endpoint
 * and running a lightweight database heartbeat.
 */
export class KeepAliveManager {
  constructor({ onDbHeartbeat } = {}) {
    this.onDbHeartbeat = typeof onDbHeartbeat === 'function' ? onDbHeartbeat : null;
    this.timer = null;
    this.intervalMs = resolveIntervalMs();
    this.tzOffsetHours = parseTzOffset(process.env.KEEP_ALIVE_TZ_OFFSET_HOURS, DEFAULT_TZ_OFFSET_HOURS);
    this.startHour = parseHour(process.env.KEEP_ALIVE_START_HOUR, DEFAULT_START_HOUR, false);
    this.endHour = parseHour(process.env.KEEP_ALIVE_END_HOUR, DEFAULT_END_HOUR, true);
    this.enabled = false;
    this.targetUrl = '';
    this.extraUrls = [];
    this.startedAt = null;
    this.lastPingAt = null;
    this.lastStatus = null;
    this.lastError = null;
    this.okCount = 0;
    this.failCount = 0;
    this.extraResults = {};
    this.quietLogged = false;
  }

  isWithinActiveWindow(now = new Date()) {
    if (this.startHour === 0 && this.endHour === 24) return true;
    if (this.startHour === this.endHour) return true;
    const localMs = now.getTime() + this.tzOffsetHours * 3_600_000;
    const localHour = new Date(localMs).getUTCHours();
    if (this.startHour < this.endHour) {
      return localHour >= this.startHour && localHour < this.endHour;
    }
    return localHour >= this.startHour || localHour < this.endHour;
  }

  getActiveWindowLabel() {
    if ((this.startHour === 0 && this.endHour === 24) || this.startHour === this.endHour) {
      return `24/7 (${formatTz(this.tzOffsetHours)})`;
    }
    return `${formatHour(this.startHour)}-${formatHour(this.endHour)} ${formatTz(this.tzOffsetHours)}`;
  }

  resolveTargetUrl() {
    const disabled = /^(0|false|off|no)$/i.test(String(process.env.KEEP_ALIVE_ENABLED || '').trim());
    if (disabled) return '';

    const explicit = normalizeBaseUrl(process.env.KEEP_ALIVE_URL);
    if (explicit) {
      return explicit.endsWith('/health') ? explicit : `${explicit}/health`;
    }

    const renderExternal = normalizeBaseUrl(process.env.RENDER_EXTERNAL_URL);
    if (renderExternal && !isLocalUrl(renderExternal)) {
      return `${renderExternal}/health`;
    }

    return '';
  }

  start() {
    this.stop();
    this.targetUrl = this.resolveTargetUrl();
    const disabled = /^(0|false|off|no)$/i.test(String(process.env.KEEP_ALIVE_ENABLED || '').trim());
    const rawExtraUrls =
      process.env.KEEP_ALIVE_EXTRA_URLS !== undefined
        ? process.env.KEEP_ALIVE_EXTRA_URLS
        : process.env.RENDER
          ? DEFAULT_RENDER_EXTRA_URLS
          : '';
    this.extraUrls = disabled ? [] : parseExtraUrls(rawExtraUrls);
    if (!this.targetUrl && this.extraUrls.length === 0) {
      this.enabled = false;
      console.log(
        '[RIVALS] Keep-alive self-ping: inactive (set RENDER_EXTERNAL_URL or KEEP_ALIVE_URL to enable)'
      );
      return;
    }

    this.enabled = true;
    this.startedAt = new Date().toISOString();
    this.timer = setInterval(() => {
      void this.pingNow('interval');
    }, this.intervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }

    const targetsDesc = [this.targetUrl, ...this.extraUrls].filter(Boolean).join(', ');
    console.log(
      `[RIVALS] Keep-alive active: pinging ${targetsDesc} every ${Math.round(this.intervalMs / 60000)}m (${this.getActiveWindowLabel()})`
    );
  }

  async fetchPingUrl(url) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    if (typeof timeoutId.unref === 'function') timeoutId.unref();
    try {
      return await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'rivals-3d-keepalive/1.0',
          'Cache-Control': 'no-cache',
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async pingNow(source = 'self') {
    if (source === 'interval' && !this.isWithinActiveWindow()) {
      if (!this.quietLogged) {
        this.quietLogged = true;
        console.log(
          `[RIVALS] Keep-alive tungi rejim (${this.getActiveWindowLabel()} dan tashqarida) — Render limitini tejash uchun ping to‘xtatildi.`
        );
      }
      return;
    }
    this.quietLogged = false;

    const started = Date.now();
    try {
      if (this.onDbHeartbeat) {
        await this.onDbHeartbeat().catch(() => {});
      }

      if (this.targetUrl) {
        const sep = this.targetUrl.includes('?') ? '&' : '?';
        const pingUrl = `${this.targetUrl}${sep}source=${encodeURIComponent(source)}`;
        const res = await this.fetchPingUrl(pingUrl);
        this.lastPingAt = new Date().toISOString();
        this.lastStatus = res.status;
        if (res.ok) {
          this.okCount += 1;
          this.lastError = null;
        } else {
          this.failCount += 1;
          this.lastError = `HTTP ${res.status}`;
          console.warn(`[RIVALS] Keep-alive ping returned HTTP ${res.status} (${Date.now() - started}ms)`);
        }
      }
    } catch (err) {
      this.lastPingAt = new Date().toISOString();
      this.lastStatus = 0;
      this.failCount += 1;
      this.lastError = err?.name === 'AbortError' ? 'timeout' : String(err?.message || err);
      console.warn(`[RIVALS] Keep-alive ping failed: ${this.lastError}`);
    }

    for (const extraUrl of this.extraUrls) {
      try {
        const res = await this.fetchPingUrl(extraUrl);
        this.extraResults[extraUrl] = {
          lastPingAt: new Date().toISOString(),
          lastStatus: res.status,
          ok: res.ok,
        };
      } catch (err) {
        this.extraResults[extraUrl] = {
          lastPingAt: new Date().toISOString(),
          lastStatus: 0,
          ok: false,
          error: err?.name === 'AbortError' ? 'timeout' : String(err?.message || err),
        };
      }
    }
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.enabled = false;
  }

  getStatus() {
    return {
      enabled: this.enabled,
      activeWindow: this.getActiveWindowLabel(),
      inActiveWindow: this.isWithinActiveWindow(),
      intervalMs: this.intervalMs,
      lastPingAt: this.lastPingAt,
      lastStatus: this.lastStatus,
      okCount: this.okCount,
      failCount: this.failCount,
      ...(this.extraUrls.length > 0 ? { extraTargets: this.extraResults } : {}),
    };
  }
}
