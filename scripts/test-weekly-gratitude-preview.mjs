/**
 * 감사일기 로컬 프리뷰 E2E 검증 (모바일 뷰포트, 가상 커플 데이터만 사용)
 *
 * 사용법:
 *   1) npm run dev   (프리뷰 라우트는 개발 서버에서만 열림)
 *   2) node scripts/test-weekly-gratitude-preview.mjs
 *
 * 환경 변수:
 *   PREVIEW_URL   기본 http://localhost:3000/preview/weekly-gratitude/
 *   CHROME_PATH   Chrome 실행 파일 경로
 *   SHOT_DIR      스크린샷 폴더 (기본: ./.preview-shots/gratitude)
 */
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';
import os from 'os';

const URL = process.env.PREVIEW_URL || 'http://localhost:3000/preview/weekly-gratitude/';
const SHOT_DIR = process.env.SHOT_DIR || path.resolve('.preview-shots/gratitude');
const CHROME =
  process.env.CHROME_PATH ||
  (os.platform() === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : os.platform() === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : '/usr/bin/google-chrome');
const G_KEY = 'warmth_preview_weekly_gratitude_v1';
const PHOTO = path.resolve('public/icon-192.png');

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
  if (/generativelanguage|firestore|identitytoolkit|securetoken|firebasestorage|firebaseinstallations|\/api\//i.test(u)) externalRequests.push(u);
});

const shot = (n) => page.screenshot({ path: path.join(SHOT_DIR, `${n}.png`) });
const $ = (id) => page.$(`[data-testid="${id}"]`);
const exists = async (id) => !!(await $(id));
const attr = (id, a) => page.$eval(`[data-testid="${id}"]`, (e, a) => e.getAttribute(a), a);
const textOf = (id) => page.$eval(`[data-testid="${id}"]`, (e) => e.innerText);
const bodyText = () => page.evaluate(() => document.body.innerText);
async function waitId(id, timeout = 8000) {
  await page.waitForSelector(`[data-testid="${id}"]`, { timeout });
}
async function waitGone(id, timeout = 8000) {
  await page.waitForFunction((id) => !document.querySelector(`[data-testid="${id}"]`), { timeout }, id);
}
async function click(id, wait = 450) {
  await waitId(id);
  await page.$eval(`[data-testid="${id}"]`, (e) => e.click());
  await sleep(wait);
}
async function panel(id, wait = 600) {
  if (!(await $(id))) await click('preview-panel-toggle', 300);
  await click(id, wait);
  if (await $(id)) await click('preview-panel-toggle', 250); // 열려 있으면 닫기
}
const gState = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), G_KEY);
const weekLabel = () => textOf('gratitude-week-label');
async function openNoteIfFolded() {
  if (await $('gratitude-note')) {
    await click('gratitude-note', 1300);
  }
  await waitId('gratitude-prompt');
}
async function itemTextareas() {
  return page.$$('[data-testid="gratitude-item"] textarea');
}
async function closeComposer() {
  await page.$eval('[data-testid="gratitude-composer"] button[aria-label="닫기"]', (e) => e.click());
  await waitGone('gratitude-composer');
}
async function sealComposer() {
  await click('gratitude-seal', 200);
  await waitId('gratitude-sealing', 3000);
  await waitGone('gratitude-composer', 8000);
  await sleep(500);
}

