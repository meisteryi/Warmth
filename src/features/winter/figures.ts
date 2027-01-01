import { clamp } from './render/noise';
import type { FigureScene } from './render/snowman';

export const FIGURE_W = 66;
export const FIGURE_H = 40;

/**
 * 적설량 → 함께한 일수 카드 위 장식.
 * 0~5 없음 / 6~8 눈덩이 / 9~12 한 마리 / 13~16 두 마리 / 17~18 하트
 * melt > 0 이면 눈사람이 납작한 눈덩이로 돌아간다.
 */
export function figuresForDepth(depth: number, melt = 0): FigureScene | null {
  const base = { width: FIGURE_W, height: FIGURE_H, mound: true };
  if (melt > 0) {
    if (depth <= 1.2) return null;
    const m = clamp(melt);
    if (m >= 0.85) {
      const k = clamp(depth / 4.5, 0.35, 1);
      return { ...base, figures: [{ kind: 'ball', x: 23, height: 8.5 * k, seed: 3 }, { kind: 'ball', x: 42, height: 10 * k, seed: 8 }] };
    }
    return {
      ...base,
      figures: [
        { kind: 'snowman', x: 21, height: 26 * (1 - 0.12 * m), scarf: 'burgundy', arms: 'left', tilt: 0.1, turn: 0.22, melt: m, seed: 3 },
        { kind: 'snowman', x: 43, height: 29 * (1 - 0.12 * m), scarf: 'khaki', arms: 'right', tilt: -0.1, turn: -0.3, melt: m, seed: 8 },
      ],
    };
  }
  if (depth < 6) return null;
  if (depth < 9)
    return {
      ...base,
      figures: [{ kind: 'ball', x: 25, height: 11, seed: 3 }, ...(depth >= 7 ? [{ kind: 'ball' as const, x: 38, height: 7.5, seed: 8 }] : [])],
    };
  if (depth < 13) return { ...base, figures: [{ kind: 'snowman', x: 32, height: 27, scarf: 'burgundy', tilt: 0.12, turn: -0.12, seed: 3 }] };
  return {
    ...base,
    figures: [
      { kind: 'snowman', x: 21, height: 26.5, scarf: 'burgundy', arms: 'left', tilt: 0.12, turn: 0.22, seed: 3 },
      { kind: 'snowman', x: 43.5, height: 29.5, scarf: 'khaki', arms: 'right', tilt: -0.1, turn: -0.32, seed: 8 },
    ],
    heart: depth >= 17 ? { x: 32, y: 8, size: 7.4 } : undefined,
  };
}
