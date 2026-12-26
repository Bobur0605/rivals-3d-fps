import * as THREE from 'three';
import { sampleRampHeight } from './arena';
import { hasLineOfSight, raycastBox, raycastWorld, type RayHit } from './collision';
import type { ArenaData, BoxCollider, SpawnPoint } from './types';
import { DIFFICULTIES, type Difficulty } from './weapons/config';

const BOT_RADIUS = 0.56;
const BOT_HEIGHT = 2.15;
const BOT_STEP = 0.58;
const BOT_GRAVITY = 30;

export interface BotHitResult {
  hit: RayHit;
  headshot: boolean;
}

export interface BotShotEvent {
  from: THREE.Vector3;
  to: THREE.Vector3;
  hitPlayer: boolean;
  headshot: boolean;
  damage: number;
}

export class RivalBot {
  public readonly group = new THREE.Group();
  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public hp = 100;
  public readonly maxHp = 100;
  public alive = true;
  public yaw = Math.PI;
  public difficulty: Difficulty = 'medium';

  private grounded = false;
  private strafeDir = 1;
  private strafeTimer = 0.85;
  private flankDir = 1;
  private dodgeBoostTimer = 0;
  private jumpTimer = 1.6;
  private fireCooldown = 0.4;
  private burstRemaining = 5;
  private reactionTimer = 0.2;
  private seesPlayer = false;
  private hitFlashTimer = 0;
  private walkAnim = 0;
  private deathFall = 0;

  private readonly bodyParts: THREE.Mesh[] = [];
  private readonly partColors: number[] = [];
  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly headGroup: THREE.Group;
  private readonly muzzlePoint = new THREE.Vector3();
  private arena: ArenaData;

  private lastKnownPlayerPos = new THREE.Vector3();
  private hasSeenOnce = false;

  public setArena(arena: ArenaData): void {
    this.arena = arena;
  }

  constructor(arena: ArenaData) {
    this.arena = arena;
    this.group.rotation.order = 'YXZ';

    const addPart = (mesh: THREE.Mesh, color: number, parent: THREE.Object3D) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      this.bodyParts.push(mesh);
      this.partColors.push(color);
      return mesh;
    };

