/**
 * 빈티지 책장 · 독서 성능 측정 (가상 커플 데이터만 사용, Firebase 접근 없음)
 *
 * 같은 조건으로 구간별 시간을 잰다:
 *   최초 접속 → 책장 첫 화면, 책장 재진입, 책 꺼내기, 책 펼치기·첫 쪽, 쪽 넘기기, 열고 닫기 반복
 *
 * 사용법:
 *   PREVIEW_URL=http://localhost:3003/preview/memory-bookshelf/ node scripts/perf-memory-bookshelf.mjs
 *
 * 환경 변수:
 *   LABEL      결과 이름 (기본: dev)
 *   CPU        CPU 감속 배율 (기본 1, 휴대폰 흉내는 4)
 *   SCENARIOS  쉼표 구분 (기본 m12,y5)
 *   RUNS       최초 접속 반복 횟수 (기본 2)
 *   OUT        결과 JSON 경로 (기본 .preview-shots/perf/<LABEL>.json)
 */
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';
import os from 'os';

const PREVIEW = process.env.PREVIEW_URL || 'http://localhost:3003/preview/memory-bookshelf/';
const LABEL = process.env.LABEL || 'dev';
const CPU = Number(process.env.CPU || 1);
const SCENARIOS = (process.env.SCENARIOS || 'm12,y5').split(',');
const RUNS = Number(process.env.RUNS || 2);
const OUT = process.env.OUT || path.resolve(`.preview-shots/perf/${LABEL}.json`);
const CHROME =
  process.env.CHROME_PATH ||
  (os.platform() === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : os.platform() === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
const KEY = 'warmth_preview_memory_bookshelf_v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const gpuArgs = process.env.GPU === '0' ? [] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--enable-precise-memory-info', ...gpuArgs] });

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** 프레임 간격 기록기 (rAF) */
const FPS_SCRIPT = `
window.__fps = (() => {
  let on = false, last = 0, gaps = [];
  const loop = (t) => { if (!on) return; if (last) gaps.push(t - last); last = t; requestAnimationFrame(loop); };
  return {
    start() { on = true; last = 0; gaps = []; requestAnimationFrame(loop); },
    stop() {
      on = false;
      const g = gaps.slice().sort((a, b) => a - b);
      const avg = g.reduce((a, b) => a + b, 0) / Math.max(1, g.length);
      const p = (q) => g[Math.min(g.length - 1, Math.floor(q * g.length))] || 0;
      return { frames: g.length, fps: +(1000 / avg).toFixed(1), avgMs: +avg.toFixed(1), p95: +p(0.95).toFixed(1), max: +(g[g.length - 1] || 0).toFixed(1), over33: g.filter((x) => x > 34).length };
    },
  };
})();`;

async function newPage({ scenario, cold }) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setUserAgent(IPHONE_UA);
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const cdp = await page.createCDPSession();
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  if (cold) await cdp.send('Network.clearBrowserCache').catch(() => undefined);
  await page.evaluateOnNewDocument(FPS_SCRIPT);
  await page.evaluateOnNewDocument(
    (k, sc) => {
      const s = { v: 1, mode: 'bookshelf', scenario: sc, couple: 'A', revealAll: false, anchors: {}, extra: [], seen: {}, gallery: false, perfHud: false, lang: 'ko', removed: [], readPos: {}, readSlow: false };
      if (!sessionStorage.getItem('__perfSeeded')) {
        localStorage.setItem(k, JSON.stringify(s));
        // 데일리 프리뷰 첫 안내 등은 그대로 두고 책장만 고정
        sessionStorage.setItem('__perfSeeded', '1');
      }
    },
    KEY,
    scenario
  );
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  return { ctx, page, cdp, errors };
}

const perf = (page) => page.evaluate(() => window.__bookshelfPerf?.() ?? null);
const resetPerf = (page) => page.evaluate(() => window.__bookshelfPerfReset?.());
async function waitPhase(page, p, timeout = 30000) {
  await page.waitForFunction((p) => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.phase === p, { timeout, polling: 16 }, p);
}
async function waitMark(page, name, timeout = 60000) {
  await page.waitForFunction((n) => window.__bookshelfPerf?.().marks[n] != null, { timeout, polling: 16 }, name);
  return page.evaluate((n) => window.__bookshelfPerf().marks[n], name);
}
const gpu = (page) =>
  page.evaluate(() => {
    const s = window.__bookshelf?.stats?.();
    const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    return s ? { calls: s.calls, triangles: s.triangles, textures: s.textures, geometries: s.geometries, textureMB: s.textureMB, dpr: s.dpr, books: s.books, readingMB: s.reading?.mb ?? null, readingTex: s.reading?.textures ?? null, heapMB: mem } : null;
  });
