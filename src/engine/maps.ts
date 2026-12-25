import * as THREE from 'three';
import { buildArena, buildWedgeGeometry } from './arena';
import {
  createBlockTexture,
  createBumpTexture,
  createContainerTexture,
  createCrateTexture,
  createFloorTexture,
  createGrassTexture,
  createLightBeamTexture,
  createRampTexture,
  createWoodDeckTexture,
} from './textures';
import type { ArenaData, BoxCollider, JumpPad, MapId, RadarRect, RampSurface } from './types';

export const MAP_ORDER: MapId[] = ['arena', 'docks', 'crossroads', 'big_arena'];

export const MAP_NAMES: Record<MapId, string> = {
  arena: 'ARENA',
  docks: 'DOCKS',
  crossroads: 'CROSSROADS',
  big_arena: 'BIG ARENA',
};

export function isValidMapId(id: unknown): id is MapId {
  return typeof id === 'string' && MAP_ORDER.includes(id as MapId);
}

interface BuilderHelpers {
  group: THREE.Group;
  colliders: BoxCollider[];
  ramps: RampSurface[];
  jumpPads: JumpPad[];
  addBox: (
    cx: number,
    minY: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    castShadow?: boolean
  ) => THREE.Mesh;
  addRamp: (ramp: RampSurface, mat?: THREE.Material) => void;
  addTrim: (cx: number, y: number, cz: number, w: number, h: number, d: number, color: number) => void;
  addJumpPad: (x: number, z: number, boostY?: number, y?: number, color?: number) => void;
  makeUpdate: () => (dt: number, elapsed: number) => void;
}

function createHelpers(): BuilderHelpers {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const ramps: RampSurface[] = [];
  const jumpPads: JumpPad[] = [];

  const defaultRampMat = new THREE.MeshStandardMaterial({
    map: createRampTexture('#64748b', 'rgba(255,212,59,0.55)'),
    bumpMap: createBumpTexture('ribs', 1, 2),
    bumpScale: 0.045,
    roughness: 0.56,
    metalness: 0.22,
  });

  const padBaseMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.4,
    metalness: 0.6,
  });

  const addBox = (
    cx: number,
    minY: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    castShadow = true
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, minY + h / 2, cz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);

    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY,
      maxY: minY + h,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });
    return mesh;
  };

  const addRamp = (ramp: RampSurface, mat: THREE.Material = defaultRampMat) => {
    ramps.push(ramp);
    const mesh = new THREE.Mesh(buildWedgeGeometry(ramp), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const addTrim = (cx: number, y: number, cz: number, w: number, h: number, d: number, color: number) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.5,
      roughness: 0.35,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, y, cz);
    group.add(mesh);
  };

  const beamTex = createLightBeamTexture();
  const addJumpPad = (x: number, z: number, boostY = 17.2, y = 0, color = 0x22d3ee) => {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.85, 0.24, 24), padBaseMat);
    base.position.set(x, y + 0.12, z);
    base.receiveShadow = true;
    group.add(base);

    const coreMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.45,
      roughness: 0.15,
    });
    const coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.08, 24), coreMat);
    coreMesh.position.set(x, y + 0.26, z);
    group.add(coreMesh);

    const beamMat = new THREE.MeshBasicMaterial({
      color,
      map: beamTex,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.28, 4.2, 20, 1, true), beamMat);
    beam.position.set(x, y + 2.38, z);
    group.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.38, 28), ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(x, y + 0.35, z);
    group.add(ringMesh);

    jumpPads.push({
      x,
      y,
      z,
      radius: 1.55,
      boostY,
      cooldown: 0,
      ringMesh,
      coreMesh,
    });
  };

  const makeUpdate = () => (dt: number, elapsed: number) => {
    for (let i = 0; i < jumpPads.length; i++) {
      const pad = jumpPads[i];
      if (pad.cooldown > 0) pad.cooldown -= dt;
      const phase = (elapsed * 1.6 + i * 0.35) % 1;
      pad.ringMesh.position.y = pad.y + 0.28 + phase * 1.6;
      const scale = 0.9 + phase * 0.35;
      pad.ringMesh.scale.set(scale, scale, 1);
      (pad.ringMesh.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.75;
    }
  };

  return { group, colliders, ramps, jumpPads, addBox, addRamp, addTrim, addJumpPad, makeUpdate };
}

