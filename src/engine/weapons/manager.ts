import * as THREE from 'three';
import type { SoundEngine } from '../audio';
import { raycastWorld, type RayHit } from '../collision';
import type { EffectsManager } from '../effects';
import type { PlayerController } from '../player';
import type { ArenaData } from '../types';
import { WEAPON_ORDER, WEAPONS, type WeaponDef, type WeaponId } from './config';
import { createWeaponViewRig, type WeaponViewRig } from './models';

export interface CombatTarget {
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
  fuse: number;
  ledMat: THREE.MeshStandardMaterial;
  remote: boolean;
}

export interface DamageEvent {
  amount: number;
  headshot: boolean;
  worldPos: THREE.Vector3;
  killed: boolean;
  weaponName: string;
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

export class WeaponManager {
  public activeId: WeaponId = 'rifle';
  public loadout: WeaponId[] = [...WEAPON_ORDER];
  public shotsFired = 0;
  public shotsHit = 0;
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

  private firingHeld = false;
  private fireJustPressed = false;
  private swayTime = 0;

  private grenades: ThrownGrenade[] = [];

  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private arena: ArenaData;
  private readonly effects: EffectsManager;
  private readonly audio: SoundEngine;
  private readonly player: PlayerController;
  private bot: CombatTarget;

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
    this.bot = bot;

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
    this.setScoped(false);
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
    this.bot = target;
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
        this.handleSecondaryAction();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        this.firingHeld = false;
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

  public triggerSecondary(): void {
    this.handleSecondaryAction();
  }

  public clearInput(): void {
    this.firingHeld = false;
    this.fireJustPressed = false;
    this.setScoped(false);
  }

