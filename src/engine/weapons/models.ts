import * as THREE from 'three';
import type { WeaponId } from './config';

export interface WeaponViewRig {
  root: THREE.Group;
  muzzleOffset: THREE.Vector3;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
}

function makeMat(color: number, roughness = 0.34, metalness = 0.55, emissive = 0, emissiveIntensity = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    envMapIntensity: 1.35,
  });
}

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

export function createWeaponViewRig(id: WeaponId): WeaponViewRig {
  const root = new THREE.Group();
  const darkMetal = makeMat(0x1e293b, 0.4, 0.65);
  const midMetal = makeMat(0x475569, 0.38, 0.6);
  const lightMetal = makeMat(0xcbd5e1, 0.25, 0.8);
  const cyanGlow = makeMat(0x22d3ee, 0.2, 0.2, 0x06b6d4, 0.9);
  const yellowAcc = makeMat(0xfbbf24, 0.38, 0.25);
  const orangeWood = makeMat(0xc26d2d, 0.72, 0.05);
  const oliveMat = makeMat(0x3f6212, 0.55, 0.2);
  const redGlow = makeMat(0xef4444, 0.2, 0.2, 0xef4444, 1.3);

  const muzzleOffset = new THREE.Vector3(0, 0.04, -0.55);
  const basePos = new THREE.Vector3(0.28, -0.25, -0.42);
  const baseRot = new THREE.Euler(0, 0, 0);

  if (id === 'rifle') {
    root.add(box(0.08, 0.11, 0.48, darkMetal, 0, 0, -0.05));
    root.add(box(0.084, 0.02, 0.28, cyanGlow, 0, 0.01, -0.08));
    // Handguard + barrel
    root.add(box(0.068, 0.078, 0.24, midMetal, 0, 0.005, -0.35));
    root.add(box(0.026, 0.026, 0.24, lightMetal, 0, 0.018, -0.52));
    // Magazine
    const mag = box(0.045, 0.16, 0.075, darkMetal, 0, -0.1, -0.14);
    mag.rotation.x = 0.2;
    root.add(mag);
    // Stock
    root.add(box(0.065, 0.09, 0.18, darkMetal, 0, -0.02, 0.24));
    // Holographic sight
    root.add(box(0.052, 0.048, 0.07, midMetal, 0, 0.075, -0.02));
    root.add(box(0.012, 0.012, 0.012, redGlow, 0, 0.082, -0.05));
    muzzleOffset.set(0, 0.02, -0.66);
    basePos.set(0.27, -0.24, -0.42);
  } else if (id === 'shotgun') {
    root.add(box(0.092, 0.11, 0.44, darkMetal, 0, 0, -0.04));
    // Heavy barrel + tube
    root.add(box(0.045, 0.045, 0.42, midMetal, 0, 0.032, -0.36));
    root.add(box(0.038, 0.038, 0.36, lightMetal, 0, -0.014, -0.32));
    // Pump grip
    root.add(box(0.074, 0.068, 0.16, orangeWood, 0, -0.028, -0.26));
    // Side shell rack
    root.add(box(0.02, 0.05, 0.13, redGlow, -0.052, 0.01, -0.04));
    // Stock
    const stock = box(0.072, 0.095, 0.2, orangeWood, 0, -0.035, 0.23);
    stock.rotation.x = -0.18;
    root.add(stock);
    muzzleOffset.set(0, 0.032, -0.58);
    basePos.set(0.29, -0.26, -0.4);
  } else if (id === 'sniper') {
    // Sleek chassis
    root.add(box(0.072, 0.1, 0.56, darkMetal, 0, 0, -0.04));
    root.add(box(0.076, 0.025, 0.3, yellowAcc, 0, -0.015, -0.08));
    // Very long barrel
    root.add(box(0.028, 0.028, 0.56, lightMetal, 0, 0.026, -0.54));
    root.add(box(0.046, 0.044, 0.09, darkMetal, 0, 0.026, -0.82)); // muzzle brake
    // Tall scope
    root.add(box(0.028, 0.04, 0.18, midMetal, 0, 0.062, -0.06));
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.32, 20), darkMetal);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.105, -0.08);
    root.add(scope);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.015, 20), cyanGlow);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.105, -0.24);
    root.add(lens);
    // Stock
    root.add(box(0.06, 0.11, 0.24, darkMetal, 0, -0.02, 0.28));
    muzzleOffset.set(0, 0.026, -0.86);
    basePos.set(0.28, -0.25, -0.38);
  } else if (id === 'pistol') {
    // Slide
    root.add(box(0.056, 0.062, 0.28, lightMetal, 0, 0.025, -0.06));
    root.add(box(0.06, 0.012, 0.18, cyanGlow, 0, 0.032, -0.08));
    // Lower frame
    root.add(box(0.05, 0.045, 0.22, darkMetal, 0, -0.015, -0.03));
    // Angled grip
    const grip = box(0.048, 0.14, 0.072, darkMetal, 0, -0.08, 0.06);
    grip.rotation.x = 0.24;
    root.add(grip);
    muzzleOffset.set(0, 0.03, -0.22);
    basePos.set(0.26, -0.22, -0.36);
  } else if (id === 'katana') {
    // Wrapped hilt
    const hilt = box(0.038, 0.038, 0.24, darkMetal, 0, 0, 0.14);
    root.add(hilt);
    // Golden tsuba guard
    root.add(box(0.11, 0.075, 0.022, yellowAcc, 0, 0.01, 0.01));
    // Gleaming curved-feel blade
    root.add(box(0.016, 0.058, 0.78, lightMetal, 0, 0.018, -0.39));
    // Glowing cyan razor edge
    root.add(box(0.02, 0.016, 0.78, cyanGlow, 0, 0.044, -0.39));
    basePos.set(0.34, -0.28, -0.34);
    baseRot.set(0.18, -0.28, -0.35);
    muzzleOffset.set(0, 0.04, -0.75);
  } else {
    // Grenade
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.092, 22, 18), oliveMat);
    body.scale.set(1, 1.15, 1);
    root.add(body);
    root.add(box(0.065, 0.06, 0.065, midMetal, 0, 0.11, 0));
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), redGlow);
    led.position.set(0, 0.145, 0.02);
    root.add(led);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 12, 24), lightMetal);
    ring.position.set(0.045, 0.11, 0);
    root.add(ring);
    basePos.set(0.28, -0.26, -0.36);
    muzzleOffset.set(0, 0, -0.18);
  }

  root.position.copy(basePos);
  root.rotation.copy(baseRot);
  return { root, muzzleOffset, basePos, baseRot };
}
