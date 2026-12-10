/**
 * 오늘의 질문 — Firestore 저장소 (운영)
 *
 * 저장 위치 (기존 rooms/{roomCode} 아래에 커플별로 완전히 분리)
 *   rooms/{roomCode}                                 dailyQuestion.{usedQuestionIds, lastAssignedDateKey, pushSentDateKey}
 *                                                    memberInfo.{uid}.questionPrefs / lastActiveAt
 *   rooms/{roomCode}/dailyQuestions/{dateKey}        하루치 질문 (질문 스냅샷·개봉 시각·답변 상태·공개 정보)
 *   rooms/{roomCode}/dailyQuestions/{dateKey}/answers/{uid}   각자의 답변 (텍스트·사진·링크 암호화 저장)
 *   rooms/{roomCode}/diaries/{diaryId}.discoveryDateKey        일기와 연결된 질문 날짜
 *
 * 설계 메모
 * - 답변 본문은 날짜 문서와 분리된 answers/{uid} 문서에 둔다. 날짜 문서에는 상태(SEALED/SKIPPED)만 있어
 *   상대방은 개봉 전 '완료 여부'만 알 수 있고, 앱은 공개(revealedAt) 이후에만 상대 답변 문서를 읽는다.
 *   (Firestore 규칙 수준의 접근 차단은 인증 도입(S2) 이후로 보류. 본문은 기존 방 키로 암호화한다.)
 * - 질문은 그날 처음 앱을 연 사람이 트랜잭션으로 한 번만 확정한다(결정적 선택 + 존재 시 재사용).
 *   푸시 스케줄러는 질문을 만들지 않고 알림만 보낸다.
 * - 원본 기록은 삭제·덮어쓰기하지 않는다. (성인 질문 동의 철회 시 '아무도 답하지 않은 오늘 질문'만 교체)
 *
 * 이 모듈은 Firestore 인스턴스·암호화 함수를 주입받아 동작하므로 에뮬레이터 통합 테스트에서 그대로 쓴다.
 */
import {
  collection,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type DocumentData,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  DiscoveryAnswer,
  DiscoveryAnswerDraft,
  DiscoveryAnswerStatus,
  DiscoveryDayRecord,
  DiscoveryQuestionSnapshot,
} from './types';
import {
  getDiaryDiscoveryKey,
  getDiscoveryArrivalMs,
  getDiscoveryCycleKey,
  getKstDateKey,
  pickQuestionForDate,
} from './schedule';
import {
  buildDiscoveryAnswer,
  canAnswerDiscovery,
  isFullyAnswered,
  selectDaysToRecover,
  selectDaysToRevealOnDiaryOpen,
  type OpenedDiaryMeta,
} from './rules';
import { snapshotQuestion } from './archive';
import { getDiscoveryQuestion } from './questions';

export const DAILY_QUESTION_SCHEMA_VERSION = 1;

/** rooms/{roomCode}/dailyQuestions/{dateKey} */
export interface DailyQuestionDoc {
  schemaVersion: number;
  dateKey: string;
  questionId: string;
  questionSnapshot: DiscoveryQuestionSnapshot;
  deliveredAt: string;
  answerStatus: Record<string, DiscoveryAnswerStatus>;
  answeredAt: Record<string, string>;
  questionOpenedAt: Record<string, string>;
  revealedAt: string | null;
  revealedByDiaryId: string | null;
  /** RECOVERED: 이미 개봉된 편지 기준으로 뒤늦게 공개한 경우 (복구) */
  revealedVia?: 'DIARY' | 'CARRY_OVER' | 'RECOVERED' | null;
}

/** rooms/{roomCode}/dailyQuestions/{dateKey}/answers/{uid} (본문 암호화) */
interface AnswerDoc {
  memberId: string;
  dateKey: string;
  status: DiscoveryAnswerStatus;
  text: string;
  photos: { src: string; source: 'CAMERA' | 'GALLERY' }[];
  link: string | null;
  sealedAt: string;
}

export interface QuestionPrefs {
  adultConsent?: boolean;
  adultConsentAt?: string | null;
  notify?: boolean;
  language?: 'ko' | 'en';
}

export interface CoupleMembers {
  myId: string;
  partnerId: string;
  myName: string;
  partnerName: string;
}

