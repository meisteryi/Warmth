/**
 * 캔버스 텍스처 공용 도구
 * - Painter: 색(color) 캔버스와 재질(orm: G=거칠기, B=금속성) 캔버스를 함께 칠한다.
 *   금박은 color 에 박 색, orm 에 금속성 1·낮은 거칠기로 기록되어 조명에 따라 은은하게 반짝인다.
 */
import { FOIL_COLORS, type Foil } from '../designs';
import { mulberry32 } from '../random';
import { perfAdd } from '../perf';
import { paintBasePixels, hexToRgb, type BaseKind, type BaseSpec } from './basePaint';
import { takeBase } from './basePool';

export type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: false }) as Ctx;
  return { canvas, ctx };
}

/** 버려지는 재질 캔버스 대신 쓰는 1×1 캔버스 (Painter 는 재질 캔버스를 읽지 않는다) */
let sink: Ctx | null = null;
export function sinkCtx(): Ctx {
  if (!sink) sink = makeCanvas(1, 1).ctx;
  return sink;
}

// ── 노이즈 (basePaint 와 같은 구현) ──────────────────────────
export { valueNoise, fbm } from './basePaint';

// ── 색 ───────────────────────────────────────────────────────
export { hexToRgb };
export const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
export function shade(hex: string, k: number, alpha = 1): string {
  const [r, g, b] = hexToRgb(hex);
  if (k >= 0) return rgb(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k, alpha);
  return rgb(r * (1 + k), g * (1 + k), b * (1 + k), alpha);
}
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgb(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}

export function isLightColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
}

/** mix와 같지만 #rrggbb로 돌려준다 (hexToRgb로 다시 읽는 곳에 쓰기 위해) */
export function mixHex(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return '#' + [0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0')).join('');
}

// ── 바탕 재질 ────────────────────────────────────────────────
export type { BaseKind, BaseSpec };

export function baseSpec(
  w: number,
  h: number,
  kind: BaseKind,
  base: string,
  opts: { seed: number; roughness: number; wear?: number; marble?: [string, string, string]; noOrm?: boolean }
): BaseSpec {
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)), kind, base, seed: opts.seed, roughness: opts.roughness, wear: opts.wear, marble: opts.marble, noOrm: opts.noOrm };
}

