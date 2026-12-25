import * as THREE from 'three';

interface Tracer {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface Spark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ExplosionRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

export class EffectsManager {
  private readonly scene: THREE.Scene;
  private tracers: Tracer[] = [];
  private sparks: Spark[] = [];
  private rings: ExplosionRing[] = [];
  private readonly sparkGeom = new THREE.BoxGeometry(0.11, 0.11, 0.11);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3, color: number, thickness = 0.035, life = 0.09): void {
    const dir = new THREE.Vector3().subVectors(end, start);
    const length = dir.length();
    if (length < 0.1) return;

    const geom = new THREE.CylinderGeometry(thickness * 0.45, thickness, length, 5);
    geom.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life, maxLife: life });
  }

  public spawnSparks(point: THREE.Vector3, normal: THREE.Vector3, color: number, count = 6, speed = 7.5): void {
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeom, mat.clone());
      mesh.position.copy(point);
      const vel = normal
        .clone()
        .multiplyScalar(speed * (0.4 + Math.random() * 0.6))
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * speed * 1.1,
            Math.random() * speed * 0.65,
            (Math.random() - 0.5) * speed * 1.1
          )
        );
      this.scene.add(mesh);
      const life = 0.22 + Math.random() * 0.22;
      this.sparks.push({ mesh, vel, life, maxLife: life });
    }
  }

  public spawnExplosion(center: THREE.Vector3, radius: number): void {
    // Fireball sphere
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 14),
      new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.92 })
    );
    ball.position.copy(center);
    this.scene.add(ball);
    this.rings.push({ mesh: ball, life: 0.36, maxLife: 0.36, maxScale: radius * 0.68 });

    // Outer white/yellow flash
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(1, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 })
    );
    flash.position.copy(center);
    this.scene.add(flash);
    this.rings.push({ mesh: flash, life: 0.18, maxLife: 0.18, maxScale: radius * 0.85 });

    // Ground shockwave ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 1.0, 32),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, Math.max(0.08, center.y * 0.2), center.z);
    this.scene.add(ring);
    this.rings.push({ mesh: ring, life: 0.44, maxLife: 0.44, maxScale: radius * 1.15 });

    // Debris sparks
    this.spawnSparks(center, new THREE.Vector3(0, 1, 0), 0xf97316, 18, 14);
    this.spawnSparks(center, new THREE.Vector3(0, 1, 0), 0x1e293b, 10, 11);
  }

  public update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.mesh.material as THREE.MeshBasicMaterial).opacity = (t.life / t.maxLife) * 0.9;
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.sparks.splice(i, 1);
      } else {
        s.vel.y -= 20 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        const scale = Math.max(0.1, s.life / s.maxLife);
        s.mesh.scale.setScalar(scale);
        s.mesh.rotation.x += dt * 10;
        s.mesh.rotation.y += dt * 8;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
      } else {
        const p = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(0.35 + p * r.maxScale);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.88;
      }
    }
  }

  public clear(): void {
    for (const t of this.tracers) {
      this.scene.remove(t.mesh);
      t.mesh.geometry.dispose();
      (t.mesh.material as THREE.Material).dispose();
    }
    this.tracers = [];

    for (const s of this.sparks) {
      this.scene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    }
    this.sparks = [];

    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings = [];
  }
}
