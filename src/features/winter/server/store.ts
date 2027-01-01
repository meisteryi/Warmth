/**
 * 겨울 날씨 저장소 (서버 전용). 아래 컬렉션은 기존 규칙의 '기본 거부'에 걸려 앱에서 직접 읽거나 쓸 수 없다.
 *   winterGrids/{nx_ny}   격자별 눈 기록 (모든 커플 공용, 개인정보 없음)
 *   winterRooms/{방코드}  두 사람이 고른 지역과, 기준 격자가 바뀐 이력
 *   winterMeta/usage      오늘의 기상청 호출 수
 */
import type { Firestore } from 'firebase-admin/firestore';
import { DEFAULT_GRID } from '../regions';
import { kstDay, LOOKBACK_DAYS, mergeSpans, type SnowSource, type SnowSpan } from '../snowTimeline';
import { applyForecast, applyObservation, dueWork, gridDays, isSettledToday, KEEP_DAYS, prune, type GridDoc } from './grid';
import { fetchKma, judgeForecast, judgeObservation, kstStamp, KmaError, type KmaFetch } from './kma';

const LEASE = 45000;
/** 기존 날씨 앱과 같은 키를 쓰므로, 남은 호출이 이보다 적으면 온기가 먼저 멈춘다 */
const RESERVE = 3000;
/** 온기가 하루에 쓸 수 있는 최대 호출 수 */
export const DAILY_CAP = 3000;

export interface MemberRegion { code: string; full: string; grid: string; at: number }
export interface WinterRoom { members?: Record<string, MemberRegion>; history?: { at: number; grids: string[] }[] }
interface Usage { date?: string; calls?: number; left?: number | null }
export type RefreshResult = 'fresh' | 'busy' | 'waiting' | 'capped' | 'updated' | 'partial' | 'failed';

const blank = (id: string): GridDoc => { const [nx, ny] = id.split('_').map(Number); return { nx, ny, days: {} }; };
const running = new Map<string, Promise<RefreshResult>>();
/** 호출 수 기록은 한 줄로 세운다. 여러 격자가 같은 문서를 함께 잠그면 서로 몇 초씩 기다리게 된다 */
let metering: Promise<unknown> = Promise.resolve();

/** 새 발표가 있을 때만 기상청을 부른다. 같은 서버 안의 동시 요청은 합치고, 서버가 여러 대면 임대 시각으로 한 곳만 부른다 */
export function refreshGrid(db: Firestore, id: string, now = Date.now(), call: KmaFetch = fetchKma): Promise<RefreshResult> {
  const cur = running.get(id);
  if (cur) return cur;
  const p = doRefresh(db, id, now, call).finally(() => running.delete(id));
  running.set(id, p);
  return p;
}

