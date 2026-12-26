import type { SurfaceMaterial } from './types';

/**
 * Procedural Web Audio API sound effects (zero external assets required).
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public volume = 0.55;

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.createNoiseBuffer();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      // iOS Safari reliably wakes WebAudio hardware only after starting a 1-sample buffer inside a gesture
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Ignore WebAudio restrictions in restricted environments
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private getReadyCtx(): AudioContext | null {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private connectOut(ctx: AudioContext, node: AudioNode, pan = 0): void {
    if (Math.abs(pan) > 0.02 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime);
      node.connect(panner).connect(ctx.destination);
    } else {
      node.connect(ctx.destination);
    }
  }

  private playNoise(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    gainPeak: number,
    opts?: { delay?: number; q?: number; pan?: number; attack?: number }
  ): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime + (opts?.delay ?? 0);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    if (opts?.q !== undefined) filter.Q.setValueAtTime(opts.q, now);
    filter.frequency.setValueAtTime(Math.max(40, freqStart), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

    const gain = ctx.createGain();
    const peak = Math.max(0.001, gainPeak * this.volume);
    const attack = opts?.attack ?? 0;
    if (attack > 0.002) {
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    } else {
      gain.gain.setValueAtTime(peak, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    }

    src.connect(filter).connect(gain);
    this.connectOut(ctx, gain, opts?.pan ?? 0);
    src.start(now, Math.random() * 0.35);
    src.stop(now + duration + 0.03);
  }

  private playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    opts?: { delay?: number; pan?: number }
  ): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime + (opts?.delay ?? 0);

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, gainPeak * this.volume), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    this.connectOut(ctx, gain, opts?.pan ?? 0);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  public playRifle(): void {
    const j = 0.94 + Math.random() * 0.12;
    // Sharp supersonic muzzle crack + tight chamber punch + metallic bolt snap + arena tail
    this.playNoise(0.048, 'bandpass', 3200 * j, 820, 0.34, { q: 1.1 });
    this.playNoise(0.11, 'lowpass', 1450 * j, 190, 0.34);
    this.playTone('sawtooth', 185 * j, 46, 0.08, 0.22);
    this.playTone('triangle', 120 * j, 38, 0.095, 0.16);
    this.playNoise(0.024, 'highpass', 3400, 1800, 0.1, { delay: 0.022 });
    this.playNoise(0.15, 'bandpass', 980, 290, 0.085, { delay: 0.04, q: 0.8 });
  }

  public playShotgun(): void {
    const j = 0.94 + Math.random() * 0.12;
    // Deep sub-bass chest blast + thunderous muzzle roar + mechanical pump rack
    this.playNoise(0.28, 'lowpass', 2900 * j, 160, 0.56);
    this.playNoise(0.09, 'bandpass', 2400 * j, 520, 0.32);
    this.playTone('triangle', 135 * j, 32, 0.22, 0.42);
    this.playTone('sine', 85, 28, 0.24, 0.26);
    this.playNoise(0.24, 'lowpass', 900, 180, 0.12, { delay: 0.06 });
    // Crisp pump-action rack sound
    this.playNoise(0.045, 'bandpass', 2400, 1100, 0.11, { delay: 0.23, q: 2.2 });
    this.playTone('triangle', 680, 420, 0.04, 0.06, { delay: 0.23 });
    this.playNoise(0.045, 'bandpass', 2900, 1400, 0.12, { delay: 0.35, q: 2.4 });
    this.playTone('triangle', 920, 560, 0.04, 0.07, { delay: 0.35 });
  }

  public playSniper(): void {
    const j = 0.96 + Math.random() * 0.08;
    // Heavy-caliber supersonic boom + tearing air crack + aerodynamic zip + reverberant tail + bolt cycle
    this.playNoise(0.12, 'highpass', 2800 * j, 750, 0.44);
    this.playNoise(0.36, 'bandpass', 2600 * j, 210, 0.62, { q: 0.85 });
    this.playNoise(0.18, 'bandpass', 3600 * j, 820, 0.22, { delay: 0.025, q: 4.5 });
    this.playTone('sawtooth', 220 * j, 34, 0.28, 0.36);
    this.playTone('sine', 105, 26, 0.32, 0.32);
    this.playNoise(0.42, 'lowpass', 1200, 220, 0.18, { delay: 0.055 });
    // Crisp metallic bolt-action chambering clicks
    this.playNoise(0.04, 'bandpass', 3200, 1400, 0.1, { delay: 0.28, q: 2.5 });
    this.playTone('triangle', 1120, 740, 0.045, 0.065, { delay: 0.28 });
    this.playNoise(0.045, 'bandpass', 2600, 1100, 0.12, { delay: 0.52, q: 2.5 });
    this.playTone('triangle', 840, 1280, 0.045, 0.075, { delay: 0.52 });
  }

  public playPistol(): void {
    const j = 0.94 + Math.random() * 0.12;
    this.playNoise(0.06, 'bandpass', 2900 * j, 780, 0.3, { q: 1.2 });
    this.playNoise(0.085, 'highpass', 1000, 420, 0.22);
    this.playTone('triangle', 265 * j, 68, 0.068, 0.22);
    this.playNoise(0.022, 'highpass', 3600, 2100, 0.08, { delay: 0.024 });
  }

  public playKatanaSwing(): void {
    this.playNoise(0.16, 'bandpass', 2600, 520, 0.28);
  }

  public playKatanaDash(): void {
    this.playNoise(0.22, 'bandpass', 600, 3200, 0.32);
    this.playTone('sine', 420, 180, 0.18, 0.14);
  }

  public playGrenadeThrow(): void {
    this.playNoise(0.12, 'bandpass', 1100, 450, 0.16);
    this.playTone('sine', 240, 480, 0.09, 0.08);
  }

  public playGrenadeBounce(strength = 1): void {
    const s = Math.min(1, Math.max(0.18, strength));
    // Crisp metallic clink + solid body thud like CS2 grenades
    const jitter = 0.94 + Math.random() * 0.14;
    this.playTone('triangle', 1240 * jitter, 680 * jitter, 0.048, 0.11 * s);
    this.playTone('sine', 2180 * jitter, 1520 * jitter, 0.036, 0.06 * s);
    this.playNoise(0.03, 'bandpass', 2200, 900, 0.07 * s);
  }

  public playExplosion(): void {
    this.playNoise(0.75, 'lowpass', 1100, 80, 0.85);
    this.playTone('sawtooth', 95, 24, 0.55, 0.48);
  }

  public playHitmarker(headshot: boolean): void {
    if (headshot) {
      this.playTone('sine', 1480, 1880, 0.09, 0.26);
      this.playTone('triangle', 2200, 1650, 0.12, 0.16);
    } else {
      this.playTone('triangle', 980, 620, 0.055, 0.18);
    }
  }

  public playPlayerHurt(): void {
    this.playTone('sawtooth', 160, 75, 0.12, 0.2);
    this.playNoise(0.1, 'lowpass', 600, 180, 0.18);
  }

  public playBodyThud(): void {
    this.playNoise(0.18, 'lowpass', 320, 70, 0.42);
    this.playTone('sine', 105, 38, 0.18, 0.38);
  }

  public playReload(): void {
    this.playTone('square', 420, 620, 0.05, 0.08);
    setTimeout(() => this.playTone('square', 680, 480, 0.06, 0.08), 110);
  }

  public playSwitch(): void {
    this.playTone('triangle', 520, 740, 0.045, 0.09);
  }

  public playJumpPad(): void {
    this.playTone('sine', 220, 780, 0.24, 0.22);
    this.playNoise(0.18, 'bandpass', 500, 2000, 0.12);
  }

  public playBotShot(distance = 18, pan = 0): void {
    const atten = Math.min(1, Math.max(0.2, 1 / (1 + Math.max(0, distance) * 0.032)));
    const j = 0.92 + Math.random() * 0.16;
    // Realistic distant firearm crack + low-mid body report (panned in 3D!)
    this.playNoise(0.055, 'bandpass', 2400 * j, 580, 0.22 * atten, { q: 1.0, pan });
    this.playNoise(0.12, 'lowpass', 1100 * j, 210, 0.2 * atten, { pan });
    this.playTone('triangle', 155 * j, 48, 0.075, 0.13 * atten, { pan });
  }

  /**
   * Thrilling near-miss bullet flyby sound (supersonic snap + Doppler air-tear whiz + stereo pan!)
   */
  public playBulletFlyby(
    closestDist: number,
    pan = 0,
    opts?: { delaySec?: number; isSniper?: boolean }
  ): void {
    if (closestDist > 5.2) return;
    const prox = Math.min(1, Math.max(0.18, 1 - closestDist / 5.2));
    const intensity = Math.pow(prox, 1.35);
    const delay = Math.max(0, Math.min(0.25, opts?.delaySec ?? 0));
    const isSniper = Boolean(opts?.isSniper);
    const j = 0.93 + Math.random() * 0.14;

    // 1. Supersonic ballistic shockwave SNAP! when passing very close or high-caliber sniper
    if (closestDist < 2.8 || isSniper) {
      const snapGain = (isSniper ? 0.44 : 0.34) * intensity;
      this.playNoise(0.048, 'bandpass', 5200 * j, 1150, snapGain, { delay, q: 1.4, pan });
      this.playTone('triangle', 1650 * j, 280, 0.045, snapGain * 0.6, { delay, pan });
    }

    // 2. Exciting high-velocity Doppler air-tear WHIZ ("pshewww / zzzzip!")
    const whizDur = isSniper ? 0.24 : 0.17;
    const whizStart = (isSniper ? 4400 : 3500) * j;
    const whizEnd = (isSniper ? 340 : 460) * j;
    this.playNoise(whizDur, 'bandpass', whizStart, whizEnd, (isSniper ? 0.46 : 0.36) * intensity, {
      delay: delay + 0.012,
      q: isSniper ? 6.5 : 5.2,
      pan,
      attack: 0.018,
    });

    // 3. Subtle aerodynamic bullet whistle harmonic
    this.playTone('sine', (isSniper ? 2600 : 2150) * j, 520 * j, whizDur * 0.85, (isSniper ? 0.15 : 0.1) * intensity, {
      delay: delay + 0.014,
      pan,
    });
  }

  public playSurfaceImpact(material: SurfaceMaterial, distance = 12): void {
    const atten = Math.min(1, Math.max(0.12, 1 / (1 + Math.max(0, distance) * 0.055)));
    const jitter = 0.9 + Math.random() * 0.22;

    if (material === 'metal') {
      // Crisp metallic ping + subtle ricochet overtone
      this.playTone('sine', 2650 * jitter, 1780 * jitter, 0.09, 0.14 * atten);
      this.playTone('triangle', 3920 * jitter, 2400 * jitter, 0.065, 0.075 * atten);
      this.playNoise(0.032, 'highpass', 3200, 1800, 0.09 * atten);
      return;
    }

    if (material === 'wood') {
      // Hollow woody knock + brief splinter snap
      this.playTone('triangle', 520 * jitter, 210 * jitter, 0.065, 0.17 * atten);
      this.playNoise(0.048, 'bandpass', 1750 * jitter, 680, 0.13 * atten);
      return;
    }

    // Concrete: dry stone crack + heavy gritty thud
    this.playNoise(0.068, 'bandpass', 1150 * jitter, 260, 0.16 * atten);
    this.playTone('sine', 165 * jitter, 58, 0.065, 0.15 * atten);
  }

  public playCountdown(go: boolean): void {
    if (go) {
      this.playTone('triangle', 880, 1175, 0.24, 0.25);
    } else {
      this.playTone('sine', 520, 520, 0.12, 0.18);
    }
  }

  public playRoundEnd(win: boolean): void {
    if (win) {
      this.playTone('triangle', 523, 523, 0.14, 0.22);
      setTimeout(() => this.playTone('triangle', 659, 659, 0.14, 0.22), 110);
      setTimeout(() => this.playTone('triangle', 784, 1046, 0.28, 0.24), 220);
    } else {
      this.playTone('sawtooth', 360, 280, 0.18, 0.16);
      setTimeout(() => this.playTone('sawtooth', 260, 160, 0.34, 0.18), 150);
    }
  }
}
