import type { BookKind, BookModel, BookshelfInput, MonthKey, ShelfRecord } from './types';
import { BOOK_KINDS } from './types';
import { assignDesign } from './designs';
import { getKstMonthKey, parseMonthKey } from './month';
import { hashString, mulberry32 } from './random';

export const bookIdOf = (coupleId: string, kind: BookKind, monthKey: MonthKey) => `${coupleId}:${kind}:${monthKey}`;

/** 기록량 → 두께: 최소·최대 사이를 부드럽게 포화 보간 (얇은 달도 책답게, 많은 달도 과하지 않게) */
export const PAGES_HALF_LIFE = 16;
export function interpolateThickness(pages: number, [min, max]: [number, number]): number {
  const t = 1 - Math.exp(-Math.max(0, pages) / PAGES_HALF_LIFE);
  return min + (max - min) * t;
}

/** 기록 → 월간 책. 같은 (종류, 월)은 언제나 한 권 — 늦게 추가된 기록도 원래 월의 책으로 들어간다. */
export function buildBooks({ coupleId, records, nowMs }: BookshelfInput): BookModel[] {
  const currentMonth = getKstMonthKey(nowMs);
  const groups = new Map<string, { kind: BookKind; monthKey: MonthKey; recs: Map<string, ShelfRecord> }>();
  for (const r of records) {
    const id = bookIdOf(coupleId, r.kind, r.monthKey);
    let g = groups.get(id);
    if (!g) {
      g = { kind: r.kind, monthKey: r.monthKey, recs: new Map() };
      groups.set(id, g);
    }
    g.recs.set(r.id, r); // 같은 기록 ID 중복 입력은 한 번만 반영
  }
  const books: BookModel[] = [];
  for (const [id, g] of groups) {
    // 미래 월 기록(시계 조작 등)은 아직 책으로 만들지 않는다
    if (g.monthKey > currentMonth) continue;
    const recs = [...g.recs.values()];
    const design = assignDesign(coupleId, g.kind, g.monthKey);
    const seed = hashString(id);
    const rnd = mulberry32(seed);
    const pages = recs.reduce((n, r) => n + Math.max(1, r.pages), 0);
    const { year, month } = parseMonthKey(g.monthKey);
    books.push({
      id,
      kind: g.kind,
      monthKey: g.monthKey,
      year,
      month,
      status: g.monthKey < currentMonth ? 'COMPLETED' : 'IN_PROGRESS',
      recordCount: recs.length,
      sealedCount: recs.filter((r) => r.sealed).length,
      pages,
      designId: design.id,
      height: +(design.height * (0.975 + rnd() * 0.05)).toFixed(4),
      thickness: +interpolateThickness(pages, design.thickness).toFixed(4),
      seed: seed / 4294967296,
    });
  }
  return sortBooks(books);
}

const KIND_ORDER: Record<BookKind, number> = { DIARY: 0, QUESTION: 1, GRATITUDE: 2 };
export function sortBooks(books: BookModel[]): BookModel[] {
  return books.slice().sort((a, b) => (a.monthKey === b.monthKey ? KIND_ORDER[a.kind] - KIND_ORDER[b.kind] : a.monthKey < b.monthKey ? -1 : 1));
}

export function recordsOfBook(book: Pick<BookModel, 'kind' | 'monthKey'>, records: ShelfRecord[]): ShelfRecord[] {
  const seen = new Set<string>();
  return records
    .filter((r) => r.kind === book.kind && r.monthKey === book.monthKey && !seen.has(r.id) && (seen.add(r.id), true))
    .sort((a, b) => (a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0));
}

export function yearsOf(books: BookModel[], nowMs: number): number[] {
  const ys = new Set(books.map((b) => b.year));
  ys.add(parseMonthKey(getKstMonthKey(nowMs)).year);
  return [...ys].sort((a, b) => a - b);
}

// ─────────────────────────────────────────────────────────────
// 월간 완성 연출 판정
// ─────────────────────────────────────────────────────────────
export interface CompletionPlan {
  /** 연출과 함께 꽂을 책 (직전 달에 완성된, 아직 보지 않은 책) */
  animate: BookModel[];
  /** 연출 없이 조용히 꽂힌 것으로 처리할 책 (오랜만의 접속 등) */
  quiet: BookModel[];
}

/**
 * seen: 이미 '완성'을 확인한 책 ID 집합.
 * - 직전 달 책만 미확인이면 연출(최대 3권, 순차).
 * - 두 달 이상 밀려 있으면 전부 조용히 처리하고 짧은 안내만.
 */
export function planCompletions(books: BookModel[], seen: Set<string>, nowMs: number): CompletionPlan {
  const current = getKstMonthKey(nowMs);
  const unseen = books.filter((b) => b.status === 'COMPLETED' && !seen.has(b.id));
  if (!unseen.length) return { animate: [], quiet: [] };
  const months = new Set(unseen.map((b) => b.monthKey));
  const { year, month } = parseMonthKey(current);
  const prev = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
  if (months.size === 1 && months.has(prev)) return { animate: sortBooks(unseen), quiet: [] };
  return { animate: [], quiet: sortBooks(unseen) };
}

export const KIND_LIST = BOOK_KINDS;
