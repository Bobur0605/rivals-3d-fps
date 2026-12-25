import * as THREE from 'three';

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function addSurfaceNoise(ctx: CanvasRenderingContext2D, size: number, amount = 10, seed = 1337): void {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  let s = seed | 0;
  for (let i = 0; i < d.length; i += 4) {
    // Fast deterministic LCG noise so textures look crisp & tactile without random shimmer
    s = (s * 1664525 + 1013904223) | 0;
    const n = (((s >>> 24) & 255) / 255 - 0.5) * amount * 2;
    d[i] = Math.min(255, Math.max(0, d[i] + n));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  return tex;
}

/**
 * High-resolution stylized PBR grid floor with bevel seams, subtle studs & concrete grain
 */
export function createFloorTexture(
  baseColor: string,
  lineColor: string,
  accentDot: string,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  // Subtle checkerboard panels for strong spatial depth
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  ctx.fillRect(0, 0, size / 2, size / 2);
  ctx.fillRect(size / 2, size / 2, size / 2, size / 2);
  ctx.fillStyle = 'rgba(0,0,0,0.03)';
  ctx.fillRect(size / 2, 0, size / 2, size / 2);
  ctx.fillRect(0, size / 2, size / 2, size / 2);

  // Micro-surface grain
  addSurfaceNoise(ctx, size, 6, 4211);

  // Subtle inner bevel highlight along major tile edges
  const step = size / 2;
  for (let gx = 0; gx < 2; gx++) {
    for (let gy = 0; gy < 2; gy++) {
      const x = gx * step;
      const y = gy * step;
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 4, y + 4, step - 8, step - 8);
    }
  }

  // Crisp major grid lines
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 5;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Fine sub-grid lines
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += size / 4) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Sculpted Roblox-inspired subtle studs with highlight & shadow rim
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const cx = gx * 128 + 64;
      const cy = gy * 128 + 64;
      ctx.fillStyle = accentDot;
      ctx.beginPath();
      ctx.arc(cx, cy, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx - 1, cy - 1, 14, Math.PI * 0.9, Math.PI * 1.9);
      ctx.stroke();
    }
  }

  return configureTexture(canvas, repeatX, repeatY);
}

/**
 * Reusable procedural grayscale bump map for crisp 3D tactile relief under sun light
 */
export function createBumpTexture(
  kind: 'grid' | 'panel' | 'ribs' | 'wood',
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  addSurfaceNoise(ctx, size, 12, 9001);

  if (kind === 'grid') {
    ctx.strokeStyle = '#303030';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, size / 2, size / 2);
    ctx.strokeRect(size / 2, size / 2, size / 2, size / 2);
    ctx.strokeRect(size / 2, 0, size / 2, size / 2);
    ctx.strokeRect(0, size / 2, size / 2, size / 2);
    ctx.fillStyle = '#a8a8a8';
    for (let gx = 0; gx < 4; gx++) {
      for (let gy = 0; gy < 4; gy++) {
        ctx.beginPath();
        ctx.arc(gx * 64 + 32, gy * 64 + 32, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'panel') {
    ctx.strokeStyle = '#2c2c2c';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, size - 10, size - 10);
    ctx.strokeStyle = '#c8c8c8';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, size - 28, size - 28);
  } else if (kind === 'ribs') {
    for (let x = 8; x < size - 8; x += 22) {
      ctx.fillStyle = '#dcdcdc';
      ctx.fillRect(x, 14, 10, size - 28);
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(x + 10, 14, 4, size - 28);
    }
  } else {
    for (let y = 0; y < size; y += 32) {
      ctx.fillStyle = '#282828';
      ctx.fillRect(0, y + 30, size, 2);
    }
  }

  return configureTexture(canvas, repeatX, repeatY, false);
}

/**
 * Detailed tactical wall/block texture with AO base gradient, panel bevels & corner rivets
 */
