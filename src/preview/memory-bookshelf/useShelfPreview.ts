'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DiaryData } from '@/types/diary';
import type { DiscoveryDayRecord } from '@/features/daily-discovery/types';
import type { GratitudeWeek } from '@/features/weekly-gratitude/types';
import { formatWeekTitle } from '@/features/weekly-gratitude/schedule';
import { getDiscoveryQuestion, getQuestionText } from '@/features/daily-discovery/questions';
import {
  getShelfCopy,
  getKstMonthKey,
  type BookModel,
  shelfRecordsFromDiaries,
  shelfRecordsFromQuestionDays,
  shelfRecordsFromGratitudeWeeks,
  type ShelfRecord,
  type BookKind,
} from '@/features/memory-bookshelf';
import { generateScenario, toShelfRecords, makeExtraRecord, makeLateRecord, anchorDayOf, type PreviewShelfRecord, type ScenarioId } from './scenarios';
import { previewReaderRecords, previewPagesOf } from './readingContent';
import { buildBookContent, readerRecordFromDiary, readerRecordFromQuestion, readerRecordFromGratitudeWeek, type BookContent, type ReaderRecord, type ReaderPeople } from '@/features/memory-bookshelf/reader';
import { COUPLES, loadShelfState, saveShelfState, clearShelfState, defaultShelfState, seenKey, anchorKey, markAllCompletedSeen, type ShelfPreviewState } from './shelfStore';

export interface JarDiary {
  id: string;
  monthKey: string;
  title: string;
  date: string;
  color: string;
  author: string;
  sealed: boolean;
}

export interface LiveSources {
  diaries: DiaryData[];
  days: Record<string, DiscoveryDayRecord>;
  weeks: GratitudeWeek[];
  myId: string;
  myName: string;
  partnerName: string;
  partnerId?: string;
}

function peopleOf(viewer: 'A' | 'B'): ReaderPeople {
  return viewer === 'A'
    ? { me: { id: 'preview_member_a', name: '지우' }, partner: { id: 'preview_member_b', name: '하린' } }
    : { me: { id: 'preview_member_b', name: '하린' }, partner: { id: 'preview_member_a', name: '지우' } };
}

/** 현재 프리뷰 데이터: 상대 ID 는 기록에서 찾는다 */
function liveP(live: LiveSources): ReaderPeople {
  let pid = live.partnerId ?? '';
  if (!pid) {
    for (const d of Object.values(live.days)) {
      const k = Object.keys(d.answers ?? {}).find((id) => id !== live.myId);
      if (k) {
        pid = k;
        break;
      }
    }
  }
  if (!pid) pid = live.diaries.find((d) => d.authorId !== live.myId)?.authorId ?? 'partner';
  return { me: { id: live.myId, name: live.myName }, partner: { id: pid, name: live.partnerName } };
}

