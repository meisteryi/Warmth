/**
 * 아무도 접속하지 않을 때 매시간 예약 작업만으로 날씨 기록이 쌓이는지 확인한다 (에뮬레이터, 모의 기상청).
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8086 node scripts/test-winter-hourly.mjs
 * 12월 28일부터 1월 8일까지 12일(288시간)을 시각만 바꿔 한 시간씩 실행한다. 앱 화면 · 지역 조회 API 는 부르지 않는다.
 */
import { createJiti } from 'jiti';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('에뮬레이터에서만 실행합니다');
const jiti = () => createJiti(import.meta.url, { moduleCache: false, alias: { '@': path.join(root, 'src') } });
// 서버 메모리를 공유하지 않도록 상황마다 따로 불러온다
const server = () => jiti().import(path.join(root, 'src/features/winter/server/store.ts'));
const S0 = await server();
const K = await jiti().import(path.join(root, 'src/features/winter/server/kma.ts'));
const T = await jiti().import(path.join(root, 'src/features/winter/snowTimeline.ts'));
const req = createRequire(path.join(root, 'package.json'));
let bad = 0, n = 0;
const check = (name, ok, d = '') => { n++; if (!ok) bad++; console.log(`${ok ? '✅' : '❌'} ${name}${d !== '' ? ' — ' + d : ''}`); };

const H = 3600000;
const T0 = Date.parse('2026-12-28T00:00:00+09:00');
const at = (day, hour = 0) => T0 + (day * 24 + hour) * H; // day 0 = 12/28, 4 = 1/1
const key = (day) => new Date(at(day) + 9 * H).toISOString().slice(0, 10);
const DAYS = 12;
const SEOUL = '60_127', BUSAN = '99_75';
/** 실제로 온 눈 [날, 시각들]. 서울 1일차 · 새해 첫날, 부산 6일차 */
const FALL = { [SEOUL]: { 1: [9, 10, 11], 4: [0, 1, 20] }, [BUSAN]: { 6: [14, 15] } };
/** 예보에는 없었는데 온 눈 */
const SURPRISE = { [SEOUL]: { 8: [15, 16] } };
const snow = (map, grid, day, h) => (map[grid]?.[day]?.includes(h) ? 3 : 0);
const stampMs = (b) => Date.parse(`${b.slice(0, 4)}-${b.slice(4, 6)}-${b.slice(6, 8)}T${b.slice(8)}:00:00+09:00`);

function kma(log, fail = () => false) {
  return async (op, base, nx, ny) => {
    const grid = `${nx}_${ny}`;
    const t = stampMs(base);
    log.push({ op, base, grid });
    if (fail(t)) throw new K.KmaError('TIMEOUT');
    if (op !== 'getVilageFcst') {
      const i = Math.round((t - T0) / H);
      return { items: [{ category: 'PTY', obsrValue: String(snow(FALL, grid, Math.floor(i / 24), i % 24) || snow(SURPRISE, grid, Math.floor(i / 24), i % 24)) }], left: 9000 };
    }
    const items = [];
    const endDay = Math.floor((t - T0) / H / 24) + 3;
    for (let i = Math.round((t - T0) / H) + 1; i < endDay * 24; i++) {
      const k = new Date(T0 + i * H + 9 * H).toISOString();
      items.push({ category: 'PTY', fcstDate: k.slice(0, 10).replaceAll('-', ''), fcstTime: k.slice(11, 13) + '00', fcstValue: String(snow(FALL, grid, Math.floor(i / 24), i % 24)) });
    }
    return { items, left: 9000 };
  };
}
const expected = (grid, day, withSurprise = true) => Boolean(FALL[grid]?.[day] || (withSurprise && SURPRISE[grid]?.[day]));
const verdict = (doc, day) => { const d = doc.days[key(day)]; return Boolean(d?.o || d?.f?.at(-1)?.snow); };

async function world(name) {
  const S = await server();
  const projectId = `demo-${name}`;
  const app = req('firebase-admin/app').initializeApp({ projectId }, name);
  const db = req('firebase-admin/firestore').getFirestore(app);
  for (const c of ['winterGrids', 'winterRooms', 'winterMeta', 'rooms']) for (const d of (await db.collection(c).get()).docs) await d.ref.delete();
  await db.doc('rooms/612345').set({ members: ['a', 'b'] });
  await S.setMemberRegion(db, '612345', 'a', { code: '1', full: '서울', grid: SEOUL }, ['a', 'b'], at(0, 0.05));
  await S.setMemberRegion(db, '612345', 'b', { code: '2', full: '부산', grid: BUSAN }, ['a', 'b'], at(0, 0.06));
  return [db, S];
}
const docs = async (db) => Object.fromEntries((await db.collection('winterGrids').get()).docs.map((d) => [d.id, d.data()]));
const depthAt = async (db, t) => T.snowAtSpans((await S0.roomSpans(db, '612345', t, ['a', 'b'])).spans, t);

