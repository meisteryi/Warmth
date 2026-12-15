/**
 * 책 속지 그리기 — 조판 결과(ReaderPage)를 캔버스에 그린다.
 *
 * - 종이: 따뜻한 아이보리 + 아주 옅은 섬유 결 + 가장자리·제본선(거터) 음영. 글자 대비를 해치지 않도록 질감은 4% 이내.
 * - 글자: 화면에 보이는 크기에 맞춘 해상도로 그려서(렌더 단계가 결정) 흐려지지 않게 한다.
 * - 디자인별 차이는 테두리·장식·강조색에만 주고, 본문 색과 크기는 모든 책이 같다.
 * - 사진은 흰 여백(매트)과 모서리 고정 띠를 둘러 인화해 붙인 느낌으로 그린다.
 */
import { HIGHLIGHT_COLORS } from '../../emotional-memories/highlights';
import type { BookDesign } from '../designs';
import { FOIL_COLORS } from '../designs';
import type { BookKind } from '../types';
import type { FontRole, InkTone, PageItem, ReaderPage, ReaderPhoto } from '../reader/types';
import { ROLE_SPECS, cssFont } from '../reader/fonts';
import { prewarmBases, hasBase } from './basePool';
import { makeCanvas, sinkCtx, paintBaseSpec, baseSpec, type BaseSpec, Painter, mixHex, isLightColor, fleuron, star, leaf, heart, snowflake, roundRect, flower, hexToRgb, type Ctx } from './canvasKit';
import { drawKindSymbol } from './patterns';
import { mulberry32, hashString } from '../random';

// ── 디자인별 속지 테마 ──────────────────────────────────────
export type BorderStyle = 'double' | 'single' | 'corners' | 'dotted' | 'none';
export type OrnamentStyle = 'fleuron' | 'star' | 'leaf' | 'diamond' | 'heart' | 'snow' | 'flower' | 'wave';

export interface PageTheme {
  design: BookDesign;
  kind: BookKind;
  paper: string;
  /** 장식·제목 강조색 (충분히 어둡게) */
  accent: string;
  ink: string;
  muted: string;
  faint: string;
  me: string;
  partner: string;
  link: string;
  border: BorderStyle;
  ornament: OrnamentStyle;
}

const ORNAMENT_BY_PATTERN: Record<string, OrnamentStyle> = {
  victorianRose: 'flower', constellation: 'star', botanical: 'leaf', classicPanel: 'fleuron', lace: 'flower',
  ditsyFloral: 'flower', crest: 'fleuron', moonPhases: 'star', meadow: 'leaf', nouveau: 'leaf', sunburst: 'star',
  marbleQuarter: 'diamond', mapleLeaves: 'leaf', snowflake: 'snow', filigree: 'fleuron', waves: 'wave',
  wildflowers: 'flower', hearts: 'heart', astrolabe: 'star', minimalRule: 'diamond', lattice: 'diamond',
};
const BORDER_BY_PATTERN: Record<string, BorderStyle> = {
  victorianRose: 'double', constellation: 'dotted', botanical: 'corners', classicPanel: 'double', lace: 'dotted',
  ditsyFloral: 'corners', crest: 'double', moonPhases: 'single', meadow: 'corners', nouveau: 'single', sunburst: 'single',
  marbleQuarter: 'double', mapleLeaves: 'corners', snowflake: 'dotted', filigree: 'corners', waves: 'single',
  wildflowers: 'corners', hearts: 'dotted', astrolabe: 'double', minimalRule: 'none', lattice: 'single',
};

function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function pageTheme(d: BookDesign, kind: BookKind): PageTheme {
  // 표지색에서 강조색을 뽑되 아이보리 위에서 읽히도록 어둡게
  let accent = isLightColor(d.base) ? mixHex(d.secondary, '#2A1A12', 0.45) : mixHex(d.base, '#2A1A12', 0.12);
  for (let i = 0; i < 4 && luminance(accent) > 0.32; i++) accent = mixHex(accent, '#2A1A12', 0.3);
  return {
    design: d,
    kind,
    paper: '#F6EEDC',
    accent,
    ink: '#2B211A',
    muted: '#5E5044',
    faint: '#8C7C6A',
    me: '#8A4A2C',
    partner: '#2F5F62',
    link: '#2F4F7A',
    border: BORDER_BY_PATTERN[d.pattern] ?? 'single',
    ornament: ORNAMENT_BY_PATTERN[d.pattern] ?? 'fleuron',
  };
}

const toneColor = (th: PageTheme, t: InkTone | undefined) =>
  t === 'muted' ? th.muted : t === 'faint' ? th.faint : t === 'accent' ? th.accent : t === 'me' ? th.me : t === 'partner' ? th.partner : t === 'link' ? th.link : th.ink;

// ── 사진 ────────────────────────────────────────────────────
type Drawable = HTMLImageElement | HTMLCanvasElement | ImageBitmap;
interface PhotoEntry {
  state: 'loading' | 'ok' | 'error';
  img: Drawable | null;
  aspect: number | null;
  promise: Promise<void>;
}

