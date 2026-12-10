import * as THREE from 'three';

/**
 * 구슬 안 사진 텍스처 (선택한 기억만, 필요할 때만 로딩)
 * - 긴 변: 모바일 768px / 데스크톱 1024px 로 줄여 업로드 (원본 해상도 GPU 업로드 금지)
 * - LRU: 모바일 2장 / 데스크톱 4장. 밀려난 텍스처는 즉시 dispose
 * - CORS 헤더가 없는 저장소 URL 은 WebGL 텍스처로 쓸 수 없다 → null (호출 측이 카드 사진으로 대체)
 */
export interface PhotoTex {
  tex: THREE.Texture;
  aspect: number;
  bytes: number;
}

export type PhotoResolver = (url: string) => HTMLCanvasElement | HTMLImageElement | ImageBitmap | null;

/** 사진 원본 불러오기 (프리뷰 resolver → 일반 이미지). 실패 · 차단 시 null */
export async function fetchImageSource(url: string, resolver?: PhotoResolver): Promise<CanvasImageSource | null> {
  const custom = resolver?.(url);
  if (custom) return custom;
  if (typeof Image === 'undefined') return null;
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.decoding = 'async';
    if (!url.startsWith('data:') && !url.startsWith('blob:')) el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = url;
  });
  // 디코딩을 메인 스레드 밖에서 끝내 둔다 (그리기 순간의 멈춤 방지)
  if (img?.decode) await img.decode().catch(() => {});
  return img;
}

export class PhotoCache {
  private map = new Map<string, PhotoTex>();
  private pending = new Map<string, Promise<PhotoTex | null>>();
  private readonly cap: number;
  private readonly maxSide: number;
  resolver?: PhotoResolver;

  constructor(isMobile: boolean) {
    this.cap = isMobile ? 2 : 4;
    this.maxSide = isMobile ? 768 : 1024;
  }

  get size(): number {
    return this.map.size;
  }

  get bytes(): number {
    let b = 0;
    for (const v of this.map.values()) b += v.bytes;
    return b;
  }

  peek(url: string): PhotoTex | null {
    const hit = this.map.get(url);
    if (!hit) return null;
    this.map.delete(url);
    this.map.set(url, hit); // LRU 갱신
    return hit;
  }

  load(url: string): Promise<PhotoTex | null> {
    const hit = this.peek(url);
    if (hit) return Promise.resolve(hit);
    const p = this.pending.get(url);
    if (p) return p;
    const task = this.fetchSource(url)
      .then((src) => (src ? this.toTexture(src) : null))
      .catch(() => null)
      .then((pt) => {
        this.pending.delete(url);
        if (pt) {
          this.map.set(url, pt);
          this.evict();
        }
        return pt;
      });
    this.pending.set(url, task);
    return task;
  }

  private fetchSource(url: string): Promise<CanvasImageSource | null> {
    return fetchImageSource(url, this.resolver);
  }

  private toTexture(src: CanvasImageSource): PhotoTex | null {
    const w = (src as HTMLImageElement).naturalWidth || (src as HTMLCanvasElement).width;
    const h = (src as HTMLImageElement).naturalHeight || (src as HTMLCanvasElement).height;
    if (!w || !h) return null;
    const k = Math.min(1, this.maxSide / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * k));
    const ch = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, cw, ch);
    try {
      // CORS 로 오염된 이미지는 여기서 SecurityError → 텍스처로 쓰지 않는다
      ctx.getImageData(0, 0, 1, 1);
    } catch {
      return null;
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = 2;
    return { tex, aspect: cw / ch, bytes: Math.round(cw * ch * 4 * 1.33) };
  }

  private evict() {
    while (this.map.size > this.cap) {
      const [k, v] = this.map.entries().next().value as [string, PhotoTex];
      v.tex.dispose();
      this.map.delete(k);
    }
  }

  /** 현재 화면에 쓰는 텍스처는 남기고 나머지 해제 */
  trimExcept(keep?: string) {
    for (const [k, v] of [...this.map.entries()]) {
      if (k === keep) continue;
      v.tex.dispose();
      this.map.delete(k);
    }
  }

  dispose() {
    for (const v of this.map.values()) v.tex.dispose();
    this.map.clear();
    this.pending.clear();
  }
}