async function doRefresh(db: Firestore, id: string, now: number, call: KmaFetch): Promise<RefreshResult> {
  const ref = db.collection('winterGrids').doc(id);
  const meter = db.collection('winterMeta').doc('usage');
  const today = kstStamp(now).slice(0, 8);
  const u = (await meter.get()).data() as Usage | undefined;
  const claim = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const g = (s.data() as GridDoc | undefined) ?? blank(id);
    const due = dueWork(g, now);
    if (!due.forecast && !due.observe.length) return 'fresh' as const;
    if ((g.leaseUntil ?? 0) > now) return 'busy' as const;
    if ((g.retryAt ?? 0) > now) return 'waiting' as const;
    if (u?.date === today && ((u.calls ?? 0) >= DAILY_CAP || (u.left ?? Infinity) < RESERVE)) return 'capped' as const;
    tx.set(ref, { ...g, leaseUntil: now + LEASE });
    return { g, due };
  });
  if (typeof claim === 'string') return claim;

  const { g, due } = claim;
  let calls = 0;
  let left: number | null = null;
  let failed = 0;
  let code = '';
  const ask = async <T>(op: Parameters<KmaFetch>[0], stamp: string, read: (items: Awaited<ReturnType<KmaFetch>>['items']) => T): Promise<T | undefined> => {
    calls++;
    try {
      const r = await call(op, stamp, g.nx, g.ny);
      if (r.left !== null) left = left === null ? r.left : Math.min(left, r.left);
      return read(r.items);
    } catch (e) {
      failed++;
      code = e instanceof KmaError ? e.code : 'ERROR';
      return undefined;
    }
  };
  const verdict = due.forecast ? await ask('getVilageFcst', due.forecast, (i) => judgeForecast(i, today)) : undefined;
  // 방금 받은 예보로 오늘이 눈으로 확정됐다면 실황은 건너뛴다
  const mid = verdict && due.forecast ? applyForecast(g, due.forecast, verdict, now) : g;
  const seen: [string, ReturnType<typeof judgeObservation>][] = [];
  if (!isSettledToday(mid, now)) for (const h of due.observe) {
    const s = await ask('getUltraSrtNcst', h, judgeObservation);
    // 한 번 실패하면 이번에는 그만둔다. 다음 예약 때 같은 시각부터 다시 본다
    if (s === undefined) break;
    seen.push([h, s]);
    if (s === 'snow') break;
  }

  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    let n = (s.data() as GridDoc | undefined) ?? blank(id);
    if (verdict && due.forecast) n = applyForecast(n, due.forecast, verdict, now);
    for (const [h, v] of seen) n = applyObservation(n, h, v, now);
    n = prune(n, now);
    const fails = failed ? (n.fails ?? 0) + 1 : 0;
    // 무한 재시도 방지: 10분 → 20분 → 40분 → 최대 60분 뒤에만 다시 시도
    const { leaseUntil: _l, retryAt: _r, ...rest } = n;
    void _l; void _r;
    tx.set(ref, { ...rest, fails, checkedAt: failed ? n.checkedAt ?? null : now, ...(failed ? { retryAt: now + Math.min(60, 10 * 2 ** (fails - 1)) * 60000 - 90000 } : {}) });
  });
  await (metering = metering.then(() => db.runTransaction(async (tx) => {
    const m = (await tx.get(meter)).data() as Usage | undefined;
    const same = m?.date === today;
    tx.set(meter, { date: today, calls: (same ? m.calls ?? 0 : 0) + calls, left: left ?? (same ? m.left ?? null : null) });
  })).catch(() => {}));
  if (failed) console.warn(`[winter] KMA ${id} ${code}`); // 격자와 오류 코드만
  return !failed ? 'updated' : verdict || seen.length ? 'partial' : 'failed';
}

// ── 온기(방)별 기준 지역 ──
/** 지역을 정한 사람이 있으면 그 지역들만, 아무도 없으면 기본 지역 */
export function activeGrids(members: WinterRoom['members'], present?: string[]): string[] {
  const g = Object.entries(members ?? {}).filter(([uid]) => !present || present.includes(uid)).map(([, m]) => m.grid);
  return g.length ? [...new Set(g)].sort() : [DEFAULT_GRID];
}
const historyOf = (r: WinterRoom | undefined) => (r?.history?.length ? r.history : [{ at: 0, grids: [DEFAULT_GRID] }]);
export const currentGrids = (r: WinterRoom | undefined) => historyOf(r)[historyOf(r).length - 1].grids;

/** 지금 방에 있는 사람 */
export function presentOf(data: { members?: string[]; memberInfo?: Record<string, unknown> }): string[] {
  return data.members?.length ? data.members : Object.keys(data.memberInfo ?? {});
}

/** 기준이 바뀐 시각을 이력에 남긴다. 이전 구간은 이전 지역 그대로 계산되므로 지난 강설이 달라지지 않는다 */
export function withHistory(room: WinterRoom, now: number, present?: string[]): WinterRoom {
  const h = historyOf(room);
  const next = activeGrids(room.members, present);
  const all = h[h.length - 1].grids.join() === next.join() ? h : [...h, { at: now, grids: next }];
  const min = now - KEEP_DAYS * 86400000;
  return { ...room, history: all.filter((_, i) => i === all.length - 1 || all[i + 1].at > min) };
}

export async function setMemberRegion(db: Firestore, room: string, member: string, region: Omit<MemberRegion, 'at'> | null, present: string[], now = Date.now()) {
  const ref = db.collection('winterRooms').doc(room);
  return db.runTransaction(async (tx) => {
    const cur = ((await tx.get(ref)).data() as WinterRoom | undefined) ?? {};
    // 방을 떠난 사람의 지역은 함께 지운다
    const members = Object.fromEntries(Object.entries(cur.members ?? {}).filter(([uid]) => uid !== member && present.includes(uid)));
    if (region) members[member] = { ...region, at: now };
    const next = withHistory({ ...cur, members }, now, present);
    tx.set(ref, next);
    return next;
  });
}

