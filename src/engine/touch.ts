import {
  cloneHudLayout,
  getDefaultHudLayout,
  HUD_ELEMENT_IDS,
  HUD_ELEMENT_LABELS,
  type HudElementId,
  type MobileHudLayout,
} from './settings';

export interface TouchRefs {
  layer: HTMLElement;
  joyZone: HTMLElement;
  joyBase: HTMLElement;
  joyWalkRing: HTMLElement;
  joyKnob: HTMLElement;
  lookZone: HTMLElement;
  fireBtn: HTMLElement;
  altBtn: HTMLElement;
  jumpBtn: HTMLElement;
  slideBtn: HTMLElement;
  reloadBtn: HTMLElement;
  weaponSlots: HTMLElement;
  ammoCard: HTMLElement;
  hpCard: HTMLElement;
  scoreboard: HTMLElement;
  fpsGroup: HTMLElement;
  killFeed: HTMLElement;
  // HUD editor overlay
  editorBar: HTMLElement;
  editorSelectedLabel: HTMLElement;
  editorScaleSlider: HTMLInputElement;
  editorScaleVal: HTMLElement;
  editorOpacitySlider: HTMLInputElement;
  editorOpacityVal: HTMLElement;
  editorSprintRow: HTMLElement;
  editorSprintSlider: HTMLInputElement;
  editorSprintVal: HTMLElement;
  editorResetBtn: HTMLButtonElement;
  editorCancelBtn: HTMLButtonElement;
  editorSaveBtn: HTMLButtonElement;
}

export interface TouchCallbacks {
  onLook: (dx: number, dy: number) => void;
  onFireChange: (held: boolean) => void;
  onFireTap: () => void;
  onAltDown: () => void;
  onAltUp: () => void;
  onJump: () => void;
  onSlidePress: () => void;
  onSlideHold: (held: boolean) => void;
  onReload: () => void;
  onEditorSave: (layout: MobileHudLayout, opacity: number, sprintRadius: number) => void;
  onEditorCancel: () => void;
}

export function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  // Use primary pointer so Windows touchscreen laptops stay in desktop Pointer Lock mode
  const primaryCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(navigator.userAgent);
  const isIPadOs = /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  return primaryCoarse || uaMobile || isIPadOs;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

const HUD_NODE_IDS: HudElementId[] = ['slots', 'ammo', 'hp', 'scoreboard', 'fps', 'killfeed'];

/**
 * Multi-touch mobile controller with customizable drag-and-resize HUD editor
 * supporting ALL on-screen HUD elements, configurable auto-sprint radius,
 * fire-button camera isolation, and left/right-handed layout mirroring.
 */
export class TouchController {
  public moveX = 0; // -1 left .. +1 right
  public moveY = 0; // -1 back .. +1 forward
  public sprint = false;
  public crouchHeld = false;
  public lookSensMult = 1.0;

  private readonly refs: TouchRefs;
  private readonly cb: TouchCallbacks;
  private readonly baseJoyRadius = 64;
  private activeJoyRadius = 64;

  private layout: MobileHudLayout = getDefaultHudLayout(false);
  private savedLayoutSnapshot: MobileHudLayout = getDefaultHudLayout(false);
  private buttonSize = 1.0;
  private buttonOpacity = 0.85;
  private savedOpacitySnapshot = 0.85;
  private joySize = 1.0;
  private sprintRadius = 0.72;
  private savedSprintRadiusSnapshot = 0.72;
  private leftHanded = false;
  private editing = false;
  private selectedId: HudElementId = 'fire';

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;

  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private firePointerId: number | null = null;
  private altPointerId: number | null = null;
  private slidePointerId: number | null = null;

  // Drag state inside HUD editor
  private dragPointerId: number | null = null;
  private dragId: HudElementId | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;

  private cleanupFns: (() => void)[] = [];

  constructor(refs: TouchRefs, cb: TouchCallbacks) {
    this.refs = refs;
    this.cb = cb;
    this.bind();
    this.applyLayout();
  }

  public configure(opts: {
    layout: MobileHudLayout;
    buttonSize: number;
    buttonOpacity: number;
    joySize: number;
    sprintRadius: number;
    leftHanded: boolean;
    lookSensMult: number;
  }): void {
    this.layout = cloneHudLayout(opts.layout);
    this.buttonSize = opts.buttonSize;
    this.buttonOpacity = opts.buttonOpacity;
    this.joySize = opts.joySize;
    this.sprintRadius = clamp(opts.sprintRadius, 0.45, 0.9);
    this.leftHanded = opts.leftHanded;
    this.lookSensMult = opts.lookSensMult;
    this.applyLayout();
  }

