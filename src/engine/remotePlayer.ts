import * as THREE from 'three';
import { sampleRampHeight } from './arena';
import { raycastBox, type RayHit } from './collision';
import type { ArenaData, BoxCollider, SpawnPoint } from './types';
import type { WeaponId } from './weapons/config';

export interface RemoteHitResult {
  hit: RayHit;
  headshot: boolean;
}

const REMOTE_CROUCH_DROP = 0.64;

/**
 * Smoothly interpolated Roblox-style 3D model for an online 1v1 opponent.
 */
export class RemotePlayer {
  public readonly group = new THREE.Group();
  public position = new THREE.Vector3();
  public slot = 0;
  public team: 0 | 1 = 1;
  public isTeammate = false;
  public hp = 100;
  public readonly maxHp = 100;
  public alive = true;
  public yaw = Math.PI;
  public camYaw = 0;
  public camPitch = 0;
  public displayName = 'RAQIB';

  private targetPos = new THREE.Vector3();
  private targetYaw = Math.PI;
  private targetCamPitch = 0;
  private targetCrouch = false;
  private targetGrounded = true;
  private crouchLerp = 0;
  private walkAnim = 0;
  private hitFlashTimer = 0;
  private deathFall = 0;
  private deathVelY = 0;
  private arena: ArenaData | null = null;
  private lastX = 0;
  private lastZ = 0;

  private readonly bodyParts: THREE.Mesh[] = [];
  private readonly partColors: number[] = [];
  private readonly plateMesh: THREE.Mesh;
  private readonly helmetMesh: THREE.Mesh;
  private readonly leftArmMesh: THREE.Mesh;
  private readonly rightArmMesh: THREE.Mesh;
  private readonly coreMat: THREE.MeshStandardMaterial;
  private readonly visorMat: THREE.MeshStandardMaterial;
  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly headGroup: THREE.Group;
  private readonly torsoGroup: THREE.Group;
  private readonly gunBlade: THREE.Mesh;

  constructor() {
    this.group.rotation.order = 'YXZ';
    const addPart = (mesh: THREE.Mesh, color: number, parent: THREE.Object3D) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      this.bodyParts.push(mesh);
      this.partColors.push(color);
      return mesh;
    };

