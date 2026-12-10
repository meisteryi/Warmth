/**
 * 표지·책등·뒤표지 문양 (프리셋 21종)
 * 좌표는 캔버스 픽셀 기준, 굵기는 Painter.s(가로 512 기준 배율)로 보정된다.
 */
import type { BookDesign } from '../designs';
import type { BookKind } from '../types';
import {
  Painter,
  type Ctx,
  roundRect,
  star,
  leaf,
  flower,
  roseStroke,
  crescent,
  heart,
  scroll,
  snowflake,
  mapleLeaf,
  fleuron,
  shade,
  mix,
  FONT_SERIF_KO,
  FONT_SERIF_EN,
  FONT_CAPS,
} from './canvasKit';

export interface CoverTitle {
  kind: BookKind;
  kindLabel: string;
  year: number;
  month: number;
  lang: 'ko' | 'en';
}

// ── 종류 상징 ────────────────────────────────────────────────
/** 교환일기 = 봉인된 편지, 오늘의 질문 = 겹친 말풍선 속 물음표, 감사일기 = 햇살 품은 작은 꽃 */
export function drawKindSymbol(p: Painter, kind: BookKind, cx: number, cy: number, r: number, lw = 1.6) {
  if (kind === 'DIARY') {
    const w = r * 2;
    const h = r * 1.35;
    p.gild((c) => roundRect(c, cx - w / 2, cy - h / 2, w, h, r * 0.12), 'stroke', lw);
    p.gild((c) => {
      c.moveTo(cx - w / 2 + r * 0.08, cy - h / 2 + r * 0.1);
      c.lineTo(cx, cy + r * 0.12);
      c.lineTo(cx + w / 2 - r * 0.08, cy - h / 2 + r * 0.1);
    }, 'stroke', lw);
    p.gild((c) => c.arc(cx, cy + r * 0.14, r * 0.26, 0, Math.PI * 2));
  } else if (kind === 'QUESTION') {
    p.gild((c) => {
      c.ellipse(cx - r * 0.18, cy - r * 0.1, r * 0.85, r * 0.68, 0, 0, Math.PI * 2);
    }, 'stroke', lw);
    p.gild((c) => {
      c.moveTo(cx - r * 0.7, cy + r * 0.42);
      c.lineTo(cx - r * 0.85, cy + r * 0.8);
      c.lineTo(cx - r * 0.38, cy + r * 0.52);
    }, 'stroke', lw);
    p.gild((c) => {
      c.moveTo(cx - r * 0.42, cy - r * 0.32);
      c.bezierCurveTo(cx - r * 0.42, cy - r * 0.68, cx + r * 0.08, cy - r * 0.68, cx + r * 0.08, cy - r * 0.36);
      c.bezierCurveTo(cx + r * 0.08, cy - r * 0.12, cx - r * 0.18, cy - r * 0.1, cx - r * 0.18, cy + r * 0.1);
    }, 'stroke', lw * 1.1);
    p.gild((c) => c.arc(cx - r * 0.18, cy + r * 0.3, r * 0.07, 0, Math.PI * 2));
  } else {
    // 햇살 + 작은 꽃
    p.gild((c) => {
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const r0 = r * 0.62;
        const r1 = r * (i % 2 ? 0.88 : 1);
        c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      }
    }, 'stroke', lw);
    p.gild((c) => flower(c, cx, cy, r * 0.48, 5, -Math.PI / 2, 0.6));
    p.tint((c) => c.arc(cx, cy, r * 0.13, 0, Math.PI * 2), 'rgba(0,0,0,0.25)');
  }
}

// ── 공통 장식 ───────────────────────────────────────────────
function doubleFrame(p: Painter, inset: number, gap: number, lw = 1.6) {
  const { w, h } = p;
  p.gild((c) => c.rect(inset, inset, w - inset * 2, h - inset * 2), 'stroke', lw * 1.4);
  p.gild((c) => c.rect(inset + gap, inset + gap, w - (inset + gap) * 2, h - (inset + gap) * 2), 'stroke', lw * 0.7);
}

function blindFrame(p: Painter, base: string, inset: number) {
  const { w, h } = p;
  p.tint((c) => c.rect(inset, inset, w - inset * 2, h - inset * 2), shade(base, -0.35), 'stroke', 2.2);
  p.tint((c) => c.rect(inset + 1.5 * p.s, inset + 1.5 * p.s, w - inset * 2, h - inset * 2), shade(base, 0.12, 0.5), 'stroke', 1);
}

function corners(p: Painter, inset: number, size: number, draw: (c: Ctx, x: number, y: number, rot: number) => void, mode: 'fill' | 'stroke' = 'fill', lw = 1.4) {
  const { w, h } = p;
  const pts: [number, number, number][] = [
    [inset, inset, 0],
    [w - inset, inset, Math.PI / 2],
    [w - inset, h - inset, Math.PI],
    [inset, h - inset, -Math.PI / 2],
  ];
  for (const [x, y, r] of pts) p.gild((c) => draw(c, x, y, r), mode, lw);
  void size;
}

/** 쿼터/하프 바인딩: 책등 쪽 가죽 띠 + 앞쪽 모서리 가죽 삼각형 */
export function leatherCorners(p: Painter, d: BookDesign, spineSide: 'left' | 'right', strip: boolean) {
  const { w, h } = p;
  const col = d.cover === 'marbled' ? d.base : d.secondary;
  const cs = w * 0.2;
  const fx = spineSide === 'left' ? w : 0;
  const dir = spineSide === 'left' ? -1 : 1;
  const paint = (path: (c: Ctx) => void) => {
    p.paint(path, col, 'fill', 1, d.roughness);
    p.tint(path, 'rgba(0,0,0,0.0)');
  };
  paint((c) => {
    c.moveTo(fx, 0);
    c.lineTo(fx + dir * cs, 0);
    c.lineTo(fx, cs);
  });
  paint((c) => {
    c.moveTo(fx, h);
    c.lineTo(fx + dir * cs, h);
    c.lineTo(fx, h - cs);
  });
  // 모서리 가죽 가장자리 금박 괘선
  p.gild((c) => {
    c.moveTo(fx + dir * cs, 0);
    c.lineTo(fx, cs);
    c.moveTo(fx + dir * cs, h);
    c.lineTo(fx, h - cs);
  }, 'stroke', 1.2);
  if (strip) {
    const sw = w * 0.22;
    const sx = spineSide === 'left' ? 0 : w - sw;
    paint((c) => c.rect(sx, 0, sw, h));
    const lx = spineSide === 'left' ? sw : w - sw;
    p.gild((c) => {
      c.moveTo(lx, 0);
      c.lineTo(lx, h);
    }, 'stroke', 1.4);
  }
}

