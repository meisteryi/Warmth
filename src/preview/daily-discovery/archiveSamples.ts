/**
 * [프리뷰 전용] 서재 '오늘의 질문' 문답집 체험용 지난 기록
 *
 * - 질문은 확정 질문 은행의 실제 질문 ID만 사용한다 (질문 생성·변경 없음).
 * - 답변·일기 문구는 프리뷰 체험용 샘플이다.
 * - 공개(일기 개봉으로 함께 열림) / 한 사람만 답함 / 건너뜀 / 일기 없는 날 봉인 / 상대만 답하고 봉인 /
 *   긴 답변 / 사진·링크 첨부 등 서재에서 확인해야 할 경우를 고루 담는다.
 */
export type SampleAnswer = { text: string; photos?: number; link?: string } | 'SKIP' | null;

export interface ArchiveSampleDay {
  /** 오늘 기준 며칠 전 */
  daysAgo: number;
  questionId: string;
  /** A = 지우, B = 하린 */
  A: SampleAnswer;
  B: SampleAnswer;
  /** 이날 일기를 쓴 사람 (없으면 일기 없는 날 → 봉인 유지) */
  diaryBy?: 'A' | 'B';
  /** 일기가 개봉되어 답이 함께 공개되었는지 */
  revealed: boolean;
  diaryTitle?: string;
  diaryContent?: string;
}

const LONG_A =
  '처음엔 그냥 "결혼하면 합치면 되지"라고 생각했는데, 막상 진지하게 떠올려 보니까 생각보다 고민할 게 많더라.\n\n' +
  '나는 생활비 통장 하나는 같이 쓰고, 각자 용돈 통장은 따로 두고 싶어. 서로 선물할 때 몰래 준비하는 재미도 있어야 하니까 :)\n' +
  '대신 큰 지출이나 저축 목표는 한 달에 한 번 같이 앉아서 정리하는 날을 만들면 좋겠어. 커피 한 잔 하면서 가계부 보는 날, 생각만 해도 조금 설레.';

const LONG_B =
  '나는 완전히 합치는 쪽이 마음이 편할 것 같아. 숨기는 게 없으면 싸울 일도 줄어들 것 같거든.\n\n' +
  '다만 각자 하고 싶은 취미 비용은 존중해 주는 규칙이 있으면 좋겠어. 네가 카메라 렌즈를 또 산다고 해도 웃으면서 넘어갈 수 있게!';

