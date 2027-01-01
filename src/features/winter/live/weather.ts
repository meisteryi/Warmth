/**
 * 앱에서 쓰는 강설 기록. 화면과 분리된 작은 저장소라서 갱신되어도 홈 화면이 다시 그려지지 않는다.
 * 마지막으로 받은 기록을 기기에 남겨, 통신이 없거나 늦어도 바로 눈을 그린다.
 */
import { ensureFirebaseAuth } from '@/lib/firebase';
import { getOrCreateUserId } from '@/lib/roomService';
import { WINTER_ENABLED } from '../flags';
import { snowAtSpans, type SnowNow, type SnowSpan } from '../snowTimeline';

interface Saved { spans: SnowSpan[]; /** 서버 시계 - 기기 시계 */ skew: number; at: number }
const KEY = (room: string) => `warmth_winter_spans_v2_${room}`;
const SEEN = (room: string) => `warmth_winter_seen_v2_${room}`;
const EVERY = 15 * 60000;
const NONE: SnowNow = { depth: 0, remain: 1, snowing: false, peak: 0, kind: null };

const cache = new Map<string, Saved | null>();
const busy = new Map<string, Promise<void>>();
/** 검수용 시뮬레이션. 미리보기 화면에서만 설정하며 운영 화면에는 이 값을 바꾸는 코드가 없다 */
let override: (() => SnowNow) | null = null;
export const setWinterOverride = (f: typeof override) => { override = f; };

function read(room: string): Saved | null {
  if (!cache.has(room)) {
    let v: Saved | null = null;
    try {
      const s = JSON.parse(localStorage.getItem(KEY(room)) || 'null') as Saved | null;
      if (s && Array.isArray(s.spans) && Number.isFinite(s.skew)) v = s;
    } catch {}
    cache.set(room, v);
  }
  return cache.get(room) ?? null;
}

/** 지금의 공통 적설 상태. 서버 시계를 기준으로 하므로 두 사람의 기기 시각이 달라도 같다 */
export function winterNow(room: string): SnowNow {
  if (!WINTER_ENABLED) return NONE;
  if (override) return override();
  const s = read(room);
  return s ? snowAtSpans(s.spans, Date.now() + s.skew) : NONE;
}

export async function callWinter<T>(path: 'state' | 'region', body: Record<string, unknown>): Promise<T> {
  const user = await ensureFirebaseAuth();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  else if (process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST) headers['x-warmth-test-member'] = getOrCreateUserId();
  const r = await fetch(`/api/winter/${path}/`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as T;
}

export function refreshWinter(room: string, force = false): Promise<void> {
  if (!WINTER_ENABLED || override || !/^\d{6}$/.test(room) || room === '777777') return Promise.resolve();
  const s = read(room);
  if (!force && s && Math.abs(Date.now() - s.at) < EVERY) return Promise.resolve();
  const cur = busy.get(room);
  if (cur) return cur;
  const sent = Date.now();
  const p = callWinter<{ now: number; spans: [number, number, number][] }>('state', { room }).then((r) => {
    const got = Date.now();
    const v: Saved = { spans: r.spans.map(([from, to, k]) => ({ from, to, kind: k ? 'day' : 'eve' })), skew: Math.round(r.now - (sent + got) / 2), at: got };
    // 몇 초 안쪽의 차이는 통신 지연이므로 무시한다
    if (Math.abs(v.skew) < 5000) v.skew = 0;
    cache.set(room, v);
    try { localStorage.setItem(KEY(room), JSON.stringify(v)); } catch {}
  }).catch(() => {}).finally(() => busy.delete(room)); // 실패하면 마지막 기록을 계속 쓴다
  busy.set(room, p);
  return p;
}

// ── 기기별로 마지막에 본 모습 (공통 적설량에는 영향을 주지 않는다) ──
export function saveSeen(room: string, s: { depth: number; remain: number; peak?: number }) {
  try { localStorage.setItem(SEEN(room), JSON.stringify({ depth: s.depth, remain: s.remain, peak: s.peak ?? s.depth })); } catch {}
}
/** 재접속 연출의 시작 모습. 연출이 필요 없으면 null */
export function reopenFrom(room: string, now: SnowNow): { depth: number; remain: number; peak: number; snowing: boolean } | null {
  let s: { depth: number; remain: number; peak: number } | null = null;
  try { s = JSON.parse(localStorage.getItem(SEEN(room)) || 'null'); } catch {}
  if (!s || !Number.isFinite(s.depth) || !Number.isFinite(s.remain)) return null;
  const diff = now.depth - s.depth;
  if (Math.abs(diff) < 0.8) return null;
  // 내리는 중에는 쌓이는 쪽, 녹는 중에는 줄어드는 쪽만 보여 준다
  if (now.snowing ? diff < 0 || s.remain < now.remain - 0.01 && s.depth > now.depth : diff > 0) return null;
  return { depth: s.depth, remain: now.snowing ? Math.min(s.remain, now.remain) : Math.max(s.remain, now.remain), peak: now.snowing ? s.peak : now.peak, snowing: now.snowing };
}