// ── 제목 블록 ───────────────────────────────────────────────
type TitleStyle = 'cartouche' | 'plain' | 'label' | 'arch';

export function titleBlock(p: Painter, d: BookDesign, t: CoverTitle, cx: number, cy: number, maxW: number, style: TitleStyle = 'plain') {
  const s = p.s;
  const kindFont = t.lang === 'ko' ? FONT_SERIF_KO : FONT_SERIF_EN;
  const kfs = Math.min(maxW / Math.max(4, [...t.kindLabel].length) * (t.lang === 'ko' ? 1.05 : 1.6), 46 * s);
  if (style === 'label' || style === 'cartouche') {
    const bw = maxW;
    const bh = kfs * 2.9;
    const path = (c: Ctx) =>
      style === 'label'
        ? roundRect(c, cx - bw / 2, cy - bh / 2, bw, bh, 6 * s)
        : (c.ellipse(cx, cy, bw / 2, bh / 2, 0, 0, Math.PI * 2), undefined);
    const labelCol = d.cover === 'leather' ? d.secondary : mix(d.base, '#000000', 0.08);
    p.paint(path, labelCol, 'fill', 1, 0.6);
    p.gild(path, 'stroke', 1.6);
    if (style === 'label') p.gild((c) => roundRect(c, cx - bw / 2 + 5 * s, cy - bh / 2 + 5 * s, bw - 10 * s, bh - 10 * s, 4 * s), 'stroke', 0.7);
  }
  p.gildText(t.kindLabel, cx, cy - kfs * 0.38, `700 ${kfs}px ${kindFont}`);
  const dateFs = kfs * 0.5;
  p.gildText(`${t.year}  ·  ${String(t.month).padStart(2, '0')}`, cx, cy + kfs * 0.62, `600 ${dateFs}px ${FONT_CAPS}`);
}

// ── 프리셋별 앞표지 ─────────────────────────────────────────
type CoverFn = (p: Painter, d: BookDesign, t: CoverTitle | null) => void;

const victorianRose: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  doubleFrame(p, 22 * s, 10 * s);
  corners(p, 40 * s, 40, (c, x, y, r) => fleuron(c, x, y, 34 * s, r + Math.PI * 0.75));
  // 장미 화환
  const cx = w / 2;
  const cy = h * 0.56;
  const R = w * 0.26;
  p.gild((c) => {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      leaf(c, cx + Math.cos(a) * R, cy + Math.sin(a) * R, 26 * s, 9 * s, a + Math.PI / 2 + (i % 2 ? 0.5 : -0.5));
    }
  });
  p.gild((c) => c.arc(cx, cy, R, 0, Math.PI * 2), 'stroke', 1.2);
  for (const [a, k] of [[-Math.PI / 2, 1], [Math.PI / 6, 0.8], [(5 * Math.PI) / 6, 0.8]] as const) {
    p.gild((c) => roseStroke(c, cx + Math.cos(a) * R, cy + Math.sin(a) * R, 22 * s * k), 'stroke', 1.5);
  }
  p.gild((c) => roseStroke(c, cx, cy, 44 * s), 'stroke', 1.8);
  if (t) titleBlock(p, d, t, w / 2, h * 0.2, w * 0.62, 'label');
};

const constellation: CoverFn = (p, d, t) => {
  const { w, h, s, rnd } = p;
  // 별 가루
  for (let i = 0; i < 70; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = (0.6 + rnd() * 1.6) * s;
    p.gild((c) => c.arc(x, y, r, 0, Math.PI * 2), 'fill', 1, { alpha: 0.85 });
  }
  // 별자리 (선 + 별)
  const groups = [
    [[0.18, 0.62], [0.28, 0.55], [0.38, 0.6], [0.46, 0.5], [0.58, 0.53]],
    [[0.62, 0.72], [0.72, 0.66], [0.8, 0.74], [0.74, 0.84], [0.64, 0.8]],
    [[0.2, 0.82], [0.3, 0.88], [0.42, 0.84]],
  ];
  for (const g of groups) {
    p.gild((c) => g.forEach(([x, y], i) => (i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h))), 'stroke', 0.8, { alpha: 0.8 });
    for (const [x, y] of g) p.gild((c) => star(c, x * w, y * h, 7 * s, 4, 0.3));
  }
  p.gild((c) => crescent(c, w * 0.72, h * 0.36, 46 * s, 0.55, -0.4));
  p.gild((c) => star(c, w * 0.58, h * 0.3, 10 * s, 4, 0.28));
  p.gild((c) => c.rect(18 * s, 18 * s, w - 36 * s, h - 36 * s), 'stroke', 1);
  if (t) titleBlock(p, d, t, w / 2, h * 0.16, w * 0.7, 'plain');
};

