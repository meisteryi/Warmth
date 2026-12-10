/**
 * 재질 바탕 픽셀 미리 계산 (Web Worker 여러 개로 병렬)
 * - prewarmBases(spec[]) 로 곧 쓸 바탕을 미리 계산해 두면, paintBase 가 그 결과를 바로 쓴다(메인 스레드 계산 없음).
 * - 워커를 쓸 수 없으면 아무 것도 하지 않는다(그때는 paintBase 가 예전처럼 직접 계산).
 */
import { jobKey, type PaintJob, type BasePixels } from './basePaint';
import { perfAdd } from '../perf';

interface Job {
  key: string;
  spec: PaintJob;
  resolve: () => void;
}

const ready = new Map<string, BasePixels>();
const inflight = new Map<string, Promise<void>>();
let readyBytes = 0;
const READY_CAP = 64 * 1048576;
const queue: Job[] = [];
let workers: { w: Worker; busy: Job | null }[] | null = null;
let disabled = false;
let nextId = 1;
const byId = new Map<number, { job: Job; worker: { w: Worker; busy: Job | null } }>();

function poolSize() {
  const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(4, hc - 1));
}

function ensureWorkers(): boolean {
  if (workers) return true;
  if (disabled || typeof Worker === 'undefined') return false;
  try {
    const list: { w: Worker; busy: Job | null }[] = [];
    for (let i = 0; i < poolSize(); i++) {
      const w = new Worker(new URL('./base.worker.ts', import.meta.url), { type: 'module' });
      const slot = { w, busy: null as Job | null };
      w.onmessage = (e: MessageEvent<{ id: number; color: Uint8ClampedArray; orm: Uint8ClampedArray | null; ms: number }>) => {
        const rec = byId.get(e.data.id);
        byId.delete(e.data.id);
        slot.busy = null;
        if (rec) {
          const px = { color: e.data.color, orm: e.data.orm };
          ready.set(rec.job.key, px);
          readyBytes += px.color.byteLength + (px.orm?.byteLength ?? 0);
          inflight.delete(rec.job.key);
          perfAdd(`worker.${'tile' in rec.job.spec ? rec.job.spec.tile : rec.job.spec.kind}`, e.data.ms);
          trim();
          rec.job.resolve();
        }
        pump();
      };
      w.onerror = () => {
        // 워커를 못 쓰는 환경: 남은 일은 메인 스레드가 필요할 때 직접 계산
        disabled = true;
        for (const s of workers ?? []) s.w.terminate();
        workers = null;
        for (const rec of byId.values()) {
          inflight.delete(rec.job.key);
          rec.job.resolve();
        }
        byId.clear();
        for (const j of queue.splice(0)) {
          inflight.delete(j.key);
          j.resolve();
        }
      };
      list.push(slot);
    }
    workers = list;
    return true;
  } catch {
    disabled = true;
    return false;
  }
}

function pump() {
  if (!workers) return;
  for (const slot of workers) {
    if (slot.busy) continue;
    const job = queue.shift();
    if (!job) return;
    slot.busy = job;
    const id = nextId++;
    byId.set(id, { job, worker: slot });
    slot.w.postMessage({ id, spec: job.spec });
  }
}

/** 오래된 결과부터 버려서 메모리 상한 유지 */
function trim() {
  if (readyBytes <= READY_CAP) return;
  for (const [k, px] of ready) {
    ready.delete(k);
    readyBytes -= px.color.byteLength + (px.orm?.byteLength ?? 0);
    if (readyBytes <= READY_CAP * 0.8) break;
  }
}

/** 곧 쓸 바탕들을 미리 계산. urgent 면 대기열 맨 앞으로 */
export function prewarmBases(specs: PaintJob[], urgent = false): Promise<void> {
  if (!ensureWorkers()) return Promise.resolve();
  const waits: Promise<void>[] = [];
  const fresh: Job[] = [];
  for (const spec of specs) {
    const key = jobKey(spec);
    if (ready.has(key)) continue;
    const p = inflight.get(key);
    if (p) {
      if (urgent) {
        // 이미 대기 중이면 앞으로
        const i = queue.findIndex((j) => j.key === key);
        if (i > 0) queue.unshift(...queue.splice(i, 1));
      }
      waits.push(p);
      continue;
    }
    let resolve!: () => void;
    const prom = new Promise<void>((r) => (resolve = r));
    inflight.set(key, prom);
    fresh.push({ key, spec, resolve });
    waits.push(prom);
  }
  if (urgent) queue.unshift(...fresh);
  else queue.push(...fresh);
  pump();
  return Promise.all(waits).then(() => undefined);
}

/** 미리 계산된 결과가 있으면 꺼낸다(한 번만) */
export function takeBase(spec: PaintJob): BasePixels | null {
  const key = jobKey(spec);
  const px = ready.get(key);
  if (!px) return null;
  ready.delete(key);
  readyBytes -= px.color.byteLength + (px.orm?.byteLength ?? 0);
  return px;
}

export function hasBase(spec: PaintJob): boolean {
  return ready.has(jobKey(spec));
}

/** 워커 사용 가능 여부 (테스트·통계용) */
export function basePoolInfo() {
  return { workers: workers?.length ?? 0, disabled, queued: queue.length, ready: ready.size, readyMB: +(readyBytes / 1048576).toFixed(1) };
}
