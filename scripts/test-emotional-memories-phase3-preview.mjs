import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const base = process.env.EMOTIONAL_PREVIEW_ORIGIN || 'http://127.0.0.1:3198';
const url = base + '/preview/emotional-memories/';
const folder = '.preview-shots/phase3';
mkdirSync(folder, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (event) => { if (event.type() === 'error' && /shader|webgl|three/i.test(event.text())) errors.push(event.text()); });
const external = new Set();
page.on('request', (request) => {
  if (request.url().startsWith('http')) {
    const origin = new URL(request.url()).origin;
    if (origin !== base) external.add(origin);
  }
});
async function visit(path) { await page.goto(url + path, { waitUntil: 'domcontentloaded' }); }
async function button(text) {
  const clicked = await page.evaluate((label) => {
    const control = Array.from(document.querySelectorAll('button')).find((node) => node.textContent.trim() === label || node.getAttribute('aria-label') === label);
    if (!control) return false;
    control.click();
    return true;
  }, text);
  assert.ok(clicked, text);
}

try {
  for (const [width, height] of [[375,667],[390,844],[393,852],[430,932]]) {
    await page.setViewport({ width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await visit('?tab=diary');
    await page.waitForSelector('article span[style] span');
    // 휴대폰에서는 글자를 꾹 누르면 그 문장이 선택된다 (드래그 선택이 아님)
    const at = await page.evaluate(() => {
      const text = document.querySelector('article span[style] span').firstChild;
      const range = document.createRange();
      range.setStart(text, 6);
      range.setEnd(text, 7);
      const box = range.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await page.touchscreen.touchStart(at.x, at.y);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await page.touchscreen.touchEnd();
    await page.waitForSelector('[role=toolbar]');
    const bottom = at.y;
    const toolbar = await page.$eval('[role=toolbar]', (item) => ({ top: item.getBoundingClientRect().top,
      right: item.getBoundingClientRect().right, button: item.firstElementChild.getBoundingClientRect().width, docked: item.dataset.docked }));
    assert.ok(toolbar.docked === 'true' || toolbar.top >= bottom + 16);
    assert.ok(toolbar.button >= 44 && toolbar.right <= width);
    await page.screenshot({ path: `${folder}/highlight-${width}.png` });
  }
  await button('버터 옐로우');
  await page.waitForSelector('mark');
  await visit('?mode=analysis');
  await page.waitForSelector('textarea');
  await page.click('input[type=checkbox]');
  await button('가상 일기 전송');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[role=status]')).some((node) => node.textContent.includes('1/1')));
  await page.waitForSelector('canvas[data-rendered=true]');
  await button('감정 수정');
  await page.waitForSelector('input[type=range]');
  await button('취소');
  await page.screenshot({ path: `${folder}/analysis.png` });
  await visit('?mode=history');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some((node) => node.textContent === '미분석 선택'));
  await button('미분석 선택');
  await page.click('[data-orb-phase] input[type=checkbox]:not(ul input)');
  await button('선택한 일기 분석');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('[role=status]')).some((node) => /분석 [1-9]/.test(node.textContent)));
  await button('중단');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some((node) => node.textContent === '재개'));
  await page.screenshot({ path: `${folder}/history.png` });
  await visit('?mode=jar');
  await page.waitForSelector('[data-orb-phase] canvas');
  for (const count of ['30','60','120']) {
    await page.select('select[aria-label="구슬 수"]', count);
    await new Promise((resolve) => setTimeout(resolve, 1700));
    assert.equal(await page.$eval('select[aria-label="표현 방식"]', (item) => item.value), 'mixed');
    const distribution = await page.evaluate(() => Array.from(document.querySelectorAll('[data-orb-phase] details p')).some((node) => /A [1-9].*B [1-9].*C [1-9]/.test(node.textContent)));
    assert.ok(distribution);
    await page.screenshot({ path: `${folder}/jar-${count}.png` });
  }
  assert.deepEqual(errors, []);
  assert.ok([...external].every((origin) => ['https://fonts.googleapis.com','https://fonts.gstatic.com'].includes(origin)));
  console.log('Four mobile sizes, selection, demo analysis and reloadable history, mixed jar (30/60/120) passed.');
} finally { await browser.close(); }
