/**
 * 겨울 기능 — 실제 앱 E2E (Firestore 에뮬레이터 + 가짜 기상청 서버. 운영 Firebase · 실제 기상청에 접속하지 않는다)
 *   WARMTH_DIST_DIR=.next-emu NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npx next build --webpack
 *   firebase emulators:exec --only firestore --project demo-warmth "node scripts/test-winter-app-e2e.mjs [작업 이름…]"
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import puppeteer from 'puppeteer-core';
const root = process.cwd();
const req = createRequire(path.join(root, 'package.json'));
const projectId = process.env.GCLOUD_PROJECT || 'demo-warmth';
if (!process.env.FIRESTORE_EMULATOR_HOST || !projectId.startsWith('demo-')) { console.error('에뮬레이터에서만 실행합니다.'); process.exit(1); }
const db = req('firebase-admin/firestore').getFirestore(req('firebase-admin/app').initializeApp({ projectId }, 'seed'));
const PORT = Number(process.env.E2E_PORT || 3230);
const BASE = `http://localhost:${PORT}/`;
const OUT = path.join(root, '.preview-shots/app-winter');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3600000, KST = 9 * HOUR;
const NOW = Date.now();
const dayStart = Math.floor((NOW + KST) / 86400000) * 86400000 - KST;
const key = (off) => new Date(dayStart + off * 86400000 + KST).toISOString().slice(0, 10);
const lines = [];
let bad = 0, n = 0;
const say = (s) => { lines.push(s); console.log(s); };
const check = (name, ok, d = "") => { n++; if (!ok) bad++; say(`${ok ? "✅" : "❌"} ${name}${d !== "" ? " — " + d : ""}`); };


// ── 가짜 기상청: 부산 해운대(99,75)만 내일 눈
const kmaLog = [];
const kma = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  const nx = u.searchParams.get('nx');
  kmaLog.push(`${u.pathname.slice(1)} ${u.searchParams.get('base_date')}${u.searchParams.get('base_time')} ${nx}`);
  const items = u.pathname.includes('Vilage')
    ? [0, 1, 2].flatMap((d) => Array.from({ length: 24 }, (_, h) => ({ category: 'PTY', fcstDate: key(d).replaceAll('-', ''), fcstTime: String(h).padStart(2, '0') + '00', fcstValue: nx === '99' && d === 1 && h === 9 ? '2' : '0' })))
    : [{ category: 'PTY', obsrValue: '0' }];
  r.writeHead(200, { 'content-type': 'application/json', 'x-ratelimit-remaining': '9000' });
  r.end(JSON.stringify({ response: { header: { resultCode: '00' }, body: { totalCount: items.length, items: { item: items } } } }));
}).listen(0);

// ── 방 · 기록
const A = 'user_a', B = 'user_b';
const seedRoom = async (room, grids, members = null) => {
  await db.doc(`rooms/${room}`).set({
    roomId: room, roomCode: room, status: 'MATCHED', currentTurn: A, members: [A, B],
    memberInfo: { [A]: { nickname: '하린', role: 'CREATOR' }, [B]: { nickname: '지우', role: 'PARTNER' } },
    roomSalt: 'e2e-room-salt-0000000001', latestDiaryId: 'd1', lastWrittenByUser: { [B]: new Date(NOW - HOUR).toISOString() }, createdAt: new Date(NOW - 30 * 86400000).toISOString(), matchedAt: new Date(NOW - 30 * 86400000).toISOString(),
  });
  await db.doc(`rooms/${room}/diaries/d1`).set({ diaryId: 'd1', authorId: B, authorName: '지우', recipientId: A, recipientName: '하린', title: '검수용 편지', content: '검수용 본문입니다.', waxColor: '#6B1724', photos: [], mission: { type: 'TEXT', prompt: '한 줄', isPassed: true }, createdAt: new Date(NOW - HOUR).toISOString(), isWaxBroken: false });
  if (grids) await db.doc(`winterRooms/${room}`).set({ members: members ?? { [A]: { code: '0', full: '검수 지역', grid: grids[0], at: 0 } }, history: [{ at: 0, grids }] });
};
/** 기상청을 부르지 않도록 이미 최신인 격자 */
const seedGrid = (id, days) => db.doc(`winterGrids/${id}`).set({ nx: +id.split('_')[0], ny: +id.split('_')[1], days, fBase: '2099010100', oBase: '2099010100' });
const known = (off) => ({ [key(off)]: { f: [{ at: dayStart + (off - 2) * 86400000, snow: true }] } });
const R = { snow: '600001', melt: '600002', clear: '600003', region: '600004', two: '600005', late: '600006' };
async function seed() {
  // 에뮬레이터 앱에는 로그인이 없어 실제 규칙으로는 방을 읽을 수 없다. 이 로컬 에뮬레이터에서만 규칙을 연다
  // (실제 firestore.rules 검증은 test-winter-server.mjs 와 기존 규칙 테스트가 담당)
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${projectId}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'security.rules', content: "rules_version = '2'; service cloud.firestore { match /databases/{d}/documents { match /{x=**} { allow read, write: if true; } } }" }] } }) });
  for (const c of ['winterGrids', 'winterRooms', 'winterMeta']) for (const d of (await db.collection(c).get()).docs) await d.ref.delete();
  await seedGrid('1_1', known(0));
  await seedGrid('1_2', known(-1));
  await seedGrid('1_3', {});
  await seedGrid('1_4', { [key(0)]: { f: [{ at: NOW - 2 * HOUR, snow: true }] } });
  const m = (grid, full) => ({ code: '0', full, grid, at: 0 });
  await seedRoom(R.snow, ['1_1']); await seedRoom(R.melt, ['1_2']); await seedRoom(R.clear, ['1_3']); await seedRoom(R.late, ['1_4']);
  await seedRoom(R.two, ['1_1', '1_3'], { [A]: m('1_3', '비밀지역A'), [B]: m('1_1', '비밀지역B') });
  await seedRoom(R.region, null);
}