/** 재질 바탕을 칠한다 (색 얼룩 + 미세 결 + 가장자리 손때). 워커가 미리 계산해 두었으면 그 결과를 쓴다 */
export function paintBaseSpec(color: Ctx, orm: Ctx | null, spec: BaseSpec) {
  const t0 = performance.now();
  const pre = takeBase(spec);
  const px = pre ?? paintBasePixels(spec);
  const { w, h } = spec;
  color.putImageData(new ImageData(px.color as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  if (orm && px.orm) orm.putImageData(new ImageData(px.orm as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  perfAdd(pre ? `paintBase.pre.${spec.kind}` : `paintBase.${spec.kind}`, performance.now() - t0);
}

/** (예전 호출 형태) */
export function paintBase(
  color: Ctx,
  orm: Ctx,
  w: number,
  h: number,
  kind: BaseKind,
  base: string,
  opts: { seed: number; roughness: number; wear?: number; marble?: [string, string, string] }
) {
  paintBaseSpec(color, orm, baseSpec(w, h, kind, base, opts));
}

// ── Painter ─────────────────────────────────────────────────
export class Painter {
  readonly rnd: () => number;
  /** 밝은 바탕(아이보리·라벤더 등): 박을 어두운 톤으로, 압인 그림자를 진하게 해서 읽히게 */
  lightBase = false;
  constructor(
    public c: Ctx,
    public m: Ctx,
    public w: number,
    public h: number,
    public foil: Foil,
    seed: number,
    /** 1 = 기준 해상도(가로 512) 대비 배율 */
    public s: number
  ) {
    this.rnd = mulberry32(Math.floor(seed * 1e9) ^ 0x9e3779b9);
  }

  private foilStyle(ctx: Ctx, y0: number, y1: number) {
    const f = FOIL_COLORS[this.foil];
    const g = ctx.createLinearGradient(0, y0, this.w * 0.3, y1);
    const [hi, lo] = this.lightBase ? [mixHex(f.dark, f.base, 0.35), mixHex(f.dark, '#1A1008', 0.35)] : [f.light, f.base];
    g.addColorStop(0, hi);
    g.addColorStop(0.35, lo);
    g.addColorStop(0.7, hi);
    g.addColorStop(1, lo);
    return g;
  }

  /** 박의 ORM 값: 밝은 바탕에서는 금속성을 낮춰 주변 반사로 하얗게 뜨지 않게 */
  private foilOrm(rough: number) {
    return this.lightBase ? `rgb(255,${Math.round(Math.max(rough, 0.5) * 255)},120)` : `rgb(255,${Math.round(rough * 255)},255)`;
  }

  /** 박(foil) 칠하기: path 콜백을 두 캔버스에 모두 적용 */
  gild(path: (ctx: Ctx) => void, mode: 'fill' | 'stroke' = 'fill', lw = 2, opts: { rough?: number; alpha?: number } = {}) {
    const rough = opts.rough ?? 0.3;
    for (const [ctx, isOrm] of [
      [this.c, false],
      [this.m, true],
    ] as [Ctx, boolean][]) {
      ctx.save();
      ctx.globalAlpha = opts.alpha ?? 1;
      ctx.beginPath();
      path(ctx);
      const style = isOrm ? this.foilOrm(rough) : this.foilStyle(ctx, 0, this.h);
      ctx.lineWidth = lw * this.s;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (this.lightBase && !isOrm) {
        ctx.shadowColor = 'rgba(45,30,18,0.55)';
        ctx.shadowOffsetX = 0.6 * this.s;
        ctx.shadowOffsetY = 0.8 * this.s;
        ctx.shadowBlur = 0.8 * this.s;
      }
      if (mode === 'fill') {
        ctx.fillStyle = style;
        ctx.fill();
      } else {
        ctx.strokeStyle = style;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** 잉크·가죽 패치 등 비금속 칠 */
  paint(path: (ctx: Ctx) => void, color: string | CanvasGradient, mode: 'fill' | 'stroke' = 'fill', lw = 2, rough = 0.7) {
    for (const [ctx, isOrm] of [
      [this.c, false],
      [this.m, true],
    ] as [Ctx, boolean][]) {
      ctx.save();
      ctx.beginPath();
      path(ctx);
      const style = isOrm ? `rgb(255,${Math.round(rough * 255)},0)` : color;
      ctx.lineWidth = lw * this.s;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (mode === 'fill') {
        ctx.fillStyle = style;
        ctx.fill();
      } else {
        ctx.strokeStyle = style;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** 색 캔버스에만 (음영, 블라인드 압인 그림자 등) */
  tint(path: (ctx: Ctx) => void, color: string, mode: 'fill' | 'stroke' = 'fill', lw = 2) {
    const ctx = this.c;
    ctx.save();
    ctx.beginPath();
    path(ctx);
    ctx.lineWidth = lw * this.s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (mode === 'fill') {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 금박 글자 (약간 눌린 압인 그림자 포함) */
  gildText(text: string, x: number, y: number, font: string, align: CanvasTextAlign = 'center', opts: { rotate?: number; maxW?: number } = {}) {
    const draw = (ctx: Ctx, style: string | CanvasGradient, dx = 0, dy = 0) => {
      ctx.save();
      ctx.translate(x + dx, y + dy);
      if (opts.rotate) ctx.rotate(opts.rotate);
      ctx.font = font;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = style;
      ctx.fillText(text, 0, 0, opts.maxW);
      ctx.restore();
    };
    if (this.lightBase) {
      // 밝은 천 위에서는 눌린 홈의 그늘이 더 짙게 보인다
      draw(this.c, 'rgba(40,26,16,0.7)', 0.7 * this.s, 0.9 * this.s);
      draw(this.c, 'rgba(40,26,16,0.35)', -0.4 * this.s, -0.3 * this.s);
    } else draw(this.c, 'rgba(0,0,0,0.35)', 0.8 * this.s, 1 * this.s);
    draw(this.c, this.foilStyle(this.c, 0, this.h));
    draw(this.m, this.foilOrm(0.28));
  }

  /** 세로쓰기(한글) — 글자를 위에서 아래로 바로 세워 쌓는다 */
  gildVertical(text: string, cx: number, top: number, bottom: number, maxW: number, family: string, weight = 700) {
    const chars = [...text].filter((ch) => ch !== ' ');
    const gaps = [...text].length - chars.length;
    const n = chars.length + gaps * 0.4;
    const size = Math.min(maxW * 0.86, ((bottom - top) / n) * 0.9);
    const step = (bottom - top) / n;
    let y = top + step / 2;
    for (const ch of [...text]) {
      if (ch === ' ') {
        y += step * 0.4;
        continue;
      }
      this.gildText(ch, cx, y, `${weight} ${size}px ${family}`);
      y += step;
    }
    return size;
  }
}

// ── 기본 도형 ───────────────────────────────────────────────
export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function star(ctx: Ctx, cx: number, cy: number, r: number, points = 5, inner = 0.45, rot = -Math.PI / 2) {
  for (let i = 0; i < points * 2; i++) {
    const rr = i % 2 === 0 ? r : r * inner;
    const a = rot + (i * Math.PI) / points;
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** 잎사귀 (끝이 뾰족한 아몬드형) */
export function leaf(ctx: Ctx, x: number, y: number, len: number, wid: number, ang: number) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const P = (u: number, v: number) => [x + u * c - v * s, y + u * s + v * c] as const;
  const [ax, ay] = P(0, 0);
  const [bx, by] = P(len, 0);
  const [c1x, c1y] = P(len * 0.35, -wid);
  const [c2x, c2y] = P(len * 0.75, -wid * 0.7);
  const [c3x, c3y] = P(len * 0.75, wid * 0.7);
  const [c4x, c4y] = P(len * 0.35, wid);
  ctx.moveTo(ax, ay);
  ctx.bezierCurveTo(c1x, c1y, c2x, c2y, bx, by);
  ctx.bezierCurveTo(c3x, c3y, c4x, c4y, ax, ay);
  ctx.closePath();
}

/** 꽃 (n장 꽃잎) */
export function flower(ctx: Ctx, cx: number, cy: number, r: number, petals = 5, rot = 0, petalW = 0.55) {
  for (let i = 0; i < petals; i++) {
    const a = rot + (i * Math.PI * 2) / petals;
    leaf(ctx, cx, cy, r, r * petalW, a);
  }
}

/** 장미: 겹겹이 말린 꽃잎 (선 위주) */
export function roseStroke(ctx: Ctx, cx: number, cy: number, r: number) {
  for (let k = 0; k < 4; k++) {
    const rr = r * (0.28 + k * 0.24);
    const a0 = k * 1.3;
    ctx.moveTo(cx + Math.cos(a0) * rr, cy + Math.sin(a0) * rr);
    for (let i = 1; i <= 5; i++) {
      const a1 = a0 + (i * Math.PI * 2) / 5;
      const am = a1 - Math.PI / 5;
      ctx.quadraticCurveTo(cx + Math.cos(am) * rr * 1.22, cy + Math.sin(am) * rr * 1.22, cx + Math.cos(a1) * rr, cy + Math.sin(a1) * rr);
    }
  }
  ctx.moveTo(cx + r * 0.12, cy);
  ctx.arc(cx, cy, r * 0.12, 0, Math.PI * 1.6);
}

export function crescent(ctx: Ctx, cx: number, cy: number, r: number, phase = 0.55, rot = -0.5) {
  // 바깥 원호 + 안쪽으로 파인 원호
  const off = r * phase;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.moveTo(0, -r);
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, true);
  const rr = Math.hypot(off, r);
  const a = Math.atan2(r, off);
  ctx.arc(-off, 0, rr, a, -a, true);
  ctx.restore();
  ctx.closePath();
}

export function heart(ctx: Ctx, cx: number, cy: number, s: number) {
  ctx.moveTo(cx, cy + s * 0.35);
  ctx.bezierCurveTo(cx - s * 0.95, cy - s * 0.25, cx - s * 0.45, cy - s * 0.95, cx, cy - s * 0.42);
  ctx.bezierCurveTo(cx + s * 0.45, cy - s * 0.95, cx + s * 0.95, cy - s * 0.25, cx, cy + s * 0.35);
  ctx.closePath();
}

/** 소용돌이 덩굴 (필리그리·코너 장식) */
export function scroll(ctx: Ctx, x: number, y: number, r: number, turns = 1.4, dir = 1, rot = 0) {
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = rot + dir * t * turns * Math.PI * 2;
    const rr = r * (1 - t * 0.85);
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
}

export function snowflake(ctx: Ctx, cx: number, cy: number, r: number) {
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const ex = cx + Math.cos(a) * r;
    const ey = cy + Math.sin(a) * r;
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    for (const f of [0.45, 0.72]) {
      const bx = cx + Math.cos(a) * r * f;
      const by = cy + Math.sin(a) * r * f;
      const bl = r * (f === 0.45 ? 0.3 : 0.2);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a + 0.75) * bl, by + Math.sin(a + 0.75) * bl);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a - 0.75) * bl, by + Math.sin(a - 0.75) * bl);
    }
  }
}

export function mapleLeaf(ctx: Ctx, cx: number, cy: number, s: number, rot = 0) {
  const pts: [number, number][] = [
    [0, -1], [0.14, -0.62], [0.42, -0.78], [0.36, -0.42], [0.82, -0.5], [0.66, -0.22], [0.92, -0.02],
    [0.5, 0.08], [0.56, 0.32], [0.14, 0.2], [0.06, 0.58], [0.02, 0.92],
  ];
  const all = [...pts, ...pts.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  all.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * s, y * s) : ctx.lineTo(x * s, y * s)));
  ctx.restore();
  ctx.closePath();
}

/** 프레임: 사각 괘선 (단·복선) */
export function rectFrame(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.rect(x, y, w, h);
}

/** 모서리 꽃장식(플러론) */
export function fleuron(ctx: Ctx, cx: number, cy: number, s: number, rot = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  leaf(ctx, 0, 0, s, s * 0.32, -Math.PI / 2);
  leaf(ctx, 0, 0, s * 0.75, s * 0.26, -Math.PI / 2 - 0.8);
  leaf(ctx, 0, 0, s * 0.75, s * 0.26, -Math.PI / 2 + 0.8);
  ctx.moveTo(s * 0.16, s * 0.18);
  ctx.arc(0, s * 0.18, s * 0.16, 0, Math.PI * 2);
  ctx.restore();
}

export const FONT_SERIF_KO = "'Gowun Batang', 'Noto Serif KR', serif";
export const FONT_SERIF_EN = "'Cormorant Garamond', 'Gowun Batang', Georgia, serif";
export const FONT_CAPS = "'Cinzel', 'Cormorant Garamond', Georgia, serif";
