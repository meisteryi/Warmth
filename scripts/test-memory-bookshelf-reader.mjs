/**
 * 빈티지 책장 — 책 읽기 본문 구성·조판 검증 (브라우저·Firebase 없이)
 *
 * 사용법: node scripts/test-memory-bookshelf-reader.mjs
 * 글자 폭은 고정 비율 측정기(한글 1em · 라틴 0.55em)로 대신한다. 실제 화면 폭 측정은 프리뷰 E2E 에서 검증.
 */
import { createJiti } from 'jiti';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
const R = await jiti.import(path.join(root, 'src/features/memory-bookshelf/reader/index.ts'));
const { paginateBook, wrapText, getReaderCopy, readerRecordFromDiary, readerRecordFromQuestion, readerRecordFromGratitudeWeek, ROLE_SPECS, PAGE_MARGIN, spreadOfPage, spreadPages, spreadCount } = R;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
}

// 고정 비율 측정기
const measure = (text, role) => {
  const s = ROLE_SPECS[role].size;
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (/\s/.test(ch)) w += s * 0.3;
    else if (c > 0x2e80) w += s * 1.0;
    else w += s * 0.56;
  }
  return w;
};

const people = { me: { id: 'u_a', name: '지우' }, partner: { id: 'u_b', name: '하린' } };
const PARA_KO = '오늘은 퇴근길에 비가 와서 우산을 같이 쓰고 걸었다. 신호등 앞에서 네가 내 쪽으로 우산을 기울이는 걸 보고 괜히 웃음이 났어.';
const PARA_EN = 'We kept saying “just one more song” until the café closed. It was the best kind of small, ordinary evening.';
const longBody = Array.from({ length: 34 }, (_, i) => (i % 5 === 4 ? PARA_EN : PARA_KO) + (i % 7 === 0 ? '\n' : '')).join('\n');
const unbroken = '띄어쓰기없이아주길게이어진문장'.repeat(12);
const url = 'https://example.com/our-little-trip/2026/11/' + 'very-long-path-segment-'.repeat(8) + '?ref=warmth';
const SECRET_T = 'SECRET_TITLE_K3';
const SECRET_B = 'SECRET_BODY_Z9';
const SECRET_P = 'preview-photo://secret/1.5';
const SECRET_LINK = 'https://secret.example.com/hidden';

const diaries = [
  { diaryId: 'd1', authorId: 'u_a', authorName: '지우', title: '짧은 편지', content: '고마워. 오늘도.', photos: [], createdAt: '2026-11-02T03:00:00Z', isWaxBroken: true, mission: { type: 'TEXT', prompt: '오늘 하늘 색은?', isCustom: false, submission: { text: '연한 하늘색' } } },
  { diaryId: 'd2', authorId: 'u_b', authorName: '하린', title: '아주 긴 편지 — A very long letter', content: longBody + '\n\n' + unbroken, photos: [], createdAt: '2026-11-05T03:00:00Z', isWaxBroken: true, reaction: { emoji: '🥹', comment: '읽다가 울 뻔했어', reactorName: '지우', reactedAt: '2026-11-06' } },
  {
    diaryId: 'd3', authorId: 'u_a', authorName: '지우', title: '사진 다섯 장', content: '바닷가에서 찍은 사진들.\n\n파도 소리가 아직도 들리는 것 같아.',
    photos: ['preview-photo://a/1.333', 'preview-photo://b/0.75', 'preview-photo://c/1', 'preview-photo://d/1.778', 'preview-photo://e/0.66'],
    photoCaptions: ['노을', '세로 사진', '', '파노라마에 가까운 사진', '아주 긴 세로'], createdAt: '2026-11-09T03:00:00Z', isWaxBroken: true,
  },
  { diaryId: 'd4', authorId: 'u_b', authorName: '하린', title: SECRET_T, content: SECRET_B, photos: [SECRET_P], createdAt: '2026-11-12T03:00:00Z', isWaxBroken: false, reaction: null },
  { diaryId: 'd5', authorId: 'u_a', authorName: '지우', title: '내가 보낸 미개봉 편지', content: '아직 네가 열지 않았지만 내 편지는 내 책에 보여야 해.', photos: [], createdAt: '2026-11-14T03:00:00Z', isWaxBroken: false },
];
// 사진 비율: preview-photo://id/aspect
const withAspect = (r) => ({ ...r, blocks: r.blocks.map((b) => (b.t === 'photos' ? { ...b, photos: b.photos.map((p) => ({ ...p, aspect: Number(p.src.split('/').pop()) })) } : b)) });
const recs = diaries.map((d) => withAspect(readerRecordFromDiary(d, people, 'ko')));