const blocked = [];
let opened = 0;
async function open(browser, { room, uid = A, w = 390, h = 844, prep, setup, mobile = true, dpr = 2 }) {
  // 사람마다 다른 주소(*.localhost)로 저장소를 나눈다. 같은 브라우저라 그래픽 준비 결과는 공유된다
  const origin = `http://u${++opened}.localhost:${PORT}`;
  const ctx = browser.defaultBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? dpr : 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage,indexeddb,service_workers,cache_storage' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (/\[winter\]|\[Winter\]/.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    const u = r.url();
    if (/firestore\.googleapis|firebasestorage|identitytoolkit|securetoken|apis\.data\.go\.kr/i.test(u)) { blocked.push(u.slice(0, 90)); return r.abort(); }
    if (/generativelanguage|\/api\/(gemini|push)/i.test(u)) return r.abort();
    if (setup?.block?.test(u)) return r.abort();
    r.continue();
  });
  await page.evaluateOnNewDocument(({ uid, room, name, partner, role }) => {
    try { if (!localStorage.getItem('warmth_user_uid')) {
      for (const [k, v] of Object.entries({ warmth_user_uid: uid, warmth_active_room_code: room, warmth_active_user_name: name, warmth_active_partner_name: partner, warmth_active_user_role: role, warmth_onboarding_done: 'true' })) localStorage.setItem(k, v);
    } } catch {}
  }, { uid, room, name: uid === A ? '하린' : '지우', partner: uid === A ? '지우' : '하린', role: uid === A ? 'CREATOR' : 'PARTNER' });
  if (prep) await page.evaluateOnNewDocument(prep);
  if (setup?.before) await setup.before(page, ctx, origin);
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  return { page, ctx: { close: () => page.close() }, errors };
}
/** 사람마다 별도 창: 뒤쪽 탭은 백그라운드로 처리되어 눈이 멈춘다 */
async function newWindow(browser) {
  const c = await browser.target().createCDPSession();
  const { targetId } = await c.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  const t = await browser.waitForTarget((x) => x._targetId === targetId);
  return t.page();
}
const until = async (page, f, ms = 15000, ...a) => { const t = Date.now(); while (Date.now() - t < ms * 1.5) { if (await page.evaluate(f, ...a).catch(() => false)) return true; await sleep(100); } return false; };
/** 서버 데이터를 받아 카드 여섯 장이 모두 나온 뒤 */
const ready = (p) => until(p, () => document.querySelectorAll('[data-snow-card],[data-testid="daily-question-card"],[data-testid="gratitude-card"]').length >= 6);
const scene = (p, ms) => until(p, () => Boolean(window.__winterApp) && document.querySelectorAll('canvas[data-snow]').length > 0, ms);
const noSplash = (p) => until(p, () => !document.querySelector('[data-winter-seal]'));
const rects = (p) => p.evaluate(() => [...document.querySelectorAll('[data-snow-card],[data-testid="daily-question-card"],[data-testid="gratitude-card"]')].map((e) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join()).join('|'));
const offsets = (p) => p.evaluate(() => window.__winterApp.cards.map((c) => { const a = c.cv.getBoundingClientRect(), b = c.el.getBoundingClientRect(); return Math.round((Math.abs(a.top + c.field.top - b.top) + Math.abs(a.left + 1e-9 - b.left + (a.width - b.width) / 2)) * 10) / 10; }));
const tap = (p, sel) => p.$eval(sel, (e) => e.click());

