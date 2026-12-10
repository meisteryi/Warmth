import * as THREE from 'three';
import type { OrbLook } from '../palette';
import { createHeroOrbMaterial, getHeroGeometry, type OrbUniforms } from './orbMaterial';

export type PhotoMode = 'A' | 'B' | 'C' | 'D';
export const PHOTO_MODE_VALUE: Record<PhotoMode, number> = { A: 0, B: 1, C: 2, D: 3 };
export const PHOTO_MODE_LABEL: Record<PhotoMode, string> = {
  A: 'A · 안쪽 곡면의 장면',
  B: 'B · 떠 있는 사진 레이어',
  C: 'C · 빛이 걷히며 드러남',
  D: 'D · 가장자리가 별빛으로 녹아듦',
};

/**
 * 꺼낸 기억구슬 1개 (고품질). 병 속 구슬과 같은 uniform 을 공유하고 스텝 · 별가루 층만 늘린다.
 * 사진 텍스처는 소유하지 않는다 (photoCache 가 수명 관리).
 */
export class HeroOrb {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly aura: THREE.Mesh;
  private auraMat: THREE.ShaderMaterial;
  readonly quaternion = new THREE.Quaternion();
  readonly position = new THREE.Vector3();
  radius = 1;
  private _right = new THREE.Vector3();
  private _up = new THREE.Vector3();

  constructor(shared: OrbUniforms) {
    this.material = createHeroOrbMaterial(shared);
    this.mesh = new THREE.Mesh(getHeroGeometry(), this.material);
    this.mesh.name = 'MemoryOrbHero';
    this.mesh.renderOrder = 20;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;

    // 부드러운 외부 오라 (전체 화면 bloom 대신, 구슬 뒤 작은 빌보드 1장)
    this.auraMat = new THREE.ShaderMaterial({
      name: 'MemoryOrbAura',
      uniforms: { uColor: { value: new THREE.Vector3(1, 0.9, 0.8) }, uStrength: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mv.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uStrength; varying vec2 vUv;
        void main() {
          float r = length(vUv);
          float a = smoothstep(1.0, 0.45, r) * smoothstep(0.35, 0.62, r) * uStrength;
          a += exp(-r * r * 5.0) * 0.25 * uStrength;
          gl_FragColor = vec4(uColor * a, 0.0);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.aura = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.auraMat);
    this.aura.renderOrder = 19;
    this.aura.frustumCulled = false;
    this.aura.visible = false;
  }

  get uniforms(): OrbUniforms {
    return this.material.uniforms as OrbUniforms;
  }

  setLook(look: OrbLook, sealed: boolean): void {
    const u = this.uniforms;
    (u.uSeedH.value as THREE.Vector4).set(...look.seed);
    (u.uColAH.value as THREE.Vector3).set(...look.colA);
    (u.uColBH.value as THREE.Vector3).set(...look.colB);
    (u.uColCH.value as THREE.Vector3).set(...look.colC);
    (u.uParamsH.value as THREE.Vector4).set(...look.params);
    (u.uStateH.value as THREE.Vector4).set(0, 0, sealed ? 1 : 0, 0);
    const c = new THREE.Vector3(...look.colA).lerp(new THREE.Vector3(1, 0.92, 0.82), 0.45);
    (this.auraMat.uniforms.uColor.value as THREE.Vector3).copy(c);
  }

  setGlow(g: number): void {
    (this.uniforms.uStateH.value as THREE.Vector4).x = g;
  }

  setPhoto(tex: THREE.Texture | null, aspect = 1, mode: PhotoMode = 'C'): void {
    const u = this.uniforms;
    u.uPhoto.value = tex;
    u.uHasPhoto.value = tex ? 1 : 0;
    u.uPhotoMode.value = PHOTO_MODE_VALUE[mode];
    // 비율 유지 + 안쪽 공간(0.9) 안에 모서리까지 들어오도록 (대각선 ≤ 0.84)
    const maxHalf = 0.6;
    const a = Math.max(0.4, Math.min(2.5, aspect));
    const hw = a >= 1 ? maxHalf : maxHalf * a;
    const hh = a >= 1 ? maxHalf / a : maxHalf;
    const k = Math.min(1, 0.84 / Math.hypot(hw, hh));
    (u.uPhotoHalf.value as THREE.Vector2).set(hw * k, hh * k);
  }

  setPhotoMode(mode: PhotoMode): void {
    this.uniforms.uPhotoMode.value = PHOTO_MODE_VALUE[mode];
  }

  set reveal(v: number) {
    this.uniforms.uPhotoReveal.value = v;
  }
  set glassForm(v: number) {
    this.uniforms.uGlassForm.value = v;
  }
  set sweep(v: number) {
    this.uniforms.uSweep.value = v;
  }
  set coreScale(v: number) {
    this.uniforms.uCoreScale.value = v;
  }
  set auraStrength(v: number) {
    this.auraMat.uniforms.uStrength.value = v;
    this.aura.visible = this.mesh.visible && v > 0.002;
  }

  setVisible(v: boolean): void {
    this.mesh.visible = v;
    if (!v) this.aura.visible = false;
  }

  /** 위치 · 회전 · 반지름 반영 + 사진 평면이 카메라를 향하도록 카메라 축 전달 */
  update(camera: THREE.Camera): void {
    this.mesh.matrix.compose(this.position, this.quaternion, new THREE.Vector3(this.radius, this.radius, this.radius));
    this.mesh.matrixWorldNeedsUpdate = true;
    this.aura.position.copy(this.position);
    this.aura.scale.setScalar(this.radius * 1.75);
    camera.matrixWorld.extractBasis(this._right, this._up, new THREE.Vector3());
    (this.uniforms.uCamRight.value as THREE.Vector3).copy(this._right);
    (this.uniforms.uCamUp.value as THREE.Vector3).copy(this._up);
  }

  addTo(parent: THREE.Object3D): void {
    parent.add(this.aura);
    parent.add(this.mesh);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.aura.removeFromParent();
    this.material.dispose();
    this.auraMat.dispose();
    this.aura.geometry.dispose();
  }
}
