import * as THREE from 'three';
import { createCrateTexture, createFloorTexture } from './textures';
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
 * High-res procedural machined carbon/steel circular stage deck texture
 */
function createLobbyDeckTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Radial brushed gunmetal gradient
  const grad = ctx.createRadialGradient(c, c, 24, c, c, c);
  grad.addColorStop(0, '#263449');
  grad.addColorStop(0.55, '#172033');
  grad.addColorStop(0.88, '#0f172a');
  grad.addColorStop(1, '#090e1a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle machined radial sector grooves
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 58, c + Math.sin(a) * 58);
    ctx.lineTo(c + Math.cos(a) * 244, c + Math.sin(a) * 244);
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
  drawRing(236, 'rgba(255, 179, 0, 0.55)', 6);
  drawRing(222, 'rgba(255, 179, 0, 0.25)', 10, [14, 14]);
  drawRing(172, 'rgba(0, 229, 255, 0.42)', 3);
  drawRing(160, 'rgba(255, 255, 255, 0.14)', 2, [6, 10]);
  drawRing(112, 'rgba(0, 229, 255, 0.55)', 3);
  drawRing(58, 'rgba(255, 179, 0, 0.48)', 3);

  // Inner hex plate outline
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
    const x = c + Math.cos(a) * 86;
    const y = c + Math.sin(a) * 86;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();

  // Machined rivets around outer deck ring
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const rx = c + Math.cos(a) * 204;
    const ry = c + Math.sin(a) * 204;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.arc(rx + 1, ry + 1, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.4)';
    ctx.beginPath();
    ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Matching grayscale bump map for the machined circular deck
 */
