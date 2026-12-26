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
import type { ArenaData, BoxCollider, JumpPad, MapId, RadarRect, RampSurface, SurfaceMaterial } from './types';

export const MAP_ORDER: MapId[] = ['arena', 'docks', 'crossroads', 'big_arena', 'sky_citadel', 'neon_bazaar'];

export const MAP_NAMES: Record<MapId, string> = {
  arena: 'ARENA',
  docks: 'DOCKS',
  crossroads: 'CROSSROADS',
  big_arena: 'BIG ARENA',
  sky_citadel: 'SKY CITADEL',
  neon_bazaar: 'NEON BAZAAR',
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
    castShadow?: boolean,
    surface?: SurfaceMaterial
  ) => THREE.Mesh;
  addRamp: (ramp: RampSurface, mat?: THREE.Material, surface?: SurfaceMaterial) => void;
  addTrim: (cx: number, y: number, cz: number, w: number, h: number, d: number, color: number) => void;
  addJumpPad: (x: number, z: number, boostY?: number, y?: number, color?: number) => void;
  makeUpdate: (extra?: (dt: number, elapsed: number) => void) => (dt: number, elapsed: number) => void;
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

  const inferSurfaceFromMaterial = (mat: THREE.Material): SurfaceMaterial => {
    const tagged = (mat.userData as { surface?: SurfaceMaterial } | undefined)?.surface;
    if (tagged) return tagged;
    const std = mat as THREE.MeshStandardMaterial;
    if (std && typeof std.metalness === 'number') {
      if (std.metalness >= 0.3) return 'metal';
      if (std.metalness <= 0.1 && (std.roughness ?? 0.5) >= 0.55) return 'wood';
    }
    return 'concrete';
  };

  const addBox = (
    cx: number,
    minY: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    castShadow = true,
    surface?: SurfaceMaterial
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
      material: surface ?? inferSurfaceFromMaterial(mat),
    });
    return mesh;
  };

  const addRamp = (ramp: RampSurface, mat: THREE.Material = defaultRampMat, surface: SurfaceMaterial = 'metal') => {
    ramps.push({ ...ramp, material: ramp.material ?? surface });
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
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.85, 0.24, 36), padBaseMat);
    base.position.set(x, y + 0.12, z);
    base.receiveShadow = true;
    group.add(base);

    const coreMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.45,
      roughness: 0.15,
    });
    const coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.08, 36), coreMat);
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
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.28, 4.2, 32, 1, true), beamMat);
    beam.position.set(x, y + 2.38, z);
    group.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.38, 40), ringMat);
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

  const makeUpdate = (extra?: (dt: number, elapsed: number) => void) => (dt: number, elapsed: number) => {
    for (let i = 0; i < jumpPads.length; i++) {
      const pad = jumpPads[i];
      if (pad.cooldown > 0) pad.cooldown -= dt;
      const phase = (elapsed * 1.6 + i * 0.35) % 1;
      pad.ringMesh.position.y = pad.y + 0.28 + phase * 1.6;
      const scale = 0.9 + phase * 0.35;
      pad.ringMesh.scale.set(scale, scale, 1);
      (pad.ringMesh.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.75;
    }
    extra?.(dt, elapsed);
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
  cRed.userData.surface = 'metal';
  cTeal.userData.surface = 'metal';
  cOrange.userData.surface = 'metal';
  cNavy.userData.surface = 'metal';
  railMat.userData.surface = 'metal';
  crateMat.userData.surface = 'wood';
  concreteMat.userData.surface = 'concrete';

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
    floorMaterial: 'wood',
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
  stoneMat.userData.surface = 'concrete';
  darkStone.userData.surface = 'concrete';
  houseBlue.userData.surface = 'wood';
  houseRed.userData.surface = 'wood';
  houseGreen.userData.surface = 'wood';
  houseYellow.userData.surface = 'wood';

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
    floorMaterial: 'concrete',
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
  deckMat.userData.surface = 'metal';
  darkMetal.userData.surface = 'metal';
  yellowCrate.userData.surface = 'wood';
  concrete.userData.surface = 'concrete';
  wallBlue.userData.surface = 'concrete';
  wallRed.userData.surface = 'concrete';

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
    floorMaterial: 'concrete',
    colliders: h.colliders,
    ramps: h.ramps,
    jumpPads: h.jumpPads,
    playerSpawn: { x: 0, y: 0, z: 44, yaw: 0 },
    botSpawn: { x: 0, y: 0, z: -44, yaw: Math.PI },
    update: h.makeUpdate(),
  };
}

