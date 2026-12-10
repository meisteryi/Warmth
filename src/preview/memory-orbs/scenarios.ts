/**
 * [프리뷰 전용] 가상 커플 지우(나) · 하린(상대)의 교환일기 — 실제 Firebase 미사용
 * MemoryJarView 와 같은 규칙으로 WaxPieceData 를 만든다 (봉인된 상대 편지는 제목 · 사진 · 감정 마스킹)
 */
import type { WaxPieceData } from '@/features/memory-jar-3d/types';
import { WEATHER_STAMPS, type DiaryData } from '@/types/diary';
import { rngFor } from '@/features/memory-orbs/seed';
import { PREVIEW_PHOTOS } from './realPhotos';

export type ScenarioId = 'empty' | 'one' | 'five' | 'ten' | 'thirty' | 'hundred' | 'y365' | 'year' | 'sameMood' | 'mixed';

export const SCENARIOS: { id: ScenarioId; label: string; note?: string }[] = [
  { id: 'empty', label: '0개' },
  { id: 'one', label: '1개 (첫 기억)' },
  { id: 'five', label: '5개' },
  { id: 'ten', label: '10개' },
  { id: 'thirty', label: '30개 · 한 달' },
  { id: 'mixed', label: '30개 · 봉인 포함' },
  { id: 'sameMood', label: '30개 · 같은 감정' },
  { id: 'hundred', label: '100개 (한 병 부하)', note: '실제 앱은 월별 병 — 한 병에 100개는 부하 시험용' },
  { id: 'y365', label: '365개 (한 병 부하)', note: '실제 앱은 월별 병 — 한 병에 365개는 부하 시험용' },
  { id: 'year', label: '1년 · 12개 병', note: '장기 사용자: 월별 탐색 유지' },
];

const ME = { id: 'uid_preview_jiwoo', name: '지우' };
const PARTNER = { id: 'uid_preview_harin', name: '하린' };
const TITLES = [
  '비 오는 날의 우산 하나', '퇴근길에 산 붕어빵', '네가 골라준 노래', '첫눈 오던 저녁', '주말 아침 빵집 산책', '오래된 사진첩을 넘기며',
  '작은 화분에 물을 주다가', '늦은 밤 통화 끝에', '한강 노을 아래서', '서툰 요리의 날', '고마웠던 한마디', '오늘의 작은 다툼과 화해',
  '편지지를 고르다', '같이 걷던 골목', '감기 걸린 너에게', '우리만 아는 농담', '도서관 창가 자리', '바다 냄새가 나던 날',
  '새로 산 머그컵', '기차 창밖 풍경', '오래 기다린 택배', '네 생일 준비', '달이 유난히 밝던 밤', '아무 일 없던 평범한 하루',
];