const book = (records, kind = 'DIARY', status = 'COMPLETED') => ({ bookId: 'c:DIARY:2026-11', kind, year: 2026, month: 11, lang: 'ko', title: '교환일기', monthTitle: '2026년 11월', names: { me: '지우', partner: '하린' }, status, records });
const W = 1000;
const H = 1450;
const copy = getReaderCopy('ko');
const out = paginateBook(book(recs), { pageW: W, pageH: H, measure, copy });
const M = PAGE_MARGIN;
const cw = W - M.inner - M.outer;

// 1) 원문 복원
{
  const textOf = new Map();
  for (const p of out.pages)
    for (const it of p.items)
      if (it.t === 'text' && it.src) {
        const k = `${it.src.rec}#${it.src.blk}`;
        if (!textOf.has(k)) textOf.set(k, []);
        textOf.get(k).push(it.src);
        it.src._text = it.text;
      }
  let bad = [];
  for (const r of recs)
    r.blocks.forEach((b, bi) => {
      if (!['para', 'item', 'note'].includes(b.t)) return;
      const parts = textOf.get(`${r.id}#${bi}`) ?? [];
      const paras = [];
      for (const s of parts) {
        paras[s.para] = (paras[s.para] ?? '') + s.join + s._text;
      }
      const rebuilt = paras.join('\n');
      if (rebuilt !== b.text) bad.push(`${r.id}#${bi}`);
    });
  check('본문 원문 그대로 복원 (요약·생략·수정 없음, 문단·줄바꿈 유지)', bad.length === 0, bad.join(', '));
}

// 2) 폭·높이 넘침 없음
{
  let wide = 0;
  let low = 0;
  for (const p of out.pages)
    for (const it of p.items) {
      if (it.t === 'text' && it.align === 'left' && measure(it.text.trimEnd(), it.role) > it.w + 0.5) wide++;
      if (it.t === 'text' && it.role !== 'folio' && it.y + ROLE_SPECS[it.role].lh > H - M.bottom + 1) low++;
      if (it.t === 'photo' && it.y + it.h > H - M.bottom + 1) low++;
      if ((it.t === 'text' || it.t === 'photo') && (it.x < 0 || it.x + it.w > W + 0.5)) wide++;
    }
  check('글줄이 쪽 폭을 넘지 않음', wide === 0, `${wide}`);
  check('글·사진이 아래 여백을 넘지 않음 (잘림 없음)', low === 0, `${low}`);
}

// 3) 사진
{
  const photos = out.pages.flatMap((p) => p.items.filter((i) => i.t === 'photo'));
  const ids = photos.map((p) => p.photo.id);
  check('사진 5장 모두 배치', ['d3:p0', 'd3:p1', 'd3:p2', 'd3:p3', 'd3:p4'].every((id) => ids.includes(id)));
  const ratioOk = photos.every((p) => Math.abs(p.w / p.h - p.photo.aspect) < 0.01);
  check('사진 비율 유지', ratioOk);
  const contentH = H - M.top - M.bottom;
  const minOk = photos.every((p) => p.w >= cw * 0.3 || p.h >= contentH * 0.28);
  check('사진이 너무 작아지지 않음 (폭 30% 또는 높이 28% 이상)', minOk, photos.map((p) => `${Math.round(p.w)}×${Math.round(p.h)}`).join(' '));
  check('사진 3장 이상은 별도 사진 쪽', out.pages.some((p) => p.role === 'photos'));
  check('사진마다 확대 보기 터치 영역', out.pages.flatMap((p) => p.hits).filter((h) => h.kind === 'photo').length === photos.length);
}

