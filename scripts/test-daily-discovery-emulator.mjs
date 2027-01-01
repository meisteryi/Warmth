/**
 * 오늘의 질문 — Firebase Emulator 통합 테스트 (운영 데이터·운영 프로젝트 미사용)
 *
 * 실행 (Java 21 필요):
 *   npx firebase-tools emulators:exec --only firestore --project demo-warmth "node scripts/test-daily-discovery-emulator.mjs"
 *
 * - 'demo-' 프로젝트 ID는 실제 Firebase 프로젝트에 절대 연결되지 않는다.
 * - 실제 앱 코드(store.ts / pushJob.ts)를 그대로 컴파일해 두 대의 "기기"(클라이언트 SDK 인스턴스 2개)로 검증한다.
 * - 클라이언트 쓰기는 firestore.rules 가 적용된 상태로 검사되고, 푸시 작업은 운영과 같이 firebase-admin 으로 실행된다.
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

// 1) 앱 모듈 컴파일 (node_modules 아래에 두어 firebase 패키지를 그대로 해석)
const out = path.join(root, 'node_modules', '.cache', 'warmth-dq-emulator');
fs.mkdirSync(out, { recursive: true });
const dir = path.join(root, 'src/features');
const files = ['types', 'questions', 'schedule', 'rules', 'archive', 'store', 'server/pushJob'].map((f) => path.join(dir, 'daily-discovery', `${f}.ts`));
execFileSync(
  process.execPath,
  [path.join(root, 'node_modules/typescript/bin/tsc'), '--outDir', out, '--rootDir', dir, '--module', 'commonjs', '--target', 'es2020', '--moduleResolution', 'node', '--esModuleInterop', '--skipLibCheck', '--strict', ...files],
  { stdio: 'inherit' }
);
const require = createRequire(path.join(out, 'x.js'));
const Store = require('./daily-discovery/store.js');
const Job = require('./daily-discovery/server/pushJob.js');
const Q = require('./daily-discovery/questions.js');
const S = require('./daily-discovery/schedule.js');
const { initializeApp } = require('firebase/app');
const F = require('firebase/firestore');
const admin = require('firebase-admin/app');
const { getFirestore: getAdminFirestore } = require('firebase-admin/firestore');

// 2) 결과 출력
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 3) 두 대의 기기 + 관리자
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
const adminDb = getAdminFirestore(admin.initializeApp({ projectId }, 'admin'));

// 테스트용 "암호화": 원문이 저장 데이터에 그대로 남지 않는지 확인할 수 있도록 가역 변환
const encrypt = async (s) => `enc:${Buffer.from(s, 'utf8').toString('base64')}`;
const decrypt = async (s) => Buffer.from(String(s).replace(/^enc:/, ''), 'base64').toString('utf8');

// KST 시각 → ms
const kst = (dateKey, hh, mm = 0) => Date.parse(`${dateKey}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+09:00`);
let clock = kst('2026-12-10', 7, 30);
const now = () => clock;

const ROOM = '123456';
const UA = 'uid-a-test';
const UB = 'uid-b-test';
const D = '2026-12-10';
const D1 = '2026-12-09';
const D2 = '2026-12-08';

async function seedRoom(code, extra = {}) {
  await adminDb.doc(`rooms/${code}`).set({
    roomId: code,
    roomCode: code,
    status: 'MATCHED',
    currentTurn: UA,
    members: [UA, UB],
    authMap: { 'auth-a': UA, 'auth-b': UB },
    memberInfo: {
      [UA]: { nickname: '하린', role: 'CREATOR' },
      [UB]: { nickname: '지우', role: 'PARTNER' },
    },
    roomSalt: 'salt-for-emulator-test-0001',
    createdAt: '2026-10-01T00:00:00.000Z',
    ...extra,
  });
}
async function seedDiary(code, id, { createdAt, discoveryDateKey, isWaxBroken = false, authorId = UB }) {
  await adminDb.doc(`rooms/${code}/diaries/${id}`).set({
    diaryId: id,
    authorId,
    authorName: authorId === UA ? '하린' : '지우',
    recipientId: authorId === UA ? UB : UA,
    recipientName: authorId === UA ? '지우' : '하린',
    title: 'enc:dGl0bGU=',
    content: 'enc:Y29udGVudA==',
    waxColor: '#6B1724',
    createdAt,
    mission: { type: 'NONE', isPassed: true },
    isWaxBroken,
    ...(discoveryDateKey ? { discoveryDateKey } : {}),
  });
}

const storeA = Store.createDailyQuestionStore({ db: dbA, roomCode: ROOM, encrypt, decrypt, now });
const storeB = Store.createDailyQuestionStore({ db: dbB, roomCode: ROOM, encrypt, decrypt, now });

async function main() {
  await seedRoom(ROOM, { memberInfo: {
    [UA]: { nickname: '하린', role: 'CREATOR', pushSubscription: JSON.stringify({ endpoint: 'https://push.example.test/a', keys: { p256dh: 'x', auth: 'y' } }) },
    [UB]: { nickname: '지우', role: 'PARTNER', pushSubscription: JSON.stringify({ endpoint: 'https://push.example.test/b', keys: { p256dh: 'x', auth: 'y' } }) },
  } });
  const roomA = (await F.getDoc(F.doc(dbA, 'rooms', ROOM))).data();
  const membersA = Store.resolveCoupleMembers(roomA, UA, '하린');
  const membersB = Store.resolveCoupleMembers(roomA, UB, '지우');
  check('커플 멤버 해석 (uid 기준)', membersA?.partnerId === UB && membersB?.partnerId === UA);

  // ── 지난 기록 준비: D-2(B 답변, 미개봉 일기 연결), D-1(A 답변, 일기 없음) ──
  clock = kst(D2, 9);
  await storeB.ensureTodayQuestion(membersB);
  await storeB.submitAnswer(D2, UB, { text: 'D-2 지우 답', photos: [], link: null });
  await seedDiary(ROOM, 'diary_d2', { createdAt: new Date(kst(D2, 21)).toISOString(), discoveryDateKey: D2, authorId: UA });
  clock = kst(D1, 9);
  await storeA.ensureTodayQuestion(membersA);
  await storeA.submitAnswer(D1, UA, { text: 'D-1 하린 답', photos: [], link: null });

  // ── 1. 08:00 이전에는 출제되지 않음 ──
  clock = kst(D, 7, 30);
  const before = await storeA.ensureTodayQuestion(membersA);
  check('1-1 08:00 이전: 오늘 질문 미출제 (어제 질문이 진행 중)', before?.dateKey === D1 && !(await storeA.getDay(D)));

  // ── 2. 08:00 이후, 두 기기가 동시에 열어도 같은 질문 하나 ──
  clock = kst(D, 8, 1);
  const [qa, qb] = await Promise.all([storeA.ensureTodayQuestion(membersA), storeB.ensureTodayQuestion(membersB)]);
  const dayD = await storeA.getDay(D);
  check('2-1 동시 출제 → 두 사람 같은 질문', qa && qb && qa.questionId === qb.questionId && dayD.questionId === qa.questionId, qa?.questionId);
  const roomAfter = (await adminDb.doc(`rooms/${ROOM}`).get()).data();
  const used = roomAfter.dailyQuestion?.usedQuestionIds ?? [];
  check('2-2 사용한 질문 기록 (중복 없이 3개)', used.length === 3 && new Set(used).size === 3, JSON.stringify(used));
  check('2-3 출제 당시 문구 스냅샷 저장', dayD.questionSnapshot?.id === dayD.questionId && Boolean(dayD.questionSnapshot?.prompt));
  check('2-4 성인 동의 없음 → 성인 질문 아님', !Q.getDiscoveryQuestion(dayD.questionId)?.isAdult);
  check('2-5 도착 시각 = 08:00 이후', Date.parse(dayD.deliveredAt) >= kst(D, 8));

  // ── 3. 사용자별 개봉 ──
  await storeA.markOpened(D, UA);
  let d = await storeB.getDay(D);
  check('3-1 A만 개봉 (B는 미개봉)', Boolean(d.questionOpenedAt[UA]) && !d.questionOpenedAt[UB]);
  const firstOpen = d.questionOpenedAt[UA];
  clock = kst(D, 8, 30);
  await storeA.markOpened(D, UA);
  d = await storeB.getDay(D);
  check('3-2 재개봉해도 최초 개봉 시각 유지', d.questionOpenedAt[UA] === firstOpen);

  // ── 4. 실시간 동기화 + 봉인 ──
  const seen = [];
  const unsub = storeB.subscribeDay(D, (doc) => seen.push(doc?.answerStatus?.[UA] ?? null));
  await sleep(300);
  const photo = 'data:image/jpeg;base64,' + Buffer.from('fake-photo-bytes').toString('base64');
  const res = await storeA.submitAnswer(D, UA, { text: '비밀 답변 A — 복숭아', photos: [{ src: photo, source: 'GALLERY' }], link: 'https://example.com/a' });
  check('4-1 A 답변 봉인 성공', res.ok, res.error);
  const t0 = Date.now();
  while (!seen.includes('SEALED') && Date.now() - t0 < 5000) await sleep(50);
  check('4-2 B 기기에 실시간 반영 (답변 상태)', seen.includes('SEALED'), `${Date.now() - t0}ms`);
  unsub();
  const raw = (await adminDb.doc(`rooms/${ROOM}/dailyQuestions/${D}/answers/${UA}`).get()).data();
  check('4-3 저장된 답변 본문·사진·링크는 암호문', !JSON.stringify(raw).includes('복숭아') && !JSON.stringify(raw).includes('fake-photo') && !JSON.stringify(raw).includes('example.com'));
  const again = await storeA.submitAnswer(D, UA, { text: '덮어쓰기 시도', photos: [], link: null });
  check('4-4 이미 봉인한 답변 재제출 거절', !again.ok);

  // ── 5. 공개 전: 상대 답변 본문 비노출 ──
  const dB = await storeB.getDay(D);
  const recB = await storeB.hydrateDay(dB, membersB);
  check('5-1 B 화면 기록: A 답변은 상태만, 본문 없음', recB.answers[UA]?.status === 'SEALED' && recB.answers[UA].text === '' && recB.answers[UA].photos.length === 0 && recB.answers[UA].link === null);
  const recA = await storeA.hydrateDay(dB, membersA);
  check('5-2 A 화면: 내 답변은 복호화되어 보임', recA.answers[UA]?.text.includes('복숭아') && recA.answers[UA].photos[0]?.src === photo);
  const allB = await storeB.loadAllDays(membersB);
  check('5-3 서재(B): 봉인된 상대 답변 본문 없음', allB.every((r) => !r.answers[UA] || r.revealedAt || r.answers[UA].text === ''));

  // ── 6. 보안 규칙 (덮어쓰기·삭제 차단) ──
  check('6-1 답변 문서 덮어쓰기 차단', await denied(F.setDoc(F.doc(dbA, 'rooms', ROOM, 'dailyQuestions', D, 'answers', UA), { memberId: UA, dateKey: D, status: 'SEALED', text: 'x', photos: [], link: null, sealedAt: 'x' })));
  check('6-2 답변 문서 삭제 차단', await denied(F.deleteDoc(F.doc(dbA, 'rooms', ROOM, 'dailyQuestions', D, 'answers', UA))));
  check('6-3 질문 문서 삭제 차단', await denied(F.deleteDoc(F.doc(dbA, 'rooms', ROOM, 'dailyQuestions', D))));
  check('6-4 답변 상태 변경(봉인→건너뜀) 차단', await denied(F.updateDoc(F.doc(dbA, 'rooms', ROOM, 'dailyQuestions', D), new F.FieldPath('answerStatus', UA), 'SKIPPED')));
  check('6-5 답한 뒤 문항 교체 차단', await denied(F.updateDoc(F.doc(dbA, 'rooms', ROOM, 'dailyQuestions', D), { questionId: 'taste-001' })));
  check('6-6 질문 문서 없이 답변 생성 차단', await denied(F.setDoc(F.doc(dbA, 'rooms', ROOM, 'dailyQuestions', '2026-12-31', 'answers', UA), { memberId: UA, dateKey: '2026-12-31', status: 'SEALED', text: 'x', photos: [], link: null, sealedAt: 'x' })));
  check('6-7 잘못된 방 코드 차단', await denied(F.getDoc(F.doc(dbA, 'rooms', 'abc', 'dailyQuestions', D))));

  // ── 7. 일기 개봉 → 공개 (04~08시 규칙 + 이월) ──
  // 지우가 D 새벽 05:00에 쓴 일기(04시 기준 날짜 D)를 하린이 07:30에 개봉
  await seedDiary(ROOM, 'diary_early', { createdAt: new Date(kst(D, 5)).toISOString(), discoveryDateKey: S.getDiaryDiscoveryKey(kst(D, 5)) });
  check('7-0 04시 이후 작성 일기는 당일 질문과 연결', S.getDiaryDiscoveryKey(kst(D, 5)) === D && S.getDiaryDiscoveryKey(kst(D, 3)) === D1);
  await adminDb.doc(`rooms/${ROOM}/diaries/diary_early`).update({ isWaxBroken: true, openedAt: new Date(kst(D, 7, 30)).toISOString() });
  clock = kst(D, 7, 30);
  const early = await storeA.revealForDiaryOpen({ diaryId: 'diary_early', discoveryDateKey: D }, new Date(kst(D, 7, 30)).toISOString());
  d = await storeA.getDay(D);
  check('7-1 08:00 이전 개봉: 오늘 질문은 공개되지 않음', early.linked === null && d.revealedAt === null);
  check('7-2 08:00 이전엔 진행 중인 어제(D-1) 질문도 이월 공개 안 함', early.carryOver.length === 0 && (await storeA.getDay(D1)).revealedAt === null, JSON.stringify(early.carryOver));

  // B 답변 후, 하린이 D 09:30에 쓴 일기를 지우가 10:00에 개봉 → D 공개
  clock = kst(D, 9);
  await storeB.submitAnswer(D, UB, { text: '지우의 답 — 수박', photos: [], link: null });
  await seedDiary(ROOM, 'diary_d', { createdAt: new Date(kst(D, 9, 30)).toISOString(), discoveryDateKey: D, authorId: UA });
  await adminDb.doc(`rooms/${ROOM}/diaries/diary_d`).update({ isWaxBroken: true });
  clock = kst(D, 10);
  const open = await storeB.revealForDiaryOpen({ diaryId: 'diary_d', discoveryDateKey: D }, new Date(kst(D, 10)).toISOString());
  d = await storeA.getDay(D);
  check('7-5 08:00 이후 개봉: 연결된 오늘 질문 공개', open.linked === D && d.revealedByDiaryId === 'diary_d' && d.revealedVia === 'DIARY');
  check('7-3 이월: 일기 없던 D-1 봉인 답변 함께 공개', open.carryOver.length === 1 && open.carryOver[0] === D1, JSON.stringify(open.carryOver));
  const d1 = await storeA.getDay(D1);
  check('7-4 이월 공개 표시 (revealedVia=CARRY_OVER)', d1.revealedVia === 'CARRY_OVER' && d1.revealedByDiaryId === 'diary_d');
  check('7-4b 미개봉 일기가 연결된 D-2는 이월하지 않음', (await storeA.getDay(D2)).revealedAt === null);
  const recB2 = await storeB.hydrateDay(d, membersB);
  check('7-6 공개 후 B 화면에 A 답변 본문 표시', recB2.answers[UA]?.text.includes('복숭아') && recB2.answers[UB]?.text.includes('수박'));
  const recA2 = await storeA.hydrateDay(d, membersA);
  check('7-7 공개 후 A 화면에 B 답변 본문 표시', recA2.answers[UB]?.text.includes('수박'));
  const re = await storeB.revealForDiaryOpen({ diaryId: 'diary_d', discoveryDateKey: D }, new Date(kst(D, 11)).toISOString());
  check('7-8 재개봉해도 공개 기록 불변 (멱등)', re.linked === null && (await storeA.getDay(D)).revealedAt === d.revealedAt);
  check('7-9 공개 되돌리기 차단 (규칙)', await denied(F.updateDoc(F.doc(dbA, 'rooms', ROOM, 'dailyQuestions', D), { revealedAt: null })));
  const late = await storeA.submitAnswer(D2, UA, { text: '늦은 답', photos: [], link: null });
  check('7-10 미공개 지난 질문(D-2)엔 아직 답할 수 있음', late.ok);
  const afterReveal = await storeA.submitAnswer(D1, UB, { text: '공개 후 답', photos: [], link: null });
  check('7-11 공개된 질문엔 새 답변 불가', !afterReveal.ok);
  check('7-12 공개된 질문에 직접 답변 생성 차단 (규칙)', await denied(F.setDoc(F.doc(dbB, 'rooms', ROOM, 'dailyQuestions', D1, 'answers', UB), { memberId: UB, dateKey: D1, status: 'SEALED', text: 'x', photos: [], link: null, sealedAt: 'x' })));

  // 한 사람만 답한 질문(D-1): 공개 시 상대는 '답하지 않음'
  const recD1 = await storeB.hydrateDay(await storeB.getDay(D1), membersB);
  check('7-13 한쪽만 답한 질문: 공개 후 답변 1개만', Boolean(recD1.revealedAt) && recD1.answers[UA]?.text.includes('D-1') && !recD1.answers[UB]);

  // ── 8. 설정 · 활동 기록 ──
  await storeA.setQuestionPrefs(UA, { notify: false });
  await storeB.setQuestionPrefs(UB, { adultConsent: true });
  await storeA.touchActivity(UA, null, 'ko', null);
  const prefsRoom = (await adminDb.doc(`rooms/${ROOM}`).get()).data();
  check('8-1 알림 설정·성인 동의 저장', prefsRoom.memberInfo[UA].questionPrefs.notify === false && prefsRoom.memberInfo[UB].questionPrefs.adultConsent === true && Boolean(prefsRoom.memberInfo[UB].questionPrefs.adultConsentAt));
  check('8-2 기존 멤버 정보 보존', prefsRoom.memberInfo[UA].nickname === '하린' && prefsRoom.memberInfo[UB].pushSubscription?.includes('push.example.test'));
  check('8-3 마지막 활동 시각·언어 기록', Boolean(prefsRoom.memberInfo[UA].lastActiveAt) && prefsRoom.memberInfo[UA].questionPrefs.language === 'ko');
  check('8-4 한쪽만 동의 → 성인 질문 불가', !Store.isAdultQuestionAllowed(prefsRoom, membersA));

  // ── 9. 기존(구) 커플 방: 질문 필드 없음 · 닉네임만으로 식별 ──
  const OLD = '234567';
  await seedRoom(OLD, { memberInfo: { 'legacy-1': { nickname: '민수', role: 'CREATOR' }, 'legacy-2': { nickname: '서연', role: 'PARTNER' } }, members: ['legacy-1', 'legacy-2'] });
  const oldRoom = (await F.getDoc(F.doc(dbA, 'rooms', OLD))).data();
  const oldMembers = Store.resolveCoupleMembers(oldRoom, 'new-device-uid', '민수');
  check('9-1 구 커플: 닉네임으로 멤버 식별', oldMembers?.myId === 'legacy-1' && oldMembers.partnerId === 'legacy-2');
  const oldStore = Store.createDailyQuestionStore({ db: dbA, roomCode: OLD, encrypt, decrypt, now });
  clock = kst(D, 12);
  const oldQ = await oldStore.ensureTodayQuestion(oldMembers);
  const oldAfter = (await adminDb.doc(`rooms/${OLD}`).get()).data();
  check('9-2 구 커플: 오늘 질문 출제 + 기존 필드 보존', Boolean(oldQ) && oldAfter.roomSalt === 'salt-for-emulator-test-0001' && oldAfter.memberInfo['legacy-1'].nickname === '민수');
  const legacyRec = await oldStore.loadAllDays(oldMembers);
  check('9-3 구 커플: 서재 문답집 로드', legacyRec.length === 1);

  // ── 10. 성인 동의 철회 → 아무도 답하지 않은 오늘 질문만 교체 ──
  const ADULT = Q.DISCOVERY_QUESTION_BANK.find((q) => q.isAdult);
  const NEW = '345678';
  await seedRoom(NEW);
  await adminDb.doc(`rooms/${NEW}/dailyQuestions/${D}`).set({
    schemaVersion: 1, dateKey: D, questionId: ADULT.id, questionSnapshot: { id: ADULT.id, category: ADULT.category, prompt: ADULT.prompt, promptEn: ADULT.promptEn ?? '', isAdult: true },
    deliveredAt: new Date(kst(D, 8)).toISOString(), answerStatus: {}, answeredAt: {}, questionOpenedAt: { [UA]: 'opened' }, revealedAt: null, revealedByDiaryId: null, revealedVia: null,
  });
  const newStore = Store.createDailyQuestionStore({ db: dbA, roomCode: NEW, encrypt, decrypt, now });
  const replaced = await newStore.replaceAdultTodayIfUnanswered(membersA);
  const nd = await newStore.getDay(D);
  check('10-1 미답변 성인 질문 → 일반 질문으로 교체', replaced && !Q.getDiscoveryQuestion(nd.questionId)?.isAdult && nd.replacedQuestionId === ADULT.id);
  check('10-2 교체해도 개봉 기록 유지', nd.questionOpenedAt[UA] === 'opened');
  await adminDb.doc(`rooms/${NEW}/dailyQuestions/${D1}`).set({
    schemaVersion: 1, dateKey: D1, questionId: ADULT.id, questionSnapshot: { id: ADULT.id, category: ADULT.category, prompt: ADULT.prompt, promptEn: '', isAdult: true },
    deliveredAt: new Date(kst(D1, 8)).toISOString(), answerStatus: { [UA]: 'SEALED' }, answeredAt: { [UA]: 'x' }, questionOpenedAt: {}, revealedAt: null, revealedByDiaryId: null, revealedVia: null,
  });
  check('10-3 지난 성인 질문 기록은 보존', (await newStore.getDay(D1)).questionId === ADULT.id);
  await adminDb.doc(`rooms/${NEW}/dailyQuestions/${D}`).update({ questionId: ADULT.id, answerStatus: { [UB]: 'SEALED' } });
  check('10-4 누가 답한 성인 질문은 교체 안 함', (await newStore.replaceAdultTodayIfUnanswered(membersA)) === false);

  // ── 11. 질문 소진 → 최근 30개 제외하고 새 라운드 ──
  const EXH = '456789';
  const allIds = Q.DISCOVERY_QUESTION_BANK.filter((q) => !q.isAdult).map((q) => q.id);
  await seedRoom(EXH, { dailyQuestion: { usedQuestionIds: allIds } });
  const exStore = Store.createDailyQuestionStore({ db: dbA, roomCode: EXH, encrypt, decrypt, now });
  const ex = await exStore.ensureTodayQuestion(membersA);
  const recent = allIds.slice(-S.RECENT_REPEAT_GUARD);
  check('11-1 모두 사용 후에도 출제됨', Boolean(ex?.questionId));
  check('11-2 최근 30개와 겹치지 않음', ex && !recent.includes(ex.questionId), ex?.questionId);

  // ── 12. 08:00 푸시 작업 (중복 방지 · 알림 끔 · 장기 미접속) ──
  const sentTo = [];
  const send = async (sub) => {
    sentTo.push(sub.endpoint);
    return 'sent';
  };
  // 활동 기록: ROOM 은 방금 touchActivity(현재 시각), 구 커플은 20일 전
  await adminDb.doc(`rooms/${OLD}`).update({ 'memberInfo.legacy-1.lastActiveAt': new Date(kst(D, 8) - 20 * 864e5).toISOString(), 'memberInfo.legacy-1.pushSubscription': JSON.stringify({ endpoint: 'https://push.example.test/old', keys: {} }) });
  await adminDb.doc(`rooms/${ROOM}`).update({ [`memberInfo.${UA}.lastActiveAt`]: new Date(kst(D, 7)).toISOString() });
  const only = [ROOM, OLD];
  const early8 = await Job.runDailyQuestionPushJob({ db: adminDb, nowMs: kst(D, 7, 59), send, onlyRoomCodes: only });
  check('12-1 08:00 이전 호출은 발송 안 함', early8.skipped === 'before-arrival' && sentTo.length === 0);
  const [r1, r2] = await Promise.all([
    Job.runDailyQuestionPushJob({ db: adminDb, nowMs: kst(D, 8, 0), send, onlyRoomCodes: only }),
    Job.runDailyQuestionPushJob({ db: adminDb, nowMs: kst(D, 8, 1), send, onlyRoomCodes: only }),
  ]);
  check('12-2 동시 호출(cron-job.org + Vercel)에도 방당 1회', r1.claimed + r2.claimed === 1, JSON.stringify({ r1: r1.claimed, r2: r2.claimed }));
  check('12-3 알림 끈 사람(하린) 제외, 지우에게만 발송', sentTo.length === 1 && sentTo[0].endsWith('/b'), JSON.stringify(sentTo));
  check('12-4 14일 이상 미접속 커플은 발송 안 함', !sentTo.some((e) => e.endsWith('/old')) && r1.skippedRooms.inactive + r2.skippedRooms.inactive >= 1);
  const r3 = await Job.runDailyQuestionPushJob({ db: adminDb, nowMs: kst(D, 9), send, onlyRoomCodes: only });
  check('12-5 같은 날 재호출 시 발송 안 함', r3.claimed === 0 && sentTo.length === 1);
  const msg = Job.buildDailyQuestionPush(D, 'ko');
  check('12-6 알림 문구에 질문 내용 없음', !msg.body.includes(dayD.questionSnapshot.prompt) && msg.tag === `daily-question-${D}`);

  // ── 14. 회귀: 12/10 운영 사례 (04시 전에 쓴 편지 · 두 사람 답변 후 개봉) ──
  // 실제 타임라인: 편지 12/10 00:42 작성(04시 기준 12/9 연결) → 질문 12/10 18:20 확정 → 답변 18:22 · 18:50 → 편지 개봉 12/11 00:43
  const E = '2026-12-10';
  const E1 = '2026-12-09';
  async function seedIncident(code) {
    await seedRoom(code);
    await seedDiary(code, 'diary_night', { createdAt: new Date(kst(E, 0, 42)).toISOString(), discoveryDateKey: S.getDiaryDiscoveryKey(kst(E, 0, 42)), authorId: UA });
    const sA = Store.createDailyQuestionStore({ db: dbA, roomCode: code, encrypt, decrypt, now });
    const sB = Store.createDailyQuestionStore({ db: dbB, roomCode: code, encrypt, decrypt, now });
    const rm = (await F.getDoc(F.doc(dbA, 'rooms', code))).data();
    clock = kst(E, 18, 20);
    await sA.ensureTodayQuestion(Store.resolveCoupleMembers(rm, UA, '하린'));
    clock = kst(E, 18, 22);
    await sA.submitAnswer(E, UA, { text: '하린의 답', photos: [], link: null });
    clock = kst(E, 18, 50);
    await sB.submitAnswer(E, UB, { text: '지우의 답', photos: [], link: null });
    return { sA, sB };
  }
  check('14-0 00:42 작성 편지는 전날(12/9)에 연결', S.getDiaryDiscoveryKey(kst(E, 0, 42)) === E1);

  // 14-1 수정된 개봉 공개: 다음 날 08시 전(진행 중인 날)이라도 두 사람이 모두 답했으면 함께 공개
  const INC = '567890';
  const inc = await seedIncident(INC);
  const openIso = new Date(kst('2026-12-11', 0, 43)).toISOString();
  await adminDb.doc(`rooms/${INC}/diaries/diary_night`).update({ isWaxBroken: true, openedAt: openIso });
  clock = kst('2026-12-11', 0, 43);
  const incOpen = await inc.sB.revealForDiaryOpen({ diaryId: 'diary_night', discoveryDateKey: E1 }, openIso);
  const incDay = await inc.sA.getDay(E);
  check('14-1 두 사람 답변 후 편지 개봉 → 12/10 질문 공개', Boolean(incDay.revealedAt) && incDay.revealedByDiaryId === 'diary_night' && incDay.revealedVia === 'CARRY_OVER', JSON.stringify(incOpen));
  const incRm = (await F.getDoc(F.doc(dbA, 'rooms', INC))).data();
  const incRecA = await inc.sA.hydrateDay(incDay, Store.resolveCoupleMembers(incRm, UA, '하린'));
  check('14-2 공개 후 상대 답변 본문 표시', incRecA.answers[UB]?.text === '지우의 답');

  // 14-3 복구: 이미 개봉됐는데 봉인된 상태(운영 현재 상태)에서 앱을 열면 공개
  const REC = '567891';
  const rec = await seedIncident(REC);
  await adminDb.doc(`rooms/${REC}/diaries/diary_night`).update({ isWaxBroken: true, openedAt: openIso });
  clock = kst('2026-12-11', 1, 20);
  check('14-3a 복구 전: 봉인 상태 재현', (await rec.sA.getDay(E)).revealedAt === null);
  const [ra, rb] = await Promise.all([rec.sA.recoverReveals(), rec.sB.recoverReveals()]);
  const recDay = await rec.sA.getDay(E);
  check('14-3 복구: 두 기기가 동시에 실행해도 한 번만 공개', ra.length + rb.length === 1 && recDay.revealedVia === 'RECOVERED' && recDay.revealedByDiaryId === 'diary_night', JSON.stringify({ ra, rb }));
  const recAgain = await rec.sA.recoverReveals();
  check('14-4 복구 재실행: 변화 없음 (멱등)', recAgain.length === 0 && (await rec.sA.getDay(E)).revealedAt === recDay.revealedAt);
  check('14-5 복구 후 답변 · 문항 보존', recDay.answerStatus[UA] === 'SEALED' && recDay.answerStatus[UB] === 'SEALED' && Boolean(recDay.questionId));

  // 14-6 안전: 한 사람만 답한 날은 진행 중이면 공개하지 않음 (아직 답할 수 있어야 함)
  const ONE = '567892';
  await seedRoom(ONE);
  await seedDiary(ONE, 'diary_night', { createdAt: new Date(kst(E, 0, 42)).toISOString(), discoveryDateKey: E1, authorId: UA });
  const oA = Store.createDailyQuestionStore({ db: dbA, roomCode: ONE, encrypt, decrypt, now });
  const oneRm = (await F.getDoc(F.doc(dbA, 'rooms', ONE))).data();
  clock = kst(E, 18, 20);
  await oA.ensureTodayQuestion(Store.resolveCoupleMembers(oneRm, UA, '하린'));
  await oA.submitAnswer(E, UA, { text: '혼자 답', photos: [], link: null });
  await adminDb.doc(`rooms/${ONE}/diaries/diary_night`).update({ isWaxBroken: true, openedAt: openIso });
  clock = kst('2026-12-11', 0, 43);
  const oneOpen = await oA.revealForDiaryOpen({ diaryId: 'diary_night', discoveryDateKey: E1 }, openIso);
  const oneRec = await oA.recoverReveals();
  check('14-6 한 사람만 답한 진행 중 질문: 개봉 · 복구 모두 공개 안 함', oneOpen.carryOver.length === 0 && oneRec.length === 0 && (await oA.getDay(E)).revealedAt === null);
  const oB = Store.createDailyQuestionStore({ db: dbB, roomCode: ONE, encrypt, decrypt, now });
  const oneLate = await oB.submitAnswer(E, UB, { text: '늦은 답', photos: [], link: null });
  check('14-7 그래서 상대는 계속 답할 수 있음', oneLate.ok);

  // 14-8 안전: 그날에 연결된 개봉 전 편지가 있으면 복구로 앞당겨 공개하지 않음 (그 편지를 열 때 공개)
  const PEN = '567893';
  const pen = await seedIncident(PEN);
  await adminDb.doc(`rooms/${PEN}/diaries/diary_night`).update({ isWaxBroken: true, openedAt: openIso });
  await seedDiary(PEN, 'diary_e', { createdAt: new Date(kst(E, 21)).toISOString(), discoveryDateKey: E, authorId: UB });
  clock = kst('2026-12-11', 1);
  check('14-8 연결된 미개봉 편지가 있으면 복구 보류', (await pen.sA.recoverReveals()).length === 0 && (await pen.sA.getDay(E)).revealedAt === null);
  await adminDb.doc(`rooms/${PEN}/diaries/diary_e`).update({ isWaxBroken: true, openedAt: new Date(kst('2026-12-11', 9)).toISOString() });
  clock = kst('2026-12-11', 9);
  const penOpen = await pen.sA.revealForDiaryOpen({ diaryId: 'diary_e', discoveryDateKey: E }, new Date(kst('2026-12-11', 9)).toISOString());
  check('14-9 그 편지를 열면 연결 공개 (DIARY)', penOpen.linked === E && (await pen.sA.getDay(E)).revealedVia === 'DIARY');

  // 14-10 안전: 질문 도착(08:00) 전에 개봉된 편지만 있으면 복구 근거가 되지 않음 (운영 정책 1)
  const PRE = '567894';
  const pre = await seedIncident(PRE);
  await adminDb.doc(`rooms/${PRE}/diaries/diary_night`).update({ isWaxBroken: true, openedAt: new Date(kst(E, 7, 55)).toISOString() });
  clock = kst(E, 19);
  check('14-10 08:00 전에 개봉된 편지는 복구 근거 아님', (await pre.sA.recoverReveals()).length === 0);

  // ── 13. 데이터 보존 ──
  const allDays = (await adminDb.collection(`rooms/${ROOM}/dailyQuestions`).get()).docs.map((s) => s.id).sort();
  check('13-1 모든 날짜 기록 보존 (D-2, D-1, D)', JSON.stringify(allDays) === JSON.stringify([D2, D1, D]));
  const diariesLeft = (await adminDb.collection(`rooms/${ROOM}/diaries`).get()).size;
  check('13-2 교환일기 문서 보존', diariesLeft === 3);

  const passed = results.filter(Boolean).length;
  console.log(`\n결과: ${passed}/${results.length} 통과`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