export function createBlockTexture(
  baseColor: string,
  borderColor: string,
  stripeColor?: string,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  addSurfaceNoise(ctx, size, 8, 7123);

  // Subtle vertical lighting & bottom AO shadow gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.18)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.02)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle inner horizontal panel seam
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(20, size * 0.5);
  ctx.lineTo(size - 20, size * 0.5);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(20, size * 0.5 + 3);
  ctx.lineTo(size - 20, size * 0.5 + 3);
  ctx.stroke();

  // Optional crisp tactical accent stripe
  if (stripeColor) {
    ctx.fillStyle = stripeColor;
    ctx.fillRect(0, size - 72, size, 32);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(0, size - 72, size, 5);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, size - 40, size, 6);
  }

  // Sculpted border frame with inner highlight
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 20;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, size - 48, size - 48);

  // Machined corner rivets
  const offsets = [54, size - 54];
  for (const ox of offsets) {
    for (const oy of offsets) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.arc(ox + 2, oy + 2, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.beginPath();
      ctx.arc(ox, oy, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(canvas, repeatX, repeatY);
}

/**
 * Detailed wooden/tactical crate texture with plank grain, cross brace & metal corner brackets
 */
export function createCrateTexture(baseColor: string, braceColor: string): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);
  addSurfaceNoise(ctx, size, 12, 3319);

  // Plank seams & slight tonal variation
  for (let i = 0; i < 4; i++) {
    const y = i * 128;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(0, y, size, 128);
    ctx.strokeStyle = 'rgba(0,0,0,0.26)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Diagonal X brace with highlight edge
  ctx.strokeStyle = braceColor;
  ctx.lineWidth = 34;
  ctx.beginPath();
  ctx.moveTo(46, 46);
  ctx.lineTo(size - 46, size - 46);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(62, 46);
  ctx.lineTo(size - 30, size - 46);
  ctx.stroke();

  // Outer frame
  ctx.strokeStyle = braceColor;
  ctx.lineWidth = 36;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  // Subtle dark AO inside frame
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 6;
  ctx.strokeRect(38, 38, size - 76, size - 76);

  return configureTexture(canvas, 1, 1);
}

/**
 * Crisp ramp tread texture with directional chevron arrows & high-contrast yellow rails
 */
export function createRampTexture(baseColor: string, stripeColor: string): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);
  addSurfaceNoise(ctx, size, 8, 5507);

  // Side safety rails
  ctx.fillStyle = stripeColor;
  ctx.fillRect(0, 0, 26, size);
  ctx.fillRect(size - 26, 0, 26, size);

  // Directional treads / subtle upward chevrons
  ctx.strokeStyle = stripeColor;
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let y = 76; y < size; y += 128) {
    ctx.beginPath();
    ctx.moveTo(118, y + 28);
    ctx.lineTo(size / 2, y - 24);
    ctx.lineTo(size - 118, y + 28);
    ctx.stroke();
  }

  // Fine anti-slip horizontal ribs
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < size; y += 32) {
    ctx.fillRect(30, y, size - 60, 4);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, size - 6, size - 6);

  return configureTexture(canvas, 1, 2);
}

/**
 * Corrugated shipping container texture with crisp shadows & specular ribs
 */
export function createContainerTexture(baseColor: string, ribColor: string): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);
  addSurfaceNoise(ctx, size, 8, 8821);

  // Vertical corrugated steel ribs with sunlit/shadow pair
  for (let x = 20; x < size - 20; x += 36) {
    ctx.fillStyle = ribColor;
    ctx.fillRect(x, 34, 16, size - 68);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x, 34, 3, size - 68);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 16, 34, 4, size - 68);
  }

  // Heavy steel container frame
  ctx.strokeStyle = 'rgba(0,0,0,0.38)';
  ctx.lineWidth = 28;
  ctx.strokeRect(14, 14, size - 28, size - 28);

  // Crisp stencil markings
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  ctx.fillRect(58, 72, 108, 18);
  ctx.fillRect(58, 102, 70, 12);

  return configureTexture(canvas, 1, 1);
}