const botanical: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  // 세밀화: 잉크로 그린 고사리·잎 가지
  const ink = d.ink;
  const cx = w / 2;
  const by = h * 0.9;
  p.paint((c) => {
    c.moveTo(cx, by);
    c.bezierCurveTo(cx - 10 * s, h * 0.7, cx + 14 * s, h * 0.55, cx - 4 * s, h * 0.36);
  }, ink, 'stroke', 2.2, 0.8);
  for (let i = 0; i < 11; i++) {
    const t0 = i / 11;
    const y = by - t0 * (by - h * 0.38);
    const x = cx + Math.sin(t0 * 3) * 6 * s;
    const len = (1 - t0 * 0.6) * 70 * s;
    p.paint((c) => leaf(c, x, y, len, len * 0.22, -Math.PI + 0.55 + t0 * 0.3), mix(ink, d.base, 0.15), 'fill', 1, 0.8);
    p.paint((c) => leaf(c, x, y, len, len * 0.22, -0.55 - t0 * 0.3), mix(ink, d.base, 0.05), 'fill', 1, 0.8);
    p.paint((c) => {
      c.moveTo(x, y);
      c.lineTo(x - Math.cos(0.55 + t0 * 0.3) * len * 0.9, y - Math.sin(0.55 + t0 * 0.3) * len * 0.9);
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(0.55 + t0 * 0.3) * len * 0.9, y - Math.sin(0.55 + t0 * 0.3) * len * 0.9);
    }, shade(d.base, 0.2), 'stroke', 0.6, 0.8);
  }
  for (const [x, y, r] of [[0.3, 0.5, 10], [0.7, 0.62, 8], [0.34, 0.72, 7]] as const) {
    p.paint((c) => flower(c, x * w, y * h, r * s, 5, 0.3), '#B5655B', 'fill', 1, 0.8);
    p.paint((c) => c.arc(x * w, y * h, r * 0.3 * s, 0, Math.PI * 2), '#E2C27A', 'fill', 1, 0.8);
  }
  p.gild((c) => c.rect(24 * s, 24 * s, w - 48 * s, h - 48 * s), 'stroke', 1.2);
  if (t) titleBlock(p, d, t, w / 2, h * 0.17, w * 0.62, 'label');
};

const classicPanel: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  blindFrame(p, d.base, 14 * s);
  doubleFrame(p, 30 * s, 8 * s, 1.4);
  doubleFrame(p, 70 * s, 6 * s, 1);
  corners(p, 70 * s, 30, (c, x, y, r) => fleuron(c, x, y, 26 * s, r + Math.PI * 0.75));
  corners(p, 30 * s, 20, (c, x, y) => c.arc(x, y, 4 * s, 0, Math.PI * 2));
  // 중앙 마름모 (로젠지)
  const cx = w / 2;
  const cy = h * 0.55;
  const rw = w * 0.2;
  const rh = h * 0.16;
  p.gild((c) => {
    c.moveTo(cx, cy - rh);
    c.lineTo(cx + rw, cy);
    c.lineTo(cx, cy + rh);
    c.lineTo(cx - rw, cy);
    c.closePath();
  }, 'stroke', 1.6);
  p.gild((c) => flower(c, cx, cy, 22 * s, 8, 0, 0.35));
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) p.gild((c) => leaf(c, cx + Math.cos(a) * rw * 0.62, cy + Math.sin(a) * rh * 0.62, 16 * s, 5 * s, a));
  if (t) titleBlock(p, d, t, w / 2, h * 0.24, w * 0.5, 'plain');
};

const lace: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  // 레이스 테두리: 스캘럽 + 구멍
  const inset = 34 * s;
  const step = 22 * s;
  const ink = shade(d.base, 0.55);
  const edges: [number, number, number, number][] = [
    [inset, inset, w - inset, inset],
    [w - inset, inset, w - inset, h - inset],
    [w - inset, h - inset, inset, h - inset],
    [inset, h - inset, inset, inset],
  ];
  for (const [x0, y0, x1, y1] of edges) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.round(len / step);
    const dx = (x1 - x0) / n;
    const dy = (y1 - y0) / n;
    const nx = -dy / step;
    const ny = dx / step;
    for (let i = 0; i < n; i++) {
      const mx = x0 + dx * (i + 0.5);
      const my = y0 + dy * (i + 0.5);
      p.gild((c) => c.arc(mx - nx * 6 * s, my - ny * 6 * s, step * 0.48, 0, Math.PI * 2), 'stroke', 0.9);
      p.paint((c) => c.arc(mx - nx * 6 * s, my - ny * 6 * s, 2.4 * s, 0, Math.PI * 2), ink, 'fill', 1, 0.9);
    }
  }
  p.gild((c) => c.rect(inset + 18 * s, inset + 18 * s, w - (inset + 18 * s) * 2, h - (inset + 18 * s) * 2), 'stroke', 0.8);
  // 카메오 타원 + 레이스 꽃
  const cx = w / 2;
  const cy = h * 0.58;
  p.gild((c) => c.ellipse(cx, cy, w * 0.2, h * 0.17, 0, 0, Math.PI * 2), 'stroke', 1.6);
  p.gild((c) => c.ellipse(cx, cy, w * 0.2 - 8 * s, h * 0.17 - 8 * s, 0, 0, Math.PI * 2), 'stroke', 0.7);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    p.gild((c) => c.arc(cx + Math.cos(a) * (w * 0.2 + 9 * s), cy + Math.sin(a) * (h * 0.17 + 9 * s), 2.2 * s, 0, Math.PI * 2));
  }
  p.gild((c) => flower(c, cx, cy, 30 * s, 6, 0, 0.5), 'stroke', 1.2);
  p.gild((c) => c.arc(cx, cy, 6 * s, 0, Math.PI * 2));
  if (t) titleBlock(p, d, t, w / 2, h * 0.24, w * 0.56, 'plain');
};

const ditsyFloral: CoverFn = (p, d, t) => {
  const { w, h, s, rnd } = p;
  const cols = [d.ink, shade(d.secondary, 0.1), '#E8D3A6', '#F7EFE6'];
  const step = 46 * s;
  for (let y = 0; y < h + step; y += step) {
    for (let x = ((y / step) % 2) * (step / 2); x < w + step; x += step) {
      const jx = x + (rnd() - 0.5) * 10 * s;
      const jy = y + (rnd() - 0.5) * 10 * s;
      const col = cols[Math.floor(rnd() * 2)];
      p.paint((c) => flower(c, jx, jy, 9 * s, 5, rnd() * 6, 0.7), col, 'fill', 1, 0.85);
      p.paint((c) => c.arc(jx, jy, 2.6 * s, 0, Math.PI * 2), cols[2], 'fill', 1, 0.85);
      p.paint((c) => leaf(c, jx + 12 * s, jy + 10 * s, 10 * s, 3.5 * s, 0.6), '#7D8C6A', 'fill', 1, 0.85);
    }
  }
  if (t) titleBlock(p, d, t, w / 2, h * 0.36, w * 0.66, 'label');
};

