/**
 * 책장 프리뷰: 가상 기록의 '원본' (교환일기 · 질문 하루치 · 감사 주차)을 결정적으로 만들어
 * 실제 서비스와 같은 변환기(reader/content.ts)에 통과시킨다 → 봉인 규칙도 운영 코드 그대로 검증된다.
 * 실제 Firebase · 실제 사용자 데이터는 쓰지 않는다.
 */
import type { DiaryData } from '@/types/diary';
import type { DiscoveryDayRecord, DiscoveryAnswer } from '@/features/daily-discovery/types';
import type { GratitudeWeek, GratitudeEntry } from '@/features/weekly-gratitude/types';
import { formatWeekTitle, getWeekKeyForDate } from '@/features/weekly-gratitude/schedule';
import { rngFor } from '@/features/memory-bookshelf/random';
import { readerRecordFromDiary, readerRecordFromQuestion, readerRecordFromGratitudeWeek, estimateRecordPages, type ReaderPeople } from '@/features/memory-bookshelf/reader';
import type { ReaderRecord } from '@/features/memory-bookshelf/reader';
import type { PreviewShelfRecord } from './scenarios';

export const PREVIEW_MEMBERS = {
  A: { id: 'preview_member_a', name: '지우' },
  B: { id: 'preview_member_b', name: '하린' },
} as const;

export function peopleFor(viewer: 'A' | 'B'): ReaderPeople {
  return viewer === 'A' ? { me: { ...PREVIEW_MEMBERS.A }, partner: { ...PREVIEW_MEMBERS.B } } : { me: { ...PREVIEW_MEMBERS.B }, partner: { ...PREVIEW_MEMBERS.A } };
}

const SENTENCES = [
  '오늘은 퇴근길에 하늘이 유난히 분홍빛이라 한참을 서서 바라봤어.',
  '네가 지난번에 추천해 준 노래를 버스에서 들었는데, 가사 한 줄이 계속 맴돌아.',
  '점심에 혼자 국수를 먹다가 우리가 처음 갔던 그 가게가 생각났어.',
  '요즘 들어 아침 공기가 조금 차가워져서, 목도리를 꺼내 두었어.',
  '별일 없는 하루였는데, 이렇게 적고 나니 별일 없는 게 참 고마운 일이더라.',
  '회사 앞 꽃집 사장님이 덤으로 작은 프리지아 한 송이를 주셨어.',
  '저녁에 엄마랑 통화했는데, 너 안부를 제일 먼저 물어보셨어.',
  '오랜만에 일찍 잠들 수 있을 것 같아. 너도 오늘은 푹 자.',
  '창밖으로 비가 내리는 소리를 들으면서 이 편지를 쓰고 있어.',
  '서랍 정리를 하다가 우리가 주고받은 쪽지를 발견했어. 다 버리지 못하겠더라.',
  '가끔은 아무 말 없이 같이 걷기만 해도 충분하다는 생각이 들어.',
  '오늘 실수를 하나 했는데, 네가 했던 "괜찮아, 다음에 잘하면 돼"라는 말이 떠올랐어.',
  '주말에는 같이 시장 구경 가자. 호떡 먹고, 귤도 한 봉지 사고.',
  '책을 읽다가 마음에 드는 문장을 발견해서 너에게 보여주고 싶었어.',
  'I tried the little café you mentioned — the cinnamon roll was worth the walk.',
  '고양이가 오늘도 창가 햇볕 자리를 차지하고 있었어. 부러운 녀석.',
];
const GRATITUDE = [
  '아침에 따뜻한 커피를 내려준 것', '힘든 하루 끝에 들은 "수고했어" 한마디', '버스를 놓쳤는데 바로 다음 버스가 온 것',
  '오랜 친구에게서 온 안부 문자', '맛있게 된 김치찌개', '퇴근길 노을', '푹 잔 주말 아침', '같이 본 영화가 생각보다 좋았던 것',
  '엄마가 보내준 반찬', '산책길에 만난 강아지', 'A quiet Sunday morning with nothing to do', '새로 산 운동화가 편한 것',
];
const ANSWERS_SHORT = ['떡볶이!', '바다 보이는 곳.', '너랑 걷는 저녁 산책.', '음… 아직 잘 모르겠어. 생각해 볼게.', '노란색이었어.', 'Definitely the rainy day in Busan.'];

