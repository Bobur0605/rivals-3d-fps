import type { DirectMessage, MatchReward, PlayerAccount } from './account';
import type { MapId } from './types';
import type { Difficulty, WeaponId } from './weapons/config';

export type RoomPhase = 'waiting' | 'countdown' | 'playing' | 'round_end' | 'match_end';

export interface RoomSummary {
  code: string;
  hostName: string;
  mapId: MapId;
  playerCount: number;
  botCount?: number;
  maxPlayers: number;
  locked: boolean;
  phase: RoomPhase;
}

export interface RoomPlayerInfo {
  slot: number;
  name: string;
  team: 0 | 1;
  score: number;
  deaths?: number;
  level?: number;
  provider?: 'ghost' | 'google' | 'bot';
  accountId?: string | null;
  playerCode?: string;
  isBot?: boolean;
  alive: boolean;
  hp: number;
  rematchReady: boolean;
}

export interface RoomChatMsg {
  id: string;
  slot: number;
  senderName: string;
  team: 0 | 1;
  body: string;
  createdAt: string;
}

export interface LobbyInviteMsg {
  requestId?: string;
  roomCode: string;
  mapId: MapId;
  hostName: string;
  hostAccountId: string;
  hostPlayerCode?: string;
  hostLevel: number;
  locked: boolean;
  playerCount: number;
  maxPlayers: number;
  promptText?: string;
  targetInGame?: boolean;
}

export type ServerMsg =
  | { type: 'room_list'; rooms: RoomSummary[] }
  | {
      type: 'room_joined';
      code: string;
      slot: number;
      hostSlot: number;
      managerSlots?: number[];
      name: string;
      mapId: MapId;
      botDifficulty?: Difficulty;
      locked: boolean;
      maxPlayers: number;
      targetRounds: number;
      teamScores: [number, number];
      round?: number;
      phase: RoomPhase;
      players: RoomPlayerInfo[];
      chatHistory?: RoomChatMsg[];
    }
  | {
      type: 'room_update';
      code: string;
      hostSlot: number;
      managerSlots?: number[];
      mapId: MapId;
      botDifficulty?: Difficulty;
      locked: boolean;
      maxPlayers: number;
      targetRounds: number;
      teamScores: [number, number];
      round?: number;
      phase: RoomPhase;
      players: RoomPlayerInfo[];
      chatHistory?: RoomChatMsg[];
    }
  | { type: 'map_changed'; mapId: MapId }
  | {
      type: 'round_start';
      round: number;
      scores: number[];
      teamScores: [number, number];
      targetRounds: number;
      aliveSlots: number[];
      players: RoomPlayerInfo[];
      countdownMs: number;
      mapId: MapId;
      botDifficulty?: Difficulty;
    }
  | { type: 'fight' }
  | {
      type: 'player_killed';
      killerSlot: number;
      victimSlot: number;
      weapon: string;
      headshot: boolean;
      players?: RoomPlayerInfo[];
    }
  | {
      type: 'round_end';
      winnerSlot: number;
      winnerTeam: 0 | 1;
      loserSlot: number;
      weapon: string;
      headshot: boolean;
      scores: number[];
      teamScores: [number, number];
      targetRounds: number;
      matchOver: boolean;
      round: number;
    }
  | {
      type: 'opp_state';
      slot: number;
      round?: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      weapon: WeaponId;
      crouch: boolean;
      grounded: boolean;
    }
  | {
      type: 'opp_shot';
      slot: number;
      from: [number, number, number];
      to: [number, number, number];
      color: number;
      thickness: number;
      life: number;
      weapon: WeaponId;
    }
  | {
      type: 'opp_grenade';
      slot: number;
      pos: [number, number, number];
      vel: [number, number, number];
    }
  | {
      type: 'you_hit';
      damage: number;
      hp: number;
      headshot: boolean;
      weapon: string;
      fromSlot: number;
      fromPos: [number, number, number] | null;
    }
  | { type: 'opp_hp'; slot: number; hp: number }
  | { type: 'opponent_left'; message: string }
  | { type: 'room_closed'; message: string }
  | { type: 'auth_ok'; account: PlayerAccount }
  | { type: 'auth_error' }
  | { type: 'match_reward'; reward: MatchReward; account: PlayerAccount }
  | {
      type: 'friend_update';
      reason: string;
      from?: {
        id: string;
        playerCode?: string;
        name: string;
        level: number;
        provider: string;
        avatarUrl: string | null;
      };
    }
  | ({ type: 'lobby_invite' } & LobbyInviteMsg)
  | {
      type: 'invite_sent';
      targetAccountId: string;
      roomCode: string;
      targetInGame?: boolean;
      cooldownSec?: number;
    }
  | {
      type: 'invite_reply';
      fromAccountId: string;
      fromName: string;
      roomCode: string;
      reply: 'wait' | 'decline';
      replyText: string;
    }
  | { type: 'invite_declined'; fromName: string; roomCode: string }
  | { type: 'dm_message'; message: DirectMessage }
  | { type: 'room_chat_msg'; message: RoomChatMsg }
  | {
      type: 'error';
      message: string;
      code?: string;
      roomCode?: string;
      scope?: string;
      targetAccountId?: string;
      retryAfterSec?: number;
    }
  | { type: 'pong'; t: number };

