/**
 * [프리뷰 전용] 오늘의 질문 로컬 프리뷰 상태 저장소
 *
 * - Firebase/Firestore/Gemini를 전혀 사용하지 않고 localStorage 한 곳에 가상 커플 데이터를 보관한다.
 * - 나/상대방 시점 전환은 같은 상태를 다른 멤버의 눈으로 보는 것일 뿐이므로 데이터가 항상 일치한다.
 * - 시뮬레이션 시계: 실제 시간 + clockOffsetMs
 *
 * 운영 코드는 이 파일을 import하지 않는다.
 */
import type { DiaryData, MissionData } from '@/types/diary';
import {
  addDaysToDateKey,
  buildDiscoveryAnswer,
  canAnswerDiscovery,
  getDiscoveryArrivalMs,
  getDiscoveryCycleKey,
  getDiaryDiscoveryKey,
  selectDaysToRevealOnDiaryOpen,
  getKstDateKey,
  kstTimestamp,
  pickQuestionForDate,
  markQuestionOpened,
  snapshotQuestion,
  type DiscoveryAnswerDraft,
  type DiscoveryCategory,
  type DiscoveryDayRecord,
  getDiscoveryQuestion,
} from '@/features/daily-discovery';

import { ARCHIVE_SAMPLE_DAYS, type SampleAnswer } from './archiveSamples';
import { buildSamplePhoto } from './samples';

export type MemberKey = 'A' | 'B';

export interface PreviewMember {
  key: MemberKey;
  id: string;
  name: string;
}

export const PREVIEW_MEMBERS: Record<MemberKey, PreviewMember> = {
  A: { key: 'A', id: 'preview_member_a', name: '지우' },
  B: { key: 'B', id: 'preview_member_b', name: '하린' },
};

export const PREVIEW_COUPLE_SEED = 'preview-couple-warmth';
export const PREVIEW_ROOM_CODE = 'PREVIEW';

export const otherMember = (k: MemberKey): MemberKey => (k === 'A' ? 'B' : 'A');
export const memberByName = (name: string): PreviewMember | undefined =>
  Object.values(PREVIEW_MEMBERS).find((m) => m.name === name);

/** 프리뷰 일기: 운영 DiaryData + 연결된 발견 주기 키 */
export interface PreviewDiary extends DiaryData {
  discoveryDateKey: string;
}

export interface PreviewState {
  version: 1;
  clockOffsetMs: number;
  viewer: MemberKey;
  diaryAuthor: MemberKey;
  /** 두 사람 모두 성인임을 전제, 성인 질문 동의 여부만 각자 관리 */
  adultConsent: Record<MemberKey, boolean>;
  forcedCategory: DiscoveryCategory | null;
  days: Record<string, DiscoveryDayRecord>;
  usedQuestionIds: string[];
  diaries: PreviewDiary[]; // 오래된 순
}

// v2: 확정 질문 200개 적용 (이전 프리뷰 데이터의 질문 ID와 호환되지 않아 키를 분리)
const STORAGE_KEY = 'warmth_preview_daily_discovery_v2';
const DAY_MS = 24 * 60 * 60 * 1000;

export const isAdultAllowed = (s: PreviewState) => s.adultConsent.A && s.adultConsent.B;
export const simulatedNow = (s: PreviewState) => Date.now() + s.clockOffsetMs;

const DEFAULT_MISSION: MissionData = {
  type: 'QUIZ',
  prompt: '우리 둘만의 암호는? (프리뷰 정답: 온기)',
  quizAnswer: '온기',
  quizHint: '이 앱의 이름이야!',
  isCustom: true,
  submission: null,
  isPassed: false,
};

export function makeMission(prompt?: string, answer?: string): MissionData {
  const p = prompt?.trim();
  const a = answer?.trim();
  if (!p || !a) return { ...DEFAULT_MISSION };
  return { ...DEFAULT_MISSION, prompt: p, quizAnswer: a, quizHint: `정답은 '${a}'야 (프리뷰 힌트)` };
}

