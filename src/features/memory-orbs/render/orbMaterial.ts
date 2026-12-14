import * as THREE from 'three';
import { ORB_FRAGMENT, ORB_VERTEX } from './orbShader';
import { getNoiseTexture } from './noise3d';
import type { OrbTuning } from '../designs';
import { EMOTIONS } from '../../emotional-memories/emotions';
import { emotionPalette, hexToLinear } from '../palette';

export type OrbBackdrop = 'warm' | 'night';

/** 환경(방) 색: 온기의 크림 · 아이보리 · 원목 / 어두운 비교용 밤 */
const ENV_PRESETS: Record<OrbBackdrop, { top: string; mid: string; bottom: string; window: [string, number]; fill: [string, number]; light: [string, number] }> = {
  warm: { top: '#FFF6E8', mid: '#F2E6D6', bottom: '#8C6650', window: ['#FFF8EA', 1.9], fill: ['#CFE2F5', 0.28], light: ['#FFF1D8', 1.0] },
  night: { top: '#2A2340', mid: '#1C1726', bottom: '#120D0A', window: ['#FFE9CC', 1.5], fill: ['#7E95C9', 0.22], light: ['#FFE6C4', 0.9] },
};

function lin(hex: string, k = 1): THREE.Vector3 {
  const [r, g, b] = hexToLinear(hex);
  return new THREE.Vector3(r * k, g * k, b * k);
}

/** 사진이 아직 없을 때 묶어 두는 1×1 텍스처 (샘플러가 비어 있지 않도록) */
let blankTex: THREE.DataTexture | null = null;
export function getBlankPhotoTexture(): THREE.DataTexture {
  if (!blankTex) {
    blankTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    blankTex.needsUpdate = true;
  }
  return blankTex;
}

export interface OrbUniforms {
  [k: string]: THREE.IUniform;
}

export function createOrbUniforms(tuning: OrbTuning, backdrop: OrbBackdrop = 'warm'): OrbUniforms {
  const u: OrbUniforms = {
    uTime: { value: 0 },
    uEmotionPalette: { value: Object.values(EMOTIONS).map(([, color]) => lin(color)) },
    uEmotionBody: { value: (Object.keys(EMOTIONS) as (keyof typeof EMOTIONS)[]).map((id) => new THREE.Vector3(...emotionPalette(id).body)) },
    uEmotionAccent: { value: (Object.keys(EMOTIONS) as (keyof typeof EMOTIONS)[]).map((id) => new THREE.Vector3(...emotionPalette(id).accent)) },
    uNoise: { value: getNoiseTexture() },
    uClarity: { value: tuning.clarity },
    uRough: { value: tuning.rough },
    uIor: { value: tuning.ior },
    uIrid: { value: tuning.irid },
    uCore: { value: tuning.core },
    uDensity: { value: tuning.density },
    uStars: { value: tuning.stars },
    uStarSize: { value: tuning.starSize },
    uTwinkle: { value: tuning.twinkle },
    uFlow: { value: tuning.flow },
    uGlow: { value: tuning.glow },
    uEnv: { value: tuning.env },
    uOpal: { value: tuning.opal },
    uRibbon: { value: tuning.ribbon },
    uNebula: { value: tuning.nebula },
    uSat: { value: tuning.sat },
    uDim: { value: 0 },
    uThrough: { value: tuning.through },
    uExposure: { value: 1 },
    uStarLayers: { value: 1 },
    uPx: { value: 400 },
    uMaxSteps: { value: 12 },
    uMinSteps: { value: 4 },
    uLightDir: { value: new THREE.Vector3(0.627, 0.643, 0.439).normalize() },
    uLightColor: { value: new THREE.Vector3(1, 1, 1) },
    uEnvTop: { value: new THREE.Vector3() },
    uEnvMid: { value: new THREE.Vector3() },
    uEnvBottom: { value: new THREE.Vector3() },
    uEnvWindow: { value: new THREE.Vector3() },
    uEnvFill: { value: new THREE.Vector3() },
    uGloss: { value: tuning.gloss },
    uClear: { value: tuning.clear },
    uGlint: { value: tuning.glint },
    uPhotoField: { value: tuning.photo },
    uPhoto: { value: getBlankPhotoTexture() },
    uCamRight: { value: new THREE.Vector3(1, 0, 0) },
    uCamUp: { value: new THREE.Vector3(0, 1, 0) },
  };
  setBackdrop(u, backdrop);
  return u;
}

