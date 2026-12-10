/**
 * 오늘의 질문 UI 문구 (ko / en)
 * 기능 명칭: '오늘의 질문' / "Today's Question"
 * 기존 전역 번역 파일(src/lib/i18n)은 변경하지 않고 기능 내부에서만 관리한다.
 */
import type { DiscoveryLanguage } from './types';

const COPY = {
  ko: {
    featureName: '오늘의 질문',
    dayFeatureName: '이날의 질문',
    yesterdayFeatureName: '어제의 질문',
    envelopeArrived: '새로운 질문이 도착했어요',
    envelopeOpenAria: '질문 봉투 열기',
    notArrivedTitle: '오늘의 질문이 아직 도착하지 않았어요',
    answer: '답하기',
    viewReveal: '함께 열린 두 사람의 답 보기',
    revealedChip: '함께 열린 질문',
    sealedChip: '봉인된 질문',
    unopenedQuestion: '아직 열지 않은 질문',
    answerSheetAria: '오늘의 질문 답하기',
  },
  en: {
    featureName: "Today's Question",
    dayFeatureName: "That Day's Question",
    yesterdayFeatureName: "Yesterday's Question",
    envelopeArrived: 'A new question has arrived',
    envelopeOpenAria: 'Open the question envelope',
    notArrivedTitle: "Today's question hasn't arrived yet",
    answer: 'Answer',
    viewReveal: 'See both answers',
    revealedChip: 'Opened together',
    sealedChip: 'Sealed question',
    unopenedQuestion: 'Not opened yet',
    answerSheetAria: "Answer today's question",
  },
} as const;

export type DiscoveryCopyKey = keyof (typeof COPY)['ko'];

export function getDiscoveryCopy(language: DiscoveryLanguage) {
  return COPY[language] ?? COPY.ko;
}

/** 서재 '오늘의 질문' 문답집 문구 */
const ARCHIVE_COPY = {
  ko: {
    tabDiary: '교환일기',
    tabQuestion: '오늘의 질문',
    bookTitle: '두 사람의 문답집',
    answeredTogether: (n: number) => `함께 답한 질문 ${n}개`,
    totals: (total: number, sealed: number) => `기록 ${total}개 · 봉인 ${sealed}개`,
    searchPlaceholder: '질문이나 공개된 답변 검색',
    clearSearch: '검색어 지우기',
    allCategories: '전체',
    allMonths: '전체 기간',
    monthLabel: (monthKey: string) => {
      const [y, m] = monthKey.split('-');
      return `${y}년 ${Number(m)}월`;
    },
    monthShort: (monthKey: string) => `${Number(monthKey.split('-')[1])}월`,
    countSuffix: (n: number) => `${n}편`,
    sealedBadge: '봉인',
    revealedBadge: '함께 열림',
    sealedAnswer: '봉인된 답변',
    partnerDone: '답변을 봉인해 두었어요',
    partnerWaiting: '아직 답하지 않았어요',
    myWaiting: '아직 답하지 않았어요',
    noAnswer: '이 질문에는 답하지 않았어요.',
    skipped: '이번 질문은 건너뛰었어요.',
    onlyMeNote: '공개 전까지 나만 볼 수 있어요',
    sealedHint: '교환일기를 개봉하는 순간 두 사람의 답이 함께 열려요.',
    unopenedHint: '홈에서 질문 봉투를 열면 이곳에도 질문이 기록돼요.',
    photos: (n: number) => `사진 ${n}`,
    readMore: '전체 보기',
    openDiary: '연결된 교환일기 보기',
    openInArchive: '서재 문답집에서 보기',
    revealedOn: (date: string) => `${date} 교환일기를 열며 함께 공개됨`,
    back: '문답집으로',
    loadMore: '더 보기',
    emptyTitle: '아직 문답집이 비어 있어요',
    emptySub: '매일 아침 도착하는 질문에 답하면 두 사람의 문답이 이곳에 차곡차곡 모여요.',
    noResult: '조건에 맞는 문답이 없어요',
    resetFilters: '필터 초기화',
    detailAria: '문답 자세히 보기',
    zoomPhoto: '사진 크게 보기',
    close: '닫기',
  },
  en: {
    tabDiary: 'Letters',
    tabQuestion: "Today's Question",
    bookTitle: 'Our Q&A Book',
    answeredTogether: (n: number) => `${n} answered together`,
    totals: (total: number, sealed: number) => `${total} records · ${sealed} sealed`,
    searchPlaceholder: 'Search questions or opened answers',
    clearSearch: 'Clear search',
    allCategories: 'All',
    allMonths: 'All time',
    monthLabel: (monthKey: string) => {
      const [y, m] = monthKey.split('-');
      return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-US', { year: 'numeric', month: 'long' });
    },
    monthShort: (monthKey: string) => {
      const [y, m] = monthKey.split('-');
      return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-US', { month: 'short' });
    },
    countSuffix: (n: number) => `${n}`,
    sealedBadge: 'Sealed',
    revealedBadge: 'Opened',
    sealedAnswer: 'Sealed answer',
    partnerDone: 'Answer sealed',
    partnerWaiting: "Hasn't answered yet",
    myWaiting: "You haven't answered yet",
    noAnswer: "Didn't answer this one.",
    skipped: 'Skipped this question.',
    onlyMeNote: 'Only you can see this until it opens',
    sealedHint: 'Both answers open together when a letter is opened.',
    unopenedHint: 'Open the question envelope on the home screen to record it here.',
    photos: (n: number) => `${n} photo${n > 1 ? 's' : ''}`,
    readMore: 'Read all',
    openDiary: 'Open the linked letter',
    openInArchive: 'View in the Q&A book',
    revealedOn: (date: string) => `Opened together with the letter on ${date}`,
    back: 'Back to Q&A book',
    loadMore: 'Show more',
    emptyTitle: 'Your Q&A book is empty',
    emptySub: 'Answer the question that arrives every morning, and your answers will gather here.',
    noResult: 'No matching entries',
    resetFilters: 'Reset filters',
    detailAria: 'View entry',
    zoomPhoto: 'Enlarge photo',
    close: 'Close',
  },
};