function makeDiary(
  author: MemberKey,
  createdMs: number,
  part: { title: string; content: string; photos?: string[]; waxColor?: string; mission?: MissionData },
  opened: boolean
): PreviewDiary {
  const a = PREVIEW_MEMBERS[author];
  const r = PREVIEW_MEMBERS[otherMember(author)];
  const createdAt = new Date(createdMs).toISOString();
  return {
    diaryId: `preview-diary-${createdMs}-${author}`,
    authorId: a.id,
    authorName: a.name,
    recipientId: r.id,
    recipientName: r.name,
    title: part.title,
    content: part.content,
    photos: part.photos ?? [],
    photoCaption: null,
    photoCaptions: [],
    waxColor: part.waxColor ?? '#6B1724',
    paperTheme: 'IVORY',
    createdAt,
    mission: part.mission ?? { ...DEFAULT_MISSION, isPassed: opened },
    isWaxBroken: opened,
    openedAt: opened ? new Date(createdMs + 3 * 60 * 60 * 1000).toISOString() : null,
    warmthScore: null,
    stamp: null,
    reaction: null,
    discoveryDateKey: getDiaryDiscoveryKey(createdMs),
  };
}

/** 지난 기록이 있는 '연결 완료' 커플로 시작 (서재 확인용 공개 완료 발견 1건 포함) */
export function createInitialState(nowMs: number = Date.now()): PreviewState {
  const todayKey = getKstDateKey(nowMs);
  const d2 = addDaysToDateKey(todayKey, -2);
  const d1 = addDaysToDateKey(todayKey, -1);

  const base: PreviewState = {
    version: 1,
    clockOffsetMs: 0,
    viewer: 'A',
    diaryAuthor: 'A',
    adultConsent: { A: false, B: false },
    forcedCategory: null,
    days: {},
    usedQuestionIds: [],
    diaries: [],
  };

  // 그저께: 질문 + 두 사람 답변 + B가 쓴 편지를 A가 개봉 → 공개 완료
  const q2 = pickQuestionForDate(d2, { adultAllowed: false, usedQuestionIds: [], coupleSeed: PREVIEW_COUPLE_SEED, forcedCategory: 'LIFE_VALUES' });
  const diary2 = makeDiary(
    'B',
    kstTimestamp(d2, 21, 30),
    {
      title: '퇴근길 붕어빵',
      content: '오늘 퇴근길에 붕어빵 파는 트럭을 봤어. 팥이랑 슈크림 중에 고민하다가 결국 둘 다 샀지 뭐야.\n\n너라면 분명 슈크림부터 집었을 거야. 다음엔 같이 사 먹자.',
    },
    true
  );
  const day2: DiscoveryDayRecord = {
    dateKey: d2,
    questionId: q2.id,
    deliveredAt: new Date(getDiscoveryArrivalMs(d2)).toISOString(),
    answers: {
      [PREVIEW_MEMBERS.A.id]: buildDiscoveryAnswer(
        PREVIEW_MEMBERS.A.id,
        { text: '서로 응원하는 쪽! 대신 불안할 땐 솔직하게 말해주기로 약속하고 싶어.', photos: [], link: null },
        new Date(kstTimestamp(d2, 12, 10)).toISOString()
      ),
      [PREVIEW_MEMBERS.B.id]: buildDiscoveryAnswer(
        PREVIEW_MEMBERS.B.id,
        { text: '무조건 응원해. 대신 1년은 같이 계획 세우고 시작하자 :)', photos: [], link: null },
        new Date(kstTimestamp(d2, 19, 40)).toISOString()
      ),
    },
    revealedAt: diary2.openedAt ?? null,
    revealedByDiaryId: diary2.diaryId,
  };

  // 어제: A가 쓴 편지를 B가 개봉 (발견 기록 없음 → 질문이 없던 날도 정상 동작)
  const diary1 = makeDiary(
    'A',
    kstTimestamp(d1, 22, 5),
    {
      title: '비 오는 날의 플레이리스트',
      content: '창밖에 비가 와서 네가 좋아하던 노래를 틀어놨어. 같은 노래를 듣고 있다고 생각하니까 조금 덜 멀게 느껴져.',
    },
    true
  );

  return {
    ...base,
    days: { [d2]: day2 },
    usedQuestionIds: [q2.id],
    diaries: [diary2, diary1],
  };
}

export function loadPreviewState(): PreviewState {
  if (typeof window === 'undefined') return createInitialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PreviewState;
      if (parsed && parsed.version === 1) return parsed;
    }
  } catch {}
  return createInitialState();
}

/** 저장 실패(용량 초과 등) 시 false */
export function savePreviewState(state: PreviewState): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearPreviewState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

/* ------------------------------------------------------------------ */
/* 액션 (모두 순수 함수: (state, ...) => state)                          */
/* ------------------------------------------------------------------ */