const pick = <T,>(arr: readonly T[], r: () => number) => arr[Math.floor(r() * arr.length)];
function paragraphs(r: () => number, nPara: number, perPara: [number, number]): string {
  const out: string[] = [];
  for (let p = 0; p < nPara; p++) {
    const n = perPara[0] + Math.floor(r() * (perPara[1] - perPara[0] + 1));
    out.push(Array.from({ length: n }, () => pick(SENTENCES, r)).join(' '));
  }
  return out.join('\n\n');
}
const photo = (id: string, i: number, r: () => number) => {
  const aspects = [1.5, 0.75, 1, 1.333, 0.8, 1.78];
  return `preview-photo://${id}-${i}?a=${pick(aspects, r)}`;
};
const iso = (dateKey: string, hh = 21) => `${dateKey}T${String(hh - 9).padStart(2, '0')}:10:00.000Z`;

/** 프리뷰 '읽기' 샘플에서 쓰는 특별 원고 (기록 ID 의 꼬리로 지정) */
const LONG_DIARY = [
  '하린아, 오늘은 조금 긴 편지를 쓰고 싶어서 일찍 책상에 앉았어.',
  '',
  '아침에 일어나서 창문을 열었더니 공기가 정말 맑았어. 겨울이 오려나 봐. 커피를 내리면서 우리가 작년 이맘때 갔던 강릉 생각이 났어. 바다 앞 작은 카페에서 너는 따뜻한 라떼를, 나는 괜히 아이스 아메리카노를 시켰다가 덜덜 떨었잖아. 그때 네가 웃으면서 목도리를 둘러 줬던 게 아직도 선명해.',
  '',
  '회사에서는 오늘 발표가 있었어. 며칠 동안 준비하면서 많이 긴장했는데, 막상 시작하니까 생각보다 말이 잘 나오더라. 끝나고 팀장님이 "준비 많이 했네"라고 해 주셔서 화장실에 가서 혼자 작게 주먹을 쥐었어. 이건 너한테만 하는 이야기야.',
  '',
  '점심에는 동료들이랑 새로 생긴 쌀국수 집에 갔어. 고수를 잔뜩 넣어 먹었는데, 네가 봤으면 질색했겠지? 다음에 같이 가면 고수는 따로 달라고 할게.',
  '',
  '오후에는 조금 지쳐서 창밖을 오래 봤어. 나무들이 하나둘 색이 바래고 있었어. 계절이 바뀌는 걸 보면 시간이 참 빠르다는 생각이 들어. 우리가 처음 만난 게 엊그제 같은데, 벌써 이렇게 많은 날들을 함께 적어 왔다는 게 신기해.',
  '',
  '퇴근길에는 일부러 한 정거장 먼저 내려서 걸었어. 이어폰에서는 네가 추천해 준 노래가 흘러나오고, 골목마다 저녁 냄새가 났어. 누군가는 생선을 굽고, 누군가는 된장찌개를 끓이고. 그런 냄새를 맡으면 이상하게 마음이 놓여.',
  '',
  'There was a moment on the walk home when the streetlights came on all at once, and I thought: I want to remember this, and tell you about it.',
  '',
  '집에 와서는 밀린 빨래를 하고, 화분에 물을 줬어. 네가 선물해 준 작은 몬스테라가 새 잎을 하나 냈어! 돌돌 말려 있던 잎이 펴지는 걸 보는데 괜히 뭉클했어. 사진 찍어 두었으니 다음에 보여줄게.',
  '',
  '요즘 너도 많이 바쁘지? 바쁜 와중에도 꼬박꼬박 편지를 써 줘서 고마워. 네 편지를 열어 볼 때마다 하루가 조금 더 따뜻해져. 답장이 늦어도 괜찮으니까 너무 무리하지 말고, 밥은 꼭 챙겨 먹어.',
  '',
  '주말에는 우리 약속한 대로 전시회 가자. 끝나고 근처 빵집에서 소금빵 사서 공원 벤치에 앉아 먹자. 날이 추우면 따뜻한 코코아도.',
  '',
  '아, 그리고 마지막으로 — 오늘 길에서 너랑 똑같은 코트를 입은 사람을 봤는데, 순간 너인 줄 알고 손을 흔들 뻔했어. 그만큼 보고 싶었나 봐.',
  '',
  '오늘도 고마워. 내일 또 쓸게.',
  '— 지우가',
].join('\n');

