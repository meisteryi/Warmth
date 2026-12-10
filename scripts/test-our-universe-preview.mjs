/**
 * 우리의 우주 — 프리뷰 브라우저 검증 (가상 데이터 전용, 운영 Firebase 접근 없음)
 *
 * 사용법: (프리뷰 서버 실행 후) node scripts/test-our-universe-preview.mjs [url]
 *   기본 url: http://localhost:3417/preview/our-universe/
 * 검증: 외부 네트워크 요청 0건 · 실제 터치 드래그로 결합 · 분해도 후 정확히 원위치 · 감상 모드 7종 ·
 *       디자인 A/B/C 로드 · 발사 연출 · 탐험 장면 · 재진입 메모리 누수 · 렌더링 성능
 */
import puppeteer from 'puppeteer-core';

const URL = process.argv[2] || 'http://localhost:3417/preview/our-universe/';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const origin = new globalThis.URL(URL).origin;
const external = [];
const errors = [];
page.on('request', (r) => {
  const u = r.url();
  if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u);
});
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const ev = (fn, ...a) => page.evaluate(fn, ...a);
const waitDone = async (maxMs = 90000) => {
  const t0 = Date.now();
  while (!(await ev(() => window.__done))) {
    if (Date.now() - t0 > maxMs) return false;
    await sleep(300);
  }
  return true;
};
const startFlow = (expr) => ev((x) => { window.__done = false; Promise.resolve(eval(x)).then(() => (window.__done = true)); }, expr);

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__ou?.loaded, { timeout: 120000 });
await sleep(1500);
check('프리뷰 로드 (WebGL 우주선 표시)', await ev(() => !!window.__ou.world?.ship));

// 1) 실제 터치 드래그로 3단계 하부 프레임 밀어 넣기
await ev(() => { window.__ou.simulate(30, 2); window.__ou.settings({ autoAssemble: false }); });
await sleep(2500);
await startFlow('window.__ou.practice(3)');
await page.waitForFunction(() => window.__ou.world.gestures.current?.step?.kind === 'drag', { timeout: 30000 });
await sleep(400);
const d = await ev(() => {
  const g = window.__ou.world.gestures.current;
  const s = g.screenDir();
  return { ax: s.a.x, ay: s.a.y, ux: s.ux, uy: s.uy, L: s.L };
});
const sx = Math.min(370, Math.max(20, d.ax));
const sy = Math.min(700, Math.max(140, d.ay));
await page.touchscreen.touchStart(sx, sy);
for (let i = 1; i <= 24; i++) {
  await page.touchscreen.touchMove(sx + d.ux * d.L * 0.85 * (i / 24), sy + d.uy * d.L * 0.85 * (i / 24));
  await sleep(16);
}
await page.touchscreen.touchEnd();
let advanced = false;
for (let i = 0; i < 30 && !advanced; i++) {
  await sleep(200);
  advanced = await ev(() => window.__ou.world.gestures.current?.step?.kind !== 'drag');
}
check('터치 드래그 → 자석 흡착 → 결합', advanced);
// 나머지는 자동으로 마무리
await ev(() => { window.__ou.director.setAuto(true); window.__ou.world.gestures.auto = true; });
check('3단계 완료 (터치 + 자동)', await waitDone());

// 2) 감상 모드 7종 + 분해도 원위치
await ev(() => window.__ou.simulate(30, 30));
await sleep(4000);
for (const m of ['xray', 'exploded', 'inspect', 'engine', 'cockpit', 'flight', 'exterior']) {
  await ev((m) => window.__ou.applyMode(m), m);
  await sleep(1600);
}
const drift = await ev(() => {
  let max = 0;
  for (const p of window.__ou.world.ship.parts.values()) max = Math.max(max, p.node.position.distanceTo(p.homePos));
  return max;
});
check('감상 모드 7종 전환 오류 없음', errors.length === 0, errors.slice(0, 2).join(' / '));
check('분해도 후 모든 부품이 정확히 원위치', drift < 1e-4, `최대 오차 ${drift.toExponential(1)}m`);

// 3) 성능 (완성된 B, 고품질)
await ev(() => window.__ou.world.stage.wake(4000));
await sleep(3000);
const st = await ev(() => window.__ou.world.stage.stats());
check('완성 우주선 렌더링 ≥ 30fps', st.fps >= 30, `${st.fps}fps · draw ${st.calls} · ${Math.round(st.triangles / 1000)}k tris · ${st.tier}`);

// 4) 디자인 A·C 전환 후 완성 상태 로드
for (const id of ['A', 'C', 'B']) {
  await ev((id) => window.__ou.design(id), id);
  await sleep(5000);
  const n = await ev(() => window.__ou.world.ship?.parts.size ?? 0);
  check(`디자인 ${id} 30단계 부품 로드`, n >= 26, `${n}개 부품 노드`);
}

// 5) 발사 연출 · 탐험 장면 (자동)
await ev(() => window.__ou.simulate(30, 30));
await sleep(3000);
await startFlow("window.__ou.runFlow({ kind: 'launch' })");
check('발사 13비트 연출 완료', await waitDone(120000));
for (const k of [42, 60, 120, 365]) {
  await ev((k) => window.__ou.journeyTo(k), k);
  await sleep(800);
  await startFlow(`window.__ou.runFlow({ kind: 'journey', index: ${k} })`);
  check(`탐험 장면 ${k}`, await waitDone(90000));
}

// 6) 재진입 메모리: 같은 단계를 6번 반복 재생해도 힙이 계속 늘지 않음
await ev(() => { window.__ou.simulate(30, 30); window.__ou.settings({ autoAssemble: true }); });
await sleep(2500);
const heap = [];
for (let i = 0; i < 6; i++) {
  await startFlow('window.__ou.practice(8)');
  await waitDone();
  await sleep(800);
  heap.push(await ev(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0)));
}
const geo = await ev(() => window.__ou.world.stage.renderer.info.memory.geometries);
check('반복 재생 메모리 안정', heap[5] - heap[1] < 15, `힙 ${heap.map((h) => h.toFixed(0)).join('→')}MB · geometries ${geo}`);

check('페이지 오류 없음', errors.length === 0, errors.slice(0, 3).join(' / '));
// 앱 공통 웹폰트(globals.css 의 Google Fonts)만 허용 — 그 외 외부 요청, 특히 Firebase·운영 API 는 0건이어야 한다
const FONT_HOSTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const backend = external.filter((u) => /firebase|firestore|identitytoolkit|securetoken|googleapis\.com\/(?!css)|\/api\//i.test(u) && !FONT_HOSTS.test(u));
const other = external.filter((u) => !FONT_HOSTS.test(u));
check('Firebase·운영 API 요청 0건', backend.length === 0, backend.slice(0, 3).join(', '));
check('웹폰트 외 외부 요청 0건', other.length === 0, other.slice(0, 3).join(', '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
