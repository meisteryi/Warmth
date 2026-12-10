/**
 * 기억구슬 — 순수 로직 검증 (브라우저 · Firebase 없이 실행)
 *
 * 사용법: node scripts/test-memory-orbs-logic.mjs
 * 색 결정성 · 봉인 편지 마스킹 · 중복 방지 · 무작위 꺼내기 · 탄생 장부 · 물리(겹침/탈출) · 품질 히스테리시스
 */
import { createJiti } from 'jiti';
import path from 'path';
import { fileURLToPath } from 'url';

// localStorage 흉내 (장부 · 최근 꺼낸 기억)
const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
const imp = (p) => jiti.import(path.join(root, p));
const palette = await imp('src/features/memory-orbs/palette.ts');
const records = await imp('src/features/memory-orbs/records.ts');
const picker = await imp('src/features/memory-orbs/memoryPicker.ts');
const ledger = await imp('src/features/memory-orbs/birthLedger.ts');
const physics = await imp('src/features/memory-orbs/physics.ts');
const quality = await imp('src/features/memory-orbs/quality.ts');
const scen = await imp('src/preview/memory-orbs/scenarios.ts');
const { WEATHER_STAMPS } = await imp('src/types/diary.ts');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

// 1) 색 · 무늬: 같은 기록 ID → 항상 같은 구슬, 감정 스탬프 7종 모두 매핑
{
  const a = palette.orbLook('diary_abc', 'flutter');
  const b = palette.orbLook('diary_abc', 'flutter');
  check('같은 기록 ID → 같은 무늬 · 색 (결정적)', JSON.stringify(a) === JSON.stringify(b));
  const c = palette.orbLook('diary_abd', 'flutter');
  check('다른 기록 ID → 다른 무늬', JSON.stringify(a.seed) !== JSON.stringify(c.seed));
  const moods = WEATHER_STAMPS.map((s) => palette.moodFromStamp(s));
  check('감정 스탬프 7종 모두 고유 색 계열', new Set(moods).size === WEATHER_STAMPS.length && !moods.includes('none'), moods.join(','));
  check('스탬프 없음 → none', palette.moodFromStamp(null) === 'none');
  const allFinite = [...palette.ORB_MOODS, 'sealed'].every((m) => {
    const l = palette.orbLook('x', m);
    return [...l.colA, ...l.colB, ...l.colC, ...l.params].every(Number.isFinite);
  });
  check('모든 감정의 색 값이 유효한 숫자', allFinite);
  // 같은 감정끼리도 색 차이가 있되 계열은 유지 (색상환에서 멀리 벗어나지 않음)
  const sib = Array.from({ length: 30 }, (_, i) => palette.orbLook(`s${i}`, 'rainy').colA);
  const spread = Math.max(...sib.map((c) => c[0])) - Math.min(...sib.map((c) => c[0]));
  check('같은 감정 30개에도 미세한 색 차이', spread > 0.005, `R 범위 ${spread.toFixed(3)}`);
}

// 2) 봉인 편지: 제목 · 사진 · 감정이 레코드에 들어가지 않음
{
  const now = Date.parse('2026-12-10T12:00:00+09:00');
  const pieces = scen.toPieces(scen.buildScenario('mixed', now));
  const recs = pieces.map(records.orbRecordFromPiece);
  const sealed = recs.filter((r) => r.sealed);
  check('혼합 시나리오에 봉인 편지 존재', sealed.length > 0, `${sealed.length}개`);
  check('봉인 편지: 제목 · 사진 URL · 감정 없음', sealed.every((r) => r.title === '' && r.photoUrl === undefined && r.photoCount === 0 && r.mood === 'sealed'));
  const json = JSON.stringify(sealed);
  check('봉인 편지 레코드 직렬화에 원래 제목 · 사진 흔적 없음', !/sample:|\.jpg|비밀|붕어빵|노을/.test(json));
  check('봉인 편지: 사진 목록 없음 (photoUrls)', sealed.every((r) => r.photoUrls === undefined));
  const multi = recs.filter((r) => !r.sealed && (r.photoUrls?.length ?? 0) > 1);
  check('여러 장 기록: 대표 사진 = 첫 장 · 최대 5장', multi.length > 0 && multi.every((r) => r.photoUrl === r.photoUrls[0] && r.photoUrls.length <= records.MAX_ORB_PHOTOS), `${multi.length}개`);
  check('가짜 원본 사진을 가진 봉인 조각 → 레코드에 사진 없음', (() => {
    const r = records.orbRecordFromPiece({ id: 'x', title: '비밀', date: '', authorName: 'a', photoUrl: 'https://x/p.jpg', sealed: true, diary: { photos: ['https://x/p.jpg', 'https://x/q.jpg'] } });
    return r.photoUrl === undefined && r.photoUrls === undefined && r.photoCount === 0;
  })());
  check('열린 기록은 감정 · 제목 유지', recs.filter((r) => !r.sealed).every((r) => r.title.length > 0));
  const dup = records.dedupeRecords([...recs, ...recs.slice(0, 5)]);
  check('같은 diaryId 중복 → 구슬 하나', dup.length === recs.length);
  const sorted = records.sortForJar([...recs].reverse());
  check('오래된 기록이 먼저 (병 아래)', sorted.every((r, i) => i === 0 || Date.parse(sorted[i - 1].createdAt) <= Date.parse(r.createdAt)));
}

