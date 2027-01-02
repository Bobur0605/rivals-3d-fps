import type { MatchReward, PlayerAccount } from './account';
import type { MapId } from './types';
import type { WeaponId } from './weapons/config';

export type RoomPhase = 'waiting' | 'countdown' | 'playing' | 'round_end' | 'match_end';

export interface RoomSummary {
  code: string;
  hostName: string;
  mapId: MapId;
  playerCount: number;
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
  provider?: 'ghost' | 'google';
  alive: boolean;
  hp: number;
  rematchReady: boolean;
}

export type ServerMsg =
  | { type: 'room_list'; rooms: RoomSummary[] }
  | {
      type: 'room_joined';
      code: string;
      slot: number;
      hostSlot: number;
      name: string;
      mapId: MapId;
      locked: boolean;
      maxPlayers: number;
      targetRounds: number;
      teamScores: [number, number];
      round?: number;
      phase: RoomPhase;
      players: RoomPlayerInfo[];
    }
  | {
      type: 'room_update';
      code: string;
      hostSlot: number;
      mapId: MapId;
      locked: boolean;
      maxPlayers: number;
      targetRounds: number;
      teamScores: [number, number];
      round?: number;
      phase: RoomPhase;
      players: RoomPlayerInfo[];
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
  | { type: 'auth_ok'; account: PlayerAccount }
  | { type: 'auth_error' }
  | { type: 'match_reward'; reward: MatchReward; account: PlayerAccount }
  | { type: 'error'; message: string; code?: string; roomCode?: string }
  | { type: 'pong'; t: number };

export class NetClient {
  private ws: WebSocket | null = null;
  private pingTimer = 0;
  public connected = false;
  public pingMs = 0;
  public roomCode: string | null = null;
  public slot = 0;
  public hostSlot = 0;
  public authToken: string | null = null;

  public onMessage?: (msg: ServerMsg) => void;
  public onStatusChange?: (connected: boolean, info?: string) => void;

  public setAuthToken(token: string | null): void {
    this.authToken = token;
    if (this.connected && token) {
      this.send({ type: 'auth', token });
    }
  }

  public connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    this.disconnect();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;

      const failTimeout = window.setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close();
          reject(new Error('Serverga ulanib bo‘lmadi'));
        }
      }, 4500);

      ws.onopen = () => {
        window.clearTimeout(failTimeout);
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
        } else if (msg.type === 'room_update') {
          this.hostSlot = msg.hostSlot;
        }
        this.onMessage?.(msg);
      };

      ws.onclose = () => {
        window.clearTimeout(failTimeout);
        this.stopPing();
        this.connected = false;
        this.pingMs = 0;
        this.roomCode = null;
        this.onStatusChange?.(false, 'Server bilan aloqa uzildi');
      };

      ws.onerror = () => {
        window.clearTimeout(failTimeout);
        reject(new Error('WebSocket server ishlamayapti'));
      };
    });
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
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.pingMs = 0;
    this.roomCode = null;
  }
}