/** 프리뷰 전용 사진: 'preview-photo://<seed>?a=<가로/세로>' → 결정적으로 그린 풍경·정물 그림 */
export function drawPreviewPhoto(src: string, maxPx = 900): HTMLCanvasElement {
  const m = /^preview-photo:\/\/([^?]+)(?:\?(.*))?$/.exec(src);
  const seedStr = m?.[1] ?? 'x';
  const params = new URLSearchParams(m?.[2] ?? '');
  const a = Math.max(0.3, Math.min(3.5, parseFloat(params.get('a') ?? '1.333') || 1.333));
  const w = a >= 1 ? maxPx : Math.round(maxPx * a);
  const h = a >= 1 ? Math.round(maxPx / a) : maxPx;
  const { canvas, ctx } = makeCanvas(w, h);
  const rnd = mulberry32(hashString(seedStr));
  const scene = Math.floor(rnd() * 4);
  const palettes = [
    ['#F2C9A0', '#E89B7B', '#6F8FAF', '#2E4A62', '#F7E6C4'],
    ['#BFD8E8', '#8FB3CF', '#5B8A72', '#2F4A3A', '#F3EBD9'],
    ['#F7D9C4', '#D9A5B3', '#8E7DBE', '#3E3A5D', '#FFF4E0'],
    ['#E7E2C8', '#C9B98F', '#8C6A4F', '#4A3426', '#FAF3E3'],
  ];
  const pal = palettes[Math.floor(rnd() * palettes.length)];
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, pal[0]);
  sky.addColorStop(1, pal[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  if (scene === 0 || scene === 1) {
    // 해 + 산/바다
    ctx.fillStyle = pal[4];
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(w * (0.2 + rnd() * 0.6), h * (0.22 + rnd() * 0.15), Math.min(w, h) * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    for (let layer = 0; layer < 3; layer++) {
      ctx.fillStyle = mixHex(pal[2], pal[3], layer / 2);
      ctx.beginPath();
      const base = h * (0.5 + layer * 0.14);
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += w / 24) ctx.lineTo(x, base - Math.sin(x / w * (3 + layer) + rnd() * 6) * h * 0.08 - rnd() * h * 0.03);
      ctx.lineTo(w, h);
      ctx.fill();
    }
  } else if (scene === 2) {
    // 창가 정물: 컵과 꽃
    ctx.fillStyle = mixHex(pal[3], '#000000', 0.1);
    ctx.fillRect(0, h * 0.68, w, h * 0.32);
    ctx.fillStyle = pal[4];
    roundRect(ctx, w * 0.38, h * 0.42, w * 0.2, h * 0.3, w * 0.03);
    ctx.fill();
    ctx.strokeStyle = pal[4];
    ctx.lineWidth = w * 0.02;
    ctx.beginPath();
    ctx.arc(w * 0.6, h * 0.55, h * 0.07, -1.2, 1.2);
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = [pal[1], pal[2], '#F4D35E'][i % 3];
      ctx.beginPath();
      flower(ctx, w * (0.18 + i * 0.16), h * (0.2 + rnd() * 0.15), Math.min(w, h) * 0.05, 5, rnd(), 0.6);
      ctx.fill();
    }
  } else {
    // 밤하늘 · 불빛
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, pal[3]);
    g.addColorStop(1, pal[2]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(255,240,200,${0.3 + rnd() * 0.7})`;
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h * 0.7, 1 + rnd() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = pal[0];
    for (let i = 0; i < 9; i++) {
      const bx = (i / 9) * w;
      const bh = h * (0.15 + rnd() * 0.25);
      ctx.fillStyle = mixHex(pal[3], '#000000', 0.4);
      ctx.fillRect(bx, h - bh, w / 9 - 3, bh);
      ctx.fillStyle = '#F6D88A';
      for (let k = 0; k < 4; k++) if (rnd() > 0.5) ctx.fillRect(bx + 6 + rnd() * (w / 9 - 18), h - bh + 8 + rnd() * (bh - 20), 5, 7);
    }
  }
  // 필름 질감
  const grain = ctx.getImageData(0, 0, w, h);
  const r2 = mulberry32(hashString(seedStr) ^ 77);
  for (let i = 0; i < grain.data.length; i += 4) {
    const n = (r2() - 0.5) * 16;
    grain.data[i] += n;
    grain.data[i + 1] += n;
    grain.data[i + 2] += n;
  }
  ctx.putImageData(grain, 0, 0);
  return canvas;
}

export function previewPhotoAspect(src: string): number | null {
  const m = /^preview-photo:\/\/[^?]+\?(.*)$/.exec(src);
  if (!m) return null;
  const a = parseFloat(new URLSearchParams(m[1]).get('a') ?? '');
  return Number.isFinite(a) && a > 0 ? a : null;
}

/** 사진 불러오기 · 비율 확인 · 크기 줄이기 (책을 닫으면 clear) */
export class PhotoStore {
  private map = new Map<string, PhotoEntry>();
  /** 긴 변 최대 픽셀 — 텍스처 해상도보다 크게 들고 있을 필요가 없다 */
  constructor(private maxPx = 1400) {}

  load(src: string): Promise<void> {
    const hit = this.map.get(src);
    if (hit) return hit.promise;
    const e: PhotoEntry = { state: 'loading', img: null, aspect: null, promise: Promise.resolve() };
    this.map.set(src, e);
    if (src.startsWith('preview-photo://')) {
      e.img = drawPreviewPhoto(src, Math.min(900, this.maxPx));
      e.aspect = e.img.width / e.img.height;
      e.state = 'ok';
      return e.promise;
    }
    e.promise = new Promise<void>((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
      const done = (ok: boolean) => {
        if (ok && img.naturalWidth > 0) {
          e.aspect = img.naturalWidth / img.naturalHeight;
          e.img = this.shrink(img);
          e.state = 'ok';
        } else e.state = 'error';
        resolve();
      };
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.src = src;
      setTimeout(() => e.state === 'loading' && done(false), 8000);
    });
    return e.promise;
  }

  private shrink(img: HTMLImageElement): Drawable {
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    if (long <= this.maxPx) return img;
    const k = this.maxPx / long;
    const { canvas, ctx } = makeCanvas(img.naturalWidth * k, img.naturalHeight * k);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  /** 조판 전에 비율을 채운다 (최대 timeoutMs 대기, 실패하면 4:3) */
  async fillAspects(photos: ReaderPhoto[], timeoutMs = 3000): Promise<void> {
    const need = photos.filter((p) => !p.aspect);
    for (const p of need) {
      const a = previewPhotoAspect(p.src);
      if (a) p.aspect = a;
    }
    const rest = need.filter((p) => !p.aspect);
    if (!rest.length) return;
    await Promise.race([Promise.all(rest.map((p) => this.load(p.src))), new Promise((r) => setTimeout(r, timeoutMs))]);
    for (const p of rest) p.aspect = this.map.get(p.src)?.aspect ?? 4 / 3;
  }

  get(src: string): PhotoEntry | undefined {
    return this.map.get(src);
  }

  ready(srcs: string[]): boolean {
    return srcs.every((s) => this.map.get(s)?.state !== 'loading' && this.map.has(s));
  }

  clear() {
    for (const e of this.map.values()) if (e.img && 'close' in e.img) (e.img as ImageBitmap).close();
    this.map.clear();
  }
}

export function photoSrcsOf(page: ReaderPage): string[] {
  const out: string[] = [];
  for (const it of page.items) if (it.t === 'photo') out.push(it.photo.src);
  return out;
}

// ── 종이 바탕 (해상도별로 한 장씩 만들어 재사용) ──────────────
const paperCache = new Map<string, HTMLCanvasElement>();
export function paperBaseSpec(w: number, h: number, paper: string): BaseSpec {
  return baseSpec(w, h, 'paper', paper, { seed: 913, roughness: 0.9, wear: 0.08, noOrm: true });
}

export function hasPaperBase(w: number, h: number, paper: string) {
  return paperCache.has(`${w}x${h}:${paper}`);
}

/** 종이 바탕을 워커로 미리 (쪽을 그리기 전에) */
export function prewarmPaper(w: number, h: number, paper: string, urgent = false): Promise<void> {
  if (paperCache.has(`${w}x${h}:${paper}`)) return Promise.resolve();
  return prewarmBases([paperBaseSpec(w, h, paper)], urgent);
}

/** 정확한 해상도의 종이가 준비되면 알림 (임시로 늘린 종이를 쓴 쪽을 다시 그리도록) */
const paperListeners = new Set<() => void>();
export function onPaperReady(cb: () => void) {
  paperListeners.add(cb);
  return () => paperListeners.delete(cb);
}

/**
 * 종이 바탕: 같은 해상도가 있으면 그대로, 워커가 계산해 두었으면 그것으로.
 * 둘 다 없고 다른 해상도의 같은 종이가 있으면 그것을 늘려 잠시 쓰고(쪽 넘김이 멈추지 않게) 정확한 것은 워커에 맡긴다.
 */
function paperBase(w: number, h: number, paper: string, allowApprox = true): { canvas: HTMLCanvasElement; exact: boolean } {
  const key = `${w}x${h}:${paper}`;
  const hit = paperCache.get(key);
  if (hit) {
    // 최근 사용 순서 유지
    paperCache.delete(key);
    paperCache.set(key, hit);
    return { canvas: hit, exact: true };
  }
  const spec = paperBaseSpec(w, h, paper);
  if (allowApprox && !hasBase(spec)) {
    let near: HTMLCanvasElement | null = null;
    for (const [k, c] of paperCache) {
      if (!k.endsWith(`:${paper}`)) continue;
      if (Math.abs(c.width / c.height - w / h) > 0.02) continue;
      if (!near || Math.abs(c.width - w) < Math.abs(near.width - w)) near = c;
    }
    if (near) {
      const A = makeCanvas(w, h);
      A.ctx.imageSmoothingQuality = 'high';
      A.ctx.drawImage(near, 0, 0, w, h);
      void prewarmBases([spec]).then(() => {
        // 실제 교체는 쪽을 다시 그릴 때(한가할 때) — 여기서는 알리기만
        if (hasBase(spec)) for (const cb of paperListeners) cb();
      });
      return { canvas: A.canvas, exact: false };
    }
  }
  if (paperCache.size >= 4) paperCache.delete(paperCache.keys().next().value as string);
  const C = makeCanvas(w, h);
  paintBaseSpec(C.ctx, null, spec);
  // 얼룩은 아주 옅게만 남긴다 (글자 대비 우선)
  C.ctx.globalAlpha = 0.72;
  C.ctx.fillStyle = paper;
  C.ctx.fillRect(0, 0, w, h);
  C.ctx.globalAlpha = 1;
  // 섬유 결: 짧고 옅은 선
  const rnd = mulberry32(4242);
  const ctx = C.ctx;
  ctx.lineCap = 'round';
  const n = Math.round((w * h) / 2600);
  for (let i = 0; i < n; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const a = rnd() * Math.PI;
    const l = (2 + rnd() * 7) * (w / 1000);
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(120,96,60,0.06)' : 'rgba(255,255,245,0.10)';
    ctx.lineWidth = Math.max(0.5, w / 1400);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  paperCache.set(key, C.canvas);
  return { canvas: C.canvas, exact: true };
}

/** 가장자리 음영 · 제본선 그림자 (gutter: 'left' = 오른쪽 쪽의 안쪽) */
function paperShading(ctx: Ctx, w: number, h: number, gutter: 'left' | 'right' | 'none') {
  // 바깥 가장자리 아주 옅은 바램
  const edge = (x0: number, y0: number, x1: number, y1: number, a: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, `rgba(150,112,62,${a})`);
    g.addColorStop(1, 'rgba(150,112,62,0)');
    return g;
  };
  const e = w * 0.035;
  ctx.fillStyle = edge(0, 0, 0, e, 0.12);
  ctx.fillRect(0, 0, w, e);
  ctx.fillStyle = edge(0, h, 0, h - e, 0.12);
  ctx.fillRect(0, h - e, w, e);
  if (gutter !== 'right') {
    ctx.fillStyle = edge(w, 0, w - e, 0, 0.12);
    ctx.fillRect(w - e, 0, e, h);
  }
  if (gutter !== 'left') {
    ctx.fillStyle = edge(0, 0, e, 0, 0.12);
    ctx.fillRect(0, 0, e, h);
  }
  if (gutter === 'none') return;
  // 제본선: 안쪽으로 말려 들어가며 어두워짐
  const gw = w * 0.11;
  const gx0 = gutter === 'left' ? 0 : w;
  const gx1 = gutter === 'left' ? gw : w - gw;
  const g = ctx.createLinearGradient(gx0, 0, gx1, 0);
  g.addColorStop(0, 'rgba(70,48,26,0.30)');
  g.addColorStop(0.18, 'rgba(70,48,26,0.14)');
  g.addColorStop(0.55, 'rgba(70,48,26,0.04)');
  g.addColorStop(1, 'rgba(70,48,26,0)');
  ctx.fillStyle = g;
  ctx.fillRect(Math.min(gx0, gx1), 0, gw, h);
}

// ── 장식 ─────────────────────────────────────────────────────
function ornamentGlyph(ctx: Ctx, th: PageTheme, cx: number, cy: number, s: number) {
  ctx.beginPath();
  switch (th.ornament) {
    case 'star':
      star(ctx, cx, cy, s * 0.55, 5, 0.45);
      ctx.fill();
      return;
    case 'leaf':
      leaf(ctx, cx, cy, s * 0.7, s * 0.25, Math.PI);
      leaf(ctx, cx, cy, s * 0.7, s * 0.25, 0);
      ctx.fill();
      return;
    case 'heart':
      heart(ctx, cx, cy - s * 0.25, s * 0.55);
      ctx.fill();
      return;
    case 'snow':
      ctx.lineWidth = Math.max(1, s * 0.08);
      snowflake(ctx, cx, cy, s * 0.5);
      ctx.stroke();
      return;
    case 'flower':
      flower(ctx, cx, cy, s * 0.5, 5, -Math.PI / 2, 0.6);
      ctx.fill();
      return;
    case 'wave':
      ctx.lineWidth = Math.max(1, s * 0.09);
      ctx.moveTo(cx - s * 0.7, cy);
      ctx.bezierCurveTo(cx - s * 0.35, cy - s * 0.35, cx - s * 0.1, cy + s * 0.35, cx, cy);
      ctx.bezierCurveTo(cx + s * 0.1, cy - s * 0.35, cx + s * 0.35, cy + s * 0.35, cx + s * 0.7, cy);
      ctx.stroke();
      return;
    case 'diamond':
      ctx.moveTo(cx, cy - s * 0.4);
      ctx.lineTo(cx + s * 0.3, cy);
      ctx.lineTo(cx, cy + s * 0.4);
      ctx.lineTo(cx - s * 0.3, cy);
      ctx.closePath();
      ctx.fill();
      return;
    default:
      fleuron(ctx, cx, cy + s * 0.2, s * 0.6);
      ctx.fill();
  }
}

function drawRule(ctx: Ctx, th: PageTheme, x: number, y: number, w: number, style: 'ornament' | 'line' | 'dots' | 'short', k: number) {
  ctx.save();
  ctx.strokeStyle = th.accent;
  ctx.fillStyle = th.accent;
  if (style === 'dots') {
    ctx.fillStyle = th.faint;
    const step = 14 * k;
    for (let xx = x + step / 2; xx < x + w - 2 * k; xx += step) {
      ctx.beginPath();
      ctx.arc(xx, y, 1.6 * k, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 'line') {
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.4 * k;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.stroke();
  } else if (style === 'short') {
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1.6 * k;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.stroke();
  } else {
    // 가운데 장식 + 양쪽으로 가늘어지는 선
    const cx = x + w / 2;
    const s = 26 * k;
    ctx.globalAlpha = 0.85;
    for (const dir of [-1, 1]) {
      const g = ctx.createLinearGradient(cx + dir * s, y, cx + (dir * w) / 2, y);
      g.addColorStop(0, th.accent);
      g.addColorStop(1, mixHex(th.accent, th.paper, 0.85));
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.5 * k;
      ctx.beginPath();
      ctx.moveTo(cx + dir * s, y);
      ctx.lineTo(cx + (dir * w) / 2, y);
      ctx.stroke();
    }
    ornamentGlyph(ctx, th, cx, y, s);
  }
  ctx.restore();
}

function drawBorder(ctx: Ctx, th: PageTheme, w: number, h: number, k: number, gutter: 'left' | 'right') {
  const inset = 44 * k;
  const innerExtra = 26 * k; // 제본선 쪽은 조금 더 안으로
  const x0 = gutter === 'left' ? inset + innerExtra : inset;
  const x1 = gutter === 'right' ? w - inset - innerExtra : w - inset;
  const y0 = inset;
  const y1 = h - inset;
  ctx.save();
  ctx.strokeStyle = th.accent;
  ctx.fillStyle = th.accent;
  ctx.globalAlpha = 0.42;
  switch (th.border) {
    case 'double':
      ctx.lineWidth = 2 * k;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.lineWidth = 0.9 * k;
      ctx.strokeRect(x0 + 8 * k, y0 + 8 * k, x1 - x0 - 16 * k, y1 - y0 - 16 * k);
      break;
    case 'single':
      ctx.lineWidth = 1.2 * k;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      break;
    case 'dotted': {
      const step = 16 * k;
      const dot = (x: number, y: number) => {
        ctx.beginPath();
        ctx.arc(x, y, 1.7 * k, 0, Math.PI * 2);
        ctx.fill();
      };
      for (let x = x0; x <= x1; x += step) {
        dot(x, y0);
        dot(x, y1);
      }
      for (let y = y0 + step; y < y1; y += step) {
        dot(x0, y);
        dot(x1, y);
      }
      break;
    }
    case 'corners': {
      const L = 70 * k;
      ctx.lineWidth = 1.6 * k;
      for (const [cx, cy, sx, sy] of [
        [x0, y0, 1, 1],
        [x1, y0, -1, 1],
        [x0, y1, 1, -1],
        [x1, y1, -1, -1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy + sy * L);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + sx * L, cy);
        ctx.stroke();
        ctx.globalAlpha = 0.5;
        ornamentGlyph(ctx, th, cx + sx * 18 * k, cy + sy * 18 * k, 18 * k);
        ctx.globalAlpha = 0.42;
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

// ── 그리기 ───────────────────────────────────────────────────
function setFont(ctx: Ctx, role: FontRole, k: number) {
  const s = ROLE_SPECS[role];
  // cssFont 의 px 를 배율에 맞게
  ctx.font = cssFont(role).replace(`${s.size}px`, `${(s.size * k).toFixed(2)}px`);
}

function drawPhoto(ctx: Ctx, it: Extract<PageItem, { t: 'photo' }>, k: number, store: PhotoStore | null, th: PageTheme) {
  const mat = 12 * k;
  const x = it.x * k;
  const y = it.y * k;
  const w = it.w * k;
  const h = it.h * k;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(it.tilt);
  // 그림자 + 흰 매트
  ctx.shadowColor = 'rgba(60,40,20,0.28)';
  ctx.shadowBlur = 10 * k;
  ctx.shadowOffsetY = 3 * k;
  ctx.fillStyle = '#FBF8F1';
  ctx.fillRect(-w / 2 - mat, -h / 2 - mat, w + mat * 2, h + mat * 2);
  ctx.shadowColor = 'transparent';
  const e = store?.get(it.photo.src);
  if (e?.state === 'ok' && e.img) {
    // 비율을 지키며 채우기 (조판에서 이미 비율대로 잡았으므로 거의 그대로)
    const iw = (e.img as HTMLCanvasElement).width || (e.img as HTMLImageElement).naturalWidth;
    const ih = (e.img as HTMLCanvasElement).height || (e.img as HTMLImageElement).naturalHeight;
    const s = Math.max(w / iw, h / ih);
    const sw = w / s;
    const sh = h / s;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(e.img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, -w / 2, -h / 2, w, h);
    // 인화지 광택 아주 살짝
    const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    g.addColorStop(0, 'rgba(255,250,235,0.07)');
    g.addColorStop(1, 'rgba(60,40,20,0.06)');
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2, -h / 2, w, h);
  } else {
    ctx.fillStyle = '#E9E0CE';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = th.faint;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFont(ctx, 'caption', k);
    ctx.fillText(e?.state === 'error' ? '🖼' : '…', 0, 0);
  }
  // 모서리 고정 띠 (네 귀퉁이 반투명 종이 테이프)
  ctx.fillStyle = 'rgba(214,196,160,0.75)';
  const t = 26 * k;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    ctx.save();
    ctx.translate((sx * (w + mat)) / 2, (sy * (h + mat)) / 2);
    ctx.rotate((sx * sy * Math.PI) / 4);
    ctx.fillRect(-t / 2, -t * 0.2, t, t * 0.4);
    ctx.restore();
  }
  ctx.restore();
}

function drawBox(ctx: Ctx, th: PageTheme, it: Extract<PageItem, { t: 'box' }>, k: number) {
  const x = it.x * k;
  const y = it.y * k;
  const w = it.w * k;
  const h = it.h * k;
  ctx.save();
  if (it.style === 'note') {
    ctx.fillStyle = th.accent;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x, y, w, h);
  } else if (it.style === 'question') {
    ctx.fillStyle = mixHex(th.paper, th.accent, 0.06);
    roundRect(ctx, x, y, w, h, 14 * k);
    ctx.fill();
    ctx.strokeStyle = th.accent;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.4 * k;
    roundRect(ctx, x, y, w, h, 14 * k);
    ctx.stroke();
  } else if (it.style === 'reaction') {
    // 붙임쪽지
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(-0.012);
    ctx.shadowColor = 'rgba(60,40,20,0.2)';
    ctx.shadowBlur = 8 * k;
    ctx.shadowOffsetY = 2 * k;
    ctx.fillStyle = '#F7E7B4';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(214,196,160,0.8)';
    ctx.fillRect(-36 * k, -h / 2 - 10 * k, 72 * k, 20 * k);
  } else {
    // 봉인된 편지 봉투
    ctx.fillStyle = '#EFE3C8';
    ctx.strokeStyle = 'rgba(120,90,50,0.35)';
    ctx.lineWidth = 1.4 * k;
    ctx.shadowColor = 'rgba(60,40,20,0.18)';
    ctx.shadowBlur = 10 * k;
    ctx.shadowOffsetY = 3 * k;
    ctx.fillRect(x, y, w, h);
    ctx.shadowColor = 'transparent';
    ctx.strokeRect(x, y, w, h);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w / 2, y + Math.min(h * 0.4, 150 * k));
    ctx.lineTo(x + w, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMark(ctx: Ctx, th: PageTheme, it: Extract<PageItem, { t: 'mark' }>, k: number, painter: () => Painter) {
  const x = it.x * k;
  const y = it.y * k;
  const r = it.size * k;
  ctx.save();
  if (it.style === 'me' || it.style === 'partner') {
    ctx.fillStyle = it.style === 'me' ? th.me : th.partner;
    ctx.beginPath();
    if (it.style === 'me') ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
    else {
      // 상대: 작은 마름모 — 색이 아니어도 구분되게
      ctx.moveTo(x, y - r * 0.7);
      ctx.lineTo(x + r * 0.6, y);
      ctx.lineTo(x, y + r * 0.7);
      ctx.lineTo(x - r * 0.6, y);
      ctx.closePath();
    }
    ctx.fill();
  } else if (it.style === 'seal') {
    // 밀랍 인장
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    g.addColorStop(0, '#B3414A');
    g.addColorStop(1, '#6E1A24');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rr = r * (0.92 + 0.08 * Math.sin(i * 2.7));
      if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,200,0.35)';
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,225,205,0.55)';
    ctx.beginPath();
    heart(ctx, x, y - r * 0.18, r * 0.42);
    ctx.fill();
  } else {
    const p = painter();
    drawKindSymbol(p, th.kind, x, y, r, 2.2 * k);
  }
  ctx.restore();
}

export interface RenderPageOptions {
  widthPx: number;
  pageW: number;
  pageH: number;
  photos: PhotoStore | null;
}

/** 쪽 하나를 그린 캔버스 */
export function renderPageCanvas(page: ReaderPage, th: PageTheme, o: RenderPageOptions): HTMLCanvasElement {
  const k = o.widthPx / o.pageW;
  const w = Math.round(o.widthPx);
  const h = Math.round(o.pageH * k);
  const { canvas, ctx } = makeCanvas(w, h);
  const pb = paperBase(w, h, th.paper);
  ctx.drawImage(pb.canvas, 0, 0);
  if (!pb.exact) (canvas as HTMLCanvasElement & { approxPaper?: boolean }).approxPaper = true;
  const gutter = page.side === 'recto' ? 'left' : 'right';
  paperShading(ctx, w, h, gutter);
  if (page.role !== 'blank') drawBorder(ctx, th, w, h, k, gutter);
  let painterObj: Painter | null = null;
  const painter = () => {
    if (!painterObj) {
      painterObj = new Painter(ctx, sinkCtx(), w, h, th.design.foil, 0.5, k * 2);
      painterObj.lightBase = true;
    }
    return painterObj;
  };
  // 상자 → 사진 → 규칙·표시 → 글자 순 (글자가 항상 위)
  const order = (it: PageItem) => (it.t === 'box' ? 0 : it.t === 'photo' ? 1 : it.t === 'rule' || it.t === 'mark' ? 2 : 3);
  const items = [...page.items].sort((a, b) => order(a) - order(b));
  ctx.textBaseline = 'middle';
  for (const it of items) {
    if (it.t === 'box') drawBox(ctx, th, it, k);
    else if (it.t === 'photo') drawPhoto(ctx, it, k, o.photos, th);
    else if (it.t === 'rule') drawRule(ctx, th, it.x * k, it.y * k, it.w * k, it.style, k);
    else if (it.t === 'mark') drawMark(ctx, th, it, k, painter);
    else {
      const s = ROLE_SPECS[it.role];
      setFont(ctx, it.role, k);
      ctx.fillStyle = toneColor(th, it.tone);
      ctx.textAlign = it.align ?? 'left';
      const x = it.align === 'center' ? it.x + it.w / 2 : it.align === 'right' ? it.x + it.w : it.x;
      if (it.role === 'running' || it.role === 'folio' || it.role === 'tocDate') {
        // 작은 글씨는 자간을 살짝
        (ctx as Ctx & { letterSpacing?: string }).letterSpacing = `${(0.6 * k).toFixed(2)}px`;
      } else (ctx as Ctx & { letterSpacing?: string }).letterSpacing = '0px';
      if (it.highlights) {
        for (const { start, end, color } of it.highlights) {
          const left = ctx.measureText(it.text.slice(0, start)).width;
          const right = ctx.measureText(it.text.slice(0, end)).width;
          ctx.fillStyle = HIGHLIGHT_COLORS[color];
          ctx.beginPath();
          ctx.roundRect(x * k + left, (it.y + s.lh / 2 - s.size * 0.18) * k, right - left, s.size * 0.6 * k, 3 * k);
          ctx.fill();
        }
        ctx.fillStyle = toneColor(th, it.tone);
      }
      ctx.fillText(it.text, x * k, (it.y + s.lh / 2) * k);
      if (it.role === 'link') {
        // 밑줄
        const tw = ctx.measureText(it.text).width;
        if (it.text !== '↗') {
          ctx.fillRect(x * k, (it.y + s.lh / 2 + s.size * 0.55) * k, tw, Math.max(1, 1.2 * k));
        }
      }
    }
  }
  return canvas;
}

export function pastedownBaseSpec(d: BookDesign, widthPx: number, aspect: number, seed: number, side: 'front' | 'back'): BaseSpec {
  const w = Math.round(widthPx);
  const h = Math.round(widthPx / aspect);
  const paper = '#E8DCC3';
  const marble = d.marble.map((c, i) => mixHex(c, paper, i === 1 ? 0.35 : 0.5)) as [string, string, string];
  return baseSpec(w, h, 'marbled', mixHex(d.base, paper, 0.55), { seed: Math.floor(seed * 999) + (side === 'front' ? 31 : 57), roughness: 0.8, wear: 0.1, marble, noOrm: true });
}

/** 표지 안쪽 면지 (디자인별 대리석 종이 + 작은 장서표) */
const pastedownCache = new Map<string, HTMLCanvasElement>();
/**
 * 면지: 같은 책·같은 해상도는 다시 그리지 않는다.
 * 대리석 무늬가 아직 워커에서 오지 않았으면, 같은 면지의 다른 해상도(없으면 작은 해상도)를 늘려 잠시 쓰고
 * 정확한 것은 워커에 맡긴다 — 펼친 직후 · 넘기는 중에 무거운 계산으로 멈추지 않게.
 */
export function renderPastedown(d: BookDesign, kind: BookKind, widthPx: number, aspect: number, seed: number, side: 'front' | 'back', label: string | null): HTMLCanvasElement {
  const w = Math.round(widthPx);
  const h = Math.round(widthPx / aspect);
  const id = `${d.id}|${seed}|${side}|${label ?? ''}|${aspect.toFixed(4)}`;
  const key = `${id}|${w}`;
  const hit = pastedownCache.get(key);
  if (hit) {
    pastedownCache.delete(key);
    pastedownCache.set(key, hit);
    return hit;
  }
  const spec = pastedownBaseSpec(d, widthPx, aspect, seed, side);
  if (!hasBase(spec) && w > 400) {
    let near: HTMLCanvasElement | null = null;
    for (const [k, c] of pastedownCache) {
      if (!k.startsWith(`${id}|`)) continue;
      if (!near || Math.abs(c.width - w) < Math.abs(near.width - w)) near = c;
    }
    if (!near) near = renderPastedown(d, kind, 384, aspect, seed, side, label);
    const A = makeCanvas(w, h);
    A.ctx.imageSmoothingQuality = 'high';
    A.ctx.drawImage(near, 0, 0, w, h);
    (A.canvas as HTMLCanvasElement & { approxPaper?: boolean }).approxPaper = true;
    void prewarmBases([spec]).then(() => {
      if (hasBase(spec)) for (const cb of paperListeners) cb();
    });
    return A.canvas;
  }
  const out = drawPastedown(d, kind, w, h, spec, side, label);
  // 캐시에 두는 캔버스는 GPU 로 올린 뒤에도 비우지 않는다
  (out as HTMLCanvasElement & { keep?: boolean }).keep = true;
  if (pastedownCache.size >= 3) pastedownCache.delete(pastedownCache.keys().next().value as string);
  pastedownCache.set(key, out);
  return out;
}

function drawPastedown(d: BookDesign, kind: BookKind, w: number, h: number, spec: BaseSpec, side: 'front' | 'back', label: string | null): HTMLCanvasElement {
  const C = makeCanvas(w, h);
  paintBaseSpec(C.ctx, null, spec);
  if (side === 'front' && label) {
    // 장서표 (Ex Libris)
    const ctx = C.ctx;
    const bw = w * 0.42;
    const bh = bw * 1.22;
    const x = (w - bw) / 2;
    const y = h * 0.34;
    ctx.save();
    ctx.shadowColor = 'rgba(40,25,10,0.3)';
    ctx.shadowBlur = w * 0.012;
    ctx.fillStyle = '#F3EAD6';
    ctx.fillRect(x, y, bw, bh);
    ctx.restore();
    const th = pageTheme(d, kind);
    ctx.strokeStyle = th.accent;
    ctx.lineWidth = Math.max(1, w / 500);
    ctx.strokeRect(x + bw * 0.05, y + bw * 0.05, bw * 0.9, bh - bw * 0.1);
    const p = new Painter(ctx, sinkCtx(), w, h, d.foil, 0.2, w / 512);
    p.lightBase = true;
    drawKindSymbol(p, kind, w / 2, y + bh * 0.32, bw * 0.16, Math.max(1, w / 400));
    ctx.fillStyle = th.accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${(bw * 0.085).toFixed(1)}px 'Cormorant Garamond', Georgia, serif`;
    ctx.fillText('EX LIBRIS', w / 2, y + bh * 0.6);
    ctx.font = `400 ${(bw * 0.07).toFixed(1)}px 'Gowun Batang', serif`;
    ctx.fillStyle = th.muted;
    ctx.fillText(label, w / 2, y + bh * 0.76);
  }
  return C.canvas;
}