  public isEditing(): boolean {
    return this.editing;
  }

  public enterEditor(): void {
    this.editing = true;
    this.savedLayoutSnapshot = cloneHudLayout(this.layout);
    this.savedOpacitySnapshot = this.buttonOpacity;
    this.savedSprintRadiusSnapshot = this.sprintRadius;
    this.resetAll();
    this.refs.layer.classList.remove('hidden');
    this.refs.layer.classList.add('editing');
    this.refs.editorBar.classList.remove('hidden');
    document.body.classList.add('hud-editing');
    this.selectElement('fire');
    this.refs.editorOpacitySlider.value = this.buttonOpacity.toFixed(2);
    this.refs.editorOpacityVal.textContent = `${Math.round(this.buttonOpacity * 100)}%`;
    this.refs.editorSprintSlider.value = this.sprintRadius.toFixed(2);
    this.refs.editorSprintVal.textContent = `${Math.round(this.sprintRadius * 100)}%`;
    this.applyLayout();
  }

  public exitEditor(save: boolean): void {
    if (!this.editing) return;
    this.editing = false;
    this.dragPointerId = null;
    this.dragId = null;
    this.refs.layer.classList.remove('editing');
    this.refs.editorBar.classList.add('hidden');
    document.body.classList.remove('hud-editing');
    this.clearSelectionHighlight();

    if (save) {
      const saved = cloneHudLayout(this.layout);
      this.cb.onEditorSave(saved, this.buttonOpacity, this.sprintRadius);
    } else {
      this.layout = cloneHudLayout(this.savedLayoutSnapshot);
      this.buttonOpacity = this.savedOpacitySnapshot;
      this.sprintRadius = this.savedSprintRadiusSnapshot;
      this.applyLayout();
      this.cb.onEditorCancel();
    }
  }

  public setVisible(visible: boolean): void {
    if (this.editing) return;
    this.refs.layer.classList.toggle('hidden', !visible);
    if (!visible) {
      this.resetAll();
      this.clearHudElementStyles();
    } else {
      this.applyLayout();
    }
  }

  public clearHudElementStyles(): void {
    for (const id of HUD_NODE_IDS) {
      const s = this.getElementNode(id).style;
      s.left = '';
      s.top = '';
      s.right = '';
      s.bottom = '';
      s.transform = '';
      s.removeProperty('--touch-opacity');
    }
  }

  public setAltLabel(label: string | null): void {
    const lbl = this.refs.altBtn.querySelector('.t-lbl');
    const text = label || 'ADS';
    if (lbl) lbl.textContent = text;
    else this.refs.altBtn.textContent = text;
    this.refs.altBtn.classList.toggle('dim', !label);
  }

  private getElementNode(id: HudElementId): HTMLElement {
    switch (id) {
      case 'joy':
        return this.refs.joyBase;
      case 'fire':
        return this.refs.fireBtn;
      case 'alt':
        return this.refs.altBtn;
      case 'jump':
        return this.refs.jumpBtn;
      case 'slide':
        return this.refs.slideBtn;
      case 'reload':
        return this.refs.reloadBtn;
      case 'slots':
        return this.refs.weaponSlots;
      case 'ammo':
        return this.refs.ammoCard;
      case 'hp':
        return this.refs.hpCard;
      case 'scoreboard':
        return this.refs.scoreboard;
      case 'fps':
        return this.refs.fpsGroup;
      case 'killfeed':
        return this.refs.killFeed;
    }
  }

  private clearSelectionHighlight(): void {
    for (const id of HUD_ELEMENT_IDS) {
      this.getElementNode(id).classList.remove('hud-selected');
    }
  }

  private selectElement(id: HudElementId): void {
    this.selectedId = id;
    this.clearSelectionHighlight();
    this.getElementNode(id).classList.add('hud-selected');
    const pos = this.layout[id];
    this.refs.editorSelectedLabel.textContent = HUD_ELEMENT_LABELS[id];
    this.refs.editorScaleSlider.value = pos.scale.toFixed(2);
    this.refs.editorScaleVal.textContent = `${Math.round(pos.scale * 100)}%`;
    this.refs.editorSprintRow.classList.toggle('hidden', id !== 'joy');
  }