export const ARCHIVE_SAMPLE_DAYS: ArchiveSampleDay[] = [
  {
    daysAgo: 3,
    questionId: 'taste-037',
    A: { text: '요즘은 퇴근길마다 잔나비 노래만 들어. 가사가 꼭 우리 얘기 같아서.', link: 'https://www.youtube.com/watch?v=example' },
    B: { text: '아이유의 "에잇"! 드라이브할 때 크게 틀어 놓고 따라 부르는 중이야.' },
    diaryBy: 'A',
    revealed: true,
    diaryTitle: '노래 한 곡의 거리',
    diaryContent: '네가 좋아한다던 노래를 하루 종일 들었어. 같은 노래를 듣고 있다는 생각만으로도 오늘은 조금 덜 멀게 느껴졌어.',
  },
  {
    daysAgo: 4,
    questionId: 'values-001',
    A: { text: LONG_A },
    B: { text: LONG_B },
    diaryBy: 'B',
    revealed: true,
    diaryTitle: '가계부 데이트',
    diaryContent: '오늘 질문 덕분에 미래 얘기를 많이 상상했어. 편지 열면 네 답도 같이 보이겠지?',
  },
  {
    daysAgo: 5,
    questionId: 'dreams-013',
    A: { text: '경주! 밤에 대릉원 돌담길을 손잡고 천천히 걷고 싶어.', photos: 2 },
    B: { text: '강릉 바다. 새벽에 일어나서 커피 들고 해 뜨는 거 같이 보고 싶어.', photos: 1, link: 'https://map.naver.com/p/entry/place/example' },
    diaryBy: 'A',
    revealed: true,
    diaryTitle: '여행 가방을 상상하며',
    diaryContent: '어디로 가든 너랑이면 좋다는 결론. 그래도 이번엔 내가 계획 짜볼게.',
  },
  {
    daysAgo: 6,
    questionId: 'romance-007',
    A: { text: '"자기야"는 아직 부끄럽고… 그냥 내 이름 다정하게 불러주는 게 제일 좋아.' },
    B: 'SKIP',
    diaryBy: 'B',
    revealed: true,
    diaryTitle: '오늘은 짧게',
    diaryContent: '바빴던 하루라 짧게 남겨. 내일은 길게 쓸게!',
  },
  {
    daysAgo: 8,
    questionId: 'taste-025',
    A: { text: '복숭아. 딱딱한 복숭아파야.' },
    B: { text: '무조건 말랑한 복숭아! 이건 양보 못 해.' },
    diaryBy: 'A',
    revealed: true,
    diaryTitle: '복숭아 논쟁',
    diaryContent: '딱복 vs 물복, 오늘 결론 내자.',
  },
  {
    daysAgo: 9,
    questionId: 'values-025',
    A: { text: '휴대폰은 서로 안 보는 게 좋은 것 같아. 대신 궁금한 건 바로 물어보기!' },
    B: { text: '친구와의 대화는 각자의 영역으로 두고 싶어. 믿음이 먼저니까.' },
    revealed: false, // 일기가 없던 날 → 봉인된 채 보관
  },
  {
    daysAgo: 11,
    questionId: 'dreams-001',
    A: null,
    B: { text: '햇살 잘 드는 거실에 큰 원목 테이블 하나. 거기서 같이 밥 먹고 일하고 책 읽고 싶어.', photos: 1 },
    revealed: false, // 하린만 답하고 봉인 (지우 시점에서는 완료 여부만 보임)
  },
  {
    daysAgo: 13,
    questionId: 'romance-045',
    A: { text: '퇴근하고 집에 왔는데 좋아하는 음식이랑 손편지가 놓여 있는 거. 거창하지 않아도 돼.' },
    B: null,
    diaryBy: 'B',
    revealed: true,
    diaryTitle: '비 오는 금요일',
    diaryContent: '오늘 질문에 답을 못 했네. 대신 이 편지로 마음을 전해.',
  },
  {
    daysAgo: 17,
    questionId: 'taste-043',
    A: { text: '해 질 무렵. 하늘 색이 바뀌는 그 20분이 제일 좋아.', photos: 1 },
    B: { text: '토요일 아침 9시. 알람 없이 눈 떴을 때!' },
    diaryBy: 'A',
    revealed: true,
    diaryTitle: '노을 사진',
    diaryContent: '오늘 노을이 너무 예뻐서 찍어뒀어. 다음엔 같이 보자.',
  },
  {
    daysAgo: 24,
    questionId: 'values-043',
    A: { text: '너무 가깝진 않게, 차로 30분 정도면 좋겠어. 자주 찾아뵐 수 있는 거리.' },
    B: { text: '나도 비슷해. 그래도 주말 저녁은 우리 둘만의 시간으로 지키고 싶어.' },
    diaryBy: 'B',
    revealed: true,
    diaryTitle: '부모님 이야기',
    diaryContent: '오늘 엄마랑 통화하다가 네 얘기를 했어. 다음 명절엔 같이 인사드리러 갈까?',
  },
  {
    daysAgo: 31,
    questionId: 'taste-001',
    A: { text: '필름 카메라! 우리 사진을 조금 느리게 남기고 싶어.' },
    B: { text: '좋은 무선 이어폰. 출퇴근길이 길어서.', link: 'https://www.apple.com/kr/airpods/' },
    diaryBy: 'A',
    revealed: true,
    diaryTitle: '장바구니',
    diaryContent: '장바구니에 담아만 두고 결제는 못 하는 중. 너도 그런 거 있지?',
  },
  {
    daysAgo: 38,
    questionId: 'dreams-007',
    A: { text: '작은 정원에서 가까운 사람들만 모여서 하는 스몰 웨딩.' },
    B: { text: '해 질 녘 야외 결혼식! 조명이 하나씩 켜지는 순간을 꿈꿔.', photos: 2 },
    diaryBy: 'B',
    revealed: true,
    diaryTitle: '결혼식 상상',
    diaryContent: '오늘 친구 결혼식에 다녀왔어. 계속 우리를 상상하게 되더라.',
  },
];