/** 금박 색 (UI 에서 사용) */
export function foilBase(d: BookDesign) {
  return FOIL_COLORS[d.foil].base;
}

/** 글꼴을 미리 불러온다 — 책에 실제로 쓰인 글자만 (한글 서체는 글자 범위별로 나뉘어 있음) */
export async function ensureReaderFonts(sampleText: string, timeoutMs = 4000): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  // 글자 범위 조각을 모두 부르도록 쓰인 글자를 중복 없이 모은다
  const chars = Array.from(new Set(Array.from(sampleText))).join('');
  const roles: FontRole[] = ['body', 'heading', 'meta', 'folio', 'toc', 'titleBig', 'sealedBody', 'question'];
  const loads = roles.map((r) => document.fonts.load(cssFont(r), chars || 'A가').catch(() => []));
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, timeoutMs))]);
}

/** 브라우저 측정기 (조판에 주입) — 같은 역할·글자는 캐시 */
export function canvasMeasurer() {
  const { ctx } = makeCanvas(4, 4);
  const cache = new Map<string, number>();
  let lastRole: FontRole | null = null;
  return (text: string, role: FontRole) => {
    const key = role + '\u0000' + text;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    if (role !== lastRole) {
      ctx.font = cssFont(role);
      lastRole = role;
    }
    const isSmall = role === 'running' || role === 'folio' || role === 'tocDate';
    const v = ctx.measureText(text).width + (isSmall ? Array.from(text).length * 0.6 : 0);
    if (cache.size > 20000) cache.clear();
    cache.set(key, v);
    return v;
  };
}
