import type { DiscoveryCategory, DiscoveryQuestion } from './types';
import { DISCOVERY_QUESTION_BANK, DISCOVERY_ROTATION } from './questions';

/**
 * 오늘의 질문 시간 규칙 (모두 KST 기준, 기기 시간대와 무관)
 *
 * - 날짜 D의 질문은 D 08:00 KST에 도착하고, D+1 08:00 KST 직전까지가 D의 "발견 주기"다.
 * - 일기는 기존 일기 주기(매일 04:00 KST 리셋)의 날짜 D에 연결된다. (운영 정책 1)
 *   04:00~08:00 사이에 쓴 일기도 같은 날 D의 질문(08:00 도착)과 연결되며, 다음 날 개봉하더라도 원래 날짜의 질문/답변과 연결된다.
 */

export const DISCOVERY_ARRIVAL_HOUR_KST = 8;
/** 기존 교환일기 하루 주기 리셋 시각 (KST) */
export const DIARY_RESET_HOUR_KST = 4;
/** 질문을 모두 소진한 뒤 새 순환에서 다시 내지 않을 최근 질문 수 (운영 정책 4) */
export const RECENT_REPEAT_GUARD = 30;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ARRIVAL_OFFSET_MS = DISCOVERY_ARRIVAL_HOUR_KST * 60 * 60 * 1000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const pad = (n: number) => String(n).padStart(2, '0');

export interface KstParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: string;
}

export function getKstParts(ms: number): KstParts {
  const d = new Date(ms + KST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: WEEKDAYS[d.getUTCDay()],
  };
}

/** KST 달력 날짜 키 'YYYY-MM-DD' */
export function getKstDateKey(ms: number): string {
  const p = getKstParts(ms);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** KST 날짜 + 시각을 epoch ms로 변환 */
export function kstTimestamp(dateKey: string, hour = 0, minute = 0, second = 0): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hour, minute, second) - KST_OFFSET_MS;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  return getKstDateKey(kstTimestamp(dateKey, 12) + days * DAY_MS);
}

/** 해당 시각이 속한 발견 주기 키 (오전 8시 이전이면 전날 주기) */
export function getDiscoveryCycleKey(ms: number): string {
  return getKstDateKey(ms - ARRIVAL_OFFSET_MS);
}

/** 일기가 연결되는 질문 날짜: 기존 일기 주기(04:00 KST 리셋) 기준 날짜 */
export function getDiaryDiscoveryKey(ms: number): string {
  return getKstDateKey(ms - DIARY_RESET_HOUR_KST * 60 * 60 * 1000);
}

/** 날짜 D의 질문 도착 시각 (D 08:00 KST) */
export function getDiscoveryArrivalMs(dateKey: string): number {
  return kstTimestamp(dateKey, DISCOVERY_ARRIVAL_HOUR_KST);
}

/** 오늘(KST 달력 기준) 질문이 도착했는지 */
export function isTodayDiscoveryArrived(ms: number): boolean {
  return ms >= getDiscoveryArrivalMs(getKstDateKey(ms));
}

export function formatDiscoveryDateLabel(dateKey: string): string {
  const p = getKstParts(kstTimestamp(dateKey, 12));
  return `${p.month}월 ${p.day}일 (${p.weekday})`;
}

export function formatKstClock(ms: number): string {
  const p = getKstParts(ms);
  return `${p.year}.${pad(p.month)}.${pad(p.day)} (${p.weekday}) ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** 다음 도착까지 남은 시간 'H시간 M분' */
export function formatTimeUntilArrival(ms: number): string {
  const todayKey = getKstDateKey(ms);
  let target = getDiscoveryArrivalMs(todayKey);
  if (ms >= target) target = getDiscoveryArrivalMs(addDaysToDateKey(todayKey, 1));
  const diffMin = Math.max(0, Math.ceil((target - ms) / 60000));
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h <= 0) return `${m}분`;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

function dayNumber(dateKey: string): number {
  return Math.floor(kstTimestamp(dateKey, 12) / DAY_MS);
}

/** 문자열 해시 (FNV-1a) — 커플마다 질문 순서를 다르게 하되 두 사람에게는 동일하게 */
function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface QuestionPickOptions {
  /** 두 사람 모두 성인이며 성인 질문에 동의했는지 */
  adultAllowed: boolean;
  /** 이미 출제된 질문 id (출제 순서대로, 중복 출제 방지) */
  usedQuestionIds: string[];
  /** 커플(방) 고유 시드 */
  coupleSeed: string;
  /** 특정 카테고리 강제 (운영에서는 사용하지 않음, 프리뷰 테스트용) */
  forcedCategory?: DiscoveryCategory | null;
  bank?: DiscoveryQuestion[];
}

export function getRotationCategory(dateKey: string): DiscoveryCategory {
  const n = DISCOVERY_ROTATION.length;
  const idx = ((dayNumber(dateKey) % n) + n) % n;
  return DISCOVERY_ROTATION[idx];
}

/**
 * 날짜별 질문 선정 (결정적): 같은 입력이면 항상 같은 질문 → 두 사람에게 동일한 questionId 보장
 * 운영에서는 도착 시점(08:00 KST)에 커플 단위로 한 번만 선정해 저장하고, 이후에는 저장된 질문을 그대로 쓴다.
 * (앱을 다시 실행해도 질문이 바뀌지 않는다)
 *
 * - 카테고리: 20일 순환표(70:50:50:30, 같은 카테고리 연속 없음)
 * - 성인 전용 질문: adultAllowed일 때만 후보. 직전 연애 질문이 성인 질문이었다면 이번에는 일반 연애 질문 우선
 * - 이미 출제된 질문은 후보가 남아 있는 한 다시 내지 않는다
 */
export function pickQuestionForDate(dateKey: string, opts: QuestionPickOptions): DiscoveryQuestion {
  const allowed = (opts.bank ?? DISCOVERY_QUESTION_BANK).filter((q) => opts.adultAllowed || !q.isAdult);
  const category = opts.forcedCategory ?? getRotationCategory(dateKey);
  const used = new Set(opts.usedQuestionIds);
  const byId = new Map(allowed.map((q) => [q.id, q]));

  let pool = allowed.filter((q) => q.category === category && !used.has(q.id));
  // 카테고리 질문을 모두 소진하면 새 순환을 시작하되, 최근 출제한 질문(RECENT_REPEAT_GUARD개)은 피한다 (운영 정책 4)
  if (pool.length === 0) {
    const recent = new Set(opts.usedQuestionIds.slice(-RECENT_REPEAT_GUARD));
    pool = allowed.filter((q) => q.category === category && !recent.has(q.id));
  }
  if (pool.length === 0) pool = allowed.filter((q) => q.category === category);
  if (pool.length === 0) pool = allowed.filter((q) => !used.has(q.id));
  if (pool.length === 0) pool = allowed;

  // 성인 질문 과다 출제 방지: 직전에 출제된 연애 질문이 성인 질문이면 이번에는 일반 질문 우선
  if (category === 'ROMANCE' && opts.adultAllowed) {
    const lastRomance = [...opts.usedQuestionIds].reverse().map((id) => byId.get(id)).find((q) => q?.category === 'ROMANCE');
    if (lastRomance?.isAdult) {
      const general = pool.filter((q) => !q.isAdult);
      if (general.length > 0) pool = general;
    }
  }

  const index = hashString(`${opts.coupleSeed}:${dateKey}`) % pool.length;
  return pool[index];
}
