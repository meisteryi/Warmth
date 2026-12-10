/**
 * 오늘의 발견 질문 데이터·출제 로직 검증 (브라우저 불필요)
 *
 * 사용법: node scripts/test-daily-discovery-data.mjs
 * - 순수 TS 모듈(types/questions/schedule/rules)을 임시 폴더에 CommonJS로 컴파일한 뒤 검사한다.
 */
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'warmth-discovery-'));
const files = ['types', 'questions', 'schedule', 'rules', 'archive'].map((f) => path.join(root, 'src/features/daily-discovery', `${f}.ts`));
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
execFileSync(process.execPath, [tscBin, '--outDir', out, '--module', 'commonjs', '--target', 'es2020', '--skipLibCheck', '--strict', ...files], {
  stdio: 'inherit',
});

const require = createRequire(path.join(out, 'x.js'));
const Q = require('./questions.js');
const S = require('./schedule.js');
const R = require('./rules.js');
const A = require('./archive.js');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// 1. 데이터
const report = Q.validateQuestionBank();
check('총 200개', report.total === 200, String(report.total));
check(
  '카테고리별 70/50/50/30',
  report.byCategory.TASTE === 70 && report.byCategory.ROMANCE === 50 && report.byCategory.LIFE_VALUES === 50 && report.byCategory.DREAMS === 30,
  JSON.stringify(report.byCategory)
);
check('중복 ID·중복 문구·누락 번호·번역 누락·사진 미션 없음', report.problems.length === 0, report.problems.join(', '));
check('성인 전용은 질문 단위 (연애 카테고리 내 일부만)', report.adultCount > 0 && report.adultCount < 50, `${report.adultCount}개`);
check('카테고리 메타에 사진 미션 없음', !('PHOTO_MISSION' in Q.DISCOVERY_CATEGORIES));
const ids = Q.DISCOVERY_QUESTION_BANK.map((q) => q.id);
check('ID 형식 고정 (prefix-001)', ids.every((id) => /^(taste|romance|values|dreams)-\d{3}$/.test(id)));
check('원문 번호 순서 = 카테고리 순서', Q.DISCOVERY_QUESTION_BANK.every((q, i) => q.no === i + 1));
check('검색: 한국어', Q.searchDiscoveryQuestions('향수').some((q) => q.no === 5));
check('검색: 영어', Q.searchDiscoveryQuestions('honeymoon').some((q) => q.no === 180));
check('검색: 번호', Q.searchDiscoveryQuestions('200')[0]?.no === 200);

// 2. 출제 로직
const rot = {};
Q.DISCOVERY_ROTATION.forEach((c) => (rot[c] = (rot[c] || 0) + 1));
check('20일 순환 7:5:5:3', rot.TASTE === 7 && rot.ROMANCE === 5 && rot.LIFE_VALUES === 5 && rot.DREAMS === 3, JSON.stringify(rot));
const n = Q.DISCOVERY_ROTATION.length;
check(
  '순환표에서 같은 카테고리 연속 없음(경계 포함)',
  Q.DISCOVERY_ROTATION.every((c, i) => c !== Q.DISCOVERY_ROTATION[(i + 1) % n])
);

function simulate(days, adultAllowed, seed = 'couple-x') {
  const used = [];
  const seq = [];
  let key = '2026-12-01';
  for (let i = 0; i < days; i++) {
    const q = S.pickQuestionForDate(key, { adultAllowed, usedQuestionIds: used, coupleSeed: seed });
    used.push(q.id);
    seq.push(q);
    key = S.addDaysToDateKey(key, 1);
  }
  return seq;
}

const noConsent = simulate(365, false);
check('미동의: 1년 동안 성인 질문 0건', noConsent.every((q) => !q.isAdult));
const consecutive = (seq, pred) => seq.some((q, i) => i > 0 && pred(q) && pred(seq[i - 1]));
check('결혼·가치관 질문 연속 출제 없음 (1년)', !consecutive(noConsent, (q) => q.category === 'LIFE_VALUES'));
check('연애 질문 연속 출제 없음 (1년)', !consecutive(noConsent, (q) => q.category === 'ROMANCE'));
const first100 = noConsent.slice(0, 100).map((q) => q.id);
check('100일 동안 중복 출제 없음', new Set(first100).size === 100);

