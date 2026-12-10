import * as THREE from 'three';
import type { BookDesign, EdgeStyle } from '../designs';
import { FOIL_COLORS } from '../designs';
import type { BookKind } from '../types';
import { runJob, normalTileSize, WOOD_SIZE, type TileJob, type WoodKind, type NormalKind } from './basePaint';
import { takeBase } from './basePool';
import { perfAdd } from '../perf';
import { makeCanvas, paintBase, paintBaseSpec, baseSpec, type BaseSpec, Painter, valueNoise, fbm, shade, hexToRgb, mixHex, isLightColor, type BaseKind, FONT_SERIF_KO, FONT_SERIF_EN, FONT_CAPS } from './canvasKit';
import { COVER_PATTERNS, drawBack, drawSpine, leatherCorners, drawKindSymbol, type CoverTitle, type SpineInfo } from './patterns';

export interface SurfaceTex {
  map: THREE.CanvasTexture;
  orm: THREE.CanvasTexture;
  bytes: number;
  dispose(): void;
}

let maxAniso = 4;
export function setMaxAnisotropy(n: number) {
  maxAniso = Math.max(1, Math.min(8, n));
}

function toTex(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = maxAniso;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function surface(color: HTMLCanvasElement, orm: HTMLCanvasElement): SurfaceTex {
  const map = toTex(color, true);
  const ormT = toTex(orm, false);
  return {
    map,
    orm: ormT,
    bytes: color.width * color.height * 4 * 2 * 1.33,
    dispose() {
      map.dispose();
      ormT.dispose();
    },
  };
}

function baseKind(d: BookDesign, part: 'cover' | 'spine'): BaseKind {
  if (part === 'spine') return d.spine;
  return d.cover === 'leather' ? 'leather' : d.cover === 'marbled' ? 'marbled' : d.cover === 'printed' ? 'printed' : 'cloth';
}

/** 표지 바탕 명세 (워커 미리 계산과 실제 그리기가 같은 키를 쓰도록) */
export function coverBaseSpec(d: BookDesign, widthPx: number, seed: number, which: 'front' | 'back'): BaseSpec {
  const w = Math.round(widthPx);
  const h = Math.round(widthPx / d.aspect);
  return which === 'front'
    ? baseSpec(w, h, baseKind(d, 'cover'), d.base, { seed: Math.floor(seed * 1000), roughness: d.roughness, wear: 0.55, marble: d.marble })
    : baseSpec(w, h, baseKind(d, 'cover'), d.base, { seed: Math.floor(seed * 1000) + 5, roughness: d.roughness, wear: 0.65, marble: d.marble });
}

export function spineBaseSpec(d: BookDesign, wPx: number, hPx: number, seed: number): BaseSpec {
  const w = Math.max(24, Math.round(wPx));
  const h = Math.round(hPx);
  return baseSpec(w, h, baseKind(d, 'spine'), d.base, { seed: Math.floor(seed * 1000) + 9, roughness: d.roughness, wear: 0.4 });
}

/** 앞표지 (title=null 이면 선반용 공용 표지) */
export function makeCoverSurface(d: BookDesign, title: CoverTitle | null, widthPx: number, seed: number): SurfaceTex {
  const w = Math.round(widthPx);
  const h = Math.round(widthPx / d.aspect);
  const C = makeCanvas(w, h);
  const M = makeCanvas(w, h);
  paintBaseSpec(C.ctx, M.ctx, coverBaseSpec(d, widthPx, seed, 'front'));
  const p = new Painter(C.ctx, M.ctx, w, h, d.foil, seed, w / 512);
  p.lightBase = isLightColor(d.base);
  if (d.cover === 'marbled') leatherCorners(p, d, 'left', true);
  else if (d.corners === 'leather') leatherCorners(p, d, 'left', false);
  COVER_PATTERNS[d.pattern](p, d, title);
  return surface(C.canvas, M.canvas);
}

export function makeBackSurface(d: BookDesign, widthPx: number, seed: number): SurfaceTex {
  const w = Math.round(widthPx);
  const h = Math.round(widthPx / d.aspect);
  const C = makeCanvas(w, h);
  const M = makeCanvas(w, h);
  paintBaseSpec(C.ctx, M.ctx, coverBaseSpec(d, widthPx, seed, 'back'));
  const p = new Painter(C.ctx, M.ctx, w, h, d.foil, seed + 0.5, w / 512);
  p.lightBase = isLightColor(d.base);
  if (d.cover === 'marbled') leatherCorners(p, d, 'right', true);
  else if (d.corners === 'leather') leatherCorners(p, d, 'right', false);
  drawBack(p, d);
  return surface(C.canvas, M.canvas);
}

export function makeSpineSurface(d: BookDesign, info: SpineInfo, wPx: number, hPx: number, seed: number): SurfaceTex {
  const w = Math.max(24, Math.round(wPx));
  const h = Math.round(hPx);
  const C = makeCanvas(w, h);
  const M = makeCanvas(w, h);
  paintBaseSpec(C.ctx, M.ctx, spineBaseSpec(d, wPx, hPx, seed));
  // 책등은 둥글게 감싸므로 좌우 가장자리를 살짝 어둡게 (곡면 음영 보조)
  const g = C.ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.22)');
  g.addColorStop(0.18, 'rgba(0,0,0,0)');
  g.addColorStop(0.82, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.22)');
  C.ctx.fillStyle = g;
  C.ctx.fillRect(0, 0, w, h);
  const p = new Painter(C.ctx, M.ctx, w, h, d.foil, seed + 0.25, h / 1400);
  p.lightBase = isLightColor(d.base);
  drawSpine(p, d, info);
  return surface(C.canvas, M.canvas);
}

