/**
 * 겨울 날씨 서버 검증.
 *   node scripts/test-winter-server.mjs                                 판정 · 시각 · 지역 계산 (통신 없음)
 *   firebase emulators:exec … "node scripts/test-winter-server.mjs"      + 저장 · 동시 실행 · 권한 (에뮬레이터, 모의 응답)
 *   KMA_LIVE=1 KMA_SERVICE_KEY=… node scripts/test-winter-server.mjs     + 실제 기상청 호출 (읽기만)
 */
import { createJiti } from 'jiti';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
const load = (f) => jiti.import(path.join(root, 'src/features/winter', f));
const K = await load('server/kma.ts');
const G = await load('server/grid.ts');
const S = await load('server/store.ts');
const T = await load('snowTimeline.ts');
const R = await load('regions.ts');
const rows = createRequire(import.meta.url)(path.join(root, 'src/features/winter/data/regions.json'));
let bad = 0, n = 0;
const check = (name, ok, d = '') => { n++; if (!ok) bad++; console.log(`${ok ? '✅' : '❌'} ${name}${d !== '' ? ' — ' + d : ''}`); };
const H = 3600000;
const at = (s) => Date.parse(s.replace(' ', 'T') + ':00+09:00');
const D = (d, h = 0) => at(`2027-01-${String(d).padStart(2, '0')} 00:00`) + h * H;
const ymd = (d) => `202701${String(d).padStart(2, '0')}`;
const pty = (d, hours) => Object.entries(hours).map(([h, v]) => ({ category: 'PTY', fcstDate: ymd(d), fcstTime: String(h).padStart(2, '0') + '00', fcstValue: String(v) }));
const full = (d, v = 0, over = {}) => pty(d, { ...Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, v])), ...over });
const obs = (v) => [{ category: 'PTY', obsrValue: String(v) }];
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// ── 발표시각
for (const [now, f, o] of [['2027-01-05 02:12', '2027010423', '2027010501'], ['2027-01-05 02:13', '2027010502', '2027010502'], ['2027-01-05 00:05', '2027010423', '2027010423'], ['2027-01-05 23:15', '2027010523', '2027010523'], ['2027-01-01 01:00', '2026123123', '2027010100']])
  check(`발표시각 ${now}`, K.forecastBase(at(now)) === f && K.observationBase(at(now)) === o, `${K.forecastBase(at(now))} / ${K.observationBase(at(now))}`);
