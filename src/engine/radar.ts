import type { ArenaData } from './types';
import type * as THREE from 'three';

export interface RadarBlip {
  pos: THREE.Vector3;
  alive: boolean;
  alertTimer?: number;
  teammate?: boolean;
}

export interface RadarState {
  playerPos: THREE.Vector3;
  playerYaw: number;
  botPos: THREE.Vector3;
  botAlive: boolean;
  botAlertTimer: number; // >0 when bot recently shot
  opponents?: RadarBlip[];
  grenades: THREE.Vector3[];
}

export class MiniRadar {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly staticBg: HTMLCanvasElement;
  private readonly staticFg: HTMLCanvasElement;
  private readonly clipPath: Path2D | null;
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

    const r = this.size / 2;
    if (typeof Path2D !== 'undefined') {
      const p = new Path2D();
      p.arc(r, r, r - 2, 0, Math.PI * 2);
      this.clipPath = p;
    } else {
      this.clipPath = null;
    }

    // Pre-bake static backdrop (dark disk, range rings, FOV cone) once at full DPR
    this.staticBg = document.createElement('canvas');
    this.staticBg.width = this.size * dpr;
    this.staticBg.height = this.size * dpr;
    const bgCtx = this.staticBg.getContext('2d')!;
    bgCtx.scale(dpr, dpr);
    bgCtx.save();
    bgCtx.beginPath();
    bgCtx.arc(r, r, r - 2, 0, Math.PI * 2);
    bgCtx.clip();

    bgCtx.fillStyle = 'rgba(10, 15, 26, 0.78)';
    bgCtx.fillRect(0, 0, this.size, this.size);

    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    bgCtx.lineWidth = 1;
    for (const frac of [0.35, 0.7]) {
      bgCtx.beginPath();
      bgCtx.arc(r, r, (r - 4) * frac, 0, Math.PI * 2);
      bgCtx.stroke();
    }

    bgCtx.fillStyle = 'rgba(34, 211, 238, 0.1)';
    bgCtx.beginPath();
    bgCtx.moveTo(r, r);
    bgCtx.arc(r, r, r - 2, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6);
    bgCtx.closePath();
    bgCtx.fill();
    bgCtx.restore();

    // Pre-bake static foreground overlay (center player chevron + outer bezel)
    this.staticFg = document.createElement('canvas');
    this.staticFg.width = this.size * dpr;
    this.staticFg.height = this.size * dpr;
    const fgCtx = this.staticFg.getContext('2d')!;
    fgCtx.scale(dpr, dpr);

    fgCtx.fillStyle = '#22d3ee';
    fgCtx.strokeStyle = '#0f172a';
    fgCtx.lineWidth = 1.4;
    fgCtx.beginPath();
    fgCtx.moveTo(r, r - 6.5);
    fgCtx.lineTo(r + 5, r + 5);
    fgCtx.lineTo(r, r + 2.5);
    fgCtx.lineTo(r - 5, r + 5);
    fgCtx.closePath();
    fgCtx.fill();
    fgCtx.stroke();

    fgCtx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    fgCtx.lineWidth = 2;
    fgCtx.beginPath();
    fgCtx.arc(r, r, r - 2, 0, Math.PI * 2);
    fgCtx.stroke();
  }

  public setArena(arena: ArenaData): void {
    this.arena = arena;
  }

  public render(state: RadarState, elapsed: number): void {
    const ctx = this.ctx;
    const s = this.size;
    const r = s / 2;
    const scale = (r - 6) / this.arena.radarRange;
    const pPosX = state.playerPos.x;
    const pPosZ = state.playerPos.z;
    const cosY = Math.cos(state.playerYaw);
    const sinY = Math.sin(state.playerYaw);

    ctx.clearRect(0, 0, s, s);
    ctx.drawImage(this.staticBg, 0, 0, s, s);

    // Clipped dynamic layer
    ctx.save();
    if (this.clipPath) {
      ctx.clip(this.clipPath);
    } else {
      ctx.beginPath();
      ctx.arc(r, r, r - 2, 0, Math.PI * 2);
      ctx.clip();
    }

    // Hardware-accelerated transform for static map bounds, radar features & jump pads (zero allocations)
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(state.playerYaw);
    ctx.scale(scale, scale);
    ctx.translate(-pPosX, -pPosZ);

    const invScale = 1 / scale;
    const halfW = this.arena.halfW;
    const halfL = this.arena.halfL;

    ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.fillRect(-halfW, -halfL, halfW * 2, halfL * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = invScale;
    ctx.strokeRect(-halfW, -halfL, halfW * 2, halfL * 2);

    const features = this.arena.radarFeatures;
    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      const w = f.maxX - f.minX;
      const h = f.maxZ - f.minZ;
      ctx.fillStyle = f.fill;
      ctx.fillRect(f.minX, f.minZ, w, h);
      if (f.stroke) {
        ctx.strokeStyle = f.stroke;
        ctx.lineWidth = invScale;
        ctx.strokeRect(f.minX, f.minZ, w, h);
      }
    }

    const pads = this.arena.jumpPads;
    if (pads.length > 0) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.72)';
      const padR = 2.6 * invScale;
      ctx.beginPath();
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        ctx.moveTo(pad.x + padR, pad.z);
        ctx.arc(pad.x, pad.z, padR, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.restore();

    // Active grenades (screen-space circle radii stay constant)
    const grenades = state.grenades;
    if (grenades.length > 0) {
      ctx.fillStyle = Math.sin(elapsed * 22) > 0 ? '#f97316' : '#fef08a';
      ctx.beginPath();
      for (let i = 0; i < grenades.length; i++) {
        const g = grenades[i];
        const dx = g.x - pPosX;
        const dz = g.z - pPosZ;
        const gx = r + (dx * cosY - dz * sinY) * scale;
        const gy = r + (dx * sinY + dz * cosY) * scale;
        ctx.moveTo(gx + 3.6, gy);
        ctx.arc(gx, gy, 3.6, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // Enemy / teammate blips — zero tuple allocations
    const maxR = r - 9;
    const drawBlip = (wx: number, wz: number, alertTimer: number, teammate: boolean) => {
      const dx = wx - pPosX;
      const dz = wz - pPosZ;
      let vx = (dx * cosY - dz * sinY) * scale;
      let vy = (dx * sinY + dz * cosY) * scale;
      const d = Math.hypot(vx, vy);
      if (d > maxR) {
        const k = maxR / d;
        vx *= k;
        vy *= k;
      }
      const bx = r + vx;
      const by = r + vy;

      const alert = teammate ? 0 : alertTimer;
      if (alert > 0) {
        const pulse = 6 + (1 - Math.min(1, alert / 0.5)) * 8;
        ctx.strokeStyle = `rgba(248, 113, 113, ${Math.min(0.9, alert * 2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, pulse, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = teammate ? '#00e5ff' : '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, by, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };

    if (state.opponents) {
      const blips = state.opponents;
      for (let i = 0; i < blips.length; i++) {
        const enemy = blips[i];
        if (!enemy.alive) continue;
        drawBlip(enemy.pos.x, enemy.pos.z, enemy.alertTimer ?? 0, Boolean(enemy.teammate));
      }
    } else if (state.botAlive) {
      drawBlip(state.botPos.x, state.botPos.z, state.botAlertTimer, false);
    }

    ctx.restore();
    ctx.drawImage(this.staticFg, 0, 0, s, s);
  }
}
