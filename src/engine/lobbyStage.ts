import * as THREE from 'three';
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
 * PUBG Mobile-style 3D lobby showcase stage:
 * Your operator stands front-and-center on a glowing tactical pedestal holding
 * your selected primary weapon, flanked by up to 2 squad teammates.
 * Rendered ONLY during the lobby menu (hidden in active matches for zero gameplay cost).
 */
export class LobbyStage {
  public readonly group = new THREE.Group();
  private readonly pedestalY = 22;
  private readonly spinGroup = new THREE.Group();
  private readonly hero: LobbyOperator;
  private readonly wingmen: [LobbyOperator, LobbyOperator];
  private readonly outerRing: THREE.Mesh;
  private readonly innerRing: THREE.Mesh;
  private readonly spotLight: THREE.SpotLight;
  private readonly rimGlow: THREE.PointLight;
  private userYaw = 0.22;
  private dragging = false;
  private lastDragX = 0;

  constructor() {
    this.group.position.set(0, this.pedestalY, 0);
    this.group.visible = false;
    this.group.add(this.spinGroup);

    // Tactical brushed-dark hexagonal podium base
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.34,
      metalness: 0.68,
    });
    const topMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.26,
      metalness: 0.58,
    });
    const goldAccent = new THREE.MeshStandardMaterial({
      color: 0xffb300,
      emissive: 0xff9800,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.8,
    });
    const cyanAccent = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00b8d4,
      emissiveIntensity: 1.0,
      roughness: 0.2,
      metalness: 0.6,
    });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 5.1, 0.55, 6), baseMat);
    base.position.y = -0.32;
    base.receiveShadow = true;
    this.spinGroup.add(base);

    const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.85, 4.05, 0.14, 32), topMat);
    deck.position.y = -0.02;
    deck.receiveShadow = true;
    this.spinGroup.add(deck);

    // Sleek illuminated concentric lobby rings (classic competitive showcase look)
    this.outerRing = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.055, 12, 64), goldAccent);
    this.outerRing.rotation.x = Math.PI / 2;
    this.outerRing.position.y = 0.02;
    this.spinGroup.add(this.outerRing);

    this.innerRing = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.04, 12, 48), cyanAccent);
    this.innerRing.rotation.x = Math.PI / 2;
    this.innerRing.position.y = 0.06;
    this.spinGroup.add(this.innerRing);

    // Vertical light-pillar accents flanking the rear of the podium
    for (const sx of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.2, 0.16), baseMat);
      pillar.position.set(sx * 3.55, 2.0, -2.4);
      this.spinGroup.add(pillar);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 3.6, 0.06), sx < 0 ? cyanAccent : goldAccent);
      strip.position.set(sx * 3.55, 2.0, -2.3);
      this.spinGroup.add(strip);
    }

    // Hero character (center-front) + 2 squad wingmen (left & right behind hero)
    this.hero = this.createOperator(0);
    this.hero.group.position.set(0, 0.05, 0.35);
    this.hero.group.scale.setScalar(1.08);
    this.spinGroup.add(this.hero.group);

    const wingLeft = this.createOperator(0);
    wingLeft.group.position.set(-1.85, 0.05, -0.95);
    wingLeft.group.rotation.y = 0.28;
    wingLeft.group.visible = false;
    this.spinGroup.add(wingLeft.group);

    const wingRight = this.createOperator(0);
    wingRight.group.position.set(1.85, 0.05, -0.95);
    wingRight.group.rotation.y = -0.28;
    wingRight.group.visible = false;
    this.spinGroup.add(wingRight.group);
    this.wingmen = [wingLeft, wingRight];

    // Dramatic hero key spotlight + cool cyan rim backlight
    this.spotLight = new THREE.SpotLight(0xfffbeb, 14, 24, Math.PI / 4, 0.45, 1.2);
    this.spotLight.position.set(3.5, 8.2, 6.2);
    this.spotLight.target = this.hero.group;
    this.group.add(this.spotLight);

    this.rimGlow = new THREE.PointLight(0x00e5ff, 6.5, 12, 1.5);
    this.rimGlow.position.set(-2.5, 3.2, -3.0);
    this.group.add(this.rimGlow);
  }

  private createOperator(team: 0 | 1): LobbyOperator {
    const g = new THREE.Group();
    const isBlue = team === 0;
    const mk = (c: number, r = 0.42, m = 0.28, e = 0, ei = 0) =>
      new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, emissive: e, emissiveIntensity: ei });

    const torsoMat = mk(0x1e293b, 0.45, 0.35);
    const plateMat = mk(isBlue ? 0x0ea5e9 : 0xf43f5e, 0.32, 0.38);
    const helmetMat = mk(isBlue ? 0x0284c7 : 0xe11d48, 0.28, 0.42);
    const armMat = mk(isBlue ? 0x0369a1 : 0xbe123c, 0.38, 0.3);
    const coreMat = mk(isBlue ? 0xbae6fd : 0xfecdd3, 0.2, 0.2, isBlue ? 0x00e5ff : 0xf43f5e, 1.25);
    const visorMat = mk(0x0f172a, 0.12, 0.85, isBlue ? 0x00e5ff : 0xf43f5e, 0.85);
    const legMat = mk(0x334155, 0.5, 0.24);
    const skinMat = mk(0xfef3c7, 0.58, 0.04);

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

    const gunColorMat = mk(0x0f172a, 0.3, 0.75);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.74), gunColorMat);
    gunGroup.add(body);

    const barrelMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 0.48),
      mk(0xcbd5e1, 0.22, 0.85)
    );
    barrelMesh.position.set(0, 0.04, 0.54);
    gunGroup.add(barrelMesh);

    const scopeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.04, 0.28, 16),
      mk(0x334155, 0.28, 0.7)
    );
    scopeMesh.rotation.x = Math.PI / 2;
    scopeMesh.position.set(0, 0.14, -0.02);
    gunGroup.add(scopeMesh);

    const accent = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.05, 0.32),
      mk(0x00e5ff, 0.2, 0.2, 0x00e5ff, 1.1)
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
    this.rimGlow.color.setHex(myTeam === 0 ? 0x00e5ff : 0xf43f5e);

    // Update hero showcase weapon silhouette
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

    // Show up to 2 teammates flanking behind the player like a PUBG Mobile squad lineup!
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

    // Frame operator heroically in the center with clean space around the screen edges for UI
    camera.position.set(0, this.pedestalY + 2.15 + Math.sin(elapsed * 0.9) * 0.04, 6.45);
    camera.lookAt(0, this.pedestalY + 1.28, 0);
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat?.dispose();
      }
    });
  }
}