// ── 코드 판정
for (const [v, want] of [[0, false], [1, false], [2, true], [3, true], [4, false]]) check(`단기예보 PTY ${v}`, K.judgeForecast(full(6, 0, { 14: v }), ymd(5))[ymd(6)] === want);
for (const [v, want] of [[0, 'none'], [1, 'none'], [2, 'snow'], [3, 'snow'], [4, 'none'], [5, 'none'], [6, 'flurry'], [7, 'flurry'], [-998, null]]) check(`초단기실황 PTY ${v}`, K.judgeObservation(obs(v)) === want);
{
  const j = K.judgeForecast([...pty(5, { 20: 0, 21: 0 }), ...pty(6, { 0: 0, 1: 0 }), ...pty(7, { 0: 0, 3: 3 }), ...full(4, 3)], ymd(5));
  check('오늘 남은 시간에 눈 없음 → 확정하지 않음', !(ymd(5) in j));
  check('일부 시간만 온 날: 눈 없음으로 확정하지 않음', !(ymd(6) in j));
  check('일부 시간만 와도 눈이 있으면 인정', j[ymd(7)] === true);
  check('지난 날짜는 무시', !(ymd(4) in j));
  check('강수확률 100%만으로는 눈이 아님', Object.keys(K.judgeForecast([{ category: 'POP', fcstDate: ymd(6), fcstTime: '1200', fcstValue: '100' }], ymd(5))).length === 0);
}
// ── 기록 반영
{
  const g0 = { nx: 60, ny: 127, days: {} };
  let g = G.applyForecast(g0, '2027010417', { [ymd(6)]: true }, D(4, 17.3));
  check('오래된 발표가 늦게 와도 되돌리지 않음', G.applyForecast(g, '2027010414', { [ymd(6)]: false }, D(4, 18)) === g);
  g = G.applyForecast(g, '2027010420', { [ymd(6)]: true }, D(4, 20.3));
  check('같은 판정은 한 번만 기록', g.days['2027-01-06'].f.length === 1);
  g = G.applyForecast(g, '2027010514', { [ymd(6)]: false }, D(5, 14.3));
  check('취소 기록 추가', g.days['2027-01-06'].f.length === 2 && g.days['2027-01-06'].f[1].snow === false);
  const a = G.applyObservation(g0, '2027010510', 'flurry', D(5, 10.3));
  check('눈날림 1시간: 눈 아님', !a.days['2027-01-05']?.o);
  check('눈날림 2시간 연속: 눈', G.applyObservation(a, '2027010511', 'flurry', D(5, 11.3)).days['2027-01-05']?.o === D(5, 11.3));
  check('눈날림 사이가 끊기면 눈 아님', !G.applyObservation(G.applyObservation(a, '2027010511', 'none', D(5, 11.3)), '2027010512', 'flurry', D(5, 12.3)).days['2027-01-05']?.o);
  check('자정 지나 확인된 어제 관측은 소급하지 않음', !G.applyObservation(g0, '2027010523', 'snow', D(6, 0.25)).days['2027-01-05']?.o);
  check('놓친 실황은 오늘 것만 최대 6시간', G.dueWork({ ...g0, oBase: '2027010401' }, D(5, 12.3)).observe.join() === ['07', '08', '09', '10', '11', '12'].map((h) => '20270105' + h).join());
  check('눈으로 확정된 날은 실황을 부르지 않음', G.dueWork({ ...g0, days: { '2027-01-05': { o: D(5, 9) } } }, D(5, 12.3)).observe.length === 0);
  check('21일 지난 기록 정리', Object.keys(G.prune({ ...g0, days: { '2026-12-01': {}, '2027-01-05': {} } }, D(6)).days).join() === '2027-01-05');
}
// ── 두 지역
const fcDay = (d) => ({ date: `2027-01-${String(d).padStart(2, '0')}`, forecast: [{ at: D(d - 2, 17), snow: true }] });
const two = (a, b, t) => T.snowAtSources([{ days: a }, { days: b }], t);
{
  const one = [[5, 0], [5, 12], [6, 0], [6, 12], [6, 23.9], [7, 6], [7, 18]];
  check('A만 눈 = B만 눈 = 둘 다 눈 (중복 적설 없음)', one.every(([d, h]) => { const r = [two([fcDay(6)], [], D(d, h)), two([], [fcDay(6)], D(d, h)), two([fcDay(6)], [fcDay(6)], D(d, h))]; return r.every((x) => near(x.depth, r[0].depth) && x.snowing === r[0].snowing); }));
  const e2 = (d, h) => two([fcDay(3)], [fcDay(4)], D(d, h));
  check('예시2: A 3일 · B 4일 → 2일 0시~4일 24시', e2(2, 0).snowing && e2(4, 23.99).snowing && !e2(5, 0).snowing && near(e2(4, 12).depth, 18));
  const e3 = (d, h) => two([fcDay(3)], [fcDay(5)], D(d, h));
  check('예시3: A 3일 · B 5일 → 끊기지 않고 5일까지', Array.from({ length: 96 }, (_, h) => e3(2, h)).every((x) => x.snowing) && !e3(6, 0).snowing);
  check('둘 다 맑음', !two([], [], D(5)).snowing);
  // 지역 변경
  const ch = (t) => T.snowAtSources([{ days: [fcDay(6)], from: 0, to: D(5, 18) }, { days: [], from: D(5, 18) }], t);
  check('지역 변경으로 조건이 사라지면 그때부터 융설', near(ch(D(5, 18)).depth, 6, 1e-3) && !ch(D(5, 18)).snowing && near(ch(D(6, 6)).depth, 3.3, 1e-3));
  const on = (t) => T.snowAtSources([{ days: [], from: 0, to: D(6, 15) }, { days: [fcDay(6)], from: D(6, 15) }], t);
  check('지역 변경으로 조건이 생기면 그때부터 적설', near(on(D(6, 15)).depth, 0) && near(on(D(6, 17)).depth, 3));
  const past = (t) => T.snowAtSources([{ days: [fcDay(3)], from: 0, to: D(5) }, { days: [], from: D(5) }], t);
  check('변경 전 강설은 소급해 바뀌지 않음', near(past(D(4, 6)).depth, two([fcDay(3)], [], D(4, 6)).depth));
  let worst = 0, down = 0, seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 150; k++) {
    const mk = () => Array.from({ length: 14 }, (_, i) => i + 3).filter(() => rnd() < 0.25).map((d) => (rnd() < 0.5 ? fcDay(d) : { date: fcDay(d).date, forecast: [{ at: D(d - 1, rnd() * 40), snow: true }] }));
    const cut = D(3, rnd() * 300); const A = mk(), B = mk(), C = mk();
    const src = [{ days: A, to: cut }, { days: C, from: cut }, { days: B }];
    let p = null;
    // 서버가 기간을 합치고 앱이 적설량을 계산하는 실제 방식 그대로
    const spans = T.mergeSpans(src, T.kstDay(D(3)) - 20, T.kstDay(D(3)) + 20);
    for (let h = 0; h < 400; h += 0.5) { const s = T.snowAtSpans(spans, D(3, h)); if (p) { worst = Math.max(worst, Math.abs(s.depth - p.depth)); if (s.snowing && p.snowing && s.depth < p.depth - 1e-9) down++; } p = s; }
  }
  check('무작위 두 지역 150벌: 강설 중 감소 0회, 30분에 0.8px 이하 변화', down === 0 && worst < 0.8, `${down}회, 최대 ${worst.toFixed(2)}px`);
}
// ── 방의 기준 지역
{
  const m = (grid) => ({ code: 'x', full: 'x', grid, at: 0 });
  check('둘 다 미설정 → 소공동', S.activeGrids({}).join() === '60_127');
  check('한 사람만 설정 → 그 지역만', S.activeGrids({ a: m('98_76') }).join() === '98_76');
  check('둘 다 설정 → 두 지역', S.activeGrids({ a: m('98_76'), b: m('59_126') }).length === 2);
  check('같은 격자 → 하나로', S.activeGrids({ a: m('60_127'), b: m('60_127') }).length === 1);
  check('떠난 사람의 지역은 제외', S.activeGrids({ a: m('98_76'), gone: m('52_38') }, ['a', 'b']).join() === '98_76');
}
// ── 지역 검색
{
  const all = rows.map(R.toRegion);
  const first = (q) => R.searchRegions(all, q)[0]?.full;
  check('지역 3,839개', all.length === 3839);
  check('서울 중구 소공동', first('소공동') === '서울특별시 중구 소공동');
  check('마포구 대흥동', first('마포구 대흥동') === '서울특별시 마포구 대흥동' && R.searchRegions(all, '대흥동').filter((r) => r.full.endsWith('대흥동')).length === 2);
  check('분당구 정자동 (붙여 쓴 시·구도 검색)', first('성남시 분당구 정자동')?.startsWith('경기도 성남시 분당구 정자'), first('분당구 정자동'));
  check('해운대구 우동 (행정동 우제1동)', first('해운대구 우동')?.includes('해운대구 우'), first('해운대구 우동'));
  check('부분 일치', R.searchRegions(all, '대흥').length >= 2 && R.searchRegions(all, '마포').length > 5);
  check('없는 지역', R.searchRegions(all, '뉴욕').length === 0);
  check('GPS → 가장 가까운 동', R.nearestRegion(all, 37.5597, 126.9792)?.full === '서울특별시 중구 소공동');
  check('해외 좌표는 거절', R.nearestRegion(all, 35.68, 139.76) === null);
}

