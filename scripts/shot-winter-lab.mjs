/**
 * 겨울 프로토타입 프레임 캡처·검사 (정적 빌드 대상)
 *   node scripts/shot-winter-lab.mjs splash|home|...   인자가 없으면 전부. 작업마다 브라우저를 따로 쓰고 동시에 돌린다.
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('.preview-shots/winter-lab');
const OUT = path.resolve('.preview-shots/lab-frames');
fs.mkdirSync(OUT, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  if (q.url === '/favicon.ico') { r.writeHead(204); r.end(); return; }
  const f = path.join(DIR, q.url === '/' ? 'index.html' : path.basename(q.url));
  if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? '' });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
let bad = 0;
const check = (n, ok, d = '') => { if (!ok) bad++; log.push(`${ok ? '✅' : '❌'} ${n}${d ? ' — ' + d : ''}`); };

async function open(vp = { width: 390, height: 844 }) {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const p = await b.newPage();
  const errs = [];
  p.on('request', (r) => { if (!r.url().startsWith(URL_) && !/^(data|blob):/.test(r.url())) ext.push(r.url()); });
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => { if (['error', 'warn'].includes(m.type())) errs.push(m.text()); });
  await p.setViewport({ ...vp, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await p.goto(URL_, { waitUntil: 'load' });
  const tap = (id) => p.evaluate((i) => document.querySelector(`[data-testid="${i}"]`).click(), id);
  const wait = (f, ...a) => p.waitForFunction(f, { polling: 60, timeout: 20000 }, ...a).catch(async (e) => { await p.screenshot({ path: `${OUT}/timeout.png` }).catch(() => {}); await b.close(); throw new Error(e.message + ' | ' + errs.join(' / ').slice(0, 600)); });
  return { b, p, errs, tap, wait };
}

const ext = [];
const jobs = {
  async splash() {
    const { b, p, errs, tap, wait } = await open();
    await wait(() => window.__winter?.splash);
    await tap('panel-hide');
    for (const [v, times] of [['A', [0.3, 1.0, 1.3, 1.6, 2.2]], ['B', [0.1, 0.3, 0.75, 1.2, 2.3]], ['C', [0.1, 0.34, 0.6, 0.78, 0.95, 1.55, 2.3]]]) {
      for (const t of times) {
        await p.evaluate((v, t) => { const s = window.__winter.splash; s.set(v, true); s.seek(t); }, v, t);
        await sleep(40);
        await p.screenshot({ path: `${OUT}/splash-${v}-${t.toFixed(2)}.png`, clip: { x: 115, y: 305, width: 170, height: 170 } });
      }
    }
    check('스플래시 오류 없음', !errs.length, errs.join(' / '));
    await b.close();
  },
  async build() {
    const { b, p, errs, tap, wait } = await open();
    await tap('tab-home');
    await wait(() => window.__winter?.home);
    await tap('panel-hide');
    await p.evaluate(() => { window.__fps = []; });
    await tap('panel-show'); await tap('panel-toggle'); await tap('play-build'); await tap('panel-hide');
    for (let i = 0; i <= 10; i++) {
      await wait((t) => { const h = window.__winter.home; return h.t >= t || !h.script; }, i);
      await p.screenshot({ path: `${OUT}/build-${String(i).padStart(2, '0')}.jpg`, quality: 90 });
    }
    const d = await p.evaluate(() => { const h = window.__winter.home; return { depth: h.current.depth, cov: h.cards.map((c) => c.id + ' ' + c.field.stats().meanHeight.toFixed(1)) }; });
    check('10초 적설 끝 = 18px', Math.abs(d.depth - 18) < 0.01, JSON.stringify(d));
    check('적설 재생 오류 없음', !errs.length, errs.join(' / '));
    await b.close();
  },
  async full() {
    const { b, p, errs, tap, wait } = await open();
    await tap('tab-home');
    await wait(() => window.__winter?.home);
    await p.evaluate(() => [...document.querySelectorAll('canvas')].length);
    await tap('panel-toggle'); await tap('play-full'); await tap('panel-hide');
    for (const t of [1, 4, 7, 10, 13, 16, 18.5, 21, 24, 26, 28, 29.9]) {
      await wait((t) => window.__winter.home.t >= t, t);
      await p.screenshot({ path: `${OUT}/full-${t.toFixed(1).padStart(4, '0')}.jpg`, quality: 90 });
    }
    await sleep(600);
    const left = await p.evaluate(() => {
      const h = window.__winter.home;
      return h.cards.map((c) => { const d = c.ctx.getImageData(0, 0, c.cv.width, c.cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 3) n++; return n; });
    });
    check('타임랩스 끝: 남은 눈 자국 0', left.slice(0, 3).every((n) => n === 0), left.join());
    check('타임랩스 오류 없음', !errs.length, errs.join(' / '));
    await b.close();
  },
  async live() {
    const { b, p, errs, tap, wait } = await open();
    await tap('tab-home');
    await wait(() => window.__winter?.home);
    const before = await p.evaluate(() => { const h = window.__winter.home; return h.cards.map((c) => { const r = c.el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }).join('|'); });
    await tap('panel-toggle');
    await sleep(400);
    await p.screenshot({ path: `${OUT}/panel-open.jpg`, quality: 90 });
    for (const l of ['light', 'normal', 'heavy']) {
      await p.evaluate((l) => { const h = window.__winter.home; h.setDepth(9); h.snow.level = l; h.snow.fill(); }, l);
      await tap('panel-hide');
      await sleep(3500);
      await p.screenshot({ path: `${OUT}/live-${l}.jpg`, quality: 92 });
      const n = await p.evaluate(() => { const s = window.__winter.home.snow; return s.free.length + s.fall.length; });
      log.push(`   ${l}: 화면의 눈송이 ${n}개`);
      await tap('panel-show');
    }
    const after = await p.evaluate(() => { const h = window.__winter.home; return h.cards.map((c) => { const r = c.el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }).join('|'); });
    check('카드 위치·크기 변화 없음', before === after);
    // 눈송이 수·속도와 무관하게 적설량은 시간으로만 결정된다
    const dep = await p.evaluate(async () => {
      const h = window.__winter.home; const r = [];
      for (const k of [0.2, 2]) { h.live({ depth: 5, remain: 1, snowing: true }); h.snow.tuning = { density: k, size: 1, speed: 2, sway: 1, opacity: 1 }; await new Promise((q) => setTimeout(q, 1500)); r.push(h.current.depth); }
      return r;
    });
    check('적설량이 눈송이 수와 무관', Math.abs(dep[0] - dep[1]) < 0.001, dep.join(' vs '));
    // 스크롤해도 카드 눈은 카드에 붙어 있다
    const stick = await p.evaluate(async () => {
      const m = document.querySelector('main'); m.scrollTop = 700; await new Promise((q) => setTimeout(q, 400));
      return window.__winter.home.cards.map((c) => Math.round((c.cv.getBoundingClientRect().top + c.field.top - c.el.getBoundingClientRect().top) * 10) / 10);
    });
    check('스크롤 후 눈과 카드 어긋남 0', stick.every((v) => v === 0), stick.join());
    const pf = await p.$eval('[data-testid="perf"]', (e) => e.textContent).catch(() => '');
    log.push('   이 PC 에서 ' + pf);
    check('홈 오류 없음', !errs.length, errs.join(' / '));
    await b.close();
  },
};
// 눈사람 제작 과정 · 착지 근접 · 카드 눈 정지 비교용
jobs.men = async () => {
  const { b, p, errs, tap, wait } = await open();
  await tap('tab-home');
  await wait(() => window.__winter?.home);
  await tap('panel-toggle'); await tap('play-snowmen'); await tap('panel-hide');
  for (const t of [1.5, 2.5, 3.2, 3.8, 4.4, 5, 5.8, 7, 8.5, 9.5, 10.2, 11, 12, 13, 14.5, 15.8]) {
    await wait((t) => { const h = window.__winter.home; return !h.script || h.t >= t; }, t);
    await p.screenshot({ path: `${OUT}/men-${t.toFixed(1).padStart(4, '0')}.png`, clip: { x: 260, y: 56, width: 110, height: 60 } });
  }
  check('눈사람 장면 오류 없음', !errs.length, errs.join(' / '));
  await b.close();
};
jobs.land = async () => {
  const { b, p, tap, wait } = await open();
  await tap('tab-home');
  await wait(() => window.__winter?.home);
  await tap('panel-toggle'); await tap('play-build'); await tap('panel-hide');
  await wait(() => window.__winter.home.t >= 0.9);
  for (let i = 0; i < 14; i++) await p.screenshot({ path: `${OUT}/land-${String(i).padStart(2, '0')}.png`, clip: { x: 20, y: 56, width: 190, height: 60 } });
  // 눈이 실제로 자란 곳과 눈송이가 닿은 곳이 겹치는지 숫자로 확인한다
  const r = await p.evaluate(async () => {
    const h = window.__winter.home; const c = h.cards[0]; const hits = new Array(20).fill(0);
    h.live({ depth: 0, remain: 1, snowing: true });
    const dep = c.field.deposit.bind(c.field);
    c.field.deposit = (x, ...a) => { hits[Math.min(19, Math.floor(x / c.width * 20))] += 1; dep(x, ...a); };
    h.glide({ depth: 5, remain: 1, snowing: true }, 4);
    await new Promise((q) => setTimeout(q, 3600));
    const f = c.field; const g = hits.map((_, i) => { let s = 0, n = 0; for (let x = (i / 20) * c.width; x < ((i + 1) / 20) * c.width; x++) { s += f.disp[f.col(x)]; n++; } return s / n; });
    const m = (a) => a.reduce((x, y) => x + y) / a.length, A = m(hits), B = m(g);
    const cov = hits.reduce((s, v, i) => s + (v - A) * (g[i] - B), 0);
    return { r: cov / Math.sqrt(hits.reduce((s, v) => s + (v - A) ** 2, 0) * g.reduce((s, v) => s + (v - B) ** 2, 0)), n: hits.reduce((x, y) => x + y) };
  });
  check('눈이 닿은 곳과 자란 곳이 일치', r.r > 0.4, `상관 ${r.r.toFixed(2)}, 착지 ${r.n}개`);
  await b.close();
};
jobs.buttons = async () => {
  const { b, p, errs, tap, wait } = await open();
  await wait(() => window.__winter?.splash);
  await tap('splash-noforecast'); await sleep(700);
  check('예보 없는 날: 움직임은 유지, 눈은 그침', await p.evaluate(() => { const s = window.__winter.splash; return s.playing && s.t > 0.3 && s.snow.on < 0.6; }));
  await tap('splash-play');
  const a = await p.evaluate(() => window.__winter.splash.t); await sleep(300);
  check('일시정지', a === await p.evaluate(() => window.__winter.splash.t));
  await tap('splash-replay'); await sleep(200);
  check('다시보기', await p.evaluate(() => window.__winter.splash.t < 1.2 && window.__winter.splash.playing));
  await tap('tab-home'); await wait(() => window.__winter?.home);
  await tap('panel-toggle');
  const st = () => p.evaluate(() => window.__winter.home.current);
  const seen = [];
  for (const [id, v] of [['eve-6', 2], ['eve-12', 4], ['eve-18', 6], ['day-0', 9], ['day-6', 12], ['day-12', 15], ['day-18', 16], ['day-24', 18]]) { await tap(id); await sleep(2500); seen.push([v, (await st()).depth]); }
  check('전날·당일 시각 이동 = 지정 수치', seen.every(([v, d]) => Math.abs(v - d) < 0.02), seen.map((x) => x[1].toFixed(1)).join(' '));
  await tap('melt-12'); await sleep(3400);
  const m = await st(); check('녹은 지 12시간', m.remain < 1 && m.remain > 0 && !m.snowing, JSON.stringify(m));
  await tap('resnow'); await sleep(6500); const r = await st();
  check('녹는 중 다시 눈: 이어서 쌓임', r.remain === 1 && r.depth > m.depth && r.snowing, `${m.depth.toFixed(1)} → ${r.depth.toFixed(1)}`);
  await tap('level-off'); await sleep(300); check('그침', !(await st()).snowing);
  check('조작 오류 없음', !errs.length, errs.join(' / '));
  await b.close();
};
jobs.melt = async () => {
  const { b, p, tap, wait } = await open();
  await tap('tab-home'); await wait(() => window.__winter?.home);
  await tap('panel-toggle'); await tap('play-melt');
  await wait(() => window.__winter.home.t >= 10); await sleep(500);
  const left = await p.evaluate(() => window.__winter.home.cards.map((c) => c.painter.empty));
  check('10초 융설 끝: 모든 카드가 완전히 비었음', left.every(Boolean), left.join());
  await b.close();
};
jobs.sizes = async () => {
  for (const [w, h] of [[375, 667], [430, 932], [1280, 860]]) {
    const { b, p, errs, tap, wait } = await open({ width: w, height: h });
    await wait(() => window.__winter?.splash);
    await sleep(300);
    await p.screenshot({ path: `${OUT}/size-${w}-splash.jpg`, quality: 85 });
    await tap('tab-home');
    await wait(() => window.__winter?.home);
    await p.evaluate(() => window.__winter.home.live({ depth: 18, remain: 1, snowing: true }));
    await tap('panel-toggle');
    await sleep(500);
    await p.screenshot({ path: `${OUT}/size-${w}-home.jpg`, quality: 85 });
    const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${w}px 가로 넘침 없음`, o <= 0 && !errs.length, `${o} ${errs.join()}`);
    await b.close();
  }
};
// 예보 상황별 재생: 눈사람 등장 시점과 끝 모습
for (const id of ['basic', 'late', 'cancel', 'resnow', 'gap']) jobs[`scn-${id}`] = async () => {
  const { b, p, errs, tap, wait } = await open();
  await tap('tab-home'); await wait(() => window.__winter?.home);
  await tap('panel-toggle'); await tap(`scn-${id}`);
  const dur = await p.evaluate(() => window.__winter.home.script.duration);
  const marks = [0.15, 0.25, 0.33, 0.45, 0.6, 0.66, 0.75, 0.88].map((u) => u * dur);
  for (const t of marks) { await wait((t) => window.__winter.home.t >= t, t); await p.screenshot({ path: `${OUT}/scn-${id}-${t.toFixed(1).padStart(4, '0')}.jpg`, quality: 88 }); }
  await wait((t) => window.__winter.home.t >= t, dur); await sleep(600);
  const e = await p.evaluate(() => { const h = window.__winter.home; const f = h.fctx.getImageData(0, 0, h.fig.width, h.fig.height).data; let n = 0; for (let i = 3; i < f.length; i += 4) if (f[i] > 3) n++; return { empty: h.cards.every((c) => c.painter.empty), fig: n, d: h.current.depth, s: document.querySelector('[data-testid="status"]').textContent }; });
  if (id === 'cancel') check('예보 취소 끝: 눈 없음', e.empty && !e.fig, JSON.stringify(e)); else check(`상황 ${id} 끝: 눈·눈사람 없음`, e.empty && !e.fig, JSON.stringify(e));
  check(`상황 ${id} 오류 없음`, !errs.length, errs.join(' / '));
  await b.close();
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(jobs);
const done = await Promise.allSettled(names.map((n) => jobs[n]()));
done.forEach((d, i) => { if (d.status === 'rejected') check(names[i], false, String(d.reason).slice(0, 300)); });
log.push('   외부 요청: ' + ([...new Set(ext.map((u) => new URL(u).host))].join(', ') || '없음'));
console.log(log.join('\n'));
server.close();
process.exit(bad ? 1 : 0);
