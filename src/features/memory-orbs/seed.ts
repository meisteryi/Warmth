/**
 * 기억구슬 고유성: 안정적인 원본 기록 ID(diaryId) → 결정적 난수
 * - 같은 기록은 새로고침 · 다른 기기에서도 항상 같은 무늬를 갖는다 (Math.random 사용 금지)
 */

/** FNV-1a 32bit (UTF-16 코드 유닛 기준 — 브라우저 · Node 동일) */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 — 32bit 상태, [0,1) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngFor(key: string, salt = ''): () => number {
  return rng(hashString(salt ? `${salt}:${key}` : key));
}
