/**
 * [프리뷰 전용] 가상 커플 지우 · 하린의 '우리의 우주' 상태 — Firebase 없이 localStorage 에만 저장
 * 실제 앱과 같은 순수 상태 머신(src/features/our-universe/progress.ts)을 그대로 사용한다.
 */
import {
  assemble,
  assembledUpTo,
  createState,
  markLaunchViewed,
  markViewed,
  onDiaryOpened,
  onDiarySealed,
  setCustom,
  setDesign,
  setLaunchReady,
  startProject,
  type UniverseDiary,
  type UniverseState,
  type ViewFlags,
} from '@/features/our-universe/progress';
import type { DesignId } from '@/features/our-universe/stages';
import { TOTAL_STAGES } from '@/features/our-universe/stages';
import type { Customization } from '@/features/our-universe/customization';

export const JIWOO = 'jiwoo';
export const HARIN = 'harin';
export const NAMES: Record<string, string> = { [JIWOO]: '지우', [HARIN]: '하린' };
export const partnerOf = (id: string) => (id === JIWOO ? HARIN : JIWOO);

export interface PreviewSettings {
  sound: boolean;
  haptic: boolean;
  hapticVisual: boolean;
  reducedMotion: boolean;
  slowmo: boolean;
  autoAssemble: boolean;
  quality: 'auto' | 'high' | 'mid' | 'low';
  showStats: boolean;
}

export interface PreviewData {
  v: 2;
  me: string;
  state: UniverseState;
  diaries: Record<string, UniverseDiary>;
  settings: PreviewSettings;
  /** 시뮬레이션 시계 (일 단위로 진행) */
  clock: number;
}

const KEY = 'warmth-preview-our-universe-v2';
const DAY = 86400000;

const SAMPLE_TITLES = ['오늘의 작은 행복', '비 오던 퇴근길', '네가 웃던 순간', '주말 계획', '처음 간 카페', '고마웠던 말', '별이 보이던 밤', '같이 먹은 저녁', '산책길 고양이', '내일의 우리'];
const SAMPLE_BODY = '오늘은 하루 종일 네 생각이 났어. 별것 아닌 순간들이 이렇게 따뜻하게 남는다는 게 신기해.';

export function defaultSettings(): PreviewSettings {
  return { sound: true, haptic: true, hapticVisual: true, reducedMotion: false, slowmo: false, autoAssemble: false, quality: 'auto', showStats: false };
}

/** 프로젝트 시작 전, 이미 72편의 교환일기 + 감사일기·오늘의 질문이 있는 상태 */
export function freshData(existingCount = 72): PreviewData {
  const start = Date.UTC(2026, 0, 1);
  const diaries: Record<string, UniverseDiary> = {};
  for (let i = 0; i < existingCount; i++) {
    const id = `old-${i + 1}`;
    const t = start + i * DAY * 2;
    diaries[id] = {
      diaryId: id,
      authorId: i % 2 ? HARIN : JIWOO,
      kind: 'exchange',
      createdAt: t,
      sealedAt: t,
      openedAt: t + DAY,
      openedBy: i % 2 ? JIWOO : HARIN,
      title: SAMPLE_TITLES[i % SAMPLE_TITLES.length],
      content: SAMPLE_BODY,
    };
  }
  // 감사일기·오늘의 질문 (카운트 제외 대상)
  for (let i = 0; i < 12; i++) {
    const id = `grat-${i + 1}`;
    diaries[id] = { diaryId: id, authorId: i % 2 ? HARIN : JIWOO, kind: i % 3 ? 'gratitude' : 'question', createdAt: start + i * DAY * 5, sealedAt: start + i * DAY * 5, openedAt: null };
  }
  return {
    v: 2,
    me: JIWOO,
    state: createState([JIWOO, HARIN], 'B'),
    diaries,
    settings: defaultSettings(),
    clock: start + existingCount * DAY * 2 + DAY,
  };
}

export function load(): PreviewData {
  if (typeof window === 'undefined') return freshData();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as PreviewData;
      if (d.v === 2 && d.state?.version === 1) return { ...d, settings: { ...defaultSettings(), ...d.settings } };
    }
  } catch {
    /* 손상된 저장값은 새로 시작 */
  }
  return freshData();
}

export function save(d: PreviewData) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* 저장 공간 부족 등은 무시 (프리뷰) */
  }
}

// ───────────────────────── 동작 ─────────────────────────
const tick = (d: PreviewData, days = 1): PreviewData => ({ ...d, clock: d.clock + days * DAY });

export function actStart(d: PreviewData, design: DesignId): PreviewData {
  const ids = Object.keys(d.diaries);
  let state = setDesign(d.state, design);
  state = startProject(state, d.me, ids, d.clock);
  return { ...d, state };
}

