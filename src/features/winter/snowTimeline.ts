/**
 * 날짜별 눈 판정 기록 → 지금의 적설 상태.
 * 저장된 적설량에 더하는 방식이 아니라 기록 전체를 처음부터 다시 계산하므로
 * 새로고침 · 동시 접속 · 장기간 미접속의 영향을 받지 않고 두 사람이 같은 눈을 본다.
 */
import { CATCH_UP_PER_HOUR, MAX_DEPTH, SNOW_PROFILE_VERSION } from './config';
import { depthAfterSnow, remainAfterMelt } from './snowCurve';

export interface SnowDay {
  /** 판정 대상 날짜 (한국 시간 YYYY-MM-DD) */
  date: string;
  /** 눈 예보 여부가 바뀐 기록. at 은 서버가 확인한 시각(ms) */
  forecast: { at: number; snow: boolean }[];
  /** 이 날짜에 실제 눈이 처음 관측된 시각(ms) */
  observedAt?: number;
}
export type DayKind = 'eve' | 'day';
export interface SnowNow {
  depth: number;
  /** 융설 모양에 쓰는 남은 비율. 강설 중에는 새 눈이 덮이면서 1로 돌아간다 */
  remain: number;
  snowing: boolean;
  /** 이번에 쌓인 눈의 최고 높이 (눈사람이 이미 만들어졌는지 판단) */
  peak: number;
  kind: DayKind | null;
}

export const HOUR = 3600000;
const DAY = 24 * HOUR;
const KST = 9 * HOUR;
/** 계산에 필요한 과거 기록 일수. 이보다 오래된 기록은 현재 적설량에 영향을 주지 않는다 */
export const LOOKBACK_DAYS = 7;
export const TIMELINE_VERSION = SNOW_PROFILE_VERSION;

/** 기기 시간대와 무관한 한국 날짜 번호 */
export const kstDay = (ms: number) => Math.floor((ms + KST) / DAY);
export const kstDayStart = (day: number) => day * DAY - KST;
export const kstHour = (ms: number) => (ms - kstDayStart(kstDay(ms))) / HOUR;
export const dayOfDate = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);

/** 강설 구간 (하루를 넘지 않는다) */
export interface SnowSpan { from: number; to: number; kind: DayKind }
/** 한 지역의 기록과, 이 온기가 그 지역을 기준으로 삼은 기간 */
export interface SnowSource { days: SnowDay[]; from?: number; to?: number }

/**
 * 하루를 강설 상태가 같은 구간으로 나눈다.
 * 그날 한 번 켜진 강설은 예보가 취소되어도 그날 23:59:59 까지 유지한다.
 */
export function spansOfDay(day: number, map: Map<number, SnowDay>): SnowSpan[] {
  const start = kstDayStart(day);
  const end = start + DAY;
  /** 대상 날짜 d 의 눈 예보가 오늘 안에서 처음 유효해지는 시각 */
  const firstForecast = (d: number) => {
    let on = false;
    for (const f of [...(map.get(d)?.forecast ?? [])].sort((a, b) => a.at - b.at)) {
      if (f.at <= start) on = f.snow;
      else if (on) break;
      else if (f.snow && f.at < end) return f.at;
    }
    return on ? start : Infinity;
  };
  const seen = map.get(day)?.observedAt ?? Infinity;
  const dayFrom = Math.min(firstForecast(day), seen < end ? Math.max(start, seen) : Infinity);
  const eveFrom = Math.min(firstForecast(day + 1), dayFrom);
  const out: SnowSpan[] = [];
  const add = (from: number, to: number, kind: DayKind) => { if (to > from) out.push({ from, to, kind }); };
  add(Math.min(eveFrom, end), Math.min(dayFrom, end), 'eve');
  add(Math.min(dayFrom, end), end, 'day');
  return out;
}

/** 새 눈이 이만큼(px) 덮이면 녹아서 거칠어진 모양이 다시 고르게 된다 */
const RECOVER_PX = 4;

export const dayMap = (days: SnowDay[]) => new Map(days.map((d) => [dayOfDate(d.date), d]));

/**
 * 여러 지역의 강설 구간을 하나로 합친다 (합집합).
 * 겹치는 시간은 한 번만 세고, 한 곳이라도 '눈 오는 날'이면 당일 곡선을 쓴다.
 */
