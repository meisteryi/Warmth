/**
 * 빈티지 책장 — 책 펼쳐 읽기 E2E (가상 커플 데이터만, Firebase 접근 없음)
 *
 *   PREVIEW_URL=http://localhost:3003/preview/memory-bookshelf/ node scripts/test-memory-bookshelf-reading.mjs
 *
 * 확인: 열기 연출 연속성 · 넘기는 낱장 앞/뒷면 · 휨·그림자 · 쪽 수/차례 · 긴 글·사진 · 봉인 내용 비노출(DOM·텍스처 평문)
 *       세로(한 쪽)/가로(두 쪽) · 회전 시 위치 유지 · 확대 · 위치 기억 · 닫으면 책장으로
 * 스크린샷: SHOT_DIR (기본 ./.preview-shots/reading)
 */
import puppeteer from 'puppeteer-core';
import { fixClock, nowMs } from './lib-fixed-clock.mjs';
import fs from 'fs';
import path from 'path';
import os from 'os';

const PREVIEW = process.env.PREVIEW_URL || 'http://localhost:3000/preview/memory-bookshelf/';
const SHOT_DIR = process.env.SHOT_DIR || path.resolve('.preview-shots/reading');
const CHROME =
  process.env.CHROME_PATH ||
  (os.platform() === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : os.platform() === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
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
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') pageErrors.push('console: ' + m.text());
});
page.on('dialog', (d) => d.accept());

const shot = (n) => page.screenshot({ path: path.join(SHOT_DIR, `${n}.png`) });
const $ = (id) => page.$(`[data-testid="${id}"]`);
const exists = async (id) => !!(await $(id));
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
  if (await exists('bookshelf-skip')) await click('bookshelf-skip', 600);
}
async function waitPhase(p, timeout = 20000) {
  await page.waitForFunction((p) => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.phase === p, { timeout }, p);
}
const rs = () => page.evaluate(() => window.__bookshelf?.readingState());
async function waitIdleReading(timeout = 8000) {
  await page.waitForFunction(() => {
    const r = window.__bookshelf?.readingState();
    return r && !r.stats.busy && r.stats.queue === 0;
  }, { timeout });
  await sleep(250);
}
const books = () => page.$$eval('[data-testid="shelf-book"]', (els) => els.map((e) => ({ id: e.dataset.id, status: e.dataset.status, thickness: Number(e.dataset.thickness), text: e.textContent })));
const monthKey = (offset) => {
  const d = new Date(nowMs() + 9 * 3600e3);
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1));
  return `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`;
};
const PREV = monthKey(-1);

async function openBook(id, recordId) {
  await page.evaluate((id, r) => window.__bookshelf.read(id, r), id, recordId);
  await waitPhase('reading');
  await page.waitForFunction(() => window.__bookshelf?.readingState()?.stats, { timeout: 15000 });
  await sleep(2600);
  await waitIdleReading();
}