  public applyLayout(): void {
    this.refs.layer.classList.toggle('left-handed', this.leftHanded);
    this.refs.layer.style.setProperty('--touch-opacity', this.buttonOpacity.toFixed(2));
    this.refs.weaponSlots.style.setProperty('--touch-opacity', this.buttonOpacity.toFixed(2));

    // Match the visual inner cyan walk ring exactly to the configured sprintRadius threshold!
    const walkDiam = Math.round(this.sprintRadius * 2 * this.baseJoyRadius);
    this.refs.joyWalkRing.style.width = `${walkDiam}px`;
    this.refs.joyWalkRing.style.height = `${walkDiam}px`;

    const touchShowing = this.editing || !this.refs.layer.classList.contains('hidden');
    for (const id of HUD_ELEMENT_IDS) {
      const isSharedHud = HUD_NODE_IDS.includes(id);
      if (isSharedHud && !touchShowing) {
        const s = this.getElementNode(id).style;
        s.left = '';
        s.top = '';
        s.right = '';
        s.bottom = '';
        s.transform = '';
        s.removeProperty('--touch-opacity');
        continue;
      }

      const el = this.getElementNode(id);
      const pos = this.layout[id];
      const baseScale =
        id === 'joy' ? this.joySize : isSharedHud ? 1.0 : this.buttonSize;
      const finalScale = baseScale * pos.scale;

      el.style.left = `${pos.xPct}%`;
      el.style.top = `${pos.yPct}%`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      if (id === 'scoreboard' || id === 'ammo') {
        el.style.transform = `translate(-50%, -50%) skewX(-12deg) scale(${finalScale.toFixed(3)})`;
      } else {
        el.style.transform = `translate(-50%, -50%) scale(${finalScale.toFixed(3)})`;
      }

      if (id === 'joy') {
        this.activeJoyRadius = this.baseJoyRadius * finalScale;
      }
    }
  }

  public resetAll(): void {
    this.joyPointerId = null;
    this.lookPointerId = null;
    this.firePointerId = null;
    this.altPointerId = null;
    this.slidePointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.sprint = false;
    this.crouchHeld = false;
    this.refs.joyKnob.style.transform = 'translate(-50%, -50%)';
    this.refs.joyBase.classList.remove('active');
    this.refs.joyBase.classList.remove('sprinting');
    this.refs.fireBtn.classList.remove('pressed');
    this.refs.altBtn.classList.remove('pressed');
    this.refs.slideBtn.classList.remove('pressed');
    this.cb.onFireChange(false);
    this.cb.onAltUp();
    this.cb.onSlideHold(false);
    this.applyLayout();
  }