/**
 * SKY CITADEL — Floating sunlit marble temple high above a golden sea of clouds
 */
function buildSkyCitadel(): ArenaData {
  const halfW = 30;
  const halfL = 36;
  const h = createHelpers();
  const radarFeatures: RadarRect[] = [];

  const floorBump = createBumpTexture('grid', 12, 14);
  const panelBump = createBumpTexture('panel', 1, 1);

  const marbleFloor = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#f8fafc', 'rgba(245,158,11,0.34)', 'rgba(14,165,233,0.16)', 12, 14),
    bumpMap: floorBump,
    bumpScale: 0.025,
    roughness: 0.32,
    metalness: 0.16,
  });
  const marbleBlock = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#f1f5f9', '#cbd5e1', '#f59e0b'),
    bumpMap: panelBump,
    bumpScale: 0.04,
    roughness: 0.36,
    metalness: 0.18,
  });
  const azureStone = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#0284c7', '#0369a1', '#fbbf24'),
    bumpMap: panelBump,
    bumpScale: 0.04,
    roughness: 0.38,
    metalness: 0.26,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.22,
    roughness: 0.22,
    metalness: 0.88,
  });
  marbleBlock.userData.surface = 'concrete';
  azureStone.userData.surface = 'concrete';
  goldMat.userData.surface = 'metal';
  const skyGlassMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.28,
    roughness: 0.1,
    metalness: 0.35,
  });
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffedd5,
    emissiveIntensity: 0.2,
    roughness: 0.92,
    metalness: 0,
  });

  // Main floating island deck + sculpted underside spire
  const deck = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 2, 2.2, halfL * 2 + 2), marbleFloor);
  deck.position.set(0, -1.1, 0);
  deck.receiveShadow = true;
  h.group.add(deck);

  const underRock = new THREE.Mesh(
    new THREE.ConeGeometry(halfW * 1.15, 28, 10),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85, metalness: 0.05 })
  );
  underRock.rotation.x = Math.PI;
  underRock.position.set(0, -16.2, 0);
  h.group.add(underRock);

  // Perimeter translucent crystal barriers with golden marble pillars (open sky panorama!)
  const wT = 1.4;
  const wH = 5.4;
  h.addBox(0, 0, -halfL - wT / 2, halfW * 2 + wT * 2, wH, wT, skyGlassMat, false);
  h.addBox(0, 0, halfL + wT / 2, halfW * 2 + wT * 2, wH, wT, skyGlassMat, false);
  h.addBox(-halfW - wT / 2, 0, 0, wT, wH, halfL * 2, skyGlassMat, false);
  h.addBox(halfW + wT / 2, 0, 0, wT, wH, halfL * 2, skyGlassMat, false);
  h.addTrim(0, 0.06, -halfL, halfW * 2, 0.14, 0.6, 0xfbbf24);
  h.addTrim(0, 0.06, halfL, halfW * 2, 0.14, 0.6, 0xfbbf24);

  for (const px of [-halfW, -15, 0, 15, halfW]) {
    for (const pz of [-halfL, halfL]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(2.0, 7.6, 2.0), marbleBlock);
      col.position.set(px, 3.8, pz);
      h.group.add(col);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 2.6), goldMat);
      cap.position.set(px, 7.75, pz);
      h.group.add(cap);
    }
  }

  // Central Stepped Sanctuary Altar + Floating Golden Halo Obelisk
  h.addBox(0, 0, 0, 16, 1.4, 16, marbleBlock);
  h.addBox(0, 1.4, 0, 9.5, 1.8, 9.5, azureStone);
  h.addTrim(0, 3.24, 0, 9.8, 0.14, 9.8, 0xfbbf24);
  radarFeatures.push({
    minX: -8,
    maxX: 8,
    minZ: -8,
    maxZ: 8,
    fill: 'rgba(251, 191, 36, 0.25)',
    stroke: 'rgba(251, 191, 36, 0.72)',
  });

  // 4 cardinal ramps ascending to the stepped sanctuary
  h.addRamp({ minX: -3.2, maxX: 3.2, minZ: 8, maxZ: 12.2, axis: 'z', lowY: 0, highY: 1.4, direction: -1 });
  h.addRamp({ minX: -3.2, maxX: 3.2, minZ: -12.2, maxZ: -8, axis: 'z', lowY: 0, highY: 1.4, direction: 1 });
  h.addRamp({ minX: 8, maxX: 12.2, minZ: -3.2, maxZ: 3.2, axis: 'x', lowY: 0, highY: 1.4, direction: -1 });
  h.addRamp({ minX: -12.2, maxX: -8, minZ: -3.2, maxZ: 3.2, axis: 'x', lowY: 0, highY: 1.4, direction: 1 });
  // Inner sanctuary golden ramps
  h.addRamp({ minX: -2.4, maxX: 2.4, minZ: 4.75, maxZ: 8.0, axis: 'z', lowY: 1.4, highY: 3.2, direction: -1 });
  h.addRamp({ minX: -2.4, maxX: 2.4, minZ: -8.0, maxZ: -4.75, axis: 'z', lowY: 1.4, highY: 3.2, direction: 1 });

  // Central floating radiant crystal + dual rotating golden halo rings
  const haloA = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.22, 16, 64), goldMat);
  haloA.position.set(0, 10.6, 0);
  haloA.rotation.x = Math.PI / 2.6;
  h.group.add(haloA);

  const haloB = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.16, 16, 56), goldMat);
  haloB.position.set(0, 10.6, 0);
  haloB.rotation.z = Math.PI / 3;
  h.group.add(haloB);

  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.65, 0),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
      roughness: 0.1,
      metalness: 0.6,
    })
  );
  crystal.position.set(0, 10.6, 0);
  h.group.add(crystal);

  // 4 elevated Marble Sniper Terraces in corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * 21;
      const tz = sz * 22;
      h.addBox(tx, 0, tz, 11, 3.6, 11, marbleBlock);
      h.addTrim(tx, 3.66, tz, 11.2, 0.16, 11.2, 0xfbbf24);
      // Corner cover plinth on terrace
      h.addBox(tx - sx * 3.0, 3.6, tz - sz * 2.4, 2.2, 1.9, 2.2, azureStone);
      radarFeatures.push({
        minX: tx - 5.5,
        maxX: tx + 5.5,
        minZ: tz - 5.5,
        maxZ: tz + 5.5,
        fill: 'rgba(186, 230, 253, 0.24)',
        stroke: 'rgba(56, 189, 248, 0.55)',
      });
      // Outer terrace ramp leading inward toward mid
      h.addRamp({
        minX: sx > 0 ? tx - 11.5 : tx + 5.5,
        maxX: sx > 0 ? tx - 5.5 : tx + 11.5,
        minZ: tz - 2.6,
        maxZ: tz + 2.6,
        axis: 'x',
        lowY: 0,
        highY: 3.6,
        direction: sx > 0 ? 1 : -1,
      });
    }
  }

  // Spawn arch pillars & tactical waist-high shields
  for (const zDir of [-1, 1]) {
    h.addBox(0, 0, zDir * 24.5, 9.0, 2.0, 1.4, azureStone);
    h.addBox(-8.5, 0, zDir * 26.5, 2.2, 5.2, 2.2, marbleBlock);
    h.addBox(8.5, 0, zDir * 26.5, 2.2, 5.2, 2.2, marbleBlock);
    h.addBox(0, 5.2, zDir * 26.5, 19.2, 1.2, 2.2, goldMat);
  }

  // 4 Sky-Lift Jump Pads for exhilarating airborne duels
  h.addJumpPad(-17, 0, 19.2, 0, 0xfbbf24);
  h.addJumpPad(17, 0, 19.2, 0, 0xfbbf24);
  h.addJumpPad(0, 17, 17.5, 0, 0x38bdf8);
  h.addJumpPad(0, -17, 17.5, 0, 0x38bdf8);

  // Drifting sea of clouds below & surrounding islands
  const clouds: THREE.Mesh[] = [];
  const cloudCoords: [number, number, number, number, number, number][] = [
    [-48, -9, -22, 26, 5, 20],
    [52, -11, -18, 28, 6, 22],
    [-44, -8, 28, 24, 5, 24],
    [48, -10, 32, 30, 5, 22],
    [0, -14, -56, 48, 7, 26],
    [0, -13, 56, 46, 7, 26],
    [-22, -16, 4, 34, 6, 30],
    [24, -15, -6, 32, 6, 28],
    [-68, 12, -38, 22, 4, 18],
    [70, 16, 28, 24, 4, 16],
  ];
  for (const [cx, cy, cz, sx, sy, sz] of cloudCoords) {
    const cloud = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), cloudMat);
    cloud.position.set(cx, cy, cz);
    cloud.scale.set(sx, sy, sz);
    cloud.userData.baseX = cx;
    h.group.add(cloud);
    clouds.push(cloud);
  }

  return {
    id: 'sky_citadel',
    name: 'SKY CITADEL',
    halfW,
    halfL,
    radarRange: 44,
    radarFeatures,
    atmosphere: {
      skyTop: '#0284c7',
      skyMid: '#7dd3fc',
      skyHorizon: '#ffedd5',
      skyHaze: '#fef3c7',
      groundBounce: '#e0f2fe',
      fogColor: 0xe0f2fe,
      fogNear: 78,
      fogFar: 225,
      hemiSky: 0xffffff,
      hemiGround: 0xfde68a,
      hemiIntensity: 1.12,
      sunColor: 0xfffbeb,
      sunIntensity: 1.55,
      sunPos: [38, 64, 24],
    },
    group: h.group,
    floorMaterial: 'concrete',
    colliders: h.colliders,
    ramps: h.ramps,
    jumpPads: h.jumpPads,
    playerSpawn: { x: 0, y: 0, z: 31, yaw: 0 },
    botSpawn: { x: 0, y: 0, z: -31, yaw: Math.PI },
    update: h.makeUpdate((_dt, elapsed) => {
      haloA.rotation.z = elapsed * 0.45;
      haloB.rotation.y = -elapsed * 0.72;
      haloB.rotation.x = Math.sin(elapsed * 0.8) * 0.35;
      crystal.rotation.y = elapsed * 1.1;
      crystal.position.y = 10.6 + Math.sin(elapsed * 1.8) * 0.45;
      for (let i = 0; i < clouds.length; i++) {
        clouds[i].position.x = (clouds[i].userData.baseX as number) + Math.sin(elapsed * 0.14 + i) * 3.5;
      }
    }),
  };
}

