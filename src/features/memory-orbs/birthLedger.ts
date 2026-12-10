/**
 * 새 기억구슬 탄생 연출 기록 (기기별 localStorage, 구슬 데이터 자체는 저장하지 않음)
 *
 * 획득 조건은 기존 그대로: 교환일기가 방에 저장되면 그 달 병에 구슬이 생긴다 (작성 시점).
 * 이 장부는 '탄생 장면을 이미 봤는지'만 기억한다.
 *  - 장부가 처음 만들어질 때 이미 있던 구슬은 모두 '본 것'으로 처리 → 기존 사용자에게 과거 구슬 연출이 쏟아지지 않음
 *  - 연출을 시작하는 순간 '본 것'으로 기록 → 도중에 앱을 꺼도 다음에 반복되지 않음 (기록 자체는 서버에 그대로)
 *  - 같은 diaryId 는 한 번만 (오프라인 재시도 등으로 같은 기록이 다시 와도 중복 연출 없음)
 */
const KEY = (scope: string) => `warmth_orb_seen_${scope}`;
const CAP = 3000;

interface Ledger {
  v: 1;
  ids: string[];
}

function read(scope: string): Ledger | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(KEY(scope));
    if (!raw) return null;
    const v = JSON.parse(raw) as Ledger;
    return v && Array.isArray(v.ids) ? v : null;
  } catch {
    return null;
  }
}

function write(scope: string, ids: string[]) {
  try {
    localStorage.setItem(KEY(scope), JSON.stringify({ v: 1, ids: ids.slice(-CAP) } satisfies Ledger));
  } catch {
    // ignore
  }
}

/** 아직 탄생 장면을 보지 않은 id (입력 순서 유지). 장부가 없으면 전부 본 것으로 초기화하고 [] */
export function findNewborns(scope: string, ids: string[]): string[] {
  const led = read(scope);
  if (!led) {
    write(scope, ids);
    return [];
  }
  const seen = new Set(led.ids);
  return ids.filter((id) => !seen.has(id));
}

export function markSeen(scope: string, ids: string[]): void {
  const led = read(scope);
  const set = new Set(led?.ids ?? []);
  const next = [...(led?.ids ?? [])];
  for (const id of ids) {
    if (!set.has(id)) {
      set.add(id);
      next.push(id);
    }
  }
  write(scope, next);
}

export function resetLedger(scope: string): void {
  try {
    localStorage.removeItem(KEY(scope));
  } catch {
    // ignore
  }
}
