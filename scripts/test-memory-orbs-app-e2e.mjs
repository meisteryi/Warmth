/**
 * 기억구슬 — 실제 앱 화면(MemoryJarView) E2E · Firebase Emulator 전용 (운영 Firebase 접근 없음)
 *
 * 실제 교환일기 데이터 경로(Firestore → 복호화 → 월별 병 → 봉인 마스킹 → 기억구슬)를 그대로 지난다.
 * 사진은 로컬 사진 서버(CORS 허용 / 미허용 두 경로)에서 내려받아 요청을 모두 기록한다.
 *
 * 준비 & 실행:
 *   WARMTH_DIST_DIR=.next-orbs-emu NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npx next build
 *   npx firebase-tools emulators:exec --only firestore --project demo-warmth "node scripts/test-memory-orbs-app-e2e.mjs"
 */
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { webcrypto } from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const require = createRequire(path.join(root, 'package.json'));
const puppeteer = require('puppeteer-core');
const admin = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const projectId = process.env.GCLOUD_PROJECT || 'demo-warmth';
if (!process.env.FIRESTORE_EMULATOR_HOST || !projectId.startsWith('demo-')) {
  console.error('에뮬레이터(demo- 프로젝트)에서만 실행합니다.');
  process.exit(1);
}
const PORT = Number(process.env.E2E_PORT || 3230);
const PHOTO_PORT = Number(process.env.E2E_PHOTO_PORT || 3231);
const BASE = `http://localhost:${PORT}/`;
const PHOTOS = `http://127.0.0.1:${PHOTO_PORT}`;
const SHOT_DIR = path.join(root, '.preview-shots', 'memory-orbs', 'app-e2e');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const CHROME = process.env.CHROME_PATH || (os.platform() === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// ── 앱과 같은 E2EE (src/lib/crypto.ts 포맷) ──
async function encryptText(roomCode, plain, salt) {
  const enc = new TextEncoder();
  const base = await webcrypto.subtle.importKey('raw', enc.encode(`warmth_room_e2ee_${roomCode}`), { name: 'PBKDF2' }, false, ['deriveKey']);
  const key = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode(`warmth_salt_${salt}`), iterations: 100000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain)));
  return `e2ee:v1:${Buffer.from(iv).toString('base64')}:${Buffer.from(ct).toString('base64')}`;
}

