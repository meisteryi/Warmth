/** 겨울 시즌 디자인 설정값 (시안 기준) */
export type SnowCardId = 'days' | 'recap' | 'diary' | 'question' | 'gratitude' | 'prompt' | 'archive';

/**
 * factor: 공통 적설량 대비 비율, maxPeak: 가장 높은 눈더미 상한(px)
 * 카드 간격은 24px(space-y-6), 글감 ↔ 서재만 16px(gap-4)이라 서재 카드의 상한이 더 낮다.
 */
export const SNOW_CARDS: Record<SnowCardId, { factor: number; maxPeak: number }> = {
  days: { factor: 1, maxPeak: 22 },
  recap: { factor: 0.72, maxPeak: 15 },
  diary: { factor: 0.97, maxPeak: 20 },
  question: { factor: 0.92, maxPeak: 20 },
  gratitude: { factor: 0.95, maxPeak: 20 },
  prompt: { factor: 0.86, maxPeak: 18 },
  archive: { factor: 0.7, maxPeak: 13 },
};

export const SNOW_PROFILE_VERSION = 2;
export const MAX_DEPTH = 18;

/** 눈 예보일 전날 00시부터 지난 시간(h) → 평균 적설 높이(px). 0~24h 가 전날, 24~48h 가 당일 */
export const SNOW_POINTS: [number, number][] = [
  [0, 0], [6, 2], [12, 4], [18, 6], [24, 9], [30, 12], [36, 15], [42, 16], [48, MAX_DEPTH],
];
/** 예보가 늦게 추가되어 기준 곡선보다 낮을 때 따라잡는 속도(px/h). 정오에 추가되면 자정에 18px */
export const CATCH_UP_PER_HOUR = 1.5;

/** 눈사람: [눈덩이가 보이기 시작하는 적설량, 완성되는 적설량] */
export const SNOWMEN: [number, number][] = [[4.5, 7.5], [9.5, 12]];
/** 두 눈사람 사이의 하트가 나타나는 · 사라지는 적설량 */
export const HEART: [number, number] = [16, 15.5];

/** 융설 시작 후 경과 시간(h) → 남은 비율 */
export const MELT_CURVE: [number, number][] = [
  [0, 1], [3, 0.92], [6, 0.8], [9, 0.68], [12, 0.55], [15, 0.4], [18, 0.25], [21, 0.1], [24, 0],
];
