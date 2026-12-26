import * as THREE from 'three';
import {
  createBlockTexture,
  createBumpTexture,
  createCrateTexture,
  createFloorTexture,
  createLightBeamTexture,
  createRampTexture,
} from './textures';
import type { ArenaData, BoxCollider, JumpPad, RampSurface, SurfaceMaterial } from './types';

export const ARENA_HALF_W = 28; // X: -28..28
export const ARENA_HALF_L = 38; // Z: -38..38

/**
 * Sample height of a single ramp at (x, z), or null if outside its horizontal bounds.
 */
export function sampleRampHeight(ramp: RampSurface, x: number, z: number): number | null {
  if (x < ramp.minX || x > ramp.maxX || z < ramp.minZ || z > ramp.maxZ) {
    return null;
  }

  let t: number;
  if (ramp.axis === 'z') {
    const span = ramp.maxZ - ramp.minZ;
    t = ramp.direction === 1 ? (z - ramp.minZ) / span : (ramp.maxZ - z) / span;
  } else {
    const span = ramp.maxX - ramp.minX;
    t = ramp.direction === 1 ? (x - ramp.minX) / span : (ramp.maxX - x) / span;
  }
  t = Math.max(0, Math.min(1, t));
  return ramp.lowY + t * (ramp.highY - ramp.lowY);
}