    const mkMat = (color: number, roughness = 0.52, metalness = 0.15, emissive = 0, ei = 0) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: ei });

    // Torso (Rivals-style tactical red/slate vest)
    const torsoMatColor = 0x1e293b;
    const torso = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.52), mkMat(torsoMatColor)),
      torsoMatColor,
      this.group
    );
    torso.position.set(0, 1.22, 0);

    // Coral/red chest armor plate & glowing stripe
    const plateColor = 0xef4444;
    const plate = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.58), mkMat(plateColor, 0.45, 0.2)),
      plateColor,
      this.group
    );
    plate.position.set(0, 1.28, 0);

    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.14, 0.06),
      mkMat(0xfca5a5, 0.2, 0.2, 0xef4444, 1.2)
    );
    core.position.set(0, 1.32, 0.3);
    this.group.add(core);

    // Head group (super crisp headshot target!)
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.72, 0);
    this.group.add(this.headGroup);

    const skinColor = 0xfef3c7;
    const head = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.58, 0.62), mkMat(skinColor, 0.62, 0.05)),
      skinColor,
      this.headGroup
    );
    head.position.set(0, 0.28, 0);

    // Tactical red helmet band + dark visor facing +Z
    const helmetColor = 0xdc2626;
    const helmet = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.68), mkMat(helmetColor, 0.35, 0.25)),
      helmetColor,
      this.headGroup
    );
    helmet.position.set(0, 0.5, 0);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.16, 0.1),
      mkMat(0x0f172a, 0.15, 0.8, 0xef4444, 0.5)
    );
    visor.position.set(0, 0.32, 0.31);
    this.headGroup.add(visor);

    // Legs (character faces +Z, so +X is left and -X is right)
    this.leftLeg = new THREE.Group();
    this.leftLeg.position.set(0.24, 0.78, 0);
    this.group.add(this.leftLeg);
    const lLegMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.78, 0.42), mkMat(0x334155)),
      0x334155,
      this.leftLeg
    );
    lLegMesh.position.set(0, -0.39, 0);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(-0.24, 0.78, 0);
    this.group.add(this.rightLeg);
    const rLegMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.78, 0.42), mkMat(0x334155)),
      0x334155,
      this.rightLeg
    );
    rLegMesh.position.set(0, -0.39, 0);

    // Arms + visible enemy rifle (character faces +Z, so right arm is -X and left arm is +X)
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(0.68, 1.56, 0);
    this.group.add(this.leftArm);
    const lArmMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.38), mkMat(0xb91c1c)),
      0xb91c1c,
      this.leftArm
    );
    lArmMesh.position.set(0, -0.34, 0);

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(-0.68, 1.56, 0);
    this.rightArm.rotation.x = -Math.PI / 2 + 0.15;
    this.group.add(this.rightArm);
    const rArmMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.38), mkMat(0xb91c1c)),
      0xb91c1c,
      this.rightArm
    );
    rArmMesh.position.set(0, -0.34, 0);

    // Enemy rifle attached to right arm (pointing down -Y in rotated arm -> forward +Z in world)
    const botGun = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.85, 0.22),
      mkMat(0x0f172a, 0.35, 0.7)
    );
    botGun.position.set(0, -0.78, 0.08);
    this.rightArm.add(botGun);

    const botGunAccent = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.25, 0.06),
      mkMat(0xf87171, 0.3, 0.2, 0xef4444, 0.9)
    );
    botGunAccent.position.set(0, -0.68, 0.2);
    this.rightArm.add(botGunAccent);

    this.reset(arena.botSpawn);
  }

  public reset(spawn: SpawnPoint): void {
    this.position.set(spawn.x, spawn.y + 0.02, spawn.z);
    this.velocity.set(0, 0, 0);
    this.yaw = spawn.yaw;
    this.hp = this.maxHp;
    this.alive = true;
    this.grounded = false;
    this.deathFall = 0;
    this.hitFlashTimer = 0;
    this.dodgeBoostTimer = 0;
    this.flankDir = Math.random() < 0.5 ? -1 : 1;
    this.fireCooldown = 0.45;
    this.burstRemaining = DIFFICULTIES[this.difficulty].burstSize;
    this.reactionTimer = DIFFICULTIES[this.difficulty].reactionTime;
    this.hasSeenOnce = false;
    this.seesPlayer = false;
    this.group.rotation.set(0, this.yaw, 0);
    this.group.position.copy(this.position);
    this.restoreColors();
  }

  public getHeadCenter(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + 2.02, this.position.z);
  }

  public getBodyCenter(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + 1.15, this.position.z);
  }

  public getHitboxes(): { head: BoxCollider; body: BoxCollider } {
    const px = this.position.x;
    const py = this.position.y;
    const pz = this.position.z;
    return {
      head: {
        minX: px - 0.38,
        maxX: px + 0.38,
        minY: py + 1.72,
        maxY: py + 2.38,
        minZ: pz - 0.38,
        maxZ: pz + 0.38,
      },
      body: {
        minX: px - 0.62,
        maxX: px + 0.62,
        minY: py + 0.02,
        maxY: py + 1.74,
        minZ: pz - 0.46,
        maxZ: pz + 0.46,
      },
    };
  }

  public raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): BotHitResult | null {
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

  public takeDamage(amount: number, knockback?: THREE.Vector3): boolean {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.11;
    for (const part of this.bodyParts) {
      (part.material as THREE.MeshStandardMaterial).emissive.setHex(0xffffff);
      (part.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.7;
    }
    if (knockback) {
      this.velocity.add(knockback);
    }
    // Reflexive dodge strafe & occasional hop when taking fire!
    this.strafeDir = Math.random() < 0.72 ? -this.strafeDir : this.strafeDir;
    this.strafeTimer = 0.32 + Math.random() * 0.42;
    this.dodgeBoostTimer = 0.28;
    if (this.grounded && Math.random() < (this.difficulty === 'hard' ? 0.55 : 0.32)) {
      this.velocity.y = 10.6;
      this.grounded = false;
    }
    if (this.hp <= 0) {
      this.alive = false;
      this.deathFall = 0.001;
      return true;
    }
    return false;
  }

  private restoreColors(): void {
    for (let i = 0; i < this.bodyParts.length; i++) {
      const mat = this.bodyParts[i].material as THREE.MeshStandardMaterial;
      mat.color.setHex(this.partColors[i]);
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
    }
  }

  private findSupportY(x: number, z: number, maxCheckY: number): number {
    let bestY = 0;
    for (const box of this.arena.colliders) {
      if (box.maxY > maxCheckY) continue;
      if (
        x + BOT_RADIUS * 0.85 > box.minX &&
        x - BOT_RADIUS * 0.85 < box.maxX &&
        z + BOT_RADIUS * 0.85 > box.minZ &&
        z - BOT_RADIUS * 0.85 < box.maxZ
      ) {
        if (box.maxY > bestY) bestY = box.maxY;
      }
    }
    for (const ramp of this.arena.ramps) {
      const rh = sampleRampHeight(ramp, x, z);
      if (rh !== null && rh <= maxCheckY && rh > bestY) {
        bestY = rh;
      }
    }
    return bestY;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerEyeY: number,
    playerVel: THREE.Vector3,
    active: boolean
  ): BotShotEvent | null {
    // Hit flash decay
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) this.restoreColors();
    }

    if (!this.alive) {
      this.deathFall = Math.min(1, this.deathFall + dt * 4.2);
      const ease = 1 - Math.pow(1 - this.deathFall, 2);
      // Drop corpse with gravity onto floor/platform/ramp so mid-air kills never float!
      const supportY = this.findSupportY(this.position.x, this.position.z, this.position.y + 0.5);
      this.velocity.y -= 30 * dt;
      this.position.y += this.velocity.y * dt;
      if (this.position.y < supportY) {
        this.position.y = supportY;
        this.velocity.y = 0;
      }
      // Lie completely flat (-PI/2) flush against the ground surface
      this.group.rotation.set(-ease * (Math.PI / 2), this.yaw, 0);
      this.group.position.set(this.position.x, this.position.y + 0.22 * ease, this.position.z);
      return null;
    }

    if (!active) {
      this.group.position.copy(this.position);
      this.group.rotation.set(0, this.yaw, 0);
      return null;
    }

    const cfg = DIFFICULTIES[this.difficulty];
    const botEye = this.getHeadCenter();
    const playerEye = new THREE.Vector3(playerPos.x, playerEyeY, playerPos.z);

    // Line-of-sight check
    const losNow = hasLineOfSight(botEye, playerEye, this.arena.colliders, this.arena.ramps);
    if (losNow) {
      this.lastKnownPlayerPos.copy(playerPos);
      this.hasSeenOnce = true;
      if (!this.seesPlayer) {
        this.reactionTimer = cfg.reactionTime;
      }
    }
    this.seesPlayer = losNow;

    // Direction to target
    const target = this.seesPlayer || !this.hasSeenOnce ? playerPos : this.lastKnownPlayerPos;
    const toTargetX = target.x - this.position.x;
    const toTargetZ = target.z - this.position.z;
    const dist = Math.hypot(toTargetX, toTargetZ);
    const desiredYaw = Math.atan2(toTargetX, toTargetZ);

    // Smooth fast yaw turn toward player
    let yawDiff = desiredYaw - this.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const turnSpeed = this.difficulty === 'hard' ? 16 : this.difficulty === 'medium' ? 13 : 9.5;
    this.yaw += yawDiff * Math.min(1, dt * turnSpeed);

    // Rapid unpredictable strafe switching
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeDir = Math.random() < 0.65 ? -this.strafeDir : this.strafeDir;
      const baseInterval = this.difficulty === 'hard' ? 0.38 : this.difficulty === 'medium' ? 0.52 : 0.72;
      this.strafeTimer = baseInterval + Math.random() * 0.55;
    }
    if (this.dodgeBoostTimer > 0) this.dodgeBoostTimer -= dt;

    // Decide desired velocity
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let moveX = 0;
    let moveZ = 0;

    if (!this.seesPlayer) {
      // Actively flank around obstacles toward player's last known position
      moveX = fwdX * 0.85 + rightX * this.flankDir * 0.62;
      moveZ = fwdZ * 0.85 + rightZ * this.flankDir * 0.62;
    } else if (this.hp < 28 && dist < 17) {
      // Low HP tactical retreat + aggressive juke strafe
      moveX = -fwdX * 0.55 + rightX * this.strafeDir * 1.05;
      moveZ = -fwdZ * 0.55 + rightZ * this.strafeDir * 1.05;
    } else if (dist > 26) {
      // Close distance while weaving hard
      moveX = fwdX * 0.7 + rightX * this.strafeDir * 0.78;
      moveZ = fwdZ * 0.7 + rightZ * this.strafeDir * 0.78;
    } else if (dist < 8.5) {
      // Backpedal + wide strafe circle
      moveX = -fwdX * 0.5 + rightX * this.strafeDir * 1.05;
      moveZ = -fwdZ * 0.5 + rightZ * this.strafeDir * 1.05;
    } else {
      // Ideal mid-range duel strafe with micro push/pull
      const pushPull = Math.sin(performance.now() * 0.0028) * 0.25;
      moveX = fwdX * pushPull + rightX * this.strafeDir;
      moveZ = fwdZ * pushPull + rightZ * this.strafeDir;
    }

    const boostMult = this.dodgeBoostTimer > 0 ? 1.24 : 1.0;
    const len = Math.hypot(moveX, moveZ);
    if (len > 0.01) {
      moveX = (moveX / len) * cfg.moveSpeed * boostMult;
      moveZ = (moveZ / len) * cfg.moveSpeed * boostMult;
    }

    const blend = 1 - Math.exp(-12 * dt);
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, moveX, blend);
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, moveZ, blend);

    // Frequent combat jumps (harder to headshot!)
    this.jumpTimer -= dt;
    if (this.jumpTimer <= 0 && this.grounded && this.seesPlayer) {
      this.velocity.y = 10.9;
      this.grounded = false;
      const baseJump = this.difficulty === 'hard' ? 1.15 : this.difficulty === 'medium' ? 1.65 : 2.3;
      this.jumpTimer = baseJump + Math.random() * 1.4;
    }

    // Gravity
    this.velocity.y -= BOT_GRAVITY * dt;

    // Move & collide with arena boxes & ramps
    this.moveAndCollide(dt);

    // Jump pad support for bot too!
    for (const pad of this.arena.jumpPads) {
      if (pad.cooldown > 0) continue;
      const d = Math.hypot(this.position.x - pad.x, this.position.z - pad.z);
      if (d <= pad.radius && Math.abs(this.position.y - pad.y) <= 1.2) {
        this.velocity.y = pad.boostY;
        this.grounded = false;
        pad.cooldown = 0.45;
      }
    }

    // Walk animation
    const spd = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && spd > 0.5) {
      this.walkAnim += dt * spd * 1.45;
      const swing = Math.sin(this.walkAnim) * 0.55;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.55;
    } else {
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, dt * 10);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, dt * 10);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, 0, dt * 10);
    }

    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw, 0);

    // Shooting logic
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.seesPlayer && this.reactionTimer > 0) {
      this.reactionTimer -= dt;
    }

    if (this.seesPlayer && this.reactionTimer <= 0 && this.fireCooldown <= 0 && dist < 68) {
      // Burst-fire pacing
      this.burstRemaining -= 1;
      if (this.burstRemaining <= 0) {
        this.fireCooldown = cfg.burstPause;
        this.burstRemaining = cfg.burstSize;
      } else {
        this.fireCooldown = 0.2 / cfg.fireRateMult;
      }

      // Compute muzzle world point (matches right arm at -0.68 in +Z facing model space)
      this.muzzlePoint
        .set(-0.68, 1.42, 0.85)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw)
        .add(this.position);

      // Predictive aiming (lead moving player based on difficulty)
      const leadTime = Math.min(0.24, dist * 0.008) * cfg.leadFactor;
      const aimTarget = new THREE.Vector3(
        playerPos.x + playerVel.x * leadTime,
        playerEyeY - 0.16,
        playerPos.z + playerVel.z * leadTime
      );

      const aimDir = new THREE.Vector3().subVectors(aimTarget, this.muzzlePoint).normalize();
      // Add difficulty-scaled inaccuracy spread (tighter at closer range!)
      const distSpreadMult = Math.min(1.15, Math.max(0.55, dist / 24));
      const spread = cfg.spreadRad * distSpreadMult;
      aimDir.x += (Math.random() - 0.5) * 2 * spread;
      aimDir.y += (Math.random() - 0.5) * 2 * spread * 0.65;
      aimDir.z += (Math.random() - 0.5) * 2 * spread;
      aimDir.normalize();

      // Wall raycast so enemy shots stop cleanly on cover
      const worldHit = raycastWorld(this.muzzlePoint, aimDir, 70, this.arena.colliders, this.arena.ramps);
      const maxCheckDist = worldHit ? worldHit.distance : 70;

      // Check if bot shot hits player capsule
      const toPlayer = new THREE.Vector3().subVectors(playerEye, this.muzzlePoint);
      const proj = toPlayer.dot(aimDir);
      let hitPlayer = false;
      let headshot = false;
      const endPoint = worldHit
        ? worldHit.point
        : this.muzzlePoint.clone().addScaledVector(aimDir, 65);

      if (proj > 0 && proj < maxCheckDist + 0.35) {
        const closestPt = this.muzzlePoint.clone().addScaledVector(aimDir, proj);
        const horizErr = Math.hypot(closestPt.x - playerPos.x, closestPt.z - playerPos.z);
        const vertErr = Math.abs(closestPt.y - (playerEyeY - 0.42));
        if (horizErr <= 0.68 && vertErr <= 1.12) {
          hitPlayer = true;
          headshot = Math.random() < cfg.headshotChance;
          endPoint.copy(closestPt);
        }
      }

      // Slight arm recoil kick
      this.rightArm.rotation.x = -Math.PI / 2 + 0.04;
      setTimeout(() => {
        if (this.alive) this.rightArm.rotation.x = -Math.PI / 2 + 0.15;
      }, 55);

      const baseDmg = 12 * cfg.damageMult;
      return {
        from: this.muzzlePoint.clone(),
        to: endPoint,
        hitPlayer,
        headshot,
        damage: Math.round(headshot ? baseDmg * 1.5 : baseDmg),
      };
    }

    return null;
  }

  private moveAndCollide(dt: number): void {
    const eps = 0.001;
    const feetY = this.position.y;
    const headY = feetY + BOT_HEIGHT;
    let bumpedWall = false;

    const resolveBotRampSide = (axis: 'x' | 'z', prevCoord: number) => {
      const pad = BOT_RADIUS * 0.72;
      for (const ramp of this.arena.ramps) {
        const padX = axis === 'x' ? pad : pad - eps;
        const padZ = axis === 'z' ? pad : pad - eps;
        const inX = this.position.x + padX > ramp.minX && this.position.x - padX < ramp.maxX;
        const inZ = this.position.z + padZ > ramp.minZ && this.position.z - padZ < ramp.maxZ;
        if (!inX || !inZ) continue;
        const cx = Math.max(ramp.minX, Math.min(ramp.maxX, this.position.x));
        const cz = Math.max(ramp.minZ, Math.min(ramp.maxZ, this.position.z));
        const rh = sampleRampHeight(ramp, cx, cz);
        if (rh === null || feetY >= rh - BOT_STEP) continue;
        if (axis === 'x') {
          if (prevCoord + pad <= ramp.minX + eps) this.position.x = ramp.minX - pad - eps;
          else if (prevCoord - pad >= ramp.maxX - eps) this.position.x = ramp.maxX + pad + eps;
          else {
            const pL = this.position.x + pad - ramp.minX;
            const pR = ramp.maxX - (this.position.x - pad);
            this.position.x = pL <= pR ? ramp.minX - pad - eps : ramp.maxX + pad + eps;
          }
          this.velocity.x = 0;
        } else {
          if (prevCoord + pad <= ramp.minZ + eps) this.position.z = ramp.minZ - pad - eps;
          else if (prevCoord - pad >= ramp.maxZ - eps) this.position.z = ramp.maxZ + pad + eps;
          else {
            const pN = this.position.z + pad - ramp.minZ;
            const pP = ramp.maxZ - (this.position.z - pad);
            this.position.z = pN <= pP ? ramp.minZ - pad - eps : ramp.maxZ + pad + eps;
          }
          this.velocity.z = 0;
        }
        bumpedWall = true;
      }
    };

    const prevX = this.position.x;
    this.position.x += this.velocity.x * dt;
    for (const box of this.arena.colliders) {
      if (headY <= box.minY + 0.05 || feetY >= box.maxY - BOT_STEP) continue;
      if (
        this.position.z + BOT_RADIUS - eps > box.minZ &&
        this.position.z - BOT_RADIUS + eps < box.maxZ &&
        this.position.x + BOT_RADIUS > box.minX &&
        this.position.x - BOT_RADIUS < box.maxX
      ) {
        if (prevX + BOT_RADIUS <= box.minX + eps) this.position.x = box.minX - BOT_RADIUS - eps;
        else if (prevX - BOT_RADIUS >= box.maxX - eps) this.position.x = box.maxX + BOT_RADIUS + eps;
        else {
          const pL = this.position.x + BOT_RADIUS - box.minX;
          const pR = box.maxX - (this.position.x - BOT_RADIUS);
          this.position.x = pL <= pR ? box.minX - BOT_RADIUS - eps : box.maxX + BOT_RADIUS + eps;
        }
        this.velocity.x = 0;
        bumpedWall = true;
      }
    }
    resolveBotRampSide('x', prevX);

    const prevZ = this.position.z;
    this.position.z += this.velocity.z * dt;
    for (const box of this.arena.colliders) {
      if (headY <= box.minY + 0.05 || feetY >= box.maxY - BOT_STEP) continue;
      if (
        this.position.x + BOT_RADIUS - eps > box.minX &&
        this.position.x - BOT_RADIUS + eps < box.maxX &&
        this.position.z + BOT_RADIUS > box.minZ &&
        this.position.z - BOT_RADIUS < box.maxZ
      ) {
        if (prevZ + BOT_RADIUS <= box.minZ + eps) this.position.z = box.minZ - BOT_RADIUS - eps;
        else if (prevZ - BOT_RADIUS >= box.maxZ - eps) this.position.z = box.maxZ + BOT_RADIUS + eps;
        else {
          const pN = this.position.z + BOT_RADIUS - box.minZ;
          const pP = box.maxZ - (this.position.z - BOT_RADIUS);
          this.position.z = pN <= pP ? box.minZ - BOT_RADIUS - eps : box.maxZ + BOT_RADIUS + eps;
        }
        this.velocity.z = 0;
        bumpedWall = true;
      }
    }
    resolveBotRampSide('z', prevZ);

    // Flip strafe/flank or hop if stuck against a wall/crate/ramp side

    if (bumpedWall) {
      this.strafeDir *= -1;
      if (Math.random() < 0.45) this.flankDir *= -1;
      if (this.grounded && Math.random() < 0.65) {
        this.velocity.y = 10.9;
        this.grounded = false;
      }
    }

    // Vertical & ramps
    const prevY = this.position.y;
    this.position.y += this.velocity.y * dt;

    let bestY = 0;
    const maxCheckY = prevY + BOT_STEP + 0.25;
    for (const box of this.arena.colliders) {
      if (box.maxY > maxCheckY) continue;
      if (
        this.position.x + BOT_RADIUS * 0.85 > box.minX &&
        this.position.x - BOT_RADIUS * 0.85 < box.maxX &&
        this.position.z + BOT_RADIUS * 0.85 > box.minZ &&
        this.position.z - BOT_RADIUS * 0.85 < box.maxZ
      ) {
        if (box.maxY > bestY) bestY = box.maxY;
      }
    }
    for (const ramp of this.arena.ramps) {
      const rh = sampleRampHeight(ramp, this.position.x, this.position.z);
      if (rh !== null && rh <= maxCheckY && rh > bestY) {
        bestY = rh;
      }
    }

    if (this.velocity.y <= 0 && this.position.y <= bestY + (this.grounded ? 0.45 : 0.08)) {
      this.position.y = bestY;
      this.velocity.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    if (this.position.y < 0) {
      this.position.y = 0;
      this.velocity.y = 0;
      this.grounded = true;
    }
  }
}