const withConsent = simulate(365, true);
check('동의 시 성인 질문 출제됨', withConsent.some((q) => q.isAdult), `${withConsent.filter((q) => q.isAdult).length}건/365일`);
check('성인 질문 연속 출제 없음 (1년)', !consecutive(withConsent, (q) => q.isAdult));
const romanceSeq = withConsent.filter((q) => q.category === 'ROMANCE');
check('연애 출제 중 성인 질문이 두 번 연달아 나오지 않음', !consecutive(romanceSeq, (q) => q.isAdult));
const first200 = withConsent.slice(0, 200).map((q) => q.id);
check('동의 시 200일 동안 200문항 모두 1회씩 출제', new Set(first200).size === 200, `${new Set(first200).size}개`);

const a = S.pickQuestionForDate('2026-12-24', { adultAllowed: false, usedQuestionIds: ['taste-001'], coupleSeed: 'c1' });
const b = S.pickQuestionForDate('2026-12-24', { adultAllowed: false, usedQuestionIds: ['taste-001'], coupleSeed: 'c1' });
check('같은 커플·같은 날짜·같은 이력 → 같은 questionId (재실행해도 동일)', a.id === b.id, a.id);

// 3. 답변 규칙
const anyQ = Q.DISCOVERY_QUESTION_BANK[0];
check('텍스트만으로 제출 가능', R.validateDiscoveryDraft(anyQ, { text: '답변', photos: [], link: null }).ok);
check('빈 답변은 제출 불가', !R.validateDiscoveryDraft(anyQ, { text: '  ', photos: [], link: null }).ok);
check('링크 정규화', R.normalizeDiscoveryLink('www.example.com/a') === 'https://www.example.com/a');
const day = { dateKey: '2026-12-09', questionId: anyQ.id, deliveredAt: '', answers: {}, revealedAt: null, revealedByDiaryId: null };
check('공개 전 상대 답변 비노출', R.getVisiblePartnerAnswer({ ...day, answers: { p: { memberId: 'p' } } }, 'p') === null);
const revealed = R.revealDiscoveryOnDiaryOpen(day, { diaryId: 'd1', discoveryDateKey: '2026-12-09' }, 'now');
check('일기 개봉 시 공개', R.isDiscoveryRevealed(revealed));
check('다른 날짜 일기 개봉으로는 공개 안 됨', !R.isDiscoveryRevealed(R.revealDiscoveryOnDiaryOpen(day, { diaryId: 'd2', discoveryDateKey: '2026-12-10' }, 'now')));
check('공개 이후 새 답변 불가', !R.canAnswerDiscovery(revealed, 'me'));

// 4. 질문 봉투 개봉 (사용자별, 답변 공개와 별개)
const withPartnerAnswer = { ...day, answers: { p: { memberId: 'p', status: 'SEALED', text: '비밀' } } };
check('도착 직후에는 두 사람 모두 미개봉', !R.isQuestionOpenedBy(day, 'me') && !R.isQuestionOpenedBy(day, 'p'));
const openedByMe = R.markQuestionOpened(withPartnerAnswer, 'me', 't1');
check('내가 열면 나만 개봉', R.isQuestionOpenedBy(openedByMe, 'me') && !R.isQuestionOpenedBy({ ...openedByMe, answers: {} }, 'p'));
check('질문을 열어도 답변은 공개되지 않음', !R.isDiscoveryRevealed(openedByMe) && R.getVisiblePartnerAnswer(openedByMe, 'p') === null);
check('이미 연 질문은 다시 열어도 기록 유지', R.markQuestionOpened(openedByMe, 'me', 't2') === openedByMe);
check('답변(건너뛰기 포함)을 했다면 개봉된 것으로 간주', R.isQuestionOpenedBy(withPartnerAnswer, 'p'));