// 3) 기억 하나 꺼내보기: 봉인 제외 · 최근 것 회피 · 후보 부족 시에도 동작
{
  const mk = (n, sealedEvery = 0) =>
    Array.from({ length: n }, (_, i) => ({ id: `r${i}`, mood: 'sunny', sealed: sealedEvery > 0 && i % sealedEvery === 0, createdAt: '', dateLabel: '', title: 't', authorName: 'a', photoCount: 0 }));
  const recs = mk(20, 4);
  let okSealed = true;
  let recent = [];
  let repeatWithinWindow = false;
  for (let k = 0; k < 400; k++) {
    const r = picker.pickMemory(recs, recent);
    if (!r || r.sealed) okSealed = false;
    const win = picker.recentWindow(recs.filter((x) => !x.sealed).length);
    if (recent.slice(-win).includes(r.id)) repeatWithinWindow = true;
    recent = [...recent.filter((x) => x !== r.id), r.id].slice(-20);
  }
  check('봉인 편지는 절대 뽑히지 않음 (400회)', okSealed);
  check('최근 꺼낸 기억은 쉬게 함', !repeatWithinWindow, `창 크기 ${picker.recentWindow(15)}`);
  check('모두 봉인 → null', picker.pickMemory(mk(3, 1), []) === null);
  const one = mk(1);
  check('기억 1개 → 항상 그것', picker.pickMemory(one, ['r0'])?.id === 'r0');
  const two = mk(2);
  const p2 = picker.pickMemory(two, ['r1']);
  check('기억 2개 → 직전과 다른 것', p2?.id === 'r0');
  // 균등성: 확률형 보상이 아님 — 오래 돌리면 모든 후보가 비슷하게 나옴
  const counts = new Map();
  let rc = [];
  for (let k = 0; k < 6000; k++) {
    const r = picker.pickMemory(recs, rc);
    counts.set(r.id, (counts.get(r.id) ?? 0) + 1);
    rc = [...rc, r.id].slice(-20);
  }
  const vals = [...counts.values()];
  check('모든 기억이 비슷한 빈도 (희귀도 없음)', vals.length === 15 && Math.max(...vals) / Math.min(...vals) < 1.5, `min ${Math.min(...vals)} / max ${Math.max(...vals)}`);
  picker.pushRecent('t', 'a');
  picker.pushRecent('t', 'b');
  picker.pushRecent('t', 'a');
  check('최근 기록 저장: 같은 ID 는 뒤로 이동', JSON.stringify(picker.loadRecent('t')) === '["b","a"]');
}