// ── 로컬 사진 서버: /cors/* 는 CORS 허용, /nocors/* 는 헤더 없음 (운영 Storage CORS 미설정 상황) ──
const photoLog = [];
const photoDir = path.join(root, 'src/preview/memory-orbs/photos');
const photoServer = http.createServer((req, res) => {
  const u = new URL(req.url, PHOTOS);
  photoLog.push(u.pathname + u.search);
  const m = /^\/(cors|nocors)\/([a-z-]+\.jpg)$/.exec(u.pathname);
  const file = m && path.join(photoDir, m[2]);
  if (!file || !fs.existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  const h = { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' };
  if (m[1] === 'cors') h['Access-Control-Allow-Origin'] = '*';
  res.writeHead(200, h).end(fs.readFileSync(file));
});
await new Promise((r) => photoServer.listen(PHOTO_PORT, '127.0.0.1', r));
const P = (kind, file, tag) => `${PHOTOS}/${kind}/${file}?d=${tag}`;

// ── 시드 (에뮬레이터) ──
const db = getFirestore(admin.initializeApp({ projectId }, 'seed'));
const ROOM = '623456';
const SALT = 'orb-e2e-room-salt-000001';
const UA = 'user_orb_harin';
const UB = 'user_orb_jiu';
const kst = (d, hh, mm = 0) => Date.parse(`${d}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+09:00`);
const FAKE_NOW = kst('2026-12-10', 20);
const iso = (ms) => new Date(ms).toISOString();
const STAMP = {
  sunny: { id: 'sunny', name: '맑고 화창한 날', symbol: '☀️', color: '#A83232', style: 'BADGE' },
  flutter: { id: 'flutter', name: '두근두근 설렘', symbol: '🌸', color: '#B53350', style: 'BADGE' },
  starry: { id: 'starry', name: '고요한 밤하늘', symbol: '🌙', color: '#2B3B60', style: 'BADGE' },
};
const SEALED_PHOTO = P('cors', 'portrait-face.jpg', 'SEALED');
const DIARIES = [
  // 11월 (이전 달 병)
  { id: 'orb_n1', by: UA, at: kst('2026-11-12', 21), title: '11월의 첫 기록', photos: [P('cors', 'travel-santorini.jpg', 'n1')], stamp: STAMP.sunny, open: true },
  { id: 'orb_n2', by: UB, at: kst('2026-11-20', 21), title: '11월의 답장', photos: [], stamp: STAMP.starry, open: true },
  // 12월 (이번 달 병)
  { id: 'orb_a', by: UA, at: kst('2026-12-02', 21), title: '노을 벤치에서', photos: [P('cors', 'couple-bench.jpg', 'a')], stamp: STAMP.flutter, open: true },
  { id: 'orb_b', by: UB, at: kst('2026-12-04', 21), title: '사진 세 장의 하루', photos: [P('cors', 'food-latte.jpg', 'b'), P('cors', 'travel-tram.jpg', 'b'), P('cors', 'night-bridge.jpg', 'b')], stamp: STAMP.sunny, open: true },
  { id: 'orb_c', by: UB, at: kst('2026-12-06', 21), title: '아직 봉인된 비밀 편지 원문', photos: [SEALED_PHOTO], stamp: STAMP.starry, open: false },
  { id: 'orb_d', by: UA, at: kst('2026-12-07', 21), title: '사진 없는 조용한 날', photos: [], stamp: STAMP.starry, open: true },
  { id: 'orb_e', by: UB, at: kst('2026-12-08', 21), title: 'CORS 없는 사진의 날', photos: [P('nocors', 'couple-night.jpg', 'e')], stamp: STAMP.flutter, open: true },
];
async function diaryDoc(d) {
  const mine = d.by === UA;
  return {
    diaryId: d.id,
    authorId: d.by,
    authorName: mine ? '하린' : '지우',
    recipientId: mine ? UB : UA,
    recipientName: mine ? '지우' : '하린',
    title: await encryptText(ROOM, d.title, SALT),
    content: await encryptText(ROOM, `${d.title} — 기억구슬 E2E 본문`, SALT),
    photos: await Promise.all(d.photos.map((p) => encryptText(ROOM, p, SALT))),
    waxColor: '#6B1724',
    createdAt: iso(d.at),
    mission: { type: 'TEXT', prompt: await encryptText(ROOM, '한 줄 남기기', SALT), isPassed: true },
    isWaxBroken: d.open,
    ...(d.open ? { openedAt: iso(d.at + 3600000) } : {}),
    stamp: d.stamp,
  };
}
async function seed() {
  await db.doc(`rooms/${ROOM}`).set({
    roomId: ROOM,
    roomCode: ROOM,
    status: 'MATCHED',
    currentTurn: UA,
    members: [UA, UB],
    memberInfo: { [UA]: { nickname: '하린', role: 'CREATOR' }, [UB]: { nickname: '지우', role: 'PARTNER' } },
    roomSalt: SALT,
    createdAt: iso(kst('2026-11-01', 12)),
    matchedAt: iso(kst('2026-11-01', 12)),
    latestDiaryId: 'orb_e',
  });
  for (const d of DIARIES) await db.doc(`rooms/${ROOM}/diaries/${d.id}`).set(await diaryDoc(d));
}

function startServer() {
  const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(PORT)], {
    cwd: root,
    env: { ...process.env, WARMTH_DIST_DIR: process.env.E2E_DIST_DIR || '.next-orbs-emu', NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (b) => process.stderr.write(`[next] ${b}`));
  return child;
}
async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error('앱 서버 시작 실패');
}

const blocked = [];
async function openUser(browser) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/firestore\.googleapis\.com|firebasestorage|identitytoolkit|securetoken/i.test(u)) {
      blocked.push(u.slice(0, 120));
      return req.abort();
    }
    if (/generativelanguage|\/api\/gemini|\/api\/push/i.test(u)) return req.abort();
    req.continue();
  });
  await page.evaluateOnNewDocument(
    ({ fakeNow, uid, room }) => {
      const RealDate = Date;
      const offset = fakeNow - RealDate.now();
      class FakeDate extends RealDate {
        constructor(...a) {
          if (a.length === 0) super(RealDate.now() + offset);
          else super(...a);
        }
        static now() {
          return RealDate.now() + offset;
        }
      }
      window.Date = FakeDate;
      try {
        if (!localStorage.getItem('warmth_user_uid')) {
          localStorage.setItem('warmth_user_uid', uid);
          localStorage.setItem('warmth_active_room_code', room);
          localStorage.setItem('warmth_active_user_name', '하린');
          localStorage.setItem('warmth_active_partner_name', '지우');
          localStorage.setItem('warmth_active_user_role', 'CREATOR');
          localStorage.setItem('warmth_onboarding_done', 'true');
          localStorage.setItem('warmth_jar_item_style', 'marble');
        }
      } catch {}
    },
    { fakeNow: FAKE_NOW, uid: UA, room: ROOM }
  );
  return { page, errors, ctx };
}

async function waitFor(page, fn, timeout = 12000, arg) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn, arg).catch(() => false)) return true;
    await sleep(200);
  }
  return false;
}
const orbCount = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('[aria-label^="이 병의 기억구슬"]');
    const m = el && /(\d+)개/.exec(el.getAttribute('aria-label'));
    return m ? Number(m[1]) : -1;
  });
