/**
 * 기존 기록 → 책장 기록 어댑터 (봉인 경계)
 *
 * 시청자에게 아직 공개되지 않은 상대방 기록은 여기서 제목·내용·사진·길이 정보를 모두 버리고
 * 일반 라벨('봉인된 편지' 등)과 최소 페이지 수만 남긴다. 책장 모듈의 다른 어떤 코드도 원문을 받지 않는다.
 * 기존 교환일기·오늘의 질문·감사일기의 공개 조건 자체는 바꾸지 않는다.
 */
import type { DiaryData } from '@/types/diary';
import type { DiscoveryDayRecord } from '@/features/daily-discovery/types';
import type { GratitudeWeek } from '@/features/weekly-gratitude/types';
import type { BookKind, ShelfRecord } from './types';
import { monthKeyOfIso, dateKeyOfIso, monthKeyOfDateKey, monthKeyOfGratitudeWeek } from './month';
import { getWeekSundayKey } from '@/features/weekly-gratitude/schedule';

export type SealedLabel = (k: BookKind) => string;

/** 교환일기: 기록 날짜(createdAt, KST)의 월. 상대가 보낸 미개봉 편지는 존재만 */
export function shelfRecordsFromDiaries(diaries: DiaryData[], isMine: (d: DiaryData) => boolean, sealedLabel: SealedLabel): ShelfRecord[] {
  return diaries
    .filter((d) => d && d.createdAt)
    .map((d, i) => {
      const sealed = !isMine(d) && !d.isWaxBroken;
      const photos = sealed ? 0 : (d.photos?.length ?? 0);
      const long = !sealed && (d.content?.length ?? 0) > 600 ? 1 : 0;
      return {
        id: d.diaryId || `diary-${i}-${d.createdAt}`,
        kind: 'DIARY' as const,
        monthKey: monthKeyOfIso(d.createdAt),
        dateKey: dateKeyOfIso(d.createdAt),
        label: sealed ? sealedLabel('DIARY') : d.title || sealedLabel('DIARY'),
        sealed,
        pages: sealed ? 2 : 2 + Math.min(3, photos) + long,
        hasPhoto: photos > 0,
      };
    });
}

/** 오늘의 질문: 질문 날짜(dateKey)의 월. 공개가 늦어도 원래 월. 답변이 하나라도 있는 날만 */
export function shelfRecordsFromQuestionDays(
  days: Record<string, DiscoveryDayRecord>,
  myId: string,
  questionText: (d: DiscoveryDayRecord) => string,
  sealedLabel: SealedLabel
): ShelfRecord[] {
  return Object.values(days)
    .filter((d) => d && Object.keys(d.answers ?? {}).length > 0)
    .map((d) => {
      const revealed = Boolean(d.revealedAt);
      const mine = Boolean(d.answers?.[myId]);
      return {
        id: `q:${d.dateKey}`,
        kind: 'QUESTION' as const,
        monthKey: monthKeyOfDateKey(d.dateKey),
        dateKey: d.dateKey,
        // 질문 문구는 두 사람 모두에게 공개된 정보. 답변은 담지 않는다.
        label: questionText(d) || sealedLabel('QUESTION'),
        sealed: !revealed,
        pages: revealed ? Object.keys(d.answers).length : mine ? 1 : 1,
      };
    });
}

/** 감사일기: 월 경계를 걸치는 주는 그 주 일요일 날짜의 월. 공개 전 상대 항목 수는 두께에도 반영하지 않음 */
export function shelfRecordsFromGratitudeWeeks(
  weeks: GratitudeWeek[],
  myId: string,
  weekTitle: (weekKey: string) => string,
  sealedLabel: SealedLabel
): ShelfRecord[] {
  return weeks
    .filter((w) => w && Object.keys(w.entries ?? {}).length > 0)
    .map((w) => {
      const revealed = Boolean(w.revealedAt);
      const mine = w.entries[myId];
      const partnerIds = Object.keys(w.entries).filter((id) => id !== myId);
      const partnerItems = revealed ? partnerIds.reduce((n, id) => n + w.entries[id].items.length, 0) : partnerIds.length ? 1 : 0;
      return {
        id: `g:${w.weekKey}`,
        kind: 'GRATITUDE' as const,
        monthKey: monthKeyOfGratitudeWeek(w.weekKey),
        dateKey: getWeekSundayKey(w.weekKey),
        label: revealed || mine ? weekTitle(w.weekKey) : sealedLabel('GRATITUDE'),
        sealed: !revealed,
        pages: Math.max(1, (mine?.items.length ?? 0) + partnerItems),
        hasPhoto: revealed && Object.values(w.entries).some((e) => e.items.some((i) => i.photo)),
      };
    });
}
