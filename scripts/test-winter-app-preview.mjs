/** 검수용 페이지(실제 앱 화면 + 시뮬레이션) 점검:  node scripts/test-winter-app-preview.mjs [폴더] */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const dir = path.resolve(process.argv[2] || '.preview-shots/winter-app'); const OUT = path.resolve('.preview-shots/app-preview'); fs.mkdirSync(OUT, { recursive: true });
/** 배포할 때와 같은 보안 헤더를 붙여 시험한다 */
const heads = Object.fromEntries((JSON.parse(fs.readFileSync('vercel.json', 'utf8')).headers?.[0]?.headers ?? []).map((h) => [h.key, h.value]));
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webp: 'image/webp' };
const srv = http.createServer((q, r) => { const f = path.join(dir, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(dir) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { ...heads, 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/`;
let bad = 0, n = 0; const check = (t, ok, d = '') => { n++; if (!ok) bad++; console.log(`${ok ? '✅' : '❌'} ${t}${d ? ' — ' + d : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: path.resolve('.preview-shots/chrome-preview'), args: ['--no-sandbox', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const errors = [], outside = [], missing = []; p.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); if (process.env.DEBUG) p.on('console', (m) => console.log('  [console]', m.text().slice(0, 200))); p.on('response', (r) => { if (r.status() >= 400 && !/sw\.js|favicon/.test(r.url())) missing.push(r.url().replace(base, '')); }); p.on('request', (r) => { if (!r.url().startsWith(base) && !/^(data|blob):|^https:\/\/fonts\.(googleapis|gstatic)\.com/.test(r.url())) outside.push(r.url().slice(0, 100)); });
const until = async (f, ms = 15000, ...a) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(f, ...a).catch(() => false)) return true; await sleep(80); } return false; };
const tap = async (id) => { await p.waitForSelector(`[data-testid="${id}"]`, { timeout: 8000 }); await p.$eval(`[data-testid="${id}"]`, (e) => e.click()); await sleep(120); };
const line = () => p.$eval('[data-testid="sim-line"]', (e) => e.textContent).catch(() => '');
const open = async () => { if (!(await p.$('[data-testid="sim-panel"]'))) await tap('sim-open'); };
const close = async () => { if (await p.$('[data-testid="sim-close"]')) await tap('sim-close'); };
const pick = async (c) => { await open(); await tap('sim-tab-case'); await tap('speed-lapse'); await tap(`case-${c}`); await close(); };
const cur = () => p.evaluate(() => window.__winterApp?.current ?? null);
/** 쌓이는 동안 카드 세 장의 눈 픽셀을 매 프레임 비교한다 */
const probe = (sec) => new Promise((done) => {
  const h = window.__winterApp; const cs = h.cards.slice(0, 3).map((c) => ({ cv: c.cv, prev: null })); const r = { frames: 0, lost: 0, blank: 0, changed: 0, swapped: 0 }; const t0 = performance.now();
  const f = () => {
    if (performance.now() - t0 > sec * 1000) { r.fps = Math.round(r.frames / sec); return done(r); }
    requestAnimationFrame(f); if (!h.current.snowing) return; r.frames++;
    for (const k of cs) {
      const c = h.cards.find((x) => x.cv === k.cv); if (!c || !k.cv.isConnected) { r.swapped++; continue; }
      const d = c.ctx.getImageData(0, 0, k.cv.width >> 1, k.cv.height).data; const a = new Uint8Array(d.length / 4); let area = 0, ch = 0;
      for (let i = 0; i < a.length; i++) { a[i] = d[i * 4 + 3]; if (a[i] > 200) area++; if (k.prev) { if (a[i] !== k.prev[i]) ch++; if (k.prev[i] > 200 && a[i] < 100) r.lost++; } }
      if (ch) r.changed++; if (k.prev && k.area > 300 && area < k.area / 2) r.blank++; k.prev = a; k.area = area;
    }
  }; requestAnimationFrame(f);
});
try {
  await p.goto(base); await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/winter_/.test(k)) localStorage.removeItem(k); }); await p.reload();
  await sleep(500); await p.screenshot({ path: `${OUT}/splash.png` });
  check('실제 앱 홈까지 진입', await until(() => !document.querySelector('[data-winter-seal]') && document.querySelectorAll('[data-snow-card]').length >= 4));
  check('오늘의 질문 · 감사일기 카드 포함', await until(() => document.querySelectorAll('[data-testid="daily-question-card"],[data-testid="gratitude-card"]').length === 2), await p.evaluate(() => [...document.querySelectorAll('[data-testid$=card]')].map((e) => e.dataset.testid).join()));
  if (process.env.DEBUG) throw new Error('debug stop');
  // 처음 여는 사람이 만나는 모습: 실제 예보와 관계없이 눈이 내린다
  check('처음부터 눈이 내리는 홈', await until(() => window.__winterApp?.current.snowing && window.__winterApp.current.depth > 4), JSON.stringify(await cur()));
  await sleep(1500); await p.screenshot({ path: `${OUT}/first.png` });
  const d0 = (await cur()).depth; await sleep(1500); check('실제 속도: 몇 초 사이 높이가 거의 그대로', Math.abs((await cur()).depth - d0) < 0.02);
  await open(); await sleep(200); await p.screenshot({ path: `${OUT}/tour.png` }); await tap('stage-man'); await sleep(9000); await p.screenshot({ path: `${OUT}/man.png` });
  check('눈사람이 만들어지는 순간: 기준 높이를 지나감', (await cur()).depth > 9, JSON.stringify(await cur()));
  await open(); await tap('stage-melt'); check('녹는 순간으로 이동', await until(() => { const s = window.__winterApp?.current; return s && !s.snowing && s.depth > 12; }), await line());
  await open(); await tap('stage-start'); await open(); await tap('speed-slow'); await close(); const d1 = (await cur()).depth; await sleep(3000); const d2 = (await cur()).depth; check('1초에 1시간', d2 - d1 > 0.9 && d2 - d1 < 2.6, (d2 - d1).toFixed(2) + 'px / 3초');
  await open(); await tap('tour-play'); { let mx = 0, melted = false; const t = Date.now(); while (Date.now() - t < 26000 && !melted) { const s = await cur(); if (s) { mx = Math.max(mx, s.depth); melted = mx > 17 && s.depth < 1; } await sleep(100); } check('타임랩스: 내림 → 18px → 모두 녹음', mx > 17.8 && melted, mx.toFixed(1)); }
  await tap('sim-hide'); check('패널 숨기기: 안내가 사라진 뒤 아무것도 남지 않음', await until(() => !document.querySelector('[data-testid^="sim-"]'), 6000)); await p.screenshot({ path: `${OUT}/hidden.png` });
  for (let i = 0; i < 3; i++) { await p.touchscreen.tap(195, 20); await sleep(120); } check('위쪽을 세 번 누르면 패널이 돌아옴', await until(() => Boolean(document.querySelector('[data-testid="sim-open"]')), 3000));
  await open(); await tap('sim-tab-actual'); await tap('sim-now'); await sleep(500);
  check('지금 실제 상태 표시', /월 .*일/.test(await line()), await line());
  // 지역 설정 → 실제 예보 반영 (서산: 오늘도 눈)
  await p.evaluate(() => [...document.querySelectorAll('header button')].pop().click()); await until(() => Boolean(document.querySelector('[data-testid="region-toggle"]'))); await tap('region-toggle');
  await p.type('[data-testid="region-search"]', '서산시'); await until(() => document.querySelectorAll('[data-testid="region-results"] li button').length);
  await p.$eval('[data-testid="region-results"] li button', (e) => e.click());
  check('설정 화면에서 지역 선택', await until(() => document.querySelector('[data-testid="region-current"]')?.textContent.includes('서산')));
  await p.screenshot({ path: `${OUT}/region.png` }); await sleep(600);
  await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('책상 복귀')).click());
  check('고른 지역의 실제 예보로 눈이 내림', await until(() => window.__winterApp?.current.snowing), await line());
  // 상황별
  const end = async (c, sec) => { await pick(c); const t = Date.now(); let max = 0, back = 0, prev = null; while (Date.now() - t < sec * 1000) { const s = await cur(); if (s) { max = Math.max(max, s.depth); if (prev && prev.snowing && s.snowing && s.depth < prev.depth - 0.05) back++; prev = s; } await sleep(60); } return { max, back, last: prev }; };
  await pick('series'); await until(() => (window.__winterApp?.current.depth ?? 9) < 2); const q = await p.evaluate(probe, 10);
  check('1초 카운트다운이 도는 실제 홈에서 쌓이는 동안 깜빡임 없음', !q.lost && !q.blank && !q.swapped && q.changed > 50, JSON.stringify(q));
  let r = await end('both', 11); check('두 지역 모두 눈: 최대 18px, 내리는 중 줄어들지 않음', Math.abs(r.max - 18) < 0.1 && !r.back, `${r.max.toFixed(1)}px`);
  await p.screenshot({ path: `${OUT}/both.png` });
  r = await end('apart', 21); check('A 6일 · B 8일: 끊기지 않음', Math.abs(r.max - 18) < 0.1 && !r.back);
  r = await end('move-off', 13); check('지역 변경: 그 높이에서부터 녹음', r.max > 10 && r.max < 17 && !r.last.snowing && r.last.depth < 2, `${r.max.toFixed(1)} → ${r.last.depth.toFixed(1)}px`);
  // 높이 고정 · 융설 · 재접속
  await open(); await tap('sim-tab-fixed'); await p.$eval('[data-testid="fixed-depth"]', (e) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(e, '9'); e.dispatchEvent(new Event('input', { bubbles: true })); }); await close();
  check('높이 고정 9px', await until(() => Math.abs((window.__winterApp?.current.depth ?? 0) - 9) < 0.1)); await sleep(1500); await p.screenshot({ path: `${OUT}/fixed9.png` });
  await open(); await tap('sim-12h');
  check('12시간 뒤 다시 열기: 시작 화면부터 다시', await until(() => Boolean(document.querySelector('[data-winter-seal]')), 3000));
  check('12시간 뒤 높이로 이어짐', await until(() => !document.querySelector('[data-winter-seal]') && Math.abs((window.__winterApp?.current.depth ?? 0) - 15) < 0.1), JSON.stringify(await cur()));
  await open(); await tap('sim-tab-fixed'); await tap('fixed-melt-12'); await close(); check('융설 12시간', await until(() => { const s = window.__winterApp?.current; return s && !s.snowing && Math.abs(s.depth - 9.9) < 0.1; }), JSON.stringify(await cur()));
  await sleep(1800); await p.screenshot({ path: `${OUT}/melt12.png` });
  await open(); await tap('sim-tab-fixed'); await tap('fixed-melt-24'); await close(); check('모두 녹음: 장식 레이어 제거', await until(() => !document.querySelector('canvas[data-snow]'), 25000));
  await open(); await tap('sim-tab-actual'); await p.screenshot({ path: `${OUT}/panel.png` });
  check('외부로 나가는 요청 없음', !outside.length, outside[0]); check('빠진 파일 없음', !missing.length, missing.join()); check('오류 없음', !errors.length, errors.join(' | '));
} catch (e) { check('실행', false, String(e).slice(0, 300)); await p.screenshot({ path: `${OUT}/fail.png` }); } finally { await b.close(); srv.close(); }
console.log(`${n - bad}/${n} 통과`); process.exit(bad ? 1 : 0);
