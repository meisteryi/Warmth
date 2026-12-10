/**
 * 감사일기 주간 일정 (모든 기준은 한국 시간)
 * - 주: 월요일 00:00 ~ 일요일 24:00
 * - 도착: 그 주 일요일 08:00
 */
import { addDaysToDateKey, getKstDateKey, getKstParts, kstTimestamp } from '../daily-discovery/schedule';

export const GRATITUDE_ARRIVAL_HOUR_KST = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 날짜의 요일 (0=일 ~ 6=토) */
function weekdayOf(dateKey: string): number {
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay();
}

/** 날짜가 속한 주의 월요일 */
export function getWeekKeyForDate(dateKey: string): string {
  const wd = weekdayOf(dateKey);
  return addDaysToDateKey(dateKey, wd === 0 ? -6 : 1 - wd);
}

export function getWeekSundayKey(weekKey: string): string {
  return addDaysToDateKey(weekKey, 6);
}

/** 감사 노트 도착 시각 = 그 주 일요일 08:00 KST */
export function getGratitudeArrivalMs(weekKey: string): number {
  return kstTimestamp(getWeekSundayKey(weekKey), GRATITUDE_ARRIVAL_HOUR_KST);
}

/** 지금까지 도착한 가장 최근 주 (일요일 08:00 이전이면 지난주) */
export function getLatestArrivedWeekKey(ms: number): string {
  const thisWeek = getWeekKeyForDate(getKstDateKey(ms));
  return ms >= getGratitudeArrivalMs(thisWeek) ? thisWeek : addDaysToDateKey(thisWeek, -7);
}

/** 다음 감사 노트 도착 시각 */
export function getNextGratitudeArrivalMs(ms: number): number {
  return getGratitudeArrivalMs(addDaysToDateKey(getLatestArrivedWeekKey(ms), 7));
}

export function isGratitudeArrived(weekKey: string, ms: number): boolean {
  return ms >= getGratitudeArrivalMs(weekKey);
}

/** 지금 이 순간이 '이번 주 노트가 막 도착한 일요일'인지 (홈 카드 문구용) */
export function isArrivalSunday(ms: number): boolean {
  const p = getKstParts(ms);
  const wd = weekdayOf(getKstDateKey(ms));
  return wd === 0 && p.hour >= GRATITUDE_ARRIVAL_HOUR_KST;
}

/** 다음 일요일 HH:MM (KST) — 테스트 패널 '일요일로 이동' */
export function getUpcomingSundayAt(ms: number, hour: number, minute = 0): number {
  const today = getKstDateKey(ms);
  const wd = weekdayOf(today);
  const sunday = addDaysToDateKey(today, wd === 0 ? 0 : 7 - wd);
  const target = kstTimestamp(sunday, hour, minute);
  return target > ms ? target : target + 7 * DAY_MS;
}

/** 월의 몇째 주인지 (주의 일요일이 속한 달 기준) */
export function getWeekOfMonth(weekKey: string): { year: number; month: number; nth: number } {
  const sunday = getWeekSundayKey(weekKey);
  const [y, m, d] = sunday.split('-').map(Number);
  return { year: y, month: m, nth: Math.floor((d - 1) / 7) + 1 };
}

/** 주를 분류하는 달 (서재 월별 조회): 일요일 기준 'YYYY-MM' */
export function getWeekMonthKey(weekKey: string): string {
  return getWeekSundayKey(weekKey).slice(0, 7);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** '12월 둘째 주' / 'Dec, week 2' */
export function formatWeekTitle(weekKey: string, lang: 'ko' | 'en' = 'ko'): string {
  const { month, nth } = getWeekOfMonth(weekKey);
  if (lang === 'en') {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${names[month - 1]}, week ${nth}`;
  }
  const ord = ['첫째', '둘째', '셋째', '넷째', '다섯째'][nth - 1] ?? `${nth}번째`;
  return `${month}월 ${ord} 주`;
}

/** '12.7 – 12.13' */
export function formatWeekRange(weekKey: string): string {
  const [, m1, d1] = weekKey.split('-').map(Number);
  const [, m2, d2] = getWeekSundayKey(weekKey).split('-').map(Number);
  return `${m1}.${d1} – ${m2}.${d2}`;
}

/** 검색용 날짜 문자열들 (예: '2026-12-07', '12.7', '12월 7일', '12월 둘째 주') */
export function getWeekDateSearchText(weekKey: string): string {
  const parts: string[] = [weekKey, getWeekSundayKey(weekKey), formatWeekTitle(weekKey), formatWeekRange(weekKey)];
  for (let i = 0; i < 7; i++) {
    const k = addDaysToDateKey(weekKey, i);
    const [y, m, d] = k.split('-').map(Number);
    parts.push(`${m}.${d}`, `${m}월 ${d}일`, `${y}.${pad(m)}.${pad(d)}`);
  }
  return parts.join(' ');
}
