/** [검수 전용] 실제 앱 화면에 연결하는 강설 시뮬레이션. 운영 기록 · 서버를 읽거나 쓰지 않는다 */
import { setWinterOverride, refreshWinter, saveSeen } from '@/features/winter/live/weather';
import type { HomeScene, Script } from '@/features/winter/motion/homeScene';
import { HOUR, kstDay, kstDayStart, kstHour, mergeSpans, snowAtSpans, type SnowDay, type SnowSource, type SnowSpan } from '@/features/winter/snowTimeline';
import { SNOWMEN } from '@/features/winter/config';
import { remainAfterMelt } from '@/features/winter/snowCurve';
import { nearestRegion, toRegion, type Region, type RegionRow } from '@/features/winter/regions';
import { SCENARIOS } from '../winter/scenarios';
import actual from 'virtual:actual';
import rows from '@/features/winter/data/regions.json';

export const ROOM = '612345';
export const ACTUAL = actual;
const at = (d: number, h = 0) => kstDayStart(kstDay(Date.UTC(2027, 0, d))) + h * HOUR;
const known = (d: number): SnowDay => ({ date: `2027-01-${String(d).padStart(2, '0')}`, forecast: [{ at: at(d - 2, 17.5), snow: true }] });
const late = (d: number, h: number): SnowDay => ({ date: `2027-01-${String(d).padStart(2, '0')}`, forecast: [{ at: at(d, h), snow: true }] });

export interface Case { id: string; group: 'one' | 'two' | 'etc'; label: string; note: string; sources: SnowSource[]; from: number; to: number }
export const CASES: Case[] = [
  ...SCENARIOS.map((s) => ({ id: s.id, group: 'one' as const, label: s.label, note: s.note, sources: [{ days: s.days }], from: s.from, to: s.to })),
  { id: 'a', group: 'two', label: 'A 지역만 눈', note: 'A만 6일 눈 예보. 두 사람의 온기에 모두 내리고, 쌓이는 높이는 혼자일 때와 같습니다.', sources: [{ days: [known(6)] }, { days: [] }], from: at(5), to: at(8) },
  { id: 'b', group: 'two', label: 'B 지역만 눈', note: 'B만 6일 눈 예보. A만 눈일 때와 똑같이 보입니다.', sources: [{ days: [] }, { days: [known(6)] }], from: at(5), to: at(8) },
  { id: 'both', group: 'two', label: '두 지역 모두 눈', note: '같은 날 두 지역 모두 눈 예보. 두 배로 쌓이지 않습니다.', sources: [{ days: [known(6)] }, { days: [known(6)] }], from: at(5), to: at(8) },
  { id: 'next', group: 'two', label: 'A 6일 · B 7일', note: '5일 0시부터 7일 밤까지 끊기지 않고 내립니다.', sources: [{ days: [known(6)] }, { days: [known(7)] }], from: at(5), to: at(9) },
  { id: 'apart', group: 'two', label: 'A 6일 · B 8일', note: '7일은 B 지역의 전날이라, 녹지 않고 8일 밤까지 이어집니다.', sources: [{ days: [known(6)] }, { days: [known(8)] }], from: at(5), to: at(10) },
  { id: 'move-off', group: 'etc', label: '지역 변경 (눈 없는 곳으로)', note: '6일 9시, 눈 없는 지역으로 바꿉니다. 눈이 초기화되지 않고 그 높이에서부터 녹습니다.', sources: [{ days: [known(6)], to: at(6, 9) }, { days: [], from: at(6, 9) }], from: at(5), to: at(7, 12) },
  { id: 'move-on', group: 'etc', label: '지역 변경 (눈 오는 곳으로)', note: '6일 9시, 눈 오는 지역으로 바꿉니다. 지난 시간을 소급하지 않고 그때부터 쌓입니다.', sources: [{ days: [], to: at(6, 9) }, { days: [late(6, 9)], from: at(6, 9) }], from: at(6, 6), to: at(8) },
  { id: 'outage', group: 'etc', label: '기상청 장애', note: '5일 낮부터 기상청이 응답하지 않는 상황. 마지막으로 확인한 6일 눈 예보까지만 내리고, 새 예보가 없으므로 7일 0시부터 녹습니다.', sources: [{ days: [known(6)] }], from: at(5), to: at(8) },
  { id: 'none', group: 'etc', label: '눈 소식 없음', note: '원래 홈 화면 그대로입니다.', sources: [{ days: [] }], from: at(5), to: at(5, 1) },
];