    const mkMat = (color: number, roughness = 0.5, metalness = 0.18, emissive = 0, ei = 0) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: ei });

    // Torso group (lowers slightly when crouching)
    this.torsoGroup = new THREE.Group();
    this.group.add(this.torsoGroup);

    const torso = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.52), mkMat(0x1e293b)),
      0x1e293b,
      this.torsoGroup
    );
    torso.position.set(0, 1.22, 0);

    const plate = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.58), mkMat(0xf43f5e, 0.42, 0.25)),
      0xf43f5e,
      this.torsoGroup
    );
    plate.position.set(0, 1.28, 0);
    this.plateMesh = plate;

    this.coreMat = mkMat(0xfecdd3, 0.2, 0.2, 0xf43f5e, 1.2);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.06), this.coreMat);
    core.position.set(0, 1.32, 0.3);
    this.torsoGroup.add(core);

    // Head
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.72, 0);
    this.torsoGroup.add(this.headGroup);

    const head = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.58, 0.62), mkMat(0xfef3c7, 0.62, 0.05)),
      0xfef3c7,
      this.headGroup
    );
    head.position.set(0, 0.28, 0);

    const helmet = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.68), mkMat(0xe11d48, 0.35, 0.25)),
      0xe11d48,
      this.headGroup
    );
    helmet.position.set(0, 0.5, 0);
    this.helmetMesh = helmet;

    this.visorMat = mkMat(0x0f172a, 0.15, 0.8, 0xfb7185, 0.55);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.1), this.visorMat);
    visor.position.set(0, 0.32, 0.31);
    this.headGroup.add(visor);

    // Legs (character faces +Z, so +X is left and -X is right)
    this.leftLeg = new THREE.Group();
    this.leftLeg.position.set(0.24, 0.78, 0);
    this.group.add(this.leftLeg);
    const lLeg = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.78, 0.42), mkMat(0x334155)),
      0x334155,
      this.leftLeg
    );
    lLeg.position.set(0, -0.39, 0);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(-0.24, 0.78, 0);
    this.group.add(this.rightLeg);
    const rLeg = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.78, 0.42), mkMat(0x334155)),
      0x334155,
      this.rightLeg
    );
    rLeg.position.set(0, -0.39, 0);

    // Arms (character faces +Z, so right hand is -X and left hand is +X)
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(0.68, 1.56, 0);
    this.torsoGroup.add(this.leftArm);
    const lArm = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.38), mkMat(0xbe123c)),
      0xbe123c,
      this.leftArm
    );
    lArm.position.set(0, -0.34, 0);
    this.leftArmMesh = lArm;

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(-0.68, 1.56, 0);
    this.rightArm.rotation.x = -Math.PI / 2 + 0.15;
    this.torsoGroup.add(this.rightArm);
    const rArm = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.38), mkMat(0xbe123c)),
      0xbe123c,
      this.rightArm
    );
    rArm.position.set(0, -0.34, 0);
    this.rightArmMesh = rArm;

    // Visual weapon proxy (color/length tweaks per weapon type!)
    this.gunBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.88, 0.2),
      mkMat(0x0f172a, 0.35, 0.7)
    );
    this.gunBlade.position.set(0, -0.78, 0.08);
    this.rightArm.add(this.gunBlade);
  }

  public setArena(arena: ArenaData): void {
    this.arena = arena;
  }

  public setTeamVisual(team: 0 | 1, isTeammate: boolean): void {
    this.team = team;
    this.isTeammate = isTeammate;
    // Relative team colors: teammates ALWAYS look blue, enemies ALWAYS look red for BOTH teams!
    const isBlue = isTeammate;
    const plateCol = isBlue ? 0x0ea5e9 : 0xf43f5e;
    const helmetCol = isBlue ? 0x0284c7 : 0xe11d48;
    const armCol = isBlue ? 0x0369a1 : 0xbe123c;
    const coreCol = isBlue ? 0xbae6fd : 0xfecdd3;
    const glowCol = isBlue ? 0x38bdf8 : 0xf43f5e;

    const setPartBase = (mesh: THREE.Mesh, color: number) => {
      const idx = this.bodyParts.indexOf(mesh);
      if (idx !== -1) this.partColors[idx] = color;
      (mesh.material as THREE.MeshStandardMaterial).color.setHex(color);
    };
    setPartBase(this.plateMesh, plateCol);
    setPartBase(this.helmetMesh, helmetCol);
    setPartBase(this.leftArmMesh, armCol);
    setPartBase(this.rightArmMesh, armCol);
    this.coreMat.color.setHex(coreCol);
    this.coreMat.emissive.setHex(glowCol);
    this.visorMat.emissive.setHex(glowCol);
  }

  private findDeathGroundY(): number {
    if (!this.arena) return 0;
    const x = this.position.x;
    const z = this.position.z;
    const maxCheckY = this.position.y + 0.5;
    let bestY = 0;
    for (const box of this.arena.colliders) {
      if (box.maxY > maxCheckY) continue;
      if (
        x + 0.45 > box.minX &&
        x - 0.45 < box.maxX &&
        z + 0.45 > box.minZ &&
        z - 0.45 < box.maxZ
      ) {
        if (box.maxY > bestY) bestY = box.maxY;
      }
    }
    for (const ramp of this.arena.ramps) {
      const rh = sampleRampHeight(ramp, x, z);
      if (rh !== null && rh <= maxCheckY && rh > bestY) bestY = rh;
    }
    return bestY;
  }

  public reset(spawn: SpawnPoint): void {
    this.position.set(spawn.x, spawn.y + 0.02, spawn.z);
    this.targetPos.copy(this.position);
    this.yaw = spawn.yaw + Math.PI; // Model faces +Z while camera yaw=0 faces -Z
    this.targetYaw = this.yaw;
    this.camYaw = spawn.yaw;
    this.camPitch = 0;
    this.targetCamPitch = 0;
    this.lastX = this.position.x;
    this.lastZ = this.position.z;
    this.hp = this.maxHp;
    this.alive = true;
    this.deathFall = 0;
    this.deathVelY = 0;
    this.hitFlashTimer = 0;
    this.crouchLerp = 0;
    this.torsoGroup.position.y = 0;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw, 0);
    this.restoreColors();
  }

  public applyNetworkState(
    x: number,
    y: number,
    z: number,
    camYaw: number,
    camPitch: number,
    crouch: boolean,
    grounded: boolean,
    weapon: WeaponId
  ): void {
    this.targetPos.set(x, y, z);
    // Snap instantly if position jumped far (e.g., spawn sync) instead of visibly flying across the map
    if (this.position.distanceToSquared(this.targetPos) > 100) {
      this.position.copy(this.targetPos);
      this.lastX = x;
      this.lastZ = z;
    }
    // Player camera yaw=0 looks toward -Z; blocky model front is +Z
    this.targetYaw = camYaw + Math.PI;
    this.targetCamPitch = Math.max(-1.45, Math.min(1.45, camPitch || 0));
    this.targetCrouch = crouch;
    this.targetGrounded = grounded;

    // Visual weapon hint
    if (weapon === 'katana') {
      this.gunBlade.scale.set(0.45, 1.35, 0.65);
      (this.gunBlade.material as THREE.MeshStandardMaterial).color.setHex(0x22d3ee);
    } else if (weapon === 'sniper') {
      this.gunBlade.scale.set(0.85, 1.45, 1.0);
      (this.gunBlade.material as THREE.MeshStandardMaterial).color.setHex(0xfbbf24);
    } else if (weapon === 'shotgun') {
      this.gunBlade.scale.set(1.25, 0.95, 1.1);
      (this.gunBlade.material as THREE.MeshStandardMaterial).color.setHex(0xc26d2d);
    } else if (weapon === 'grenade') {
      this.gunBlade.scale.set(1.1, 0.3, 1.1);
      (this.gunBlade.material as THREE.MeshStandardMaterial).color.setHex(0x3f6212);
    } else {
      this.gunBlade.scale.set(1.0, 1.0, 1.0);
      (this.gunBlade.material as THREE.MeshStandardMaterial).color.setHex(0x0f172a);
    }
  }

  public getHeadCenter(): THREE.Vector3 {
    const drop = this.crouchLerp * REMOTE_CROUCH_DROP;
    return new THREE.Vector3(this.position.x, this.position.y + 2.04 - drop, this.position.z);
  }

  public getBodyCenter(): THREE.Vector3 {
    const drop = this.crouchLerp * (REMOTE_CROUCH_DROP * 0.55);
    return new THREE.Vector3(this.position.x, this.position.y + 1.15 - drop, this.position.z);
  }

  public getHitboxes(): { head: BoxCollider; body: BoxCollider } {
    const px = this.position.x;
    const py = this.position.y;
    const pz = this.position.z;
    const drop = this.crouchLerp * REMOTE_CROUCH_DROP;
    return {
      head: {
        minX: px - 0.38,
        maxX: px + 0.38,
        minY: py + 1.72 - drop,
        maxY: py + 2.36 - drop,
        minZ: pz - 0.38,
        maxZ: pz + 0.38,
      },
      body: {
        minX: px - 0.62,
        maxX: px + 0.62,
        minY: py + 0.02,
        maxY: py + 1.72 - drop,
        minZ: pz - 0.46,
        maxZ: pz + 0.46,
      },
    };
  }

  public raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RemoteHitResult | null {
    if (!this.alive) return null;
    const { head, body } = this.getHitboxes();
    const headHit = raycastBox(origin, dir, maxDist, head);
    const bodyHit = raycastBox(origin, dir, headHit ? headHit.distance : maxDist, body);
    if (headHit && (!bodyHit || headHit.distance <= bodyHit.distance)) {
      return { hit: headHit, headshot: true };
    }
    if (bodyHit) {
      return { hit: bodyHit, headshot: false };
    }
    return null;
  }

  public takeDamage(amount: number): boolean {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.12;
    for (const part of this.bodyParts) {
      (part.material as THREE.MeshStandardMaterial).emissive.setHex(0xffffff);
      (part.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.72;
    }
    // Actual death is finalized authoritatively by the server round_end packet,
    // so only preview visual death if HP reaches 0.
    return this.hp <= 0;
  }

  public markDead(): void {
    this.alive = false;
    this.hp = 0;
    this.deathFall = Math.max(this.deathFall, 0.001);
  }

  private restoreColors(): void {
    for (let i = 0; i < this.bodyParts.length; i++) {
      const mat = this.bodyParts[i].material as THREE.MeshStandardMaterial;
      mat.color.setHex(this.partColors[i]);
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
    }
  }

  public update(dt: number): void {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) this.restoreColors();
    }

    if (!this.alive) {
      this.deathFall = Math.min(1, this.deathFall + dt * 4.2);
      const ease = 1 - Math.pow(1 - this.deathFall, 2);
      // Drop corpse with gravity onto floor/platform/ramp so mid-air kills never float!
      const supportY = this.findDeathGroundY();
      this.deathVelY -= 30 * dt;
      this.position.y += this.deathVelY * dt;
      if (this.position.y < supportY) {
        this.position.y = supportY;
        this.deathVelY = 0;
      }
      // Lie completely flat (-PI/2) flush against the ground surface
      this.group.rotation.set(-ease * (Math.PI / 2), this.yaw, 0);
      this.group.position.set(this.position.x, this.position.y + 0.22 * ease, this.position.z);
      return;
    }

    // Smooth exponential interpolation to latest network snapshot
    const alpha = 1 - Math.exp(-18 * dt);
    this.position.lerp(this.targetPos, alpha);

    let yawDiff = this.targetYaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.yaw += yawDiff * alpha;
    this.camYaw = this.yaw - Math.PI;
    this.camPitch += (this.targetCamPitch - this.camPitch) * alpha;

    this.crouchLerp = THREE.MathUtils.lerp(this.crouchLerp, this.targetCrouch ? 1 : 0, 1 - Math.exp(-14 * dt));
    this.torsoGroup.position.y = -this.crouchLerp * REMOTE_CROUCH_DROP;

    // Estimate speed for crisp walk animation
    const spd = Math.hypot(this.position.x - this.lastX, this.position.z - this.lastZ) / Math.max(0.001, dt);
    this.lastX = this.position.x;
    this.lastZ = this.position.z;

    if (this.targetGrounded && spd > 0.6) {
      this.walkAnim += dt * Math.min(18, spd * 1.45);
      const swing = Math.sin(this.walkAnim) * 0.55;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.5;
    } else {
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, dt * 10);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, dt * 10);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, 0, dt * 10);
    }

    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw, 0);
  }
}
