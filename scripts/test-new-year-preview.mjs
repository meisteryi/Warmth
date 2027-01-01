/**
 * 해가 바뀐 날(1월 1일)에도 지난해 기록에 그대로 들어갈 수 있는지 확인한다.
 *   PREVIEW_BASE=http://127.0.0.1:3198/preview node scripts/test-new-year-preview.mjs
 */
process.env.TEST_NOW ||= '2027-01-01T12:00:00+09:00';
const { default: puppeteer } = await import('puppeteer-core');
const { fixClock, nowMs } = await import('./lib-fixed-clock.mjs');
const BASE = process.env.PREVIEW_BASE || 'http://127.0.0.1:3198/preview';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? '✅' : '❌'} ${name}${d !== '' ? ' — ' + d : ''}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await fixClock(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  const tid = (id) => page.evaluate((t) => { const b = document.querySelector(`[data-testid="${t}"]`); b?.click(); return Boolean(b); }, id);
  const ready = () => page.waitForFunction(() => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.ready === '1', { timeout: 30000 });
  const books = () => page.$$eval('[data-testid="shelf-book"]', (e) => e.map((x) => x.dataset.id));
  await page.goto(`${BASE}/memory-bookshelf/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await ready();
  if (!(await page.$('[data-testid="sp-scenario-m12"]'))) { await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /패널|프리뷰|⚙|🧪/.test(b.innerText))?.click()); await sleep(400); }
  if (await tid('sp-scenario-m12')) { await sleep(800); await ready(); }
  const now = await books();
  check('책장: 새해에는 올해 책부터', now.length > 0 && now.every((id) => id.endsWith('2027-01')), now.join(', '));
  check('책장: 지난해 단추가 보임', Boolean(await page.$('[data-testid="bookshelf-year-2026"]')));
  await tid('bookshelf-year-2026');
  await page.waitForFunction(() => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.year === '2026', { timeout: 10000 });
  await ready(); await sleep(500);
  const old = await books();
  check('책장: 지난해 책이 모두 그대로', old.length === 33 && new Set(old).size === 33 && old.every((id) => id.includes('2026-')), `${old.length}권`);
  await page.evaluate((id) => window.__bookshelf.select(id), old.find((i) => i.includes(':DIARY:') && i.endsWith('2026-12')));
  await page.waitForFunction(() => document.querySelector('[data-testid="bookshelf-view"]')?.dataset.phase === 'presented', { timeout: 15000 });
  check('책장: 지난해 12월 교환일기를 꺼낼 수 있음', true);

  await page.goto(`${BASE}/memory-orbs/?tab=jar&scenario=thirty&ui=0&birth=0&now=${nowMs()}`, { waitUntil: 'domcontentloaded' });
  const count = () => page.evaluate(() => window.__orbJar?.ctrl?.records?.length ?? 0);
  await page.waitForFunction(() => window.__orbJar?.debug?.perf.firstFrameMs != null, { timeout: 30000 });
  const jan = await count();
  await tid('month-prev');
  await page.waitForFunction((j) => (window.__orbJar?.ctrl?.records?.length ?? 0) > j, { timeout: 20000 }, jan);
  const dec = await count();
  check('유리병: 새해 병과 지난달 병의 합이 30개', jan + dec === 30, `1월 ${jan} + 12월 ${dec}`);
  check('화면 오류 없음', errors.length === 0, errors[0] ?? '');
} catch (e) { check('끝까지 실행', false, e.message); } finally { await browser.close(); }
process.exit(bad ? 1 : 0);
