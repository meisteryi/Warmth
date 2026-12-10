/**
 * 우리의 우주 — 순수 로직 검증 (브라우저 · Firebase 없이 실행)
 *
 * 사용법: node scripts/test-our-universe-logic.mjs
 * 기준점 · 신규 교환일기만 인정 · 중복/재저장 방지 · 개봉 해제 · 순서 조립 · 감상 상태(개인) · 발사 · 탐험 ·
 * 봉인 보호 · 30단계 조립 사양(고유성) · 스크립트 존재 · 꾸미기 입력 정리
 */
import { createJiti } from 'jiti';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
const imp = (p) => jiti.import(path.join(root, p));
const P = await imp('src/features/our-universe/progress.ts');
const S = await imp('src/features/our-universe/stages.ts');
const A = await imp('src/features/our-universe/assemblySpec.ts');
const J = await imp('src/features/our-universe/journey.ts');
const C = await imp('src/features/our-universe/customization.ts');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const JW = 'jiwoo';
const HR = 'harin';
const T0 = Date.UTC(2026, 11, 1);
const diary = (id, author, kind = 'exchange', at = T0 + 3600e3, sealed = true) => ({
  diaryId: id, authorId: author, kind, createdAt: at, sealedAt: sealed ? at : null, openedAt: null,
  title: `제목 ${id}`, content: `비밀 내용 ${id}`, photos: [`p_${id}.jpg`],
});

// 1) 기준점: 시작 전 일기 72개는 제외, 시작 버튼 한 번만 반영
let s = P.createState([JW, HR]);
check('기본 디자인은 B', s.design === 'B' && S.DEFAULT_DESIGN === 'B');
const old = Array.from({ length: 72 }, (_, i) => `old_${i}`);
s = P.startProject(s, JW, old, T0);
const s2 = P.startProject(s, HR, ['x'], T0 + 10);
check('시작 기준점 고정 (72개)', s.baseline.count === 72 && s2 === s);
check('기존 일기는 인정 안 됨', P.countReason(s, diary('old_3', JW)) === 'baseline');
check('시작 전 작성 일기 제외', P.countReason(s, diary('pre', JW, 'exchange', T0 - 3600e3)) === 'before_start');
check('감사일기 제외', P.countReason(s, diary('g1', JW, 'gratitude')) === 'not_exchange');
check('오늘의 질문 제외', P.countReason(s, diary('q1', JW, 'question')) === 'not_exchange');
check('초안(미봉인) 제외', P.countReason(s, diary('dr', JW, 'exchange', T0 + 1, false)) === 'not_sealed');
check('구성원 외 제외', P.countReason(s, diary('z', 'stranger')) === 'not_member');

// 2) 봉인 → 부품, 수정·재저장 중복 없음
const d1 = diary('n1', JW);
s = P.onDiarySealed(s, d1);
const again = P.onDiarySealed(s, { ...d1, editedAt: T0 + 9e6 });
check('봉인하면 1단계 부품 획득', s.credits.length === 1 && s.credits[0].index === 1);
check('수정/재저장해도 중복 없음', again === s);

// 3) 개봉 → 해제 (작성자 본인 개봉은 무시)
check('미개봉 부품은 조립 불가', P.canAssemble(s, 1, HR) === 'locked');
check('작성자 본인 개봉은 해제 아님', P.onDiaryOpened(s, 'n1', JW, T0 + 5) === s);
s = P.onDiaryOpened(s, 'n1', HR, T0 + 5);
check('상대가 열면 해제', s.credits[0].unlockedAt === T0 + 5);
check('둘 다 조립 가능', P.canAssemble(s, 1, JW) === 'ok' && P.canAssemble(s, 1, HR) === 'ok');

