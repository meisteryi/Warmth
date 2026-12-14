'use client';

/**
 * 책장 — 실제 커플 기록 연결
 *
 * 책장 진열(가벼움)
 * - 교환일기: 추억병과 같은 방 일기 캐시(roomService)를 그대로 쓴다 — 추가 읽기 없음.
 * - 오늘의 질문: 날짜 문서(답변 본문 없음)만 구독.
 * - 감사일기: 주 문서(본문 없음)만 구독.
 * 책을 꺼낼 때(loadBookContent) 그 달의 본문만 불러온다. 공개 전 상대 본문은 어떤 경우에도 읽지 않는다.
 * 책장용으로 기록을 복제 저장하지 않는다 — 열 때마다 원본에서 다시 만든다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DiaryData, RoomData } from '@/types/diary';
import { isDiaryWrittenByMe } from '@/types/diary';
import { getCachedRoomDiaries, getRoomDiariesFromFirestore, getOrCreateUserId } from '@/lib/roomService';
import { resolveCoupleMembers, toDayRecord, type CoupleMembers, type DailyQuestionDoc, type DailyQuestionStore } from '@/features/daily-discovery/store';
import { getDailyQuestionStore } from '@/features/daily-discovery/firestore';
import { DAILY_QUESTION_ENABLED } from '@/features/daily-discovery/flags';
import type { DiscoveryDayRecord } from '@/features/daily-discovery/types';
import { getDiscoveryQuestion, getQuestionText } from '@/features/daily-discovery/questions';
import type { GratitudeStore, GratitudeWeekDoc } from '@/features/weekly-gratitude/store';
import { getGratitudeStore } from '@/features/weekly-gratitude/firestore';
import { WEEKLY_GRATITUDE_ENABLED } from '@/features/weekly-gratitude/flags';
import { formatWeekTitle } from '@/features/weekly-gratitude/schedule';
import { weekForCard } from '@/features/weekly-gratitude/live/GratitudeLive';
import type { BookKind, BookModel, ShelfRecord } from '../types';
import { shelfRecordsFromDiaries, shelfRecordsFromQuestionDays, shelfRecordsFromGratitudeWeeks } from '../adapters';
import { monthKeyOfDateKey, monthKeyOfGratitudeWeek, monthKeyOfIso } from '../month';
import { getShelfCopy } from '../copy';
import { buildBookContent, readerRecordFromDiary, readerRecordFromQuestion, readerRecordFromGratitudeWeek, type BookContent, type ReaderPeople, type ReaderRecord } from '../reader';

type Lang = 'ko' | 'en';

const questionText = (d: DiscoveryDayRecord, lang: Lang) => {
  if (d.questionSnapshot) return lang === 'en' ? d.questionSnapshot.promptEn : d.questionSnapshot.prompt;
  const q = getDiscoveryQuestion(d.questionId);
  return q ? getQuestionText(q, lang) : '';
};

function useAsyncStore<T>(roomCode: string, enabled: boolean, get: (room: string) => Promise<T>, tag: string): T | null {
  const [store, setStore] = useState<{ room: string; s: T } | null>(null);
  useEffect(() => {
    if (!enabled || !roomCode) return;
    let alive = true;
    get(roomCode)
      .then((s) => alive && setStore({ room: roomCode, s }))
      .catch((e) => console.warn(`[Bookshelf] ${tag} store init failed:`, e));
    return () => {
      alive = false;
    };
  }, [roomCode, enabled, get, tag]);
  return store && store.room === roomCode ? store.s : null;
}

export interface LiveShelf {
  ready: boolean;
  records: ShelfRecord[];
  diaries: DiaryData[] | null;
  members: CoupleMembers | null;
  myUid: string;
  loadBookContent: (book: BookModel) => Promise<BookContent | null>;
}

export function useLiveShelf({
  roomCode,
  roomData,
  userName,
  partnerName,
  lang,
}: {
  roomCode: string;
  roomData: RoomData | null | undefined;
  userName: string;
  partnerName: string;
  lang: Lang;
}): LiveShelf {
  const myUid = useMemo(() => (typeof window === 'undefined' ? '' : getOrCreateUserId()), []);
  const members = useMemo(() => (roomData ? resolveCoupleMembers(roomData, myUid, userName) : null), [roomData, myUid, userName]);

  // ── 교환일기 (추억병과 같은 캐시) ──
  const [diaries, setDiaries] = useState<DiaryData[] | null>(() => (typeof window === 'undefined' ? null : getCachedRoomDiaries(roomCode) ?? null));
  const diaryKey = `${roomData?.latestDiaryId ?? ''}:${roomData?.latestDiary?.isWaxBroken ? 1 : 0}`;
  useEffect(() => {
    let alive = true;
    getRoomDiariesFromFirestore(roomCode)
      .then((list) => alive && setDiaries(list))
      .catch((e) => {
        console.warn('[Bookshelf] diaries load failed:', e);
        if (alive) setDiaries((d) => d ?? []);
      });
    return () => {
      alive = false;
    };
  }, [roomCode, diaryKey]);

  // ── 오늘의 질문 · 감사일기 상태 문서 (본문 없음) ──
  const dailyStore = useAsyncStore<DailyQuestionStore>(roomCode, DAILY_QUESTION_ENABLED, getDailyQuestionStore, 'daily');
  const gratitudeStore = useAsyncStore<GratitudeStore>(roomCode, WEEKLY_GRATITUDE_ENABLED, getGratitudeStore, 'gratitude');
  const [days, setDays] = useState<DailyQuestionDoc[]>([]);
  const [weeks, setWeeks] = useState<GratitudeWeekDoc[]>([]);
  useEffect(() => {
    if (!dailyStore) return;
    return dailyStore.subscribeDays(setDays, (e) => console.warn('[Bookshelf] question days unavailable:', e));
  }, [dailyStore]);
  useEffect(() => {
    if (!gratitudeStore) return;
    return gratitudeStore.subscribeWeeks(setWeeks, (e) => console.warn('[Bookshelf] gratitude weeks unavailable:', e));
  }, [gratitudeStore]);

  const isMine = useCallback((d: DiaryData) => isDiaryWrittenByMe(d, userName, myUid, partnerName), [userName, myUid, partnerName]);

  const records = useMemo<ShelfRecord[]>(() => {
    const copy = getShelfCopy(lang);
    const sealedLabel = (k: BookKind) => copy.sealedLabel(k);
    const out: ShelfRecord[] = shelfRecordsFromDiaries(diaries ?? [], isMine, sealedLabel);
    if (members && DAILY_QUESTION_ENABLED) {
      const dayRecords: Record<string, DiscoveryDayRecord> = {};
      for (const d of days) dayRecords[d.dateKey] = toDayRecord(d, members);
      out.push(...shelfRecordsFromQuestionDays(dayRecords, members.myId, (d) => questionText(d, lang), sealedLabel));
    }
    if (members && WEEKLY_GRATITUDE_ENABLED) {
      out.push(
        ...shelfRecordsFromGratitudeWeeks(
          weeks.map((w) => weekForCard(w, members.myId)),
          members.myId,
          (wk) => formatWeekTitle(wk, lang),
          sealedLabel
        )
      );
    }
    return out;
  }, [diaries, days, weeks, members, isMine, lang]);

  // 최신 값을 비동기 로더에서 읽기 위한 참조
  const latest = useRef({ diaries, days, weeks, members, dailyStore, gratitudeStore, isMine, lang, userName, partnerName, myUid });
  useEffect(() => {
    latest.current = { diaries, days, weeks, members, dailyStore, gratitudeStore, isMine, lang, userName, partnerName, myUid };
  });

  const loadBookContent = useCallback(async (book: BookModel): Promise<BookContent | null> => {
    const L = latest.current;
    const people: ReaderPeople = {
      me: { id: L.members?.myId ?? L.myUid, name: L.members?.myName || L.userName },
      partner: { id: L.members?.partnerId ?? '__partner__', name: L.members?.partnerName || L.partnerName },
    };
    let recs: ReaderRecord[] = [];
    if (book.kind === 'DIARY') {
      recs = (L.diaries ?? [])
        .filter((d) => d?.createdAt && monthKeyOfIso(d.createdAt) === book.monthKey)
        // 기존 앱의 작성자 판별(닉네임 · 재접속 UID)과 같게 맞춘 뒤 변환 — 원본은 건드리지 않음
        .map((d) => readerRecordFromDiary({ ...d, authorId: L.isMine(d) ? people.me.id : people.partner.id }, people, L.lang));
    } else if (book.kind === 'QUESTION') {
      if (!L.dailyStore || !L.members) return null;
      const docs = L.days.filter((d) => monthKeyOfDateKey(d.dateKey) === book.monthKey && Object.keys(d.answerStatus ?? {}).length > 0);
      const hydrated = await Promise.all(docs.map((d) => L.dailyStore!.hydrateDay(d, L.members!)));
      recs = hydrated.map((d) => readerRecordFromQuestion(d, people, questionText(d, L.lang), L.lang));
    } else {
      if (!L.gratitudeStore || !L.members) return null;
      const docs = L.weeks.filter((w) => monthKeyOfGratitudeWeek(w.weekKey) === book.monthKey && Object.keys(w.sealedAt ?? {}).length > 0);
      const hydrated = await Promise.all(docs.map((w) => L.gratitudeStore!.hydrateWeek(w, L.members!, true)));
      recs = hydrated.map((w) => readerRecordFromGratitudeWeek(w, people, formatWeekTitle(w.weekKey, L.lang), L.lang));
    }
    return buildBookContent(book, recs, people, L.lang);
  }, []);

  return { ready: diaries !== null, records, diaries, members, myUid, loadBookContent };
}
