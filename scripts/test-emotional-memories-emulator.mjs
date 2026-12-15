import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { createJiti } from 'jiti';
import { initializeApp as clientApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDocFromServer, initializeFirestore, serverTimestamp, setDoc, terminate } from 'firebase/firestore';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const endpoint = '127.0.0.1:8187';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, endpoint);
const projectId = 'demo-warmth-emotional';
const jiti = createJiti(import.meta.url, { alias: { '@': resolve('src') } });
const { runDiaryIntensityJob } = await jiti.import('../src/features/emotional-memories/analysisJobs.server.ts');
const { emotionalStore } = await jiti.import('../src/features/emotional-memories/store.ts');
const admin = initializeApp({ projectId }, 'isolated-emotional-test');
const server = getFirestore(admin);
const clients = [];
const room = '353353';
const diary = 'fictional-' + Date.now();
const root = `rooms/${room}/emotionalAccess/${diary}`;
function device(uid, name = uid) {
  const app = clientApp({ projectId, apiKey: 'demo-only' }, name);
  const database = initializeFirestore(app, { experimentalForceLongPolling: true });
  connectFirestoreEmulator(database, '127.0.0.1', 8187, uid ? { mockUserToken: { sub: uid } } : {});
  clients.push(database);
  return [database, emotionalStore(database, { room, diary, salt: 'fictional-random-room-salt', userUid: uid || '' })];
}
const [authorDb, author] = device('author');
const [readerDb, reader] = device('reader');
const [, outside] = device('outsider');
const [anonymousDb] = device('', 'anonymous');
const [reader2Db] = device('reader', 'reader-second-device');
const path = `${root}/emotions/current`;
const highlight = `${root}/highlights/one`;
const deny = (operation) => assert.rejects(operation, /permission|denied/i);

