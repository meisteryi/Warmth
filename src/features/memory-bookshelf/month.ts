import { getKstDateKey } from '@/features/daily-discovery/schedule';
import { getWeekSundayKey } from '@/features/weekly-gratitude/schedule';
import type { MonthKey } from './types';

/** KST 기준 'YYYY-MM' */
export function getKstMonthKey(ms: number): MonthKey {
  return getKstDateKey(ms).slice(0, 7);
}

export const monthKeyOfDateKey = (dateKey: string): MonthKey => dateKey.slice(0, 7);

/** 교환일기: 기존 기록 날짜(createdAt)를 KST 날짜로 */
export function monthKeyOfIso(iso: string): MonthKey {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? getKstMonthKey(ms) : iso.slice(0, 7);
}

export function dateKeyOfIso(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? getKstDateKey(ms) : iso.slice(0, 10);
}

/** 감사일기: 월 경계를 걸치는 주는 해당 주 일요일 날짜의 월로 */
export function monthKeyOfGratitudeWeek(weekKey: string): MonthKey {
  return getWeekSundayKey(weekKey).slice(0, 7);
}

export function parseMonthKey(k: MonthKey): { year: number; month: number } {
  return { year: Number(k.slice(0, 4)), month: Number(k.slice(5, 7)) };
}

export function monthIndex(k: MonthKey): number {
  const { year, month } = parseMonthKey(k);
  return year * 12 + (month - 1);
}

export function monthKeyFromIndex(i: number): MonthKey {
  const y = Math.floor(i / 12);
  const m = (i % 12) + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
}

export const addMonths = (k: MonthKey, n: number): MonthKey => monthKeyFromIndex(monthIndex(k) + n);

/** 해당 월이 시작되는 시각 (KST 1일 00:00) */
export function kstMonthStartMs(k: MonthKey): number {
  const { year, month } = parseMonthKey(k);
  return Date.UTC(year, month - 1, 1, 0, 0, 0) - 9 * 3600 * 1000;
}

/** 가상 시계를 '다음 달 1일 00:00 + offset'으로 옮길 때 사용 */
export function nextMonthStartMs(ms: number): number {
  return kstMonthStartMs(addMonths(getKstMonthKey(ms), 1));
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const romanMonth = (m: number) => ROMAN[(m - 1 + 12) % 12];
