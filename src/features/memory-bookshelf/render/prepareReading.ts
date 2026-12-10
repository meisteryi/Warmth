/**
 * 책을 펼치기 전 준비: 글꼴 불러오기 → 사진 비율 확인 → 브라우저 글자 폭으로 조판
 * (봉인 경계는 이미 content 단계에서 끝났다 — 여기서는 받은 것만 다룬다)
 */
import { perfAdd, perfSpan } from '../perf';
import type { BookContent, PaginatedBook, ContentBlock } from '../reader/types';
import { paginateBook } from '../reader/paginate';
import { getReaderCopy } from '../reader/readerCopy';
import { DESIGN_BY_ID } from '../designs';
import type { BookModel } from '../types';
import { PhotoStore, ensureReaderFonts, canvasMeasurer, pageTheme } from './pageRender';
import type { ReadingInput } from './readingSession';

function blockText(b: ContentBlock): string {
  switch (b.t) {
    case 'header':
      return `${b.date}${b.title ?? ''}${b.authorName ?? ''}${b.stamp ?? ''}`;
    case 'question':
    case 'para':
    case 'item':
      return b.text;
    case 'section':
      return b.label;
    case 'note':
      return b.label + b.text;
    case 'reaction':
      return b.text + b.name;
    case 'sealed':
      return b.title + b.body;
    case 'link':
      return b.url;
    case 'photos':
      return b.photos.map((p) => p.caption ?? '').join('');
    default:
      return '';
  }
}

export interface PreparedBook {
  input: ReadingInput;
  book: PaginatedBook;
  content: BookContent;
}

/** pageAspect = 쪽 폭 / 쪽 높이 (3D 책 치수에서) */
export async function prepareReading(model: BookModel, content: BookContent, pageAspect: number): Promise<PreparedBook> {
  const copy = getReaderCopy(content.lang);
  const sample = [
    content.title,
    content.monthTitle,
    content.names.me,
    content.names.partner,
    copy.subtitle(content.kind),
    copy.colophon(content.records.length, content.names.me, content.names.partner),
    copy.toc,
    copy.end,
    copy.endDone,
    copy.endInProgress,
    copy.onlyOne,
    copy.continued,
    copy.colophonEmpty,
    '0123456789.–·…—',
    ...content.records.flatMap((r) => [r.tocTitle, r.tocDate, ...r.blocks.map(blockText)]),
  ].join('');
  const photos = new PhotoStore();
  const allPhotos = content.records.flatMap((r) => r.blocks.flatMap((b) => (b.t === 'photos' ? b.photos : [])));
  const t0 = performance.now();
  await Promise.all([ensureReaderFonts(sample).then(() => perfAdd('read.fonts', performance.now() - t0)), photos.fillAspects(allPhotos).then(() => perfAdd('read.photoAspects', performance.now() - t0))]);
  const pageW = 1000;
  const pageH = Math.round(pageW / pageAspect);
  const book = perfSpan('read.paginate', () => paginateBook(content, { pageW, pageH, measure: canvasMeasurer(), copy }));
  const design = DESIGN_BY_ID[model.designId];
  const input: ReadingInput = {
    book,
    theme: pageTheme(design, model.kind),
    photos,
    pastedownLabel: copy.names(content.names.me, content.names.partner),
  };
  return { input, book, content };
}
