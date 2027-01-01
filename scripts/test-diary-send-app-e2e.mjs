/**
 * 교환일기 전송 · 열람 통합 테스트 (실제 앱 화면 두 개 + 로컬 에뮬레이터, 운영 Firebase 차단).
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 GCLOUD_PROJECT=demo-warmth E2E_DIST_DIR=.next-emu node scripts/test-diary-send-app-e2e.mjs
 * 에뮬레이터 앱에는 로그인 과정이 없으므로 이 로컬 에뮬레이터의 규칙은 열어 둔다.
 * 실제 보안 규칙에서의 저장은 test-diary-rules-emulator.mjs 가 맡는다.
 */
import puppeteer from 'puppeteer-core';
import { spawn } from 'child_process';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectId = process.env.GCLOUD_PROJECT || 'demo-warmth';
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST || !projectId.startsWith('demo-')) throw new Error('에뮬레이터에서만 실행합니다');
const req = createRequire(path.join(root, 'package.json'));
const db = req('firebase-admin/firestore').getFirestore(req('firebase-admin/app').initializeApp({ projectId }, 'send'));
const PORT = Number(process.env.E2E_PORT || 3230);
const ROOM = '634567', UA = 'user_send_a', UB = 'user_send_b';
const room = db.doc(`rooms/${ROOM}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, d = '') => { results.push(Boolean(ok)); console.log(`${ok ? '✅' : '❌'} ${name}${d ? ` — ${d}` : ''}`); };
const diaries = async () => (await room.collection('diaries').get()).docs.map((d) => d.data()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn().catch(() => false); if (v) return v; await sleep(200); } return false; };

await fetch(`http://${HOST}/emulator/v1/projects/${projectId}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'security.rules', content: "rules_version = '2'; service cloud.firestore { match /databases/{d}/documents { match /{x=**} { allow read, write: if true; } } }" }] } }) });
await db.recursiveDelete(room);
// 첫 편지는 초대받은 사람(PARTNER)이 쓴다
await room.set({ roomId: ROOM, roomCode: ROOM, status: 'MATCHED', currentTurn: UA, members: [UA, UB], memberInfo: { [UA]: { nickname: '하린', role: 'PARTNER' }, [UB]: { nickname: '지우', role: 'CREATOR' } }, roomSalt: 'send-room-salt-0000000001', createdAt: new Date(Date.now() - 864e5).toISOString(), matchedAt: new Date(Date.now() - 864e5).toISOString() });

const server = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', String(PORT)], { cwd: root, env: { ...process.env, WARMTH_DIST_DIR: process.env.E2E_DIST_DIR || '.next-emu', NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: HOST }, stdio: 'ignore' });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const blocked = [], errors = [];
async function user(uid, name, partner, role, viewport) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport(viewport);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    if (/firestore\.googleapis\.com|firebasestorage|identitytoolkit|securetoken/i.test(r.url())) { blocked.push(r.url()); return r.abort(); }
    if (/generativelanguage|\/api\/gemini|\/api\/push/i.test(r.url())) return r.abort();
    r.continue();
  });
  await page.evaluateOnNewDocument((v) => { if (!localStorage.getItem('warmth_user_uid')) for (const [k, x] of Object.entries(v)) localStorage.setItem(k, x); }, { warmth_user_uid: uid, warmth_active_room_code: ROOM, warmth_active_user_name: name, warmth_active_partner_name: partner, warmth_active_user_role: role, warmth_onboarding_done: 'true' });
  return page;
}
const has = (p, t, ms) => until(() => p.evaluate((x) => document.body.innerText.includes(x), t), ms);
const click = async (p, t) => { const ok = await until(() => p.evaluate((x) => { const b = [...document.querySelectorAll('button')].filter((e) => (e.innerText.includes(x) || e.title === x || e.getAttribute('aria-label') === x) && !e.disabled && e.offsetParent).at(-1); b?.click(); return Boolean(b); }, t)); if (!ok) throw new Error(`단추 없음: ${t} / 화면: ${(await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 300)}`); await sleep(500); };
const TITLE = 'input[placeholder="오늘의 편지 제목..."]', BODY = 'textarea[placeholder^="오늘 하루 서로에게"]';
const fill = async (p, title, body) => { await p.waitForSelector(TITLE, { visible: true, timeout: 10000 }); await p.type(TITLE, title); await p.type(BODY, body); };
async function breakWax(p) {
  await click(p, '편지 열어보기');
  // 보낸 사람이 정한 관문(깜짝 퀴즈)을 먼저 푼다
  await click(p, '오늘의 미션 확인하고 봉인 풀기');
  const quiz = await p.waitForSelector('input[placeholder^="정답을 입력하세요"]', { visible: true, timeout: 8000 });
  await quiz.type('군고구마');
  await p.keyboard.press('Enter');
  const wax = '[aria-label="실링 왁스 3초간 꾹 눌러 개봉"]';
  const el = await p.waitForSelector(wax, { timeout: 15000 });
  await sleep(600);
  const b = await el.boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); await sleep(3800); await p.mouse.up();
}
/** 관문: 깜짝 퀴즈 */
async function gate(p) {
  await click(p, '깜짝 퀴즈');
  const a = await p.waitForSelector('input[placeholder^="예: 서촌"]', { timeout: 8000 });
  await a.click({ clickCount: 3 }); await a.press('Backspace'); await a.type('군고구마');
}
const pass = (d) => d && room.collection('diaries').doc(d.diaryId).get().then((s) => s.data());

