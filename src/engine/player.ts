import * as THREE from 'three';
import { sampleRampHeight } from './arena';
import type { ArenaData, MoveState, PlayerHudState, SpawnPoint } from './types';

const PLAYER_RADIUS = 0.55;
const COLLISION_EPS = 0.001;
const STAND_HEIGHT = 2.34;
const CROUCH_HEIGHT = 1.7;
const STAND_EYE = 2.04;
const CROUCH_EYE = 1.4;
const STEP_HEIGHT = 0.58;

const WALK_SPEED = 8.6;
const SPRINT_SPEED = 13.0;
const CROUCH_SPEED = 5.4;
const SLIDE_BOOST_SPEED = 18.8;
const SLIDE_DURATION = 0.62;
const SLIDE_COOLDOWN = 0.55;

const GRAVITY = 30.0;
const JUMP_SPEED = 11.4;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER_TIME = 0.12;

const GROUND_ACCEL = 62;
const GROUND_FRICTION = 11;
const AIR_ACCEL = 22;

const BASE_FOV_DEFAULT = 78;

export class PlayerController {
  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;
  public sensitivity = 0.0022;
  public sensScale = 1.0;
  public baseFov = BASE_FOV_DEFAULT;

  private grounded = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;

  private sliding = false;
  private slideTimer = 0;
  private slideCooldown = 0;
  private slideDir = new THREE.Vector3();

  private currentHeight = STAND_HEIGHT;
  private currentEye = STAND_EYE;
  private cameraRoll = 0;
  private bobTimer = 0;
  private bobOffset = 0;
  private fovOverride: number | null = null;
  private speedMult = 1.0;
  private shakeIntensity = 0;
  public dead = false;
  private deathTime = 0;
  private deathRollDir = 1;
  private deathStartEye = STAND_EYE;
  private deathStartPitch = 0;
  private deathStartRoll = 0;
  private deathLanded = false;
  private deathDrift = new THREE.Vector3();
  public onJumpPad?: () => void;
  public onDeathLand?: () => void;

  private keys = new Set<string>();
  private inputActive = false;
  private jumpPressedThisFrame = false;
  private crouchPressedThisFrame = false;

  // Virtual touch controls input
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private touchCrouch = false;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly wishDir = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly camera: THREE.PerspectiveCamera;
  private arena: ArenaData;

  constructor(camera: THREE.PerspectiveCamera, arena: ArenaData) {
    this.camera = camera;
    this.arena = arena;
    this.respawn(arena.playerSpawn);
  }

  public setArena(arena: ArenaData): void {
    this.arena = arena;
  }

