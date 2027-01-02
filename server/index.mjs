import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  AccountStore,
  sanitizeChatBody,
  sanitizeDisplayName,
  serializeAccount,
  toPublicProfile,
} from './accountStore.mjs';
import { verifyGoogleIdToken } from './googleAuth.mjs';
import { KeepAliveManager } from './keepAlive.mjs';
import {
  calculateBotMatchReward,
  calculateBotRoundReward,
  calculateOnlineMatchReward,
} from './progression.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(__dirname, '../dist');

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore malformed .env
  }
}

loadDotEnv();

const PORT = Number(process.env.PORT || 3001);
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();
const PUBLIC_DIR = path.resolve(__dirname, '../public');

function cleanSiteVerification(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  const match = val.match(/content\s*=\s*["']([^"']+)["']/i);
  return (match ? match[1] : val).replace(/["'<>]/g, '').trim();
}

const GOOGLE_SITE_VERIFICATION = cleanSiteVerification(process.env.GOOGLE_SITE_VERIFICATION);
const accountStore = new AccountStore();
const keepAlive = new KeepAliveManager({
  onDbHeartbeat: () => accountStore.ping(true),
});
const ONLINE_TARGET_ROUNDS = 10;
const MAX_HP = 100;
const MAX_PER_TEAM = 3;
const MAX_PLAYERS = 6;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VALID_MAPS = ['arena', 'docks', 'crossroads', 'big_arena', 'sky_citadel', 'neon_bazaar'];
const VALID_BOT_DIFFS = ['easy', 'medium', 'hard'];
const VALID_ACTIVITIES = ['lobby', 'bot', 'training', 'online_match'];
const BOT_CALLSIGNS = ['ALPHA', 'VIPER', 'NOVA', 'REX', 'ECHO', 'TITAN'];
const INVITE_PAIR_COOLDOWN_MS = 25_000;
const INVITE_BURST_MAX = 5;
const INVITE_BURST_WINDOW_MS = 60_000;
const FRIEND_REQ_PAIR_COOLDOWN_MS = 30_000;
const FRIEND_REQ_BURST_MAX = 10;
const FRIEND_REQ_BURST_WINDOW_MS = 300_000;
const CHAT_MIN_INTERVAL_MS = 1_200;
const CHAT_BURST_MAX = 6;
const CHAT_BURST_WINDOW_MS = 10_000;
const cleanMapId = (id) => (VALID_MAPS.includes(id) ? id : 'arena');
const cleanBotDiff = (d) => (VALID_BOT_DIFFS.includes(d) ? d : 'medium');
const cleanActivity = (a) => (VALID_ACTIVITIES.includes(a) ? a : 'lobby');
const botLevelForDiff = (d) => (d === 'hard' ? 12 : d === 'medium' ? 6 : 2);
const cleanPassword = (raw) =>
  String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);

/** @type {Map<string, Set<import('ws').WebSocket>>} */
const onlineSocketsByAccount = new Map();

// Anti-spam rate limit trackers
const invitePairCooldowns = new Map();
const inviteBurstLog = new Map();
const friendReqPairCooldowns = new Map();
const friendReqBurstLog = new Map();
const chatRateLog = new Map();

function checkSlidingLimit(pairMap, burstMap, senderId, targetId, pairMs, burstMax, burstWindowMs) {
  const now = Date.now();
  const pairKey = `${senderId}:${targetId}`;
  const lastPairAt = pairMap.get(pairKey) || 0;
  if (now - lastPairAt < pairMs) {
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((pairMs - (now - lastPairAt)) / 1000)),
    };
  }
  const recent = (burstMap.get(senderId) || []).filter((ts) => now - ts < burstWindowMs);
  burstMap.set(senderId, recent);
  if (recent.length >= burstMax) {
    const oldest = recent[0];
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((burstWindowMs - (now - oldest)) / 1000)),
    };
  }
  return { ok: true, retryAfterSec: 0 };
}

function recordSlidingEvent(pairMap, burstMap, senderId, targetId, burstWindowMs) {
  const now = Date.now();
  pairMap.set(`${senderId}:${targetId}`, now);
  const recent = (burstMap.get(senderId) || []).filter((ts) => now - ts < burstWindowMs);
  recent.push(now);
  burstMap.set(senderId, recent);
}