// 4) 구성·쪽 번호·차례
{
  check('전체 쪽 수 짝수 (마지막 펼침면 = 마지막 쪽 | 뒤 면지)', out.pages.length % 2 === 0, `${out.pages.length}쪽`);
  check('본문은 오른쪽 쪽에서 시작', out.bodyStart % 2 === 0);
  check('구성: 속표지 → 판권 → 차례 → 본문 → 끝', out.pages[0].role === 'title' && out.pages[1].role === 'colophon' && out.pages[2].role === 'toc' && out.pages.some((p) => p.role === 'end'));
  const starts = out.toc.map((e) => e.page);
  check('차례 항목 = 기록 수, 날짜순', out.toc.length === recs.length && starts.every((s, i) => i === 0 || s > starts[i - 1]));
  check('차례 쪽 번호가 실제 시작 쪽과 일치', out.toc.every((e) => out.pages[e.page].folio === e.folio && out.pages[e.page].recordIds[0] === e.recordId));
  const tocHits = out.pages.flatMap((p) => p.hits).filter((h) => h.kind === 'toc');
  check('차례에서 바로 이동 (항목마다 터치 영역)', tocHits.length === recs.length);
  check('쪽 번호 연속', out.pages.filter((p) => p.folio).every((p, i, a) => i === 0 || p.folio === a[i - 1].folio + 1));
  const longPages = out.pages.filter((p) => p.recordIds.includes('d2'));
  check('긴 글은 여러 쪽에 걸쳐 표시', longPages.length >= 4, `${longPages.length}쪽`);
  const cont = longPages.slice(1).every((p) => p.items.some((i) => i.t === 'text' && i.role === 'running' && i.text.includes('11.05') && i.text.includes('하린')));
  check('이어지는 쪽에 날짜·작성자 머리글 (연결 관계 유지)', cont);
  check('모든 쪽이 좌우 번갈아', out.pages.every((p, i) => p.side === (i % 2 ? 'verso' : 'recto')));
}

// 5) 줄바꿈 규칙
{
  const lines = wrapText(unbroken, 600, 'body', measure);
  check('띄어쓰기 없는 긴 한글도 글자 단위로 끊어 잘림 없음', lines.length > 3 && lines.every((l) => measure(l.text, 'body') <= 600) && lines.map((l) => l.join + l.text).join('') === unbroken);
  const ul = wrapText(url, 500, 'link', measure, true);
  check('긴 링크 주소도 끊어서 모두 표시', ul.map((l) => l.text).join('') === url && ul.every((l) => measure(l.text, 'link') <= 500));
  const mixed = '오늘 본 영화는 “Before Sunrise”였어. Honestly, 생각보다 훨씬 좋았어.';
  const ml = wrapText(mixed, 420, 'body', measure);
  check('한국어·영어 혼용 문장 단어 단위 줄바꿈', ml.every((l) => !/^[A-Za-z]/.test(l.text) || mixed.includes(' ' + l.text.split(' ')[0])) && ml.map((l, i) => (i ? l.join : '') + l.text).join('') === mixed);
  const blank = wrapText('', 500, 'body', measure);
  check('빈 줄(문단 사이) 보존', blank.length === 1 && blank[0].text === '');
}

