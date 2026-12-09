/**
 * 오늘의 질문 — 실제 앱(운영 화면) E2E · Firebase Emulator 전용
 *
 * 운영 Firebase에 접근하지 않는다:
 *  - 앱은 NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST 로 빌드되어 demo-warmth 에뮬레이터에 연결된다.
 *  - firestore.googleapis.com / firebasestorage / Gemini / 푸시 요청은 브라우저에서 모두 차단하고, 발생 시 실패 처리한다.
 *
 * 준비 & 실행:
 *   WARMTH_DIST_DIR=.next-emu NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npx next build
 *   npx firebase-tools emulators:exec --only firestore --project demo-warmth "node scripts/test-daily-discovery-app-e2e.mjs"
 */
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { webcrypto } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const require = createRequire(path.join(root, 'package.json'));
const puppeteer = require('puppeteer-core');
const admin = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const projectId = process.env.GCLOUD_PROJECT || 'demo-warmth';
if (!process.env.FIRESTORE_EMULATOR_HOST || !projectId.startsWith('demo-')) {
  console.error('에뮬레이터(demo- 프로젝트)에서만 실행합니다.');
  process.exit(1);
}
const PORT = Number(process.env.E2E_PORT || 3200);
const BASE = `http://localhost:${PORT}/`;
const SHOT_DIR = process.env.SHOT_DIR || path.join(root, '.preview-shots', 'app-e2e');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const CHROME =
  process.env.CHROME_PATH ||
  (os.platform() === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 앱과 같은 방식의 E2EE (src/lib/crypto.ts 와 동일 포맷) ──
async function encryptText(roomCode, plain, salt) {
  const enc = new TextEncoder();
  const base = await webcrypto.subtle.importKey('raw', enc.encode(`warmth_room_e2ee_${roomCode}`), { name: 'PBKDF2' }, false, ['deriveKey']);
  const key = await webcrypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode(`warmth_salt_${salt}`), iterations: 100000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain)));
  return `e2ee:v1:${Buffer.from(iv).toString('base64')}:${Buffer.from(ct).toString('base64')}`;
}

// ── 시드 데이터 (에뮬레이터) ──
const db = getFirestore(admin.initializeApp({ projectId }, 'seed'));
const ROOM = '612345';
const SALT = 'e2e-room-salt-0000000001';
const UA = 'user_e2e_harin';
const UB = 'user_e2e_jiu';
const D = '2026-12-10';
const kst = (dateKey, hh, mm = 0) => Date.parse(`${dateKey}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+09:00`);
const FAKE_NOW = kst(D, 10);

async function seed() {
  const iso = (ms) => new Date(ms).toISOString();
  await db.doc(`rooms/${ROOM}`).set({
    roomId: ROOM,
    roomCode: ROOM,
    status: 'MATCHED',
    currentTurn: UA,
    members: [UA, UB],
    memberInfo: { [UA]: { nickname: '하린', role: 'CREATOR' }, [UB]: { nickname: '지우', role: 'PARTNER' } },
    roomSalt: SALT,
    createdAt: iso(kst('2026-11-01', 12)),
    matchedAt: iso(kst('2026-11-01', 12)),
    latestDiaryId: 'diary_e2e_b1',
    lastWrittenByUser: { [UB]: iso(kst(D, 9)) },
  });
  const base = { waxColor: '#6B1724', photos: [] };
  await db.doc(`rooms/${ROOM}/diaries/diary_e2e_a0`).set({
    ...base,
    diaryId: 'diary_e2e_a0',
    authorId: UA,
    authorName: '하린',
    recipientId: UB,
    recipientName: '지우',
    title: await encryptText(ROOM, '어제의 첫 편지', SALT),
    content: await encryptText(ROOM, '하린이 어제 쓴 편지입니다. 기존 교환일기 회귀 확인용.', SALT),
    createdAt: iso(kst('2026-12-09', 21)),
    discoveryDateKey: '2026-12-09',
    mission: { type: 'TEXT', prompt: '한 줄 남기기', isPassed: true },
    isWaxBroken: true,
    openedAt: iso(kst('2026-12-09', 22)),
  });
  await db.doc(`rooms/${ROOM}/diaries/diary_e2e_b1`).set({
    ...base,
    diaryId: 'diary_e2e_b1',
    authorId: UB,
    authorName: '지우',
    recipientId: UA,
    recipientName: '하린',
    title: await encryptText(ROOM, '오늘 아침의 답장', SALT),
    content: await encryptText(ROOM, '지우가 오늘 오전 9시에 쓴 편지입니다.', SALT),
    createdAt: iso(kst(D, 9)),
    discoveryDateKey: D,
    mission: { type: 'TEXT', prompt: '한 줄 남기기', isPassed: true },
    isWaxBroken: false,
  });
}