try {
  const base = `http://localhost:${PORT}`;
  if (!(await until(() => fetch(base).then((r) => r.ok), 30000))) throw new Error('앱 서버 시작 실패');
  const A = await user(UA, '하린', '지우', 'PARTNER', { width: 390, height: 844, isMobile: true, hasTouch: true });
  const B = await user(UB, '지우', '하린', 'CREATOR', { width: 1280, height: 860 });
  await Promise.all([A, B].map((p) => p.goto(base, { waitUntil: 'networkidle2' })));

  // 1. 쓰다가 나가도 남아 있고, 이어서 보낼 수 있다
  await click(A, '첫 번째 온기 작성하기');
  await fill(A, '첫 눈이 온 날', '하린이 보낸 첫 편지 본문, 붕어빵 이야기');
  await click(A, '책상으로 돌아가기');
  await click(A, '첫 번째 온기 작성하기');
  check('1-1 쓰다 나간 편지의 임시 저장 안내', await until(() => A.evaluate(() => /임시 저장|이어서|이어 쓰/.test(document.body.innerText))));
  const resumed = await A.evaluate(() => { const b = [...document.querySelectorAll('button')].find((e) => /이어서|이어 쓰|불러오기/.test(e.innerText)); b?.click(); return b?.innerText ?? ''; });
  await sleep(500);
  check('1-2 이어 쓰기: 제목과 본문 복원', (await A.$eval(TITLE, (e) => e.value)) === '첫 눈이 온 날' && (await A.$eval(BODY, (e) => e.value)).includes('붕어빵'), resumed);
  const photo = await A.$('input[type=file]');
  await photo.uploadFile(path.join(root, 'public/icon-192.png'));
  await sleep(1500);
  await gate(A);
  await click(A, '편지 봉인하고 보내기');

  // 2. 저장
  const d1 = (await until(async () => (await diaries())[0], 20000)) || {};
  check('2-1 편지 1통 저장 (봉인 상태)', d1.isWaxBroken === false && (await diaries()).length === 1, d1.diaryId);
  check('2-2 제목 · 본문 · 사진은 암호문', d1.title?.startsWith('e2ee:v1:') && d1.content?.startsWith('e2ee:v1:') && d1.photos?.length === 1 && d1.photos[0].startsWith('e2ee:v1:'));
  check('2-3 차례가 상대에게 넘어감', (await room.get()).data().currentTurn === UB && (await room.get()).data().latestDiaryId === d1.diaryId);
  check('2-4 보낸 사람은 기다림 화면, 다시 쓰기 단추 없음', await until(() => A.evaluate(() => /기다리|전달/.test(document.body.innerText) && ![...document.querySelectorAll('button')].some((b) => b.innerText.includes('온기 작성하기')))));

  // 3. 상대 화면: 새로고침 없이 도착, 열기 전 내용 비공개, 왁스 개봉
  check('3-1 상대 화면에 새로고침 없이 도착', await has(B, '편지 열어보기', 20000));
  check('3-2 열기 전에는 제목 · 본문이 보이지 않음', !(await B.content()).includes('붕어빵'));
  await breakWax(B);
  check('3-3 왁스를 눌러 열면 본문이 보임', await has(B, '붕어빵 이야기', 20000));
  check('3-4 첨부한 사진이 보임', await until(() => B.evaluate(() => [...document.images].some((i) => i.src.startsWith('data:image') && i.naturalWidth > 0))));
  check('3-5 개봉 기록 저장', await until(async () => { const d = await pass(d1); return d.isWaxBroken && d.openedAt; }));

  // 4. 답장
  await B.reload({ waitUntil: 'networkidle2' });
  await sleep(1000);
  if (!(await B.$(TITLE))) await click(B, '답장');
  await fill(B, '답장이야', '지우가 보낸 답장 본문, 귤 이야기');
  await gate(B);
  await click(B, '편지 봉인하고 보내기');
  const two = await until(async () => { const l = await diaries(); return l.length === 2 && l; }, 20000);
  check('4-1 답장 저장 · 차례가 다시 나에게', two && two[1].authorId === UB && (await room.get()).data().currentTurn === UA);
  check('4-2 첫 편지는 그대로', two && two[0].content === d1.content && two[0].authorId === UA);
  check('4-3 답장이 실시간으로 도착', await has(A, '편지 열어보기', 20000));
  await breakWax(A);
  check('4-4 답장 열람', await has(A, '귤 이야기', 20000));

  // 5. 서재
  await A.reload({ waitUntil: 'networkidle2' });
  await click(A, '서재');
  check('5-1 서재에 두 통 모두', (await has(A, '첫 눈이 온 날')) && (await has(A, '답장이야')));
  check('6-1 운영 Firebase 에 쓴 것 없음 (요청은 모두 차단)', blocked.every((u) => !/firestore\.googleapis/.test(u)), `차단 ${blocked.length}`);
  check('6-2 화면 오류 없음', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) { check('끝까지 실행', false, e.message); } finally {
  await browser.close().catch(() => {});
  server.kill();
  await db.recursiveDelete(room).catch(() => {});
}
console.log(`\n${results.filter(Boolean).length}/${results.length} 통과`);
process.exit(results.every(Boolean) ? 0 : 1);
