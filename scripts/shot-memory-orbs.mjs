/**
 * [프리뷰 전용] 기억구슬 디자인 검수용 스크린샷 (가상 커플 데이터만, Firebase 접근 없음)
 *
 * 사용법:
 *   PREVIEW_URL=http://localhost:3021/preview/memory-orbs/ node scripts/shot-memory-orbs.mjs gallery
 *   SET=jar|gallery|select|birth|all  OUT_DIR=.preview-shots/memory-orbs/<tag>
 *
 * 모든 요청을 감시해 Firebase · googleapis 호출이 하나라도 있으면 실패 처리한다.
 */
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';
import os from 'os';

const PREVIEW = process.env.PREVIEW_URL || 'http://localhost:3021/preview/memory-orbs/';
const SET = process.argv[2] || process.env.SET || 'gallery';
const TAG = process.env.TAG || 'latest';
const OUT = path.resolve(process.env.OUT_DIR || `.preview-shots/memory-orbs/${TAG}`);
const CHROME =
  process.env.CHROME_PATH ||
  (os.platform() === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info'],
});

const forbidden = [];
const consoleErrors = [];
const IPHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const IPHONE_SE = { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { width: 1440, height: 900, deviceScaleFactor: 1 };

async function open(viewport, query = '') {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('request', (req) => {
    const u = req.url();
    if (/firebase|firestore|identitytoolkit|securetoken|firebasestorage|(?<!fonts\.)googleapis\.com/i.test(u)) forbidden.push(u);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  await page.goto(PREVIEW + query, { waitUntil: 'networkidle2', timeout: 120000 });
  return page;
}

async function shot(page, name) {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  console.log('📸', path.relative(process.cwd(), file));
}

async function gallery() {
  for (const [vp, tag] of [[DESKTOP, 'desktop'], [IPHONE, 'iphone']]) {
    const page = await open(vp, '?tab=gallery');
    await page.waitForFunction(() => !!window.__orbGallery, { timeout: 60000 });
    await sleep(1500);
    const run = (fn, ...args) => page.evaluate(fn, ...args);
    await run(() => { window.__orbGallery.paused = true; window.__orbGallery.setTime(3.2); window.__orbGallery.setLayout('compare'); });
    await sleep(400);
    await shot(page, `01-compare-${tag}`);
    await run(() => { window.__orbGallery.setLayout('moods'); });
    await sleep(400);
    await shot(page, `02-moods-${tag}`);
    await run(() => { window.__orbGallery.setLayout('siblings'); });
    await sleep(400);
    await shot(page, `02b-siblings-${tag}`);
    for (const d of ['A', 'B', 'C']) {
      await run((d) => { window.__orbGallery.setDesign(d); window.__orbGallery.setLayout('single'); }, d);
      await sleep(400);
      await shot(page, `08-single-${d}-front-${tag}`);
    }
    if (tag === 'desktop') {
      await run(() => { window.__orbGallery.drag(160, 0); for (let i = 0; i < 40; i++) window.__orbGallery.frame(0); });
      await sleep(300);
      await shot(page, `09-single-C-side-${tag}`);
      await run(() => { window.__orbGallery.resetRotation(); window.__orbGallery.setBackdrop('night'); window.__orbGallery.setLayout('compare'); });
      await page.evaluate(() => { document.querySelector('[data-testid="backdrop"]')?.click(); });
      await sleep(500);
      await shot(page, `16-compare-night-${tag}`);
    }
    await page.close();
  }
}

const CLEAN = '&ui=0&hud=0&birth=0';

async function openJar(vp, scenario, extra = '') {
  const qs = new URLSearchParams(`tab=jar&scenario=${scenario}${CLEAN}`);
  for (const [k, v] of new URLSearchParams(extra)) qs.set(k, v);
  const page = await open(vp, `?${qs}`);
  await page.waitForFunction(() => !!window.__orbJar?.ctrl, { timeout: 60000 });
  // 물리 안착 + 첫 컴파일 대기
  await page.waitForFunction(() => window.__orbJar.ctrl.stats().physicsActive === 0, { timeout: 20000 }).catch(() => {});
  await sleep(900);
  return page;
}

async function jar() {
  const list = [
    ['one', '03-jar-1'],
    ['five', '03b-jar-5'],
    ['thirty', '04-jar-30'],
    ['mixed', '07-jar-30-sealed'],
    ['hundred', '05-jar-100'],
    ['y365', '06-jar-365'],
  ];
  for (const [scn, name] of list) {
    const page = await openJar(IPHONE, scn);
    await shot(page, `${name}-iphone`);
    if (scn === 'thirty') {
      const hud = await openJar(IPHONE, scn, '&hud=1');
      await sleep(1600);
      await shot(hud, `18-perf-hud-iphone`);
      await hud.close();
    }
    await page.close();
  }
  for (const [vp, tag] of [[DESKTOP, 'desktop'], [IPHONE_SE, 'se']]) {
    const page = await openJar(vp, 'thirty');
    await shot(page, `04-jar-30-${tag}`);
    await page.close();
  }
  const night = await openJar(IPHONE, 'thirty', '&bg=night');
  await shot(night, '17-jar-30-night-iphone');
  await night.close();
  const empty = await open(IPHONE, `?tab=jar&scenario=empty${CLEAN}`);
  await sleep(2500);
  await shot(empty, '03a-jar-0-iphone');
  await empty.close();
}

/** 선택 타임라인을 멈춘 채 특정 시각으로 이동 */
async function freezeOpen(page, ms) {
  await page.evaluate((ms) => {
    const c = window.__orbJar.ctrl;
    c.speed = 0;
    c.debugSetOpenTime(ms);
  }, ms);
  await sleep(350);
}

async function select() {
  const page = await openJar(IPHONE, 'thirty');
  const idx = await page.evaluate(() => window.__orbJar.ctrl.records.findIndex((r) => r.photoUrl && !r.sealed));
  await page.evaluate((i) => window.__orbJar.ctrl.select(i), idx);
  for (const ms of [120, 450, 850, 1250, 1800]) {
    await freezeOpen(page, ms);
    await shot(page, `10-select-${String(ms).padStart(4, '0')}-iphone`);
  }
  for (const m of ['A', 'B', 'C', 'D']) {
    await page.evaluate((m) => window.__orbJar.ctrl.setPhotoMode(m), m);
    await sleep(350);
    await shot(page, `11-photo-${m}-iphone`);
  }
  await page.evaluate(() => {
    const c = window.__orbJar.ctrl;
    c.speed = 1;
    c.rotateHero(90, 20);
  });
  await sleep(700);
  await shot(page, `11b-rotated-iphone`);
  await page.evaluate(() => window.__orbJar.ctrl.close());
  await sleep(1400);
  await shot(page, `11c-returned-iphone`);
  // 감정만 있는 기억 (사진 없음)
  const idx2 = await page.evaluate(() => window.__orbJar.ctrl.records.findIndex((r) => !r.photoUrl && !r.sealed));
  await page.evaluate((i) => window.__orbJar.ctrl.select(i), idx2);
  await sleep(2400);
  await shot(page, `12-select-nophoto-iphone`);
  await page.close();

  const sealed = await openJar(IPHONE, 'mixed');
  const si = await sealed.evaluate(() => window.__orbJar.ctrl.records.findIndex((r) => r.sealed));
  await sealed.evaluate((i) => window.__orbJar.ctrl.select(i), si);
  await sleep(2400);
  await shot(sealed, `12b-select-sealed-iphone`);
  await sealed.close();
}

async function birth() {
  const page = await openJar(IPHONE, 'thirty');
  await page.evaluate(() => {
    const p = window.__orbJar.pieces;
    window.__orbJar.debug.startBirth(p[p.length - 1].id);
    window.__orbJar.ctrl.speed = 0;
  });
  for (const ms of [350, 1100, 1800, 2250, 2800]) {
    await page.evaluate((ms) => window.__orbJar.ctrl.debugSetBirthTime(ms), ms);
    await sleep(350);
    await shot(page, `13-birth-${String(ms).padStart(4, '0')}-iphone`);
  }
  await page.evaluate(() => (window.__orbJar.ctrl.speed = 1));
  await sleep(2500);
  await shot(page, `13b-birth-done-iphone`);
  await page.close();
}

const sets = { gallery, jar, select, birth };
const which = SET === 'all' ? Object.keys(sets) : SET.split(',');
for (const s of which) {
  if (!sets[s]) {
    console.log('unknown set', s);
    continue;
  }
  await sets[s]();
}
await browser.close();
if (consoleErrors.length) console.log('⚠️ console errors:\n' + consoleErrors.slice(0, 12).join('\n'));
if (forbidden.length) {
  console.log('❌ Firebase/googleapis 요청 감지:\n' + forbidden.join('\n'));
  process.exit(1);
}
console.log('✅ Firebase 요청 0건');
