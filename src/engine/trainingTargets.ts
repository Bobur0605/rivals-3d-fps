import * as THREE from 'three';
import { sampleRampHeight } from './arena';
import { raycastBox, type RayHit } from './collision';
import type { ArenaData, BoxCollider } from './types';
import type { CombatTarget } from './weapons/manager';

interface TargetSlotSpec {
  baseX: number;
  baseZ: number;
  strafeAmp: number;
  strafeSpeed: number;
  phase: number;
}

function createBullseyeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, size, size);

  // Subtle metallic grid
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 2;
  for (let i = 32; i < size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Concentric high-contrast esports bullseye rings
  const rings: [number, string][] = [
    [108, '#e2e8f0'],
    [82, '#0ea5e9'],
    [56, '#f8fafc'],
    [32, '#ef4444'],
    [13, '#fbbf24'],
  ];
  for (const [r, col] of rings) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crosshair markings
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(c - 112, c);
  ctx.lineTo(c + 112, c);
  ctx.moveTo(c, c - 112);
  ctx.lineTo(c, c + 112);
  ctx.stroke();

  // Outer tactical frame
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class TrainingTarget implements CombatTarget {
  public readonly slot: number;
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  public alive = true;
  public hp = 100;
  public readonly maxHp = 100;

  private readonly hinge = new THREE.Group();
  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly rimMat: THREE.MeshStandardMaterial;
  private readonly baseX: number;
  private readonly baseZ: number;
  private readonly baseY: number;
  private readonly strafeAmp: number;
  private readonly strafeSpeed: number;
  private readonly phase: number;
  private hitFlashTimer = 0;
  private respawnTimer = 0;
  private foldAngle = 0;

  constructor(
    slot: number,
    spec: TargetSlotSpec,
    baseY: number,
    bullseyeTex: THREE.CanvasTexture
  ) {
    this.slot = slot;
    this.baseX = spec.baseX;
    this.baseZ = spec.baseZ;
    this.baseY = baseY;
    this.strafeAmp = spec.strafeAmp;
    this.strafeSpeed = spec.strafeSpeed;
    this.phase = spec.phase;
    this.position.set(this.baseX, this.baseY, this.baseZ);
    this.group.position.copy(this.position);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.38,
      metalness: 0.68,
    });
    const bodyMat = new THREE.MeshStandardMaterial({
      map: bullseyeTex,
      roughness: 0.32,
      metalness: 0.25,
    });
    this.rimMat = new THREE.MeshStandardMaterial({
      color: spec.strafeAmp > 0 ? 0xffb300 : 0x00e5ff,
      emissive: spec.strafeAmp > 0 ? 0xf59e0b : 0x00b8d4,
      emissiveIntensity: 0.85,
      roughness: 0.22,
      metalness: 0.55,
    });
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.72,
      roughness: 0.25,
      metalness: 0.4,
    });

    // Weighted steel base plate
    const basePlate = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.14, 0.78), steelMat);
    basePlate.position.y = 0.07;
    basePlate.castShadow = true;
    basePlate.receiveShadow = true;
    this.group.add(basePlate);

    const baseGlow = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.05, 0.82), this.rimMat);
    baseGlow.position.y = 0.03;
    this.group.add(baseGlow);

    // Spring-hinged upright silhouette (folds backward smoothly when destroyed!)
    this.hinge.position.y = 0.14;
    this.group.add(this.hinge);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.65, 0.16), steelMat);
    post.position.y = 0.32;
    this.hinge.add(post);

    // Torso target panel
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.05, 0.18), [
      steelMat,
      steelMat,
      steelMat,
      steelMat,
      bodyMat,
      bodyMat,
    ]);
    torso.position.y = 1.12;
    torso.castShadow = true;
    this.hinge.add(torso);

    //Glowing top trim bar
    const shoulderTrim = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.06, 0.22), this.rimMat);
    shoulderTrim.position.y = 1.66;
    this.hinge.add(shoulderTrim);

    // Neck + Headshot target plate
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.14), steelMat);
    neck.position.y = 1.72;
    this.hinge.add(neck);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.24), this.headMat);
    head.position.y = 2.04;
    head.castShadow = true;
    this.hinge.add(head);
  }

  public getBodyCenter(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + 1.28, this.position.z);
  }

  public raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number
  ): { hit: RayHit; headshot: boolean } | null {
    if (!this.alive) return null;
    const x = this.position.x;
    const y = this.position.y;
    const z = this.position.z;

    const headBox: BoxCollider = {
      minX: x - 0.34,
      maxX: x + 0.34,
      minY: y + 1.84,
      maxY: y + 2.52,
      minZ: z - 0.3,
      maxZ: z + 0.3,
    };
    const bodyBox: BoxCollider = {
      minX: x - 0.54,
      maxX: x + 0.54,
      minY: y + 0.52,
      maxY: y + 1.84,
      minZ: z - 0.26,
      maxZ: z + 0.26,
    };

    const headHit = raycastBox(origin, dir, maxDist, headBox);
    const bodyHit = raycastBox(origin, dir, maxDist, bodyBox);

    if (headHit && (!bodyHit || headHit.distance <= bodyHit.distance)) {
      return { hit: headHit, headshot: true };
    }
    if (bodyHit) {
      return { hit: bodyHit, headshot: false };
    }
    return null;
  }

  public takeDamage(amount: number): boolean {
    if (!this.alive || amount <= 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.14;
    this.headMat.emissiveIntensity = 2.6;
    this.rimMat.emissiveIntensity = 2.6;

    if (this.hp <= 0) {
      this.alive = false;
      this.respawnTimer = 1.45;
      return true;
    }
    return false;
  }

  public reset(): void {
    this.alive = true;
    this.hp = this.maxHp;
    this.respawnTimer = 0;
    this.hitFlashTimer = 0;
    this.foldAngle = 0;
    this.hinge.rotation.x = 0;
    this.position.set(this.baseX, this.baseY, this.baseZ);
    this.group.position.copy(this.position);
  }

  public update(dt: number, elapsed: number): void {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.headMat.emissiveIntensity = 0.72;
        this.rimMat.emissiveIntensity = 0.85;
      }
    }

    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.alive = true;
        this.hp = this.maxHp;
      }
    }

    // Smooth spring fold backward when knocked down, snap back up on respawn
    const targetFold = this.alive ? 0 : -Math.PI * 0.46;
    this.foldAngle += (targetFold - this.foldAngle) * Math.min(1, dt * 13);
    this.hinge.rotation.x = this.foldAngle;

    if (this.strafeAmp > 0 && this.alive) {
      this.position.x = this.baseX + Math.sin(elapsed * this.strafeSpeed + this.phase) * this.strafeAmp;
      this.group.position.x = this.position.x;
    }
  }
}

