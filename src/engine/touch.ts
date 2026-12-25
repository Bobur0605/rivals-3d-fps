export interface TouchRefs {
  layer: HTMLElement;
  joyZone: HTMLElement;
  joyBase: HTMLElement;
  joyKnob: HTMLElement;
  lookZone: HTMLElement;
  fireBtn: HTMLElement;
  altBtn: HTMLElement;
  jumpBtn: HTMLElement;
  slideBtn: HTMLElement;
  reloadBtn: HTMLElement;
}

export interface TouchCallbacks {
  onLook: (dx: number, dy: number) => void;
  onFireChange: (held: boolean) => void;
  onFireTap: () => void;
  onAlt: () => void;
  onJump: () => void;
  onSlidePress: () => void;
  onSlideHold: (held: boolean) => void;
  onReload: () => void;
}

export function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const anyCoarse = window.matchMedia?.('(any-pointer: coarse)').matches ?? false;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(navigator.userAgent);
  return coarse || anyCoarse || uaMobile || 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

/**
 * Multi-touch controller with floating movement joystick,
 * right-side look swipe zone, and independent action buttons.
 */
export class TouchController {
  public moveX = 0; // -1 left .. +1 right
  public moveY = 0; // -1 back .. +1 forward
  public sprint = false;
  public crouchHeld = false;

  private readonly refs: TouchRefs;
  private readonly cb: TouchCallbacks;
  private readonly maxRadius = 46;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;

  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private firePointerId: number | null = null;
  private slidePointerId: number | null = null;

  private cleanupFns: (() => void)[] = [];

  constructor(refs: TouchRefs, cb: TouchCallbacks) {
    this.refs = refs;
    this.cb = cb;
    this.bind();
  }

  public setVisible(visible: boolean): void {
    this.refs.layer.classList.toggle('hidden', !visible);
    if (!visible) this.resetAll();
  }

  public setAltLabel(label: string | null): void {
    if (label) {
      this.refs.altBtn.textContent = label;
      this.refs.altBtn.classList.remove('dim');
    } else {
      this.refs.altBtn.textContent = 'ADS';
      this.refs.altBtn.classList.add('dim');
    }
  }

  public resetAll(): void {
    this.joyPointerId = null;
    this.lookPointerId = null;
    this.firePointerId = null;
    this.slidePointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.sprint = false;
    this.crouchHeld = false;
    this.refs.joyKnob.style.transform = 'translate(-50%, -50%)';
    this.refs.joyBase.style.left = '';
    this.refs.joyBase.style.top = '';
    this.refs.joyBase.classList.remove('active');
    this.refs.fireBtn.classList.remove('pressed');
    this.refs.slideBtn.classList.remove('pressed');
    this.cb.onFireChange(false);
    this.cb.onSlideHold(false);
  }

