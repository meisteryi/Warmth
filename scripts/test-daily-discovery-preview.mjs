/**
 * 오늘의 질문 로컬 프리뷰 E2E 검증 (모바일 뷰포트)
 *
 * 사용법:
 *   1) npm run dev   (프리뷰 라우트는 개발 서버에서만 열림)
 *   2) node scripts/test-daily-discovery-preview.mjs
 *
 * 환경 변수:
 *   PREVIEW_URL   기본 http://localhost:3000/preview/daily-discovery/
 *   CHROME_PATH   Chrome 실행 파일 경로 (기본: OS별 일반 설치 경로)
 *   SHOT_DIR      스크린샷 저장 폴더 (기본: ./.preview-shots)
 */
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';
import os from 'os';

const URL = process.env.PREVIEW_URL || 'http://localhost:3000/preview/daily-discovery/';
const SHOT_DIR = process.env.SHOT_DIR || path.resolve('.preview-shots');
const CHROME =
  process.env.CHROME_PATH ||
  (os.platform() === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : os.platform() === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : '/usr/bin/google-chrome');

fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const pageErrors = [];
const externalRequests = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('dialog', (d) => d.accept());
page.on('request', (req) => {
  const u = req.url();
  // 웹폰트(fonts.googleapis.com)는 기존 앱 기본 리소스이므로 제외
  if (/generativelanguage|firestore|identitytoolkit|securetoken|firebasestorage|firebaseinstallations|\/api\/gemini|\/api\/push/i.test(u)) externalRequests.push(u);
});

const text = () => page.evaluate(() => document.body.innerText);
async function cardText() {
  await page.waitForSelector('section[aria-label="오늘의 질문"]', { timeout: 8000 });
  await sleep(500);
  return page.evaluate(() => document.querySelector('section[aria-label="오늘의 질문"]')?.innerText ?? '');
}
const shot = (name) => page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });

async function waitForText(t, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if ((await text()).includes(t)) return true;
    await sleep(150);
  }
  throw new Error(`텍스트를 찾지 못함: ${t}`);
}

async function clickText(t, scope = 'button', pick = 'last') {
  const ok = await page.evaluate(
    (t, scope, pick) => {
      const els = [...document.querySelectorAll(scope)].filter((el) => (el.innerText.includes(t) || el.getAttribute('aria-label') === t) && !el.disabled);
      const el = pick === 'first' ? els[0] : els[els.length - 1];
      if (!el) return false;
      el.click();
      return true;
    },
    t,
    scope,
    pick
  );
  if (!ok) throw new Error(`클릭 대상 없음: ${t}`);
  await sleep(350);
}

async function tid(id) {
  await page.waitForSelector(`[data-testid="${id}"]`, { timeout: 5000 });
  await page.$eval(`[data-testid="${id}"]`, (el) => el.click());
  await sleep(350);
}

async function panel(open = true) {
  const isOpen = await page.$('[data-testid="preview-panel"]');
  if (Boolean(isOpen) !== open) await tid('preview-panel-toggle');
}

async function setCategory(value) {
  await panel(true);
  await page.select('[data-testid="category-select"]', value);
  await sleep(200);
  await tid('reassign-today');
}

const panelCurrent = () => page.$eval('[data-testid="current-question"]', (el) => el.innerText);