const crest: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  doubleFrame(p, 20 * s, 9 * s, 1.6);
  // 띠 장식 (그릭 키 느낌의 사각 반복)
  const yb = h - 64 * s;
  p.gild((c) => {
    for (let x = 40 * s; x < w - 40 * s; x += 16 * s) {
      c.rect(x, yb, 8 * s, 8 * s);
    }
  }, 'stroke', 0.8);
  // 방패 + 왕관 + 월계수
  const cx = w / 2;
  const cy = h * 0.56;
  const sw = w * 0.2;
  const sh = h * 0.2;
  const shield = (c: Ctx) => {
    c.moveTo(cx - sw / 2, cy - sh / 2);
    c.lineTo(cx + sw / 2, cy - sh / 2);
    c.lineTo(cx + sw / 2, cy);
    c.quadraticCurveTo(cx + sw / 2, cy + sh * 0.4, cx, cy + sh / 2);
    c.quadraticCurveTo(cx - sw / 2, cy + sh * 0.4, cx - sw / 2, cy);
    c.closePath();
  };
  p.gild(shield, 'stroke', 2);
  p.gild((c) => {
    c.moveTo(cx, cy - sh / 2);
    c.lineTo(cx, cy + sh / 2);
    c.moveTo(cx - sw / 2, cy - sh * 0.08);
    c.lineTo(cx + sw / 2, cy - sh * 0.08);
  }, 'stroke', 1);
  p.gild((c) => star(c, cx - sw * 0.24, cy - sh * 0.3, 8 * s, 5));
  p.gild((c) => flower(c, cx + sw * 0.24, cy + sh * 0.12, 9 * s, 4, 0.4, 0.5));
  // 왕관
  const ky = cy - sh / 2 - 12 * s;
  p.gild((c) => {
    c.moveTo(cx - sw * 0.35, ky + 8 * s);
    c.lineTo(cx - sw * 0.4, ky - 12 * s);
    c.lineTo(cx - sw * 0.18, ky - 2 * s);
    c.lineTo(cx, ky - 18 * s);
    c.lineTo(cx + sw * 0.18, ky - 2 * s);
    c.lineTo(cx + sw * 0.4, ky - 12 * s);
    c.lineTo(cx + sw * 0.35, ky + 8 * s);
    c.closePath();
  });
  // 월계수
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 2 + side * (0.4 + i * 0.22);
      const rr = sw * 0.85;
      p.gild((c) => leaf(c, cx + Math.cos(a) * rr * 0.9, cy + sh * 0.05 + Math.sin(a) * rr * 0.75, 16 * s, 5 * s, a - side * 1.9));
    }
  }
  if (t) titleBlock(p, d, t, w / 2, h * 0.2, w * 0.56, 'plain');
};

const moonPhases: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  const y = h * 0.82;
  const n = 7;
  for (let i = 0; i < n; i++) {
    const x = w * (0.16 + (i * 0.68) / (n - 1));
    const r = 10 * s;
    if (i === 3) p.gild((c) => c.arc(x, y, r, 0, Math.PI * 2));
    else if (i === 0 || i === 6) p.gild((c) => c.arc(x, y, r, 0, Math.PI * 2), 'stroke', 1);
    else p.gild((c) => crescent(c, x, y, r, 0.2 + Math.abs(3 - i) * 0.25, i < 3 ? Math.PI : 0));
  }
  const cx = w / 2;
  const cy = h * 0.5;
  const R = w * 0.22;
  p.gild((c) => c.arc(cx, cy, R, 0, Math.PI * 2), 'stroke', 1.6);
  p.gild((c) => c.arc(cx, cy, R + 10 * s, 0, Math.PI * 2), 'stroke', 0.6);
  p.gild((c) => crescent(c, cx, cy, R - 8 * s, 0.42, -0.7));
  // 시구 같은 가는 선
  for (let i = 0; i < 3; i++) p.gild((c) => {
    c.moveTo(w * 0.28, h * (0.7 + i * 0.025));
    c.lineTo(w * 0.72, h * (0.7 + i * 0.025));
  }, 'stroke', 0.5, { alpha: 0.6 });
  p.gild((c) => c.rect(16 * s, 16 * s, w - 32 * s, h - 32 * s), 'stroke', 0.8);
  if (t) titleBlock(p, d, t, w / 2, h * 0.16, w * 0.62, 'plain');
};

const meadow: CoverFn = (p, d, t) => {
  const { w, h, s, rnd } = p;
  const ink = d.ink;
  for (let i = 0; i < 26; i++) {
    const x = (i / 25) * w * 0.9 + w * 0.05 + (rnd() - 0.5) * 12 * s;
    const top = h * (0.58 + rnd() * 0.2);
    const by = h - 22 * s;
    p.paint((c) => {
      c.moveTo(x, by);
      c.quadraticCurveTo(x + (rnd() - 0.5) * 20 * s, (top + by) / 2, x + (rnd() - 0.5) * 10 * s, top);
    }, shade(d.base, -0.25), 'stroke', 1.1, 0.85);
    const kind = i % 3;
    if (kind === 0) p.paint((c) => flower(c, x, top, 8 * s, 5, rnd() * 6, 0.6), ink, 'fill', 1, 0.85);
    else if (kind === 1) p.paint((c) => { for (let k = 0; k < 4; k++) c.arc(x, top + k * 7 * s, 3 * s, 0, Math.PI * 2); }, '#C47A7A', 'fill', 1, 0.85);
    else p.paint((c) => leaf(c, x, top + 8 * s, 14 * s, 4 * s, -Math.PI / 2 - 0.3), shade(d.base, -0.3), 'fill', 1, 0.85);
  }
  p.gild((c) => c.rect(20 * s, 20 * s, w - 40 * s, h - 40 * s), 'stroke', 1);
  if (t) titleBlock(p, d, t, w / 2, h * 0.3, w * 0.6, 'label');
};

