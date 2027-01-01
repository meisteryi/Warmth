/** 격자(기상청 지역) 하나의 눈 기록. 같은 격자를 쓰는 모든 커플이 함께 쓴다 (순수 함수) */
import { dayMap, kstDay, kstDayStart, spansOfDay, type SnowDay } from '../snowTimeline';
import { forecastBase, observationBase, kstStamp, stampMs, type Observed } from './kma';

export interface GridDoc {
  nx: number; ny: number;
  /** 날짜별 기록. f: 예보가 바뀐 시각과 결과, o: 실제 눈이 처음 확인된 시각 */
  days: Record<string, { f?: { at: number; snow: boolean }[]; o?: number }>;
  /** 마지막으로 반영한 단기예보 발표 · 실황 시각 (YYYYMMDDHH) */
  fBase?: string; oBase?: string;
  /** 눈날림이 관측된 마지막 시각 */
  flurry?: string | null;
  checkedAt?: number;
  leaseUntil?: number;
  fails?: number;
  retryAt?: number;
}
export const KEEP_DAYS = 21;
const dash = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export const gridDays = (g: GridDoc | null | undefined): SnowDay[] =>
  Object.entries(g?.days ?? {}).map(([date, d]) => ({ date, forecast: d.f ?? [], ...(d.o ? { observedAt: d.o } : {}) }));

/** 오늘이 이미 '눈 오는 날'로 확정됐는가 → 그렇다면 실황을 더 볼 필요가 없다 */
export const isSettledToday = (g: GridDoc, now: number) =>
  spansOfDay(kstDay(now), dayMap(gridDays(g))).some((s) => s.kind === 'day' && s.from <= now);

/** 지금 새로 받아야 할 자료 */
export function dueWork(g: GridDoc, now: number): { forecast: string | null; observe: string[] } {
  const f = forecastBase(now);
  const o = observationBase(now);
  const observe: string[] = [];
  if (!isSettledToday(g, now) && (g.oBase ?? '') < o) {
    // 놓친 시각은 오늘 것만, 최대 6시간까지 되짚는다
    const first = Math.max(kstDayStart(kstDay(now)), g.oBase ? stampMs(g.oBase) + 3600000 : 0, stampMs(o) - 5 * 3600000);
    for (let t = first; t <= stampMs(o); t += 3600000) observe.push(kstStamp(t));
  }
  return { forecast: (g.fBase ?? '') < f ? f : null, observe };
}

export function applyForecast(g: GridDoc, issued: string, verdict: Record<string, boolean>, now: number): GridDoc {
  if ((g.fBase ?? '') >= issued) return g; // 더 오래된 발표가 늦게 도착해도 되돌리지 않는다
  const days = { ...g.days };
  for (const [d, snow] of Object.entries(verdict)) {
    const k = dash(d);
    const log = days[k]?.f ?? [];
    const last = log[log.length - 1]?.snow ?? false;
    if (last !== snow) days[k] = { ...days[k], f: [...log, { at: now, snow }].slice(-12) };
  }
  return { ...g, days, fBase: issued };
}

export function applyObservation(g: GridDoc, hour: string, seen: Observed, now: number): GridDoc {
  if ((g.oBase ?? '') >= hour) return g;
  const next: GridDoc = { ...g, oBase: hour };
  if (seen === null) return next;
  const steady = seen === 'flurry' && g.flurry === kstStamp(stampMs(hour) - 3600000);
  next.flurry = seen === 'flurry' ? hour : null;
  const k = dash(hour);
  // 지난 날짜의 강설을 뒤늦게 만들어 내지 않는다
  if ((seen === 'snow' || steady) && !g.days[k]?.o && kstStamp(now).slice(0, 8) === hour.slice(0, 8))
    next.days = { ...g.days, [k]: { ...g.days[k], o: now } };
  return next;
}

export function prune(g: GridDoc, now: number): GridDoc {
  const min = dash(kstStamp(now - KEEP_DAYS * 86400000));
  return { ...g, days: Object.fromEntries(Object.entries(g.days).filter(([d]) => d >= min)) };
}
