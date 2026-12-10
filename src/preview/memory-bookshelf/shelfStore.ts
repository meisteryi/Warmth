/** 책장 프리뷰 상태 (localStorage, 실제 데이터와 분리) */
import type { BookKind, MonthKey } from '@/features/memory-bookshelf';
import { buildBooks, getKstMonthKey } from '@/features/memory-bookshelf';
import type { PreviewShelfRecord, ScenarioId } from './scenarios';

export type CollectionMode = 'wax' | 'marble' | 'bookshelf';
export type CoupleKey = 'A' | 'B';

export const COUPLES: Record<CoupleKey, { id: string; label: string }> = {
  A: { id: 'preview-couple-warmth', label: '지우 ♥ 하린' },
  B: { id: 'preview-couple-moonlight', label: '가상 커플 B' },
};

export interface ShelfPreviewState {
  v: 1;
  mode: CollectionMode;
  scenario: ScenarioId;
  couple: CoupleKey;
  revealAll: boolean;
  /** 시나리오별 '이번 달' 기준 (선택 시점에 고정) */
  anchors: Record<string, { month: MonthKey; day: number }>;
  extra: PreviewShelfRecord[];
  /** 완성 연출을 본 책 (커플·시나리오별) */
  seen: Record<string, string[]>;
  gallery: boolean;
  perfHud: boolean;
  lang: 'ko' | 'en';
  /** 프리뷰에서 지운 기록 (삭제 반영 확인용) */
  removed: string[];
  /** 책별 마지막으로 읽던 쪽 (면 번호) */
  readPos: Record<string, number>;
  /** 읽기 연출 느리게 (넘기기 확인용) */
  readSlow: boolean;
}

const KEY = 'warmth_preview_memory_bookshelf_v1';

export function defaultShelfState(): ShelfPreviewState {
  return { v: 1, mode: 'bookshelf', scenario: 'm12', couple: 'A', revealAll: false, anchors: {}, extra: [], seen: {}, gallery: false, perfHud: false, lang: 'ko', removed: [], readPos: {}, readSlow: false };
}

export function loadShelfState(): ShelfPreviewState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s?.v === 1) return { ...defaultShelfState(), ...s };
    }
  } catch {
    // ignore
  }
  return defaultShelfState();
}

export function saveShelfState(s: ShelfPreviewState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 용량 초과 등은 무시 (프리뷰)
  }
}

export function clearShelfState() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

export const seenKey = (s: Pick<ShelfPreviewState, 'couple' | 'scenario'>) => `${COUPLES[s.couple].id}|${s.scenario}`;
export const anchorKey = (s: Pick<ShelfPreviewState, 'couple' | 'scenario'>) => `${s.couple}|${s.scenario}`;

/** 시나리오를 고를 때: 이미 완성된 책은 '본 것'으로 처리해 불필요한 연출을 막는다 */
export function markAllCompletedSeen(
  s: ShelfPreviewState,
  records: { kind: BookKind; monthKey: string; id: string; dateKey: string; label: string; sealed: boolean; pages: number }[],
  nowMs: number
): ShelfPreviewState {
  const books = buildBooks({ coupleId: COUPLES[s.couple].id, records, nowMs });
  const done = books.filter((b) => b.status === 'COMPLETED').map((b) => b.id);
  return { ...s, seen: { ...s.seen, [seenKey(s)]: done } };
}

export const currentMonthOf = getKstMonthKey;
