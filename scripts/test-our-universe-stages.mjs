/**
 * 우리의 우주 — 30단계 조립 연출 런타임 점검 (가상 데이터, localhost 프리뷰 전용)
 * 각 단계를 '체험 모드 + 자동 조립'으로 끝까지 재생하고 오류·시간 초과·최저 FPS·힙을 기록한다.
 *
 * 사용법: node scripts/test-our-universe-stages.mjs [스크린샷 폴더]
 *   환경변수: DESIGN=A|B|C (기본 B) · FROM/TO (단계 범위) · SKIP=1 (1.2초 뒤 건너뛰기) · SHOT_AT=ms · URL
 */
import puppeteer from 'puppeteer-core';
const URL = process.env.URL || 'http://localhost:3417/preview/our-universe/';
const OUT = process.argv[2] || '.';
const FROM = Number(process.env.FROM || 1);
const TO = Number(process.env.TO || 30);
const SKIP = process.env.SKIP === '1';
const DESIGN = process.env.DESIGN || 'B';
const SHOT_AT = Number(process.env.SHOT_AT || 0); // ms, 0 = 안 찍음
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
let errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 300)));
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__ou?.loaded, { timeout: 120000 });
await page.evaluate((d) => { window.__ou.design(d); window.__ou.simulate(30, 0); window.__ou.settings({ autoAssemble: true }); }, DESIGN);
await sleep(3000);
const rows = [];
for (let n = FROM; n <= TO; n++) {
  errors = [];
  const t0 = Date.now();
  await page.evaluate((n) => { window.__done = false; window.__ou.practice(n).then(() => (window.__done = true)); }, n);
  if (SKIP) { await sleep(1200); await page.evaluate(() => window.__ou.director.skip()); }
  let shot = false;
  let minFps = 999;
  while (!(await page.evaluate(() => window.__done))) {
    await sleep(500);
    const s = await page.evaluate(() => window.__ou.world.stage.stats());
    if (Date.now() - t0 > 2500) minFps = Math.min(minFps, s.fps);
    if (SHOT_AT && !shot && Date.now() - t0 > SHOT_AT) { shot = true; await page.screenshot({ path: `${OUT}/stage-${DESIGN}-${String(n).padStart(2, '0')}.png` }); }
    if (Date.now() - t0 > 90000) { errors.push('TIMEOUT'); await page.evaluate(() => window.__ou.director.cancel()); await sleep(1000); break; }
  }
  const s = await page.evaluate(() => window.__ou.world.stage.stats());
  rows.push({ n, sec: ((Date.now() - t0) / 1000).toFixed(1), minFps, calls: s.calls, heap: s.jsHeapMB, err: errors.join(' | ') });
  console.log(JSON.stringify(rows.at(-1)));
  await sleep(1500);
}
await browser.close();
const bad = rows.filter((r) => r.err);
console.log(`\n${rows.length - bad.length}/${rows.length} 단계 통과 (디자인 ${DESIGN}${SKIP ? ', 건너뛰기' : ''})`);
process.exit(bad.length ? 1 : 0);