export function useShelfPreview(nowMs: number, viewer: 'A' | 'B', live: LiveSources) {
  const [state, setState] = useState<ShelfPreviewState | null>(null);
  useEffect(() => {
    // 클라이언트 전용 상태 복원
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(loadShelfState());
  }, []);
  const update = useCallback((fn: (s: ShelfPreviewState) => ShelfPreviewState) => {
    setState((prev) => {
      const next = fn(prev ?? defaultShelfState());
      saveShelfState(next);
      return next;
    });
  }, []);

  const lang = state?.lang ?? 'ko';
  const copy = getShelfCopy(lang);
  const coupleId = COUPLES[state?.couple ?? 'A'].id;
  const anchor = state ? state.anchors[anchorKey(state)] : undefined;
  const clockReady = nowMs > 0;

  const scenarioRecords: PreviewShelfRecord[] = useMemo(() => {
    if (!state || state.scenario === 'live') return [];
    if (!anchor && !clockReady) return [];
    const a = anchor ?? { month: getKstMonthKey(nowMs), day: anchorDayOf(nowMs) };
    return generateScenario(state.scenario, a.month, a.day, coupleId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.scenario, anchor?.month, anchor?.day, coupleId, clockReady]);

  const removed = useMemo(() => new Set(state?.removed ?? []), [state?.removed]);
  const rawList: PreviewShelfRecord[] = useMemo(() => (state ? [...scenarioRecords, ...state.extra].filter((r) => !removed.has(r.id)) : []), [state, scenarioRecords, removed]);

  /** 책 본문용 기록 (운영 변환기 통과 · 봉인 반영) */
  const readerRecords: ReaderRecord[] = useMemo(() => {
    if (!state) return [];
    if (state.scenario === 'live') {
      const people = liveP(live);
      const qText = (d: DiscoveryDayRecord) => {
        if (d.questionSnapshot) return lang === 'en' ? d.questionSnapshot.promptEn : d.questionSnapshot.prompt;
        const q = getDiscoveryQuestion(d.questionId);
        return q ? getQuestionText(q, lang) : '';
      };
      return [
        ...live.diaries.map((d) => readerRecordFromDiary(d, people, lang)),
        ...Object.values(live.days).map((d) => readerRecordFromQuestion(d, people, qText(d), lang)),
        ...live.weeks.map((w) => readerRecordFromGratitudeWeek(w, people, formatWeekTitle(w.weekKey, lang), lang)),
        ...previewReaderRecords(state.extra.filter((r) => !removed.has(r.id)), viewer, true, lang),
      ];
    }
    return previewReaderRecords(rawList, viewer, state.revealAll, lang);
  }, [state, rawList, viewer, live, lang, removed]);

  const records: ShelfRecord[] = useMemo(() => {
    if (!state) return [];
    const sealedLabel = (k: BookKind) => copy.sealedLabel(k);
    if (state.scenario === 'live') {
      const isMine = (d: DiaryData) => d.authorName === live.myName;
      const qText = (d: DiscoveryDayRecord) => {
        if (d.questionSnapshot) return lang === 'en' ? d.questionSnapshot.promptEn : d.questionSnapshot.prompt;
        const q = getDiscoveryQuestion(d.questionId);
        return q ? getQuestionText(q, lang) : '';
      };
      return [
        ...shelfRecordsFromDiaries(live.diaries, isMine, sealedLabel),
        ...shelfRecordsFromQuestionDays(live.days, live.myId, qText, sealedLabel),
        ...shelfRecordsFromGratitudeWeeks(live.weeks, live.myId, (wk) => `${formatWeekTitle(wk, lang)}`, sealedLabel),
        ...toShelfRecords(state.extra.filter((r) => !removed.has(r.id)), viewer, true, sealedLabel),
      ];
    }
    // 책 두께 = 실제 본문 분량에서 추정한 쪽수 (봉인 기록은 최소)
    const withPages = rawList.map((r, i) => ({ ...r, pages: readerRecords[i] ? previewPagesOf(readerRecords[i]) : r.pages }));
    return toShelfRecords(withPages, viewer, state.revealAll, sealedLabel);
  }, [state, rawList, readerRecords, viewer, live, copy, lang, removed]);

  /** 책 한 권의 본문 — 열 때마다 기존 기록에서 다시 만든다 (따로 저장하지 않음) */
  const getBookContent = useCallback(
    (book: BookModel): BookContent => buildBookContent(book, readerRecords, state?.scenario === 'live' ? liveP(live) : peopleOf(viewer), lang),
    [readerRecords, state?.scenario, live, viewer, lang]
  );

  /** 추억병(구슬·왁스)은 기존처럼 교환일기만 */
  const jarDiaries: JarDiary[] = useMemo(() => {
    if (!state) return [];
    if (state.scenario === 'live') {
      return live.diaries.map((d) => {
        const sealed = d.authorName !== live.myName && !d.isWaxBroken;
        return {
          id: d.diaryId,
          monthKey: getKstMonthKey(Date.parse(d.createdAt)),
          title: sealed ? `🔒 ${d.authorName} 님이 보낸 비밀 편지` : d.title,
          date: d.createdAt.slice(0, 10).replace(/-/g, '.'),
          color: d.waxColor || '#6B1724',
          author: d.authorName,
          sealed,
        };
      });
    }
    const vis = new Map(records.map((r) => [r.id, r]));
    return rawList
      .filter((r) => r.kind === 'DIARY')
      .map((r) => {
        const v = vis.get(r.id)!;
        return { id: r.id, monthKey: r.monthKey, title: v.label, date: r.dateKey.replace(/-/g, '.'), color: r.waxColor ?? '#6B1724', author: r.author === 'A' ? '지우' : '하린', sealed: v.sealed };
      });
  }, [state, rawList, records, live]);

  const seen = state ? (state.seen[seenKey(state)] ?? []) : [];

  const chooseScenario = useCallback(
    (id: ScenarioId) => {
      update((s) => {
        const next: ShelfPreviewState = { ...s, scenario: id, extra: [], gallery: false, anchors: { ...s.anchors, [anchorKey({ ...s, scenario: id })]: { month: getKstMonthKey(nowMs), day: anchorDayOf(nowMs) } } };
        const recs = id === 'live' ? records : generateScenario(id, getKstMonthKey(nowMs), anchorDayOf(nowMs), COUPLES[s.couple].id);
        return markAllCompletedSeen(next, recs.map((r) => ({ ...r, label: '', sealed: false })), nowMs);
      });
    },
    [update, nowMs, records]
  );

  const chooseCouple = useCallback(
    (k: 'A' | 'B') => {
      update((s) => {
        const next = { ...s, couple: k, extra: [] };
        const a = next.anchors[anchorKey(next)] ?? { month: getKstMonthKey(nowMs), day: anchorDayOf(nowMs) };
        next.anchors = { ...next.anchors, [anchorKey(next)]: a };
        if (next.scenario === 'live' || next.seen[seenKey(next)]) return next;
        const recs = generateScenario(next.scenario, a.month, a.day, COUPLES[k].id);
        return markAllCompletedSeen(next, recs.map((r) => ({ ...r, label: '', sealed: false })), nowMs);
      });
    },
    [update, nowMs]
  );

  const addRecord = useCallback(
    (kind: BookKind) => update((s) => ({ ...s, extra: [...s.extra, makeExtraRecord(kind, nowMs, s.extra.length + 1)] })),
    [update, nowMs]
  );

  const addLateRecord = useCallback(() => update((s) => ({ ...s, extra: [...s.extra, makeLateRecord(nowMs, s.extra.length + 1)] })), [update, nowMs]);

  /** 이번 달 해당 종류의 가장 최근 기록을 지운다 (삭제가 책·차례에 반영되는지 확인용) */
  const removeLatest = useCallback(
    (kind: BookKind) =>
      update((s) => {
        const mk = getKstMonthKey(nowMs);
        const pool = rawList.filter((r) => r.kind === kind && r.monthKey === mk).sort((a, b) => (a.dateKey === b.dateKey ? a.id.localeCompare(b.id) : a.dateKey.localeCompare(b.dateKey)));
        const last = pool[pool.length - 1];
        if (!last) return s;
        return { ...s, removed: [...(s.removed ?? []), last.id], extra: s.extra.filter((r) => r.id !== last.id) };
      }),
    [update, nowMs, rawList]
  );

  const setReadPos = useCallback((bookId: string, q: number) => update((s) => ({ ...s, readPos: { ...(s.readPos ?? {}), [bookId]: q } })), [update]);

  const markSeen = useCallback(
    (ids: string[]) =>
      update((s) => {
        const k = seenKey(s);
        const cur = new Set(s.seen[k] ?? []);
        ids.forEach((id) => cur.add(id));
        return { ...s, seen: { ...s.seen, [k]: [...cur] } };
      }),
    [update]
  );

  const reset = useCallback(() => {
    clearShelfState();
    setState(defaultShelfState());
  }, []);

  // 첫 진입: 기본 시나리오 anchor·seen 초기화
  useEffect(() => {
    // 가상 시계가 아직 준비되지 않았으면(nowMs=0) 1970년 달을 기준으로 잡지 않도록 기다린다
    if (!state || nowMs <= 0 || state.anchors[anchorKey(state)]) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    chooseScenario(state.scenario);
  }, [state, chooseScenario, nowMs]);

  return { state, update, records, readerRecords, getBookContent, jarDiaries, seen, coupleId, lang, copy, chooseScenario, chooseCouple, addRecord, addLateRecord, removeLatest, setReadPos, markSeen, reset };
}

export type ShelfPreview = ReturnType<typeof useShelfPreview>;