// 4) 감상 상태: 작성자 제작 연출, 받는 사람 언박싱, 상대 조립은 다시 보기
const pj = P.pendingShows(s, JW).map((x) => x.type);
const ph = P.pendingShows(s, HR).map((x) => x.type);
check('작성자는 제작 연출 대기', pj.includes('crafted') && !pj.includes('unbox'));
check('받는 사람은 언박싱 대기', ph.includes('unbox') && !ph.includes('crafted'));
s = P.assemble(s, 1, HR, T0 + 6);
check('조립은 공유 상태', P.assembledUpTo(s) === 1 && s.credits[0].assembledBy === HR);
check('상대 조립 연출을 다시 볼 수 있음', P.pendingShows(s, JW).some((x) => x.type === 'assembled'));
check('조립한 사람은 감상 완료', !P.pendingShows(s, HR).some((x) => x.type === 'assembled'));
check('이미 조립한 단계 재조립 불가', P.canAssemble(s, 1, JW) === 'already');

// 5) 순서: 2·3단계 획득, 3단계 먼저 조립 불가 (작업대 대기열)
s = P.onDiarySealed(s, diary('n2', HR, 'exchange', T0 + 7200e3));
s = P.onDiarySealed(s, diary('n3', JW, 'exchange', T0 + 9000e3));
s = P.onDiaryOpened(s, 'n2', JW, T0 + 1e7);
s = P.onDiaryOpened(s, 'n3', HR, T0 + 1e7);
check('순서를 건너뛸 수 없음', P.canAssemble(s, 3, JW) === 'out_of_order');
check('작업대 대기열 2개', P.workbenchQueue(s).length === 2);
check('다음 조립 단계 = 2', P.nextAssemblable(s, JW) === 2);
check('쉬는 날 불이익 없음 (시간 경과와 무관)', P.canAssemble(s, 2, JW) === 'ok');

// 6) 30단계 완성 → 둘 다 준비해야 발사
let t = T0 + 2e7;
for (let i = 4; i <= 30; i++) {
  const author = i % 2 ? JW : HR;
  s = P.onDiarySealed(s, diary(`n${i}`, author, 'exchange', (t += 1000)));
  s = P.onDiaryOpened(s, `n${i}`, author === JW ? HR : JW, (t += 1000));
}
for (let i = 2; i <= 30; i++) s = P.assemble(s, i, i % 3 ? JW : HR, (t += 1000));
check('30단계 완성', P.assembledUpTo(s) === 30);
s = P.setLaunchReady(s, JW, (t += 1));
check('한 사람만 준비하면 발사 안 함', s.launch.launchedAt === null && !P.bothReady(s));
s = P.setLaunchReady(s, HR, (t += 1));
check('둘 다 준비하면 발사', s.launch.launchedAt !== null);
check('발사 연출은 개인별 감상', P.pendingShows(s, JW)[0]?.type === 'launch' && P.markLaunchViewed(s, JW).launch.viewed[HR] === false);

// 7) 탐험: 31~ 이벤트, 365 행성 이름
check('발사 직후 탐험 30', P.journeyCount(s) === 30);
s = P.onDiarySealed(s, diary('n31', JW, 'exchange', (t += 1000)));
s = P.onDiaryOpened(s, 'n31', HR, (t += 1000));
check('31번째 일기 → 탐험 31', P.journeyCount(s) === 31);
check('365 전에는 행성 이름 불가', P.setPlanetName(s, '하린지우') === s);
const evs = J.journeyEvents(400);
check('31~365 모든 탐험 이벤트 존재', [31, 32, 50, 100, 200, 365].every((n) => !!J.journeyEvent(n)), `${evs.length}개`);
const bodies = new Set(J.DESTINATIONS.map((d) => d.body));
check('달·화성·토성·새 행성 목적지', ['moon', 'mars', 'saturn', 'newworld'].every((b) => bodies.has(b)));

