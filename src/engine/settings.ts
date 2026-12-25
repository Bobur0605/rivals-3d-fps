import { isValidMapId } from './maps';
import type { MapId } from './types';
import type { Difficulty } from './weapons/config';

export type LoadoutMode = 'all' | 'classic';
export type PrimaryId = 'rifle' | 'shotgun' | 'sniper';
export type TouchPref = 'auto' | 'on' | 'off';

export type HudElementId = 'joy' | 'fire' | 'alt' | 'jump' | 'slide' | 'reload' | 'slots';

export interface HudElementPos {
  /** Horizontal center position as % of viewport width (0..100) */
  xPct: number;
  /** Vertical center position as % of viewport height (0..100) */
  yPct: number;
  /** Individual element scale multiplier (0.7..1.5) */
  scale: number;
}

export type MobileHudLayout = Record<HudElementId, HudElementPos>;

export const HUD_ELEMENT_IDS: HudElementId[] = ['joy', 'fire', 'alt', 'jump', 'slide', 'reload', 'slots'];

export const HUD_ELEMENT_LABELS: Record<HudElementId, string> = {
  joy: 'JOYSTICK',
  fire: 'OTISH',
  alt: 'SCOPE / DASH',
  jump: 'SAKRASH',
  slide: 'SLIDE',
  reload: 'RELOAD',
  slots: 'QUROLLAR',
};

export interface GameSettings {
  sens: number; // 0.2 - 3.0 multiplier
  adsSens: number; // 0.2 - 1.0 scoped multiplier
  volume: number; // 0.0 - 1.0
  fov: number; // 65 - 105 degrees
  mode: LoadoutMode;
  primary: PrimaryId;
  mapId: MapId;
  difficulty: Difficulty;
  touchMode: TouchPref;
  touchLookSens: number; // 0.4 - 2.5 mobile camera swipe multiplier
  buttonSize: number; // 0.75 - 1.35 global button scale
  buttonOpacity: number; // 0.35 - 1.0 mobile controls opacity
  joySize: number; // 0.75 - 1.35 joystick scale
  leftHanded: boolean;
  hudLayout: MobileHudLayout;
}

export const SETTINGS_KEY = 'rivals3d_settings';
export const BASE_SENSITIVITY = 0.0022;

export function getDefaultHudLayout(leftHanded = false): MobileHudLayout {
  const base: MobileHudLayout = {
    joy: { xPct: 14, yPct: 74, scale: 1.0 },
    fire: { xPct: 89, yPct: 72, scale: 1.0 },
    alt: { xPct: 88, yPct: 48, scale: 1.0 },
    jump: { xPct: 76, yPct: 60, scale: 1.0 },
    slide: { xPct: 77, yPct: 80, scale: 1.0 },
    reload: { xPct: 79, yPct: 41, scale: 1.0 },
    slots: { xPct: 50, yPct: 91, scale: 1.0 },
  };
  if (!leftHanded) return base;
  return {
    joy: { xPct: 100 - base.joy.xPct, yPct: base.joy.yPct, scale: 1.0 },
    fire: { xPct: 100 - base.fire.xPct, yPct: base.fire.yPct, scale: 1.0 },
    alt: { xPct: 100 - base.alt.xPct, yPct: base.alt.yPct, scale: 1.0 },
    jump: { xPct: 100 - base.jump.xPct, yPct: base.jump.yPct, scale: 1.0 },
    slide: { xPct: 100 - base.slide.xPct, yPct: base.slide.yPct, scale: 1.0 },
    reload: { xPct: 100 - base.reload.xPct, yPct: base.reload.yPct, scale: 1.0 },
    slots: { xPct: 50, yPct: base.slots.yPct, scale: 1.0 },
  };
}

export function cloneHudLayout(layout: MobileHudLayout): MobileHudLayout {
  const copy = {} as MobileHudLayout;
  for (const id of HUD_ELEMENT_IDS) {
    copy[id] = { ...layout[id] };
  }
  return copy;
}

export function mirrorHudLayout(layout: MobileHudLayout): MobileHudLayout {
  const out = {} as MobileHudLayout;
  for (const id of HUD_ELEMENT_IDS) {
    const p = layout[id];
    out[id] = {
      xPct: id === 'slots' ? p.xPct : clamp(100 - p.xPct, 6, 94),
      yPct: p.yPct,
      scale: p.scale,
    };
  }
  return out;
}

