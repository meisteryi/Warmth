/**
 * 책 읽기(독서) 모델
 *
 * 흐름: 원본 기록 → (content.ts: 봉인 경계) → ReaderRecord[] → (paginate.ts: 순수 조판) → ReaderPage[] → (render/pageRender.ts: 그리기)
 * 조판 단계는 글자 폭 측정 함수만 받으므로 브라우저 없이도 검증할 수 있다.
 */
import type { HighlightColor } from '../../emotional-memories/highlights';
import type { BookKind } from '../types';

export type AuthorKey = 'me' | 'partner';

export interface ReaderPhoto {
  id: string;
  /** 이미지 주소 (data URL · 스토리지 URL · 프리뷰용 preview-photo://) */
  src: string;
  /** 가로/세로 비율. 모르면 조판 전에 이미지 크기를 읽어 채운다 */
  aspect?: number;
  caption?: string;
}

/** 기록 하나를 이루는 블록 (봉인된 상대 기록은 'sealed' 블록만 남는다) */
export type ContentBlock =
  | { t: 'header'; date: string; title: string | null; author: AuthorKey | null; authorName: string | null; stamp?: string | null }
  | { t: 'question'; text: string }
  | { t: 'section'; author: AuthorKey; label: string }
  | { t: 'para'; text: string; author?: AuthorKey; highlights?: TextHighlight[] }
  | { t: 'item'; text: string; author: AuthorKey }
  | { t: 'photos'; photos: ReaderPhoto[] }
  | { t: 'link'; url: string }
  | { t: 'note'; label: string; text: string }
  | { t: 'reaction'; emoji: string; text: string; name: string }
  | { t: 'sealed'; title: string; body: string };

export interface ReaderRecord {
  /** 원본 기록 ID (교환일기 diaryId · 'q:'+dateKey · 'g:'+weekKey) */
  id: string;
  kind: BookKind;
  /** 이 기록이 속한 책의 월 (ShelfRecord 와 같은 규칙) */
  monthKey: string;
  /** 정렬 기준 날짜 'YYYY-MM-DD' */
  dateKey: string;
  /** 목차에 쓰는 한 줄 (봉인된 상대 기록은 일반 문구) */
  tocTitle: string;
  /** 목차 날짜 표기 (예: '11.03', '11.23–11.29') */
  tocDate: string;
  sealed: boolean;
  blocks: ContentBlock[];
}

export interface BookContent {
  bookId: string;
  kind: BookKind;
  year: number;
  month: number;
  lang: 'ko' | 'en';
  /** 속표지 문구 */
  title: string;
  monthTitle: string;
  names: { me: string; partner: string };
  status: 'IN_PROGRESS' | 'COMPLETED';
  records: ReaderRecord[];
}

// ── 조판 결과 ──────────────────────────────────────────────

/** 글꼴 역할 (크기·줄 간격은 fonts.ts, 실제 서체는 렌더러가 정한다) */
export type FontRole =
  | 'body'
  | 'item'
  | 'meta'
  | 'author'
  | 'heading'
  | 'question'
  | 'section'
  | 'caption'
  | 'link'
  | 'note'
  | 'running'
  | 'folio'
  | 'toc'
  | 'tocDate'
  | 'titleBig'
  | 'titleSub'
  | 'sealedTitle'
  | 'sealedBody'
  | 'end';

export type InkTone = 'ink' | 'muted' | 'accent' | 'me' | 'partner' | 'faint' | 'link';

export interface TextHighlight {
  start: number;
  end: number;
  color: HighlightColor;
}

export interface TextItem {
  highlights?: TextHighlight[];
  t: 'text';
  x: number;
  /** 글줄 맨 위 (렌더러는 y + 줄높이·기준선 비율로 그린다) */
  y: number;
  w: number;
  text: string;
  role: FontRole;
  align?: 'left' | 'center' | 'right';
  tone?: InkTone;
  /** 본문 복원 검증용: 원본 블록 위치와 앞줄과의 연결 문자 */
  src?: { rec: string; blk: number; para: number; join: string; start?: number };
}

export interface PhotoItem {
  t: 'photo';
  x: number;
  y: number;
  w: number;
  h: number;
  photo: ReaderPhoto;
  /** 살짝 기울여 붙인 느낌 (라디안) */
  tilt: number;
  rec: string;
}

export interface RuleItem {
  t: 'rule';
  x: number;
  y: number;
  w: number;
  style: 'ornament' | 'line' | 'dots' | 'short';
}

export interface BoxItem {
  t: 'box';
  x: number;
  y: number;
  w: number;
  h: number;
  style: 'sealed' | 'note' | 'reaction' | 'question';
}

export interface MarkItem {
  t: 'mark';
  x: number;
  y: number;
  /** 작성자 구분 표시 · 봉인 인장 · 종류 상징 */
  style: 'me' | 'partner' | 'seal' | 'kind';
  size: number;
}

export type PageItem = TextItem | PhotoItem | RuleItem | BoxItem | MarkItem;

export type PageHit =
  | { kind: 'photo'; x: number; y: number; w: number; h: number; photo: ReaderPhoto }
  | { kind: 'link'; x: number; y: number; w: number; h: number; url: string }
  | { kind: 'toc'; x: number; y: number; w: number; h: number; page: number; recordId: string };

export type PageRole = 'title' | 'colophon' | 'toc' | 'body' | 'photos' | 'end' | 'blank';

export interface ReaderPage {
  /** 0부터: 짝수 = 오른쪽(recto), 홀수 = 왼쪽(verso) */
  index: number;
  side: 'recto' | 'verso';
  role: PageRole;
  /** 본문 쪽 번호 (속표지·목차는 없음) */
  folio: number | null;
  items: PageItem[];
  hits: PageHit[];
  /** 이 쪽에 담긴 기록 (첫 기록이 대표) */
  recordIds: string[];
  /** 스크린 리더용 평문 (봉인 내용 없음) */
  plain: string;
}

export interface TocEntry {
  recordId: string;
  date: string;
  title: string;
  sealed: boolean;
  /** 시작 쪽 index (ReaderPage.index) */
  page: number;
  folio: number;
}

export interface PaginatedBook {
  pages: ReaderPage[];
  toc: TocEntry[];
  /** 본문 첫 쪽 index */
  bodyStart: number;
  /** 쪽 번호가 붙는 마지막 번호 */
  lastFolio: number;
  /** 논리 좌표의 한 쪽 크기 (폭 1000 기준) */
  pageW: number;
  pageH: number;
}
