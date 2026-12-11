/**
 * GLB 로딩 + 모듈 수준 캐시 (재진입 시 네트워크·파싱 생략 → 빠른 재진입)
 * - meshopt 압축 GLB (Blender 내보내기) — 별도 디코더 파일 없이 동작
 * - 캐시는 원본 gltf.scene 을 보관하고, 사용처에는 clone 을 준다(지오메트리 공유)
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const cache = new Map<string, Promise<GLTF>>();
let loader: GLTFLoader | null = null;

function getLoader() {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

export const MODEL_BASE = '/our-universe/models';

export function loadGLB(url: string, timing?: Record<string, number>): Promise<GLTF> {
  let p = cache.get(url);
  if (!p) {
    const t0 = performance.now();
    // 느린·끊기는 네트워크: 실패하면 잠시 쉬었다가 두 번 더 받는다 (한 번의 실패로 연출 전체가 멈추지 않게)
    const attempt = (left: number): Promise<GLTF> =>
      getLoader().loadAsync(url).catch((e) => {
        if (left <= 0) throw e;
        return new Promise<GLTF>((res, rej) => setTimeout(() => attempt(left - 1).then(res, rej), (3 - left) * 900 + 600));
      });
    p = attempt(2).then((g) => {
      if (timing) timing[url.split('/').pop() as string] = Math.round(performance.now() - t0);
      return g;
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  } else if (timing) {
    timing[(url.split('/').pop() as string) + ' (cache)'] = 0;
  }
  return p;
}

/** 다음에 필요할 GLB 를 미리 받아 둔다 (조립 전 부품 사전 준비) */
export function prefetchGLB(url: string) {
  void loadGLB(url).catch(() => undefined);
}

export function cachedCount() {
  return cache.size;
}

/** 캐시 비우기 (저사양 모드 전환·메모리 압박 시) */
export function clearGLBCache() {
  cache.clear();
}

/** Blender(Z-up) 벡터 → three(Y-up) */
export function bl2three(v: number[] | undefined | null, out = new THREE.Vector3()): THREE.Vector3 {
  if (!v) return out.set(0, 0, 0);
  return out.set(v[0], v[2], -v[1]);
}