function createLobbyDeckBump(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 58, c + Math.sin(a) * 58);
    ctx.lineTo(c + Math.cos(a) * 244, c + Math.sin(a) * 244);
    ctx.stroke();
  }
  for (const r of [236, 172, 112, 58]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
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
  grad.addColorStop(0, 'rgba(2, 6, 18, 0.78)');
  grad.addColorStop(0.55, 'rgba(2, 6, 18, 0.36)');
  grad.addColorStop(1, 'rgba(2, 6, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Futuristic holographic esports screen texture for rear hangar monitors
 */
function createHoloScreenTexture(title: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(6, 14, 28, 0.85)';
  ctx.fillRect(0, 0, 256, 384);

  // Subtle horizontal scanlines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let y = 0; y < 384; y += 6) {
    ctx.fillRect(0, y, 256, 2);
  }

  // Border frame
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 240, 368);

  // Header bar
  ctx.fillStyle = accent;
  ctx.fillRect(18, 20, 220, 34);
  ctx.fillStyle = '#060b16';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 44);

  // Tactical radar circle graphic
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(128, 148, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 148, 32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(64, 148);
  ctx.lineTo(192, 148);
  ctx.moveTo(128, 84);
  ctx.lineTo(128, 212);
  ctx.stroke();

  // Telemetry bars at bottom
  const bars = [0.78, 0.92, 0.64, 0.85, 0.52];
  for (let i = 0; i < bars.length; i++) {
    const y = 242 + i * 24;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(24, y, 208, 12);
    ctx.fillStyle = accent;
    ctx.fillRect(24, y, Math.round(208 * bars[i]), 12);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * PUBG Mobile / AAA Esports 3D Lobby Hangar & Tactical Showcase Stage:
 * Textured machined circular hero plinth, multi-level hangar floor, overhead gantry
 * floodlights, tactical weapon rack, supply crates, rotating radar spire, floating
 * holographic telemetry panels, and rising energy embers.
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
  private readonly radarDish: THREE.Group;
  private readonly beaconMat: THREE.MeshStandardMaterial;
  private readonly holoMats: THREE.MeshBasicMaterial[] = [];
  private readonly teamStripMats: THREE.MeshStandardMaterial[] = [];
  private readonly embers: THREE.Points;
  private readonly emberBaseY: Float32Array;
  private readonly spotLight: THREE.SpotLight;
  private readonly rimGlow: THREE.PointLight;
  private readonly warmFill: THREE.PointLight;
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
      roughness: 0.36,
      metalness: 0.72,
    });
    const steelMid = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.34,
      metalness: 0.62,
    });
    const goldAccent = new THREE.MeshStandardMaterial({
      color: 0xffb300,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.72,
      roughness: 0.22,
      metalness: 0.85,
    });
    const cyanAccent = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00b8d4,
      emissiveIntensity: 1.05,
      roughness: 0.18,
      metalness: 0.65,
    });
    this.teamStripMats.push(cyanAccent);

    const hangarFloorMat = new THREE.MeshStandardMaterial({
      map: createFloorTexture('#151e30', 'rgba(0,229,255,0.22)', 'rgba(255,179,0,0.12)', 7, 7),
      roughness: 0.36,
      metalness: 0.45,
    });
    const deckTopMat = new THREE.MeshStandardMaterial({
      map: createLobbyDeckTexture(),
      bumpMap: createLobbyDeckBump(),
      bumpScale: 0.04,
      roughness: 0.28,
      metalness: 0.56,
    });
    const crateMat = new THREE.MeshStandardMaterial({
      map: createCrateTexture('#d97706', '#78350f'),
      roughness: 0.52,
      metalness: 0.22,
    });
    const darkCrateMat = new THREE.MeshStandardMaterial({
      map: createCrateTexture('#334155', '#0f172a'),
      roughness: 0.44,
      metalness: 0.42,
    });

    // =========================================================================
    // 1. MULTI-TIERED HANGAR FLOOR & MACHINED HERO STAGE DECK
    // =========================================================================
    // Broad octagonal tactical hangar floor beneath the central plinth
    const hangarFloor = new THREE.Mesh(new THREE.CylinderGeometry(14.8, 15.6, 0.7, 8), hangarFloorMat);
    hangarFloor.position.y = -0.85;
    hangarFloor.receiveShadow = true;
    this.envGroup.add(hangarFloor);

    // Illuminated outer floor trim octagon
    const hangarBorder = new THREE.Mesh(new THREE.TorusGeometry(14.5, 0.08, 10, 8), steelMid);
    hangarBorder.rotation.x = Math.PI / 2;
    hangarBorder.rotation.z = Math.PI / 8;
    hangarBorder.position.y = -0.46;
    this.envGroup.add(hangarBorder);

    // 4 radial lit floor walkway strips radiating out from the plinth
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const walk = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 9.2), steelMid);
      walk.position.set(Math.sin(a) * 8.6, -0.47, Math.cos(a) * 8.6);
      walk.rotation.y = a;
      this.envGroup.add(walk);

      const ledLine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 8.6), i % 2 === 0 ? cyanAccent : goldAccent);
      ledLine.position.set(Math.sin(a) * 8.6, -0.45, Math.cos(a) * 8.6);
      ledLine.rotation.y = a;
      this.envGroup.add(ledLine);
    }

    // Lower octagonal stepped stage foundation (rotates with spinGroup)
    const stepBase = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 5.8, 0.34, 8), steelDark);
    stepBase.position.y = -0.35;
    stepBase.receiveShadow = true;
    this.spinGroup.add(stepBase);

    // Glowing under-lip energy ring beneath the upper stage floor
    const underGlow = new THREE.Mesh(new THREE.CylinderGeometry(4.55, 4.75, 0.14, 32), cyanAccent);
    underGlow.position.y = -0.14;
    this.spinGroup.add(underGlow);

    // Main circular machined textured hero deck (multi-material: dark side + textured top!)
    const deckGeo = new THREE.CylinderGeometry(4.5, 4.65, 0.16, 48);
    const deck = new THREE.Mesh(deckGeo, [steelDark, deckTopMat, steelDark]);
    deck.position.y = -0.02;
    deck.receiveShadow = true;
    this.spinGroup.add(deck);

    // Sleek counter-rotating floating holographic accent rings + perimeter beacons
    this.outerRing = new THREE.Mesh(new THREE.TorusGeometry(4.62, 0.055, 14, 72), goldAccent);
    this.outerRing.rotation.x = Math.PI / 2;
    this.outerRing.position.y = 0.05;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const node = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.09, 0.14),
        i % 2 === 0 ? cyanAccent : goldAccent
      );
      node.position.set(Math.cos(a) * 4.62, Math.sin(a) * 4.62, 0.04);
      node.rotation.z = a;
      this.outerRing.add(node);
    }
    this.spinGroup.add(this.outerRing);

    this.innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.032, 12, 56), cyanAccent);
    this.innerRing.rotation.x = Math.PI / 2;
    this.innerRing.position.y = 0.08;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.07), goldAccent);
      tick.position.set(Math.cos(a) * 1.75, Math.sin(a) * 1.75, 0.02);
      tick.rotation.z = a;
      this.innerRing.add(tick);
    }
    this.spinGroup.add(this.innerRing);

    // =========================================================================
    // 2. DETAILED REAR HANGAR ARCHITECTURE & TACTICAL PROPS
    // =========================================================================
    // Overhead Curved Tactical Steel Arch / Floodlight Gantry behind the hero
    const archLeft = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.8, 0.9), steelDark);
    archLeft.position.set(-5.8, 2.9, -4.6);
    archLeft.rotation.z = -0.14;
    this.envGroup.add(archLeft);

    const archRight = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.8, 0.9), steelDark);
    archRight.position.set(5.8, 2.9, -4.6);
    archRight.rotation.z = 0.14;
    this.envGroup.add(archRight);

    const gantryTop = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.62, 1.15), steelDark);
    gantryTop.position.set(0, 6.15, -4.6);
    this.envGroup.add(gantryTop);

    // Diagonal truss struts + 3 overhead glowing studio light bars
    for (const gx of [-3.4, 0, 3.4]) {
      const lampHousing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 0.55), steelMid);
      lampHousing.position.set(gx, 5.75, -4.45);
      this.envGroup.add(lampHousing);

      const lampGlow = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 0.08, 0.32),
        new THREE.MeshBasicMaterial({ color: gx === 0 ? 0xfffbeb : 0x67e8f9 })
      );
      lampGlow.position.set(gx, 5.64, -4.42);
      this.envGroup.add(lampGlow);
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
    const addCrate = (x: number, y: number, z: number, w: number, h: number, d: number, rotY: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y + h / 2 - 0.5, z);
      m.rotation.y = rotY;
      this.envGroup.add(m);
    };
    // Left supply stack
    addCrate(-4.8, 0, -5.8, 1.8, 1.35, 1.4, 0.24, darkCrateMat);
    addCrate(-6.4, 0, -4.2, 1.45, 1.15, 1.35, -0.35, crateMat);
    addCrate(-4.9, 1.35, -5.8, 1.1, 0.82, 1.0, 0.52, crateMat);
    // Right supply stack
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
    // Mounted display rifle, sniper & katana silhouettes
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

    // Rotating Comms / Radar Spire Pylon (rear-left behind podium)
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 4.6, 8), steelDark);
    pylon.position.set(-3.4, 1.8, -6.1);
    this.envGroup.add(pylon);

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
      emissiveIntensity: 2.0,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), this.beaconMat);
    beacon.position.set(-3.4, 4.62, -6.1);
    this.envGroup.add(beacon);

    // Twin Floating Holographic Telemetry Screens flanking the gantry
    const holoSpecs: [number, number, number, number, string, string][] = [
      [-4.1, 2.7, -4.1, 0.38, 'RIVALS 3D', '#00e5ff'],
      [4.1, 2.7, -4.1, -0.38, '3V3 ARENA', '#ffb300'],
    ];
    for (const [hx, hy, hz, rotY, label, col] of holoSpecs) {
      const mat = new THREE.MeshBasicMaterial({
        map: createHoloScreenTexture(label, col),
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.holoMats.push(mat);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 2.55), mat);
      scr.position.set(hx, hy, hz);
      scr.rotation.y = rotY;
      this.envGroup.add(scr);
    }

    // Rising atmospheric energy embers around the lobby podium
    const emberCount = 85;
    const emberPos = new Float32Array(emberCount * 3);
    this.emberBaseY = new Float32Array(emberCount);
    for (let i = 0; i < emberCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = 2.4 + Math.random() * 8.5;
      emberPos[i * 3] = Math.cos(a) * rad;
      const y = Math.random() * 6.5;
      emberPos[i * 3 + 1] = y;
      this.emberBaseY[i] = y;
      emberPos[i * 3 + 2] = Math.sin(a) * rad - 1.5;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      color: 0xffe066,
      size: 0.14,
      transparent: true,
      opacity: 0.68,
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

    // 3-Point Studio Esports Lighting (key spotlight + cool cyan rim + warm amber fill)
    this.spotLight = new THREE.SpotLight(0xfffbeb, 18, 28, Math.PI / 3.4, 0.45, 1.15);
    this.spotLight.position.set(3.2, 8.6, 6.8);
    this.spotLight.target = this.hero.group;
    this.group.add(this.spotLight);

    this.rimGlow = new THREE.PointLight(0x00e5ff, 9.5, 16, 1.4);
    this.rimGlow.position.set(-3.2, 3.6, -3.4);
    this.group.add(this.rimGlow);

    this.warmFill = new THREE.PointLight(0xffb300, 6.5, 15, 1.5);
    this.warmFill.position.set(3.8, 3.1, -2.2);
    this.group.add(this.warmFill);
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
      new THREE.CylinderGeometry(0.045, 0.04, 0.28, 18),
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

  public updateCameraAndAnim(camera: THREE.PerspectiveCamera, elapsed: number): void {
    this.group.visible = true;
    this.spinGroup.rotation.y = this.userYaw + Math.sin(elapsed * 0.35) * 0.05;
    this.outerRing.rotation.z = elapsed * 0.16;
    this.innerRing.rotation.z = -elapsed * 0.28;
    this.radarDish.rotation.y = elapsed * 0.9;
    this.beaconMat.emissiveIntensity = Math.sin(elapsed * 4.5) > 0.2 ? 2.4 : 0.2;

    // Gentle holographic pulse on rear hangar monitors
    for (let i = 0; i < this.holoMats.length; i++) {
      this.holoMats[i].opacity = 0.64 + Math.sin(elapsed * 2.2 + i * 1.5) * 0.1;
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

    // Frame operator heroically on the textured plinth with hangar gantry behind
    camera.position.set(0, this.pedestalY + 2.2 + Math.sin(elapsed * 0.9) * 0.04, 6.75);
    camera.lookAt(0, this.pedestalY + 1.38, -0.4);
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh || (obj as THREE.Points).isPoints) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat?.dispose();
      }
    });
  }
}
