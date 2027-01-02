import * as THREE from 'three';
import { sampleRampHeight } from './arena';
import { hasLineOfSight, raycastBox, raycastWorld, type RayHit } from './collision';
import type { ArenaData, BoxCollider, JumpPad, RampSurface, SpawnPoint } from './types';
import { DIFFICULTIES, type Difficulty } from './weapons/config';

const BOT_RADIUS = 0.56;
const BOT_HEIGHT = 2.34;
const BOT_STEP = 0.58;
const BOT_GRAVITY = 30;

type BotTactic =
  | 'duel_weave'
  | 'cover_peek'
  | 'high_ground'
  | 'jump_pad_ambush'
  | 'wide_flank'
  | 'tactical_slide';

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
  worldHit: RayHit | null;
}

interface CoverPlan {
  hidePos: THREE.Vector3;
  peekPos: THREE.Vector3;
  peekSide: 1 | -1;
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

  // Creative tactical AI state
  private tactic: BotTactic = 'duel_weave';
  private tacticTimer = 1.6;
  private coverPlan: CoverPlan | null = null;
  private coverPhase: 'hide' | 'peek' = 'hide';
  private coverPhaseTimer = 0;
  private targetRamp: RampSurface | null = null;
  private targetPad: JumpPad | null = null;
  private flankWaypoint = new THREE.Vector3();
  private hasFlankWaypoint = false;
  private slideTimer = 0;
  private slideCooldown = 2.4;
  private slideDir = new THREE.Vector3();
  private crouchDuckTimer = 0;
  private crouchDuckCooldown = 2.0;
  private crouchAmount = 0;
  private slideAmount = 0;
  private recentDamage = 0;
  private timeSinceSeen = 0;
  private timeInSight = 0;
  private lastKnownPlayerPos = new THREE.Vector3();
  private lastKnownPlayerVel = new THREE.Vector3();
  private hasSeenOnce = false;
  private stuckCheckPos = new THREE.Vector3();
  private stuckTimer = 0;

  private readonly bodyParts: THREE.Mesh[] = [];
  private readonly partColors: number[] = [];
  private readonly rigRoot = new THREE.Group();
  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly headGroup: THREE.Group;
  private readonly muzzlePoint = new THREE.Vector3();
  private arena: ArenaData;

  public setArena(arena: ArenaData): void {
    this.arena = arena;
  }

  constructor(arena: ArenaData) {
    this.arena = arena;
    this.group.rotation.order = 'YXZ';
    this.group.add(this.rigRoot);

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
      this.rigRoot
    );
    torso.position.set(0, 1.22, 0);