function checkChatRateLimit(key) {
  const now = Date.now();
  let state = chatRateLog.get(key);
  if (!state) {
    state = { lastAt: 0, timestamps: [] };
    chatRateLog.set(key, state);
  }
  if (now - state.lastAt < CHAT_MIN_INTERVAL_MS) {
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((CHAT_MIN_INTERVAL_MS - (now - state.lastAt)) / 1000)),
    };
  }
  state.timestamps = state.timestamps.filter((ts) => now - ts < CHAT_BURST_WINDOW_MS);
  if (state.timestamps.length >= CHAT_BURST_MAX) {
    const oldest = state.timestamps[0];
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((CHAT_BURST_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  state.lastAt = now;
  state.timestamps.push(now);
  return { ok: true, retryAfterSec: 0 };
}

function registerAccountSocket(ws, accountId) {
  if (ws.accountId && ws.accountId !== accountId) {
    unregisterAccountSocket(ws);
  }
  if (!accountId) return;
  let set = onlineSocketsByAccount.get(accountId);
  if (!set) {
    set = new Set();
    onlineSocketsByAccount.set(accountId, set);
  }
  set.add(ws);
}

function unregisterAccountSocket(ws) {
  const prevId = ws.accountId;
  if (!prevId) return;
  const set = onlineSocketsByAccount.get(prevId);
  if (set) {
    set.delete(ws);
    if (set.size === 0) onlineSocketsByAccount.delete(prevId);
  }
}

function sendToAccount(accountId, payload) {
  const set = onlineSocketsByAccount.get(accountId);
  if (!set || set.size === 0) return false;
  let sent = false;
  for (const client of set) {
    if (client.readyState === 1) {
      send(client, payload);
      sent = true;
    }
  }
  return sent;
}

function getAccountPresence(accountId) {
  const set = onlineSocketsByAccount.get(accountId);
  if (!set || set.size === 0) {
    return {
      online: false,
      inRoom: false,
      roomCode: null,
      roomPhase: null,
      activity: 'lobby',
      inGame: false,
    };
  }
  let online = false;
  let roomCode = null;
  let roomPhase = null;
  let activity = 'lobby';
  for (const client of set) {
    if (client.readyState !== 1) continue;
    online = true;
    if (client.activity && client.activity !== 'lobby') {
      activity = client.activity;
    }
    if (client.roomCode) {
      const r = rooms.get(client.roomCode);
      if (r) {
        roomCode = r.code;
        roomPhase = r.phase;
        if (r.phase !== 'waiting' && r.phase !== 'match_end') {
          activity = 'online_match';
        }
        break;
      }
    }
  }
  const inGame = Boolean(
    (roomCode && roomPhase !== 'waiting' && roomPhase !== 'match_end') ||
      activity === 'bot' ||
      activity === 'training' ||
      activity === 'online_match'
  );
  return { online, inRoom: Boolean(roomCode), roomCode, roomPhase, activity, inGame };
}

function enrichWithPresence(list) {
  return list.map((item) => ({
    ...item,
    ...getAccountPresence(item.id),
  }));
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('So‘rov hajmi juda katta'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('JSON formati noto‘g‘ri'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function extractBearerToken(req) {
  const auth = String(req.headers.authorization || '');
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

async function handleApiRequest(req, res, rawUrl) {
  const method = (req.method || 'GET').toUpperCase();

  try {
    if (method === 'GET' && rawUrl === '/api/auth/config') {
      sendJson(res, 200, {
        googleEnabled: Boolean(GOOGLE_CLIENT_ID),
        googleClientId: GOOGLE_CLIENT_ID,
        storage: accountStore.mode,
        persistent: accountStore.isPersistent(),
      });
      return;
    }

    if (method === 'POST' && rawUrl === '/api/auth/ghost') {
      const body = await readJsonBody(req);
      const created = await accountStore.createGhostAccount(body?.name);
      sendJson(res, 201, created);
      return;
    }

    if (method === 'POST' && rawUrl === '/api/auth/google') {
      const body = await readJsonBody(req);
      const credential = typeof body?.credential === 'string' ? body.credential : '';
      if (!credential) {
        sendJson(res, 400, { error: 'Google token topilmadi' });
        return;
      }
      let googleUser;
      try {
        googleUser = await verifyGoogleIdToken(credential, GOOGLE_CLIENT_ID);
      } catch (err) {
        sendJson(res, 401, { error: err.message || 'Google tasdiqlashda xatolik' });
        return;
      }

      const bearer = extractBearerToken(req);
      const currentAcc = bearer ? await accountStore.getByToken(bearer) : null;
      const linkOnly = Boolean(body?.linkCurrent);
      const result = await accountStore.loginOrLinkGoogle(googleUser, currentAcc, linkOnly);
      sendJson(res, 200, result);
      return;
    }

    if (method === 'GET' && rawUrl === '/api/account/me') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Akkaunt sessiyasi topilmadi' });
        return;
      }
      sendJson(res, 200, { account: serializeAccount(record) });
      return;
    }

    if ((method === 'PATCH' || method === 'POST') && rawUrl === '/api/account/profile') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const body = await readJsonBody(req);
      const account = await accountStore.updateName(record.id, body?.name);
      const sockets = onlineSocketsByAccount.get(record.id);
      if (sockets) {
        for (const client of sockets) {
          client.accountName = account.name;
          if (client.roomCode && client.slot !== null) {
            const r = rooms.get(client.roomCode);
            const rp = r?.players[client.slot];
            if (r && rp && !rp.isBot) {
              rp.name = account.name;
              broadcastRoomUpdate(r);
            }
          }
        }
      }
      sendJson(res, 200, { account });
      return;
    }

    if (method === 'POST' && rawUrl === '/api/rewards/bot-match') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const body = await readJsonBody(req);
      const playerScore = Math.floor(Number(body?.playerScore) || 0);
      const botScore = Math.floor(Number(body?.botScore) || 0);
      if (playerScore < 5 && botScore < 5) {
        sendJson(res, 400, { error: "Faqat tugallangan VS Bot match uchun mukofot beriladi" });
        return;
      }
      if (!accountStore.checkBotRewardRateLimit(record.id)) {
        sendJson(res, 429, { error: 'Mukofot juda tez so‘raldi, biroz kuting' });
        return;
      }
      const calc = calculateBotMatchReward({
        difficulty: body?.difficulty,
        playerScore,
        botScore,
        headshots: body?.headshots,
        won: body?.won,
      });
      const result = await accountStore.applyMatchReward(record.id, calc);
      if (!result) {
        sendJson(res, 404, { error: 'Akkaunt topilmadi' });
        return;
      }
      sendJson(res, 200, result);
      return;
    }

    if (method === 'POST' && rawUrl === '/api/rewards/bot-round') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      if (!accountStore.checkBotRoundRateLimit(record.id)) {
        sendJson(res, 429, { error: 'Mukofot juda tez so‘raldi, biroz kuting' });
        return;
      }
      const body = await readJsonBody(req);
      const calc = calculateBotRoundReward({
        difficulty: body?.difficulty,
        won: body?.won,
        headshot: body?.headshot,
      });
      const result = await accountStore.applyMatchReward(record.id, calc);
      if (!result) {
        sendJson(res, 404, { error: 'Akkaunt topilmadi' });
        return;
      }
      sendJson(res, 200, result);
      return;
    }

    if (method === 'GET' && rawUrl === '/api/friends') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const overview = await accountStore.getFriendsOverview(record.id);
      sendJson(res, 200, {
        friends: enrichWithPresence(overview.friends),
        incoming: enrichWithPresence(overview.incoming),
        outgoing: enrichWithPresence(overview.outgoing),
      });
      return;
    }

    if (method === 'GET' && rawUrl === '/api/friends/search') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const parsedUrl = new URL(req.url || rawUrl, 'http://localhost');
      const q = parsedUrl.searchParams.get('q') || '';
      const results = await accountStore.searchPlayers(q, record.id, 15);
      sendJson(res, 200, { players: enrichWithPresence(results) });
      return;
    }

    if (method === 'POST' && rawUrl === '/api/friends/request') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const body = await readJsonBody(req);
      const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : '';
      const rl = checkSlidingLimit(
        friendReqPairCooldowns,
        friendReqBurstLog,
        record.id,
        targetId,
        FRIEND_REQ_PAIR_COOLDOWN_MS,
        FRIEND_REQ_BURST_MAX,
        FRIEND_REQ_BURST_WINDOW_MS
      );
      if (!rl.ok) {
        sendJson(res, 429, {
          error: `So'rovlarni juda tez yuboryapsiz! ${rl.retryAfterSec} soniyadan keyin qayta urinib ko'ring.`,
          code: 'RATE_LIMITED',
          retryAfterSec: rl.retryAfterSec,
        });
        return;
      }
      const result = await accountStore.sendFriendRequest(record.id, targetId);
      if (!result.alreadyFriends && !result.alreadyPending) {
        recordSlidingEvent(
          friendReqPairCooldowns,
          friendReqBurstLog,
          record.id,
          targetId,
          FRIEND_REQ_BURST_WINDOW_MS
        );
        sendToAccount(targetId, {
          type: 'friend_update',
          reason: result.status === 'accepted' ? 'accepted' : 'request_received',
          from: result.requester,
        });
        if (result.autoAccepted) {
          sendToAccount(record.id, {
            type: 'friend_update',
            reason: 'accepted',
            from: result.target,
          });
        }
      }
      sendJson(res, 200, result);
      return;
    }

    if (method === 'GET' && rawUrl === '/api/chat/dm') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const parsedUrl = new URL(req.url || rawUrl, 'http://localhost');
      const friendId = (parsedUrl.searchParams.get('friendId') || '').trim();
      const messages = await accountStore.getDirectMessages(record.id, friendId, 50);
      sendJson(res, 200, { messages });
      return;
    }

    if (method === 'POST' && rawUrl === '/api/friends/respond') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const body = await readJsonBody(req);
      const requesterId = typeof body?.requesterId === 'string' ? body.requesterId.trim() : '';
      const accept = Boolean(body?.accept);
      const result = await accountStore.respondFriendRequest(record.id, requesterId, accept);
      sendToAccount(requesterId, {
        type: 'friend_update',
        reason: result.status,
        from: toPublicProfile(record),
      });
      sendJson(res, 200, result);
      return;
    }

    if (method === 'POST' && rawUrl === '/api/friends/remove') {
      const token = extractBearerToken(req);
      const record = await accountStore.getByToken(token);
      if (!record) {
        sendJson(res, 401, { error: 'Avval akkauntga kiring' });
        return;
      }
      const body = await readJsonBody(req);
      const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : '';
      const result = await accountStore.removeFriendship(record.id, targetId);
      if (result.removed) {
        sendToAccount(targetId, {
          type: 'friend_update',
          reason: 'removed',
          from: toPublicProfile(record),
        });
      }
      sendJson(res, 200, result);
      return;
    }

    sendJson(res, 404, { error: 'API endpoint topilmadi' });
  } catch (err) {
    const code = Number(err?.statusCode) || 500;
    sendJson(res, code, { error: err?.message || 'Server xatosi' });
  }
}

