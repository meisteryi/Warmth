/**
 * [프리뷰 전용] 기억구슬 — 브라우저 동작 · 성능 검증 (가상 커플 데이터, Firebase 요청 0건 확인)
 *
 * 사용법:
 *   PREVIEW_URL=http://localhost:3022/preview/memory-orbs/ node scripts/test-memory-orbs-preview.mjs
 *   CPU_THROTTLE=4 (기본 4: 모바일 근사)
 */
import puppeteer from 'puppeteer-core';
import os from 'os';

const PREVIEW = process.env.PREVIEW_URL || 'http://localhost:3022/preview/memory-orbs/';
const THROTTLE = Number(process.env.CPU_THROTTLE || 4);
const CHROME = process.env.CHROME_PATH || (os.platform() === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IPHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

const results = [];
const metrics = {};
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const forbidden = [];
/** 페이지별 사진 요청 (병 속 썸네일 · 선택 원본) */
const photoReqs = new WeakMap();
const errors = [];

async function open(query) {
  const page = await browser.newPage();
  await page.setViewport(IPHONE);
  photoReqs.set(page, []);
  page.on('request', (req) => {
    if (/\.(jpe?g|png|webp)(\?|$)/i.test(req.url()) && req.resourceType() === 'image') photoReqs.get(page).push(req.url());
    if (/firebase|firestore|identitytoolkit|securetoken|firebasestorage|(?<!fonts\.)googleapis\.com/i.test(req.url())) forbidden.push(req.url());
  });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await page.createCDPSession();
  if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  const t0 = Date.now();
  await page.goto(PREVIEW + query, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__orbJar?.debug?.perf.firstFrameMs != null, { timeout: 60000 });
  const navToFirstFrame = Date.now() - t0;
  return { page, navToFirstFrame };
}

const J = (page, fn, ...a) => page.evaluate(fn, ...a);
const phase = (page) => J(page, () => window.__orbJar.ctrl.phase);
const waitIdle = (page, ms = 8000) => page.waitForFunction(() => window.__orbJar.ctrl.phase === 'idle', { timeout: ms });

// 1) 첫 진입 · 재진입
{
  const { page, navToFirstFrame } = await open('?tab=jar&scenario=thirty&ui=0&birth=0');
  const first = await J(page, () => window.__orbJar.debug.perf.firstFrameMs);
  metrics.firstLoadNavMs = navToFirstFrame;
  metrics.firstFrameAfterMountMs = Math.round(first);
  check('첫 진입: 탐색 → 첫 프레임', navToFirstFrame < 4000, `${navToFirstFrame}ms (CPU ${THROTTLE}x 감속) · 마운트 → 첫 프레임 ${Math.round(first)}ms`);

  // 재진입: 같은 시나리오 다시 마운트 (셰이더 · 노이즈 텍스처 캐시)
  await page.evaluate(() => document.querySelector('[data-testid="panel-tests"]')?.click());
  await sleep(300);
  await page.evaluate(() => document.querySelector('[data-testid="test-remount"]')?.click());
  await page.waitForFunction(() => window.__orbJar?.debug?.perf.firstFrameMs != null && window.__orbJar.ctrl.records.length === 30, { timeout: 30000 });
  await sleep(200);
  const re = await J(page, () => window.__orbJar.debug.perf.firstFrameMs);
  metrics.reentryFirstFrameMs = Math.round(re);
  check('재진입: 마운트 → 첫 프레임', re < 1500, `${Math.round(re)}ms`);

  // 2) 선택 반응: select 호출 → 다음 프레임에서 들림 시작까지
  const idx = await J(page, () => window.__orbJar.ctrl.records.findIndex((r) => r.photoUrl && !r.sealed));
  const resp = await J(
    page,
    (i) =>
      new Promise((res) => {
        const c = window.__orbJar.ctrl;
        const t = performance.now();
        c.select(i);
        requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now() - t)));
      }),
    idx
  );
  metrics.selectResponseMs = Math.round(resp);
  check('선택 반응 (다음 프레임까지)', resp < 100, `${Math.round(resp)}ms`);
  await page.waitForSelector('[data-testid="orb-memory-card"][role="dialog"]', { timeout: 6000 });
  await page.waitForFunction(() => window.__orbJar.ctrl.phase === 'open', { timeout: 8000 });
  const ready = await J(page, () => window.__orbJar.ctrl.stats().selectReadyMs);
  metrics.selectReadyMs = ready != null ? Math.round(ready) : null;
  check('꺼낸 구슬 + 카드 완성', true, `선택 → 들림 시작 프레임 ${metrics.selectReadyMs}ms`);
  const photoTex = await J(page, () => window.__orbJar.ctrl.stats().photoTextures);
  check('사진은 선택한 기억만 로드', photoTex <= 1, `사진 텍스처 ${photoTex}장`);
  const cardVisible = await J(page, () => getComputedStyle(document.querySelector('[data-testid="orb-memory-card"]')).visibility === 'visible');
  check('카드 표시', cardVisible);

  // 닫기 → 원래 자리 복귀
  const before = await J(page, (i) => {
    const b = window.__orbJar.ctrl.physics.bodies[i];
    return [b.x, b.y, b.z];
  }, idx);
  await page.click('[data-testid="orb-close"]');
  await waitIdle(page);
  const after = await J(page, (i) => {
    const b = window.__orbJar.ctrl.physics.bodies[i];
    return [b.x, b.y, b.z, b.frozen];
  }, idx);
  check('닫으면 원래 자리로 (물리 위치 불변)', Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]) < 1e-6 && after[3] === false);

  // 3) 연타 · 도중 닫기 · 꺼내기 중 흔들기
  await J(page, () => {
    for (let k = 0; k < 8; k++) window.__orbJar.ctrl.select(k);
  });
  const sel = await J(page, () => window.__orbJar.ctrl.selectedRecord?.id ?? null);
  const firstId = await J(page, () => window.__orbJar.ctrl.records[0].id);
  check('연속 탭: 첫 번째 하나만 꺼냄', sel === firstId);
  await sleep(250);
  await J(page, () => window.__orbJar.ctrl.close());
  await waitIdle(page);
  check('들리는 도중 닫기 → 정상 복귀', (await phase(page)) === 'idle');
  for (let k = 0; k < 5; k++) {
    await J(page, (k) => {
      window.__orbJar.ctrl.select(k + 3);
      setTimeout(() => window.__orbJar.ctrl.close(), 60 + k * 90);
    }, k);
    await sleep(80 + k * 90);
  }
  await waitIdle(page);
  const frozenLeft = await J(page, () => window.__orbJar.ctrl.physics.bodies.filter((b) => b.frozen).length);
  check('열고 닫기 반복 후 상태 정상', frozenLeft === 0, `frozen ${frozenLeft}`);
  const okShake = await J(page, () => {
    window.__orbJar.ctrl.select(2);
    return window.__orbJar.shake();
  });
  check('꺼낸 상태에서는 흔들기 무시', okShake === false);
  await J(page, () => window.__orbJar.ctrl.close());
  await waitIdle(page);

  // 4) 기억 하나 꺼내보기 — 봉인 제외
  await page.close();
}

