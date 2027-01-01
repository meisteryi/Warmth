/**
 * 겨울 디자인 시안 캡처 (로컬 프리뷰, 가상 데이터)
 *   WARMTH_DIST_DIR=.next-winter npx next dev --webpack -p 3100
 *   node scripts/shot-winter-design.mjs [이름 일부 ...]
 */
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';
import os from 'os';

const BASE = process.env.PREVIEW_URL || 'http://localhost:3100/preview/winter/';
const OUT = process.env.SHOT_DIR || path.resolve('.preview-shots/winter');
const CHROME = process.env.CHROME_PATH || (os.platform() === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const M = { width: 430, height: 932 };
const home = (depth, melt = 0, flakes = 0, extra = '') => `view=home&depth=${depth}&melt=${melt}&flakes=${flakes}${extra}`;

const shots = [
  ['splash-0-original', 'view=splash&variant=none', M],
  ['splash-A', 'view=splash&variant=A', M],
  ['splash-B', 'view=splash&variant=B', M],
  ['splash-C', 'view=splash&variant=C', M],
  ['home-00', home(0), M],
  ['home-02', home(2, 0, 1), M],
  ['home-05', home(5, 0, 1), M],
  ['home-09', home(9, 0, 1), M],
  ['home-13', home(13, 0, 1), M],
  ['home-18', home(18, 0, 1), M],
  ['melt-00h', home(18), M],
  ['melt-06h', home(14.4, 0.4), M],
  ['melt-12h', home(9.9, 0.7), M],
  ['melt-18h', home(4.5, 1), M],
  ['melt-24h', home(0, 1), M],
  ['mid-09', home(9, 0, 1, '&scroll=520'), M],
  ['bottom-09', home(9, 0, 1, '&scroll=end'), M],
  ['bottom-18', home(18, 0, 1, '&scroll=end'), M],
  ['texture-natural', home(12, 0, 0, '&tex=natural'), M],
  ['texture-craft', home(12, 0, 0, '&tex=craft'), M],
  ['vp-375x812', home(18, 0, 1), { width: 375, height: 812 }],
  ['vp-390x844', home(18, 0, 1), { width: 390, height: 844 }],
  ['vp-393x852', home(18, 0, 1), { width: 393, height: 852 }],
  ['figures', 'view=figures', { width: 1330, height: 520, desktop: true }],
];
const only = process.argv.slice(2);
const list = only.length ? shots.filter(([n]) => only.some((o) => n.includes(o))) : shots;
fs.mkdirSync(OUT, { recursive: true });

const queue = [...list];
const report = [];
async function worker() {
  // 뒤쪽 탭은 rAF가 멈추므로 워커마다 브라우저를 따로 쓴다
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  for (let s; (s = queue.shift()); ) {
    const [name, query, vp] = s;
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // 월말 배너가 항상 보이도록 기준 시각 고정 (2026-12-31 14:00 KST에서 시작)
    await page.evaluateOnNewDocument(() => {
      // 추천 글감(무작위) 고정: 문구 길이에 따라 카드 높이가 달라지지 않게
      Math.random = () => 0.31;
      const R = Date, off = R.UTC(2026, 11, 31, 5) - R.now();
      window.Date = class extends R {
        constructor(...a) { if (a.length) super(...a); else super(R.now() + off); }
        static now() { return R.now() + off; }
      };
    });
    await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.desktop ? 2 : 3, isMobile: !vp.desktop, hasTouch: !vp.desktop });
    await page.goto(`${BASE}?${query}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const ready = await page.waitForFunction(() => document.body.dataset.ready === '1', { timeout: 20000, polling: 100 }).then(() => true, () => false);
    if (!ready) errors.push('NOT READY');
    await new Promise((r) => setTimeout(r, 200));
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    // 레이아웃 불변 검증용: 카드 좌표
    const rects = await page.evaluate(() => [...document.querySelectorAll('main .max-w-xl > *')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10); }));
    const snow = await page.evaluate(() => [...document.querySelectorAll('[data-snow]')].map((e) => e.dataset.snow));
    report.push({ name, errors, rects, snow });
    await page.close();
  }
  await browser.close();
}
await Promise.all([worker(), worker(), worker(), worker()]);
const base = report.find((r) => r.name === 'home-00');
for (const r of report) {
  const same = base && /^(home|melt|texture)/.test(r.name) ? JSON.stringify(r.rects) === JSON.stringify(base.rects) : null;
  if (r.errors.length) process.exitCode = 1;
  console.log(r.name, r.errors.length ? r.errors : 'ok', same === null ? '' : same ? 'layout=same' : `layout=DIFF ${JSON.stringify(r.rects)} vs ${JSON.stringify(base.rects)}`);
  if (r.snow.length && /^home/.test(r.name)) console.log('   ', r.snow.join(' | '));
}
