import assert from 'node:assert/strict';
import { initializeApp as initializeClient } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDocFromServer, initializeFirestore, terminate } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8188');
const projectId = 'demo-warmth-baseline';
const admin = initializeApp({ projectId });
const db = getFirestore(admin);
const room = '666125';
const path = `rooms/${room}/diaries/fictional-seal-baseline`;
const clients = [];
function client(uid) {
  const instance = initializeClient({ projectId, apiKey: 'demo-only' }, uid);
  const local = initializeFirestore(instance, { experimentalForceLongPolling: true });
  connectFirestoreEmulator(local, '127.0.0.1', 8188, { mockUserToken: { sub: uid } });
  clients.push(local);
  return local;
}
try {
  await db.doc(`rooms/${room}`).set({ authMap: { writer: 'w', recipient: 'r' } });
  await db.doc(path).set({ authorId: 'w', recipientId: 'r', isWaxBroken: false, content: 'synthetic-only' });
  const reader = client('recipient');
  const outsider = client('outside');
  const visible = await getDocFromServer(doc(reader, path));
  assert.equal(visible.data().isWaxBroken, false);
  await assert.rejects(getDocFromServer(doc(outsider, path)), /permission|denied/i);
  console.log('Baseline: room isolation passed; a bound recipient can read the sealed diary document under current repository rules.');
} finally {
  await Promise.all(clients.map((item) => terminate(item)));
  await deleteApp(admin);
}