export function setBackdrop(u: OrbUniforms, backdrop: OrbBackdrop): void {
  const e = ENV_PRESETS[backdrop];
  (u.uEnvTop.value as THREE.Vector3).copy(lin(e.top));
  (u.uEnvMid.value as THREE.Vector3).copy(lin(e.mid));
  (u.uEnvBottom.value as THREE.Vector3).copy(lin(e.bottom));
  (u.uEnvWindow.value as THREE.Vector3).copy(lin(e.window[0], e.window[1]));
  (u.uEnvFill.value as THREE.Vector3).copy(lin(e.fill[0], e.fill[1]));
  (u.uLightColor.value as THREE.Vector3).copy(lin(e.light[0], e.light[1]));
}

export function applyTuning(u: OrbUniforms, t: OrbTuning): void {
  u.uClarity.value = t.clarity;
  u.uRough.value = t.rough;
  u.uIor.value = t.ior;
  u.uIrid.value = t.irid;
  u.uCore.value = t.core;
  u.uDensity.value = t.density;
  u.uStars.value = t.stars;
  u.uStarSize.value = t.starSize;
  u.uTwinkle.value = t.twinkle;
  u.uFlow.value = t.flow;
  u.uGlow.value = t.glow;
  u.uEnv.value = t.env;
  u.uOpal.value = t.opal;
  u.uRibbon.value = t.ribbon;
  u.uNebula.value = t.nebula;
  u.uSat.value = t.sat;
  u.uThrough.value = t.through;
  u.uGloss.value = t.gloss;
  u.uClear.value = t.clear;
  u.uGlint.value = t.glint;
  u.uPhotoField.value = t.photo;
}

/** 병 속 구슬 (InstancedMesh 공유 재질). 셰이더 프로그램은 디자인과 무관하게 1개 */
export function createOrbFieldMaterial(uniforms: OrbUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'MemoryOrbField',
    uniforms,
    vertexShader: ORB_VERTEX,
    fragmentShader: ORB_FRAGMENT,
    toneMapped: false,
  });
}

/**
 * 꺼낸 구슬 (HERO). 공용 uniform 객체를 공유하므로 디자인 · 조정 값이 병 속 구슬과 항상 같다
 * → 병에서 꺼낼 때 '재질이 바뀌는' 느낌 없이 스텝 · 별가루 층만 늘어난다.
 */
export function createHeroOrbMaterial(shared: OrbUniforms): THREE.ShaderMaterial {
  const own: OrbUniforms = {
    uSeedH: { value: new THREE.Vector4() },
    uEmotionH: { value: new THREE.Vector4() },
    uColAH: { value: new THREE.Vector3() },
    uColBH: { value: new THREE.Vector3() },
    uColCH: { value: new THREE.Vector3() },
    uParamsH: { value: new THREE.Vector4() },
    uStateH: { value: new THREE.Vector4() },
    uGlassForm: { value: 1 },
    uSweep: { value: 0 },
    uCoreScale: { value: 1 },
    uPhoto: { value: getBlankPhotoTexture() },
    uPhotoRectH: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPhotoReveal: { value: 0 },
    uPhotoMode: { value: 2 },
    uCamRight: { value: new THREE.Vector3(1, 0, 0) },
    uCamUp: { value: new THREE.Vector3(0, 1, 0) },
    // 아래 4개는 공용 값을 덮어쓴다 (꺼낸 구슬만 고품질)
    uMaxSteps: { value: 40 },
    uMinSteps: { value: 12 },
    uStarLayers: { value: 1 },
    uDim: { value: 0 },
  };
  const uniforms: OrbUniforms = { ...shared, ...own };
  const mat = new THREE.ShaderMaterial({
    name: 'MemoryOrbHero',
    uniforms,
    vertexShader: ORB_VERTEX,
    fragmentShader: ORB_FRAGMENT,
    defines: { HERO: '' },
    toneMapped: false,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  return mat;
}

/** 공유 구 지오메트리 (해석적 교차를 쓰므로 세분화는 실루엣 매끄러움에만 영향) */
let fieldGeo: THREE.SphereGeometry | null = null;
let heroGeo: THREE.SphereGeometry | null = null;
export function getOrbFieldGeometry(): THREE.SphereGeometry {
  if (!fieldGeo) fieldGeo = new THREE.SphereGeometry(1, 28, 18);
  return fieldGeo;
}
export function getHeroGeometry(): THREE.SphereGeometry {
  if (!heroGeo) heroGeo = new THREE.SphereGeometry(1, 72, 48);
  return heroGeo;
}