const nouveau: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  // 아치형 프레임
  p.gild((c) => {
    c.moveTo(34 * s, h - 34 * s);
    c.lineTo(34 * s, h * 0.3);
    c.bezierCurveTo(34 * s, 40 * s, w - 34 * s, 40 * s, w - 34 * s, h * 0.3);
    c.lineTo(w - 34 * s, h - 34 * s);
    c.closePath();
  }, 'stroke', 1.8);
  // 휘감기는 줄기(휘플래시) 좌우 대칭
  for (const side of [-1, 1]) {
    const x0 = w / 2 + side * w * 0.08;
    p.gild((c) => {
      c.moveTo(x0, h - 40 * s);
      c.bezierCurveTo(x0 + side * w * 0.3, h * 0.75, x0 - side * w * 0.12, h * 0.5, x0 + side * w * 0.22, h * 0.34);
    }, 'stroke', 1.6);
    p.gild((c) => {
      c.moveTo(x0, h - 40 * s);
      c.bezierCurveTo(x0 + side * w * 0.18, h * 0.8, x0 + side * w * 0.02, h * 0.62, x0 + side * w * 0.12, h * 0.5);
    }, 'stroke', 1);
    // 백합
    const fx = x0 + side * w * 0.22;
    const fy = h * 0.34;
    for (const a of [-0.5, 0, 0.5]) p.gild((c) => leaf(c, fx, fy, 30 * s, 8 * s, -Math.PI / 2 + a * side));
    for (let i = 0; i < 4; i++) p.gild((c) => leaf(c, x0 + side * w * (0.1 + i * 0.03), h * (0.8 - i * 0.08), 22 * s, 6 * s, -Math.PI / 2 + side * (0.9 - i * 0.1)));
  }
  p.gild((c) => c.arc(w / 2, h * 0.24, 7 * s, 0, Math.PI * 2));
  if (t) titleBlock(p, d, t, w / 2, h * 0.52, w * 0.4, 'plain');
};

const sunburst: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  const cx = w / 2;
  const cy = h * 0.78;
  for (let i = 0; i < 31; i++) {
    const a = Math.PI + (i / 30) * Math.PI;
    const r0 = w * 0.16;
    const r1 = w * (i % 2 ? 0.5 : 0.62);
    p.gild((c) => {
      c.moveTo(cx + Math.cos(a - 0.025) * r0, cy + Math.sin(a - 0.025) * r0);
      c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.lineTo(cx + Math.cos(a + 0.025) * r0, cy + Math.sin(a + 0.025) * r0);
    });
  }
  p.gild((c) => c.arc(cx, cy, w * 0.14, Math.PI, 0));
  p.gild((c) => {
    c.moveTo(30 * s, cy);
    c.lineTo(w - 30 * s, cy);
  }, 'stroke', 1.4);
  for (let i = 0; i < 3; i++) p.gild((c) => {
    c.moveTo(w * 0.2 + i * 8 * s, cy + 18 * s + i * 10 * s);
    c.lineTo(w * 0.8 - i * 8 * s, cy + 18 * s + i * 10 * s);
  }, 'stroke', 0.8);
  p.gild((c) => c.rect(18 * s, 18 * s, w - 36 * s, h - 36 * s), 'stroke', 1.2);
  if (t) titleBlock(p, d, t, w / 2, h * 0.2, w * 0.6, 'plain');
};

const marbleQuarter: CoverFn = (p, d, t) => {
  const { w, h } = p;
  if (t) titleBlock(p, d, t, w * 0.6, h * 0.3, w * 0.5, 'label');
};

const mapleLeaves: CoverFn = (p, d, t) => {
  const { w, h, s, rnd } = p;
  const spots: [number, number][] = [];
  for (let i = 0; i < 16; i++) spots.push([0.1 + rnd() * 0.8, 0.42 + rnd() * 0.5]);
  for (const [x, y] of spots) {
    const sz = (16 + rnd() * 16) * s;
    const rot = rnd() * 6;
    if (rnd() > 0.45) p.gild((c) => mapleLeaf(c, x * w, y * h, sz, rot));
    else p.paint((c) => mapleLeaf(c, x * w, y * h, sz, rot), d.ink, 'fill', 1, 0.85);
  }
  p.gild((c) => c.rect(22 * s, 22 * s, w - 44 * s, h - 44 * s), 'stroke', 1);
  if (t) titleBlock(p, d, t, w / 2, h * 0.2, w * 0.6, 'plain');
};

const snowflakeCover: CoverFn = (p, d, t) => {
  const { w, h, s, rnd } = p;
  // 크림 띠 (투톤)
  p.paint((c) => c.rect(0, h * 0.6, w, h * 0.4), d.secondary, 'fill', 1, 0.85);
  p.gild((c) => {
    c.moveTo(0, h * 0.6);
    c.lineTo(w, h * 0.6);
  }, 'stroke', 2);
  for (let i = 0; i < 9; i++) {
    const x = (0.12 + rnd() * 0.76) * w;
    const y = (0.3 + rnd() * 0.25) * h;
    p.gild((c) => snowflake(c, x, y, (8 + rnd() * 12) * s), 'stroke', 1.1);
  }
  for (let i = 0; i < 7; i++) {
    const x = (0.12 + i * 0.125) * w;
    p.paint((c) => snowflake(c, x, h * 0.8, 10 * s), shade(d.base, 0.05), 'stroke', 1.3, 0.85);
  }
  if (t) titleBlock(p, d, t, w / 2, h * 0.16, w * 0.6, 'plain');
};

const filigree: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  p.gild((c) => c.rect(26 * s, 26 * s, w - 52 * s, h - 52 * s), 'stroke', 1);
  const scrolls = (cx: number, cy: number, k: number) => {
    for (const dir of [-1, 1]) {
      p.gild((c) => scroll(c, cx + dir * 26 * s * k, cy, 22 * s * k, 1.3, dir, dir > 0 ? Math.PI : 0), 'stroke', 1.2);
      p.gild((c) => scroll(c, cx + dir * 52 * s * k, cy + 6 * s * k, 14 * s * k, 1.2, -dir, 0), 'stroke', 1);
    }
    p.gild((c) => leaf(c, cx, cy + 4 * s, 18 * s * k, 6 * s * k, -Math.PI / 2));
  };
  scrolls(w / 2, 56 * s, 1);
  scrolls(w / 2, h - 50 * s, 1);
  corners(p, 26 * s, 0, (c, x, y, r) => scroll(c, x + Math.cos(r + Math.PI / 4) * 18 * s, y + Math.sin(r + Math.PI / 4) * 18 * s, 14 * s, 1.2, 1, r), 'stroke', 1);
  const cx = w / 2;
  const cy = h * 0.55;
  p.gild((c) => c.ellipse(cx, cy, w * 0.18, h * 0.12, 0, 0, Math.PI * 2), 'stroke', 1.2);
  for (const dir of [-1, 1]) {
    p.gild((c) => scroll(c, cx + dir * w * 0.25, cy, 18 * s, 1.5, dir, 0), 'stroke', 1.1);
  }
  p.gild((c) => flower(c, cx, cy, 16 * s, 6, 0, 0.45), 'stroke', 1);
  if (t) titleBlock(p, d, t, w / 2, h * 0.3, w * 0.56, 'plain');
};