async function skipCompletion(page) {
  const skip = await page.$('[data-testid="bookshelf-skip"]');
  if (skip) {
    await page.$eval('[data-testid="bookshelf-skip"]', (e) => e.click());
    await sleep(500);
  }
}

const report = { label: LABEL, url: PREVIEW, cpu: CPU, at: new Date().toISOString(), scenarios: {} };

for (const sc of SCENARIOS) {
  const R = (report.scenarios[sc] = { coldLoads: [], reentry: [], select: [], read: [], turns: null, reopen: [], memory: [] });

  // ── 1. 최초 접속 (캐시 비움) · 2회차는 HTTP 캐시 있는 재방문 ──
  let keep = null;
  for (let run = 0; run < RUNS; run++) {
    const { ctx, page, errors } = await newPage({ scenario: sc, cold: run === 0 });
    const t0 = Date.now();
    await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 180000 });
    const firstFrame = await waitMark(page, 'shelf.firstFrame', 180000);
    const wall = Date.now() - t0;
    // 최적화 후에는 책장이 먼저 보이고 책이 차례로 꽂힌다 → 모든 책이 꽂힌 시점도 잰다
    const allBooks = await page
      .waitForFunction(() => {
        const p = window.__bookshelfPerf?.();
        return p && (p.marks['shelf.allBooks'] != null ? p.marks['shelf.allBooks'] : null);
      }, { timeout: 8000, polling: 16 })
      .then((h) => h.jsonValue())
      .catch(() => null);
    const nav = await page.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0];
      const res = performance.getEntriesByType('resource');
      const js = res.filter((r) => /\.js(\?|$)/.test(r.name));
      const fonts = res.filter((r) => /fonts\.(gstatic|googleapis)|\.woff2?/.test(r.name));
      return {
        ttfb: Math.round(n.responseStart),
        domContentLoaded: Math.round(n.domContentLoadedEventEnd),
        load: Math.round(n.loadEventEnd),
        jsKB: Math.round(js.reduce((a, r) => a + (r.transferSize || 0), 0) / 1024),
        jsDecodedKB: Math.round(js.reduce((a, r) => a + (r.decodedBodySize || 0), 0) / 1024),
        jsFiles: js.length,
        fontKB: Math.round(fonts.reduce((a, r) => a + (r.transferSize || 0), 0) / 1024),
        fontsDone: Math.round(Math.max(0, ...fonts.map((r) => r.responseEnd))),
      };
    });
    const p = await perf(page);
    R.coldLoads.push({ run: run === 0 ? 'cold' : 'httpCache', wall, firstFrame, allBooks: allBooks ?? firstFrame, nav, marks: p.marks, spans: p.spans, acc: p.acc, longTasks: p.longTasks.filter((l) => l.at < firstFrame + 50), errors });
    if (run === RUNS - 1) keep = { ctx, page, errors };
    else await ctx.close();
  }

  const { ctx, page } = keep;
  await sleep(1500);
  await skipCompletion(page);
  await sleep(800);

  // 대기 상태 FPS (드래그 없이 회전 관성 대신 카메라 흔들기)
  R.memory.push({ at: 'shelf', ...(await gpu(page)) });

  // ── 2. 책장 재진입 (다른 모드로 갔다가 돌아오기) ×3 ──
  for (let i = 0; i < 3; i++) {
    await page.$eval('[data-testid="collection-mode-wax"]', (e) => e.click());
    await sleep(1500);
    await resetPerf(page);
    const t = await page.evaluate(() => performance.now());
    await page.$eval('[data-testid="collection-mode-bookshelf"]', (e) => e.click());
    const ff = await waitMark(page, 'shelf.firstFrame', 60000);
    await sleep(600);
    const p = await perf(page);
    R.reentry.push({ ms: Math.round(ff - t), marks: Object.fromEntries(Object.entries(p.marks).map(([k, v]) => [k, Math.round(v - t)])), spans: p.spans, acc: p.acc });
    await sleep(1200);
    await skipCompletion(page);
  }
  await sleep(800);

  // ── 3. 책 꺼내기 ×3 (서로 다른 책) ──
  const ids = await page.evaluate(() => window.__bookshelf.bookIds());
  const pickIds = [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]].filter(Boolean);
  for (const id of pickIds) {
    await resetPerf(page);
    await page.evaluate(() => window.__fps.start());
    const t = await page.evaluate(() => performance.now());
    await page.evaluate((id) => window.__bookshelf.select(id), id);
    await waitPhase(page, 'presented');
    const fps = await page.evaluate(() => window.__fps.stop());
    const p = await perf(page);
    R.select.push({ id, ms: Math.round(p.marks['select.presented'] - t), heroTexMs: p.spans.find((s) => s.name === 'select.heroTex')?.ms, fps, longTasks: p.longTasks, spans: p.spans, acc: p.acc });
    await page.evaluate(() => window.__bookshelf.back());
    await waitPhase(page, 'idle');
    await sleep(400);
  }

  // ── 4. 책 펼치기 → 첫 쪽 (꺼낸 상태에서 '읽기') ──
  const readable = [];
  for (const id of ids) {
    if (readable.length >= 2) break;
    if (id.includes(':DIARY:') || id.includes(':QUESTION:') || id.includes(':GRATITUDE:')) readable.push(id);
  }
  for (const id of readable) {
    await page.evaluate((id) => window.__bookshelf.select(id), id);
    await waitPhase(page, 'presented');
    await sleep(300);
    await resetPerf(page);
    await page.evaluate(() => window.__fps.start());
    const t = await page.evaluate(() => performance.now());
    await page.$eval('[data-testid="bookshelf-open"]', (e) => e.click());
    await waitMark(page, 'read.opened', 60000);
    const fps = await page.evaluate(() => window.__fps.stop());
    const p = await perf(page);
    const rel = (k) => (p.marks[k] != null ? Math.round(p.marks[k] - t) : null);
    R.read.push({
      id,
      prepareMs: rel('read.prepared'),
      begunMs: rel('read.begun'),
      openedMs: rel('read.opened'),
      spans: p.spans,
      acc: p.acc,
      fps,
      longTasks: p.longTasks,
      mem: await gpu(page),
    });
    if (readable.indexOf(id) === 0) {
      // 펼친 직후 1.5초 (해상도 올리기 등 뒤처리) — 이때 바로 넘기면 끊기는지
      await resetPerf(page);
      await page.evaluate(() => window.__fps.start());
      await sleep(1500);
      const afterFps = await page.evaluate(() => window.__fps.stop());
      const pa = await perf(page);
      R.afterOpen = { fps: afterFps, spans: pa.spans, acc: pa.acc, longTasks: pa.longTasks };
      // ── 5. 쪽 넘기기 ×8 (한 번에 하나씩, 끝날 때마다) ──
      await resetPerf(page);
      await page.evaluate(() => window.__fps.start());
      const tt = Date.now();
      for (let i = 0; i < 8; i++) {
        await page.evaluate(() => window.__bookshelf.next());
        await sleep(900);
      }
      const fps2 = await page.evaluate(() => window.__fps.stop());
      const p2 = await perf(page);
      R.turns = { turns: 8, wall: Date.now() - tt, fps: fps2, acc: p2.acc, spans: p2.spans, longTasks: p2.longTasks, mem: await gpu(page) };
    }
    await page.evaluate(() => window.__bookshelf.closeBook());
    await waitPhase(page, 'idle', 30000);
    await sleep(500);
  }

  // ── 6. 같은 책 열고 닫기 ×5 (메모리 누수 · 캐시) ──
  const rid = readable[0];
  for (let i = 0; i < 5 && rid; i++) {
    await page.evaluate((id) => window.__bookshelf.select(id), rid);
    await waitPhase(page, 'presented');
    await resetPerf(page);
    const t = await page.evaluate(() => performance.now());
    await page.$eval('[data-testid="bookshelf-open"]', (e) => e.click());
    await waitMark(page, 'read.opened', 60000);
    const p = await perf(page);
    await page.evaluate(() => window.__bookshelf.next());
    await sleep(900);
    await page.evaluate(() => window.__bookshelf.closeBook());
    await waitPhase(page, 'idle', 30000);
    await sleep(400);
    R.reopen.push({ i, begunMs: Math.round(p.marks['read.begun'] - t), openedMs: Math.round(p.marks['read.opened'] - t), mem: await gpu(page) });
  }
  R.memory.push({ at: 'afterReopen', ...(await gpu(page)) });
  await ctx.close();
}

