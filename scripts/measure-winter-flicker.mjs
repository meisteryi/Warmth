/**
 * 쌓인 눈의 깜빡임을 연속 프레임으로 측정한다.
 *   node scripts/measure-winter-flicker.mjs <빌드 폴더> [chrome|webkit] [live|build|full|melt|fixed ...]
 * 화면에 표시되는 카드 눈 캔버스의 알파를 매 프레임 읽어 직전 프레임과 비교한다.
 *  - 빈 프레임: 눈 면적이 직전의 절반 아래로 떨어진 프레임
 *  - 사라진 픽셀: 직전에 불투명(>200)했는데 투명(<100)해진 픽셀 (강설 중에는 0 이어야 한다)
 *  - 꺼졌다 켜진 픽셀: 1초 안에 사라졌다가 다시 나타난 픽셀
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2]);
const engine = process.argv[3] || 'chrome';
const modes = process.argv.slice(4).length ? process.argv.slice(4) : ['live', 'fixed', 'build', 'full', 'melt'];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  const f = path.join(dir, q.url === '/' ? 'index.html' : path.basename(q.url));
  if (!fs.existsSync(f)) { r.writeHead(204); r.end(); return; }
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? '' });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;

async function open() {
  if (engine === 'webkit') {
    const { webkit } = createRequire(path.join(process.env.WARMTH_PLAYWRIGHT, 'package.json'))('playwright-core');
    const b = await webkit.launch();
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    return [b, await c.newPage()];
  }
  const puppeteer = (await import('puppeteer-core')).default;
  const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  return [b, p];
}

function probe(mode) {
  const k0 = () => window.__winter.home.cards.length + 1;
  const h = window.__winter.home;
  const el = (i) => document.querySelector(`[data-testid="${i}"]`);
  return new Promise((done) => {
    const sec = { live: 8, fixed: 6, build: 11, full: 30.5, melt: 10.5, 'scn-series': 24.5, 'scn-resnow': 24.5, 'scn-cancel': 10, 'scn-gap': 24.5, 'scn-late': 8.2 }[mode];
    if (mode === 'live') h.live({ depth: 9, remain: 1, snowing: true });
    else if (mode === 'fixed') { h.live({ depth: 12, remain: 1, snowing: true }); }
    else if (mode.startsWith('scn-')) el(mode).click();
    else el(`play-${mode}`).click();
    const cards = h.cards.slice(0, 3).map((c) => ({ c, prev: null, off: null }));
    const r = { mode, frames: 0, blank: 0, lostFrames: 0, lostMax: 0, lost: 0, blink: 0, shrinkMax: 0, changed: 0, firstLost: [], figBlank: 0, late: 0, sank: 0, blankAt: [], settle: 0 };
    let snowFor = 0;
    let figHad = false;
    const t0 = performance.now();
    let warm = 0;
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      if (t > sec) { r.fps = Math.round(r.frames / sec); done(r); return; }
      requestAnimationFrame(tick);
      if (++warm < 20) return;
      r.frames++;
      const snowing = h.current.snowing;
      let lostNow = 0;
      snowFor = snowing ? snowFor + 1 : 0;
      {
        const f = h.fctx.getImageData(0, 0, h.fig.width, h.fig.height).data;
        let n = 0;
        for (let i = 3; i < f.length; i += 4) if (f[i] > 200) n++;
        if (figHad && n === 0 && snowing) r.figBlank++;
        figHad = n > 300;
      }
      for (const k of cards) {
        const cv = k.c.cv;
        // 계산 부담을 줄이려고 세로는 전부, 가로는 카드 왼쪽 2/3 을 본다
        const w = Math.round(cv.width * 0.66);
        const d = k.c.ctx.getImageData(0, 0, w, cv.height).data;
        const a = new Uint8Array(d.length / 4);
        let area = 0;
        for (let i = 0; i < a.length; i++) { a[i] = d[i * 4 + 3]; if (a[i] > 200) area++; }
        if (k.prev) {
          if (k.area > 300 && area < k.area * 0.5) { r.blank++; r.blankAt.push(`${t.toFixed(2)}초 ${k.area}→${area}px ${snowing ? '강설' : '융설'} ${h.current.depth.toFixed(1)}px`); }
          k.off ??= new Float32Array(a.length);
          let lost = 0, diff = 0;
          for (let i = 0; i < a.length; i++) {
            if (a[i] !== k.prev[i]) diff++;
            if (k.prev[i] > 200 && a[i] < 100) { lost++; }
            if (k.prev[i] > 150 && a[i] <= 150) k.off[i] = t;
            else if (k.prev[i] <= 150 && a[i] > 150 && k.off[i] && t - k.off[i] < 1) { r.blink++; k.off[i] = 0; }
          }
          if (diff) { r.changed++; if (t > 2) r.late++; }
          if (snowing) { lostNow += lost; r.shrinkMax = Math.max(r.shrinkMax, k.area - area); }
        }
        // 눈 높이 값 자체가 강설 중 낮아졌는지 (그림과 별도로 확인)
        const disp = k.c.field.disp;
        if (k.disp && snowFor > 1) for (let i = 0; i < disp.length; i++) if (disp[i] < k.disp[i] - 1e-4) r.sank++;
        k.disp = disp.slice();
        k.prev = a; k.area = area;
      }
      // 융설 → 강설 직후 몇 프레임은 카드별로 밀려 있던 마지막 융설분이 그려진다
      if (lostNow && snowFor <= k0() && t > 1) { r.settle += lostNow; lostNow = 0; }
      if (lostNow) { r.lostFrames++; r.lost += lostNow; r.lostMax = Math.max(r.lostMax, lostNow); if (r.firstLost.length < 4) r.firstLost.push(t.toFixed(2)); }
    };
    requestAnimationFrame(tick);
  });
}

/** GPU 결과가 가끔(8%) 늦게 도착해 빈 그림이 복사되는 상황을 흉내 낸다 */
function fault() {
  const D = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (src, ...a) {
    if (src instanceof HTMLCanvasElement && !src.isConnected && src.getContext('webgl2') && Math.random() < 0.08) return;
    return D.call(this, src, ...a);
  };
  const R = WebGL2RenderingContext.prototype.readPixels;
  WebGL2RenderingContext.prototype.readPixels = function (...a) { R.apply(this, a); if (Math.random() < 0.08) a[6].fill(0); };
}

