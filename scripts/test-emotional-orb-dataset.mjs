import { createJiti } from 'jiti';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
const imp = createJiti(import.meta.url, { alias: { '@': resolve('src') } });
const { records, requiredCases, previewPiece } = await imp.import('../src/preview/emotional-memories/orbData.ts');
const { OrbPhysics } = await imp.import('../src/features/memory-orbs/physics.ts');
const { orbRecordFromPiece } = await imp.import('../src/features/memory-orbs/records.ts');
const { emotionChannels, orbLook } = await imp.import('../src/features/memory-orbs/palette.ts');

assert.equal(records.length, 365);
assert.equal(new Set(records.map(item => item.id)).size, 365);
assert.equal(new Set(records.slice(0, 120).flatMap(item => item.emotions.map(emotion => emotion.id))).size, 16);
assert.deepEqual([1, 2, 3, 4].map(n => records.slice(0, 120).filter(item => item.emotions.length === n).length), [24, 42, 36, 18]);
assert.equal(requiredCases.length, 36);
assert.equal(new Set(requiredCases.map(row => JSON.stringify(row))).size, 36);
const channelKeys = records.slice(0, 60).map(item => emotionChannels(item.emotions).join('/'));
assert.ok(new Set(channelKeys).size > 43);
assert.equal(new Set(records.slice(0, 120).map(item => orbLook(item.id, 'none').seed.join('/'))).size, 120);
const fakeSealed = orbRecordFromPiece(previewPiece(records[0], 'living', true, 'sealed'));
assert.equal(fakeSealed.emotions, undefined);
assert.equal(fakeSealed.photoUrls, undefined);
assert.ok(records.some(item => item.photos.length > 1));
for (const item of records) {
  assert.ok(Math.abs(item.emotions.reduce((sum, emotion) => sum + emotion.weight, 0) - 1) < .00001);
  assert.equal(new Set(item.emotions.map(emotion => emotion.id)).size, item.emotions.length);
}
console.log('Data, unique lanes/seeds, weighted QA fixtures and sealing passed.');

const ids = Array.from({ length: 365 }, (_, i) => `jh_${i}`);
const now = Date.now;
try {
  for (const step of [1/60, 1/30]) {
    for (const seed of [1, 23, 2026, 5150, 30000]) {
      const physics = new OrbPhysics();
      physics.setBodies(ids);
      const initial = physics.diagnostics();
      Date.now = () => seed;
      physics.triggerShake(1.4);
      let frames = 0;
      for (; frames < 720 && physics.update(step); frames++);
      const settled = physics.diagnostics();
      assert.equal(settled.outside, 0);
      console.log(JSON.stringify({ seed, step, initial, settled, frames, underOriginalThreshold: initial.maxOverlap < .06 && settled.maxOverlap < .06 }));
    }
  }
} finally {
  Date.now = now;
}
