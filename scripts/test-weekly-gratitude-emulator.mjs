/**
 * 감사일기 — Firebase Emulator 통합 테스트 (운영 데이터 · 운영 프로젝트 미사용)
 *
 * 실행 (Java 21 필요):
 *   npx firebase-tools emulators:exec --only firestore --project demo-warmth "node scripts/test-weekly-gratitude-emulator.mjs"
 *
 * - 실제 앱 코드(weekly-gratitude/store.ts)를 그대로 컴파일해 두 대의 "기기"로 검증한다.
 * - 클라이언트 쓰기는 firestore.rules 가 적용된 상태로 검사된다.
 */
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) {
  console.error('FIRESTORE_EMULATOR_HOST 가 없습니다. firebase emulators:exec 로 실행하세요.');
  process.exit(1);
}
const projectId = process.env.GCLOUD_PROJECT || 'demo-warmth';
if (!projectId.startsWith('demo-')) {
  console.error('안전장치: demo- 프로젝트에서만 실행합니다.');
  process.exit(1);
}

const out = path.join(root, 'node_modules', '.cache', 'warmth-wg-emulator');
fs.mkdirSync(out, { recursive: true });
const dir = path.join(root, 'src/features');
const files = ['weekly-gratitude/types', 'weekly-gratitude/schedule', 'weekly-gratitude/rules', 'weekly-gratitude/store', 'daily-discovery/server/pushJob'].map((f) => path.join(dir, `${f}.ts`));
execFileSync(
  process.execPath,
  [path.join(root, 'node_modules/typescript/bin/tsc'), '--outDir', out, '--rootDir', dir, '--module', 'commonjs', '--target', 'es2020', '--moduleResolution', 'node', '--esModuleInterop', '--skipLibCheck', '--strict', ...files],
  { stdio: 'inherit' }
);
const require = createRequire(path.join(out, 'x.js'));
const Store = require('./weekly-gratitude/store.js');
const S = require('./weekly-gratitude/schedule.js');
const R = require('./weekly-gratitude/rules.js');
const Job = require('./daily-discovery/server/pushJob.js');
const { initializeApp } = require('firebase/app');
const F = require('firebase/firestore');
const admin = require('firebase-admin/app');
const { getFirestore: getAdminFirestore } = require('firebase-admin/firestore');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const denied = async (p) => {
  try {
    await p;
    return false;
  } catch (e) {
    return /permission|PERMISSION_DENIED/i.test(String(e?.code || e?.message || e));
  }
};

const [h, port] = host.split(':');
function device(name) {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, name);
  const db = F.getFirestore(app);
  // 현재 보안 규칙은 로그인한 멤버만 허용하므로 실제 앱처럼 사람별 로그인으로 접속한다
  F.connectFirestoreEmulator(db, h, Number(port), { mockUserToken: { sub: name.startsWith('device-b') ? 'auth-b' : 'auth-a' } });
  return db;
}
const dbA = device('device-a');
const dbB = device('device-b');
const dbA2 = device('device-a-new-phone');
const adminDb = getAdminFirestore(admin.initializeApp({ projectId }, 'admin'));

const encrypt = async (s) => `e2ee:v1:test:${Buffer.from(s, 'utf8').toString('base64')}`;
const decrypt = async (s) => Buffer.from(String(s).replace(/^e2ee:v1:test:/, ''), 'base64').toString('utf8');

const kst = (dateKey, hh, mm = 0) => Date.parse(`${dateKey}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+09:00`);
// 규칙은 실제 서버 시각(request.time)으로 도착을 검사하므로 지난 날짜로 진행하고, '미래 주'는 실제 미래로 검사한다
const W1 = '2026-11-09'; // 도착 11-15(일) 08:00
const W2 = '2026-11-16'; // 도착 11-22(일) 08:00
const WF = '2027-03-01'; // 실제 미래
let clock = kst('2026-11-15', 9); // W1 도착 후(일요일 09:00)
const now = () => clock;

const ROOM = '234567';
const UA = 'uid-a-grat';
const UB = 'uid-b-grat';
const A = { myId: UA, partnerId: UB };
const B = { myId: UB, partnerId: UA };