async function run(mode) {
  const [b, p] = await open();
  if (process.env.FAULT) await (p.evaluateOnNewDocument ? p.evaluateOnNewDocument(fault) : p.addInitScript(fault));
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => { if (/winter|WebGL/i.test(m.text())) errs.push(m.text()); });
  try {
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForSelector('[data-testid="tab-home"]', { timeout: 15000 });
    await p.evaluate(() => document.querySelector('[data-testid="tab-home"]').click());
    for (let i = 0; i < 200 && !(await p.evaluate(() => Boolean(window.__winter?.home))); i++) await new Promise((q) => setTimeout(q, 100));
    await p.evaluate(() => document.querySelector('[data-testid="panel-toggle"]').click());
    await new Promise((q) => setTimeout(q, 500));
    return { ...(await p.evaluate(probe, mode)), errs: errs.slice(0, 2).join(' / ') };
  } catch (e) { return { mode, error: String(e).slice(0, 300), errs: errs.slice(0, 2).join(' / ') }; } finally { await b.close(); }
}
// 두 개씩 동시에 (그래픽 부하가 결과를 흐리지 않도록)
const queue = [...modes];
const out = [];
await Promise.all([0, 1].map(async () => { for (let m; (m = queue.shift()); ) out.push(await run(m)); }));
for (const m of modes) {
  const r = out.find((q) => q.mode === m);
  console.log(r.error ? `${m}: 실패 ${r.error} ${r.errs}` : `${engine} ${m.padEnd(5)} 프레임 ${r.frames}(${r.fps}fps) | 빈 프레임 ${r.blank} | 강설 중 눈이 사라진 프레임 ${r.lostFrames} (최대 ${r.lostMax}px, 합계 ${r.lost}) | 꺼졌다 켜진 픽셀 ${r.blink} | 한 프레임 최대 면적 감소 ${r.shrinkMax} | 눈사람 빈 프레임 ${r.figBlank} | 그림이 바뀐 횟수 ${r.changed} (2초 이후 ${r.late}) ${r.firstLost.join()} | 강설 중 낮아진 높이 값 ${r.sank} | 전환 직후 남은 융설분 ${r.settle}px ${r.blankAt.join(' / ')} ${r.errs}`);
}
server.close();
