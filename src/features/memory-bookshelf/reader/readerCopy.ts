import type { BookKind } from '../types';

const WD_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON_EN_S = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 받침 유무에 따라 '와/과' */
function wa(name: string): string {
  const c = name.charCodeAt(name.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? '과' : '와';
  return '와';
}

function parts(dateKey: string) {
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(5, 7));
  const d = Number(dateKey.slice(8, 10));
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, wd };
}

export const READER_COPY = {
  ko: {
    bookTitle: (k: BookKind): string => (k === 'DIARY' ? '교환일기' : k === 'QUESTION' ? '오늘의 질문' : '감사일기'),
    subtitle: (k: BookKind): string => (k === 'DIARY' ? '서로에게 보낸 편지들' : k === 'QUESTION' ? '하루 한 질문, 두 사람의 대답' : '한 주의 고마운 순간들'),
    monthTitle: (y: number, m: number) => `${y}년 ${m}월`,
    names: (a: string, b: string) => `${a} · ${b}`,
    longDate: (dk: string) => {
      const p = parts(dk);
      return `${p.m}월 ${p.d}일 ${WD_KO[p.wd]}요일`;
    },
    shortDate: (dk: string) => `${dk.slice(5, 7)}.${dk.slice(8, 10)}`,
    range: (a: string, b: string) => {
      const pa = parts(a);
      const pb = parts(b);
      return `${pa.m}월 ${pa.d}일 – ${pb.m === pa.m ? '' : `${pb.m}월 `}${pb.d}일`;
    },
    rangeShort: (a: string, b: string) => `${a.slice(5, 7)}.${a.slice(8, 10)}–${b.slice(5, 7)}.${b.slice(8, 10)}`,
    answerOf: (name: string) => `${name}의 답`,
    gratitudeOf: (name: string) => `${name}의 감사`,
    sealedLetterToc: (name: string) => `${name}의 봉인된 편지`,
    sealedLetterTitle: '아직 열리지 않은 편지',
    sealedLetterBody: '편지를 열면 이 자리에 담겨요.',
    sealedAnswerTitle: '아직 공개되지 않은 답',
    sealedAnswerBody: '두 사람의 답이 함께 열리면 이 쪽에 담겨요.',
    sealedNoteTitle: '아직 열리지 않은 감사 노트',
    sealedNoteBody: '공개되는 날 이 책에도 함께 담겨요.',
    skipped: '이 질문은 건너뛰었어요.',
    notAnswered: '아직 답을 쓰지 않았어요.',
    restWeek: '이번 주는 조용히 쉬어갔어요.',
    untitled: '제목 없는 편지',
    mission: (p: string) => `오늘의 미션 · ${p}`,
    reactionBy: (n: string) => `— ${n}`,
    toc: '차례',
    colophon: (n: number, a: string, b: string) => `이 책에는 ${a}${wa(a)} ${b}, 두 사람이\n함께 남긴 기록 ${n}편이 담겨 있습니다.`,
    colophonEmpty: '아직 담긴 기록이 없어요.',
    onlyOne: '세상에 단 한 권뿐인 책',
    continued: '이어서',
    end: '끝',
    endInProgress: '이 책은 아직 쓰이는 중이에요.\n이번 달의 남은 날들이 이어서 채워집니다.',
    endDone: '한 달의 이야기가 여기서 한 권이 되었습니다.',
    photos: '사진',
    ui: {
      close: '책 덮기',
      toc: '차례',
      first: '처음으로',
      last: '마지막 쪽',
      prev: '이전 쪽',
      next: '다음 쪽',
      resume: (p: number) => `읽던 곳으로 · ${p}쪽`,
      openLink: '링크 열기',
      copy: '주소 복사',
      copied: '주소를 복사했어요',
      dismiss: '닫기',
      firstEdge: '첫 쪽이에요',
      lastEdge: '마지막 쪽이에요',
      preparing: '책을 펼치는 중…',
      read: '펼쳐 읽기',
      hint: '오른쪽을 누르면 다음 쪽 · 왼쪽은 이전 쪽 · 두 손가락으로 확대',
      linkTitle: '기록에 담긴 링크',
      photoTitle: '사진',
      zoomIn: '확대',
      zoomOut: '맞춤',
      pages: (a: string, n: number) => `${a} / ${n}`,
      cover: '표지 안쪽',
      a11yReader: (t: string) => `${t} 펼쳐 읽기`,
      fallbackTitle: '책 읽기 (간단 보기)',
    },
  },
  en: {
    bookTitle: (k: BookKind) => (k === 'DIARY' ? 'Letters' : k === 'QUESTION' ? 'Questions' : 'Gratitude'),
    subtitle: (k: BookKind) => (k === 'DIARY' ? 'Letters we sent each other' : k === 'QUESTION' ? 'One question a day, two answers' : 'Small thankful moments of each week'),
    monthTitle: (y: number, m: number) => `${MON_EN[m - 1]} ${y}`,
    names: (a: string, b: string) => `${a} & ${b}`,
    longDate: (dk: string) => {
      const p = parts(dk);
      return `${WD_EN[p.wd]}, ${MON_EN[p.m - 1]} ${p.d}`;
    },
    shortDate: (dk: string) => `${MON_EN_S[Number(dk.slice(5, 7)) - 1]} ${Number(dk.slice(8, 10))}`,
    range: (a: string, b: string) => {
      const pa = parts(a);
      const pb = parts(b);
      return `${MON_EN_S[pa.m - 1]} ${pa.d} – ${pb.m === pa.m ? '' : `${MON_EN_S[pb.m - 1]} `}${pb.d}`;
    },
    rangeShort: (a: string, b: string) => {
      const ma = Number(a.slice(5, 7));
      const mb = Number(b.slice(5, 7));
      return `${MON_EN_S[ma - 1]} ${Number(a.slice(8, 10))}–${mb === ma ? '' : `${MON_EN_S[mb - 1]} `}${Number(b.slice(8, 10))}`;
    },
    answerOf: (name: string) => `${name}’s answer`,
    gratitudeOf: (name: string) => `${name}’s gratitude`,
    sealedLetterToc: (name: string) => `A sealed letter from ${name}`,
    sealedLetterTitle: 'A letter not yet opened',
    sealedLetterBody: 'Once it is opened, it will be bound here.',
    sealedAnswerTitle: 'Not yet revealed',
    sealedAnswerBody: 'When both answers open together, they appear on this page.',
    sealedNoteTitle: 'A note not yet opened',
    sealedNoteBody: 'It will be added to this book on reveal day.',
    skipped: 'This question was skipped.',
    notAnswered: 'Not answered yet.',
    restWeek: 'A quiet week of rest.',
    untitled: 'Untitled letter',
    mission: (p: string) => `Today’s mission · ${p}`,
    reactionBy: (n: string) => `— ${n}`,
    toc: 'Contents',
    colophon: (n: number, a: string, b: string) => `This book holds ${n} ${n === 1 ? 'entry' : 'entries'}\nwritten together by ${a} and ${b}.`,
    colophonEmpty: 'Nothing has been written yet.',
    onlyOne: 'The only copy in the world',
    continued: 'continued',
    end: 'Fin',
    endInProgress: 'This book is still being written.\nThe rest of the month will fill these pages.',
    endDone: 'A month of stories, bound into one book.',
    photos: 'Photographs',
    ui: {
      close: 'Close book',
      toc: 'Contents',
      first: 'First page',
      last: 'Last page',
      prev: 'Previous page',
      next: 'Next page',
      resume: (p: number) => `Resume at p. ${p}`,
      openLink: 'Open link',
      copy: 'Copy address',
      copied: 'Address copied',
      dismiss: 'Close',
      firstEdge: 'This is the first page',
      lastEdge: 'This is the last page',
      preparing: 'Opening the book…',
      read: 'Read',
      hint: 'Tap right for next · left for previous · pinch to zoom',
      linkTitle: 'Link in this entry',
      photoTitle: 'Photo',
      zoomIn: 'Zoom',
      zoomOut: 'Fit',
      pages: (a: string, n: number) => `${a} / ${n}`,
      cover: 'Endpaper',
      a11yReader: (t: string) => `Reading ${t}`,
      fallbackTitle: 'Reading (simple view)',
    },
  },
};

export type ReaderCopy = (typeof READER_COPY)['ko'];
export const getReaderCopy = (lang: 'ko' | 'en'): ReaderCopy => READER_COPY[lang];