// 5. 서재 문답집 (시청자 기준 마스킹 · 보존)
const SECRET = '상대방만아는비밀답변';
const ans = (memberId, text, status = 'SEALED') => ({ memberId, status, text, photos: [], link: null, sealedAt: 't' });
const q1 = Q.DISCOVERY_QUESTION_BANK.find((q) => q.category === 'LIFE_VALUES');
const q2 = Q.DISCOVERY_QUESTION_BANK.find((q) => q.category === 'TASTE');
const days = {
  '2026-12-01': { dateKey: '2026-12-01', questionId: q1.id, deliveredAt: '', answers: { me: ans('me', '내 답 하나'), p: ans('p', '공개된 상대 답') }, revealedAt: 'r', revealedByDiaryId: 'diary-1', questionOpenedAt: { me: 't' } },
  '2026-12-02': { dateKey: '2026-12-02', questionId: q2.id, deliveredAt: '', answers: { me: ans('me', '내 봉인 답'), p: ans('p', SECRET) }, revealedAt: null, revealedByDiaryId: null, questionOpenedAt: { me: 't' } },
  '2026-11-20': { dateKey: '2026-11-20', questionId: q2.id, deliveredAt: '', answers: { p: ans('p', SECRET) }, revealedAt: null, revealedByDiaryId: null },
  '2026-11-21': { dateKey: '2026-11-21', questionId: q1.id, deliveredAt: '', answers: { me: ans('me', '', 'SKIPPED'), p: ans('p', '혼자 답함') }, revealedAt: 'r', revealedByDiaryId: 'diary-2' },
};
const entries = A.buildQuestionArchive(days, { myId: 'me', partnerId: 'p' });
check('문답집 최신 날짜순 정렬', entries.map((e) => e.dateKey).join(',') === '2026-12-02,2026-12-01,2026-11-21,2026-11-20');
check('봉인된 상대 답변은 기록 어디에도 없음', !JSON.stringify(entries).includes(SECRET));
check('봉인 기록도 보관되며 상대는 완료 여부만', entries[0].partner === null && entries[0].partnerState === 'SEALED_DONE' && entries[0].mine.text === '내 봉인 답');
check('공개된 기록은 두 사람 답 + 연결 일기', entries[1].partner.text === '공개된 상대 답' && entries[1].linkedDiaryId === 'diary-1');
check('봉인 기록에는 연결 일기 미노출', entries[0].linkedDiaryId === null);
check('열지 않은 질문은 문구·카테고리 비노출', entries[3].question === null);
check('검색: 봉인된 상대 답변으로는 찾을 수 없음', A.filterQuestionArchive(entries, { query: SECRET }).length === 0);
check('검색: 공개된 답변·질문 문구로 검색', A.filterQuestionArchive(entries, { query: '공개된 상대' }).length === 1 && A.filterQuestionArchive(entries, { query: q1.prompt.slice(0, 6) }).length >= 1);
check('검색: 공개 전 내 답변은 검색 대상 아님', A.filterQuestionArchive(entries, { query: '내 봉인' }).length === 0);
check('카테고리·월 필터', A.filterQuestionArchive(entries, { category: 'TASTE' }).length === 1 && A.filterQuestionArchive(entries, { monthKey: '2026-11' }).length === 2);
const sum = A.summarizeQuestionArchive(entries);
check('함께 답한 질문 수 = 공개 + 둘 다 답함 (건너뜀 제외)', sum.answeredTogether === 1 && sum.total === 4 && sum.sealed === 2, JSON.stringify(sum));
check('월별 목록', A.listArchiveMonths(entries).map((m) => `${m.monthKey}:${m.count}`).join(',') === '2026-12:2,2026-11:2');
const snapDay = { ...days['2026-12-01'], questionSnapshot: { ...A.snapshotQuestion(q1), prompt: '출제 당시 문구' } };
check('출제 당시 문구 스냅샷 우선 (질문 은행 수정과 무관)', A.resolveDayQuestion(snapDay).prompt === '출제 당시 문구' && A.resolveDayQuestion(days['2026-12-01']).prompt === q1.prompt);
const before = JSON.stringify(days);
A.buildQuestionArchive(days, { myId: 'p', partnerId: 'me' });
check('문답집 생성은 원본 기록을 변경하지 않음', JSON.stringify(days) === before);
const partnerView = A.buildQuestionArchive(days, { myId: 'p', partnerId: 'me' });
check('상대 시점에서도 내 봉인 답변 비노출', !JSON.stringify(partnerView).includes('내 봉인 답'));

