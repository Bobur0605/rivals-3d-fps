import * as THREE from 'three';
import type { SurfaceMaterial } from './types';
import type { WeaponId } from './weapons/config';

export interface TracerOptions {
  weapon?: WeaponId | 'bot';
  muzzlePuff?: boolean;
  onArrive?: () => void;
}

interface BulletProjectile {
  group: THREE.Group;
  headMat: THREE.MeshBasicMaterial;
  tailMat: THREE.MeshBasicMaterial;
  tailMesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  dir: THREE.Vector3;
  totalDist: number;
  traveled: number;
  speed: number;
  maxStreakLen: number;
  arrived: boolean;
  onArrive?: () => void;
}

interface VaporTrail {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  baseOpacity: number;
  driftY: number;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  alignToVel: boolean;
  bounce: number;
  baseScale: THREE.Vector3;
}

interface PuffParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
  billboard: boolean;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
  maxScale: number;
  baseOpacity: number;
}

interface ImpactDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const MAX_DECALS = 48;

function createBulletStreakTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Longitudinal fade (top = bright hot bullet tip, bottom = soft wispy tail)
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1)');
  vGrad.addColorStop(0.14, 'rgba(255, 250, 220, 0.96)');
  vGrad.addColorStop(0.45, 'rgba(255, 225, 160, 0.58)');
  vGrad.addColorStop(0.8, 'rgba(255, 190, 120, 0.16)');
  vGrad.addColorStop(1.0, 'rgba(255, 170, 90, 0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 64, 256);

  // Soft horizontal core falloff
  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 64, 0);
  hGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
  hGrad.addColorStop(0.32, 'rgba(255,255,255,0.85)');
  hGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
  hGrad.addColorStop(0.68, 'rgba(255,255,255,0.85)');
  hGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDustPuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Layered soft organic clouds
  const blobs = [
    [64, 64, 52, 0.85],
    [48, 56, 36, 0.55],
    [78, 58, 34, 0.52],
    [60, 76, 38, 0.5],
  ];
  for (const [bx, by, br, alpha] of blobs) {
    const grad = ctx.createRadialGradient(bx, by, 4, bx, by, br);
    grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    grad.addColorStop(0.52, `rgba(240, 244, 248, ${alpha * 0.45})`);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createImpactFlashTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 2, c, c, c);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.25, 'rgba(255, 240, 175, 0.9)');
  grad.addColorStop(0.55, 'rgba(255, 150, 40, 0.38)');
  grad.addColorStop(1, 'rgba(255, 120, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle star spikes
  ctx.strokeStyle = 'rgba(255, 250, 220, 0.72)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 10, c + Math.sin(a) * 10);
    ctx.lineTo(c + Math.cos(a) * 56, c + Math.sin(a) * 56);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDecalTexture(material: SurfaceMaterial): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  if (material === 'metal') {
    // Scorched heat halo
    const halo = ctx.createRadialGradient(c, c, 8, c, c, 50);
    halo.addColorStop(0, 'rgba(15, 23, 42, 0.92)');
    halo.addColorStop(0.45, 'rgba(51, 65, 85, 0.55)');
    halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(c, c, 50, 0, Math.PI * 2);
    ctx.fill();

    // Bright scraped metallic silver rim
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(c, c, 20, 0, Math.PI * 2);
    ctx.stroke();

    // Dark recessed bullet dent
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.arc(c, c, 14, 0, Math.PI * 2);
    ctx.fill();

    // Tiny bright scrape rays
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * 19, c + Math.sin(a) * 19);
      ctx.lineTo(c + Math.cos(a) * (30 + (i % 3) * 7), c + Math.sin(a) * (30 + (i % 3) * 7));
      ctx.stroke();
    }
  } else if (material === 'wood') {
    // Pale exposed splintered wood fibers along grain
    const tear = ctx.createRadialGradient(c, c, 6, c, c, 46);
    tear.addColorStop(0, 'rgba(42, 22, 10, 0.96)');
    tear.addColorStop(0.45, 'rgba(214, 163, 108, 0.72)');
    tear.addColorStop(1, 'rgba(180, 116, 59, 0)');
    ctx.fillStyle = tear;
    ctx.save();
    ctx.translate(c, c);
    ctx.scale(1.35, 0.8);
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Torn wood fiber streaks
    ctx.strokeStyle = 'rgba(232, 196, 150, 0.82)';
    ctx.lineWidth = 3;
    for (let i = -3; i <= 3; i++) {
      const y = c + i * 6;
      const span = 26 + (3 - Math.abs(i)) * 9;
      ctx.beginPath();
      ctx.moveTo(c - span, y);
      ctx.lineTo(c + span, y + (i % 2 === 0 ? 2 : -2));
      ctx.stroke();
    }

    // Jagged dark puncture hole
    ctx.fillStyle = '#1c0f07';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = i % 2 === 0 ? 15 : 10;
      const px = c + Math.cos(a) * r * 1.15;
      const py = c + Math.sin(a) * r * 0.85;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    // Concrete: dusty pale stone splash + radial fractures + dark crater
    const dust = ctx.createRadialGradient(c, c, 12, c, c, 56);
    dust.addColorStop(0, 'rgba(226, 232, 240, 0.78)');
    dust.addColorStop(0.55, 'rgba(148, 163, 184, 0.42)');
    dust.addColorStop(1, 'rgba(148, 163, 184, 0)');
    ctx.fillStyle = dust;
    ctx.beginPath();
    ctx.arc(c, c, 56, 0, Math.PI * 2);
    ctx.fill();

    // Jagged stress cracks radiating outward
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.35;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * 14, c + Math.sin(a) * 14);
      const midR = 28 + (i % 2) * 6;
      ctx.lineTo(c + Math.cos(a + 0.14) * midR, c + Math.sin(a + 0.14) * midR);
      ctx.lineTo(c + Math.cos(a - 0.08) * (midR + 18), c + Math.sin(a - 0.08) * (midR + 18));
      ctx.stroke();
    }

    // Chipped dark concrete crater
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 13 + (i % 3) * 3.5;
      const px = c + Math.cos(a) * r;
      const py = c + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.arc(c, c, 9.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class EffectsManager {
  private readonly scene: THREE.Scene;
  private bullets: BulletProjectile[] = [];
  private vapors: VaporTrail[] = [];
  private particles: DebrisParticle[] = [];
  private puffs: PuffParticle[] = [];
  private rings: ShockRing[] = [];
  private decals: ImpactDecal[] = [];

  // Shared lightweight geometries & procedural textures (zero per-shot texture allocations!)
  private readonly bulletHeadGeom: THREE.ConeGeometry;
  private readonly bulletTailGeom: THREE.CylinderGeometry;
  private readonly sparkStreakGeom = new THREE.BoxGeometry(0.026, 0.026, 0.32);
  private readonly chipGeom = new THREE.DodecahedronGeometry(0.062, 0);
  private readonly splinterGeom = new THREE.BoxGeometry(0.036, 0.02, 0.27);
  private readonly sparkBoxGeom = new THREE.BoxGeometry(0.095, 0.095, 0.095);
  private readonly planeGeom = new THREE.PlaneGeometry(1, 1);
  private readonly decalGeom = new THREE.PlaneGeometry(0.42, 0.42);
  private readonly shockRingGeom = new THREE.RingGeometry(0.68, 1.0, 28);
  private readonly sphereGeom = new THREE.SphereGeometry(1, 16, 12);

  private readonly streakTex: THREE.CanvasTexture;
  private readonly dustTex: THREE.CanvasTexture;
  private readonly flashTex: THREE.CanvasTexture;
  private readonly decalTex: Record<SurfaceMaterial, THREE.CanvasTexture>;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Bullet nose points along +Z
    this.bulletHeadGeom = new THREE.ConeGeometry(1, 3.8, 7);
    this.bulletHeadGeom.rotateX(Math.PI / 2);

    // Tapered hollow tracer streak trailing backward along -Z (0 to -1 in Z)
    this.bulletTailGeom = new THREE.CylinderGeometry(1.0, 0.22, 1.0, 6, 1, true);
    this.bulletTailGeom.rotateX(Math.PI / 2);
    this.bulletTailGeom.translate(0, 0, -0.5);

    this.streakTex = createBulletStreakTexture();
    this.dustTex = createDustPuffTexture();
    this.flashTex = createImpactFlashTexture();
    this.decalTex = {
      metal: createDecalTexture('metal'),
      concrete: createDecalTexture('concrete'),
      wood: createDecalTexture('wood'),
    };
  }

  /**
   * Realistic high-velocity flying ballistic projectile + incandescent tapered tracer tail
   * + subtle lingering air-wake vapor trail + supersonic shock rings on Sniper shots.
   */
  public spawnTracer(
    start: THREE.Vector3,
    end: THREE.Vector3,
    color: number,
    thickness = 0.035,
    life = 0.09,
    options?: TracerOptions
  ): void {
    const delta = new THREE.Vector3().subVectors(end, start);
    const totalDist = delta.length();
    if (totalDist < 0.08) {
      options?.onArrive?.();
      return;
    }
    const dir = delta.clone().divideScalar(totalDist);

    const weapon = options?.weapon;
    const isSniper = weapon === 'sniper' || thickness >= 0.048 || life >= 0.18;
    const isShotgun = weapon === 'shotgun';
    const isBot = weapon === 'bot';

    const speed = isSniper ? 370 : isShotgun ? 195 : isBot ? 190 : weapon === 'pistol' ? 235 : 265;
    const maxStreakLen = isSniper ? 12.5 : isShotgun ? 4.5 : isBot ? 6.0 : weapon === 'pistol' ? 6.2 : 7.4;
    const radius = Math.max(0.018, thickness * (isSniper ? 1.15 : 1.05));

    // 1. Physical traveling bullet slug + glowing plasma/tracer streak
    const group = new THREE.Group();
    group.position.copy(start);
    group.lookAt(end);

    const headMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const headMesh = new THREE.Mesh(this.bulletHeadGeom, headMat);
    headMesh.scale.set(radius * 0.92, radius * 0.92, radius * 1.4);
    group.add(headMesh);

    const tailMat = new THREE.MeshBasicMaterial({
      color,
      map: this.streakTex,
      transparent: true,
      opacity: isSniper ? 0.98 : 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const tailMesh = new THREE.Mesh(this.bulletTailGeom, tailMat);
    const initLen = Math.min(maxStreakLen, totalDist, 0.8);
    tailMesh.scale.set(radius * 1.85, radius * 1.85, Math.max(0.05, initLen));
    group.add(tailMesh);

    this.scene.add(group);
    this.bullets.push({
      group,
      headMat,
      tailMat,
      tailMesh,
      start: start.clone(),
      end: end.clone(),
      dir,
      totalDist,
      traveled: Math.min(totalDist, 0.55),
      speed,
      maxStreakLen,
      arrived: false,
      onArrive: options?.onArrive,
    });

    // 2. Subtle atmospheric air-wake / vapor ribbon (stronger & supersonic on Sniper)
    if (!isShotgun || options?.muzzlePuff) {
      const vaporRadius = isSniper ? 0.036 : 0.013;
      const vaporGeom = new THREE.CylinderGeometry(vaporRadius * 0.65, vaporRadius * 1.25, totalDist, 5, 1, true);
      vaporGeom.rotateX(Math.PI / 2);
      const vaporColor = isSniper ? 0xe0f2fe : isBot ? 0xfecaca : 0xe2e8f0;
      const vaporOpacity = isSniper ? 0.42 : isBot ? 0.14 : 0.18;
      const vaporLife = isSniper ? 0.58 : 0.24;
      const vaporMat = new THREE.MeshBasicMaterial({
        color: vaporColor,
        transparent: true,
        opacity: vaporOpacity,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const vaporMesh = new THREE.Mesh(vaporGeom, vaporMat);
      vaporMesh.position.copy(start).addScaledVector(dir, totalDist * 0.5);
      vaporMesh.lookAt(end);
      this.scene.add(vaporMesh);
      this.vapors.push({
        mesh: vaporMesh,
        mat: vaporMat,
        life: vaporLife,
        maxLife: vaporLife,
        baseOpacity: vaporOpacity,
        driftY: isSniper ? 0.42 : 0.25,
      });
    }

    // 3. Sniper supersonic Mach shockwave rings along the trajectory
    if (isSniper && totalDist > 5) {
      const ringCount = Math.min(3, Math.floor(totalDist / 7));
      for (let i = 1; i <= ringCount; i++) {
        const d = (i / (ringCount + 1)) * Math.min(totalDist - 1.5, 34);
        const pos = start.clone().addScaledVector(dir, d);
        const mat = new THREE.MeshBasicMaterial({
          color: 0xbae6fd,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(this.shockRingGeom, mat);
        ring.position.copy(pos);
        ring.lookAt(end);
        ring.scale.setScalar(0.12);
        this.scene.add(ring);
        this.rings.push({
          mesh: ring,
          mat,
          life: 0.26,
          maxLife: 0.26,
          startScale: 0.12,
          maxScale: 0.82,
          baseOpacity: 0.55,
        });
      }
    }

    // 4. Subtle muzzle gas smoke puff right at barrel exit
    if (options?.muzzlePuff !== false) {
      const puffVel = dir.clone().multiplyScalar(1.8).add(new THREE.Vector3(0, 0.65, 0));
      this.spawnPuff(
        start.clone().addScaledVector(dir, 0.28),
        puffVel,
        isSniper ? 0xe0f2fe : 0xe2e8f0,
        0.16,
        isShotgun ? 0.85 : isSniper ? 0.72 : 0.46,
        0.26,
        isShotgun ? 0.42 : 0.26
      );
    }
  }

  /**
   * Material-aware bullet impact effects:
   * - metal: bright ricochet spark streaks bouncing with gravity + hot flash + silver-rimmed dent decal
   * - concrete: billowing stone dust clouds + tumbling concrete rubble chips + cracked crater decal
   * - wood: spinning elongated wooden splinters + warm sawdust puff + torn wood grain puncture decal
   */
  public spawnSurfaceImpact(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    material: SurfaceMaterial,
    incidentDir?: THREE.Vector3,
    intensity = 1.0
  ): void {
    const n = normal.clone().normalize();
    const scale = Math.max(0.45, Math.min(1.4, intensity));

    // Compute realistic reflection vector for sparks/debris
    let reflectDir = n.clone();
    if (incidentDir) {
      const inc = incidentDir.clone().normalize();
      reflectDir = inc.reflect(n).normalize();
      // Blend toward surface normal so perpendicular hits still burst outward nicely
      reflectDir.lerp(n, 0.45).normalize();
    }

    // Persistent surface-specific bullet mark decal
    this.spawnDecal(point, n, material, scale);

    if (material === 'metal') {
      // Intense white-amber hot impact flash
      const flashMat = new THREE.MeshBasicMaterial({
        map: this.flashTex,
        color: 0xffedd5,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const flash = new THREE.Mesh(this.planeGeom, flashMat);
      flash.position.copy(point).addScaledVector(n, 0.06);
      this.scene.add(flash);
      this.puffs.push({
        mesh: flash,
        mat: flashMat,
        vel: n.clone().multiplyScalar(0.3),
        life: 0.085,
        maxLife: 0.085,
        startScale: 0.25 * scale,
        endScale: 0.82 * scale,
        baseOpacity: 0.96,
        billboard: true,
      });

      // Hot glowing ricochet spark streaks flying along reflection cone & bouncing!
      const sparkCount = Math.max(4, Math.round(12 * scale));
      const sparkColors = [0xffffff, 0xfef08a, 0xfbbf24, 0xf97316];
      for (let i = 0; i < sparkCount; i++) {
        const col = sparkColors[i % sparkColors.length];
        const mat = new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.98,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.sparkStreakGeom, mat);
        mesh.position.copy(point).addScaledVector(n, 0.04);

        const spd = (8.5 + Math.random() * 10.5) * scale;
        const vel = reflectDir
          .clone()
          .multiplyScalar(spd * (0.55 + Math.random() * 0.5))
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * spd * 0.82,
              (Math.random() - 0.15) * spd * 0.62,
              (Math.random() - 0.5) * spd * 0.82
            )
          );
        const life = 0.2 + Math.random() * 0.26;
        const sx = 0.75 + Math.random() * 0.55;
        const sz = 0.7 + Math.random() * 1.15;
        this.scene.add(mesh);
        this.particles.push({
          mesh,
          mat,
          vel,
          rotVel: new THREE.Vector3(),
          life,
          maxLife: life,
          gravity: 24,
          drag: 0.985,
          alignToVel: true,
          bounce: 0.48,
          baseScale: new THREE.Vector3(sx, sx, sz),
        });
      }
      return;
    }

    if (material === 'wood') {
      // Spinning elongated wooden splinters bursting out
      const splinterCount = Math.max(4, Math.round(10 * scale));
      const woodPalette = [0xb4743b, 0x8c5223, 0xd6a36c, 0xe8c496, 0x6b3e1a];
      for (let i = 0; i < splinterCount; i++) {
        const col = woodPalette[i % woodPalette.length];
        const mat = new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 1,
        });
        const mesh = new THREE.Mesh(this.splinterGeom, mat);
        mesh.position.copy(point).addScaledVector(n, 0.05);
        mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);

        const spd = (4.8 + Math.random() * 6.8) * scale;
        const vel = n
          .clone()
          .multiplyScalar(spd * (0.5 + Math.random() * 0.6))
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * spd * 1.15,
              Math.random() * spd * 0.72 + 1.2,
              (Math.random() - 0.5) * spd * 1.15
            )
          );
        const life = 0.36 + Math.random() * 0.32;
        const lenScale = 0.65 + Math.random() * 0.95;
        const thickScale = 0.7 + Math.random() * 0.65;
        this.scene.add(mesh);
        this.particles.push({
          mesh,
          mat,
          vel,
          rotVel: new THREE.Vector3(
            (Math.random() - 0.5) * 22,
            (Math.random() - 0.5) * 22,
            (Math.random() - 0.5) * 22
          ),
          life,
          maxLife: life,
          gravity: 19,
          drag: 0.975,
          alignToVel: false,
          bounce: 0.22,
          baseScale: new THREE.Vector3(thickScale, thickScale, lenScale),
        });
      }

      // Warm fine sawdust clouds
      const puffCount = Math.max(1, Math.round(3 * scale));
      for (let i = 0; i < puffCount; i++) {
        const pVel = n
          .clone()
          .multiplyScalar(1.4 + Math.random() * 1.6)
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * 1.6,
              0.4 + Math.random() * 0.9,
              (Math.random() - 0.5) * 1.6
            )
          );
        this.spawnPuff(
          point.clone().addScaledVector(n, 0.08),
          pVel,
          i % 2 === 0 ? 0xd6a36c : 0xe8c496,
          0.18 * scale,
          (0.75 + Math.random() * 0.38) * scale,
          0.42 + Math.random() * 0.22,
          0.52
        );
      }
      return;
    }

    // Concrete (beton): billowing grey stone dust clouds + angular concrete rubble chips
    const puffCount = Math.max(2, Math.round(4 * scale));
    for (let i = 0; i < puffCount; i++) {
      const pVel = n
        .clone()
        .multiplyScalar(1.3 + Math.random() * 2.0)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 1.9,
            0.5 + Math.random() * 1.1,
            (Math.random() - 0.5) * 1.9
          )
        );
      this.spawnPuff(
        point.clone().addScaledVector(n, 0.09),
        pVel,
        i % 2 === 0 ? 0xcbd5e1 : 0x94a3b8,
        0.24 * scale,
        (1.05 + Math.random() * 0.45) * scale,
        0.52 + Math.random() * 0.28,
        0.64
      );
    }

    const chipCount = Math.max(4, Math.round(8 * scale));
    const stonePalette = [0x94a3b8, 0x64748b, 0xcbd5e1, 0x475569];
    for (let i = 0; i < chipCount; i++) {
      const col = stonePalette[i % stonePalette.length];
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.chipGeom, mat);
      mesh.position.copy(point).addScaledVector(n, 0.05);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);

      const spd = (4.2 + Math.random() * 5.8) * scale;
      const vel = n
        .clone()
        .multiplyScalar(spd * (0.48 + Math.random() * 0.55))
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * spd * 1.1,
            Math.random() * spd * 0.7 + 1.0,
            (Math.random() - 0.5) * spd * 1.1
          )
        );
      const life = 0.34 + Math.random() * 0.32;
      const s = 0.6 + Math.random() * 0.85;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vel,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
        life,
        maxLife: life,
        gravity: 22,
        drag: 0.98,
        alignToVel: false,
        bounce: 0.28,
        baseScale: new THREE.Vector3(s, s * 0.8, s * 1.15),
      });
    }
  }

  private spawnDecal(point: THREE.Vector3, normal: THREE.Vector3, material: SurfaceMaterial, scale: number): void {
    const mat = new THREE.MeshBasicMaterial({
      map: this.decalTex[material],
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(this.decalGeom, mat);
    mesh.position.copy(point).addScaledVector(normal, 0.015);
    const quat = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, normal);
    const spin = new THREE.Quaternion().setFromAxisAngle(normal, Math.random() * Math.PI * 2);
    mesh.quaternion.multiplyQuaternions(spin, quat);
    const sz = (material === 'concrete' ? 1.08 : material === 'wood' ? 0.95 : 0.84) * Math.min(1.25, scale);
    mesh.scale.setScalar(sz * (0.88 + Math.random() * 0.24));
    this.scene.add(mesh);

    this.decals.push({ mesh, mat, life: 14, maxLife: 14 });
    while (this.decals.length > MAX_DECALS) {
      const oldest = this.decals.shift();
      if (oldest) {
        this.scene.remove(oldest.mesh);
        oldest.mat.dispose();
      }
    }
  }

  private spawnPuff(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    color: number,
    startScale: number,
    endScale: number,
    life: number,
    baseOpacity: number
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      map: this.dustTex,
      color,
      transparent: true,
      opacity: baseOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.planeGeom, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.puffs.push({
      mesh,
      mat,
      vel,
      life,
      maxLife: life,
      startScale,
      endScale,
      baseOpacity,
      billboard: true,
    });
  }

  public spawnSparks(point: THREE.Vector3, normal: THREE.Vector3, color: number, count = 6, speed = 7.5): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sparkBoxGeom, mat);
      mesh.position.copy(point);
      const vel = normal
        .clone()
        .multiplyScalar(speed * (0.4 + Math.random() * 0.6))
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * speed * 1.1,
            Math.random() * speed * 0.65,
            (Math.random() - 0.5) * speed * 1.1
          )
        );
      this.scene.add(mesh);
      const life = 0.22 + Math.random() * 0.22;
      this.particles.push({
        mesh,
        mat,
        vel,
        rotVel: new THREE.Vector3(10, 8, 6),
        life,
        maxLife: life,
        gravity: 20,
        drag: 0.985,
        alignToVel: false,
        bounce: 0.2,
        baseScale: new THREE.Vector3(1, 1, 1),
      });
    }
  }

  public spawnExplosion(center: THREE.Vector3, radius: number): void {
    // Fireball sphere
    const ballMat = new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.92 });
    const ball = new THREE.Mesh(this.sphereGeom, ballMat);
    ball.position.copy(center);
    this.scene.add(ball);
    this.rings.push({
      mesh: ball,
      mat: ballMat,
      life: 0.36,
      maxLife: 0.36,
      startScale: 0.35,
      maxScale: radius * 0.68,
      baseOpacity: 0.92,
    });

    // Outer white/yellow flash
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 });
    const flash = new THREE.Mesh(this.sphereGeom, flashMat);
    flash.position.copy(center);
    this.scene.add(flash);
    this.rings.push({
      mesh: flash,
      mat: flashMat,
      life: 0.18,
      maxLife: 0.18,
      startScale: 0.35,
      maxScale: radius * 0.85,
      baseOpacity: 0.85,
    });

    // Ground shockwave ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.shockRingGeom, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, Math.max(0.08, center.y * 0.2), center.z);
    this.scene.add(ring);
    this.rings.push({
      mesh: ring,
      mat: ringMat,
      life: 0.44,
      maxLife: 0.44,
      startScale: 0.35,
      maxScale: radius * 1.15,
      baseOpacity: 0.85,
    });

    // Billowing smoke clouds + fiery debris
    for (let i = 0; i < 6; i++) {
      this.spawnPuff(
        center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.3, (Math.random() - 0.5) * 1.4)),
        new THREE.Vector3((Math.random() - 0.5) * 3.5, 2.2 + Math.random() * 2.5, (Math.random() - 0.5) * 3.5),
        i % 2 === 0 ? 0x334155 : 0x64748b,
        0.7,
        radius * 0.65,
        0.85,
        0.65
      );
    }
    this.spawnSparks(center, UP, 0xf97316, 18, 14);
    this.spawnSparks(center, UP, 0x1e293b, 10, 11);
  }

  public update(dt: number, camera?: THREE.Camera): void {
    // 1. Update traveling ballistic bullets
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.traveled += b.speed * dt;
      const headDist = Math.min(b.traveled, b.totalDist);
      const tailDist = Math.max(0, b.traveled - b.maxStreakLen);

      if (!b.arrived && b.traveled >= b.totalDist) {
        b.arrived = true;
        const cb = b.onArrive;
        b.onArrive = undefined;
        cb?.();
      }

      const segLen = headDist - tailDist;
      if (tailDist >= b.totalDist || segLen <= 0.02) {
        this.scene.remove(b.group);
        b.headMat.dispose();
        b.tailMat.dispose();
        this.bullets.splice(i, 1);
      } else {
        b.group.position.copy(b.start).addScaledVector(b.dir, headDist);
        b.tailMesh.scale.z = segLen;
        if (b.arrived) {
          b.headMat.opacity = 0;
          b.tailMat.opacity = Math.min(0.95, segLen / b.maxStreakLen);
        }
      }
    }

    // 2. Update lingering vapor trails
    for (let i = this.vapors.length - 1; i >= 0; i--) {
      const v = this.vapors[i];
      v.life -= dt;
      if (v.life <= 0) {
        this.scene.remove(v.mesh);
        v.mesh.geometry.dispose();
        v.mat.dispose();
        this.vapors.splice(i, 1);
      } else {
        const ratio = v.life / v.maxLife;
        v.mat.opacity = ratio * ratio * v.baseOpacity;
        v.mesh.position.y += v.driftY * dt;
      }
    }

    // 3. Update sparks, wood splinters & concrete rubble chips
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mat.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.vel.multiplyScalar(Math.pow(p.drag, dt * 60));
        p.mesh.position.addScaledVector(p.vel, dt);

        if (p.mesh.position.y < 0.03 && p.vel.y < 0) {
          p.mesh.position.y = 0.03;
          p.vel.y = -p.vel.y * p.bounce;
          p.vel.x *= 0.72;
          p.vel.z *= 0.72;
        }

        const ratio = p.life / p.maxLife;
        if (p.alignToVel) {
          const speed = p.vel.length();
          if (speed > 0.25) {
            this.tmpVec.copy(p.mesh.position).add(p.vel);
            p.mesh.lookAt(this.tmpVec);
          }
          const stretch = Math.max(0.25, Math.min(1.6, speed * 0.085));
          p.mesh.scale.set(
            p.baseScale.x * Math.max(0.2, ratio),
            p.baseScale.y * Math.max(0.2, ratio),
            p.baseScale.z * stretch * Math.max(0.25, ratio)
          );
          p.mat.opacity = Math.min(1, ratio * 1.4);
        } else {
          p.mesh.rotation.x += p.rotVel.x * dt;
          p.mesh.rotation.y += p.rotVel.y * dt;
          p.mesh.rotation.z += p.rotVel.z * dt;
          const fade = Math.max(0.18, Math.min(1, ratio * 1.6));
          p.mesh.scale.set(p.baseScale.x * fade, p.baseScale.y * fade, p.baseScale.z * fade);
          p.mat.opacity = Math.min(1, ratio * 2.2);
        }
      }
    }

    // 4. Update dust, sawdust, smoke puffs & metal flash billboards
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const pf = this.puffs[i];
      pf.life -= dt;
      if (pf.life <= 0) {
        this.scene.remove(pf.mesh);
        pf.mat.dispose();
        this.puffs.splice(i, 1);
      } else {
        const p = 1 - pf.life / pf.maxLife;
        const ease = 1 - Math.pow(1 - p, 2);
        pf.vel.multiplyScalar(Math.pow(0.93, dt * 60));
        pf.mesh.position.addScaledVector(pf.vel, dt);
        pf.mesh.scale.setScalar(THREE.MathUtils.lerp(pf.startScale, pf.endScale, ease));
        pf.mat.opacity = (1 - p) * pf.baseOpacity;
        if (pf.billboard && camera) {
          pf.mesh.quaternion.copy(camera.quaternion);
        }
      }
    }

    // 5. Update shockwave & explosion rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
      } else {
        const p = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.maxScale, p));
        r.mat.opacity = (1 - p) * r.baseOpacity;
      }
    }

    // 6. Slowly fade out older surface decals
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mat.dispose();
        this.decals.splice(i, 1);
      } else if (d.life < 2.0) {
        d.mat.opacity = (d.life / 2.0) * 0.92;
      }
    }
    void this.tmpVec2;
  }

  public clear(): void {
    for (const b of this.bullets) {
      b.onArrive = undefined;
      this.scene.remove(b.group);
      b.headMat.dispose();
      b.tailMat.dispose();
    }
    this.bullets = [];

    for (const v of this.vapors) {
      this.scene.remove(v.mesh);
      v.mesh.geometry.dispose();
      v.mat.dispose();
    }
    this.vapors = [];

    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mat.dispose();
    }
    this.particles = [];

    for (const pf of this.puffs) {
      this.scene.remove(pf.mesh);
      pf.mat.dispose();
    }
    this.puffs = [];

    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    this.rings = [];

    for (const d of this.decals) {
      this.scene.remove(d.mesh);
      d.mat.dispose();
    }
    this.decals = [];
  }
}