const storeA = Store.createGratitudeStore({ db: dbA, roomCode: ROOM, encrypt, decrypt, now });
const storeB = Store.createGratitudeStore({ db: dbB, roomCode: ROOM, encrypt, decrypt, now });
const storeA2 = Store.createGratitudeStore({ db: dbA2, roomCode: ROOM, encrypt, decrypt, now });

const item = (text, photo) => ({ id: R.newGratitudeItemId(), text, photo: photo ? { src: photo } : null });
const bigPhoto = (n) => 'data:image/jpeg;base64,' + 'A'.repeat(n);

async function main() {
  await adminDb.doc(`rooms/${ROOM}`).set({
    roomId: ROOM,
    roomCode: ROOM,
    status: 'MATCHED',
    currentTurn: UA,
    members: [UA, UB],
    authMap: { 'auth-a': UA, 'auth-b': UB },
    memberInfo: {
      [UA]: { nickname: '하린', role: 'CREATOR', lastActiveAt: new Date(kst('2026-12-26', 10)).toISOString(), pushSubscription: JSON.stringify({ endpoint: 'https://push.example.test/a', keys: { p256dh: 'x', auth: 'y' } }) },
      [UB]: { nickname: '지우', role: 'PARTNER', lastActiveAt: new Date(kst('2026-12-26', 10)).toISOString(), pushSubscription: JSON.stringify({ endpoint: 'https://push.example.test/b', keys: { p256dh: 'x', auth: 'y' } }) },
    },
    roomSalt: 'salt-for-emulator-test-0002',
    createdAt: '2026-10-01T00:00:00.000Z',
  });

  // ── 1. 도착 · 생성 ──
  check('1-1 최신 도착 주 계산 (일요일 09:00 → 그 주)', S.getLatestArrivedWeekKey(clock) === W1);
  const [wa, wb] = await Promise.all([storeA.ensureLatestWeek(), storeB.ensureLatestWeek()]);
  check('1-2 두 기기가 동시에 열어도 주 문서 하나', wa.weekKey === W1 && wb.weekKey === W1 && (await adminDb.collection(`rooms/${ROOM}/gratitudeWeeks`).get()).size === 1);
  check(
    '1-3 도착 전(미래) 주 문서 직접 생성은 규칙이 거부',
    await denied(F.setDoc(F.doc(dbA, 'rooms', ROOM, 'gratitudeWeeks', WF), { schemaVersion: 1, weekKey: WF, deliveredAt: 'x', openedAt: {}, sealedAt: {}, itemCount: {}, photoCount: {}, revealedAt: null }))
  );
  check('1-4 도착 전 봉인은 앱이 거절', (await storeA.seal(WF, A, [item('미리 쓰기')])).ok === false);

  // ── 2. 펼침 · 봉인 (A 먼저, 사진 포함) ──
  await storeA.markOpened(W1, UA);
  const wk1 = await storeA.getWeek(W1);
  check('2-1 펼침은 본인만 기록', Boolean(wk1.openedAt[UA]) && !wk1.openedAt[UB]);
  const sealA = await storeA.seal(W1, A, [item('아침 커피', bigPhoto(300_000)), item('  퇴근길 노을  '), item(''), item('엄마 반찬', bigPhoto(300_000)), item('산책', bigPhoto(300_000))]);
  check('2-2 A 봉인 성공 (사진 3장, 문서 1MB 넘는 분량)', sealA.ok && !sealA.revealedNow, JSON.stringify(sealA));
  const w1a = await adminDb.doc(`rooms/${ROOM}/gratitudeWeeks/${W1}`).get();
  check('2-3 주 문서에는 본문 없음 · 상태만', w1a.data().itemCount[UA] === 4 && w1a.data().photoCount[UA] === 3 && !JSON.stringify(w1a.data()).includes('커피'));
  const rawEntry = await adminDb.doc(`rooms/${ROOM}/gratitudeWeeks/${W1}/entries/${UA}`).get();
  check('2-4 본문은 암호화되어 저장 (평문 없음)', !JSON.stringify(rawEntry.data()).includes('커피') && rawEntry.data().items.length === 4);
  check('2-5 사진은 별도 문서 3개', (await adminDb.collection(`rooms/${ROOM}/gratitudeWeeks/${W1}/entries/${UA}/photos`).get()).size === 3);
  check('2-6 다시 봉인 불가', (await storeA.seal(W1, A, [item('다시')])).ok === false);
  check('2-7 봉인된 본문 수정은 규칙이 거부', await denied(F.updateDoc(F.doc(dbA, 'rooms', ROOM, 'gratitudeWeeks', W1, 'entries', UA), { items: [] })));
  check('2-8 봉인된 본문 삭제는 규칙이 거부', await denied(F.deleteDoc(F.doc(dbB, 'rooms', ROOM, 'gratitudeWeeks', W1, 'entries', UA))));
  check('2-9 주 문서 삭제는 규칙이 거부', await denied(F.deleteDoc(F.doc(dbB, 'rooms', ROOM, 'gratitudeWeeks', W1))));
  check(
    '2-10 공개를 혼자 기록하는 것은 규칙이 거부 (한 사람만 봉인)',
    await denied(F.updateDoc(F.doc(dbA, 'rooms', ROOM, 'gratitudeWeeks', W1), { revealedAt: new Date(clock).toISOString() }))
  );
  check(
    '2-11 봉인 없이 본문만 쓰는 것은 규칙이 거부',
    await denied(F.setDoc(F.doc(dbB, 'rooms', ROOM, 'gratitudeWeeks', W1, 'entries', UB), { memberId: UB, weekKey: W1, items: [{ id: 'x', text: 'e2ee:v1:x', photoId: null }], sealedAt: 'x' }))
  );
  check(
    '2-12 평문 사진은 규칙이 거부',
    await denied(F.setDoc(F.doc(dbB, 'rooms', ROOM, 'gratitudeWeeks', W1, 'entries', UB, 'photos', 'p1'), { memberId: UB, src: 'data:image/jpeg;base64,AAA' }))
  );

  // ── 3. 공개 전: B 화면에는 A 본문 없음 ──
  const docB = await storeB.getWeek(W1);
  const hydB = await storeB.hydrateWeek(docB, B);
  check('3-1 공개 전 상대 본문은 불러오지 않음 (봉인 여부만)', hydB.entries[UA] && hydB.entries[UA].items.length === 0 && !hydB.revealedAt);
  check('3-2 공개 전 상대 기록은 화면용 함수가 null', R.getVisiblePartnerEntry(hydB, UA) === null);

  // ── 4. 늦은 작성 · 공개 ──
  clock = kst('2026-11-18', 22); // 수요일 밤 (늦은 작성)
  const sealB = await storeB.seal(W1, B, [item('우산 들고 와 준 것')]);
  check('4-1 늦게 봉인해도 공개 (두 사람 봉인 순간)', sealB.ok && sealB.revealedNow === true);
  const w1r = await storeA.getWeek(W1);
  check('4-2 공개 시각 = 두 번째 봉인 시각', w1r.revealedAt === w1r.sealedAt[UB]);
  check('4-3 공개 되돌리기는 규칙이 거부', await denied(F.updateDoc(F.doc(dbA, 'rooms', ROOM, 'gratitudeWeeks', W1), { revealedAt: null })));
  const hydA = await storeA.hydrateWeek(w1r, A);
  check('4-4 공개 후 두 사람 본문 · 사진 모두 보임', hydA.entries[UB].items[0].text === '우산 들고 와 준 것' && hydA.entries[UA].items.filter((i) => i.photo).length === 3);
  check('4-5 공백 정리 · 빈 줄 제외', hydA.entries[UA].items.map((i) => i.text).join('|') === '아침 커피|퇴근길 노을|엄마 반찬|산책');
  const light = await storeA.hydrateWeek(w1r, A, false);
  check('4-6 사진 없이 가볍게 불러오기 (책장 목록용)', light.entries[UA].items.every((i) => !i.photo) && light.entries[UA].items.length === 4);

  // ── 5. 기기 변경 · 새로고침 ──
  const fresh = await storeA2.listWeeks();
  const hydA2 = await storeA2.hydrateWeek(fresh.find((w) => w.weekKey === W1), A);
  check('5-1 새 기기에서도 봉인 기록 · 공개 상태 유지', hydA2.revealedAt && hydA2.entries[UA].items.length === 4 && hydA2.entries[UB].items.length === 1);
  const moments = R.listRevealedMoments([hydA2]);
  check('5-2 지난 행복 꺼내보기 후보 = 공개된 주의 모든 항목', moments.length === 5);

  // ── 6. 다음 주 · 지난 주 미작성 ──
  clock = kst('2026-11-22', 8, 0);
  const w2 = await storeB.ensureLatestWeek();
  check('6-1 일요일 08:00 정각에 새 주 도착', w2.weekKey === W2);
  const weeks = await storeA.listWeeks();
  check('6-2 지난 주 기록 보존 + 새 주', weeks.map((w) => w.weekKey).sort().join(',') === `${W1},${W2}`);
  // 아무도 앱을 열지 않은 주는 소급 생성하지 않음
  clock = kst('2026-12-06', 9);
  const w4 = await storeA.ensureLatestWeek();
  check('6-3 열지 않은 주(11-23 주)는 소급 생성하지 않음', w4.weekKey === '2026-11-30' && !(await storeA.getWeek('2026-11-23')));

  // ── 7. 일요일 알림 (오늘의 질문 스케줄러 재사용, 중복 방지) ──
  const sent = [];
  const send = async (sub, msg) => {
    sent.push({ to: sub.endpoint, tag: msg.tag });
    return 'sent';
  };
  const sun = kst('2026-12-20', 8, 0);
  const [j1, j2] = await Promise.all([
    Job.runDailyQuestionPushJob({ db: adminDb, nowMs: sun, send, onlyRoomCodes: [ROOM], gratitude: true }),
    Job.runDailyQuestionPushJob({ db: adminDb, nowMs: sun + 60000, send, onlyRoomCodes: [ROOM], gratitude: true }),
  ]);
  const gSent = sent.filter((s) => s.tag.startsWith('weekly-gratitude'));
  const comboSent = sent.filter((s) => s.tag.startsWith('warmth-sunday'));
  check('7-1 동시 호출에도 감사 알림은 사람당 1회', gSent.length + comboSent.length === 2, JSON.stringify(sent));
  check('7-2 일요일에는 오늘의 질문과 합쳐서 한 번만 (알림 2개 대신 1개)', sent.length === 2, JSON.stringify(sent));
  const mon = await Job.runDailyQuestionPushJob({ db: adminDb, nowMs: kst('2026-12-21', 8, 0), send, onlyRoomCodes: [ROOM], gratitude: true });
  check('7-3 월요일에는 감사 알림 없음', sent.filter((s) => s.tag.includes('gratitude') || s.tag.includes('sunday')).length === 2 && mon.gratitudeClaimed === 0);
  await adminDb.doc(`rooms/${ROOM}`).update({ [`memberInfo.${UA}.gratitudePrefs.notify`]: false, [`memberInfo.${UA}.questionPrefs.notify`]: false });
  sent.length = 0;
  await Job.runDailyQuestionPushJob({ db: adminDb, nowMs: kst('2026-12-27', 8, 0), send, onlyRoomCodes: [ROOM], gratitude: true });
  check('7-4 알림 끈 사람은 제외', sent.length === 1 && sent[0].to.endsWith('/b'), JSON.stringify(sent));
  sent.length = 0;
  await adminDb.doc(`rooms/${ROOM}`).update({ 'gratitude.pushSentWeekKey': null, 'dailyQuestion.pushSentDateKey': null });
  await Job.runDailyQuestionPushJob({ db: adminDb, nowMs: kst('2027-01-03', 8, 0), send, onlyRoomCodes: [ROOM], gratitude: false });
  check('7-5 감사일기 기능을 끄면 감사 알림 없음 (질문 알림만)', sent.every((s) => s.tag.startsWith('daily-question')));

  // ── 8. 데이터 보존 ──
  const diaries = (await adminDb.collection(`rooms/${ROOM}/diaries`).get()).size;
  const roomAfter = (await adminDb.doc(`rooms/${ROOM}`).get()).data();
  check('8-1 방 기본 정보 · 멤버 보존', roomAfter.members.length === 2 && roomAfter.roomSalt === 'salt-for-emulator-test-0002' && diaries === 0);

  const passed = results.filter(Boolean).length;
  console.log(`\n결과: ${passed}/${results.length} 통과`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