export function buildWedgeGeometry(ramp: RampSurface): THREE.BufferGeometry {
  const { minX, maxX, minZ, maxZ, lowY, axis, direction } = ramp;

  // Height at each corner (x, z)
  const h = (x: number, z: number): number => sampleRampHeight(ramp, x, z) ?? lowY;

  // Bottom corners (all at lowY) and top corners (exact sloped surface heights)
  const p00b = [minX, lowY, minZ]; // NW bottom
  const p10b = [maxX, lowY, minZ]; // NE bottom
  const p11b = [maxX, lowY, maxZ]; // SE bottom
  const p01b = [minX, lowY, maxZ]; // SW bottom

  const p00t = [minX, h(minX, minZ), minZ]; // NW top
  const p10t = [maxX, h(maxX, minZ), minZ]; // NE top
  const p11t = [maxX, h(maxX, maxZ), maxZ]; // SE top
  const p01t = [minX, h(minX, maxZ), maxZ]; // SW top

  const positions: number[] = [];
  const uvs: number[] = [];

  // Push triangle guaranteed outward-facing via expected normal direction
  const pushTriOutward = (
    a: number[],
    b: number[],
    c: number[],
    expNx: number,
    expNy: number,
    expNz: number,
    ua = [0, 0],
    ub = [1, 0],
    uc = [1, 1]
  ) => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * expNx + ny * expNy + nz * expNz >= 0) {
      positions.push(...a, ...b, ...c);
      uvs.push(...ua, ...ub, ...uc);
    } else {
      positions.push(...a, ...c, ...b);
      uvs.push(...ua, ...uc, ...ub);
    }
  };

  // Top sloped walking surface (normal always points generally +Y)
  if (axis === 'z') {
    const uLow = direction === -1 ? 1 : 0;
    const uHigh = direction === -1 ? 0 : 1;
    pushTriOutward(p00t, p01t, p11t, 0, 1, 0, [0, uHigh], [0, uLow], [1, uLow]);
    pushTriOutward(p00t, p11t, p10t, 0, 1, 0, [0, uHigh], [1, uLow], [1, uHigh]);
  } else {
    const uLow = direction === -1 ? 1 : 0;
    const uHigh = direction === -1 ? 0 : 1;
    pushTriOutward(p00t, p01t, p11t, 0, 1, 0, [uHigh, 0], [uHigh, 1], [uLow, 1]);
    pushTriOutward(p00t, p11t, p10t, 0, 1, 0, [uHigh, 0], [uLow, 1], [uLow, 0]);
  }

  // Side triangles & vertical back wall — ALL guaranteed outward normals!
  if (axis === 'z') {
    if (direction === -1) {
      // High end at minZ (-Z), low at maxZ (+Z)
      pushTriOutward(p00b, p10b, p10t, 0, 0, -1, [0, 0], [1, 0], [1, 1]);
      pushTriOutward(p00b, p10t, p00t, 0, 0, -1, [0, 0], [1, 1], [0, 1]);
      pushTriOutward(p00b, p01b, p00t, -1, 0, 0, [0, 0], [1, 0], [0, 1]);
      pushTriOutward(p10b, p11b, p10t, 1, 0, 0, [0, 0], [1, 0], [0, 1]);
    } else {
      // High end at maxZ (+Z), low at minZ (-Z)
      pushTriOutward(p11b, p01b, p01t, 0, 0, 1, [0, 0], [1, 0], [1, 1]);
      pushTriOutward(p11b, p01t, p11t, 0, 0, 1, [0, 0], [1, 1], [0, 1]);
      pushTriOutward(p01b, p00b, p01t, -1, 0, 0, [0, 0], [1, 0], [0, 1]);
      pushTriOutward(p11b, p10b, p11t, 1, 0, 0, [0, 0], [1, 0], [0, 1]);
    }
  } else {
    if (direction === 1) {
      // High end at maxX (+X), low at minX (-X)
      pushTriOutward(p10b, p11b, p11t, 1, 0, 0, [0, 0], [1, 0], [1, 1]);
      pushTriOutward(p10b, p11t, p10t, 1, 0, 0, [0, 0], [1, 1], [0, 1]);
      pushTriOutward(p10b, p00b, p10t, 0, 0, -1, [0, 0], [1, 0], [0, 1]);
      pushTriOutward(p11b, p01b, p11t, 0, 0, 1, [0, 0], [1, 0], [0, 1]);
    } else {
      // High end at minX (-X), low at maxX (+X)
      pushTriOutward(p01b, p00b, p00t, -1, 0, 0, [0, 0], [1, 0], [1, 1]);
      pushTriOutward(p01b, p00t, p01t, -1, 0, 0, [0, 0], [1, 1], [0, 1]);
      pushTriOutward(p00b, p10b, p00t, 0, 0, -1, [0, 0], [1, 0], [0, 1]);
      pushTriOutward(p01b, p11b, p01t, 0, 0, 1, [0, 0], [1, 0], [0, 1]);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

export function buildArena(): ArenaData {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const ramps: RampSurface[] = [];
  const jumpPads: JumpPad[] = [];

  // Shared PBR materials with subtle bump relief, crisp reflections & Rivals-style tactical colors
  const floorBump = createBumpTexture('grid', 14, 19);
  const platBump = createBumpTexture('grid', 4, 3);
  const panelBump = createBumpTexture('panel', 1, 1);

  const floorMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#dde5ee', 'rgba(15,23,42,0.14)', 'rgba(15,23,42,0.07)', 14, 19),
    bumpMap: floorBump,
    bumpScale: 0.035,
    roughness: 0.56,
    metalness: 0.14,
  });

  const centerPlatMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#334155', 'rgba(255,255,255,0.14)', 'rgba(255,255,255,0.08)', 4, 3),
    bumpMap: platBump,
    bumpScale: 0.04,
    roughness: 0.44,
    metalness: 0.28,
  });

  const sideWalkMat = new THREE.MeshStandardMaterial({
    map: createFloorTexture('#475569', 'rgba(255,255,255,0.15)', 'rgba(255,255,255,0.08)', 2, 7),
    bumpMap: createBumpTexture('grid', 2, 7),
    bumpScale: 0.035,
    roughness: 0.46,
    metalness: 0.24,
  });

  const perimeterMat = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#64748b', '#475569', '#f59e0b', 6, 1),
    bumpMap: createBumpTexture('panel', 6, 1),
    bumpScale: 0.06,
    roughness: 0.62,
    metalness: 0.18,
  });

  const wallBlueMat = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#2563eb', '#1d4ed8', '#38bdf8'),
    bumpMap: panelBump,
    bumpScale: 0.055,
    roughness: 0.42,
    metalness: 0.22,
  });

  const wallRedMat = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#dc2626', '#b91c1c', '#fb923c'),
    bumpMap: panelBump,
    bumpScale: 0.055,
    roughness: 0.42,
    metalness: 0.22,
  });

  const concreteBlockMat = new THREE.MeshStandardMaterial({
    map: createBlockTexture('#cbd5e1', '#94a3b8'),
    bumpMap: panelBump,
    bumpScale: 0.06,
    roughness: 0.58,
    metalness: 0.12,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.36,
    metalness: 0.55,
  });

  const yellowCrateMat = new THREE.MeshStandardMaterial({
    map: createCrateTexture('#f59e0b', '#d97706'),
    bumpMap: panelBump,
    bumpScale: 0.065,
    roughness: 0.52,
    metalness: 0.14,
  });

  const woodCrateMat = new THREE.MeshStandardMaterial({
    map: createCrateTexture('#c2854d', '#8c572b'),
    bumpMap: panelBump,
    bumpScale: 0.075,
    roughness: 0.72,
    metalness: 0.04,
  });

  const rampMat = new THREE.MeshStandardMaterial({
    map: createRampTexture('#64748b', 'rgba(255,212,59,0.55)'),
    bumpMap: createBumpTexture('ribs', 1, 2),
    bumpScale: 0.045,
    roughness: 0.56,
    metalness: 0.22,
  });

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

    const resolvedSurface: SurfaceMaterial =
      surface ??
      (mat === woodCrateMat || mat === yellowCrateMat
        ? 'wood'
        : mat === centerPlatMat || mat === sideWalkMat || mat === darkTrimMat
          ? 'metal'
          : 'concrete');

    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY,
      maxY: minY + h,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      material: resolvedSurface,
    });
    return mesh;
  };

  const addRamp = (ramp: RampSurface, mat: THREE.Material = rampMat, surface: SurfaceMaterial = 'metal') => {
    ramps.push({ ...ramp, material: ramp.material ?? surface });
    const mesh = new THREE.Mesh(buildWedgeGeometry(ramp), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const addTrimLine = (
    cx: number,
    y: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    color: number
  ) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, y, cz);
    group.add(mesh);
  };

  // === Main Ground Floor ===
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF_W * 2 + 2, 1, ARENA_HALF_L * 2 + 2),
    floorMat
  );
  floor.position.set(0, -0.5, 0);
  floor.receiveShadow = true;
  group.add(floor);

  // Subtle center line dividing Player side (South +Z, Cyan/Blue) & Bot side (North -Z, Coral/Red)
  addTrimLine(0, 0.02, 0, ARENA_HALF_W * 2, 0.04, 0.45, 0xfbbf24);
  addTrimLine(0, 0.02, 22, 18, 0.04, 0.3, 0x38bdf8);
  addTrimLine(0, 0.02, -22, 18, 0.04, 0.3, 0xf87171);

  // === Perimeter Arena Walls ===
  const wallH = 10;
  const wallT = 2;
  addBox(0, 0, -ARENA_HALF_L - wallT / 2, ARENA_HALF_W * 2 + wallT * 2, wallH, wallT, perimeterMat, false);
  addBox(0, 0, ARENA_HALF_L + wallT / 2, ARENA_HALF_W * 2 + wallT * 2, wallH, wallT, perimeterMat, false);
  addBox(-ARENA_HALF_W - wallT / 2, 0, 0, wallT, wallH, ARENA_HALF_L * 2, perimeterMat, false);
  addBox(ARENA_HALF_W + wallT / 2, 0, 0, wallT, wallH, ARENA_HALF_L * 2, perimeterMat, false);

  // Decorative stadium cap trim on top of outer walls
  addTrimLine(0, wallH + 0.15, -ARENA_HALF_L - 1, ARENA_HALF_W * 2 + 4, 0.3, 2.2, 0xf87171);
  addTrimLine(0, wallH + 0.15, ARENA_HALF_L + 1, ARENA_HALF_W * 2 + 4, 0.3, 2.2, 0x38bdf8);
  addTrimLine(-ARENA_HALF_W - 1, wallH + 0.15, 0, 2.2, 0.3, ARENA_HALF_L * 2, 0xfbbf24);
  addTrimLine(ARENA_HALF_W + 1, wallH + 0.15, 0, 2.2, 0.3, ARENA_HALF_L * 2, 0xfbbf24);

  // === Central Elevated Duel Platform ===
  addBox(0, 0, 0, 18, 3.0, 14, centerPlatMat);
  // Subtle edge bands around center platform
  addTrimLine(0, 2.98, 7.05, 18.1, 0.18, 0.14, 0x38bdf8);
  addTrimLine(0, 2.98, -7.05, 18.1, 0.18, 0.14, 0xf87171);

  // South ramp (rises from z=15 -> z=7)
  addRamp({
    minX: -4,
    maxX: 4,
    minZ: 7,
    maxZ: 15,
    axis: 'z',
    lowY: 0,
    highY: 3.0,
    direction: -1,
  });

  // North ramp (rises from z=-15 -> z=-7)
  addRamp({
    minX: -4,
    maxX: 4,
    minZ: -15,
    maxZ: -7,
    axis: 'z',
    lowY: 0,
    highY: 3.0,
    direction: 1,
  });

  // Tactical cover blocks on central platform (leaves crisp center duel lane)
  addBox(-5.8, 3.0, 0, 2.0, 1.9, 5.2, darkTrimMat);
  addBox(5.8, 3.0, 0, 2.0, 1.9, 5.2, darkTrimMat);
  // Center low crate stack
  addBox(0, 3.0, 0, 2.2, 1.25, 2.2, yellowCrateMat);

  // === Side Elevated Flank Walkways (Left & Right) ===
  for (const side of [-1, 1]) {
    const wx = side * 22.5;
    addBox(wx, 0, 0, 7, 2.4, 28, sideWalkMat);

    // Side walkway south ramp (z=22 -> 14)
    addRamp({
      minX: wx - 2.6,
      maxX: wx + 2.6,
      minZ: 14,
      maxZ: 22,
      axis: 'z',
      lowY: 0,
      highY: 2.4,
      direction: -1,
    });

    // Side walkway north ramp (z=-22 -> -14)
    addRamp({
      minX: wx - 2.6,
      maxX: wx + 2.6,
      minZ: -22,
      maxZ: -14,
      axis: 'z',
      lowY: 0,
      highY: 2.4,
      direction: 1,
    });

    // Protective pillar + crate on each side bridge
    addBox(wx, 2.4, 0, 2.2, 3.2, 2.2, concreteBlockMat);
    addBox(wx - side * 1.8, 2.4, 8, 1.8, 1.4, 2.2, yellowCrateMat);
    addBox(wx - side * 1.8, 2.4, -8, 1.8, 1.4, 2.2, yellowCrateMat);
  }

  // === Symmetric Team Cover Walls & Crates ===
  // Player side (+Z, Blue accents) & Bot side (-Z, Red accents)
  for (const teamSide of [1, -1]) {
    const accentWallMat = teamSide === 1 ? wallBlueMat : wallRedMat;

    // Front spawn low barrier (gives immediate cover off spawn)
    addBox(0, 0, teamSide * 22.5, 9.5, 1.9, 1.6, accentWallMat);

    // Two tall flank pillars shielding mid transitions
    addBox(-11.5, 0, teamSide * 23, 3.2, 4.6, 3.2, concreteBlockMat);
    addBox(11.5, 0, teamSide * 23, 3.2, 4.6, 3.2, concreteBlockMat);

    // Staggered wood crates on mid-ground for peek shots and slide plays
    addBox(-8.5, 0, teamSide * 13.5, 2.2, 1.8, 2.2, woodCrateMat);
    addBox(-8.5, 0, teamSide * 11.2, 1.8, 1.2, 1.8, yellowCrateMat);

    addBox(8.5, 0, teamSide * 13.5, 2.2, 1.8, 2.2, woodCrateMat);
    addBox(8.5, 0, teamSide * 11.2, 1.8, 1.2, 1.8, yellowCrateMat);

    // Far side angle boxes near back corners
    addBox(-20, 0, teamSide * 30, 3.0, 2.2, 3.0, concreteBlockMat);
    addBox(20, 0, teamSide * 30, 3.0, 2.2, 3.0, concreteBlockMat);

    // Decorative back wall color bar behind each spawn
    addBox(0, 0, teamSide * 36.6, 14, 3.8, 0.8, accentWallMat, false);
  }

  // === Background Skyline Buildings (gives bright open Roblox arena depth) ===
  const buildingColors = [0x93c5fd, 0x60a5fa, 0x7dd3fc, 0xbfdbfe, 0xa5b4fc];
  const buildingDefs = [
    [-46, -42, 14, 32, 14],
    [-22, -56, 16, 42, 14],
    [10, -58, 18, 36, 14],
    [40, -48, 15, 48, 14],
    [-48, 0, 14, 28, 20],
    [48, 0, 14, 34, 22],
    [-42, 46, 16, 38, 14],
    [0, 58, 22, 30, 14],
    [38, 48, 16, 44, 14],
  ];
  buildingDefs.forEach(([bx, bz, bw, bh, bd], i) => {
    const mat = new THREE.MeshStandardMaterial({
      color: buildingColors[i % buildingColors.length],
      roughness: 0.9,
      metalness: 0.0,
    });
    const bMesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
    bMesh.position.set(bx, bh / 2 - 4, bz);
    group.add(bMesh);
  });

  // === Jump Pads (4 glowing cyan/lime pads at mid flanks) ===
  const padPositions: [number, number][] = [
    [-14.2, 15.5],
    [14.2, 15.5],
    [-14.2, -15.5],
    [14.2, -15.5],
  ];

  const padBaseMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.4,
    metalness: 0.6,
  });

  const beamTex = createLightBeamTexture();
  for (const [px, pz] of padPositions) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.85, 0.24, 36), padBaseMat);
    base.position.set(px, 0.12, pz);
    base.receiveShadow = true;
    group.add(base);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.45,
      roughness: 0.15,
    });
    const coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.08, 36), coreMat);
    coreMesh.position.set(px, 0.26, pz);
    group.add(coreMesh);

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      map: beamTex,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.28, 4.2, 32, 1, true), beamMat);
    beam.position.set(px, 2.38, pz);
    group.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.38, 40), ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(px, 0.35, pz);
    group.add(ringMesh);

    jumpPads.push({
      x: px,
      y: 0,
      z: pz,
      radius: 1.55,
      boostY: 16.8,
      cooldown: 0,
      ringMesh,
      coreMesh,
    });
  }

  const update = (dt: number, elapsed: number) => {
    for (let i = 0; i < jumpPads.length; i++) {
      const pad = jumpPads[i];
      if (pad.cooldown > 0) pad.cooldown -= dt;

      // Floating glowing pulse ring animation
      const phase = (elapsed * 1.6 + i * 0.35) % 1;
      pad.ringMesh.position.y = 0.28 + phase * 1.6;
      const scale = 0.9 + phase * 0.35;
      pad.ringMesh.scale.set(scale, scale, 1);
      (pad.ringMesh.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.75;
    }
  };

  return {
    id: 'arena',
    name: 'ARENA',
    halfW: ARENA_HALF_W,
    halfL: ARENA_HALF_L,
    radarRange: 44,
    radarFeatures: [
      { minX: -9, maxX: 9, minZ: -7, maxZ: 7, fill: 'rgba(255, 212, 59, 0.16)', stroke: 'rgba(255, 212, 59, 0.45)' },
      { minX: -26, maxX: -19, minZ: -14, maxZ: 14, fill: 'rgba(148, 163, 184, 0.16)' },
      { minX: 19, maxX: 26, minZ: -14, maxZ: 14, fill: 'rgba(148, 163, 184, 0.16)' },
    ],
    atmosphere: {
      skyTop: '#1d4ed8',
      skyMid: '#38bdf8',
      skyHorizon: '#bae6fd',
      skyHaze: '#e0f2fe',
      groundBounce: '#94a3b8',
      fogColor: 0xbde3ff,
      fogNear: 75,
      fogFar: 195,
      hemiSky: 0xdbeafe,
      hemiGround: 0x64748b,
      hemiIntensity: 0.98,
      sunColor: 0xfffbeb,
      sunIntensity: 1.45,
      sunPos: [36, 58, 28],
    },
    group,
    floorMaterial: 'concrete',
    colliders,
    ramps,
    jumpPads,
    playerSpawn: { x: 0, y: 0, z: 30, yaw: 0 }, // yaw=0 faces -Z
    botSpawn: { x: 0, y: 0, z: -30, yaw: Math.PI },
    update,
  };
}
