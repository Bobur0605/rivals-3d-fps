import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');

const PORT = Number(process.env.PORT || 3001);
const TARGET_ROUNDS = 5;
const MAX_HP = 100;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VALID_MAPS = ['arena', 'docks', 'crossroads', 'big_arena', 'sky_citadel', 'neon_bazaar'];
const cleanMapId = (id) => (VALID_MAPS.includes(id) ? id : 'arena');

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

const httpServer = http.createServer((req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];

  // Health check endpoint for hosting providers (Render / Railway)
  if (rawUrl === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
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
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    res.end(data);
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
  for (const p of room.players) {
    if (p) {
      p.hp = MAX_HP;
      p.rematchReady = false;
    }
  }

  broadcast(room, {
    type: 'round_start',
    round: room.round,
    scores: [room.players[0]?.score ?? 0, room.players[1]?.score ?? 0],
    countdownMs: 2600,
    mapId: room.mapId || 'arena',
  });

  room.countdownTimer = setTimeout(() => {
    if (room.phase === 'countdown') {
      room.phase = 'playing';
      broadcast(room, { type: 'fight' });
    }
  }, 2600);
}

function handleKill(room, killerSlot, victimSlot, weapon, headshot) {
  if (room.phase !== 'playing') return;
  const killer = room.players[killerSlot];
  const victim = room.players[victimSlot];
  if (!killer || !victim) return;

  killer.score += 1;
  const scores = [room.players[0]?.score ?? 0, room.players[1]?.score ?? 0];
  const matchOver = killer.score >= TARGET_ROUNDS;

  room.phase = matchOver ? 'match_end' : 'round_end';

  broadcast(room, {
    type: 'round_end',
    winnerSlot: killerSlot,
    loserSlot: victimSlot,
    weapon: weapon || 'RIFLE',
    headshot: Boolean(headshot),
    scores,
    matchOver,
    round: room.round,
  });

  if (!matchOver) {
    const delayMs = 2800;
    room.nextRoundTimer = setTimeout(() => {
      if (room.players[0] && room.players[1]) {
        room.round += 1;
        startRound(room);
      }
    }, delayMs);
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
  clearTimers(room);

  const other = room.players[1 - slot];
  if (other) {
    room.phase = 'waiting';
    send(other.ws, {
      type: 'opponent_left',
      message: 'Raqib xonadan chiqdi',
    });
  }

  if (!room.players[0] && !room.players[1]) {
    rooms.delete(code);
  }
}

function joinRoom(ws, room, name) {
  const slot = room.players[0] === null ? 0 : room.players[1] === null ? 1 : -1;
  if (slot === -1) {
    send(ws, { type: 'error', message: "Xona to'lgan!" });
    return false;
  }

  const cleanName = String(name || `O'YINCHI ${slot + 1}`)
    .trim()
    .slice(0, 14) || `O'YINCHI ${slot + 1}`;

  ws.roomCode = room.code;
  ws.slot = slot;
  room.players[slot] = {
    ws,
    slot,
    name: cleanName,
    hp: MAX_HP,
    score: 0,
    rematchReady: false,
  };

  send(ws, {
    type: 'room_joined',
    code: room.code,
    slot,
    name: cleanName,
    mapId: room.mapId || 'arena',
  });

  // Notify both players if room is now full
  if (room.players[0] && room.players[1]) {
    room.round = 1;
    room.players[0].score = 0;
    room.players[1].score = 0;

    broadcast(room, {
      type: 'match_ready',
      code: room.code,
      names: [room.players[0].name, room.players[1].name],
      mapId: room.mapId || 'arena',
    });

    setTimeout(() => {
      if (room.players[0] && room.players[1]) {
        startRound(room);
      }
    }, 350);
  }

  return true;
}

wss.on('connection', (ws) => {
  ws.roomCode = null;
  ws.slot = -1;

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

    if (msg.type === 'create_room') {
      removeFromRoom(ws);
      const code = generateCode();
      const room = {
        code,
        mapId: cleanMapId(msg.mapId),
        players: [null, null],
        round: 1,
        phase: 'waiting',
        countdownTimer: null,
        nextRoundTimer: null,
      };
      rooms.set(code, room);
      joinRoom(ws, room, msg.name);
      return;
    }

    if (msg.type === 'join_room') {
      const code = String(msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        send(ws, { type: 'error', message: `Xona topilmadi: ${code}` });
        return;
      }
      if (room.players[0] && room.players[1]) {
        send(ws, { type: 'error', message: "Bu xona to'lgan!" });
        return;
      }
      removeFromRoom(ws);
      joinRoom(ws, room, msg.name);
      return;
    }

    if (msg.type === 'quick_match') {
      removeFromRoom(ws);
      let openRoom = null;
      for (const r of rooms.values()) {
        const count = (r.players[0] ? 1 : 0) + (r.players[1] ? 1 : 0);
        if (count === 1 && r.phase === 'waiting') {
          openRoom = r;
          break;
        }
      }
      if (!openRoom) {
        const code = generateCode();
        openRoom = {
          code,
          mapId: cleanMapId(msg.mapId),
          players: [null, null],
          round: 1,
          phase: 'waiting',
          countdownTimer: null,
          nextRoundTimer: null,
        };
        rooms.set(code, openRoom);
      }
      joinRoom(ws, openRoom, msg.name);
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

    if (msg.type === 'set_map' && room.phase !== 'playing') {
      room.mapId = cleanMapId(msg.mapId);
      broadcast(room, { type: 'map_changed', mapId: room.mapId });
      return;
    }

    if (msg.type === 'state') {
      // Relay movement snapshot to opponent
      broadcast(room, {
        type: 'opp_state',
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
        pos: msg.pos,
        vel: msg.vel,
      }, slot);
      return;
    }

    if (msg.type === 'hit' && room.phase === 'playing') {
      const oppSlot = 1 - slot;
      const victim = room.players[oppSlot];
      if (!victim || victim.hp <= 0) return;

      const dmg = Math.max(0, Math.min(180, Math.round(Number(msg.damage) || 0)));
      if (dmg <= 0) return;

      victim.hp = Math.max(0, victim.hp - dmg);
      const killed = victim.hp <= 0;

      // Send authoritative damage to victim
      send(victim.ws, {
        type: 'you_hit',
        damage: dmg,
        hp: victim.hp,
        headshot: Boolean(msg.headshot),
        weapon: msg.weapon || 'RIFLE',
        fromPos: msg.fromPos,
      });

      // Sync victim HP to attacker
      send(ws, {
        type: 'opp_hp',
        hp: victim.hp,
      });

      if (killed) {
        handleKill(room, slot, oppSlot, msg.weapon || 'RIFLE', msg.headshot);
      }
      return;
    }

    if (msg.type === 'self_damage' && room.phase === 'playing') {
      const self = room.players[slot];
      if (!self || self.hp <= 0) return;
      const dmg = Math.max(0, Math.min(120, Math.round(Number(msg.damage) || 0)));
      self.hp = Math.max(0, self.hp - dmg);
      send(self.ws, {
        type: 'you_hit',
        damage: dmg,
        hp: self.hp,
        headshot: false,
        weapon: 'GRENADE',
        fromPos: null,
      });
      send(room.players[1 - slot]?.ws, { type: 'opp_hp', hp: self.hp });
      if (self.hp <= 0) {
        handleKill(room, 1 - slot, slot, 'GRENADE', false);
      }
      return;
    }

    if (msg.type === 'rematch' && room.phase === 'match_end') {
      const self = room.players[slot];
      const opp = room.players[1 - slot];
      if (!self) return;
      self.rematchReady = true;
      if (opp && opp.rematchReady) {
        room.round = 1;
        room.players[0].score = 0;
        room.players[1].score = 0;
        startRound(room);
      } else {
        send(opp?.ws, { type: 'opp_rematch_ready' });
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

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[RIVALS] Server running on http://0.0.0.0:${PORT} (WS at /ws)`);
});