const LONG_ANSWER = [
  '이 질문을 받고 한참 생각했어. 처음에는 거창한 장면이 떠오를 줄 알았는데, 막상 떠오른 건 아주 평범한 순간들이었어.',
  '',
  '첫 번째는 비 오는 날 우산 하나를 같이 쓰고 걷던 날. 네 쪽 어깨가 다 젖었는데도 괜찮다고 웃던 얼굴이 계속 생각나.',
  '',
  '두 번째는 늦은 밤 편의점 앞 의자에 앉아서 컵라면을 먹던 날. 별것 아닌데 그날 이야기를 정말 많이 했었지. 꿈 이야기, 어릴 적 이야기, 앞으로 살고 싶은 동네 이야기까지.',
  '',
  '세 번째는 네가 아팠을 때 죽을 끓여 갔던 날이야. 처음 끓여 본 죽이라 간이 하나도 안 맞았는데, 네가 맛있다고 두 그릇이나 먹어 줘서 오히려 내가 위로를 받았어.',
  '',
  'Looking back, none of these were special days on the calendar. But they are the ones I keep coming back to.',
  '',
  '그래서 내 대답은 — "아무 일 없던 날, 네가 옆에 있던 장면"이야.',
].join('\n');

function diaryFor(r: PreviewShelfRecord, people: ReaderPeople, viewer: 'A' | 'B', revealAll: boolean): DiaryData {
  const rnd = rngFor(`diary:${r.id}`);
  const authorKey = r.author === 'B' ? 'B' : 'A';
  const author = PREVIEW_MEMBERS[authorKey];
  const recipient = PREVIEW_MEMBERS[authorKey === 'A' ? 'B' : 'A'];
  const sealedForViewer = r.pendingReveal && !revealAll && r.author !== viewer;
  let content = paragraphs(rnd, 1 + Math.floor(rnd() * 3), [2, 4]);
  let photos: string[] = [];
  let captions: string[] | undefined;
  if (r.hasPhoto) photos = Array.from({ length: 1 + Math.floor(rnd() * 2) }, (_, i) => photo(r.id, i, rnd));
  const tail = r.id.split(':').pop() ?? '';
  if (tail === 'Dshort') {
    content = '오늘은 짧게. 보고 싶어 🙂';
    photos = [];
  } else if (tail === 'Dlong') {
    content = LONG_DIARY;
    photos = [photo(r.id, 0, rnd)];
    captions = ['새 잎이 난 몬스테라'];
  } else if (tail === 'Dphotos') {
    content = '주말 여행 사진 모음! 하나하나 다 고르기 힘들어서 많이 붙였어.\n\n바다, 골목, 그리고 우리가 먹은 것들.';
    photos = [1.5, 0.75, 1, 1.333, 0.8].map((a, i) => `preview-photo://${r.id}-${i}?a=${a}`);
    captions = ['아침 바다', '골목 계단', '작은 꽃집', '해 질 녘', '돌아오는 기차'];
  } else if (tail === 'Dmixed') {
    content = 'Today was one of those days where everything felt a little softer.\n\n점심엔 김밥을 먹었고, 오후엔 coffee를 두 잔이나 마셨어. 저녁엔 네가 보내준 playlist를 들으면서 산책했어 — the third song is my favorite now.\n\nSee you this weekend, 그때 자세히 이야기해 줄게!';
  }
  return {
    diaryId: r.id,
    authorId: author.id,
    authorName: author.name,
    recipientId: recipient.id,
    recipientName: recipient.name,
    title: r.secret,
    content,
    photos,
    photoCaptions: captions,
    waxColor: (r.waxColor ?? '#6B1724') as DiaryData['waxColor'],
    createdAt: iso(r.dateKey),
    mission: rnd() < 0.25 ? ({ prompt: '오늘 하늘 사진 한 장', submission: { text: '구름이 고래 모양이었어.', mediaUrl: null } } as unknown as DiaryData['mission']) : (null as unknown as DiaryData['mission']),
    isWaxBroken: !sealedForViewer,
    stamp: rnd() < 0.5 ? ({ symbol: pick(['☀️', '🌧️', '⛅', '❄️'], rnd), name: pick(['맑음', '비', '구름 조금', '눈'], rnd) } as DiaryData['stamp']) : null,
    reaction: rnd() < 0.3 ? ({ emoji: '💛', comment: '이 편지 읽고 하루 종일 웃었어', reactorName: recipient.name } as DiaryData['reaction']) : null,
  };
  void people;
}

function answer(memberId: string, text: string, extra?: Partial<DiscoveryAnswer>): DiscoveryAnswer {
  return { memberId, status: 'SEALED', text, photos: [], link: null, sealedAt: '2026-01-01T00:00:00.000Z', ...extra } as DiscoveryAnswer;
}

