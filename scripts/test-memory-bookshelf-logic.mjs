/**
 * 빈티지 책장 — 순수 로직 검증 (브라우저·Firebase 없이 실행)
 *
 * 사용법: node scripts/test-memory-bookshelf-logic.mjs
 * TypeScript 모듈은 jiti로 직접 불러온다 (Next 의존성에 포함).
 */
import { createJiti } from 'jiti';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
const shelf = await jiti.import(path.join(root, 'src/features/memory-bookshelf/index.ts'));
const scen = await jiti.import(path.join(root, 'src/preview/memory-bookshelf/scenarios.ts'));
const { buildBooks, planCompletions, assignDesign, BOOK_DESIGNS, layoutYear, interpolateThickness, getKstMonthKey, monthKeyOfGratitudeWeek, monthKeyOfIso, shelfRecordsFromDiaries, shelfRecordsFromQuestionDays } = shelf;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}
const KST = (s) => Date.parse(s + '+09:00');
const rec = (kind, monthKey, day = 5, extra = {}) => ({ id: `${kind}-${monthKey}-${day}-${Math.random()}`, kind, monthKey, dateKey: `${monthKey}-${String(day).padStart(2, '0')}`, label: 'x', sealed: false, pages: 2, ...extra });

// 1) 책 단위: (커플, 종류, 월) 하나, 개수 조건 없음
{
  const now = KST('2026-12-10T12:00:00');
  const records = [rec('DIARY', '2026-11'), rec('DIARY', '2026-11', 9), rec('QUESTION', '2026-11'), rec('GRATITUDE', '2026-12'), rec('DIARY', '2026-12')];
  const books = buildBooks({ coupleId: 'c1', records, nowMs: now });
  check('월·종류별로 한 권씩만 생성', books.length === 4, books.map((b) => b.id).join(', '));
  check('기록 1개만 있어도 책 생성', books.some((b) => b.id === 'c1:QUESTION:2026-11' && b.recordCount === 1));
  const ids = new Set(books.map((b) => b.id));
  check('책 ID 중복 없음', ids.size === books.length);
  check('지난달은 완성, 이번 달은 제작 중', books.find((b) => b.monthKey === '2026-11').status === 'COMPLETED' && books.find((b) => b.monthKey === '2026-12').status === 'IN_PROGRESS');
  const future = buildBooks({ coupleId: 'c1', records: [rec('DIARY', '2027-02')], nowMs: now });
  check('미래 월 기록으로 책을 만들지 않음', future.length === 0);
}

// 2) KST 월 경계
{
  check('KST 12/31 23:59 → 12월', getKstMonthKey(KST('2026-12-31T23:59:59')) === '2026-12');
  check('KST 1/1 00:00 → 1월 (UTC로는 아직 12/31)', getKstMonthKey(KST('2027-01-01T00:00:00')) === '2027-01');
  check('ISO(UTC) 기록 날짜를 KST 월로', monthKeyOfIso('2026-11-30T16:30:00.000Z') === '2026-12');
  const nov = buildBooks({ coupleId: 'c1', records: [rec('DIARY', '2026-12')], nowMs: KST('2026-12-31T23:59:00') });
  const jan = buildBooks({ coupleId: 'c1', records: [rec('DIARY', '2026-12')], nowMs: KST('2027-01-01T00:00:30') });
  check('월이 바뀌는 순간 앱을 열지 않아도 완성 상태로 계산', nov[0].status === 'IN_PROGRESS' && jan[0].status === 'COMPLETED');
}

// 3) 늦은 기록은 원래 월로
{
  check('감사일기: 월을 걸친 주(11/30 월~12/6 일)는 일요일의 월인 12월', monthKeyOfGratitudeWeek('2026-11-30') === '2026-12');
  check('감사일기: 11/23 월~11/29 일 주는 11월', monthKeyOfGratitudeWeek('2026-11-23') === '2026-11');
  const now = KST('2026-12-10T12:00:00');
  const before = buildBooks({ coupleId: 'c1', records: [rec('QUESTION', '2026-11', 3)], nowMs: now });
  const after = buildBooks({ coupleId: 'c1', records: [rec('QUESTION', '2026-11', 3), rec('QUESTION', '2026-11', 28)], nowMs: now });
  check('늦게 공개된 11월 질문은 11월 책에 합쳐짐 (새 책 없음)', after.length === 1 && after[0].recordCount === 2 && after[0].id === before[0].id);
  check('기록이 늘면 두께만 증가, 높이·디자인 고정', after[0].thickness > before[0].thickness && after[0].height === before[0].height && after[0].designId === before[0].designId);
}

