/// <reference lib="webworker" />
/** 재질 바탕 픽셀을 메인 스레드 밖에서 계산 (결과는 메인 스레드와 비트 단위로 같다) */
import { runJob, type PaintJob } from './basePaint';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
ctx.onmessage = (e: MessageEvent<{ id: number; spec: PaintJob }>) => {
  const { id, spec } = e.data;
  const t0 = performance.now();
  const px = runJob(spec);
  const ms = performance.now() - t0;
  const transfer: Transferable[] = [px.color.buffer];
  if (px.orm) transfer.push(px.orm.buffer);
  ctx.postMessage({ id, color: px.color, orm: px.orm, ms }, transfer);
};
