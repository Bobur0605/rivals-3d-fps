import type { GyroMode } from './gyro';
import { isValidMapId } from './maps';
import type { MapId } from './types';
import type { Difficulty } from './weapons/config';

export type LoadoutMode = 'all' | 'classic';
export type PrimaryId = 'rifle' | 'shotgun' | 'sniper';
export type TouchPref = 'auto' | 'on' | 'off';

export type HudElementId =
  | 'joy'
  | 'fire'
  | 'alt'
  | 'jump'
  | 'slide'
  | 'reload'
  | 'slots'
  | 'ammo'
  | 'hp'
  | 'scoreboard'
  | 'fps'
  | 'killfeed';

export interface HudElementPos {
  /** Horizontal center position as % of viewport width (0..100) */
  xPct: number;
  /** Vertical center position as % of viewport height (0..100) */
  yPct: number;
  /** Individual element scale multiplier (0.7..1.5) */
  scale: number;
}

export type MobileHudLayout = Record<HudElementId, HudElementPos>;

export const HUD_ELEMENT_IDS: HudElementId[] = [
  'joy',
  'fire',
  'alt',
  'jump',
  'slide',
  'reload',
  'slots',
  'ammo',
  'hp',
  'scoreboard',
  'fps',
  'killfeed',
];

export const HUD_ELEMENT_LABELS: Record<HudElementId, string> = {
  joy: 'JOYSTICK',
  fire: 'OTISH',
  alt: 'SCOPE / DASH',
  jump: 'SAKRASH',
  slide: 'SLIDE',
  reload: 'RELOAD',
  slots: 'QUROLLAR',
  ammo: "O'Q / QUROL",
  hp: 'HP BAR',
  scoreboard: 'HISOB',
  fps: 'FPS / PAUZA',
  killfeed: 'KILL FEED',
};

export interface GameSettings {
  sens: number; // 0.2 - 3.0 multiplier
  adsSens: number; // 0.2 - 2.0 FOV-compensated sniper scope sensitivity ratio (0.80 = 20% slower than normal)
  adsSensVersion?: number;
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
  sprintRadius: number; // 0.45 - 0.90 auto-sprint ring threshold
  leftHanded: boolean;
  gyroMode: GyroMode;
  gyroSens: number; // 0.2 - 3.0 gyroscope aim multiplier
  hudLayout: MobileHudLayout;
}

export const SETTINGS_KEY = 'rivals3d_settings';
export const BASE_SENSITIVITY = 0.0022;
export const ADS_SENS_VERSION = 2;

export function getDefaultHudLayout(leftHanded = false): MobileHudLayout {
  const base: MobileHudLayout = {
    joy: { xPct: 14, yPct: 65, scale: 1.0 },
    fire: { xPct: 89, yPct: 76, scale: 1.0 },
    alt: { xPct: 90, yPct: 47, scale: 1.0 },
    jump: { xPct: 76, yPct: 62, scale: 1.0 },
    slide: { xPct: 76, yPct: 83, scale: 1.0 },
    reload: { xPct: 80, yPct: 44, scale: 1.0 },
    slots: { xPct: 48, yPct: 90, scale: 1.0 },
    ammo: { xPct: 48, yPct: 79, scale: 1.0 },
    hp: { xPct: 12, yPct: 92, scale: 1.0 },
    scoreboard: { xPct: 50, yPct: 7, scale: 0.84 },
    fps: { xPct: 90, yPct: 7, scale: 1.0 },
    killfeed: { xPct: 88, yPct: 21, scale: 0.88 },
  };
  if (!leftHanded) return base;
  return {
    joy: { xPct: 100 - base.joy.xPct, yPct: base.joy.yPct, scale: 1.0 },
    fire: { xPct: 100 - base.fire.xPct, yPct: base.fire.yPct, scale: 1.0 },
    alt: { xPct: 100 - base.alt.xPct, yPct: base.alt.yPct, scale: 1.0 },
    jump: { xPct: 100 - base.jump.xPct, yPct: base.jump.yPct, scale: 1.0 },
    slide: { xPct: 100 - base.slide.xPct, yPct: base.slide.yPct, scale: 1.0 },
    reload: { xPct: 100 - base.reload.xPct, yPct: base.reload.yPct, scale: 1.0 },
    slots: { xPct: 52, yPct: base.slots.yPct, scale: 1.0 },
    ammo: { xPct: 52, yPct: base.ammo.yPct, scale: 1.0 },
    hp: { xPct: base.hp.xPct, yPct: base.hp.yPct, scale: 1.0 },
    scoreboard: { xPct: base.scoreboard.xPct, yPct: base.scoreboard.yPct, scale: base.scoreboard.scale },
    fps: { xPct: base.fps.xPct, yPct: base.fps.yPct, scale: base.fps.scale },
    killfeed: { xPct: base.killfeed.xPct, yPct: base.killfeed.yPct, scale: base.killfeed.scale },
  };
}

export function cloneHudLayout(layout: MobileHudLayout): MobileHudLayout {
  const copy = {} as MobileHudLayout;
  for (const id of HUD_ELEMENT_IDS) {
    copy[id] = { ...layout[id] };
  }
  return copy;
}

const MIRROR_ONLY_CONTROLS: HudElementId[] = ['joy', 'fire', 'alt', 'jump', 'slide', 'reload'];

export function mirrorHudLayout(layout: MobileHudLayout): MobileHudLayout {
  const out = {} as MobileHudLayout;
  for (const id of HUD_ELEMENT_IDS) {
    const p = layout[id];
    out[id] = {
      xPct: MIRROR_ONLY_CONTROLS.includes(id) ? clamp(100 - p.xPct, 6, 94) : p.xPct,
      yPct: p.yPct,
      scale: p.scale,
    };
  }
  return out;
}

export const DEFAULT_SETTINGS: GameSettings = {
  sens: 1.0,
  adsSens: 0.8,
  adsSensVersion: ADS_SENS_VERSION,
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
  sprintRadius: 0.72,
  leftHanded: false,
  gyroMode: 'off',
  gyroSens: 1.0,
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
          ? clamp(item.xPct, 4, 96)
          : fb.xPct,
      yPct:
        item && typeof item.yPct === 'number' && Number.isFinite(item.yPct)
          ? clamp(item.yPct, 5, 95)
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
    if (
      parsed.adsSensVersion === ADS_SENS_VERSION &&
      typeof parsed.adsSens === 'number' &&
      Number.isFinite(parsed.adsSens)
    ) {
      out.adsSens = clamp(parsed.adsSens, 0.2, 2.0);
    }
    out.adsSensVersion = ADS_SENS_VERSION;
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
    if (typeof parsed.sprintRadius === 'number' && Number.isFinite(parsed.sprintRadius)) {
      out.sprintRadius = clamp(parsed.sprintRadius, 0.45, 0.9);
    }
    if (typeof parsed.leftHanded === 'boolean') {
      out.leftHanded = parsed.leftHanded;
    }
    if (parsed.gyroMode === 'off' || parsed.gyroMode === 'ads' || parsed.gyroMode === 'always') {
      out.gyroMode = parsed.gyroMode;
    }
    if (typeof parsed.gyroSens === 'number' && Number.isFinite(parsed.gyroSens)) {
      out.gyroSens = clamp(parsed.gyroSens, 0.2, 3.0);
    }
    out.hudLayout = sanitizeHudLayout(parsed.hudLayout, out.leftHanded);
  } catch {
    // Ignore storage access errors
  }
  return out;
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ ...settings, adsSensVersion: ADS_SENS_VERSION })
    );
  } catch {
    // Ignore storage access errors
  }
}