/** 카드 눈 픽셀을 매 프레임 비교 */
const probe = (sec) => new Promise((done) => {
  const h = window.__winterApp;
  const cs = h.cards.slice(0, 3).map((c) => ({ cv: c.cv, ctx: c.ctx, prev: null, disp: null }));
  const r = { frames: 0, lost: 0, blank: 0, sank: 0, changed: 0, swapped: 0 };
  const t0 = performance.now();
  const f = () => {
    if (performance.now() - t0 > sec * 1000) { r.fps = Math.round(r.frames / sec); return done(r); }
    requestAnimationFrame(f);
    r.frames++;
    for (const k of cs) {
      const live = h.cards.find((c) => c.cv === k.cv);
      if (!live || !k.cv.isConnected) { r.swapped++; continue; }
      const d = k.ctx.getImageData(0, 0, Math.round(k.cv.width * 0.5), k.cv.height).data;
      let area = 0; const a = new Uint8Array(d.length / 4);
      for (let i = 0; i < a.length; i++) { a[i] = d[i * 4 + 3]; if (a[i] > 200) area++; }
      if (k.prev) { let ch = 0; for (let i = 0; i < a.length; i++) { if (a[i] !== k.prev[i]) ch++; if (k.prev[i] > 200 && a[i] < 100) r.lost++; } if (ch) r.changed++; if (k.area > 300 && area < k.area / 2) r.blank++; }
      k.prev = a; k.area = area;
      const s = live.field.disp; if (k.disp) for (let i = 0; i < s.length; i++) if (s[i] < k.disp[i] - 1e-4) r.sank++;
      k.disp = s.slice();
    }
  };
  requestAnimationFrame(f);
});