export interface PreviewDiary {
  diary: DiaryData;
  monthKey: string;
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function fmt(d: Date) {
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

/** 시나리오의 교환일기 목록 (오래된 → 최신). nowMs 기준 마지막 기록이 '오늘' */
export function buildScenario(id: ScenarioId, nowMs: number): PreviewDiary[] {
  const r = rngFor(id, 'orb-preview');
  // 사진 배정은 별도 난수열 → 감정 색 · 배치는 이전 프리뷰와 같은 구슬로 비교 가능
  const rp = rngFor(id, 'orb-photos');
  let photoCursor = Math.floor(rp() * PREVIEW_PHOTOS.length);
  const nextPhoto = () => PREVIEW_PHOTOS[photoCursor++ % PREVIEW_PHOTOS.length].src;
  const out: PreviewDiary[] = [];
  const add = (daysAgo: number, idx: number, opts: { mood?: string; sealed?: boolean; author?: 'me' | 'partner' } = {}) => {
    const t = new Date(nowMs - daysAgo * 86400000 - (idx % 2) * 3600000 * 5);
    const author = opts.author ?? (idx % 2 === 0 ? 'me' : 'partner');
    const who = author === 'me' ? ME : PARTNER;
    const other = author === 'me' ? PARTNER : ME;
    const stamp = opts.mood === 'none' ? null : WEATHER_STAMPS.find((s) => s.id === opts.mood) ?? WEATHER_STAMPS[Math.floor(r() * WEATHER_STAMPS.length)];
    const pr = r();
    if (pr < 0.32) r(); // (이전 사진 선택 자리 — 난수열 유지)
    // 실제 앱 비율에 가깝게: 약 45% 1장, 15% 여러 장(2~4), 나머지 사진 없음
    const pp = rp();
    const photos = pp < 0.45 ? [nextPhoto()] : pp < 0.6 ? Array.from({ length: 2 + Math.floor(rp() * 3) }, nextPhoto) : [];
    const diaryId = `jh_${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}_${author === 'me' ? 'J' : 'H'}${idx}`;
    out.push({
      monthKey: `${t.getFullYear()}-${pad(t.getMonth() + 1)}`,
      diary: {
        diaryId,
        authorId: who.id,
        authorName: who.name,
        recipientId: other.id,
        recipientName: other.name,
        title: TITLES[Math.floor(r() * TITLES.length)],
        content: '프리뷰용 가상 교환일기입니다.',
        photos,
        waxColor: ['#6B1724', '#B8860B', '#2E473B'][Math.floor(r() * 3)],
        createdAt: t.toISOString(),
        mission: { type: 'TEXT', prompt: '오늘의 미션', isCustom: false, isPassed: true },
        isWaxBroken: !opts.sealed,
        stamp: stamp ? { ...stamp, style: 'BADGE' } : null,
      },
    });
  };
  const series = (n: number, spanDays: number, extra: (i: number) => Parameters<typeof add>[2] = () => ({})) => {
    for (let i = 0; i < n; i++) add(Math.round(((n - 1 - i) / Math.max(1, n - 1)) * spanDays), i, extra(i));
  };
  switch (id) {
    case 'empty':
      return [];
    case 'one':
      series(1, 0, () => ({ mood: 'flutter' }));
      break;
    case 'five':
      series(5, 8);
      break;
    case 'ten':
      series(10, 14);
      break;
    case 'thirty':
      series(30, 9);
      break;
    case 'mixed':
      // 마지막 이틀의 상대 편지는 아직 개봉 전, 오래된 기록 몇 개는 감정 미지정
      series(30, 9, (i) => ({ sealed: i >= 27 && i % 2 === 1, mood: i % 9 === 4 ? 'none' : undefined }));
      break;
    case 'sameMood':
      series(30, 9, () => ({ mood: 'flutter' }));
      break;
    case 'hundred':
      series(100, 9);
      break;
    case 'y365':
      series(365, 9);
      break;
    case 'year':
      series(365, 364);
      break;
  }
  return out;
}

/** MemoryJarView.waxPieces 와 같은 변환 (나 = 지우) */
export function toPieces(list: PreviewDiary[]): WaxPieceData[] {
  return list.map(({ diary }, index) => {
    const isMine = diary.authorId === ME.id;
    const sealed = !isMine && !diary.isWaxBroken;
    const base = {
      id: diary.diaryId,
      diaryId: diary.diaryId,
      color: diary.waxColor,
      label: '실링 왁스',
      date: fmt(new Date(diary.createdAt)),
      shapeType: 'SEAL_COIN' as const,
      size: [0.75, 1.03, 1.3][index % 3],
    };
    if (sealed) {
      const masked: DiaryData = { ...diary, title: `🔒 ${diary.authorName} 님이 보낸 비밀 편지`, content: '실링 왁스로 봉인되어 있습니다.', photos: [], warmthScore: undefined, stamp: undefined, reaction: null };
      return { ...base, title: masked.title, authorName: diary.authorName, photoUrl: undefined, diary: masked, sealed: true };
    }
    return { ...base, title: diary.title, authorName: diary.authorName, photoUrl: diary.photos[0], diary };
  });
}

export function monthLabel(key: string) {
  const [y, m] = key.split('-');
  return `${y}년 ${Number(m)}월`;
}

export { ME, PARTNER };