export type ArchiveCopy = (typeof ARCHIVE_COPY)['ko'];

/** 설정 · 오늘의 질문 / 운영 화면 안내 문구 */
const LIVE_COPY = {
  ko: {
    settingsTitle: '오늘의 질문',
    notifyLabel: '질문 도착 알림',
    notifyDesc: '매일 오전 8시(한국 시간)에 새 질문이 도착하면 알려드려요.',
    adultLabel: '성인 질문 받기',
    adultDesc: '두 사람 모두 만 19세 이상이며 동의한 경우에만 출제돼요. 언제든 끌 수 있어요.',
    partnerConsent: (name: string, on: boolean) => `${name} 님 ${on ? '동의함' : '아직 동의 전'}`,
    adultConfirm: '저는 만 19세 이상이며, 성인 질문 출제에 동의합니다.',
    agree: '동의하기',
    cancel: '취소',
    on: '켜짐',
    off: '꺼짐',
    saveFailed: '설정을 저장하지 못했어요. 네트워크를 확인해 주세요.',
    sealFailed: '답을 봉인하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.',
    skipped: '이번 질문은 건너뛰었어요. 편지는 평소처럼 주고받을 수 있어요.',
    revealedWithCarry: (n: number) => `지난 봉인된 질문 ${n}개도 함께 열렸어요.`,
    archiveLoading: '문답집을 펼치는 중이에요…',
    archiveFailed: '문답집을 불러오지 못했어요.',
    retry: '다시 시도',
  },
  en: {
    settingsTitle: "Today's Question",
    notifyLabel: 'Question alerts',
    notifyDesc: 'Get notified when a new question arrives every day at 8 AM (KST).',
    adultLabel: 'Adult questions',
    adultDesc: 'Asked only when both of you are adults (19+) and agree. You can turn this off anytime.',
    partnerConsent: (name: string, on: boolean) => `${name}: ${on ? 'agreed' : 'not yet'}`,
    adultConfirm: 'I am 19 or older and agree to receive adult questions.',
    agree: 'Agree',
    cancel: 'Cancel',
    on: 'On',
    off: 'Off',
    saveFailed: "Couldn't save. Please check your connection.",
    sealFailed: "Couldn't seal your answer. Please check your connection and try again.",
    skipped: 'Skipped this question. Letters work as usual.',
    revealedWithCarry: (n: number) => `${n} earlier sealed question(s) opened too.`,
    archiveLoading: 'Opening your Q&A book…',
    archiveFailed: "Couldn't load your Q&A book.",
    retry: 'Retry',
  },
};

export function getLiveCopy(language: DiscoveryLanguage) {
  return LIVE_COPY[language] ?? LIVE_COPY.ko;
}

export function getArchiveCopy(language: DiscoveryLanguage): ArchiveCopy {
  return ARCHIVE_COPY[language] ?? ARCHIVE_COPY.ko;
}
