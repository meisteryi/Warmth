/**
 * 오늘의 질문 — 매일 08:00(KST) 웹 푸시 발송 작업 (서버 전용)
 *
 * - 질문 출제는 앱을 연 첫 기기가 트랜잭션으로 처리한다(지연 출제). 이 작업은 "도착 알림"만 보낸다.
 * - cron-job.org(주) + Vercel Cron(백업)이 같은 날 여러 번 호출해도 방마다 하루 1회만 발송한다
 *   (rooms.dailyQuestion.pushSentDateKey 를 트랜잭션으로 선점).
 * - 알림 끔(questionPrefs.notify === false), 구독 없음, 14일 이상 미접속 커플은 보내지 않는다. (운영 정책 6)
 * - 알림 문구에는 질문 내용을 넣지 않는다 (잠금화면 노출 방지).
 *
 * firebase-admin 의존성을 직접 import 하지 않고 Firestore 인스턴스를 주입받는다 → 에뮬레이터 테스트 가능.
 */
import { getKstDateKey, isTodayDiscoveryArrived } from '../schedule';
import { getGratitudeArrivalMs, getWeekKeyForDate } from '../../weekly-gratitude/schedule';

export const INACTIVE_PUSH_CUTOFF_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

// firebase-admin Firestore 에서 사용하는 최소 인터페이스
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface AdminFirestoreLike {
  collection(path: string): any;
  runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface PushMessage {
  title: string;
  body: string;
  tag: string;
  url: string;
}

export type PushSender = (subscription: Record<string, unknown>, message: PushMessage) => Promise<'sent' | 'expired' | 'failed'>;

export interface PushJobResult {
  dateKey: string;
  skipped?: 'before-arrival';
  rooms: number;
  claimed: number;
  sent: number;
  expired: number;
  failed: number;
  skippedRooms: { already: number; inactive: number; noRecipients: number };
  /** 감사일기(일요일 08:00) 알림을 선점한 방 수 */
  gratitudeClaimed: number;
}

interface MemberInfoLike {
  nickname?: string;
  pushSubscription?: string | Record<string, unknown> | null;
  questionPrefs?: { notify?: boolean; language?: 'ko' | 'en' };
  gratitudePrefs?: { notify?: boolean };
  lastActiveAt?: string;
}

interface RoomLike {
  status?: string;
  members?: string[];
  memberInfo?: Record<string, MemberInfoLike>;
  updatedAt?: unknown;
  matchedAt?: string;
  dailyQuestion?: { pushSentDateKey?: string | null };
  gratitude?: { pushSentWeekKey?: string | null };
}

const MESSAGES: Record<'ko' | 'en', Omit<PushMessage, 'tag' | 'url'>> = {
  ko: { title: '온기 · 오늘의 질문', body: '새로운 질문이 도착했어요. 오늘의 답을 봉인해 보세요.' },
  en: { title: 'Warmth · Question of the day', body: "Today's question has arrived. Seal your answer." },
};

export function buildDailyQuestionPush(dateKey: string, lang: 'ko' | 'en' = 'ko'): PushMessage {
  return { ...MESSAGES[lang], tag: `daily-question-${dateKey}`, url: '/' };
}

const GRATITUDE_MESSAGES: Record<'ko' | 'en', Omit<PushMessage, 'tag' | 'url'>> = {
  ko: { title: '온기 · 감사 노트', body: '이번 주 감사 노트가 도착했어요. 한 주의 고마운 순간을 적어 보세요.' },
  en: { title: 'Warmth · Gratitude note', body: "This week's gratitude note has arrived." },
};
const SUNDAY_MESSAGES: Record<'ko' | 'en', Omit<PushMessage, 'tag' | 'url'>> = {
  ko: { title: '온기', body: '오늘의 질문과 이번 주 감사 노트가 도착했어요.' },
  en: { title: 'Warmth', body: "Today's question and this week's gratitude note have arrived." },
};

export function buildGratitudePush(weekKey: string, lang: 'ko' | 'en' = 'ko'): PushMessage {
  return { ...GRATITUDE_MESSAGES[lang], tag: `weekly-gratitude-${weekKey}`, url: '/' };
}

/** 일요일: 질문 · 감사 노트가 함께 도착하면 알림 하나로 */
export function buildSundayPush(dateKey: string, lang: 'ko' | 'en' = 'ko'): PushMessage {
  return { ...SUNDAY_MESSAGES[lang], tag: `warmth-sunday-${dateKey}`, url: '/' };
}

/** 오늘이 감사 노트 도착 일요일(08:00 이후)이면 그 주 키 */
export function dueGratitudeWeekKey(nowMs: number): string | null {
  const today = getKstDateKey(nowMs);
  const weekKey = getWeekKeyForDate(today);
  if (new Date(`${today}T00:00:00Z`).getUTCDay() !== 0) return null;
  return nowMs >= getGratitudeArrivalMs(weekKey) ? weekKey : null;
}

function toMs(value: unknown): number {
  if (!value) return NaN;
  if (typeof value === 'string') return Date.parse(value);
  if (typeof value === 'number') return value;
  if (typeof value === 'object') {
    const v = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    if (typeof v._seconds === 'number') return v._seconds * 1000;
  }
  return NaN;
}

/** 커플의 마지막 활동 시각 (멤버별 lastActiveAt 중 최신, 없으면 room.updatedAt / matchedAt) */
export function getRoomLastActiveMs(room: RoomLike): number {
  const times = Object.values(room.memberInfo ?? {})
    .map((m) => toMs(m?.lastActiveAt))
    .filter(Number.isFinite);
  if (times.length > 0) return Math.max(...times);
  const fallback = [toMs(room.updatedAt), toMs(room.matchedAt)].filter(Number.isFinite);
  return fallback.length > 0 ? Math.max(...fallback) : NaN;
}

export function isRoomInactiveForPush(room: RoomLike, nowMs: number): boolean {
  const last = getRoomLastActiveMs(room);
  // 활동 기록이 전혀 없으면 보수적으로 보내지 않는다
  if (!Number.isFinite(last)) return true;
  return nowMs - last > INACTIVE_PUSH_CUTOFF_DAYS * DAY_MS;
}

function parseSubscription(raw: MemberInfoLike['pushSubscription']): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return obj && typeof obj === 'object' && typeof (obj as { endpoint?: unknown }).endpoint === 'string' ? obj : null;
  } catch {
    return null;
  }
}

