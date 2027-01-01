/** [테스트 전용] 예보 상황별 가상 날씨 기록 (test-winter-timeline.mjs) */
import type { Script } from '@/features/winter/motion/homeScene';
import { dayOfDate, HOUR, kstDay, kstDayStart, kstHour, snowAt, type SnowDay } from '@/features/winter/snowTimeline';

const at = (d: number, h = 0) => kstDayStart(dayOfDate(`2027-01-${String(d).padStart(2, '0')}`)) + h * HOUR;
const date = (d: number) => `2027-01-${String(d).padStart(2, '0')}`;
/** 이틀 전 저녁 발표에서 이미 확인된 예보 */
const known = (d: number): SnowDay => ({ date: date(d), forecast: [{ at: at(d - 2, 17.5), snow: true }] });

export interface Scenario { id: string; label: string; note: string; days: SnowDay[]; from: number; to: number }
export const SCENARIOS: Scenario[] = [
  { id: 'basic', label: '하루 눈', note: '6일 눈 예보. 5일 0시부터 내리고 7일 0시부터 녹습니다.', days: [known(6)], from: at(5), to: at(8) },
  { id: 'series', label: '사흘 연속', note: '6·7·8일 눈 예보. 18px까지 쌓인 뒤 그대로 유지하고 9일부터 녹습니다.', days: [known(6), known(7), known(8)], from: at(5), to: at(10) },
  { id: 'gap', label: '하루 건너 눈', note: '6일과 8일 눈 예보. 7일은 8일의 전날이라 끊기지 않고 이어집니다.', days: [known(6), known(8)], from: at(5), to: at(10) },
  { id: 'late', label: '당일 오후 추가', note: '6일 15시에 당일 눈 예보 확인. 0px에서 시작해 시간당 1.5px씩 쌓입니다.', days: [{ date: date(6), forecast: [{ at: at(6, 15), snow: true }] }], from: at(6, 9), to: at(8) },
  { id: 'observed', label: '예보 없이 관측', note: '예보는 없었지만 6일 10시에 실제 눈 관측. 그날 밤까지 내립니다.', days: [{ date: date(6), forecast: [], observedAt: at(6, 10) }], from: at(6, 6), to: at(8) },
  { id: 'cancel', label: '예보 취소', note: '5일 14시에 6일 눈 예보가 사라짐. 5일 밤까지는 내리고 6일 0시부터 녹습니다.', days: [{ date: date(6), forecast: [{ at: at(4, 17.5), snow: true }, { at: at(5, 14), snow: false }] }], from: at(5), to: at(7) },
  { id: 'resnow', label: '녹다가 다시 눈', note: '7일 12시, 녹는 중에 8일 눈 예보 확인. 남은 눈 위에 이어서 쌓입니다.', days: [known(6), { date: date(8), forecast: [{ at: at(7, 12), snow: true }] }], from: at(5), to: at(10) },
];

const HOURS_PER_SEC = 5;
export const scenarioTime = (s: Scenario, t: number) => Math.min(s.to, s.from + t * HOURS_PER_SEC * HOUR);
const scripts = new Map<string, Script>();
export function scenarioScript(s: Scenario): Script {
  let r = scripts.get(s.id);
  if (!r) scripts.set(s.id, (r = { duration: (s.to - s.from) / HOUR / HOURS_PER_SEC, hold: true, at: (t) => snowAt(s.days, scenarioTime(s, t)) }));
  return r;
}
export function scenarioLabel(s: Scenario, t: number): string {
  const ms = scenarioTime(s, t);
  const now = snowAt(s.days, ms);
  const what = now.kind === 'day' ? '눈 오는 날' : now.kind === 'eve' ? '눈 오기 전날' : now.depth > 0 ? '녹는 중' : '눈 없음';
  return `${new Date(kstDay(ms) * 24 * HOUR).getUTCDate()}일 ${String(Math.floor(kstHour(ms))).padStart(2, '0')}시 · ${what}`;
}
