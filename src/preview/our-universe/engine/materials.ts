/**
 * 런타임 PBR 재질 라이브러리
 * - GLB 의 논리 재질 이름(hull, accent, chrome, glass, glow_engine …)마다 공유 재질 1개 → 커스터마이징이 즉시 전체에 반영
 * - UV 없이 월드/오브젝트 좌표 기반 셰이더 패치로 브러시드 결·태양전지 셀·연료 흐름 빛을 만든다 (텍스처 메모리 0)
 * - 격납고 톤의 환경맵을 절차적으로 구워 금속 반사를 만든다
 */
import * as THREE from 'three';
import type { Customization } from '@/features/our-universe/customization';
import { ACCENT_COLORS, FINISHES, FLAME_COLORS, HULL_COLORS, SEAT_COLORS, swatch } from '@/features/our-universe/customization';
import type { DesignId } from '@/features/our-universe/stages';
import type { QualityTier } from './core';

type Spec = { color: string; metal: number; rough: number; emissive?: string; ei?: number; coat?: number; brush?: boolean };

const DESIGN_SPECS: Record<DesignId, Record<string, Spec>> = {
  A: {
    // 웜 새틴 스테인리스 + 블랙 내열 타일 + 로즈골드
    hull: { color: '#e2dacf', metal: 0.92, rough: 0.44, brush: true },
    hull_dark: { color: '#2a2725', metal: 0.3, rough: 0.56 },
    accent: { color: '#e9a28a', metal: 1, rough: 0.22 },
    ivory: { color: '#e8e1d0', metal: 0, rough: 0.42, coat: 0.3 },
  },
  B: {
    hull: { color: '#e3d6bd', metal: 0, rough: 0.32, coat: 0.8 },
    hull_dark: { color: '#b6a78d', metal: 1, rough: 0.3 },
    accent: { color: '#d9bd86', metal: 1, rough: 0.25 },
    ivory: { color: '#e6dcc6', metal: 0, rough: 0.34, coat: 0.7 },
  },
  C: {
    // 웜 티타늄 + 네이비 그래파이트 + 골드 포일
    hull: { color: '#d8d1c6', metal: 0.8, rough: 0.46, brush: true },
    hull_dark: { color: '#2b3240', metal: 0.7, rough: 0.4 },
    accent: { color: '#dcaa5e', metal: 1, rough: 0.32 },
    ivory: { color: '#eee8dc', metal: 0, rough: 0.45 },
  },
};

