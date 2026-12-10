/**
 * 기억구슬 디자인 — 사용자가 C(살아 있는 기억)를 기본 방향으로 확정 (2026-12-10).
 * C1 = 확정 당시의 C 그대로 (보존), C2 = 투명도 · 유리 광택 강화, C3 = C2 + 내부 사진 투영 · 영롱한 반짝임
 * 세 디자인은 같은 셰이더 프로그램을 공유하고 재질 파라미터만 다르다. 새 표현(gloss · clear · glint · photo)은
 * 값이 0이면 셰이더에서 완전히 꺼지므로 C1 은 이전 C 와 같은 결과를 낸다.
 */

export type OrbDesignId = 'C1' | 'C2' | 'C3';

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
  /** 유리 광택: 선명한 이중 하이라이트 · 안쪽 빛 모임(커스틱) · 가장자리 무지갯빛 */
  gloss: number;
  /** 맑음: 안쪽 색을 중심에 모으고 가장자리를 투명하게, 구슬 너머 방을 굴절해 비춤 (뿌연 사탕 느낌 감소) */
  clear: number;
  /** 표면 반짝임(시점 · 회전에 따라 나타나는 유리 표면의 작은 빛) + 가끔 선명해지는 내부 별빛 */
  glint: number;
  /** 병 속 구슬의 내부 사진 투영 세기 (0 = 꺼낸 구슬에서만 사진) */
  photo: number;
}

export interface OrbDesign {
  id: OrbDesignId;
  name: string;
  en: string;
  summary: string;
  tuning: OrbTuning;
}

export const ORB_DESIGNS: Record<OrbDesignId, OrbDesign> = {
  C1: {
    id: 'C1',
    name: '현재 C',
    en: 'Living Memory',
    summary: '확정 당시의 C 그대로: 풍부한 내부 색과 중심에서 천천히 흐르는 빛',
    tuning: { clarity: 0.72, rough: 0.03, ior: 1.5, irid: 0.3, core: 1.3, density: 1.1, stars: 0.32, starSize: 1.0, twinkle: 1.0, flow: 0.6, glow: 1.15, env: 0.95, opal: 0.1, ribbon: 0.6, nebula: 1.2, sat: 1.15, through: 0.6, jarOpacity: 0.5, gloss: 0, clear: 0, glint: 0, photo: 0 },
  },
  C2: {
    id: 'C2',
    name: '맑은 유리',
    en: 'Living Memory · Clear',
    summary: 'C 의 색감 + 더 맑은 유리 · 선명한 반사 · 중심과 가장자리의 깊이감',
    tuning: { clarity: 0.9, rough: 0.012, ior: 1.52, irid: 0.42, core: 1.3, density: 0.82, stars: 0.34, starSize: 1.0, twinkle: 0.9, flow: 0.55, glow: 1.1, env: 1.0, opal: 0.0, ribbon: 0.65, nebula: 1.15, sat: 1.12, through: 0.62, jarOpacity: 0.5, gloss: 1.0, clear: 0.75, glint: 0.55, photo: 0 },
  },
  C3: {
    id: 'C3',
    name: '기억을 담은 보석',
    en: 'Living Memory · Jewel',
    summary: 'C2 + 병 속에서도 은은히 비치는 일기 사진 · 표면과 내부가 구분되는 영롱한 반짝임',
    // 사용자가 iPhone 프리뷰에서 직접 조정해 확정한 운영 값 (2026-12-10). 임의로 바꾸지 말 것
    tuning: { clarity: 0.15, rough: 0.15, ior: 1.54, irid: 0.64, core: 1.25, density: 0.74, stars: 0.27, starSize: 1.0, twinkle: 1.6, flow: 0.5, glow: 1.1, env: 1.0, opal: 0.13, ribbon: 0.97, nebula: 1.29, sat: 1.3, through: 0.62, jarOpacity: 0.5, gloss: 1.0, clear: 0.81, glint: 1.0, photo: 0.88 },
  },
};

export const ORB_DESIGN_IDS: OrbDesignId[] = ['C1', 'C2', 'C3'];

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
  { key: 'gloss', label: '유리 광택', min: 0, max: 1.5, step: 0.01 },
  { key: 'clear', label: '맑음 · 깊이', min: 0, max: 1, step: 0.01 },
  { key: 'glint', label: '표면 반짝임', min: 0, max: 1.5, step: 0.01 },
  { key: 'photo', label: '병 속 사진 투영', min: 0, max: 1, step: 0.01 },
];

export function tuningOf(id: OrbDesignId): OrbTuning {
  return { ...ORB_DESIGNS[id].tuning };
}

/**
 * 운영 디자인 = C3 (사용자 최종 확정, 2026-12-10). C1 · C2 는 프리뷰 비교 · 향후 디자인 수정용으로만 남겨 둔다.
 */
export const DEFAULT_ORB_DESIGN: OrbDesignId = 'C3';