  public setViewVisible(visible: boolean): void {
    this.viewRoot.visible = visible;
    if (!visible) {
      this.muzzleFlash.visible = false;
      this.setScoped(false);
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
    this.setScoped(false);
    this.player.setSpeedMultiplier(WEAPONS[id].moveSpeedMult);
    if (!silent) this.audio.playSwitch();
  }

  public adsSensMult = 0.42;

  private setScoped(val: boolean): void {
    this.scoped = val && WEAPONS[this.activeId].adsFov !== undefined;
    this.player.setFovOverride(this.scoped ? WEAPONS[this.activeId].adsFov! : null);
    this.player.sensScale = this.scoped ? this.adsSensMult : 1.0;
    this.rigs[this.activeId].root.visible = !this.scoped;
  }

  private handleSecondaryAction(): void {
    const def = WEAPONS[this.activeId];
    if (def.id === 'sniper' && !this.reloading) {
      this.setScoped(!this.scoped);
      this.audio.playSwitch();
    } else if (def.id === 'katana' && this.dashCooldown <= 0) {
      this.dashCooldown = KATANA_DASH_COOLDOWN;
      this.player.applyDash(25.5);
      this.audio.playKatanaDash();
      this.performMelee(true);
    }
  }

  public tryReload(): void {
    const def = WEAPONS[this.activeId];
    if (def.kind !== 'hitscan' || this.reloading) return;
    const st = this.ammo[this.activeId];
    if (st.mag >= def.magSize || st.reserve <= 0) return;
    this.reloading = true;
    this.reloadTimer = def.reloadTime;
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

    // Update grenades even during brief round-end so explosions finish nicely
    this.updateGrenades(dt);

    const def = WEAPONS[this.activeId];
    const st = this.ammo[this.activeId];

    if (active) {
      // Reload completion
      if (this.reloading) {
        this.reloadTimer -= dt;
        if (this.reloadTimer <= 0) {
          const needed = def.magSize - st.mag;
          const take = Math.min(needed, st.reserve);
          st.mag += take;
          st.reserve -= take;
          this.reloading = false;
        }
      }

      // Firing
      const wantsFire = def.auto ? this.firingHeld : this.fireJustPressed;
      if (wantsFire && this.fireCooldown <= 0 && !this.reloading) {
        this.fireActiveWeapon();
      }
      this.fireJustPressed = false;
    } else {
      this.fireJustPressed = false;
    }

    // Animate view-model rig (sway, recoil, reload dip, equip lift, katana swing)
    this.switchAnim = Math.max(0, this.switchAnim - dt * 5.2);
    this.recoilKick = Math.max(0, this.recoilKick - dt * 6.5);
    if (this.slashAnim > 0) this.slashAnim = Math.max(0, this.slashAnim - dt * 5.5);

    this.swayTime += dt * (playerSpeed > 1.2 ? 9.5 : 1.6);
    const swayAmp = playerSpeed > 1.2 ? 0.014 : 0.004;

    const rig = this.rigs[this.activeId];
    const reloadDip = this.reloading ? Math.sin(Math.min(1, 1 - this.reloadTimer / def.reloadTime) * Math.PI) * 0.28 : 0;
    const switchDip = this.switchAnim * 0.34;
    const slashProgress = this.slashAnim > 0 ? Math.sin((1 - this.slashAnim) * Math.PI) : 0;

    rig.root.position.set(
      rig.basePos.x + Math.cos(this.swayTime) * swayAmp - slashProgress * 0.26,
      rig.basePos.y + Math.abs(Math.sin(this.swayTime)) * swayAmp * 0.8 - reloadDip - switchDip,
      rig.basePos.z + this.recoilKick * 0.14 - slashProgress * 0.18
    );

    rig.root.rotation.set(
      rig.baseRot.x + this.recoilKick * 0.22 - reloadDip * 1.15 - slashProgress * 0.5,
      rig.baseRot.y + slashProgress * 0.95,
      rig.baseRot.z + (this.reloading ? -0.4 : 0) + slashProgress * 1.25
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

    let totalDamage = 0;
    let anyHeadshot = false;
    let anyKilled = false;
    const hitPoint = new THREE.Vector3();

    for (let i = 0; i < def.pellets; i++) {
      const dir = baseDir.clone();
      dir.x += (Math.random() - 0.5) * 2 * spread;
      dir.y += (Math.random() - 0.5) * 2 * spread;
      dir.z += (Math.random() - 0.5) * 2 * spread;
      dir.normalize();

      const worldHit = raycastWorld(camOrigin, dir, def.range, this.arena.colliders, this.arena.ramps);
      const maxBotDist = worldHit ? worldHit.distance : def.range;
      const botHit = this.bot.raycast(camOrigin, dir, maxBotDist);

      const tracerEnd = botHit
        ? botHit.hit.point
        : worldHit
          ? worldHit.point
          : camOrigin.clone().addScaledVector(dir, def.range);

      const tracerStart = this.scoped ? camOrigin.clone().addScaledVector(dir, 1.1).add(new THREE.Vector3(0, -0.08, 0)) : muzzleWorld;
      const tracerThickness = def.id === 'sniper' ? 0.055 : 0.028;
      const tracerLife = def.id === 'sniper' ? 0.22 : 0.08;
      this.effects.spawnTracer(tracerStart, tracerEnd, def.tracerColor, tracerThickness, tracerLife);
      this.onLocalShot?.(tracerStart, tracerEnd, def.tracerColor, tracerThickness, tracerLife, def.id);

      if (botHit) {
        const dmg = Math.round(def.damage * (botHit.headshot ? def.headshotMultiplier : 1));
        const kb = dir.clone().multiplyScalar(def.id === 'shotgun' ? 2.4 : def.id === 'sniper' ? 4.2 : 0.9);
        const killed = this.bot.takeDamage(dmg, kb);
        totalDamage += dmg;
        if (botHit.headshot) anyHeadshot = true;
        if (killed) anyKilled = true;
        hitPoint.copy(botHit.hit.point);
        this.effects.spawnSparks(botHit.hit.point, botHit.hit.normal, botHit.headshot ? 0xfacc15 : 0xf87171, 4, 6);
      } else if (worldHit) {
        this.effects.spawnSparks(worldHit.point, worldHit.normal, 0xfde68a, def.id === 'shotgun' ? 2 : 5, 6);
      }
    }

    if (totalDamage > 0) {
      this.shotsHit += 1;
      this.audio.playHitmarker(anyHeadshot);
      this.onDamageBot?.({
        amount: totalDamage,
        headshot: anyHeadshot,
        worldPos: hitPoint,
        killed: anyKilled,
        weaponName: def.shortName,
      });
    }

    // Auto-reload when mag runs empty
    if (st.mag === 0 && st.reserve > 0) {
      this.tryReload();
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
    const toBot = this.bot.getBodyCenter().sub(camOrigin);
    const dist = toBot.length();

    if (this.bot.alive && dist <= reach) {
      const angleDot = forward.dot(toBot.clone().normalize());
      if (angleDot > 0.48 || dist < 1.8) {
        const isHead = forward.y > 0.08 && dist < reach;
        const dmg = Math.round(dmgBase * (isHead ? 1.35 : 1));
        const killed = this.bot.takeDamage(dmg, forward.clone().multiplyScalar(8));
        this.audio.playHitmarker(isHead);
        const hitPos = this.bot.getBodyCenter();
        this.effects.spawnSparks(hitPos, forward.clone().negate(), 0x22d3ee, 10, 9);
        this.onDamageBot?.({
          amount: dmg,
          headshot: isHead,
          worldPos: hitPos,
          killed,
          weaponName: isDash ? 'KATANA DASH' : 'KATANA',
        });
      }
    }
  }

  private createGrenadeEntity(pos: THREE.Vector3, vel: THREE.Vector3, remote: boolean): void {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 10),
      new THREE.MeshStandardMaterial({ color: remote ? 0x7f1d1d : 0x3f6212, roughness: 0.5, metalness: 0.25 })
    );
    mesh.add(body);
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), ledMat);
    led.position.set(0, 0.2, 0);
    mesh.add(led);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.grenades.push({ mesh, pos, vel, fuse: 1.8, ledMat, remote });
  }

