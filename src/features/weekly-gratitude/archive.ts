/**
 * 서재 '감사일기' 탭 데이터 (순수 함수)
 * - 시청자 기준으로 마스킹: 공개 전 상대 감사일기는 내용·개수 모두 담지 않는다.
 * - 원본 기록을 변경하지 않는다.
 */
import type { GratitudeEntry, GratitudeWeek } from './types';
import { formatWeekRange, formatWeekTitle, getWeekDateSearchText, getWeekMonthKey } from './schedule';

export type GratitudeArchiveState =
  /** 두 사람 모두 봉인 → 공개 */
  | 'REVEALED'
  /** 나는 봉인, 상대는 아직 */
  | 'WAITING_PARTNER'
  /** 상대는 봉인, 나는 아직 (언제든 작성 가능) */
  | 'WAITING_ME'
  /** 둘 다 아직 */
  | 'EMPTY';

export interface GratitudeArchiveEntry {
  weekKey: string;
  monthKey: string;
  title: string;
  range: string;
  state: GratitudeArchiveState;
  revealedAt: string | null;
  mine: GratitudeEntry | null;
  /** 공개된 경우에만 */
  partner: GratitudeEntry | null;
  partnerSealed: boolean;
  /** 화면에 보이는 감사한 순간 수 (내 것 + 공개된 상대 것) */
  visibleCount: number;
}

export function buildGratitudeArchive(
  weeks: Record<string, GratitudeWeek> | GratitudeWeek[],
  who: { myId: string; partnerId: string },
  lang: 'ko' | 'en' = 'ko'
): GratitudeArchiveEntry[] {
  const list = Array.isArray(weeks) ? weeks : Object.values(weeks);
  return list
    .filter(Boolean)
    .map((w) => {
      const mine = w.entries[who.myId] ?? null;
      const partnerSealed = Boolean(w.entries[who.partnerId]);
      const revealed = Boolean(w.revealedAt);
      const partner = revealed ? (w.entries[who.partnerId] ?? null) : null;
      const state: GratitudeArchiveState = revealed
        ? 'REVEALED'
        : mine
          ? 'WAITING_PARTNER'
          : partnerSealed
            ? 'WAITING_ME'
            : 'EMPTY';
      return {
        weekKey: w.weekKey,
        monthKey: getWeekMonthKey(w.weekKey),
        title: formatWeekTitle(w.weekKey, lang),
        range: formatWeekRange(w.weekKey),
        state,
        revealedAt: w.revealedAt,
        mine: mine ? { ...mine, items: mine.items.map((i) => ({ ...i })) } : null,
        partner: partner ? { ...partner, items: partner.items.map((i) => ({ ...i })) } : null,
        partnerSealed,
        visibleCount: (mine?.items.length ?? 0) + (partner?.items.length ?? 0),
      };
    })
    .sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 검색 대상: 날짜 표기 + 화면에 보이는 감사 내용만 */
export function getGratitudeSearchText(e: GratitudeArchiveEntry): string {
  const texts = [...(e.mine?.items ?? []), ...(e.partner?.items ?? [])].map((i) => i.text);
  return [getWeekDateSearchText(e.weekKey), e.title, ...texts].join(' ');
}

export function filterGratitudeArchive(
  entries: GratitudeArchiveEntry[],
  f: { monthKey?: string | null; query?: string | null }
): GratitudeArchiveEntry[] {
  const q = norm(f.query ?? '');
  return entries.filter((e) => {
    if (f.monthKey && e.monthKey !== f.monthKey) return false;
    if (q && !norm(getGratitudeSearchText(e)).includes(q)) return false;
    return true;
  });
}

export function listGratitudeMonths(entries: GratitudeArchiveEntry[]): { monthKey: string; count: number }[] {
  const map = new Map<string, number>();
  for (const e of entries) map.set(e.monthKey, (map.get(e.monthKey) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([monthKey, count]) => ({ monthKey, count }));
}

export function summarizeGratitudeArchive(entries: GratitudeArchiveEntry[]) {
  return {
    weeks: entries.length,
    revealedWeeks: entries.filter((e) => e.state === 'REVEALED').length,
    /** 누적 감사 기록 개수 (내 것 + 공개된 상대 것) */
    totalMoments: entries.reduce((n, e) => n + e.visibleCount, 0),
    photos: entries.reduce(
      (n, e) => n + [...(e.mine?.items ?? []), ...(e.partner?.items ?? [])].filter((i) => i.photo?.src).length,
      0
    ),
  };
}