const waves: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  // 청해파(세이가이하)
  const r = 26 * s;
  for (let row = 0; row < 7; row++) {
    const y = h - 20 * s - row * r * 0.5;
    if (y < h * 0.5) break;
    const off = row % 2 ? r : 0;
    for (let x = -r + off; x < w + r; x += r * 2) {
      for (const k of [1, 0.72, 0.44]) p.gild((c) => c.arc(x, y, r * k, Math.PI, 0), 'stroke', 0.9, { alpha: 0.95 });
    }
  }
  // 넘실 큰 물결
  p.gild((c) => {
    c.moveTo(20 * s, h * 0.42);
    for (let x = 20 * s; x <= w - 20 * s; x += 4 * s) c.lineTo(x, h * 0.42 + Math.sin(x / (30 * s)) * 6 * s);
  }, 'stroke', 1.4);
  p.gild((c) => c.rect(16 * s, 16 * s, w - 32 * s, h - 32 * s), 'stroke', 1);
  if (t) titleBlock(p, d, t, w / 2, h * 0.22, w * 0.6, 'plain');
};

const wildflowers: CoverFn = (p, d, t) => {
  const { w, h, s, rnd } = p;
  const cols = [d.ink, '#D9A441', '#8C6A9E', '#E7B8A8'];
  for (let i = 0; i < 46; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    if (y > h * 0.22 && y < h * 0.48 && x > w * 0.18 && x < w * 0.82) continue;
    const col = cols[i % cols.length];
    p.paint((c) => {
      c.moveTo(x, y);
      c.quadraticCurveTo(x - 6 * s, y + 14 * s, x + 2 * s, y + 26 * s);
    }, d.secondary, 'stroke', 1, 0.9);
    p.paint((c) => flower(c, x, y, (5 + rnd() * 5) * s, 5, rnd() * 6, 0.62), col, 'fill', 1, 0.9);
    if (i % 3 === 0) p.paint((c) => leaf(c, x + 1 * s, y + 16 * s, 10 * s, 3 * s, 0.4), d.secondary, 'fill', 1, 0.9);
  }
  if (t) titleBlock(p, d, t, w / 2, h * 0.35, w * 0.62, 'label');
};

const hearts: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  const inset = 30 * s;
  p.gild((c) => c.rect(inset, inset, w - inset * 2, h - inset * 2), 'stroke', 1);
  // 작은 하트 사슬 테두리
  const step = 24 * s;
  for (let x = inset + step; x < w - inset; x += step) {
    p.gild((c) => heart(c, x, inset + 14 * s, 8 * s));
    p.gild((c) => heart(c, x, h - inset - 14 * s, 8 * s));
  }
  const cx = w / 2;
  const cy = h * 0.58;
  p.gild((c) => c.ellipse(cx, cy, w * 0.2, h * 0.14, 0, 0, Math.PI * 2), 'stroke', 1.4);
  p.gild((c) => heart(c, cx, cy + 6 * s, 40 * s), 'stroke', 1.8);
  p.gild((c) => heart(c, cx, cy + 4 * s, 18 * s));
  for (const dir of [-1, 1]) for (let i = 0; i < 4; i++) p.gild((c) => leaf(c, cx + dir * (w * 0.2 + 4 * s), cy - 20 * s + i * 14 * s, 14 * s, 4 * s, dir > 0 ? 0.3 : Math.PI - 0.3));
  if (t) titleBlock(p, d, t, w / 2, h * 0.24, w * 0.58, 'plain');
};

const astrolabe: CoverFn = (p, d, t) => {
  const { w, h, s, rnd } = p;
  doubleFrame(p, 18 * s, 8 * s, 1.4);
  const cx = w / 2;
  const cy = h * 0.58;
  const R = w * 0.3;
  p.gild((c) => c.arc(cx, cy, R, 0, Math.PI * 2), 'stroke', 2);
  p.gild((c) => c.arc(cx, cy, R - 12 * s, 0, Math.PI * 2), 'stroke', 0.8);
  p.gild((c) => {
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const r0 = R - (i % 6 === 0 ? 12 : 6) * s;
      c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    }
  }, 'stroke', 0.7);
  // 황도 원 + 열대선
  p.gild((c) => c.ellipse(cx + 10 * s, cy - 8 * s, R * 0.62, R * 0.62, 0, 0, Math.PI * 2), 'stroke', 1.2);
  p.gild((c) => c.arc(cx, cy, R * 0.32, 0, Math.PI * 2), 'stroke', 0.8);
  p.gild((c) => {
    c.moveTo(cx - R, cy);
    c.lineTo(cx + R, cy);
    c.moveTo(cx, cy - R);
    c.lineTo(cx, cy + R);
  }, 'stroke', 0.6);
  for (let i = 0; i < 10; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = R * (0.3 + rnd() * 0.5);
    p.gild((c) => star(c, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, (4 + rnd() * 4) * s, 4, 0.3));
  }
  // 나침반 장미
  p.gild((c) => star(c, cx, cy, 20 * s, 8, 0.32));
  // 상단 고리(쿠르시)
  p.gild((c) => c.arc(cx, cy - R - 14 * s, 9 * s, 0, Math.PI * 2), 'stroke', 1.6);
  if (t) titleBlock(p, d, t, w / 2, h * 0.17, w * 0.6, 'plain');
};

const minimalRule: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  blindFrame(p, d.base, 18 * s);
  p.gild((c) => c.rect(30 * s, 30 * s, w - 60 * s, h - 60 * s), 'stroke', 0.9);
  p.gild((c) => fleuron(c, w / 2, h * 0.62, 16 * s, 0));
  if (t) titleBlock(p, d, t, w / 2, h * 0.42, w * 0.6, 'plain');
};