  private on(el: HTMLElement | Window, ev: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void {
    el.addEventListener(ev, fn, opts);
    this.cleanupFns.push(() => el.removeEventListener(ev, fn, opts));
  }

  private bindEditorDraggable(id: HudElementId): void {
    const el = this.getElementNode(id);
    this.on(el, 'pointerdown', (e) => {
      if (!this.editing) return;
      const pe = e as PointerEvent;
      pe.preventDefault();
      pe.stopPropagation();
      try {
        el.setPointerCapture(pe.pointerId);
      } catch {
        // Ignore if unsupported
      }
      this.selectElement(id);
      this.dragPointerId = pe.pointerId;
      this.dragId = id;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const curX = (this.layout[id].xPct / 100) * w;
      const curY = (this.layout[id].yPct / 100) * h;
      this.dragOffsetX = curX - pe.clientX;
      this.dragOffsetY = curY - pe.clientY;
    });
    // Also handle pointermove directly on the captured element for rock-solid dragging on mobile
    this.on(el, 'pointermove', (e) => {
      if (!this.editing) return;
      const pe = e as PointerEvent;
      if (pe.pointerId !== this.dragPointerId || this.dragId !== id) return;
      pe.preventDefault();
      pe.stopPropagation();
      this.updateDragPosition(pe.clientX, pe.clientY);
    });
    // Prevent native touch scroll/cancel from interrupting drag on HP bar / Kill Feed / FPS
    this.on(
      el,
      'touchmove',
      (e) => {
        if (this.editing) e.preventDefault();
      },
      { passive: false }
    );
  }

  private updateDragPosition(clientX: number, clientY: number): void {
    if (!this.dragId) return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const x = clientX + this.dragOffsetX;
    const y = clientY + this.dragOffsetY;
    this.layout[this.dragId].xPct = clamp((x / w) * 100, 4, 96);
    this.layout[this.dragId].yPct = clamp((y / h) * 100, 5, 95);
    this.applyLayout();
  }

  private bind(): void {
    // Prevent iOS Safari / Android rubber-band scrolling while playing or editing HUD
    this.on(
      window,
      'touchmove',
      (e) => {
        if (this.editing) {
          const target = e.target as HTMLElement | null;
          if (target?.tagName === 'INPUT') return;
          e.preventDefault();
        }
      },
      { passive: false }
    );
    this.on(
      this.refs.layer,
      'touchmove',
      (e) => {
        e.preventDefault();
      },
      { passive: false }
    );

    // Editor drag bindings for ALL 12 customizable HUD elements
    for (const id of HUD_ELEMENT_IDS) {
      this.bindEditorDraggable(id);
    }

    // Editor toolbar controls
    this.on(this.refs.editorScaleSlider, 'input', () => {
      const val = Number(this.refs.editorScaleSlider.value);
      this.layout[this.selectedId].scale = clamp(val, 0.7, 1.5);
      this.refs.editorScaleVal.textContent = `${Math.round(val * 100)}%`;
      this.applyLayout();
    });

    this.on(this.refs.editorOpacitySlider, 'input', () => {
      const val = Number(this.refs.editorOpacitySlider.value);
      this.buttonOpacity = clamp(val, 0.35, 1.0);
      this.refs.editorOpacityVal.textContent = `${Math.round(val * 100)}%`;
      this.applyLayout();
    });

    this.on(this.refs.editorSprintSlider, 'input', () => {
      const val = Number(this.refs.editorSprintSlider.value);
      this.sprintRadius = clamp(val, 0.45, 0.9);
      this.refs.editorSprintVal.textContent = `${Math.round(this.sprintRadius * 100)}%`;
      this.applyLayout();
    });

    this.on(this.refs.editorResetBtn, 'click', () => {
      this.layout = getDefaultHudLayout(this.leftHanded);
      this.buttonOpacity = 0.85;
      this.sprintRadius = 0.72;
      this.refs.editorOpacitySlider.value = '0.85';
      this.refs.editorOpacityVal.textContent = '85%';
      this.refs.editorSprintSlider.value = '0.72';
      this.refs.editorSprintVal.textContent = '72%';
      this.selectElement(this.selectedId);
      this.applyLayout();
    });

    this.on(this.refs.editorSaveBtn, 'click', () => this.exitEditor(true));
    this.on(this.refs.editorCancelBtn, 'click', () => this.exitEditor(false));

    // === Movement Joystick (floating on touch, returns to custom layout pos) ===
    this.on(this.refs.joyZone, 'pointerdown', (e) => {
      if (this.editing) return;
      const pe = e as PointerEvent;
      if (this.joyPointerId !== null) return;
      pe.preventDefault();
      try {
        this.refs.joyZone.setPointerCapture(pe.pointerId);
      } catch {
        // Ignore if unsupported
      }
      this.joyPointerId = pe.pointerId;
      this.joyOriginX = pe.clientX;
      this.joyOriginY = pe.clientY;
      const scale = this.joySize * this.layout.joy.scale;
      this.activeJoyRadius = this.baseJoyRadius * scale;
      this.refs.joyBase.style.left = `${pe.clientX}px`;
      this.refs.joyBase.style.top = `${pe.clientY}px`;
      this.refs.joyBase.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      this.refs.joyBase.classList.add('active');
      this.refs.joyKnob.style.transform = 'translate(-50%, -50%)';
    });

    this.on(window, 'pointermove', (e) => {
      const pe = e as PointerEvent;

      // HUD Editor dragging (safe clamped inside viewport)
      if (this.editing) {
        if (pe.pointerId === this.dragPointerId && this.dragId) {
          this.updateDragPosition(pe.clientX, pe.clientY);
        }
        return;
      }

      if (pe.pointerId === this.joyPointerId) {
        const dx = pe.clientX - this.joyOriginX;
        const dy = pe.clientY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        const maxR = Math.max(24, this.activeJoyRadius);
        const clamped = Math.min(dist, maxR);
        const nx = dist > 0.001 ? dx / dist : 0;
        const ny = dist > 0.001 ? dy / dist : 0;
        const localScale = this.joySize * this.layout.joy.scale;

        const localShiftX = (nx * clamped) / Math.max(0.5, localScale);
        const localShiftY = (ny * clamped) / Math.max(0.5, localScale);
        this.refs.joyKnob.style.transform = `translate(calc(-50% + ${localShiftX}px), calc(-50% + ${localShiftY}px))`;

        const mag = clamped / maxR;
        if (mag < 0.08) {
          this.moveX = 0;
          this.moveY = 0;
          this.sprint = false;
        } else {
          this.moveX = nx * mag;
          this.moveY = -ny * mag;
          this.sprint = mag > this.sprintRadius;
        }
        this.refs.joyBase.classList.toggle('sprinting', this.sprint);
      } else if (pe.pointerId === this.lookPointerId) {
        const dx = pe.clientX - this.lookLastX;
        const dy = pe.clientY - this.lookLastY;
        this.lookLastX = pe.clientX;
        this.lookLastY = pe.clientY;
        this.cb.onLook(dx * 1.45 * this.lookSensMult, dy * 1.45 * this.lookSensMult);
      }
      // NOTE: Fire button intentionally does NOT move the camera!
    });

    const endPointer = (e: Event) => {
      const pe = e as PointerEvent;
      if (this.editing) {
        if (pe.pointerId === this.dragPointerId) {
          this.dragPointerId = null;
          this.dragId = null;
        }
        return;
      }

      if (pe.pointerId === this.joyPointerId) {
        this.joyPointerId = null;
        this.moveX = 0;
        this.moveY = 0;
        this.sprint = false;
        this.refs.joyKnob.style.transform = 'translate(-50%, -50%)';
        this.refs.joyBase.classList.remove('active');
        this.refs.joyBase.classList.remove('sprinting');
        this.applyLayout();
      } else if (pe.pointerId === this.lookPointerId) {
        this.lookPointerId = null;
      } else if (pe.pointerId === this.firePointerId) {
        this.firePointerId = null;
        this.refs.fireBtn.classList.remove('pressed');
        this.cb.onFireChange(false);
      } else if (pe.pointerId === this.altPointerId) {
        this.altPointerId = null;
        this.refs.altBtn.classList.remove('pressed');
        this.cb.onAltUp();
      } else if (pe.pointerId === this.slidePointerId) {
        this.slidePointerId = null;
        this.crouchHeld = false;
        this.refs.slideBtn.classList.remove('pressed');
        this.cb.onSlideHold(false);
      }
    };
    this.on(window, 'pointerup', endPointer);
    this.on(window, 'pointercancel', endPointer);

    // === Look Swipe Zone ===
    this.on(this.refs.lookZone, 'pointerdown', (e) => {
      if (this.editing) return;
      const pe = e as PointerEvent;
      if (this.lookPointerId !== null) return;
      pe.preventDefault();
      try {
        this.refs.lookZone.setPointerCapture(pe.pointerId);
      } catch {
        // Ignore if unsupported
      }
      this.lookPointerId = pe.pointerId;
      this.lookLastX = pe.clientX;
      this.lookLastY = pe.clientY;
    });

    // === Fire Button (firing ONLY — never drags camera!) ===
    this.on(this.refs.fireBtn, 'pointerdown', (e) => {
      if (this.editing) return;
      const pe = e as PointerEvent;
      pe.preventDefault();
      pe.stopPropagation();
      this.firePointerId = pe.pointerId;
      this.refs.fireBtn.classList.add('pressed');
      this.cb.onFireTap();
      this.cb.onFireChange(true);
    });

    // === Secondary Action (Hybrid Tap-or-Hold Scope / Katana Dash) ===
    this.on(this.refs.altBtn, 'pointerdown', (e) => {
      if (this.editing) return;
      const pe = e as PointerEvent;
      pe.preventDefault();
      pe.stopPropagation();
      this.altPointerId = pe.pointerId;
      this.refs.altBtn.classList.add('pressed');
      this.cb.onAltDown();
    });

    // === Jump Button ===
    this.on(this.refs.jumpBtn, 'pointerdown', (e) => {
      if (this.editing) return;
      e.preventDefault();
      e.stopPropagation();
      this.cb.onJump();
    });

    // === Slide / Crouch Button ===
    this.on(this.refs.slideBtn, 'pointerdown', (e) => {
      if (this.editing) return;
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
      if (this.editing) return;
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
