/**
 * 실제 firestore.rules 에서 교환일기 저장 · 개봉이 되는지 확인한다 (앱의 저장 함수를 그대로 쓴다).
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8086 node scripts/test-diary-rules-emulator.mjs
 */
import { createJiti } from 'jiti';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = process.env.GCLOUD_PROJECT || 'demo-warmth';
if (!HOST || !projectId.startsWith('demo-')) throw new Error('에뮬레이터에서만 실행합니다');
const req = createRequire(path.join(root, 'package.json'));
const F = await import('firebase/firestore');
const { initializeApp } = await import('firebase/app');
const admin = req('firebase-admin/firestore').getFirestore(req('firebase-admin/app').initializeApp({ projectId }, 'rules'));
await fetch(`http://${HOST}/emulator/v1/projects/${projectId}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8') }] } }) });
let bad = 0, n = 0;
const check = (name, ok, d = '') => { n++; if (!ok) bad++; console.log(`${ok ? '✅' : '❌'} ${name}${d ? ' — ' + d : ''}`); };
const denied = (p) => p.then(() => false, (e) => /permission/i.test(e.code || e.message));
const [h, port] = HOST.split(':');
function login(sub) {
  const db = F.getFirestore(initializeApp({ projectId, apiKey: 'demo-key' }, sub));
  F.connectFirestoreEmulator(db, h, Number(port), { mockUserToken: { sub } });
  return db;
}
/** 앱 코드의 ./firebase 만 사람별 에뮬레이터 접속으로 바꿔 끼운다 */
async function service(db) {
  globalThis.__testDb = db;
  const stub = path.join(root, '.preview-shots', `firebase-stub-${Math.random().toString(36).slice(2)}.mjs`);
  fs.mkdirSync(path.dirname(stub), { recursive: true });
  fs.writeFileSync(stub, 'export const db = globalThis.__testDb; export const auth = { currentUser: null }; export const storage = null; export const ensureFirebaseAuth = async () => null; export const isGoogleUser = () => true;');
  const real = path.join(root, 'src/lib/firebase');
  const j = createJiti(import.meta.url, { moduleCache: false, fsCache: false, nativeModules: ['firebase', '@firebase'], alias: { '@/lib/firebase': stub, [real.replaceAll('\\', '/')]: stub, './firebase': stub, '@': path.join(root, 'src') } });
  const m = await j.import(path.join(root, 'src/lib/roomService.ts'));
  process.on('exit', () => fs.rmSync(stub, { force: true }));
  return m;
}
const ROOM = '645678', UA = 'm-a', UB = 'm-b';
const ref = admin.doc(`rooms/${ROOM}`);
await admin.recursiveDelete(ref);
await ref.set({ roomId: ROOM, roomCode: ROOM, status: 'MATCHED', currentTurn: UA, members: [UA, UB], authMap: { 'login-a': UA, 'login-b': UB }, memberInfo: { [UA]: { nickname: '하린', role: 'CREATOR' }, [UB]: { nickname: '지우', role: 'PARTNER' } }, roomSalt: 'rules-room-salt-00000001', createdAt: '2026-12-01T00:00:00.000Z' });
const [da, dbb, dx] = ['login-a', 'login-b', 'stranger'].map(login);
const a = await service(da), b = await service(dbb), x = await service(dx);
const letter = (id, uid, name, content) => ({ diaryId: id, authorId: uid, authorName: name, recipientId: uid === UA ? UB : UA, recipientName: '', title: '제목', content, photos: [], photoCaptions: [], waxColor: '#6B1724', paperTheme: 'IVORY', createdAt: new Date().toISOString(), mission: { type: 'TEXT', prompt: '', isPassed: false }, isWaxBroken: false, openedAt: null, warmthScore: null, stamp: null, reaction: null });
const get = async (id) => (await ref.collection('diaries').doc(id).get()).data();
try {
  await a.saveDiaryToFirestore(ROOM, letter('d1', UA, '하린', '첫 편지'));
  check('로그인한 멤버의 편지 저장 · 차례 넘김', (await get('d1'))?.content.startsWith('e2ee:v1:') && (await ref.get()).data().currentTurn === UB);
  check('내 차례가 아니면 연달아 보낼 수 없음', await a.saveDiaryToFirestore(ROOM, letter('d2', UA, '하린', '또')).then(() => false, (e) => /턴/.test(e.message)) && !(await get('d2')));
  await b.unsealDiaryInFirestore(ROOM, 'd1');
  check('상대의 개봉 저장', (await get('d1')).isWaxBroken === true && Boolean((await get('d1')).openedAt));
  await b.saveDiaryToFirestore(ROOM, letter('d3', UB, '지우', '답장'));
  check('답장 저장 · 차례 되돌아옴', Boolean(await get('d3')) && (await ref.get()).data().currentTurn === UA);
  check('편지 삭제 차단', await denied(F.deleteDoc(F.doc(da, 'rooms', ROOM, 'diaries', 'd1'))));
  check('제3자: 편지 읽기 차단', await denied(F.getDoc(F.doc(dx, 'rooms', ROOM, 'diaries', 'd1'))));
  check('제3자: 편지 쓰기 차단', await denied(F.setDoc(F.doc(dx, 'rooms', ROOM, 'diaries', 'd9'), letter('d9', 'x', 'x', 'x'))) && !(await get('d9')));
  void x;
} catch (e) { check('끝까지 실행', false, e.stack?.split('\n').slice(0, 3).join(' ')); }
await admin.recursiveDelete(ref);
console.log(`\n${n - bad}/${n} 통과`);
process.exit(bad ? 1 : 0);