// ── 앱 서버 (별도 빌드 · 별도 포트) ──
function startServer() {
  const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', String(PORT)], {
    cwd: root,
    env: { ...process.env, WARMTH_DIST_DIR: process.env.E2E_DIST_DIR || '.next-emu', NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (b) => process.stderr.write(`[next] ${b}`));
  return child;
}
async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error('앱 서버 시작 실패');
}

// ── 브라우저 도우미 ──
const blocked = [];
const externalBlocked = [];
async function openUser(browser, { uid, name, partner, role, viewport, label }) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(viewport);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    // 운영 Firebase(실패 처리) / 외부 AI·푸시(기존 기능, 차단만)
    if (/firestore\.googleapis\.com|firebasestorage|identitytoolkit|securetoken/i.test(u)) {
      blocked.push(`${label}: ${u.slice(0, 120)}`);
      return req.abort();
    }
    if (/generativelanguage|\/api\/gemini|\/api\/push/i.test(u)) {
      externalBlocked.push(u);
      return req.abort();
    }
    req.continue();
  });
  await page.evaluateOnNewDocument(
    ({ fakeNow, uid, name, partner, role, room }) => {
      // 시계를 테스트 시각(KST 10:00)으로 이동 (흐름은 실제 시간과 같은 속도)
      const RealDate = Date;
      const offset = fakeNow - RealDate.now();
      class FakeDate extends RealDate {
        constructor(...a) {
          if (a.length === 0) super(RealDate.now() + offset);
          else super(...a);
        }
        static now() {
          return RealDate.now() + offset;
        }
      }
      window.Date = FakeDate;
      try {
        if (!localStorage.getItem('warmth_user_uid')) {
          localStorage.setItem('warmth_user_uid', uid);
          localStorage.setItem('warmth_active_room_code', room);
          localStorage.setItem('warmth_active_user_name', name);
          localStorage.setItem('warmth_active_partner_name', partner);
          localStorage.setItem('warmth_active_user_role', role);
          localStorage.setItem('warmth_onboarding_done', 'true');
        }
      } catch {}
    },
    { fakeNow: FAKE_NOW, uid, name, partner, role, room: ROOM }
  );
  return { page, errors, ctx };
}

