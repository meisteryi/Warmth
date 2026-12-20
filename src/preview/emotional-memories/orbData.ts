import { EMOTIONS, type EmotionId, type EmotionStyle, type EmotionWeight } from '@/features/emotional-memories/emotions';
import { renderIntensities, type EmotionIntensities } from '@/features/emotional-memories/intensities';
import type { WaxPieceData } from '@/features/memory-jar-3d/types';
import { WEATHER_STAMPS } from '@/types/diary';
import { hashString, rng } from '@/features/memory-orbs/seed';

export const emotionIds = Object.keys(EMOTIONS) as EmotionId[];
export const requiredCases: EmotionWeight[][] = ([
  [['love', 50], ['happiness', 50]],
  [['love', 70], ['longing', 30]],
  [['sadness', 50], ['love', 50]],
  [['serenity', 60], ['loneliness', 40]],
  [['anger', 50], ['sadness', 50]],
  [['happiness', 50], ['sadness', 50]],
  [['love', 50], ['serenity', 50]],
  [['anxiety', 60], ['anticipation', 40]],
  [['tired', 70], ['gratitude', 30]],
  [['moved', 50], ['love', 50]],
  [['joy', 60], ['pride', 40]],
  [['flutter', 90], ['longing', 10]],
  [['love', 45], ['happiness', 35], ['longing', 20]],
  [['tired', 40], ['gratitude', 35], ['relief', 25]],
  [['flutter', 40], ['anxiety', 35], ['anticipation', 25]],
  [['sadness', 45], ['loneliness', 35], ['love', 20]],
  [['anger', 40], ['sadness', 35], ['relief', 25]],
  [['serenity', 40], ['gratitude', 30], ['love', 30]],
  [['joy', 40], ['pride', 35], ['anticipation', 25]],
  [['moved', 40], ['love', 35], ['gratitude', 25]],
  [['happiness', 34], ['sadness', 33], ['love', 33]],
  [['anxiety', 70], ['love', 20], ['relief', 10]],
  [['longing', 50], ['happiness', 30], ['serenity', 20]],
  [['anger', 34], ['serenity', 33], ['flutter', 33]],
  [['love', 40], ['happiness', 30], ['flutter', 20], ['longing', 10]],
  [['tired', 40], ['anxiety', 30], ['gratitude', 20], ['relief', 10]],
  [['sadness', 25], ['love', 25], ['happiness', 25], ['serenity', 25]],
  [['anger', 25], ['anxiety', 25], ['sadness', 25], ['relief', 25]],
  [['gratitude', 30], ['moved', 30], ['love', 20], ['happiness', 20]],
  [['joy', 35], ['pride', 25], ['anticipation', 25], ['flutter', 15]],
  [['loneliness', 55], ['longing', 20], ['love', 15], ['serenity', 10]],
  [['happiness', 25], ['love', 25], ['anxiety', 25], ['sadness', 25]],
  [['flutter', 40], ['longing', 25], ['anxiety', 20], ['anticipation', 15]],
  [['serenity', 55], ['gratitude', 20], ['moved', 15], ['love', 10]],
  [['anger', 40], ['tired', 30], ['gratitude', 20], ['relief', 10]],
  [['happiness', 40], ['sadness', 30], ['love', 20], ['loneliness', 10]],
] satisfies [EmotionId, number][][]).map((row) => row.map(([id, weight]) => ({ id, weight: weight / 100 })));

export const photoIds = ['sunset-river', 'portrait', 'latte', 'cherry'] as const;
const names = ['지우', '하린'];
const places = ['퇴근길에 들른 골목에서', '아침에 창문을 열고', '서점에서 집으로 돌아오면서', '커피가 식기를 기다리면서', '빨래를 개다가', '오래된 사진을 정리하면서', '버스 뒷자리에 앉아서', '저녁을 준비하면서', '동네 공원을 돌아 나오면서'];
const sentences: Record<EmotionId, string> = {
  happiness: '별일 없이 웃을 수 있어서 오늘은 참 행복했어.',
  love: '네가 내 편이라는 생각만으로도 마음이 다정해졌어.',
  flutter: '다음에 만날 일을 생각하니 자꾸 마음이 두근거렸어.',
  longing: '너와 나눴던 사소한 말들이 그리웠어.',
  sadness: '기대했던 일이 어긋나서 한동안 마음이 가라앉았어.',
  serenity: '잠깐 숨을 고르고 나니 주변이 조용하고 편안했어.',
  gratitude: '내 얘기를 끝까지 들어줘서 고마웠어.',
  anxiety: '아직 정해지지 않은 일들이 자꾸 마음에 걸렸어.',
  anger: '내 말을 가볍게 넘기는 일이 있었는데 생각할수록 화가 났어.',
  tired: '하루 종일 할 일이 이어져서 아무것도 더 하기 힘들었어.',
  loneliness: '문득 혼자 있는 시간이 길게 느껴졌어.',
  anticipation: '곧 함께할 일이 있다는 생각에 내일이 기다려져.',
  relief: '걱정했던 일이 잘 풀려서 그제야 숨이 놓였어.',
  pride: '미뤄 오던 일을 끝내고 나니 내 자신이 조금 대견했어.',
  joy: '엉뚱한 농담에 웃음이 터져서 한참 웃었어.',
  moved: '작은 마음을 알아봐 준 한마디가 오래 남았어.',
};

