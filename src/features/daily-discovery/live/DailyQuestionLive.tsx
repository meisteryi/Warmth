'use client';

/**
 * 오늘의 질문 — 운영 화면 연결 컴포넌트 (실제 로그인 커플 · Firestore)
 *
 * page.tsx는 이 컴포넌트들을 기존 슬롯(HomeView.dailyDiscoverySlot, OpenedLetter.afterLetterSlot,
 * ArchiveModal.renderQuestionArchive, SettingsView.extraSection)에 끼워 넣기만 한다.
 * Firestore 오류(네트워크·규칙 미배포 등)가 나도 기존 화면은 그대로 동작하도록 조용히 숨긴다.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { DiaryData, RoomData } from '@/types/diary';
import { getOrCreateUserId } from '@/lib/roomService';
import { useLanguage } from '@/lib/i18n';
import FeatureBoundary from '@/components/FeatureBoundary';
import { soundEngine } from '@/lib/audio';
import type { DiscoveryAnswerDraft, DiscoveryDayRecord } from '../types';
import {
  getDiaryDiscoveryKey,
  getDiscoveryCycleKey,
  getKstDateKey,
  isTodayDiscoveryArrived,
} from '../schedule';
import { isQuestionOpenedBy } from '../rules';
import { buildQuestionArchive, resolveDayQuestion } from '../archive';
import { getLiveCopy } from '../copy';
import { DAILY_QUESTION_ENABLED } from '../flags';
import DailyDiscoveryCard, { type DiscoveryDayEntry } from '../components/DailyDiscoveryCard';
import DiscoveryAnswerSheet from '../components/DiscoveryAnswerSheet';
import { DiscoveryLetterSection, DiscoveryRevealSheet } from '../components/DiscoveryReveal';
import QuestionArchive from '../components/QuestionArchive';
import { resolveCoupleMembers, type CoupleMembers, type DailyQuestionDoc, type DailyQuestionStore, type QuestionPrefs } from '../store';
import { getDailyQuestionStore } from '../firestore';
import { syncDailyQuestionReminder } from '../reminder';
import { clearDiscoveryDraft, loadDiscoveryDraft, saveDiscoveryDraft } from '../drafts';

type RoomWithQuestion = RoomData & {
  memberInfo: Record<string, RoomData['memberInfo'][string] & { questionPrefs?: QuestionPrefs; lastActiveAt?: string }>;
};

function useLang(): 'ko' | 'en' {
  const { language } = useLanguage();
  return language === 'en' ? 'en' : 'ko';
}

export function useCoupleMembers(roomData: RoomData | null | undefined, userName: string): CoupleMembers | null {
  return useMemo(() => {
    if (!roomData || typeof window === 'undefined') return null;
    return resolveCoupleMembers(roomData as RoomWithQuestion, getOrCreateUserId(), userName);
  }, [roomData, userName]);
}

function useStore(roomCode: string | null | undefined) {
  const [store, setStore] = useState<DailyQuestionStore | null>(null);
  useEffect(() => {
    let alive = true;
    if (!roomCode) return;
    getDailyQuestionStore(roomCode)
      .then((s) => alive && setStore(s))
      .catch((e) => console.warn('[DailyQuestion] store init failed:', e));
    return () => {
      alive = false;
    };
  }, [roomCode]);
  return roomCode ? store : null;
}

/** 분 단위 시계 (08:00 도착을 놓치지 않도록 30초 간격 + 화면 복귀 시 갱신) */
function useClock(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, intervalMs);
    const onVis = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [intervalMs]);
  return now;
}

/** 날짜 문서를 실시간 구독하고, 내 답변(+공개 후 상대 답변) 본문을 붙여 화면용 기록으로 만든다 */
function useLiveDay(store: DailyQuestionStore | null, members: CoupleMembers | null, dateKey: string | null) {
  const [record, setRecord] = useState<DiscoveryDayRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (!store || !members || !dateKey) return;
    let alive = true;
    const unsub = store.subscribeDay(
      dateKey,
      (d: DailyQuestionDoc | null) => {
        const my = ++seq.current;
        if (!d) {
          setRecord(null);
          return;
        }
        store
          .hydrateDay(d, members)
          .then((r) => alive && my === seq.current && setRecord(r))
          .catch((e) => {
            console.warn('[DailyQuestion] hydrate failed:', e);
            if (alive) setFailed(true);
          });
      },
      (e) => {
        console.warn('[DailyQuestion] subscribe failed:', e);
        if (alive) setFailed(true);
      }
    );
    return () => {
      alive = false;
      unsub();
    };
  }, [store, members, dateKey]);
  return { record: store && members && dateKey ? record : null, failed };
}

