/**
 * 감사일기 · 책장 — 실제 앱(운영 화면) E2E · Firebase Emulator 전용
 *
 * 운영 Firebase에 접근하지 않는다 (demo-warmth 에뮬레이터 · 운영 도메인 요청은 차단 후 실패 처리).
 *   WARMTH_DIST_DIR=.next-emu NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npx next build
 *   npx firebase-tools emulators:exec --only firestore --project demo-warmth "node scripts/test-journal-app-e2e.mjs"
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
const PORT = Number(process.env.E2E_PORT || 3210);
const BASE = `http://localhost:${PORT}/`;
const SHOT_DIR = process.env.SHOT_DIR || path.join(root, '.preview-shots', 'journal-e2e');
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
const ROOM = '623456';
const SALT = 'e2e-room-salt-0000000001';
const UA = 'user_e2e_harin';
const UB = 'user_e2e_jiu';
const D = '2026-12-13'; // 감사 편지는 일요일 08:00 이후에만 열리므로 '오늘'은 일요일이다
const GW = '2026-12-07'; // 이번 주(일요일 12-13 도착) → 12월 책
const GL = '2026-11-23'; // 늦게 공개된 지난주(일요일 11-29) → 11월 책
const QL = '2026-11-28'; // 늦게 공개된 질문 → 11월 책
const kst = (dateKey, hh, mm = 0) => Date.parse(`${dateKey}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+09:00`);
const FAKE_NOW = kst(D, 10);

const iso = (ms) => new Date(ms).toISOString();
const enc = (t) => encryptText(ROOM, t, SALT);
const PNG = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'public/icon-192.png')).toString('base64');

async function seed() {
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
    latestDiaryId: 'd_b_dec',
    lastWrittenByUser: { [UB]: iso(kst(D, 9)) },
  });
  const base = { waxColor: '#6B1724', photos: [], mission: { type: 'TEXT', prompt: '한 줄 남기기', isPassed: true } };
  const diary = async (id, author, title, content, created, opened, extra = {}) =>
    db.doc(`rooms/${ROOM}/diaries/${id}`).set({
      ...base,
      diaryId: id,
      authorId: author,
      authorName: author === UA ? '하린' : '지우',
      recipientId: author === UA ? UB : UA,
      recipientName: author === UA ? '지우' : '하린',
      title: await enc(title),
      content: await enc(content),
      createdAt: iso(created),
      isWaxBroken: opened,
      ...(opened ? { openedAt: iso(created + 3600e3) } : {}),
      ...extra,
    });
  await diary('d_a_nov', UA, '11월의 첫 편지', '하린의 십일월 편지 원문입니다.', kst('2026-11-20', 21), true);
  await diary('d_b_nov', UB, '사진 한 장', '지우의 사진 편지 원문입니다.', kst('2026-11-25', 20), true, { photos: [await enc(PNG)] });
  await diary('d_a_dec', UA, '12월의 편지', '하린의 십이월 편지 원문입니다.', kst('2026-12-09', 21), true);
  await diary('d_b_dec', UB, '아직 열지 않은 답장', '지우의 봉인된 편지 비밀 원문입니다.', kst(D, 9), false);

  // 늦게 공개된 지난 질문 (11/28 질문 → 12/3 공개)
  const snap = { id: 'seed-q-late', category: 'DAILY', prompt: '요즘 가장 자주 떠올리는 장면은?', promptEn: 'What scene comes to mind most often lately?', isAdult: false };
  await db.doc(`rooms/${ROOM}/dailyQuestions/${QL}`).set({
    schemaVersion: 1,
    dateKey: QL,
    questionId: snap.id,
    questionSnapshot: snap,
    deliveredAt: iso(kst(QL, 8)),
    answerStatus: { [UA]: 'SEALED', [UB]: 'SEALED' },
    answeredAt: { [UA]: iso(kst(QL, 22)), [UB]: iso(kst('2026-12-03', 21)) },
    questionOpenedAt: { [UA]: iso(kst(QL, 21)), [UB]: iso(kst('2026-12-03', 20)) },
    revealedAt: iso(kst('2026-12-03', 22)),
    revealedByDiaryId: null,
    revealedVia: 'CARRY_OVER',
  });
  for (const [uid, text, at] of [
    [UA, '하린의 늦은 질문 답 — 바닷가 산책', kst(QL, 22)],
    [UB, '지우의 늦은 질문 답 — 귤 까먹던 밤', kst('2026-12-03', 21)],
  ]) {
    await db.doc(`rooms/${ROOM}/dailyQuestions/${QL}/answers/${uid}`).set({ memberId: uid, dateKey: QL, status: 'SEALED', text: await enc(text), photos: [], link: null, sealedAt: iso(at) });
  }

  // 늦게 공개된 지난주 감사일기 (11/23 주 → 12/2 지우 봉인으로 공개)
  await db.doc(`rooms/${ROOM}/gratitudeWeeks/${GL}`).set({
    schemaVersion: 1,
    weekKey: GL,
    deliveredAt: iso(kst('2026-11-29', 8)),
    openedAt: { [UA]: iso(kst('2026-11-29', 9)), [UB]: iso(kst('2026-12-02', 20)) },
    sealedAt: { [UA]: iso(kst('2026-11-29', 10)), [UB]: iso(kst('2026-12-02', 21)) },
    itemCount: { [UA]: 1, [UB]: 1 },
    photoCount: { [UA]: 0, [UB]: 0 },
    revealedAt: iso(kst('2026-12-02', 21)),
  });
  for (const [uid, text, at] of [
    [UA, '하린의 지난주 감사 — 따뜻한 국수', kst('2026-11-29', 10)],
    [UB, '지우의 늦은 감사 — 함께 본 노을', kst('2026-12-02', 21)],
  ]) {
    await db.doc(`rooms/${ROOM}/gratitudeWeeks/${GL}/entries/${uid}`).set({ memberId: uid, weekKey: GL, items: [{ id: 'i1', text: await enc(text), photoId: null }], sealedAt: iso(at) });
  }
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
async function clickSel(page, sel) {
  await page.waitForSelector(sel, { timeout: 10000 });
  await page.$eval(sel, (el) => el.click());
  await sleep(400);
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
const has = (page, id) => page.$(`[data-testid="${id}"]`).then(Boolean);
const week = async (k) => (await db.doc(`rooms/${ROOM}/gratitudeWeeks/${k}`).get()).data();
const roomDoc = async () => (await db.doc(`rooms/${ROOM}`).get()).data();

async function composeAndSeal(page, texts, photo = false) {
  await page.waitForSelector('[data-testid="gratitude-card"]', { timeout: 20000 });
  if (await has(page, 'gratitude-note')) {
    await clickSel(page, '[data-testid="gratitude-note"]');
    await sleep(1300);
  }
  await clickSel(page, '[data-testid="gratitude-write"]');
  await page.waitForSelector('[data-testid="gratitude-composer"]', { timeout: 8000 });
  const tas = await page.$$('[data-testid="gratitude-item"] textarea');
  for (let i = 0; i < texts.length; i++) await tas[i].type(texts[i]);
  if (photo) {
    const add = await page.$$('[data-testid="gratitude-add-photo"]');
    const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 4000 }), add[0].click()]);
    await chooser.accept([path.join(root, 'public/icon-192.png')]);
    await sleep(1500);
  }
  await sleep(600);
  await clickSel(page, '[data-testid="gratitude-seal"]');
  await waitFor(page, () => !document.querySelector('[data-testid="gratitude-composer"]'), 12000);
  await sleep(1200);
}

const timings = {};
async function openShelf(page) {
  const t0 = Date.now();
  await clickSel(page, 'button[title="온기 유리병 (기억의 병)"]');
  await sleep(1500);
  if (!(await page.$('[data-testid="collection-view"][data-mode="bookshelf"]'))) await clickSel(page, '[data-testid="collection-mode-bookshelf"]');
  await page.waitForSelector('[data-testid="bookshelf-view"]', { timeout: 30000 });
  await page.waitForFunction(() => window.__bookshelf && window.__bookshelf.bookIds().length > 0, { timeout: 30000 });
  (timings.shelf ||= []).push(Date.now() - t0);
  await sleep(1500);
}
async function leaveShelf(page) {
  await clickSel(page, 'button[title="책상으로 돌아가기"]');
  await sleep(800);
}
const bookIds = (page) => page.evaluate(() => window.__bookshelf.bookIds().slice().sort());
async function readBook(page, id) {
  await page.evaluate(() => window.__bookshelf.finishAll());
  const t0 = Date.now();
  await page.evaluate((id) => window.__bookshelf.read(id), id);
  await page.waitForFunction(() => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.phase === 'reading', { timeout: 30000 });
  await page.waitForFunction(() => window.__bookshelf?.readingState()?.stats, { timeout: 20000 });
  (timings.read ||= []).push(Date.now() - t0);
  await sleep(1500);
  const texts = (await page.evaluate(() => window.__bookshelf.readingTexts())).join('\n');
  await page.evaluate(() => window.__bookshelf.closeBook());
  await page.waitForFunction(() => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.phase === 'idle', { timeout: 20000 }).catch(() => {});
  await sleep(800);
  return texts;
}
const flat = (s) => s.replace(/\s+/g, '');
const bid = (kind, month) => `${ROOM}:${kind}:${month}`;

async function main() {
  await seed();
  const server = startServer();
  let browser;
  try {
    await waitForServer();
    const gpuArgs = process.env.GPU === '0' ? [] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', ...gpuArgs] });
    if (process.env.E2E_EXPECT_DISABLED === '1') {
      // 롤백 스위치 빌드 (NEXT_PUBLIC_WEEKLY_GRATITUDE_ENABLED=false · NEXT_PUBLIC_MEMORY_BOOKSHELF_ENABLED=false)
      const X = await openUser(browser, { uid: UA, name: '하린', partner: '지우', role: 'CREATOR', viewport: { width: 390, height: 844, isMobile: true, hasTouch: true }, label: 'off' });
      await X.page.goto(BASE, { waitUntil: 'networkidle2' });
      await sleep(3500);
      check('OFF-1 홈: 기존 화면 정상 (편지 열어보기)', (await textOf(X.page)).includes('편지 열어보기'));
      check('OFF-2 홈: 감사일기 카드 없음', !(await has(X.page, 'gratitude-card')));
      check('OFF-3 감사 주 문서 새로 만들지 않음', !(await week(GW)));
      await clickSel(X.page, 'button[title="온기 유리병 (기억의 병)"]');
      await sleep(3000);
      check('OFF-4 유리병: 기존 [왁스 | 구슬]만 (책장 버튼 없음)', !(await has(X.page, 'collection-mode-bookshelf')) && (await textOf(X.page)).includes('구슬'));
      await clickSel(X.page, 'button[title="책상으로 돌아가기"]');
      await clickSel(X.page, 'button[title="서재"]');
      await sleep(1500);
      check('OFF-5 서재: 감사 탭 없음 · 교환일기 목록 유지', !(await has(X.page, 'library-tab-GRATITUDE')) && (await textOf(X.page)).includes('11월의 첫 편지'));
      const wk = await week(GL);
      check('OFF-6 기존 감사 데이터 보존 (삭제 · 변경 없음)', wk?.revealedAt && Object.keys(wk.sealedAt).length === 2);
      check('OFF-7 운영 Firebase 요청 없음 · 런타임 오류 없음', blocked.length === 0 && X.errors.length === 0, X.errors.join(' | '));
      const ok = results.filter(Boolean).length;
      console.log(`\n결과(기능 OFF): ${ok}/${results.length} 통과`);
      process.exitCode = ok === results.length ? 0 : 1;
      return;
    }
    const A = await openUser(browser, { uid: UA, name: '하린', partner: '지우', role: 'CREATOR', viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, label: 'A(mobile)' });
    const B = await openUser(browser, { uid: UB, name: '지우', partner: '하린', role: 'PARTNER', viewport: { width: 1280, height: 860 }, label: 'B(desktop)' });

    // ── G. 감사일기 ──
    await A.page.goto(BASE, { waitUntil: 'networkidle2' });
    const cardA = await waitFor(A.page, () => Boolean(document.querySelector('[data-testid="gratitude-card"]')), 20000);
    check('G1 홈에 감사일기 카드 (이번 주 도착)', cardA);
    let w = null;
    for (let i = 0; i < 25 && !w; i++) {
      w = await week(GW);
      if (!w) await sleep(200);
    }
    check('G2 이번 주 노트 문서 1개 생성 (본문 없음)', Boolean(w) && !('items' in (w || {})) && w?.revealedAt === null, JSON.stringify(w?.sealedAt));
    await shot(A.page, 'g1-home-mobile');
    await composeAndSeal(A.page, ['하린의 감사 하나 — 아침 커피', '하린의 감사 둘 — 고양이 낮잠'], true);
    w = await week(GW);
    check('G3 A 봉인 → 개수 · 사진 수만 주 문서에', w.itemCount?.[UA] === 2 && w.photoCount?.[UA] === 1 && w.revealedAt === null);
    const entA = (await db.doc(`rooms/${ROOM}/gratitudeWeeks/${GW}/entries/${UA}`).get()).data();
    const photosA = await db.collection(`rooms/${ROOM}/gratitudeWeeks/${GW}/entries/${UA}/photos`).get();
    check('G4 항목 본문 · 사진 모두 E2EE 암호문', entA.items.every((i) => i.text.startsWith('e2ee:v1:')) && photosA.docs.every((d) => d.data().src.startsWith('e2ee:v1:')) && photosA.size === 1);
    check('G5 A 화면: 상대 기다림', await waitFor(A.page, () => Boolean(document.querySelector('[data-testid="gratitude-waiting"]')), 8000));

    await B.page.goto(BASE, { waitUntil: 'networkidle2' });
    await B.page.waitForSelector('[data-testid="gratitude-card"]', { timeout: 20000 });
    await sleep(1500);
    check('G6 공개 전: B 화면 · DOM 어디에도 A 감사 본문 없음', !(await B.page.content()).includes('아침 커피'));
    await composeAndSeal(B.page, ['지우의 감사 — 같이 먹은 붕어빵']);
    w = await week(GW);
    check('G7 둘 다 봉인 → 공개 (revealedAt)', Boolean(w.revealedAt) && Object.keys(w.sealedAt).length === 2);
    const bSees = await waitFor(B.page, () => document.body.innerText.includes('아침 커피'), 10000);
    if (!bSees && (await has(B.page, 'gratitude-view-reveal'))) await clickSel(B.page, '[data-testid="gratitude-view-reveal"]');
    check('G8 공개 후 B 가 A 감사 열람', bSees || (await waitFor(B.page, () => document.body.innerText.includes('아침 커피'), 8000)));
    await shot(B.page, 'g8-reveal-desktop');
    const aReveal = await waitFor(A.page, () => Boolean(document.querySelector('[data-testid="gratitude-view-reveal"]')), 10000);
    if (aReveal) await clickSel(A.page, '[data-testid="gratitude-view-reveal"]');
    check('G9 A 화면 실시간 공개 → 붕어빵 보임', await waitFor(A.page, () => document.body.innerText.includes('붕어빵'), 10000));
    await A.page.keyboard.press('Escape');
    await sleep(600);

    // 서재 감사 탭
    await clickSel(B.page, 'button[title="서재"]');
    await B.page.waitForSelector('[data-testid="library-tab-GRATITUDE"]', { timeout: 10000 });
    await clickSel(B.page, '[data-testid="library-tab-GRATITUDE"]');
    const arch = await waitFor(B.page, () => document.querySelectorAll('[data-testid="gratitude-entry"]').length >= 2, 15000);
    const total = await B.page.$eval('[data-testid="gratitude-total"]', (e) => e.innerText).catch(() => '');
    await shot(B.page, 'g10-library-desktop');
    check('G10 서재 감사 탭: 두 주 표시 + 누적', arch, total.replace(/\s+/g, ' '));
    await clickSel(B.page, '[data-testid="library-tab-DIARY"]');
    await sleep(800);
    check('G11 서재 교환일기 탭 기존 목록 유지', (await textOf(B.page)).includes('11월의 첫 편지'));

    // ── S. 책장 (A) ──
    await openShelf(A.page);
    await shot(A.page, 's1-shelf-mobile');
    const ids = await bookIds(A.page);
    const expected = [bid('DIARY', '2026-11'), bid('DIARY', '2026-12'), bid('GRATITUDE', '2026-11'), bid('GRATITUDE', '2026-12'), bid('QUESTION', '2026-11')].sort();
    check('S1 세 종류 월별 책 (빈 책 없음 · 늦은 기록은 원래 월)', JSON.stringify(ids) === JSON.stringify(expected), ids.join(', '));

    const dDec = await readBook(A.page, bid('DIARY', '2026-12'));
    check('S2 12월 교환일기: 내 편지 원문', flat(dDec).includes(flat('하린의 십이월 편지 원문입니다.')));
    check('S3 12월 교환일기: 미개봉 상대 편지는 봉인 (제목 · 본문 없음)', !dDec.includes('아직 열지 않은 답장') && !dDec.includes('비밀 원문') && /열리지 않은|봉인|Sealed/.test(dDec));
    check('S4 DOM 에도 봉인 원문 없음', !(await A.page.content()).includes('비밀 원문'));
    const dNov = await readBook(A.page, bid('DIARY', '2026-11'));
    check('S5 11월 교환일기: 두 편지 · 사진', flat(dNov).includes(flat('하린의 십일월 편지')) && flat(dNov).includes(flat('지우의 사진 편지')) && dNov.includes('[photo:'));
    const qNov = await readBook(A.page, bid('QUESTION', '2026-11'));
    check('S6 늦게 공개된 질문 → 11월 문답 책에 두 답', flat(qNov).includes(flat('바닷가 산책')) && flat(qNov).includes(flat('귤 까먹던 밤')));
    const gNov = await readBook(A.page, bid('GRATITUDE', '2026-11'));
    check('S7 늦게 공개된 감사 → 11월 감사 책', flat(gNov).includes(flat('따뜻한 국수')) && flat(gNov).includes(flat('함께 본 노을')));
    const gDec = await readBook(A.page, bid('GRATITUDE', '2026-12'));
    check('S8 이번 주 감사 → 12월 책 (두 사람 · 사진)', flat(gDec).includes(flat('아침 커피')) && flat(gDec).includes(flat('붕어빵')) && gDec.includes('[photo:'));

    // 수정 · 삭제 반영 (원본만 바뀜 — 책장은 복제 저장하지 않음)
    await db.doc(`rooms/${ROOM}/diaries/d_a_nov`).update({ content: await enc('하린의 고쳐 쓴 십일월 편지입니다.') });
    await db.doc(`rooms/${ROOM}/diaries/d_b_nov`).delete();
    await leaveShelf(A.page);
    await openShelf(A.page);
    const dNov2 = await readBook(A.page, bid('DIARY', '2026-11'));
    check('S9 수정 반영: 고친 원문으로', flat(dNov2).includes(flat('고쳐 쓴 십일월')) && !flat(dNov2).includes(flat('하린의 십일월 편지 원문')));
    check('S10 삭제 반영: 지운 편지 사라짐', !flat(dNov2).includes(flat('지우의 사진 편지')));

    // 설정 저장 (방식 · 본 책 · 읽던 면) — 기기 변경 대비 방 문서에
    await sleep(3500);
    let prefs = (await roomDoc()).memberInfo[UA].bookshelf;
    check('S11 마지막 감상 방식 저장 (기기 간)', prefs?.mode === 'bookshelf', JSON.stringify(prefs)?.slice(0, 160));
    check('S12 설정에 기록 본문 없음 (책 ID · 쪽 번호만)', !JSON.stringify(prefs || {}).match(/편지|감사|커피/));
    check('S13 지난달 책 완성 연출 확인 기록', (prefs?.seen || []).some((id) => id.endsWith('2026-11')), (prefs?.seen || []).join(','));

    // 왁스 · 구슬은 교환일기만 (기존 화면)
    await clickSel(A.page, '[data-testid="collection-mode-wax"]');
    await sleep(2500);
    const jarText = await textOf(A.page);
    check('S14 왁스로 돌아가면 기존 유리병 + 책장 버튼', !(await A.page.$('[data-testid="bookshelf-view"]')) && Boolean(await A.page.$('[data-testid="collection-mode-bookshelf"]')) && /왁스/.test(jarText));
    await shot(A.page, 's14-jar-mobile');
    await sleep(2500);
    check('S15 방식 변경 저장', (await roomDoc()).memberInfo[UA].bookshelf?.mode === 'wax');
    await clickSel(A.page, '[data-testid="collection-mode-bookshelf"]');
    await A.page.waitForSelector('[data-testid="bookshelf-view"]', { timeout: 30000 });
    await sleep(3000);

    // ── D. 기기 변경: A 가 새 기기(빈 로컬 저장소)로 ──
    const A2 = await openUser(browser, { uid: UA, name: '하린', partner: '지우', role: 'CREATOR', viewport: { width: 390, height: 844, isMobile: true, hasTouch: true }, label: 'A2(new device)' });
    await A2.page.goto(BASE, { waitUntil: 'networkidle2' });
    await A2.page.waitForSelector('[data-testid="gratitude-card"]', { timeout: 20000 });
    await sleep(1500);
    const a2Card = await A2.page.$eval('[data-testid="gratitude-card"]', (e) => e.innerText).catch(() => '');
    check('D1 새 기기: 이번 주 봉인 · 공개 상태 유지 (다시 쓰기 없음)', !(await has(A2.page, 'gratitude-write')), a2Card.replace(/\s+/g, ' ').slice(0, 80));
    await clickSel(A2.page, 'button[title="온기 유리병 (기억의 병)"]');
    const a2Shelf = await waitFor(A2.page, () => document.querySelector('[data-testid="collection-view"]')?.dataset.mode === 'bookshelf', 15000);
    check('D2 새 기기: 마지막 방식(책장)으로 바로 열림', a2Shelf);
    await A2.ctx.close();

    // ── X. 안전 · 보존 ──
    const weeksCount = (await db.collection(`rooms/${ROOM}/gratitudeWeeks`).get()).size;
    check('X1 중복 생성 없음 (감사 주 문서 2개)', weeksCount === 2, String(weeksCount));
    const r = await roomDoc();
    check('X2 기존 방 정보 보존', r.memberInfo[UA].nickname === '하린' && r.memberInfo[UB].nickname === '지우' && r.roomSalt === SALT && r.latestDiaryId === 'd_b_dec');
    const dDoc = (await db.doc(`rooms/${ROOM}/diaries/d_b_dec`).get()).data();
    check('X3 미개봉 편지 그대로 (책장이 개봉하지 않음)', dDoc.isWaxBroken === false);
    check('X4 운영 Firebase 요청 없음', blocked.length === 0, blocked.slice(0, 3).join(' | '));
    const errs = [...A.errors, ...B.errors, ...A2.errors];
    check('X5 페이지 런타임 오류 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
  if (timings.shelf) console.log(`   ⏱ 책장 진입(버튼→책 표시): ${timings.shelf.join(', ')}ms · 책 펼치기(본문 불러오기 포함): ${timings.read.join(', ')}ms`);
  const passed = results.filter(Boolean).length;
  console.log(`\n결과: ${passed}/${results.length} 통과 (스크린샷: ${SHOT_DIR})`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
