import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createJiti } from 'jiti';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously, signOut } from 'firebase/auth';
import { getDocFromServer, doc, setDoc, updateDoc } from 'firebase/firestore';
import { initializeApp as adminApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = 'demo-warmth-receipts',
  room = '345678';
Object.assign(process.env, {
  NODE_ENV: 'test',
  GCLOUD_PROJECT: projectId,
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8297',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9297',
  NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: '127.0.0.1:8297',
  NEXT_PUBLIC_FIREBASE_EMULATOR_PROJECT_ID: projectId,
  EMOTIONAL_MEMORIES_ACCESS: 'true',
  NEXT_PUBLIC_SENTENCE_HIGHLIGHTS: 'true',
  NEXT_PUBLIC_COMPLEX_EMOTION_ORBS: 'false',
});
const sdk = initializeApp({ projectId, apiKey: 'demo-key', storageBucket: projectId + '.appspot.com' });
const auth = getAuth(sdk);
connectAuthEmulator(auth, 'http://127.0.0.1:9297', { disableWarnings: true });
const admin = getFirestore(adminApp({ projectId }));
const jiti = createJiti(import.meta.url, { alias: { '@': resolve('src') } });
const { db } = await jiti.import('../src/lib/firebase.ts');
const { saveDiaryToFirestore, updateMissionInFirestore, unsealDiaryInFirestore } =
  await jiti.import('../src/lib/roomService.ts');
const { emotionalRequest } = await jiti.import('../src/features/emotional-memories/client.ts');
const { POST } = await jiti.import('../src/app/api/emotional-memories/access/route.server.ts');
const { POST: analysis } = await jiti.import('../src/app/api/emotional-memories/analyze/route.server.ts');
const { emotionalStore } = await jiti.import('../src/features/emotional-memories/store.ts');
let calls = 0;
const original = globalThis.fetch;
let registration;
globalThis.fetch = (url, options) => {
  if (url === '/api/emotional-memories/access/') {
    const result = POST(new Request('http://localhost' + url, options));
    if (JSON.parse(options.body).action === 'register') registration = result;
    return result;
  }
  if (url === '/api/emotional-memories/analyze/')
    return analysis(new Request('http://localhost' + url, options));
  if (typeof url === 'string' && url.startsWith('https://generativelanguage.googleapis.com/')) {
    calls++;
    assert.equal(JSON.parse(options.body).contents[0].parts[0].text, 'fictional test day');
    return Response.json({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              {
                text: JSON.stringify({
                  schemaVersion: 2,
                  status: 'completed',
                  confidence: 'high',
                  intensities: [{ id: 'love', intensity: 85 }],
                }),
              },
            ],
          },
        },
      ],
    });
  }
  return original(url, options);
};
const recipient = (await signInAnonymously(auth)).user;
await signOut(auth);
const writer = (await signInAnonymously(auth)).user;
const binding = {
  room,
  members: [
    { uid: writer.uid, authorId: 'w' },
    { uid: recipient.uid, authorId: 'r' },
  ],
  reviewed: [],
};
process.env.EMOTIONAL_MEMORIES_BINDING_JSON = JSON.stringify(binding);
const id = 'fixture-' + Date.now();
const root = admin.doc('rooms/' + room);
await root.set({
  roomId: room,
  roomCode: room,
  roomSalt: 'fictional-salt',
  members: ['w', 'r'],
  memberInfo: { w: { nickname: 'writer' }, r: { nickname: 'reader' } },
  authMap: { [writer.uid]: 'w', [recipient.uid]: 'r' },
  currentTurn: 'w',
  status: 'MATCHED',
});
const diary = {
  diaryId: id,
  authorId: 'w',
  recipientId: 'r',
  authorName: 'writer',
  recipientName: 'reader',
  createdAt: new Date().toISOString(),
  title: 'fiction',
  content: 'fictional test day',
  photos: [],
  isWaxBroken: false,
  mission: { type: 'QUIZ', quizAnswer: 'blue', prompt: 'favorite?', isCustom: true, isPassed: false },
  waxColor: 'red',
};
await saveDiaryToFirestore(room, diary);
for (let i = 0; !registration && i < 50; i++) await new Promise((r) => setTimeout(r, 40));
assert.equal((await registration)?.status, 200);
const access = root.collection('emotionalAccess').doc(id);
assert.equal((await access.get()).data().opened, false);
const source = root.collection('diaries').doc(id);
const before = (await source.get()).data();
binding.reviewed = [
  {
    diary: id,
    authorId: 'w',
    opened: false,
    cipherHash: createHash('sha256').update(before.content).digest('hex'),
  },
];
process.env.EMOTIONAL_MEMORIES_BINDING_JSON = JSON.stringify(binding);
assert.deepEqual((await emotionalRequest(room, 'history')).diaries, [id]);
await emotionalRequest(room, 'historical', { diary: id });
await emotionalRequest(room, 'consent', { enabled: true });
process.env.EMOTIONAL_MEMORIES_ENABLE_AI = 'true';
process.env.GEMINI_API_KEY = 'emulator-fixture';
assert.equal((await emotionalRequest(room, 'analyze', { diary: id })).status, 'completed');
assert.equal((await emotionalRequest(room, 'analyze', { diary: id })).status, 'skipped');
assert.equal(calls, 1);
await assert.rejects(emotionalRequest(room, 'mission', { diary: id, proof: 'blue' }));
await auth.updateCurrentUser(recipient);
await assert.rejects(emotionalRequest(room, 'historical', { diary: id }));
const mark = doc(db, 'rooms', room, 'emotionalAccess', id, 'highlights', 'mark');
await assert.rejects(getDocFromServer(mark));
await assert.rejects(setDoc(doc(db, 'rooms', room, 'emotionalAccess', id), { opened: true }));
await updateMissionInFirestore(room, id, 'fixture submission');
await unsealDiaryInFirestore(room, id);
await assert.rejects(emotionalRequest(room, 'opened', { diary: id }));
await assert.rejects(emotionalRequest(room, 'mission', { diary: id, proof: 'wrong' }));
await assert.rejects(emotionalRequest(room, 'mission', { diary: id, proof: 'blue' }));
const { challenge } = await emotionalRequest(room, 'begin', { diary: id });
await assert.rejects(emotionalRequest(room, 'mission', { diary: id, proof: 'wrong', nonce: challenge }));
await emotionalRequest(room, 'mission', { diary: id, proof: 'blue', nonce: challenge });
await assert.rejects(emotionalRequest(room, 'opened', { diary: id }));
await new Promise((r) => setTimeout(r, 3050));
await emotionalRequest(room, 'opened', { diary: id });
assert.equal((await getDocFromServer(mark)).exists(), false);
const store = emotionalStore(db, { room, diary: id, salt: 'fictional-salt', userUid: recipient.uid });
await store.save('highlights', 'mark', { quote: 'fictional', comment: 'test' });
assert.ok((await getDocFromServer(mark)).data().ciphertext.startsWith('e2ee:v1:'));
await auth.updateCurrentUser(writer);
await assert.rejects(setDoc(mark, { opened: true }));
assert.ok((await getDocFromServer(mark)).exists());
assert.equal((await source.get()).data().content, before.content);
const legacyId = id + '-legacy';
const legacyDoc = doc(db, 'rooms', room, 'diaries', legacyId);
await setDoc(legacyDoc, { ...before, diaryId: legacyId, isWaxBroken: true });
binding.reviewed.push({ ...binding.reviewed[0], diary: legacyId, opened: true });
process.env.EMOTIONAL_MEMORIES_BINDING_JSON = JSON.stringify(binding);
await auth.updateCurrentUser(recipient);
await updateDoc(doc(db, 'rooms', room), { ['authMap.' + recipient.uid]: 'w' });
await assert.rejects(emotionalRequest(room, 'historical', { diary: legacyId }));
await assert.rejects(emotionalRequest(room, 'history'));
await assert.rejects(getDocFromServer(mark));
await updateDoc(doc(db, 'rooms', room), { ['authMap.' + recipient.uid]: 'r' });
assert.deepEqual((await emotionalRequest(room, 'history')).diaries, []);
assert.equal((await root.collection('emotionalAccess').doc(legacyId).get()).exists, false);
await emotionalRequest(room, 'prepare', { diary: legacyId });
assert.equal((await root.collection('emotionalAccess').doc(legacyId).get()).data().authorUid, writer.uid);
const legacyBefore = (await getDocFromServer(legacyDoc)).data();
await auth.updateCurrentUser(writer);
await emotionalRequest(room, 'historical', { diary: legacyId });
await admin.doc('emotionalRateLimits/' + writer.uid).update({ nextAt: 0 });
assert.equal((await emotionalRequest(room, 'analyze', { diary: legacyId })).status, 'completed');
assert.deepEqual((await getDocFromServer(legacyDoc)).data(), legacyBefore);
process.env.NEXT_PUBLIC_COMPLEX_EMOTION_ORBS = 'true';
await admin.doc('emotionalRateLimits/' + writer.uid).update({ nextAt: 0 });
await root.update({ currentTurn: 'w' });
const nextId = id + '-next';
await saveDiaryToFirestore(room, { ...diary, diaryId: nextId });
const autoResult = root.collection('emotionalAccess').doc(nextId).collection('emotions').doc('current');
for (let i = 0; i < 80 && !(await autoResult.get()).exists; i++) await new Promise((r) => setTimeout(r, 50));
assert.equal((await autoResult.get()).data().source, 'AI');
assert.equal(calls, 3);
await emotionalRequest(room, 'consent', { enabled: false });
await assert.rejects(emotionalRequest(room, 'analyze', { diary: legacyId }));
await updateDoc(doc(db, 'rooms', room, 'diaries', id), { content: 'changed' });
await assert.rejects(getDocFromServer(mark));
process.env.NEXT_PUBLIC_COMPLEX_EMOTION_ORBS='false';
for (const [type, proof] of [
  ['TELEPATHY','B'],
  ['PUZZLE_PHOTO',JSON.stringify({ tiles:[0,1,2,3,4,5,6,8,7],moves:[8] })],
  ['PUZZLE_STAMP',JSON.stringify([0,1,2,3].map(piece=>({piece,rotation:360,distance:10})))],
]) {
  const variantId=id+'-'+type;
  await auth.updateCurrentUser(writer);
  await root.update({currentTurn:'w'});
  registration=undefined;
  await saveDiaryToFirestore(room,{...diary,diaryId:variantId,mission:{...diary.mission,type,quizAnswer:'B'}});
  for(let i=0;!registration && i<50;i++) await new Promise(resolve=>setTimeout(resolve,40));
  assert.equal((await registration).status,200);
  await auth.updateCurrentUser(recipient);
  const {challenge:nonce}=await emotionalRequest(room,'begin',{diary:variantId});
  await assert.rejects(emotionalRequest(room,'mission',{diary:variantId,nonce,proof:'invalid'}));
  await emotionalRequest(room,'mission',{diary:variantId,nonce,proof});
}
await auth.updateCurrentUser(writer);
const unconfirmed = id + '-unconfirmed';
await setDoc(doc(db,'rooms',room,'diaries',unconfirmed),{...before,diaryId:unconfirmed,isWaxBroken:true});
binding.reviewed.push({...binding.reviewed[0],diary:unconfirmed,opened:false});
process.env.EMOTIONAL_MEMORIES_BINDING_JSON=JSON.stringify(binding);
await emotionalRequest(room,'historical',{diary:unconfirmed});
await auth.updateCurrentUser(recipient);
await emotionalRequest(room,'prepare',{diary:unconfirmed});
await assert.rejects(emotionalRequest(room,'begin',{diary:unconfirmed}));
await assert.rejects(getDocFromServer(doc(db,'rooms',room,'emotionalAccess',unconfirmed,'emotions','current')));
await assert.rejects(getDocFromServer(doc(db,'rooms',room,'emotionalAccess',unconfirmed,'highlights','example')));

const otherRoom='345679';
const otherMember=(await signInAnonymouslyAfterSignout()).uid;
async function signInAnonymouslyAfterSignout() {
  await signOut(auth);
  return (await signInAnonymously(auth)).user;
}
await admin.doc('rooms/'+otherRoom).set({...(await root.get()).data(),roomId:otherRoom,roomCode:otherRoom,currentTurn:'w',authMap:{[otherMember]:'w'}});
await assert.rejects(emotionalRequest(room,'capability'));
await assert.rejects(emotionalRequest(otherRoom,'capability'));
await saveDiaryToFirestore(otherRoom,{...diary,diaryId:id});
assert.ok((await getDocFromServer(doc(db,'rooms',otherRoom,'diaries',id))).exists());
assert.equal((await admin.doc('rooms/'+otherRoom+'/emotionalAccess/'+id).get()).exists,false);
console.log(
  'PASS actual Firebase Auth, send, receipt registration, historical identity, consent, mission, opening, stale version denial.',
);
process.exit(0);
