/**
 * 원본 기록 → 책 본문 (봉인 경계)
 *
 * - 공개된 기록과 내가 쓴 기록은 원문 그대로(요약·생략·수정 없음) 담는다.
 * - 아직 공개되지 않은 상대방 기록은 제목·본문·사진·링크·답변 길이·항목 수를 모두 버리고
 *   '봉인' 블록 하나만 남긴다. 이후 단계(조판·텍스처·HTML·접근성 텍스트)는 이 결과만 받는다.
 * - 책장용으로 기록을 복제 저장하지 않고, 열 때마다 기존 기록에서 다시 만든다.
 */
import type { DiaryData } from '@/types/diary';
import type { DiscoveryDayRecord, DiscoveryAnswer } from '@/features/daily-discovery/types';
import type { GratitudeWeek, GratitudeEntry } from '@/features/weekly-gratitude/types';
import type { BookModel } from '../types';
import { monthKeyOfIso, dateKeyOfIso, monthKeyOfDateKey, monthKeyOfGratitudeWeek } from '../month';
import { getWeekSundayKey } from '@/features/weekly-gratitude/schedule';
import type { BookContent, ContentBlock, ReaderPhoto, ReaderRecord, AuthorKey } from './types';
import { getReaderCopy } from './readerCopy';

export interface ReaderPeople {
  me: { id: string; name: string };
  partner: { id: string; name: string };
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\r\n?/g, '\n');

// ── 교환일기 ──────────────────────────────────────────────
export function readerRecordFromDiary(d: DiaryData, people: ReaderPeople, lang: 'ko' | 'en'): ReaderRecord {
  const c = getReaderCopy(lang);
  const mine = d.authorId === people.me.id;
  const author: AuthorKey = mine ? 'me' : 'partner';
  const authorName = d.authorName || (mine ? people.me.name : people.partner.name);
  const dateKey = dateKeyOfIso(d.createdAt);
  const base = { id: d.diaryId, kind: 'DIARY' as const, monthKey: monthKeyOfIso(d.createdAt), dateKey, tocDate: c.shortDate(dateKey) };
  // 상대가 보낸 미개봉 편지: 존재·날짜·보낸 사람만
  if (!mine && !d.isWaxBroken) {
    return {
      ...base,
      tocTitle: c.sealedLetterToc(authorName),
      sealed: true,
      blocks: [
        { t: 'header', date: c.longDate(dateKey), title: null, author, authorName },
        { t: 'sealed', title: c.sealedLetterTitle, body: c.sealedLetterBody },
      ],
    };
  }
  const blocks: ContentBlock[] = [
    { t: 'header', date: c.longDate(dateKey), title: d.title?.trim() || c.untitled, author, authorName, stamp: d.stamp ? `${d.stamp.symbol} ${d.stamp.name}` : null },
  ];
  const body = norm(d.content);
  if (body.length) blocks.push({ t: 'para', text: body, author });
  const mission = d.mission;
  if (mission?.submission?.text?.trim()) blocks.push({ t: 'note', label: c.mission(mission.prompt), text: norm(mission.submission.text) });
  const photos: ReaderPhoto[] = (d.photos ?? [])
    .filter(Boolean)
    .map((src, i) => ({ id: `${d.diaryId}:p${i}`, src, caption: d.photoCaptions?.[i] ?? (i === 0 ? d.photoCaption ?? undefined : undefined) ?? undefined }));
  if (mission?.submission?.mediaUrl && /^(data:image|https?:|preview-photo:)/.test(mission.submission.mediaUrl)) {
    photos.push({ id: `${d.diaryId}:mission`, src: mission.submission.mediaUrl, caption: mission.prompt });
  }
  if (photos.length) blocks.push({ t: 'photos', photos });
  // 포스트잇 반응은 개봉된 편지에만 (기존 sanitizeDiaryReaction 과 같은 규칙)
  if (d.isWaxBroken && d.reaction?.emoji) blocks.push({ t: 'reaction', emoji: d.reaction.emoji, text: norm(d.reaction.comment), name: d.reaction.reactorName });
  return { ...base, tocTitle: d.title?.trim() || c.untitled, sealed: false, blocks };
}

// ── 오늘의 질문 ───────────────────────────────────────────
function answerBlocks(a: DiscoveryAnswer | undefined, author: AuthorKey, recId: string, lang: 'ko' | 'en'): ContentBlock[] {
  const c = getReaderCopy(lang);
  if (!a) return [{ t: 'para', text: c.notAnswered, author }];
  if (a.status === 'SKIPPED') return [{ t: 'para', text: c.skipped, author }];
  const out: ContentBlock[] = [];
  const text = norm(a.text);
  if (text.length) out.push({ t: 'para', text, author });
  if (a.link) out.push({ t: 'link', url: a.link });
  const photos = (a.photos ?? []).filter((p) => p?.src).map((p, i) => ({ id: `${recId}:${author}:p${i}`, src: p.src }));
  if (photos.length) out.push({ t: 'photos', photos });
  return out;
}