// ── 공용 노멀맵 (타일) ───────────────────────────────────────
const normalCache = new Map<string, THREE.CanvasTexture>();
/** 책장을 만들기 전에 워커로 미리 계산할 나무·노멀맵 */
export const SHELF_TILE_JOBS: TileJob[] = [
  { tile: 'wood', variant: 'walnut' },
  { tile: 'wood', variant: 'walnutBack' },
  { tile: 'wood', variant: 'oak' },
  { tile: 'normal', variant: 'leather' },
  { tile: 'normal', variant: 'cloth' },
  { tile: 'normal', variant: 'paper' },
  { tile: 'normal', variant: 'wood' },
];

function tileCanvas(job: TileJob, w: number, h: number): HTMLCanvasElement {
  const t0 = performance.now();
  const pre = takeBase(job);
  const data = pre ? pre.color : runJob(job).color;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  perfAdd(pre ? `tile.pre.${job.tile}` : `tile.${job.tile}`, performance.now() - t0);
  return canvas;
}

export function getNormalTile(kind: NormalKind): THREE.CanvasTexture {
  const hit = normalCache.get(kind);
  if (hit) return hit;
  const n = normalTileSize(kind);
  const t = toTex(tileCanvas({ tile: 'normal', variant: kind }, n, n), false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  normalCache.set(kind, t);
  return t;
}

// ── 종이 단면 ───────────────────────────────────────────────
const edgeCache = new Map<string, THREE.CanvasTexture>();
export function getEdgeTexture(style: EdgeStyle, d: BookDesign): THREE.CanvasTexture {
  const key = style === 'marbled' ? `marbled:${d.id}` : style;
  const hit = edgeCache.get(key);
  if (hit) return hit;
  const w = 512;
  const h = 64;
  const { canvas, ctx } = makeCanvas(w, h);
  const base =
    style === 'gilt' ? FOIL_COLORS.gold.base : style === 'silver' ? FOIL_COLORS.silver.base : style === 'aged' ? '#E2D1AC' : '#EFE5CF';
  const [br, bg, bb] = hexToRgb(base);
  const img = ctx.createImageData(w, h);
  const marble = d.marble.map(hexToRgb);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 페이지 결: u(두께 방향)로 촘촘한 선
      const line = valueNoise(x * 0.9, 0.5, 3) * 0.6 + valueNoise(x * 2.3, y * 0.02, 4) * 0.4;
      let k = (line - 0.5) * (style === 'gilt' || style === 'silver' ? 0.12 : 0.22);
      let r = br;
      let g = bg;
      let b = bb;
      if (style === 'marbled') {
        const t = fbm(x / 40, y / 10, 3, 7);
        const c = t < 0.45 ? marble[0] : t < 0.6 ? marble[1] : marble[2];
        r = c[0];
        g = c[1];
        b = c[2];
        k *= 0.5;
      }
      if (style === 'sprinkled' && valueNoise(x * 0.7, y * 0.7, 9) > 0.8) {
        r = 150;
        g = 50;
        b = 42;
      }
      if (style === 'aged') k -= Math.pow(Math.abs(y / h - 0.5) * 2, 4) * 0.12;
      img.data[(y * w + x) * 4] = Math.min(255, r * (1 + k));
      img.data[(y * w + x) * 4 + 1] = Math.min(255, g * (1 + k));
      img.data[(y * w + x) * 4 + 2] = Math.min(255, b * (1 + k));
      img.data[(y * w + x) * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = toTex(canvas, true);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  edgeCache.set(key, t);
  return t;
}

// ── 원목 ─────────────────────────────────────────────────────
const woodCache = new Map<string, THREE.CanvasTexture>();
export function getWoodTexture(kind: WoodKind): THREE.CanvasTexture {
  const hit = woodCache.get(kind);
  if (hit) return hit;
  const t = toTex(tileCanvas({ tile: 'wood', variant: kind }, WOOD_SIZE.w, WOOD_SIZE.h), true);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  woodCache.set(kind, t);
  return t;
}

// ── 면지(대리석 종이) · 속표지 ──────────────────────────────
export function makeEndpaper(d: BookDesign, widthPx: number, seed: number): THREE.CanvasTexture {
  const w = Math.round(widthPx);
  const h = Math.round(widthPx / d.aspect);
  const C = makeCanvas(w, h);
  const M = makeCanvas(w, h);
  // 면지는 표지 색을 종이 색에 섞어 차분하게
  const paper = '#E8DCC3';
  const marble = d.marble.map((c, i) => mixHex(c, paper, i === 1 ? 0.35 : 0.5)) as [string, string, string];
  paintBase(C.ctx, M.ctx, w, h, 'marbled', mixHex(d.base, paper, 0.55), { seed: Math.floor(seed * 999) + 31, roughness: 0.8, wear: 0.1, marble });
  return toTex(C.canvas, true);
}

export interface TitlePageInfo {
  kind: BookKind;
  kindLabel: string;
  year: number;
  month: number;
  lang: 'ko' | 'en';
  monthTitle: string;
  subtitle: string;
  countLine: string;
  sealedLine: string | null;
  designName: string;
}

export function makeTitlePage(d: BookDesign, info: TitlePageInfo, widthPx: number): THREE.CanvasTexture {
  const w = Math.round(widthPx);
  const h = Math.round(widthPx / d.aspect);
  const C = makeCanvas(w, h);
  const M = makeCanvas(w, h);
  paintBase(C.ctx, M.ctx, w, h, 'paper', '#F4ECDA', { seed: 71, roughness: 0.9, wear: 0.25 });
  const ctx = C.ctx;
  const s = w / 512;
  const ink = '#3B2A22';
  // 여백 테두리 (가는 이중선)
  ctx.strokeStyle = 'rgba(107,23,36,0.55)';
  ctx.lineWidth = 1.2 * s;
  ctx.strokeRect(34 * s, 34 * s, w - 68 * s, h - 68 * s);
  ctx.lineWidth = 0.6 * s;
  ctx.strokeRect(40 * s, 40 * s, w - 80 * s, h - 80 * s);
  const p = new Painter(ctx, M.ctx, w, h, 'gold', 0.3, s);
  // 상징 (잉크 대신 은은한 박)
  drawKindSymbol(p, info.kind, w / 2, h * 0.24, 34 * s, 1.6);
  const fontK = info.lang === 'ko' ? FONT_SERIF_KO : FONT_SERIF_EN;
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${40 * s}px ${fontK}`;
  ctx.fillText(info.kindLabel, w / 2, h * 0.39);
  ctx.font = `600 ${24 * s}px ${FONT_CAPS}`;
  ctx.fillStyle = '#6B1724';
  ctx.fillText(info.monthTitle, w / 2, h * 0.47);
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.75;
  ctx.font = `400 ${19 * s}px ${fontK}`;
  ctx.fillText(info.subtitle, w / 2, h * 0.56);
  ctx.globalAlpha = 1;
  // 작은 장식선
  ctx.strokeStyle = 'rgba(107,23,36,0.6)';
  ctx.lineWidth = 1 * s;
  ctx.beginPath();
  ctx.moveTo(w * 0.36, h * 0.62);
  ctx.lineTo(w * 0.64, h * 0.62);
  ctx.stroke();
  ctx.font = `600 ${22 * s}px ${fontK}`;
  ctx.fillText(info.countLine, w / 2, h * 0.69);
  if (info.sealedLine) {
    ctx.globalAlpha = 0.6;
    ctx.font = `400 ${17 * s}px ${fontK}`;
    ctx.fillText(info.sealedLine, w / 2, h * 0.75);
    ctx.globalAlpha = 1;
  }
  ctx.globalAlpha = 0.45;
  ctx.font = `italic 400 ${16 * s}px ${FONT_SERIF_EN}`;
  ctx.fillText(info.designName, w / 2, h * 0.88);
  ctx.globalAlpha = 1;
  return toTex(C.canvas, true);
}

// ── 황동 명판 · 천구의 · 그림자 ─────────────────────────────
export function makeBrassPlate(text: string, w = 512, h = 128): SurfaceTex {
  const C = makeCanvas(w, h);
  const M = makeCanvas(w, h);
  const g = C.ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#D8B46A');
  g.addColorStop(0.5, '#B48A45');
  g.addColorStop(1, '#C99E55');
  C.ctx.fillStyle = g;
  C.ctx.fillRect(0, 0, w, h);
  M.ctx.fillStyle = 'rgb(255,90,255)';
  M.ctx.fillRect(0, 0, w, h);
  // 각인: 어둡고 거친 홈
  for (const [ctx, style] of [
    [C.ctx, '#5A3E18'],
    [M.ctx, 'rgb(255,200,120)'],
  ] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.font = `600 ${h * 0.46}px ${FONT_CAPS}`;
    ctx.fillStyle = style;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 2);
  }
  return surface(C.canvas, M.canvas);
}

export function makeGlobeTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.fillStyle = '#1E2A47';
  ctx.fillRect(0, 0, w, h);
  const gold = FOIL_COLORS.gold.base;
  ctx.strokeStyle = shade(gold, -0.1, 0.55);
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (h * i) / 6);
    ctx.lineTo(w, (h * i) / 6);
    ctx.stroke();
  }
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo((w * i) / 12, 0);
    ctx.lineTo((w * i) / 12, h);
    ctx.stroke();
  }
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 4) ctx.lineTo(x, h / 2 + Math.sin((x / w) * Math.PI * 2) * h * 0.13);
  ctx.stroke();
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#F3DDA0';
  for (let i = 0; i < 140; i++) {
    ctx.beginPath();
    ctx.arc(r() * w, r() * h, r() * 1.8 + 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(243,221,160,0.7)';
  for (let k = 0; k < 6; k++) {
    ctx.beginPath();
    let x = r() * w;
    let y = 30 + r() * (h - 60);
    ctx.moveTo(x, y);
    for (let j = 0; j < 4; j++) {
      x += (r() - 0.3) * 40;
      y += (r() - 0.5) * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toTex(canvas, true);
}

let shadowTex: THREE.CanvasTexture | null = null;
export function getSoftShadowTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const { canvas, ctx } = makeCanvas(128, 64);
  const g = ctx.createRadialGradient(64, 32, 2, 64, 32, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.scale(1, 1);
  ctx.fillRect(0, 0, 128, 64);
  shadowTex = toTex(canvas, false);
  return shadowTex;
}

let aoTex: THREE.CanvasTexture | null = null;
/** 선반 칸 안쪽 음영 (위 선반 아래 · 좌우 벽 쪽이 어두움) */
export function getCompartmentShadeTexture(): THREE.CanvasTexture {
  if (aoTex) return aoTex;
  const w = 256;
  const h = 128;
  const { canvas, ctx } = makeCanvas(w, h);
  const top = ctx.createLinearGradient(0, 0, 0, h);
  top.addColorStop(0, 'rgba(20,10,4,0.62)');
  top.addColorStop(0.35, 'rgba(20,10,4,0.18)');
  top.addColorStop(1, 'rgba(20,10,4,0.05)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, h);
  const side = ctx.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(20,10,4,0.4)');
  side.addColorStop(0.08, 'rgba(20,10,4,0)');
  side.addColorStop(0.92, 'rgba(20,10,4,0)');
  side.addColorStop(1, 'rgba(20,10,4,0.4)');
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, w, h);
  aoTex = toTex(canvas, true);
  return aoTex;
}

// ── 완성 연출용 낱장 (내용 없는 추상 필기 — 실제 기록은 절대 그리지 않는다) ──
let sheetTex: THREE.CanvasTexture | null = null;
export function getSheetTexture(): THREE.CanvasTexture {
  if (sheetTex) return sheetTex;
  const w = 256;
  const h = 360;
  const C = makeCanvas(w, h);
  const M = makeCanvas(w, h);
  paintBase(C.ctx, M.ctx, w, h, 'paper', '#F3EAD6', { seed: 113, roughness: 0.9, wear: 0.3 });
  const ctx = C.ctx;
  ctx.strokeStyle = 'rgba(120,140,170,0.22)';
  ctx.lineWidth = 1;
  for (let y = 46; y < h - 24; y += 18) {
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(w - 20, y);
    ctx.stroke();
  }
  // 글씨처럼 보이는 잔물결 (읽을 수 있는 글자 없음)
  ctx.strokeStyle = 'rgba(60,42,34,0.42)';
  ctx.lineWidth = 1.1;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 40; y < h - 40; y += 18) {
    let x = 24;
    const end = w - 24 - rnd() * 60;
    ctx.beginPath();
    ctx.moveTo(x, y);
    while (x < end) {
      const step = 4 + rnd() * 5;
      ctx.quadraticCurveTo(x + step / 2, y - 3 - rnd() * 4, x + step, y - rnd() * 1.5);
      x += step;
      if (rnd() < 0.12) {
        x += 6;
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
  sheetTex = toTex(C.canvas, true);
  return sheetTex;
}

export function disposeSharedTextures() {
  sheetTex?.dispose();
  sheetTex = null;
  for (const t of normalCache.values()) t.dispose();
  normalCache.clear();
  for (const t of edgeCache.values()) t.dispose();
  edgeCache.clear();
  for (const t of woodCache.values()) t.dispose();
  woodCache.clear();
  shadowTex?.dispose();
  shadowTex = null;
  aoTex?.dispose();
  aoTex = null;
}

export { ensureBookFonts } from './bookFonts';
export { FONT_SERIF_KO, FONT_SERIF_EN };