const lattice: CoverFn = (p, d, t) => {
  const { w, h, s } = p;
  doubleFrame(p, 20 * s, 8 * s, 1.3);
  const x0 = 40 * s;
  const y0 = 40 * s;
  const x1 = w - 40 * s;
  const y1 = h - 40 * s;
  const step = 34 * s;
  // 마름모 격자 (블라인드 압인 + 교차점 금박 점)
  for (let k = -h; k < w + h; k += step) {
    p.tint((c) => {
      c.moveTo(x0 + k, y0);
      c.lineTo(x0 + k + (y1 - y0), y1);
      c.moveTo(x0 + k, y0);
      c.lineTo(x0 + k - (y1 - y0), y1);
    }, shade(d.base, -0.3, 0.8), 'stroke', 1.4);
  }
  p.c.save();
  for (let y = y0 + step / 2; y < y1; y += step / 2) {
    for (let x = x0 + (((y - y0) / (step / 2)) % 2 ? step / 2 : 0); x < x1; x += step) {
      p.gild((c) => star(c, x, y, 4 * s, 4, 0.4));
    }
  }
  p.c.restore();
  // 중앙 패널을 비워 제목
  const pw = w * 0.56;
  const ph = h * 0.2;
  p.paint((c) => c.rect((w - pw) / 2, h * 0.4 - ph / 2, pw, ph), d.base, 'fill', 1, d.roughness);
  p.gild((c) => c.rect((w - pw) / 2, h * 0.4 - ph / 2, pw, ph), 'stroke', 1.4);
  if (t) titleBlock(p, d, t, w / 2, h * 0.4, pw * 0.85, 'plain');
};

export const COVER_PATTERNS: Record<string, CoverFn> = {
  victorianRose,
  constellation,
  botanical,
  classicPanel,
  lace,
  ditsyFloral,
  crest,
  moonPhases,
  meadow,
  nouveau,
  sunburst,
  marbleQuarter,
  mapleLeaves,
  snowflake: snowflakeCover,
  filigree,
  waves,
  wildflowers,
  hearts,
  astrolabe,
  minimalRule,
  lattice,
};

// ── 뒤표지 (제목 없이 절제된 장식) ──────────────────────────
export function drawBack(p: Painter, d: BookDesign) {
  const { w, h, s } = p;
  if (d.cover === 'leather') {
    blindFrame(p, d.base, 20 * s);
    blindFrame(p, d.base, 40 * s);
    p.gild((c) => fleuron(c, w / 2, h / 2 + 10 * s, 16 * s, 0));
  } else if (d.cover === 'marbled') {
    // 대리석 면만
  } else if (d.cover === 'printed') {
    // 무늬가 이어지는 인쇄 천: 작은 엠블럼만
    p.gild((c) => c.arc(w / 2, h * 0.86, 8 * s, 0, Math.PI * 2), 'stroke', 1);
  } else {
    p.gild((c) => c.rect(24 * s, 24 * s, w - 48 * s, h - 48 * s), 'stroke', 0.8, { alpha: 0.85 });
    p.gild((c) => star(c, w / 2, h * 0.86, 6 * s, 4, 0.35));
  }
}

// ── 책등 ────────────────────────────────────────────────────
export interface SpineInfo {
  kind: BookKind;
  kindLabel: string;
  year: number;
  month: number;
  lang: 'ko' | 'en';
  /** 제본 마디(밴드)의 높이 위치 (0..1, 위=0) */
  bands: number[];
}

export function bandPositions(n: number): number[] {
  if (n <= 0) return [];
  const top = 0.1;
  const bottom = 0.9;
  return Array.from({ length: n }, (_, i) => top + ((bottom - top) * (i + 0.5)) / n);
}

function spineOrnament(p: Painter, d: BookDesign, cx: number, cy: number, r: number) {
  switch (d.pattern) {
    case 'constellation':
    case 'astrolabe':
      p.gild((c) => star(c, cx, cy, r, 4, 0.3));
      break;
    case 'moonPhases':
      p.gild((c) => crescent(c, cx, cy, r * 0.8, 0.5, -0.5));
      break;
    case 'mapleLeaves':
      p.gild((c) => mapleLeaf(c, cx, cy, r * 0.9));
      break;
    case 'snowflake':
      p.gild((c) => snowflake(c, cx, cy, r * 0.9), 'stroke', 1);
      break;
    case 'hearts':
      p.gild((c) => heart(c, cx, cy + r * 0.2, r * 1.1));
      break;
    case 'waves':
      p.gild((c) => {
        for (const k of [1, 0.6]) c.arc(cx, cy + r * 0.4, r * k, Math.PI, 0);
      }, 'stroke', 1);
      break;
    case 'botanical':
    case 'meadow':
    case 'wildflowers':
    case 'ditsyFloral':
      p.gild((c) => flower(c, cx, cy, r * 0.8, 5, -Math.PI / 2, 0.55));
      break;
    default:
      p.gild((c) => fleuron(c, cx, cy + r * 0.4, r * 1.1, 0));
  }
}

