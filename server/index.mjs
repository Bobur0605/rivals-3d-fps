import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { AccountStore, serializeAccount } from './accountStore.mjs';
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
const cleanMapId = (id) => (VALID_MAPS.includes(id) ? id : 'arena');
const cleanPassword = (raw) =>
  String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);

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

function serializePlayers(room) {
  return activePlayers(room).map((p) => ({
    slot: p.slot,
    name: p.name,
    team: p.team,
    score: p.score,
    deaths: p.deaths || 0,
    level: p.level || 1,
    provider: p.provider || 'ghost',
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
    const players = activePlayers(room);
    if (players.length === 0) continue;
    const host = room.players[room.hostSlot] || players[0];
    list.push({
      code: room.code,
      hostName: host ? host.name : 'HOST',
      mapId: room.mapId || 'arena',
      playerCount: players.length,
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

function broadcastRoomUpdate(room) {
  broadcast(room, {
    type: 'room_update',
    code: room.code,
    hostSlot: room.hostSlot,
    mapId: room.mapId || 'arena',
    locked: Boolean(room.password),
    maxPlayers: MAX_PLAYERS,
    targetRounds: ONLINE_TARGET_ROUNDS,
    teamScores: [room.teamScores[0], room.teamScores[1]],
    round: room.round,
    phase: room.phase,
    players: serializePlayers(room),
  });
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
      p.rematchReady = false;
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
  ws.roomCode = null;
  if (!room) return;

  const slot = ws.slot;
  room.players[slot] = null;
  const remaining = activePlayers(room);

  if (remaining.length === 0) {
    clearTimers(room);
    rooms.delete(code);
    broadcastRoomList();
    return;
  }

  // Transfer host to lowest active slot if host left
  if (room.hostSlot === slot) {
    room.hostSlot = remaining[0].slot;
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
    checkRoundEnd(room, remaining[0].slot, slot, 'LEFT', false);
  }

  broadcastRoomUpdate(room);
  broadcastRoomList();
}

function joinRoom(ws, room, name) {
  const c0 = teamCount(room, 0);
  const c1 = teamCount(room, 1);
  const slot = room.players.findIndex((p) => p === null);
  if (slot === -1 || (c0 >= MAX_PER_TEAM && c1 >= MAX_PER_TEAM)) {
    send(ws, { type: 'error', message: `Bu xona to'lgan! (3v3)` });
    return false;
  }
  const team = c0 <= c1 ? 0 : 1;

  const cleanName = String(name || ws.accountName || `O'YINCHI ${slot + 1}`)
    .trim()
    .slice(0, 16) || `O'YINCHI ${slot + 1}`;

  const joinAlive = room.phase === 'waiting' || room.phase === 'match_end';
  ws.roomCode = room.code;
  ws.slot = slot;
  room.players[slot] = {
    ws,
    slot,
    team,
    name: cleanName,
    accountId: ws.accountId || null,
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
    name: cleanName,
    mapId: room.mapId || 'arena',
    locked: Boolean(room.password),
    maxPlayers: MAX_PLAYERS,
    targetRounds: ONLINE_TARGET_ROUNDS,
    teamScores: [room.teamScores[0], room.teamScores[1]],
    round: room.round,
    phase: room.phase,
    players: serializePlayers(room),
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
  ws.accountLevel = 1;
  ws.accountProvider = 'ghost';
  ws.authPromise = Promise.resolve();
  // Send live room list immediately on connect
  send(ws, { type: 'room_list', rooms: serializeRoomList() });

  const authenticateSocket = (token) => {
    const clean = typeof token === 'string' ? token.trim() : '';
    const p = accountStore
      .getByToken(clean)
      .then((record) => {
        if (!record) {
          ws.accountId = null;
          ws.accountName = null;
          ws.accountLevel = 1;
          ws.accountProvider = 'ghost';
          return null;
        }
        const acc = serializeAccount(record);
        ws.accountId = acc.id;
        ws.accountName = acc.name;
        ws.accountLevel = acc.level;
        ws.accountProvider = acc.provider;
        if (ws.roomCode) {
          const room = rooms.get(ws.roomCode);
          const pl = room?.players?.[ws.slot];
          if (pl) {
            pl.accountId = acc.id;
            pl.name = acc.name;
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
        const code = generateCode();
        const room = {
          code,
          mapId: cleanMapId(msg.mapId),
          password: pw,
          hostSlot: 0,
          teamScores: [0, 0],
          players: new Array(MAX_PLAYERS).fill(null),
          round: 1,
          phase: 'waiting',
          countdownTimer: null,
          nextRoundTimer: null,
        };
        rooms.set(code, room);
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
        if (activePlayers(room).length >= MAX_PLAYERS) {
          send(ws, { type: 'error', message: `Bu xona to'lgan! (${MAX_PLAYERS}/${MAX_PLAYERS})` });
          return;
        }
        if (room.password) {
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
          const count = activePlayers(r).length;
          if (!r.password && count < MAX_PLAYERS && r.phase === 'waiting') {
            openRoom = r;
            break;
          }
        }
        if (!openRoom) {
          const code = generateCode();
          openRoom = {
            code,
            mapId: cleanMapId(msg.mapId),
            password: '',
            hostSlot: 0,
            teamScores: [0, 0],
            players: new Array(MAX_PLAYERS).fill(null),
            round: 1,
            phase: 'waiting',
            countdownTimer: null,
            nextRoundTimer: null,
          };
          rooms.set(code, openRoom);
        }
        joinRoom(ws, openRoom, msg.name);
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

    // Host ONLY can change map, and ONLY before match starts or after match ends!
    if (msg.type === 'set_map') {
      if (slot !== room.hostSlot || (room.phase !== 'waiting' && room.phase !== 'match_end')) {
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

    if (msg.type === 'start_match' && room.phase === 'waiting') {
      if (slot !== room.hostSlot) return;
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