export const DEFAULT_SETTINGS: GameSettings = {
  sens: 1.0,
  adsSens: 0.42,
  volume: 0.55,
  fov: 78,
  mode: 'all',
  primary: 'rifle',
  mapId: 'arena',
  difficulty: 'medium',
  touchMode: 'auto',
  touchLookSens: 1.0,
  buttonSize: 1.0,
  buttonOpacity: 0.85,
  joySize: 1.0,
  leftHanded: false,
  hudLayout: getDefaultHudLayout(false),
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function sanitizeHudLayout(raw: unknown, leftHanded: boolean): MobileHudLayout {
  const fallback = getDefaultHudLayout(leftHanded);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<Record<HudElementId, Partial<HudElementPos>>>;
  const out = {} as MobileHudLayout;
  for (const id of HUD_ELEMENT_IDS) {
    const item = obj[id];
    const fb = fallback[id];
    out[id] = {
      xPct:
        item && typeof item.xPct === 'number' && Number.isFinite(item.xPct)
          ? clamp(item.xPct, 5, 95)
          : fb.xPct,
      yPct:
        item && typeof item.yPct === 'number' && Number.isFinite(item.yPct)
          ? clamp(item.yPct, 12, 95)
          : fb.yPct,
      scale:
        item && typeof item.scale === 'number' && Number.isFinite(item.scale)
          ? clamp(item.scale, 0.7, 1.5)
          : fb.scale,
    };
  }
  return out;
}

export function loadSettings(): GameSettings {
  const out: GameSettings = {
    ...DEFAULT_SETTINGS,
    hudLayout: getDefaultHudLayout(false),
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;

    if (typeof parsed.sens === 'number' && Number.isFinite(parsed.sens)) {
      out.sens = clamp(parsed.sens, 0.2, 3.0);
    }
    if (typeof parsed.adsSens === 'number' && Number.isFinite(parsed.adsSens)) {
      out.adsSens = clamp(parsed.adsSens, 0.2, 1.0);
    }
    if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
      out.volume = clamp(parsed.volume, 0.0, 1.0);
    }
    if (typeof parsed.fov === 'number' && Number.isFinite(parsed.fov)) {
      out.fov = Math.round(clamp(parsed.fov, 65, 105));
    }
    if (parsed.mode === 'all' || parsed.mode === 'classic') {
      out.mode = parsed.mode;
    }
    if (parsed.primary === 'rifle' || parsed.primary === 'shotgun' || parsed.primary === 'sniper') {
      out.primary = parsed.primary;
    }
    if (isValidMapId(parsed.mapId)) {
      out.mapId = parsed.mapId;
    }
    if (parsed.difficulty === 'easy' || parsed.difficulty === 'medium' || parsed.difficulty === 'hard') {
      out.difficulty = parsed.difficulty;
    }
    if (parsed.touchMode === 'auto' || parsed.touchMode === 'on' || parsed.touchMode === 'off') {
      out.touchMode = parsed.touchMode;
    }
    if (typeof parsed.touchLookSens === 'number' && Number.isFinite(parsed.touchLookSens)) {
      out.touchLookSens = clamp(parsed.touchLookSens, 0.4, 2.5);
    }
    if (typeof parsed.buttonSize === 'number' && Number.isFinite(parsed.buttonSize)) {
      out.buttonSize = clamp(parsed.buttonSize, 0.75, 1.35);
    }
    if (typeof parsed.buttonOpacity === 'number' && Number.isFinite(parsed.buttonOpacity)) {
      out.buttonOpacity = clamp(parsed.buttonOpacity, 0.35, 1.0);
    }
    if (typeof parsed.joySize === 'number' && Number.isFinite(parsed.joySize)) {
      out.joySize = clamp(parsed.joySize, 0.75, 1.35);
    }
    if (typeof parsed.leftHanded === 'boolean') {
      out.leftHanded = parsed.leftHanded;
    }
    out.hudLayout = sanitizeHudLayout(parsed.hudLayout, out.leftHanded);
  } catch {
    // Ignore storage access errors
  }
  return out;
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage access errors
  }
}
