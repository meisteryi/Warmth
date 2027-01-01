/** 강설·융설 경과 시간 ↔ 적설량 (순수 함수, 같은 입력이면 항상 같은 값) */
import { MELT_CURVE, SNOW_POINTS } from './config';

function lerpTable(t: [number, number][], x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][0]) {
      const [x0, y0] = t[i - 1];
      const [x1, y1] = t[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return t[t.length - 1][1];
}

/** 지정한 점을 정확히 지나면서 꺾이지도, 되내려가지도 않는 곡선 (단조 3차 보간)의 점별 기울기 */
const SLOPES = (() => {
  const P = SNOW_POINTS;
  const d = P.slice(1).map(([x, y], i) => (y - P[i][1]) / (x - P[i][0]));
  return P.map((_, i) => (i === 0 ? d[0] : i === P.length - 1 ? d[i - 1] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
})();

/** 눈 예보일 전날 00시부터 지난 시간(0~48h) → 평균 적설 높이(px) */
export function depthAfterSnow(hours: number): number {
  const P = SNOW_POINTS;
  if (hours <= 0) return P[0][1];
  for (let i = 1; i < P.length; i++) {
    if (hours > P[i][0]) continue;
    const [x0, y0] = P[i - 1];
    const [x1, y1] = P[i];
    const w = x1 - x0;
    const u = (hours - x0) / w;
    const a = u * u * (3 - 2 * u);
    return y0 + (y1 - y0) * a + w * (SLOPES[i - 1] * u * (1 - u) * (1 - u) - SLOPES[i] * u * u * (1 - u));
  }
  return P[P.length - 1][1];
}

/** depthAfterSnow 의 역함수 */
export function hoursForDepth(depth: number): number {
  let lo = 0;
  let hi = SNOW_POINTS[SNOW_POINTS.length - 1][0];
  if (depth >= depthAfterSnow(hi)) return hi;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (depthAfterSnow(m) < depth) lo = m;
    else hi = m;
  }
  return hi;
}

export const remainAfterMelt = (hours: number) => lerpTable(MELT_CURVE, hours);
/** 이미 쌓인 눈 위에 hours 만큼 더 내렸을 때 */
export const addSnow = (depth: number, hours: number) => depthAfterSnow(hoursForDepth(depth) + hours);

/** 남은 비율 → 녹은 정도(0~1). 모양(빈틈 · 처짐 · 눈사람)에만 쓰고 적설량에는 영향을 주지 않는다 */
export const meltShape = (remain: number) =>
  lerpTable([[0, 1], [0.25, 1], [0.55, 0.7], [0.8, 0.4], [1, 0]], remain);
