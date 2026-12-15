/**
 * 쪽 텍스처 캐시 (책 한 권, 읽는 동안만)
 * - 키 = 면 번호 q (−1 앞 면지, 0..n−1 본문 쪽, n 뒤 면지)
 * - 해상도 단계는 화면에 보이는 쪽 크기로 정한다 → 글자가 흐려지지 않을 만큼만 크게
 * - 메모리 상한을 넘으면 오래 안 본 쪽부터 버린다 (지금 보이는 쪽은 고정)
 * - 사진이 늦게 오면 그 쪽만 다시 그린다
 */
import * as THREE from 'three';
import type { PaginatedBook, TextHighlight } from '../reader/types';
import type { BookDesign } from '../designs';
import type { BookKind } from '../types';
import { perfAcc, perfSpan } from '../perf';
import { renderPageCanvas, renderPastedown, photoSrcsOf, onPaperReady, type PageTheme, type PhotoStore } from './pageRender';

const isApprox = (c: HTMLCanvasElement) => !!(c as HTMLCanvasElement & { approxPaper?: boolean }).approxPaper;

export const TIERS = [640, 896, 1152, 1344, 1536, 1792, 2048];

interface Entry {
  tex: THREE.CanvasTexture;
  tier: number;
  bytes: number;
  used: number;
  stale: boolean;
  /** 종이 바탕을 임시(늘린 것)로 그렸음 → 정확한 종이가 오면 다시 그림 */
  approx: boolean;
}

export interface PageTextureOptions {
  book: PaginatedBook;
  theme: PageTheme;
  design: BookDesign;
  kind: BookKind;
  seed: number;
  photos: PhotoStore;
  pastedownLabel: string | null;
  maxAnisotropy: number;
  budgetMB: number;
  maxTier: number;
  onUpdate: () => void;
  /** 쪽을 넘기거나 끄는 중이면 true → 해상도 올리기·다시 그리기를 미룬다 */
  busy?: () => boolean;
}

export class PageTextures {
  private map = new Map<number, Entry>();
  private clock = 0;
  private pinned = new Set<number>();
  private disposed = false;
  private idleHandle = 0;
  private queue: { q: number; tier: number; force?: boolean }[] = [];
  bytes = 0;
  renders = 0;

  private offPaper: () => void;

  constructor(private o: PageTextureOptions) {
    this.offPaper = onPaperReady(() => {
      for (const [q, e] of this.map) if (e.approx) this.schedule(q, e.tier, true);
    });
  }

  get count() {
    return this.o.book.pages.length;
  }

  tierFor(screenPx: number): number {
    const want = Math.min(this.o.maxTier, screenPx * 1.08);
    return TIERS.find((t) => t >= want) ?? TIERS[TIERS.length - 1];
  }

  private draw(q: number, tier: number): HTMLCanvasElement {
    const t0 = performance.now();
    const c = perfAcc(`page.draw.${tier}`, () => this.drawRaw(q, tier));
    const ms = performance.now() - t0;
    if (ms > 30) perfSpan(`page.slow q=${q} tier=${tier} approx=${isApprox(c)}`, () => ms);
    return c;
  }

  private drawRaw(q: number, tier: number): HTMLCanvasElement {
    const b = this.o.book;
    this.renders++;
    if (q < 0 || q >= b.pages.length) {
      return renderPastedown(this.o.design, this.o.kind, tier, b.pageW / b.pageH, this.o.seed, q < 0 ? 'front' : 'back', q < 0 ? this.o.pastedownLabel : null);
    }
    const page = b.pages[q];
    const srcs = photoSrcsOf(page);
    if (srcs.length) {
      const waiting = srcs.filter((s) => this.o.photos.get(s)?.state !== 'ok' && this.o.photos.get(s)?.state !== 'error');
      if (waiting.length) {
        Promise.all(waiting.map((s) => this.o.photos.load(s))).then(() => {
          const e = this.map.get(q);
          if (!e || this.disposed) return;
          e.stale = true;
          this.schedule(q, e.tier, true);
        });
      }
    }
    return renderPageCanvas(page, this.o.theme, { widthPx: tier, pageW: b.pageW, pageH: b.pageH, photos: this.o.photos });
  }