try {
  // ── 0. 초기화 ──
  await page.goto(URL, { waitUntil: 'networkidle2' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle2' });
  await waitId('gratitude-card', 30000);
  await sleep(600);
  check('홈에 감사일기 카드 표시', true);
  check('오늘의 질문 카드도 함께 유지', !!(await page.$('section[aria-label="오늘의 질문"]')));
  check('도착 노트는 접힌 상태로 시작', await exists('gratitude-note'));
  await page.$eval('[data-testid="gratitude-card"]', (e) => e.scrollIntoView({ block: 'center' }));
  await shot('01-folded');

  // ── 1. 노트 펼치기 + 질문 문구 ──
  await openNoteIfFolded();
  check('펼치면 질문 문구 표시', (await textOf('gratitude-prompt')).includes('이번 주, 어떤 순간들이 감사했나요?'));
  check('시작 개수 0개', (await attr('gratitude-count', 'data-count')) === '0');

  // ── 2. 작성: 최소 1개, 항목 추가/삭제, 임시저장 ──
  await click('gratitude-write', 600);
  await waitId('gratitude-composer');
  check('기본 입력칸 3개', (await itemTextareas()).length === 3);
  check('0개일 땐 봉인 불가', await page.$eval('[data-testid="gratitude-seal"]', (e) => e.disabled));
  let tas = await itemTextareas();
  await tas[0].type('아침 햇살이 창문으로 들어왔다');
  await sleep(250);
  check('1개 입력 시 봉인 가능', !(await page.$eval('[data-testid="gratitude-seal"]', (e) => e.disabled)));
  check('작성 개수 1개', (await attr('gratitude-composer-count', 'data-count')) === '1');
  await click('gratitude-add-item', 300);
  check('항목 추가 → 4칸', (await itemTextareas()).length === 4);
  const removeBtns = await page.$$('[data-testid="gratitude-remove-item"]');
  await removeBtns[removeBtns.length - 1].click();
  await sleep(400);
  check('항목 삭제 → 3칸', (await itemTextareas()).length === 3);
  tas = await itemTextareas();
  await tas[1].type('친구가 귤 한 봉지를 보내줬다');
  await sleep(700); // 임시저장 대기
  await closeComposer();
  await click('gratitude-write', 600);
  tas = await itemTextareas();
  const restored = await Promise.all(tas.map((t) => t.evaluate((e) => e.value)));
  check('임시저장 후 다시 열면 내용 유지', restored[0] === '아침 햇살이 창문으로 들어왔다' && restored[1] === '친구가 귤 한 봉지를 보내줬다', restored.join(' | '));

  // 사진(선택)
  const addPhoto = await page.$$('[data-testid="gratitude-add-photo"]');
  if (addPhoto.length) {
    const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 4000 }), addPhoto[0].click()]);
    await chooser.accept([PHOTO]);
    await sleep(1200);
  }
  const photoCount = await page.$$eval('[data-testid="gratitude-composer"] img', (els) => els.length);
  check('사진 첨부(선택) 가능', photoCount >= 1, `img ${photoCount}`);
  await shot('02-composer');
  await sealComposer();
  check('봉인 후 상대 기다림 표시', await exists('gratitude-waiting'));
  check('내 개수 2개', (await attr('gratitude-count', 'data-count')) === '2');
  const weekA = (await gState()).weeks;
  const curKey = Object.keys(weekA).sort().pop();
  const myEntry = weekA[curKey].entries['preview_member_a'] || Object.values(weekA[curKey].entries)[0];
  check('봉인 기록 저장 (사진 포함)', !!myEntry?.sealedAt && myEntry.items.some((i) => i.photo));

  // 봉인 후 수정 불가: 작성 버튼 없음
  check('봉인 후 작성 버튼 사라짐', !(await exists('gratitude-write')));

  // ── 3. 상대 시점: 공개 전 내용 비공개 ──
  await panel('g-viewer-B', 900);
  await openNoteIfFolded();
  let body = await bodyText();
  check('상대 시점: A의 봉인 내용은 보이지 않음', !body.includes('아침 햇살이 창문으로') && !body.includes('귤 한 봉지'));
  check('상대 시점: 내 개수 0개 (상대 개수 미노출)', (await attr('gratitude-count', 'data-count')) === '0');
  await click('gratitude-write', 600);
  tas = await itemTextareas();
  await tas[0].type('퇴근길에 붕어빵을 샀다');
  await sleep(250);
  await sealComposer();
  check('둘 다 봉인 → 공개 버튼', await exists('gratitude-view-reveal'));
  check('공개 후 합계 개수 3개', (await attr('gratitude-count', 'data-count')) === '3');
  await click('gratitude-view-reveal', 1500);
  await waitId('gratitude-reveal');
  const revealText = await textOf('gratitude-reveal');
  check('공개 화면에 두 사람 기록', revealText.includes('아침 햇살이') && revealText.includes('붕어빵'));
  check('공개 화면 개수 표시', (await attr('gratitude-reveal-count', 'data-count')) === '3' || (await textOf('gratitude-reveal-count')).includes('3'));
  await shot('03-reveal');
  await page.$eval('[data-testid="gratitude-reveal"] button[aria-label="닫기"]', (e) => e.click());
  await sleep(500);
  check('점수·비교·스트릭 문구 없음', !/점수|연속|스트릭|streak|score|더 많이/i.test(await bodyText()));

  // ── 4. 일요일 07:59 vs 08:00 ──
  await panel('g-viewer-A', 900);
  const label0 = await weekLabel();
  await panel('g-sunday-0759', 900);
  check('일요일 07:59엔 새 노트 미도착', (await weekLabel()) === label0, await weekLabel());
  await panel('g-sunday-0800', 900);
  const label1 = await weekLabel();
  check('일요일 08:00에 새 주 노트 도착', label1 !== label0, `${label0} → ${label1}`);
  check('새 노트는 접힌 상태', await exists('gratitude-note'));
  await page.$eval('[data-testid="gratitude-card"]', (e) => e.scrollIntoView({ block: 'center' }));
  await shot('04-arrival');

  // ── 5. 늦게 쓰기 (패널티 없음) ──
  await panel('g-next-week', 900);
  check('지난 주 미작성 노트 안내', await exists('gratitude-older'));
  await click('gratitude-older', 700);
  await waitId('gratitude-composer');
  tas = await itemTextareas();
  await tas[0].type('늦었지만 지난주 산책이 좋았다');
  await sleep(250);
  await sealComposer();
  const st = await gState();
  const late = Object.values(st.weeks).find((w) => Object.values(w.entries).some((e) => e.items.some((i) => i.text.includes('늦었지만'))));
  check('지난 주 감사일기 늦게 봉인 성공', !!late, late?.weekKey);
  check('늦게 써도 상태는 일반 봉인 (패널티 없음)', !!late && Object.keys(late).every((k) => !/late|penalty/i.test(k)));

  // ── 6. 샘플 + 서재 ──
  await panel('g-seed', 1300);
  await waitId('gratitude-archive');
  check('서재 탭 3개 (교환일기 | 오늘의 질문 | 감사일기)', (await exists('library-tab-DIARY')) && (await exists('library-tab-QUESTION')) && (await exists('library-tab-GRATITUDE')));
  const total = Number(await attr('gratitude-total', 'data-count'));
  const st2 = await gState();
  // 누적 = 공개된 주의 두 사람 기록 + 아직 공개 전인 주의 '내' 기록 (상대 미공개분은 제외)
  const expectedTotal = Object.values(st2.weeks).reduce(
    (n, w) => n + Object.entries(w.entries).filter(([id]) => w.revealedAt || id === 'preview_member_a').reduce((m, [, e]) => m + e.items.length, 0),
    0
  );
  check('누적 감사 기록 수 (상대 미공개분 제외)', total === expectedTotal && total > 0, `표시 ${total}, 기대 ${expectedTotal}`);
  const states = await page.$$eval('[data-testid="gratitude-entry"]', (els) => els.map((e) => e.getAttribute('data-state')));
  check('봉인/공개 상태 표시', states.includes('REVEALED') && states.some((s) => s !== 'REVEALED'), [...new Set(states)].join(','));
  const entryCount = states.length;

  // 검색 (내용)
  await page.type('[data-testid="gratitude-search"] input, input[data-testid="gratitude-search"]', '붕어빵').catch(async () => {
    await page.type('[data-testid="gratitude-archive"] input', '붕어빵');
  });
  await sleep(500);
  const afterSearch = await page.$$('[data-testid="gratitude-entry"]');
  check('내용 검색', afterSearch.length >= 1 && afterSearch.length < entryCount, `${afterSearch.length}/${entryCount}`);
  // 검색 (날짜)
  const inputSel = (await page.$('input[data-testid="gratitude-search"]')) ? 'input[data-testid="gratitude-search"]' : '[data-testid="gratitude-archive"] input';
  await page.$eval(inputSel, (e) => { e.focus(); e.select(); });
  await page.keyboard.press('Backspace');
  await page.type(inputSel, '11.23');
  await sleep(500);
  const dateHits = await page.$$('[data-testid="gratitude-entry"]');
  check('날짜 검색', dateHits.length >= 1 && dateHits.length < entryCount, `${dateHits.length}`);
  await page.$eval(inputSel, (e) => { e.focus(); e.select(); });
  await page.keyboard.press('Backspace');
  await page.type(inputSel, '존재하지않는검색어zz');
  await sleep(400);
  check('검색 결과 없음 안내', await exists('gratitude-no-result'));
  await page.$eval(inputSel, (e) => { e.focus(); e.select(); });
  await page.keyboard.press('Backspace');
  await sleep(400);

  // 월별 보기
  const monthIds = await page.$$eval('[data-testid^="gratitude-month-"]', (els) => els.map((e) => e.getAttribute('data-testid')));
  const nov = monthIds.find((id) => id.endsWith('-11'));
  if (nov) {
    await click(nov, 500);
    const novEntries = await page.$$eval('[data-testid="gratitude-entry"]', (els) => els.map((e) => e.getAttribute('data-week')));
    check('월별 보기 (11월)', novEntries.length > 0 && novEntries.length < entryCount, `${novEntries.length}주`);
    await click('gratitude-month-ALL', 400);
  } else check('월별 보기 (11월)', false, monthIds.join(','));

  // 상세 다시 보기
  const revealedIdx = states.indexOf('REVEALED');
  const entries = await page.$$('[data-testid="gratitude-entry"]');
  await entries[revealedIdx].evaluate((e) => e.click());
  await sleep(700);
  check('지난 기록 상세 다시 보기', await exists('gratitude-detail'));
  await shot('05-detail');
  await page.$eval('[data-testid="gratitude-detail"] button[aria-label="닫기"]', (e) => e.click());
  await sleep(500);

  // ── 7. 지난 행복 꺼내보기: 공개된 기록만 ──
  const st3 = await gState();
  const revealedTexts = new Set();
  const hiddenTexts = new Set();
  for (const w of Object.values(st3.weeks)) {
    for (const e of Object.values(w.entries)) for (const i of e.items) (w.revealedAt ? revealedTexts : hiddenTexts).add(i.text.trim());
  }
  for (const t of revealedTexts) hiddenTexts.delete(t);
  await panel('g-open-jar', 700);
  await waitId('gratitude-jar');
  let allRevealed = true;
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    await click('gratitude-jar-draw', 1100);
    const t = (await page.$eval('[data-testid="gratitude-jar-moment"]', (e) => e.innerText).catch(() => '')).split('\n')[0].trim();
    seen.add(t);
    if (!revealedTexts.has(t) && [...hiddenTexts].some((h) => h && t.includes(h))) allRevealed = false;
  }
  check('꺼내보기는 공개된 기록만', allRevealed && seen.size > 1, `서로 다른 ${seen.size}개`);
  await shot('06-jar');
  await page.$eval('[data-testid="gratitude-jar"] button[aria-label="닫기"]', (e) => e.click()).catch(() => page.keyboard.press('Escape'));
  await sleep(500);

  // ── 8. 기존 기능 유지: 교환일기/오늘의 질문 탭 ──
  await panel('g-open-archive', 700);
  await click('library-tab-DIARY', 600);
  check('교환일기 탭 전환', !(await exists('gratitude-archive')));
  await click('library-tab-QUESTION', 600);
  check('오늘의 질문 탭 전환', !(await exists('gratitude-archive')));
  await click('library-tab-GRATITUDE', 600);
  check('감사일기 탭 복귀', await exists('gratitude-archive'));

  // ── 9. 리로드 후 보존 ──
  await page.reload({ waitUntil: 'networkidle2' });
  await waitId('gratitude-card', 30000);
  const st4 = await gState();
  check('새로고침 후 지난 기록 보존', Object.keys(st4.weeks).length >= Object.keys(st3.weeks).length);
} catch (e) {
  check('예외 없이 진행', false, String(e?.stack || e).slice(0, 400));
  await shot('zz-error').catch(() => {});
}

check('페이지 오류 없음', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
check('외부(Firebase/AI/API) 호출 없음', externalRequests.length === 0, externalRequests.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