/** 시뮬레이션 시각까지 도착한 오늘 질문을 확정 (두 사람 공통 기록에 1회만 저장) */
export function ensureArrivedQuestion(state: PreviewState): PreviewState {
  const now = simulatedNow(state);
  const cycleKey = getDiscoveryCycleKey(now);
  if (state.days[cycleKey]) return state;
  // 오늘 08:00 이후에만 오늘 질문을 생성한다.
  // 오전 8시 이전(cycleKey = 전날)에는 지난 날짜의 질문을 소급 생성하지 않는다.
  // (운영에서는 매일 08:00 서버 스케줄러가 생성하므로 이 분기는 프리뷰 시간 이동용이다)
  if (cycleKey !== getKstDateKey(now) || now < getDiscoveryArrivalMs(cycleKey)) return state;
  return assignQuestion(state, cycleKey, now);
}

function assignQuestion(state: PreviewState, dateKey: string, nowMs: number): PreviewState {
  const q = pickQuestionForDate(dateKey, {
    adultAllowed: isAdultAllowed(state),
    usedQuestionIds: state.usedQuestionIds,
    coupleSeed: PREVIEW_COUPLE_SEED,
    forcedCategory: state.forcedCategory,
  });
  const day: DiscoveryDayRecord = {
    dateKey,
    questionId: q.id,
    questionSnapshot: snapshotQuestion(q),
    deliveredAt: new Date(Math.max(nowMs, getDiscoveryArrivalMs(dateKey))).toISOString(),
    answers: {},
    revealedAt: null,
    revealedByDiaryId: null,
  };
  return {
    ...state,
    days: { ...state.days, [dateKey]: day },
    usedQuestionIds: [...state.usedQuestionIds.filter((id) => id !== q.id), q.id],
  };
}

/** 오늘(현재 주기) 질문을 현재 설정(카테고리·동의)으로 다시 출제. 기존 답변은 비워진다. */
export function reassignCurrentQuestion(state: PreviewState): PreviewState {
  const now = simulatedNow(state);
  const cycleKey = getDiscoveryCycleKey(now);
  if (now < getDiscoveryArrivalMs(cycleKey)) return state;
  const existing = state.days[cycleKey];
  const used = existing ? state.usedQuestionIds.filter((id) => id !== existing.questionId) : state.usedQuestionIds;
  const days = { ...state.days };
  delete days[cycleKey];
  // 같은 질문이 다시 뽑히지 않도록 기존 질문은 사용 처리 유지
  const withExistingUsed = existing ? [...used, existing.questionId] : used;
  return assignQuestion({ ...state, days, usedQuestionIds: withExistingUsed }, cycleKey, now);
}

/**
 * [프리뷰 테스트] 오늘(현재 주기) 질문을 특정 질문으로 직접 지정. 기존 답변은 비워진다.
 * 성인 전용 질문은 두 사람 모두 동의한 경우에만 지정할 수 있다.
 */
export function assignSpecificQuestion(state: PreviewState, questionId: string): { state: PreviewState; error?: string } {
  const q = getDiscoveryQuestion(questionId);
  if (!q) return { state, error: '존재하지 않는 질문이에요.' };
  if (q.isAdult && !isAdultAllowed(state)) return { state, error: '성인 전용 질문은 두 사람 모두 동의해야 출제돼요.' };
  const now = simulatedNow(state);
  const cycleKey = getDiscoveryCycleKey(now);
  if (cycleKey !== getKstDateKey(now) && !state.days[cycleKey]) {
    return { state, error: '오늘 질문이 아직 도착하지 않았어요. (오전 8시 이후 지정 가능)' };
  }
  const existing = state.days[cycleKey];
  const used = state.usedQuestionIds.filter((id) => id !== q.id && id !== existing?.questionId);
  const day: DiscoveryDayRecord = {
    dateKey: cycleKey,
    questionId: q.id,
    questionSnapshot: snapshotQuestion(q),
    deliveredAt: new Date(Math.max(now, getDiscoveryArrivalMs(cycleKey))).toISOString(),
    answers: {},
    revealedAt: null,
    revealedByDiaryId: null,
  };
  return {
    state: {
      ...state,
      days: { ...state.days, [cycleKey]: day },
      usedQuestionIds: [...used, ...(existing ? [existing.questionId] : []), q.id],
    },
  };
}

/** 다음 주기 질문 미리보기 (상태 변경 없음) */
export function previewNextQuestion(state: PreviewState) {
  const now = simulatedNow(state);
  const cycleKey = getDiscoveryCycleKey(now);
  const nextKey = now < getDiscoveryArrivalMs(getKstDateKey(now)) ? getKstDateKey(now) : addDaysToDateKey(cycleKey, 1);
  const q = pickQuestionForDate(nextKey, {
    adultAllowed: isAdultAllowed(state),
    usedQuestionIds: state.usedQuestionIds,
    coupleSeed: PREVIEW_COUPLE_SEED,
    forcedCategory: state.forcedCategory,
  });
  return { dateKey: nextKey, question: q };
}

