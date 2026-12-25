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

/**
 * Clean landscape-aware DeviceOrientation gyroscope aim helper.
 * Supports Android Chrome directly and iOS 13+ permission prompts.
 */
export class GyroController {
  public mode: GyroMode = 'off';
  public sensitivity = 1.0;

  private active = false;
  private hasBaseline = false;
  private lastAlpha = 0;
  private lastBeta = 0;
  private lastGamma = 0;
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

    this.listener = (e: DeviceOrientationEvent) => {
      if (this.mode === 'off') {
        this.hasBaseline = false;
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

      if (!this.shouldApply()) return;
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
        // Landscape-left (top of phone on left) — inverted vertical converted
        yawDeg = -dAlpha;
        pitchDeg = dGamma;
      } else if (normAngle === 270) {
        // Landscape-right (top of phone on right) — inverted vertical converted
        yawDeg = -dAlpha;
        pitchDeg = -dGamma;
      } else if (normAngle === 180) {
        yawDeg = -dAlpha;
        pitchDeg = -dBeta;
      }

      // Subtle micro-jitter deadzone
      const deadzone = 0.08;
      if (Math.abs(yawDeg) < deadzone) yawDeg = 0;
      if (Math.abs(pitchDeg) < deadzone) pitchDeg = 0;
      if (yawDeg === 0 && pitchDeg === 0) return;

      // Convert degrees to virtual mouse-delta units scaled by gyro sensitivity
      const scale = 6.2 * this.sensitivity;
      this.onLook(yawDeg * scale, pitchDeg * scale);
    };

    window.addEventListener('deviceorientation', this.listener);
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.hasBaseline = false;
    if (this.listener) {
      window.removeEventListener('deviceorientation', this.listener);
      this.listener = null;
    }
  }

  public dispose(): void {
    this.stop();
  }
}
