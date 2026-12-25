import type { MapId } from './types';
import type { WeaponId } from './weapons/config';

export type ServerMsg =
  | { type: 'room_joined'; code: string; slot: 0 | 1; name: string; mapId: MapId }
  | { type: 'match_ready'; code: string; names: [string, string]; mapId: MapId }
  | { type: 'map_changed'; mapId: MapId }
  | { type: 'round_start'; round: number; scores: [number, number]; countdownMs: number; mapId: MapId }
  | { type: 'fight' }
  | {
      type: 'round_end';
      winnerSlot: number;
      loserSlot: number;
      weapon: string;
      headshot: boolean;
      scores: [number, number];
      matchOver: boolean;
      round: number;
    }
  | {
      type: 'opp_state';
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
      from: [number, number, number];
      to: [number, number, number];
      color: number;
      thickness: number;
      life: number;
      weapon: WeaponId;
    }
  | {
      type: 'opp_grenade';
      pos: [number, number, number];
      vel: [number, number, number];
    }
  | {
      type: 'you_hit';
      damage: number;
      hp: number;
      headshot: boolean;
      weapon: string;
      fromPos: [number, number, number] | null;
    }
  | { type: 'opp_hp'; hp: number }
  | { type: 'opp_rematch_ready' }
  | { type: 'opponent_left'; message: string }
  | { type: 'error'; message: string }
  | { type: 'pong'; t: number };

export class NetClient {
  private ws: WebSocket | null = null;
  private pingTimer = 0;
  public connected = false;
  public pingMs = 0;
  public roomCode: string | null = null;
  public slot: 0 | 1 = 0;

  public onMessage?: (msg: ServerMsg) => void;
  public onStatusChange?: (connected: boolean, info?: string) => void;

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
        }
        this.onMessage?.(msg);
      };

      ws.onclose = () => {
        window.clearTimeout(failTimeout);
        this.stopPing();
        this.connected = false;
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
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', t: performance.now() });
    }, 2000);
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
    this.roomCode = null;
  }
}
