export type WeaponId = 'rifle' | 'shotgun' | 'sniper' | 'pistol' | 'katana' | 'grenade';

export interface WeaponDef {
  id: WeaponId;
  slot: number;
  name: string;
  shortName: string;
  kind: 'hitscan' | 'melee' | 'grenade';
  auto: boolean;
  damage: number;
  headshotMultiplier: number;
  fireRate: number; // shots per second (melee: swings/sec)
  pellets: number;
  spread: number; // radians
  adsSpread?: number;
  range: number;
  magSize: number; // 0 = infinite melee
  reserveAmmo: number;
  reloadTime: number; // seconds
  recoilPitch: number;
  recoilYaw: number;
  adsFov?: number;
  tracerColor: number;
  moveSpeedMult: number;
}

export const WEAPON_ORDER: WeaponId[] = [
  'rifle',
  'shotgun',
  'sniper',
  'pistol',
  'katana',
  'grenade',
];

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  rifle: {
    id: 'rifle',
    slot: 1,
    name: 'Assault Rifle',
    shortName: 'RIFLE',
    kind: 'hitscan',
    auto: true,
    damage: 21,
    headshotMultiplier: 1.7,
    fireRate: 9.8,
    pellets: 1,
    spread: 0.016,
    range: 130,
    magSize: 30,
    reserveAmmo: 90,
    reloadTime: 1.45,
    recoilPitch: 0.014,
    recoilYaw: 0.005,
    tracerColor: 0xfde047,
    moveSpeedMult: 1.0,
  },
  shotgun: {
    id: 'shotgun',
    slot: 2,
    name: 'Shotgun',
    shortName: 'SHOTGUN',
    kind: 'hitscan',
    auto: false,
    damage: 13,
    headshotMultiplier: 1.45,
    fireRate: 1.35,
    pellets: 8,
    spread: 0.068,
    range: 42,
    magSize: 6,
    reserveAmmo: 24,
    reloadTime: 1.75,
    recoilPitch: 0.045,
    recoilYaw: 0.014,
    tracerColor: 0xfb923c,
    moveSpeedMult: 0.98,
  },
  sniper: {
    id: 'sniper',
    slot: 3,
    name: 'Sniper',
    shortName: 'SNIPER',
    kind: 'hitscan',
    auto: false,
    damage: 85,
    headshotMultiplier: 1.65,
    fireRate: 0.82,
    pellets: 1,
    spread: 0.055,
    adsSpread: 0.001,
    range: 180,
    magSize: 5,
    reserveAmmo: 20,
    reloadTime: 1.9,
    recoilPitch: 0.062,
    recoilYaw: 0.012,
    adsFov: 18,
    tracerColor: 0x38bdf8,
    moveSpeedMult: 0.93,
  },
  pistol: {
    id: 'pistol',
    slot: 4,
    name: 'Pistol',
    shortName: 'PISTOL',
    kind: 'hitscan',
    auto: false,
    damage: 24,
    headshotMultiplier: 1.75,
    fireRate: 5.5,
    pellets: 1,
    spread: 0.012,
    range: 95,
    magSize: 12,
    reserveAmmo: 48,
    reloadTime: 1.05,
    recoilPitch: 0.018,
    recoilYaw: 0.006,
    tracerColor: 0xfef08a,
    moveSpeedMult: 1.06,
  },
  katana: {
    id: 'katana',
    slot: 5,
    name: 'Katana',
    shortName: 'KATANA',
    kind: 'melee',
    auto: false,
    damage: 55,
    headshotMultiplier: 1.5,
    fireRate: 2.3,
    pellets: 1,
    spread: 0,
    range: 4.8,
    magSize: 0,
    reserveAmmo: 0,
    reloadTime: 0,
    recoilPitch: 0.012,
    recoilYaw: 0.025,
    tracerColor: 0x22d3ee,
    moveSpeedMult: 1.14,
  },
  grenade: {
    id: 'grenade',
    slot: 6,
    name: 'Grenade',
    shortName: 'GRENADE',
    kind: 'grenade',
    auto: false,
    damage: 110,
    headshotMultiplier: 1,
    fireRate: 1.25,
    pellets: 1,
    spread: 0,
    range: 7.8, // explosion radius
    magSize: 3,
    reserveAmmo: 0,
    reloadTime: 0,
    recoilPitch: 0.02,
    recoilYaw: 0,
    tracerColor: 0xef4444,
    moveSpeedMult: 1.04,
  },
};

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface DifficultyConfig {
  label: string;
  moveSpeed: number;
  fireRateMult: number;
  spreadRad: number;
  damageMult: number;
  reactionTime: number;
  headshotChance: number;
  leadFactor: number;
  burstSize: number;
  burstPause: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  easy: {
    label: 'OSON',
    moveSpeed: 8.6,
    fireRateMult: 0.78,
    spreadRad: 0.068,
    damageMult: 0.92,
    reactionTime: 0.36,
    headshotChance: 0.07,
    leadFactor: 0.2,
    burstSize: 4,
    burstPause: 0.52,
  },
  medium: {
    label: "O'RTA",
    moveSpeed: 10.6,
    fireRateMult: 1.12,
    spreadRad: 0.036,
    damageMult: 1.15,
    reactionTime: 0.19,
    headshotChance: 0.18,
    leadFactor: 0.5,
    burstSize: 5,
    burstPause: 0.32,
  },
  hard: {
    label: 'QIYIN',
    moveSpeed: 12.4,
    fireRateMult: 1.48,
    spreadRad: 0.017,
    damageMult: 1.38,
    reactionTime: 0.09,
    headshotChance: 0.32,
    leadFactor: 0.82,
    burstSize: 7,
    burstPause: 0.2,
  },
};