const COMMON: Record<string, Spec> = {
  chrome: { color: '#f1f1f3', metal: 1, rough: 0.07 },
  titanium: { color: '#a7a8ad', metal: 1, rough: 0.32, brush: true },
  steel_dark: { color: '#5d5e63', metal: 1, rough: 0.45 },
  gunmetal: { color: '#3a3b3f', metal: 1, rough: 0.38 },
  gold: { color: '#f2c9a2', metal: 1, rough: 0.2 },
  tank_shell: { color: '#c3c6cc', metal: 1, rough: 0.4, brush: true },
  copper: { color: '#e0a07c', metal: 1, rough: 0.28 },
  rubber: { color: '#151517', metal: 0, rough: 0.82 },
  ceramic: { color: '#1b1b1e', metal: 0, rough: 0.62 },
  seat: { color: '#8a5a3c', metal: 0, rough: 0.55 },
  fabric: { color: '#4d4f55', metal: 0, rough: 0.88 },
  glass: { color: '#dfeaf2', metal: 0, rough: 0.03 },
  glow_engine: { color: '#000000', metal: 0, rough: 1, emissive: '#ffb066', ei: 2.2 },
  glow_light: { color: '#2a2622', metal: 0, rough: 0.5, emissive: '#ffe7c4', ei: 2.4 },
  glow_flow: { color: '#0c1622', metal: 0, rough: 0.3, emissive: '#8cc8ff', ei: 1.6 },
  screen: { color: '#06090c', metal: 0, rough: 0.25, emissive: '#3c8a99', ei: 0.6 },
  nav_red: { color: '#300', metal: 0, rough: 0.3, emissive: '#ff3b2e', ei: 2.6 },
  nav_green: { color: '#030', metal: 0, rough: 0.3, emissive: '#2dff7a', ei: 2.6 },
  emblem: { color: '#d4d0c8', metal: 1, rough: 0.34 },
  solar: { color: '#0d1630', metal: 0.6, rough: 0.2 },
  hologram: { color: '#000', metal: 0, rough: 1, emissive: '#8fc7ff', ei: 1.6 },
  // 격납고
  floor: { color: '#2a2b2e', metal: 0.8, rough: 0.42 },
  floor_line: { color: '#140c04', metal: 0, rough: 0.6, emissive: '#ffad5c', ei: 1.4 },
  wall: { color: '#5b5856', metal: 0.6, rough: 0.5 },
  wall_panel: { color: '#cbbfa8', metal: 0, rough: 0.6 },
  beam: { color: '#46474b', metal: 1, rough: 0.42 },
  robot: { color: '#ece4d4', metal: 0, rough: 0.34, coat: 0.4 },
  robot_joint: { color: '#323337', metal: 1, rough: 0.32 },
  crate: { color: '#a57f5c', metal: 0, rough: 0.62 },
  crate_metal: { color: '#d7bb8f', metal: 1, rough: 0.3 },
  foam: { color: '#1d1d20', metal: 0, rough: 0.95 },
  warn: { color: '#e9a23b', metal: 0, rough: 0.5 },
  lamp_warm: { color: '#2a1f14', metal: 0, rough: 0.4, emissive: '#ffd2a0', ei: 3.2 },
  lamp_cool: { color: '#0f141a', metal: 0, rough: 0.4, emissive: '#cfe2ff', ei: 2.0 },
  concrete: { color: '#6d6a66', metal: 0, rough: 0.9 },
  // 운송 케이스 · 탐험 환경 (env_assets.py 재질 이름과 동일)
  case_shell: { color: '#cfc6b4', metal: 0, rough: 0.36, coat: 0.6 },
  case_metal: { color: '#b9b2a6', metal: 1, rough: 0.3, brush: true },
  rock: { color: '#4d4843', metal: 0, rough: 0.94 },
  rock_dark: { color: '#2c2926', metal: 0, rough: 0.96 },
  foil_gold: { color: '#d9a45a', metal: 1, rough: 0.34 },
  flag_cloth: { color: '#f1ece2', metal: 0, rough: 0.86 },
  pad: { color: '#3a3936', metal: 0.3, rough: 0.72 },
  glow_window: { color: '#2a1d10', metal: 0, rough: 0.4, emissive: '#ffc27a', ei: 2.2 },
};

export const HULL_PART_KEYS = ['skin_lower', 'skin_left', 'skin_right', 'skin_rear', 'nose', 'emblem', 'canopy'];

export interface MatLib {
  get(name: string): THREE.Material;
  apply(custom: Customization): void;
  setFlowTime(t: number): void;
  setEngineGlow(k: number): void;
  setLightsOn(k: number): void;
  xray: THREE.Material;
  ghost: THREE.Material;
  hologram: THREE.ShaderMaterial;
  dispose(): void;
  uniforms: { uTime: { value: number }; uFlow: { value: number } };
}

/** 월드 좌표 기반 브러시드(원주 방향 결) 거칠기 변조 */
function patchBrushed(m: THREE.MeshStandardMaterial, strength: number) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
float bHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bNoise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(bHash(i),bHash(i+vec2(1,0)),f.x), mix(bHash(i+vec2(0,1)),bHash(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{ float ang = atan(vWPos.x, vWPos.z);
  float br = bNoise(vec2(ang * 1400.0, vWPos.y * 1.5)) * 0.7 + bNoise(vec2(ang * 380.0, vWPos.y * 0.8)) * 0.3; // 가는 헤어라인 결 (굵은 줄무늬 방지)
  roughnessFactor = clamp(roughnessFactor * (1.0 + (br - 0.5) * ${strength.toFixed(2)}), 0.02, 1.0); }`);
  };
  m.customProgramCacheKey = () => `brushed${strength}`;
}

/** 태양전지 셀 격자 (오브젝트 좌표) */
function patchSolar(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOPos;')
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec2 g = abs(fract(vec2(vOPos.x + vOPos.z, vOPos.y) * 18.0) - 0.5);
  float line = step(0.44, max(g.x, g.y));
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * fract(sin(dot(floor(vec2(vOPos.x + vOPos.z, vOPos.y) * 18.0), vec2(12.9, 78.2))) * 437.5)), vec3(0.55, 0.57, 0.6), line); }`);
  };
  m.customProgramCacheKey = () => 'solar';
}