export class NetClient {
  private ws: WebSocket | null = null;
  private connectPromise: Promise<void> | null = null;
  private pingTimer = 0;
  public connected = false;
  public pingMs = 0;
  public roomCode: string | null = null;
  public slot = 0;
  public hostSlot = 0;
  public managerSlots: number[] = [];
  public authToken: string | null = null;

  public onMessage?: (msg: ServerMsg) => void;
  public onStatusChange?: (connected: boolean, info?: string) => void;

  public setAuthToken(token: string | null): void {
    const prev = this.authToken;
    this.authToken = token;
    if (this.connected && token && token !== prev) {
      this.send({ type: 'auth', token });
    }
  }

  public connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }
    this.disconnect();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    this.connectPromise = new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;

      const failTimeout = window.setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          this.connectPromise = null;
          ws.close();
          reject(new Error('Serverga ulanib bo‘lmadi'));
        }
      }, 4500);

      ws.onopen = () => {
        window.clearTimeout(failTimeout);
        this.connectPromise = null;
        this.connected = true;
        if (this.authToken) {
          this.send({ type: 'auth', token: this.authToken });
        }
        this.onStatusChange?.(true);
        this.startPing();
        resolve();
      };

      ws.onmessage = (ev) => {
        let msg: ServerMsg;
        try {
          msg = JSON.parse(String(ev.data)) as ServerMsg;
        } catch {
          return;
        }
        if (msg.type === 'pong') {
          this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
          return;
        }
        if (msg.type === 'room_joined') {
          this.roomCode = msg.code;
          this.slot = msg.slot;
          this.hostSlot = msg.hostSlot;
          this.managerSlots = Array.isArray(msg.managerSlots) ? msg.managerSlots : [msg.hostSlot];
        } else if (msg.type === 'room_update') {
          this.hostSlot = msg.hostSlot;
          this.managerSlots = Array.isArray(msg.managerSlots) ? msg.managerSlots : [msg.hostSlot];
        } else if (msg.type === 'room_closed') {
          this.roomCode = null;
          this.managerSlots = [];
        }
        this.onMessage?.(msg);
      };

      ws.onclose = () => {
        window.clearTimeout(failTimeout);
        this.connectPromise = null;
        this.stopPing();
        this.connected = false;
        this.pingMs = 0;
        this.roomCode = null;
        this.managerSlots = [];
        this.onStatusChange?.(false, 'Server bilan aloqa uzildi');
      };

      ws.onerror = () => {
        window.clearTimeout(failTimeout);
        this.connectPromise = null;
        reject(new Error('WebSocket server ishlamayapti'));
      };
    });

    return this.connectPromise;
  }

  private startPing(): void {
    this.stopPing();
    // Measure immediately on connect so HUD displays real RTT right away
    this.send({ type: 'ping', t: performance.now() });
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', t: performance.now() });
    }, 1500);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = 0;
    }
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public disconnect(): void {
    this.stopPing();
    this.connectPromise = null;
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.pingMs = 0;
    this.roomCode = null;
    this.managerSlots = [];
  }
}
