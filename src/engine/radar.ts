import type { ArenaData } from './types';
import type * as THREE from 'three';

export interface RadarState {
  playerPos: THREE.Vector3;
  playerYaw: number;
  botPos: THREE.Vector3;
  botAlive: boolean;
  botAlertTimer: number; // >0 when bot recently shot
  opponents?: { pos: THREE.Vector3; alive: boolean; alertTimer?: number; teammate?: boolean }[];
  grenades: THREE.Vector3[];
}

export class MiniRadar {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private arena: ArenaData;
  private readonly size = 136;

  constructor(canvas: HTMLCanvasElement, arena: ArenaData) {
    this.canvas = canvas;
    this.arena = arena;
    const isCoarse =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    const dpr = isCoarse ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  public setArena(arena: ArenaData): void {
    this.arena = arena;
  }

  public render(state: RadarState, elapsed: number): void {
    const ctx = this.ctx;
    const s = this.size;
    const r = s / 2;
    const scale = (r - 6) / this.arena.radarRange;

    ctx.clearRect(0, 0, s, s);

    // Clip to circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 2, 0, Math.PI * 2);
    ctx.clip();

    // Background
    ctx.fillStyle = 'rgba(10, 15, 26, 0.78)';
    ctx.fillRect(0, 0, s, s);

    // Subtle range rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    for (const frac of [0.35, 0.7]) {
      ctx.beginPath();
      ctx.arc(r, r, (r - 4) * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // FOV vision cone (forward is straight up)
    ctx.fillStyle = 'rgba(34, 211, 238, 0.1)';
    ctx.beginPath();
    ctx.moveTo(r, r);
    ctx.arc(r, r, r - 2, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
    ctx.closePath();
    ctx.fill();

    // Transform world coords into player-centric forward-up radar coords
    const cosY = Math.cos(state.playerYaw);
    const sinY = Math.sin(state.playerYaw);
    const toRadar = (wx: number, wz: number): [number, number] => {
      const dx = wx - state.playerPos.x;
      const dz = wz - state.playerPos.z;
      // Rotate by yaw so camera forward (-sin(yaw), -cos(yaw)) maps to (0, -1)
      const rx = dx * cosY - dz * sinY;
      const ry = dx * sinY + dz * cosY;
      return [r + rx * scale, r + ry * scale];
    };

    const drawWorldRect = (minX: number, maxX: number, minZ: number, maxZ: number, fill: string, stroke?: string) => {
      const p1 = toRadar(minX, minZ);
      const p2 = toRadar(maxX, minZ);
      const p3 = toRadar(maxX, maxZ);
      const p4 = toRadar(minX, maxZ);
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.lineTo(p4[0], p4[1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };

    // Map outer bounds
    drawWorldRect(
      -this.arena.halfW,
      this.arena.halfW,
      -this.arena.halfL,
      this.arena.halfL,
      'rgba(148, 163, 184, 0.08)',
      'rgba(255, 255, 255, 0.25)'
    );
    // Map-specific radar geometry
    for (const f of this.arena.radarFeatures) {
      drawWorldRect(f.minX, f.maxX, f.minZ, f.maxZ, f.fill, f.stroke);
    }

    // Jump pads
    ctx.fillStyle = 'rgba(34, 211, 238, 0.72)';
    for (const pad of this.arena.jumpPads) {
      const [px, py] = toRadar(pad.x, pad.z);
      ctx.beginPath();
      ctx.arc(px, py, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active grenades
    const blink = Math.sin(elapsed * 22) > 0;
    for (const g of state.grenades) {
      const [gx, gy] = toRadar(g.x, g.z);
      ctx.fillStyle = blink ? '#f97316' : '#fef08a';
      ctx.beginPath();
      ctx.arc(gx, gy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Enemy blip(s) — supports 1v1 bot or up to 5 online opponents
    const blips =
      state.opponents ??
      [{ pos: state.botPos, alive: state.botAlive, alertTimer: state.botAlertTimer }];
    for (const enemy of blips) {
      if (!enemy.alive) continue;
      let [bx, by] = toRadar(enemy.pos.x, enemy.pos.z);
      const vx = bx - r;
      const vy = by - r;
      const d = Math.hypot(vx, vy);
      const maxR = r - 9;
      if (d > maxR) {
        bx = r + (vx / d) * maxR;
        by = r + (vy / d) * maxR;
      }

      const alert = enemy.teammate ? 0 : (enemy.alertTimer ?? 0);
      if (alert > 0) {
        const pulse = 6 + (1 - Math.min(1, alert / 0.5)) * 8;
        ctx.strokeStyle = `rgba(248, 113, 113, ${Math.min(0.9, alert * 2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, pulse, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = enemy.teammate ? '#00e5ff' : '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, by, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Player chevron in center
    ctx.fillStyle = '#22d3ee';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(r, r - 6.5);
    ctx.lineTo(r + 5, r + 5);
    ctx.lineTo(r, r + 2.5);
    ctx.lineTo(r - 5, r + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // Outer radar bezel
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r, r, r - 2, 0, Math.PI * 2);
    ctx.stroke();
  }
}