const jobs = {
  /** NEXT_PUBLIC_WINTER_ENABLED=false 로 만든 빌드 전용 (E2E_DIST_DIR=.next-off) */
  async off(b) {
    const { page, errors } = await open(b, { room: R.snow });
    const calls = []; page.on('request', (r) => { if (r.url().includes('/api/winter')) calls.push(r.url()); });
    await noSplash(page); await ready(page); await sleep(6000);
    check('끄기: 시작 화면 · 홈에 겨울 장식 없음', await page.evaluate(() => !document.querySelector('canvas[data-snow],[data-winter-poster]') && !document.documentElement.dataset.winter));
    check('끄기: 홈 카드 그대로', await page.evaluate(() => document.querySelectorAll('[data-snow-card]').length >= 4));
    await page.evaluate(() => [...document.querySelectorAll('header button')].pop().click()); await sleep(1500);
    check('끄기: 설정에 지역 항목 없음', await page.evaluate(() => !document.querySelector('[data-testid="weather-region"]')));
    const s = await fetch(`${BASE}api/winter/state/`, { method: 'POST', body: '{}' }); const c = await fetch(`${BASE}api/winter/cron/`, { headers: { authorization: 'Bearer e2e-secret' } });
    check('끄기: 날씨 호출 없음', !calls.length && s.status === 404 && (await c.text()).includes('skipped'), `${s.status}`);
    check('끄기: 오류 없음', !errors.length, errors.join());
  },
  async home(b) {
    const { page, errors } = await open(b, { room: R.snow, dpr: 3 });
    check('홈 진입 후 눈 장면 생성', await scene(page));
    await noSplash(page); await ready(page); await sleep(1500);
    const ids = await page.evaluate(() => window.__winterApp.cards.map((c) => c.id).join());
    check('적설 카드', ids === 'days,diary,question,gratitude,prompt,archive', ids);
    check('눈과 카드 위치 일치', (await offsets(page)).every((v) => v <= 0.5), (await offsets(page)).join());
    await page.screenshot({ path: `${OUT}/home-snow.png` });
    check('장식 레이어는 터치를 막지 않음', await page.evaluate(() => [...document.querySelectorAll('canvas')].every((c) => getComputedStyle(c).pointerEvents === 'none')));
    const clear = await open(b, { room: R.clear });
    await noSplash(clear.page); await ready(clear.page); await sleep(4500);
    check('눈 없는 날: 장식 레이어 없음', await clear.page.evaluate(() => !document.querySelector('canvas[data-snow]')));
    const [x, y] = [await rects(page), await rects(clear.page)];
    check('카드 위치·크기가 눈 없는 화면과 같음', x === y && x.length > 20);
    check('홈 오류 없음', !errors.length && !clear.errors.length, [...errors, ...clear.errors].join(' | ').slice(0, 300));
  },
  async motion(b) {
    const { page, errors } = await open(b, { room: R.snow });
    await scene(page); await noSplash(page); await sleep(1500);
    // 카운트다운(1초) · Firestore 갱신 · 재렌더링 중 연속 프레임
    const writes = (async () => { for (let i = 0; i < 12; i++) { await sleep(450); await db.doc(`rooms/${R.snow}`).update({ [`memberInfo.${B}.lastActiveAt`]: new Date().toISOString(), updatedAt: new Date().toISOString() }); } })();
    const q = await page.evaluate(probe, 6); await writes;
    check('눈이 내리는 상태에서 측정', await page.evaluate(() => window.__winterApp.current.snowing && window.__winterApp.current.depth > 9));
    check('실시간 갱신 중 깜빡임 없음', !q.lost && !q.blank && !q.sank && !q.swapped, JSON.stringify(q));
    // 빠른 스크롤
    const sc = await page.evaluate(async () => { const m = document.querySelector('main'); let w = 0; for (let i = 0; i < 40; i++) { m.scrollTop = (i % 2 ? 1 : 0.1) * m.scrollHeight * Math.random(); await new Promise((r) => requestAnimationFrame(r)); for (const c of window.__winterApp.cards) w = Math.max(w, Math.abs(c.cv.getBoundingClientRect().top + c.field.top - c.el.getBoundingClientRect().top)); } m.scrollTop = 0; return w; });
    check('빠른 스크롤 중 어긋남 없음', sc <= 0.5, sc.toFixed(2) + 'px');
    // 화면 회전
    await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }); await sleep(900);
    const land = await offsets(page);
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }); await sleep(900);
    check('화면 회전 후 위치 일치', [...land, ...(await offsets(page))].every((v) => v <= 0.5), land.join());
    // 모달이 눈보다 위에 있는지
    await page.evaluate(() => [...document.querySelectorAll('[data-snow-card="days"] button')].pop()?.click()); await sleep(700);
    const top = await page.evaluate(() => { const m = [...document.querySelectorAll('.fixed.inset-0')].pop(); const air = [...document.querySelectorAll('canvas')].pop(); if (!m) return null; let z = 0; for (let e = m; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).zIndex !== 'auto') z = Number(getComputedStyle(e).zIndex); let ctx = ''; for (let e = m.parentElement; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.transform !== 'none' || s.opacity !== '1' || s.willChange.includes('transform')) ctx += e.tagName + '.' + String(e.className).slice(0, 20) + ' '; } return { z, air: Number(getComputedStyle(air).zIndex), ctx }; });
    check('기념일 모달이 눈보다 위에 표시', top && top.z > top.air && !top.ctx, JSON.stringify(top));
    await page.screenshot({ path: `${OUT}/home-modal.png` });
    check('움직임 오류 없음', !errors.length, errors.join(' | ').slice(0, 300));
  },
  async couple(b) {
    const [a, c] = await Promise.all([open(b, { room: R.two }), open(b, { room: R.two, uid: B, w: 430, h: 932 })]);
    await Promise.all([scene(a.page), scene(c.page)]); await sleep(3200);
    const d = async (p) => p.evaluate(() => window.__winterApp.source());
    const [x, y] = await Promise.all([d(a.page), d(c.page)]);
    check('한 지역만 눈: 두 사람 모두 강설 · 같은 적설량', x.snowing && y.snowing && Math.abs(x.depth - y.depth) < 0.005, `${x.depth.toFixed(3)} / ${y.depth.toFixed(3)}`);
    const shape = (p) => p.evaluate(() => { const f = window.__winterApp.cards.find((q) => q.id === 'days').field; return Array.from({ length: 20 }, (_, i) => f.T[f.col((i + 0.5) * f.o.width / 20)].toFixed(2)).join(); });
    await c.page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }); await sleep(900);
    check('카드별 적설 형태가 같음', (await shape(a.page)) === (await shape(c.page)));
    let same = true;
    for (let i = 0; i < 3; i++) { await a.page.reload({ waitUntil: 'domcontentloaded' }); same = (await scene(a.page)) && same; const z = await d(a.page); const w = await d(c.page); same = same && Math.abs(z.depth - w.depth) < 0.01; }
    check('반복 새로고침해도 적설량이 늘지 않음', same);
    // 응답에 상대 지역이 없는지
    const api = (p, body, member) => p.evaluate(async (path, body, member) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(member ? { 'x-warmth-test-member': member } : {}) }, body: JSON.stringify(body) }); return [r.status, await r.text()]; }, p.url, body, member);
    const call = (url, body, member) => api({ url, evaluate: a.page.evaluate.bind(a.page) }, body, member);
    const st = await call('/api/winter/state/', { room: R.two }, A);
    const rg = await call('/api/winter/region/', { room: R.two, action: 'get' }, A);
    check('강설 응답에 지역·격자 없음', st[0] === 200 && !/비밀|1_1|1_3|grid/.test(st[1]), st[1].slice(0, 90));
    check('지역 응답은 내 것만', rg[0] === 200 && rg[1].includes('비밀지역A') && !rg[1].includes('비밀지역B'), rg[1]);
    const no = await call('/api/winter/state/', { room: R.two });
    const other = await call('/api/winter/region/', { room: R.two, action: 'set', code: '1114052000', member: B }, 'stranger');
    check('로그인 없음 401 · 다른 사람 403', no[0] === 401 && other[0] === 403, `${no[0]} / ${other[0]}`);
    const grid = await call('/api/winter/region/', { room: R.two, action: 'set', code: '99_75' }, A);
    check('목록에 없는 지역 코드는 거절', grid[0] === 400);
    const after = (await db.doc(`winterRooms/${R.two}`).get()).data();
    check('상대 지역은 바뀌지 않음', after.members[B].full === '비밀지역B');
    check('두 사람 오류 없음', !a.errors.length && !c.errors.length, [...a.errors, ...c.errors].join(' | ').slice(0, 300));
  },
  async nav(b) {
    const { page, errors } = await open(b, { room: R.melt });
    check('융설 중인 홈', await scene(page)); await noSplash(page); await sleep(2500);
    const s = await page.evaluate(() => window.__winterApp.current);
    check('융설 상태: 눈은 내리지 않음', !s.snowing && s.depth > 0 && s.remain < 1, JSON.stringify(s));
    await page.screenshot({ path: `${OUT}/home-melt.png` });
    await tap(page, '[title="설정"], [aria-label="설정"]').catch(() => page.evaluate(() => [...document.querySelectorAll('header button')].pop().click())); await sleep(900);
    check('설정 화면에는 눈이 없음', await page.evaluate(() => !document.querySelector('canvas[data-snow]') && Boolean(document.querySelector('[data-testid="weather-region"]'))));
    await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('책상 복귀')).click());
    check('홈 복귀 후 다시 표시', await until(page, () => document.querySelectorAll('canvas[data-snow]').length > 0, 5000));
    for (let i = 0; i < 5; i++) { await page.evaluate(() => [...document.querySelectorAll('header button')].pop().click()); await sleep(350); await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('책상 복귀'))?.click()); await sleep(350); }
    await sleep(2500);
    const left = await page.evaluate(() => { const k = [...document.querySelectorAll('canvas[data-snow]')].map((c) => c.dataset.snow); return [k.length, new Set(k).size]; });
    check('화면을 빠르게 오가도 레이어가 겹치지 않음', left[0] === left[1] && left[0] > 3, left.join('/'));
    // 백그라운드
    const bg = await page.evaluate(async () => { const h = window.__winterApp; Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); const c = h.clock; await new Promise((r) => setTimeout(r, 600)); const stopped = h.clock === c; delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); await new Promise((r) => setTimeout(r, 400)); return [stopped, h.clock > c]; });
    check('백그라운드에서 멈추고 복귀하면 다시 움직임', bg[0] && bg[1], bg.join());
    check('화면 전환 오류 없음', !errors.length, errors.join(' | ').slice(0, 300));
  },
  async region(b) {
    const geo = (lat, lon, ok) => ({ before: async (page, ctx, origin) => { if (ok) await ctx.overridePermissions(origin, ['geolocation']); else { const c = await page.createCDPSession(); await c.send('Browser.setPermission', { permission: { name: 'geolocation' }, setting: 'denied', origin }).catch(() => {}); } await page.setGeolocation({ latitude: lat, longitude: lon }); } });
    const a = await open(b, { room: R.region, setup: geo(35.1598, 129.1603, true) });
    const sent = [];
    a.page.on('request', (r) => { if (r.url().includes('/api/winter/region')) sent.push(r.postData() || ''); });
    await noSplash(a.page);
    const geoAsked = await a.page.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.includes('regions')));
    await a.page.evaluate(() => [...document.querySelectorAll('header button')].pop().click());
    await until(a.page, () => document.querySelector('[data-testid="region-current"]')?.textContent.includes('아직'));
    check('미설정 상태 표시', await a.page.$eval('[data-testid="region-current"]', (e) => e.textContent.includes('아직 정하지')));
    check('처음에는 위치·지역 목록을 부르지 않음', !geoAsked);
    await tap(a.page, '[data-testid="region-toggle"]'); await sleep(300);
    await a.page.type('[data-testid="region-search"]', '대흥동');
    await until(a.page, () => document.querySelectorAll('[data-testid="region-results"] li').length > 1);
    const list = await a.page.$$eval('[data-testid="region-results"] li', (e) => e.map((x) => x.textContent));
    check('같은 이름은 전체 행정구역으로 구분', list.includes('서울특별시 마포구 대흥동') && list.includes('대전광역시 중구 대흥동'), list.join(' / '));
    await a.page.$eval('[data-testid="weather-region"]', (e) => e.scrollIntoView({ block: 'center' })); await sleep(300);
    await a.page.screenshot({ path: `${OUT}/region-search.png` });
    await a.page.$eval('[data-testid="region-search"]', (e) => { e.focus(); e.select(); }); await a.page.type('[data-testid="region-search"]', '뉴욕');
    check('검색 결과 없음 안내', await until(a.page, () => Boolean(document.querySelector('[data-testid="region-empty"]'))));
    await tap(a.page, '[data-testid="region-gps"]');
    check('현재 위치로 설정', await until(a.page, () => document.querySelector('[data-testid="region-current"]').textContent.includes('해운대구')), await a.page.$eval('[data-testid="region-current"]', (e) => e.textContent));
    check('GPS 좌표를 서버로 보내지 않음', sent.some((x) => x.includes('"set"')) && sent.every((x) => !/35\.15|129\.16|lat|lon/.test(x)), sent.find((x) => x.includes('"set"')));
    const doc = JSON.stringify((await db.doc(`winterRooms/${R.region}`).get()).data());
    check('저장된 정보에 좌표 없음', !/35\.1|129\.1|lat/.test(doc));
    await a.page.screenshot({ path: `${OUT}/region-set.png` });
    const grid = await (async () => { for (let i = 0; i < 40; i++) { const g = (await db.doc('winterGrids/99_75').get()).data(); if (g?.fBase) return g; await sleep(200); } })();
    check('새 지역의 예보를 바로 받아 옴', grid?.days?.[key(1)]?.f?.[0]?.snow === true, kmaLog.filter((x) => x.endsWith(' 99')).join(' | '));
    await sleep(5500);
    await a.page.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('책상 복귀')).click());
    check('지역을 바꾸면 홈에 눈이 시작됨 (내일 비/눈)', await until(a.page, () => window.__winterApp?.current.snowing, 12000));
    const c = await open(b, { room: R.region, uid: B, setup: geo(35.1598, 129.1603, false) });
    check('상대방의 온기에도 눈이 내림', await until(c.page, () => window.__winterApp?.current.snowing, 15000));
    await c.page.evaluate(() => [...document.querySelectorAll('header button')].pop().click()); await sleep(900);
    await until(c.page, () => !document.querySelector('[data-testid="region-current"]')?.textContent.includes('불러오는'));
    check('상대방 설정 화면에 내 지역이 보이지 않음', !(await c.page.evaluate(() => document.body.innerText)).includes('해운대'));
    await tap(c.page, '[data-testid="region-toggle"]'); await sleep(200); await tap(c.page, '[data-testid="region-gps"]');
    check('위치 권한 거부 안내 · 검색은 계속 가능', await until(c.page, () => /권한이 꺼져|찾지 못했/.test(document.querySelector('[data-testid="region-note"]')?.textContent ?? '')), await c.page.$eval('[data-testid="region-note"]', (e) => e.textContent).catch(() => ''));
    await c.page.evaluate(() => { navigator.geolocation.getCurrentPosition = (_ok, no) => no({ code: 3 }); }); await tap(c.page, '[data-testid="region-gps"]');
    check('위치 조회 실패 안내', await until(c.page, () => /찾지 못했/.test(document.querySelector('[data-testid="region-note"]')?.textContent ?? '')));
    await a.page.evaluate(() => [...document.querySelectorAll('header button')].pop().click()); await until(a.page, () => document.querySelector('[data-testid="region-current"]')?.textContent.includes('해운대'));
    await tap(a.page, '[data-testid="region-toggle"]'); await sleep(200); await tap(a.page, '[data-testid="region-reset"]');
    check('지역 초기화', await until(a.page, () => document.querySelector('[data-testid="region-current"]').textContent.includes('아직')));
    const h = (await db.doc(`winterRooms/${R.region}`).get()).data();
    check('초기화하면 기본 지역, 변경 이력은 유지', h.history.at(-1).grids.join() === '60_127' && h.history.length === 3, JSON.stringify(h.history.map((x) => x.grids)));
    check('지역 설정 오류 없음', !a.errors.length && !c.errors.length, [...a.errors, ...c.errors].join(' | ').slice(0, 300));
  },
  async failure(b) {
    const { page, errors } = await open(b, { room: R.snow, setup: { block: /\/api\/winter\// } });
    check('날씨 서버 차단: 홈 정상 진입', await until(page, () => !document.querySelector('[data-winter-seal]') && Boolean(document.querySelector('[data-snow-card="diary"]')), 8000));
    await page.evaluate(() => [...document.querySelectorAll('header button')].pop().click());
    check('날씨 서버 차단: 설정 정상', await until(page, () => document.body.innerText.includes('내 날씨 지역') && !document.body.innerText.includes('불러오는'), 8000));
    check('날씨 서버 차단: 오류 문구·토스트 없음', !/오류|실패/.test(await page.evaluate(() => document.body.innerText)) && !errors.length, errors.join(' | ').slice(0, 200));
    const gl = await open(b, { room: R.snow, prep: () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; } });
    check('WebGL 없는 기기: 눈은 쌓이고 앱 정상', await scene(gl.page));
    const c = await fetch(`${BASE}api/winter/cron/`); const d = await fetch(`${BASE}api/winter/cron/`, { headers: { authorization: 'Bearer e2e-secret' } });
    check('예약 작업: 인증 없음 401 · 인증 200', c.status === 401 && d.status === 200, `${c.status} / ${d.status} ${await d.text()}`);
    const still = await open(b, { room: R.snow, setup: { before: (p) => p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]) } });
    check('동작 줄이기: 장면 생성', await scene(still.page, 25000)); await sleep(1500);
    const f = await still.page.evaluate(() => { const h = window.__winterApp; return [h.snow.free.length + h.snow.fall.length, h.cards[0].painter.empty]; });
    check('동작 줄이기: 눈송이 없이 쌓인 눈만', f[0] === 0 && !f[1], f.join());
  },
  async reopen(b) {
    const { page } = await open(b, { room: R.late, prep: () => { if (!localStorage.getItem('warmth_winter_seen_v2_600006')) localStorage.setItem('warmth_winter_seen_v2_600006', JSON.stringify({ depth: 0.6, remain: 1, peak: 0.6 })); const s = JSON.stringify; window.__log = []; const id = setInterval(() => { const h = window.__winterApp; if (h) { window.__log.push([performance.now(), h.current.depth]); if (window.__log.length > 120) clearInterval(id); } }, 50); void s; } });
    await scene(page); await sleep(5000);
    const log = await page.evaluate(() => window.__log);
    const end = log.at(-1)[1]; const first = log[0][1]; const t = log.find((x) => x[1] > end - 0.02)[0] - log[0][0];
    check('재접속: 마지막으로 본 높이에서 지금까지 1.5~2.5초', first < 1.2 && end > 2.9 && t > 1000 && t < 2700 && log.every((x, i) => !i || x[1] >= log[i - 1][1] - 1e-6), `${first.toFixed(2)} → ${end.toFixed(2)}px, ${Math.round(t)}ms`);
    await page.reload({ waitUntil: 'domcontentloaded' }); await scene(page); await sleep(900);
    const again = await page.evaluate(() => window.__log.map((x) => x[1]));
    check('바로 다시 열면 연출 생략', Math.max(...again) - Math.min(...again) < 0.3, `${Math.min(...again).toFixed(2)}~${Math.max(...again).toFixed(2)}`);
    const m = await open(b, { room: R.melt, prep: () => localStorage.setItem('warmth_winter_seen_v2_600002', JSON.stringify({ depth: 1, remain: 1, peak: 1 })) });
    await scene(m.page); await sleep(600);
    const s = await m.page.evaluate(() => [window.__winterApp.current.snowing, window.__winterApp.current.depth, window.__winterApp.source().depth]);
    check('융설 중에는 쌓이는 연출을 하지 않음', !s[0] && Math.abs(s[1] - s[2]) < 0.1, s.join());
  },
  async splash(b) {
    const { page, errors } = await open(b, { room: R.snow, prep: () => {
      window.__sp = { poster: 0, ready: 0, hit: 0, end: 0, t: 0 };
      const f = () => { const q = window.__sp, now = performance.now(); const p = document.querySelector('[data-winter-poster]'); if (!q.poster && p && getComputedStyle(p).display === 'block') q.poster = now; const s = window.__winterSplash; if (s && !q.ready) q.ready = now; if (s && !q.hit && s.scene.t >= 0.78) q.hit = now; const seal = document.querySelector('[data-winter-seal]'); if (q.ready && !q.end && (!seal || Number(getComputedStyle(seal.closest('.fixed')).opacity) < 0.98)) { q.end = now; q.t = s.scene.t; } requestAnimationFrame(f); };
      requestAnimationFrame(f);
    } });
    await noSplash(page); await sleep(300);
    const s = await page.evaluate(() => ({ ...window.__sp, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime }));
    check('첫 화면부터 눈 쌓인 인장 표시', s.poster > 0 && s.poster - s.fcp < 120, `첫 페인트 ${Math.round(s.fcp)}ms, 장식 ${Math.round(s.poster)}ms`);
    check('사라지기 전에 머리 위로 톡 장면까지 보임', s.hit > 0 && s.hit < s.end, `준비 ${Math.round(s.ready)} · 톡 ${Math.round(s.hit)} · 사라짐 시작 ${Math.round(s.end)}ms (장면 ${s.t.toFixed(2)}초)`);
    const t = await open(b, { room: R.snow, prep: () => { const D = Date; const off = D.UTC(2027, 6, 10) - D.now(); window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; } });
    const summer = await t.page.evaluate(() => [document.documentElement.dataset.winter ?? '', getComputedStyle(document.querySelector('[data-winter-poster]') ?? document.body).display]);
    check('7월에는 겨울 스플래시 없음', summer[0] === '' && summer[1] !== 'block' || summer[1] === 'flex', summer.join());
    check('스플래시 오류 없음', !errors.length, errors.join(' | ').slice(0, 200));
  },
  async recap(b) {
    // 월말 카드: 기기 날짜를 1월 31일로 (서버 시계와의 차이는 자동 보정되어야 한다)
    const { page, errors } = await open(b, { room: R.snow, prep: () => { const D = Date; const off = D.UTC(2027, 0, 31, 3) - D.now(); window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; } });
    check('월말 결산 카드에도 적설', await until(page, () => window.__winterApp?.cards.some((c) => c.id === 'recap'), 15000));
    await noSplash(page); await sleep(1200);
    check('기기 시계가 틀려도 같은 적설 상태', await page.evaluate(() => window.__winterApp.current.snowing && window.__winterApp.current.depth > 8));
    await page.screenshot({ path: `${OUT}/home-recap.png` });
    const r = await page.evaluate(async () => {
      const h = window.__winterApp; const before = new Map(h.cards.map((c) => [c.id, c.cv]));
      const el = document.querySelector('[data-snow-card="recap"]'); const next = el.nextSibling, parent = el.parentElement;
      el.remove(); await new Promise((q) => setTimeout(q, 500)); const gone = h.cards.map((c) => c.id); const kept = h.cards.every((c) => before.get(c.id) === c.cv);
      const ok = h.cards.every((c) => Math.abs(c.cv.getBoundingClientRect().top + c.field.top - c.el.getBoundingClientRect().top) < 0.6);
      parent.insertBefore(el, next); await new Promise((q) => setTimeout(q, 500)); return { gone: gone.join(), kept, ok, back: h.cards.some((c) => c.id === 'recap') && h.cards.filter((c) => c.id !== 'recap').every((c) => before.get(c.id) === c.cv) };
    });
    check('조건부 카드가 사라지고 나타나도 다른 카드의 눈 유지', !r.gone.includes('recap') && r.kept && r.ok && r.back, JSON.stringify(r));
    check('월말 화면 오류 없음', !errors.length, errors.join(' | ').slice(0, 200));
  },
  async sizes(b) {
    for (const [w, h] of [[375, 812], [390, 844], [393, 852], [430, 932]]) {
      const { page, errors, ctx } = await open(b, { room: R.snow, w, h, dpr: 3 });
      const ok = await scene(page); await noSplash(page); await sleep(2200);
      const o = await page.evaluate(() => { const h = window.__winterApp; const f = h.fig.getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, main: document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth, men: f.top >= m.top - 1, fps: Math.round(h.fps) }; });
      check(`${w}×${h} 위치 일치 · 넘침 없음 · 눈사람이 잘리지 않음`, ok && o.over <= 0 && o.main <= 0 && o.men && (await offsets(page)).every((v) => v <= 0.5) && !errors.length, JSON.stringify(o) + errors.join());
      await page.screenshot({ path: `${OUT}/size-${w}.png` });
      await ctx.close();
    }
  },
};