// 8) 봉인 보호: 상대가 열기 전 받는 사람에게 내용 노출 금지
{
  let q = P.createState([JW, HR]);
  q = P.startProject(q, JW, [], T0);
  const d = diary('sec', JW);
  q = P.onDiarySealed(q, d);
  const m = P.partMemory(q, 1, HR, { sec: d });
  check('봉인 일기 내용 비공개', m.sealed && m.title === null && m.content === null && m.photos.length === 0);
  const mine = P.partMemory(q, 1, JW, { sec: d });
  check('작성자 본인은 볼 수 있음', !mine.sealed && mine.content === d.content);
}

// 9) 30단계 조립 사양: 모두 존재, 서로 다른 조립 방식
{
  const specs = A.ASSEMBLY;
  check('조립 사양 30개', specs.length === 30 && specs.every((x, i) => x.stage === i + 1));
  const sig = specs.map((x) => x.steps.map((st) => st.kind).join('+') + '|' + x.anim.slice(0, 24));
  check('30단계 모두 고유한 연출', new Set(sig).size === 30);
  const combos = new Set(specs.map((x) => x.steps.map((st) => st.kind).join('+')));
  check('제스처 조합 다양성 (≥20종)', combos.size >= 20, `${combos.size}종`);
  const kinds = new Set(specs.flatMap((x) => x.steps.map((st) => st.kind)));
  const need = ['drag', 'twist', 'valve', 'torque', 'weld', 'pipe', 'lever', 'switches', 'hold', 'slider', 'trace'];
  check('요구된 조작 방식 모두 포함', need.every((k) => kinds.has(k)), [...kinds].join(','));
  check('모든 단계에 소리·햅틱·작동 테스트 기술', specs.every((x) => x.sounds.length && x.haptics.length && x.test));
  const src = fs.readFileSync(path.join(root, 'src/preview/our-universe/engine/assembly.ts'), 'utf8');
  const body = src.slice(src.indexOf('const SCRIPTS'));
  const missing = [];
  for (let n = 1; n <= 30; n++) if (!new RegExp(`\\n  ${n}: async`).test(body)) missing.push(n);
  check('1~30단계 전용 스크립트 존재', missing.length === 0, missing.length ? `누락 ${missing}` : '');
  // 스크립트가 사양의 단계 수만큼 제스처를 호출하는지
  const bad = [];
  for (let n = 1; n <= 30; n++) {
    const a = body.indexOf(`\n  ${n}: async`);
    const b = n < 30 ? body.indexOf(`\n  ${n + 1}: async`) : body.length;
    const chunk = body.slice(a, b);
    const used = new Set([...chunk.matchAll(/step\(n, (\d+)/g)].map((m) => Number(m[1])));
    const insert = /_insert\(/.test(chunk) ? 1 : 0; // _insert 가 0번(밀어 넣기)을 수행
    if (used.size + (insert && !used.has(0) ? 1 : 0) !== specs[n - 1].steps.length) bad.push(n);
  }
  check('스크립트 제스처 수 = 사양 단계 수', bad.length === 0, bad.length ? `불일치 ${bad}` : '');
}

// 10) 디자인 3종 · 꾸미기 입력 정리 (유료 재화 없음)
check('디자인 A·B·C 선택 가능', S.DESIGNS.map((d) => d.id).sort().join('') === 'ABC');
{
  const c = C.sanitizeCustom({ shipName: '  <b>아주아주아주아주아주아주긴이름입니다  ', initials: ['j·', 'h<script>'] });
  check('꾸미기 입력 정리', c.shipName.length <= 12 && !c.shipName.includes('<') && c.initials.join('') === 'JHS', JSON.stringify(c));
  const bad = C.sanitizeCustom({ initials: 'oops' });
  check('손상된 꾸미기 데이터 무시', bad.initials === undefined);
  const paid = fs.readFileSync(path.join(root, 'src/features/our-universe/customization.ts'), 'utf8');
  check('유료 재화·뽑기 없음', !/price|coin|gem|gacha|purchase|결제|뽑기/i.test(paid));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
