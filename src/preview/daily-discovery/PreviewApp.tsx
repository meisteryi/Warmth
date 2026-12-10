'use client';

/**
 * [프리뷰 전용] 오늘의 질문 로컬 프리뷰 앱
 *
 * - 로그인·커플 연결이 끝난 상태(가상 커플 '지우 ♥ 하린')로 바로 홈 화면에 진입한다.
 * - 기존 운영 컴포넌트(RoomHeader, HomeView, Envelope, WaxSeal, MissionModal, OpenedLetter)를 그대로 재사용하고,
 *   데이터만 로컬 상태(previewStore)로 공급한다.
 * - Firebase 인증·DB, Gemini, 웹 푸시 호출은 networkGuard가 모두 차단한다.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import RoomHeader from '@/components/RoomHeader';
import HomeView from '@/components/HomeView';
import Envelope from '@/components/Envelope';
import MissionModal from '@/components/MissionModal';
import OpenedLetter from '@/components/OpenedLetter';
import type { DiaryReaction, RoomData, UIState } from '@/types/diary';
import { soundEngine } from '@/lib/audio';
import {
  DailyDiscoveryCard,
  DiscoveryAnswerSheet,
  DiscoveryLetterSection,
  DiscoveryRevealSheet,
  getDiscoveryCycleKey,
  getDiscoveryQuestion,
  getKstDateKey,
  isTodayDiscoveryArrived,
  isQuestionOpenedBy,
  buildQuestionArchive,
  resolveDayQuestion,
  type DiscoveryAnswerDraft,
  type DiscoveryDayEntry,
  type LibrarySectionExtended,
} from '@/features/daily-discovery';
import {
  GratitudeComposer,
  GratitudeHomeCard,
  GratitudeJar,
  GratitudeRevealSheet,
  buildGratitudeArchive,
  countGratitudeMoments,
  emptyGratitudeItems,
  getGratitudeCopy,
  getLatestArrivedWeekKey,
  getUpcomingSundayAt,
  isGratitudeOpenedBy,
  listRevealedMoments,
} from '@/features/weekly-gratitude';
import {
  clearGratitudeState,
  draftKey,
  emptyGratitudeState,
  ensureArrivedWeek,
  listOlderPendingWeeks,
  loadGratitudeState,
  openGratitudeNote,
  saveGratitudeDraft,
  saveGratitudeState,
  sealGratitudeAs,
  sealSampleAs,
  seedGratitudeSamples,
  type GratitudePreviewState,
} from '../weekly-gratitude/gratitudeStore';
import { installPreviewNetworkGuard, subscribeBlockedCalls, getBlockedCallCount } from './networkGuard';
import {
  PREVIEW_MEMBERS,
  clearPreviewState,
  createInitialState,
  ensureArrivedQuestion,
  getLatestDiary,
  isAdultAllowed,
  jumpToNextDay,
  jumpToTodayAt,
  loadPreviewState,
  makeMission,
  markMissionPassed,
  openQuestion,
  otherMember,
  previewNextQuestion,
  reassignCurrentQuestion,
  assignSpecificQuestion,
  savePreviewState,
  seedArchiveSamples,
  setSimulatedTime,
  sendDiary,
  simulatedNow,
  submitAnswer,
  unsealDiary,
  type MemberKey,
  type PreviewDiary,
  type PreviewState,
} from './previewStore';
import PreviewTestPanel, { type PanelHandlers, type PanelInfo } from './PreviewTestPanel';
import PreviewComposer from './PreviewComposer';
import PreviewArchive from './PreviewArchive';
import PreviewCollection from '../memory-bookshelf/PreviewCollection';
import BookshelfPanelSection from '../memory-bookshelf/BookshelfPanelSection';
import { useShelfPreview } from '../memory-bookshelf/useShelfPreview';
import type { BookModel } from '@/features/memory-bookshelf';
import { buildSamplePhoto, SAMPLE_DIARIES, samplePartnerAnswer } from './samples';

// 컴포넌트 이펙트보다 먼저 외부 호출 차단기를 설치한다.
if (typeof window !== 'undefined') installPreviewNetworkGuard();

type View = 'VIEW_HOME' | 'VIEW_SEALED_LETTER' | 'VIEW_WAX_READY' | 'VIEW_OPENED_DIARY' | 'VIEW_ARCHIVE' | 'VIEW_WRITE' | 'VIEW_COLLECTION';

const MATCHED_DAYS_AGO = 127;

/** gratitude: 감사일기 프리뷰, bookshelf: 빈티지 책장 프리뷰(/preview/memory-bookshelf)에서만 켠다 */
export default function PreviewApp({ gratitude = false, bookshelf = false }: { gratitude?: boolean; bookshelf?: boolean } = {}) {
  const [state, setState] = useState<PreviewState | null>(null);
  const [, setTick] = useState(0);
  const [view, setView] = useState<View>(bookshelf ? 'VIEW_COLLECTION' : 'VIEW_HOME');
  const [activeDiaryId, setActiveDiaryId] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState<'VIEW_HOME' | 'VIEW_ARCHIVE'>('VIEW_HOME');
  const [justRevealedKey, setJustRevealedKey] = useState<string | null>(null);
  const [answerDateKey, setAnswerDateKey] = useState<string | null>(null);
  const [revealDateKey, setRevealDateKey] = useState<string | null>(null);
  const [isMissionOpen, setIsMissionOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [blockedCalls, setBlockedCalls] = useState(0);
  // 테스트 패널 '개봉 애니메이션 다시 보기': 기록은 그대로 두고 봉투 상태부터 다시 재생
  const [replayToken, setReplayToken] = useState(0);
  const [replayPending, setReplayPending] = useState(false);
  const [slowMotion, setSlowMotion] = useState(false);
  // 서재: '교환일기' | '오늘의 질문' 구획과, 일기 → 문답 이동 시 바로 열 날짜
  const [librarySection, setLibrarySection] = useState<LibrarySectionExtended>('DIARY');
  // 감사일기 (프리뷰)
  const [gState, setGState] = useState<GratitudePreviewState | null>(null);
  const [composeWeek, setComposeWeek] = useState<string | null>(null);
  const [revealWeek, setRevealWeek] = useState<string | null>(null);
  const [revealAnimate, setRevealAnimate] = useState(false);
  const [jarOpen, setJarOpen] = useState(false);
  const [gReplayToken, setGReplayToken] = useState(0);
  const [gForceFolded, setGForceFolded] = useState(false);
  const [archiveFocusKey, setArchiveFocusKey] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // 최초 로드 (SSR 불일치 방지를 위해 마운트 후 localStorage에서 복원)
  useEffect(() => {
    queueMicrotask(() => {
      setState(loadPreviewState());
      if (gratitude) setGState(loadGratitudeState());
      setBlockedCalls(getBlockedCallCount());
    });
    return subscribeBlockedCalls((n) => setBlockedCalls(n));
  }, [gratitude]);

  const updateG = useCallback(
    (fn: (g: GratitudePreviewState) => GratitudePreviewState) => {
      setGState((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        if (next !== prev && !saveGratitudeState(next)) {
          queueMicrotask(() => showToast('⚠️ 브라우저 저장 공간이 부족해요. 사진 수를 줄이거나 초기화해주세요.'));
        }
        return next;
      });
    },
    [showToast]
  );

  const update = useCallback(
    (fn: (s: PreviewState) => PreviewState) => {
      setState((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        if (next !== prev && !savePreviewState(next)) {
          queueMicrotask(() => showToast('⚠️ 브라우저 저장 공간이 부족해요. 사진 수를 줄이거나 초기화해주세요.'));
        }
        return next;
      });
    },
    [showToast]
  );

  // 1초 시계 + 오전 8시 질문 도착 처리
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const nowMs = state ? simulatedNow(state) : 0;
  // ── 빈티지 책장 (프리뷰) ──
  const shelfLive = useMemo(() => {
    const viewerKey = state?.viewer ?? 'A';
    const meM = PREVIEW_MEMBERS[viewerKey];
    const ptM = PREVIEW_MEMBERS[otherMember(viewerKey)];
    return { diaries: state?.diaries ?? [], days: state?.days ?? {}, weeks: gState ? Object.values(gState.weeks) : [], myId: meM.id, myName: meM.name, partnerName: ptM.name, partnerId: ptM.id };
  }, [state?.diaries, state?.days, state?.viewer, gState]);
  const shelf = useShelfPreview(nowMs, state?.viewer ?? 'A', shelfLive);
  const [shelfCompletionToken, setShelfCompletionToken] = useState(0);
  const [shelfOpenToken, setShelfOpenToken] = useState(0);
  const cycleKey = state ? getDiscoveryCycleKey(nowMs) : '';
  const hasCycleRecord = Boolean(state?.days[cycleKey]);

  useEffect(() => {
    if (!state) return;
    const next = ensureArrivedQuestion(state);
    if (next !== state) {
      queueMicrotask(() => {
        update(ensureArrivedQuestion);
        soundEngine.playPaperRustle();
        showToast('✉️ 오늘의 질문이 도착했어요. 봉투를 눌러 열어보세요.');
      });
    }
    // nowMs는 매초 바뀌므로 주기 키와 기록 존재 여부가 바뀔 때만 확인한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycleKey, hasCycleRecord, update, showToast]);

  // 일요일 08:00 감사 노트 도착
  const latestWeekKey = state ? getLatestArrivedWeekKey(nowMs) : '';
  const hasWeekRecord = Boolean(gState?.weeks[latestWeekKey]);
  useEffect(() => {
    if (!gratitude || !gState || !latestWeekKey || hasWeekRecord) return;
    const firstLoad = Object.keys(gState.weeks).length === 0;
    queueMicrotask(() => {
      updateG((g) => ensureArrivedWeek(g, nowMs));
      if (!firstLoad) {
        soundEngine.playPaperRustle();
        showToast('🍀 이번 주 감사 노트가 도착했어요.');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gratitude, latestWeekKey, hasWeekRecord, Boolean(gState)]);

  const scrollTop = () => mainRef.current?.scrollTo({ top: 0 });

  const derived = useMemo(() => {
    if (!state) return null;
    const me = PREVIEW_MEMBERS[state.viewer];
    const partner = PREVIEW_MEMBERS[otherMember(state.viewer)];
    const latest = getLatestDiary(state);
    const isMyTurn = !latest || latest.authorId !== me.id;
    const todayKey = getKstDateKey(nowMs);
    const arrived = isTodayDiscoveryArrived(nowMs);
    const entryOf = (key: string): DiscoveryDayEntry | null => {
      const day = state.days[key];
      const question = resolveDayQuestion(day);
      return day && question ? { day, question } : null;
    };
    const roomData: RoomData = {
      roomId: 'PREVIEW',
      roomCode: 'PREVIEW',
      status: 'MATCHED',
      currentTurn: '',
      members: [PREVIEW_MEMBERS.A.id, PREVIEW_MEMBERS.B.id],
      memberInfo: {
        [PREVIEW_MEMBERS.A.id]: { nickname: PREVIEW_MEMBERS.A.name, role: 'CREATOR' },
        [PREVIEW_MEMBERS.B.id]: { nickname: PREVIEW_MEMBERS.B.name, role: 'PARTNER' },
      },
      matchedAt: new Date(nowMs - MATCHED_DAYS_AGO * 86400000).toISOString(),
      createdAt: new Date(nowMs - MATCHED_DAYS_AGO * 86400000).toISOString(),
    };
    return {
      me,
      partner,
      latest,
      isMyTurn,
      todayKey,
      arrived,
      today: arrived ? entryOf(todayKey) : null,
      previous: !arrived ? entryOf(getDiscoveryCycleKey(nowMs)) : null,
      current: entryOf(getDiscoveryCycleKey(nowMs)),
      entryOf,
      roomData,
      // 서재 문답집: 시청자 기준으로 봉인된 상대 답변을 제거한 기록만 화면에 넘긴다
      questionArchive: buildQuestionArchive(state.days, { myId: me.id, partnerId: partner.id }),
    };
  }, [state, nowMs]);

  if (!state || !derived) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[#FAF7F2] text-stone-500 font-serif-warm text-sm">
        프리뷰를 준비하고 있어요...
      </div>
    );
  }

  const { me, partner, latest, isMyTurn } = derived;
  const activeDiary: PreviewDiary | null = state.diaries.find((d) => d.diaryId === activeDiaryId) ?? null;

  const goHome = () => {
    setView('VIEW_HOME');
    setActiveDiaryId(null);
    setArchiveFocusKey(null);
    scrollTop();
  };

  const openDiary = (diary: PreviewDiary, from: 'VIEW_HOME' | 'VIEW_ARCHIVE') => {
    setArchiveFocusKey(null);
    setActiveDiaryId(diary.diaryId);
    setReturnTo(from);
    const sealedForMe = !diary.isWaxBroken && diary.recipientId === me.id;
    setView(sealedForMe ? (diary.mission.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER') : 'VIEW_OPENED_DIARY');
    scrollTop();
  };

  const openWrite = () => {
    if (!isMyTurn) {
      showToast(`지금은 ${partner.name} 님의 답장 차례예요. 답장이 도착하면 새 편지를 쓸 수 있어요.`);
      return;
    }
    setView('VIEW_WRITE');
    scrollTop();
  };

  const handleSendDiary = (author: MemberKey, part: Parameters<typeof sendDiary>[2]) => {
    const result = sendDiary(state, author, part);
    if (result.error) {
      showToast(result.error);
      return false;
    }
    update((s) => sendDiary(s, author, part).state);
    soundEngine.playStampThudSound();
    const to = PREVIEW_MEMBERS[otherMember(author)].name;
    showToast(`📮 편지가 왁스로 봉인되어 ${to} 님에게 전달되었어요. 두 사람의 답은 ${to} 님이 편지를 개봉할 때 함께 열려요.`);
    return true;
  };

  const handleSeal = (member: MemberKey, dateKey: string, draft: DiscoveryAnswerDraft | null) => {
    const result = submitAnswer(state, member, dateKey, draft);
    if (result.error) {
      showToast(result.error);
      return;
    }
    update((s) => submitAnswer(s, member, dateKey, draft).state);
  };

  const handleUnseal = () => {
    if (!activeDiary) return;
    soundEngine.playPaperRustle();
    const result = unsealDiary(state, activeDiary.diaryId);
    update((s) => unsealDiary(s, activeDiary.diaryId).state);
    setJustRevealedKey(result.revealedDateKey);
    setView('VIEW_OPENED_DIARY');
    scrollTop();
    const carry = result.carryOver.length ? ` 지난 봉인된 질문 ${result.carryOver.length}개도 함께 열렸어요.` : '';
    showToast(
      (result.revealedDateKey
        ? '📬 편지 봉인이 해제되었어요. 이날의 질문에 대한 두 사람의 답도 함께 열렸어요.'
        : '📬 편지 봉인이 해제되었습니다. 정성스레 적은 편지를 읽어보세요.') + carry
    );
  };

  const switchViewer = (k: MemberKey) => {
    update((s) => ({ ...s, viewer: k }));
    setAnswerDateKey(null);
    setRevealDateKey(null);
    setIsMissionOpen(false);
    setJustRevealedKey(null);
    setComposeWeek(null);
    setRevealWeek(null);
    setJarOpen(false);
    // 열람 중인 편지가 있으면 같은 편지를 새 시점으로 다시 연다 (작성자 시점 확인용)
    if (view === 'VIEW_OPENED_DIARY' && activeDiary?.isWaxBroken) {
      scrollTop();
    } else {
      goHome();
    }
    showToast(`지금은 ${PREVIEW_MEMBERS[k].name} 님의 시점이에요.`);
  };

  const next = previewNextQuestion(state);
  const panelInfo: PanelInfo = {
    nowMs,
    currentDateKey: derived.current ? derived.current.day.dateKey : null,
    currentQuestion: derived.current?.question ?? null,
    next,
    latestDiarySummary: latest
      ? `최근 일기: ${latest.authorName} → ${latest.recipientName} · ${latest.isWaxBroken ? '개봉됨' : '미개봉'} · 질문 ${latest.discoveryDateKey}`
      : '아직 일기가 없어요',
    canOpenLatest: Boolean(latest && !latest.isWaxBroken),
    blockedCalls,
    slowMotion,
    openedStatus: derived.current
      ? (['A', 'B'] as MemberKey[])
          .map((k) => `${PREVIEW_MEMBERS[k].name} ${isQuestionOpenedBy(derived.current!.day, PREVIEW_MEMBERS[k].id) ? '개봉함' : '미개봉'}`)
          .join(' · ')
      : '도착 전',
  };

  const handlers: PanelHandlers = {
    setViewer: switchViewer,
    jumpTo0759: () => {
      update((s) => jumpToTodayAt(s, 7, 59));
      showToast('🕖 오전 7시 59분으로 이동했어요.');
    },
    jumpTo0800: () => {
      update((s) => jumpToTodayAt(s, 8, 0));
    },
    jumpNextDay: () => {
      update(jumpToNextDay);
      goHome();
    },
    resetClock: () => update((s) => ({ ...s, clockOffsetMs: 0 })),
    setForcedCategory: (c) => update((s) => ({ ...s, forcedCategory: c })),
    setSlowMotion,
    replayOpen: () => {
      setRevealDateKey(null);
      setAnswerDateKey(null);
      if (view !== 'VIEW_HOME') goHome();
      setReplayPending(true);
      setReplayToken((n) => n + 1);
      // 카드가 화면 가운데 오도록 스크롤
      setTimeout(() => {
        document.querySelector('section[data-testid="daily-question-card"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 80);
    },
    reassignToday: () => {
      update(reassignCurrentQuestion);
      showToast('오늘 질문을 다시 출제했어요. (답변 초기화)');
    },
    setConsent: (k, v) => {
      update((s) => {
        const nextState = { ...s, adultConsent: { ...s.adultConsent, [k]: v } };
        const cur = nextState.days[getDiscoveryCycleKey(simulatedNow(nextState))];
        const q = cur ? getDiscoveryQuestion(cur.questionId) : null;
        // 동의가 철회되면 이미 도착한 성인 질문도 즉시 다른 질문으로 교체
        if (q?.isAdult && !isAdultAllowed(nextState)) return reassignCurrentQuestion(nextState);
        return nextState;
      });
    },
    partnerAnswer: (text, withPhoto) => {
      const cur = derived.current;
      if (!cur) return;
      // 모든 질문은 텍스트만으로 답변 가능. 사진은 선택 첨부
      const draft: DiscoveryAnswerDraft = {
        text: text.trim() || samplePartnerAnswer(cur.question),
        photos: withPhoto ? [{ src: buildSamplePhoto(cur.question.id), source: 'GALLERY' }] : [],
        link: null,
      };
      handleSeal(otherMember(state.viewer), cur.day.dateKey, draft);
      showToast(`🔒 ${partner.name} 님이 답을 봉인했어요.`);
    },
    selectQuestion: (questionId) => {
      const result = assignSpecificQuestion(state, questionId);
      if (result.error) {
        showToast(result.error);
        return;
      }
      update((s) => assignSpecificQuestion(s, questionId).state);
      showToast('오늘 질문을 선택한 질문으로 바꿨어요. (답변 초기화)');
    },
    partnerSkip: () => {
      const cur = derived.current;
      if (!cur) return;
      handleSeal(otherMember(state.viewer), cur.day.dateKey, null);
      showToast(`${partner.name} 님이 이번 질문을 건너뛰었어요.`);
    },
    setDiaryAuthor: (k) => update((s) => ({ ...s, diaryAuthor: k })),
    sendSampleDiary: () => {
      const sample = SAMPLE_DIARIES[state.diaries.length % SAMPLE_DIARIES.length];
      handleSendDiary(state.diaryAuthor, { ...sample, mission: makeMission() });
    },
    writeDiaryAsAuthor: () => {
      const author = state.diaryAuthor;
      const lt = getLatestDiary(state);
      if (lt && lt.authorId === PREVIEW_MEMBERS[author].id) {
        showToast(`지금은 ${PREVIEW_MEMBERS[otherMember(author)].name} 님이 답장을 쓸 차례예요.`);
        return;
      }
      update((s) => ({ ...s, viewer: author }));
      setView('VIEW_WRITE');
    },
    openLatestAsRecipient: () => {
      const lt = getLatestDiary(state);
      if (!lt || lt.isWaxBroken) return;
      const recipient: MemberKey = lt.recipientId === PREVIEW_MEMBERS.A.id ? 'A' : 'B';
      update((s) => ({ ...s, viewer: recipient }));
      setActiveDiaryId(lt.diaryId);
      setReturnTo('VIEW_HOME');
      setView(lt.mission.isPassed ? 'VIEW_WAX_READY' : 'VIEW_SEALED_LETTER');
      scrollTop();
    },
    seedArchive: () => {
      const result = seedArchiveSamples(state);
      if (result.added > 0) update((s) => seedArchiveSamples(s).state);
      setLibrarySection('QUESTION');
      setArchiveFocusKey(null);
      setView('VIEW_ARCHIVE');
      scrollTop();
      showToast(result.added > 0 ? `📚 지난 문답 ${result.added}개를 서재에 채웠어요.` : '이미 서재 샘플 문답이 채워져 있어요.');
    },
    openQuestionArchive: () => {
      setLibrarySection('QUESTION');
      setArchiveFocusKey(null);
      setView('VIEW_ARCHIVE');
      scrollTop();
    },
    resetAll: () => {
      clearPreviewState();
      if (gratitude) {
        clearGratitudeState();
        setGState(emptyGratitudeState());
      }
      const fresh = createInitialState();
      savePreviewState(fresh);
      setState(fresh);
      setJustRevealedKey(null);
      goHome();
      showToast('프리뷰 데이터를 초기화했어요.');
    },
  };

  const gWeekNow = gratitude && gState ? (gState.weeks[getLatestArrivedWeekKey(nowMs)] ?? null) : null;
  const gratitudePanel = gratitude
    ? {
        info: {
          weekKey: gWeekNow?.weekKey ?? null,
          status: gWeekNow
            ? (['A', 'B'] as MemberKey[])
                .map((k) => `${PREVIEW_MEMBERS[k].name} ${gWeekNow.entries[PREVIEW_MEMBERS[k].id] ? '봉인' : isGratitudeOpenedBy(gWeekNow, PREVIEW_MEMBERS[k].id) ? '펼침' : '미개봉'}`)
                .join(' · ') + (gWeekNow.revealedAt ? ' · 🍀공개됨' : '')
            : '노트 없음',
          weeks: gState ? Object.keys(gState.weeks).length : 0,
          moments: gState ? listRevealedMoments(Object.values(gState.weeks)).length : 0,
        },
        jumpToSunday0759: () => {
          update((s) => setSimulatedTime(s, getUpcomingSundayAt(simulatedNow(s), 7, 59)));
          goHome();
          showToast('🕖 다가오는 일요일 오전 7시 59분으로 이동했어요.');
        },
        jumpToSunday0800: () => {
          update((s) => setSimulatedTime(s, getUpcomingSundayAt(simulatedNow(s), 8, 0)));
          goHome();
        },
        jumpNextWeek: () => {
          update((s) => setSimulatedTime(s, simulatedNow(s) + 7 * 86400000));
          goHome();
        },
        partnerSeal: (withPhoto: boolean) => {
          if (!gState || !gWeekNow) return;
          const partnerKey = otherMember(state.viewer);
          const r = sealSampleAs(gState, gWeekNow.weekKey, partnerKey, nowMs, withPhoto);
          if (r.error) {
            showToast(r.error);
            return;
          }
          updateG(() => r.state);
          showToast(
            r.revealedNow
              ? `🍀 ${partner.name} 님도 봉인해서 두 사람의 감사일기가 열렸어요!`
              : `🔒 ${partner.name} 님이 감사 노트를 봉인했어요.`
          );
        },
        writeMine: () => gWeekNow && openCompose(gWeekNow.weekKey),
        openReveal: () => {
          if (gWeekNow?.revealedAt) {
            setRevealAnimate(true);
            setRevealWeek(gWeekNow.weekKey);
          } else showToast('아직 두 사람 모두 봉인하지 않았어요.');
        },
        replayNote: () => {
          if (view !== 'VIEW_HOME') goHome();
          setGForceFolded(true);
          setGReplayToken((n) => n + 1);
          setTimeout(() => document.querySelector('[data-testid="gratitude-card"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
        },
        seedSamples: () => {
          if (!gState) return;
          const r = seedGratitudeSamples(gState, nowMs);
          if (r.added > 0) updateG(() => r.state);
          setLibrarySection('GRATITUDE');
          setView('VIEW_ARCHIVE');
          scrollTop();
          showToast(r.added > 0 ? `📚 지난 감사일기 ${r.added}주를 서재에 채웠어요.` : '이미 지난 감사일기 샘플이 채워져 있어요.');
        },
        openArchive: () => {
          setLibrarySection('GRATITUDE');
          setView('VIEW_ARCHIVE');
          scrollTop();
        },
        openJar: () => setJarOpen(true),
        resetGratitude: () => {
          clearGratitudeState();
          const fresh = ensureArrivedWeek(emptyGratitudeState(), nowMs);
          saveGratitudeState(fresh);
          setGState(fresh);
          setComposeWeek(null);
          setRevealWeek(null);
          showToast('감사일기 프리뷰 데이터를 초기화했어요.');
        },
      }
    : undefined;

  const headerState: UIState = view === 'VIEW_COLLECTION' ? 'VIEW_MEMORY_JAR' : view;
  const answerEntry = answerDateKey ? derived.entryOf(answerDateKey) : null;
  const revealEntry = revealDateKey ? derived.entryOf(revealDateKey) : null;
  const meMember = { id: me.id, name: me.name };
  const partnerMember = { id: partner.id, name: partner.name };

  // ── 감사일기 파생 값 ──
  const gWeek = gratitude && gState ? (gState.weeks[latestWeekKey] ?? null) : null;
  const myDraft = (weekKey: string) => gState?.drafts[draftKey(weekKey, me.id)] ?? null;
  const gMyCount = gWeek
    ? countGratitudeMoments(gWeek.entries[me.id]?.items ?? myDraft(gWeek.weekKey)?.items ?? [])
    : 0;
  const gOlder = gratitude && gState ? listOlderPendingWeeks(gState, me.id, latestWeekKey) : [];
  const gMoments = gratitude && gState ? listRevealedMoments(Object.values(gState.weeks)) : [];
  const gArchive = gratitude && gState ? buildGratitudeArchive(gState.weeks, { myId: me.id, partnerId: partner.id }) : [];
  const gCopy = getGratitudeCopy('ko');
  const composeTarget = composeWeek && gState ? gState.weeks[composeWeek] : null;
  const openCompose = (weekKey: string) => {
    if (gState?.weeks[weekKey] && !isGratitudeOpenedBy(gState.weeks[weekKey], me.id)) {
      updateG((g) => openGratitudeNote(g, weekKey, me.id, nowMs));
    }
    setComposeWeek(weekKey);
  };
  const handleGratitudeSeal = (weekKey: string, member: MemberKey, items: Parameters<typeof sealGratitudeAs>[3]) => {
    if (!gState) return;
    const r = sealGratitudeAs(gState, weekKey, PREVIEW_MEMBERS[member].id, items, nowMs);
    if (r.error) {
      showToast(r.error);
      return null;
    }
    updateG(() => r.state);
    return r;
  };
  const gratitudeCard = gratitude ? (
    <GratitudeHomeCard
      key={`g-${state.viewer}`}
      nowMs={nowMs}
      week={gWeek}
      me={meMember}
      partner={partnerMember}
      myCount={gMyCount}
      hasDraft={Boolean(gWeek && myDraft(gWeek.weekKey) && countGratitudeMoments(myDraft(gWeek.weekKey)!.items) > 0)}
      olderPendingWeekKeys={gOlder}
      revealedMomentCount={gMoments.length}
      onOpenNote={(weekKey) => {
        setGForceFolded(false);
        updateG((g) => openGratitudeNote(g, weekKey, me.id, nowMs));
      }}
      onWrite={openCompose}
      onViewReveal={(weekKey) => {
        setRevealAnimate(false);
        setRevealWeek(weekKey);
      }}
      onOpenJar={() => setJarOpen(true)}
      replayToken={gReplayToken}
      forceFolded={gForceFolded}
      timeScale={slowMotion ? 6 : 1}
    />
  ) : null;

  return (
    <div className="h-screen h-dvh max-h-dvh flex flex-col overflow-hidden bg-[#FAF7F2] text-[#2C2A29] selection:bg-[#6B1724]/20 selection:text-[#6B1724]">
      <RoomHeader
        currentState={headerState}
        onOpenWriteModal={openWrite}
        onOpenArchive={() => {
          setView('VIEW_ARCHIVE');
          scrollTop();
        }}
        onLeaveRoom={() => showToast('프리뷰에서는 연결 해제를 지원하지 않아요.')}
        onGoHome={goHome}
        onOpenMemoryJar={() => (bookshelf ? (setView('VIEW_COLLECTION'), scrollTop()) : showToast('프리뷰에서는 3D 유리병을 지원하지 않아요.'))}
        onOpenProfile={() => showToast('프리뷰에서는 프로필 편집을 지원하지 않아요.')}
        onOpenSettings={() => showToast('프리뷰에서는 설정을 지원하지 않아요.')}
        roomCode="PREVIEW"
        userName={me.name}
        partnerName={partner.name}
        isMyTurn={isMyTurn}
        isTodayDiaryWritten={false}
      />

      <main
        ref={mainRef}
        className="flex-1 w-full flex flex-col items-center justify-start p-2 sm:p-4 pb-[max(env(safe-area-inset-bottom,0px),5rem)] relative overflow-y-auto overscroll-y-contain"
      >
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.95 }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              data-testid="toast"
              className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4rem)] left-1/2 -translate-x-1/2 z-[120] px-4 py-2.5 rounded-2xl bg-stone-900/90 text-amber-100 text-xs sm:text-sm font-sans-ui shadow-2xl backdrop-blur-md border border-amber-900/40 w-max max-w-[90vw] text-center pointer-events-none"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {view === 'VIEW_HOME' && (
            <HomeView
              key={`home-${state.viewer}`}
              partnerName={partner.name}
              userName={me.name}
              roomCode=""
              roomData={derived.roomData}
              diary={latest}
              isMyTurn={isMyTurn}
              hasMyQuotaBeenUsedToday={false}
              userRole={state.viewer === 'A' ? 'CREATOR' : 'PARTNER'}
              onOpenWriteModal={openWrite}
              onOpenArchive={() => {
                setView('VIEW_ARCHIVE');
                scrollTop();
              }}
              onSendKnock={() => showToast(`🔔 ${partner.name} 님에게 은은한 노크를 전했어요. (프리뷰)`)}
              onOpenSealedLetter={() => latest && openDiary(latest, 'VIEW_HOME')}
              onOpenDiary={() => latest && openDiary(latest, 'VIEW_HOME')}
              dailyDiscoverySlot={
                <>
                <DailyDiscoveryCard
                  nowMs={nowMs}
                  todayKey={derived.todayKey}
                  arrived={derived.arrived}
                  today={derived.today}
                  previous={derived.previous}
                  myId={me.id}
                  partnerId={partner.id}
                  userName={me.name}
                  partnerName={partner.name}
                  onAnswer={setAnswerDateKey}
                  onViewReveal={setRevealDateKey}
                  onOpenQuestion={(dateKey) => {
                    setReplayPending(false);
                    update((s) => openQuestion(s, s.viewer, dateKey));
                  }}
                  replayToken={replayToken}
                  forceSealed={replayPending}
                  openTimeScale={slowMotion ? 6 : 1}
                />
                {gratitudeCard}
                </>
              }
            />
          )}

          {(view === 'VIEW_SEALED_LETTER' || view === 'VIEW_WAX_READY') && activeDiary && (
            <Envelope
              key={`envelope-${activeDiary.diaryId}`}
              diary={activeDiary}
              isLocked={view === 'VIEW_SEALED_LETTER' && !activeDiary.mission.isPassed}
              onOpenMission={() => setIsMissionOpen(true)}
              onUnsealComplete={handleUnseal}
              onGoHome={goHome}
            />
          )}

          {view === 'VIEW_OPENED_DIARY' && activeDiary && (
            <OpenedLetter
              key={`opened-${activeDiary.diaryId}-${state.viewer}`}
              diary={activeDiary}
              userName={me.name}
              partnerName={partner.name}
              canWriteReply={isMyTurn && activeDiary.diaryId === latest?.diaryId}
              onWriteReply={openWrite}
              onResetView={() => {
                setJustRevealedKey(null);
                if (returnTo === 'VIEW_ARCHIVE') {
                  setView('VIEW_ARCHIVE');
                  setActiveDiaryId(null);
                  scrollTop();
                } else {
                  goHome();
                }
              }}
              onUpdateDiaryReaction={(diaryId: string, reaction: DiaryReaction | null) =>
                update((s) => ({
                  ...s,
                  diaries: s.diaries.map((d) => (d.diaryId === diaryId ? { ...d, reaction } : d)),
                }))
              }
              onBlockPartner={() => showToast('프리뷰에서는 차단을 지원하지 않아요.')}
              afterLetterSlot={
                <DiscoveryLetterSection
                  day={state.days[activeDiary.discoveryDateKey] ?? null}
                  question={derived.entryOf(activeDiary.discoveryDateKey)?.question ?? null}
                  me={meMember}
                  partner={partnerMember}
                  animateReveal={justRevealedKey === activeDiary.discoveryDateKey}
                  questionOpened={isQuestionOpenedBy(state.days[activeDiary.discoveryDateKey], me.id)}
                  onOpenArchive={() => {
                    setLibrarySection('QUESTION');
                    setArchiveFocusKey(activeDiary.discoveryDateKey);
                    setActiveDiaryId(null);
                    setView('VIEW_ARCHIVE');
                    scrollTop();
                  }}
                />
              }
            />
          )}

          {view === 'VIEW_COLLECTION' && bookshelf && (
            <PreviewCollection
              key="collection"
              shelf={shelf}
              nowMs={nowMs}
              timeScale={slowMotion ? 6 : 1}
              replayCompletionToken={shelfCompletionToken}
              replayOpenToken={shelfOpenToken}
              onToast={showToast}
              onOpenArchive={(book: BookModel) => {
                setLibrarySection(book.kind === 'DIARY' ? 'DIARY' : book.kind === 'QUESTION' ? 'QUESTION' : gratitude ? 'GRATITUDE' : 'DIARY');
                const first = shelf.records.filter((r) => r.kind === book.kind && r.monthKey === book.monthKey).sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1))[0];
                setArchiveFocusKey(book.kind === 'QUESTION' && first ? first.dateKey : null);
                setView('VIEW_ARCHIVE');
                scrollTop();
              }}
            />
          )}

          {view === 'VIEW_ARCHIVE' && (
            <PreviewArchive
              key="archive"
              diaries={state.diaries}
              days={state.days}
              myName={me.name}
              myId={me.id}
              onSelect={(d) => openDiary(d, 'VIEW_ARCHIVE')}
              onClose={goHome}
              section={librarySection}
              onSectionChange={(sec) => {
                setLibrarySection(sec);
                setArchiveFocusKey(null);
                scrollTop();
              }}
              questionEntries={derived.questionArchive}
              me={meMember}
              partner={partnerMember}
              focusDateKey={archiveFocusKey}
              onOpenDiaryById={(diaryId) => {
                const d = state.diaries.find((x) => x.diaryId === diaryId);
                if (d) openDiary(d, 'VIEW_ARCHIVE');
                else showToast('연결된 교환일기를 찾을 수 없어요.');
              }}
              gratitude={gratitude ? { entries: gArchive, label: gCopy.tab, onWrite: openCompose } : undefined}
            />
          )}

          {view === 'VIEW_WRITE' && (
            <PreviewComposer
              key={`write-${state.viewer}`}
              authorName={me.name}
              partnerName={partner.name}
              onClose={goHome}
              onSubmit={(v) => {
                const ok = handleSendDiary(state.viewer, {
                  title: v.title,
                  content: v.content,
                  waxColor: v.waxColor,
                  mission: makeMission(v.quizPrompt, v.quizAnswer),
                });
                if (ok) goHome();
              }}
            />
          )}
        </AnimatePresence>
      </main>

      <MissionModal
        isOpen={isMissionOpen && Boolean(activeDiary)}
        onClose={() => setIsMissionOpen(false)}
        mission={activeDiary?.mission ?? makeMission()}
        diaryId={activeDiary?.diaryId}
        partnerName={activeDiary?.authorName}
        onPassMission={(text) => {
          if (!activeDiary) return;
          update((s) => markMissionPassed(s, activeDiary.diaryId, text));
          setView('VIEW_WAX_READY');
          showToast('✨ 미션을 완료했어요! 이제 실링 왁스를 3초 동안 눌러 봉인을 풀어보세요.');
        }}
      />

      <DiscoveryAnswerSheet
        isOpen={Boolean(answerEntry)}
        dateKey={answerEntry?.day.dateKey ?? ''}
        question={answerEntry?.question ?? null}
        partnerName={partner.name}
        onClose={() => setAnswerDateKey(null)}
        onSeal={(draft) => {
          if (answerEntry) handleSeal(state.viewer, answerEntry.day.dateKey, draft);
          setAnswerDateKey(null);
        }}
        onSkip={() => {
          if (answerEntry) handleSeal(state.viewer, answerEntry.day.dateKey, null);
          setAnswerDateKey(null);
          showToast('이번 질문은 건너뛰었어요. 편지는 평소처럼 주고받을 수 있어요.');
        }}
      />

      <DiscoveryRevealSheet
        isOpen={Boolean(revealEntry)}
        onClose={() => setRevealDateKey(null)}
        day={revealEntry?.day ?? null}
        question={revealEntry?.question ?? null}
        me={meMember}
        partner={partnerMember}
      />

      {gratitude && (
        <>
          <GratitudeComposer
            isOpen={Boolean(composeTarget)}
            weekKey={composeWeek ?? ''}
            initialItems={(composeWeek && myDraft(composeWeek)?.items) || emptyGratitudeItems()}
            partnerName={partner.name}
            partnerAlreadySealed={Boolean(composeTarget?.entries[partner.id])}
            onDraftChange={(items) => {
              const wk = composeWeek;
              if (wk) updateG((g) => saveGratitudeDraft(g, wk, me.id, items, simulatedNow(state)));
            }}
            onSeal={(items) => {
              const wk = composeWeek;
              setComposeWeek(null);
              if (!wk) return;
              const r = handleGratitudeSeal(wk, state.viewer, items);
              if (r?.revealedNow) {
                setRevealAnimate(true);
                setRevealWeek(wk);
              } else if (r) {
                showToast(`🍀 감사 노트를 봉인했어요. ${partner.name} 님도 봉인하면 함께 열려요.`);
              }
            }}
            onClose={() => setComposeWeek(null)}
            timeScale={slowMotion ? 6 : 1}
          />
          <GratitudeRevealSheet
            isOpen={Boolean(revealWeek)}
            week={revealWeek && gState ? (gState.weeks[revealWeek] ?? null) : null}
            me={meMember}
            partner={partnerMember}
            animate={revealAnimate}
            onClose={() => {
              setRevealWeek(null);
              setRevealAnimate(false);
            }}
          />
          <GratitudeJar
            isOpen={jarOpen}
            moments={gMoments}
            members={{ [PREVIEW_MEMBERS.A.id]: PREVIEW_MEMBERS.A, [PREVIEW_MEMBERS.B.id]: PREVIEW_MEMBERS.B }}
            onClose={() => setJarOpen(false)}
          />
        </>
      )}

      <PreviewTestPanel
        state={state}
        info={panelInfo}
        handlers={handlers}
        hidden={Boolean(answerEntry) || Boolean(revealEntry) || isMissionOpen || Boolean(composeTarget) || Boolean(revealWeek) || jarOpen}
        gratitude={gratitudePanel}
        extra={
          bookshelf ? (
            <BookshelfPanelSection
              shelf={shelf}
              nowMs={nowMs}
              setNow={(ms) => update((s) => setSimulatedTime(s, ms))}
              replayCompletion={() => setShelfCompletionToken((n) => n + 1)}
              replayOpen={() => setShelfOpenToken((n) => n + 1)}
              openCollection={() => setView('VIEW_COLLECTION')}
            />
          ) : undefined
        }
      />
    </div>
  );
}