interface RoomLike {
  memberInfo?: Record<string, { nickname?: string; questionPrefs?: QuestionPrefs; lastActiveAt?: string } | undefined>;
  members?: string[];
  dailyQuestion?: { usedQuestionIds?: string[]; lastAssignedDateKey?: string; pushSentDateKey?: string };
}

/** 방 정보에서 나와 상대방의 멤버 ID를 찾는다 (기존 앱과 같은 규칙: uid 우선, 닉네임 보조) */
export function resolveCoupleMembers(room: RoomLike | null | undefined, myUid: string, myName: string): CoupleMembers | null {
  const info = room?.memberInfo ?? {};
  const entries = Object.entries(info).filter(([, v]) => Boolean(v));
  if (entries.length < 2) return null;
  const norm = (s?: string) => (s ?? '').trim().toLowerCase();
  const mine =
    entries.find(([uid]) => uid === myUid) ?? entries.find(([, v]) => Boolean(myName) && norm(v?.nickname) === norm(myName));
  if (!mine) return null;
  const partner = entries.find(([uid]) => uid !== mine[0]);
  if (!partner) return null;
  return { myId: mine[0], partnerId: partner[0], myName: mine[1]?.nickname ?? myName, partnerName: partner[1]?.nickname ?? '' };
}

export function isAdultQuestionAllowed(room: RoomLike | null | undefined, members: CoupleMembers): boolean {
  const info = room?.memberInfo ?? {};
  return Boolean(info[members.myId]?.questionPrefs?.adultConsent && info[members.partnerId]?.questionPrefs?.adultConsent);
}

/** 날짜 문서 + (가능한) 답변 본문 → 화면에서 쓰는 DiscoveryDayRecord */
export function toDayRecord(
  d: DailyQuestionDoc,
  members: CoupleMembers,
  loaded: { mine?: DiscoveryAnswer | null; partner?: DiscoveryAnswer | null } = {}
): DiscoveryDayRecord {
  const answers: Record<string, DiscoveryAnswer> = {};
  const placeholder = (memberId: string): DiscoveryAnswer | null => {
    const status = d.answerStatus?.[memberId];
    if (!status) return null;
    // 본문 없이 상태만 담는다 (상대 답변은 공개 전 본문을 절대 담지 않음)
    return { memberId, status, text: '', photos: [], link: null, sealedAt: d.answeredAt?.[memberId] ?? '' };
  };
  const mine = loaded.mine ?? placeholder(members.myId);
  const partner = d.revealedAt && loaded.partner ? loaded.partner : placeholder(members.partnerId);
  if (mine) answers[members.myId] = mine;
  if (partner) answers[members.partnerId] = partner;
  return {
    dateKey: d.dateKey,
    questionId: d.questionId,
    questionSnapshot: d.questionSnapshot,
    deliveredAt: d.deliveredAt,
    answers,
    revealedAt: d.revealedAt ?? null,
    revealedByDiaryId: d.revealedByDiaryId ?? null,
    questionOpenedAt: d.questionOpenedAt ?? {},
  };
}

export interface DailyQuestionStoreDeps {
  db: Firestore;
  roomCode: string;
  encrypt: (plain: string) => Promise<string>;
  decrypt: (cipher: string) => Promise<string>;
  now?: () => number;
}

export type DailyQuestionStore = ReturnType<typeof createDailyQuestionStore>;

