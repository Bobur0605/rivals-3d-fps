import * as THREE from 'three';
import type { SoundEngine } from '../audio';
import { raycastWorld, type RayHit } from '../collision';
import type { EffectsManager } from '../effects';
import type { PlayerController } from '../player';
import type { ArenaData } from '../types';
import { WEAPON_ORDER, WEAPONS, type WeaponDef, type WeaponId } from './config';
import { createWeaponViewRig, type WeaponViewRig } from './models';

export interface CombatTarget {
  slot?: number;
  alive: boolean;
  getBodyCenter: () => THREE.Vector3;
  raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => { hit: RayHit; headshot: boolean } | null;
  takeDamage: (amount: number, knockback?: THREE.Vector3) => boolean;
}

interface AmmoState {
  mag: number;
  reserve: number;
}

interface ThrownGrenade {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  fuse: number;
  grounded: boolean;
  bounces: number;
  ledMat: THREE.MeshStandardMaterial;
  remote: boolean;
}

export interface DamageEvent {
  amount: number;
  headshot: boolean;
  worldPos: THREE.Vector3;
  killed: boolean;
  weaponName: string;
  targetSlot?: number;
}

export interface WeaponHudState {
  activeId: WeaponId;
  activeDef: WeaponDef;
  mag: number;
  reserve: number;
  reloading: boolean;
  reloadProgress: number;
  scoped: boolean;
  dashCooldownRatio: number; // 0 = ready, 1 = just used
  ammoById: Record<WeaponId, AmmoState>;
}

const KATANA_DASH_COOLDOWN = 2.4;
const SCOPE_HOLD_THRESHOLD_MS = 220;

export class WeaponManager {
  public activeId: WeaponId = 'rifle';
  public loadout: WeaponId[] = [...WEAPON_ORDER];
  public infiniteAmmo = false;
  public shotsFired = 0;
  public shotsHit = 0;
  private grenadeRegenTimer = 0;
  private readonly viewRoot = new THREE.Group();
  private readonly rigs: Record<WeaponId, WeaponViewRig>;
  private readonly muzzleFlash: THREE.Mesh;
  private muzzleFlashTimer = 0;

  private ammo: Record<WeaponId, AmmoState>;
  private fireCooldown = 0;
  private reloading = false;
  private reloadTimer = 0;
  private switchAnim = 0; // 0 = ready, 1 = lowered
  private recoilKick = 0;
  private slashAnim = 0; // >0 during katana swing
  private dashCooldown = 0;
  private scoped = false;
  private scopeBtnHeld = false;
  private scopePressStartMs = 0;
  private scopeOpenedOnPress = false;
  private resumeScopeAfterReload = false;
  private resumeScopeAfterBolt = false;
  private boltUnscopeDelay = 0;

  private firingHeld = false;
  private fireJustPressed = false;
  private combatActive = false;
  private swayTime = 0;

  private grenades: ThrownGrenade[] = [];

  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private arena: ArenaData;
  private readonly effects: EffectsManager;
  private readonly audio: SoundEngine;
  private readonly player: PlayerController;
  private targets: CombatTarget[];

