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
  shelfRecordsFromDiaries,
  shelfRecordsFromQuestionDays,
  shelfRecordsFromGratitudeWeeks,
  type ShelfRecord,
  type BookKind,
} from '@/features/memory-bookshelf';
import { generateScenario, toShelfRecords, makeExtraRecord, anchorDayOf, type PreviewShelfRecord, type ScenarioId } from './scenarios';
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

  const scenarioRecords: PreviewShelfRecord[] = useMemo(() => {
    if (!state || state.scenario === 'live') return [];
    const a = anchor ?? { month: getKstMonthKey(nowMs), day: anchorDayOf(nowMs) };
    return generateScenario(state.scenario, a.month, a.day, coupleId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.scenario, anchor?.month, anchor?.day, coupleId]);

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
        ...toShelfRecords(state.extra, viewer, true, sealedLabel),
      ];
    }
    return toShelfRecords([...scenarioRecords, ...state.extra], viewer, state.revealAll, sealedLabel);
  }, [state, scenarioRecords, viewer, live, copy, lang]);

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
    return [...scenarioRecords, ...state.extra]
      .filter((r) => r.kind === 'DIARY')
      .map((r) => {
        const v = vis.get(r.id)!;
        return { id: r.id, monthKey: r.monthKey, title: v.label, date: r.dateKey.replace(/-/g, '.'), color: r.waxColor ?? '#6B1724', author: r.author === 'A' ? '지우' : '하린', sealed: v.sealed };
      });
  }, [state, scenarioRecords, records, live]);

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
    if (!state || state.anchors[anchorKey(state)]) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    chooseScenario(state.scenario);
  }, [state, chooseScenario]);

  return { state, update, records, jarDiaries, seen, coupleId, lang, copy, chooseScenario, chooseCouple, addRecord, markSeen, reset };
}

export type ShelfPreview = ReturnType<typeof useShelfPreview>;
