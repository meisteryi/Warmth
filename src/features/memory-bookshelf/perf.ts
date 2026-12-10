/**
 * 책장 성능 계측 (가벼운 기록만 · 화면에는 영향 없음)
 * - mark: 페이지 시작(performance.now 기준) 이후 시점
 * - span: 구간 소요 시간
 * - acc: 여러 번 반복되는 작업의 합계(예: 책등 텍스처 생성)
 * 프리뷰·테스트에서 window.__bookshelfPerf 로 읽는다.
 */
export interface PerfSnapshot {
  marks: Record<string, number>;
  spans: { name: string; at: number; ms: number }[];
  acc: Record<string, { n: number; ms: number; max: number }>;
  longTasks: { at: number; ms: number }[];
}

const state: PerfSnapshot = { marks: {}, spans: [], acc: {}, longTasks: [] };
const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);

if (typeof window !== 'undefined') {
  (window as unknown as { __bookshelfPerf: () => PerfSnapshot }).__bookshelfPerf = () => JSON.parse(JSON.stringify(state));
  (window as unknown as { __bookshelfPerfReset: () => void }).__bookshelfPerfReset = () => {
    state.marks = {};
    state.spans = [];
    state.acc = {};
    state.longTasks = [];
  };
  try {
    const po = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (state.longTasks.length < 400) state.longTasks.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) });
      }
    });
    po.observe({ type: 'longtask', buffered: true });
  } catch {
    // longtask 미지원 (Safari)
  }
}

export function perfMark(name: string) {
  state.marks[name] = Math.round(now() * 10) / 10;
}

/** 처음 한 번만 기록 */
export function perfMarkOnce(name: string) {
  if (state.marks[name] == null) perfMark(name);
}

export function perfSpan<T>(name: string, fn: () => T): T {
  const t0 = now();
  try {
    return fn();
  } finally {
    const ms = now() - t0;
    if (state.spans.length < 600) state.spans.push({ name, at: Math.round(t0), ms: Math.round(ms * 10) / 10 });
  }
}

export function perfAdd(name: string, ms: number) {
  const a = (state.acc[name] ||= { n: 0, ms: 0, max: 0 });
  a.n++;
  a.ms = Math.round((a.ms + ms) * 10) / 10;
  a.max = Math.max(a.max, Math.round(ms * 10) / 10);
}

export function perfAcc<T>(name: string, fn: () => T): T {
  const t0 = now();
  try {
    return fn();
  } finally {
    perfAdd(name, now() - t0);
  }
}