// ── 가상 시계 ──
export type Speed = 'real' | 'slow' | 'lapse';
/** 1초에 흐르는 시간(ms) */
export const SPEEDS: Record<Speed, number> = { real: 1000, slow: HOUR, lapse: 5 * HOUR };
export interface Sim { speed: Speed; mode: 'actual' | 'case' | 'fixed'; case: Case | null; fail: boolean; me: Region | null; partner: Region | null; fixed: { depth: number; snowing: boolean; melt: number } }
const spansOf = (src: SnowSource[], t: number) => mergeSpans(src, kstDay(t) - 20, kstDay(t) + 8);
const list: Region[] = (rows as unknown as RegionRow[]).map(toRegion);
export const PLACES = ACTUAL.places.map((p) => ({ ...p, region: list.find((r) => r.code === p.code)! }));
export const sim: Sim = { speed: 'real', mode: 'actual', case: null, fail: false, me: PLACES[0].region, partner: null, fixed: { depth: 6, snowing: true, melt: 0 } };
let base = Date.now();
let wall = performance.now();
let rate = 1;
let end = Infinity;
export const simNow = () => Math.min(end, base + (performance.now() - wall) * rate);
export const playing = () => rate > 1 && simNow() < end;
function clock(t: number, r = 1, stop = Infinity) { base = t; wall = performance.now(); rate = r; end = stop; }

/** 표본 지점 중 가장 가까운 곳의 실제 예보 */
export function nearestPlace(r: Region) { let b = PLACES[0], d = Infinity; for (const p of PLACES) { const q = (p.region.lat - r.lat) ** 2 + ((p.region.lon - r.lon) * 0.8) ** 2; if (q < d) { d = q; b = p; } } return b; }
function sources(): SnowSource[] {
  if (sim.mode === 'case' && sim.case) return sim.case.sources;
  const set = [sim.me, sim.partner].filter((r): r is Region => Boolean(r));
  return (set.length ? set : [PLACES[0].region]).map((r) => ({ days: nearestPlace(r).days }));
}
let cached: { key: string; spans: SnowSpan[] } | null = null;
export function currentSpans() {
  const t = simNow();
  const key = [sim.mode, sim.case?.id, sim.me?.code, sim.partner?.code, kstDay(t)].join();
  if (cached?.key !== key) cached = { key, spans: spansOf(sources(), t) };
  return cached.spans;
}
export function state() {
  if (sim.mode === 'fixed') { const f = sim.fixed; const r = f.melt > 0 ? remainAfterMelt(f.melt) : 1; return { depth: f.depth * r, remain: r, snowing: f.melt > 0 ? false : f.snowing, peak: f.depth, kind: null }; }
  return snowAtSpans(currentSpans(), simNow());
}
export const scene = () => (window as unknown as { __winterApp?: HomeScene }).__winterApp ?? null;