/**
 * DOCKS — Golden-hour harbor pier with stacked colorful shipping containers
 */
function buildDocks(): ArenaData {
  const halfW = 26;
  const halfL = 40;
  const h = createHelpers();
  const radarFeatures: RadarRect[] = [];

  const deckBump = createBumpTexture('wood', 10, 16);
  const ribBump = createBumpTexture('ribs', 1, 1);
  const panelBump = createBumpTexture('panel', 1, 1);
  const deckMat = new THREE.MeshStandardMaterial({
    map: createWoodDeckTexture(10, 16),
    bumpMap: deckBump,
    bumpScale: 0.055,
    roughness: 0.76,
    metalness: 0.04,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.16,
    metalness: 0.62,
  });
  const cRed = new THREE.MeshStandardMaterial({ map: createContainerTexture('#b91c1c', '#991b1b'), bumpMap: ribBump, bumpScale: 0.09, roughness: 0.44, metalness: 0.35 });
  const cTeal = new THREE.MeshStandardMaterial({ map: createContainerTexture('#0f766e', '#115e59'), bumpMap: ribBump, bumpScale: 0.09, roughness: 0.44, metalness: 0.35 });
  const cOrange = new THREE.MeshStandardMaterial({ map: createContainerTexture('#c2410c', '#9a3412'), bumpMap: ribBump, bumpScale: 0.09, roughness: 0.44, metalness: 0.35 });
  const cNavy = new THREE.MeshStandardMaterial({ map: createContainerTexture('#1e3a8a', '#172554'), bumpMap: ribBump, bumpScale: 0.09, roughness: 0.44, metalness: 0.35 });
  const crateMat = new THREE.MeshStandardMaterial({ map: createCrateTexture('#eab308', '#a16207'), bumpMap: panelBump, bumpScale: 0.065, roughness: 0.58, metalness: 0.1 });
  const concreteMat = new THREE.MeshStandardMaterial({ map: createBlockTexture('#64748b', '#475569'), bumpMap: panelBump, bumpScale: 0.06, roughness: 0.62, metalness: 0.14 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.65 });

  // Surrounding ocean water
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), waterMat);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -1.6;
  ocean.receiveShadow = true;
  h.group.add(ocean);

  // Wooden pier deck
  const floor = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 2, 1.8, halfL * 2 + 2), deckMat);
  floor.position.set(0, -0.9, 0);
  floor.receiveShadow = true;
  h.group.add(floor);

  // Pier perimeter guard walls (low solid dock barriers)
  const wT = 2;
  const wH = 6.5;
  h.addBox(0, 0, -halfL - wT / 2, halfW * 2 + wT * 2, wH, wT, concreteMat, false);
  h.addBox(0, 0, halfL + wT / 2, halfW * 2 + wT * 2, wH, wT, concreteMat, false);
  h.addBox(-halfW - wT / 2, 0, 0, wT, wH, halfL * 2, railMat, false);
  h.addBox(halfW + wT / 2, 0, 0, wT, wH, halfL * 2, railMat, false);

  h.addTrim(0, 0.02, 0, halfW * 2, 0.04, 0.4, 0xf97316);

  // Central shipping container bridge platform
  h.addBox(0, 0, 0, 12, 2.8, 10, cOrange);
  radarFeatures.push({ minX: -6, maxX: 6, minZ: -5, maxZ: 5, fill: 'rgba(249, 115, 22, 0.35)', stroke: 'rgba(251, 146, 60, 0.7)' });

  h.addRamp({ minX: -3.2, maxX: 3.2, minZ: 5, maxZ: 12.5, axis: 'z', lowY: 0, highY: 2.8, direction: -1 });
  h.addRamp({ minX: -3.2, maxX: 3.2, minZ: -12.5, maxZ: -5, axis: 'z', lowY: 0, highY: 2.8, direction: 1 });
  // Low cargo crates on central bridge
  h.addBox(-4.2, 2.8, 0, 2.0, 1.5, 4.0, crateMat);
  h.addBox(4.2, 2.8, 0, 2.0, 1.5, 4.0, crateMat);

  // Symmetric harbor shipping containers flanking left & right lanes
  for (const side of [-1, 1]) {
    const xOuter = side * 18.5;
    // Tall outer lane container (roof reachable via jump pads!)
    h.addBox(xOuter, 0, 0, 5.2, 3.8, 16, side === -1 ? cTeal : cNavy);
    radarFeatures.push({ minX: xOuter - 2.6, maxX: xOuter + 2.6, minZ: -8, maxZ: 8, fill: 'rgba(20, 184, 166, 0.28)' });

    // Staggered containers on each half
    for (const zDir of [-1, 1]) {
      const mat = zDir === 1 ? cNavy : cRed;
      h.addBox(side * 12, 0, zDir * 19, 4.6, 3.2, 11, mat);
      radarFeatures.push({
        minX: side * 12 - 2.3,
        maxX: side * 12 + 2.3,
        minZ: zDir * 19 - 5.5,
        maxZ: zDir * 19 + 5.5,
        fill: 'rgba(239, 68, 68, 0.24)',
      });
      // Crate ramp step & peek cover
      h.addBox(side * 19.5, 0, zDir * 24, 3.2, 2.2, 3.2, crateMat);
      h.addBox(side * 4.8, 0, zDir * 25.5, 3.6, 1.9, 2.0, concreteMat);
    }
  }

  // Harbor Jump Pads (launch onto containers & mid bridge)
  h.addJumpPad(-17.8, 13.5, 18.2, 0, 0xf97316);
  h.addJumpPad(17.8, 13.5, 18.2, 0, 0xf97316);
  h.addJumpPad(-17.8, -13.5, 18.2, 0, 0xf97316);
  h.addJumpPad(17.8, -13.5, 18.2, 0, 0xf97316);

  // Decorative distant cargo cranes & lighthouse outside the pier
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.65 });
  for (const cx of [-44, 44]) {
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 34, 2.5), craneMat);
    leg1.position.set(cx, 15, -18);
    h.group.add(leg1);
    const leg2 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 34, 2.5), craneMat);
    leg2.position.set(cx, 15, 18);
    h.group.add(leg2);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(24, 2.4, 4.0), craneMat);
    boom.position.set(cx + (cx < 0 ? 6 : -6), 31, 0);
    h.group.add(boom);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 42), craneMat);
    rail.position.set(cx, 31, 0);
    h.group.add(rail);
  }
  const ship = new THREE.Mesh(new THREE.BoxGeometry(22, 10, 68), cRed);
  ship.position.set(-56, 3, -4);
  h.group.add(ship);

  return {
    id: 'docks',
    name: 'DOCKS',
    halfW,
    halfL,
    radarRange: 46,
    radarFeatures,
    atmosphere: {
      skyTop: '#0369a1',
      skyMid: '#38bdf8',
      skyHorizon: '#fed7aa',
      skyHaze: '#fde68a',
      groundBounce: '#0c4a6e',
      fogColor: 0xfde2c5,
      fogNear: 78,
      fogFar: 210,
      hemiSky: 0xffedd5,
      hemiGround: 0x0c4a6e,
      hemiIntensity: 1.0,
      sunColor: 0xffd8a8,
      sunIntensity: 1.65,
      sunPos: [-48, 38, 34],
    },
    group: h.group,
    colliders: h.colliders,
    ramps: h.ramps,
    jumpPads: h.jumpPads,
    playerSpawn: { x: 0, y: 0, z: 33, yaw: 0 },
    botSpawn: { x: 0, y: 0, z: -33, yaw: Math.PI },
    update: h.makeUpdate(),
  };
}