/* ------------------------------------------------------------------ */
/* 홈 카드                                                               */
/* ------------------------------------------------------------------ */

function DailyQuestionHomeCardInner({
  roomCode,
  roomData,
  userName,
  onToast,
}: {
  roomCode: string;
  roomData: RoomData | null;
  userName: string;
  onToast?: (msg: string) => void;
}) {
  const lang = useLang();
  const live = getLiveCopy(lang);
  const members = useCoupleMembers(roomData, userName);
  const store = useStore(roomCode);
  const now = useClock();
  const arrived = isTodayDiscoveryArrived(now);
  const todayKey = getKstDateKey(now);
  const cycleKey = getDiscoveryCycleKey(now);
  const [answerKey, setAnswerKey] = useState<string | null>(null);
  const [revealKey, setRevealKey] = useState<string | null>(null);
  const [assignFailed, setAssignFailed] = useState(false);

  // 08:00 이후 오늘 질문 확정 (두 기기 중 먼저 연 쪽이 한 번만 생성)
  useEffect(() => {
    if (!store || !members || !arrived) return;
    store.ensureTodayQuestion(members).catch((e) => {
      console.warn('[DailyQuestion] assign failed:', e);
      setAssignFailed(true);
    });
  }, [store, members, arrived, cycleKey]);

  // 마지막 이용 시각 (하루 1회) + 네이티브 08:00 로컬 알림 동기화
  const myInfo = members ? (roomData as RoomWithQuestion | null)?.memberInfo?.[members.myId] : undefined;
  const lastActiveAt = myInfo?.lastActiveAt ?? null;
  const notifyPref = myInfo?.questionPrefs?.notify !== false;
  useEffect(() => {
    if (!store || !members) return;
    store.touchActivity(members.myId, lastActiveAt, lang, myInfo?.questionPrefs?.language ?? null).catch(() => {});
  }, [store, members, lastActiveAt, lang, myInfo?.questionPrefs?.language]);
  useEffect(() => {
    if (!members) return;
    void syncDailyQuestionReminder(notifyPref, lang);
  }, [members, notifyPref, lang]);

  const { record, failed } = useLiveDay(store, members, cycleKey);
  // 복구: 편지는 이미 열었는데 봉인돼 있는 질문(두 사람 모두 답한 날)을 공개한다.
  // 앱을 열 때, 그리고 오늘 질문에 두 번째 답이 들어왔을 때 한 번씩 확인한다. 실패해도 화면에는 영향 없음.
  const answeredCount = record ? Object.keys(record.answers).length : 0;
  const recoverFor = members?.myId ?? null;
  useEffect(() => {
    if (!store || !recoverFor) return;
    store.recoverReveals().catch((e) => console.warn('[DailyQuestion] reveal recovery skipped:', e));
  }, [store, recoverFor, answeredCount]);

  const entry: DiscoveryDayEntry | null = useMemo(() => {
    const question = resolveDayQuestion(record);
    return record && question ? { day: record, question } : null;
  }, [record]);

  const handleSeal = useCallback(
    async (dateKey: string, draft: DiscoveryAnswerDraft | null) => {
      if (!store || !members) return;
      try {
        const res = await store.submitAnswer(dateKey, members.myId, draft);
        if (!res.ok) {
          if (draft) saveDiscoveryDraft(roomCode, dateKey, members.myId, draft);
          onToast?.(res.error ?? live.sealFailed);
        } else {
          clearDiscoveryDraft(roomCode, dateKey, members.myId);
          if (!draft) onToast?.(live.skipped);
        }
      } catch (e) {
        console.warn('[DailyQuestion] submit failed:', e);
        if (draft) saveDiscoveryDraft(roomCode, dateKey, members.myId, draft);
        onToast?.(live.sealFailed);
      }
    },
    [roomCode, store, members, onToast, live]
  );

  if (!members || failed || assignFailed) return null;
  const answerEntry = answerKey && entry?.day.dateKey === answerKey ? entry : null;
  const revealEntry = revealKey && entry?.day.dateKey === revealKey ? entry : null;
  const me = { id: members.myId, name: members.myName || userName };
  const partner = { id: members.partnerId, name: members.partnerName };

  return (
    <>
      <DailyDiscoveryCard
        nowMs={now}
        todayKey={todayKey}
        arrived={arrived}
        today={arrived ? entry : null}
        previous={!arrived ? entry : null}
        myId={members.myId}
        partnerId={members.partnerId}
        userName={me.name}
        partnerName={partner.name}
        onAnswer={setAnswerKey}
        onViewReveal={setRevealKey}
        onOpenQuestion={(dateKey) => {
          store?.markOpened(dateKey, members.myId).catch((e) => console.warn('[DailyQuestion] open failed:', e));
        }}
      />
      <DiscoveryAnswerSheet
        isOpen={Boolean(answerEntry)}
        dateKey={answerEntry?.day.dateKey ?? ''}
        question={answerEntry?.question ?? null}
        partnerName={partner.name}
        initialDraft={answerEntry ? loadDiscoveryDraft(roomCode, answerEntry.day.dateKey, members.myId) : null}
        onDraftChange={(draft) => {
          if (answerEntry) saveDiscoveryDraft(roomCode, answerEntry.day.dateKey, members.myId, draft);
        }}
        onClose={() => setAnswerKey(null)}
        onSeal={(draft) => {
          if (answerEntry) void handleSeal(answerEntry.day.dateKey, draft);
          setAnswerKey(null);
        }}
        onSkip={() => {
          if (answerEntry) void handleSeal(answerEntry.day.dateKey, null);
          setAnswerKey(null);
        }}
      />
      <DiscoveryRevealSheet
        isOpen={Boolean(revealEntry)}
        onClose={() => setRevealKey(null)}
        day={revealEntry?.day ?? null}
        question={revealEntry?.question ?? null}
        me={me}
        partner={partner}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 편지(일기) 아래 '이날의 질문'                                           */
/* ------------------------------------------------------------------ */

export function diaryDiscoveryKey(diary: Pick<DiaryData, 'createdAt'> & { discoveryDateKey?: string | null }): string | null {
  if (diary.discoveryDateKey) return diary.discoveryDateKey;
  const ms = Date.parse(diary.createdAt);
  return Number.isFinite(ms) ? getDiaryDiscoveryKey(ms) : null;
}

/** 일기 상단에 표시되는 달력 기준 날짜 키 (KST YYYY-MM-DD) */
export function diaryCalendarDateKey(diary: Pick<DiaryData, 'createdAt'>): string | null {
  const ms = Date.parse(diary.createdAt);
  return Number.isFinite(ms) ? getKstDateKey(ms) : null;
}

/**
 * 일기 작성 날짜(달력 기준)의 질문 + 이 일기 개봉으로 함께 열린(이월 포함) 질문을
 * 중복 없이 모두 실시간 구독·복호화해 날짜순으로 반환한다.
 */
function useLiveLetterDays(
  store: DailyQuestionStore | null,
  members: CoupleMembers | null,
  calendarDateKey: string | null,
  diaryId: string,
) {
  const [records, setRecords] = useState<DiscoveryDayRecord[]>([]);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!store || !members || (!calendarDateKey && !diaryId)) return;
    let alive = true;
    const unsub = store.subscribeDays(
      (allDays: DailyQuestionDoc[]) => {
        const my = ++seq.current;
        const matched = allDays
          .filter((d) => (calendarDateKey && d.dateKey === calendarDateKey) || (diaryId && d.revealedByDiaryId === diaryId))
          .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

        if (matched.length === 0) {
          setRecords([]);
          return;
        }
        Promise.all(matched.map((d) => store.hydrateDay(d, members)))
          .then((hydrated) => {
            if (alive && my === seq.current) setRecords(hydrated);
          })
          .catch((e) => {
            console.warn('[DailyQuestion] letter days hydrate failed:', e);
            if (alive) setFailed(true);
          });
      },
      (e) => {
        console.warn('[DailyQuestion] letter days subscribe failed:', e);
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
      unsub();
    };
  }, [store, members, calendarDateKey, diaryId]);

  return { records: store && members ? records : [], failed };
}

