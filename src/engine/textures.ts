import * as THREE from 'three';

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Clean Roblox-inspired grid + subtle stud floor texture
 */
export function createFloorTexture(
  baseColor: string,
  lineColor: string,
  accentDot: string,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  // Subtle inner checkerboard
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.fillRect(0, 0, size / 2, size / 2);
  ctx.fillRect(size / 2, size / 2, size / 2, size / 2);

  // Crisp grid lines
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 3;
  const step = size / 2;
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

  // Subtle fine sub-grid
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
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

  // Roblox-style subtle stud circles
  ctx.fillStyle = accentDot;
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const cx = gx * 64 + 32;
      const cy = gy * 64 + 32;
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(canvas, repeatX, repeatY);
}

/**
 * Tactical block / wall texture with panel seams & bevel feel
 */
export function createBlockTexture(
  baseColor: string,
  borderColor: string,
  stripeColor?: string,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Optional bottom tactical stripe
  if (stripeColor) {
    ctx.fillStyle = stripeColor;
    ctx.fillRect(0, size - 34, size, 18);
  }

  // Border frame
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, size - 10, size - 10);

  // Corner studs
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  const offsets = [28, size - 28];
  for (const ox of offsets) {
    for (const oy of offsets) {
      ctx.beginPath();
      ctx.arc(ox, oy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureTexture(canvas, repeatX, repeatY);
}

/**
 * Crate texture with diagonal X brace
 */
export function createCrateTexture(baseColor: string, braceColor: string): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  // Plank seams
  ctx.strokeStyle = 'rgba(0,0,0,0.14)';
  ctx.lineWidth = 4;
  for (let y = 64; y < size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Diagonal brace
  ctx.strokeStyle = braceColor;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(26, 26);
  ctx.lineTo(size - 26, size - 26);
  ctx.stroke();

  // Frame
  ctx.strokeRect(10, 10, size - 20, size - 20);

  return configureTexture(canvas, 1, 1);
}

/**
 * Ramp tread texture with subtle chevrons
 */
export function createRampTexture(baseColor: string, stripeColor: string): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = stripeColor;
  for (let y = 0; y < size; y += 64) {
    ctx.fillRect(0, y + 10, size, 12);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, size - 6, size - 6);

  return configureTexture(canvas, 1, 2);
}

/**
 * Bright sunny daylight sky dome gradient
 */
export function createSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#1d4ed8'); // Deep zenith sky blue
  grad.addColorStop(0.38, '#38bdf8'); // Vibrant mid blue
  grad.addColorStop(0.55, '#bae6fd'); // Bright horizon
  grad.addColorStop(0.62, '#e0f2fe'); // Soft haze
  grad.addColorStop(1.0, '#94a3b8'); // Ground bounce
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Soft stylized clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  const clouds = [
    [90, 195, 55, 16],
    [125, 185, 42, 18],
    [280, 165, 70, 18],
    [325, 158, 45, 20],
    [430, 205, 50, 14],
    [200, 225, 60, 12],
  ];
  for (const [cx, cy, rx, ry] of clouds) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