const httpServer = http.createServer((req, res) => {
  const method = (req.method || 'GET').toUpperCase();
  const rawUrl = (req.url || '/').split('?')[0];

  // Health & keep-alive endpoint (supports both GET and HEAD for Render, GitHub Actions, UptimeRobot, cron-job.org)
  if (rawUrl === '/health') {
    const forceDbPing = /db=1|source=github-cron/i.test(req.url || '');
    void accountStore
      .ping(forceDbPing)
      .then((dbHealth) => {
        const statusCode = dbHealth.ok ? 200 : 503;
        if (method === 'HEAD') {
          res.writeHead(statusCode, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end();
          return;
        }
        sendJson(res, statusCode, {
          ok: dbHealth.ok,
          status: dbHealth.ok ? 'awake' : 'degraded',
          uptimeSec: Math.round(process.uptime()),
          rooms: rooms.size,
          wsClients: wss.clients.size,
          storage: accountStore.mode,
          persistent: accountStore.isPersistent(),
          dbConfigured: accountStore.dbConfigured,
          dbOk: dbHealth.ok,
          dbLatencyMs: dbHealth.latencyMs,
          ...(accountStore.lastInitError ? { dbInitError: accountStore.lastInitError } : {}),
          keepAlive: keepAlive.getStatus(),
        });
      })
      .catch(() => {
        if (method === 'HEAD') {
          res.writeHead(503);
          res.end();
          return;
        }
        sendJson(res, 503, { ok: false, status: 'degraded', storage: accountStore.mode });
      });
    return;
  }

  // Account & progression JSON API
  if (rawUrl.startsWith('/api/')) {
    void handleApiRequest(req, res, rawUrl);
    return;
  }

  // Dedicated Privacy Policy page (/privacy) for Google OAuth branding verification
  if (rawUrl === '/privacy' || rawUrl === '/privacy/' || rawUrl === '/privacy.html') {
    const distPrivacy = path.join(DIST_DIR, 'privacy.html');
    const pubPrivacy = path.join(PUBLIC_DIR, 'privacy.html');
    const privacyFile = fs.existsSync(distPrivacy) ? distPrivacy : pubPrivacy;
    fs.readFile(privacyFile, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Privacy policy not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
    return;
  }

  // Serve built frontend static files from dist/
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('RIVALS 3D WebSocket server is running. Build frontend with: npm run build');
    return;
  }

  const safePath = path.normalize(rawUrl).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback to index.html for unknown routes
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = filePath.includes(`${path.sep}assets${path.sep}`)
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    let body = data;
    if (
      GOOGLE_SITE_VERIFICATION &&
      path.basename(filePath) === 'index.html'
    ) {
      const html = data.toString('utf8');
      if (!/name=["']google-site-verification["']/i.test(html)) {
        const metaTag = `    <meta name="google-site-verification" content="${GOOGLE_SITE_VERIFICATION}" />\n`;
        body = Buffer.from(html.replace(/<\/head>/i, `${metaTag}  </head>`), 'utf8');
      }
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    res.end(body);
  });
});

const wss = new WebSocketServer({ noServer: true });

httpServer.on('upgrade', (req, socket, head) => {
  const pathname = (req.url || '/').split('?')[0];
  if (pathname === '/ws' || pathname === '/') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  } else {
    socket.destroy();
  }
});

/** @type {Map<string, Room>} */
const rooms = new Map();

function generateCode() {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function send(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room, payload, excludeSlot = -1) {
  for (const p of room.players) {
    if (p && p.slot !== excludeSlot) {
      send(p.ws, payload);
    }
  }
}

function activePlayers(room) {
  return room.players.filter(Boolean);
}

function humanPlayers(room) {
  return activePlayers(room).filter((p) => !p.isBot);
}

function serializePlayers(room) {
  return activePlayers(room).map((p) => ({
    slot: p.slot,
    name: p.name,
    team: p.team,
    score: p.score,
    deaths: p.deaths || 0,
    level: p.level || 1,
    provider: p.provider || 'ghost',
    accountId: p.accountId || null,
    playerCode: p.playerCode || '',
    isBot: Boolean(p.isBot),
    alive: p.alive,
    hp: p.hp,
    rematchReady: p.rematchReady,
  }));
}

function teamCount(room, team) {
  return activePlayers(room).filter((p) => p.team === team).length;
}

function serializeScores(room) {
  return room.players.map((p) => (p ? p.score : 0));
}

function serializeRoomList() {
  const list = [];
  for (const room of rooms.values()) {
    const humans = humanPlayers(room);
    if (humans.length === 0) continue;
    const players = activePlayers(room);
    const host = room.players[room.hostSlot] || humans[0];
    list.push({
      code: room.code,
      hostName: host ? host.name : 'HOST',
      mapId: room.mapId || 'arena',
      playerCount: players.length,
      botCount: players.length - humans.length,
      maxPlayers: MAX_PLAYERS,
      locked: Boolean(room.password),
      phase: room.phase,
    });
  }
  return list;
}

function broadcastRoomList() {
  const payload = { type: 'room_list', rooms: serializeRoomList() };
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      send(client, payload);
    }
  }
}

function canManageRoom(room, slot) {
  const p = room.players[slot];
  if (!p || p.isBot) return false;
  if (slot === room.hostSlot) return true;
  if (p.accountId && room.inviterAccountIds && room.inviterAccountIds.has(p.accountId)) {
    return true;
  }
  return false;
}

function serializeManagerSlots(room) {
  return activePlayers(room)
    .filter((p) => !p.isBot && canManageRoom(room, p.slot))
    .map((p) => p.slot);
}

function broadcastRoomUpdate(room) {
  broadcast(room, {
    type: 'room_update',
    code: room.code,
    hostSlot: room.hostSlot,
    managerSlots: serializeManagerSlots(room),
    mapId: room.mapId || 'arena',
    botDifficulty: room.botDifficulty || 'medium',
    locked: Boolean(room.password),
    maxPlayers: MAX_PLAYERS,
    targetRounds: ONLINE_TARGET_ROUNDS,
    teamScores: [room.teamScores[0], room.teamScores[1]],
    round: room.round,
    phase: room.phase,
    players: serializePlayers(room),
  });
}

