/**
 * 기억구슬 디자인 방향 A · B · C
 * 세 디자인은 같은 셰이더 프로그램을 공유하고 (셰이더 variant 증가 없음) 재질 파라미터만 다르다.
 * 단, 파라미터가 투명도 · 내부 공간감 · 입자 · 빛의 흐름 · 반사 표현을 각각 실제로 바꾸도록 설계했다.
 */

export type OrbDesignId = 'A' | 'B' | 'C';

export interface OrbTuning {
  /** 유리 투명도 — 구슬 너머가 비치는 정도 */
  clarity: number;
  /** 표면 거칠기 (반사의 번짐) */
  rough: number;
  /** 굴절률 */
  ior: number;
  /** 무지갯빛(박막 간섭) 강도 */
  irid: number;
  /** 기억의 빛(핵 · 리본) 밝기 */
  core: number;
  /** 내부 색 구름 밀도 */
  density: number;
  /** 별가루 밀도 */
  stars: number;
  /** 별가루 크기 */
  starSize: number;
  /** 반짝임 속도 */
  twinkle: number;
  /** 내부 빛 흐름 속도 */
  flow: number;
  /** 내부 발광 · 선택 시 오라 */
  glow: number;
  /** 환경 조명 세기 */
  env: number;
  /** 오팔 유백색 산란 */
  opal: number;
  /** 빛의 리본 비중 */
  ribbon: number;
  /** 성운 비중 */
  nebula: number;
  /** 채도 */
  sat: number;
  /** 구슬 너머 밝기 (낮을수록 깊은 공간감 · 별이 또렷) */
  through: number;
  /** 병 유리 불투명도 */
  jarOpacity: number;
}

export interface OrbDesign {
  id: OrbDesignId;
  name: string;
  en: string;
  summary: string;
  tuning: OrbTuning;
}

export const ORB_DESIGNS: Record<OrbDesignId, OrbDesign> = {
  A: {
    id: 'A',
    name: '별빛 유리',
    en: 'Starlight Glass',
    summary: '가장 맑고 투명. 깊은 공간 속 작은 별가루와 은은한 빛',
    tuning: { clarity: 0.95, rough: 0.02, ior: 1.52, irid: 0.22, core: 0.95, density: 0.32, stars: 0.6, starSize: 1.0, twinkle: 1.2, flow: 0.35, glow: 1.0, env: 1.0, opal: 0, ribbon: 0.35, nebula: 0.75, sat: 1.0, through: 0.56, jarOpacity: 0.5 },
  },
  B: {
    id: 'B',
    name: '달콤한 오팔',
    en: 'Sweet Opal',
    summary: '유백색과 투명함의 조합. 각도마다 핑크 · 라벤더 · 골드가 비치는 진주 광택, 흐르는 빛의 리본',
    tuning: { clarity: 0.6, rough: 0.06, ior: 1.47, irid: 0.95, core: 0.95, density: 0.6, stars: 0.22, starSize: 0.9, twinkle: 0.8, flow: 0.45, glow: 1.0, env: 1.05, opal: 0.62, ribbon: 1.15, nebula: 0.4, sat: 0.92, through: 0.8, jarOpacity: 0.5 },
  },
  C: {
    id: 'C',
    name: '살아 있는 기억',
    en: 'Living Memory',
    summary: '풍부한 내부 색과 중심에서 천천히 흐르는 빛. 감정 색이 가장 또렷',
    tuning: { clarity: 0.72, rough: 0.03, ior: 1.5, irid: 0.3, core: 1.3, density: 1.1, stars: 0.32, starSize: 1.0, twinkle: 1.0, flow: 0.6, glow: 1.15, env: 0.95, opal: 0.1, ribbon: 0.6, nebula: 1.2, sat: 1.15, through: 0.6, jarOpacity: 0.5 },
  },
};

export const ORB_DESIGN_IDS: OrbDesignId[] = ['A', 'B', 'C'];

/** 조정 패널 슬라이더 정의 (프리뷰 전용) */
export const TUNING_SLIDERS: { key: keyof OrbTuning; label: string; min: number; max: number; step: number }[] = [
  { key: 'clarity', label: '유리 투명도', min: 0, max: 1, step: 0.01 },
  { key: 'rough', label: 'roughness', min: 0, max: 0.3, step: 0.005 },
  { key: 'ior', label: 'IOR', min: 1.2, max: 1.9, step: 0.01 },
  { key: 'irid', label: 'iridescence', min: 0, max: 1.2, step: 0.01 },
  { key: 'core', label: '내부 빛 강도', min: 0, max: 2.5, step: 0.01 },
  { key: 'density', label: '내부 색 밀도', min: 0, max: 2, step: 0.01 },
  { key: 'stars', label: '별가루 수', min: 0, max: 1, step: 0.01 },
  { key: 'starSize', label: '입자 크기', min: 0.4, max: 2, step: 0.01 },
  { key: 'twinkle', label: '반짝임 속도', min: 0, max: 3, step: 0.01 },
  { key: 'flow', label: '빛 흐름 속도', min: 0, max: 2, step: 0.01 },
  { key: 'glow', label: 'glow 강도', min: 0.3, max: 2, step: 0.01 },
  { key: 'env', label: '환경 조명', min: 0.3, max: 2, step: 0.01 },
  { key: 'opal', label: '오팔 유백색', min: 0, max: 1, step: 0.01 },
  { key: 'ribbon', label: '빛의 리본', min: 0, max: 2, step: 0.01 },
  { key: 'nebula', label: '성운', min: 0, max: 2, step: 0.01 },
  { key: 'sat', label: '채도', min: 0.4, max: 1.6, step: 0.01 },
  { key: 'through', label: '구슬 너머 밝기', min: 0.2, max: 1.2, step: 0.01 },
  { key: 'jarOpacity', label: '병 불투명도', min: 0, max: 1, step: 0.01 },
];

export function tuningOf(id: OrbDesignId): OrbTuning {
  return { ...ORB_DESIGNS[id].tuning };
}

/**
 * 앱 기본 디자인 — 사용자가 프리뷰에서 최종 선택하기 전까지의 임시값 (운영 반영 전 확정 필요)
 * C(살아 있는 기억)가 감정 색 구분이 가장 또렷하고 원래 기억구슬 개념에 가장 가깝다.
 */
export const DEFAULT_ORB_DESIGN: OrbDesignId = 'C';
