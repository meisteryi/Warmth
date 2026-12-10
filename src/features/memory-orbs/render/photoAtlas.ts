import * as THREE from 'three';
import { fetchImageSource, type PhotoResolver } from './photoCache';

/**
 * 병 속 기억구슬의 사진 썸네일 아틀라스 (텍스처 1장, 8×8 = 64칸)
 *
 * - 칸 크기: 모바일 128px (아틀라스 1024² ≈ 4MB) / 데스크톱 256px (2048² ≈ 16MB). 원본 해상도는 GPU 에 올리지 않는다
 * - 화면 앞쪽 구슬부터 순서대로, 동시에 2장씩만 불러온다 → 첫 화면 · 물리 애니메이션이 사진 때문에 멈추지 않음
 * - GPU 에는 처음에 빈 텍스처만 할당하고, 사진이 올 때마다 그 칸(128~256px)만 부분 업로드
 *   (전체 아틀라스를 다시 올리지 않으므로 선택 · 흔들기 프레임이 끊기지 않음)
 * - 칸이 실제로 GPU 에 올라간 뒤에만 구슬에 연결 (빈 칸 · 이전 사진이 잠깐 비치는 일 없음)
 * - 칸이 부족하면 지금 병에 없는 사진부터 비운다 (LRU)
 * - CORS 로 오염된 이미지는 아틀라스 전체를 못 쓰게 만들므로 따로 그려 검사한 뒤에만 넣는다
 * - 봉인된 편지는 레코드에 사진 주소가 없으므로 여기까지 오지 않는다
 */
export interface AtlasEntry {
  /** 텍스처 좌표 (u0, v0, 너비, 높이) */
  rect: [number, number, number, number];
  /** 원본 비율 (가로/세로) — 얼굴 · 사진 비율 유지 */
  aspect: number;
}

const GRID = 8;
const PAD = 3;

export class PhotoAtlas {
  readonly texture: THREE.DataTexture;
  readonly size: number;
  readonly cell: number;
  readonly capacity = GRID * GRID;
  resolver?: PhotoResolver;
  /**
   * 원본 주소 → 작은 썸네일 주소 (없으면 null). 썸네일이 있으면 그것만 받고, 없거나 실패하면 원본을 받아 줄인다.
   * 운영: Storage SDK 로 같은 권한 규칙 아래에서 확인 (src/lib/photoThumbs.ts)
   */
  thumbResolver?: (url: string) => Promise<string | null>;
  /** 요청 통계 (테스트 · HUD) */
  readonly counts = { thumb: 0, original: 0, failed: 0 };
  /** 사진이 아틀라스에 올라가 구슬에 쓸 수 있게 됨 */
  onReady?: (urls: string[]) => void;
  /** 칸을 비움 → 이 사진을 쓰던 구슬은 연결 해제 */
  onEvict?: (url: string) => void;

  private renderer: THREE.WebGLRenderer;
  private cellCanvas: HTMLCanvasElement;
  private cellCtx: CanvasRenderingContext2D;
  private _pos = new THREE.Vector2();
  private entries = new Map<string, AtlasEntry & { slot: number }>();
  private free: number[] = [];
  private queue: string[] = [];
  private wanted = new Set<string>();
  private failed = new Set<string>();
  private inflight = 0;
  private readyBatch: string[] = [];
  private notifyTimer = 0;
  private disposed = false;
  loadedCount = 0;