  private throwGrenade(): void {
    this.audio.playGrenadeThrow();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const pos = this.camera.position.clone().addScaledVector(forward, 0.85);
    const vel = forward.multiplyScalar(22).add(new THREE.Vector3(0, 6.2, 0));
    this.createGrenadeEntity(pos, vel, false);
    this.onLocalGrenadeThrow?.(pos, vel);
  }

  private updateGrenades(dt: number): void {
    const RADIUS = 0.2;
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;

      // Gravity & motion
      g.vel.y -= 26 * dt;
      const step = g.vel.clone().multiplyScalar(dt);
      const stepDist = step.length();
      if (stepDist > 1e-4) {
        const dir = step.clone().divideScalar(stepDist);
        const hit = raycastWorld(g.pos, dir, stepDist + RADIUS, this.arena.colliders, this.arena.ramps);
        if (hit) {
          g.pos.copy(hit.point).addScaledVector(hit.normal, RADIUS + 0.01);
          const vn = g.vel.dot(hit.normal);
          g.vel.addScaledVector(hit.normal, -1.55 * vn);
          g.vel.multiplyScalar(0.76);
          if (Math.abs(vn) > 2.2) this.audio.playGrenadeBounce();
        } else {
          g.pos.add(step);
        }
      }

      // Flash warning LED faster near detonation
      const blinkFreq = g.fuse < 0.6 ? 28 : 10;
      g.ledMat.emissiveIntensity = Math.sin(g.fuse * blinkFreq) > 0 ? 2.4 : 0.2;

      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += dt * 7;
      g.mesh.rotation.z += dt * 5;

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

    // Damage bot
    if (this.bot.alive) {
      const botPos = this.bot.getBodyCenter();
      const d = botPos.distanceTo(center);
      if (d <= blastRadius) {
        const falloff = 1 - d / blastRadius;
        const dmg = Math.max(18, Math.round(WEAPONS.grenade.damage * falloff));
        const kb = botPos.clone().sub(center).normalize().multiplyScalar(14 * falloff);
        kb.y += 6 * falloff;
        const killed = this.bot.takeDamage(dmg, kb);
        this.audio.playHitmarker(false);
        this.onDamageBot?.({
          amount: dmg,
          headshot: false,
          worldPos: botPos,
          killed,
          weaponName: 'GRENADE',
        });
      }
    }

    // Reduced self-damage so grenade plays stay fun
    if (playerDist <= blastRadius * 0.85) {
      const falloff = 1 - playerDist / (blastRadius * 0.85);
      const selfDmg = Math.round(WEAPONS.grenade.damage * 0.3 * falloff);
      if (selfDmg > 0) this.onSelfDamage?.(selfDmg);
    }
  }
}
