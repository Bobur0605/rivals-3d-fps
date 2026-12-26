import * as THREE from 'three';
import { sampleRampHeight } from './arena';
import type { BoxCollider, RampSurface, SurfaceMaterial } from './types';

export interface RayHit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  material: SurfaceMaterial;
}

/**
 * Exact Ray vs Axis-Aligned Bounding Box (slab method).
 * Returns distance >= 0 or null if no hit within maxDist.
 */
export function raycastBox(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  box: BoxCollider
): RayHit | null {
  let tMin = 0;
  let tMax = maxDist;
  const hitNormal = new THREE.Vector3();

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < box.minX || origin.x > box.maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (box.minX - origin.x) * inv;
    let t2 = (box.maxX - origin.x) * inv;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNormal.set(n, 0, 0);
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < box.minY || origin.y > box.maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (box.minY - origin.y) * inv;
    let t2 = (box.maxY - origin.y) * inv;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNormal.set(0, n, 0);
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < box.minZ || origin.z > box.maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (box.minZ - origin.z) * inv;
    let t2 = (box.maxZ - origin.z) * inv;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNormal.set(0, 0, n);
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin <= 0 || tMin > maxDist) return null;

  return {
    distance: tMin,
    point: origin.clone().addScaledVector(dir, tMin),
    normal: hitNormal,
    material: box.material ?? 'concrete',
  };
}

/**
 * Möller–Trumbore ray-triangle intersection.
 */
function raycastTriangle(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  maxDist: number
): RayHit | null {
  const EPS = 1e-7;
  const edge1 = new THREE.Vector3().subVectors(b, a);
  const edge2 = new THREE.Vector3().subVectors(c, a);
  const h = new THREE.Vector3().crossVectors(dir, edge2);
  const det = edge1.dot(h);
  if (Math.abs(det) < EPS) return null;

  const invDet = 1 / det;
  const s = new THREE.Vector3().subVectors(origin, a);
  const u = invDet * s.dot(h);
  if (u < 0 || u > 1) return null;

  const q = new THREE.Vector3().crossVectors(s, edge1);
  const v = invDet * dir.dot(q);
  if (v < 0 || u + v > 1) return null;

  const t = invDet * edge2.dot(q);
  if (t <= EPS || t > maxDist) return null;

  const normal = new THREE.Vector3().crossVectors(edge1, edge2).normalize();
  if (normal.dot(dir) > 0) normal.negate();

  return {
    distance: t,
    point: origin.clone().addScaledVector(dir, t),
    normal,
    material: 'concrete',
  };
}

function raycastRamp(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  ramp: RampSurface,
  maxDist: number
): RayHit | null {
  const h = (x: number, z: number) => sampleRampHeight(ramp, x, z) ?? ramp.lowY;
  const p00t = new THREE.Vector3(ramp.minX, h(ramp.minX, ramp.minZ), ramp.minZ);
  const p10t = new THREE.Vector3(ramp.maxX, h(ramp.maxX, ramp.minZ), ramp.minZ);
  const p11t = new THREE.Vector3(ramp.maxX, h(ramp.maxX, ramp.maxZ), ramp.maxZ);
  const p01t = new THREE.Vector3(ramp.minX, h(ramp.minX, ramp.maxZ), ramp.maxZ);

  let best = raycastTriangle(origin, dir, p00t, p01t, p11t, maxDist);
  const second = raycastTriangle(origin, dir, p00t, p11t, p10t, best ? best.distance : maxDist);
  if (second && (!best || second.distance < best.distance)) best = second;

  // Back wall check so shots can't pass under the tall end of a ramp
  const p00b = new THREE.Vector3(ramp.minX, ramp.lowY, ramp.minZ);
  const p10b = new THREE.Vector3(ramp.maxX, ramp.lowY, ramp.minZ);
  const p11b = new THREE.Vector3(ramp.maxX, ramp.lowY, ramp.maxZ);
  const p01b = new THREE.Vector3(ramp.minX, ramp.lowY, ramp.maxZ);

  const checkWall = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    const limit = best ? best.distance : maxDist;
    const t1 = raycastTriangle(origin, dir, a, b, c, limit);
    if (t1 && (!best || t1.distance < best.distance)) best = t1;
    const t2 = raycastTriangle(origin, dir, a, c, d, best ? best.distance : maxDist);
    if (t2 && (!best || t2.distance < best.distance)) best = t2;
  };

  const checkTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    const t = raycastTriangle(origin, dir, a, b, c, best ? best.distance : maxDist);
    if (t && (!best || t.distance < best.distance)) best = t;
  };

  if (ramp.axis === 'z') {
    if (ramp.direction === -1) {
      // High at minZ, low at maxZ: back wall + 2 side triangles
      checkWall(p00b, p10b, p10t, p00t);
      checkTri(p00b, p01b, p00t);
      checkTri(p10b, p11b, p10t);
    } else {
      // High at maxZ, low at minZ
      checkWall(p11b, p01b, p01t, p11t);
      checkTri(p01b, p00b, p01t);
      checkTri(p11b, p10b, p11t);
    }
  } else if (ramp.direction === 1) {
    // High at maxX, low at minX
    checkWall(p10b, p11b, p11t, p10t);
    checkTri(p10b, p00b, p10t);
    checkTri(p11b, p01b, p11t);
  } else {
    // High at minX, low at maxX
    checkWall(p01b, p00b, p00t, p01t);
    checkTri(p00b, p10b, p00t);
    checkTri(p01b, p11b, p01t);
  }

  if (best) {
    best.material = ramp.material ?? 'metal';
  }
  return best;
}

/**
 * Raycast against the arena floor (y = 0), all boxes, and all ramps.
 */
export function raycastWorld(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  colliders: BoxCollider[],
  ramps: RampSurface[],
  floorMaterial: SurfaceMaterial = 'concrete'
): RayHit | null {
  let closest: RayHit | null = null;

  // Floor plane y = 0
  if (dir.y < -1e-6 && origin.y > 0) {
    const t = -origin.y / dir.y;
    if (t > 0 && t <= maxDist) {
      closest = {
        distance: t,
        point: origin.clone().addScaledVector(dir, t),
        normal: new THREE.Vector3(0, 1, 0),
        material: floorMaterial,
      };
    }
  }

  for (const box of colliders) {
    const limit = closest ? closest.distance : maxDist;
    const hit = raycastBox(origin, dir, limit, box);
    if (hit && (!closest || hit.distance < closest.distance)) {
      closest = hit;
    }
  }

  for (const ramp of ramps) {
    const limit = closest ? closest.distance : maxDist;
    const hit = raycastRamp(origin, dir, ramp, limit);
    if (hit && (!closest || hit.distance < closest.distance)) {
      closest = hit;
    }
  }

  return closest;
}

export function hasLineOfSight(
  from: THREE.Vector3,
  to: THREE.Vector3,
  colliders: BoxCollider[],
  ramps: RampSurface[]
): boolean {
  const diff = new THREE.Vector3().subVectors(to, from);
  const dist = diff.length();
  if (dist < 0.05) return true;
  diff.divideScalar(dist);
  const hit = raycastWorld(from, diff, dist - 0.15, colliders, ramps);
  return hit === null;
}