try {
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.goto(PREVIEW, { waitUntil: 'networkidle2', timeout: 120000 });
  await page.evaluate((k) => localStorage.removeItem(k), KEY);
  await page.reload({ waitUntil: 'networkidle2' });
  await ready();
  await panel(() => click('sp-scenario-reading', 400));
  await ready();
  const list = await books();
  const diaryPrev = list.find((b) => b.id.includes(':DIARY:') && b.id.endsWith(PREV));
  const questionPrev = list.find((b) => b.id.includes(':QUESTION:') && b.id.endsWith(PREV));
  const gratPrev = list.find((b) => b.id.includes(':GRATITUDE:') && b.id.endsWith(PREV));
  check('읽기 샘플: 지난달 교환일기·질문·감사 책', !!diaryPrev && !!questionPrev && !!gratPrev);

  // ── 1. 열기 연출 (데스크톱 가로) ──
  await page.evaluate((id) => window.__bookshelf.select(id), diaryPrev.id);
  await waitPhase('presented');
  await sleep(300);
  await shot('d01-presented');
  // 느리게 열어 중간 장면을 캡처
  await panel(() => click('sp-read-slow', 200));
  await page.evaluate(() => window.__bookshelf.read());
  const opening = [];
  for (const t of [900, 2200, 3600, 5200]) {
    await sleep(t - (opening.length ? [900, 2200, 3600, 5200][opening.length - 1] : 0));
    await shot(`d02-opening-${opening.length}`);
    opening.push(t);
  }
  await page.waitForFunction(() => window.__bookshelf?.readingState()?.stats && !window.__bookshelf.readingState().stats.busy, { timeout: 20000 });
  await sleep(800);
  await shot('d03-open-spread');
  let r = await rs();
  check('펼치면 두 쪽(가로 화면)', r && r.focus === 'spread' && r.spread === 0, JSON.stringify({ focus: r?.focus, spread: r?.spread, pages: r?.pages }));

  // 넘기는 중간 (앞·뒷면, 휨·그림자)
  await page.evaluate(() => window.__bookshelf.holdTurn(1, 0.9, 0.2));
  await sleep(200);
  await shot('d04-turn-early');
  await page.evaluate(() => window.__bookshelf.holdTurn(1, 1.7, 0.2));
  await sleep(200);
  await shot('d05-turn-mid');
  await page.evaluate(() => window.__bookshelf.holdTurn(1, 2.5, 0.2));
  await sleep(200);
  await shot('d06-turn-late');
  await page.evaluate(() => window.__bookshelf.releaseHold());
  await panel(() => click('sp-read-slow', 200));
  await sleep(200);

  // 다음 쪽
  await page.evaluate(() => window.__bookshelf.next());
  await waitIdleReading();
  r = await rs();
  check('다음 쪽 → 펼침면 1', r.spread === 1, `spread=${r.spread}`);
  await shot('d07-spread1');
  await page.evaluate(() => window.__bookshelf.next());
  await waitIdleReading();
  await shot('d08-spread2');

  // 빠른 연속 입력: 순서 유지
  const before = (await rs()).spread;
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) window.__bookshelf.next();
  });
  await waitIdleReading(12000);
  r = await rs();
  check('빠른 연속 3번 → 정확히 3쪽 앞으로', r.spread === Math.min(before + 3, r.spreads - 1), `${before} → ${r.spread}`);
  await page.evaluate(() => {
    for (let i = 0; i < 6; i++) window.__bookshelf.prev();
  });
  await waitIdleReading(15000);
  r = await rs();
  check('연속 이전 (최대 4개 대기) — 범위 밖으로 나가지 않음', r.spread >= 0 && r.spread <= r.spreads - 1, `spread=${r.spread}`);

  // 처음 / 끝 경계
  await page.evaluate(() => window.__bookshelf.first());
  await waitIdleReading();
  await page.evaluate(() => window.__bookshelf.prev());
  await sleep(500);
  r = await rs();
  check('첫 쪽에서 이전 → 그대로', r.spread === 0);
  await page.evaluate(() => window.__bookshelf.last());
  await waitIdleReading();
  r = await rs();
  check('마지막 쪽으로', r.spread === r.spreads - 1, `${r.spread}/${r.spreads}`);
  await shot('d09-last');
  await page.evaluate(() => window.__bookshelf.next());
  await sleep(500);
  check('마지막에서 다음 → 그대로', (await rs()).spread === r.spreads - 1);

  // 차례로 이동
  const toc = r.toc;
  const long = toc.find((t) => t.recordId.endsWith(':Dlong'));
  await page.evaluate((q) => window.__bookshelf.goTo(q), long.page);
  await waitIdleReading();
  await shot('d10-long-start');
  r = await rs();
  check('차례 → 긴 일기 시작 쪽', r.visible.includes(long.page), `page=${long.page}`);
  await page.evaluate(() => window.__bookshelf.next());
  await waitIdleReading();
  await shot('d11-long-cont');
  const photosRec = toc.find((t) => t.recordId.endsWith(':Dphotos'));
  await page.evaluate((q) => window.__bookshelf.goTo(q), photosRec.page);
  await waitIdleReading();
  await shot('d12-photos');
  await page.evaluate(() => window.__bookshelf.next());
  await waitIdleReading();
  await shot('d13-photos2');
  const sealedRec = toc.find((t) => t.sealed);
  await page.evaluate((q) => window.__bookshelf.goTo(q), sealedRec.page);
  await waitIdleReading();
  await shot('d14-sealed');
  const a11y = await page.$eval('[data-testid="reader-a11y"]', (e) => e.textContent);
  check('봉인 편지 쪽: 스크린 리더 텍스트에 본문 없음', !/열지 않은 편지/.test(a11y) || !/보고 싶어|사진첩/.test(a11y), a11y.slice(0, 80).replace(/\n/g, ' '));

  // 닫기 → 책장
  await click('reader-page', 300);
  await click('reader-close', 100);
  await waitPhase('idle', 15000);
  check('책 덮기 → 책장으로', (await page.evaluate(() => window.__bookshelf.state())) === 'idle');
  await sleep(500);
  await shot('d15-back-on-shelf');
  const st = await page.evaluate(() => window.__bookshelf.stats());
  check('닫은 뒤 화소 밀도 원래대로 · 읽기 텍스처 해제', st.reading === null, `dpr=${st.dpr}`);

  // ── 2. 봉인: 조판된 모든 쪽(텍스처에 그려지는 글자)·DOM 에 봉인 원문 없음 ──
  await openBook(diaryPrev.id);
  const texts = await page.evaluate(() => window.__bookshelf.readingTexts());
  const allText = texts.join('\n');
  check('봉인 편지 제목(원문)이 책 어디에도 없음', !allText.includes('아직 열지 않은 편지'));
  check('봉인 자리는 봉인 안내만', allText.includes('아직 열리지 않은 편지'));
  const dom = await page.evaluate(() => document.body.innerText);
  check('DOM 텍스트에도 봉인 원문 없음', !dom.includes('아직 열지 않은 편지'));
  check('긴 일기 원문 끝까지 실림 (마지막 줄 포함)', allText.includes('— 지우가') && allText.includes('There was a moment on the walk home'));
  const photoCount = (allText.match(/\[photo:preview-photo:\/\/reading:[^\]]*Dphotos/g) || []).length;
  check('사진 많은 일기: 사진 5장 모두 실림', photoCount === 5, `${photoCount}장`);
  await page.evaluate(() => window.__bookshelf.closeBook());
  await waitPhase('idle', 15000);

  await openBook(questionPrev.id);
  const qTexts = (await page.evaluate(() => window.__bookshelf.readingTexts())).join('\n');
  check('질문 책: 링크 답변 주소 전체 실림', qTexts.replace(/\n/g, '').includes('https://music.example.com/playlist/warmth-preview-autumn-evenings-2026?share=preview&utm_source=warmth'));
  const qFlat = qTexts.replace(/\s+/g, '');
  check('질문 책: 길이가 크게 다른 두 답 (긴 답 끝 문장 포함)', qFlat.includes('네가옆에있던장면') && qFlat.includes('그우산아직있어'));
  check('질문 책: 공개 전 질문은 상대 답 대신 봉인 안내', qTexts.includes('아직 공개되지 않은 답'));
  await shot('d20-question-first');
  const qs = await rs();
  const gapRec = qs.toc.find((t) => t.recordId.startsWith('q:'));
  await page.evaluate((q) => window.__bookshelf.goTo(q), gapRec.page);
  await waitIdleReading();
  await shot('d21-question-gap');
  await page.evaluate(() => window.__bookshelf.closeBook());
  await waitPhase('idle', 15000);

  await openBook(gratPrev.id);
  const gTexts = (await page.evaluate(() => window.__bookshelf.readingTexts())).join('\n');
  check('감사 책: 여러 주 · 마지막 주는 봉인', (await rs()).toc.length >= 4 && (await rs()).toc.at(-1).sealed && gTexts.includes('아직 열리지 않은 감사 노트'));
  await page.evaluate(() => window.__bookshelf.next());
  await waitIdleReading();
  await shot('d22-gratitude');
  // 위치 기억
  await page.evaluate(() => window.__bookshelf.next());
  await waitIdleReading();
  const remembered = (await rs()).page;
  await page.evaluate(() => window.__bookshelf.closeBook());
  await waitPhase('idle', 15000);
  await openBook(gratPrev.id);
  check('다시 펼치면 \'읽던 곳으로\' 안내', await exists('reader-resume'));
  await click('reader-resume', 200);
  await waitIdleReading();
  check('읽던 곳으로 이동', (await rs()).visible.includes(remembered), `page=${remembered}`);
  await page.evaluate(() => window.__bookshelf.closeBook());
  await waitPhase('idle', 15000);

  // ── 3. 아이폰 세로 (390×844, 3x) ──
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  await page.reload({ waitUntil: 'networkidle2' });
  await ready();
  await page.evaluate((id) => window.__bookshelf.select(id), diaryPrev.id);
  await waitPhase('presented');
  await sleep(400);
  await shot('m01-presented');
  await page.evaluate(() => window.__bookshelf.read());
  await sleep(700);
  await shot('m02-opening');
  await sleep(1400);
  await shot('m03-open-both');
  await sleep(1800);
  await waitIdleReading();
  r = await rs();
  check('세로 화면: 펼친 뒤 한 쪽으로 다가감', r.single && r.focus === 'right', `focus=${r.focus}`);
  await shot('m04-single-title');
  // 탭: 오른쪽 = 다음
  await page.touchscreen.tap(330, 420);
  await sleep(200);
  await waitIdleReading();
  r = await rs();
  check('세로: 오른쪽 탭 → 넘기고 다음 쪽(왼쪽 면)', r.spread === 1 && r.focus === 'left', `spread=${r.spread} focus=${r.focus}`);
  await shot('m05-after-tap');
  await page.touchscreen.tap(330, 420);
  await sleep(200);
  await waitIdleReading();
  r = await rs();
  check('세로: 다시 오른쪽 탭 → 같은 펼침면 오른쪽 면', r.spread === 1 && r.focus === 'right');
  // 스와이프로 넘기기 (끌기)
  await page.touchscreen.touchStart(340, 500);
  for (let i = 1; i <= 10; i++) {
    await page.touchscreen.touchMove(340 - i * 26, 500 - i * 2);
    await sleep(16);
    if (i === 5) await shot('m06-drag-mid');
  }
  await page.touchscreen.touchEnd();
  await sleep(300);
  await waitIdleReading();
  r = await rs();
  check('세로: 끌어서 넘기기', r.spread === 2, `spread=${r.spread}`);
  // 왼쪽 탭 = 이전
  await page.touchscreen.tap(50, 420);
  await sleep(200);
  await waitIdleReading();
  r = await rs();
  check('세로: 왼쪽 탭 → 이전', r.spread === 1 && r.focus === 'right', `spread=${r.spread} focus=${r.focus}`);
  // 긴 글 쪽 (세로 한 쪽, 글자 크기)
  const toc2 = r.toc;
  await page.evaluate((q) => window.__bookshelf.goTo(q), toc2.find((t) => t.recordId.endsWith(':Dlong')).page + 1);
  await waitIdleReading();
  await shot('m07-long-single');
  // 확대 후에도 넘기기
  await page.evaluate(() => window.__bookshelf.setZoom(2.2));
  await sleep(900);
  await shot('m08-zoomed');
  const z0 = (await rs()).spread;
  const f0 = (await rs()).focus;
  await page.touchscreen.tap(370, 420);
  await sleep(300);
  await waitIdleReading();
  r = await rs();
  check('확대한 채로 탭해서 넘기기', r.spread !== z0 || r.focus !== f0, `${z0}/${f0} → ${r.spread}/${r.focus}`);
  await page.evaluate(() => window.__bookshelf.setZoom(1));
  await sleep(700);
  // 회전: 가로로 → 두 쪽, 같은 위치
  const keep = (await rs()).spread;
  await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  await sleep(900);
  r = await rs();
  check('가로로 돌리면 두 쪽 · 읽던 펼침면 유지', !r.single && r.focus === 'spread' && r.spread === keep, `spread ${keep} → ${r.spread}`);
  await shot('m09-landscape');
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  await sleep(900);
  r = await rs();
  check('다시 세로 → 한 쪽 · 같은 펼침면', r.single && r.spread === keep);
  const st2 = r.stats;
  check('쪽 텍스처 메모리 상한 이내', st2.mb <= st2.budgetMB, `${st2.textures}장 ${st2.mb}MB / 상한 ${st2.budgetMB}MB, 해상도 ${st2.tiers}`);
  // 사진 크게 보기 (사진 쪽에서 사진 탭)
  await page.evaluate((q) => window.__bookshelf.goTo(q), toc2.find((t) => t.recordId.endsWith(':Dphotos')).page + 1);
  await waitIdleReading();
  await shot('m10-photo-page');
  await page.touchscreen.tap(195, 330);
  await sleep(600);
  const lb = await exists('reader-photo');
  check('사진 탭 → 크게 보기', lb);
  if (lb) {
    await shot('m11-lightbox');
    await click('reader-photo', 400);
  }
  await page.evaluate(() => window.__bookshelf.closeBook());
  await waitPhase('idle', 15000);
  await shot('m12-back');
} catch (e) {
  console.error(e);
  check('예외 없이 완료', false, String(e));
}
check('페이지 오류 없음', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
const fail = results.filter((r) => !r.ok);
console.log(`\n${results.length - fail.length}/${results.length} 통과`);
process.exit(fail.length ? 1 : 0);