const weightPatterns: Record<number, number[][]> = {
  1: [[1]], 2: [[.9, .1], [.7, .3], [.6, .4], [.5, .5]],
  3: [[.7, .2, .1], [.45, .35, .2], [.34, .33, .33]],
  4: [[.55, .2, .15, .1], [.4, .3, .2, .1], [.25, .25, .25, .25]],
};

function makeRecord(index: number, weights: EmotionWeight[]) {
  const id = `warmth-emotion-${index + 1}`;
  const random = rng(hashString(id));
  const place = places[Math.floor(random() * places.length)];
  const photos = index % 5 < 2 ? [] : [`sample:${photoIds[index % photoIds.length]}`];
  if (index % 9 === 0) photos.push(`sample:${photoIds[(index + 1) % photoIds.length]}`);
  const date = new Date(Date.UTC(2026, 11, 14 - index, 11));
  const content = `${place} 오늘 하루를 돌아봤어.\n\n${weights.map(({ id }) => sentences[id]).join(' ')}`;
  const peak = 68 + Math.floor(random() * 33);
  const maxWeight = Math.max(...weights.map(({ weight }) => weight));
  const intensities: EmotionIntensities = Object.fromEntries(weights.map(({ id, weight }) => [id, Math.round(weight * peak / maxWeight)]));
  return {
    intensities, id, date, photos, content, title: `${place} 떠오른 마음`, emotions: weights.map((item) => ({ ...item })),
    author: names[index % 2], stamp: WEATHER_STAMPS[Math.floor(random() * WEATHER_STAMPS.length)],
  };
}

const cardinalities = [1, 2, 3, 4].flatMap((n, i) => Array.from({ length: [24, 42, 36, 18][i] }, () => n));
const order = rng(hashString('warmth-emotions-preview'));
for (let i = cardinalities.length - 1; i > 0; i--) {
  const j = Math.floor(order() * (i + 1));
  [cardinalities[i], cardinalities[j]] = [cardinalities[j], cardinalities[i]];
}
const used = [0, 0, 0, 0, 0];
export const records = Array.from({ length: 365 }, (_, index) => {
  const n = cardinalities[index % cardinalities.length];
  const sequence = used[n]++;
  const patterns = weightPatterns[n];
  const fixed = requiredCases.filter((row) => row.length === n)[sequence];
  const random = rng(hashString(`warmth-emotion-weights:${index}`));
  const pool = [...emotionIds];
  const weights = fixed ?? patterns[sequence % patterns.length].map((weight) => ({
    id: pool.splice(Math.floor(random() * pool.length), 1)[0], weight,
  }));
  return makeRecord(index, weights);
});
export type PreviewRecord = (typeof records)[number];
export const states = ['completed', 'pending', 'failed', 'disabled', 'legacy', 'sealed'] as const;
export type PreviewStatus = (typeof states)[number];

export function previewPiece(record: PreviewRecord, style: EmotionStyle | 'c3' | 'mixed', showPhoto: boolean, status: PreviewStatus = 'completed'): WaxPieceData {
  const sealed = status === 'sealed';
  const authorId = record.author === names[0] ? 'jiwoo' : 'harin';
  return {
    id: record.id, color: '#6B1724', label: '버건디', title: sealed ? '' : record.title,
    date: record.date.toISOString().slice(0, 10), authorName: record.author,
    shapeType: 'SEAL_COIN', size: 1, sealed,
    emotions: style !== 'c3' && status === 'completed' ? (style === 'mixed' ? renderIntensities(record.intensities) : record.emotions) : undefined,
    emotionStyle: style === 'c3' || style === 'mixed' ? undefined : style,
    diary: sealed ? undefined : {
      diaryId: record.id, authorId, authorName: record.author, recipientId: authorId === 'jiwoo' ? 'harin' : 'jiwoo',
      recipientName: authorId === 'jiwoo' ? names[1] : names[0], title: record.title, content: record.content,
      photos: showPhoto ? record.photos : [], stamp: record.stamp, waxColor: 'BURGUNDY',
      createdAt: record.date.toISOString(), isWaxBroken: true, mission: { type: 'TEXT', prompt: '', isCustom: false, isPassed: true },
    },
  };
}

export function emotionLabel(weights: readonly EmotionWeight[]) {
  return weights.map(({ id, weight }) => `${EMOTIONS[id][0]} ${Math.round(weight * 100)}`).join(' · ');
}