/** 질문 봉투 개봉: 해당 사용자 기록만 남긴다 (상대방 봉투·답변 공개 상태는 그대로) */
export function openQuestion(state: PreviewState, member: MemberKey, dateKey: string): PreviewState {
  const day = state.days[dateKey];
  if (!day) return state;
  const next = markQuestionOpened(day, PREVIEW_MEMBERS[member].id, new Date(simulatedNow(state)).toISOString());
  if (next === day) return state;
  return { ...state, days: { ...state.days, [dateKey]: next } };
}

export function submitAnswer(
  state: PreviewState,
  member: MemberKey,
  dateKey: string,
  draft: DiscoveryAnswerDraft | null
): { state: PreviewState; error?: string } {
  const day = state.days[dateKey];
  const memberId = PREVIEW_MEMBERS[member].id;
  if (!day) return { state, error: '아직 도착한 질문이 없어요.' };
  if (!canAnswerDiscovery(day, memberId)) {
    return { state, error: day.revealedAt ? '이미 공개된 질문이에요.' : '이미 봉인한 질문이에요.' };
  }
  const answer = buildDiscoveryAnswer(memberId, draft, new Date(simulatedNow(state)).toISOString());
  return {
    state: {
      ...state,
      days: { ...state.days, [dateKey]: { ...day, answers: { ...day.answers, [memberId]: answer } } },
    },
  };
}

export function getLatestDiary(state: PreviewState): PreviewDiary | null {
  return state.diaries.length > 0 ? state.diaries[state.diaries.length - 1] : null;
}

/** 일기 전송 (교환일기 턴 규칙: 마지막 일기를 쓴 사람은 연속으로 쓸 수 없다). 발견 답변은 공개되지 않는다. */
export function sendDiary(
  state: PreviewState,
  author: MemberKey,
  part: { title: string; content: string; photos?: string[]; waxColor?: string; mission?: MissionData }
): { state: PreviewState; diary?: PreviewDiary; error?: string } {
  const latest = getLatestDiary(state);
  if (latest && latest.authorId === PREVIEW_MEMBERS[author].id) {
    const other = PREVIEW_MEMBERS[otherMember(author)].name;
    return { state, error: `지금은 ${other} 님이 답장을 쓸 차례예요. (교환일기 턴 규칙)` };
  }
  const now = simulatedNow(state);
  const diary = makeDiary(author, now, { ...part, mission: part.mission ?? makeMission() }, false);
  return { state: { ...state, diaries: [...state.diaries, diary] }, diary };
}

export function markMissionPassed(state: PreviewState, diaryId: string, submissionText: string): PreviewState {
  return {
    ...state,
    diaries: state.diaries.map((d) =>
      d.diaryId === diaryId
        ? {
            ...d,
            mission: {
              ...d.mission,
              isPassed: true,
              submission: { text: submissionText, submittedAt: new Date(simulatedNow(state)).toISOString() },
            },
          }
        : d
    ),
  };
}

/**
 * 수신자가 실링 왁스를 개봉: 일기 개봉 + 연결된 날짜의 두 답변 동시 공개
 * + 일기가 없어 봉인돼 있던 지난 날짜의 답변도 함께 공개 (운영 정책 2)
 */
export function unsealDiary(state: PreviewState, diaryId: string): { state: PreviewState; revealedDateKey: string | null; carryOver: string[] } {
  const target = state.diaries.find((d) => d.diaryId === diaryId);
  if (!target || target.isWaxBroken) return { state, revealedDateKey: null, carryOver: [] };
  const nowMs = simulatedNow(state);
  const openedAt = new Date(nowMs).toISOString();
  const diaries = state.diaries.map((d) => (d.diaryId === diaryId ? { ...d, isWaxBroken: true, openedAt } : d));
  const pending = diaries.filter((d) => !d.isWaxBroken).map((d) => d.discoveryDateKey);
  const sel = selectDaysToRevealOnDiaryOpen(Object.values(state.days), target, nowMs, pending);
  const days = { ...state.days };
  for (const key of [...(sel.linked ? [sel.linked] : []), ...sel.carryOver]) {
    days[key] = { ...days[key], revealedAt: openedAt, revealedByDiaryId: target.diaryId };
  }
  return { state: { ...state, diaries, days }, revealedDateKey: sel.linked, carryOver: sel.carryOver };
}

/* ------------------------------------------------------------------ */
/* 시뮬레이션 시계                                                        */
/* ------------------------------------------------------------------ */