async function openJar(page) {
  await waitFor(page, () => !!document.querySelector('button[title="온기 유리병 (기억의 병)"]'), 20000);
  await page.click('button[title="온기 유리병 (기억의 병)"]');
  await waitFor(page, () => !!document.querySelector('[aria-label^="이 병의 기억구슬"]'), 20000);
  await sleep(1200);
}

let server;
let browser;
try {
  await seed();
  server = startServer();
  await waitForServer();
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const { page, errors } = await openUser(browser);
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await openJar(page);
  await page.screenshot({ path: path.join(SHOT_DIR, '01-jar-december.png') });

  // 1) 실제 데이터 → 이번 달 병의 구슬 (교환일기 5편, 봉인 1편 포함)
  check('이번 달 병: 교환일기 5편 = 기억구슬 5개', (await orbCount(page)) === 5, `${await orbCount(page)}개`);
  const birthShown = await page.evaluate(() => !!document.querySelector('[data-testid="orb-birth-skip"]'));
  check('첫 방문: 기존 기록은 탄생 연출 없음', !birthShown);

  // 2) 병 속 사진: 열람 가능한 대표 사진만 요청, 봉인 사진은 요청조차 없음
  await waitFor(page, () => true, 100);
  await sleep(2500);
  const reqs = [...photoLog];
  const wantReps = ['/cors/couple-bench.jpg?d=a', '/cors/food-latte.jpg?d=b'];
  check('대표 사진(첫 장)만 병 속 투영용으로 요청', wantReps.every((u) => reqs.includes(u)) && !reqs.includes('/cors/travel-tram.jpg?d=b'), reqs.join(' '));
  check('봉인된 상대 편지의 사진은 요청 · 투영 없음', !reqs.some((u) => u.includes('SEALED')));
  check('같은 사진 중복 요청 없음', reqs.length === new Set(reqs).size, `${reqs.length}건`);
  check('사진 없는 기록 · 다른 달 사진은 요청 안 함', !reqs.some((u) => u.includes('d=n1')));

  // 3) 기억 하나 꺼내보기 → 카드 · 사진 넘김 · CORS 대체 · 일기 열람
  const seen = new Map();
  for (let k = 0; k < 14 && (!seen.has('사진 세 장의 하루') || !seen.has('CORS 없는 사진의 날')); k++) {
    await page.click('[data-testid="orb-random"]');
    await waitFor(page, () => {
      const c = document.querySelector('[data-testid="orb-memory-card"]');
      return c && getComputedStyle(c).visibility === 'visible';
    }, 8000);
    await sleep(1300);
    const info = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="orb-memory-card"]');
      return { title: c.querySelector('h3')?.textContent ?? '', pager: !!c.querySelector('[data-testid="orb-photo-pager"]'), img: c.querySelector('img')?.getAttribute('src') ?? null, html: c.outerHTML };
    });
    if (!seen.has(info.title)) seen.set(info.title, info);
    if (info.title === '사진 세 장의 하루') {
      const before = photoLog.length;
      await page.click('[data-testid="orb-photo-pager"] button[aria-label="다음 사진"]');
      await sleep(1800);
      const status = await page.evaluate(() => document.querySelector('[data-testid="orb-photo-pager"] [role="status"]')?.getAttribute('aria-label') ?? '');
      check('여러 장 사진: 다음 사진으로 넘김 (선택한 구슬만 원본 요청)', /3장 중 2번째/.test(status) && photoLog.slice(before).every((u) => u.includes('d=b')), `${status} · 새 요청 ${photoLog.slice(before).join(' ')}`);
      await page.screenshot({ path: path.join(SHOT_DIR, '02-multi-photo.png') });
    }
    await page.click('[data-testid="orb-close"]');
    await sleep(1600);
  }
  check('꺼내보기: 봉인 편지는 나오지 않음', ![...seen.keys()].some((t) => t.includes('봉인된 비밀')), [...seen.keys()].join(' / '));
  const multi = seen.get('사진 세 장의 하루');
  check('여러 장 사진 기록: 카드 페이저', !!multi?.pager);
  const nocors = seen.get('CORS 없는 사진의 날');
  check('Storage CORS 미설정 사진: 카드 안 작은 사진으로 대체 표시', !!nocors && (nocors.img ?? '').includes('/nocors/couple-night.jpg'), nocors?.img ?? '미등장');
  const noPhoto = seen.get('사진 없는 조용한 날');
  if (noPhoto) check('사진 없는 기록: 대체 사진 없이 카드 정상', !noPhoto.img);

  // 일기 열람 (구슬 → 일기 펼쳐보기)
  await page.click('[data-testid="orb-random"]');
  await waitFor(page, () => {
    const c = document.querySelector('[data-testid="orb-memory-card"]');
    return c && getComputedStyle(c).visibility === 'visible';
  }, 8000);
  await sleep(1200);
  const pickedTitle = await page.evaluate(() => document.querySelector('[data-testid="orb-memory-card"] h3')?.textContent ?? '');
  await page.click('[data-testid="orb-open-diary"]');
  const opened = await waitFor(page, (t) => document.body.innerText.includes(`${t} — 기억구슬 E2E 본문`), 10000, pickedTitle);
  check('구슬 → 일기 펼쳐보기: 실제 일기 본문 표시', opened, pickedTitle);
  await page.screenshot({ path: path.join(SHOT_DIR, '03-diary-open.png') });

  // 4) 월별 병: 이전 달(11월) 2개
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await openJar(page);
  await page.click('button[title="이전 달의 온기 병으로 이동"]');
  await sleep(2500);
  check('월별 병 전환: 11월 병 2개', (await orbCount(page)) === 2, `${await orbCount(page)}개`);

  // 5) 기존 기록 삭제 · 새 기록 → 다시 들어오면 반영, 새 구슬만 탄생 연출
  await db.doc(`rooms/${ROOM}/diaries/orb_d`).delete();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await openJar(page);
  check('기록 삭제 반영: 12월 병 4개', (await orbCount(page)) === 4, `${await orbCount(page)}개`);
  await db.doc(`rooms/${ROOM}/diaries/orb_f`).set(await diaryDoc({ id: 'orb_f', by: UA, at: kst('2026-12-10', 19), title: '오늘 새로 쓴 편지', photos: [P('cors', 'food-berries.jpg', 'f')], stamp: STAMP.sunny, open: true }));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await openJar(page);
  const born = await waitFor(page, () => !!document.querySelector('[data-testid="orb-birth-skip"]'), 6000);
  check('새 교환일기 → 새 기억구슬 탄생 연출', born);
  await page.screenshot({ path: path.join(SHOT_DIR, '04-birth.png') });
  await sleep(4500);
  check('새 기록 반영: 12월 병 5개', (await orbCount(page)) === 5, `${await orbCount(page)}개`);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await openJar(page);
  await sleep(1500);
  check('다시 들어오면 같은 탄생 연출 없음', !(await page.evaluate(() => !!document.querySelector('[data-testid="orb-birth-skip"]'))));

  // 6) 기록 수정 반영: 제목 변경 후 재진입 → 카드 제목
  await db.doc(`rooms/${ROOM}/diaries/orb_a`).update({ title: await encryptText(ROOM, '노을 벤치에서 (수정됨)', SALT) });
  // (다른 기록은 꺼내보기 후보에서 잠시 쉬게 하므로 최근 기록을 비운다)
  await page.evaluate((room) => localStorage.removeItem(`warmth_orb_recent_${room}`), ROOM);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await openJar(page);
  let editedSeen = false;
  for (let k = 0; k < 10 && !editedSeen; k++) {
    await page.click('[data-testid="orb-random"]');
    await waitFor(page, () => {
      const c = document.querySelector('[data-testid="orb-memory-card"]');
      return c && getComputedStyle(c).visibility === 'visible';
    }, 8000);
    await sleep(1100);
    const t = await page.evaluate(() => document.querySelector('[data-testid="orb-memory-card"] h3')?.textContent ?? '');
    if (t === '노을 벤치에서 (수정됨)') editedSeen = true;
    await page.click('[data-testid="orb-close"]');
    await sleep(1500);
  }
  check('기록 수정 반영 (제목)', editedSeen);

  // 7) 왁스 모드 · 데이터 보존
  const docs = (await db.collection(`rooms/${ROOM}/diaries`).get()).docs.map((d) => d.id).sort();
  check('기억구슬은 일기 데이터를 새로 쓰거나 지우지 않음', docs.join(',') === 'orb_a,orb_b,orb_c,orb_e,orb_f,orb_n1,orb_n2', docs.join(','));
  const orbDocs = (await db.collection(`rooms/${ROOM}/orbs`).get()).size;
  check('구슬 전용 저장 데이터 없음 (교환일기 1편 = 구슬 1개)', orbDocs === 0);

  check('운영 Firebase 요청 0건 (에뮬레이터만)', blocked.length === 0, blocked.slice(0, 2).join(' | '));
  const realErrors = errors.filter((e) => !/favicon|DevTools/i.test(e));
  check('페이지 오류 없음', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));
} catch (e) {
  console.error(e);
  results.push(false);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  photoServer.close();
  const ok = results.filter(Boolean).length;
  console.log(`\n${ok}/${results.length} 통과`);
  process.exitCode = ok === results.length ? 0 : 1;
}
