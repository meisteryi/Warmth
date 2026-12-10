/**
 * 우리의 우주 — 시각 검증용 연속 프레임 캡처 (가상 데이터, localhost 프리뷰 전용)
 *
 * 같은 시나리오를 개선 전/후에 실행해 비교한다. 각 시나리오는 연출을 시작한 뒤 지정 시점마다 스크린샷을 남긴다.
 * 사용법: node scripts/capture-our-universe.mjs <출력 폴더> [시나리오 이름 필터(정규식)]
 *   환경변수 URL (기본 http://localhost:3417/preview/our-universe/)
 */
import fs from 'fs';
import path from 'path';
import puppeteer from 'puppeteer-core';

const URL = process.env.URL || 'http://localhost:3417/preview/our-universe/';
const OUT = process.argv[2] || 'captures';
const FILTER = process.argv[3] ? new RegExp(process.argv[3]) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** setup: 상태 준비 JS · run: 연출 시작 JS (Promise) · at: 캡처 시점(ms) */
export const SCENARIOS = [
  { name: 'craft-06-tank', setup: 'window.__ou.simulate(30, 5)', run: "window.__ou.runFlow({ kind: 'craft', n: 6 })", at: [1500, 4000, 6500, 8500, 10000, 11500] },
  { name: 'craft-21-wing', setup: 'window.__ou.simulate(30, 20)', run: "window.__ou.runFlow({ kind: 'craft', n: 21 })", at: [4000, 7000, 9000, 11000] },
  { name: 'craft-24-gear', setup: 'window.__ou.simulate(30, 23)', run: "window.__ou.runFlow({ kind: 'craft', n: 24 })", at: [4000, 7000, 9000, 11000] },
  { name: 'unbox-24-gear', setup: 'window.__ou.simulate(30, 23)', run: "window.__ou.runFlow({ kind: 'unbox', n: 24 })", at: [1000, 3000, 5000, 7000, 9000] },
  { name: 'unbox-08-engine', setup: 'window.__ou.simulate(30, 7)', run: "window.__ou.runFlow({ kind: 'unbox', n: 8 })", at: [1000, 3000, 5000, 7000, 9000] },
  { name: 'stage-21-lever', setup: 'window.__ou.simulate(30, 20)', run: 'window.__ou.practice(21)', at: [1500, 3500, 5500, 7500] },
  { name: 'stage-24-gear', setup: 'window.__ou.simulate(30, 23)', run: 'window.__ou.practice(24)', at: [1500, 3500, 5500, 7500] },
  { name: 'stage-12-weld', setup: 'window.__ou.simulate(30, 11)', run: 'window.__ou.practice(12)', at: [1500, 3500, 5500, 7500] },
  { name: 'launch', setup: 'window.__ou.simulate(30, 30)', run: "window.__ou.runFlow({ kind: 'launch' })", at: [3000, 9000, 16000, 22000, 28000, 34000, 40000] },
  { name: 'j033-earth', setup: 'window.__ou.journeyTo(33)', run: "window.__ou.runFlow({ kind: 'journey', index: 33 })", at: [2000, 5000, 8000] },
  { name: 'j042-moon-landing', setup: 'window.__ou.journeyTo(42)', run: "window.__ou.runFlow({ kind: 'journey', index: 42 })", at: [2000, 5000, 8000, 11000] },
  { name: 'j045-moon-base', setup: 'window.__ou.journeyTo(45)', run: "window.__ou.runFlow({ kind: 'journey', index: 45 })", at: [2000, 5000, 8000, 11000] },
  { name: 'j050-rover', setup: 'window.__ou.journeyTo(50)', run: "window.__ou.runFlow({ kind: 'journey', index: 50 })", at: [2000, 5000, 8000] },
  { name: 'j060-mars-base', setup: 'window.__ou.journeyTo(60)', run: "window.__ou.runFlow({ kind: 'journey', index: 60 })", at: [2000, 5000, 8000, 11000] },
  { name: 'j075-belt', setup: 'window.__ou.journeyTo(75)', run: "window.__ou.runFlow({ kind: 'journey', index: 75 })", at: [2000, 5000, 8000, 11000] },
  { name: 'j090-jupiter', setup: 'window.__ou.journeyTo(90)', run: "window.__ou.runFlow({ kind: 'journey', index: 90 })", at: [2000, 6000, 9000] },
  { name: 'j120-saturn', setup: 'window.__ou.journeyTo(120)', run: "window.__ou.runFlow({ kind: 'journey', index: 120 })", at: [2000, 5000, 8000, 11000] },
  { name: 'j180-neptune', setup: 'window.__ou.journeyTo(180)', run: "window.__ou.runFlow({ kind: 'journey', index: 180 })", at: [2000, 6000] },
  { name: 'j365-newworld', setup: 'window.__ou.journeyTo(365)', run: "window.__ou.runFlow({ kind: 'journey', index: 365 })", at: [2000, 5000, 8000, 11000, 14000] },
  { name: 'home-after-launch', setup: 'window.__ou.journeyTo(61)', run: 'Promise.resolve()', at: [3000] },
];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__ou?.loaded, { timeout: 120000 });
  await page.evaluate(() => window.__ou.settings({ autoAssemble: true }));
  for (const s of SCENARIOS) {
    if (FILTER && !FILTER.test(s.name)) continue;
    await page.evaluate((js) => eval(js), s.setup);
    await sleep(3500);
    const t0 = Date.now();
    await page.evaluate((js) => { window.__capDone = false; Promise.resolve(eval(js)).finally(() => (window.__capDone = true)); }, s.run);
    for (const ms of s.at) {
      const wait = t0 + ms - Date.now();
      if (wait > 0) await sleep(wait);
      await page.screenshot({ path: path.join(OUT, `${s.name}-${String(ms).padStart(5, '0')}.png`) });
    }
    // 끝날 때까지 기다린 뒤 다음 시나리오 (최대 90초)
    const tEnd = Date.now() + 90000;
    while (!(await page.evaluate(() => window.__capDone)) && Date.now() < tEnd) await sleep(400);
    if (!(await page.evaluate(() => window.__capDone))) await page.evaluate(() => window.__ou.director?.cancel());
    console.log(`captured ${s.name}`);
    await sleep(800);
  }
  if (errors.length) console.log('page errors:\n' + errors.slice(0, 10).join('\n'));
  await browser.close();
}

if (!process.env.CAPTURE_NO_RUN) await main();