// 4) 탄생 장부: 첫 실행은 연출 없음 · 새 기록만 · 한 번만
{
  const s = 'room1';
  check('첫 실행: 기존 구슬 연출 없음', ledger.findNewborns(s, ['a', 'b', 'c']).length === 0);
  check('새 기록만 탄생 대상', JSON.stringify(ledger.findNewborns(s, ['a', 'b', 'c', 'd'])) === '["d"]');
  ledger.markSeen(s, ['d']);
  check('본 뒤에는 다시 연출하지 않음', ledger.findNewborns(s, ['a', 'b', 'c', 'd']).length === 0);
  ledger.markSeen(s, ['d', 'd']);
  const raw = JSON.parse(store.get('warmth_orb_seen_room1'));
  check('장부 중복 저장 없음', raw.ids.filter((x) => x === 'd').length === 1);
  check('방(scope)별 장부 분리', ledger.findNewborns('room2', ['d']).length === 0 && ledger.findNewborns('room2', ['d', 'e'])[0] === 'e');
  store.set('warmth_orb_seen_room3', '{깨진 json');
  check('깨진 장부 → 안전하게 초기화', ledger.findNewborns('room3', ['x']).length === 0);
}

// 5) 물리: 30 · 62 · 100 · 365개 — 겹침 · 병 밖 탈출 없음, 흔든 뒤에도
{
  for (const n of [1, 30, 62, 100, 365]) {
    const ph = new physics.OrbPhysics();
    const ids = Array.from({ length: n }, (_, i) => `jh_${i}`);
    const t0 = performance.now();
    ph.setBodies(ids);
    const settleMs = performance.now() - t0;
    const d0 = ph.diagnostics();
    ph.triggerShake(1.4);
    let steps = 0;
    for (; steps < 60 * 12 && ph.update(1 / 60); steps++);
    const d1 = ph.diagnostics();
    check(
      `${n}개: 겹침 · 탈출 없음 (안착 · 흔든 뒤)`,
      d0.outside === 0 && d1.outside === 0 && d0.maxOverlap < 0.06 && d1.maxOverlap < 0.06,
      `안착 ${settleMs.toFixed(0)}ms · 겹침 ${(d1.maxOverlap * 100).toFixed(1)}% · 흔든 뒤 ${steps}프레임 만에 정지(${d1.sleeping}/${n} 잠듦)`
    );
  }
  // 같은 ID 집합 → 같은 배치 (재진입 시 구슬이 제자리)
  const ids = Array.from({ length: 30 }, (_, i) => `k${i}`);
  const p1 = new physics.OrbPhysics();
  const p2 = new physics.OrbPhysics();
  p1.setBodies(ids);
  p2.setBodies(ids);
  check('같은 기록 → 같은 배치 (재진입 결정성)', p1.bodies.every((b, i) => Math.abs(b.x - p2.bodies[i].x) < 1e-9 && Math.abs(b.y - p2.bodies[i].y) < 1e-9));
  // 새 기록 1개 추가: 기존 구슬은 자리 유지
  const keep = new Map(p1.bodies.map((b) => [b.id, b]));
  const before = p1.bodies.map((b) => [b.x, b.y, b.z]);
  p1.setBodies([...ids, 'new'], keep, new Set(['new']));
  const moved = p1.bodies.slice(0, 30).filter((b, i) => Math.hypot(b.x - before[i][0], b.y - before[i][1], b.z - before[i][2]) > 0.05).length;
  check('새 구슬 추가 시 기존 구슬 자리 유지', moved === 0, `${moved}개 이동`);
  const fast = new physics.OrbPhysics();
  fast.setBodies(ids);
  fast.drop(ids[0], 0, 4.2, 0, -40);
  for (let k = 0; k < 600 && fast.update(1 / 30); k++);
  check('빠르게 떨어져도 바닥 · 벽 관통 없음', fast.diagnostics().outside === 0);
}

// 6) 적응형 품질: 느리면 낮추고, 빨라져도 바로 올리지 않음(히스테리시스), 진동하면 고정
{
  const q = new quality.AdaptiveQuality(1);
  let t = 0;
  for (let k = 0; k < 200; k++) q.sample((t += 40), 40);
  const lowered = q.tier;
  check('프레임 40ms 지속 → 품질 낮춤', lowered > 1, `tier ${lowered}`);
  for (let k = 0; k < 100; k++) q.sample((t += 8), 8);
  check('빨라져도 즉시 올리지 않음 (8초 대기)', q.tier === lowered);
  for (let k = 0; k < 1500; k++) q.sample((t += 8), 8);
  check('충분히 빠른 상태가 이어지면 한 단계씩 올림', q.tier < lowered, `tier ${q.tier}`);
  const q2 = new quality.AdaptiveQuality(1);
  let t2 = 0;
  for (let cycle = 0; cycle < 6; cycle++) {
    for (let k = 0; k < 120; k++) q2.sample((t2 += 40), 40);
    for (let k = 0; k < 1400; k++) q2.sample((t2 += 8), 8);
  }
  check('오르내림이 반복되면 품질 고정', q2.locked === true);
  q2.force(4);
  check('강제 지정 시 해당 단계', q2.current.name === quality.QUALITY_TIERS[4].name);
}

