import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const base = process.env.EMOTIONAL_PREVIEW_ORIGIN || 'http://127.0.0.1:3199';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: 430, height: 885, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const errors = [];
const outbound = [];
const failedResponses = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('response', res => { if (res.status() >= 400) failedResponses.push([res.status(), new URL(res.url()).pathname]); });
page.on('request', req => { if (!req.url().startsWith(base + '/')) outbound.push(req.url()); });
const dir = '.preview-shots/emotional-memories';
mkdirSync(dir, { recursive: true });
const click = async (label) => {
  const result = await page.evaluate(label => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label);
    if (!button) return false;
    button.click();
    return true;
  }, label);
  assert.ok(result, label);
};
try {
  await page.goto(base + '/preview/emotional-memories/?tab=diary');
  await page.waitForSelector('article');
  await page.evaluate(() => {
    const target = document.querySelector('article span[style] span').firstChild;
    const range = new Range();
    range.setStart(target, 29);
    range.setEnd(target, 76);
    getSelection().addRange(range);
  });
  await page.waitForSelector('[role=toolbar]');
  await click('버터 옐로우');
  await page.waitForSelector('mark');
  await page.type('input[aria-label="코멘트"]', '비가 그치고 나서');
  await click('저장');
  for (const theme of ['IVORY','KRAFT','GRID','AIRMAIL','MIDNIGHT','CHERRY','SAGE']) {
    await page.select('select[aria-label="편지지"]', theme);
    await page.screenshot({ path: dir + '/paper-' + theme + '.png' });
  }
  await click('마음에 담은 문장');
  await page.waitForSelector('blockquote');
  assert.match(await page.$eval('figcaption', n => n.innerText), /하린의 일기 · 지우가 담음/);
  await page.screenshot({ path: dir + '/archive.png' });
  await click('일기 읽기'); await page.waitForSelector('article');
  await click('3D 책장에서 보기');
  await page.waitForSelector('canvas');
  await new Promise(r => setTimeout(r, 1800));
  await click('책에서 이 일기 펼치기');
  await new Promise(r => setTimeout(r, 4300));
  await page.screenshot({ path: dir + '/book.png' });
  await click('기억구슬');
  await page.waitForSelector('select[aria-label="표현 방식"]');
  await page.waitForSelector('canvas');
  await new Promise(r => setTimeout(r, 2500));
  for (const style of ['c3', 'nebula', 'ribbon', 'living']) {
    await page.select('select[aria-label="표현 방식"]', style);
    await new Promise(r => setTimeout(r, 1300));
    console.log(style, await page.evaluate(() => [...document.querySelectorAll('[data-orb-phase] details p')].map(p => p.textContent)[0]));
    await page.screenshot({ path: dir + '/orb-' + style + '.png' });
  }
  await click('첫 구슬 확대');
  await page.waitForSelector('[data-testid="orb-memory-card"]');
  assert.match(await page.$eval('[data-testid="orb-memory-card"]', x => x.textContent), /이날의 마음/);
  await page.screenshot({ path: dir + '/orb-detail.png' });
  for (const count of ['30', '60', '120']) {
    await page.select('select[aria-label="구슬 수"]', count);
    for (const style of ['c3', 'living']) {
      await page.select('select[aria-label="표현 방식"]', style);
      await new Promise(r => setTimeout(r, 1700));
      console.log(count, style, await page.evaluate(() => document.querySelector('[data-orb-phase] details p')?.textContent));
    }
  }

  assert.deepEqual(outbound.filter(u => /^https?:/.test(u) && !['https://fonts.googleapis.com', 'https://fonts.gstatic.com'].includes(new URL(u).origin)), []);
  assert.deepEqual(failedResponses, []);
  assert.deepEqual(errors, []);
} finally {
  console.log(JSON.stringify({ errors, failedResponses, outbound: [...new Set(outbound.filter(u => /^https?:/.test(u)).map(u => new URL(u).origin))] }));
  await browser.close();
}
