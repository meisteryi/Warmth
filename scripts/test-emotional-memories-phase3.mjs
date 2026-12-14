import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { alias: { '@': resolve('src') } });
const { assignedOrbVariant } = await jiti.import('../src/features/memory-orbs/variant.ts');
const { renderIntensities, validateIntensityResult } = await jiti.import('../src/features/emotional-memories/intensities.ts');
const { analyzeDiaryIntensities } = await jiti.import('../src/features/emotional-memories/analysis.server.ts');
const { orbRecordFromPiece } = await jiti.import('../src/features/memory-orbs/records.ts');
const { highlightToolbarPosition } = await jiti.import('../src/features/emotional-memories/highlightPosition.ts');
const { records, previewPiece } = await jiti.import('../src/preview/emotional-memories/orbData.ts');
const distribution = { nebula: 0, ribbon: 0, living: 0 };
for (let i = 0; i < 12000; i++) distribution[assignedOrbVariant('fictional-diary-' + i)]++;
assert.ok(Object.values(distribution).every((count) => count > 3800 && count < 4200));
const pieces = records.slice(0, 60).map((record) => previewPiece(record, 'mixed', true));
assert.equal(new Set(pieces.map((item) => orbRecordFromPiece(item).emotionStyle)).size, 3);
for (const piece of pieces) {
  const look = orbRecordFromPiece(piece);
  assert.equal(look.emotionStyle, assignedOrbVariant(look.id));
  assert.equal(orbRecordFromPiece({ ...piece, emotions: [{ id: 'love', weight: 1 }], photoUrl: 'new' }).emotionStyle, look.emotionStyle);
  assert.equal(orbRecordFromPiece({ ...piece, sealed: true }).emotionStyle, undefined);
  assert.equal(orbRecordFromPiece({ ...piece, emotions: undefined }).emotionStyle, undefined);
}
const payload = (intensities) => ({ schemaVersion: 2, status: 'completed', confidence: 'high', intensities });
assert.equal(validateIntensityResult(payload([{ id: 'love', intensity: 101 }])), null);
assert.equal(validateIntensityResult(payload([{ id: 'toString', intensity: 90 }])), null);
assert.equal(validateIntensityResult(payload([{ id: 'love', intensity: 10 }, { id: 'love', intensity: 19 }])), null);
assert.deepEqual(renderIntensities({ love: 0, hope: 14 }), []);
const scores = renderIntensities({ love: 90, happiness: 80, longing: 40, serenity: 20, relief: 15 });
assert.equal(scores.length, 4);
assert.equal(scores[0].weight, 90 / 230);
assert.ok(Math.abs(scores.reduce((sum, { weight }) => sum + weight, 0) - 1) < 1e-9);
const fakeDiaries = records.slice(0, 60);
for (const diary of fakeDiaries) {
  const answer = payload(Object.entries(diary.intensities).map(([id, intensity]) => ({ id, intensity })));
  const result = await analyzeDiaryIntensities(diary.content, 'test-only', async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.deepEqual(request.contents[0].parts, [{ text: diary.content }]);
    assert.equal(request.generationConfig.responseJsonSchema.properties.schemaVersion.enum[0], 2);
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answer) }] } }] });
  });
  assert.deepEqual(result.result.intensities, diary.intensities);
}
const viewport = { left: 10, top: 40, width: 375, height: 500 };
const size = { width: 278, height: 54 };
const safe = { left: 12, right: 12, bottom: 24 };
assert.deepEqual(highlightToolbarPosition({ left: 20, right: 60, bottom: 140 }, viewport, size, safe), { left: 22, top: 158, docked: false });
assert.deepEqual(highlightToolbarPosition({ left: 320, right: 380, bottom: 510 }, viewport, size, safe), { left: 95, top: 462, docked: true });
console.log('Variants:', distribution, '60 synthetic structured-response mocks, normalization and viewport positioning passed.');

const { PageTextures } = await jiti.import('../src/features/memory-bookshelf/render/pageTextures.ts');
const pages = ['A sentence.', 'B sentence.', 'C sentence.'].map((text, index) => ({
  index, recordIds: ['fixture'], items: [{ t: 'text', role: 'body', text, src: { rec: 'fixture', start: index * 12 } }],
}));
const targets = [];
const textures = Object.assign(Object.create(PageTextures.prototype), {
  o: { book: { pages } },
  map: new Map(pages.map((page) => [page.index, { tier: 2 }])),
  schedule: (page) => targets.push(page),
});
const verse = 'A sentence.\nB sentence.\nC sentence.';
assert.equal(textures.updateDiaryHighlights('fixture', verse, [{ start: 13, end: 20, color: 'sage' }]), 1);
assert.deepEqual(targets, [1]);
assert.deepEqual(pages[1].items[0].highlights, [{ start: 1, end: 8, color: 'sage' }]);
assert.equal(textures.updateDiaryHighlights('fixture', 'modified source', []), 0);
assert.equal(textures.updateDiaryHighlights('fixture', verse, []), 1);
assert.deepEqual(targets, [1, 1]);
console.log('Reader marks update only the changed page texture and reject stale layout text.');

if (process.env.WARMTH_EMOTIONS_TEST_GEMINI_KEY) {
  const real = await analyzeDiaryIntensities('오늘은 가상의 소설 속 인물이 친구에게 고마웠지만 작별 때문에 조금 슬펐다. 나는 그 이야기를 읽고 감동했다.', process.env.WARMTH_EMOTIONS_TEST_GEMINI_KEY);
  console.log('One gated synthetic Gemini call:', {
    model: real.modelVersion, inputTokens: real.inputTokens, outputTokens: real.outputTokens, thinkingTokens: real.thinkingTokens,
  });
}