// ── 7. 긴 글 · 사진 많은 책 (읽기 샘플) ──
{
  const { ctx, page } = await newPage({ scenario: 'reading', cold: false });
  await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitMark(page, 'shelf.firstFrame', 180000);
  await sleep(1500);
  await skipCompletion(page);
  const out = (report.scenarios.reading = {});
  for (const btn of ['sp-read-long', 'sp-read-photos']) {
   try {
    await resetPerf(page);
    await page.$eval('[data-testid="preview-panel-toggle"]', (e) => e.click());
    await sleep(300);
    const t = await page.evaluate(() => performance.now());
    await page.$eval(`[data-testid="${btn}"]`, (e) => e.click());
    await page.$eval('[data-testid="preview-panel-toggle"]', (e) => e.click());
    await waitMark(page, 'read.opened', 120000);
    const p = await perf(page);
    await sleep(1500);
    await page.evaluate(() => window.__fps.start());
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.__bookshelf.next());
      await sleep(900);
    }
    const fps = await page.evaluate(() => window.__fps.stop());
    const p2 = await perf(page);
    out[btn] = { openedMs: Math.round(p.marks['read.opened'] - t), begunMs: Math.round((p.marks['read.begun'] ?? NaN) - t), spans: p.spans, fps, acc: p2.acc, mem: await gpu(page) };
    await page.evaluate(() => window.__bookshelf.closeBook());
    await waitPhase(page, 'idle', 30000).catch(() => undefined);
    await sleep(600);
   } catch (e) {
    out[btn] = { error: String(e).slice(0, 160), fps: {}, mem: null };
    await page.evaluate(() => window.__bookshelf?.closeBook?.()).catch(() => undefined);
    await sleep(3000);
   }
  }
  await ctx.close();
}