function DailyQuestionLetterSectionInner({
  roomCode,
  roomData,
  userName,
  diary,
  onOpenArchive,
}: {
  roomCode: string;
  roomData: RoomData | null;
  userName: string;
  diary: DiaryData & { discoveryDateKey?: string | null };
  onOpenArchive?: (dateKey: string) => void;
}) {
  const members = useCoupleMembers(roomData, userName);
  const store = useStore(roomCode);
  const calendarDateKey = diaryCalendarDateKey(diary);
  const { records, failed } = useLiveLetterDays(store, members, calendarDateKey, diary.diaryId);
  const [mountedAt] = useState(() => Date.now());
  if (!members || failed || records.length === 0) return null;

  return (
    <>
      {records.map((record) => {
        const question = resolveDayQuestion(record);
        const revealedMs = record.revealedAt ? Date.parse(record.revealedAt) : 0;
        const animateReveal = record.revealedByDiaryId === diary.diaryId && revealedMs >= mountedAt - 15000;
        return (
          <DiscoveryLetterSection
            key={record.dateKey}
            day={record}
            question={question}
            me={{ id: members.myId, name: members.myName || userName }}
            partner={{ id: members.partnerId, name: members.partnerName }}
            animateReveal={animateReveal}
            questionOpened={isQuestionOpenedBy(record, members.myId)}
            onOpenArchive={onOpenArchive ? () => onOpenArchive(record.dateKey) : undefined}
          />
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 서재 · 오늘의 질문 문답집                                               */
/* ------------------------------------------------------------------ */

function DailyQuestionLibraryInner({
  roomCode,
  roomData,
  userName,
  focusDateKey,
  onOpenDiary,
}: {
  roomCode: string;
  roomData: RoomData | null;
  userName: string;
  focusDateKey?: string | null;
  onOpenDiary?: (diaryId: string) => void;
}) {
  const lang = useLang();
  const live = getLiveCopy(lang);
  const members = useCoupleMembers(roomData, userName);
  const store = useStore(roomCode);
  const [records, setRecords] = useState<DiscoveryDayRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!store || !members) return;
    let alive = true;
    store
      .loadAllDays(members)
      .then((r) => {
        if (!alive) return;
        setRecords(r);
        setError(false);
      })
      .catch((e) => {
        console.warn('[DailyQuestion] archive load failed:', e);
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [store, members, reloadToken]);

  // 시청자 기준으로 봉인된 상대 답변을 제거한 기록만 화면에 넘긴다
  const entries = useMemo(
    () => (records && members ? buildQuestionArchive(records, { myId: members.myId, partnerId: members.partnerId }) : []),
    [records, members]
  );

  if (!members) return null;
  if (error && !records) {
    return (
      <div className="py-14 text-center space-y-3">
        <p className="font-serif-warm text-stone-600 text-sm">{live.archiveFailed}</p>
        <button
          type="button"
          onClick={() => {
            setError(false);
            setReloadToken((n) => n + 1);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#6B1724] text-white rounded-xl text-xs font-serif-warm font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {live.retry}
        </button>
      </div>
    );
  }
  if (!records) {
    return (
      <div className="py-14 text-center text-stone-500 font-serif-warm text-sm">
        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#6B1724]" />
        {live.archiveLoading}
      </div>
    );
  }
  return (
    <QuestionArchive
      entries={entries}
      me={{ id: members.myId, name: members.myName || userName }}
      partner={{ id: members.partnerId, name: members.partnerName }}
      focusDateKey={focusDateKey}
      onOpenDiary={onOpenDiary}
    />
  );
}

/* ------------------------------------------------------------------ */
/* 설정 · 오늘의 질문                                                     */
/* ------------------------------------------------------------------ */

function Toggle({ on, onClick, testId, label }: { on: boolean; onClick: () => void; testId: string; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-testid={testId}
      onClick={onClick}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${on ? 'bg-[#6B1724]' : 'bg-stone-300'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}

function DailyQuestionSettingsInner({
  roomCode,
  roomData,
  userName,
  onToast,
}: {
  roomCode: string;
  roomData: RoomData | null;
  userName: string;
  onToast?: (msg: string) => void;
}) {
  const lang = useLang();
  const live = getLiveCopy(lang);
  const members = useCoupleMembers(roomData, userName);
  const store = useStore(roomCode);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<QuestionPrefs>({});
  if (!members) return null;
  const info = (roomData as RoomWithQuestion | null)?.memberInfo ?? {};
  const mine = { ...(info[members.myId]?.questionPrefs ?? {}), ...pending };
  const partnerConsent = Boolean(info[members.partnerId]?.questionPrefs?.adultConsent);
  const notifyOn = mine.notify !== false;
  const adultOn = Boolean(mine.adultConsent);

  const save = async (prefs: QuestionPrefs) => {
    if (!store) return;
    setPending((p) => ({ ...p, ...prefs }));
    try {
      await store.setQuestionPrefs(members.myId, prefs);
      if (prefs.adultConsent === false) await store.replaceAdultTodayIfUnanswered(members);
      if (prefs.notify !== undefined) await syncDailyQuestionReminder(prefs.notify, lang);
      soundEngine.playTileSlideSound();
    } catch (e) {
      console.warn('[DailyQuestion] prefs save failed:', e);
      setPending((p) => {
        const next = { ...p };
        for (const k of Object.keys(prefs)) delete next[k as keyof QuestionPrefs];
        return next;
      });
      onToast?.(live.saveFailed);
    }
  };

  return (
    <div className="bg-[#FDFBF7] rounded-2xl border border-[#E8DFD3] shadow-2xs overflow-hidden divide-y divide-[#E8DFD3]/80" data-testid="daily-question-settings">
      <div className="px-4 pt-3 pb-2 text-[11px] font-semibold tracking-wide text-stone-500">{live.settingsTitle}</div>
      <div className="px-4 py-3.5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2.5 text-sm font-medium text-stone-800">
            <Bell className="w-4 h-4 text-[#6B1724]" />
            {live.notifyLabel}
          </p>
          <p className="mt-1 pl-[26px] text-[11.5px] text-stone-500 leading-relaxed">{live.notifyDesc}</p>
        </div>
        <Toggle on={notifyOn} testId="dq-notify-toggle" label={live.notifyLabel} onClick={() => void save({ notify: !notifyOn })} />
      </div>
      <div className="px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2.5 text-sm font-medium text-stone-800">
              <ShieldCheck className="w-4 h-4 text-[#6B1724]" />
              {live.adultLabel}
            </p>
            <p className="mt-1 pl-[26px] text-[11.5px] text-stone-500 leading-relaxed">{live.adultDesc}</p>
            <p className="mt-1.5 pl-[26px] text-[11px] font-semibold text-stone-600" data-testid="dq-partner-consent">
              {live.partnerConsent(members.partnerName, partnerConsent)}
            </p>
          </div>
          <Toggle
            on={adultOn}
            testId="dq-adult-toggle"
            label={live.adultLabel}
            onClick={() => (adultOn ? void save({ adultConsent: false }) : setConfirming(true))}
          />
        </div>
        <AnimatePresence>
          {confirming && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                <p className="text-[12px] text-stone-700 leading-relaxed">{live.adultConfirm}</p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setConfirming(false)} className="px-3 py-1.5 rounded-lg text-xs text-stone-600 hover:bg-stone-100">
                    {live.cancel}
                  </button>
                  <button
                    type="button"
                    data-testid="dq-adult-confirm"
                    onClick={() => {
                      setConfirming(false);
                      void save({ adultConsent: true });
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#6B1724] text-white"
                  >
                    {live.agree}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

// ── 공개 컴포넌트: 기능 스위치가 꺼져 있으면 아무것도 렌더링하지 않는다 (롤백용) ──

/** 기능이 꺼졌을 때: 이미 예약된 네이티브 08:00 알림만 취소 */
function DailyQuestionReminderCleanup() {
  useEffect(() => {
    void syncDailyQuestionReminder(false, 'ko');
  }, []);
  return null;
}

export function DailyQuestionHomeCard(props: React.ComponentProps<typeof DailyQuestionHomeCardInner>) {
  if (!DAILY_QUESTION_ENABLED) return <DailyQuestionReminderCleanup />;
  return (
    <FeatureBoundary name="DailyQuestion">
      <DailyQuestionHomeCardInner {...props} />
    </FeatureBoundary>
  );
}

export function DailyQuestionLetterSection(props: React.ComponentProps<typeof DailyQuestionLetterSectionInner>) {
  if (!DAILY_QUESTION_ENABLED) return null;
  return (
    <FeatureBoundary name="DailyQuestion">
      <DailyQuestionLetterSectionInner {...props} />
    </FeatureBoundary>
  );
}

export function DailyQuestionLibrary(props: React.ComponentProps<typeof DailyQuestionLibraryInner>) {
  if (!DAILY_QUESTION_ENABLED) return null;
  return (
    <FeatureBoundary name="DailyQuestion">
      <DailyQuestionLibraryInner {...props} />
    </FeatureBoundary>
  );
}

export function DailyQuestionSettings(props: React.ComponentProps<typeof DailyQuestionSettingsInner>) {
  if (!DAILY_QUESTION_ENABLED) return null;
  return (
    <FeatureBoundary name="DailyQuestion">
      <DailyQuestionSettingsInner {...props} />
    </FeatureBoundary>
  );
}

export { DAILY_QUESTION_ENABLED };