function createRoomRecord(mapId, password = '') {
  const code = generateCode();
  const room = {
    code,
    mapId: cleanMapId(mapId),
    botDifficulty: 'medium',
    password,
    hostSlot: 0,
    teamScores: [0, 0],
    players: new Array(MAX_PLAYERS).fill(null),
    invitedAccountIds: new Set(),
    inviterAccountIds: new Set(),
    chatHistory: [],
    round: 1,
    phase: 'waiting',
    countdownTimer: null,
    nextRoundTimer: null,
  };
  rooms.set(code, room);
  return room;
}

function pickBotCallsign(room) {
  const used = new Set(activePlayers(room).map((p) => p.name));
  for (const cs of BOT_CALLSIGNS) {
    const candidate = `BOT ${cs}`;
    if (!used.has(candidate)) return candidate;
  }
  for (let i = 1; i <= 20; i++) {
    const candidate = `BOT ${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return 'BOT';
}

function addBotToTeam(room, team) {
  if (team !== 0 && team !== 1) return { ok: false, error: "Noto'g'ri jamoa" };
  if (teamCount(room, team) >= MAX_PER_TEAM) {
    return { ok: false, error: `Bu jamoa to'lgan (${MAX_PER_TEAM}/${MAX_PER_TEAM})!` };
  }
  const slot = room.players.findIndex((p) => p === null);
  if (slot === -1) {
    return { ok: false, error: `Xona to'lgan (${MAX_PLAYERS}/${MAX_PLAYERS})!` };
  }
  const spawnAlive = room.phase !== 'round_end';
  const diff = room.botDifficulty || 'medium';
  room.players[slot] = {
    ws: null,
    isBot: true,
    slot,
    team,
    name: pickBotCallsign(room),
    accountId: null,
    level: botLevelForDiff(diff),
    provider: 'bot',
    hp: spawnAlive ? MAX_HP : 0,
    alive: spawnAlive,
    score: 0,
    deaths: 0,
    headshots: 0,
    rematchReady: true,
  };
  return { ok: true, slot };
}

function removeBotFromTeam(room, team) {
  if (team !== 0 && team !== 1) return { ok: false, error: "Noto'g'ri jamoa" };
  let botSlot = -1;
  for (let i = MAX_PLAYERS - 1; i >= 0; i--) {
    const p = room.players[i];
    if (p && p.isBot && p.team === team) {
      botSlot = i;
      break;
    }
  }
  if (botSlot === -1) {
    return { ok: false, error: "Bu jamoada bot yo'q" };
  }
  room.players[botSlot] = null;

  const c0 = teamCount(room, 0);
  const c1 = teamCount(room, 1);
  if ((c0 === 0 || c1 === 0) && room.phase !== 'waiting') {
    clearTimers(room);
    room.phase = 'waiting';
    broadcast(room, {
      type: 'opponent_left',
      message: "Jamoada o'yinchi qolmadi. Bot yoki o'yinchi qo'shib qayta boshlang.",
    });
  } else if (room.phase === 'playing') {
    const fallback = activePlayers(room)[0];
    checkRoundEnd(room, fallback ? fallback.slot : room.hostSlot, botSlot, 'LEFT', false);
  }
  return { ok: true, slot: botSlot };
}

function clearTimers(room) {
  if (room.countdownTimer) {
    clearTimeout(room.countdownTimer);
    room.countdownTimer = null;
  }
  if (room.nextRoundTimer) {
    clearTimeout(room.nextRoundTimer);
    room.nextRoundTimer = null;
  }
}

function startRound(room) {
  clearTimers(room);
  room.phase = 'countdown';
  const aliveSlots = [];
  for (const p of room.players) {
    if (p) {
      p.hp = MAX_HP;
      p.alive = true;
      p.rematchReady = Boolean(p.isBot);
      aliveSlots.push(p.slot);
    }
  }

  broadcast(room, {
    type: 'round_start',
    round: room.round,
    scores: serializeScores(room),
    teamScores: [room.teamScores[0], room.teamScores[1]],
    targetRounds: ONLINE_TARGET_ROUNDS,
    aliveSlots,
    players: serializePlayers(room),
    countdownMs: 2600,
    mapId: room.mapId || 'arena',
    botDifficulty: room.botDifficulty || 'medium',
  });
  broadcastRoomList();

  room.countdownTimer = setTimeout(() => {
    if (room.phase === 'countdown') {
      room.phase = 'playing';
      broadcast(room, { type: 'fight' });
      broadcastRoomList();
    }
  }, 2600);
}

function checkRoundEnd(room, lastKillerSlot, lastVictimSlot, weapon, headshot) {
  if (room.phase !== 'playing') return;
  const players = activePlayers(room);
  const alive0 = players.filter((p) => p.team === 0 && p.alive);
  const alive1 = players.filter((p) => p.team === 1 && p.alive);
  if (alive0.length > 0 && alive1.length > 0) return;

  let winnerTeam = 0;
  if (alive0.length > 0 && alive1.length === 0) {
    winnerTeam = 0;
  } else if (alive1.length > 0 && alive0.length === 0) {
    winnerTeam = 1;
  } else {
    const killer = room.players[lastKillerSlot];
    winnerTeam = killer ? killer.team : 0;
  }

  room.teamScores[winnerTeam] += 1;
  const scores = serializeScores(room);
  const matchOver =
    room.teamScores[0] >= ONLINE_TARGET_ROUNDS || room.teamScores[1] >= ONLINE_TARGET_ROUNDS;

  room.phase = matchOver ? 'match_end' : 'round_end';

  broadcast(room, {
    type: 'round_end',
    winnerSlot: (winnerTeam === 0 ? alive0[0] : alive1[0])?.slot ?? lastKillerSlot,
    winnerTeam,
    loserSlot: lastVictimSlot,
    weapon: weapon || 'RIFLE',
    headshot: Boolean(headshot),
    scores,
    teamScores: [room.teamScores[0], room.teamScores[1]],
    targetRounds: ONLINE_TARGET_ROUNDS,
    matchOver,
    round: room.round,
  });
  broadcastRoomList();

  if (matchOver) {
    void awardOnlineMatchRewards(room, winnerTeam);
  } else {
    const delayMs = 2800;
    room.nextRoundTimer = setTimeout(() => {
      if (teamCount(room, 0) >= 1 && teamCount(room, 1) >= 1) {
        room.round += 1;
        startRound(room);
      } else {
        room.phase = 'waiting';
        broadcastRoomUpdate(room);
        broadcastRoomList();
      }
    }, delayMs);
  }
}

async function awardOnlineMatchRewards(room, winnerTeam) {
  const participants = activePlayers(room);
  let anyUpdated = false;
  for (const p of participants) {
    if (!p.accountId) continue;
    try {
      const calc = calculateOnlineMatchReward({
        kills: p.score || 0,
        headshots: p.headshots || 0,
        teamRoundsWon: room.teamScores[p.team] || 0,
        won: p.team === winnerTeam,
      });
      const result = await accountStore.applyMatchReward(p.accountId, calc);
      if (result) {
        p.level = result.account.level;
        if (p.ws) p.ws.accountLevel = result.account.level;
        send(p.ws, {
          type: 'match_reward',
          reward: result.reward,
          account: result.account,
        });
        anyUpdated = true;
      }
    } catch (err) {
      console.error('[RIVALS] Online reward save error:', err);
    }
  }
  if (anyUpdated) {
    broadcastRoomUpdate(room);
  }
}