// 4) 두께 보간
{
  const r = [0.05, 0.12];
  const t0 = interpolateThickness(1, r);
  const t1 = interpolateThickness(30, r);
  const t2 = interpolateThickness(500, r);
  check('두께는 최소~최대 사이에서 단조 증가', t0 >= r[0] && t0 < t1 && t1 < t2 && t2 <= r[1] + 1e-9, `${t0.toFixed(3)} < ${t1.toFixed(3)} < ${t2.toFixed(3)}`);
}

// 5) 디자인 배정
{
  check('디자인 20종 이상', BOOK_DESIGNS.length >= 20, `${BOOK_DESIGNS.length}종`);
  let sameMonthDup = 0;
  let nearRepeat = 0;
  let stable = true;
  for (const couple of ['c1', 'c2', 'preview-couple-warmth', 'zzz']) {
    const months = [];
    for (let y = 2024; y <= 2028; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
    const seq = [];
    for (const mk of months) {
      const ds = ['DIARY', 'QUESTION', 'GRATITUDE'].map((k) => assignDesign(couple, k, mk).id);
      if (new Set(ds).size !== 3) sameMonthDup++;
      seq.push(ds);
      if (assignDesign(couple, 'DIARY', mk).id !== ds[0]) stable = false;
    }
    // 연속 3개월 창(9권) 안에서 반복 없음
    for (let i = 0; i + 2 < seq.length; i++) {
      const w = seq.slice(i, i + 3).flat();
      if (new Set(w).size !== w.length) nearRepeat++;
    }
  }
  check('같은 달 세 권은 서로 다른 디자인', sameMonthDup === 0);
  check('가까운 3개월(9권) 안에서 디자인 반복 없음', nearRepeat === 0, `위반 ${nearRepeat}`);
  check('같은 입력이면 항상 같은 디자인 (새로고침 안정)', stable);
  const a = assignDesign('c1', 'DIARY', '2026-05').id;
  const b = assignDesign('c2', 'DIARY', '2026-05').id;
  const diffCouples = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'].filter((mk) => assignDesign('c1', 'DIARY', mk).id !== assignDesign('c2', 'DIARY', mk).id).length;
  check('커플마다 배정 순서가 다름', diffCouples >= 3, `${a} / ${b}`);
  const fields = ['cover', 'base', 'foil', 'pattern', 'spineLayout', 'bands', 'edge', 'height', 'thickness', 'corners'];
  check('모든 디자인에 재질·색·패턴·책등·박·밴드·단면·높이·두께·모서리 정의', BOOK_DESIGNS.every((d) => fields.every((f) => d[f] !== undefined)));
}

// 6) 완성 연출 계획
{
  const now = KST('2027-01-01T09:00:00');
  const books = buildBooks({ coupleId: 'c1', records: [rec('DIARY', '2026-12'), rec('QUESTION', '2026-12'), rec('DIARY', '2026-10')], nowMs: now });
  const plan = planCompletions(books, new Set(['c1:DIARY:2026-10']), now);
  check('지난달 책만 있으면 연출 대상', plan.animate.length === 2 && plan.quiet.length === 0);
  const plan2 = planCompletions(books, new Set(), now);
  check('오래 미접속(여러 달 미확인)은 조용히 정리', plan2.animate.length === 0 && plan2.quiet.length === 3);
  const plan3 = planCompletions(books, new Set(books.map((b) => b.id)), now);
  check('이미 본 연출은 반복하지 않음', plan3.animate.length === 0 && plan3.quiet.length === 0);
}

// 7) 레이아웃: 겹침 없음
{
  const now = KST('2026-12-10T12:00:00');
  const records = [];
  for (let m = 1; m <= 12; m++) for (const k of ['DIARY', 'QUESTION', 'GRATITUDE']) for (let d = 0; d < (m * 7 + k.length) % 25; d++) records.push(rec(k, `2026-${String(m).padStart(2, '0')}`, 1 + d));
  const books = buildBooks({ coupleId: 'c1', records, nowMs: now });
  const L = layoutYear(books.filter((b) => b.status === 'COMPLETED'), books.filter((b) => b.status === 'IN_PROGRESS'), { isCurrentYear: true, seed: 0.3 });
  let overlaps = 0;
  const byId = new Map(books.map((b) => [b.id, b]));
  const rows = new Map();
  for (const p of L.books) {
    if (p.display) continue;
    if (!rows.has(p.row)) rows.set(p.row, []);
    rows.get(p.row).push(p);
  }
  for (const list of rows.values()) {
    list.sort((a, b) => a.x - b.x);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      const gap = b.x - byId.get(b.id).thickness / 2 - (a.x + byId.get(a.id).thickness / 2);
      if (!b.lean && gap < -1e-6) overlaps++;
    }
  }
  check('12개월 36권 배치에서 세운 책끼리 겹침 없음', overlaps === 0, `행 ${rows.size}개`);
  check('이번 달 책은 독서대(표시 행)에', L.books.filter((p) => p.display).length === books.filter((b) => b.status === 'IN_PROGRESS').length);
  check('배치 순서가 시간순', L.books.filter((p) => !p.display).map((p) => byId.get(p.id).monthKey).every((m, i, arr) => i === 0 || arr[i - 1] <= m));
}

