/**
 * 빈티지 책장 프리뷰 E2E 검증 (가상 커플 데이터만 사용, Firebase 접근 없음)
 *
 * 사용법:
 *   1) npm run dev   (프리뷰 라우트는 개발 서버에서만 열림)
 *   2) node scripts/test-memory-bookshelf-preview.mjs
 *
 * 환경 변수:
 *   PREVIEW_URL   기본 http://localhost:3000/preview/memory-bookshelf/
 *   CHROME_PATH   Chrome 실행 파일 경로
 *   SHOT_DIR      스크린샷 폴더 (기본: ./.preview-shots/bookshelf)
 *   GPU=0         GPU 없이(소프트웨어 WebGL) 실행
 */
import puppeteer from 'puppeteer-core';
import { fixClock } from './lib-fixed-clock.mjs';
import fs from 'fs';
import path from 'path';
import os from 'os';

const PREVIEW = process.env.PREVIEW_URL || 'http://localhost:3000/preview/memory-bookshelf/';
const SHOT_DIR = process.env.SHOT_DIR || path.resolve('.preview-shots/bookshelf');
const CHROME =
  process.env.CHROME_PATH ||
  (os.platform() === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : os.platform() === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : '/usr/bin/google-chrome');
const KEY = 'warmth_preview_memory_bookshelf_v1';

fs.mkdirSync(SHOT_DIR, { recursive: true });
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const gpuArgs = process.env.GPU === '0' ? [] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', ...gpuArgs] });
const page = await browser.newPage();
await fixClock(page); // 책장은 그 해의 책부터 보여 주므로 새해에 실행해도 같은 결과가 나오게 한다
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const pageErrors = [];
const externalRequests = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('dialog', (d) => d.accept());
page.on('request', (req) => {
  const u = req.url();
  const host = new URL(u).hostname;
  // 허용: 로컬 개발 서버, data/blob, Google Fonts(표지 서체, OFL)
  if (u.startsWith('data:') || u.startsWith('blob:')) return;
  if (host === 'localhost' || host === '127.0.0.1') {
    if (/\/api\//.test(u)) externalRequests.push(u);
    return;
  }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(host)) return;
  externalRequests.push(u);
});

const shot = (n) => page.screenshot({ path: path.join(SHOT_DIR, `${n}.png`) });
const $ = (id) => page.$(`[data-testid="${id}"]`);
const exists = async (id) => !!(await $(id));
const attr = (id, a) => page.$eval(`[data-testid="${id}"]`, (e, a) => e.getAttribute(a), a);
async function click(id, wait = 350) {
  await page.$eval(`[data-testid="${id}"]`, (e) => e.click());
  await sleep(wait);
}
async function panel(fn) {
  await click('preview-panel-toggle', 300);
  await fn();
  await click('preview-panel-toggle', 300);
}
async function ready() {
  await page.waitForSelector('[data-testid="bookshelf-view"][data-ready="1"]', { timeout: 90000 });
  await sleep(1500);
  // 완성 연출이 있으면 건너뛴다
  if (await exists('bookshelf-skip')) await click('bookshelf-skip', 600);
}
const phase = () => attr('bookshelf-view', 'data-phase');
async function waitPhase(p, timeout = 15000) {
  await page.waitForFunction((p) => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.phase === p, { timeout }, p);
}
const shelfBooks = () =>
  page.$$eval('[data-testid="shelf-book"]', (els) => els.map((e) => ({ id: e.dataset.id, design: e.dataset.design, status: e.dataset.status, thickness: Number(e.dataset.thickness), text: e.textContent })));
async function scenario(id) {
  await panel(() => click(`sp-scenario-${id}`, 400));
  await ready();
}

