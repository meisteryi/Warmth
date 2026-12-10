import * as THREE from 'three';
import { rng } from '../seed';

/**
 * 구슬 내부 색 흐름용 3D 노이즈 볼륨 (32³ RGBA8, 이음새 없이 반복)
 * - 셰이더에서 연산형 3D simplex 를 여러 번 부르는 대신 텍스처 1회 조회 → 모바일 GPU ALU 절약
 * - 결정적 (고정 seed) · 모든 렌더러가 같은 객체를 공유 (GPU 업로드 128KB)
 * - 채널마다 독립된 주기적 gradient noise 두 옥타브
 */
const N = 32;
let shared: THREE.Data3DTexture | null = null;

function makePeriodicNoise(seed: number, period: number) {
  const r = rng(seed);
  const grads: number[] = [];
  for (let i = 0; i < period * period * period; i++) {
    // 단위 구 위의 균일 기울기
    const z = r() * 2 - 1;
    const a = r() * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    grads.push(Math.cos(a) * s, Math.sin(a) * s, z);
  }
  const idx = (x: number, y: number, z: number) => (((x % period) + period) % period) + period * ((((y % period) + period) % period) + period * (((z % period) + period) % period));
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x: number, y: number, z: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const xf = x - xi;
    const yf = y - yi;
    const zf = z - zi;
    let out = 0;
    const u = fade(xf);
    const v = fade(yf);
    const w = fade(zf);
    for (let dz = 0; dz < 2; dz++) {
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const g = idx(xi + dx, yi + dy, zi + dz) * 3;
          const d = grads[g] * (xf - dx) + grads[g + 1] * (yf - dy) + grads[g + 2] * (zf - dz);
          out += d * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
        }
      }
    }
    return out; // 약 [-0.9, 0.9]
  };
}

export function buildNoiseData(): Uint8Array {
  const data = new Uint8Array(N * N * N * 4);
  const channels = [0, 1, 2, 3].map((c) => ({ lo: makePeriodicNoise(101 + c * 17, 4), hi: makePeriodicNoise(907 + c * 31, 8) }));
  let o = 0;
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        for (let c = 0; c < 4; c++) {
          const ch = channels[c];
          const v = ch.lo((x / N) * 4, (y / N) * 4, (z / N) * 4) * 0.68 + ch.hi((x / N) * 8, (y / N) * 8, (z / N) * 8) * 0.32;
          data[o++] = Math.max(0, Math.min(255, Math.round((v * 0.85 + 0.5) * 255)));
        }
      }
    }
  }
  return data;
}

export function getNoiseTexture(): THREE.Data3DTexture {
  if (shared) return shared;
  const tex = new THREE.Data3DTexture(buildNoiseData(), N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  shared = tex;
  return tex;
}
