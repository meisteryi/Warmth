import { EMOTIONS, type EmotionId, type EmotionWeight } from './emotions';

export type EmotionIntensities = Partial<Record<EmotionId, number>>;
export const MIN_RENDER_INTENSITY = 15;
const emotionIds = Object.keys(EMOTIONS) as EmotionId[];

export function parseIntensities(value: unknown): EmotionIntensities | null {
  if (!Array.isArray(value) || value.length > emotionIds.length) return null;
  const intensities: EmotionIntensities = {};
  for (const entry of value) {
    if (!entry || typeof entry.id !== 'string' || !Object.hasOwn(EMOTIONS, entry.id) ||
        Object.hasOwn(intensities, entry.id) || typeof entry.intensity !== 'number' ||
        !Number.isFinite(entry.intensity) || entry.intensity < 0 || entry.intensity > 100) return null;
    intensities[entry.id as EmotionId] = entry.intensity;
  }
  return intensities;
}

export function renderIntensities(intensities: EmotionIntensities): EmotionWeight[] {
  const selected = emotionIds.map((id) => ({ id, strength: intensities[id] ?? 0 }))
    .filter(({ strength }) => Number.isFinite(strength) && strength >= MIN_RENDER_INTENSITY && strength <= 100)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 4);
  const sum = selected.reduce((total, { strength }) => total + strength, 0);
  return selected.map(({ id, strength }) => ({ id, weight: strength / sum }));
}

export type IntensityResult = {
  schemaVersion: 2;
  status: 'completed';
  confidence: 'low' | 'medium' | 'high';
  intensities: EmotionIntensities;
};

export function validateIntensityResult(value: unknown): IntensityResult | null {
  if (!value || typeof value !== 'object') return null;
  const { schemaVersion, status, confidence, intensities } = value as Record<string, unknown>;
  if (schemaVersion !== 2 || status !== 'completed' ||
      (confidence !== 'low' && confidence !== 'medium' && confidence !== 'high')) return null;
  const parsed = parseIntensities(intensities);
  return parsed && { schemaVersion, status, confidence, intensities: parsed };
}
