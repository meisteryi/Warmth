/**
 * 재질 바탕(가죽·천·종이·대리석) 픽셀 계산 — 캔버스·DOM 없이 배열만 다룬다.
 * 메인 스레드와 Web Worker 가 같은 코드를 써서 결과가 비트 단위로 같다.
 * (import 없음: 워커와 node 검증 스크립트에서 그대로 불러 쓴다)
 */
export type BaseKind = 'leather' | 'cloth' | 'paper' | 'marbled' | 'printed';

export interface BaseSpec {
  w: number;
  h: number;
  kind: BaseKind;
  base: string;
  seed: number;
  roughness: number;
  wear?: number;
  marble?: [string, string, string];
  /** 거칠기·금속성 맵이 필요 없을 때(종이) */
  noOrm?: boolean;
}

export interface BasePixels {
  color: Uint8ClampedArray;
  orm: Uint8ClampedArray | null;
}

// ── 노이즈 ───────────────────────────────────────────────────
function hash2(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 주기 없는 값 노이즈 (가장 자주 불리므로 따로) */
function vn(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function valueNoise(x: number, y: number, seed = 0, period = 0): number {
  if (!period) return vn(x, y, seed);
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const w = (a: number) => ((a % period) + period) % period;
  const a = hash2(w(xi), w(yi), seed);
  const b = hash2(w(xi + 1), w(yi), seed);
  const c = hash2(w(xi), w(yi + 1), seed);
  const d = hash2(w(xi + 1), w(yi + 1), seed);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const FBM_NORM = [0, 1 - 0.5, 1 - 0.25, 1 - 0.125, 1 - 0.0625, 1 - 0.03125, 1 - 0.015625, 1 - 0.0078125, 1 - 0.00390625];

export function fbm(x: number, y: number, oct = 4, seed = 0, period = 0): number {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  if (!period) {
    for (let i = 0; i < oct; i++) {
      s += amp * vn(x * f, y * f, seed + i * 17);
      f *= 2;
      amp *= 0.5;
    }
  } else {
    for (let i = 0; i < oct; i++) {
      s += amp * valueNoise(x * f, y * f, seed + i * 17, period * f);
      f *= 2;
      amp *= 0.5;
    }
  }
  return s / (FBM_NORM[oct] ?? 1 - Math.pow(0.5, oct));
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 재질 바탕을 픽셀 단위로 계산 (색 얼룩 + 미세 결 + 가장자리 손때) */
export function paintBasePixels(spec: BaseSpec): BasePixels {
  const { w, h, kind } = spec;
  const color = new Uint8ClampedArray(w * h * 4);
  const orm = spec.noOrm ? null : new Uint8ClampedArray(w * h * 4);
  const [br, bg, bb] = hexToRgb(spec.base);
  const seed = spec.seed;
  const wear = spec.wear ?? 0.5;
  const sc = 64 / Math.max(w, h);
  const marble = spec.marble ? spec.marble.map(hexToRgb) : null;
  const roughness = spec.roughness;
  const isMarble = kind === 'marbled' && !!marble;
  const isLeather = kind === 'leather';
  const isCloth = kind === 'cloth' || kind === 'printed';
  for (let y = 0; y < h; y++) {
    const ey = Math.min(y, h - 1 - y) / h;
    const cy = Math.min(y, h - y) / h;
    const wy = (y % 4) < 2 ? 1 : 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = br;
      let g = bg;
      let b = bb;
      let rough = roughness;
      if (isMarble) {
        // 빗질 대리석(comb marbling): 도메인 워핑한 물결 띠
        const nx = x * sc * 0.9;
        const ny = y * sc * 0.9;
        const wx = fbm(nx * 0.7, ny * 0.7, 4, seed) * 6;
        const wyv = fbm(nx * 0.7 + 9, ny * 0.7 + 3, 4, seed + 5) * 6;
        const band = Math.sin((nx + wx) * 1.4 + Math.sin((ny + wyv) * 0.9) * 2.2);
        const vein = Math.abs(Math.sin((nx * 0.6 + wyv) * 3.1 + (ny + wx) * 0.4));
        const t = band * 0.5 + 0.5;
        const c0 = marble![0];
        const c1 = marble![1];
        const c2 = marble![2];
        r = c0[0] + (c2[0] - c0[0]) * (t > 0.5 ? (t - 0.5) * 2 : 0);
        g = c0[1] + (c2[1] - c0[1]) * (t > 0.5 ? (t - 0.5) * 2 : 0);
        b = c0[2] + (c2[2] - c0[2]) * (t > 0.5 ? (t - 0.5) * 2 : 0);
        if (vein < 0.12) {
          const k = 1 - vein / 0.12;
          r += (c1[0] - r) * k * 0.9;
          g += (c1[1] - g) * k * 0.9;
          b += (c1[2] - b) * k * 0.9;
        }
        const speck = vn(x * 0.9, y * 0.9, seed + 77);
        if (speck > 0.93) {
          r = c1[0];
          g = c1[1];
          b = c1[2];
        }
        rough = 0.55;
      } else {
        const blot = fbm(x * sc * 1.6, y * sc * 1.6, 4, seed) - 0.5; // 얼룩
        let detail = 0;
        if (isLeather) {
          // 가죽 모공 + 주름
          const pore = vn(x * 0.55, y * 0.55, seed + 3);
          const crease = Math.abs(fbm(x * sc * 5, y * sc * 5, 3, seed + 9) - 0.5);
          detail = (pore > 0.82 ? -0.06 : 0) + (crease < 0.035 ? -0.05 : 0) + (vn(x * 0.25, y * 0.25, seed + 4) - 0.5) * 0.05;
          rough = roughness + blot * 0.25;
        } else if (isCloth) {
          // 직조: 가로·세로 실이 엇갈리는 결
          const wx = (x % 4) < 2 ? 1 : 0;
          detail = (wx ^ wy ? 0.035 : -0.035) + (vn(x * 0.5, y * 0.08, seed + 6) - 0.5) * 0.08 + (vn(x * 0.08, y * 0.5, seed + 7) - 0.5) * 0.06;
          rough = roughness;
        } else {
          detail = (vn(x * 0.4, y * 0.4, seed + 2) - 0.5) * 0.04;
        }
        const k = blot * 0.16 + detail;
        r = br * (1 + k);
        g = bg * (1 + k);
        b = bb * (1 + k);
      }
      // 가장자리 손때 · 모서리 마모 (아주 은은하게)
      const ex = Math.min(x, w - 1 - x) / w;
      const edge = Math.min(ex, ey);
      const cx = Math.min(x, w - x) / w;
      // hypot ≥ 두 값 중 큰 값 → 9배가 1 이상이면 계산 없이 1 (결과 동일)
      const corner = Math.max(cx, cy) * 9 >= 1 ? 1 : Math.min(1, Math.hypot(cx, cy) * 9);
      let dark = edge < 0.03 ? (0.03 - edge) / 0.03 : 0;
      dark = dark * 0.22 * wear + (1 - corner) * 0.12 * wear;
      if (corner < 1) {
        // 모서리 스침 (밝게 해진 가죽)
        const scuff = (1 - corner) * (vn(x * 0.35, y * 0.35, seed + 11) > 0.55 ? 0.18 : 0) * wear;
        r = r * (1 - dark) + (255 - r) * scuff * 0.5;
        g = g * (1 - dark) + (255 - g) * scuff * 0.45;
        b = b * (1 - dark) + (255 - b) * scuff * 0.4;
      } else {
        r = r * (1 - dark);
        g = g * (1 - dark);
        b = b * (1 - dark);
      }
      color[i] = r;
      color[i + 1] = g;
      color[i + 2] = b;
      color[i + 3] = 255;
      if (orm) {
        orm[i] = 255;
        orm[i + 1] = rough * 255;
        orm[i + 3] = 255;
      }
    }
  }
  return { color, orm };
}

/** 캐시 키 */
export function baseKey(s: BaseSpec): string {
  return `${s.kind}|${s.w}x${s.h}|${s.base}|${s.seed}|${s.roughness}|${s.wear ?? ''}|${s.marble ? s.marble.join(',') : ''}|${s.noOrm ? 1 : 0}`;
}

// ── 책장 나무 · 노멀맵 타일 (textures.ts 에서 옮김, 계산 동일) ──────────
export type WoodKind = 'walnut' | 'walnutBack' | 'oak';
export type NormalKind = 'leather' | 'cloth' | 'paper' | 'wood';
export type TileJob = { tile: 'wood'; variant: WoodKind } | { tile: 'normal'; variant: NormalKind };
export type PaintJob = BaseSpec | TileJob;

export const WOOD_SIZE = { w: 1024, h: 256 };
export const normalTileSize = (kind: NormalKind) => (kind === 'cloth' ? 64 : 256);

export function woodPixels(kind: WoodKind): Uint8ClampedArray {
  const { w, h } = WOOD_SIZE;
  const data = new Uint8ClampedArray(w * h * 4);
  const base = kind === 'oak' ? [150, 106, 62] : kind === 'walnutBack' ? [62, 39, 25] : [92, 58, 36];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 나뭇결: 길이 방향(u)으로 늘어난 노이즈 + 물결치는 결 선
      const warp = fbm(x / 220, y / 26, 3, 2) * 14;
      const ring = Math.sin((y + warp) * 0.42 + fbm(x / 90, y / 40, 2, 5) * 6);
      const streak = fbm(x / 300, y / 5, 3, 11);
      const pore = vn(x / 1.6, y * 1.4, 13) > 0.86 ? -0.08 : 0;
      // 호두나무 특유의 짙은 심재 줄무늬와 밝은 결
      const figure = fbm(x / 160, y / 9, 4, 17);
      const dark = figure > 0.62 ? -(figure - 0.62) * 1.4 : 0;
      let k = ring * 0.09 + (streak - 0.5) * 0.46 + pore + dark;
      if (kind === 'walnutBack') {
        // 세로 판재 이음
        const seam = Math.abs(((y / h) * 4) % 1 - 0.0) < 0.012 ? -0.35 : 0;
        k += seam;
      }
      const i = (y * w + x) * 4;
      data[i] = base[0] * (1 + k);
      data[i + 1] = base[1] * (1 + k * 1.05);
      data[i + 2] = base[2] * (1 + k * 1.1);
      data[i + 3] = 255;
    }
  }
  return data;
}

function heightToNormalPixels(hf: Float32Array, n: number, strength: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(n * n * 4);
  const at = (x: number, y: number) => hf[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * n + x) * 4;
      data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  return data;
}

export function normalTilePixels(kind: NormalKind): Uint8ClampedArray {
  const n = normalTileSize(kind);
  const hf = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let v = 0;
      if (kind === 'leather') {
        // 셀 모양 가죽 결: 주기 노이즈를 접어서 주름 골을 만든다
        const a = fbm(x / 16, y / 16, 3, 3, n / 16);
        const b = fbm(x / 6, y / 6, 2, 8, n / 6);
        v = 1 - Math.abs(a - 0.5) * 2;
        v = Math.pow(v, 3) * 0.8 + b * 0.25;
      } else if (kind === 'cloth') {
        const u = Math.sin((x / n) * Math.PI * 2 * 16);
        const w = Math.sin((y / n) * Math.PI * 2 * 16);
        const over = ((Math.floor((x / n) * 16) + Math.floor((y / n) * 16)) % 2) === 0;
        v = (over ? u * 0.5 + 0.5 : w * 0.5 + 0.5) * 0.8 + valueNoise(x / 3, y / 3, 1, n / 3) * 0.2;
      } else if (kind === 'wood') {
        v = fbm(x / 64, y / 4, 3, 21, n / 64) * 0.7 + valueNoise(x / 2, y / 8, 4, n / 2) * 0.3;
      } else {
        v = fbm(x / 8, y / 8, 3, 5, n / 8);
      }
      hf[y * n + x] = v;
    }
  }
  const strength = kind === 'leather' ? 2.2 : kind === 'cloth' ? 1.6 : kind === 'wood' ? 1.2 : 0.6;
  return heightToNormalPixels(hf, n, strength);
}

export function jobKey(j: PaintJob): string {
  return 'tile' in j ? `tile|${j.tile}|${j.variant}` : baseKey(j);
}

export function runJob(j: PaintJob): BasePixels {
  if ('tile' in j) return { color: j.tile === 'wood' ? woodPixels(j.variant) : normalTilePixels(j.variant), orm: null };
  return paintBasePixels(j);
}