// 공개 규칙 회귀 (12/10 운영 사례)
{
  const ms = (k, h, m = 0) => S.kstTimestamp(k, h, m);
  const ans = (uid, at) => ({ memberId: uid, status: 'SEALED', text: '', photos: [], link: null, sealedAt: new Date(at).toISOString() });
  const day = (k, answers) => ({ dateKey: k, questionId: 'q', deliveredAt: '', revealedAt: null, revealedByDiaryId: null, answers });
  const both = day('2026-12-10', { a: ans('a', ms('2026-12-10', 18, 22)), b: ans('b', ms('2026-12-10', 18, 50)) });
  const one = day('2026-12-10', { a: ans('a', ms('2026-12-10', 18, 22)) });
  const openMs = ms('2026-12-11', 0, 43);
  const diary = { diaryId: 'n', discoveryDateKey: '2026-12-09' };
  check('공개 회귀: 진행 중이어도 두 사람 모두 답했으면 개봉 시 함께 공개', R.selectDaysToRevealOnDiaryOpen([both], diary, openMs).carryOver.join() === '2026-12-10');
  check('공개 회귀: 진행 중 + 한 사람만 답함 → 공개 안 함 (계속 답할 수 있음)', R.selectDaysToRevealOnDiaryOpen([one], diary, openMs).carryOver.length === 0);
  check('공개 회귀: 연결된 미개봉 편지가 있으면 이월 안 함', R.selectDaysToRevealOnDiaryOpen([both], diary, openMs, ['2026-12-10']).carryOver.length === 0);
  const openedN = [{ diaryId: 'n', linkedKey: '2026-12-09', openedAt: new Date(openMs).toISOString() }];
  check('복구: 두 사람 답변 뒤 개봉된 편지 → 공개 대상', JSON.stringify(R.selectDaysToRecover([both], openedN)) === JSON.stringify([{ dateKey: '2026-12-10', diaryId: 'n' }]));
  check('복구: 한 사람만 답한 날은 대상 아님', R.selectDaysToRecover([one], openedN).length === 0);
  check('복구: 답변 전에 개봉된 다른 날 편지는 근거 아님', R.selectDaysToRecover([both], [{ diaryId: 'x', linkedKey: '2026-12-09', openedAt: new Date(ms('2026-12-10', 18, 30)).toISOString() }]).length === 0);
  check('복구: 그날 연결 편지가 08:00 이후 개봉됐으면 대상', R.selectDaysToRecover([both], [{ diaryId: 'l', linkedKey: '2026-12-10', openedAt: new Date(ms('2026-12-10', 9)).toISOString() }])[0]?.diaryId === 'l');
  check('복구: 08:00 전 개봉 편지는 근거 아님', R.selectDaysToRecover([both], [{ diaryId: 'l', linkedKey: '2026-12-10', openedAt: new Date(ms('2026-12-10', 7, 55)).toISOString() }]).length === 0);
  check('복구: 연결된 미개봉 편지가 있으면 보류', R.selectDaysToRecover([both], openedN, ['2026-12-10']).length === 0);
  check('복구: 이미 공개된 날은 대상 아님', R.selectDaysToRecover([{ ...both, revealedAt: 'x' }], openedN).length === 0);
}

fs.rmSync(out, { recursive: true, force: true });
const failed = results.filter((x) => !x).length;
console.log(`\n결과: ${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
