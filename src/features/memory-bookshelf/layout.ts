import type { BookModel } from './types';
import { DESIGN_BY_ID } from './designs';
import { mulberry32 } from './random';

/** 책장 치수 (월드 단위 ≈ 미터 느낌, 선반 한 칸 내부 높이 0.425) */
export const CASE = {
  innerW: 1.5,
  rowH: 0.46,
  shelfT: 0.035,
  depth: 0.38,
  sideT: 0.065,
  baseH: 0.16,
  crownH: 0.12,
  bookendH: 0.15,
  monthGap: 0.034,
  bookGap: 0.0035,
} as const;

export type DecorType = 'candle' | 'globe' | 'vase';

export interface PlacedBook {
  id: string;
  row: number;
  /** 책 바닥 중심 (책 두께 방향 x, 깊이 방향 z) */
  x: number;
  y: number;
  z: number;
  /** 오른쪽으로 기울어진 각도 (rad, 시계 방향) */
  lean: number;
  /** 이번 달 독서대 위에 표지가 보이게 세운 책 */
  display: boolean;
}

export interface ShelfLayout {
  rows: number;
  hasDisplayRow: boolean;
  books: PlacedBook[];
  bookends: { row: number; x: number; side: 'left' | 'right' }[];
  decor: { row: number; x: number; type: DecorType; scale: number }[];
  /** 각 행 선반 윗면 y */
  shelfY: number[];
  totalH: number;
  /** 행 내부 오른쪽 여유 폭 (검증용) */
  freeSpace: number[];
  /** 앞 받침턱이 있는 행 (표지가 보이게 세운 책) */
  displayRows: number[];
}

const halfW = CASE.innerW / 2;

export function bookDepthOf(b: Pick<BookModel, 'height' | 'designId'>): number {
  const d = DESIGN_BY_ID[b.designId];
  return Math.min(CASE.depth - 0.06, b.height * (d?.aspect ?? 0.7));
}

/**
 * 한 해의 책장 배치. 완성된 책은 시간순으로 왼쪽 위부터, 같은 달은 붙여서(달 사이엔 살짝 간격) 꽂는다.
 * 현재 연도는 맨 윗칸을 '이번 달 독서대'로 쓰고 작성 중인 책을 표지가 보이게 세운다.
 */