function removeFromRoom(ws) {
  const code = ws.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  const slot = ws.slot;
  ws.roomCode = null;
  ws.slot = -1;
  if (!room) return;

  const leavingWasHost = slot === room.hostSlot;
  if (slot >= 0 && slot < MAX_PLAYERS) {
    room.players[slot] = null;
  }
  const remainingHumans = humanPlayers(room);

  // If the room creator/host leaves OR no humans remain, close the room immediately
  // and cleanly return every remaining player to the lobby (zero orphan rooms/bots)!
  if (leavingWasHost || remainingHumans.length === 0) {
    clearTimers(room);
    for (const p of remainingHumans) {
      if (p.ws) {
        p.ws.roomCode = null;
        p.ws.slot = -1;
        send(p.ws, {
          type: 'room_closed',
          message: "Xona yaratuvchisi chiqib ketdi — xona yopildi.",
        });
      }
    }
    room.players.fill(null);
    rooms.delete(code);
    broadcastRoomList();
    return;
  }

  const c0 = teamCount(room, 0);
  const c1 = teamCount(room, 1);
  if ((c0 === 0 || c1 === 0) && room.phase !== 'waiting') {
    clearTimers(room);
    room.phase = 'waiting';
    broadcast(room, {
      type: 'opponent_left',
      message: "Raqib jamoa chiqib ketdi. Yangi o'yinchilar kutilmoqda...",
    });
  } else if (room.phase === 'playing') {
    checkRoundEnd(room, remainingHumans[0].slot, slot, 'LEFT', false);
  }

  broadcastRoomUpdate(room);
  broadcastRoomList();
}

function joinRoom(ws, room, name) {
  let c0 = teamCount(room, 0);
  let c1 = teamCount(room, 1);
  let slot = room.players.findIndex((p) => p === null);

  // If room is full of bots, automatically free 1 bot slot so a human player/friend can join!
  if (slot === -1 || (c0 >= MAX_PER_TEAM && c1 >= MAX_PER_TEAM)) {
    const bots = activePlayers(room).filter((p) => p.isBot);
    if (bots.length === 0) {
      send(ws, { type: 'error', message: `Bu xona to'lgan! (3v3)` });
      return false;
    }
    const dropBot = bots[bots.length - 1];
    room.players[dropBot.slot] = null;
    slot = dropBot.slot;
    c0 = teamCount(room, 0);
    c1 = teamCount(room, 1);
  }

  let team = c0 <= c1 ? 0 : 1;
  if (team === 0 && c0 >= MAX_PER_TEAM) team = 1;
  if (team === 1 && c1 >= MAX_PER_TEAM) team = 0;

  const cleanName = sanitizeDisplayName(name || ws.accountName, `P${slot + 1}`);

  const joinAlive = room.phase === 'waiting' || room.phase === 'match_end';
  ws.roomCode = room.code;
  ws.slot = slot;
  room.players[slot] = {
    ws,
    isBot: false,
    slot,
    team,
    name: cleanName,
    accountId: ws.accountId || null,
    playerCode: ws.accountPlayerCode || '',
    level: ws.accountLevel || 1,
    provider: ws.accountProvider || 'ghost',
    hp: joinAlive ? MAX_HP : 0,
    alive: joinAlive,
    score: 0,
    deaths: 0,
    headshots: 0,
    rematchReady: false,
  };

  send(ws, {
    type: 'room_joined',
    code: room.code,
    slot,
    hostSlot: room.hostSlot,
    managerSlots: serializeManagerSlots(room),
    name: cleanName,
    mapId: room.mapId || 'arena',
    botDifficulty: room.botDifficulty || 'medium',
    locked: Boolean(room.password),
    maxPlayers: MAX_PLAYERS,
    targetRounds: ONLINE_TARGET_ROUNDS,
    teamScores: [room.teamScores[0], room.teamScores[1]],
    round: room.round,
    phase: room.phase,
    players: serializePlayers(room),
    chatHistory: (room.chatHistory || []).slice(-40),
  });

  broadcastRoomUpdate(room);
  broadcastRoomList();
  return true;
}

