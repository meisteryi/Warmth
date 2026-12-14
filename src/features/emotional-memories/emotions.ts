export const EMOTIONS = {
  happiness: ['행복', '#F3CB58'], love: ['사랑', '#EE80A8'], flutter: ['설렘', '#F4AC85'],
  longing: ['그리움', '#B197DC'], sadness: ['슬픔', '#6C9BD8'], serenity: ['평온', '#8CCDB8'],
  gratitude: ['감사', '#E7BA83'], anxiety: ['불안', '#9385C6'], anger: ['화남', '#DC7777'],
  tired: ['지침', '#B59B91'], loneliness: ['외로움', '#8295BA'], anticipation: ['기대', '#F3D89A'],
  relief: ['안도', '#B4D9B6'], pride: ['자부심', '#E6B86B'], joy: ['즐거움', '#F4A464'],
  moved: ['감동', '#E0B0DD'],
} as const;

export type EmotionId = keyof typeof EMOTIONS;
export type EmotionWeight = { id: EmotionId; weight: number };
export type EmotionStyle = 'nebula' | 'ribbon' | 'living' | 'before';
export type EmotionResult = {
  schemaVersion: 1;
  status: 'completed';
  emotions: EmotionWeight[];
  confidence: 'low' | 'medium' | 'high';
};

export function normalizeEmotions(value: unknown): EmotionWeight[] | null {
  if (!Array.isArray(value) || value.length > 4) return null;
  const seen = new Set<EmotionId>();
  let total = 0;
  const weights: EmotionWeight[] = [];
  for (const item of value) {
    if (!item || typeof item.id !== 'string' || !Object.hasOwn(EMOTIONS, item.id) ||
        typeof item.weight !== 'number' || !Number.isFinite(item.weight) || item.weight <= 0 ||
        item.weight > 1 || seen.has(item.id)) return null;
    seen.add(item.id);
    total += item.weight;
    weights.push({ id: item.id, weight: item.weight });
  }
  return weights.map(({ id, weight }) => ({ id, weight: weight / total }));
}

export function validateEmotionResult(value: unknown): EmotionResult | null {
  if (!value || typeof value !== 'object') return null;
  const { schemaVersion, status, emotions, confidence } = value as Record<string, unknown>;
  if (schemaVersion !== 1 || status !== 'completed' ||
      (confidence !== 'low' && confidence !== 'medium' && confidence !== 'high')) return null;
  const normalized = normalizeEmotions(emotions);
  if (!normalized) return null;
  return { schemaVersion, status, emotions: confidence === 'low' ? [] : normalized, confidence };
}
