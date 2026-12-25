export type GyroMode = 'off' | 'ads' | 'always';

type DeviceOrientationPermissionCtor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

function wrapDeltaDeg(curr: number, prev: number): number {
  let d = curr - prev;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function softDeadzone(v: number, dz: number): number {
  const av = Math.abs(v);
  if (av <= dz) return 0;
  return Math.sign(v) * (av - dz);
}

/**
 * Clean landscape-aware DeviceOrientation gyroscope aim helper.
 * Accumulates sensor deltas and drains them smoothly per render frame
 * so 50-60Hz sensors look silky smooth on 90-144Hz smartphone displays.
 */
export class GyroController {
  public mode: GyroMode = 'off';
  public sensitivity = 1.0;

  private active = false;
  private hasBaseline = false;
  private lastAlpha = 0;
  private lastBeta = 0;
  private lastGamma = 0;
  private pendingX = 0;
  private pendingY = 0;
  private listener: ((e: DeviceOrientationEvent) => void) | null = null;
  private readonly onLook: (dx: number, dy: number) => void;
  private readonly shouldApply: () => boolean;

  constructor(onLook: (dx: number, dy: number) => void, shouldApply: () => boolean) {
    this.onLook = onLook;
    this.shouldApply = shouldApply;
  }

  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  public async ensurePermission(): Promise<'granted' | 'denied' | 'unsupported'> {
    if (!this.isSupported()) return 'unsupported';
    const ctor = window.DeviceOrientationEvent as DeviceOrientationPermissionCtor;
    if (typeof ctor.requestPermission === 'function') {
      try {
        const res = await ctor.requestPermission();
        return res === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'denied';
      }
    }
    return 'granted';
  }

  public start(): void {
    if (this.active || !this.isSupported()) return;
    this.active = true;
    this.hasBaseline = false;
    this.pendingX = 0;
    this.pendingY = 0;

    this.listener = (e: DeviceOrientationEvent) => {
      if (this.mode === 'off') {
        this.hasBaseline = false;
        this.pendingX = 0;
        this.pendingY = 0;
        return;
      }
      if (e.alpha === null || e.beta === null || e.gamma === null) return;

      if (!this.hasBaseline) {
        this.lastAlpha = e.alpha;
        this.lastBeta = e.beta;
        this.lastGamma = e.gamma;
        this.hasBaseline = true;
        return;
      }

      const dAlpha = wrapDeltaDeg(e.alpha, this.lastAlpha);
      const dBeta = wrapDeltaDeg(e.beta, this.lastBeta);
      const dGamma = wrapDeltaDeg(e.gamma, this.lastGamma);
      this.lastAlpha = e.alpha;
      this.lastBeta = e.beta;
      this.lastGamma = e.gamma;

      if (!this.shouldApply()) {
        this.pendingX = 0;
        this.pendingY = 0;
        return;
      }
      // Ignore gimbal wrap / sensor wake spikes
      if (Math.abs(dAlpha) > 35 || Math.abs(dBeta) > 35 || Math.abs(dGamma) > 35) return;

      // Determine current screen rotation (0, 90, 180, 270)
      const angle =
        typeof screen !== 'undefined' && screen.orientation
          ? screen.orientation.angle
          : typeof (window as unknown as { orientation?: number }).orientation === 'number'
            ? (window as unknown as { orientation: number }).orientation
            : 0;
      const normAngle = ((angle % 360) + 360) % 360;

      let yawDeg = -dAlpha;
      let pitchDeg = dBeta;
      if (normAngle === 90) {
        // Landscape-left (top of phone on left)
        yawDeg = -dAlpha;
        pitchDeg = dGamma;
      } else if (normAngle === 270) {
        // Landscape-right (top of phone on right)
        yawDeg = -dAlpha;
        pitchDeg = -dGamma;
      } else if (normAngle === 180) {
        yawDeg = -dAlpha;
        pitchDeg = -dBeta;
      }

      // Soft micro-jitter deadzone avoids stair-stepping during slow aim tracking
      const dz = 0.02;
      yawDeg = softDeadzone(yawDeg, dz);
      pitchDeg = softDeadzone(pitchDeg, dz);
      if (yawDeg === 0 && pitchDeg === 0) return;

      // Accumulate virtual mouse-delta units scaled by gyro sensitivity for rAF smoothing
      const scale = 6.2 * this.sensitivity;
      this.pendingX += yawDeg * scale;
      this.pendingY += pitchDeg * scale;
    };

    window.addEventListener('deviceorientation', this.listener, { passive: true });
  }

  /**
   * Call once per animation frame before player.update() to emit smooth,
   * frame-rate-independent gyro camera rotation with zero total angle drift.
   */
  public update(dt: number): void {
    if (!this.active || this.mode === 'off' || !this.shouldApply()) {
      this.pendingX = 0;
      this.pendingY = 0;
      return;
    }
    if (Math.abs(this.pendingX) < 1e-4 && Math.abs(this.pendingY) < 1e-4) {
      this.pendingX = 0;
      this.pendingY = 0;
      return;
    }
    const blend = 1 - Math.exp(-Math.min(dt, 0.05) * 28);
    const stepX = this.pendingX * blend;
    const stepY = this.pendingY * blend;
    this.pendingX -= stepX;
    this.pendingY -= stepY;
    this.onLook(stepX, stepY);
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.hasBaseline = false;
    this.pendingX = 0;
    this.pendingY = 0;
    if (this.listener) {
      window.removeEventListener('deviceorientation', this.listener);
      this.listener = null;
    }
  }

  public dispose(): void {
    this.stop();
  }
}