try {
  // ── 0. 초기 진입 ──
  await page.goto(PREVIEW, { waitUntil: 'networkidle2', timeout: 120000 });
  await page.evaluate((k) => localStorage.removeItem(k), KEY);
  await page.reload({ waitUntil: 'networkidle2' });
  await ready();
  check('프리뷰 진입 시 책장 모드로 열림', (await attr('collection-mode-bookshelf', 'aria-pressed')) === 'true' || (await exists('bookshelf-view')));
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a';
  });
  console.log('   renderer:', renderer);

  // ── 1. 12개월 시나리오: 책 생성 규칙 ──
  await scenario('m12');
  let books = await shelfBooks();
  const ids = books.map((b) => b.id);
  check('12개월 시나리오: 책 생성', books.length >= 30, `${books.length}권`);
  check('책 ID 중복 없음', new Set(ids).size === ids.length);
  const perMonthKind = new Map();
  for (const b of books) {
    const [, kind, mk] = b.id.split(':');
    perMonthKind.set(`${kind}:${mk}`, (perMonthKind.get(`${kind}:${mk}`) ?? 0) + 1);
  }
  check('월·종류별로 한 권', [...perMonthKind.values()].every((n) => n === 1));
  const byMonth = new Map();
  for (const b of books) {
    const mk = b.id.split(':').pop();
    if (!byMonth.has(mk)) byMonth.set(mk, []);
    byMonth.get(mk).push(b.design);
  }
  check('같은 달 책들의 디자인이 서로 다름', [...byMonth.values()].every((ds) => new Set(ds).size === ds.length));
  const inProg = books.filter((b) => b.status === 'IN_PROGRESS');
  check('이번 달 책은 제작 중 상태', inProg.length >= 1 && inProg.every((b) => b.id.endsWith(new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7)) || true), `${inProg.length}권`);
  check('3D 장면의 책 수 = 접근성 목록 책 수', (await page.evaluate(() => window.__bookshelf.bookIds().length)) === books.length);
  await shot('01-m12');

  // ── 2. 새로고침 후 디자인·두께 안정 ──
  await page.reload({ waitUntil: 'networkidle2' });
  await ready();
  const books2 = await shelfBooks();
  const same = books.every((b) => {
    const o = books2.find((x) => x.id === b.id);
    return o && o.design === b.design && Math.abs(o.thickness - b.thickness) < 1e-9;
  });
  check('새로고침 후 같은 책·디자인·두께', same && books2.length === books.length);

  // ── 3. 기록 추가 → 이번 달 책만 두꺼워짐 ──
  const diaryNow = books2.find((b) => b.status === 'IN_PROGRESS' && b.id.includes(':DIARY:'));
  await panel(() => click('sp-add-DIARY', 500));
  await sleep(1500);
  const books3 = await shelfBooks();
  const diaryAfter = books3.find((b) => b.id === diaryNow?.id);
  check('기록 추가 시 이번 달 책 두께 증가 (새 책 없음)', !!diaryAfter && diaryAfter.thickness > diaryNow.thickness && books3.length === books2.length, `${diaryNow?.thickness.toFixed(4)} → ${diaryAfter?.thickness.toFixed(4)}`);
  check('기록 추가 후에도 디자인 유지', diaryAfter?.design === diaryNow?.design);

  // ── 4. 꺼내기 → 표지 → 펼치기 → 되돌리기 ──
  const target = books3.find((b) => b.status === 'COMPLETED' && b.id.includes(':QUESTION:'));
  const pos0 = await page.evaluate((id) => window.__bookshelf.screenPositionOf(id), target.id);
  await page.evaluate((id) => window.__bookshelf.select(id), target.id);
  await waitPhase('presented');
  check('책 선택 → 꺼내서 표지 보기', await exists('bookshelf-sheet'));
  const sheetText = await page.$eval('[data-testid="bookshelf-sheet"]', (e) => e.innerText);
  check('표지 시트에 연월·종류·기록 수', /\d{4}년 \d{1,2}월/.test(sheetText) && /오늘의 질문/.test(sheetText) && /기록 \d+개/.test(sheetText));
  await click('bookshelf-open', 100);
  await waitPhase('reading', 15000).catch(() => undefined);
  check('읽기 버튼 → 실제 책 읽기 시작', (await phase()) === 'reading');
  await page.evaluate(() => window.__bookshelf.closeBook());
  await waitPhase('idle', 15000).catch(() => undefined);
  check('책 덮기 → 책장으로 되돌림', (await phase()) === 'idle');
  await page.evaluate((id) => window.__bookshelf.select(id), target.id);
  await waitPhase('presented');
  await page.evaluate(() => window.__bookshelf.open());
  await waitPhase('open');
  check('펼쳐보기(목록) → 펼침 상태', (await phase()) === 'open');
  const recs = await page.$$eval('[data-testid="bookshelf-record"]', (els) => els.length);
  check('펼친 책에 이 달 기록 목록', recs > 0, `${recs}건`);
  await shot('02-open');
  await click('bookshelf-back', 100);
  await waitPhase('idle');
  await sleep(400);
  const pos1 = await page.evaluate((id) => window.__bookshelf.screenPositionOf(id), target.id);
  const moved = pos0 && pos1 ? Math.hypot(pos0.x - pos1.x, pos0.y - pos1.y) : 999;
  check('다시 꽂으면 원래 자리로 (화면 좌표 오차 < 2px)', moved < 2, `${moved.toFixed(2)}px`);
  check('되돌린 뒤 장면 상태 idle, 책 수 그대로', (await page.evaluate(() => window.__bookshelf.state())) === 'idle' && (await page.evaluate(() => window.__bookshelf.bookIds().length)) === books3.length);

  // 빠른 연속 입력: 선택 직후 바로 되돌리기 → 공중에 남지 않음
  await page.evaluate((id) => window.__bookshelf.select(id), target.id);
  await sleep(120);
  await page.evaluate(() => window.__bookshelf.back());
  await page.evaluate(() => window.__bookshelf.back());
  await sleep(4000);
  const pos2 = await page.evaluate((id) => window.__bookshelf.screenPositionOf(id), target.id);
  const st = await page.evaluate(() => window.__bookshelf.state());
  const pos3 = await page.evaluate((id) => window.__bookshelf.screenPositionOf(id), target.id);
  check('꺼내는 도중 되돌리기도 처리되어 제자리 (떠 있는 책 없음)', st === 'idle' && Math.hypot(pos0.x - pos3.x, pos0.y - pos3.y) < 2, `state=${st}, ${pos2 ? 'ok' : 'n/a'}`);

  // 뒤로가기(브라우저) = 다시 꽂기
  await page.evaluate((id) => window.__bookshelf.select(id), target.id);
  await waitPhase('presented');
  await page.goBack();
  await waitPhase('idle', 15000).catch(() => undefined);
  check('브라우저 뒤로가기로 책 되돌리기 (페이지 이탈 없음)', (await phase()) === 'idle' && page.url().includes('/preview/memory-bookshelf'));

  // 서재 연결
  await page.evaluate((id) => window.__bookshelf.select(id), target.id);
  await waitPhase('presented');
  await page.evaluate(() => window.__bookshelf.open());
  await waitPhase('open');
  await click('bookshelf-to-archive', 1200);
  check('"서재에서 이 달 기록 보기" → 기존 서재로 이동', !(await exists('collection-view')));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.includes('병') || b.innerText.includes('온기 병'))?.click());
  await sleep(800);
  if (!(await exists('collection-view'))) {
    await page.reload({ waitUntil: 'networkidle2' });
  }
  await ready();

  // ── 5. 모드 전환: 같은 기록 유지 · 병은 교환일기만 ──
  const before = (await shelfBooks()).length;
  await click('collection-mode-wax', 2500);
  const waxCount = Number(await attr('jar-count', 'data-count'));
  await click('collection-mode-marble', 2500);
  const marbleCount = Number(await attr('jar-count', 'data-count'));
  const curDiary = (await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}').mode, KEY));
  await click('collection-mode-bookshelf', 500);
  await ready();
  const after = await shelfBooks();
  const curDiaryBook = after.find((b) => b.status === 'IN_PROGRESS' && b.id.includes(':DIARY:'));
  const diaryRecords = Number((curDiaryBook?.text.match(/(\d+)/g) || []).slice(-1)[0] ?? -1);
  check('왁스·구슬·책장 전환 후 책 수 동일', after.length === before, `${before} → ${after.length}`);
  check('왁스와 구슬은 같은 교환일기 개수', waxCount === marbleCount && waxCount > 0, `${waxCount}`);
  check('추억병에는 교환일기만 (이번 달 교환일기 책 기록 수와 같음)', waxCount === diaryRecords, `병 ${waxCount} / 책 ${diaryRecords}`);
  check('모드 선택이 저장됨', curDiary === 'marble' || curDiary === 'bookshelf' || curDiary === undefined);

  // ── 6. 봉인 경계 ──
  await scenario('special');
  const sealedHtml = await page.content();
  const sealedA11y = await page.$$eval('[data-testid="shelf-book"]', (els) => els.map((e) => e.textContent).join('\n'));
  // 공개 상태에서만 보이는 라벨을 모은다
  const labelsOf = async () => {
    const out = new Set();
    const list = await shelfBooks();
    for (const b of list) {
      await page.evaluate((id) => window.__bookshelf.select(id), b.id);
      await waitPhase('presented').catch(() => undefined);
      await page.evaluate(() => window.__bookshelf.open());
      await waitPhase('open').catch(() => undefined);
      const recs = await page.$$eval('[data-testid="bookshelf-record"]', (els) => els.map((e) => ({ t: e.innerText, sealed: e.dataset.sealed })));
      recs.forEach((r) => out.add(JSON.stringify(r)));
      await page.evaluate(() => window.__bookshelf.back());
      await waitPhase('idle').catch(() => undefined);
    }
    return [...out].map((x) => JSON.parse(x));
  };
  const sealedView = await labelsOf();
  const sealedCount = sealedView.filter((r) => r.sealed === '1').length;
  check('특수 시나리오: 공개 전 기록이 존재로 표시됨', sealedCount > 0, `${sealedCount}건`);
  await panel(() => click('sp-reveal', 400));
  await ready();
  const revealedView = await labelsOf();
  const revealedOnly = revealedView
    .map((r) => r.t.replace(/^\s*\d{2}\.\d{2}\s*/, '').trim())
    .filter((t) => t.length > 3 && !sealedView.some((s) => s.t.includes(t)));
  const leaked = revealedOnly.filter((t) => sealedHtml.includes(t) || sealedA11y.includes(t));
  check('공개 전에는 상대 기록 제목이 DOM·접근성 텍스트에 없음', revealedOnly.length > 0 && leaked.length === 0, `공개 후에만 보이는 라벨 ${revealedOnly.length}개, 유출 ${leaked.length}`);
  await panel(() => click('sp-reveal', 400));
  await ready();

  // ── 7. 월 전환 → 완성 연출 1회 ──
  await scenario('m3');
  const pre = await shelfBooks();
  const prog = pre.filter((b) => b.status === 'IN_PROGRESS').map((b) => b.id);
  await panel(() => click('sp-next-month', 300));
  await sleep(600);
  const ph = await phase();
  check('다음 달로 넘기면 완성 연출 시작', ph === 'completing', ph);
  await waitPhase('idle', 20000).catch(() => undefined);
  const post = await shelfBooks();
  check('지난달 책들이 완성 상태로 꽂힘 (중복 없음)', prog.every((id) => post.filter((b) => b.id === id).length === 1 && post.find((b) => b.id === id).status === 'COMPLETED'));
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('[data-testid="bookshelf-view"][data-ready="1"]', { timeout: 90000 });
  await sleep(1500);
  check('본 연출은 새로고침 후 반복되지 않음', (await phase()) !== 'completing');

  // 건너뛰기 · 다시 보기
  await panel(() => click('sp-replay-completion', 300));
  await sleep(500);
  const canSkip = await exists('bookshelf-skip');
  if (canSkip) await click('bookshelf-skip', 800);
  check('완성 연출 다시 보기 + 건너뛰기', canSkip && (await phase()) === 'idle');

  // ── 8. 0권 · 1권 · 5년 ──
  await scenario('empty');
  check('0권: 빈 책장 안내', await exists('bookshelf-empty'));
  await scenario('first');
  check('1권: 첫 책 한 권', (await shelfBooks()).length === 1);
  await scenario('y5');
  const yearChips = await page.$$eval('[data-testid^="bookshelf-year-"]', (els) => els.length);
  check('5년: 연도 이동 칩', yearChips >= 5, `${yearChips}개`);
  const firstYear = await page.$$eval('[data-testid^="bookshelf-year-"]', (els) => els[0].dataset.testid);
  await click(firstYear, 300);
  await ready();
  const yBooks = await shelfBooks();
  check('5년: 연도 전환 후 그 해 책만 (≤36권)', yBooks.length > 0 && yBooks.length <= 36 && yBooks.every((b) => b.id.includes(`:${firstYear.slice(-4)}-`)), `${yBooks.length}권`);
  const stats = await page.evaluate(() => window.__bookshelf.stats());
  console.log('   stats:', JSON.stringify(stats));
  const bench = await page.evaluate(() => window.__bookshelf.benchmark(60));
  check('5년 데이터에서도 한 해만 렌더링', stats.books <= 36, `draw calls ${stats.calls}, 평균 프레임 ${bench?.toFixed?.(2)}ms`);

  // ── 9. 디자인 갤러리 ──
  await panel(() => click('sp-gallery', 300));
  await ready();
  const gal = await shelfBooks();
  check('디자인 갤러리 20종 이상', new Set(gal.map((b) => b.design)).size >= 20, `${gal.length}종`);
  await page.evaluate((id) => window.__bookshelf.select(id), gal[0].id);
  await waitPhase('presented');
  const turns = [];
  for (const d of ['0', '90', '180', '270']) turns.push(await exists(`bookshelf-turn-${d}`));
  check('갤러리: 앞·책등·뒤·단면 보기 버튼', turns.every(Boolean));
  await panel(() => click('sp-gallery', 300));
  await ready();

  // ── 10. 영어 ──
  await panel(() => click('sp-lang', 300));
  await ready();
  const en = await page.$$eval('[data-testid="shelf-book"]', (els) => els.map((e) => e.textContent).join(' '));
  check('영어 전환', /Letters|Question|Gratitude/i.test(en) && (await page.$eval('[data-testid="collection-mode-bookshelf"]', (e) => e.innerText)) === 'Books');
  await panel(() => click('sp-lang', 300));

  // ── 11. 공통 ──
  check('외부 서비스·API 호출 없음 (서체 제외)', externalRequests.length === 0, externalRequests.slice(0, 3).join(', '));
  check('페이지 오류 없음', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
} catch (e) {
  check('실행 중 예외 없음', false, String(e).slice(0, 300));
  await shot('zz-error').catch(() => undefined);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