/**
 * CROSSROADS — Vibrant retro Roblox-style town plaza with 4-way central tower
 */
function buildCrossroads(): ArenaData {
  const halfW = 32;
  const halfL = 32;
  const h = createHelpers();
  const radarFeatures: RadarRect[] = [];

  const grassBump = createBumpTexture('grid', 12, 12);
  const roadBump = createBumpTexture('grid', 4, 4);
  const panelBump = createBumpTexture('panel', 1, 1);

  const grassMat = new THREE.MeshStandardMaterial({
    map: createGrassTexture(12, 12),
    bumpMap: grassBump,
    bumpScale: 0.04,
    roughness: 0.78,
    metalness: 0.02,
  });
  const roadMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#475569', 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0.04)', 4, 4),
    bumpMap: roadBump,
    bumpScale: 0.035,
    roughness: 0.58,
    metalness: 0.12,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#cbd5e1', '#94a3b8'),
    bumpMap: panelBump,
    bumpScale: 0.055,
    roughness: 0.6,
    metalness: 0.12,
  });
  const darkStone = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#334155', '#1e293b', '#facc15'),
    bumpMap: panelBump,
    bumpScale: 0.06,
    roughness: 0.48,
    metalness: 0.24,
  });
  const houseBlue = new THREE.MeshStandardMaterial({ map: createBlockTexture('#3b82f6', '#1d4ed8'), bumpMap: panelBump, bumpScale: 0.05, roughness: 0.48, metalness: 0.16 });
  const houseRed = new THREE.MeshStandardMaterial({ map: createBlockTexture('#ef4444', '#b91c1c'), bumpMap: panelBump, bumpScale: 0.05, roughness: 0.48, metalness: 0.16 });
  const houseGreen = new THREE.MeshStandardMaterial({ map: createBlockTexture('#10b981', '#047857'), bumpMap: panelBump, bumpScale: 0.05, roughness: 0.48, metalness: 0.16 });
  const houseYellow = new THREE.MeshStandardMaterial({ map: createBlockTexture('#f59e0b', '#d97706'), bumpMap: panelBump, bumpScale: 0.05, roughness: 0.48, metalness: 0.16 });

  // Green studded grass base
  const floor = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 2, 1, halfL * 2 + 2), grassMat);
  floor.position.set(0, -0.5, 0);
  floor.receiveShadow = true;
  h.group.add(floor);

  // Classic "+" crossroad asphalt lanes
  const roadNS = new THREE.Mesh(new THREE.BoxGeometry(14, 0.06, halfL * 2), roadMat);
  roadNS.position.set(0, 0.02, 0);
  roadNS.receiveShadow = true;
  h.group.add(roadNS);
  const roadEW = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.06, 14), roadMat);
  roadEW.position.set(0, 0.02, 0);
  roadEW.receiveShadow = true;
  h.group.add(roadEW);
  radarFeatures.push({ minX: -7, maxX: 7, minZ: -halfL, maxZ: halfL, fill: 'rgba(148, 163, 184, 0.22)' });
  radarFeatures.push({ minX: -halfW, maxX: halfW, minZ: -7, maxZ: 7, fill: 'rgba(148, 163, 184, 0.22)' });

  // Perimeter stone walls
  const wT = 2;
  const wH = 8;
  h.addBox(0, 0, -halfL - wT / 2, halfW * 2 + wT * 2, wH, wT, stoneMat, false);
  h.addBox(0, 0, halfL + wT / 2, halfW * 2 + wT * 2, wH, wT, stoneMat, false);
  h.addBox(-halfW - wT / 2, 0, 0, wT, wH, halfL * 2, stoneMat, false);
  h.addBox(halfW + wT / 2, 0, 0, wT, wH, halfL * 2, stoneMat, false);

  // === Central 4-Way Crossroads Platform ===
  h.addBox(0, 0, 0, 14, 3.2, 14, darkStone);
  radarFeatures.push({ minX: -7, maxX: 7, minZ: -7, maxZ: 7, fill: 'rgba(250, 204, 21, 0.25)', stroke: 'rgba(250, 204, 21, 0.65)' });

  // 4 cardinal ramps (N, S, E, W)
  h.addRamp({ minX: -3.2, maxX: 3.2, minZ: 7, maxZ: 15, axis: 'z', lowY: 0, highY: 3.2, direction: -1 });
  h.addRamp({ minX: -3.2, maxX: 3.2, minZ: -15, maxZ: -7, axis: 'z', lowY: 0, highY: 3.2, direction: 1 });
  h.addRamp({ minX: 7, maxX: 15, minZ: -3.2, maxZ: 3.2, axis: 'x', lowY: 0, highY: 3.2, direction: -1 });
  h.addRamp({ minX: -15, maxX: -7, minZ: -3.2, maxZ: 3.2, axis: 'x', lowY: 0, highY: 3.2, direction: 1 });

  // Corner battlements on central tower
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      h.addBox(sx * 5.6, 3.2, sz * 5.6, 2.4, 2.2, 2.4, stoneMat);
    }
  }

  // === 4 Classic Colorful Corner Houses (Walkable Roof Balconies!) ===
  const corners: [number, number, THREE.Material][] = [
    [-20, 20, houseBlue],
    [20, 20, houseYellow],
    [-20, -20, houseGreen],
    [20, -20, houseRed],
  ];
  for (const [cx, cz, mat] of corners) {
    h.addBox(cx, 0, cz, 10, 3.6, 10, mat);
    // Roof trim cap
    h.addTrim(cx, 3.68, cz, 10.2, 0.16, 10.2, 0xffffff);
    // Cover block on top
    h.addBox(cx + (cx > 0 ? -2.8 : 2.8), 3.6, cz + (cz > 0 ? -2.8 : 2.8), 2.2, 1.5, 2.2, stoneMat);
    radarFeatures.push({ minX: cx - 5, maxX: cx + 5, minZ: cz - 5, maxZ: cz + 5, fill: 'rgba(148, 163, 184, 0.25)' });
  }

  // Low street barriers shielding spawns along north/south road
  for (const zDir of [-1, 1]) {
    h.addBox(0, 0, zDir * 20.5, 7.2, 1.7, 1.4, zDir === 1 ? houseBlue : houseRed);
  }

  // 4 Jump Pads near corner balconies
  h.addJumpPad(-12.5, 19.5, 18.0, 0, 0x4ade80);
  h.addJumpPad(12.5, 19.5, 18.0, 0, 0x4ade80);
  h.addJumpPad(-12.5, -19.5, 18.0, 0, 0x4ade80);
  h.addJumpPad(12.5, -19.5, 18.0, 0, 0x4ade80);

  // Retro blocky hills around outside
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.9 });
  const hills = [
    [-50, -30, 22, 22, 24],
    [52, -26, 20, 28, 22],
    [-48, 34, 24, 18, 22],
    [48, 36, 22, 24, 24],
    [0, -54, 42, 20, 18],
    [0, 54, 42, 20, 18],
  ];
  for (const [hx, hz, hw, hh, hd] of hills) {
    const hill = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, hd), hillMat);
    hill.position.set(hx, hh / 2 - 2, hz);
    h.group.add(hill);
  }

  return {
    id: 'crossroads',
    name: 'CROSSROADS',
    halfW,
    halfL,
    radarRange: 44,
    radarFeatures,
    atmosphere: {
      skyTop: '#2563eb',
      skyMid: '#60a5fa',
      skyHorizon: '#dcfce7',
      skyHaze: '#f0fdf4',
      groundBounce: '#15803d',
      fogColor: 0xd1fae5,
      fogNear: 72,
      fogFar: 185,
      hemiSky: 0xe0f2fe,
      hemiGround: 0x16a34a,
      hemiIntensity: 1.05,
      sunColor: 0xfffbeb,
      sunIntensity: 1.5,
      sunPos: [32, 62, 22],
    },
    group: h.group,
    colliders: h.colliders,
    ramps: h.ramps,
    jumpPads: h.jumpPads,
    playerSpawn: { x: 0, y: 0, z: 26, yaw: 0 },
    botSpawn: { x: 0, y: 0, z: -26, yaw: Math.PI },
    update: h.makeUpdate(),
  };
}