/**
 * NEON BAZAAR — Synthwave twilight rooftop & glowing cyber arcade marketplace
 */
function buildNeonBazaar(): ArenaData {
  const halfW = 28;
  const halfL = 38;
  const h = createHelpers();
  const radarFeatures: RadarRect[] = [];

  const floorBump = createBumpTexture('grid', 14, 18);
  const panelBump = createBumpTexture('panel', 1, 1);

  const wetFloor = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#120c24', 'rgba(236,72,153,0.38)', 'rgba(34,211,238,0.22)', 14, 18),
    bumpMap: floorBump,
    bumpScale: 0.03,
    roughness: 0.24,
    metalness: 0.56,
  });
  const catwalkMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#1e1b4b', 'rgba(34,211,238,0.4)', 'rgba(236,72,153,0.18)', 4, 10),
    bumpMap: floorBump,
    bumpScale: 0.03,
    roughness: 0.28,
    metalness: 0.52,
  });
  const stallPink = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#831843', '#500724', '#f472b6'),
    bumpMap: panelBump,
    bumpScale: 0.045,
    roughness: 0.34,
    metalness: 0.38,
  });
  const stallCyan = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#0e7490', '#164e63', '#22d3ee'),
    bumpMap: panelBump,
    bumpScale: 0.045,
    roughness: 0.34,
    metalness: 0.38,
  });
  const obsidian = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#1e1b4b', '#0f172a', '#a855f7'),
    bumpMap: panelBump,
    bumpScale: 0.045,
    roughness: 0.3,
    metalness: 0.52,
  });
  catwalkMat.userData.surface = 'metal';
  obsidian.userData.surface = 'metal';
  stallPink.userData.surface = 'wood';
  stallCyan.userData.surface = 'wood';
  const pinkGlow = new THREE.MeshStandardMaterial({
    color: 0xf472b6,
    emissive: 0xec4899,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const cyanGlow = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });

  // Reflective dark synthwave deck
  const floor = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 2, 1.4, halfL * 2 + 2), wetFloor);
  floor.position.set(0, -0.7, 0);
  floor.receiveShadow = true;
  h.group.add(floor);

  // Perimeter dark arcade walls with glowing neon horizon strips
  const wT = 2;
  const wH = 10;
  h.addBox(0, 0, -halfL - wT / 2, halfW * 2 + wT * 2, wH, wT, obsidian, false);
  h.addBox(0, 0, halfL + wT / 2, halfW * 2 + wT * 2, wH, wT, obsidian, false);
  h.addBox(-halfW - wT / 2, 0, 0, wT, wH, halfL * 2, obsidian, false);
  h.addBox(halfW + wT / 2, 0, 0, wT, wH, halfL * 2, obsidian, false);
  h.addTrim(0, 2.2, -halfL, halfW * 2, 0.22, 0.22, 0xec4899);
  h.addTrim(0, 2.2, halfL, halfW * 2, 0.22, 0.22, 0x22d3ee);
  h.addTrim(-halfW, 4.8, 0, 0.22, 0.22, halfL * 2, 0xa855f7);
  h.addTrim(halfW, 4.8, 0, 0.22, 0.22, halfL * 2, 0xa855f7);

  // Glowing floor lane guides
  h.addTrim(-6, 0.03, 0, 0.24, 0.05, halfL * 1.9, 0x22d3ee);
  h.addTrim(6, 0.03, 0, 0.24, 0.05, halfL * 1.9, 0xec4899);

  // Central Cyber Dais + Spinning Holographic Energy Cube & Ring
  h.addBox(0, 0, 0, 11, 1.5, 11, obsidian);
  h.addTrim(0, 1.56, 0, 11.2, 0.14, 11.2, 0xec4899);
  radarFeatures.push({
    minX: -5.5,
    maxX: 5.5,
    minZ: -5.5,
    maxZ: 5.5,
    fill: 'rgba(236, 72, 153, 0.28)',
    stroke: 'rgba(34, 211, 238, 0.72)',
  });
  h.addRamp({ minX: -2.8, maxX: 2.8, minZ: 5.5, maxZ: 9.8, axis: 'z', lowY: 0, highY: 1.5, direction: -1 });
  h.addRamp({ minX: -2.8, maxX: 2.8, minZ: -9.8, maxZ: -5.5, axis: 'z', lowY: 0, highY: 1.5, direction: 1 });

  const holoCube = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2.6, 2.6),
    new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xd946ef,
      emissiveIntensity: 1.1,
      roughness: 0.12,
      metalness: 0.75,
    })
  );
  holoCube.position.set(0, 7.6, 0);
  h.group.add(holoCube);

  const holoRing = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.18, 16, 64), cyanGlow);
  holoRing.position.set(0, 7.6, 0);
  holoRing.rotation.x = Math.PI / 2;
  h.group.add(holoRing);

  // Two Cyber Torii / Neon Archways framing the main avenue
  for (const zDir of [-1, 1]) {
    const az = zDir * 18;
    const archMat = zDir === 1 ? cyanGlow : pinkGlow;
    h.addBox(-8.2, 0, az, 1.8, 7.8, 1.8, obsidian);
    h.addBox(8.2, 0, az, 1.8, 7.8, 1.8, obsidian);
    h.addBox(0, 7.4, az, 20, 1.4, 2.2, obsidian);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.5, 2.4), archMat);
    sign.position.set(0, 8.2, az);
    h.group.add(sign);
  }

  // Elevated Neon Side Sky-Walk Catwalks + Ramps
  for (const side of [-1, 1]) {
    const cx = side * 22;
    h.addBox(cx, 0, 0, 7.4, 3.4, 42, catwalkMat);
    h.addTrim(cx - side * 3.65, 3.55, 0, 0.2, 0.28, 42, side === 1 ? 0xec4899 : 0x22d3ee);
    radarFeatures.push({
      minX: cx - 3.7,
      maxX: cx + 3.7,
      minZ: -21,
      maxZ: 21,
      fill: 'rgba(168, 85, 247, 0.24)',
      stroke: 'rgba(236, 72, 153, 0.5)',
    });
    h.addRamp({ minX: cx - 2.6, maxX: cx + 2.6, minZ: 21, maxZ: 29, axis: 'z', lowY: 0, highY: 3.4, direction: -1 });
    h.addRamp({ minX: cx - 2.6, maxX: cx + 2.6, minZ: -29, maxZ: -21, axis: 'z', lowY: 0, highY: 3.4, direction: 1 });
    // Neon market awning stalls under mid flank creating CQB alleys
    h.addBox(side * 12.2, 0, 9.5, 5.2, 2.5, 4.4, side === 1 ? stallPink : stallCyan);
    h.addBox(side * 12.2, 0, -9.5, 5.2, 2.5, 4.4, side === 1 ? stallCyan : stallPink);
    h.addTrim(side * 12.2, 2.62, 9.5, 5.4, 0.16, 4.6, side === 1 ? 0xf472b6 : 0x22d3ee);
    h.addTrim(side * 12.2, 2.62, -9.5, 5.4, 0.16, 4.6, side === 1 ? 0x22d3ee : 0xf472b6);
    // Catwalk sniper blocks
    h.addBox(cx - side * 1.4, 3.4, 0, 1.8, 1.8, 3.6, obsidian);
  }

  // Spawn cover booths
  for (const zDir of [-1, 1]) {
    const mat = zDir === 1 ? stallCyan : stallPink;
    h.addBox(0, 0, zDir * 25.5, 8.2, 1.9, 1.8, mat);
  }

  // 6 Neon Cyber Jump Pads for high-tempo rooftop rotations
  const pads: [number, number, number][] = [
    [-14, 24, 0x22d3ee],
    [14, 24, 0xec4899],
    [-14, -24, 0x22d3ee],
    [14, -24, 0xec4899],
    [-15.5, 0, 0xa855f7],
    [15.5, 0, 0xa855f7],
  ];
  for (const [px, pz, col] of pads) {
    h.addJumpPad(px, pz, 18.8, 0, col);
  }

  // Surrounding Cyberpunk Skyline Towers with Glowing Rooftop Neon Bands
  const towers: [number, number, number, number, number, number][] = [
    [-52, -32, 18, 52, 18, 0xec4899],
    [54, -28, 20, 62, 20, 0x22d3ee],
    [-50, 26, 20, 44, 22, 0xa855f7],
    [52, 28, 18, 48, 20, 0xec4899],
    [-20, -62, 26, 68, 18, 0x22d3ee],
    [22, -64, 24, 54, 18, 0xa855f7],
    [-18, 64, 24, 56, 18, 0xec4899],
    [24, 62, 26, 64, 18, 0x22d3ee],
  ];
  for (const [tx, tz, tw, th, td, neonCol] of towers) {
    const tMesh = new THREE.Mesh(new THREE.BoxGeometry(tw, th, td), obsidian);
    tMesh.position.set(tx, th / 2 - 4, tz);
    h.group.add(tMesh);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(tw + 0.5, 1.1, td + 0.5),
      new THREE.MeshBasicMaterial({ color: neonCol })
    );
    band.position.set(tx, th - 6, tz);
    h.group.add(band);
  }

  return {
    id: 'neon_bazaar',
    name: 'NEON BAZAAR',
    halfW,
    halfL,
    radarRange: 46,
    radarFeatures,
    atmosphere: {
      skyTop: '#0f0524',
      skyMid: '#581c87',
      skyHorizon: '#ec4899',
      skyHaze: '#fb923c',
      groundBounce: '#1e1b4b',
      fogColor: 0x3b0764,
      fogNear: 72,
      fogFar: 220,
      hemiSky: 0xf472b6,
      hemiGround: 0x1e1b4b,
      hemiIntensity: 1.08,
      sunColor: 0xfda4af,
      sunIntensity: 1.48,
      sunPos: [-36, 48, 30],
    },
    group: h.group,
    floorMaterial: 'concrete',
    colliders: h.colliders,
    ramps: h.ramps,
    jumpPads: h.jumpPads,
    playerSpawn: { x: 0, y: 0, z: 32, yaw: 0 },
    botSpawn: { x: 0, y: 0, z: -32, yaw: Math.PI },
    update: h.makeUpdate((_dt, elapsed) => {
      holoCube.rotation.x = elapsed * 0.55;
      holoCube.rotation.y = elapsed * 0.85;
      holoCube.position.y = 7.6 + Math.sin(elapsed * 1.9) * 0.5;
      holoRing.rotation.z = elapsed * 0.6;
      holoRing.rotation.x = Math.PI / 2 + Math.sin(elapsed * 0.9) * 0.25;
    }),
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
    case 'sky_citadel':
      return buildSkyCitadel();
    case 'neon_bazaar':
      return buildNeonBazaar();
    case 'arena':
    default:
      return buildArena();
  }
}