export function drawSpine(p: Painter, d: BookDesign, info: SpineInfo) {
  const { w, h, s } = p;
  const kindFont = info.lang === 'ko' ? FONT_SERIF_KO : FONT_SERIF_EN;
  const yy = String(info.year);
  const mm = String(info.month).padStart(2, '0');
  // 머리·꼬리 금박 괘선 (공통)
  const rule = (y: number, dbl = true) => {
    p.gild((c) => {
      c.moveTo(0, y);
      c.lineTo(w, y);
    }, 'stroke', 1.4);
    if (dbl)
      p.gild((c) => {
        c.moveTo(0, y + 5 * s);
        c.lineTo(w, y + 5 * s);
      }, 'stroke', 0.7);
  };
  const dateBlock = (cy: number, maxW: number) => {
    const fs = Math.min(maxW / 2.9, h * 0.04);
    p.gildText(yy, w / 2, cy - fs * 0.62, `600 ${fs}px ${FONT_CAPS}`);
    p.gildText(mm, w / 2, cy + fs * 0.62, `700 ${fs * 1.15}px ${FONT_CAPS}`);
  };
  const kindText = (top: number, bottom: number, maxW: number) => {
    if (info.lang === 'ko') p.gildVertical(info.kindLabel, w / 2, top, bottom, maxW, kindFont);
    else {
      const fs = Math.min(maxW * 0.62, ((bottom - top) / Math.max(5, info.kindLabel.length)) * 1.7);
      p.gildText(info.kindLabel, w / 2, (top + bottom) / 2, `700 ${fs}px ${kindFont}`, 'center', { rotate: Math.PI / 2, maxW: bottom - top });
    }
  };

  const mw = w * 0.9;
  if (d.spineLayout === 'bands' && info.bands.length) {
    const ys = info.bands.map((b) => b * h);
    // 밴드 위 금박 선 (실제 돌기 지오메트리와 같은 위치)
    for (const y of ys) {
      p.gild((c) => {
        c.moveTo(0, y - 6 * s);
        c.lineTo(w, y - 6 * s);
        c.moveTo(0, y + 6 * s);
        c.lineTo(w, y + 6 * s);
      }, 'stroke', 0.9);
      p.gild((c) => {
        for (let x = 4 * s; x < w; x += 7 * s) c.arc(x, y, 1.3 * s, 0, Math.PI * 2);
      });
    }
    const panels = [[0.03 * h, ys[0]], ...ys.slice(0, -1).map((y, i) => [y, ys[i + 1]]), [ys[ys.length - 1], h * 0.97]];
    panels.forEach(([a, b], i) => {
      const cy = (a + b) / 2;
      const ph = b - a;
      if (i === 1) {
        // 제목 라벨(대비 가죽 패치)
        const lw = w * 0.84;
        const lh = ph - 18 * s;
        const lab = (c: Ctx) => roundRect(c, (w - lw) / 2, cy - lh / 2, lw, lh, 3 * s);
        p.paint(lab, d.cover === 'marbled' ? d.secondary : mix(d.secondary, '#000000', 0.15), 'fill', 1, 0.55);
        p.gild(lab, 'stroke', 0.9);
        kindText(cy - lh / 2 + 6 * s, cy + lh / 2 - 6 * s, lw * 0.9);
      } else if (i === 2) {
        dateBlock(cy, mw);
      } else if (i === panels.length - 1) {
        drawKindSymbol(p, info.kind, w / 2, cy, Math.min(w * 0.26, ph * 0.28), 1.2);
      } else {
        spineOrnament(p, d, w / 2, cy, Math.min(w * 0.24, ph * 0.26));
      }
    });
  } else if (d.spineLayout === 'label') {
    rule(h * 0.04);
    rule(h * 0.94);
    const lw = w * 0.86;
    const ly = h * 0.16;
    const lh = h * 0.42;
    const lab = (c: Ctx) => roundRect(c, (w - lw) / 2, ly, lw, lh, 4 * s);
    p.paint(lab, d.cover === 'printed' ? shade(d.secondary, 0.82) : shade(d.base, 0.75), 'fill', 1, 0.75);
    p.paint(lab, shade(d.secondary, -0.2), 'stroke', 1.2, 0.7);
    // 종이 라벨 위 잉크 글씨
    const inkCol = d.cover === 'printed' ? d.secondary : shade(d.base, -0.45);
    const kfs = Math.min(lw * 0.62, (lh * 0.62) / Math.max(4, [...info.kindLabel].length));
    if (info.lang === 'ko') {
      const chars = [...info.kindLabel].filter((c) => c !== ' ');
      chars.forEach((ch, i) => {
        p.c.save();
        p.c.font = `700 ${kfs}px ${kindFont}`;
        p.c.fillStyle = inkCol;
        p.c.textAlign = 'center';
        p.c.textBaseline = 'middle';
        p.c.fillText(ch, w / 2, ly + lh * 0.1 + kfs * 0.6 + i * kfs * 1.05);
        p.c.restore();
      });
    } else {
      p.c.save();
      p.c.translate(w / 2, ly + lh / 2);
      p.c.rotate(Math.PI / 2);
      p.c.font = `700 ${Math.min(lw * 0.5, 40 * s)}px ${kindFont}`;
      p.c.fillStyle = inkCol;
      p.c.textAlign = 'center';
      p.c.textBaseline = 'middle';
      p.c.fillText(info.kindLabel, 0, 0, lh * 0.9);
      p.c.restore();
    }
    dateBlock(h * 0.68, mw);
    drawKindSymbol(p, info.kind, w / 2, h * 0.83, Math.min(w * 0.24, h * 0.035), 1.1);
  } else if (d.spineLayout === 'celestial') {
    rule(h * 0.035);
    rule(h * 0.945);
    for (let i = 0; i < 9; i++) {
      const y = h * (0.06 + p.rnd() * 0.06);
      const x = w * (0.15 + p.rnd() * 0.7);
      p.gild((c) => c.arc(x, y, 1.2 * s, 0, Math.PI * 2));
      const y2 = h * (0.86 + p.rnd() * 0.07);
      p.gild((c) => c.arc(w * (0.15 + p.rnd() * 0.7), y2, 1.2 * s, 0, Math.PI * 2));
    }
    spineOrnament(p, d, w / 2, h * 0.12, Math.min(w * 0.28, 16 * s));
    kindText(h * 0.2, h * 0.58, mw);
    dateBlock(h * 0.68, mw);
    drawKindSymbol(p, info.kind, w / 2, h * 0.82, Math.min(w * 0.24, h * 0.034), 1.1);
  } else if (d.spineLayout === 'vertical') {
    rule(h * 0.035);
    rule(h * 0.945);
    spineOrnament(p, d, w / 2, h * 0.1, Math.min(w * 0.26, 16 * s));
    dateBlock(h * 0.2, mw);
    kindText(h * 0.28, h * 0.74, mw);
    drawKindSymbol(p, info.kind, w / 2, h * 0.84, Math.min(w * 0.25, h * 0.035), 1.1);
  } else {
    // minimal: 굵은 괘선 두 쌍 사이에 제목
    rule(h * 0.06);
    rule(h * 0.9);
    if (info.bands.length) for (const b of info.bands) p.gild((c) => { c.moveTo(0, b * h); c.lineTo(w, b * h); }, 'stroke', 0.9);
    dateBlock(h * 0.16, mw);
    kindText(h * 0.26, h * 0.7, mw);
    drawKindSymbol(p, info.kind, w / 2, h * 0.8, Math.min(w * 0.22, h * 0.03), 1);
  }
}
