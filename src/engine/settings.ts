import { isValidMapId } from './maps';
import type { MapId } from './types';
import type { Difficulty } from './weapons/config';

export type LoadoutMode = 'all' | 'classic';
export type PrimaryId = 'rifle' | 'shotgun' | 'sniper';
export type TouchPref = 'auto' | 'on' | 'off';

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
}

export const SETTINGS_KEY = 'rivals3d_settings';
export const BASE_SENSITIVITY = 0.0022;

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
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function loadSettings(): GameSettings {
  const out: GameSettings = { ...DEFAULT_SETTINGS };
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