/** 앱에 전달할 강설 구간. 어느 지역 때문인지는 담지 않는다 */
export async function roomSpans(db: Firestore, room: string, now: number, present: string[]): Promise<{ spans: SnowSpan[]; grids: string[]; room: WinterRoom }> {
  const ref = db.collection('winterRooms').doc(room);
  let r = (await ref.get()).data() as WinterRoom | undefined;
  // 상대가 방을 떠나 기준이 달라졌다면 지금부터 반영한다
  if (r && activeGrids(r.members, present).join() !== currentGrids(r).join()) {
    r = await db.runTransaction(async (tx) => {
      const next = withHistory(((await tx.get(ref)).data() as WinterRoom | undefined) ?? {}, now, present);
      tx.set(ref, next);
      return next;
    });
  }
  const hist = historyOf(r);
  const ids = [...new Set(hist.flatMap((h) => h.grids))];
  const snaps = await db.getAll(...ids.map((id) => db.collection('winterGrids').doc(id)));
  const days = new Map(ids.map((id, i) => [id, gridDays(snaps[i].data() as GridDoc | undefined)]));
  const sources: SnowSource[] = hist.flatMap((h, i) => h.grids.map((id) => ({ days: days.get(id)!, from: h.at, to: hist[i + 1]?.at ?? Infinity })));
  const today = kstDay(now);
  return { spans: mergeSpans(sources, today - LOOKBACK_DAYS - 1, today + 3), grids: currentGrids(r), room: r ?? {} };
}

/** 없어진 방의 지역 정보, 방을 떠난 사람의 지역, 보관 기간이 지난 지역 번호 이력을 지운다. 계절과 상관없이 하루 한 번 실행한다 */
export async function cleanRooms(db: Firestore, now = Date.now()) {
  let removed = 0, tidied = 0;
  for (const { ref } of (await db.collection('winterRooms').get()).docs) {
    const r = await db.runTransaction(async (tx) => {
      const [main, mine] = await tx.getAll(db.collection('rooms').doc(ref.id), ref);
      const cur = mine.data() as WinterRoom | undefined;
      if (!cur) return '';
      if (!main.exists) { tx.delete(ref); return 'removed'; }
      const present = presentOf(main.data()!);
      if (!present.length) return '';
      const members = Object.fromEntries(Object.entries(cur.members ?? {}).filter(([uid]) => present.includes(uid)));
      const next = withHistory({ ...cur, members }, now, present);
      if (Object.keys(members).length === Object.keys(cur.members ?? {}).length && next.history!.length === (cur.history?.length || 1)) return '';
      tx.set(ref, next);
      return 'tidied';
    }).catch(() => '');
    if (r === 'removed') removed++;
    if (r === 'tidied') tidied++;
  }
  return { removed, tidied };
}
/** 정리 시각: 자정대 (cron-job.org 00:15 와 Vercel 예비 작업이 모두 지나는 시간) */
export const isCleanHour = (now: number) => kstStamp(now).slice(8) === '00';

/** 예약 작업: 쓰이는 격자를 모두 갱신한다. 아무도 접속하지 않아도 이 작업만으로 기록이 쌓인다 */
export async function runWinterJob(db: Firestore, now = Date.now(), call: KmaFetch = fetchKma) {
  const cleaned = isCleanHour(now) ? await cleanRooms(db, now).catch(() => ({ removed: 0, tidied: 0 })) : { removed: 0, tidied: 0 };
  const grids = new Set<string>([DEFAULT_GRID]);
  for (const d of (await db.collection('winterRooms').get()).docs) {
    for (const g of currentGrids(d.data() as WinterRoom)) grids.add(g);
  }
  const queue = [...grids];
  const count: Partial<Record<RefreshResult, number>> = {};
  // cron-job.org 는 30초에 연결을 끊는다. 12초부터는 새 격자를 시작하지 않아 기상청이 느려도 그 안에 답한다. 남은 격자(left)는 다음 시간이나 앱 접속 때 갱신된다
  const until = Date.now() + 12000;
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let id; Date.now() < until && (id = queue.shift()); ) {
      const r = await refreshGrid(db, id, now, call).catch(() => 'failed' as const);
      count[r] = (count[r] ?? 0) + 1;
    }
  }));
  return { grids: grids.size, left: queue.length, ...cleaned, ...count };
}