export function readerRecordFromQuestion(day: DiscoveryDayRecord, people: ReaderPeople, questionText: string, lang: 'ko' | 'en'): ReaderRecord {
  const c = getReaderCopy(lang);
  const id = `q:${day.dateKey}`;
  const revealed = Boolean(day.revealedAt);
  const blocks: ContentBlock[] = [
    { t: 'header', date: c.longDate(day.dateKey), title: null, author: null, authorName: null },
    // 질문 문구는 두 사람 모두에게 이미 공개된 정보
    { t: 'question', text: norm(questionText) },
    { t: 'section', author: 'me', label: c.answerOf(people.me.name) },
    ...answerBlocks(day.answers?.[people.me.id], 'me', id, lang),
    { t: 'section', author: 'partner', label: c.answerOf(people.partner.name) },
  ];
  if (revealed) blocks.push(...answerBlocks(day.answers?.[people.partner.id], 'partner', id, lang));
  else blocks.push({ t: 'sealed', title: c.sealedAnswerTitle, body: c.sealedAnswerBody });
  return { id, kind: 'QUESTION', monthKey: monthKeyOfDateKey(day.dateKey), dateKey: day.dateKey, tocDate: c.shortDate(day.dateKey), tocTitle: norm(questionText).split('\n')[0], sealed: !revealed, blocks };
}

// ── 감사일기 ──────────────────────────────────────────────
function entryBlocks(e: GratitudeEntry | undefined, author: AuthorKey, recId: string, lang: 'ko' | 'en'): ContentBlock[] {
  const c = getReaderCopy(lang);
  if (!e || !e.items?.length) return [{ t: 'para', text: c.restWeek, author }];
  const out: ContentBlock[] = [];
  e.items.forEach((it, i) => {
    out.push({ t: 'item', text: norm(it.text), author });
    if (it.photo?.src) out.push({ t: 'photos', photos: [{ id: `${recId}:${author}:${it.id || i}`, src: it.photo.src }] });
  });
  return out;
}

export function readerRecordFromGratitudeWeek(w: GratitudeWeek, people: ReaderPeople, weekTitle: string, lang: 'ko' | 'en'): ReaderRecord {
  const c = getReaderCopy(lang);
  const id = `g:${w.weekKey}`;
  const sunday = getWeekSundayKey(w.weekKey);
  const revealed = Boolean(w.revealedAt);
  const blocks: ContentBlock[] = [
    { t: 'header', date: c.range(w.weekKey, sunday), title: weekTitle, author: null, authorName: null },
    { t: 'section', author: 'me', label: c.gratitudeOf(people.me.name) },
    ...entryBlocks(w.entries?.[people.me.id], 'me', id, lang),
    { t: 'section', author: 'partner', label: c.gratitudeOf(people.partner.name) },
  ];
  if (revealed) blocks.push(...entryBlocks(w.entries?.[people.partner.id], 'partner', id, lang));
  else blocks.push({ t: 'sealed', title: c.sealedNoteTitle, body: c.sealedNoteBody });
  return {
    id,
    kind: 'GRATITUDE',
    monthKey: monthKeyOfGratitudeWeek(w.weekKey),
    dateKey: sunday,
    tocDate: c.rangeShort(w.weekKey, sunday),
    tocTitle: weekTitle,
    sealed: !revealed,
    blocks,
  };
}

// ── 책 한 권 ──────────────────────────────────────────────
export function recordsForBook(book: Pick<BookModel, 'kind' | 'monthKey'>, all: ReaderRecord[]): ReaderRecord[] {
  return all
    .filter((r) => r.kind === book.kind && r.monthKey === book.monthKey)
    .sort((a, b) => (a.dateKey === b.dateKey ? a.id.localeCompare(b.id) : a.dateKey.localeCompare(b.dateKey)));
}

export function buildBookContent(book: BookModel, all: ReaderRecord[], people: ReaderPeople, lang: 'ko' | 'en'): BookContent {
  const c = getReaderCopy(lang);
  return {
    bookId: book.id,
    kind: book.kind,
    year: book.year,
    month: book.month,
    lang,
    title: c.bookTitle(book.kind),
    monthTitle: c.monthTitle(book.year, book.month),
    names: { me: people.me.name, partner: people.partner.name },
    status: book.status,
    records: recordsForBook(book, all),
  };
}

/** 글·사진 양으로 대략의 쪽수 (책 두께용 — 실제 쪽수는 조판 결과) */
export function estimateRecordPages(r: ReaderRecord): number {
  let chars = 0;
  let photos = 0;
  for (const b of r.blocks) {
    if (b.t === 'para' || b.t === 'item' || b.t === 'question' || b.t === 'note') chars += b.text.length;
    if (b.t === 'photos') photos += b.photos.length;
  }
  return Math.max(1, Math.round(1 + chars / 320 + photos * 0.55));
}