/**
 * Weathered timber plank deck texture with grain, seams & nail dots
 */
export function createWoodDeckTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = '#8b6a46';
  ctx.fillRect(0, 0, size, size);
  addSurfaceNoise(ctx, size, 12, 6011);

  const plankH = 64;
  for (let y = 0; y < size; y += plankH) {
    const shade = (y / plankH) % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.09)';
    ctx.fillStyle = shade;
    ctx.fillRect(0, y, size, plankH - 4);

    // Fine wood grain lines
    ctx.fillStyle = 'rgba(55,30,12,0.18)';
    ctx.fillRect(0, y + 18, size, 2);
    ctx.fillRect(0, y + 40, size, 2);

    ctx.fillStyle = 'rgba(32,18,6,0.58)';
    ctx.fillRect(0, y + plankH - 4, size, 4);

    const seamX = ((y * 5 + 90) % (size - 80)) + 40;
    ctx.fillRect(seamX, y, 4, plankH);

    // Subtle nail dots
    ctx.fillStyle = 'rgba(20,16,12,0.65)';
    ctx.beginPath();
    ctx.arc(seamX - 12, y + 16, 3, 0, Math.PI * 2);
    ctx.arc(seamX - 12, y + 44, 3, 0, Math.PI * 2);
    ctx.arc(seamX + 16, y + 16, 3, 0, Math.PI * 2);
    ctx.arc(seamX + 16, y + 44, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTexture(canvas, repeatX, repeatY);
}

/**
 * Rich vibrant grass/stud texture for Crossroads
 */
export function createGrassTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = '#4ade80';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(0, 0, size / 2, size / 2);
  ctx.fillRect(size / 2, size / 2, size / 2, size / 2);
  addSurfaceNoise(ctx, size, 9, 2719);

  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const cx = gx * 128 + 64;
      const cy = gy * 128 + 64;
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 19, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  return configureTexture(canvas, repeatX, repeatY);
}

/**
 * Vertical soft fading light beam texture for Jump Pads
 */
export function createLightBeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 256, 0, 0);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Stylized panoramic sky dome with radiant sun glow & layered sunlit clouds
 */
export function createSkyTexture(
  skyTop = '#1d4ed8',
  skyMid = '#38bdf8',
  skyHorizon = '#bae6fd',
  skyHaze = '#e0f2fe',
  groundBounce = '#94a3b8'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, skyTop);
  grad.addColorStop(0.34, skyMid);
  grad.addColorStop(0.52, skyHorizon);
  grad.addColorStop(0.58, skyHaze);
  grad.addColorStop(1.0, groundBounce);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft radiant sun disc & atmospheric halo
  const sunX = 280;
  const sunY = 178;
  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 155);
  halo.addColorStop(0.0, 'rgba(255,253,235,0.95)');
  halo.addColorStop(0.14, 'rgba(255,244,196,0.65)');
  halo.addColorStop(0.45, 'rgba(255,225,170,0.18)');
  halo.addColorStop(1.0, 'rgba(255,225,170,0.0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 155, 0, Math.PI * 2);
  ctx.fill();

  // Layered sunlit stylized clouds
  const clouds = [
    [130, 210, 95, 24],
    [195, 196, 68, 28],
    [510, 178, 130, 28],
    [580, 165, 86, 32],
    [790, 212, 105, 24],
    [855, 200, 62, 26],
    [390, 232, 92, 18],
    [665, 236, 78, 16],
  ];
  for (const [cx, cy, rx, ry] of clouds) {
    // Cool lower shadow edge
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 7, rx * 0.96, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    // Bright sunlit upper body
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft distant atmospheric horizon glow strip
  const hGlow = ctx.createLinearGradient(0, 230, 0, 285);
  hGlow.addColorStop(0, 'rgba(255,255,255,0)');
  hGlow.addColorStop(1, 'rgba(255,255,255,0.22)');
  ctx.fillStyle = hGlow;
  ctx.fillRect(0, 230, 1024, 55);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