    // Coral/red chest armor plate & glowing stripe
    const plateColor = 0xef4444;
    const plate = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.58), mkMat(plateColor, 0.45, 0.2)),
      plateColor,
      this.rigRoot
    );
    plate.position.set(0, 1.28, 0);

    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.14, 0.06),
      mkMat(0xfca5a5, 0.2, 0.2, 0xef4444, 1.2)
    );
    core.position.set(0, 1.32, 0.3);
    this.rigRoot.add(core);

    // Head group (super crisp headshot target!)
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.72, 0);
    this.rigRoot.add(this.headGroup);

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
    this.rigRoot.add(this.leftLeg);
    const lLegMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.78, 0.42), mkMat(0x334155)),
      0x334155,
      this.leftLeg
    );
    lLegMesh.position.set(0, -0.39, 0);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(-0.24, 0.78, 0);
    this.rigRoot.add(this.rightLeg);
    const rLegMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.78, 0.42), mkMat(0x334155)),
      0x334155,
      this.rightLeg
    );
    rLegMesh.position.set(0, -0.39, 0);

    // Arms + visible enemy rifle (character faces +Z, so right arm is -X and left arm is +X)
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(0.68, 1.56, 0);
    this.rigRoot.add(this.leftArm);
    const lArmMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.38), mkMat(0xb91c1c)),
      0xb91c1c,
      this.leftArm
    );
    lArmMesh.position.set(0, -0.34, 0);

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(-0.68, 1.56, 0);
    this.rightArm.rotation.x = -Math.PI / 2 + 0.15;
    this.rigRoot.add(this.rightArm);
    const rArmMesh = addPart(
      new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.78, 0.38), mkMat(0xb91c1c)),
      0xb91c1c,
      this.rightArm
    );
    rArmMesh.position.set(0, -0.34, 0);

    // Enemy rifle attached to right arm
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
    this.timeSinceSeen = 0;
    this.timeInSight = 0;
    this.recentDamage = 0;
    this.tactic = Math.random() < 0.45 ? 'high_ground' : Math.random() < 0.5 ? 'wide_flank' : 'duel_weave';
    this.tacticTimer = 1.4 + Math.random() * 1.4;
    this.coverPlan = null;
    this.targetRamp = null;
    this.targetPad = null;
    this.hasFlankWaypoint = false;
    this.slideTimer = 0;
    this.slideCooldown = 1.8 + Math.random() * 1.4;
    this.crouchDuckTimer = 0;
    this.crouchDuckCooldown = 1.5 + Math.random() * 1.5;
    this.crouchAmount = 0;
    this.slideAmount = 0;
    this.stuckCheckPos.copy(this.position);
    this.stuckTimer = 0;
    this.rigRoot.position.set(0, 0, 0);
    this.rigRoot.rotation.set(0, 0, 0);
    this.group.rotation.set(0, this.yaw, 0);
    this.group.position.copy(this.position);
    this.restoreColors();
  }

  private getPostureDrop(): number {
    return this.crouchAmount * 0.4 + this.slideAmount * 0.52;
  }

  public isCrouchingOrSliding(): boolean {
    return this.crouchAmount > 0.35 || this.slideAmount > 0.35;
  }

  public isGroundedState(): boolean {
    return this.grounded;
  }

  public getHeadCenter(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + 2.04 - this.getPostureDrop(), this.position.z);
  }

  public getBodyCenter(): THREE.Vector3 {
    return new THREE.Vector3(
      this.position.x,
      this.position.y + 1.15 - this.getPostureDrop() * 0.55,
      this.position.z
    );
  }

  public getHitboxes(): { head: BoxCollider; body: BoxCollider } {
    const px = this.position.x;
    const py = this.position.y;
    const pz = this.position.z;
    const drop = this.getPostureDrop();
    return {
      head: {
        minX: px - 0.38,
        maxX: px + 0.38,
        minY: py + Math.max(0.9, 1.72 - drop),
        maxY: py + Math.max(1.5, 2.38 - drop),
        minZ: pz - 0.38,
        maxZ: pz + 0.38,
      },
      body: {
        minX: px - 0.62,
        maxX: px + 0.62,
        minY: py + 0.02,
        maxY: py + Math.max(1.12, 1.74 - drop),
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
    this.recentDamage += amount;
    this.hitFlashTimer = 0.11;
    for (const part of this.bodyParts) {
      (part.material as THREE.MeshStandardMaterial).emissive.setHex(0xffffff);
      (part.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.7;
    }
    if (knockback) {
      this.velocity.add(knockback);
    }

    // Reflexive tactical dodge & rapid reaction to burst fire
    this.strafeDir = Math.random() < 0.75 ? -this.strafeDir : this.strafeDir;
    this.strafeTimer = 0.3 + Math.random() * 0.4;
    this.dodgeBoostTimer = 0.32;

    const creativity = this.getCreativityLevel();
    if (this.recentDamage >= 30 && this.tactic !== 'cover_peek' && Math.random() < 0.55 * creativity) {
      // Immediately prioritize breaking sightline / ducking behind cover when hit hard!
      this.tacticTimer = Math.min(this.tacticTimer, 0.12);
    } else if (
      this.grounded &&
      this.slideCooldown <= 0 &&
      this.slideTimer <= 0 &&
      Math.random() < 0.34 * creativity
    ) {
      // Stylish reactive combat slide sideways to throw off player tracking!
      const sideX = Math.cos(this.yaw) * this.strafeDir;
      const sideZ = -Math.sin(this.yaw) * this.strafeDir;
      this.triggerTacticalSlide(sideX, sideZ);
    } else if (this.grounded && Math.random() < (this.difficulty === 'hard' ? 0.52 : 0.28)) {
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

  private getCreativityLevel(): number {
    return this.difficulty === 'hard' ? 1.0 : this.difficulty === 'medium' ? 0.78 : 0.45;
  }

  private triggerTacticalSlide(dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ);
    if (len < 0.05 || !this.grounded) return;
    this.slideDir.set(dirX / len, 0, dirZ / len);
    this.slideTimer = 0.48 + Math.random() * 0.16;
    this.slideCooldown = this.difficulty === 'hard' ? 2.5 : this.difficulty === 'medium' ? 3.4 : 4.8;
    this.tactic = 'tactical_slide';
    this.tacticTimer = this.slideTimer + 0.1;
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

  private isPositionClear(x: number, y: number, z: number): boolean {
    if (Math.abs(x) > this.arena.halfW - 1.4 || Math.abs(z) > this.arena.halfL - 1.4) {
      return false;
    }
    for (const box of this.arena.colliders) {
      if (y + BOT_HEIGHT <= box.minY + 0.1 || y >= box.maxY - 0.3) continue;
      if (
        x + BOT_RADIUS * 1.15 > box.minX &&
        x - BOT_RADIUS * 1.15 < box.maxX &&
        z + BOT_RADIUS * 1.15 > box.minZ &&
        z - BOT_RADIUS * 1.15 < box.maxZ
      ) {
        return false;
      }
    }
    return true;
  }

  /**
   * Scans arena colliders to find a genuine cover piece that breaks player line-of-sight
   * while offering a clean side peek corner!
   */
  private findTacticalCover(playerPos: THREE.Vector3, playerEyeY: number): CoverPlan | null {
    const playerEye = new THREE.Vector3(playerPos.x, playerEyeY, playerPos.z);
    let bestPlan: CoverPlan | null = null;
    let bestScore = -Infinity;

    for (const box of this.arena.colliders) {
      const w = box.maxX - box.minX;
      const d = box.maxZ - box.minZ;
      const h = box.maxY - box.minY;
      // Skip outer arena walls, giant platforms, and tiny curbs
      if (h < 1.35 || w > 18 || d > 18 || w < 1.1 || d < 1.1) continue;
      if (Math.abs(box.minY - this.position.y) > 1.4) continue;

      const cx = (box.minX + box.maxX) * 0.5;
      const cz = (box.minZ + box.maxZ) * 0.5;
      const distBot = Math.hypot(cx - this.position.x, cz - this.position.z);
      if (distBot > 17 || distBot < 1.4) continue;

      const distPlayer = Math.hypot(cx - playerPos.x, cz - playerPos.z);
      if (distPlayer < 5.5 || distPlayer > 44) continue;

      // Vector from player through box center -> safe shadow side behind box
      const awayX = (cx - playerPos.x) / distPlayer;
      const awayZ = (cz - playerPos.z) / distPlayer;
      const halfSpan = Math.abs(awayX) * (w * 0.5) + Math.abs(awayZ) * (d * 0.5);
      const hideX = cx + awayX * (halfSpan + 1.15);
      const hideZ = cz + awayZ * (halfSpan + 1.15);
      const hideY = this.findSupportY(hideX, hideZ, this.position.y + 0.9);
      if (!this.isPositionClear(hideX, hideY, hideZ)) continue;

      const hideEye = new THREE.Vector3(hideX, hideY + 1.55, hideZ);
      if (hasLineOfSight(hideEye, playerEye, this.arena.colliders, this.arena.ramps)) {
        // Not true cover from this player angle
        continue;
      }

      // Compute clean side-peek corner just past box lateral edge
      const latX = -awayZ;
      const latZ = awayX;
      const latSpan = Math.abs(latX) * (w * 0.5) + Math.abs(latZ) * (d * 0.5);
      const trySides: (1 | -1)[] = Math.random() < 0.5 ? [1, -1] : [-1, 1];
      let chosenPeek: THREE.Vector3 | null = null;
      let chosenSide: 1 | -1 = 1;

      for (const side of trySides) {
        const px = hideX + latX * side * (latSpan + 1.25);
        const pz = hideZ + latZ * side * (latSpan + 1.25);
        const py = this.findSupportY(px, pz, hideY + 0.8);
        if (!this.isPositionClear(px, py, pz)) continue;
        const peekEye = new THREE.Vector3(px, py + 2.04, pz);
        if (hasLineOfSight(peekEye, playerEye, this.arena.colliders, this.arena.ramps)) {
          chosenPeek = new THREE.Vector3(px, py, pz);
          chosenSide = side;
          break;
        }
      }
      if (!chosenPeek) continue;

      // Prefer cover that is close, mid-range from player, and slightly elevated
      const idealRangeBonus = 14 - Math.abs(distPlayer - 18) * 0.55;
      const score = idealRangeBonus - distBot * 0.85 + hideY * 1.4 + (h >= 1.8 ? 2.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestPlan = {
          hidePos: new THREE.Vector3(hideX, hideY, hideZ),
          peekPos: chosenPeek,
          peekSide: chosenSide,
        };
      }
    }

    return bestPlan;
  }

  /**
   * Finds an accessible ramp leading to higher ground for vertical advantage.
   */
  private findBestRampForHighGround(playerPos: THREE.Vector3): RampSurface | null {
    let best: RampSurface | null = null;
    let bestScore = -Infinity;

    for (const ramp of this.arena.ramps) {
      if (ramp.highY <= this.position.y + 0.9) continue;
      if (Math.abs(ramp.lowY - this.position.y) > 1.2) continue;

      const entry = this.getRampPoint(ramp, 0.08);
      const top = this.getRampPoint(ramp, 0.96);
      const distBot = Math.hypot(entry.x - this.position.x, entry.z - this.position.z);
      if (distBot > 24) continue;

      const topToPlayer = Math.hypot(top.x - playerPos.x, top.z - playerPos.z);
      const score = (ramp.highY - this.position.y) * 3.5 - distBot * 0.65 - Math.abs(topToPlayer - 17) * 0.35;
      if (score > bestScore) {
        bestScore = score;
        best = ramp;
      }
    }
    return best;
  }

  private getRampPoint(ramp: RampSurface, t: number): THREE.Vector3 {
    const cx = (ramp.minX + ramp.maxX) * 0.5;
    const cz = (ramp.minZ + ramp.maxZ) * 0.5;
    if (ramp.axis === 'z') {
      const z =
        ramp.direction === 1
          ? THREE.MathUtils.lerp(ramp.minZ, ramp.maxZ, t)
          : THREE.MathUtils.lerp(ramp.maxZ, ramp.minZ, t);
      return new THREE.Vector3(cx, THREE.MathUtils.lerp(ramp.lowY, ramp.highY, t), z);
    }
    const x =
      ramp.direction === 1
        ? THREE.MathUtils.lerp(ramp.minX, ramp.maxX, t)
        : THREE.MathUtils.lerp(ramp.maxX, ramp.minX, t);
    return new THREE.Vector3(x, THREE.MathUtils.lerp(ramp.lowY, ramp.highY, t), cz);
  }

  /**
   * Finds a nearby active Jump Pad suitable for an aerial ambush or fast rotation!
   */
  private findBestJumpPad(playerPos: THREE.Vector3): JumpPad | null {
    let best: JumpPad | null = null;
    let bestScore = -Infinity;

    for (const pad of this.arena.jumpPads) {
      if (pad.cooldown > 0.1) continue;
      if (Math.abs(pad.y - this.position.y) > 1.2) continue;
      const distBot = Math.hypot(pad.x - this.position.x, pad.z - this.position.z);
      if (distBot > 16.5 || distBot < 0.8) continue;
      const distPlayer = Math.hypot(pad.x - playerPos.x, pad.z - playerPos.z);
      if (distPlayer < 5.5) continue;

      const score = 18 - distBot * 0.9 + (distPlayer > 14 ? 3 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = pad;
      }
    }
    return best;
  }

  /**
   * Computes a smart lateral flank waypoint using feeler raycasts so the bot wraps cleanly
   * around cover rather than running straight into pre-aimed choke points.
   */
  private pickWideFlankWaypoint(playerPos: THREE.Vector3): void {
    const target = this.hasSeenOnce ? this.lastKnownPlayerPos : playerPos;
    // Predict player's drift slightly when LOS breaks
    const predX = target.x + this.lastKnownPlayerVel.x * 0.65;
    const predZ = target.z + this.lastKnownPlayerVel.z * 0.65;

    const toX = predX - this.position.x;
    const toZ = predZ - this.position.z;
    const dist = Math.max(1, Math.hypot(toX, toZ));
    const fwdX = toX / dist;
    const fwdZ = toZ / dist;

    // Test left vs right open clearance using short obstacle feeler rays
    const eye = this.getHeadCenter();
    const leftDir = new THREE.Vector3(fwdX * 0.55 - fwdZ * 0.84, 0, fwdZ * 0.55 + fwdX * 0.84).normalize();
    const rightDir = new THREE.Vector3(fwdX * 0.55 + fwdZ * 0.84, 0, fwdZ * 0.55 - fwdX * 0.84).normalize();
    const leftHit = raycastWorld(eye, leftDir, 14, this.arena.colliders, this.arena.ramps, this.arena.floorMaterial);
    const rightHit = raycastWorld(eye, rightDir, 14, this.arena.colliders, this.arena.ramps, this.arena.floorMaterial);
    const leftClear = leftHit ? leftHit.distance : 14;
    const rightClear = rightHit ? rightHit.distance : 14;

    if (Math.abs(leftClear - rightClear) > 2.0) {
      this.flankDir = leftClear > rightClear ? -1 : 1;
    } else if (Math.random() < 0.35) {
      this.flankDir *= -1;
    }

    const latX = -fwdZ * this.flankDir;
    const latZ = fwdX * this.flankDir;
    const flankDepth = Math.min(11, Math.max(5.5, dist * 0.55));
    const flankOffset = Math.min(10.5, Math.max(5.5, dist * 0.48));

    const wx = THREE.MathUtils.clamp(
      this.position.x + fwdX * flankDepth + latX * flankOffset,
      -this.arena.halfW + 2.2,
      this.arena.halfW - 2.2
    );
    const wz = THREE.MathUtils.clamp(
      this.position.z + fwdZ * flankDepth + latZ * flankOffset,
      -this.arena.halfL + 2.2,
      this.arena.halfL - 2.2
    );
    this.flankWaypoint.set(wx, this.position.y, wz);
    this.hasFlankWaypoint = true;
  }

  /**
   * Creative tactical brain: selects varied, context-aware maneuvers (cover peeking,
   * high ground pushes, jump pad ambushes, wide flanking, slide bursts) while keeping
   * shooting accuracy parameters untouched!
   */
  private chooseNextTactic(playerPos: THREE.Vector3, playerEyeY: number, dist: number): void {
    const creativity = this.getCreativityLevel();
    this.coverPlan = null;
    this.targetRamp = null;
    this.targetPad = null;
    this.hasFlankWaypoint = false;

    // 1. Hurt or taking heavy burst -> seek genuine cover & jiggle-peek!
    if ((this.hp < 52 || this.recentDamage >= 28) && Math.random() < 0.72 * creativity + 0.15) {
      const cover = this.findTacticalCover(playerPos, playerEyeY);
      if (cover) {
        this.tactic = 'cover_peek';
        this.coverPlan = cover;
        this.coverPhase = 'hide';
        this.coverPhaseTimer = 0.65 + Math.random() * 0.45;
        this.tacticTimer = 3.6 + Math.random() * 1.8;
        return;
      }
    }

    // 2. Player has high ground -> proactively climb a ramp or launch off a Jump Pad!
    if (playerPos.y > this.position.y + 1.2 && Math.random() < 0.75 * creativity) {
      const pad = this.findBestJumpPad(playerPos);
      if (pad && Math.random() < 0.55) {
        this.tactic = 'jump_pad_ambush';
        this.targetPad = pad;
        this.tacticTimer = 2.6;
        return;
      }
      const ramp = this.findBestRampForHighGround(playerPos);
      if (ramp) {
        this.tactic = 'high_ground';
        this.targetRamp = ramp;
        this.tacticTimer = 3.4;
        return;
      }
    }

    // 3. No line of sight -> mix creative wide flanks, jump pad surprise attacks, and high ground!
    if (!this.seesPlayer) {
      const roll = Math.random();
      if (roll < 0.28 * creativity) {
        const pad = this.findBestJumpPad(playerPos);
        if (pad) {
          this.tactic = 'jump_pad_ambush';
          this.targetPad = pad;
          this.tacticTimer = 2.6;
          return;
        }
      }
      if (roll < 0.56 * creativity) {
        const ramp = this.findBestRampForHighGround(playerPos);
        if (ramp) {
          this.tactic = 'high_ground';
          this.targetRamp = ramp;
          this.tacticTimer = 3.2;
          return;
        }
      }
      this.tactic = 'wide_flank';
      this.pickWideFlankWaypoint(playerPos);
      this.tacticTimer = 2.0 + Math.random() * 1.1;
      return;
    }

    // 4. Active line-of-sight duel -> rotate creatively among cover peek, jump pad, high ground, slide push & weave!
    const roll = Math.random();
    if (roll < 0.34 * creativity) {
      const cover = this.findTacticalCover(playerPos, playerEyeY);
      if (cover) {
        this.tactic = 'cover_peek';
        this.coverPlan = cover;
        this.coverPhase = Math.random() < 0.55 ? 'hide' : 'peek';
        this.coverPhaseTimer = 0.55 + Math.random() * 0.4;
        this.tacticTimer = 3.4 + Math.random() * 1.6;
        return;
      }
    }
    if (roll < 0.52 * creativity && dist > 10) {
      const pad = this.findBestJumpPad(playerPos);
      if (pad) {
        this.tactic = 'jump_pad_ambush';
        this.targetPad = pad;
        this.tacticTimer = 2.4;
        return;
      }
    }
    if (roll < 0.7 * creativity && this.position.y < 1.5) {
      const ramp = this.findBestRampForHighGround(playerPos);
      if (ramp) {
        this.tactic = 'high_ground';
        this.targetRamp = ramp;
        this.tacticTimer = 3.0;
        return;
      }
    }
    if (
      roll < 0.84 * creativity &&
      this.grounded &&
      this.slideCooldown <= 0 &&
      dist > 8 &&
      dist < 26
    ) {
      // Aggressive diagonal slide-peek across player's crosshair!
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const sideX = Math.cos(this.yaw) * this.strafeDir;
      const sideZ = -Math.sin(this.yaw) * this.strafeDir;
      this.triggerTacticalSlide(fwdX * 0.45 + sideX * 0.9, fwdZ * 0.45 + sideZ * 0.9);
      return;
    }

    this.tactic = 'duel_weave';
    this.tacticTimer = 1.5 + Math.random() * 1.3;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerEyeY: number,
    playerVel: THREE.Vector3,
    active: boolean,
    grenades?: THREE.Vector3[]
  ): BotShotEvent | null {
    // Hit flash decay
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) this.restoreColors();
    }

    if (!this.alive) {
      this.deathFall = Math.min(1, this.deathFall + dt * 4.2);
      const ease = 1 - Math.pow(1 - this.deathFall, 2);
      const supportY = this.findSupportY(this.position.x, this.position.z, this.position.y + 0.5);
      this.velocity.y -= 30 * dt;
      this.position.y += this.velocity.y * dt;
      if (this.position.y < supportY) {
        this.position.y = supportY;
        this.velocity.y = 0;
      }
      this.rigRoot.position.set(0, 0, 0);
      this.rigRoot.rotation.set(0, 0, 0);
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

    // Decay recent damage memory & cooldowns
    this.recentDamage = Math.max(0, this.recentDamage - dt * 18);
    if (this.slideCooldown > 0) this.slideCooldown -= dt;
    if (this.crouchDuckCooldown > 0) this.crouchDuckCooldown -= dt;
    if (this.crouchDuckTimer > 0) this.crouchDuckTimer -= dt;
    if (this.dodgeBoostTimer > 0) this.dodgeBoostTimer -= dt;

    // Line-of-sight check
    const losNow = hasLineOfSight(botEye, playerEye, this.arena.colliders, this.arena.ramps);
    if (losNow) {
      this.lastKnownPlayerPos.copy(playerPos);
      this.lastKnownPlayerVel.copy(playerVel);
      this.hasSeenOnce = true;
      this.timeSinceSeen = 0;
      this.timeInSight += dt;
      if (!this.seesPlayer) {
        this.reactionTimer = cfg.reactionTime;
      }
    } else {
      this.timeSinceSeen += dt;
      this.timeInSight = 0;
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
      this.strafeDir = Math.random() < 0.68 ? -this.strafeDir : this.strafeDir;
      const baseInterval = this.difficulty === 'hard' ? 0.36 : this.difficulty === 'medium' ? 0.5 : 0.72;
      this.strafeTimer = baseInterval + Math.random() * 0.52;
    }

    // Check for nearby active enemy grenades -> creative evasion!
    let dangerGrenade: THREE.Vector3 | null = null;
    let nearestGrenadeDist = 8.6;
    if (grenades && grenades.length > 0 && this.difficulty !== 'easy') {
      for (const g of grenades) {
        const gd = Math.hypot(g.x - this.position.x, g.z - this.position.z);
        if (gd < nearestGrenadeDist && Math.abs(g.y - this.position.y) < 5.5) {
          nearestGrenadeDist = gd;
          dangerGrenade = g;
        }
      }
    }

    // Tactical state rotation & anti-stuck watchdog
    this.tacticTimer -= dt;
    this.stuckTimer += dt;
    if (this.stuckTimer >= 0.45) {
      const moved = Math.hypot(
        this.position.x - this.stuckCheckPos.x,
        this.position.z - this.stuckCheckPos.z
      );
      this.stuckCheckPos.copy(this.position);
      this.stuckTimer = 0;
      if (moved < 0.45 && this.tactic !== 'cover_peek') {
        this.flankDir *= -1;
        this.strafeDir *= -1;
        this.tacticTimer = Math.min(this.tacticTimer, 0.05);
      }
    }

    if (this.slideTimer > 0) {
      this.slideTimer -= dt;
      if (this.slideTimer <= 0) {
        this.tacticTimer = 0;
      }
    } else if (!dangerGrenade && this.tacticTimer <= 0) {
      this.chooseNextTactic(playerPos, playerEyeY, dist);
    }

    // Compute desired movement vector from active creative tactic
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let moveX = 0;
    let moveZ = 0;
    let speedMult = this.dodgeBoostTimer > 0 ? 1.22 : 1.0;
    let wantsCrouch = false;
    let isSliding = false;

    if (dangerGrenade) {
      // Sprint / slide away from incoming grenade blast radius!
      const awayX = this.position.x - dangerGrenade.x;
      const awayZ = this.position.z - dangerGrenade.z;
      const al = Math.max(0.01, Math.hypot(awayX, awayZ));
      moveX = awayX / al + rightX * this.strafeDir * 0.35;
      moveZ = awayZ / al + rightZ * this.strafeDir * 0.35;
      speedMult = 1.32;
      if (this.grounded && nearestGrenadeDist < 5.2 && this.slideCooldown <= 0) {
        this.triggerTacticalSlide(moveX, moveZ);
      }
    } else if (this.slideTimer > 0) {
      // Active Rivals-style tactical slide momentum
      moveX = this.slideDir.x;
      moveZ = this.slideDir.z;
      speedMult = 1.44;
      isSliding = true;
    } else if (this.tactic === 'cover_peek' && this.coverPlan) {
      this.coverPhaseTimer -= dt;
      if (this.coverPhaseTimer <= 0) {
        if (this.coverPhase === 'hide') {
          this.coverPhase = 'peek';
          this.coverPhaseTimer = 0.72 + Math.random() * 0.55;
        } else {
          this.coverPhase = 'hide';
          this.coverPhaseTimer = 0.52 + Math.random() * 0.42;
          // Occasionally swap peek side or break out with a slide!
          if (Math.random() < 0.3 && this.slideCooldown <= 0 && this.grounded) {
            this.triggerTacticalSlide(rightX * this.coverPlan.peekSide, rightZ * this.coverPlan.peekSide);
          }
        }
      }

      const goal = this.coverPhase === 'hide' ? this.coverPlan.hidePos : this.coverPlan.peekPos;
      const gx = goal.x - this.position.x;
      const gz = goal.z - this.position.z;
      const gDist = Math.hypot(gx, gz);
      if (gDist > 0.45) {
        moveX = gx / gDist;
        moveZ = gz / gDist;
        speedMult = this.coverPhase === 'hide' ? 1.15 : 1.05;
      } else if (this.coverPhase === 'hide') {
        wantsCrouch = true;
        // Subtle jiggle behind cover so bot isn't stationary
        moveX = rightX * Math.sin(performance.now() * 0.008) * 0.25;
        moveZ = rightZ * Math.sin(performance.now() * 0.008) * 0.25;
      } else {
        // Active micro-strafe while peeking corner
        moveX = rightX * this.strafeDir * 0.72;
        moveZ = rightZ * this.strafeDir * 0.72;
      }
    } else if (this.tactic === 'jump_pad_ambush' && this.targetPad) {
      if (!this.grounded && this.velocity.y > 4) {
        // Launched! Air-strafe creatively toward a flank angle over cover!
        moveX = fwdX * 0.68 + rightX * this.flankDir * 0.85;
        moveZ = fwdZ * 0.68 + rightZ * this.flankDir * 0.85;
        speedMult = 1.18;
      } else {
        const px = this.targetPad.x - this.position.x;
        const pz = this.targetPad.z - this.position.z;
        const pDist = Math.hypot(px, pz);
        if (pDist < 0.9 || this.targetPad.cooldown > 0.2) {
          this.tactic = 'duel_weave';
          this.tacticTimer = 1.4;
        } else {
          moveX = px / pDist;
          moveZ = pz / pDist;
          speedMult = 1.14;
        }
      }
    } else if (this.tactic === 'high_ground' && this.targetRamp) {
      const entry = this.getRampPoint(this.targetRamp, 0.05);
      const top = this.getRampPoint(this.targetRamp, 1.02);
      const onRamp = sampleRampHeight(this.targetRamp, this.position.x, this.position.z) !== null;
      const reachedTop = this.position.y >= this.targetRamp.highY - 0.35;
      if (reachedTop) {
        this.tactic = 'duel_weave';
        this.tacticTimer = 1.8;
      } else {
        const goal = onRamp ? top : entry;
        const gx = goal.x - this.position.x;
        const gz = goal.z - this.position.z;
        const gDist = Math.max(0.01, Math.hypot(gx, gz));
        moveX = gx / gDist;
        moveZ = gz / gDist;
        speedMult = 1.12;
      }
    } else if (this.tactic === 'wide_flank' && this.hasFlankWaypoint) {
      const wx = this.flankWaypoint.x - this.position.x;
      const wz = this.flankWaypoint.z - this.position.z;
      const wDist = Math.hypot(wx, wz);
      if (wDist < 1.8 || this.seesPlayer) {
        this.hasFlankWaypoint = false;
        this.tactic = 'duel_weave';
        this.tacticTimer = 1.4;
      } else {
        moveX = wx / wDist;
        moveZ = wz / wDist;
        speedMult = 1.12;
      }
    } else {
      // 'duel_weave' — lively combat footwork with creative micro-crouch & range control
      if (!this.seesPlayer) {
        moveX = fwdX * 0.85 + rightX * this.flankDir * 0.62;
        moveZ = fwdZ * 0.85 + rightZ * this.flankDir * 0.62;
      } else if (this.hp < 28 && dist < 17) {
        moveX = -fwdX * 0.55 + rightX * this.strafeDir * 1.05;
        moveZ = -fwdZ * 0.55 + rightZ * this.strafeDir * 1.05;
      } else if (dist > 26) {
        moveX = fwdX * 0.72 + rightX * this.strafeDir * 0.76;
        moveZ = fwdZ * 0.72 + rightZ * this.strafeDir * 0.76;
      } else if (dist < 8.5) {
        moveX = -fwdX * 0.52 + rightX * this.strafeDir * 1.05;
        moveZ = -fwdZ * 0.52 + rightZ * this.strafeDir * 1.05;
      } else {
        const pushPull = Math.sin(performance.now() * 0.0028) * 0.28;
        moveX = fwdX * pushPull + rightX * this.strafeDir;
        moveZ = fwdZ * pushPull + rightZ * this.strafeDir;
      }

      // Occasional mid-duel tactical micro-crouch duck to throw off headshots!
      if (
        this.seesPlayer &&
        this.grounded &&
        this.timeInSight > 0.6 &&
        this.crouchDuckCooldown <= 0 &&
        Math.random() < 0.045 * this.getCreativityLevel()
      ) {
        this.crouchDuckTimer = 0.34 + Math.random() * 0.22;
        this.crouchDuckCooldown = this.difficulty === 'hard' ? 1.8 : 2.8;
      }
      if (this.crouchDuckTimer > 0) {
        wantsCrouch = true;
      }
    }

    const len = Math.hypot(moveX, moveZ);
    if (len > 0.01) {
      const crouchSlow = wantsCrouch ? 0.72 : 1.0;
      moveX = (moveX / len) * cfg.moveSpeed * speedMult * crouchSlow;
      moveZ = (moveZ / len) * cfg.moveSpeed * speedMult * crouchSlow;
    }

    const blend = 1 - Math.exp(-(isSliding ? 18 : 12) * dt);
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, moveX, blend);
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, moveZ, blend);

    // Frequent combat jumps (skipped while sliding or hiding in cover)
    this.jumpTimer -= dt;
    if (
      this.jumpTimer <= 0 &&
      this.grounded &&
      this.seesPlayer &&
      !isSliding &&
      !(this.tactic === 'cover_peek' && this.coverPhase === 'hide')
    ) {
      this.velocity.y = 10.9;
      this.grounded = false;
      const baseJump = this.difficulty === 'hard' ? 1.15 : this.difficulty === 'medium' ? 1.65 : 2.3;
      this.jumpTimer = baseJump + Math.random() * 1.4;
    }

    // Gravity
    this.velocity.y -= BOT_GRAVITY * dt;

    // Move & collide with arena boxes & ramps
    this.moveAndCollide(dt);

    // Jump pad support for bot (including aerial ambush launch!)
    for (const pad of this.arena.jumpPads) {
      if (pad.cooldown > 0) continue;
      const d = Math.hypot(this.position.x - pad.x, this.position.z - pad.z);
      if (d <= pad.radius && Math.abs(this.position.y - pad.y) <= 1.2) {
        this.velocity.y = pad.boostY;
        this.grounded = false;
        pad.cooldown = 0.45;
        this.slideTimer = 0;
      }
    }

    // Smooth visual posture interpolation (crouch duck & tactical slide tilt!)
    const postureBlend = 1 - Math.exp(-14 * dt);
    this.crouchAmount = THREE.MathUtils.lerp(this.crouchAmount, wantsCrouch ? 1 : 0, postureBlend);
    this.slideAmount = THREE.MathUtils.lerp(this.slideAmount, isSliding ? 1 : 0, postureBlend);
    const drop = this.getPostureDrop();
    this.rigRoot.position.y = -drop * 0.82;
    this.rigRoot.rotation.x = -this.slideAmount * 0.42 + this.crouchAmount * 0.14;

    // Walk animation
    const spd = Math.hypot(this.velocity.x, this.velocity.z);
    if (isSliding) {
      this.leftLeg.rotation.x = -0.85;
      this.rightLeg.rotation.x = 0.55;
      this.leftArm.rotation.x = -0.4;
    } else if (this.grounded && spd > 0.5) {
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

    // Shooting logic (EXACT same accuracy, burst pacing, lead, spread, headshot & damage!)
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.seesPlayer && this.reactionTimer > 0) {
      this.reactionTimer -= dt;
    }

    if (this.seesPlayer && this.reactionTimer <= 0 && this.fireCooldown <= 0 && dist < 68) {
      this.burstRemaining -= 1;
      if (this.burstRemaining <= 0) {
        this.fireCooldown = cfg.burstPause;
        this.burstRemaining = cfg.burstSize;
        // Creative touch: after finishing a burst while in cover_peek, duck back behind cover!
        if (this.tactic === 'cover_peek' && this.coverPhase === 'peek') {
          this.coverPhase = 'hide';
          this.coverPhaseTimer = 0.48 + Math.random() * 0.35;
        }
      } else {
        this.fireCooldown = 0.2 / cfg.fireRateMult;
      }

      // Compute muzzle world point (adjusted cleanly for crouch/slide height)
      this.muzzlePoint
        .set(-0.68, 1.42 - drop * 0.8, 0.85)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw)
        .add(this.position);

      // Predictive aiming (unchanged difficulty accuracy!)
      const leadTime = Math.min(0.24, dist * 0.008) * cfg.leadFactor;
      const aimTarget = new THREE.Vector3(
        playerPos.x + playerVel.x * leadTime,
        playerEyeY - 0.34,
        playerPos.z + playerVel.z * leadTime
      );

      const aimDir = new THREE.Vector3().subVectors(aimTarget, this.muzzlePoint).normalize();
      const distSpreadMult = Math.min(1.15, Math.max(0.55, dist / 24));
      const spread = cfg.spreadRad * distSpreadMult;
      aimDir.x += (Math.random() - 0.5) * 2 * spread;
      aimDir.y += (Math.random() - 0.5) * 2 * spread * 0.65;
      aimDir.z += (Math.random() - 0.5) * 2 * spread;
      aimDir.normalize();

      // Wall raycast with exact surface material so missed bot shots trigger metal/concrete/wood impacts!
      const worldHit = raycastWorld(
        this.muzzlePoint,
        aimDir,
        70,
        this.arena.colliders,
        this.arena.ramps,
        this.arena.floorMaterial
      );
      const maxCheckDist = worldHit ? worldHit.distance : 70;

      // Check if bot shot hits player capsule (aligned to exact player feet..helmet bounds)
      const playerHeadTop = playerEyeY + 0.3;
      const playerBodyMidY = (playerPos.y + playerHeadTop) * 0.5;
      const playerHalfH = Math.max(0.75, (playerHeadTop - playerPos.y) * 0.5);
      const toPlayer = new THREE.Vector3(
        playerPos.x - this.muzzlePoint.x,
        playerEyeY - 0.34 - this.muzzlePoint.y,
        playerPos.z - this.muzzlePoint.z
      );
      const proj = toPlayer.dot(aimDir);
      let hitPlayer = false;
      let headshot = false;
      const endPoint = worldHit
        ? worldHit.point.clone()
        : this.muzzlePoint.clone().addScaledVector(aimDir, 65);

      if (proj > 0 && proj < maxCheckDist + 0.35) {
        const closestPt = this.muzzlePoint.clone().addScaledVector(aimDir, proj);
        const horizErr = Math.hypot(closestPt.x - playerPos.x, closestPt.z - playerPos.z);
        const vertErr = Math.abs(closestPt.y - playerBodyMidY);
        if (horizErr <= 0.68 && vertErr <= playerHalfH) {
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
        worldHit: hitPlayer ? null : worldHit,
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
      if (this.slideTimer > 0) this.slideTimer = 0;
      if (this.grounded && Math.random() < 0.58) {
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