// 7) 프리뷰 데이터: 가상 커플만 · 실제 사용자 ID 없음
{
  const now = Date.parse('2026-12-10T12:00:00+09:00');
  const all = ['one', 'five', 'thirty', 'mixed', 'hundred', 'y365', 'year'].flatMap((id) => scen.buildScenario(id, now));
  const authors = new Set(all.map((d) => d.diary.authorId));
  check('프리뷰는 가상 커플(지우 · 하린)만', [...authors].every((a) => a.startsWith('uid_preview_')), [...authors].join(','));
  check('사진은 프리뷰 번들 사진만 (외부 URL 없음)', all.every((d) => d.diary.photos.every((p) => /\/photos\/[a-z-]+\.jpg$/.test(p) && !/^https?:/.test(p))));
  const withPhoto = all.filter((d) => d.diary.photos.length > 0).length / all.length;
  check('사진 있는 기록 비율 (실제 앱과 비슷하게 40~75%)', withPhoto > 0.4 && withPhoto < 0.75, `${Math.round(withPhoto * 100)}%`);
  const year = scen.buildScenario('year', now);
  check('1년 시나리오: 12~13개 월별 병', new Set(year.map((d) => d.monthKey)).size >= 12);
  check('시나리오 개수', scen.buildScenario('y365', now).length === 365 && scen.buildScenario('empty', now).length === 0);
}

// 8) 디자인 C1/C2/C3: C1 은 기존 C 그대로 (새 효과 0), C3 만 병 속 사진 투영
{
  const designs = await imp('src/features/memory-orbs/designs.ts');
  const c1 = designs.tuningOf('C1');
  check('C1 = 기존 C (광택 · 맑음 · 반짝임 · 사진 투영 0)', c1.gloss === 0 && c1.clear === 0 && c1.glint === 0 && c1.photo === 0);
  check('C2 는 사진 투영 없음 · C3 만 투영', designs.tuningOf('C2').photo === 0 && designs.tuningOf('C3').photo > 0);
  check('모든 디자인이 같은 조절값 키', designs.ORB_DESIGN_IDS.every((id) => Object.keys(designs.tuningOf(id)).sort().join() === Object.keys(c1).sort().join()));
}

// 9) 운영 확정값 (사용자 iPhone 튜닝) · 썸네일 경로 규칙
{
  const designs = await imp('src/features/memory-orbs/designs.ts');
  const want = { clarity: 0.15, rough: 0.15, ior: 1.54, irid: 0.64, core: 1.25, density: 0.74, stars: 0.27, starSize: 1.0, twinkle: 1.6, flow: 0.5, glow: 1.1, env: 1.0, opal: 0.13, ribbon: 0.97, nebula: 1.29, sat: 1.3, through: 0.62, jarOpacity: 0.5, gloss: 1.0, clear: 0.81, glint: 1.0, photo: 0.88 };
  const c3 = designs.tuningOf('C3');
  const diff = Object.keys(want).filter((k) => c3[k] !== want[k]);
  check('운영 기본 = C3 · 사용자 확정값 22개 정확히 일치', designs.DEFAULT_ORB_DESIGN === 'C3' && diff.length === 0 && Object.keys(c3).length === 22, diff.join(','));
  const tp = await imp('src/lib/photoThumbPath.ts');
  check('썸네일 경로: 원본 → _t.jpg', tp.thumbPathFor('rooms/612345/photos/photo_1_abc.jpg') === 'rooms/612345/photos/photo_1_abc_t.jpg');
  check('썸네일 경로: 이미 썸네일 · 다른 폴더는 대상 아님', tp.thumbPathFor('rooms/612345/photos/photo_1_abc_t.jpg') === null && tp.thumbPathFor('rooms/612345/gratitude/x.jpg') === null && tp.thumbPathFor('users/a/photos/x.jpg') === null);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