wss.on('connection', (ws) => {
  ws.roomCode = null;
  ws.slot = -1;
  ws.accountId = null;
  ws.accountName = null;
  ws.accountPlayerCode = '';
  ws.accountLevel = 1;
  ws.accountProvider = 'ghost';
  ws.activity = 'lobby';
  ws.authPromise = Promise.resolve();
  // Send live room list immediately on connect
  send(ws, { type: 'room_list', rooms: serializeRoomList() });

  const authenticateSocket = (token) => {
    const clean = typeof token === 'string' ? token.trim() : '';
    const p = accountStore
      .getByToken(clean)
      .then((record) => {
        if (!record) {
          unregisterAccountSocket(ws);
          ws.accountId = null;
          ws.accountName = null;
          ws.accountPlayerCode = '';
          ws.accountLevel = 1;
          ws.accountProvider = 'ghost';
          return null;
        }
        const acc = serializeAccount(record);
        registerAccountSocket(ws, acc.id);
        ws.accountId = acc.id;
        ws.accountName = acc.name;
        ws.accountPlayerCode = acc.playerCode || '';
        ws.accountLevel = acc.level;
        ws.accountProvider = acc.provider;
        if (ws.roomCode) {
          const room = rooms.get(ws.roomCode);
          const pl = room?.players?.[ws.slot];
          if (pl) {
            pl.accountId = acc.id;
            pl.name = acc.name;
            pl.playerCode = acc.playerCode || '';
            pl.level = acc.level;
            pl.provider = acc.provider;
            broadcastRoomUpdate(room);
          }
        }
        return acc;
      })
      .catch(() => null);
    ws.authPromise = p;
    return p;
  };

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      send(ws, { type: 'pong', t: msg.t });
      return;
    }

    if (msg.type === 'auth') {
      void authenticateSocket(msg.token).then((acc) => {
        if (acc) send(ws, { type: 'auth_ok', account: acc });
        else send(ws, { type: 'auth_error' });
      });
      return;
    }

    if (msg.type === 'presence_status') {
      ws.activity = cleanActivity(msg.activity);
      return;
    }

    if (msg.type === 'list_rooms') {
      send(ws, { type: 'room_list', rooms: serializeRoomList() });
      return;
    }

    if (msg.type === 'create_room') {
      const isPrivate = Boolean(msg.isPrivate);
      const pw = isPrivate ? cleanPassword(msg.password) : '';
      if (isPrivate && pw.length === 0) {
        send(ws, { type: 'error', message: "Parol 1–4 ta harf yoki raqamdan iborat bo'lsin!" });
        return;
      }

      const ready = typeof msg.token === 'string' && msg.token ? authenticateSocket(msg.token) : ws.authPromise;
      void Promise.resolve(ready).then(() => {
        if (ws.readyState !== 1) return;
        removeFromRoom(ws);
        const room = createRoomRecord(msg.mapId, pw);
        joinRoom(ws, room, msg.name);
      });
      return;
    }

    if (msg.type === 'join_room') {
      const code = String(msg.code || '').trim().toUpperCase();
      const ready = typeof msg.token === 'string' && msg.token ? authenticateSocket(msg.token) : ws.authPromise;
      void Promise.resolve(ready).then(() => {
        if (ws.readyState !== 1) return;
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'error', message: `Xona topilmadi: ${code}` });
          return;
        }
        const humanCount = humanPlayers(room).length;
        if (humanCount >= MAX_PLAYERS) {
          send(ws, { type: 'error', message: `Bu xona to'lgan! (${MAX_PLAYERS}/${MAX_PLAYERS})` });
          return;
        }
        const isInvited = Boolean(ws.accountId && room.invitedAccountIds?.has(ws.accountId));
        if (room.password && !isInvited) {
          const entered = cleanPassword(msg.password);
          if (entered !== room.password) {
            send(ws, {
              type: 'error',
              code: 'BAD_PASSWORD',
              roomCode: room.code,
              message: entered ? "Parol noto'g'ri!" : 'Bu xona parollangan. Parolni kiriting!',
            });
            return;
          }
        }
        removeFromRoom(ws);
        joinRoom(ws, room, msg.name);
      });
      return;
    }

    if (msg.type === 'quick_match') {
      const ready = typeof msg.token === 'string' && msg.token ? authenticateSocket(msg.token) : ws.authPromise;
      void Promise.resolve(ready).then(() => {
        if (ws.readyState !== 1) return;
        removeFromRoom(ws);
        let openRoom = null;
        for (const r of rooms.values()) {
          const count = humanPlayers(r).length;
          if (!r.password && count < MAX_PLAYERS && r.phase === 'waiting') {
            openRoom = r;
            break;
          }
        }
        if (!openRoom) {
          openRoom = createRoomRecord(msg.mapId, '');
        }
        joinRoom(ws, openRoom, msg.name);
      });
      return;
    }

    if (msg.type === 'invite_friend') {
      const targetAccountId = typeof msg.targetAccountId === 'string' ? msg.targetAccountId.trim() : '';
      const ready = typeof msg.token === 'string' && msg.token ? authenticateSocket(msg.token) : ws.authPromise;
      void Promise.resolve(ready).then(async () => {
        if (ws.readyState !== 1) return;
        if (!ws.accountId) {
          send(ws, { type: 'error', message: 'Avval akkauntga kiring!' });
          return;
        }
        if (!targetAccountId || targetAccountId === ws.accountId) {
          send(ws, { type: 'error', message: "Do'st topilmadi!" });
          return;
        }
        const rl = checkSlidingLimit(
          invitePairCooldowns,
          inviteBurstLog,
          ws.accountId,
          targetAccountId,
          INVITE_PAIR_COOLDOWN_MS,
          INVITE_BURST_MAX,
          INVITE_BURST_WINDOW_MS
        );
        if (!rl.ok) {
          send(ws, {
            type: 'error',
            code: 'RATE_LIMITED',
            scope: 'invite',
            targetAccountId,
            retryAfterSec: rl.retryAfterSec,
            message: `So'rovni juda tez yuboryapsiz! ${rl.retryAfterSec} soniyadan keyin qayta urinib ko'ring.`,
          });
          return;
        }
        const friendsOk = await accountStore.areFriends(ws.accountId, targetAccountId);
        if (!friendsOk) {
          send(ws, { type: 'error', message: "Avval bu o'yinchi bilan do'stlashing!" });
          return;
        }
        const presence = getAccountPresence(targetAccountId);
        if (!presence.online) {
          send(ws, { type: 'error', message: "Bu do'stingiz hozir oflayn." });
          return;
        }

        let room = ws.roomCode ? rooms.get(ws.roomCode) : null;
        if (!room) {
          room = createRoomRecord(msg.mapId, '');
          joinRoom(ws, room, ws.accountName || msg.name);
        }
        if (humanPlayers(room).length >= MAX_PLAYERS) {
          send(ws, { type: 'error', message: "Xona to'lgan (6/6)!" });
          return;
        }

        const alreadyManager = ws.slot !== null && canManageRoom(room, ws.slot);
        if (ws.accountId) {
          room.inviterAccountIds.add(ws.accountId);
        }
        room.invitedAccountIds.add(targetAccountId);
        if (!alreadyManager) {
          broadcastRoomUpdate(room);
        }
        const requestId = `inv_${crypto.randomBytes(6).toString('hex')}`;
        const delivered = sendToAccount(targetAccountId, {
          type: 'lobby_invite',
          requestId,
          roomCode: room.code,
          mapId: room.mapId || 'arena',
          hostName: ws.accountName || 'DOST',
          hostAccountId: ws.accountId,
          hostPlayerCode: ws.accountPlayerCode || '',
          hostLevel: ws.accountLevel || 1,
          locked: Boolean(room.password),
          playerCount: activePlayers(room).length,
          maxPlayers: MAX_PLAYERS,
          promptText: "Men bilan o'ynaysizmi?",
          targetInGame: presence.inGame,
        });
        if (!delivered) {
          send(ws, { type: 'error', message: "Do'stingizga chaqiruv yetib bormadi." });
          return;
        }
        recordSlidingEvent(
          invitePairCooldowns,
          inviteBurstLog,
          ws.accountId,
          targetAccountId,
          INVITE_BURST_WINDOW_MS
        );
        send(ws, {
          type: 'invite_sent',
          targetAccountId,
          roomCode: room.code,
          targetInGame: presence.inGame,
          cooldownSec: Math.ceil(INVITE_PAIR_COOLDOWN_MS / 1000),
        });
      });
      return;
    }

    if (msg.type === 'play_request_reply' || msg.type === 'decline_invite') {
      const hostAccountId = typeof msg.hostAccountId === 'string' ? msg.hostAccountId.trim() : '';
      const roomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
      const reply = msg.type === 'play_request_reply' && msg.reply === 'wait' ? 'wait' : 'decline';
      const replyText = reply === 'wait' ? 'Ha, kutib turing' : "Yo'q, hozir emas";
      if (hostAccountId) {
        sendToAccount(hostAccountId, {
          type: 'invite_reply',
          fromAccountId: ws.accountId || '',
          fromName: ws.accountName || "Do'stingiz",
          roomCode,
          reply,
          replyText,
        });
      }
      return;
    }

    if (msg.type === 'dm_chat') {
      const targetAccountId = typeof msg.targetAccountId === 'string' ? msg.targetAccountId.trim() : '';
      const ready = typeof msg.token === 'string' && msg.token ? authenticateSocket(msg.token) : ws.authPromise;
      void Promise.resolve(ready).then(async () => {
        if (ws.readyState !== 1) return;
        if (!ws.accountId) {
          send(ws, { type: 'error', message: 'Chat uchun akkauntga kiring!' });
          return;
        }
        const rl = checkChatRateLimit(ws.accountId);
        if (!rl.ok) {
          send(ws, {
            type: 'error',
            code: 'CHAT_RATE_LIMITED',
            retryAfterSec: rl.retryAfterSec,
            message: `Xabarlarni juda tez yuboryapsiz! ${rl.retryAfterSec} soniya kuting.`,
          });
          return;
        }
        try {
          const saved = await accountStore.saveDirectMessage(ws.accountId, targetAccountId, msg.body);
          const payload = { type: 'dm_message', message: saved };
          sendToAccount(ws.accountId, payload);
          sendToAccount(targetAccountId, payload);
        } catch (err) {
          send(ws, { type: 'error', message: err?.message || "Xabar yuborib bo'lmadi" });
        }
      });
      return;
    }

    if (msg.type === 'leave_room') {
      removeFromRoom(ws);
      return;
    }

    const code = ws.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const slot = ws.slot;

    if (msg.type === 'room_chat') {
      const sender = room.players[slot];
      if (!sender) return;
      const rl = checkChatRateLimit(ws.accountId || `slot:${code}:${slot}`);
      if (!rl.ok) {
        send(ws, {
          type: 'error',
          code: 'CHAT_RATE_LIMITED',
          retryAfterSec: rl.retryAfterSec,
          message: `Xabarlarni juda tez yuboryapsiz! ${rl.retryAfterSec} soniya kuting.`,
        });
        return;
      }
      const body = sanitizeChatBody(msg.body);
      if (!body) return;
      const chatMsg = {
        id: `rc_${crypto.randomBytes(6).toString('hex')}`,
        slot,
        senderName: sender.name,
        team: sender.team,
        body,
        createdAt: new Date().toISOString(),
      };
      if (!Array.isArray(room.chatHistory)) room.chatHistory = [];
      room.chatHistory.push(chatMsg);
      if (room.chatHistory.length > 40) room.chatHistory.shift();
      broadcast(room, { type: 'room_chat_msg', message: chatMsg });
      return;
    }

    // Room creator (host) or a player who invited a friend can configure room settings!
    if (msg.type === 'set_map') {
      if (!canManageRoom(room, slot) || (room.phase !== 'waiting' && room.phase !== 'match_end')) {
        return;
      }
      room.mapId = cleanMapId(msg.mapId);
      broadcast(room, { type: 'map_changed', mapId: room.mapId });
      broadcastRoomList();
      return;
    }

    if (msg.type === 'switch_team' && (room.phase === 'waiting' || room.phase === 'match_end')) {
      const me = room.players[slot];
      if (!me) return;
      const targetTeam = me.team === 0 ? 1 : 0;
      if (teamCount(room, targetTeam) >= MAX_PER_TEAM) {
        send(ws, { type: 'error', message: "Bu jamoa to'lgan (3/3)!" });
        return;
      }
      me.team = targetTeam;
      broadcastRoomUpdate(room);
      return;
    }

    // Room creator (host) or friend inviter can add/remove 1 bot per team (0..MAX_PER_TEAM) in lobby OR mid-match!
    if (msg.type === 'add_bot') {
      if (!canManageRoom(room, slot)) {
        send(ws, { type: 'error', message: "Faqat xona yaratuvchisi yoki do'stini taklif qilgan o'yinchi bot qo'sha oladi." });
        return;
      }
      const team = msg.team === 1 ? 1 : 0;
      const res = addBotToTeam(room, team);
      if (!res.ok) {
        send(ws, { type: 'error', message: res.error });
        return;
      }
      broadcastRoomUpdate(room);
      broadcastRoomList();
      return;
    }

    if (msg.type === 'remove_bot') {
      if (!canManageRoom(room, slot)) {
        send(ws, { type: 'error', message: "Faqat xona yaratuvchisi yoki do'stini taklif qilgan o'yinchi bot chiqara oladi." });
        return;
      }
      const team = msg.team === 1 ? 1 : 0;
      const res = removeBotFromTeam(room, team);
      if (!res.ok) {
        send(ws, { type: 'error', message: res.error });
        return;
      }
      broadcastRoomUpdate(room);
      broadcastRoomList();
      return;
    }

    if (msg.type === 'set_bot_difficulty') {
      if (!canManageRoom(room, slot)) {
        send(ws, { type: 'error', message: "Faqat xona yaratuvchisi yoki do'stini taklif qilgan o'yinchi bot darajasini o'zgartira oladi." });
        return;
      }
      const diff = cleanBotDiff(msg.difficulty);
      room.botDifficulty = diff;
      const lvl = botLevelForDiff(diff);
      for (const p of room.players) {
        if (p && p.isBot) p.level = lvl;
      }
      broadcastRoomUpdate(room);
      return;
    }

    if (msg.type === 'bot_state') {
      if (slot !== room.hostSlot || room.phase !== 'playing') return;
      if (Number.isInteger(msg.round) && msg.round !== room.round) return;
      const botSlot = Number.isInteger(msg.slot) ? msg.slot : -1;
      const bot = room.players[botSlot];
      if (!bot || !bot.isBot || !bot.alive) return;
      broadcast(room, {
        type: 'opp_state',
        slot: botSlot,
        round: room.round,
        x: msg.x,
        y: msg.y,
        z: msg.z,
        yaw: msg.yaw,
        pitch: msg.pitch,
        weapon: msg.weapon || 'rifle',
        crouch: Boolean(msg.crouch),
        grounded: Boolean(msg.grounded),
      }, room.hostSlot);
      return;
    }

    if (msg.type === 'bot_shot') {
      if (slot !== room.hostSlot || room.phase !== 'playing') return;
      const botSlot = Number.isInteger(msg.slot) ? msg.slot : -1;
      const bot = room.players[botSlot];
      if (!bot || !bot.isBot || !bot.alive) return;
      broadcast(room, {
        type: 'opp_shot',
        slot: botSlot,
        from: msg.from,
        to: msg.to,
        color: msg.color,
        thickness: msg.thickness,
        life: msg.life,
        weapon: msg.weapon || 'rifle',
      }, room.hostSlot);
      return;
    }

    if (msg.type === 'bot_hit' && room.phase === 'playing') {
      if (slot !== room.hostSlot) return;
      const botSlot = Number.isInteger(msg.attackerSlot) ? msg.attackerSlot : -1;
      const targetSlot = Number.isInteger(msg.targetSlot) ? msg.targetSlot : -1;
      const attacker = room.players[botSlot];
      const victim = room.players[targetSlot];
      if (!attacker || !attacker.isBot || !attacker.alive) return;
      if (!victim || !victim.alive || victim.hp <= 0 || victim.team === attacker.team) return;

      const dmg = Math.max(0, Math.min(60, Math.round(Number(msg.damage) || 0)));
      if (dmg <= 0) return;

      victim.hp = Math.max(0, victim.hp - dmg);
      if (msg.headshot) {
        attacker.headshots = (attacker.headshots || 0) + 1;
      }
      const killed = victim.hp <= 0;
      if (killed) {
        attacker.score += 1;
        victim.deaths = (victim.deaths || 0) + 1;
      }

      if (victim.ws) {
        send(victim.ws, {
          type: 'you_hit',
          damage: dmg,
          hp: victim.hp,
          headshot: Boolean(msg.headshot),
          weapon: msg.weapon || 'RIFLE',
          fromSlot: botSlot,
          fromPos: msg.fromPos,
        });
      }

      broadcast(room, { type: 'opp_hp', slot: targetSlot, hp: victim.hp });

      if (killed) {
        victim.alive = false;
        broadcast(room, {
          type: 'player_killed',
          killerSlot: botSlot,
          victimSlot: targetSlot,
          weapon: msg.weapon || 'RIFLE',
          headshot: Boolean(msg.headshot),
          players: serializePlayers(room),
        });
        checkRoundEnd(room, botSlot, targetSlot, msg.weapon || 'RIFLE', msg.headshot);
      }
      return;
    }

    if (msg.type === 'start_match' && room.phase === 'waiting') {
      if (!canManageRoom(room, slot)) return;
      if (teamCount(room, 0) < 1 || teamCount(room, 1) < 1) {
        send(ws, { type: 'error', message: "Har bir jamoada kamida 1 ta o'yinchi bo'lishi kerak!" });
        return;
      }
      room.round = 1;
      room.teamScores = [0, 0];
      for (const p of room.players) {
        if (p) {
          p.score = 0;
          p.deaths = 0;
          p.headshots = 0;
        }
      }
      startRound(room);
      return;
    }

    if (msg.type === 'state') {
      // Only relay movement while round is actively playing and player is alive,
      // and reject stale packets from previous rounds so players never visibly fly during respawn!
      const sender = room.players[slot];
      if (room.phase !== 'playing' || !sender || !sender.alive) return;
      if (Number.isInteger(msg.round) && msg.round !== room.round) return;
      broadcast(room, {
        type: 'opp_state',
        slot,
        round: room.round,
        x: msg.x,
        y: msg.y,
        z: msg.z,
        yaw: msg.yaw,
        pitch: msg.pitch,
        weapon: msg.weapon,
        crouch: Boolean(msg.crouch),
        grounded: Boolean(msg.grounded),
      }, slot);
      return;
    }

    if (msg.type === 'shot') {
      broadcast(room, {
        type: 'opp_shot',
        slot,
        from: msg.from,
        to: msg.to,
        color: msg.color,
        thickness: msg.thickness,
        life: msg.life,
        weapon: msg.weapon,
      }, slot);
      return;
    }

    if (msg.type === 'grenade_throw') {
      broadcast(room, {
        type: 'opp_grenade',
        slot,
        pos: msg.pos,
        vel: msg.vel,
      }, slot);
      return;
    }

    if (msg.type === 'hit' && room.phase === 'playing') {
      const attacker = room.players[slot];
      if (!attacker || !attacker.alive) return;

      let targetSlot = Number.isInteger(msg.targetSlot) ? msg.targetSlot : -1;
      if (targetSlot < 0 || targetSlot >= MAX_PLAYERS || targetSlot === slot) {
        const fallback = activePlayers(room).find((p) => p.slot !== slot && p.team !== attacker.team && p.alive);
        if (!fallback) return;
        targetSlot = fallback.slot;
      }
      const victim = room.players[targetSlot];
      // No friendly fire in 3v3 team mode!
      if (!victim || !victim.alive || victim.hp <= 0 || victim.team === attacker.team) return;

      const dmg = Math.max(0, Math.min(180, Math.round(Number(msg.damage) || 0)));
      if (dmg <= 0) return;

      victim.hp = Math.max(0, victim.hp - dmg);
      if (msg.headshot) {
        attacker.headshots = (attacker.headshots || 0) + 1;
      }
      const killed = victim.hp <= 0;
      if (killed) {
        attacker.score += 1;
        victim.deaths = (victim.deaths || 0) + 1;
      }

      send(victim.ws, {
        type: 'you_hit',
        damage: dmg,
        hp: victim.hp,
        headshot: Boolean(msg.headshot),
        weapon: msg.weapon || 'RIFLE',
        fromSlot: slot,
        fromPos: msg.fromPos,
      });

      broadcast(room, { type: 'opp_hp', slot: targetSlot, hp: victim.hp });

      if (killed) {
        victim.alive = false;
        broadcast(room, {
          type: 'player_killed',
          killerSlot: slot,
          victimSlot: targetSlot,
          weapon: msg.weapon || 'RIFLE',
          headshot: Boolean(msg.headshot),
          players: serializePlayers(room),
        });
        checkRoundEnd(room, slot, targetSlot, msg.weapon || 'RIFLE', msg.headshot);
      }
      return;
    }

    if (msg.type === 'self_damage' && room.phase === 'playing') {
      const self = room.players[slot];
      if (!self || !self.alive || self.hp <= 0) return;
      const dmg = Math.max(0, Math.min(120, Math.round(Number(msg.damage) || 0)));
      self.hp = Math.max(0, self.hp - dmg);
      send(self.ws, {
        type: 'you_hit',
        damage: dmg,
        hp: self.hp,
        headshot: false,
        weapon: 'GRENADE',
        fromSlot: slot,
        fromPos: null,
      });
      broadcast(room, { type: 'opp_hp', slot, hp: self.hp });
      if (self.hp <= 0) {
        self.alive = false;
        self.deaths = (self.deaths || 0) + 1;
        broadcast(room, {
          type: 'player_killed',
          killerSlot: slot,
          victimSlot: slot,
          weapon: 'GRENADE',
          headshot: false,
          players: serializePlayers(room),
        });
        checkRoundEnd(room, slot, slot, 'GRENADE', false);
      }
      return;
    }

    if (msg.type === 'rematch' && room.phase === 'match_end') {
      const self = room.players[slot];
      if (!self) return;
      self.rematchReady = true;
      const players = activePlayers(room);
      const readyCount = players.filter((p) => p.rematchReady).length;
      if (teamCount(room, 0) >= 1 && teamCount(room, 1) >= 1 && readyCount === players.length) {
        room.round = 1;
        room.teamScores = [0, 0];
        for (const p of players) {
          p.score = 0;
          p.deaths = 0;
          p.headshots = 0;
        }
        startRound(room);
      } else {
        broadcastRoomUpdate(room);
      }
    }
  });

  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('close', () => {
    unregisterAccountSocket(ws);
    removeFromRoom(ws);
  });
});

