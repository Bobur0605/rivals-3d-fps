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

  private playNoise(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    gainPeak: number
  ): void {
    const ctx = this.getReadyCtx();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freqStart, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  private playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number
  ): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playRifle(): void {
    this.playNoise(0.095, 'bandpass', 1800, 420, 0.32);
    this.playTone('sawtooth', 190, 52, 0.075, 0.18);
  }

  public playShotgun(): void {
    this.playNoise(0.24, 'lowpass', 2400, 220, 0.52);
    this.playTone('triangle', 140, 36, 0.18, 0.36);
  }

  public playSniper(): void {
    this.playNoise(0.32, 'bandpass', 2600, 260, 0.58);
    this.playTone('sawtooth', 260, 42, 0.24, 0.3);
    this.playTone('sine', 1200, 300, 0.18, 0.08);
  }

  public playPistol(): void {
    this.playNoise(0.08, 'highpass', 900, 450, 0.26);
    this.playTone('triangle', 260, 72, 0.065, 0.2);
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

  public playBotShot(): void {
    this.playNoise(0.085, 'bandpass', 1200, 380, 0.18);
    this.playTone('square', 170, 65, 0.06, 0.09);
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