async function steady() {
  const [db, S] = await world('wh-steady');
  const log = [], perDay = [];
  const f = kma(log);
  let stamps = 0, hours = 0, lateForecast = 0, prevCalls = 0;
  for (let h = 0; h < DAYS * 24; h++) {
    const now = at(0, h + 0.25);
    await S.runWinterJob(db, now, f);
    const g = await docs(db);
    hours++;
    // 매시간: 두 격자 모두 방금 나온 관측 시각까지 기록됐거나, 오늘 눈이 이미 확정돼 관측이 필요 없다
    const want = K.observationBase(now);
    if ([SEOUL, BUSAN].every((id) => g[id].oBase === want || verdict(g[id], Math.floor(h / 24)))) stamps++;
    if ([SEOUL, BUSAN].some((id) => g[id].fBase !== K.forecastBase(now))) lateForecast++;
    if (h % 24 === 23) { perDay.push(log.length - prevCalls); prevCalls = log.length; }
  }
  const g = await docs(db);
  check('접속 없이 288시간: 매시간 두 지역의 관측 기록이 이어짐', stamps === hours, `${stamps}/${hours}`);
  check('예보: 발표될 때마다 그 시간 안에 반영', lateForecast === 0, `늦은 시간 ${lateForecast}`);
  for (const id of [SEOUL, BUSAN]) {
    const wrong = Array.from({ length: DAYS }, (_, d) => d).filter((d) => verdict(g[id], d) !== expected(id, d));
    check(`${id === SEOUL ? '서울' : '부산'}: 12일 모두 실제 눈 온 날과 일치 (새해 첫날 포함)`, wrong.length === 0, wrong.map(key).join());
  }
  check('예보에 없던 눈: 관측된 시각(15:15)에 기록', g[SEOUL].days[key(8)].o === at(8, 15.25));
  check('같은 발표를 두 번 부르지 않음', new Set(log.map((x) => x.op + x.base + x.grid)).size === log.length, `${log.length}회`);
  check('하루 호출 수 64회 이내 (첫날만 시작용 예보 2회 추가)', perDay[0] <= 66 && Math.max(...perDay.slice(1)) <= 64, `하루 ${perDay.join(', ')}`);
  return db;
}
/** 같은 날씨에서 두 사람이 수시로 접속한 경우와 결과를 견준다 */
async function visited() {
  const [db, S] = await world('wh-visited');
  const f = kma([]);
  for (let h = 0; h < DAYS * 24; h++) {
    await S.runWinterJob(db, at(0, h + 0.25), f);
    if (h % 5 === 0) { await S.roomSpans(db, '612345', at(0, h + 0.6), ['a', 'b']); await Promise.all([SEOUL, BUSAN].map((id) => S.refreshGrid(db, id, at(0, h + 0.6), f))); }
  }
  return db;
}
/** 매시간 작업이 통째로 끊긴 상황들 */
async function gaps() {
  const [db, S] = await world('wh-gaps');
  const log = [];
  const down = (t) => t >= at(3, 6) && t < at(3, 11); // 3일차 06~10시 기상청 장애
  const f = kma(log, down);
  for (let h = 0; h < DAYS * 24; h++) {
    const day = Math.floor(h / 24), hour = h % 24;
    const now = at(0, h + 0.25);
    if (day === 1 && hour >= 9 && hour < 13) continue; // 예약 작업 4시간 누락
    if (day === 6 && hour !== 0) continue;             // cron-job.org 하루 중단, Vercel 예비 작업만 1회
    await S.runWinterJob(db, now, f);
    if (hour === 7) await Promise.all([S.runWinterJob(db, now + 60000, f), S.runWinterJob(db, now + 60000, f)]); // 겹친 실행
  }
  const g = await docs(db);
  const wrong = [SEOUL, BUSAN].flatMap((id) => Array.from({ length: DAYS }, (_, d) => d).filter((d) => verdict(g[id], d) !== expected(id, d)).map((d) => id + ' ' + key(d)));
  check('누락 4시간 · 하루 중단 · 기상청 장애 5시간 · 겹친 실행 뒤에도 날짜 판정이 모두 맞음', wrong.length === 0, wrong.join());
  check('겹친 실행: 성공한 발표를 다시 부르지 않음', (() => { const ok = log.filter((x) => !down(stampMs(x.base))).map((x) => x.op + x.base + x.grid); return new Set(ok).size === ok.length; })());
  return db;
}
/** 예보에 없던 눈이 예약 작업이 끊긴 사이에 온 경우의 한계를 그대로 드러낸다 */
async function limits() {
  const [db, S] = await world('wh-limits');
  const f = kma([]);
  for (let h = 0; h < 9 * 24 + 6; h++) {
    if (h > 8 * 24 + 14 && h < 8 * 24 + 20) continue; // 15~19시 누락, 20시 복구
    await S.runWinterJob(db, at(0, h + 0.25), f);
  }
  check('5시간 누락 사이의 예보 없던 눈: 같은 날 복구되면 되찾음', verdict((await docs(db))[SEOUL], 8));
  const [db2, S2] = await world('wh-limits2');
  for (let h = 0; h < 9 * 24 + 6; h++) { if (h > 8 * 24 + 14 && h < 9 * 24) continue; await S2.runWinterJob(db2, at(0, h + 0.25), f); }
  console.log(`ℹ️ 자정까지 복구되지 않으면 예보 없던 눈은 기록되지 않음 (설계대로): ${verdict((await docs(db2))[SEOUL], 8) ? '기록됨' : '기록 안 됨'}`);
}

const [a, b, c] = await Promise.all([steady(), visited(), gaps(), limits()]);
const points = [1.5, 2.2, 4.1, 4.95, 5.5, 6.7, 7.4, 8.8, 9.5, 11].map((d) => at(0, d * 24));
const rows = await Promise.all(points.map(async (t) => [await depthAt(a, t), await depthAt(b, t), await depthAt(c, t)]));
check('첫 접속 때 보이는 눈 높이 = 수시로 접속했을 때와 동일', rows.every(([x, y]) => Math.abs(x.depth - y.depth) < 1e-6 && x.snowing === y.snowing), rows.map(([x]) => x.depth.toFixed(1)).join(' · '));
check('누락이 있었던 경우도 마지막 상태가 같음', Math.abs(rows.at(-1)[0].depth - rows.at(-1)[2].depth) < 1e-6);
console.log(`\n${n - bad}/${n} 통과`);
process.exit(bad ? 1 : 0);