// 8) 봉인 경계 (어댑터)
{
  const SECRET = 'SECRET_TITLE_7f3a';
  const SECRET_BODY = 'SECRET_BODY_91bc';
  const sealedLabel = () => '봉인된 기록';
  const diaries = [
    { diaryId: 'd1', authorId: 'partner', title: SECRET, content: SECRET_BODY, createdAt: '2026-11-03T03:00:00Z', isWaxBroken: false, photos: ['p1', 'p2'] },
    { diaryId: 'd2', authorId: 'me', title: '내 일기', content: 'hello', createdAt: '2026-11-04T03:00:00Z' },
  ];
  const dr = shelfRecordsFromDiaries(diaries, (d) => d.authorId === 'me', sealedLabel);
  const dump = JSON.stringify(dr);
  check('미개봉 상대 교환일기: 제목·본문 미포함', !dump.includes(SECRET) && !dump.includes(SECRET_BODY));
  check('미개봉 상대 교환일기: 사진 수로 두께가 늘지 않음', dr[0].sealed && dr[0].pages === 2 && !dr[0].hasPhoto);
  const days = { '2026-11-05': { dateKey: '2026-11-05', questionId: 'q', answers: { partner: { text: SECRET_BODY } } } };
  const qr = shelfRecordsFromQuestionDays(days, 'me', () => '오늘 가장 웃겼던 순간은?', sealedLabel);
  check('공개 전 질문: 답변 미포함, 질문 문구만', !JSON.stringify(qr).includes(SECRET_BODY) && qr[0].sealed);
  // 프리뷰 시나리오의 마스킹 경계
  const list = scen.generateScenario('special', '2026-12', 10, 0.3);
  const masked = scen.toShelfRecords(list, 'A', false, sealedLabel);
  const secrets = list.filter((r) => r.pendingReveal && r.author !== 'A' && r.kind !== 'QUESTION');
  const leak = secrets.some((r) => masked.some((m) => m.label === r.label && m.label !== '봉인된 기록'));
  check('특수 시나리오: 미공개 상대 기록 라벨이 책장 데이터에 없음', secrets.length > 0 && !leak, `봉인 ${secrets.length}건`);
}

// 9) 시나리오 규모
{
  const y5 = scen.generateScenario('y5', '2026-12', 10, 0.3);
  const books = buildBooks({ coupleId: 'c1', records: scen.toShelfRecords(y5, 'A', true, () => ''), nowMs: KST('2026-12-10T12:00:00') });
  check('5년 시나리오 180권', books.length === 180, `${books.length}권`);
  const m12 = scen.generateScenario('gaps', '2026-12', 10, 0.3);
  const gb = buildBooks({ coupleId: 'c1', records: scen.toShelfRecords(m12, 'A', true, () => ''), nowMs: KST('2026-12-10T12:00:00') });
  check('일부 종류가 빠진 달 시나리오', gb.length < 36 && gb.length > 0, `${gb.length}권`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