export interface PushRecipient {
  uid: string;
  subscription: Record<string, unknown>;
  lang: 'ko' | 'en';
  /** 오늘의 질문 알림을 받는지 */
  question: boolean;
  /** 감사일기 알림을 받는지 */
  gratitude: boolean;
}

export function listPushRecipients(room: RoomLike): PushRecipient[] {
  const out: PushRecipient[] = [];
  for (const uid of room.members ?? []) {
    const info = room.memberInfo?.[uid];
    if (!info) continue;
    const question = info.questionPrefs?.notify !== false;
    const gratitude = info.gratitudePrefs?.notify !== false;
    if (!question && !gratitude) continue;
    const subscription = parseSubscription(info.pushSubscription);
    if (!subscription) continue;
    out.push({ uid, subscription, lang: info.questionPrefs?.language === 'en' ? 'en' : 'ko', question, gratitude });
  }
  return out;
}

export async function runDailyQuestionPushJob(opts: {
  db: AdminFirestoreLike;
  nowMs: number;
  send: PushSender;
  /** 특정 방만 처리 (테스트용) */
  onlyRoomCodes?: string[];
  /** 오늘의 질문 알림 (기본 켜짐) */
  daily?: boolean;
  /** 감사일기 일요일 알림 (기본 꺼짐 — 라우트가 기능 스위치에 따라 켠다) */
  gratitude?: boolean;
}): Promise<PushJobResult> {
  const { db, nowMs, send } = opts;
  const dateKey = getKstDateKey(nowMs);
  const result: PushJobResult = {
    dateKey,
    rooms: 0,
    claimed: 0,
    sent: 0,
    expired: 0,
    failed: 0,
    skippedRooms: { already: 0, inactive: 0, noRecipients: 0 },
    gratitudeClaimed: 0,
  };
  const dailyOn = opts.daily !== false && isTodayDiscoveryArrived(nowMs);
  const gWeek = opts.gratitude ? dueGratitudeWeekKey(nowMs) : null;
  if (!dailyOn && !gWeek) return { ...result, skipped: 'before-arrival' };

  const snap = await db.collection('rooms').where('status', '==', 'MATCHED').get();
  for (const roomDoc of snap.docs as { id: string; ref: unknown; data: () => RoomLike }[]) {
    if (opts.onlyRoomCodes && !opts.onlyRoomCodes.includes(roomDoc.id)) continue;
    result.rooms += 1;
    const room = roomDoc.data();
    const needDaily = dailyOn && room.dailyQuestion?.pushSentDateKey !== dateKey;
    const needGratitude = Boolean(gWeek) && room.gratitude?.pushSentWeekKey !== gWeek;
    if (!needDaily && !needGratitude) {
      result.skippedRooms.already += 1;
      continue;
    }
    if (isRoomInactiveForPush(room, nowMs)) {
      result.skippedRooms.inactive += 1;
      continue;
    }
    const recipients = listPushRecipients(room).filter((r) => (needDaily && r.question) || (needGratitude && r.gratitude));
    if (recipients.length === 0) {
      result.skippedRooms.noRecipients += 1;
      continue;
    }

    // 발송 선점 (동시에 여러 스케줄러가 호출돼도 각 알림은 한 번만)
    const claim = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(roomDoc.ref);
      const data = (fresh.data() ?? {}) as RoomLike;
      const d = needDaily && data.dailyQuestion?.pushSentDateKey !== dateKey;
      const g = needGratitude && data.gratitude?.pushSentWeekKey !== gWeek;
      const patch: Record<string, string> = {};
      const at = new Date(nowMs).toISOString();
      if (d) Object.assign(patch, { 'dailyQuestion.pushSentDateKey': dateKey, 'dailyQuestion.pushSentAt': at });
      if (g) Object.assign(patch, { 'gratitude.pushSentWeekKey': gWeek as string, 'gratitude.pushSentAt': at });
      if (d || g) tx.update(roomDoc.ref, patch);
      return { daily: d, gratitude: g };
    });
    if (!claim.daily && !claim.gratitude) {
      result.skippedRooms.already += 1;
      continue;
    }
    if (claim.daily) result.claimed += 1;
    if (claim.gratitude) result.gratitudeClaimed += 1;

    for (const r of recipients) {
      const wantD = claim.daily && r.question;
      const wantG = claim.gratitude && r.gratitude;
      if (!wantD && !wantG) continue;
      const message = wantD && wantG ? buildSundayPush(dateKey, r.lang) : wantD ? buildDailyQuestionPush(dateKey, r.lang) : buildGratitudePush(gWeek as string, r.lang);
      const outcome = await send(r.subscription, message);
      if (outcome === 'sent') result.sent += 1;
      else if (outcome === 'expired') result.expired += 1;
      else result.failed += 1;
    }
  }
  return result;
}