export function mergeSpans(sources: SnowSource[], firstDay: number, lastDay: number): SnowSpan[] {
  const maps = sources.map((s) => ({ map: dayMap(s.days), from: s.from ?? -Infinity, to: s.to ?? Infinity }));
  const out: SnowSpan[] = [];
  for (let day = firstDay; day <= lastDay; day++) {
    const all = maps.flatMap((m) => spansOfDay(day, m.map)
      .map((s) => ({ ...s, from: Math.max(s.from, m.from), to: Math.min(s.to, m.to) }))
      .filter((s) => s.to > s.from));
    const cuts = [...new Set(all.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const on = all.filter((s) => s.from <= cuts[i - 1] && s.to >= cuts[i]);
      if (!on.length) continue;
      const kind: DayKind = on.some((s) => s.kind === 'day') ? 'day' : 'eve';
      const last = out[out.length - 1];
      if (last && last.to === cuts[i - 1] && last.kind === kind && i > 1) last.to = cuts[i];
      else out.push({ from: cuts[i - 1], to: cuts[i], kind });
    }
  }
  return out;
}

export const snowAt = (days: SnowDay[], now: number, lookback = LOOKBACK_DAYS) => snowAtSources([{ days }], now, lookback);
export const snowAtSources = (sources: SnowSource[], now: number, lookback = LOOKBACK_DAYS) =>
  snowAtSpans(mergeSpans(sources, kstDay(now) - lookback, kstDay(now)), now);

/** 합쳐진 강설 구간 → 지금의 적설 상태. 구간 사이의 빈 시간에는 녹는다 */
export function snowAtSpans(spans: SnowSpan[], now: number): SnowNow {
  let depth = 0;
  let remain = 1;
  let peak = 0;
  let t = -Infinity;
  let melt: { at: number; depth: number; remain: number } | null = null;
  let base = { depth: 0, remain: 1 };
  let kind: DayKind | null = null;

  const thaw = (to: number) => {
    kind = null;
    if (depth <= 0 || to < t) return;
    melt ??= { at: t, depth, remain };
    const left = remainAfterMelt((to - melt.at) / HOUR);
    depth = melt.depth * left;
    remain = melt.remain * left;
    if (depth <= 0) { depth = 0; remain = 1; peak = 0; melt = null; }
  };

  for (const s of spans) {
    if (s.from > now) break;
    if (s.from > t) thaw(s.from);
    if (melt || !kind) {
      // 녹던 눈 위에 이어서 쌓는다. 거의 다 녹은 눈사람은 새로 만든다
      base = { depth, remain };
      if (remain < 0.12) peak = depth;
      melt = null;
    }
    const to = Math.min(s.to, now);
    const dayStart = kstDayStart(kstDay(s.from));
    const offset = s.kind === 'day' ? 24 : 0;
    depth = grow(depth, s.from, to, (x) => depthAfterSnow((x - dayStart) / HOUR + offset));
    peak = Math.max(peak, depth);
    remain = Math.min(1, base.remain + (1 - base.remain) * Math.min(1, Math.max(depth >= MAX_DEPTH ? 1 : 0, (depth - base.depth) / RECOVER_PX)));
    kind = s.kind;
    t = s.to;
  }
  if (t <= now) thaw(now);
  return { depth, remain, snowing: kind !== null, peak, kind };
}

/** from → to 동안의 적설. 기준 곡선보다 낮으면 정해진 속도로 따라잡고, 같거나 높으면 곡선이 늘어나는 만큼만 더한다 */
function grow(d0: number, from: number, to: number, curve: (t: number) => number): number {
  let t0 = from;
  let d = d0;
  if (d < curve(from) - 1e-9) {
    const chase = (t: number) => d0 + ((t - from) / HOUR) * CATCH_UP_PER_HOUR;
    if (chase(to) <= curve(to)) return chase(to);
    // 따라잡는 시각 (따라잡는 속도가 곡선의 최대 기울기보다 빨라 한 번만 만난다)
    let lo = from;
    let hi = to;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (chase(m) < curve(m)) lo = m; else hi = m; }
    t0 = hi;
    d = curve(hi);
  }
  return Math.min(MAX_DEPTH, d + curve(to) - curve(t0));
}
