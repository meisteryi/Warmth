'use client';

import { useEffect, useMemo, useRef } from 'react';
import BookshelfView, { type BookshelfApi } from '@/features/memory-bookshelf/components/BookshelfView';
import { buildBookContent, type ReaderRecord } from '@/features/memory-bookshelf/reader';
import type { ShelfRecord } from '@/features/memory-bookshelf/types';
import { resolveHighlights, type DiaryHighlight } from '@/features/emotional-memories/highlights';

interface Props {
  diary: { id: string; title: string; date: string; authorId: string };
  text: string;
  viewer: string;
  highlights: DiaryHighlight[];
}

const people = {
  me: { id: 'jiwoo', name: '지우' },
  partner: { id: 'harin', name: '하린' },
};
const noOp = () => {};
const seen: string[] = [];

export default function BookTest({ diary, text, viewer, highlights }: Props) {
  const api = useRef<BookshelfApi | null>(null);
  const sealed = diary.id === 'sealed';
  useEffect(() => {
    if (sealed) return;
    let current = true;
    void resolveHighlights(text, highlights).then((marks) => {
      if (current) api.current?.updateDiaryHighlights(diary.id, text, marks.map(({ start, end, highlight }) => ({ start, end, color: highlight.color })));
    });
    return () => { current = false; };
  }, [diary.id, highlights, sealed, text]);
  const records = useMemo<ShelfRecord[]>(() => [{
    id: diary.id, kind: 'DIARY', monthKey: diary.date.slice(0, 7), dateKey: diary.date,
    label: diary.title, sealed, pages: 12,
  }], [diary, sealed]);
  return <section className="space-y-2">
    <div className="relative h-[min(600px,74svh)] min-h-96 overflow-hidden rounded-xl">
      <BookshelfView coupleId="emotional-memories-preview" records={records} nowMs={Date.parse('2026-12-15T00:00:00Z')}
        seen={seen} onMarkSeen={noOp} onApi={(value) => { api.current = value; }}
        loadBookContent={async (book) => {
          const author = viewer === diary.authorId ? 'me' : 'partner';
          const authorName = diary.authorId === 'jiwoo' ? '지우' : '하린';
          const marks = sealed ? [] : await resolveHighlights(text, highlights);
          const record: ReaderRecord = {
            id: diary.id, kind: 'DIARY', monthKey: book.monthKey, dateKey: diary.date, tocTitle: diary.title,
            tocDate: diary.date.slice(5), sealed,
            blocks: sealed ? [{ t: 'sealed', title: '봉인된 편지', body: '편지를 개봉한 뒤 읽을 수 있어요.' }] : [
              { t: 'header', date: diary.date, title: diary.title, author, authorName },
              { t: 'para', text, author, highlights: marks.map(({ start, end, highlight }) => ({ start, end, color: highlight.color })) },
            ],
          };
          return buildBookContent(book, [record], viewer === 'jiwoo' ? people : { me: people.partner, partner: people.me }, 'ko');
        }} />
    </div>
    <button type="button" className="em-tab" onClick={() => api.current?.read(api.current.bookIds()[0], diary.id)}>책에서 이 일기 펼치기</button>
  </section>;
}
