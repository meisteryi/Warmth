import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const start = process.env.PHASE2_ORIGIN || 'http://127.0.0.1:3198';
const folder = process.env.PHASE2_CAPTURES || '.preview-shots/phase2/initial';
mkdirSync(folder, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', message => errors.push(message.message));
page.on('console', message => { if (message.type() === 'error' && /shader|webgl|three/i.test(message.text())) errors.push(message.text()); });
const width = Number(process.env.PHASE2_WIDTH || 430);
const height = Number(process.env.PHASE2_HEIGHT || 932);
await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const select = async (label, value) => {
  const selector = `select[aria-label="${label}"]`;
  const old = await page.$eval(selector, node => node.value);
  if (old === value) return;
  await page.evaluate(() => document.querySelectorAll('canvas[data-rendered]').forEach(node => delete node.dataset.rendered));
  await page.select(selector, value);
};
const render = async count => {
  await page.waitForFunction(n => document.querySelectorAll('canvas[data-rendered="true"]').length >= n, { timeout: 60000 }, count);
  assert.deepEqual(errors, []);
};
const open = async mode => {
  await page.goto(`${start}/preview/emotional-memories/?mode=${mode}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-orb-phase="2"]', { timeout: 90000 });
};
const clip = async (name) => {
  const cells = await page.$$('button[data-sample] canvas');
  const data = await page.evaluate(() => [...document.querySelectorAll('button[data-sample] canvas')].map(canvas => canvas.toDataURL().split(',')[1]));
  assert.equal(data.length, cells.length);
  const { writeFileSync } = await import('node:fs');
  data.forEach((png, i) => writeFileSync(`${folder}/${name}-${i}.png`, Buffer.from(png, 'base64')));
};
try {
  await open('compare');
  await select('사진', '');
  await render(3); await clip('compare');
  await select('단일 감정 기준 팔레트', 'love');
  await render(3); await clip('single-reference');
  await select('사진', 'portrait');
  await render(3); await clip('portrait');
  if (process.env.PHASE2_SMALL !== '1') {
    await open('single'); await select('사진', ''); await render(16); await clip('single');
    for (const style of ['nebula','ribbon','living']) {
      await open('mixed'); await select('사진', ''); await select('표현 방식', style); await render(36); await clip(style);
    }
    await open('lab'); await select('사진', ''); await render(1);
    for (let i = 1; i <= 11; i++) {
      await select('디버그 뷰', String(i)); await render(1); await clip(`debug-${i}`);
    }
  }
  await open('jar');
  await page.waitForSelector('canvas');
  for (const count of ['5','30','60','120']) {
    await select('구슬 수', count);
    await new Promise(resolve => setTimeout(resolve, 1500));
    await page.screenshot({ path: `${folder}/jar-${count}.png` });
  }
  assert.deepEqual(errors, []);
  console.log('Phase 2 rendered', folder);
} finally { await browser.close(); }