  public attachInput(): () => void {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (!this.keys.has(e.code) && this.inputActive) {
        if (e.code === 'Space') this.jumpPressedThisFrame = true;
        if (e.code === 'KeyC' || e.code === 'ControlLeft') this.crouchPressedThisFrame = true;
      }
      this.keys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === null || this.dead) return;
      const dx = e.movementX;
      const dy = e.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      // Ignore bogus Chromium Windows pointer-lock cursor-wrap spikes on rapid swipes
      if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
      this.applyLookDelta(dx, dy);
    };

    const onBlur = () => {
      this.keys.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('mousemove', onMouseMove);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('blur', onBlur);
    };
  }

  public clearInputs(): void {
    this.keys.clear();
    this.jumpPressedThisFrame = false;
    this.jumpBufferTimer = 0;
    this.crouchPressedThisFrame = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchCrouch = false;
  }

  public applyLookDelta(dx: number, dy: number): void {
    if (this.dead) return;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const step = this.sensitivity * this.sensScale;
    this.yaw -= dx * step;
    while (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    while (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
    this.pitch -= dy * step;
    const maxPitch = Math.PI / 2 - 0.04;
    if (this.pitch > maxPitch) this.pitch = maxPitch;
    if (this.pitch < -maxPitch) this.pitch = -maxPitch;
  }

  public setTouchMove(moveX: number, moveY: number, sprint: boolean): void {
    this.touchMoveX = moveX;
    this.touchMoveY = moveY;
    this.touchSprint = sprint;
  }

  public setTouchCrouch(held: boolean): void {
    this.touchCrouch = held;
  }

  public triggerJump(): void {
    if (!this.dead && this.inputActive) this.jumpPressedThisFrame = true;
  }

  public triggerSlidePress(): void {
    if (!this.dead && this.inputActive) this.crouchPressedThisFrame = true;
  }

  public respawn(spawn: SpawnPoint): void {
    this.position.set(spawn.x, spawn.y + 0.02, spawn.z);
    this.velocity.set(0, 0, 0);
    this.yaw = spawn.yaw;
    this.pitch = 0;
    this.grounded = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.jumpPressedThisFrame = false;
    this.crouchPressedThisFrame = false;
    this.inputActive = false;
    this.sliding = false;
    this.slideTimer = 0;
    this.slideCooldown = 0;
    this.currentHeight = STAND_HEIGHT;
    this.currentEye = STAND_EYE;
    this.cameraRoll = 0;
    this.shakeIntensity = 0;
    this.fovOverride = null;
    this.sensScale = 1.0;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.dead = false;
    this.deathTime = 0;
    this.deathLanded = false;
    this.deathDrift.set(0, 0, 0);
    this.syncCamera();
  }

  public startDeathFall(
    attackerPos?: THREE.Vector3,
    shotDir?: THREE.Vector3,
    headshot = false
  ): void {
    if (this.dead) return;
    this.dead = true;
    this.deathTime = 0;
    this.deathLanded = false;
    this.deathRollDir = Math.random() < 0.5 ? -1 : 1;
    this.deathStartEye = this.currentEye;
    this.deathStartPitch = this.pitch;
    this.deathStartRoll = this.cameraRoll;
    this.sliding = false;
    this.bobOffset = 0;
    this.fovOverride = 72;
    this.clearInputs();

    // Launch camera along the killing bullet direction so player flies back before collapsing!
    const launchSpeed = headshot ? 9.8 : 7.4;
    if (shotDir && Math.hypot(shotDir.x, shotDir.z) > 0.01) {
      this.deathDrift.set(shotDir.x, 0, shotDir.z).normalize().multiplyScalar(launchSpeed);
    } else if (attackerPos) {
      this.deathDrift
        .set(this.position.x - attackerPos.x, 0, this.position.z - attackerPos.z)
        .normalize()
        .multiplyScalar(launchSpeed);
    } else {
      this.deathDrift.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(launchSpeed * 0.7);
    }
    this.velocity.x = this.deathDrift.x;
    this.velocity.z = this.deathDrift.z;
    // Slight upward pop so the camera arcs naturally across a short distance before landing
    this.velocity.y = headshot ? 5.2 : 4.2;
  }

  public addRecoil(pitchKick: number, yawKick: number): void {
    this.pitch = Math.min(Math.PI / 2 - 0.04, this.pitch + pitchKick);
    this.yaw += yawKick;
  }

  public applyDash(forwardSpeed: number): void {
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.velocity.x = this.forward.x * forwardSpeed;
    this.velocity.z = this.forward.z * forwardSpeed;
    if (this.grounded) this.velocity.y = Math.max(this.velocity.y, 4.2);
  }

  public setFovOverride(fov: number | null): void {
    this.fovOverride = fov;
  }

  public resetCameraFov(): void {
    this.fovOverride = null;
    this.sensScale = 1.0;
    this.cameraRoll = 0;
    this.shakeIntensity = 0;
    if (Math.abs(this.camera.fov - this.baseFov) > 0.01) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public setSpeedMultiplier(mult: number): void {
    this.speedMult = mult;
  }

  public addCameraShake(amount: number): void {
    this.shakeIntensity = Math.min(1.0, this.shakeIntensity + amount);
  }

  public getEyeY(): number {
    return this.position.y + this.currentEye;
  }

  public update(dt: number, active: boolean): PlayerHudState {
    if (this.dead) {
      this.inputActive = false;
      this.updateDeathFall(dt);
      return { moveState: 'idle', speed: 0, grounded: this.grounded, sliding: false };
    }
    this.inputActive = active;
    if (!active) {
      this.jumpPressedThisFrame = false;
      this.jumpBufferTimer = 0;
      this.crouchPressedThisFrame = false;
      const idleTargetFov = this.fovOverride !== null ? this.fovOverride : this.baseFov;
      if (Math.abs(this.camera.fov - idleTargetFov) > 0.01) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, idleTargetFov, 1 - Math.exp(-14 * dt));
        this.camera.updateProjectionMatrix();
      }
      this.syncCamera();
      return { moveState: 'idle', speed: 0, grounded: this.grounded, sliding: false };
    }

    // Read directional input (keyboard + virtual touch joystick)
    let moveForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    let moveRight =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    if (Math.abs(this.touchMoveY) > 0.05) moveForward = this.touchMoveY;
    if (Math.abs(this.touchMoveX) > 0.05) moveRight = this.touchMoveX;

    const wantsSprint =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint;
    const holdingCrouch =
      this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.touchCrouch;

    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.wishDir
      .set(0, 0, 0)
      .addScaledVector(this.forward, moveForward)
      .addScaledVector(this.right, moveRight);
    const hasMoveInput = this.wishDir.lengthSq() > 0;
    if (hasMoveInput) this.wishDir.normalize();

    // Update jump buffer & coyote time
    if (this.jumpPressedThisFrame) {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
      this.jumpPressedThisFrame = false;
    } else if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
    }

    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer -= dt;
    }

    if (this.slideCooldown > 0) this.slideCooldown -= dt;

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // Trigger Rivals-style Slide whenever pressing crouch with any movement input on ground
    // (works sideways with A/D, with any weapon speed multiplier, and with or without Shift!)
    if (
      this.crouchPressedThisFrame &&
      this.grounded &&
      !this.sliding &&
      this.slideCooldown <= 0 &&
      hasMoveInput
    ) {
      this.sliding = true;
      this.slideTimer = SLIDE_DURATION;
      this.slideCooldown = SLIDE_COOLDOWN;
      this.slideDir.copy(this.wishDir);
      this.velocity.x = this.slideDir.x * SLIDE_BOOST_SPEED;
      this.velocity.z = this.slideDir.z * SLIDE_BOOST_SPEED;
    }
    this.crouchPressedThisFrame = false;

    // Horizontal movement
    if (this.sliding) {
      this.slideTimer -= dt;
      // Gentle steering while sliding
      if (hasMoveInput) {
        this.slideDir.lerp(this.wishDir, dt * 1.4).normalize();
      }
      const decay = 1 - Math.min(1, dt * 1.65);
      const slideSpd = Math.max(CROUCH_SPEED, Math.hypot(this.velocity.x, this.velocity.z) * decay);
      this.velocity.x = this.slideDir.x * slideSpd;
      this.velocity.z = this.slideDir.z * slideSpd;

      if (this.slideTimer <= 0 || (!holdingCrouch && this.slideTimer < SLIDE_DURATION * 0.45)) {
        if (!this.hasCeilingObstruction(STAND_HEIGHT)) {
          this.sliding = false;
        }
      }
    } else {
      const targetSpeed =
        (holdingCrouch ? CROUCH_SPEED : wantsSprint ? SPRINT_SPEED : WALK_SPEED) * this.speedMult;

      if (this.grounded) {
        // Apply friction
        const spd = Math.hypot(this.velocity.x, this.velocity.z);
        if (spd > 0.001) {
          const drop = spd * GROUND_FRICTION * dt;
          const next = Math.max(0, spd - drop) / spd;
          this.velocity.x *= next;
          this.velocity.z *= next;
        }
        // Accelerate toward wish direction
        if (hasMoveInput) {
          const targetVx = this.wishDir.x * targetSpeed;
          const targetVz = this.wishDir.z * targetSpeed;
          const blend = 1 - Math.exp(-GROUND_ACCEL * dt * 0.25);
          this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, blend);
          this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, blend);
        }
      } else if (hasMoveInput) {
        // Air control (keeps slide-jump momentum!)
        const currentDot = this.velocity.x * this.wishDir.x + this.velocity.z * this.wishDir.z;
        const maxAirSpeed = Math.max(targetSpeed, horizSpeed);
        if (currentDot < maxAirSpeed) {
          const add = Math.min(maxAirSpeed - currentDot, AIR_ACCEL * dt);
          this.velocity.x += this.wishDir.x * add;
          this.velocity.z += this.wishDir.z * add;
        }
      }
    }

    // Jump (with coyote time + buffer + slide-jump boost)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.velocity.y = JUMP_SPEED;
      if (this.sliding) {
        // Small horizontal boost when jumping out of a slide!
        this.velocity.x *= 1.06;
        this.velocity.z *= 1.06;
        this.sliding = false;
      }
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
    }

    // Gravity
    this.velocity.y -= GRAVITY * dt;

    // Height & eye height smoothing
    const isLow = this.sliding || holdingCrouch || this.hasCeilingObstruction(STAND_HEIGHT);
    const desiredHeight = isLow ? CROUCH_HEIGHT : STAND_HEIGHT;
    const desiredEye = isLow ? CROUCH_EYE : STAND_EYE;
    this.currentHeight = THREE.MathUtils.lerp(this.currentHeight, desiredHeight, 1 - Math.exp(-14 * dt));
    this.currentEye = THREE.MathUtils.lerp(this.currentEye, desiredEye, 1 - Math.exp(-14 * dt));

    // Integrate & resolve collisions (axis-separated for zero snagging)
    this.moveAndCollide(dt);

    // Jump pad check
    for (const pad of this.arena.jumpPads) {
      if (pad.cooldown > 0) continue;
      const dist = Math.hypot(this.position.x - pad.x, this.position.z - pad.z);
      if (dist <= pad.radius && Math.abs(this.position.y - pad.y) <= 1.2) {
        this.velocity.y = pad.boostY;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.sliding = false;
        pad.cooldown = 0.45;
        this.onJumpPad?.();
      }
    }

    // Determine movement state for HUD
    const finalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    let moveState: MoveState = 'idle';
    if (!this.grounded) {
      moveState = 'air';
    } else if (this.sliding) {
      moveState = 'slide';
    } else if (isLow) {
      moveState = 'crouch';
    } else if (finalSpeed > WALK_SPEED + 1.2) {
      moveState = 'sprint';
    } else if (finalSpeed > 0.6) {
      moveState = 'walk';
    }

    // Dynamic FOV + subtle camera roll on strafe/slide + head bob + shake
    const targetFov =
      this.fovOverride !== null
        ? this.fovOverride
        : this.sliding
          ? this.baseFov + 15
          : finalSpeed > WALK_SPEED + 1.2
            ? this.baseFov + 8
            : this.baseFov;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-14 * dt));
    this.camera.updateProjectionMatrix();

    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);
    }

    const targetRoll = this.sliding
      ? -0.055 * (moveRight === 0 ? 1 : moveRight)
      : -moveRight * 0.018;
    this.cameraRoll = THREE.MathUtils.lerp(this.cameraRoll, targetRoll, 1 - Math.exp(-10 * dt));

    if (this.grounded && !this.sliding && finalSpeed > 1.2) {
      const bobRate = finalSpeed > WALK_SPEED + 1.2 ? 12.5 : 8.5;
      this.bobTimer += dt * bobRate;
      this.bobOffset = Math.sin(this.bobTimer) * (finalSpeed > WALK_SPEED + 1.2 ? 0.065 : 0.038);
    } else {
      this.bobOffset = THREE.MathUtils.lerp(this.bobOffset, 0, 1 - Math.exp(-10 * dt));
    }

    this.syncCamera();

    return {
      moveState,
      speed: finalSpeed,
      grounded: this.grounded,
      sliding: this.sliding,
    };
  }

  private moveAndCollide(dt: number): void {
    const feetY = this.position.y;
    const headY = feetY + this.currentHeight;
    // Allow slightly smoother step clearance when climbing flush from a ramp onto a platform
    const onRampNow = this.isOverAnyRamp(this.position.x, this.position.z, feetY);
    const activeStep = onRampNow ? STEP_HEIGHT + 0.28 : STEP_HEIGHT;

    // X axis (boxes + ramp side/back walls!)
    const prevX = this.position.x;
    this.position.x += this.velocity.x * dt;
    for (const box of this.arena.colliders) {
      if (headY <= box.minY + 0.05 || feetY >= box.maxY - activeStep) continue;
      if (
        this.position.z + PLAYER_RADIUS - COLLISION_EPS > box.minZ &&
        this.position.z - PLAYER_RADIUS + COLLISION_EPS < box.maxZ &&
        this.position.x + PLAYER_RADIUS > box.minX &&
        this.position.x - PLAYER_RADIUS < box.maxX
      ) {
        if (prevX + PLAYER_RADIUS <= box.minX + COLLISION_EPS) {
          this.position.x = box.minX - PLAYER_RADIUS - COLLISION_EPS;
        } else if (prevX - PLAYER_RADIUS >= box.maxX - COLLISION_EPS) {
          this.position.x = box.maxX + PLAYER_RADIUS + COLLISION_EPS;
        } else {
          const penLeft = this.position.x + PLAYER_RADIUS - box.minX;
          const penRight = box.maxX - (this.position.x - PLAYER_RADIUS);
          this.position.x =
            penLeft <= penRight
              ? box.minX - PLAYER_RADIUS - COLLISION_EPS
              : box.maxX + PLAYER_RADIUS + COLLISION_EPS;
        }
        this.velocity.x = 0;
      }
    }
    this.resolveRampSideCollision('x', feetY, prevX);

    // Z axis (boxes + ramp side/back walls!)
    const prevZ = this.position.z;
    this.position.z += this.velocity.z * dt;
    for (const box of this.arena.colliders) {
      if (headY <= box.minY + 0.05 || feetY >= box.maxY - activeStep) continue;
      if (
        this.position.x + PLAYER_RADIUS - COLLISION_EPS > box.minX &&
        this.position.x - PLAYER_RADIUS + COLLISION_EPS < box.maxX &&
        this.position.z + PLAYER_RADIUS > box.minZ &&
        this.position.z - PLAYER_RADIUS < box.maxZ
      ) {
        if (prevZ + PLAYER_RADIUS <= box.minZ + COLLISION_EPS) {
          this.position.z = box.minZ - PLAYER_RADIUS - COLLISION_EPS;
        } else if (prevZ - PLAYER_RADIUS >= box.maxZ - COLLISION_EPS) {
          this.position.z = box.maxZ + PLAYER_RADIUS + COLLISION_EPS;
        } else {
          const penNeg = this.position.z + PLAYER_RADIUS - box.minZ;
          const penPos = box.maxZ - (this.position.z - PLAYER_RADIUS);
          this.position.z =
            penNeg <= penPos
              ? box.minZ - PLAYER_RADIUS - COLLISION_EPS
              : box.maxZ + PLAYER_RADIUS + COLLISION_EPS;
        }
        this.velocity.z = 0;
      }
    }
    this.resolveRampSideCollision('z', feetY, prevZ);

    // Vertical movement & ground / ramp resolution
    const prevY = this.position.y;
    this.position.y += this.velocity.y * dt;

    const supportY = this.findSupportHeight(prevY + activeStep);

    // Stick smoothly when descending ramps while grounded (prevents high-speed slide stutter!)
    const snapTolerance = this.grounded ? 0.68 : 0.08;
    if (this.velocity.y <= 0 && this.position.y <= supportY + snapTolerance && prevY >= supportY - activeStep - 0.15) {
      this.position.y = supportY;
      this.velocity.y = 0;
      this.grounded = true;
    } else if (this.position.y < supportY && prevY >= supportY - 0.82) {
      this.position.y = supportY;
      this.velocity.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Ceiling collision
    if (this.velocity.y > 0) {
      const nextHead = this.position.y + this.currentHeight;
      for (const box of this.arena.colliders) {
        if (
          this.position.x + PLAYER_RADIUS - COLLISION_EPS > box.minX &&
          this.position.x - PLAYER_RADIUS + COLLISION_EPS < box.maxX &&
          this.position.z + PLAYER_RADIUS - COLLISION_EPS > box.minZ &&
          this.position.z - PLAYER_RADIUS + COLLISION_EPS < box.maxZ
        ) {
          if (nextHead > box.minY && prevY + this.currentHeight <= box.minY + 0.35) {
            this.position.y = box.minY - this.currentHeight;
            this.velocity.y = 0;
          }
        }
      }
    }

    // Safety floor clamp
    if (this.position.y < 0) {
      this.position.y = 0;
      this.velocity.y = 0;
      this.grounded = true;
    }
  }

  private isOverAnyRamp(x: number, z: number, feetY: number): boolean {
    for (const ramp of this.arena.ramps) {
      const rh = sampleRampHeight(ramp, x, z);
      if (rh !== null && Math.abs(feetY - rh) <= 0.95) {
        return true;
      }
    }
    return false;
  }

  /**
   * Solid horizontal collision against the tall sides/back of ramps so players
   * can never clip sideways or underneath a ramp wedge.
   */
  private resolveRampSideCollision(axis: 'x' | 'z', feetY: number, prevCoord: number): void {
    const pad = PLAYER_RADIUS * 0.72;
    for (const ramp of this.arena.ramps) {
      const padX = axis === 'x' ? pad : pad - COLLISION_EPS;
      const padZ = axis === 'z' ? pad : pad - COLLISION_EPS;
      const inX = this.position.x + padX > ramp.minX && this.position.x - padX < ramp.maxX;
      const inZ = this.position.z + padZ > ramp.minZ && this.position.z - padZ < ramp.maxZ;
      if (!inX || !inZ) continue;

      // Sample ramp height at player's clamped point inside ramp bounds
      const cx = Math.max(ramp.minX, Math.min(ramp.maxX, this.position.x));
      const cz = Math.max(ramp.minZ, Math.min(ramp.maxZ, this.position.z));
      const rh = sampleRampHeight(ramp, cx, cz);
      if (rh === null) continue;

      // Allow smooth walk-up when player's feet are already close to or above the slope surface
      if (feetY >= rh - STEP_HEIGHT) continue;

      if (axis === 'x') {
        if (prevCoord + pad <= ramp.minX + COLLISION_EPS) {
          this.position.x = ramp.minX - pad - COLLISION_EPS;
        } else if (prevCoord - pad >= ramp.maxX - COLLISION_EPS) {
          this.position.x = ramp.maxX + pad + COLLISION_EPS;
        } else {
          const penL = this.position.x + pad - ramp.minX;
          const penR = ramp.maxX - (this.position.x - pad);
          this.position.x = penL <= penR ? ramp.minX - pad - COLLISION_EPS : ramp.maxX + pad + COLLISION_EPS;
        }
        this.velocity.x = 0;
      } else {
        if (prevCoord + pad <= ramp.minZ + COLLISION_EPS) {
          this.position.z = ramp.minZ - pad - COLLISION_EPS;
        } else if (prevCoord - pad >= ramp.maxZ - COLLISION_EPS) {
          this.position.z = ramp.maxZ + pad + COLLISION_EPS;
        } else {
          const penN = this.position.z + pad - ramp.minZ;
          const penP = ramp.maxZ - (this.position.z - pad);
          this.position.z = penN <= penP ? ramp.minZ - pad - COLLISION_EPS : ramp.maxZ + pad + COLLISION_EPS;
        }
        this.velocity.z = 0;
      }
    }
  }

  private findSupportHeight(maxCheckY: number): number {
    let bestY = 0;

    // Box tops
    for (const box of this.arena.colliders) {
      if (box.maxY > maxCheckY) continue;
      if (
        this.position.x + PLAYER_RADIUS * 0.85 > box.minX &&
        this.position.x - PLAYER_RADIUS * 0.85 < box.maxX &&
        this.position.z + PLAYER_RADIUS * 0.85 > box.minZ &&
        this.position.z - PLAYER_RADIUS * 0.85 < box.maxZ
      ) {
        if (box.maxY > bestY) bestY = box.maxY;
      }
    }

    // Ramps (sample center + slight edge footprint so edges never drop off prematurely)
    const offsets: [number, number][] = [
      [0, 0],
      [PLAYER_RADIUS * 0.6, 0],
      [-PLAYER_RADIUS * 0.6, 0],
      [0, PLAYER_RADIUS * 0.6],
      [0, -PLAYER_RADIUS * 0.6],
    ];
    for (const ramp of this.arena.ramps) {
      for (const [ox, oz] of offsets) {
        const rh = sampleRampHeight(ramp, this.position.x + ox, this.position.z + oz);
        if (rh !== null && rh <= maxCheckY && rh > bestY) {
          bestY = rh;
        }
      }
    }

    return bestY;
  }

  private hasCeilingObstruction(testHeight: number): boolean {
    const feetY = this.position.y;
    const headY = feetY + testHeight;
    for (const box of this.arena.colliders) {
      if (
        this.position.x + PLAYER_RADIUS * 0.8 > box.minX &&
        this.position.x - PLAYER_RADIUS * 0.8 < box.maxX &&
        this.position.z + PLAYER_RADIUS * 0.8 > box.minZ &&
        this.position.z - PLAYER_RADIUS * 0.8 < box.maxZ
      ) {
        if (box.minY < headY && box.minY > feetY + 0.5) {
          return true;
        }
      }
    }
    return false;
  }

  private updateDeathFall(dt: number): void {
    this.deathTime += dt;

    // Dramatic flying knockback along killing bullet direction (with wall/ramp collisions!)
    const driftDecay = Math.exp(-3.1 * dt);
    this.velocity.x = this.deathDrift.x;
    this.velocity.z = this.deathDrift.z;
    this.deathDrift.multiplyScalar(driftDecay);
    this.velocity.y -= GRAVITY * 0.85 * dt;
    this.moveAndCollide(dt);

    // Collapse smoothly toward ground (~0.62s) with a realistic bounce/thud on impact
    const fallDuration = 0.62;
    const t = Math.min(1, this.deathTime / fallDuration);
    const easeIn = t * t * (2.4 - 1.4 * t);
    const groundEye = 0.28;

    let bounce = 0;
    if (t >= 1) {
      if (!this.deathLanded) {
        this.deathLanded = true;
        this.shakeIntensity = 0.42;
        this.onDeathLand?.();
      }
      const bt = this.deathTime - fallDuration;
      bounce = Math.sin(Math.min(Math.PI * 2, bt * 15)) * Math.exp(-bt * 7.5) * 0.16;
    }

    this.currentEye = THREE.MathUtils.lerp(this.deathStartEye, groundEye, easeIn) + Math.abs(bounce);

    // Roll sideways onto floor with slight overshoot settle
    const targetRoll = this.deathRollDir * 1.18;
    const rollOvershoot =
      t >= 1
        ? Math.sin((this.deathTime - fallDuration) * 11) *
          Math.exp(-(this.deathTime - fallDuration) * 6.5) *
          0.14 *
          this.deathRollDir
        : 0;
    this.cameraRoll =
      THREE.MathUtils.lerp(this.deathStartRoll, targetRoll, Math.min(1, easeIn * 1.08)) +
      rollOvershoot;

    // Pitch slightly upward so the player sees the sky/opponent from where they landed
    this.pitch = THREE.MathUtils.lerp(this.deathStartPitch, 0.36, Math.min(1, easeIn));

    // Smooth subtle FOV pull-back during knock launch
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, this.fovOverride ?? 72, 1 - Math.exp(-6 * dt));
    this.camera.updateProjectionMatrix();

    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);
    }

    this.syncCamera();
  }

  private syncCamera(): void {
    const sx = (Math.random() - 0.5) * 0.22 * this.shakeIntensity;
    const sy = (Math.random() - 0.5) * 0.22 * this.shakeIntensity;
    this.camera.position.set(
      this.position.x + sx,
      this.position.y + this.currentEye + this.bobOffset + sy,
      this.position.z
    );
    this.euler.set(this.pitch, this.yaw, this.cameraRoll, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);
  }
}