  private make(canvas: HTMLCanvasElement): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = this.o.maxAnisotropy;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    // GPU 로 올린 뒤에는 캔버스 메모리를 돌려준다 (iOS 의 캔버스 총량 제한 대비)
    t.onUpdate = () => {
      const img = t.image as HTMLCanvasElement | null;
      if (img && img.width > 1 && !(img as HTMLCanvasElement & { keep?: boolean }).keep) {
        img.width = 1;
        img.height = 1;
      }
    };
    return t;
  }

  /** 지금 필요한 쪽: 없으면 바로 그린다. 낮은 해상도로 있으면 우선 그것을 주고 높은 해상도는 예약 */
  get(q: number, tier: number): THREE.CanvasTexture | null {
    if (this.disposed) return null;
    const n = this.o.book.pages.length;
    if (q < -1 || q > n) return null;
    const e = this.map.get(q);
    if (e) {
      e.used = ++this.clock;
      if (e.tier < tier) this.schedule(q, tier);
      return e.tex;
    }
    const canvas = this.draw(q, tier);
    const tex = this.make(canvas);
    const bytes = canvas.width * canvas.height * 4 * 1.34;
    this.map.set(q, { tex, tier, bytes, used: ++this.clock, stale: false, approx: isApprox(canvas) });
    this.bytes += bytes;
    this.evict();
    return tex;
  }

  /** 다음에 보일 쪽을 한가할 때 미리 */
  prefetch(qs: number[], tier: number) {
    for (const q of qs) {
      const e = this.map.get(q);
      if (!e || e.tier < tier) this.schedule(q, tier);
    }
  }

  updateDiaryHighlights(diaryId: string, text: string, highlights: TextHighlight[]): number {
    const pages = this.o.book.pages.filter((page) => page.recordIds.includes(diaryId));
    const lines = pages.flatMap((page) => page.items.flatMap((item) =>
      item.t === 'text' && item.role === 'body' && item.src?.rec === diaryId && item.src.start !== undefined
        ? [{ page: page.index, item, start: item.src.start }] : []));
    if (!lines.length || lines.some(({ item, start }) => text.slice(start, start + item.text.length) !== item.text) ||
        lines.at(-1)!.start + lines.at(-1)!.item.text.length !== text.length) return 0;
    const dirty = new Set<number>();
    for (const { page, item, start } of lines) {
      const marks = highlights.flatMap((mark) => {
        const left = Math.max(0, mark.start - start);
        const right = Math.min(item.text.length, mark.end - start);
        return left < right ? [{ start: left, end: right, color: mark.color }] : [];
      });
      if (JSON.stringify(item.highlights ?? []) === JSON.stringify(marks)) continue;
      item.highlights = marks.length ? marks : undefined;
      dirty.add(page);
    }
    for (const page of dirty) {
      const entry = this.map.get(page);
      if (!entry) continue;
      entry.stale = true;
      this.schedule(page, entry.tier, true);
    }
    return dirty.size;
  }

  private schedule(q: number, tier: number, force = false) {
    if (this.queue.some((x) => x.q === q && x.tier >= tier && (x.force || !force))) return;
    this.queue = this.queue.filter((x) => x.q !== q);
    this.queue.push({ q, tier, force });
    if (this.idleHandle) return;
    const run = () => {
      this.idleHandle = 0;
      if (this.disposed) return;
      // 쪽이 넘어가는 동안에는 그리지 않는다 (애니메이션이 끊기지 않게)
      if (this.o.busy?.()) {
        this.idleHandle = window.setTimeout(run, 90);
        return;
      }
      const job = this.queue.shift();
      if (!job) return;
      const e = this.map.get(job.q);
      if (e && e.tier >= job.tier && !(job.force && (e.approx || e.stale))) {
        if (this.queue.length) this.kick(run);
        return;
      }
      const n = this.o.book.pages.length;
      if (job.q >= -1 && job.q <= n) {
        const canvas = this.draw(job.q, job.tier);
        if (e) {
          // 같은 텍스처 객체에 새 그림 → 재질 교체 없이 해상도만 올라감
          this.bytes -= e.bytes;
          e.tex.dispose();
          e.tex.image = canvas;
          e.tex.needsUpdate = true;
          e.tier = job.tier;
          e.approx = isApprox(canvas);
          e.stale = false;
          e.bytes = canvas.width * canvas.height * 4 * 1.34;
          this.bytes += e.bytes;
        } else {
          const tex = this.make(canvas);
          const bytes = canvas.width * canvas.height * 4 * 1.34;
          this.map.set(job.q, { tex, tier: job.tier, bytes, used: this.clock - 1, stale: false, approx: isApprox(canvas) });
          this.bytes += bytes;
        }
        this.evict();
        this.o.onUpdate();
      }
      if (this.queue.length) this.kick(run);
    };
    this.kick(run);
  }

  private kick(fn: () => void) {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    this.idleHandle = w.requestIdleCallback ? w.requestIdleCallback(fn, { timeout: 120 }) : window.setTimeout(fn, 16);
  }

  pin(qs: number[]) {
    this.pinned = new Set(qs);
  }

  private evict() {
    const cap = this.o.budgetMB * 1048576;
    if (this.bytes <= cap) return;
    const list = [...this.map.entries()].filter(([q]) => !this.pinned.has(q)).sort((a, b) => a[1].used - b[1].used);
    for (const [q, e] of list) {
      if (this.bytes <= cap) break;
      e.tex.dispose();
      this.map.delete(q);
      this.bytes -= e.bytes;
    }
  }

  stats() {
    return { textures: this.map.size, mb: +(this.bytes / 1048576).toFixed(1), budgetMB: this.o.budgetMB, renders: this.renders, tiers: [...this.map.values()].map((e) => e.tier) };
  }

  dispose() {
    this.disposed = true;
    this.offPaper();
    const w = window as Window & { cancelIdleCallback?: (h: number) => void };
    if (this.idleHandle) (w.cancelIdleCallback ?? clearTimeout)(this.idleHandle);
    for (const e of this.map.values()) e.tex.dispose();
    this.map.clear();
    this.queue = [];
    this.bytes = 0;
  }
}