  private on(el: HTMLElement | Window, ev: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void {
    el.addEventListener(ev, fn, opts);
    this.cleanupFns.push(() => el.removeEventListener(ev, fn, opts));
  }

  private bind(): void {
    // Prevent iOS Safari / Android rubber-band scrolling on touch controls
    this.on(
      this.refs.layer,
      'touchmove',
      (e) => {
        e.preventDefault();
      },
      { passive: false }
    );

    // === Left Movement Joystick (visible resting ring + floats to thumb) ===
    this.on(this.refs.joyZone, 'pointerdown', (e) => {
      const pe = e as PointerEvent;
      if (this.joyPointerId !== null) return;
      pe.preventDefault();
      try {
        this.refs.joyZone.setPointerCapture(pe.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
      this.joyPointerId = pe.pointerId;
      this.joyOriginX = pe.clientX;
      this.joyOriginY = pe.clientY;
      this.refs.joyBase.style.left = `${pe.clientX}px`;
      this.refs.joyBase.style.top = `${pe.clientY}px`;
      this.refs.joyBase.style.bottom = 'auto';
      this.refs.joyBase.classList.add('active');
      this.refs.joyKnob.style.transform = 'translate(-50%, -50%)';
    });

    this.on(window, 'pointermove', (e) => {
      const pe = e as PointerEvent;
      if (pe.pointerId === this.joyPointerId) {
        const dx = pe.clientX - this.joyOriginX;
        const dy = pe.clientY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(dist, this.maxRadius);
        const nx = dist > 0.001 ? dx / dist : 0;
        const ny = dist > 0.001 ? dy / dist : 0;

        this.refs.joyKnob.style.transform = `translate(calc(-50% + ${nx * clamped}px), calc(-50% + ${ny * clamped}px))`;
        const mag = clamped / this.maxRadius;
        this.moveX = nx * mag;
        this.moveY = -ny * mag; // Up on screen = +forward
        this.sprint = mag > 0.72;
      } else if (pe.pointerId === this.lookPointerId) {
        const dx = pe.clientX - this.lookLastX;
        const dy = pe.clientY - this.lookLastY;
        this.lookLastX = pe.clientX;
        this.lookLastY = pe.clientY;
        // Scale touch drag so turning feels snappy like mobile FPS
        this.cb.onLook(dx * 1.45, dy * 1.45);
      }
    });

    const endPointer = (e: Event) => {
      const pe = e as PointerEvent;
      if (pe.pointerId === this.joyPointerId) {
        this.joyPointerId = null;
        this.moveX = 0;
        this.moveY = 0;
        this.sprint = false;
        this.refs.joyKnob.style.transform = 'translate(-50%, -50%)';
        this.refs.joyBase.style.left = '';
        this.refs.joyBase.style.top = '';
        this.refs.joyBase.style.bottom = '';
        this.refs.joyBase.classList.remove('active');
      } else if (pe.pointerId === this.lookPointerId) {
        this.lookPointerId = null;
      } else if (pe.pointerId === this.firePointerId) {
        this.firePointerId = null;
        this.refs.fireBtn.classList.remove('pressed');
        this.cb.onFireChange(false);
      } else if (pe.pointerId === this.slidePointerId) {
        this.slidePointerId = null;
        this.crouchHeld = false;
        this.refs.slideBtn.classList.remove('pressed');
        this.cb.onSlideHold(false);
      }
    };
    this.on(window, 'pointerup', endPointer);
    this.on(window, 'pointercancel', endPointer);

    // === Right Look Swipe Zone ===
    this.on(this.refs.lookZone, 'pointerdown', (e) => {
      const pe = e as PointerEvent;
      if (this.lookPointerId !== null) return;
      pe.preventDefault();
      try {
        this.refs.lookZone.setPointerCapture(pe.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
      this.lookPointerId = pe.pointerId;
      this.lookLastX = pe.clientX;
      this.lookLastY = pe.clientY;
    });

    // === Fire Button (also allows drag-aiming while firing!) ===
    this.on(this.refs.fireBtn, 'pointerdown', (e) => {
      const pe = e as PointerEvent;
      pe.preventDefault();
      pe.stopPropagation();
      this.firePointerId = pe.pointerId;
      this.refs.fireBtn.classList.add('pressed');
      this.cb.onFireTap();
      this.cb.onFireChange(true);
    });

    // === Secondary Action (Scope / Dash) ===
    this.on(this.refs.altBtn, 'pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cb.onAlt();
    });

    // === Jump Button ===
    this.on(this.refs.jumpBtn, 'pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cb.onJump();
    });

    // === Slide / Crouch Button ===
    this.on(this.refs.slideBtn, 'pointerdown', (e) => {
      const pe = e as PointerEvent;
      pe.preventDefault();
      pe.stopPropagation();
      this.slidePointerId = pe.pointerId;
      this.crouchHeld = true;
      this.refs.slideBtn.classList.add('pressed');
      this.cb.onSlidePress();
      this.cb.onSlideHold(true);
    });

    // === Reload Button ===
    this.on(this.refs.reloadBtn, 'pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cb.onReload();
    });
  }

  public dispose(): void {
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];
  }
}