/** 실제 예보 모드는 앱의 원래 경로(서버 응답 → 기기 계산)를 그대로 지난다 */
function connect() { setWinterOverride(sim.mode === 'actual' ? null : state); if (sim.mode === 'actual') void refreshWinter(ROOM, true); }
let attached: object | null = null;
/** 빨리 감기: 장면이 생기는 대로 지금 시각부터 이어서 재생한다 */
setInterval(() => {
  const s = scene();
  if (!playing() || !s || attached === s) return;
  attached = s;
  const t0 = simNow();
  const script: Script = { duration: (end - t0) / (rate * 1000), at: () => snowAtSpans(currentSpans(), simNow()) };
  s.play(script);
}, 60);
export function play(from: number, to: number) {
  attached = null;
  clock(from, SPEEDS[sim.speed] / 1000, to);
  connect();
  if (sim.mode === 'actual') setWinterOverride(state);
  if (sim.speed === 'real') scene()?.follow(state, null);
}
/** 지금 시각에서 속도만 바꾼다. 끝까지 본 뒤라면 처음부터 다시 */
export function setSpeed(v: Speed) {
  sim.speed = v;
  if (sim.mode !== 'case' || !sim.case) { if (v === 'real') return; sim.mode = 'case'; sim.case = TOUR; play(TOUR.from, TOUR.to); return; }
  play(simNow() >= sim.case.to ? sim.case.from : simNow(), sim.case.to);
}
/** 체험 순서: 사흘 연속 눈 예보를 한 흐름으로 본다 */
export const TOUR = CASES.find((c) => c.id === 'series')!;
/** 눈이 이 높이만큼 쌓이는 시각 */
const when = (depth: number) => { const sp = mergeSpans(TOUR.sources, kstDay(TOUR.from) - 2, kstDay(TOUR.to) + 2); let t = TOUR.from; while (t < TOUR.to && snowAtSpans(sp, t).depth < depth) t += HOUR / 20; return t; };
export const STAGES = [
  { id: 'start', label: '눈이 내리기 시작', t: at(5, 0.5) },
  { id: 'pile', label: '쌓이는 중', t: when(5) },
  { id: 'man', label: '눈사람이 만들어질 때', t: 0 },
  { id: 'full', label: '가장 많이 쌓임', t: at(7, 12) },
  { id: 'melt', label: '녹기 시작', t: at(9, 1) },
  { id: 'late', label: '거의 녹음', t: at(9, 17) },
];
/** 눈사람은 높이가 기준을 넘는 순간 만들어진다. 그 직전에서 시작해 기준까지 잠깐 빠르게 보낸다 */
const MAN = [when(SNOWMEN[0][0] - 0.3), when(SNOWMEN[1][1] + 0.4)];
export function goStage(id: string) {
  sim.mode = 'case'; sim.case = TOUR;
  if (id === 'man') { attached = null; clock(MAN[0], SPEEDS[sim.speed === 'lapse' ? 'lapse' : 'slow'] * 1.5 / 1000, sim.speed === 'real' ? MAN[1] : TOUR.to); connect(); return; }
  play(STAGES.find((s) => s.id === id)!.t, TOUR.to);
}
export function playTour() { sim.speed = 'lapse'; runCase(TOUR); }
export function stopAt(t: number) { attached = null; clock(t); connect(); const s = scene(); if (s) { s.follow(state, null); } }
export function runCase(c: Case) { sim.mode = 'case'; sim.case = c; play(c.from, c.to); }
export function setFixed(f: Partial<Sim['fixed']>) { sim.mode = 'fixed'; Object.assign(sim.fixed, f); attached = null; clock(simNow()); connect(); scene()?.follow(state, null); }
export function showActual() { sim.mode = 'actual'; sim.case = null; attached = null; clock(Date.now()); connect(); scene()?.follow(state, null); }
export function setPlace(k: 'me' | 'partner', code: string) { sim[k] = PLACES.find((p) => p.code === code)?.region ?? null; showActual(); }
export function toggleFail() { sim.fail = !sim.fail; }
export function playActual() { if (sim.speed === 'real') sim.speed = 'lapse'; sim.mode = 'actual'; play(ACTUAL.fetchedAt, ACTUAL.fetchedAt + 120 * HOUR); }
/** 마지막으로 본 모습을 남기고 시간을 건너뛴다 (앱을 닫았다가 다시 여는 상황) */
export function leaveFor(hours: number) {
  const c = scene()?.current ?? state();
  saveSeen(ROOM, c);
  if (sim.mode === 'fixed') { sim.fixed.depth = Math.min(18, sim.fixed.depth + hours * 0.5); return; }
  attached = null;
  clock(Math.min(simNow(), end === Infinity ? Infinity : end) + hours * HOUR);
  connect();
}
export const label = () => {
  const s = state();
  const t = simNow();
  const d = new Date(kstDay(t) * 24 * HOUR);
  const what = s.snowing ? (s.kind === 'day' ? '눈 오는 날' : s.kind === 'eve' ? '눈 오기 전날' : '눈 내리는 중') : s.depth > 0 ? '녹는 중' : '눈 없음';
  return sim.mode === 'fixed' ? `${Math.abs(s.depth).toFixed(1)}px · ${what}` : `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${String(Math.floor(kstHour(t))).padStart(2, '0')}시 · ${what} · ${Math.abs(s.depth).toFixed(1)}px`;
};

// ── 앱이 부르는 서버 주소의 대역 ──
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
  const ok = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
  if (/\/api\/winter\//.test(url)) {
    await new Promise((r) => setTimeout(r, 180));
    if (sim.fail) return new Response('{}', { status: 503 });
    if (url.includes('/region')) {
      if (body.action === 'set') { const r = list.find((x) => x.code === body.code); if (!r) return new Response('{}', { status: 400 }); sim.me = r; }
      if (body.action === 'clear') sim.me = null;
      if (body.action !== 'get') cached = null;
      return ok({ region: sim.me?.full ?? null });
    }
    return ok({ now: simNow(), spans: currentSpans().map((s) => [s.from, s.to, s.kind === 'day' ? 1 : 0]) });
  }
  throw new TypeError('preview: network disabled');
};
export { nearestRegion };
// 실제 눈 예보가 없어도 처음부터 눈이 내리는 모습으로 연다
goStage('pile');
