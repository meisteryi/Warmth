import * as THREE from 'three';
import type { OrbLook } from '../palette';
import { createOrbFieldMaterial, getOrbFieldGeometry, type OrbUniforms } from './orbMaterial';

/**
 * 병 속 기억구슬 전체 = InstancedMesh 1개 (draw call 1회, 공유 셰이더 1개)
 * 인스턴스 속성: seed · 감정 색 3개 · 모양 파라미터 · 상태(선택 빛남, 숨김, 봉인)
 */
export class OrbField {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  readonly capacity: number;
  count = 0;
  private aSeed: THREE.InstancedBufferAttribute;
  private aColA: THREE.InstancedBufferAttribute;
  private aColB: THREE.InstancedBufferAttribute;
  private aColC: THREE.InstancedBufferAttribute;
  private aEmotion: THREE.InstancedBufferAttribute;
  private aParams: THREE.InstancedBufferAttribute;
  private aState: THREE.InstancedBufferAttribute;
  /** 사진 썸네일 위치 (아틀라스 u0, v0, 너비, 높이) */
  private aPhoto: THREE.InstancedBufferAttribute;
  private geometry: THREE.BufferGeometry;

  constructor(uniforms: OrbUniforms, capacity: number) {
    this.capacity = Math.max(1, capacity);
    // 공유 구 지오메트리의 정점 · 인덱스는 그대로 쓰고, 인스턴스 속성만 이 필드 전용으로 붙인다
    const base = getOrbFieldGeometry();
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('normal', base.getAttribute('normal'));
    const mk = (size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aSeed = mk(4);
    this.aColA = mk(3);
    this.aColB = mk(3);
    this.aColC = mk(3);
    this.aEmotion = mk(4);
    this.aParams = mk(4);
    this.aState = mk(4);
    this.aPhoto = mk(4);
    g.setAttribute('aSeed', this.aSeed);
    g.setAttribute('aColA', this.aColA);
    g.setAttribute('aColB', this.aColB);
    g.setAttribute('aColC', this.aColC);
    g.setAttribute('aEmotion', this.aEmotion);
    g.setAttribute('aParams', this.aParams);
    g.setAttribute('aState', this.aState);
    g.setAttribute('aPhoto', this.aPhoto);
    this.geometry = g;
    this.material = createOrbFieldMaterial(uniforms);
    this.mesh = new THREE.InstancedMesh(g, this.material, this.capacity);
    this.mesh.name = 'MemoryOrbField';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  setLooks(looks: OrbLook[], sealed: boolean[] = []): void {
    const n = Math.min(looks.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const l = looks[i];
      this.aSeed.setXYZW(i, l.seed[0], l.seed[1], l.seed[2], l.seed[3]);
      this.aColA.setXYZ(i, l.colA[0], l.colA[1], l.colA[2]);
      this.aColB.setXYZ(i, l.colB[0], l.colB[1], l.colB[2]);
      this.aColC.setXYZ(i, l.colC[0], l.colC[1], l.colC[2]);
      this.aEmotion.setXYZW(i, ...(l.emotions ?? [0, 0, 0, 0]));
      this.aParams.setXYZW(i, l.params[0], l.params[1], l.params[2], l.params[3]);
      this.aState.setXYZW(i, 0, 0, sealed[i] ? 1 : 0, 0);
      this.aPhoto.setXYZW(i, 0, 0, 0, 0);
    }
    this.count = n;
    this.mesh.count = n;
    for (const a of [this.aSeed, this.aColA, this.aColB, this.aColC, this.aEmotion, this.aParams, this.aState, this.aPhoto]) {
      a.clearUpdateRanges();
      a.needsUpdate = true;
    }
  }

  setEmotionChannels(i: number, channels: NonNullable<OrbLook['emotions']>): void {
    this.aEmotion.setXYZW(i, ...channels);
    this.aEmotion.needsUpdate = true;
  }

  setMatrix(i: number, m: THREE.Matrix4): void {
    this.mesh.setMatrixAt(i, m);
  }

  commitMatrices(): void {
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** x: 선택 빛남(0..1), y: 숨김(0/1) */
  setGlow(i: number, glow: number): void {
    if (i < 0 || i >= this.count) return;
    this.aState.setX(i, glow);
    this.aState.needsUpdate = true;
  }

  setHidden(i: number, hidden: boolean): void {
    if (i < 0 || i >= this.count) return;
    this.aState.setY(i, hidden ? 1 : 0);
    this.aState.needsUpdate = true;
  }

  /** 구슬 속 사진 연결 (rect = 아틀라스 좌표, null = 사진 없음). aState.w = 사진 비율 (0 = 없음) */
  setPhoto(i: number, rect: readonly number[] | null, aspect = 1): void {
    if (i < 0 || i >= this.count) return;
    if (rect) this.aPhoto.setXYZW(i, rect[0], rect[1], rect[2], rect[3]);
    else this.aPhoto.setXYZW(i, 0, 0, 0, 0);
    this.aState.setW(i, rect ? Math.max(0.2, aspect) : 0);
    this.aPhoto.needsUpdate = true;
    this.aState.needsUpdate = true;
  }

  photoAspect(i: number): number {
    return i >= 0 && i < this.count ? this.aState.getW(i) : 0;
  }

  isHidden(i: number): boolean {
    return this.aState.getY(i) > 0.5;
  }

  dispose(): void {
    // 정점 · 인덱스는 공유 지오메트리 소유 → 인스턴스 속성 버퍼만 해제
    this.geometry.dispose();
    this.material.dispose();
  }
}
