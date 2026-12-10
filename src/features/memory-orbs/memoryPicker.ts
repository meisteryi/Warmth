/**
 * '기억 하나 꺼내보기' 무작위 선택 정책
 * - 후보: 열람 가능한 기억만 (봉인된 상대 편지 제외)
 * - 최근에 꺼낸 기억은 잠시 쉬게 함: 최근 min(7, ⌊후보/2⌋)개 제외 → 후보가 적어도 같은 것이 연달아 나오지 않음
 * - 확률형 보상 · 희귀도 · 횟수 제한 없음 (모든 기억은 같은 확률)
 */
import type { OrbRecord } from './records';

export function recentWindow(candidateCount: number): number {
  return Math.max(0, Math.min(7, Math.floor(candidateCount / 2)));
}

export function pickMemory(records: OrbRecord[], recent: string[], random: () => number = Math.random): OrbRecord | null {
  const candidates = records.filter((r) => !r.sealed);
  if (candidates.length === 0) return null;
  const win = recentWindow(candidates.length);
  const avoid = new Set(recent.slice(-win));
  let pool = candidates.filter((r) => !avoid.has(r.id));
  if (pool.length === 0) pool = candidates;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

const RECENT_KEY = (scope: string) => `warmth_orb_recent_${scope}`;

export function loadRecent(scope: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY(scope)) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-20) : [];
  } catch {
    return [];
  }
}

export function pushRecent(scope: string, id: string): string[] {
  const next = [...loadRecent(scope).filter((x) => x !== id), id].slice(-20);
  try {
    localStorage.setItem(RECENT_KEY(scope), JSON.stringify(next));
  } catch {
    // 저장 실패해도 동작에는 지장 없음
  }
  return next;
}