// ── 저장소 (에뮬레이터)
if (process.env.FIRESTORE_EMULATOR_HOST) {
  const projectId = process.env.GCLOUD_PROJECT || 'demo-warmth';
  if (!projectId.startsWith('demo-')) throw new Error('demo- 프로젝트에서만 실행합니다');
  const req = createRequire(path.join(root, 'package.json'));
  const app = req('firebase-admin/app').initializeApp({ projectId }, 'winter-test');
  const db = req('firebase-admin/firestore').getFirestore(app);
  const wipe = async () => { for (const c of ['winterGrids', 'winterRooms', 'winterMeta', 'rooms']) for (const d of (await db.collection(c).get()).docs) await d.ref.delete(); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const mk = (o = {}) => { const log = []; const f = async (op, base, nx, ny) => { log.push(`${op === 'getVilageFcst' ? 'F' : 'O'}${base}@${nx}_${ny}`); await sleep(o.slow ?? 15); const r = o.on?.(op, base, nx, ny); if (r instanceof Error) throw r; return { items: r ?? (op === 'getVilageFcst' ? [...full(6), ...full(7)] : obs(0)), left: o.left ?? 9000 }; }; return [f, log]; };
  await wipe();
  {
    const [f, log] = mk({ on: (op) => (op === 'getVilageFcst' ? [...full(6, 0, { 9: 3 }), ...full(7)] : obs(0)) });
    await Promise.all(Array.from({ length: 12 }, () => S.refreshGrid(db, '60_127', D(5, 2.3), f)));
    check('같은 서버의 동시 요청 12개 → 예보 1회', log.filter((x) => x[0] === 'F').length === 1, log.join(' '));
    const before = log.length;
    check('새 발표 전 재요청은 호출하지 않음', (await S.refreshGrid(db, '60_127', D(5, 2.5), f)) === 'fresh' && log.length === before);
    await S.refreshGrid(db, '60_127', D(5, 5.3), f);
    check('다음 발표에서만 다시 호출', log.slice(before).filter((x) => x[0] === 'F').join() === 'F2027010505@60_127', log.slice(before).join(' '));
    const u = (await db.doc('winterMeta/usage').get()).data();
    check('호출 수 집계', u.calls === log.length && u.date === '20270105', JSON.stringify(u));
  }
  {
    await wipe();
    const [f, log] = mk({ slow: 300 });
    // 서버 두 대를 흉내 낸다: 같은 모듈을 따로 불러 메모리를 공유하지 않는다
    const other = await createJiti(import.meta.url, { moduleCache: false, alias: { '@': path.join(root, 'src') } }).import(path.join(root, 'src/features/winter/server/store.ts'));
    const rs = await Promise.all([S.refreshGrid(db, '60_127', D(5, 2.3), f), other.refreshGrid(db, '60_127', D(5, 2.3), f)]);
    check('서버 두 대의 동시 실행 → 한 곳만 호출', log.filter((x) => x[0] === 'F').length === 1 && rs.filter((r) => r === 'updated').length === 1, rs.join());
  }
  {
    await wipe();
    let down = true;
    const [f, log] = mk({ on: (op) => (down ? new K.KmaError('TIMEOUT') : op === 'getVilageFcst' ? [...full(6, 3), ...full(7)] : obs(0)) });
    await db.doc('winterGrids/60_127').set({ nx: 60, ny: 127, days: { '2027-01-06': { f: [{ at: D(4, 17), snow: true }] } }, fBase: '2027010423', oBase: '2027010501' });
    const r1 = await S.refreshGrid(db, '60_127', D(5, 2.3), f);
    const keep = (await db.doc('winterGrids/60_127').get()).data();
    check('호출 실패: 기존 판정 유지', r1 === 'failed' && keep.days['2027-01-06'].f.length === 1 && keep.fBase === '2027010423');
    const c = log.length;
    check('실패 직후에는 다시 부르지 않음', (await S.refreshGrid(db, '60_127', D(5, 2.35), f)) === 'waiting' && log.length === c);
    down = false;
    check('잠시 뒤 복구', (await S.refreshGrid(db, '60_127', D(5, 3.3), f)) === 'updated');
    const sp = await S.roomSpans(db, '612345', D(5, 12), ['a', 'b']);
    check('장기 장애: 아는 날짜까지만 내리고 융설', T.snowAtSpans(sp.spans, D(6, 23.9)).snowing && !T.snowAtSpans(sp.spans, D(7, 1)).snowing && T.snowAtSpans(sp.spans, D(8, 0)).depth === 0);
  }
  {
    await wipe();
    const [f, log] = mk({ left: 2000 });
    await S.refreshGrid(db, '60_127', D(5, 2.3), f);
    const c = log.length;
    check('남은 호출이 적으면 온기가 먼저 멈춤', (await S.refreshGrid(db, '60_127', D(5, 5.3), f)) === 'capped' && log.length === c);
    check('다음 날 다시 시작', (await S.refreshGrid(db, '60_127', D(6, 2.3), f)) === 'updated');
  }
  {
    await wipe();
    // 방 · 지역: 부산은 눈, 서울은 맑음. 한 지역만 실패
    const [f, log] = mk({ on: (op, b, nx) => (nx === 52 ? new K.KmaError('NETWORK') : op === 'getVilageFcst' ? [...full(6, 0, nx === 99 ? { 3: 2 } : {}), ...full(7)] : obs(0)) });
    await db.doc('rooms/612345').set({ members: ['a', 'b'] });
    const reg = (grid, full) => ({ code: '1', full, grid });
    await S.setMemberRegion(db, '612345', 'a', reg('99_75', '부산광역시 해운대구 우제1동'), ['a', 'b'], D(5, 1));
    await S.setMemberRegion(db, '612345', 'b', reg('60_127', '서울특별시 중구 소공동'), ['a', 'b'], D(5, 1.1));
    const job = await S.runWinterJob(db, D(5, 2.3), f);
    check('예약 작업: 쓰이는 격자만 한 번씩', job.grids === 2 && log.filter((x) => x[0] === 'F').length === 2, JSON.stringify(job));
    const sp = await S.roomSpans(db, '612345', D(5, 3), ['a', 'b']);
    check('한 곳만 눈이어도 강설', T.snowAtSpans(sp.spans, D(5, 3)).snowing);
    check('응답 구간에 지역 정보 없음', sp.spans.every((s) => Object.keys(s).sort().join() === 'from,kind,to'));
    await S.setMemberRegion(db, '612345', 'b', reg('52_38', '제주'), ['a', 'b'], D(5, 4));
    await S.runWinterJob(db, D(5, 5.3), f);
    const s2 = await S.roomSpans(db, '612345', D(5, 6), ['a', 'b']);
    check('한 지역 조회 실패: 정상 지역으로 계속', T.snowAtSpans(s2.spans, D(5, 6)).snowing);
    await S.setMemberRegion(db, '612345', 'a', null, ['a', 'b'], D(5, 8));
    const s3 = await S.roomSpans(db, '612345', D(5, 9), ['a', 'b']);
    check('눈 오는 지역 해제 → 그때부터 융설, 지난 구간은 유지', !T.snowAtSpans(s3.spans, D(5, 9)).snowing && T.snowAtSpans(s3.spans, D(5, 7.9)).snowing && T.snowAtSpans(s3.spans, D(5, 9)).depth > 1);
    const s4 = await S.roomSpans(db, '612345', D(5, 10), ['a', 'c']);
    check('상대가 떠나면 기본 지역으로', s4.grids.join() === '60_127');
    // 정리: b 가 방을 떠나면 b 의 지역도 지워지고, 남은 사람의 것은 그대로다
    await S.setMemberRegion(db, '612345', 'a', reg('99_75', '부산'), ['a', 'b'], D(5, 11));
    await S.setMemberRegion(db, '612345', 'b', reg('60_127', '서울'), ['a', 'b'], D(5, 11.1));
    await db.doc('rooms/612345').set({ members: ['a'] });
    check('정리는 자정대에만', (await S.runWinterJob(db, D(5, 12.3), f)).tidied === 0 && 'b' in (await db.doc('winterRooms/612345').get()).data().members);
    const td = await S.runWinterJob(db, D(6, 0.25), f);
    const left = (await db.doc('winterRooms/612345').get()).data();
    check('방을 떠난 사람의 지역 삭제 · 남은 사람 유지', td.tidied === 1 && Object.keys(left.members).join() === 'a', JSON.stringify(td));
    await S.setMemberRegion(db, '612345', 'a', null, ['a'], D(6, 1));
    await S.cleanRooms(db, D(6, 24));
    const mid = (await db.doc('winterRooms/612345').get()).data();
    await S.cleanRooms(db, D(28, 0.25));
    const end = (await db.doc('winterRooms/612345').get()).data();
    check('초기화: 지역 이름은 즉시, 지역 번호 이력은 21일 뒤 삭제', !Object.keys(mid.members).length && JSON.stringify(mid.history).includes('99_75') && !JSON.stringify(end).includes('99_75') && end.history.length === 1, JSON.stringify(end));
    check('바뀐 것이 없으면 쓰지 않음', (await S.cleanRooms(db, D(28, 1))).tidied === 0);
    await db.doc('rooms/612345').delete();
    const rm = await S.runWinterJob(db, D(6, 0.3), f);
    check('없어진 방의 지역 정보 삭제', rm.removed === 1 && !(await db.doc('winterRooms/612345').get()).exists);
  }
  {
    await wipe();
    // 동시 변경에도 두 사람 설정이 모두 남는다
    await Promise.all([S.setMemberRegion(db, '612345', 'a', { code: '1', full: 'A', grid: '99_75' }, ['a', 'b'], D(5, 1)), S.setMemberRegion(db, '612345', 'b', { code: '2', full: 'B', grid: '59_126' }, ['a', 'b'], D(5, 1))]);
    check('두 사람이 동시에 저장해도 둘 다 유지', Object.keys((await db.doc('winterRooms/612345').get()).data().members).sort().join() === 'a,b');
    // 여러 날 미접속: 예약 작업만 돌아도 기록이 이어진다
    const [f] = mk({ on: (op, b) => { const d = +b.slice(6, 8); return op === 'getVilageFcst' ? [0, 1, 2].flatMap((k) => full(d + k, [8, 9].includes(d + k) ? 3 : 0)) : obs(0); } });
    for (let h = 0; h < 24 * 6; h++) await S.runWinterJob(db, D(5, h + 0.3), f);
    const sp = await S.roomSpans(db, '612345', D(10, 12), ['a', 'b']);
    const x = T.snowAtSpans(sp.spans, D(10, 12));
    check('6일 미접속 뒤: 8·9일 눈과 이후 융설이 반영됨', near(x.depth, 18 * 0.55, 0.01) && !x.snowing, x.depth.toFixed(2));
    const reads = Array.from({ length: 5 }, () => S.roomSpans(db, '612345', D(10, 12), ['a', 'b']));
    check('반복 · 동시 조회해도 같은 값', (await Promise.all(reads)).every((q) => near(T.snowAtSpans(q.spans, D(10, 12)).depth, x.depth)));
    const u = (await db.doc('winterMeta/usage').get()).data();
    check('격자 2개의 하루 호출 수', u.calls <= 64, `마지막 날 ${u.calls}회`);
  }
  // 앱(클라이언트)에서 직접 접근 차단
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  for (const p of ['winterRooms/612345', 'winterGrids/60_127', 'winterMeta/usage']) {
    const u = `http://${host}/v1/projects/${projectId}/databases/(default)/documents/${p}`;
    const r = await fetch(u); const w = await fetch(u, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"fields":{}}' });
    check(`앱에서 ${p.split('/')[0]} 직접 읽기·쓰기 차단`, r.status === 403 && w.status === 403, `${r.status}/${w.status}`);
  }
  await wipe();
}
// ── 실제 기상청 (읽기만)
if (process.env.KMA_LIVE) {
  const now = Date.now();
  for (const [name, x, y] of [['서울 소공동', 60, 127], ['서산', 51, 110]]) {
    const r = await K.fetchKma('getVilageFcst', K.forecastBase(now), x, y);
    const j = K.judgeForecast(r.items, K.kstStamp(now).slice(0, 8));
    check(`[실제] 단기예보 ${name}`, r.items.length > 500 && Object.keys(j).length >= 2, `${K.forecastBase(now)} 발표, ${JSON.stringify(j)}, 남은 호출 ${r.left}`);
    const o = await K.fetchKma('getUltraSrtNcst', K.observationBase(now), x, y);
    check(`[실제] 초단기실황 ${name}`, K.judgeObservation(o.items) !== null, `${K.observationBase(now)} ${K.judgeObservation(o.items)}`);
  }
  const key = process.env.KMA_SERVICE_KEY; process.env.KMA_SERVICE_KEY = 'wrong';
  const e = await K.fetchKma('getVilageFcst', K.forecastBase(now), 60, 127).catch((x) => x);
  check('[실제] 잘못된 키: 오류에 키·주소가 없음', e instanceof Error && !/serviceKey|apis\.data|wrong/.test(String(e) + JSON.stringify(e)), e.code);
  process.env.KMA_SERVICE_KEY = key;
}
console.log(`${n - bad}/${n} 통과`);
process.exit(bad ? 1 : 0);