  constructor(renderer: THREE.WebGLRenderer, isMobile: boolean) {
    this.renderer = renderer;
    this.size = isMobile ? 1024 : 2048;
    this.cell = this.size / GRID;
    this.cellCanvas = document.createElement('canvas');
    this.cellCanvas.width = this.cellCanvas.height = this.cell;
    this.cellCtx = this.cellCanvas.getContext('2d')!;
    for (let i = this.capacity - 1; i >= 0; i--) this.free.push(i);
    // 데이터 없이 GPU 메모리만 할당 (첫 화면에서 큰 업로드 없음). 세로 뒤집기 없이 칸 좌표 그대로 사용
    this.texture = new THREE.DataTexture(null, this.size, this.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.flipY = false;
    this.texture.source.dataReady = false;
    this.texture.needsUpdate = true;
    renderer.initTexture(this.texture);
  }

  get bytes(): number {
    return this.size * this.size * 4;
  }

  get(url: string): AtlasEntry | null {
    const e = this.entries.get(url);
    if (!e) return null;
    this.entries.delete(url);
    this.entries.set(url, e); // LRU 갱신
    return e;
  }

  /** 지금 필요한 사진 (중요한 순서대로). 앞에서부터 최대 64장만 유지 · 로딩 */
  want(urls: string[]) {
    const list: string[] = [];
    const seen = new Set<string>();
    for (const u of urls) {
      if (!u || seen.has(u)) continue;
      seen.add(u);
      list.push(u);
      if (list.length >= this.capacity) break;
    }
    this.wanted = new Set(list);
    this.queue = list.filter((u) => !this.entries.has(u) && !this.failed.has(u));
    this.pump();
  }

  private pump() {
    while (!this.disposed && this.inflight < 2 && this.queue.length) {
      const url = this.queue.shift()!;
      if (!this.wanted.has(url) || this.entries.has(url)) continue;
      this.inflight++;
      void this.loadOne(url).finally(() => {
        this.inflight--;
        // 다음 장은 한 프레임 쉬고 (메인 스레드 양보)
        window.setTimeout(() => this.pump(), 16);
      });
    }
  }

  private async loadOne(url: string) {
    let src: CanvasImageSource | null = null;
    const thumbUrl = this.thumbResolver ? await this.thumbResolver(url).catch(() => null) : null;
    if (this.disposed) return;
    if (thumbUrl) {
      src = await fetchImageSource(thumbUrl, this.resolver).catch(() => null);
      if (src) this.counts.thumb++;
    }
    if (!src && !this.disposed) {
      src = await fetchImageSource(url, this.resolver).catch(() => null);
      if (src) this.counts.original++;
    }
    if (this.disposed) return;
    if (!src) {
      this.counts.failed++;
      this.failed.add(url);
      return;
    }
    const w = (src as HTMLImageElement).naturalWidth || (src as HTMLCanvasElement).width;
    const h = (src as HTMLImageElement).naturalHeight || (src as HTMLCanvasElement).height;
    if (!w || !h) {
      this.failed.add(url);
      return;
    }
    const inner = this.cell - PAD * 2;
    const k = Math.min(inner / w, inner / h);
    const cw = Math.max(1, Math.round(w * k));
    const ch = Math.max(1, Math.round(h * k));
    const tmp = document.createElement('canvas');
    tmp.width = cw;
    tmp.height = ch;
    const tctx = tmp.getContext('2d');
    if (!tctx) return;
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(src, 0, 0, cw, ch);
    try {
      tctx.getImageData(0, 0, 1, 1); // CORS 오염 검사
    } catch {
      this.failed.add(url);
      return;
    }
    if (!this.wanted.has(url)) return;
    const slot = this.allocSlot();
    if (slot < 0) return;
    const x0 = (slot % GRID) * this.cell;
    const y0 = Math.floor(slot / GRID) * this.cell;
    const ox = Math.round((this.cell - cw) / 2);
    const oy = Math.round((this.cell - ch) / 2);
    const c = this.cellCtx;
    c.clearRect(0, 0, this.cell, this.cell);
    // 가장자리 번짐 방지: 한 번 크게(여백 채움) → 정확한 크기
    c.drawImage(tmp, ox - PAD + 1, oy - PAD + 1, cw + PAD * 2 - 2, ch + PAD * 2 - 2);
    c.drawImage(tmp, ox, oy);
    const cellTex = new THREE.Texture(this.cellCanvas);
    cellTex.flipY = false;
    this.renderer.copyTextureToTexture(cellTex, this.texture, null, this._pos.set(x0, y0));
    cellTex.dispose();
    // flipY 없음: v 는 위쪽 행부터 → 사진 위쪽이 v 가 작은 쪽. 셰이더는 위로 갈수록 v 가 커지므로 높이를 음수로
    const S = this.size;
    const dy = y0 + oy;
    this.entries.set(url, { slot, rect: [(x0 + ox) / S, (dy + ch) / S, cw / S, -ch / S], aspect: cw / ch });
    this.loadedCount++;
    this.readyBatch.push(url);
    this.scheduleNotify();
  }

  private allocSlot(): number {
    if (this.free.length) return this.free.pop()!;
    for (const [u, e] of this.entries) {
      if (this.wanted.has(u)) continue;
      this.entries.delete(u);
      this.onEvict?.(u);
      return e.slot;
    }
    return -1;
  }

  /** 여러 장을 모아 한 번에 구슬에 연결 (인스턴스 속성 갱신 횟수 줄이기) */
  private scheduleNotify() {
    if (this.notifyTimer) return;
    this.notifyTimer = window.setTimeout(() => {
      this.notifyTimer = 0;
      if (this.disposed) return;
      const urls = this.readyBatch;
      this.readyBatch = [];
      this.onReady?.(urls);
    }, 140);
  }

  dispose() {
    this.disposed = true;
    if (this.notifyTimer) window.clearTimeout(this.notifyTimer);
    this.texture.dispose();
    this.entries.clear();
    this.queue = [];
  }
}