const server = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', String(PORT)], {
  cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, WARMTH_DIST_DIR: process.env.E2E_DIST_DIR || '.next-emu', GCLOUD_PROJECT: projectId, KMA_SERVICE_KEY: 'e2e-key-not-real', WARMTH_KMA_TEST_URL: `http://127.0.0.1:${kma.address().port}`, CRON_SECRET: 'e2e-secret' },
});
let slog = '';
server.stdout.on('data', (d) => (slog += d)); server.stderr.on('data', (d) => (slog += d));
let browser;
try {
  if (!process.env.E2E_NO_SEED) await seed();
  for (let i = 0; i < 80; i++) { if (await fetch(BASE).then((r) => r.ok, () => false)) break; await sleep(300); }
  await fetch(`${BASE}api/winter/state/`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-warmth-test-member': A }, body: JSON.stringify({ room: R.clear }) }).catch(() => {});
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: path.join(root, `.preview-shots/chrome-${PORT}`), args: ['--no-sandbox', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(jobs).filter((k) => k !== 'off');
  // 시간을 재는 작업은 단독으로, 나머지는 두 개씩
  const solo = want.filter((w) => ['splash', 'motion', 'reopen'].includes(w)), rest = want.filter((w) => !solo.includes(w));
  const run = async (w) => {
    const mine = [];
    try { await jobs[w]({ newPage: null, defaultBrowserContext: () => ({ newPage: async () => { const p = await newWindow(browser); mine.push(p); return p; }, overridePermissions: (...a) => browser.defaultBrowserContext().overridePermissions(...a) }) }); } catch (e) { check(`${w} 실행`, false, String(e).slice(0, 300)); }
    await Promise.all(mine.map((p) => p.close().catch(() => {})));
  };
  for (const w of solo) await run(w);
  await Promise.all([0, 1].map(async () => { for (let w; (w = rest.shift()); ) await run(w); }));
  check('운영 Firebase · 실제 기상청 요청 없음', blocked.length === 0, blocked[0] ?? '');
  check('서버 로그에 키 없음', !slog.includes('e2e-key-not-real'));
} finally {
  await browser?.close(); server.kill(); kma.close();
}
console.log(`\n${n - bad}/${n} 통과`);
if (bad) console.log(slog.slice(-1200));
process.exit(bad ? 1 : 0);