let seq = 0;
/** 새 교환일기 작성·봉인 → 부품 제작 (작성자 = author) */
export function actWriteSeal(d: PreviewData, author: string, kind: UniverseDiary['kind'] = 'exchange'): { data: PreviewData; diaryId: string } {
  const n = d.state.credits.length + 1;
  const diaryId = `new-${n}-${Date.now().toString(36)}-${seq++}`;
  const t = d.clock;
  const diary: UniverseDiary = {
    diaryId,
    authorId: author,
    kind,
    createdAt: t,
    sealedAt: t,
    openedAt: null,
    title: `${NAMES[author]}의 ${n}번째 일기`,
    content: `${SAMPLE_BODY} (${n}번째 새 교환일기 · ${NAMES[author]})`,
  };
  const diaries = { ...d.diaries, [diaryId]: diary };
  const state = kind === 'exchange' ? onDiarySealed(d.state, diary) : d.state;
  return { data: tick({ ...d, diaries, state }, 1), diaryId };
}

/** 같은 일기를 다시 저장(수정·중복 저장) — 부품이 늘지 않아야 한다 */
export function actResave(d: PreviewData, diaryId: string): PreviewData {
  const diary = d.diaries[diaryId];
  if (!diary) return d;
  const edited = { ...diary, editedAt: d.clock, content: (diary.content ?? '') + ' (수정됨)' };
  return { ...d, diaries: { ...d.diaries, [diaryId]: edited }, state: onDiarySealed(d.state, edited) };
}

/** 상대가 개봉 → 조립 권한 해제 */
export function actOpen(d: PreviewData, diaryId: string, opener: string): PreviewData {
  const diary = d.diaries[diaryId];
  if (!diary) return d;
  const opened = diary.openedAt ? diary : { ...diary, openedAt: d.clock, openedBy: opener };
  return { ...d, diaries: { ...d.diaries, [diaryId]: opened }, state: onDiaryOpened(d.state, diaryId, opener, d.clock) };
}

export function actAssemble(d: PreviewData, stage: number, by: string): PreviewData {
  return { ...d, state: assemble(d.state, stage, by, d.clock) };
}

export function actViewed(d: PreviewData, user: string, index: number, flag: keyof ViewFlags): PreviewData {
  return { ...d, state: markViewed(d.state, user, index, flag) };
}

export function actDesign(d: PreviewData, design: DesignId): PreviewData {
  return { ...d, state: setDesign(d.state, design) };
}

export function actCustom(d: PreviewData, patch: Partial<Customization>): PreviewData {
  return { ...d, state: setCustom(d.state, patch) };
}

export function actReady(d: PreviewData, user: string): PreviewData {
  return { ...d, state: setLaunchReady(d.state, user, d.clock) };
}

export function actLaunchViewed(d: PreviewData, user: string): PreviewData {
  return { ...d, state: markLaunchViewed(d.state, user) };
}

/**
 * 테스트 패널: 새 교환일기 수를 k 로 맞추기 (작성자 번갈아, 모두 개봉).
 * assembleUpTo 만큼 조립, 나머지는 작업대에 쌓인 미조립 부품.
 */
export function actSimulate(d: PreviewData, k: number, assembleUpTo: number, opts: { lastLocked?: boolean; markViewed?: boolean } = {}): PreviewData {
  let data = d;
  if (data.state.startedAt === null) data = actStart(data, data.state.design);
  // 이미 있는 것보다 적게는 줄일 수 없으므로(진행도 감소 없음) 새로 시작해서 다시 쌓는다
  if (data.state.credits.length > k) {
    const fresh = freshData();
    let s = { ...fresh, me: d.me, settings: d.settings };
    s = actStart(s, d.state.design);
    s.state = setCustom(s.state, d.state.custom);
    data = s;
  }
  while (data.state.credits.length < k) {
    const i = data.state.credits.length;
    const author = i % 2 ? HARIN : JIWOO;
    const r = actWriteSeal(data, author);
    data = r.data;
    const locked = opts.lastLocked && data.state.credits.length === k;
    if (!locked) data = actOpen(data, r.diaryId, author === JIWOO ? HARIN : JIWOO);
  }
  const target = Math.min(assembleUpTo, k, TOTAL_STAGES);
  for (let n = assembledUpTo(data.state) + 1; n <= target; n++) {
    data = actAssemble(data, n, n % 2 ? JIWOO : HARIN);
  }
  if (opts.markViewed !== false) {
    for (const c of data.state.credits) {
      for (const u of [JIWOO, HARIN]) {
        data = actViewed(data, u, c.index, 'crafted');
        data = actViewed(data, u, c.index, 'unboxed');
        if (c.assembledAt) data = actViewed(data, u, c.index, 'assembled');
        if (c.index > TOTAL_STAGES) data = actViewed(data, u, c.index, 'journey');
      }
    }
  }
  return data;
}

/** 발사 완료 상태 + 탐험 count 편 */
export function actJourney(d: PreviewData, count: number): PreviewData {
  let data = actSimulate(d, Math.max(30, count), 30);
  for (const u of [JIWOO, HARIN]) data = actReady(data, u);
  for (const u of [JIWOO, HARIN]) data = actLaunchViewed(data, u);
  return data;
}