function questionFor(r: PreviewShelfRecord, viewer: 'A' | 'B', revealAll: boolean): DiscoveryDayRecord {
  const rnd = rngFor(`question:${r.id}`);
  const A = PREVIEW_MEMBERS.A.id;
  const B = PREVIEW_MEMBERS.B.id;
  const tail = r.id.split(':').pop() ?? '';
  const sealed = r.pendingReveal && !revealAll;
  const answers: Record<string, DiscoveryAnswer> = {
    [A]: answer(A, rnd() < 0.5 ? pick(ANSWERS_SHORT, rnd) : paragraphs(rnd, 1 + Math.floor(rnd() * 2), [1, 3])),
    [B]: answer(B, rnd() < 0.5 ? pick(ANSWERS_SHORT, rnd) : paragraphs(rnd, 1, [1, 3])),
  };
  if (tail === 'Qgap') {
    answers[A] = answer(A, LONG_ANSWER, { photos: [{ src: `preview-photo://${r.id}-a0?a=1.333` }] as DiscoveryAnswer['photos'] });
    answers[B] = answer(B, '나도. 그 우산 아직 있어 ☂️');
  } else if (tail === 'Qlink') {
    answers[A] = answer(A, '요즘 이 노래만 들어. 가사가 꼭 우리 얘기 같아.', { link: 'https://music.example.com/playlist/warmth-preview-autumn-evenings-2026?share=preview&utm_source=warmth' });
    answers[B] = answer(B, '나는 이 노래! 출근길에 들으면 기분이 좋아져.', { link: 'https://example.com/songs/morning-light', photos: [{ src: `preview-photo://${r.id}-b0?a=0.8` }] as DiscoveryAnswer['photos'] });
  } else if (tail === 'Qskip') {
    answers[B] = { ...answer(B, ''), status: 'SKIPPED' } as DiscoveryAnswer;
  }
  void viewer;
  return {
    dateKey: r.dateKey,
    questionId: 'preview',
    questionSnapshot: { id: 'preview', category: 'daily', prompt: r.secret, promptEn: r.secret } as unknown as DiscoveryDayRecord['questionSnapshot'],
    deliveredAt: iso(r.dateKey, 9),
    answers,
    revealedAt: sealed ? null : iso(r.dateKey, 22),
    revealedByDiaryId: null,
  };
}

function gratitudeFor(r: PreviewShelfRecord, revealAll: boolean): GratitudeWeek {
  const rnd = rngFor(`gratitude:${r.id}`);
  const wk = getWeekKeyForDate(r.dateKey);
  const entry = (who: 'A' | 'B', n: number): GratitudeEntry => ({
    memberId: PREVIEW_MEMBERS[who].id,
    sealedAt: iso(r.dateKey, 20),
    items: Array.from({ length: n }, (_, i) => ({
      id: `${who}${i}`,
      text: i === 1 && rnd() < 0.4 ? `${pick(GRATITUDE, rnd)}. ${pick(SENTENCES, rnd)}` : pick(GRATITUDE, rnd),
      photo: rnd() < 0.18 ? { src: photo(`${r.id}-${who}`, i, rnd) } : null,
    })),
  });
  const total = Math.max(2, r.pages);
  return {
    weekKey: wk,
    deliveredAt: iso(r.dateKey, 8),
    openedAt: {},
    entries: { [PREVIEW_MEMBERS.A.id]: entry('A', Math.max(1, Math.ceil(total / 2))), [PREVIEW_MEMBERS.B.id]: entry('B', Math.max(1, Math.floor(total / 2) + 1)) },
    revealedAt: r.pendingReveal && !revealAll ? null : iso(r.dateKey, 21),
  };
}

/** 가상 기록 → 책 본문 기록 (운영 변환기 통과) */
export function previewReaderRecords(list: PreviewShelfRecord[], viewer: 'A' | 'B', revealAll: boolean, lang: 'ko' | 'en'): ReaderRecord[] {
  const people = peopleFor(viewer);
  return list.map((r) => {
    if (r.kind === 'DIARY') return readerRecordFromDiary(diaryFor(r, people, viewer, revealAll), people, lang);
    if (r.kind === 'QUESTION') return readerRecordFromQuestion(questionFor(r, viewer, revealAll), people, r.secret, lang);
    const w = gratitudeFor(r, revealAll);
    return readerRecordFromGratitudeWeek(w, people, formatWeekTitle(w.weekKey, lang), lang);
  });
}

/** 책 두께용 쪽수 추정 (봉인 기록은 최소) */
export function previewPagesOf(rec: ReaderRecord): number {
  return rec.sealed && rec.kind === 'DIARY' ? 1 : estimateRecordPages(rec);
}