{
  const { page } = await open('?tab=jar&scenario=mixed&ui=0&birth=0');
  const sealedIds = await J(page, () => window.__orbJar.ctrl.records.filter((r) => r.sealed).map((r) => r.id));
  let pickedSealed = false;
  for (let k = 0; k < 6; k++) {
    await J(page, () => window.__orbJar.debug.pickRandom());
    await page.waitForFunction(() => window.__orbJar.ctrl.phase !== 'idle', { timeout: 3000 });
    const id = await J(page, () => window.__orbJar.ctrl.selectedRecord?.id);
    if (sealedIds.includes(id)) pickedSealed = true;
    await J(page, () => window.__orbJar.ctrl.close());
    await waitIdle(page);
  }
  check('기억 하나 꺼내보기: 봉인 편지 제외 (6회)', !pickedSealed && sealedIds.length > 0);

  // 봉인 편지 선택 시 DOM · 접근성 트리에 제목 · 사진 없음
  const texBefore = await J(page, () => window.__orbJar.ctrl.stats().photoTextures);
  const si = await J(page, () => window.__orbJar.ctrl.records.findIndex((r) => r.sealed));
  await J(page, (i) => window.__orbJar.ctrl.select(i), si);
  await page.waitForSelector('[data-testid="orb-memory-card"][role="dialog"]');
  await sleep(1500);
  const html = await J(page, () => document.querySelector('[data-testid="orb-memory-card"]').outerHTML);
  const pieceTitle = await J(page, (i) => window.__orbJar.pieces.find((p) => p.id === window.__orbJar.ctrl.records[i].id)?.title ?? '', si);
  check('봉인 카드: 원래 제목 · 사진 없음', !html.includes('<img') && /아직 열지 않은 편지/.test(html) && !html.includes(pieceTitle.replace('🔒 ', '').slice(0, 6)) , '');
  const ax = await page.accessibility.snapshot();
  const axText = JSON.stringify(ax);
  check('접근성 트리에 봉인 편지 내용 없음', !/\.jpe?g|sample:/.test(axText) && /아직 열지 않은 편지/.test(axText));
  // 병 속 사진 투영: 열람 가능한 기록의 사진만 요청 · 봉인 구슬에는 사진 연결 없음
  await page.waitForFunction(() => window.__orbJar.ctrl.stats().fieldPhotos > 0, { timeout: 15000 }).catch(() => {});
  const fp = await J(page, () => {
    const c = window.__orbJar.ctrl;
    const open = new Set(c.records.filter((r) => !r.sealed).flatMap((r) => r.photoUrls ?? []).map((u) => new URL(u, location.href).href));
    const sealedIdx = c.records.map((r, i) => (r.sealed ? i : -1)).filter((i) => i >= 0);
    return {
      open: [...open],
      sealedWithPhoto: sealedIdx.filter((i) => c.field.photoAspect(i) > 0).length,
      fieldPhotos: c.stats().fieldPhotos,
      atlas: c.stats().atlasPhotos,
      cap: c.atlas.capacity,
      atlasBytes: c.atlas.bytes,
    };
  });
  const reqs = photoReqs.get(page);
  const openSet = new Set(fp.open);
  const stray = reqs.filter((u) => !openSet.has(u));
  check('병 속 구슬에 사진 투영 (썸네일 아틀라스)', fp.fieldPhotos > 0 && fp.atlas <= fp.cap, `구슬 ${fp.fieldPhotos}개 · 아틀라스 ${fp.atlas}/${fp.cap}장 · ${(fp.atlasBytes / 1048576).toFixed(0)}MB`);
  check('봉인 편지 구슬에는 사진 연결 없음', fp.sealedWithPhoto === 0);
  check('요청한 사진은 모두 열람 가능한 기록의 것', stray.length === 0, `요청 ${reqs.length}건${stray.length ? ` · 예외 ${stray[0]}` : ''}`);
  metrics.fieldPhotos = fp.fieldPhotos;
  metrics.atlasMB = +(fp.atlasBytes / 1048576).toFixed(1);
  const photoTex = await J(page, () => window.__orbJar.ctrl.stats().photoTextures);
  const sealedRecs = await J(page, () => window.__orbJar.ctrl.records.filter((r) => r.sealed).map((r) => r.photoUrl ?? null));
  check('봉인 편지는 사진 URL 자체가 없고, 열어도 새 텍스처 없음', sealedRecs.every((u) => u === null) && photoTex === texBefore, `전 ${texBefore} → 후 ${photoTex}`);
  await page.close();
}