const textOf = (page) => page.evaluate(() => document.body.innerText);
async function waitFor(page, fn, timeout = 10000, arg) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn, arg).catch(() => false)) return true;
    await sleep(200);
  }
  return false;
}
async function clickText(page, t, scope = 'button') {
  const ok = await page.evaluate(
    (t, scope) => {
      const el = [...document.querySelectorAll(scope)].filter((e) => e.innerText.includes(t) && !e.disabled).pop();
      if (!el) return false;
      el.click();
      return true;
    },
    t,
    scope
  );
  if (!ok) throw new Error(`클릭 대상 없음: ${t}`);
  await sleep(400);
}
async function clickSel(page, sel) {
  await page.waitForSelector(sel, { timeout: 10000 });
  await page.$eval(sel, (el) => el.click());
  await sleep(400);
}
const cardText = (page) => page.evaluate(() => document.querySelector('section[aria-label="오늘의 질문"]')?.innerText ?? '');
async function openEnvelope(page) {
  const env = await page.$('[data-testid="question-envelope"]');
  if (!env) return false;
  await env.click();
  await page.waitForSelector('[data-testid="question-stage"][data-phase="open"]', { timeout: 10000 });
  await sleep(500);
  return true;
}
async function answer(page, body) {
  await openEnvelope(page);
  await clickText(page, '답하기');
  await page.waitForSelector('div[role="dialog"] textarea', { timeout: 8000 });
  await page.type('div[role="dialog"] textarea', body);
  await clickText(page, '쪽지 봉인하기');
  await waitFor(page, () => !document.querySelector('div[role="dialog"] textarea'), 10000);
  await sleep(2000);
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
const getDay = async () => (await db.doc(`rooms/${ROOM}/dailyQuestions/${D}`).get()).data();

async function main() {
  await seed();
  const server = startServer();
  let browser;
  try {
    await waitForServer();
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
    if (process.env.E2E_EXPECT_DISABLED === '1') {
      // 롤백 스위치(NEXT_PUBLIC_DAILY_QUESTION_ENABLED=false) 빌드: 기존 앱만 동작해야 한다
      const X = await openUser(browser, { uid: UA, name: '하린', partner: '지우', role: 'CREATOR', viewport: { width: 390, height: 844, isMobile: true, hasTouch: true }, label: 'off' });
      await X.page.goto(BASE, { waitUntil: 'networkidle2' });
      await sleep(3000);
      check('OFF-1 홈: 기존 화면 정상 (편지 열어보기)', (await textOf(X.page)).includes('편지 열어보기'));
      check('OFF-2 홈: 오늘의 질문 카드 없음', !(await X.page.$('section[aria-label="오늘의 질문"]')));
      check('OFF-3 질문 출제 안 됨 (데이터 변경 없음)', !(await getDay()));
      await clickSel(X.page, 'button[title="서재"]');
      await sleep(1500);
      check('OFF-4 서재: 구분 탭 없이 기존 교환일기만', !(await X.page.$('[data-testid="library-tab-QUESTION"]')) && (await textOf(X.page)).includes('일기 보관함'));
      check('OFF-5 운영 Firebase 요청 없음 · 런타임 오류 없음', blocked.length === 0 && X.errors.length === 0, X.errors.join(' | '));
      const ok = results.filter(Boolean).length;
      console.log(`\n결과(기능 OFF): ${ok}/${results.length} 통과`);
      process.exitCode = ok === results.length ? 0 : 1;
      return;
    }
    const A = await openUser(browser, { uid: UA, name: '하린', partner: '지우', role: 'CREATOR', viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, label: 'A(mobile)' });
    const B = await openUser(browser, { uid: UB, name: '지우', partner: '하린', role: 'PARTNER', viewport: { width: 1280, height: 860 }, label: 'B(desktop)' });

    // 1. 홈 카드 (모바일 A · 데스크톱 B)
    await A.page.goto(BASE, { waitUntil: 'networkidle2' });
    const homeA = await waitFor(A.page, () => Boolean(document.querySelector('section[aria-label="오늘의 질문"]')), 15000);
    await shot(A.page, '01-home-mobile');
    check('1-1 모바일 홈에 오늘의 질문 카드 표시', homeA);
    check('1-2 기존 홈: 도착한 편지 열어보기 버튼 유지', (await textOf(A.page)).includes('편지 열어보기'));
    const envA = await waitFor(A.page, () => Boolean(document.querySelector('[data-testid="question-envelope"]')), 10000);
    check('1-3 미개봉 질문은 봉투로 표시', envA);
    let dayAfterOpen = null;
    for (let i = 0; i < 25 && !dayAfterOpen; i++) {
      dayAfterOpen = await getDay();
      if (!dayAfterOpen) await sleep(200);
    }
    check('1-4 08:00 이후 첫 접속 시 오늘 질문 출제 (에뮬레이터)', Boolean(dayAfterOpen?.questionId), dayAfterOpen?.questionId);

    await B.page.goto(BASE, { waitUntil: 'networkidle2' });
    const homeB = await waitFor(B.page, () => Boolean(document.querySelector('section[aria-label="오늘의 질문"]')), 15000);
    check('1-5 데스크톱 홈에 오늘의 질문 카드 표시', homeB);

    // 2. 사용자별 개봉 + 같은 질문
    await openEnvelope(A.page);
    await shot(A.page, '02-opened-mobile');
    const day2 = await getDay();
    check('2-1 A만 개봉 기록', Boolean(day2.questionOpenedAt?.[UA]) && !day2.questionOpenedAt?.[UB]);
    check('2-2 B 화면은 여전히 봉투', Boolean(await B.page.$('[data-testid="question-envelope"]')));
    await openEnvelope(B.page);
    const prompt = day2.questionSnapshot.prompt;
    check('2-3 두 사람에게 같은 질문 표시', (await cardText(A.page)).includes(prompt) && (await cardText(B.page)).includes(prompt), prompt);

    // 3. 답변 봉인 + 실시간 동기화 + 공개 전 비노출
    await answer(A.page, '하린의 비밀 답 복숭아');
    await shot(A.page, '03-sealed-mobile');
    const day3 = await getDay();
    check('3-1 A 답변 봉인 저장', day3.answerStatus?.[UA] === 'SEALED');
    const rawA = (await db.doc(`rooms/${ROOM}/dailyQuestions/${D}/answers/${UA}`).get()).data();
    check('3-2 저장된 답변은 E2EE 암호문', rawA?.text?.startsWith('e2ee:v1:') && !JSON.stringify(rawA).includes('복숭아'));
    const bSees = await waitFor(B.page, () => /답변 완료|봉인 완료|sealed|answered/i.test(document.querySelector('section[aria-label="오늘의 질문"]')?.innerText ?? ''), 8000);
    await shot(B.page, '03-partner-desktop');
    check('3-3 B 화면에 상대 봉인 상태 실시간 반영', bSees, (await cardText(B.page)).replace(/\s+/g, ' ').slice(0, 120));
    check('3-4 B 화면 어디에도 A 답변 본문 없음', !(await textOf(B.page)).includes('복숭아') && !(await B.page.content()).includes('복숭아'));
    await answer(B.page, '지우의 답은 수박');
    check('3-5 B 답변 봉인 저장', (await getDay()).answerStatus?.[UB] === 'SEALED');

    // 4. 일기 개봉 → 공개 (A가 지우의 오늘 편지를 연다)
    await clickText(A.page, '편지 열어보기');
    const wax = '[aria-label="실링 왁스 3초간 꾹 눌러 개봉"]';
    await A.page.waitForSelector(wax, { timeout: 10000 });
    const box = await (await A.page.$(wax)).boundingBox();
    await A.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await A.page.mouse.down();
    await sleep(3800);
    await A.page.mouse.up();
    const opened = await waitFor(A.page, () => document.body.innerText.includes('지우가 오늘 오전 9시에 쓴 편지'), 15000);
    check('4-1 기존 왁스 개봉 → 편지 본문 열람', opened);
    const revealedInLetter = await waitFor(A.page, () => document.body.innerText.includes('지우의 답은 수박'), 15000);
    await A.page.evaluate(() => document.querySelector('[data-testid="letter-open-archive"]')?.scrollIntoView({ block: 'center' }));
    await sleep(800);
    await shot(A.page, '04-letter-reveal-mobile');
    check('4-2 편지 아래에 두 답변 공개', revealedInLetter && (await textOf(A.page)).includes('하린의 비밀 답 복숭아'));
    const day4 = await getDay();
    check('4-3 공개 기록: 이 일기로 공개됨', Boolean(day4.revealedAt) && day4.revealedByDiaryId === 'diary_e2e_b1' && day4.revealedVia === 'DIARY');
    const diaryDoc = (await db.doc(`rooms/${ROOM}/diaries/diary_e2e_b1`).get()).data();
    check('4-4 기존 일기 개봉 필드 정상 (isWaxBroken)', diaryDoc.isWaxBroken === true && Boolean(diaryDoc.openedAt));

    // 5. B 실시간: 공개 후 상대 답 보임
    const revealBtn = await waitFor(B.page, () => document.body.innerText.includes('함께 열린 두 사람의 답 보기'), 12000);
    if (revealBtn) await clickText(B.page, '함께 열린 두 사람의 답 보기');
    const bRevealed = await waitFor(B.page, () => document.body.innerText.includes('복숭아'), 8000);
    await shot(B.page, '05-partner-after-reveal-desktop');
    check('5-1 공개 후 B 홈에서 A 답변 확인 가능', bRevealed);

    // 6. 편지 → 서재 문답집
    await clickSel(A.page, '[data-testid="letter-open-archive"]');
    const inArchive = await waitFor(A.page, () => Boolean(document.querySelector('[data-testid="archive-detail"]')), 12000);
    await shot(A.page, '06-archive-detail-mobile');
    check('6-1 편지에서 서재 문답집 상세로 이동', inArchive && (await textOf(A.page)).includes('지우의 답은 수박'));
    await A.page.keyboard.press('Escape');
    await sleep(600);

    // 7. B: 서재 탭 (교환일기 회귀 + 문답집)
    await clickSel(B.page, 'button[title="서재"]');
    await B.page.waitForSelector('[data-testid="library-tab-DIARY"]', { timeout: 10000 });
    await sleep(800);
    const diaryTabText = await textOf(B.page);
    check('7-1 서재 기본은 교환일기 (기존 목록 유지)', diaryTabText.includes('일기 보관함') && diaryTabText.includes('어제의 첫 편지'));
    await clickSel(B.page, '[data-testid="library-tab-QUESTION"]');
    const qa = await waitFor(B.page, () => document.querySelectorAll('[data-testid="archive-entry"]').length > 0, 12000);
    await shot(B.page, '07-library-question-desktop');
    const count = await B.page.$eval('[data-testid="archive-together-count"]', (el) => el.getAttribute('data-count')).catch(() => null);
    check('7-2 문답집에 오늘 기록 표시', qa && (await textOf(B.page)).includes('복숭아'));
    check('7-3 함께 답한 질문 수 = 1', count === '1', String(count));
    await clickSel(B.page, '[data-testid="archive-entry"]');
    await B.page.waitForSelector('[data-testid="archive-open-diary"]', { timeout: 8000 });
    await clickSel(B.page, '[data-testid="archive-open-diary"]');
    const bDiary = await waitFor(B.page, () => document.body.innerText.includes('지우가 오늘 오전 9시에 쓴 편지'), 10000);
    check('7-4 문답집 → 연결된 교환일기로 이동', bDiary);

    // 8. 설정 (알림 · 성인 동의)
    await clickSel(A.page, 'button[aria-label="더보기 설정"]');
    await A.page.waitForSelector('[data-testid="dq-notify-toggle"]', { timeout: 10000 });
    await A.page.evaluate(() => document.querySelector('[data-testid="dq-notify-toggle"]').scrollIntoView({ block: 'center' }));
    await sleep(400);
    await shot(A.page, '08-settings-mobile');
    await clickSel(A.page, '[data-testid="dq-notify-toggle"]');
    await sleep(1200);
    let room = (await db.doc(`rooms/${ROOM}`).get()).data();
    check('8-1 오늘의 질문 알림 끄기 저장', room.memberInfo[UA].questionPrefs?.notify === false);
    await clickSel(A.page, '[data-testid="dq-adult-toggle"]');
    const confirmShown = Boolean(await A.page.$('[data-testid="dq-adult-confirm"]'));
    check('8-2 성인 질문 켜기 전 확인 단계', confirmShown);
    await clickSel(A.page, '[data-testid="dq-adult-confirm"]');
    await sleep(1200);
    room = (await db.doc(`rooms/${ROOM}`).get()).data();
    check('8-3 성인 동의 저장 (본인만)', room.memberInfo[UA].questionPrefs?.adultConsent === true && !room.memberInfo[UB].questionPrefs?.adultConsent);
    check('8-4 기존 멤버 정보 보존', room.memberInfo[UA].nickname === '하린' && room.roomSalt === SALT && room.latestDiaryId === 'diary_e2e_b1');

    // 9. 안전 · 오류
    check('9-1 운영 Firebase 요청 없음 (모두 에뮬레이터)', blocked.length === 0, blocked.slice(0, 3).join(' | '));
    console.log(`   ℹ️ 기존 기능의 Gemini·푸시 요청 ${externalBlocked.length}건은 테스트에서 차단됨 (오늘의 질문과 무관: 편지 개봉 시 온기 분석)`);
    const errs = [...A.errors, ...B.errors];
    check('9-2 페이지 런타임 오류 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
    const allDays = (await db.collection(`rooms/${ROOM}/dailyQuestions`).get()).size;
    const diaries = (await db.collection(`rooms/${ROOM}/diaries`).get()).size;
    check('9-3 데이터 보존 (질문 1 · 일기 2)', allDays === 1 && diaries === 2, `${allDays}/${diaries}`);
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
  const passed = results.filter(Boolean).length;
  console.log(`\n결과: ${passed}/${results.length} 통과 (스크린샷: ${SHOT_DIR})`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