export function layoutYear(completed: BookModel[], inProgress: BookModel[], opts: { isCurrentYear: boolean; seed: number }): ShelfLayout {
  const rnd = mulberry32(Math.floor(opts.seed * 4294967296) ^ 0x5bd1e995);
  const hasDisplayRow = opts.isCurrentYear;
  // 1) 월 묶음 → 행 채우기 (폭 기준)
  const months: BookModel[][] = [];
  for (const b of completed) {
    const last = months[months.length - 1];
    if (last && last[0].monthKey === b.monthKey) last.push(b);
    else months.push([b]);
  }
  const usable = CASE.innerW - 0.02 - 0.075; // 왼쪽 벽 여백 + 오른쪽 북엔드 자리
  const rowsOfMonths: BookModel[][][] = [];
  let cur: BookModel[][] = [];
  let w = 0;
  for (const m of months) {
    // 책마다 최대 0.002 의 자연스러운 간격 흔들림이 더해지므로 넉넉히 계산
    const booksW = m.reduce((s, b) => s + b.thickness + CASE.bookGap + 0.002, 0);
    if (cur.length && w + CASE.monthGap + booksW > usable) {
      rowsOfMonths.push(cur);
      cur = [];
      w = 0;
    }
    w += (cur.length ? CASE.monthGap : 0) + booksW;
    cur.push(m);
  }
  if (cur.length) rowsOfMonths.push(cur);
  const bookRows = Math.max(1, rowsOfMonths.length);
  const rows = bookRows + (hasDisplayRow ? 1 : 0);
  const baseRow = hasDisplayRow ? 1 : 0;

  const shelfY: number[] = [];
  for (let r = 0; r < rows; r++) shelfY.push(CASE.baseH + (rows - 1 - r) * CASE.rowH);
  const totalH = CASE.baseH + rows * CASE.rowH + CASE.crownH;

  const books: PlacedBook[] = [];
  const bookends: ShelfLayout['bookends'] = [];
  const decor: ShelfLayout['decor'] = [];
  const freeSpace: number[] = [];
  const decorCycle: DecorType[] = ['candle', 'vase', 'globe'];
  let decorIdx = Math.floor(rnd() * 3);

  // 2) 완성된 책 행
  for (let i = 0; i < bookRows; i++) {
    const row = baseRow + i;
    const ms = rowsOfMonths[i] ?? [];
    let x = -halfW + 0.012;
    const placed: { b: BookModel; left: number }[] = [];
    ms.forEach((m, mi) => {
      if (mi > 0) x += CASE.monthGap;
      for (const b of m) {
        placed.push({ b, left: x });
        x += b.thickness + CASE.bookGap + rnd() * 0.002;
      }
    });
    let rightEdge = x;
    const lastP = placed[placed.length - 1];
    let lean = 0;
    // 여유가 있으면 마지막 책을 북엔드 쪽으로 살짝 기대어 둔다 (3.5~7°)
    if (lastP && halfW - rightEdge > 0.14 && rnd() < 0.75) lean = (3.5 + rnd() * 3.5) * (Math.PI / 180);
    for (const p of placed) {
      const T = p.b.thickness;
      const zJ = (rnd() - 0.5) * 0.014;
      const depth = bookDepthOf(p.b);
      const z = CASE.depth / 2 - depth / 2 - 0.02 + zJ;
      if (p === lastP && lean > 0) {
        const pivot = p.left + T;
        books.push({ id: p.b.id, row, x: pivot - (T / 2) * Math.cos(lean), y: shelfY[row] + (T / 2) * Math.sin(lean), z, lean, display: false });
        rightEdge = pivot + CASE.bookendH * Math.tan(lean) + 0.002;
      } else {
        books.push({ id: p.b.id, row, x: p.left + T / 2, y: shelfY[row], z, lean: 0, display: false });
      }
    }
    if (placed.length) bookends.push({ row, x: rightEdge, side: 'right' });
    const endX = placed.length ? rightEdge + 0.03 : -halfW + 0.02;
    const free = halfW - endX;
    freeSpace.push(free);
    if (free > 0.26) {
      decor.push({ row, x: endX + free / 2, type: decorCycle[decorIdx++ % 3], scale: 0.9 + rnd() * 0.2 });
    }
  }

  // 3) 이번 달 독서대 (표지가 보이게, 살짝 뒤로 기대어)
  if (hasDisplayRow) {
    const n = inProgress.length;
    const gap = 0.07;
    const widths = inProgress.map((b) => bookDepthOf(b));
    const total = widths.reduce((s, v) => s + v, 0) + gap * Math.max(0, n - 1);
    let x = -total / 2 - (n ? 0.12 : 0);
    inProgress.forEach((b, i) => {
      books.push({ id: b.id, row: 0, x: x + widths[i] / 2, y: shelfY[0], z: 0.02, lean: 0, display: true });
      x += widths[i] + gap;
    });
    decor.push({ row: 0, x: halfW - 0.2, type: n === 0 ? 'globe' : decorCycle[decorIdx++ % 3], scale: 1 });
    freeSpace.unshift(0);
  }

  return { rows, hasDisplayRow, books, bookends, decor, shelfY, totalH, freeSpace, displayRows: hasDisplayRow ? [0] : [] };
}

/** 테스트용 디자인 갤러리: 한 칸에 3권씩 표지가 보이게 */
export function layoutGallery(models: BookModel[]): ShelfLayout {
  const perRow = 3;
  const rows = Math.ceil(models.length / perRow);
  const shelfY: number[] = [];
  for (let r = 0; r < rows; r++) shelfY.push(CASE.baseH + (rows - 1 - r) * CASE.rowH);
  const books: PlacedBook[] = [];
  models.forEach((b, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    books.push({ id: b.id, row, x: (col - 1) * 0.46, y: shelfY[row], z: 0.02, lean: 0, display: true });
  });
  return {
    rows,
    hasDisplayRow: false,
    books,
    bookends: [],
    decor: [],
    shelfY,
    totalH: CASE.baseH + rows * CASE.rowH + CASE.crownH,
    freeSpace: shelfY.map(() => 0),
    displayRows: shelfY.map((_, i) => i),
  };
}
