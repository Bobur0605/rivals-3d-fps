import type * as THREE from 'three';

export type MapId = 'arena' | 'docks' | 'crossroads' | 'big_arena' | 'sky_citadel' | 'neon_bazaar';
export type SurfaceMaterial = 'metal' | 'concrete' | 'wood';

export interface MapAtmosphere {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  skyHaze: string;
  groundBounce: string;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
}

export interface RadarRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  fill: string;
  stroke?: string;
}

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  material?: SurfaceMaterial;
}

export interface RampSurface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  lowY: number;
  highY: number;
  /** +1 means height increases toward +axis; -1 means height increases toward -axis */
  direction: 1 | -1;
  material?: SurfaceMaterial;
}

export interface JumpPad {
  x: number;
  y: number;
  z: number;
  radius: number;
  boostY: number;
  cooldown: number;
  ringMesh: THREE.Mesh;
  coreMesh: THREE.Mesh;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ArenaData {
  id: MapId;
  name: string;
  halfW: number;
  halfL: number;
  radarRange: number;
  radarFeatures: RadarRect[];
  atmosphere: MapAtmosphere;
  group: THREE.Group;
  floorMaterial: SurfaceMaterial;
  colliders: BoxCollider[];
  ramps: RampSurface[];
  jumpPads: JumpPad[];
  playerSpawn: SpawnPoint;
  botSpawn: SpawnPoint;
  update: (dt: number, elapsed: number) => void;
}

export type MoveState = 'idle' | 'walk' | 'sprint' | 'crouch' | 'slide' | 'air';

export interface PlayerHudState {
  moveState: MoveState;
  speed: number;
  grounded: boolean;
  sliding: boolean;
}