// 6) 봉인 경계
{
  const dump = JSON.stringify(out);
  check('미개봉 상대 편지: 제목·본문·사진이 조판 결과 어디에도 없음', !dump.includes(SECRET_T) && !dump.includes(SECRET_B) && !dump.includes(SECRET_P));
  const sealedRec = recs.find((r) => r.id === 'd4');
  check('미개봉 상대 편지는 봉인 표시 + 보낸 사람·날짜만', sealedRec.sealed && sealedRec.blocks.length === 2 && sealedRec.blocks[1].t === 'sealed');
  const mineUnopened = recs.find((r) => r.id === 'd5');
  check('내가 보낸 편지는 상대가 아직 안 열었어도 내 책에서 읽힘', !mineUnopened.sealed && mineUnopened.blocks.some((b) => b.t === 'para'));
  const plain = out.pages.map((p) => p.plain).join('\n');
  check('접근성 평문에도 봉인 내용 없음', !plain.includes(SECRET_T) && !plain.includes(SECRET_B));

  const day = {
    dateKey: '2026-11-07', questionId: 'x', deliveredAt: '', revealedAt: null, revealedByDiaryId: null,
    answers: { u_a: { memberId: 'u_a', status: 'SEALED', text: '내 답은 짧아.', photos: [], link: null, sealedAt: '' }, u_b: { memberId: 'u_b', status: 'SEALED', text: SECRET_B + ' 아주 긴 답 '.repeat(80), photos: [{ src: SECRET_P }], link: SECRET_LINK, sealedAt: '' } },
  };
  const qr = readerRecordFromQuestion(day, people, '요즘 가장 자주 떠오르는 장면은?', 'ko');
  const qd = JSON.stringify(qr);
  check('공개 전 질문: 상대 답·사진·링크·답 길이 없음, 내 답은 보임', !qd.includes(SECRET_B) && !qd.includes(SECRET_P) && !qd.includes(SECRET_LINK) && qd.includes('내 답은 짧아.'));
  const qOpen = readerRecordFromQuestion({ ...day, revealedAt: '2026-11-08T00:00:00Z', answers: { ...day.answers, u_b: { ...day.answers.u_b, text: '훨씬 긴 답 '.repeat(120), link: 'https://example.com/a', photos: [{ src: 'preview-photo://q/1' }] } } }, people, '요즘 가장 자주 떠오르는 장면은?', 'ko');
  const qb = paginateBook(book([withAspect(qOpen)], 'QUESTION'), { pageW: W, pageH: H, measure, copy });
  const qText = JSON.stringify(qb.pages.map((p) => p.items));
  check('공개된 질문: 질문·두 사람의 답·링크·사진 모두', qText.includes('요즘 가장') && qText.includes('내 답은 짧아.') && qText.includes('훨씬 긴 답') && qb.pages.some((p) => p.hits.some((h) => h.kind === 'link')) && qb.pages.some((p) => p.items.some((i) => i.t === 'photo')));
  check('답 길이가 크게 달라도 다음 쪽으로 이어짐', qb.pages.filter((p) => p.recordIds.includes(qOpen.id)).length >= 3);

  const week = {
    weekKey: '2026-11-23', deliveredAt: '', openedAt: {}, revealedAt: null,
    entries: { u_a: { memberId: 'u_a', sealedAt: '', items: [{ id: 'i1', text: '따뜻한 커피' }, { id: 'i2', text: '엄마와 통화', photo: { src: 'preview-photo://g/1.2' } }] }, u_b: { memberId: 'u_b', sealedAt: '', items: [{ id: 'x', text: SECRET_B }, { id: 'y', text: 'two' }, { id: 'z', text: 'three' }] } },
  };
  const gr = readerRecordFromGratitudeWeek(week, people, '11월 4주', 'ko');
  const gd = JSON.stringify(gr);
  check('공개 전 감사일기: 상대 항목·항목 수 없음, 내 기록은 보임', !gd.includes(SECRET_B) && gr.blocks.filter((b) => b.t === 'item').length === 2);
  check('감사일기 주차는 일요일의 월 · 날짜 범위', gr.monthKey === '2026-11' && gr.blocks[0].date.includes('23일') && gr.blocks[0].date.includes('29일'));
}

// 7) 펼침면 계산
{
  const n = out.pages.length;
  check('펼침면 수 = (쪽 수 + 면지 2) / 2', spreadCount(n) === n / 2 + 1);
  check('각 쪽은 정확히 한 펼침면에 보임', out.pages.every((p) => { const s = spreadOfPage(p.index); const sp = spreadPages(s); return sp.left === p.index || sp.right === p.index; }));
}

// 8) 영어 책
{
  const en = paginateBook({ ...book(diaries.map((d) => withAspect(readerRecordFromDiary(d, people, 'en')))), lang: 'en', title: 'Letters', monthTitle: 'November 2026' }, { pageW: W, pageH: H, measure, copy: getReaderCopy('en') });
  check('영어 책 조판', en.pages.length > 6 && JSON.stringify(en.pages[2].items).includes('Contents'));
}

// 9) 빈 책 · 이번 달 책
{
  const empty = paginateBook(book([], 'DIARY', 'IN_PROGRESS'), { pageW: W, pageH: H, measure, copy });
  check('기록 없는 책도 속표지·차례·끝 쪽', empty.pages.length >= 4 && empty.pages.length % 2 === 0 && empty.pages.some((p) => p.role === 'end'));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