// 5) 흔들기 프레임 · 365 부하 · 탄생 연출 1회 · 동작 줄이기
{
  const { page } = await open('?tab=jar&scenario=hundred&ui=0&birth=0&hud=0');
  await sleep(800);
  const fps = await J(
    page,
    () =>
      new Promise((res) => {
        window.__orbJar.shake();
        const ts = [];
        const loop = (t) => {
          ts.push(t);
          if (ts.length < 150) requestAnimationFrame(loop);
          else {
            const d = ts.slice(1).map((v, i) => v - ts[i]).sort((a, b) => a - b);
            res({ avg: 1000 / (d.reduce((a, b) => a + b, 0) / d.length), p95: d[Math.floor(d.length * 0.95)] });
          }
        };
        requestAnimationFrame(loop);
      })
  );
  metrics.shake100 = { fps: Math.round(fps.avg), p95ms: Math.round(fps.p95) };
  check('100개 흔들기 중 프레임', fps.avg > 28, `평균 ${fps.avg.toFixed(0)}fps · p95 ${fps.p95.toFixed(0)}ms`);
  const tier = await J(page, () => window.__orbJar.debug.quality.tier);
  metrics.tierAfterShake = tier;
  await page.close();
}
{
  const { page, navToFirstFrame } = await open('?tab=jar&scenario=y365&ui=0&birth=0&hud=0');
  metrics.load365Ms = navToFirstFrame;
  const info = await J(page, () => ({ calls: window.__orbJar.debug.renderer.info.render.calls, orbs: window.__orbJar.ctrl.records.length }));
  check('365개도 단일 인스턴스 드로우', info.orbs === 365 && info.calls < 20, `draw ${info.calls} · 진입 ${navToFirstFrame}ms`);
  await page.close();
}
{
  // 탄생: 첫 방문은 장부만 만들고 연출 없음(기존 사용자 보호) → 새 일기 도착을 흉내(장부에서 최신 id 제거) → 그 1개만 연출
  const { page } = await open('?tab=jar&scenario=five&ui=0');
  await sleep(1200);
  check('첫 방문: 기존 구슬 탄생 연출 없음', (await phase(page)) === 'idle');
  await page.evaluate(() => {
    const key = 'warmth_orb_seen_preview-five';
    const led = JSON.parse(localStorage.getItem(key));
    const last = window.__orbJar.pieces[window.__orbJar.pieces.length - 1].id;
    led.ids = led.ids.filter((x) => x !== last);
    localStorage.setItem(key, JSON.stringify(led));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__orbJar?.ctrl, { timeout: 30000 });
  const started = await page
    .waitForFunction(() => window.__orbJar.ctrl.phase === 'birth', { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  check('새 일기 1개 → 탄생 연출 시작', started);
  if (started) {
    await page.waitForSelector('[data-testid="orb-birth-skip"]', { timeout: 2000 });
    await page.click('[data-testid="orb-birth-skip"]');
    await waitIdle(page, 6000);
    check('건너뛰기 → 바로 병 안으로', (await phase(page)) === 'idle');
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__orbJar?.ctrl, { timeout: 30000 });
  await sleep(1800);
  check('다시 들어오면 같은 탄생 연출 없음', (await phase(page)) === 'idle');
  await page.close();
}
{
  const { page } = await open('?tab=jar&scenario=thirty&ui=0&birth=0&reduced=1');
  const ok = await J(page, () => {
    const p = window.__orbJar.pieces;
    return window.__orbJar.debug.startBirth(p[p.length - 1].id);
  });
  await sleep(200);
  const heroVisible = await J(page, () => window.__orbJar.ctrl.hero?.mesh?.visible ?? false);
  check('동작 줄이기: 비행 없이 제자리에서 나타남', ok && !heroVisible);
  await waitIdle(page, 4000);
  await page.close();
}

await browser.close();
check('Firebase · googleapis 요청 0건', forbidden.length === 0, forbidden.slice(0, 3).join(', '));
const realErrors = errors.filter((e) => !/Download the React DevTools|favicon/i.test(e));
check('콘솔 오류 없음', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
console.log('\n성능 측정값:', JSON.stringify(metrics, null, 1));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