/**
 * BIG ARENA — Massive pro-scale stadium for Sniper duels, long slides & 6 jump pads
 */
function buildBigArena(): ArenaData {
  const halfW = 40;
  const halfL = 52;
  const h = createHelpers();
  const radarFeatures: RadarRect[] = [];

  const floorBump = createBumpTexture('grid', 20, 26);
  const deckBump = createBumpTexture('grid', 6, 4);
  const panelBump = createBumpTexture('panel', 1, 1);

  const floorMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#1e293b', 'rgba(56,189,248,0.18)', 'rgba(255,255,255,0.06)', 20, 26),
    bumpMap: floorBump,
    bumpScale: 0.035,
    roughness: 0.46,
    metalness: 0.28,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#334155', 'rgba(250,204,21,0.2)', 'rgba(255,255,255,0.07)', 6, 4),
    bumpMap: deckBump,
    bumpScale: 0.04,
    roughness: 0.42,
    metalness: 0.32,
  });
  const wallBlue = new THREE.MeshStandardMaterial({ map: createBlockTexture('#1d4ed8', '#1e40af', '#38bdf8'), bumpMap: panelBump, bumpScale: 0.055, roughness: 0.4, metalness: 0.26 });
  const wallRed = new THREE.MeshStandardMaterial({ map: createBlockTexture('#b91c1c', '#991b1b', '#fb7185'), bumpMap: panelBump, bumpScale: 0.055, roughness: 0.4, metalness: 0.26 });
  const concrete = new THREE.MeshStandardMaterial({ map: createBlockTexture('#64748b', '#475569'), bumpMap: panelBump, bumpScale: 0.06, roughness: 0.58, metalness: 0.16 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.32, metalness: 0.65 });
  const yellowCrate = new THREE.MeshStandardMaterial({ map: createCrateTexture('#f59e0b', '#b45309'), bumpMap: panelBump, bumpScale: 0.065, roughness: 0.52, metalness: 0.14 });

  // Stadium floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 2, 1, halfL * 2 + 2), floorMat);
  floor.position.set(0, -0.5, 0);
  floor.receiveShadow = true;
  h.group.add(floor);

  // Center neon field markings
  h.addTrim(0, 0.03, 0, halfW * 2, 0.05, 0.5, 0xfbbf24);
  h.addTrim(0, 0.03, 32, 28, 0.05, 0.35, 0x38bdf8);
  h.addTrim(0, 0.03, -32, 28, 0.05, 0.35, 0xf87171);

  // High stadium perimeter walls
  const wT = 2.5;
  const wH = 14;
  h.addBox(0, 0, -halfL - wT / 2, halfW * 2 + wT * 2, wH, wT, concrete, false);
  h.addBox(0, 0, halfL + wT / 2, halfW * 2 + wT * 2, wH, wT, concrete, false);
  h.addBox(-halfW - wT / 2, 0, 0, wT, wH, halfL * 2, concrete, false);
  h.addBox(halfW + wT / 2, 0, 0, wT, wH, halfL * 2, concrete, false);
  h.addTrim(0, wH + 0.2, -halfL - 1.2, halfW * 2 + 4, 0.4, 2.4, 0xf87171);
  h.addTrim(0, wH + 0.2, halfL + 1.2, halfW * 2 + 4, 0.4, 2.4, 0x38bdf8);

  // === Grand Central Fortress Platform ===
  h.addBox(0, 0, 0, 26, 4.0, 20, deckMat);
  h.addTrim(0, 3.98, 10.08, 26.2, 0.22, 0.16, 0x38bdf8);
  h.addTrim(0, 3.98, -10.08, 26.2, 0.22, 0.16, 0xf87171);
  radarFeatures.push({ minX: -13, maxX: 13, minZ: -10, maxZ: 10, fill: 'rgba(251, 191, 36, 0.2)', stroke: 'rgba(251, 191, 36, 0.55)' });

  // Wide central ramps
  h.addRamp({ minX: -5.5, maxX: 5.5, minZ: 10, maxZ: 21, axis: 'z', lowY: 0, highY: 4.0, direction: -1 });
  h.addRamp({ minX: -5.5, maxX: 5.5, minZ: -21, maxZ: -10, axis: 'z', lowY: 0, highY: 4.0, direction: 1 });

  // Cover walls on central deck
  h.addBox(-8.5, 4.0, 0, 2.4, 2.4, 7.5, darkMetal);
  h.addBox(8.5, 4.0, 0, 2.4, 2.4, 7.5, darkMetal);
  h.addBox(0, 4.0, 0, 3.2, 1.5, 3.2, yellowCrate);

  // === Full-length Side Elevated Balconies ===
  for (const side of [-1, 1]) {
    const bx = side * 32;
    h.addBox(bx, 0, 0, 9.5, 3.2, 56, deckMat);
    radarFeatures.push({ minX: bx - 4.75, maxX: bx + 4.75, minZ: -28, maxZ: 28, fill: 'rgba(148, 163, 184, 0.2)' });

    h.addRamp({ minX: bx - 3.5, maxX: bx + 3.5, minZ: 28, maxZ: 38, axis: 'z', lowY: 0, highY: 3.2, direction: -1 });
    h.addRamp({ minX: bx - 3.5, maxX: bx + 3.5, minZ: -38, maxZ: -28, axis: 'z', lowY: 0, highY: 3.2, direction: 1 });

    // Balcony sniper pillars
    h.addBox(bx, 3.2, 0, 2.6, 3.8, 2.6, concrete);
    h.addBox(bx - side * 2.4, 3.2, 16, 2.0, 1.7, 3.0, yellowCrate);
    h.addBox(bx - side * 2.4, 3.2, -16, 2.0, 1.7, 3.0, yellowCrate);
  }

  // Symmetric tactical cover across mid & spawn zones
  for (const zDir of [-1, 1]) {
    const teamMat = zDir === 1 ? wallBlue : wallRed;
    h.addBox(0, 0, zDir * 33.5, 13, 2.2, 1.8, teamMat);
    h.addBox(-16, 0, zDir * 32, 3.8, 5.2, 3.8, concrete);
    h.addBox(16, 0, zDir * 32, 3.8, 5.2, 3.8, concrete);
    h.addBox(-16, 0, zDir * 17, 2.8, 2.1, 2.8, yellowCrate);
    h.addBox(16, 0, zDir * 17, 2.8, 2.1, 2.8, yellowCrate);
    h.addBox(0, 0, zDir * 50, 18, 5.0, 1.0, teamMat, false);
  }

  // 6 High-Boost Jump Pads for huge aerial mobility!
  const pads: [number, number][] = [
    [-21, 24],
    [21, 24],
    [-21, -24],
    [21, -24],
    [-20, 0],
    [20, 0],
  ];
  for (const [px, pz] of pads) {
    h.addJumpPad(px, pz, 20.5, 0, 0xa855f7);
  }

  // Towering stadium floodlight pillars outside walls
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 1.5,
  });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(2.5, 42, 2.5), darkMetal);
      pole.position.set(sx * 50, 20, sz * 60);
      h.group.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 2.5), lampMat);
      head.position.set(sx * 48, 41, sz * 58);
      h.group.add(head);
    }
  }

  return {
    id: 'big_arena',
    name: 'BIG ARENA',
    halfW,
    halfL,
    radarRange: 64,
    radarFeatures,
    atmosphere: {
      skyTop: '#0f172a',
      skyMid: '#312e81',
      skyHorizon: '#6366f1',
      skyHaze: '#818cf8',
      groundBounce: '#1e1b4b',
      fogColor: 0x312e81,
      fogNear: 95,
      fogFar: 250,
      hemiSky: 0x818cf8,
      hemiGround: 0x1e293b,
      hemiIntensity: 1.05,
      sunColor: 0xe0e7ff,
      sunIntensity: 1.35,
      sunPos: [44, 72, 34],
    },
    group: h.group,
    colliders: h.colliders,
    ramps: h.ramps,
    jumpPads: h.jumpPads,
    playerSpawn: { x: 0, y: 0, z: 44, yaw: 0 },
    botSpawn: { x: 0, y: 0, z: -44, yaw: Math.PI },
    update: h.makeUpdate(),
  };
}

export function buildMap(id: MapId): ArenaData {
  switch (id) {
    case 'docks':
      return buildDocks();
    case 'crossroads':
      return buildCrossroads();
    case 'big_arena':
      return buildBigArena();
    case 'arena':
    default:
      return buildArena();
  }
}
