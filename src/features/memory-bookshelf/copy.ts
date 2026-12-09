import type { BookKind } from './types';

export type ShelfLang = 'ko' | 'en';

const KIND_LABEL: Record<ShelfLang, Record<BookKind, string>> = {
  ko: { DIARY: '교환일기', QUESTION: '오늘의 질문', GRATITUDE: '감사일기' },
  en: { DIARY: 'Letters', QUESTION: 'Questions', GRATITUDE: 'Gratitude' },
};

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const BOOKSHELF_COPY = {
  ko: {
    modeName: '책장',
    title: '둘만의 책장',
    kind: (k: BookKind) => KIND_LABEL.ko[k],
    monthTitle: (y: number, m: number) => `${y}년 ${m}월`,
    spineDate: (y: number, m: number) => `${y}.${String(m).padStart(2, '0')}`,
    records: (n: number) => `기록 ${n}개`,
    sealedNote: (n: number) => `아직 열리지 않은 기록 ${n}개`,
    inProgress: '이번 달 · 쓰는 중',
    completed: '완성된 책',
    open: '펼쳐보기',
    close: '책장에 다시 꽂기',
    toArchive: '서재에서 이 달 기록 보기',
    hintIdle: '책을 눌러 꺼내보세요 · 위아래로 밀어 선반 이동',
    hintPresented: '좌우로 밀어 책을 돌려볼 수 있어요',
    emptyTitle: '아직 책장이 비어 있어요',
    emptyBody: '교환일기·오늘의 질문·감사일기를 남기면\n이번 달의 책이 한 권씩 만들어져요.',
    completedToast: (n: number) => `지난달의 책 ${n}권이 책장에 꽂혔어요.`,
    quietToast: (n: number) => `그동안 완성된 책 ${n}권을 책장에 정리해 두었어요.`,
    skip: '건너뛰기',
    year: (y: number) => `${y}`,
    titlePage: '두 사람이 함께 쓴 한 달',
    sealedLabel: (k: BookKind) => (k === 'DIARY' ? '봉인된 편지' : k === 'QUESTION' ? '공개 전 문답' : '봉인된 감사 노트'),
    listTitle: '이 책에 담긴 기록',
    webglFallback: '이 기기에서는 3D 책장을 표시할 수 없어 목록으로 보여드려요.',
    retry: '다시 시도',
    designLabel: '디자인',
    a11yShelf: (y: number, n: number) => `${y}년 책장, 책 ${n}권`,
    a11yBook: (y: number, m: number, k: BookKind, n: number, done: boolean) =>
      `${y}년 ${m}월 ${KIND_LABEL.ko[k]}, 기록 ${n}개, ${done ? '완성된 책' : '이번 달 쓰는 중'}`,
  },
  en: {
    modeName: 'Bookshelf',
    title: 'Our Bookshelf',
    kind: (k: BookKind) => KIND_LABEL.en[k],
    monthTitle: (y: number, m: number) => `${MONTHS_EN[m - 1]} ${y}`,
    spineDate: (y: number, m: number) => `${y}.${String(m).padStart(2, '0')}`,
    records: (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`,
    sealedNote: (n: number) => `${n} still sealed`,
    inProgress: 'This month · in progress',
    completed: 'Completed',
    open: 'Open',
    close: 'Put it back',
    toArchive: 'Read this month in the Library',
    hintIdle: 'Tap a book to take it out · drag up/down to browse',
    hintPresented: 'Drag sideways to turn the book',
    emptyTitle: 'The shelf is still empty',
    emptyBody: 'Write a letter, a question or a gratitude note\nand this month’s book begins.',
    completedToast: (n: number) => `${n} ${n === 1 ? 'book' : 'books'} from last month found their place.`,
    quietToast: (n: number) => `${n} finished ${n === 1 ? 'book was' : 'books were'} shelved while you were away.`,
    skip: 'Skip',
    year: (y: number) => `${y}`,
    titlePage: 'A month written together',
    sealedLabel: (k: BookKind) => (k === 'DIARY' ? 'Sealed letter' : k === 'QUESTION' ? 'Not yet revealed' : 'Sealed note'),
    listTitle: 'Inside this book',
    webglFallback: '3D is not available on this device, so here is a list instead.',
    retry: 'Try again',
    designLabel: 'Design',
    a11yShelf: (y: number, n: number) => `Bookshelf ${y}, ${n} books`,
    a11yBook: (y: number, m: number, k: BookKind, n: number, done: boolean) =>
      `${MONTHS_EN[m - 1]} ${y} ${KIND_LABEL.en[k]}, ${n} entries, ${done ? 'completed' : 'in progress'}`,
  },
};

export const getShelfCopy = (lang: ShelfLang) => BOOKSHELF_COPY[lang];