await browser.close();
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));

// ── 요약 ──
const r1 = (x) => (x == null || Number.isNaN(x) ? '-' : Math.round(x));
console.log(`\n== ${LABEL} · CPU x${CPU} · ${PREVIEW}`);
for (const [sc, R] of Object.entries(report.scenarios)) {
  if (sc === 'reading') {
    for (const [k, v] of Object.entries(R)) if (v.error) console.log(`  [읽기 샘플] ${k}: 오류 ${v.error}`); else console.log(`  [읽기 샘플] ${k}: 펼침 완료 ${v.openedMs}ms (준비 ${v.begunMs}ms) · 넘김 ${v.fps.fps}fps p95 ${v.fps.p95}ms max ${v.fps.max}ms · 쪽 텍스처 ${v.mem?.readingMB}MB`);
    continue;
  }
  console.log(`  [${sc}]`);
  for (const c of R.coldLoads) {
    const m = c.marks;
    const acc = c.acc;
    console.log(
      `    최초(${c.run}): 첫 화면 ${r1(c.firstFrame)}ms · 책 모두 ${r1(c.allBooks)}ms · TTFB ${c.nav.ttfb} · DCL ${c.nav.domContentLoaded} · JS ${c.nav.jsKB}KB(${c.nav.jsFiles}) · mount ${r1(m['view.mount'])} · chunks ${r1(m['view.chunks'])} · fonts ${r1(m['view.fonts'])} · scene ${r1(m['view.sceneReady'])} · build ${c.spans.find((s) => s.name.startsWith('shelf.build'))?.ms}ms (book ${acc['book.create']?.ms}ms/${acc['book.create']?.n} · spineTex ${acc['tex.spine']?.ms} · coverTex ${acc['tex.sharedCover']?.ms}) · 첫 렌더 ${acc['render.firstFrame']?.ms}ms · longtask ${c.longTasks.length}개 최대 ${Math.max(0, ...c.longTasks.map((l) => l.ms))}ms`
    );
  }
  console.log(`    재진입: ${R.reentry.map((x) => x.ms + 'ms').join(', ')}`);
  console.log(`    꺼내기: ${R.select.map((x) => `${x.ms}ms(hero ${x.heroTexMs}ms, ${x.fps.fps}fps max ${x.fps.max})`).join(', ')}`);
  console.log(`    펼치기: ${R.read.map((x) => `준비 ${x.begunMs}ms → 펼침 완료 ${x.openedMs}ms (${x.fps.fps}fps p95 ${x.fps.p95} max ${x.fps.max})`).join(', ')}`);
  if (R.turns) console.log(`    넘기기 8회: ${R.turns.fps.fps}fps p95 ${R.turns.fps.p95}ms max ${R.turns.fps.max}ms · >34ms ${R.turns.fps.over33}프레임 · 쪽 텍스처 ${R.turns.mem?.readingMB}MB/${R.turns.mem?.readingTex}장`);
  console.log(`    열고 닫기 5회: ${R.reopen.map((x) => x.begunMs).join('/')}ms · 텍스처 ${R.reopen.map((x) => x.mem?.textures).join('/')} · heap ${R.reopen.map((x) => x.mem?.heapMB).join('/')}MB`);
  console.log(`    책장: ${JSON.stringify(R.memory[0])}`);
}
console.log(`\n결과 파일: ${OUT}`);
