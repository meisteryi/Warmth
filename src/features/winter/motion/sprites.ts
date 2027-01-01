import { clamp, hash2, noise2, smooth, snowRamp } from '../render/noise';

/** 눈송이 · 눈덩이 스프라이트 (한 번만 그려 재사용) */
function blob(px: number, seed: number, soft: number, lumps: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(px, px);
  for (let j = 0; j < px; j++) {
    for (let i = 0; i < px; i++) {
      const x = ((i + 0.5) / px) * 2 - 1;
      const y = ((j + 0.5) / px) * 2 - 1;
      const r = Math.hypot(x, y);
      const a = Math.atan2(y, x);
      const R = 0.58 + (noise2(Math.cos(a) * 1.4 + 5, Math.sin(a) * 1.4 + 5, seed) - 0.5) * lumps + (noise2(x * 7 + 9, y * 7 + 9, seed + 1) - 0.5) * lumps * 0.45;
      const q = r / R;
      const body = 1 - smooth(1 - soft, 1 + soft * 0.6, q);
      // 밝은 종이 위에서 윤곽만 살짝 잡아 주는 푸른 음영 (아래쪽이 조금 더 짙다)
      const hq = Math.hypot(x, y - 0.1) / (R * 1.5);
      const halo = Math.pow(clamp(1 - hq), 1.1) * 0.95;
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, q * q)));
      const t = 0.5 + 0.4 * nz - 0.4 * y - 0.1 * x + (hash2(i, j, seed + 2) - 0.5) * 0.08 + (noise2(x * 5 + 3, y * 5 + 3, seed + 3) - 0.5) * 0.3;
      const c = snowRamp(clamp(t, 0.24, 1));
      const oa = body + halo * (1 - body);
      const p = (j * px + i) * 4;
      if (oa <= 0) continue;
      const H = [118, 146, 176];
      for (let k = 0; k < 3; k++) img.data[p + k] = (c[k] * body + H[k] * halo * (1 - body)) / oa;
      img.data[p + 3] = oa * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

export interface Sprites { far: HTMLCanvasElement[]; mid: HTMLCanvasElement[]; near: HTMLCanvasElement[]; clump: HTMLCanvasElement[] }
let cache: Sprites | null = null;
export function getSprites(): Sprites {
  const make = (n: number, px: number, s: number, soft: number, lumps: number) => Array.from({ length: n }, (_, i) => blob(px, s + i * 17, soft, lumps));
  return (cache ??= {
    far: make(4, 20, 101, 0.55, 0.25),
    mid: make(9, 40, 301, 0.24, 0.5),
    near: make(7, 56, 701, 0.42, 0.55),
    clump: make(5, 64, 911, 0.07, 0.34),
  });
}
/** 스프라이트 안에서 몸통이 차지하는 비율 보정 */
export const SPRITE_FIT = 1.72;