export function createDailyQuestionStore({ db, roomCode, encrypt, decrypt, now = () => Date.now() }: DailyQuestionStoreDeps) {
  const roomRef = doc(db, 'rooms', roomCode);
  const daysCol = collection(db, 'rooms', roomCode, 'dailyQuestions');
  const dayRef = (dateKey: string) => doc(db, 'rooms', roomCode, 'dailyQuestions', dateKey);
  const answerRef = (dateKey: string, uid: string) => doc(db, 'rooms', roomCode, 'dailyQuestions', dateKey, 'answers', uid);
  const iso = () => new Date(now()).toISOString();

  const asDay = (data: DocumentData | undefined): DailyQuestionDoc | null => (data && data.questionId ? (data as DailyQuestionDoc) : null);

  function buildDayDoc(dateKey: string, room: RoomLike | null, members: CoupleMembers, excludeIds: string[] = []): DailyQuestionDoc {
    const used = room?.dailyQuestion?.usedQuestionIds ?? [];
    const q = pickQuestionForDate(dateKey, {
      adultAllowed: isAdultQuestionAllowed(room, members),
      usedQuestionIds: [...used, ...excludeIds],
      coupleSeed: roomCode,
    });
    return {
      schemaVersion: DAILY_QUESTION_SCHEMA_VERSION,
      dateKey,
      questionId: q.id,
      questionSnapshot: snapshotQuestion(q),
      deliveredAt: new Date(Math.max(now(), getDiscoveryArrivalMs(dateKey))).toISOString(),
      answerStatus: {},
      answeredAt: {},
      questionOpenedAt: {},
      revealedAt: null,
      revealedByDiaryId: null,
      revealedVia: null,
    };
  }

  /**
   * 오늘(08:00 KST 이후) 질문을 확정한다. 이미 있으면 그대로 반환 (두 기기가 동시에 호출해도 하나만 생성).
   * 08:00 이전이거나, 아무도 앱을 열지 않은 지난 날짜의 질문은 소급 생성하지 않는다. (운영 정책 6)
   */
  async function ensureTodayQuestion(members: CoupleMembers): Promise<DailyQuestionDoc | null> {
    const t = now();
    const key = getDiscoveryCycleKey(t);
    if (key !== getKstDateKey(t) || t < getDiscoveryArrivalMs(key)) {
      const snap = await getDoc(dayRef(key));
      return asDay(snap.data());
    }
    return runTransaction(db, async (tx) => {
      const existing = await tx.get(dayRef(key));
      const found = asDay(existing.data());
      if (found) return found;
      const roomSnap = await tx.get(roomRef);
      const room = (roomSnap.data() ?? null) as RoomLike | null;
      const day = buildDayDoc(key, room, members);
      const used = (room?.dailyQuestion?.usedQuestionIds ?? []).filter((id) => id !== day.questionId);
      tx.set(dayRef(key), { ...day, assignedAt: serverTimestamp() });
      tx.update(roomRef, new FieldPath('dailyQuestion', 'usedQuestionIds'), [...used, day.questionId], new FieldPath('dailyQuestion', 'lastAssignedDateKey'), key);
      return day;
    });
  }

  function subscribeDay(dateKey: string, cb: (d: DailyQuestionDoc | null) => void, onError?: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      dayRef(dateKey),
      (snap) => cb(asDay(snap.data())),
      (e) => onError?.(e)
    );
  }

  /** 모든 날짜 문서 (답변 본문 없음 — 책장 · 목록용으로 가볍다) */
  function subscribeDays(cb: (days: DailyQuestionDoc[]) => void, onError?: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      daysCol,
      (snap) => cb(snap.docs.map((s) => asDay(s.data())).filter((d): d is DailyQuestionDoc => Boolean(d))),
      (e) => onError?.(e)
    );
  }

  async function getDay(dateKey: string): Promise<DailyQuestionDoc | null> {
    return asDay((await getDoc(dayRef(dateKey))).data());
  }

  /** 질문 봉투 개봉 (사용자별, 최초 1회만 기록) */
  async function markOpened(dateKey: string, uid: string): Promise<void> {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(dayRef(dateKey));
      const d = asDay(snap.data());
      if (!d || d.questionOpenedAt?.[uid]) return;
      tx.update(dayRef(dateKey), new FieldPath('questionOpenedAt', uid), iso());
    });
  }

  async function decodeAnswer(data: DocumentData | undefined): Promise<DiscoveryAnswer | null> {
    if (!data) return null;
    const a = data as AnswerDoc;
    if (a.status === 'SKIPPED') return { memberId: a.memberId, status: 'SKIPPED', text: '', photos: [], link: null, sealedAt: a.sealedAt };
    const [text, link, photos] = await Promise.all([
      a.text ? decrypt(a.text) : Promise.resolve(''),
      a.link ? decrypt(a.link) : Promise.resolve(null),
      Promise.all((a.photos ?? []).map(async (p) => ({ src: await decrypt(p.src), source: p.source }))),
    ]);
    return { memberId: a.memberId, status: 'SEALED', text, photos, link, sealedAt: a.sealedAt };
  }

  async function loadAnswer(dateKey: string, uid: string): Promise<DiscoveryAnswer | null> {
    return decodeAnswer((await getDoc(answerRef(dateKey, uid))).data());
  }

  /**
   * 답변 봉인 / 건너뛰기 (draft=null). 공개 이후·이미 답한 경우는 거절한다.
   * 본문을 먼저 암호화한 뒤, 트랜잭션 안에서 상태를 다시 확인하고 저장한다.
   */
  async function submitAnswer(dateKey: string, uid: string, draft: DiscoveryAnswerDraft | null): Promise<{ ok: boolean; error?: string }> {
    const answer = buildDiscoveryAnswer(uid, draft, iso());
    const body: AnswerDoc = {
      memberId: uid,
      dateKey,
      status: answer.status,
      text: answer.text ? await encrypt(answer.text) : '',
      photos: await Promise.all(answer.photos.map(async (p) => ({ src: await encrypt(p.src), source: p.source }))),
      link: answer.link ? await encrypt(answer.link) : null,
      sealedAt: answer.sealedAt,
    };
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(dayRef(dateKey));
      const d = asDay(snap.data());
      if (!d) return { ok: false, error: '아직 도착한 질문이 없어요.' };
      if (d.revealedAt) return { ok: false, error: '이미 공개된 질문이에요.' };
      if (d.answerStatus?.[uid]) return { ok: false, error: '이미 봉인한 질문이에요.' };
      tx.set(answerRef(dateKey, uid), body);
      tx.update(
        dayRef(dateKey),
        new FieldPath('answerStatus', uid),
        answer.status,
        new FieldPath('answeredAt', uid),
        answer.sealedAt,
        // 답을 했다면 질문도 연 것으로 본다
        new FieldPath('questionOpenedAt', uid),
        d.questionOpenedAt?.[uid] ?? answer.sealedAt
      );
      return { ok: true };
    });
  }

  /**
   * 일기 개봉 시: 연결된 날짜 + 일기가 없어 봉인돼 있던 지난 날짜의 답변을 공개한다. (운영 정책 1·2)
   * 일기 작성/전송만으로는 호출하지 않는다.
   */
  async function revealForDiaryOpen(diary: { diaryId: string; discoveryDateKey?: string | null; createdAt?: string }, openedAtIso: string) {
    const openedMs = Date.parse(openedAtIso);
    const linkedKey = diary.discoveryDateKey ?? (diary.createdAt ? getDiaryDiscoveryKey(Date.parse(diary.createdAt)) : null);
    const [unrevealed, unopened] = await Promise.all([
      getDocs(query(daysCol, where('revealedAt', '==', null))),
      getDocs(query(collection(db, 'rooms', roomCode, 'diaries'), where('isWaxBroken', '==', false))),
    ]);
    const days: DiscoveryDayRecord[] = unrevealed.docs
      .map((s) => asDay(s.data()))
      .filter((d): d is DailyQuestionDoc => Boolean(d))
      .map((d) => ({
        dateKey: d.dateKey,
        questionId: d.questionId,
        deliveredAt: d.deliveredAt,
        revealedAt: null,
        revealedByDiaryId: null,
        answers: Object.fromEntries(
          Object.entries(d.answerStatus ?? {}).map(([uid, status]) => [uid, { memberId: uid, status, text: '', photos: [], link: null, sealedAt: '' }])
        ),
      }));
    const pending = unopened.docs
      .filter((s) => s.id !== diary.diaryId)
      .map((s) => {
        const v = s.data() as { discoveryDateKey?: string; createdAt?: string };
        return v.discoveryDateKey ?? (v.createdAt ? getDiaryDiscoveryKey(Date.parse(v.createdAt)) : '');
      })
      .filter(Boolean);
    const sel = selectDaysToRevealOnDiaryOpen(days, { diaryId: diary.diaryId, discoveryDateKey: linkedKey }, openedMs, pending);
    const targets: [string, 'DIARY' | 'CARRY_OVER'][] = [
      ...(sel.linked ? [[sel.linked, 'DIARY'] as [string, 'DIARY']] : []),
      ...sel.carryOver.map((k) => [k, 'CARRY_OVER'] as [string, 'CARRY_OVER']),
    ];
    const revealed: string[] = [];
    for (const [key, via] of targets) {
      const done = await runTransaction(db, async (tx) => {
        const snap = await tx.get(dayRef(key));
        const d = asDay(snap.data());
        if (!d || d.revealedAt) return false;
        tx.update(dayRef(key), { revealedAt: openedAtIso, revealedByDiaryId: diary.diaryId, revealedVia: via });
        return true;
      });
      if (done) revealed.push(key);
    }
    return { linked: sel.linked && revealed.includes(sel.linked) ? sel.linked : null, carryOver: sel.carryOver.filter((k) => revealed.includes(k)) };
  }

  /**
   * 복구: 두 사람이 모두 답했고 공개 근거가 되는 편지가 이미 개봉됐는데도 봉인돼 있는 날짜를 공개한다.
   * (편지를 연 순간에만 공개를 시도하던 구조라, 그때 조건이 맞지 않았거나 실패하면 다시 시도할 길이 없었다.)
   * - 두 사람 모두 답한 날만 대상이라 누구의 답변 기회도 빼앗지 않는다.
   * - 트랜잭션 안에서 다시 확인하고, 이미 공개된 날은 건드리지 않는다 (두 기기가 동시에 실행해도 한 번만).
   * - 읽기: 미공개 날짜 문서. 대상 후보가 있을 때만 편지 메타데이터를 읽는다. 본문은 읽지 않는다.
   */
  async function recoverReveals(nowIso: string = iso()): Promise<string[]> {
    const unrevealed = await getDocs(query(daysCol, where('revealedAt', '==', null)));
    const days: DiscoveryDayRecord[] = unrevealed.docs
      .map((s) => asDay(s.data()))
      .filter((d): d is DailyQuestionDoc => Boolean(d))
      .map((d) => ({
        dateKey: d.dateKey,
        questionId: d.questionId,
        deliveredAt: d.deliveredAt,
        revealedAt: null,
        revealedByDiaryId: null,
        answers: Object.fromEntries(
          Object.entries(d.answerStatus ?? {}).map(([uid, status]) => [
            uid,
            { memberId: uid, status, text: '', photos: [], link: null, sealedAt: d.answeredAt?.[uid] ?? '' },
          ])
        ),
      }))
      .filter((d) => isFullyAnswered(d));
    if (days.length === 0) return [];

    const diarySnaps = await getDocs(collection(db, 'rooms', roomCode, 'diaries'));
    const opened: OpenedDiaryMeta[] = [];
    const pending: string[] = [];
    for (const s of diarySnaps.docs) {
      const v = s.data() as { isWaxBroken?: boolean; openedAt?: string; discoveryDateKey?: string; createdAt?: string };
      const linkedKey = v.discoveryDateKey ?? (v.createdAt ? getDiaryDiscoveryKey(Date.parse(v.createdAt)) : null);
      if (v.isWaxBroken && v.openedAt) opened.push({ diaryId: s.id, linkedKey, openedAt: v.openedAt });
      else if (!v.isWaxBroken && linkedKey) pending.push(linkedKey);
    }
    const targets = selectDaysToRecover(days, opened, pending);
    const revealed: string[] = [];
    for (const t of targets) {
      const done = await runTransaction(db, async (tx) => {
        const snap = await tx.get(dayRef(t.dateKey));
        const d = asDay(snap.data());
        if (!d || d.revealedAt || Object.keys(d.answerStatus ?? {}).length < 2) return false;
        tx.update(dayRef(t.dateKey), { revealedAt: nowIso, revealedByDiaryId: t.diaryId, revealedVia: 'RECOVERED' });
        return true;
      });
      if (done) revealed.push(t.dateKey);
    }
    return revealed;
  }

  /** 하루치 기록을 화면용으로 (내 답변 + 공개된 경우 상대 답변 본문 포함) */
  async function hydrateDay(d: DailyQuestionDoc, members: CoupleMembers): Promise<DiscoveryDayRecord> {
    const [mine, partner] = await Promise.all([
      d.answerStatus?.[members.myId] ? loadAnswer(d.dateKey, members.myId) : Promise.resolve(null),
      d.revealedAt && d.answerStatus?.[members.partnerId] ? loadAnswer(d.dateKey, members.partnerId) : Promise.resolve(null),
    ]);
    return toDayRecord(d, members, { mine, partner });
  }

  /** 서재 문답집: 이 커플의 모든 기록 (삭제·덮어쓰기 없이 날짜별로 누적된 그대로) */
  async function loadAllDays(members: CoupleMembers): Promise<DiscoveryDayRecord[]> {
    const snaps = await getDocs(daysCol);
    const docs = snaps.docs.map((s) => asDay(s.data())).filter((d): d is DailyQuestionDoc => Boolean(d));
    return Promise.all(docs.map((d) => hydrateDay(d, members)));
  }

  async function setQuestionPrefs(uid: string, prefs: QuestionPrefs): Promise<void> {
    const pairs: unknown[] = [];
    if (prefs.adultConsent !== undefined) {
      pairs.push(new FieldPath('memberInfo', uid, 'questionPrefs', 'adultConsent'), prefs.adultConsent);
      pairs.push(new FieldPath('memberInfo', uid, 'questionPrefs', 'adultConsentAt'), prefs.adultConsent ? iso() : null);
    }
    if (prefs.notify !== undefined) pairs.push(new FieldPath('memberInfo', uid, 'questionPrefs', 'notify'), prefs.notify);
    if (pairs.length === 0) return;
    const [first, firstVal, ...rest] = pairs;
    await updateDoc(roomRef, first as FieldPath, firstVal, ...rest);
  }

  /**
   * 성인 질문 동의 철회 시: 오늘 질문이 성인 질문이고 아무도 답하지 않았다면 일반 질문으로 교체한다. (운영 정책 5)
   * 이미 답한 기록·지난 기록은 그대로 보존한다.
   */
  async function replaceAdultTodayIfUnanswered(members: CoupleMembers): Promise<boolean> {
    const key = getDiscoveryCycleKey(now());
    return runTransaction(db, async (tx) => {
      const snap = await tx.get(dayRef(key));
      const d = asDay(snap.data());
      if (!d || d.revealedAt) return false;
      const isAdult = d.questionSnapshot?.isAdult ?? getDiscoveryQuestion(d.questionId)?.isAdult ?? false;
      if (!isAdult || Object.keys(d.answerStatus ?? {}).length > 0) return false;
      const roomSnap = await tx.get(roomRef);
      const room = (roomSnap.data() ?? null) as RoomLike | null;
      if (isAdultQuestionAllowed(room, members)) return false;
      const next = buildDayDoc(key, room, members, [d.questionId]);
      tx.set(dayRef(key), { ...next, questionOpenedAt: d.questionOpenedAt ?? {}, assignedAt: serverTimestamp(), replacedQuestionId: d.questionId });
      const used = (room?.dailyQuestion?.usedQuestionIds ?? []).filter((id) => id !== next.questionId);
      tx.update(roomRef, new FieldPath('dailyQuestion', 'usedQuestionIds'), [...used, next.questionId]);
      return true;
    });
  }

  /** 마지막 이용 시각 (하루 1회 정도만 기록) — 장기 미접속 커플 푸시 중단 판단용 */
  async function touchActivity(uid: string, lastKnown?: string | null, language?: 'ko' | 'en', lastLanguage?: string | null): Promise<void> {
    const today = getKstDateKey(now());
    const sameDay = Boolean(lastKnown && getKstDateKey(Date.parse(lastKnown)) === today);
    const sameLang = !language || language === lastLanguage;
    if (sameDay && sameLang) return;
    const pairs: unknown[] = [];
    if (!sameDay) pairs.push(new FieldPath('memberInfo', uid, 'lastActiveAt'), iso());
    // 08:00 알림 문구 언어 (서버 푸시용)
    if (!sameLang) pairs.push(new FieldPath('memberInfo', uid, 'questionPrefs', 'language'), language);
    const [first, firstVal, ...rest] = pairs;
    await updateDoc(roomRef, first as FieldPath, firstVal, ...rest);
  }

  return {
    ensureTodayQuestion,
    subscribeDay,
    subscribeDays,
    getDay,
    markOpened,
    loadAnswer,
    submitAnswer,
    revealForDiaryOpen,
    recoverReveals,
    hydrateDay,
    loadAllDays,
    setQuestionPrefs,
    replaceAdultTodayIfUnanswered,
    touchActivity,
    canAnswer: canAnswerDiscovery,
  };
}