  public onDamageBot?: (evt: DamageEvent) => void;
  public onSelfDamage?: (amount: number) => void;
  public onExplosionShake?: (intensity: number) => void;
  public onLocalShot?: (from: THREE.Vector3, to: THREE.Vector3, color: number, thickness: number, life: number, weapon: WeaponId) => void;
  public onLocalGrenadeThrow?: (pos: THREE.Vector3, vel: THREE.Vector3) => void;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    arena: ArenaData,
    effects: EffectsManager,
    audio: SoundEngine,
    player: PlayerController,
    bot: CombatTarget
  ) {
    this.scene = scene;
    this.camera = camera;
    this.arena = arena;
    this.effects = effects;
    this.audio = audio;
    this.player = player;
    this.targets = [bot];

    this.camera.add(this.viewRoot);

    // Build all 6 weapon view-models once
    this.rigs = {} as Record<WeaponId, WeaponViewRig>;
    for (const id of WEAPON_ORDER) {
      const rig = createWeaponViewRig(id);
      rig.root.visible = id === this.activeId;
      this.viewRoot.add(rig.root);
      this.rigs[id] = rig;
    }

    // Shared muzzle flash star
    const flashGeom = new THREE.OctahedronGeometry(0.11, 0);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
    });
    this.muzzleFlash = new THREE.Mesh(flashGeom, flashMat);
    this.muzzleFlash.visible = false;
    this.viewRoot.add(this.muzzleFlash);

    this.ammo = this.createFullAmmo();
  }

  private createFullAmmo(): Record<WeaponId, AmmoState> {
    const out = {} as Record<WeaponId, AmmoState>;
    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id];
      out[id] = { mag: def.magSize, reserve: def.reserveAmmo };
    }
    return out;
  }

  public resetForRound(): void {
    this.ammo = this.createFullAmmo();
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.dashCooldown = 0;
    this.grenadeRegenTimer = 0;
    this.firingHeld = false;
    this.fireJustPressed = false;
    this.combatActive = false;
    this.resetScopeState();
    this.clearGrenades();
    this.switchWeapon(this.loadout[0] ?? 'rifle', true);
  }

  public setLoadout(ids: WeaponId[]): void {
    this.loadout = ids.length > 0 ? [...ids] : [...WEAPON_ORDER];
    if (!this.loadout.includes(this.activeId)) {
      this.switchWeapon(this.loadout[0], true);
    }
  }

  public getGrenadePositions(): THREE.Vector3[] {
    return this.grenades.map((g) => g.pos);
  }

  public setTarget(target: CombatTarget): void {
    this.targets = [target];
  }

  public setTargets(targets: CombatTarget[]): void {
    this.targets = targets;
  }

  public setArena(arena: ArenaData): void {
    this.arena = arena;
  }

  public spawnRemoteGrenade(posArr: [number, number, number], velArr: [number, number, number]): void {
    const pos = new THREE.Vector3(posArr[0], posArr[1], posArr[2]);
    const vel = new THREE.Vector3(velArr[0], velArr[1], velArr[2]);
    this.createGrenadeEntity(pos, vel, true);
  }

  public resetMatchStats(): void {
    this.shotsFired = 0;
    this.shotsHit = 0;
  }

  public clearGrenades(): void {
    for (const g of this.grenades) {
      this.scene.remove(g.mesh);
    }
    this.grenades = [];
  }

  public attachInput(): () => void {
    const onMouseDown = (e: MouseEvent) => {
      if (document.pointerLockElement === null) return;
      if (e.button === 0) {
        this.firingHeld = true;
        this.fireJustPressed = true;
      } else if (e.button === 2) {
        this.handleSecondaryDown();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        this.firingHeld = false;
      } else if (e.button === 2) {
        this.handleSecondaryUp();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (document.pointerLockElement === null) return;
      const list = this.loadout;
      const idx = Math.max(0, list.indexOf(this.activeId));
      const nextIdx = (idx + (e.deltaY > 0 ? 1 : -1) + list.length) % list.length;
      this.switchWeapon(list[nextIdx]);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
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
      if (e.code.startsWith('Digit')) {
        const slot = Number(e.code.slice(5));
        if (slot >= 1 && slot <= this.loadout.length) {
          this.switchWeapon(this.loadout[slot - 1]);
        }
      } else if (e.code === 'KeyR') {
        this.tryReload();
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('contextmenu', onContextMenu);

    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('contextmenu', onContextMenu);
    };
  }

  public setTouchFire(held: boolean): void {
    this.firingHeld = held;
  }

  public triggerFireTap(): void {
    this.fireJustPressed = true;
  }

  public triggerSecondaryDown(): void {
    this.handleSecondaryDown();
  }

  public triggerSecondaryUp(): void {
    this.handleSecondaryUp();
  }

  public clearInput(): void {
    this.firingHeld = false;
    this.fireJustPressed = false;
    this.combatActive = false;
    this.resetScopeState();
  }

  public setViewVisible(visible: boolean): void {
    this.viewRoot.visible = visible;
    if (!visible) {
      this.muzzleFlash.visible = false;
      this.resetScopeState();
    }
  }

  public switchWeapon(id: WeaponId, silent = false): void {
    if (id === this.activeId && !silent) return;
    this.rigs[this.activeId].root.visible = false;
    this.activeId = id;
    this.rigs[this.activeId].root.visible = true;
    this.reloading = false;
    this.reloadTimer = 0;
    this.switchAnim = silent ? 0 : 1;
    this.resetScopeState();
    this.player.setSpeedMultiplier(WEAPONS[id].moveSpeedMult);
    if (!silent) this.audio.playSwitch();
  }

  public adsSensMult = 0.8;

  public isScoped(): boolean {
    return this.scoped;
  }

  public setAdsSensMult(mult: number): void {
    this.adsSensMult = mult;
    if (this.scoped) {
      this.player.sensScale = this.computeScopedSensScale();
    }
  }

  public refreshScopedSensitivity(): void {
    if (this.scoped) {
      this.player.sensScale = this.computeScopedSensScale();
    }
  }

  private computeScopedSensScale(): number {
    const adsFov = WEAPONS[this.activeId].adsFov;
    if (adsFov === undefined) return 1.0;
    // True FOV-compensated sniper scope sensitivity:
    // 1.00 (100%) matches hipfire screen-space speed; 0.80 (80%, default) is 20% slower than normal.
    const baseHalfRad = THREE.MathUtils.degToRad(Math.max(40, this.player.baseFov) * 0.5);
    const adsHalfRad = THREE.MathUtils.degToRad(Math.max(5, adsFov) * 0.5);
    const fovZoomRatio = Math.tan(adsHalfRad) / Math.tan(baseHalfRad);
    return fovZoomRatio * this.adsSensMult;
  }

  private resetScopeState(): void {
    this.scopeBtnHeld = false;
    this.scopeOpenedOnPress = false;
    this.resumeScopeAfterReload = false;
    this.resumeScopeAfterBolt = false;
    this.boltUnscopeDelay = 0;
    this.setScoped(false);
  }

  private setScoped(val: boolean): void {
    this.scoped = val && WEAPONS[this.activeId].adsFov !== undefined;
    this.player.setFovOverride(this.scoped ? WEAPONS[this.activeId].adsFov! : null);
    this.player.sensScale = this.scoped ? this.computeScopedSensScale() : 1.0;
    this.rigs[this.activeId].root.visible = !this.scoped;
  }

  /**
   * Hybrid Tap-to-Toggle + Hold-to-ADS secondary button handler:
   * - Quick tap (< 220ms): toggles Sniper scope ON / OFF
   * - Press & hold (>= 220ms): stays scoped while held, exits immediately on release!
   */
  private handleSecondaryDown(): void {
    if (!this.combatActive) return;
    const def = WEAPONS[this.activeId];
    if (def.id === 'sniper') {
      this.scopeBtnHeld = true;
      this.scopePressStartMs = performance.now();

      // If currently reloading or cycling bolt while unscoped, allow toggling queued auto-rescope
      if (this.reloading || (this.resumeScopeAfterBolt && !this.scoped)) {
        if (this.resumeScopeAfterReload || this.resumeScopeAfterBolt) {
          this.resumeScopeAfterReload = false;
          this.resumeScopeAfterBolt = false;
          this.boltUnscopeDelay = 0;
          this.scopeOpenedOnPress = false;
        } else {
          if (this.reloading) this.resumeScopeAfterReload = true;
          else this.resumeScopeAfterBolt = true;
          this.scopeOpenedOnPress = true;
        }
        return;
      }

      if (!this.scoped) {
        this.setScoped(true);
        this.scopeOpenedOnPress = true;
        this.audio.playSwitch();
      } else {
        this.resumeScopeAfterReload = false;
        this.resumeScopeAfterBolt = false;
        this.boltUnscopeDelay = 0;
        this.setScoped(false);
        this.scopeOpenedOnPress = false;
        this.audio.playSwitch();
      }
    } else if (def.id === 'katana' && this.dashCooldown <= 0) {
      this.dashCooldown = KATANA_DASH_COOLDOWN;
      this.player.applyDash(25.5);
      this.audio.playKatanaDash();
      this.performMelee(true);
    }
  }

  private handleSecondaryUp(): void {
    if (!this.scopeBtnHeld) return;
    this.scopeBtnHeld = false;
    const heldMs = performance.now() - this.scopePressStartMs;
    const wasHoldToAds = this.scopeOpenedOnPress && heldMs >= SCOPE_HOLD_THRESHOLD_MS;
    this.scopeOpenedOnPress = false;

    if (wasHoldToAds) {
      this.resumeScopeAfterReload = false;
      this.resumeScopeAfterBolt = false;
      this.boltUnscopeDelay = 0;
      if (this.scoped) {
        this.setScoped(false);
        this.audio.playSwitch();
      }
    }
  }

  public tryReload(forceRememberScope = false): void {
    if (!this.combatActive && !forceRememberScope) return;
    const def = WEAPONS[this.activeId];
    if (def.kind !== 'hitscan' || this.reloading) return;
    const st = this.ammo[this.activeId];
    if (st.mag >= def.magSize || (!this.infiniteAmmo && st.reserve <= 0)) return;

    const shouldResumeScope =
      def.id === 'sniper' &&
      (forceRememberScope || this.scoped || this.resumeScopeAfterBolt || this.boltUnscopeDelay > 0);
    this.reloading = true;
    this.reloadTimer = def.reloadTime;
    this.resumeScopeAfterReload = shouldResumeScope;
    this.resumeScopeAfterBolt = false;
    this.boltUnscopeDelay = 0;
    this.setScoped(false);
    this.audio.playReload();
  }

  public update(dt: number, active: boolean, playerSpeed: number): WeaponHudState {
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.dashCooldown > 0) this.dashCooldown -= dt;
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) this.muzzleFlash.visible = false;
    }

    // In Training mode, grenades smoothly replenish after throwing so you can practice lineups endlessly
    if (this.infiniteAmmo) {
      const gState = this.ammo.grenade;
      const gMax = WEAPONS.grenade.magSize;
      if (gState.mag < gMax) {
        this.grenadeRegenTimer += dt;
        if (this.grenadeRegenTimer >= 1.8) {
          this.grenadeRegenTimer = 0;
          gState.mag = gMax;
        }
      } else {
        this.grenadeRegenTimer = 0;
      }
    }

    // Update grenades even during brief round-end so explosions finish nicely
    this.updateGrenades(dt);

    const def = WEAPONS[this.activeId];
    const st = this.ammo[this.activeId];
    this.combatActive = active;

    if (active) {
      // Sniper post-shot bolt-action cycle: unscope briefly while chambering, then snap right back!
      if (this.boltUnscopeDelay > 0) {
        this.boltUnscopeDelay -= dt;
        if (this.boltUnscopeDelay <= 0 && !this.reloading && this.activeId === 'sniper' && this.resumeScopeAfterBolt) {
          this.setScoped(false);
        }
      }

      // Reload completion -> auto re-enter scope if player fired/reloaded while scoped!
      if (this.reloading) {
        this.reloadTimer -= dt;
        if (this.reloadTimer <= 0) {
          if (this.infiniteAmmo) {
            st.mag = def.magSize;
            st.reserve = def.reserveAmmo;
          } else {
            const needed = def.magSize - st.mag;
            const take = Math.min(needed, st.reserve);
            st.mag += take;
            st.reserve -= take;
          }
          this.reloading = false;
          if (this.resumeScopeAfterReload && this.activeId === 'sniper') {
            this.resumeScopeAfterReload = false;
            this.resumeScopeAfterBolt = false;
            this.setScoped(true);
            this.audio.playSwitch();
          }
        }
      } else if (this.resumeScopeAfterBolt && this.fireCooldown <= 0 && this.activeId === 'sniper') {
        this.resumeScopeAfterBolt = false;
        this.boltUnscopeDelay = 0;
        this.setScoped(true);
        this.audio.playSwitch();
      }

      // Firing
      const wantsFire = def.auto ? this.firingHeld : this.fireJustPressed;
      if (wantsFire && this.fireCooldown <= 0 && !this.reloading) {
        this.fireActiveWeapon();
      }
      this.fireJustPressed = false;
    } else {
      this.fireJustPressed = false;
      if (
        this.scoped ||
        this.scopeBtnHeld ||
        this.resumeScopeAfterReload ||
        this.resumeScopeAfterBolt ||
        this.boltUnscopeDelay > 0
      ) {
        this.resetScopeState();
      }
    }

    // Animate view-model rig (sway, recoil, reload dip, sniper bolt-cycle tilt, equip lift, katana swing)
    this.switchAnim = Math.max(0, this.switchAnim - dt * 5.2);
    this.recoilKick = Math.max(0, this.recoilKick - dt * 6.5);
    if (this.slashAnim > 0) this.slashAnim = Math.max(0, this.slashAnim - dt * 5.5);

    this.swayTime += dt * (playerSpeed > 1.2 ? 9.5 : 1.6);
    const swayAmp = playerSpeed > 1.2 ? 0.014 : 0.004;

    const rig = this.rigs[this.activeId];
    const reloadDip = this.reloading ? Math.sin(Math.min(1, 1 - this.reloadTimer / def.reloadTime) * Math.PI) * 0.28 : 0;
    const sniperCooldownTotal = 1 / WEAPONS.sniper.fireRate;
    const boltCycle =
      def.id === 'sniper' && !this.reloading && !this.scoped && this.fireCooldown > 0
        ? Math.sin(Math.min(1, 1 - this.fireCooldown / sniperCooldownTotal) * Math.PI)
        : 0;
    const switchDip = this.switchAnim * 0.34;
    const slashProgress = this.slashAnim > 0 ? Math.sin((1 - this.slashAnim) * Math.PI) : 0;

    rig.root.position.set(
      rig.basePos.x + Math.cos(this.swayTime) * swayAmp - slashProgress * 0.26 - boltCycle * 0.05,
      rig.basePos.y + Math.abs(Math.sin(this.swayTime)) * swayAmp * 0.8 - reloadDip - switchDip - boltCycle * 0.06,
      rig.basePos.z + this.recoilKick * 0.14 - slashProgress * 0.18 + boltCycle * 0.06
    );

    rig.root.rotation.set(
      rig.baseRot.x + this.recoilKick * 0.22 - reloadDip * 1.15 - slashProgress * 0.5 + boltCycle * 0.16,
      rig.baseRot.y + slashProgress * 0.95 + boltCycle * 0.18,
      rig.baseRot.z + (this.reloading ? -0.4 : 0) + slashProgress * 1.25 - boltCycle * 0.34
    );

    return {
      activeId: this.activeId,
      activeDef: def,
      mag: st.mag,
      reserve: st.reserve,
      reloading: this.reloading,
      reloadProgress: this.reloading && def.reloadTime > 0 ? 1 - this.reloadTimer / def.reloadTime : 0,
      scoped: this.scoped,
      dashCooldownRatio: Math.max(0, Math.min(1, this.dashCooldown / KATANA_DASH_COOLDOWN)),
      ammoById: this.ammo,
    };
  }

  private fireActiveWeapon(): void {
    const def = WEAPONS[this.activeId];
    const st = this.ammo[this.activeId];

    if (def.kind === 'melee') {
      this.fireCooldown = 1 / def.fireRate;
      this.performMelee(false);
      return;
    }

    if (def.kind === 'grenade') {
      if (st.mag <= 0) return;
      st.mag -= 1;
      this.fireCooldown = 1 / def.fireRate;
      this.throwGrenade();
      return;
    }

    // Hitscan guns
    if (st.mag <= 0) {
      this.tryReload();
      return;
    }

    st.mag -= 1;
    this.shotsFired += 1;
    this.fireCooldown = 1 / def.fireRate;
    this.recoilKick = def.id === 'sniper' || def.id === 'shotgun' ? 1.0 : 0.45;
    this.player.addRecoil(def.recoilPitch, (Math.random() - 0.5) * 2 * def.recoilYaw);

    // Sounds
    if (def.id === 'rifle') this.audio.playRifle();
    else if (def.id === 'shotgun') this.audio.playShotgun();
    else if (def.id === 'sniper') this.audio.playSniper();
    else this.audio.playPistol();

    // Compute world muzzle start for crisp tracers
    this.camera.updateMatrixWorld(true);
    const rig = this.rigs[this.activeId];
    const muzzleWorld = rig.muzzleOffset.clone();
    rig.root.localToWorld(muzzleWorld);

    if (!this.scoped) {
      const localFlash = rig.muzzleOffset.clone();
      rig.root.localToWorld(localFlash);
      this.viewRoot.worldToLocal(localFlash);
      this.muzzleFlash.position.copy(localFlash);
      this.muzzleFlash.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.muzzleFlash.scale.setScalar(def.id === 'shotgun' ? 1.45 : def.id === 'sniper' ? 1.25 : 0.85);
      this.muzzleFlash.visible = true;
      this.muzzleFlashTimer = 0.045;
    }

    const camOrigin = this.camera.position.clone();
    const baseDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const spread = this.scoped && def.adsSpread !== undefined ? def.adsSpread : def.spread;

    const hitSummary = new Map<CombatTarget, { amount: number; headshot: boolean; killed: boolean; worldPos: THREE.Vector3 }>();

    for (let i = 0; i < def.pellets; i++) {
      const dir = baseDir.clone();
      dir.x += (Math.random() - 0.5) * 2 * spread;
      dir.y += (Math.random() - 0.5) * 2 * spread;
      dir.z += (Math.random() - 0.5) * 2 * spread;
      dir.normalize();

      const worldHit = raycastWorld(
        camOrigin,
        dir,
        def.range,
        this.arena.colliders,
        this.arena.ramps,
        this.arena.floorMaterial
      );
      let bestDist = worldHit ? worldHit.distance : def.range;
      let hitTarget: CombatTarget | null = null;
      let bestHit: { hit: RayHit; headshot: boolean } | null = null;

      for (const t of this.targets) {
        if (!t.alive) continue;
        const res = t.raycast(camOrigin, dir, bestDist);
        if (res && res.hit.distance <= bestDist) {
          bestDist = res.hit.distance;
          bestHit = res;
          hitTarget = t;
        }
      }

      const tracerEnd = bestHit
        ? bestHit.hit.point
        : worldHit
          ? worldHit.point
          : camOrigin.clone().addScaledVector(dir, def.range);

      const tracerStart = this.scoped
        ? camOrigin.clone().addScaledVector(dir, 1.1).add(new THREE.Vector3(0, -0.08, 0))
        : muzzleWorld;
      const tracerThickness = def.id === 'sniper' ? 0.055 : 0.028;
      const tracerLife = def.id === 'sniper' ? 0.22 : 0.08;

      const worldImpact = !bestHit && worldHit ? worldHit : null;
      const playImpactSfx = i === 0 || (def.id === 'shotgun' && i === 3);
      const impactIntensity = def.id === 'sniper' ? 1.3 : def.id === 'shotgun' ? 0.62 : 1.0;

      this.effects.spawnTracer(tracerStart, tracerEnd, def.tracerColor, tracerThickness, tracerLife, {
        weapon: def.id,
        muzzlePuff: i === 0,
        onArrive: worldImpact
          ? () => {
              this.effects.spawnSurfaceImpact(
                worldImpact.point,
                worldImpact.normal,
                worldImpact.material,
                dir,
                impactIntensity
              );
              if (playImpactSfx) {
                this.audio.playSurfaceImpact(worldImpact.material, camOrigin.distanceTo(worldImpact.point));
              }
            }
          : undefined,
      });
      this.onLocalShot?.(tracerStart, tracerEnd, def.tracerColor, tracerThickness, tracerLife, def.id);

      if (bestHit && hitTarget) {
        const dmg = Math.round(def.damage * (bestHit.headshot ? def.headshotMultiplier : 1));
        const kb = dir.clone().multiplyScalar(def.id === 'shotgun' ? 2.4 : def.id === 'sniper' ? 4.2 : 0.9);
        const killed = hitTarget.takeDamage(dmg, kb);
        const prev = hitSummary.get(hitTarget);
        if (prev) {
          prev.amount += dmg;
          prev.headshot = prev.headshot || bestHit.headshot;
          prev.killed = prev.killed || killed;
          prev.worldPos.copy(bestHit.hit.point);
        } else {
          hitSummary.set(hitTarget, {
            amount: dmg,
            headshot: bestHit.headshot,
            killed,
            worldPos: bestHit.hit.point.clone(),
          });
        }
        this.effects.spawnSparks(bestHit.hit.point, bestHit.hit.normal, bestHit.headshot ? 0xfacc15 : 0xf87171, 5, 6.8);
      }
    }

    if (hitSummary.size > 0) {
      this.shotsHit += 1;
      let anyHs = false;
      for (const s of hitSummary.values()) if (s.headshot) anyHs = true;
      this.audio.playHitmarker(anyHs);
      for (const [target, s] of hitSummary.entries()) {
        this.onDamageBot?.({
          amount: s.amount,
          headshot: s.headshot,
          worldPos: s.worldPos,
          killed: s.killed,
          weaponName: def.shortName,
          targetSlot: target.slot,
        });
      }
    }

    const wasScopedSniper = def.id === 'sniper' && this.scoped;

    // Auto-reload when mag runs empty (remembering Sniper scope state so it returns after reload!)
    if (st.mag === 0 && (this.infiniteAmmo || st.reserve > 0)) {
      this.tryReload(wasScopedSniper);
    } else if (wasScopedSniper) {
      // Unscope briefly after a short impact follow-through while cycling the bolt, then auto-rescope!
      this.boltUnscopeDelay = 0.14;
      this.resumeScopeAfterBolt = true;
    }
  }

  private performMelee(isDash: boolean): void {
    const def = WEAPONS.katana;
    this.slashAnim = 1;
    this.recoilKick = 0.25;
    if (!isDash) this.audio.playKatanaSwing();

    const reach = isDash ? def.range + 1.8 : def.range;
    const dmgBase = isDash ? 75 : def.damage;

    const camOrigin = this.camera.position.clone();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    let bestTarget: CombatTarget | null = null;
    let bestDist = reach + 0.01;
    for (const t of this.targets) {
      if (!t.alive) continue;
      const toT = t.getBodyCenter().sub(camOrigin);
      const dist = toT.length();
      if (dist <= reach && dist < bestDist) {
        const angleDot = forward.dot(toT.clone().normalize());
        if (angleDot > 0.48 || dist < 1.8) {
          bestDist = dist;
          bestTarget = t;
        }
      }
    }

    if (bestTarget) {
      const isHead = forward.y > -0.06 && bestDist < reach;
      const dmg = Math.round(dmgBase * (isHead ? 1.35 : 1));
      const killed = bestTarget.takeDamage(dmg, forward.clone().multiplyScalar(8));
      this.audio.playHitmarker(isHead);
      const hitPos = bestTarget.getBodyCenter();
      this.effects.spawnSparks(hitPos, forward.clone().negate(), 0x22d3ee, 10, 9);
      this.onDamageBot?.({
        amount: dmg,
        headshot: isHead,
        worldPos: hitPos,
        killed,
        weaponName: isDash ? 'KATANA DASH' : 'KATANA',
        targetSlot: bestTarget.slot,
      });
    }
  }

  private createGrenadeEntity(pos: THREE.Vector3, vel: THREE.Vector3, remote: boolean): void {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 16, 12),
      new THREE.MeshStandardMaterial({ color: remote ? 0x7f1d1d : 0x3f6212, roughness: 0.45, metalness: 0.35 })
    );
    body.scale.set(0.92, 1.12, 0.92);
    mesh.add(body);
    // Metal top fuse collar so spin/tumble reads clearly in mid-air & on bounce
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.075, 0.08, 12),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.32, metalness: 0.78 })
    );
    collar.position.set(0, 0.19, 0);
    mesh.add(collar);
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), ledMat);
    led.position.set(0, 0.25, 0);
    mesh.add(led);
    mesh.position.copy(pos);
    this.scene.add(mesh);

    // CS2-style initial forward tumble perpendicular to throw velocity
    const horiz = new THREE.Vector3(vel.x, 0, vel.z);
    const spinAxis =
      horiz.lengthSq() > 0.1
        ? new THREE.Vector3(0, 1, 0).cross(horiz.normalize())
        : new THREE.Vector3(1, 0, 0);
    const angVel = spinAxis.multiplyScalar(11.5).add(new THREE.Vector3(0, (Math.random() - 0.5) * 4.5, 0));

    this.grenades.push({
      mesh,
      pos,
      vel,
      angVel,
      fuse: 1.75,
      grounded: false,
      bounces: 0,
      ledMat,
      remote,
    });
  }

  private throwGrenade(): void {
    this.audio.playGrenadeThrow();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    // Crisp upward release loft for long tactical arcs (CS2 overhead throw feel)
    const throwDir = forward.clone().add(new THREE.Vector3(0, 0.25, 0)).normalize();
    // Release slightly from the player's right hand
    const pos = this.camera.position
      .clone()
      .addScaledVector(forward, 0.68)
      .addScaledVector(right, 0.16)
      .add(new THREE.Vector3(0, -0.1, 0));

    // Inherit player movement momentum (run-throw, jump-throw, strafe curve like CS2!)
    const pVel = this.player.velocity;
    const vel = throwDir.multiplyScalar(28.5);
    vel.x += pVel.x * 0.72;
    vel.y += Math.max(-2.5, Math.min(8.5, pVel.y * 0.42));
    vel.z += pVel.z * 0.72;

    this.createGrenadeEntity(pos, vel, false);
    this.onLocalGrenadeThrow?.(pos, vel);
  }

  private updateGrenades(dt: number): void {
    const RADIUS = 0.2;
    const GRAVITY = 29.5;
    const AIR_DRAG = Math.exp(-0.12 * dt);
    const WALL_RESTITUTION = 0.46;
    const FLOOR_RESTITUTION = 0.42;
    const WALL_FRICTION = 0.78;
    const FLOOR_FRICTION = 0.62;
    const ROLL_DRAG = Math.exp(-7.5 * dt);

    const step = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const vnVec = new THREE.Vector3();
    const vtVec = new THREE.Vector3();
    const bounceSpin = new THREE.Vector3();
    const spinQuat = new THREE.Quaternion();
    const spinAxis = new THREE.Vector3();
    const downDir = new THREE.Vector3(0, -1, 0);

    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;

      if (!g.grounded) {
        g.vel.y -= GRAVITY * dt;
        g.vel.multiplyScalar(AIR_DRAG);
      } else {
        // Sharp CS2 rolling deceleration on floor so grenade settles cleanly instead of sliding
        g.vel.x *= ROLL_DRAG;
        g.vel.z *= ROLL_DRAG;
        g.vel.y = 0;
        if (Math.hypot(g.vel.x, g.vel.z) < 0.16) {
          g.vel.set(0, 0, 0);
          g.angVel.set(0, 0, 0);
        } else {
          // Verify flat ground still exists underneath (e.g. rolling off a ledge or ramp!)
          const downHit = raycastWorld(
            g.pos,
            downDir,
            RADIUS + 0.12,
            this.arena.colliders,
            this.arena.ramps
          );
          if (!downHit && g.pos.y > RADIUS + 0.08) {
            g.grounded = false;
          }
        }
      }

      // Multi-bounce substep (up to 3 crisp bank-shots per frame like CS2 Source 2 physics)
      let remaining = dt;
      for (let sub = 0; sub < 3 && remaining > 1e-4; sub++) {
        step.copy(g.vel).multiplyScalar(remaining);
        const stepDist = step.length();
        if (stepDist < 1e-5) break;

        dir.copy(step).divideScalar(stepDist);
        const hit = raycastWorld(g.pos, dir, stepDist + RADIUS, this.arena.colliders, this.arena.ramps);
        if (!hit) {
          g.pos.add(step);
          break;
        }

        // Advance to contact point minus surface offset
        const travel = Math.max(0, hit.distance - RADIUS);
        const frac = Math.min(1, travel / (stepDist + 1e-6));
        g.pos.copy(hit.point).addScaledVector(hit.normal, RADIUS + 0.008);
        remaining *= Math.max(0, 1 - frac);

        const n = hit.normal;
        const vn = g.vel.dot(n);
        if (vn >= 0) continue;

        const isFloor = n.y > 0.65;
        const isFlatFloor = n.y > 0.92;
        vnVec.copy(n).multiplyScalar(vn);
        vtVec.copy(g.vel).sub(vnVec);

        const restitution = isFloor ? FLOOR_RESTITUTION : WALL_RESTITUTION;
        const friction = isFloor ? FLOOR_FRICTION : WALL_FRICTION;

        const nextVn = -vn * restitution;
        vtVec.multiplyScalar(friction);

        if (isFlatFloor && nextVn < 1.15) {
          g.vel.copy(vtVec);
          g.vel.y = 0;
          g.grounded = true;
        } else {
          g.vel.copy(vtVec).addScaledVector(n, nextVn);
          g.grounded = false;
        }

        // Bounce-driven spin kick (angular impulse from tangential slide against surface normal)
        bounceSpin.crossVectors(n, vtVec).multiplyScalar(2.4);
        g.angVel.lerp(bounceSpin, 0.72);
        g.bounces += 1;

        const impactSpeed = Math.abs(vn);
        if (impactSpeed > 1.35) {
          this.audio.playGrenadeBounce(Math.min(1, impactSpeed / 12));
        }
      }

      // Safety clamp so grenades never tunnel below the floor plane
      if (g.pos.y < RADIUS) {
        g.pos.y = RADIUS;
        if (g.vel.y < -1.15) {
          const impact = Math.abs(g.vel.y);
          g.vel.y = impact * FLOOR_RESTITUTION;
          g.vel.x *= FLOOR_FRICTION;
          g.vel.z *= FLOOR_FRICTION;
          this.audio.playGrenadeBounce(Math.min(1, impact / 12));
        } else {
          g.vel.y = 0;
          g.grounded = true;
        }
      }

      // Physical angular tumble rotation (naturally slows to stop when settled)
      const spinMag = g.angVel.length();
      if (spinMag > 0.08) {
        spinAxis.copy(g.angVel).divideScalar(spinMag);
        spinQuat.setFromAxisAngle(spinAxis, spinMag * dt);
        g.mesh.quaternion.premultiply(spinQuat);
        if (g.grounded) {
          g.angVel.multiplyScalar(ROLL_DRAG);
        } else {
          g.angVel.multiplyScalar(Math.exp(-0.65 * dt));
        }
      }

      // Flash warning LED faster near detonation
      const blinkFreq = g.fuse < 0.55 ? 30 : 11;
      g.ledMat.emissiveIntensity = Math.sin(g.fuse * blinkFreq) > 0 ? 2.6 : 0.15;

      g.mesh.position.copy(g.pos);

      if (g.fuse <= 0) {
        this.detonateGrenade(g.pos, g.remote);
        this.scene.remove(g.mesh);
        this.grenades.splice(i, 1);
      }
    }
  }

  private detonateGrenade(center: THREE.Vector3, remote: boolean): void {
    const blastRadius = WEAPONS.grenade.range;
    this.audio.playExplosion();
    this.effects.spawnExplosion(center, blastRadius);

    // Explosion screen shake based on distance to player
    const playerDist = this.player.position.distanceTo(center);
    if (playerDist < blastRadius * 2.2) {
      const shake = Math.max(0.15, (1 - playerDist / (blastRadius * 2.2)) * 0.75);
      this.onExplosionShake?.(shake);
    }

    // Visual-only for opponent grenades (damage is reported by thrower's client to server)
    if (remote) return;

    // Damage all alive opponents within blast radius
    let anyHit = false;
    for (const target of this.targets) {
      if (!target.alive) continue;
      const targetPos = target.getBodyCenter();
      const d = targetPos.distanceTo(center);
      if (d <= blastRadius) {
        const falloff = 1 - d / blastRadius;
        const dmg = Math.max(18, Math.round(WEAPONS.grenade.damage * falloff));
        const kb = targetPos.clone().sub(center).normalize().multiplyScalar(14 * falloff);
        kb.y += 6 * falloff;
        const killed = target.takeDamage(dmg, kb);
        anyHit = true;
        this.onDamageBot?.({
          amount: dmg,
          headshot: false,
          worldPos: targetPos,
          killed,
          weaponName: 'GRENADE',
          targetSlot: target.slot,
        });
      }
    }
    if (anyHit) this.audio.playHitmarker(false);

    // Reduced self-damage so grenade plays stay fun
    if (playerDist <= blastRadius * 0.85) {
      const falloff = 1 - playerDist / (blastRadius * 0.85);
      const selfDmg = Math.round(WEAPONS.grenade.damage * 0.3 * falloff);
      if (selfDmg > 0) this.onSelfDamage?.(selfDmg);
    }
  }
}