/**
 * Manages a 4-target mechanical shooting range (2 static + 2 strafing targets)
 * automatically placed in clear lanes on any of the 6 maps. Never shoots back!
 */
export class TrainingRange {
  public readonly group = new THREE.Group();
  public targets: TrainingTarget[] = [];
  private readonly bullseyeTex: THREE.CanvasTexture;

  constructor() {
    this.group.visible = false;
    this.bullseyeTex = createBullseyeTexture();
  }

  public placeForArena(arena: ArenaData): void {
    this.clearTargets();

    const maxW = Math.max(10, arena.halfW - 4.5);
    const maxL = Math.max(14, arena.halfL - 5.0);

    // 4 well-spaced lanes from close range to long sniper range facing playerSpawn (+Z -> -Z)
    const desired: TargetSlotSpec[] = [
      { baseX: -7.5, baseZ: Math.min(12, maxL * 0.36), strafeAmp: 0, strafeSpeed: 0, phase: 0 },
      { baseX: 7.5, baseZ: Math.min(6, maxL * 0.2), strafeAmp: 3.4, strafeSpeed: 1.75, phase: 0.4 },
      { baseX: -8.5, baseZ: -Math.min(11, maxL * 0.36), strafeAmp: 4.2, strafeSpeed: 2.15, phase: 2.1 },
      { baseX: 0, baseZ: -Math.min(22, maxL * 0.72), strafeAmp: 0, strafeSpeed: 0, phase: 0 },
    ];

    for (let i = 0; i < desired.length; i++) {
      const spec = { ...desired[i] };
      spec.baseX = Math.max(-maxW, Math.min(maxW, spec.baseX));
      spec.baseZ = Math.max(-maxL, Math.min(maxL, spec.baseZ));

      const clear = this.findClearPosition(arena, spec.baseX, spec.baseZ, spec.strafeAmp);
      spec.baseX = clear.x;
      spec.baseZ = clear.z;
      spec.strafeAmp = clear.amp;

      const t = new TrainingTarget(100 + i, spec, clear.y, this.bullseyeTex);
      this.targets.push(t);
      this.group.add(t.group);
    }
  }

