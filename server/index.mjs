import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '../dist');

const PORT = Number(process.env.PORT || 3001);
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

  if (!matchOver) {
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

  const cleanName = String(name || `O'YINCHI ${slot + 1}`)
    .trim()
    .slice(0, 14) || `O'YINCHI ${slot + 1}`;

  const joinAlive = room.phase === 'waiting' || room.phase === 'match_end';
  ws.roomCode = room.code;
  ws.slot = slot;
  room.players[slot] = {
    ws,
    slot,
    team,
    name: cleanName,
    hp: joinAlive ? MAX_HP : 0,
    alive: joinAlive,
    score: 0,
    deaths: 0,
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
  // Send live room list immediately on connect
  send(ws, { type: 'room_list', rooms: serializeRoomList() });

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
      return;
    }

    if (msg.type === 'join_room') {
      const code = String(msg.code || '').trim().toUpperCase();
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
      return;
    }

    if (msg.type === 'quick_match') {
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

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[RIVALS] Server running on http://0.0.0.0:${PORT} (WS at /ws)`);
});