/** 연료 공급관 내부 빛 흐름 (높이 방향으로 흐르는 띠) */
function patchFlow(m: THREE.MeshStandardMaterial, u: MatLib['uniforms']) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = u.uTime;
    sh.uniforms.uFlow = u.uFlow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos2;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos2 = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos2;\nuniform float uTime;\nuniform float uFlow;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float band = smoothstep(0.0, 0.25, sin((vWPos2.y + vWPos2.x * 0.3) * 9.0 - uTime * 5.0) * 0.5 + 0.5);
  totalEmissiveRadiance *= mix(0.25, 1.0, uFlow) * (0.35 + 0.65 * mix(1.0, band, uFlow)); }`);
  };
  m.customProgramCacheKey = () => 'flow';
}

export function createMatLib(design: DesignId, tier: QualityTier): MatLib {
  const mats = new Map<string, THREE.Material>();
  const uniforms = { uTime: { value: 0 }, uFlow: { value: 0 } };
  const specs = { ...COMMON, ...DESIGN_SPECS[design] };
  const native: Record<string, Spec> = { ...specs };
  let lib: MatLib;

  function make(name: string): THREE.Material {
    const s = specs[name] ?? { color: '#9a9a9a', metal: 0.2, rough: 0.6 };
    if (name === 'glass') {
      const g = new THREE.MeshPhysicalMaterial({
        color: s.color, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.22,
        envMapIntensity: 2.2, depthWrite: false, side: THREE.FrontSide, clearcoat: 1, clearcoatRoughness: 0.03,
      });
      // 프레넬 알파 (OQ-22): 정면은 맑게(0.22), 가장자리로 갈수록 반사가 짙어져 '유리가 있다'가 읽히게
      g.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
          float glassFres = pow(1.0 - saturate(abs(dot(normalize(normal), geometryViewDir))), 3.0);
          gl_FragColor.a = mix(gl_FragColor.a, 0.78, glassFres);`,
        );
      };
      g.customProgramCacheKey = () => 'glass_fresnel';
      g.name = name;
      return g;
    }
    const useCoat = tier !== 'low' && (s.coat ?? 0) > 0;
    const m = useCoat
      ? new THREE.MeshPhysicalMaterial({ color: s.color, metalness: s.metal, roughness: s.rough, clearcoat: s.coat, clearcoatRoughness: 0.12 })
      : new THREE.MeshStandardMaterial({ color: s.color, metalness: s.metal, roughness: s.rough });
    if (s.emissive) {
      m.emissive = new THREE.Color(s.emissive);
      m.emissiveIntensity = s.ei ?? 1;
    }
    m.name = name;
    if (s.brush && tier !== 'low') patchBrushed(m, 0.4);
    if (name === 'solar') patchSolar(m);
    if (name === 'glow_flow') patchFlow(m, uniforms);
    return m;
  }

  const xray = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#9ccfff') }, uOpacity: { value: 0.55 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uColor * (0.25 + 1.4 * f), (0.04 + 0.8 * f) * uOpacity); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  xray.name = 'xray';
  const ghost = xray.clone();
  (ghost as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.35;
  (ghost as THREE.ShaderMaterial).uniforms.uColor.value = new THREE.Color('#d8c8b0');

  const hologram = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uReveal: { value: 1 }, uColor: { value: new THREE.Color('#8fc7ff') }, uH: { value: 5 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime; uniform float uReveal; uniform vec3 uColor; uniform float uH; varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main(){
        float h = vW.y / uH;
        if (h > uReveal) discard;
        // 과노출 방지 (OQ-17): 양면·가산 합성에서 겹쳐도 HDR 상한 1.6, 스캔라인 진폭 0.15 (계단 밴딩 완화)
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.8);
        float scan = 0.85 + 0.15 * sin(vW.y * 42.0 - uTime * 4.0);
        float edge = smoothstep(uReveal - 0.04, uReveal, h) * 1.4;
        float a = min(0.8, (0.04 + 0.5 * f) * scan + edge * 0.6);
        gl_FragColor = vec4(uColor * min(1.6, 0.45 + 0.8 * f + edge), a * 0.8);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });

  lib = {
    uniforms,
    xray,
    ghost,
    hologram,
    get(name: string) {
      let m = mats.get(name);
      if (!m) {
        m = make(name);
        mats.set(name, m);
      }
      return m;
    },
    apply(c: Customization) {
      const hull = lib.get('hull') as THREE.MeshStandardMaterial;
      const hs = swatch(HULL_COLORS, c.hullColor);
      const fin = FINISHES.find((f) => f.id === c.finish) ?? FINISHES[0];
      hull.color.set(hs.hex || native.hull.color);
      // 디자인 기본 + 기본 마감이면 원래 재질값, 아니면 선택한 마감
      if (hs.id === 'native' && c.finish === 'brushed') {
        hull.metalness = native.hull.metal;
        hull.roughness = native.hull.rough;
      } else {
        hull.metalness = fin.metalness;
        hull.roughness = fin.roughness;
      }
      const acc = lib.get('accent') as THREE.MeshStandardMaterial;
      const as = swatch(ACCENT_COLORS, c.accentColor);
      acc.color.set(as.hex || native.accent.color);
      acc.metalness = as.id === 'navy' ? 0.4 : 1;
      const seat = lib.get('seat') as THREE.MeshStandardMaterial;
      seat.color.set(swatch(SEAT_COLORS, c.seatColor).hex);
      const flame = swatch(FLAME_COLORS, c.flameColor).hex;
      (lib.get('glow_engine') as THREE.MeshStandardMaterial).emissive.set(flame);
    },
    setFlowTime(t: number) {
      uniforms.uTime.value = t;
    },
    setEngineGlow(k: number) {
      (lib.get('glow_engine') as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + k * 4.5;
    },
    setLightsOn(k: number) {
      (lib.get('glow_light') as THREE.MeshStandardMaterial).emissiveIntensity = 0.15 + k * 2.6;
      (lib.get('nav_red') as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + k * 2.8;
      (lib.get('nav_green') as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + k * 2.8;
    },
    dispose() {
      for (const m of mats.values()) m.dispose();
      xray.dispose();
      ghost.dispose();
      hologram.dispose();
    },
  };
  return lib;
}

/**
 * 격납고 톤 환경맵 — 어두운 실내 + 천장 원형 조명(따뜻함) + 양옆 세로 패널(차가움) + 바닥 반사광.
 * RoomEnvironment 보다 금속이 '격납고 안에 있는' 느낌으로 반사된다.
 */
export function createHangarEnv(renderer: THREE.WebGLRenderer, mood: 'hangar' | 'space' | 'studio' = 'hangar'): THREE.Texture {
  const scene = new THREE.Scene();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const room = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: mood === 'space' ? '#020306' : '#16171b', side: THREE.BackSide }));
  scene.add(room);
  const add = (color: string, intensity: number, pos: [number, number, number], scale: [number, number, number]) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) }));
    m.position.set(...pos);
    m.scale.set(...scale);
    scene.add(m);
  };
  if (mood === 'hangar') {
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      add('#ffd9b0', 9, [Math.cos(a) * 5, 9, Math.sin(a) * 5], [2.2, 0.2, 0.7]);
    }
    add('#cfe0ff', 3.5, [-11, 3, -2], [0.3, 6, 3]);
    add('#cfe0ff', 3.5, [11, 3, 2], [0.3, 6, 3]);
    add('#ffcfa0', 2.0, [0, 3, -12], [8, 4, 0.3]);
    add('#3a3a3e', 1.0, [0, -3, 0], [30, 0.2, 30]);
    add('#ffb070', 1.2, [0, -1, 12], [10, 1, 0.3]);
  } else if (mood === 'studio') {
    add('#ffffff', 6, [0, 10, 0], [8, 0.2, 8]);
    add('#ffe7cc', 4, [-9, 4, 4], [0.3, 5, 5]);
    add('#d6e6ff', 3, [9, 3, -3], [0.3, 4, 4]);
    add('#444', 1, [0, -4, 0], [30, 0.2, 30]);
  } else {
    add('#fff4e0', 18, [30, 6, 10], [2, 2, 2]);
    add('#3a6db8', 1.2, [0, -14, 0], [40, 0.5, 40]);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.035);
  pm.dispose();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose();
  });
  return rt.texture;
}
