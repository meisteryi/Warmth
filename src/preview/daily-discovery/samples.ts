/**
 * [프리뷰 전용] 샘플 데이터 (가상 커플의 일기·답변·사진)
 */
import type { DiscoveryQuestion } from '@/features/daily-discovery';

export const SAMPLE_DIARIES: { title: string; content: string; waxColor?: string }[] = [
  {
    title: '창가 자리의 오후',
    content:
      '오늘은 회사 근처 카페 창가 자리에 앉아서 한참 바깥을 봤어. 지나가는 사람들 사이로 네가 걸어올 것만 같아서 괜히 두리번거렸지 뭐야.\n\n오늘의 질문에 답하면서 네 답이 뭘지 계속 궁금했어. 편지 열 때 같이 보자!',
    waxColor: '#6B1724',
  },
  {
    title: '퇴근길에 본 노을',
    content:
      '버스에서 내렸는데 하늘이 분홍색이랑 주황색으로 번져 있더라. 사진으로는 그 색이 다 안 담겨서 아쉬웠어.\n\n다음에는 꼭 같이 보자. 오늘도 수고 많았어.',
    waxColor: '#B8860B',
  },
  {
    title: '주말 계획',
    content:
      '이번 주말엔 둘 다 늦잠 자고 브런치 먹으러 가자. 지난번에 네가 저장해둔 그 가게, 아직 기억하고 있어.\n\n답장 기다릴게!',
    waxColor: '#2E473B',
  },
];

const SAMPLE_ANSWERS: Record<string, string> = {
  'taste-002': '좋은 원목 스피커! 갖고 싶은데 막상 내 돈 주고 사려면 손이 떨려…',
  'taste-005': '비 온 뒤 숲 냄새 같은 우디 계열. 너랑 처음 걷던 공원 냄새랑 비슷해.',
  'romance-010': '손깍지 끼고 걷는 거. 아무 말 안 해도 마음이 편해져.',
  'romance-019': '뭔가에 집중해서 진지하게 일할 때. 그 표정이 제일 멋있어.',
  'values-001': '생활비는 공동 통장으로, 용돈은 각자 자유롭게! 큰 지출은 꼭 같이 상의하기.',
  'values-022': '주말 아침 혼자 하는 러닝. 그 시간만큼은 지키고 싶어.',
  'dreams-001': '나무 바닥에 하얀 벽, 큰 창 옆에 둘이 앉을 수 있는 긴 소파.',
  'dreams-010': '포르투갈 리스본! 노란 트램 타고 언덕 위에서 노을 보기.',
};

export function samplePartnerAnswer(question: DiscoveryQuestion): string {
  return SAMPLE_ANSWERS[question.id] ?? '오늘은 이 질문에 대해 오래 생각해봤어. 편지 열면 이야기해줄게!';
}

/** 외부 이미지 없이 생성하는 따뜻한 톤의 샘플 사진 (SVG data URL) */
export function buildSamplePhoto(seed: string): string {
  const palettes = [
    ['#F6C9A8', '#E88D72', '#7A4B3A'],
    ['#BFD7EA', '#F3D9B1', '#4E6E81'],
    ['#E9D5C1', '#C9A27E', '#5C4435'],
  ];
  const idx = seed.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % palettes.length;
  const [sky, glow, ground] = palettes[idx];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="${glow}"/></linearGradient></defs>
<rect width="600" height="600" fill="url(#g)"/>
<circle cx="420" cy="230" r="70" fill="#FFF4E0" opacity="0.9"/>
<path d="M0 420 Q150 360 300 410 T600 400 V600 H0Z" fill="${ground}" opacity="0.85"/>
<path d="M0 480 Q180 440 340 480 T600 470 V600 H0Z" fill="${ground}"/>
<text x="300" y="560" font-family="serif" font-size="26" fill="#FFF8EE" text-anchor="middle" opacity="0.85">sample photo</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