async function clearSearch() {
  await page.focus('[data-testid="question-search"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await sleep(250);
  const left = await page.$eval('[data-testid="question-search"]', (el) => el.value);
  if (left) throw new Error(`검색어가 지워지지 않음: ${left}`);
}

/** 질문 봉투가 봉인 상태면 한 번 눌러 연다. 클릭→질문 표시까지 걸린 ms 반환 (이미 열려 있으면 null) */
async function openEnvelopeIfSealed() {
  await page.waitForSelector('section[aria-label="오늘의 질문"]', { timeout: 8000 });
  const env = await page.$('[data-testid="question-envelope"]');
  if (!env) return null;
  const t0 = Date.now();
  await env.click();
  await page.waitForSelector('[data-testid="question-stage"][data-phase="open"]', { timeout: 10000 });
  const elapsed = Date.now() - t0;
  await sleep(400);
  return elapsed;
}

async function questionText() {
  await openEnvelopeIfSealed();
  return page.evaluate(() => {
    const sec = document.querySelector('section[aria-label="오늘의 질문"]');
    return sec?.querySelector('p.font-bold')?.innerText ?? '';
  });
}

async function answerAsViewer(answer, { photoPath, link } = {}) {
  await panel(false);
  await openEnvelopeIfSealed();
  await clickText('답하기');
  await page.waitForSelector('div[role="dialog"] textarea');
  if (photoPath) {
    const input = await page.$('div[role="dialog"] input[type="file"][multiple]');
    await input.uploadFile(photoPath);
    await page.waitForFunction(() => document.querySelectorAll('div[role="dialog"] img').length > 0, { timeout: 8000 });
  }
  if (answer) await page.type('div[role="dialog"] textarea', answer);
  if (link) {
    await clickText('링크', 'div[role="dialog"] button', 'first');
    await page.waitForSelector('div[role="dialog"] input[type="url"]');
    await page.type('div[role="dialog"] input[type="url"]', link);
  }
  await clickText('쪽지 봉인하기');
  await waitForText('쪽지를 봉인했어요');
  await sleep(1900);
}

async function unsealLatestAsRecipient(quizAnswer = '온기') {
  await panel(true);
  await tid('open-latest');
  await waitForText('오늘의 미션 확인하고 봉인 풀기');
  await clickText('오늘의 미션 확인하고 봉인 풀기');
  await page.waitForSelector('input[placeholder^="정답을 입력하세요"]');
  await page.type('input[placeholder^="정답을 입력하세요"]', quizAnswer);
  await clickText('정답 확인하고 봉인 풀기');
  await waitForText('봉인 해제 준비 완료', 10000);
  await sleep(800);
  const seal = await page.waitForSelector('[aria-label="실링 왁스 3초간 꾹 눌러 개봉"]');
  const box = await seal.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(3400);
  await page.mouse.up();
  await waitForText('편지 봉인이 해제', 10000);
  await sleep(1500);
}

try {
  await page.goto(URL, { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.removeItem('warmth_preview_daily_discovery_v2'));
  await page.reload({ waitUntil: 'networkidle2' });
  await waitForText('오늘의 질문', 20000);
  check('로그인 없이 연결 완료 홈 진입', (await text()).includes('지우') && (await text()).includes('하린'));

  // 0. 질문 데이터 검증 (브라우저에서 실제 번들된 질문 은행 기준)
  await panel(true);
  const bank = await page.$eval('[data-testid="bank-report"]', (el) => el.innerText);
  check('0. 질문 200개 등록', bank.includes('총 200개'), bank);
  check('0. 카테고리별 70/50/50/30', ['취향 70', '연애 50', '가치관 50', '로망 30'].every((s) => bank.includes(s)));
  const problems = await page.$eval('[data-testid="bank-problems"]', (el) => el.innerText);
  check('0. 중복 ID·누락 번호·사진 미션 없음', problems.trim().startsWith('✓'), problems);
  const optionTexts = await page.$$eval('[data-testid="category-select"] option', (os) => os.map((o) => o.textContent));
  check('0. 사진 미션 카테고리 제거', optionTexts.length === 5 && !optionTexts.some((t) => t.includes('사진')), optionTexts.join(' / '));
  const allCount = await page.$$eval('[data-testid="question-results"] button', (b) => b.length);
  check('0. 전체 질문 목록 200개 노출', allCount === 200, String(allCount));
  await page.type('[data-testid="question-search"]', '보여줘');
  await sleep(300);
  check('0. "보여줘" 사진 요청형 질문 없음', (await page.$$('[data-testid="question-results"] button')).length === 0);
  await clearSearch();
  await panel(false);
  const uploadPng = path.join(SHOT_DIR, '_upload.png');
  await page.screenshot({ path: uploadPng, clip: { x: 0, y: 0, width: 390, height: 390 } });

  // 1. 07:59
  await panel(true);
  await tid('jump-0759');
  await panel(false);
  await sleep(600);
  const c0759 = await cardText();
  check('1. 오전 7:59에는 오늘의 질문이 보이지 않음', c0759.includes('아직 도착하지 않았어요') && !c0759.includes('답하기'));
  await shot('01-0759');

  // 2. 08:00 → 같은 질문
  await panel(true);
  await tid('jump-0800');
  await waitForText('오늘의 질문이 도착했어요');
  await setCategory('TASTE');
  const curPrompt = (await panelCurrent()).replace(/^현재:\s*\S+\s*/, '').replace(/\s*\[[^\]]+\]$/, '').trim();
  await panel(false);
  await sleep(500);
  const envText = await cardText();
  const envExists = Boolean(await page.$('[data-testid="question-envelope"]'));
  const envInner = envExists ? await page.$eval('[data-testid="question-stage"]', (el) => el.innerText.trim()) : '';
  check('2-1. 08:00 도착 시 홈에는 밀랍 봉인 봉투만 표시', envExists && envText.includes('새로운 질문이 도착했어요'), envText.replace(/\n/g, ' / '));
  check('2-1b. 봉투 안 문구는 "새로운 질문이 도착했어요"뿐 (하루 한 물음·중복 날짜 없음)', envInner === '새로운 질문이 도착했어요' && !envText.includes('하루 한 물음'), envInner);
  check('2-2. 개봉 전 질문 내용·카테고리 비노출', !envText.includes(curPrompt) && !/취향|연애|가치관|로망|답하기/.test(envText), curPrompt);
  await page.$eval('section[aria-label="오늘의 질문"]', (el) => el.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await shot('02a-envelope-sealed');
  await (await page.$('section[aria-label="오늘의 질문"]')).screenshot({ path: path.join(SHOT_DIR, '02a-envelope-card.png') });
  const envBox = await (await page.$('[data-testid="question-envelope"]')).boundingBox();
  check('2-3. 봉투는 작고 가벼운 크기 (높이 ≤ 150px)', envBox.height <= 150, `${Math.round(envBox.width)}×${Math.round(envBox.height)}`);
  // 개봉 애니메이션 중간 프레임 캡처
  const t0 = Date.now();
  await page.click('[data-testid="question-envelope"]');
  await sleep(120);
  await shot('02b-envelope-opening-120ms');
  await sleep(180);
  await shot('02c-envelope-opening-300ms');
  await page.waitForSelector('[data-testid="question-stage"][data-phase="open"]', { timeout: 4000 });
  void t0;
  await sleep(300);
  await shot('02d-envelope-opened');
  check('2-5. 개봉 후 질문·답하기 표시', (await cardText()).includes('답하기'));
  await panel(true);
  const st1 = await page.$eval('[data-testid="opened-status"]', (el) => el.innerText);
  check('2-6. 개봉 기록은 사용자별 (지우만 개봉)', st1.includes('지우 개봉함') && st1.includes('하린 미개봉'), st1);
  await tid('viewer-B');
  await panel(false);
  await sleep(400);
  check('2-7. 상대방(하린) 화면에서는 여전히 봉인된 봉투', Boolean(await page.$('[data-testid="question-envelope"]')));
  // 하린 봉투로 개봉 소요 시간 측정 (브라우저 내부: 탭 → data-phase=open) + 연속 탭 시 재생 반복 없음
  const openRun = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const env = document.querySelector('[data-testid="question-envelope"]');
        const t0 = performance.now();
        let openings = 0;
        let last = null;
        env.click();
        // 더블 탭: 같은 위치를 연달아 탭
        setTimeout(() => document.querySelector('[data-testid="question-envelope"]')?.click(), 40);
        setTimeout(() => document.querySelector('[data-testid="question-stage"]')?.click(), 90);
        const tick = () => {
          const ph = document.querySelector('[data-testid="question-stage"]')?.getAttribute('data-phase');
          if (ph !== last && ph === 'opening') openings += 1;
          last = ph;
          if (ph === 'open') return resolve({ ms: Math.round(performance.now() - t0), openings });
          if (performance.now() - t0 > 3000) return resolve({ ms: -1, openings });
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })
  );
  const openMs = openRun.ms;
  check('2-4. 한 번 터치로 1.2초 이내 개봉 완료 (3초 누르기·미션 없음)', openMs >= 900 && openMs <= 1200, `${openMs}ms`);
  check('2-4b. 연속 탭에도 개봉 애니메이션은 한 번만', openRun.openings === 1, `opening ${openRun.openings}회`);
  await sleep(600);
  const afterDouble = await page.$$eval('[data-testid="question-stage"]', (els) => els.map((e) => e.getAttribute('data-phase')));
  check('2-4c. 개봉 후 상태 유지 (다시 봉인되지 않음)', afterDouble.length >= 1 && afterDouble[0] === 'open' && !(await page.$('[data-testid="question-envelope"]')), afterDouble.join(','));
  await sleep(300);
  await panel(true);
  await tid('viewer-A');
  await panel(false);
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('section[aria-label="오늘의 질문"]', { timeout: 15000 });
  await sleep(800);
  check('2-8. 재접속 시 애니메이션 없이 바로 질문 표시', !(await page.$('[data-testid="question-envelope"]')) && Boolean(await page.$('[data-testid="question-stage"][data-phase="open"]')));
  // 2-9. 테스트 패널: 개봉 애니메이션 다시 보기 (+ 슬로 모션)
  await panel(true);
  await tid('replay-open');
  await sleep(500);
  const replaySealed = Boolean(await page.$('[data-testid="question-envelope"]'));
  check('2-9. 패널 "개봉 애니메이션 다시 보기" → 봉투 다시 표시', replaySealed);
  const replayMs = await openEnvelopeIfSealed();
  check('2-9b. 다시 보기 후 개봉 정상 완료', replayMs !== null && Boolean(await page.$('[data-testid="question-stage"][data-phase="open"]')), `${replayMs}ms`);
  await panel(true);
  await tid('slow-motion');
  await tid('replay-open');
  await sleep(500);
  const slowMs = await openEnvelopeIfSealed();
  check('2-9c. 슬로 모션(×6)으로 중간 프레임 확인 가능', slowMs !== null && slowMs > 4000, `${slowMs}ms`);
  await panel(true);
  await tid('slow-motion');
  await panel(false);
  const qA = await questionText();
  await panel(true);
  await tid('viewer-B');
  await panel(false);
  const qB = await questionText();
  check('2. 오전 8시에 두 사람에게 같은 질문 도착', Boolean(qA) && qA === qB, qA);
  await shot('02-0800-B');

  // 3. 각자 답변 + 봉인 (B: 글, A: 사진+링크)
  const B_ANSWER = '비밀답변B_원목스피커';
  const A_ANSWER = '비밀답변A_크림니트';
  await answerAsViewer(B_ANSWER);
  check('3-1. 하린 답변 봉인 → 봉인된 쪽지 표시', (await cardText()).includes('내 답을 봉인했어요'));
  await shot('03-B-sealed');
  await panel(true);
  await tid('viewer-A');
  await panel(false);
  check('개봉 전 상대 상태는 완료 여부만 표시', (await cardText()).includes('답변 완료') && !(await text()).includes(B_ANSWER));
  await answerAsViewer(A_ANSWER, { photoPath: uploadPng, link: 'www.example.com/item/1' });
  await shot('04-A-sealed');

  // 4. 양쪽 완료 후에도 비공개
  const tA = await text();
  check('4. 양쪽 완료 후에도 상대 답변 내용 비공개 (지우 시점)', !tA.includes(B_ANSWER));
  await panel(true);
  await tid('viewer-B');
  await panel(false);
  check('4. 양쪽 완료 후에도 상대 답변 내용 비공개 (하린 시점)', !(await text()).includes(A_ANSWER));

  // 5. 일기 작성·전송 (하린 → 지우) 후에도 비공개
  await panel(true);
  await tid('author-B');
  await tid('send-sample-diary');
  await waitForText('편지가 왁스로 봉인되어');
  await panel(false);
  await sleep(500);
  const t5 = await text();
  check('5. 일기 전송만으로는 답변 비공개', !t5.includes(A_ANSWER) && !(await cardText()).includes('함께 열린'));
  await panel(true);
  await tid('viewer-A');
  await panel(false);
  check('5. 수신자 홈에서도 비공개', !(await text()).includes(B_ANSWER));
  await shot('05-A-home-letter-arrived');

  // 6. 지우가 편지 개봉 → 두 답변 동시 공개
  await unsealLatestAsRecipient();
  const t6 = await text();
  check('6. 편지 개봉 순간 두 답변 동시 공개', t6.includes(A_ANSWER) && t6.includes(B_ANSWER) && t6.includes('이날의 질문'));
  check('6. 링크·사진 함께 공개', t6.includes('example.com') && (await page.$$('button[aria-label="사진 크게 보기"]')).length >= 1);
  await shot('06-revealed-opened-letter');
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('span')].find((s) => s.innerText.trim() === '이날의 질문');
    el?.scrollIntoView({ block: 'start' });
  });
  await sleep(400);
  await shot('06b-reveal-section');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('모바일 가로 넘침 없음', !overflow);

  // 7. 작성자(하린) 시점에서도 확인
  await panel(true);
  await tid('viewer-B');
  await panel(false);
  const t7 = await text();
  check('7. 작성자 시점에서도 공개된 답변 확인', t7.includes(A_ANSWER) && t7.includes(B_ANSWER));
  await clickText('← 이전으로');
  await sleep(400);
  check('7. 홈 카드에 공개 상태 표시', (await cardText()).includes('함께 열린 두 사람의 답 보기'));
  await clickText('함께 열린 두 사람의 답 보기');
  await sleep(500);
  check('7. 홈에서 공개 답변 시트 열람', (await text()).includes(A_ANSWER));
  await shot('07-B-reveal-sheet');
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('[aria-label="닫기"]')?.click());
  await sleep(400);

  // 8. 다음 날 새 질문
  const day1Question = qA;
  await panel(true);
  await tid('jump-next-day');
  await waitForText('오늘의 질문이 도착했어요');
  await panel(false);
  const q8 = await questionText();
  check('8. 다음 날 새로운 질문 도착', Boolean(q8) && q8 !== day1Question, q8);
  check('8. 새 질문은 답하기 상태', (await cardText()).includes('답하기'));
  await shot('08-next-day');

  // 9. 서재에서 전날 일기의 질문·답변 확인
  await page.evaluate(() =>
    [...document.querySelectorAll('h4')].find((h) => h.innerText.includes('아카이브'))?.closest('div.cursor-pointer')?.click()
  );
  await waitForText('둘만의 서재');
  await shot('09-archive');
  await clickText('함께 열린 질문', 'button', 'first');
  await sleep(800);
  const t9 = await text();
  check('9. 서재에서 전날 질문·두 답변 확인', t9.includes(day1Question) && t9.includes(A_ANSWER) && t9.includes(B_ANSWER));
  await clickText('← 이전으로');

  // 10-a. 미답변: 지우만 답하고 지우가 편지 → 하린 개봉
  await panel(true);
  await tid('viewer-A');
  await panel(false);
  const A2 = '둘째날_지우답변';
  await answerAsViewer(A2);
  await panel(true);
  await tid('author-A');
  await tid('send-sample-diary');
  await unsealLatestAsRecipient();
  const t10a = await text();
  check('10-a. 미답변: 한쪽 답만 공개 + 미답변 표시', t10a.includes(A2) && t10a.includes('이 질문에는 답하지 않았어요'));
  await clickText('← 이전으로');
  check('10-a. 공개 후에는 새로 답할 수 없음', !(await cardText()).includes('답하기'));
  await shot('10a-unanswered');

  // 10-b. 건너뛰기 + 다음 날 개봉
  await panel(true);
  await tid('jump-next-day');
  await waitForText('오늘의 질문이 도착했어요');
  await tid('viewer-A');
  await panel(false);
  const day3Question = await questionText();
  await clickText('답하기');
  await clickText('건너뛰기');
  await clickText('건너뛰기');
  await sleep(400);
  check('10-b. 건너뛰기 후 홈 카드 상태', (await cardText()).includes('건너뛰었어요'));
  await panel(true);
  await tid('viewer-B');
  const B3 = '셋째날_하린답변';
  await answerAsViewer(B3);
  await panel(true);
  await tid('author-B');
  await tid('send-sample-diary');
  await tid('jump-next-day');
  await waitForText('오늘의 질문이 도착했어요');
  const day4Question = (await page.$eval('[data-testid="preview-panel"]', (el) => el.innerText)).match(/현재: (.+)/)?.[1] ?? '';
  await unsealLatestAsRecipient();
  const t10b = await text();
  check(
    '10-b. 다음 날 개봉해도 원래 날짜(전날) 질문·답변과 연결',
    t10b.includes(day3Question) && t10b.includes(B3) && t10b.includes('이번 질문은 건너뛰었어요'),
    `전날 질문: ${day3Question}`
  );
  await clickText('← 이전으로');
  check('10-b. 오늘(다음 날) 질문은 여전히 답할 수 있는 상태(봉투 또는 답하기)', (await cardText()).includes('답하기') || Boolean(await page.$('[data-testid="question-envelope"]')), day4Question);
  await shot('10b-skip-nextday');

  // 10-c. 카테고리별 질문 교체
  await panel(true);
  const emojis = { TASTE: '🎁', ROMANCE: '🌙', LIFE_VALUES: '🏡', DREAMS: '✈️' };
  let catOk = true;
  const catLog = [];
  for (const [cat, emoji] of Object.entries(emojis)) {
    await setCategory(cat);
    const cur = await panelCurrent();
    catLog.push(cur.match(/\[(.+?)\]/)?.[1] ?? cur);
    if (!cur.includes(emoji) || !cur.includes(cat === 'LIFE_VALUES' ? 'values-' : cat.toLowerCase() + '-')) catOk = false;
  }
  check('10-c. 4개 카테고리 질문 교체', catOk, catLog.join(', '));
  await page.select('[data-testid="category-select"]', '');

  // 10-d. 전체 검색 + 직접 선택, 두 시점 동일
  await page.type('[data-testid="question-search"]', '신혼여행');
  await sleep(300);
  const found = await page.$$eval('[data-testid="question-results"] button', (bs) => bs.map((b) => b.dataset.qid));
  check('10-d. 한국어 검색', found.includes('dreams-010'), found.join(','));
  await clearSearch();
  await page.type('[data-testid="question-search"]', 'perfume');
  await sleep(300);
  const foundEn = await page.$$eval('[data-testid="question-results"] button', (bs) => bs.map((b) => b.dataset.qid));
  check('10-d. 영어 검색', foundEn.length > 0, foundEn.join(','));
  await clearSearch();
  await page.$eval('[data-qid="dreams-010"]', (el) => el.click());
  await sleep(400);
  check('10-d. 직접 선택한 질문이 오늘 질문으로 지정', (await panelCurrent()).includes('[dreams-010]'), await panelCurrent());
  await tid('viewer-A');
  await panel(false);
  const selA = await questionText();
  await panel(true);
  await tid('viewer-B');
  await panel(false);
  const selB = await questionText();
  check('10-d. 직접 선택 후 두 사람에게 같은 질문', Boolean(selA) && selA === selB, selA);
  await shot('10d-selected-question');

  // 10-e. 성인 질문 필터 (질문 단위)
  await panel(true);
  check('10-e. 미동의: 성인 전용 질문(#89) 선택 불가', await page.$eval('[data-qid="romance-019"]', (el) => el.disabled));
  check('10-e. 미동의: 일반 연애 질문(#80) 선택 가능', await page.$eval('[data-qid="romance-010"]', (el) => !el.disabled));
  let adultLeak = false;
  for (let i = 0; i < 4; i++) {
    await setCategory('ROMANCE');
    if ((await panelCurrent()).includes('🔞')) adultLeak = true;
  }
  check('10-e. 미동의: 연애 카테고리 교체 시 성인 질문 미출제', !adultLeak);
  await tid('consent-A');
  check('10-e. 한 사람만 동의: 여전히 선택 불가', await page.$eval('[data-qid="romance-019"]', (el) => el.disabled));
  await tid('consent-B');
  await page.$eval('[data-qid="romance-019"]', (el) => el.click());
  await sleep(400);
  check('10-e. 두 사람 동의: 성인 질문 출제', (await panelCurrent()).includes('🔞'), await panelCurrent());
  await tid('consent-B');
  await sleep(300);
  check('10-e. 동의 철회 시 즉시 일반 질문으로 교체', !(await panelCurrent()).includes('🔞'), await panelCurrent());
  await tid('consent-A');
  await page.select('[data-testid="category-select"]', '');

  // 10-f. 텍스트 중심 입력, 사진·링크는 선택 + 미리보기/삭제
  await panel(false);
  await openEnvelopeIfSealed();
  await clickText('답하기');
  await page.waitForSelector('div[role="dialog"] textarea');
  const sheetText = await page.$eval('div[role="dialog"]', (el) => el.innerText);
  check('10-f. 답변 시트에 사진 미션 문구 없음', !sheetText.includes('직접 촬영') && !sheetText.includes('사진 미션'));
  check('10-f. 사진·링크는 선택 보조 기능', sheetText.includes('사진') && sheetText.includes('링크') && sheetText.includes('선택'));
  check('10-f. 링크 입력창 기본 접힘', (await page.$('div[role="dialog"] input[type="url"]')) === null);
  await shot('10f-answer-sheet');
  await clickText('쪽지 봉인하기');
  await sleep(300);
  check('10-f. 빈 답변은 봉인 불가', (await page.$('div[role="dialog"] textarea')) !== null && !(await text()).includes('쪽지를 봉인했어요'));
  const input = await page.$('div[role="dialog"] input[type="file"][multiple]');
  await input.uploadFile(uploadPng);
  await page.waitForFunction(() => document.querySelectorAll('div[role="dialog"] img').length === 1, { timeout: 8000 });
  await shot('10f-photo-preview');
  await page.$eval('button[aria-label="사진 1 삭제"]', (el) => el.click());
  await sleep(300);
  check('10-f. 사진 미리보기 및 삭제', (await page.$$('div[role="dialog"] img')).length === 0);
  await page.$eval('div[role="dialog"] [aria-label="닫기"]', (el) => el.click());
  await sleep(300);

  // 11. 기존 일기 기능은 답변과 무관하게 사용 가능 (미답변 상태로 편지 쓰기)
  await panel(true);
  const latestSummary = await page.$eval('[data-testid="preview-panel"]', (el) => el.innerText);
  check('11. 질문 미답변이어도 일기 기능 사용 가능', latestSummary.includes('최근 일기'));

  // 11b. 서재 · 오늘의 질문 문답집
  await panel(true);
  await tid('viewer-A');
  await panel(true);
  await tid('seed-archive');
  await page.waitForSelector('[data-testid="question-archive"]', { timeout: 8000 });
  await sleep(600);
  check('11b-1. 서재 상단에 교환일기 / 오늘의 질문 탭', Boolean(await page.$('[data-testid="library-tab-DIARY"]')) && Boolean(await page.$('[data-testid="library-tab-QUESTION"]')));
  const archDates = await page.$$eval('[data-testid="archive-entry"]', (els) => els.map((e) => e.dataset.date));
  check('11b-2. 최신 날짜순 정렬', archDates.length >= 10 && archDates.every((d, i) => i === 0 || archDates[i - 1] >= d), `${archDates.length}개`);
  const togetherCount = await page.$eval('[data-testid="archive-together-count"]', (el) => Number(el.dataset.count));
  check('11b-3. 함께 답한 질문 개수 표시', togetherCount >= 8, String(togetherCount));
  const htmlA = await page.evaluate(() => document.body.innerHTML);
  check('11b-4. 봉인된 상대 답변은 DOM 어디에도 없음 (지우 시점)', !htmlA.includes('친구와의 대화는 각자의 영역') && !htmlA.includes('햇살 잘 드는 거실'));
  check('11b-5. 봉인 기록도 보관 (봉인된 답변 표시)', (await page.$$('[data-testid="archive-entry"][data-state="sealed"]')).length >= 2 && htmlA.includes('봉인된 답변'));
  await shot('11b-archive-list');
  // 검색
  await page.type('[data-testid="archive-search"]', '햇살');
  await sleep(400);
  check('11b-6. 봉인된 상대 답변으로는 검색되지 않음', Boolean(await page.$('[data-testid="archive-no-result"]')));
  await page.click('[data-testid="archive-search"]', { clickCount: 3 });
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type('[data-testid="archive-search"]', '복숭아');
  await sleep(400);
  const peach = await page.$$('[data-testid="archive-entry"]');
  check('11b-7. 공개된 답변 내용 검색', peach.length === 1 && (await peach[0].evaluate((el) => el.innerText)).includes('딱딱한 복숭아'));
  // 상세 → 연결된 교환일기 → 다시 문답
  await peach[0].evaluate((el) => el.click());
  await page.waitForSelector('[data-testid="archive-detail"]', { timeout: 4000 });
  await sleep(500);
  await shot('11b-archive-detail');
  await tid('archive-open-diary');
  await waitForText('복숭아 논쟁');
  check('11b-8. 공개된 문답 → 연결된 교환일기 이동', (await text()).includes('딱복 vs 물복'));
  await page.waitForSelector('[data-testid="letter-open-archive"]', { timeout: 6000 });
  await tid('letter-open-archive');
  await page.waitForSelector('[data-testid="archive-detail"]', { timeout: 4000 });
  check('11b-9. 교환일기 → 서재 문답 이동', (await page.$eval('[data-testid="archive-detail"]', (el) => el.innerText)).includes('가장 좋아하는 과일은?'));
  await page.$eval('[data-testid="archive-detail"] button', (el) => el.click());
  await sleep(500);
  // 필터 (검색어 초기화 후)
  await page.$eval('[data-testid="archive-search"]', (el) => el.focus());
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await sleep(300);
  await tid('archive-cat-TASTE');
  const tasteTexts = await page.$$eval('[data-testid="archive-entry"]', (els) => els.map((e) => e.innerText));
  check('11b-10. 카테고리 필터 (취향)', tasteTexts.length > 0 && tasteTexts.every((t) => t.includes('취향')), `${tasteTexts.length}개`);
  await tid('archive-cat-ALL');
  const monthBtns = await page.$$eval('[data-testid^="archive-month-2"]', (els) => els.map((e) => e.dataset.testid.replace('archive-month-', '')));
  const lastMonth = monthBtns[monthBtns.length - 1];
  await tid(`archive-month-${lastMonth}`);
  const monthDates = await page.$$eval('[data-testid="archive-entry"]', (els) => els.map((e) => e.dataset.date));
  check('11b-11. 월별 탐색', monthBtns.length >= 2 && monthDates.length > 0 && monthDates.every((d) => d.startsWith(lastMonth)), `${lastMonth}: ${monthDates.length}개`);
  await tid('archive-month-ALL');
  // 교환일기 탭은 그대로
  await tid('library-tab-DIARY');
  check('11b-12. 교환일기 탭은 기존 목록 유지', (await text()).includes('복숭아 논쟁') && !(await page.$('[data-testid="question-archive"]')));
  // 다시 채워도 덮어쓰지 않음
  await panel(true);
  await tid('seed-archive');
  await waitForText('이미 서재 샘플 문답이 채워져 있어요');
  const archDates2 = await page.$$eval('[data-testid="archive-entry"]', (els) => els.map((e) => e.dataset.date));
  check('11b-13. 샘플 재실행 시 기존 기록 보존 (중복·덮어쓰기 없음)', archDates2.length === archDates.length, `${archDates2.length}`);
  // 하린 시점: 내(지우) 봉인 답변이 보이지 않아야 함
  await panel(true);
  await tid('viewer-B');
  await panel(true);
  await tid('open-question-archive');
  await page.waitForSelector('[data-testid="question-archive"]', { timeout: 6000 });
  await sleep(400);
  const htmlB = await page.evaluate(() => document.body.innerHTML);
  check('11b-14. 하린 시점: 지우의 봉인 답변 비노출, 하린 자신의 답은 표시', !htmlB.includes('휴대폰은 서로 안 보는') && htmlB.includes('친구와의 대화는 각자의 영역'));
  await panel(true);
  await tid('viewer-A');

  // 12. 데스크톱 화면
  await panel(false);
  await page.setViewport({ width: 1280, height: 800, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('section[aria-label="오늘의 질문"]', { timeout: 15000 });
  await sleep(800);
  await shot('12-desktop-home');
  check('12. 데스크톱: 가로 넘침 없음', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await page.evaluate(() =>
    [...document.querySelectorAll('h4')].find((h) => h.innerText.includes('아카이브'))?.closest('div.cursor-pointer')?.click()
  );
  await waitForText('둘만의 서재');
  await clickText('함께 열린 질문', 'button', 'first');
  await sleep(1000);
  await page.evaluate(() => [...document.querySelectorAll('span')].find((s) => s.innerText.trim() === '이날의 질문')?.scrollIntoView({ block: 'center' }));
  await sleep(400);
  await shot('12b-desktop-reveal');
  check('12. 데스크톱: 공개 답변 비교 화면', (await text()).includes('이날의 질문'));

  // 13. 기존 메인 페이지 영향 없음
  const mainErrors = [];
  const main = await browser.newPage();
  main.on('pageerror', (e) => mainErrors.push(String(e)));
  const res = await main.goto(new globalThis.URL('/', URL).href, { waitUntil: 'networkidle2' });
  await sleep(1500);
  check('13. 기존 메인(/) 페이지 정상 로드', res.ok() && mainErrors.length === 0, `${res.status()} ${mainErrors.slice(0, 2).join(' | ')}`);
  await main.screenshot({ path: path.join(SHOT_DIR, '13-main.png') });
  await main.close();

  check('외부 서비스(Gemini·Firebase·Push) 네트워크 요청 0건', externalRequests.length === 0, externalRequests.slice(0, 3).join(', '));
  check('페이지 런타임 에러 없음', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
} catch (e) {
  check('시나리오 실행 중 예외', false, e.message);
  await shot('zz-error').catch(() => {});
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n결과: ${results.length - failed.length}/${results.length} 통과 · 스크린샷: ${SHOT_DIR}`);
  process.exit(failed.length ? 1 : 0);
}
