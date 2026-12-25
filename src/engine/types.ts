import type * as THREE from 'three';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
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
  group: THREE.Group;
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
