const DEFAULT_INTERVAL_MS = 9 * 60 * 1000; // 9 minutes (< Render's 15-minute idle spin-down)
const MIN_INTERVAL_MS = 60 * 1000;
const MAX_INTERVAL_MS = 14 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;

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
    this.enabled = false;
    this.targetUrl = '';
    this.startedAt = null;
    this.lastPingAt = null;
    this.lastStatus = null;
    this.lastError = null;
    this.okCount = 0;
    this.failCount = 0;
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
    if (!this.targetUrl) {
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

    console.log(
      `[RIVALS] Keep-alive active: pinging ${this.targetUrl} every ${Math.round(this.intervalMs / 60000)}m`
    );
  }

  async pingNow(source = 'self') {
    const started = Date.now();
    try {
      if (this.onDbHeartbeat) {
        await this.onDbHeartbeat().catch(() => {});
      }

      if (!this.targetUrl) return;
      const sep = this.targetUrl.includes('?') ? '&' : '?';
      const pingUrl = `${this.targetUrl}${sep}source=${encodeURIComponent(source)}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      if (typeof timeoutId.unref === 'function') timeoutId.unref();

      try {
        const res = await fetch(pingUrl, {
          method: 'GET',
          headers: {
            'User-Agent': 'rivals-3d-keepalive/1.0',
            'Cache-Control': 'no-cache',
          },
          signal: controller.signal,
        });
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
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (err) {
      this.lastPingAt = new Date().toISOString();
      this.lastStatus = 0;
      this.failCount += 1;
      this.lastError = err?.name === 'AbortError' ? 'timeout' : String(err?.message || err);
      console.warn(`[RIVALS] Keep-alive ping failed: ${this.lastError}`);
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
      intervalMs: this.intervalMs,
      lastPingAt: this.lastPingAt,
      lastStatus: this.lastStatus,
      okCount: this.okCount,
      failCount: this.failCount,
    };
  }
}