try {
  await server.doc(`rooms/${room}/diaries/${diary}`).set({ title: 'fictional' });
  await server.doc(root).set({ authorUid: 'author', recipientUid: 'reader', opened: false });
  await author.save('emotions', 'current', { intensities: { love: 90 } });
  assert.equal(Object.hasOwn((await server.doc(path).get()).data(), 'intensities'), false);
  await deny(getDocFromServer(doc(readerDb, path)));
  await deny(getDocFromServer(doc(anonymousDb, path)));
  await deny(outside.save('emotions', 'current', {}));
  await deny(reader.save('highlights', 'one', { quote: 'sealed' }));
  await deny(setDoc(doc(readerDb, root), { authorUid: 'author', recipientUid: 'reader', opened: true }));
  await server.doc(root).update({ opened: true });
  assert.equal((await getDocFromServer(doc(readerDb, path))).exists(), true);
  await deny(reader.save('emotions', 'current', {}));
  await deny(author.save('highlights', 'one', {}));
  await deny(setDoc(doc(readerDb, highlight), { schemaVersion: 2, ownerUid: 'reader', ciphertext: 'plaintext', updatedAt: serverTimestamp() }));
  await reader.save('highlights', 'one', { quote: '가상 문장', comment: '가상 코멘트' });
  assert.equal((await getDocFromServer(doc(reader2Db, highlight))).exists(), true);
  assert.doesNotMatch(JSON.stringify((await server.doc(highlight).get()).data()), /가상 문장|가상 코멘트/);
  let off = () => {};
  try {
    const receive = new Promise((resolve, reject) => {
      off = author.watchHighlights((payload) => payload, (rows) => { if (rows.length) resolve(rows); }, reject);
    });
    const timer = setTimeout(() => process.exit(2), 10000);
    try { assert.deepEqual(await receive, [{ quote: '가상 문장', comment: '가상 코멘트' }]); }
    finally { clearTimeout(timer); }
  } finally { off(); }
  await deny(author.remove('highlights', 'one'));
  await reader.remove('highlights', 'one');
  assert.equal((await getDocFromServer(doc(authorDb, highlight))).exists(), false);
  await server.doc(`rooms/${room}/diaries/${diary}`).delete();
  await deny(getDocFromServer(doc(authorDb, path)));
  const consentGeneration = 'fixture-1';
  const input = { room, diary: diary + '-ai', uid: 'author', body: 'A fictional day together.', salt: 'synthetic-room-salt', consentGeneration };
  const inputHash = createHash('sha256').update(input.body).digest('hex');
  const prefs = server.doc(`rooms/${room}/emotionalConsent/${input.uid}`);
  await prefs.set({ enabled: true, generation: consentGeneration });
  await server.doc(`rooms/${room}/diaries/${input.diary}`).set({ title: 'fictional' });
  const receipt = server.doc(`rooms/${room}/emotionalAccess/${input.diary}`);
  await receipt.set({ authorUid: 'author', recipientUid: 'reader', opened: false, contentVersion: inputHash });
  let providerCalls = 0;
  const response = () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({
    schemaVersion: 2, status: 'completed', confidence: 'high', intensities: [{ id: 'happiness', intensity: 90 }],
  }) }] } }] });
  let release;
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  const running = runDiaryIntensityJob(server, input, 'fake-key', async () => {
    providerCalls++;
    started();
    await new Promise((resolve) => { release = resolve; });
    return response();
  });
  await startedPromise;
  assert.equal(await runDiaryIntensityJob(server, input, 'fake-key', async () => { providerCalls++; return response(); }), 'pending');
  release();
  assert.equal(await running, 'completed');
  assert.equal(await runDiaryIntensityJob(server, input, 'fake-key', async () => { providerCalls++; return response(); }), 'skipped');
  assert.equal(await runDiaryIntensityJob(server, { ...input, uid: 'reader' }, 'fake-key', async () => { providerCalls++; return response(); }), 'superseded');
  assert.equal(providerCalls, 1);
  assert.equal((await receipt.collection('emotions').doc('current').get()).data().source, 'AI');
  await prefs.update({ enabled: false });
  assert.equal(await runDiaryIntensityJob(server, input, 'fake-key', async () => { providerCalls++; return response(); }), 'superseded');
  assert.equal(providerCalls, 1);
  for (const scenario of ['manual', 'edited', 'deleted', 'withdrawn', 'opened']) {
    const uid = 'author-' + scenario;
    const race = { ...input, diary: input.diary + '-' + scenario, uid };
    const raceDiary = server.doc(`rooms/${room}/diaries/${race.diary}`);
    const raceAccess = server.doc(`rooms/${room}/emotionalAccess/${race.diary}`);
    const raceConsent = server.doc(`rooms/${room}/emotionalConsent/${uid}`);
    const raceOutput = raceAccess.collection('emotions').doc('current');
    await raceDiary.set({ title: 'fictional', content: 'synthetic-content-v1', isWaxBroken: false });
    await raceAccess.set({ authorUid: uid, recipientUid: 'reader', opened: false, contentVersion: inputHash });
    await raceConsent.set({ enabled: true, generation: consentGeneration });
    let releaseProvider;
    let startProvider;
    const inFlight = new Promise((resolve) => { startProvider = resolve; });
    const result = runDiaryIntensityJob(server, race, 'fake-key', async () => {
      startProvider();
      await new Promise((resolve) => { releaseProvider = resolve; });
      return response();
    });
    await inFlight;
    if (scenario === 'manual') await raceOutput.set({ source: 'MANUAL', ciphertext: 'fictional-marker' });
    if (scenario === 'edited') await raceDiary.update({ content: 'synthetic-content-v2' });
    if (scenario === 'deleted') await raceDiary.delete();
    if (scenario === 'withdrawn') await raceConsent.update({ enabled: false });
    if (scenario === 'opened') await raceDiary.update({ isWaxBroken: true });
    releaseProvider();
    assert.equal(await result, scenario === 'opened' ? 'completed' : 'superseded', scenario);
    assert.equal((await raceOutput.get()).data()?.source, scenario === 'manual' ? 'MANUAL' : scenario === 'opened' ? 'AI' : undefined);
  }
  console.log('Emulator: five in-flight editing, deletion, consent and opening cases passed.');
  console.log('Emulator: atomic job claim, cached result, author verification and consent withdrawal passed.');
  console.log('Emulator: authenticated ownership, sealed reads, encrypted persistence, second device, listener, deletion passed.');
} finally {
  await Promise.all(clients.map((db) => terminate(db)));
  await deleteApp(admin);
}