  private isSpotClear(arena: ArenaData, x: number, z: number, halfSpanX: number): boolean {
    if (Math.abs(x) + halfSpanX + 1.2 > arena.halfW) return false;
    if (Math.abs(z) + 1.4 > arena.halfL) return false;
    // Keep clear of player spawn immediate area
    const dx = x - arena.playerSpawn.x;
    const dz = z - arena.playerSpawn.z;
    if (dx * dx + dz * dz < 42) return false;

    for (const box of arena.colliders) {
      if (box.maxY <= 0.2 || box.minY > 2.6) continue;
      if (
        x + halfSpanX + 0.9 > box.minX &&
        x - halfSpanX - 0.9 < box.maxX &&
        z + 0.9 > box.minZ &&
        z - 0.9 < box.maxZ
      ) {
        return false;
      }
    }
    return true;
  }

  private sampleGroundY(arena: ArenaData, x: number, z: number): number {
    let y = 0;
    for (const r of arena.ramps) {
      const rh = sampleRampHeight(r, x, z);
      if (rh !== null && rh > y) y = rh;
    }
    return y;
  }

  private findClearPosition(
    arena: ArenaData,
    startX: number,
    startZ: number,
    desiredAmp: number
  ): { x: number; y: number; z: number; amp: number } {
    for (const amp of desiredAmp > 0 ? [desiredAmp, desiredAmp * 0.55, 0] : [0]) {
      if (this.isSpotClear(arena, startX, startZ, amp)) {
        return { x: startX, y: this.sampleGroundY(arena, startX, startZ), z: startZ, amp };
      }
      for (let radius = 2.5; radius <= 14; radius += 2.5) {
        for (let step = 0; step < 8; step++) {
          const a = (step / 8) * Math.PI * 2;
          const cx = startX + Math.cos(a) * radius;
          const cz = startZ + Math.sin(a) * radius;
          if (this.isSpotClear(arena, cx, cz, amp)) {
            return { x: cx, y: this.sampleGroundY(arena, cx, cz), z: cz, amp };
          }
        }
      }
    }
    return { x: arena.botSpawn.x, y: arena.botSpawn.y, z: arena.botSpawn.z, amp: 0 };
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public resetAll(): void {
    for (const t of this.targets) t.reset();
  }

  public update(dt: number, elapsed: number): void {
    if (!this.group.visible) return;
    for (const t of this.targets) {
      t.update(dt, elapsed);
    }
  }

  private clearTargets(): void {
    for (const t of this.targets) {
      this.group.remove(t.group);
      t.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) mat?.dispose();
        }
      });
    }
    this.targets = [];
  }

  public dispose(): void {
    this.clearTargets();
    this.bullseyeTex.dispose();
  }
}
