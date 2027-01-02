import * as THREE from 'three';
import { createCrateTexture } from './textures';
import type { PrimaryId } from './settings';

interface LobbyOperator {
  group: THREE.Group;
  headGroup: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  torsoMat: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshStandardMaterial;
  helmetMat: THREE.MeshStandardMaterial;
  armMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshStandardMaterial;
  gunGroup: THREE.Group;
  gunColorMat: THREE.MeshStandardMaterial;
  barrelMesh: THREE.Mesh;
  scopeMesh: THREE.Mesh;
}

/**
 * Crisp 1024x1024 procedural machined carbon/steel circular stage deck texture
 */
function createLobbyDeckTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Deep radial brushed gunmetal gradient
  const grad = ctx.createRadialGradient(c, c, 36, c, c, c);
  grad.addColorStop(0, '#2a3b54');
  grad.addColorStop(0.32, '#1e2c42');
  grad.addColorStop(0.68, '#131d30');
  grad.addColorStop(0.92, '#0c1322');
  grad.addColorStop(1, '#070b14');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine concentric brushed-metal lathe sheen
  ctx.save();
  for (let r = 34; r < c - 6; r += 6) {
    ctx.strokeStyle = r % 12 === 0 ? 'rgba(255, 255, 255, 0.028)' : 'rgba(0, 0, 0, 0.045)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle machined radial sector grooves (16 precision panels)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 116, c + Math.sin(a) * 116);
    ctx.lineTo(c + Math.cos(a) * 486, c + Math.sin(a) * 486);
    ctx.stroke();
  }

  // Degree tick marks around outer precision ring
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? 430 : 444;
    const r1 = 460;
    ctx.strokeStyle = major ? 'rgba(255, 179, 0, 0.65)' : 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = major ? 3.5 : 1.8;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Concentric technical rings & dashed ticks
  const drawRing = (r: number, color: string, width: number, dash: number[] = []) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  drawRing(482, 'rgba(255, 179, 0, 0.68)', 8);
  drawRing(464, 'rgba(0, 229, 255, 0.28)', 3);
  drawRing(416, 'rgba(255, 179, 0, 0.22)', 12, [24, 24]);
  drawRing(348, 'rgba(0, 229, 255, 0.52)', 5);
  drawRing(326, 'rgba(255, 255, 255, 0.16)', 3, [10, 16]);
  drawRing(226, 'rgba(0, 229, 255, 0.62)', 5);
  drawRing(194, 'rgba(255, 255, 255, 0.1)', 2, [6, 12]);
  drawRing(116, 'rgba(255, 179, 0, 0.58)', 5);

  // Inner tactical glowing core halo
  const coreGlow = ctx.createRadialGradient(c, c, 8, c, c, 114);
  coreGlow.addColorStop(0, 'rgba(0, 229, 255, 0.26)');
  coreGlow.addColorStop(0.6, 'rgba(0, 229, 255, 0.08)');
  coreGlow.addColorStop(1, 'rgba(0, 229, 255, 0)');
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(c, c, 114, 0, Math.PI * 2);
  ctx.fill();

  // Inner double-ring precision reticle
  drawRing(166, 'rgba(0, 229, 255, 0.36)', 3.5, [36, 18]);

  // Machined recessed rivets around outer deck ring
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const rx = c + Math.cos(a) * 384;
    const ry = c + Math.sin(a) * 384;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.arc(rx + 1.5, ry + 1.5, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.beginPath();
    ctx.arc(rx, ry, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Matching 1024x1024 grayscale bump map for the machined circular deck
 */
function createLobbyDeckBump(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#363636';
  ctx.lineWidth = 5;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 116, c + Math.sin(a) * 116);
    ctx.lineTo(c + Math.cos(a) * 486, c + Math.sin(a) * 486);
    ctx.stroke();
  }
  for (const r of [482, 348, 226, 116]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#bcbcbc';
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * 384, c + Math.sin(a) * 384, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/**
 * High-res 1024x1024 radial circular hangar deck texture — aligns seamlessly with circular floor edge!
 */
function createHangarFloorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Radial hangar concrete/steel floor shading
  const bg = ctx.createRadialGradient(c, c, 90, c, c, c);
  bg.addColorStop(0, '#182438');
  bg.addColorStop(0.45, '#121c2e');
  bg.addColorStop(0.82, '#0d1524');
  bg.addColorStop(1, '#080e1a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural tactical grid clipped cleanly inside the circular deck
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, c - 14, 0, Math.PI * 2);
  ctx.clip();

  ctx.strokeStyle = 'rgba(0, 229, 255, 0.065)';
  ctx.lineWidth = 2;
  const step = 64;
  for (let p = 0; p <= size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Radial hangar bay seam lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 165, c + Math.sin(a) * 165);
    ctx.lineTo(c + Math.cos(a) * 498, c + Math.sin(a) * 498);
    ctx.stroke();
  }
  ctx.restore();

  // Concentric runway rings & outer caution ticks
  const ring = (r: number, color: string, lw: number, dash: number[] = []) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  ring(494, 'rgba(0, 229, 255, 0.34)', 5);
  ring(472, 'rgba(255, 179, 0, 0.28)', 8, [26, 22]);
  ring(385, 'rgba(255, 255, 255, 0.09)', 3);
  ring(290, 'rgba(0, 229, 255, 0.16)', 3, [18, 16]);
  ring(196, 'rgba(0, 229, 255, 0.22)', 4);

  // Subtle floor pad illumination glow near center plinth
  const plinthAura = ctx.createRadialGradient(c, c, 130, c, c, 260);
  plinthAura.addColorStop(0, 'rgba(0, 229, 255, 0.22)');
  plinthAura.addColorStop(0.55, 'rgba(0, 229, 255, 0.07)');
  plinthAura.addColorStop(1, 'rgba(0, 229, 255, 0)');
  ctx.fillStyle = plinthAura;
  ctx.beginPath();
  ctx.arc(c, c, 260, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Curved rear hangar bay panoramic backdrop wall texture
 */
function createHangarWallTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#09111f');
  bg.addColorStop(0.5, '#132036');
  bg.addColorStop(1, '#080e1a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Architectural hangar ribs & illuminated bay strips
  const bays = 8;
  const bayW = w / bays;
  for (let i = 0; i < bays; i++) {
    const x = i * bayW;
    ctx.fillStyle = '#0a1220';
    ctx.fillRect(x, 0, 18, h);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(x + 18, 0, 4, h);

    // Recessed glowing bay window slit
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 229, 255, 0.24)' : 'rgba(255, 179, 0, 0.2)';
    ctx.fillRect(x + 32, 68, bayW - 50, 16);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x + 32, 110, bayW - 50, 150);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 32, 110, bayW - 50, 150);
  }

  // Horizontal hazard accent stripe near bottom
  ctx.fillStyle = 'rgba(255, 179, 0, 0.32)';
  ctx.fillRect(0, h - 42, w, 6);
  ctx.fillStyle = 'rgba(0, 229, 255, 0.35)';
  ctx.fillRect(0, 26, w, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Soft vertical fade texture for volumetric studio spotlight beams
 */
function createLightBeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.04)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft circular radial glow sprite texture for floating embers (replaces blocky square points!)
 */
function createGlowParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 240, 175, 0.75)');
  grad.addColorStop(0.7, 'rgba(255, 179, 0, 0.22)');
  grad.addColorStop(1, 'rgba(255, 179, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft circular floor halo aura placed smoothly around the circular plinth
 */
function createFloorAuraTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 64, c, c, c);
  grad.addColorStop(0, 'rgba(0, 229, 255, 0.34)');
  grad.addColorStop(0.45, 'rgba(0, 229, 255, 0.14)');
  grad.addColorStop(0.78, 'rgba(0, 229, 255, 0.03)');
  grad.addColorStop(1, 'rgba(0, 229, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft dark contact shadow disc so operators look firmly grounded on the stage floor
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(2, 6, 18, 0.82)');
  grad.addColorStop(0.55, 'rgba(2, 6, 18, 0.38)');
  grad.addColorStop(1, 'rgba(2, 6, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Crisp 512x768 futuristic holographic esports screen texture for rear hangar monitors
 */
function createHoloScreenTexture(title: string, subtitle: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 768);
  bg.addColorStop(0, 'rgba(7, 16, 34, 0.9)');
  bg.addColorStop(1, 'rgba(4, 10, 22, 0.72)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 768);

  // Subtle horizontal scanlines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  for (let y = 0; y < 768; y += 8) {
    ctx.fillRect(0, y, 512, 2);
  }

  // Frame + glowing corner brackets
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, 480, 736);

  ctx.lineWidth = 10;
  const corners = [
    [16, 16, 56, 16, 16, 56],
    [496, 16, 456, 16, 496, 56],
    [16, 752, 56, 752, 16, 712],
    [496, 752, 456, 752, 496, 712],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of corners) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x0, y0);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Header bar
  ctx.fillStyle = accent;
  ctx.fillRect(36, 40, 440, 62);
  ctx.fillStyle = '#060b16';
  ctx.font = '900 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 83);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
  ctx.font = '700 20px sans-serif';
  ctx.fillText(subtitle, 256, 134);

  // High-detail tactical radar circle graphic
  const rx = 256;
  const ry = 308;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  for (const rad of [118, 80, 42]) {
    ctx.beginPath();
    ctx.arc(rx, ry, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rx - 134, ry);
  ctx.lineTo(rx + 134, ry);
  ctx.moveTo(rx, ry - 134);
  ctx.lineTo(rx, ry + 134);
  ctx.stroke();

  // Radar sweep wedge
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.moveTo(rx, ry);
  ctx.arc(rx, ry, 118, -0.85, -0.1);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Radar blips
  for (const [bx, by] of [
    [rx + 48, ry - 52],
    [rx - 62, ry + 26],
    [rx + 28, ry + 70],
  ]) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(bx, by, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Telemetry bars at bottom
  const bars: [string, number][] = [
    ['PWR', 0.84],
    ['SHD', 0.94],
    ['ACC', 0.72],
    ['NET', 0.9],
    ['SYS', 0.66],
  ];
  ctx.textAlign = 'left';
  ctx.font = '800 18px sans-serif';
  for (let i = 0; i < bars.length; i++) {
    const [lbl, val] = bars[i];
    const y = 486 + i * 48;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.fillText(lbl, 40, y + 18);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(102, y, 368, 22);
    ctx.fillStyle = accent;
    ctx.fillRect(102, y, Math.round(368 * val), 22);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/**
 * PUBG Mobile / AAA Esports 3D Lobby Hangar & Tactical Showcase Stage:
 * Ultra-smooth 128-segment circular hangar & machined hero plinth, volumetric
 * overhead studio light beams, curved hangar bay backdrop, glowing perimeter
 * beacons, tactical weapon rack, rotating radar spire, holographic telemetry
 * monitors with emitter bases, and soft glowing rising embers.
 * Hidden automatically during active gameplay (zero FPS cost in matches!).
 */
export class LobbyStage {
  public readonly group = new THREE.Group();
  private readonly pedestalY = 22;
  private readonly spinGroup = new THREE.Group();
  private readonly envGroup = new THREE.Group();
  private readonly hero: LobbyOperator;
  private readonly wingmen: [LobbyOperator, LobbyOperator];
  private readonly outerRing: THREE.Mesh;
  private readonly innerRing: THREE.Mesh;
  private readonly scanRing: THREE.Mesh;
  private readonly scanRingMat: THREE.MeshBasicMaterial;
  private readonly floorAuraMat: THREE.MeshBasicMaterial;
  private readonly radarDish: THREE.Group;
  private readonly beaconMat: THREE.MeshStandardMaterial;
  private readonly holoMats: THREE.MeshBasicMaterial[] = [];
  private readonly beamMats: THREE.MeshBasicMaterial[] = [];
  private readonly teamStripMats: THREE.MeshStandardMaterial[] = [];
  private readonly embers: THREE.Points;
  private readonly emberBaseY: Float32Array;
  private readonly spotLight: THREE.SpotLight;
  private readonly rimGlow: THREE.PointLight;
  private readonly warmFill: THREE.PointLight;
  private readonly deckUplight: THREE.PointLight;
  private userYaw = 0.22;
  private dragging = false;
  private lastDragX = 0;

  constructor() {
    this.group.position.set(0, this.pedestalY, 0);
    this.group.visible = false;
    this.group.add(this.envGroup);
    this.group.add(this.spinGroup);

    const steelDark = new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      roughness: 0.34,
      metalness: 0.76,
    });
    const steelMid = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.3,
      metalness: 0.68,
    });
    const chromeTrim = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.2,
      metalness: 0.9,
    });
    const goldAccent = new THREE.MeshStandardMaterial({
      color: 0xffb300,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.78,
      roughness: 0.2,
      metalness: 0.86,
    });
    const cyanAccent = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00b8d4,
      emissiveIntensity: 1.15,
      roughness: 0.16,
      metalness: 0.68,
    });
    this.teamStripMats.push(cyanAccent);

    const hangarFloorTopMat = new THREE.MeshStandardMaterial({
      map: createHangarFloorTexture(),
      roughness: 0.34,
      metalness: 0.5,
    });
    const deckTopMat = new THREE.MeshStandardMaterial({
      map: createLobbyDeckTexture(),
      bumpMap: createLobbyDeckBump(),
      bumpScale: 0.035,
      roughness: 0.24,
      metalness: 0.62,
    });
    const hangarWallMat = new THREE.MeshStandardMaterial({
      map: createHangarWallTexture(),
      emissive: 0x0c1b33,
      emissiveIntensity: 0.42,
      roughness: 0.48,
      metalness: 0.52,
      side: THREE.BackSide,
    });
    const crateMat = new THREE.MeshStandardMaterial({
      map: createCrateTexture('#d97706', '#78350f'),
      roughness: 0.5,
      metalness: 0.22,
    });
    const darkCrateMat = new THREE.MeshStandardMaterial({
      map: createCrateTexture('#334155', '#0f172a'),
      roughness: 0.42,
      metalness: 0.44,
    });

    // =========================================================================
    // 1. ULTRA-SMOOTH 128-SEGMENT CIRCULAR HANGAR FLOOR & HERO STAGE DECK
    // =========================================================================
    // Broad circular tactical hangar floor (128 radial segments = zero faceted edge breaks!)
    const hangarFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(16.0, 16.8, 0.72, 128),
      [steelDark, hangarFloorTopMat, steelDark]
    );
    hangarFloor.position.y = -0.86;
    hangarFloor.receiveShadow = true;
    this.envGroup.add(hangarFloor);

    // Smooth metallic outer floor rim + glowing perimeter neon accent ring
    const hangarBorder = new THREE.Mesh(new THREE.TorusGeometry(15.95, 0.11, 20, 144), chromeTrim);
    hangarBorder.rotation.x = Math.PI / 2;
    hangarBorder.position.y = -0.49;
    this.envGroup.add(hangarBorder);

    const hangarNeonRim = new THREE.Mesh(new THREE.TorusGeometry(15.55, 0.035, 16, 144), cyanAccent);
    hangarNeonRim.rotation.x = Math.PI / 2;
    hangarNeonRim.position.y = -0.48;
    this.envGroup.add(hangarNeonRim);

    // 8 low-profile glowing perimeter deck bollards around hangar rim
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const bx = Math.sin(a) * 14.3;
      const bz = Math.cos(a) * 14.3;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.72, 24), steelMid);
      post.position.set(bx, -0.14, bz);
      this.envGroup.add(post);

      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 0.12, 24),
        i % 2 === 0 ? cyanAccent : goldAccent
      );
      cap.position.set(bx, 0.24, bz);
      this.envGroup.add(cap);
    }

    // 4 radial lit floor walkway strips radiating smoothly out from the circular plinth
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const walk = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 9.4), steelMid);
      walk.position.set(Math.sin(a) * 9.8, -0.48, Math.cos(a) * 9.8);
      walk.rotation.y = a;
      this.envGroup.add(walk);

      const ledLine = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.075, 8.9),
        i % 2 === 0 ? cyanAccent : goldAccent
      );
      ledLine.position.set(Math.sin(a) * 9.8, -0.465, Math.cos(a) * 9.8);
      ledLine.rotation.y = a;
      this.envGroup.add(ledLine);
    }

    // Soft additive circular floor energy aura hugging the outer edge of the plinth
    this.floorAuraMat = new THREE.MeshBasicMaterial({
      map: createFloorAuraTexture(),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const floorAura = new THREE.Mesh(new THREE.PlaneGeometry(14.4, 14.4), this.floorAuraMat);
    floorAura.rotation.x = -Math.PI / 2;
    floorAura.position.y = -0.485;
    this.envGroup.add(floorAura);

    // Lower circular stepped stage foundation (smooth 128-segment cylinder, replaces 8-sided octagon!)
    const stepBase = new THREE.Mesh(new THREE.CylinderGeometry(5.12, 5.72, 0.34, 128), steelDark);
    stepBase.position.y = -0.35;
    stepBase.receiveShadow = true;
    this.spinGroup.add(stepBase);

    // Precision machined metallic chamfer rim around the lower step
    const stepRim = new THREE.Mesh(new THREE.TorusGeometry(5.13, 0.042, 18, 128), chromeTrim);
    stepRim.rotation.x = Math.PI / 2;
    stepRim.position.y = -0.18;
    this.spinGroup.add(stepRim);

    // Smooth 128-segment glowing under-lip energy ring beneath the upper stage floor
    const underGlow = new THREE.Mesh(new THREE.CylinderGeometry(4.56, 4.74, 0.14, 128), cyanAccent);
    underGlow.position.y = -0.14;
    this.spinGroup.add(underGlow);

    // Main circular machined textured hero deck (128 segments = perfectly round silhouette!)
    const deckGeo = new THREE.CylinderGeometry(4.52, 4.66, 0.16, 128);
    const deck = new THREE.Mesh(deckGeo, [steelDark, deckTopMat, steelDark]);
    deck.position.y = -0.02;
    deck.receiveShadow = true;
    this.spinGroup.add(deck);

    // Smooth beveled chrome top collar sitting cleanly on the deck edge
    const deckBevel = new THREE.Mesh(new THREE.TorusGeometry(4.52, 0.032, 20, 144), chromeTrim);
    deckBevel.rotation.x = Math.PI / 2;
    deckBevel.position.y = 0.055;
    this.spinGroup.add(deckBevel);

    // Sleek counter-rotating floating holographic accent rings + perimeter beacons
    this.outerRing = new THREE.Mesh(new THREE.TorusGeometry(4.68, 0.05, 20, 144), goldAccent);
    this.outerRing.rotation.x = Math.PI / 2;
    this.outerRing.position.y = 0.05;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const node = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.08, 0.13),
        i % 2 === 0 ? cyanAccent : goldAccent
      );
      node.position.set(Math.cos(a) * 4.68, Math.sin(a) * 4.68, 0.035);
      node.rotation.z = a;
      this.outerRing.add(node);
    }
    this.spinGroup.add(this.outerRing);

    this.innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.03, 18, 112), cyanAccent);
    this.innerRing.rotation.x = Math.PI / 2;
    this.innerRing.position.y = 0.08;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.065), goldAccent);
      tick.position.set(Math.cos(a) * 1.78, Math.sin(a) * 1.78, 0.02);
      tick.rotation.z = a;
      this.innerRing.add(tick);
    }
    this.spinGroup.add(this.innerRing);

    // Subtle pulsing translucent holographic scan ring hovering over the deck
    this.scanRingMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.scanRing = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.7, 128), this.scanRingMat);
    this.scanRing.rotation.x = -Math.PI / 2;
    this.scanRing.position.y = 0.085;
    this.spinGroup.add(this.scanRing);

    // =========================================================================
    // 2. CURVED HANGAR BAY BACKDROP, VOLUMETRIC GANTRY & TACTICAL PROPS
    // =========================================================================
    // Curved panoramic rear hangar wall framing the scene cleanly (no abrupt sky cutoff!)
    const rearWallArc = new THREE.Mesh(
      new THREE.CylinderGeometry(15.8, 15.8, 5.4, 96, 1, true, Math.PI * 0.62, Math.PI * 0.76),
      hangarWallMat
    );
    rearWallArc.position.y = 2.2;
    this.envGroup.add(rearWallArc);

    // Top curved hangar crown rail (aligned to -Z rear arc matching rearWallArc)
    const wallCrown = new THREE.Mesh(
      new THREE.TorusGeometry(15.72, 0.14, 16, 96, Math.PI * 0.76),
      steelDark
    );
    wallCrown.rotation.x = Math.PI / 2;
    wallCrown.rotation.z = Math.PI * 1.12;
    wallCrown.position.y = 4.9;
    this.envGroup.add(wallCrown);

    // Overhead Curved Tactical Steel Arch / Floodlight Gantry behind the hero
    const archLeft = new THREE.Mesh(new THREE.BoxGeometry(0.68, 7.0, 0.92), steelDark);
    archLeft.position.set(-5.8, 2.95, -4.6);
    archLeft.rotation.z = -0.14;
    this.envGroup.add(archLeft);

    const archLeftStrip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 5.8, 0.12), cyanAccent);
    archLeftStrip.position.set(-5.42, 2.95, -4.15);
    archLeftStrip.rotation.z = -0.14;
    this.envGroup.add(archLeftStrip);

    const archRight = new THREE.Mesh(new THREE.BoxGeometry(0.68, 7.0, 0.92), steelDark);
    archRight.position.set(5.8, 2.95, -4.6);
    archRight.rotation.z = 0.14;
    this.envGroup.add(archRight);

    const archRightStrip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 5.8, 0.12), goldAccent);
    archRightStrip.position.set(5.42, 2.95, -4.15);
    archRightStrip.rotation.z = 0.14;
    this.envGroup.add(archRightStrip);

    const gantryTop = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.62, 1.18), steelDark);
    gantryTop.position.set(0, 6.2, -4.6);
    this.envGroup.add(gantryTop);

    const gantryAccentBar = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.08, 0.12), cyanAccent);
    gantryAccentBar.position.set(0, 5.92, -3.98);
    this.envGroup.add(gantryAccentBar);

    // 3 overhead glowing studio floodlights + soft volumetric additive light cones!
    const beamTex = createLightBeamTexture();
    const beamGeo = new THREE.CylinderGeometry(0.45, 2.75, 6.3, 40, 1, true);
    for (const gx of [-3.4, 0, 3.4]) {
      const lampHousing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 0.56), steelMid);
      lampHousing.position.set(gx, 5.78, -4.42);
      this.envGroup.add(lampHousing);

      const beamColor = gx === 0 ? 0xfff8dc : gx < 0 ? 0x38bdf8 : 0xfbbf24;
      const lampGlow = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 0.08, 0.32),
        new THREE.MeshBasicMaterial({ color: gx === 0 ? 0xfffbeb : gx < 0 ? 0x67e8f9 : 0xfde047 })
      );
      lampGlow.position.set(gx, 5.66, -4.4);
      this.envGroup.add(lampGlow);

      const beamMat = new THREE.MeshBasicMaterial({
        map: beamTex,
        color: beamColor,
        transparent: true,
        opacity: gx === 0 ? 0.2 : 0.14,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.beamMats.push(beamMat);
      const cone = new THREE.Mesh(beamGeo, beamMat);
      cone.position.set(gx * 0.85, 2.55, -3.45);
      cone.rotation.x = 0.26;
      cone.rotation.z = gx * -0.06;
      this.envGroup.add(cone);
    }

    // Rear angled armored half-walls framing the hangar bay
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.6, 0.55), steelMid);
      wall.position.set(side * 6.8, 0.82, -2.5);
      wall.rotation.y = side * -0.45;
      this.envGroup.add(wall);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 0.12, 0.62),
        side < 0 ? cyanAccent : goldAccent
      );
      trim.position.set(side * 6.8, 2.1, -2.5);
      trim.rotation.y = side * -0.45;
      this.envGroup.add(trim);
    }

    // Rear-left & rear-right stacked tactical supply crates & ammo cases
    const addCrate = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      rotY: number,
      mat: THREE.Material
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y + h / 2 - 0.5, z);
      m.rotation.y = rotY;
      this.envGroup.add(m);
    };
    addCrate(-4.8, 0, -5.8, 1.8, 1.35, 1.4, 0.24, darkCrateMat);
    addCrate(-6.4, 0, -4.2, 1.45, 1.15, 1.35, -0.35, crateMat);
    addCrate(-4.9, 1.35, -5.8, 1.1, 0.82, 1.0, 0.52, crateMat);
    addCrate(4.9, 0, -5.6, 1.75, 1.3, 1.4, -0.28, darkCrateMat);
    addCrate(6.3, 0, -3.9, 1.35, 1.1, 1.25, 0.42, crateMat);
    addCrate(4.8, 1.3, -5.6, 1.05, 0.78, 0.95, -0.48, darkCrateMat);

    // Tactical Weapon Display Rack (rear-right behind podium)
    const rackGroup = new THREE.Group();
    rackGroup.position.set(3.2, -0.5, -5.9);
    rackGroup.rotation.y = -0.32;
    this.envGroup.add(rackGroup);
    const rackBack = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.8, 0.18), steelDark);
    rackBack.position.set(0, 1.4, 0);
    rackGroup.add(rackBack);
    const rackTopBar = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.14, 0.34), goldAccent);
    rackTopBar.position.set(0, 2.82, 0.06);
    rackGroup.add(rackTopBar);
    for (let i = 0; i < 3; i++) {
      const rx = -0.72 + i * 0.72;
      const gunSil = new THREE.Mesh(new THREE.BoxGeometry(0.14, i === 1 ? 1.85 : 1.45, 0.2), steelMid);
      gunSil.position.set(rx, 1.35, 0.18);
      rackGroup.add(gunSil);
      const glowAcc = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.55, 0.06),
        i === 2 ? cyanAccent : goldAccent
      );
      glowAcc.position.set(rx, 1.42, 0.28);
      rackGroup.add(glowAcc);
    }

    // Smooth 32-segment Rotating Comms / Radar Spire Pylon (rear-left behind podium)
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 4.6, 32), steelDark);
    pylon.position.set(-3.4, 1.8, -6.1);
    this.envGroup.add(pylon);

    const pylonCollar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 14, 40), cyanAccent);
    pylonCollar.rotation.x = Math.PI / 2;
    pylonCollar.position.set(-3.4, 2.6, -6.1);
    this.envGroup.add(pylonCollar);

    this.radarDish = new THREE.Group();
    this.radarDish.position.set(-3.4, 4.25, -6.1);
    this.envGroup.add(this.radarDish);
    const dishBar = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.22), steelMid);
    this.radarDish.add(dishBar);
    const dishWingL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.24), cyanAccent);
    dishWingL.position.x = -0.82;
    this.radarDish.add(dishWingL);
    const dishWingR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.24), cyanAccent);
    dishWingR.position.x = 0.82;
    this.radarDish.add(dishWingR);

    this.beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff5252,
      emissive: 0xff5252,
      emissiveIntensity: 2.2,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 18), this.beaconMat);
    beacon.position.set(-3.4, 4.62, -6.1);
    this.envGroup.add(beacon);

    // Twin Floating Holographic Telemetry Screens + circular floor projector pads
    const holoSpecs: [number, number, number, number, string, string, string][] = [
      [-4.1, 2.7, -4.1, 0.38, 'RIVALS 3D', 'TACTICAL ARENA', '#00e5ff'],
      [4.1, 2.7, -4.1, -0.38, '3V3 ARENA', 'SQUAD TELEMETRY', '#ffb300'],
    ];
    for (const [hx, hy, hz, rotY, label, sub, col] of holoSpecs) {
      const mat = new THREE.MeshBasicMaterial({
        map: createHoloScreenTexture(label, sub, col),
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.holoMats.push(mat);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 2.55), mat);
      scr.position.set(hx, hy, hz);
      scr.rotation.y = rotY;
      this.envGroup.add(scr);

      // Smooth circular hologram projector pad on hangar floor underneath each monitor
      const emitterPad = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 0.12, 48), steelDark);
      emitterPad.position.set(hx, -0.44, hz);
      this.envGroup.add(emitterPad);

      const emitterRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.5, 0.025, 14, 48),
        col === '#00e5ff' ? cyanAccent : goldAccent
      );
      emitterRing.rotation.x = Math.PI / 2;
      emitterRing.position.set(hx, -0.37, hz);
      this.envGroup.add(emitterRing);
    }

    // Rising atmospheric glowing energy embers (soft circular glow sprites, no harsh square points!)
    const emberCount = 110;
    const emberPos = new Float32Array(emberCount * 3);
    this.emberBaseY = new Float32Array(emberCount);
    for (let i = 0; i < emberCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = 2.2 + Math.random() * 9.2;
      emberPos[i * 3] = Math.cos(a) * rad;
      const y = Math.random() * 6.8;
      emberPos[i * 3 + 1] = y;
      this.emberBaseY[i] = y;
      emberPos[i * 3 + 2] = Math.sin(a) * rad - 1.5;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: 0xffe066,
      map: createGlowParticleTexture(),
      size: 0.24,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.embers = new THREE.Points(emberGeo, emberMat);
    this.envGroup.add(this.embers);

    // =========================================================================
    // 3. HERO OPERATOR + 2 SQUAD WINGMEN WITH GROUNDED CONTACT SHADOWS
    // =========================================================================
    const shadowTex = createContactShadowTexture();
    const makeShadowDisc = (x: number, y: number, z: number, scale: number) => {
      const disc = new THREE.Mesh(
        new THREE.PlaneGeometry(1.75 * scale, 1.75 * scale),
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(x, y, z);
      return disc;
    };

    this.hero = this.createOperator(0);
    this.hero.group.position.set(0, 0.06, 0.35);
    this.hero.group.scale.setScalar(1.08);
    this.spinGroup.add(this.hero.group);
    this.spinGroup.add(makeShadowDisc(0, 0.075, 0.35, 1.1));

    const wingLeft = this.createOperator(0);
    wingLeft.group.position.set(-1.9, 0.06, -0.95);
    wingLeft.group.rotation.y = 0.28;
    wingLeft.group.visible = false;
    wingLeft.group.add(makeShadowDisc(0, 0.015, 0, 0.95));
    this.spinGroup.add(wingLeft.group);

    const wingRight = this.createOperator(0);
    wingRight.group.position.set(1.9, 0.06, -0.95);
    wingRight.group.rotation.y = -0.28;
    wingRight.group.visible = false;
    wingRight.group.add(makeShadowDisc(0, 0.015, 0, 0.95));
    this.spinGroup.add(wingRight.group);
    this.wingmen = [wingLeft, wingRight];

    // 4-Point Studio Esports Lighting (key spotlight + cyan rim + warm amber fill + subtle under-deck glow)
    this.spotLight = new THREE.SpotLight(0xfffbeb, 20, 30, Math.PI / 3.3, 0.48, 1.12);
    this.spotLight.position.set(3.2, 8.8, 6.8);
    this.spotLight.target = this.hero.group;
    this.group.add(this.spotLight);

    this.rimGlow = new THREE.PointLight(0x00e5ff, 11, 18, 1.35);
    this.rimGlow.position.set(-3.2, 3.6, -3.4);
    this.group.add(this.rimGlow);

    this.warmFill = new THREE.PointLight(0xffb300, 7.5, 16, 1.45);
    this.warmFill.position.set(3.8, 3.1, -2.2);
    this.group.add(this.warmFill);

    this.deckUplight = new THREE.PointLight(0x00e5ff, 4.2, 9.5, 1.6);
    this.deckUplight.position.set(0, 0.35, 2.2);
    this.group.add(this.deckUplight);
  }

  private createOperator(team: 0 | 1): LobbyOperator {
    const g = new THREE.Group();
    const isBlue = team === 0;
    const mk = (c: number, r = 0.4, m = 0.3, e = 0, ei = 0) =>
      new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, emissive: e, emissiveIntensity: ei });

    const torsoMat = mk(0x1e293b, 0.42, 0.38);
    const plateMat = mk(isBlue ? 0x0ea5e9 : 0xf43f5e, 0.3, 0.42);
    const helmetMat = mk(isBlue ? 0x0284c7 : 0xe11d48, 0.26, 0.46);
    const armMat = mk(isBlue ? 0x0369a1 : 0xbe123c, 0.36, 0.32);
    const coreMat = mk(isBlue ? 0xbae6fd : 0xfecdd3, 0.2, 0.2, isBlue ? 0x00e5ff : 0xf43f5e, 1.3);
    const visorMat = mk(0x0f172a, 0.1, 0.88, isBlue ? 0x00e5ff : 0xf43f5e, 0.9);
    const legMat = mk(0x334155, 0.48, 0.26);
    const skinMat = mk(0xfef3c7, 0.56, 0.04);

    // Torso & armored chest plate
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.52), torsoMat);
    torso.position.set(0, 1.24, 0);
    g.add(torso);

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.56, 0.59), plateMat);
    plate.position.set(0, 1.3, 0);
    g.add(plate);

    const core = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.06), coreMat);
    core.position.set(0, 1.34, 0.3);
    g.add(core);

    // Head + helmet + glowing visor
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.72, 0);
    g.add(headGroup);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.58, 0.62), skinMat);
    head.position.set(0, 0.28, 0);
    headGroup.add(head);

    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.24, 0.7), helmetMat);
    helmet.position.set(0, 0.5, 0);
    headGroup.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.1), visorMat);
    visor.position.set(0, 0.32, 0.31);
    headGroup.add(visor);

    // Legs in confident slight wide stance
    const lLeg = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.8, 0.42), legMat);
    lLeg.position.set(0.25, 0.4, 0);
    lLeg.rotation.z = -0.05;
    g.add(lLeg);

    const rLeg = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.8, 0.42), legMat);
    rLeg.position.set(-0.25, 0.4, 0);
    rLeg.rotation.z = 0.05;
    g.add(rLeg);

    // Left arm (relaxed at side)
    const leftArm = new THREE.Group();
    leftArm.position.set(0.68, 1.56, 0);
    leftArm.rotation.z = 0.12;
    g.add(leftArm);
    const lArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.78, 0.36), armMat);
    lArmMesh.position.set(0, -0.34, 0);
    leftArm.add(lArmMesh);

    // Right arm (true -X side in +Z facing character space!) holding equipped gun
    const rightArm = new THREE.Group();
    rightArm.position.set(-0.68, 1.56, 0);
    rightArm.rotation.set(-0.78, 0.16, -0.08);
    g.add(rightArm);
    const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.78, 0.36), armMat);
    rArmMesh.position.set(0, -0.34, 0);
    rightArm.add(rArmMesh);

    // Detailed showcase weapon attached to right hand
    const gunGroup = new THREE.Group();
    gunGroup.position.set(0, -0.68, 0.16);
    gunGroup.rotation.x = Math.PI / 2 - 0.15;
    rightArm.add(gunGroup);

    const gunColorMat = mk(0x0f172a, 0.28, 0.78);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.74), gunColorMat);
    gunGroup.add(body);

    const barrelMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 0.48),
      mk(0xcbd5e1, 0.2, 0.88)
    );
    barrelMesh.position.set(0, 0.04, 0.54);
    gunGroup.add(barrelMesh);

    const scopeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.04, 0.28, 24),
      mk(0x334155, 0.26, 0.72)
    );
    scopeMesh.rotation.x = Math.PI / 2;
    scopeMesh.position.set(0, 0.14, -0.02);
    gunGroup.add(scopeMesh);

    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.05, 0.32),
      mk(0x00e5ff, 0.2, 0.2, 0x00e5ff, 1.15)
    );
    accent.position.set(0, 0.02, 0.08);
    gunGroup.add(accent);

    return {
      group: g,
      headGroup,
      rightArm,
      leftArm,
      torsoMat,
      plateMat,
      helmetMat,
      armMat,
      coreMat,
      visorMat,
      gunGroup,
      gunColorMat,
      barrelMesh,
      scopeMesh,
    };
  }

  private applyTeamColors(op: LobbyOperator, team: 0 | 1): void {
    const isBlue = team === 0;
    op.plateMat.color.setHex(isBlue ? 0x0ea5e9 : 0xf43f5e);
    op.helmetMat.color.setHex(isBlue ? 0x0284c7 : 0xe11d48);
    op.armMat.color.setHex(isBlue ? 0x0369a1 : 0xbe123c);
    op.coreMat.color.setHex(isBlue ? 0xbae6fd : 0xfecdd3);
    op.coreMat.emissive.setHex(isBlue ? 0x00e5ff : 0xf43f5e);
    op.visorMat.emissive.setHex(isBlue ? 0x00e5ff : 0xf43f5e);
  }

  public setState(myTeam: 0 | 1, teammateCount: number, primary: PrimaryId): void {
    this.applyTeamColors(this.hero, myTeam);
    const accentHex = myTeam === 0 ? 0x00e5ff : 0xf43f5e;
    this.rimGlow.color.setHex(accentHex);
    this.deckUplight.color.setHex(accentHex);
    this.scanRingMat.color.setHex(accentHex);
    for (const m of this.teamStripMats) {
      m.color.setHex(accentHex);
      m.emissive.setHex(myTeam === 0 ? 0x00b8d4 : 0xe11d48);
    }

    if (primary === 'sniper') {
      this.hero.gunColorMat.color.setHex(0x1e293b);
      this.hero.barrelMesh.scale.set(0.85, 0.85, 1.55);
      this.hero.barrelMesh.position.z = 0.68;
      this.hero.scopeMesh.visible = true;
    } else if (primary === 'shotgun') {
      this.hero.gunColorMat.color.setHex(0x9a3412);
      this.hero.barrelMesh.scale.set(1.5, 1.4, 0.78);
      this.hero.barrelMesh.position.z = 0.44;
      this.hero.scopeMesh.visible = false;
    } else {
      this.hero.gunColorMat.color.setHex(0x0f172a);
      this.hero.barrelMesh.scale.set(1, 1, 1);
      this.hero.barrelMesh.position.z = 0.54;
      this.hero.scopeMesh.visible = true;
    }

    this.wingmen[0].group.visible = teammateCount >= 1;
    this.wingmen[1].group.visible = teammateCount >= 2;
    this.applyTeamColors(this.wingmen[0], myTeam);
    this.applyTeamColors(this.wingmen[1], myTeam);
  }

  public onDragStart(x: number): void {
    this.dragging = true;
    this.lastDragX = x;
  }

  public onDragMove(x: number): void {
    if (!this.dragging) return;
    const dx = x - this.lastDragX;
    this.lastDragX = x;
    this.userYaw += dx * 0.011;
  }

  public onDragEnd(): void {
    this.dragging = false;
  }

  public updateCameraAndAnim(
    camera: THREE.PerspectiveCamera,
    elapsed: number,
    baseFov = 75
  ): void {
    this.group.visible = true;
    if (Math.abs(camera.fov - baseFov) > 0.05) {
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
    }
    this.spinGroup.rotation.y = this.userYaw + Math.sin(elapsed * 0.35) * 0.05;
    this.outerRing.rotation.z = elapsed * 0.16;
    this.innerRing.rotation.z = -elapsed * 0.28;
    this.radarDish.rotation.y = elapsed * 0.9;
    this.beaconMat.emissiveIntensity = Math.sin(elapsed * 4.5) > 0.2 ? 2.5 : 0.25;

    // Gentle breathing pulse on holographic scan ring, floor aura, monitors & light beams
    const scanPulse = 0.5 + 0.5 * Math.sin(elapsed * 2.0);
    this.scanRingMat.opacity = 0.14 + scanPulse * 0.16;
    const scanScale = 0.98 + scanPulse * 0.04;
    this.scanRing.scale.set(scanScale, scanScale, 1);
    this.floorAuraMat.opacity = 0.68 + Math.sin(elapsed * 1.4) * 0.12;

    for (let i = 0; i < this.holoMats.length; i++) {
      this.holoMats[i].opacity = 0.72 + Math.sin(elapsed * 2.2 + i * 1.5) * 0.1;
    }
    for (let i = 0; i < this.beamMats.length; i++) {
      const base = i === 1 ? 0.19 : 0.13;
      this.beamMats[i].opacity = base + Math.sin(elapsed * 1.3 + i * 1.2) * 0.025;
    }

    // Drift glowing embers slowly upward around the stage
    const posAttr = this.embers.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const y = (this.emberBaseY[i] + elapsed * 0.42) % 6.8;
      posAttr.setY(i, y);
    }
    posAttr.needsUpdate = true;

    // Subtle heroic breathing & alive idle motion
    const breathe = Math.sin(elapsed * 2.1) * 0.03;
    this.hero.headGroup.rotation.y = Math.sin(elapsed * 0.7) * 0.14;
    this.hero.headGroup.position.y = 1.72 + breathe * 0.6;
    this.hero.rightArm.rotation.x = -0.78 + Math.sin(elapsed * 1.9) * 0.025;
    this.hero.leftArm.rotation.z = 0.12 + Math.sin(elapsed * 1.6) * 0.025;

    for (let i = 0; i < this.wingmen.length; i++) {
      const w = this.wingmen[i];
      if (!w.group.visible) continue;
      w.headGroup.rotation.y = Math.sin(elapsed * 0.65 + i * 2.1) * 0.16;
      w.rightArm.rotation.x = -0.78 + Math.sin(elapsed * 1.7 + i) * 0.02;
    }

    // Frame operator heroically on the smooth circular plinth with hangar bay behind
    camera.position.set(
      Math.sin(elapsed * 0.25) * 0.12,
      this.pedestalY + 2.22 + Math.sin(elapsed * 0.9) * 0.04,
      6.75
    );
    camera.lookAt(0, this.pedestalY + 1.36, -0.4);
  }

  public dispose(): void {
    const disposedTextures = new Set<THREE.Texture>();
    this.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh || (obj as THREE.Points).isPoints) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (!mat) continue;
          const std = mat as THREE.MeshStandardMaterial;
          for (const tex of [std.map, std.bumpMap, std.alphaMap]) {
            if (tex && !disposedTextures.has(tex)) {
              disposedTextures.add(tex);
              tex.dispose();
            }
          }
          mat.dispose();
        }
      }
    });
  }
}