export function setSimulatedTime(state: PreviewState, targetMs: number): PreviewState {
  return { ...state, clockOffsetMs: targetMs - Date.now() };
}

export function jumpToTodayAt(state: PreviewState, hour: number, minute: number): PreviewState {
  const todayKey = getKstDateKey(simulatedNow(state));
  const target = kstTimestamp(todayKey, hour, minute, 0);
  let next = setSimulatedTime(state, target);
  // 도착 시각 이전으로 되감으면, 아직 아무도 답하지 않은 오늘 질문은 '도착 전' 상태로 되돌린다.
  const today = next.days[todayKey];
  if (target < getDiscoveryArrivalMs(todayKey) && today && Object.keys(today.answers).length === 0 && !today.revealedAt) {
    const days = { ...next.days };
    delete days[todayKey];
    next = { ...next, days, usedQuestionIds: next.usedQuestionIds.filter((id) => id !== today.questionId) };
  }
  return next;
}

/** 다음 날 오전 8시(질문 도착 시각)로 이동 */
export function jumpToNextDay(state: PreviewState): PreviewState {
  const nextKey = addDaysToDateKey(getKstDateKey(simulatedNow(state)), 1);
  return setSimulatedTime(state, getDiscoveryArrivalMs(nextKey));
}

/**
 * [프리뷰 테스트] 서재 문답집 체험용 지난 기록 채우기.
 * 이미 기록이 있는 날짜는 건드리지 않으며(덮어쓰기 없음), 여러 번 눌러도 한 번만 추가된다.
 */
export function seedArchiveSamples(state: PreviewState): { state: PreviewState; added: number } {
  const todayKey = getKstDateKey(simulatedNow(state));
  const days = { ...state.days };
  const newDiaries: PreviewDiary[] = [];
  const used = new Set(state.usedQuestionIds);
  let added = 0;
  const toAnswer = (memberId: string, a: SampleAnswer, dateKey: string, hour: number) => {
    if (a === null) return null;
    const at = new Date(kstTimestamp(dateKey, hour, 20)).toISOString();
    if (a === 'SKIP') return buildDiscoveryAnswer(memberId, null, at);
    const photos = Array.from({ length: a.photos ?? 0 }, (_, i) => ({
      src: buildSamplePhoto(`${dateKey}-${memberId}-${i}`),
      source: 'GALLERY' as const,
    }));
    return buildDiscoveryAnswer(memberId, { text: a.text, photos, link: a.link ?? null }, at);
  };
  for (const sample of ARCHIVE_SAMPLE_DAYS) {
    const dateKey = addDaysToDateKey(todayKey, -sample.daysAgo);
    const q = getDiscoveryQuestion(sample.questionId);
    if (!q || days[dateKey]) continue;
    const answers: DiscoveryDayRecord['answers'] = {};
    const a = toAnswer(PREVIEW_MEMBERS.A.id, sample.A, dateKey, 12);
    const b = toAnswer(PREVIEW_MEMBERS.B.id, sample.B, dateKey, 19);
    if (a) answers[PREVIEW_MEMBERS.A.id] = a;
    if (b) answers[PREVIEW_MEMBERS.B.id] = b;
    let diary: PreviewDiary | null = null;
    if (sample.diaryBy) {
      diary = makeDiary(
        sample.diaryBy,
        kstTimestamp(dateKey, 21, 40),
        { title: sample.diaryTitle ?? '지난 편지', content: sample.diaryContent ?? '' },
        sample.revealed
      );
      newDiaries.push(diary);
    }
    const arrived = new Date(getDiscoveryArrivalMs(dateKey)).toISOString();
    days[dateKey] = {
      dateKey,
      questionId: q.id,
      questionSnapshot: snapshotQuestion(q),
      deliveredAt: arrived,
      answers,
      revealedAt: sample.revealed && diary ? diary.openedAt ?? null : null,
      revealedByDiaryId: sample.revealed && diary ? diary.diaryId : null,
      questionOpenedAt: { [PREVIEW_MEMBERS.A.id]: arrived, [PREVIEW_MEMBERS.B.id]: arrived },
    };
    used.add(q.id);
    added += 1;
  }
  if (added === 0) return { state, added };
  const diaries = [...state.diaries, ...newDiaries].sort((x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt));
  return { state: { ...state, days, diaries, usedQuestionIds: [...used] }, added };
}

export function getQuestionForDay(day: DiscoveryDayRecord | null | undefined) {
  return day ? getDiscoveryQuestion(day.questionId) : null;
}

export { DAY_MS };
