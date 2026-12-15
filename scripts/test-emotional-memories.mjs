import assert from 'node:assert/strict';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url);
const { createAnchor, resolveHighlights } = await jiti.import('../src/features/emotional-memories/highlights.ts');
const { normalizeEmotions, validateEmotionResult } = await jiti.import('../src/features/emotional-memories/emotions.ts');
const { analyzeDiaryEmotions } = await jiti.import('../src/features/emotional-memories/analysis.server.ts');
const { orbRecordFromPiece } = await jiti.import('../src/features/memory-orbs/records.ts');

const body = '첫 문장! 😊\n너의 편지.\n이어서 읽으니 고마웠어.\n너의 편지.\n마지막 줄.';
const quote = '너의 편지.';
const start = body.lastIndexOf(quote);
const anchor = await createAnchor(body, start, start + quote.length);
const mark = { id: 'abc', diaryId: 'diary', creatorId: 'me', anchor, color: 'rose' };
assert.equal(anchor.quote, quote);
assert.equal((await resolveHighlights(body, [mark]))[0].start, start);
assert.equal((await resolveHighlights('앞부분 추가.\n' + body, [mark]))[0].start, start + '앞부분 추가.\n'.length);
assert.deepEqual(await resolveHighlights('어느 편지인지 알 수 없음. 너의 편지. 너의 편지.', [mark]), []);
assert.equal(await createAnchor(body, body.indexOf('😊') + 1, body.indexOf('😊') + 2), null);
const multiline = await createAnchor(body, body.indexOf('😊'), start + 1);
assert.ok(multiline.quote.includes('😊\n'));

const emotions = [{ id: 'love', weight: 0.2 }, { id: 'tired', weight: 0.6 }];
assert.ok(Math.abs(normalizeEmotions(emotions)[0].weight - 0.25) < 0.000001);
assert.equal(normalizeEmotions([emotions[0], emotions[0]]), null);
assert.equal(normalizeEmotions([{ id: 'toString', weight: 1 }]), null);
assert.equal(normalizeEmotions([{ id: 'sadness', weight: Infinity }]), null);
const result = { schemaVersion: 1, status: 'completed', confidence: 'medium', emotions };
assert.deepEqual(validateEmotionResult({ ...result, confidence: 'low' }).emotions, []);
assert.equal(validateEmotionResult({ ...result, schemaVersion: 2 }), null);

const sealed = orbRecordFromPiece({ id: 'same', title: 'secret', date: '', authorName: 'A', sealed: true, emotions, photoUrl: 'secret' });
assert.equal(sealed.mood, 'sealed');
assert.equal(sealed.title, '');
assert.equal(sealed.emotions, undefined);
assert.equal(sealed.photoUrl, undefined);

const analysis = await analyzeDiaryEmotions(body, 'mock-test-only', async (url, init) => {
  assert.match(url, /gemini-3\.5-flash-lite:generateContent$/);
  const payload = JSON.parse(init.body);
  assert.deepEqual(payload.contents, [{ role: 'user', parts: [{ text: body }] }]);
  assert.ok(payload.systemInstruction);
  return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(result) }] } }], usageMetadata: { promptTokenCount: 100 } });
});
assert.equal(analysis.inputTokens, 100);
await assert.rejects(analyzeDiaryEmotions(body, 'mock-test-only', async () => Response.json({
  candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'invalid response' }] } }],
})), /EMOTIONAL_ANALYSIS_INVALID_RESPONSE/);
console.log('Emotional memories anchor, schema, model adapter, and sealed projection checks passed.');
const { paginateBook } = await jiti.import('../src/features/memory-bookshelf/reader/paginate.ts');
const { getReaderCopy } = await jiti.import('../src/features/memory-bookshelf/reader/readerCopy.ts');
const long = ('오늘의 마음 😊 그리고 저녁의 빛.\nTake your time.\n').repeat(100);
const textMark = { start: 3, end: long.length - 4, color: 'lavender' };
const record = { id: 'd', kind: 'DIARY', monthKey: '2026-12', dateKey: '2026-12-12', tocTitle: '편지', tocDate: '12.12', sealed: false };
const content = { bookId: 'book', kind: 'DIARY', year: 2026, month: 12, lang: 'ko', title: '편지', monthTitle: '12월',
  names: { me: '지우', partner: '하린' }, status: 'IN_PROGRESS' };
const options = { pageW: 1000, pageH: 1500, measure: (s) => s.length * 23, copy: getReaderCopy('ko') };
const withMark = paginateBook({ ...content, records: [{ ...record, blocks: [{ t: 'para', text: long, highlights: [textMark] }] }] }, options);
const withoutMark = paginateBook({ ...content, records: [{ ...record, blocks: [{ t: 'para', text: long }] }] }, options);
assert.deepEqual(withMark.pages.map((p) => p.plain), withoutMark.pages.map((p) => p.plain));
const markedPages = withMark.pages.filter((p) => p.items.some((item) => item.highlights?.length));
assert.ok(markedPages.length > 1);
assert.equal(markedPages[0].items.find((item) => item.highlights)?.highlights[0].start, 3);
console.log('Multi-page highlights preserve pagination and use line-relative text offsets.');