// Keep idle WebSocket connections alive on free cloud proxies
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

wss.on('close', () => clearInterval(heartbeat));

let shuttingDown = false;
async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[RIVALS] ${signal} qabul qilindi — ma'lumotlar saqlanib server to'xtatilmoqda...`);
  keepAlive.stop();
  clearInterval(heartbeat);

  const forceExit = setTimeout(() => {
    console.warn('[RIVALS] Shutdown timeout, majburiy chiqish');
    process.exit(0);
  }, 8000);
  if (typeof forceExit.unref === 'function') forceExit.unref();

  for (const ws of wss.clients) {
    try {
      ws.close(1001, 'Server restarting');
    } catch {
      // Ignore
    }
  }
  await new Promise((resolve) => wss.close(() => resolve()));
  await new Promise((resolve) => httpServer.close(() => resolve()));
  await accountStore.close();
  clearTimeout(forceExit);
  console.log('[RIVALS] Server xavfsiz to‘xtatildi.');
  process.exit(0);
}

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT');
});

async function startServer() {
  await accountStore.init();
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[RIVALS] Server running on http://0.0.0.0:${PORT} (WS at /ws, Google Auth: ${GOOGLE_CLIENT_ID ? 'ON' : 'NOT CONFIGURED'}, Storage: ${accountStore.mode}, Persistent: ${accountStore.isPersistent()})`
    );
    keepAlive.start();
  });
}

startServer().catch((err) => {
  console.error('[RIVALS] Fatal server startup error:', err);
  process.exit(1);
});
