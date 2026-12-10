/**
 * [프리뷰 전용] 감사일기 로컬 상태 (가상 커플 · localStorage · Firebase 미사용)
 * 시계는 오늘의 질문 프리뷰와 같은 시뮬레이션 시계(PreviewState.clockOffsetMs)를 쓴다.
 */
import {
  addDaysToDateKey,
} from '@/features/daily-discovery/schedule';
import {
  createGratitudeWeek,
  getGratitudeArrivalMs,
  getLatestArrivedWeekKey,
  markGratitudeOpened,
  newGratitudeItemId,
  sealGratitude,
  type GratitudeDraft,
  type GratitudeItem,
  type GratitudeWeek,
} from '@/features/weekly-gratitude';
import { buildSamplePhoto } from '../daily-discovery/samples';
import { PREVIEW_MEMBERS, type MemberKey } from '../daily-discovery/previewStore';

export interface GratitudePreviewState {
  version: 1;
  weeks: Record<string, GratitudeWeek>;
  /** `${weekKey}:${memberId}` → 봉인 전 초안 */
  drafts: Record<string, GratitudeDraft>;
}

const KEY = 'warmth_preview_weekly_gratitude_v1';
const MEMBER_IDS: [string, string] = [PREVIEW_MEMBERS.A.id, PREVIEW_MEMBERS.B.id];
export const draftKey = (weekKey: string, memberId: string) => `${weekKey}:${memberId}`;

export function emptyGratitudeState(): GratitudePreviewState {
  return { version: 1, weeks: {}, drafts: {} };
}

export function loadGratitudeState(): GratitudePreviewState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as GratitudePreviewState;
      if (s?.version === 1 && s.weeks && s.drafts) return s;
    }
  } catch {}
  return emptyGratitudeState();
}

export function saveGratitudeState(s: GratitudePreviewState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

export function clearGratitudeState() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/** 가장 최근 도착한 주의 노트를 만든다 (이미 있으면 그대로) */
export function ensureArrivedWeek(s: GratitudePreviewState, nowMs: number): GratitudePreviewState {
  const key = getLatestArrivedWeekKey(nowMs);
  if (s.weeks[key]) return s;
  return { ...s, weeks: { ...s.weeks, [key]: createGratitudeWeek(key, nowMs) } };
}

export function openGratitudeNote(s: GratitudePreviewState, weekKey: string, memberId: string, nowMs: number): GratitudePreviewState {
  const w = s.weeks[weekKey];
  if (!w) return s;
  const next = markGratitudeOpened(w, memberId, new Date(nowMs).toISOString());
  return next === w ? s : { ...s, weeks: { ...s.weeks, [weekKey]: next } };
}

export function saveGratitudeDraft(
  s: GratitudePreviewState,
  weekKey: string,
  memberId: string,
  items: GratitudeItem[],
  nowMs: number
): GratitudePreviewState {
  if (s.weeks[weekKey]?.entries[memberId]) return s;
  return { ...s, drafts: { ...s.drafts, [draftKey(weekKey, memberId)]: { items, updatedAt: new Date(nowMs).toISOString() } } };
}

export function sealGratitudeAs(
  s: GratitudePreviewState,
  weekKey: string,
  memberId: string,
  items: GratitudeItem[],
  nowMs: number
): { state: GratitudePreviewState; error?: string; revealedNow?: boolean } {
  const w = s.weeks[weekKey];
  if (!w) return { state: s, error: '감사 노트를 찾을 수 없어요.' };
  const r = sealGratitude(w, memberId, items, nowMs, MEMBER_IDS);
  if (r.error) return { state: s, error: r.error };
  const drafts = { ...s.drafts };
  delete drafts[draftKey(weekKey, memberId)];
  return { state: { ...s, weeks: { ...s.weeks, [weekKey]: r.week }, drafts }, revealedNow: r.revealedNow };
}

/** 내가 아직 봉인하지 않은 지난 주 (현재 주 제외, 오래된 순) */
export function listOlderPendingWeeks(s: GratitudePreviewState, memberId: string, currentWeekKey: string): string[] {
  return Object.keys(s.weeks)
    .filter((k) => k < currentWeekKey && !s.weeks[k].entries[memberId])
    .sort();
}

// ── 샘플 ──────────────────────────────────────────────

const POOL: Record<MemberKey, string[]> = {
  A: [
    '점심에 먹은 김치찌개가 유난히 맛있었다',
    '퇴근길 하늘이 분홍빛이었다',
    '미뤄두던 보고서를 드디어 끝냈다',
    '엄마랑 오랜만에 긴 통화를 했다',
    '감기 기운이 하루 만에 나았다',
    '친구가 내 생일을 먼저 기억해줬다',
    '아침 러닝 5km를 처음으로 쉬지 않고 뛰었다',
    '하린이 회사 앞까지 우산을 들고 와줬다',
    '새로 산 원두가 생각보다 훨씬 고소했다',
    '주말에 늦잠을 실컷 잤다',
    '동네 빵집 소금빵이 막 나온 참이었다',
    '팀장님께 아이디어 칭찬을 들었다',
  ],
  B: [
    '비 오는 날 창가에서 책을 읽었다',
    '할머니가 보내주신 귤이 정말 달았다',
    '요가 수업에서 처음으로 균형을 잡았다',
    '지우가 내가 좋아하는 노래를 기억해줬다',
    '출근길 지하철에서 앉아서 갔다',
    '오래 고민하던 이사 문제를 결정했다',
    '고양이가 처음으로 무릎에 올라왔다',
    '친구들과 오랜만에 밤새 수다를 떨었다',
    '아침 햇살이 방 안 가득 들어왔다',
    '몸이 가벼워서 계단으로 6층까지 올라갔다',
    '동생이 취업 소식을 전해줬다',
    '혼자 만든 파스타가 성공적이었다',
  ],
};

let poolCursor = 0;
export function sampleGratitudeItems(member: MemberKey, count: number, withPhoto: boolean, seed: string): GratitudeItem[] {
  const pool = POOL[member];
  return Array.from({ length: count }, (_, i) => {
    const text = pool[(poolCursor + i * 5 + seed.length) % pool.length];
    return {
      id: newGratitudeItemId(),
      text,
      photo: withPhoto && i === 0 ? { src: buildSamplePhoto(`${seed}-${member}-${i}`) } : null,
    };
  }).filter((it, i, arr) => arr.findIndex((x) => x.text === it.text) === i);
}

/** 테스트 패널: 상대방(또는 지정 멤버)이 샘플 감사일기를 봉인 */
export function sealSampleAs(
  s: GratitudePreviewState,
  weekKey: string,
  member: MemberKey,
  nowMs: number,
  withPhoto: boolean
) {
  poolCursor += 1;
  return sealGratitudeAs(s, weekKey, PREVIEW_MEMBERS[member].id, sampleGratitudeItems(member, 3 + (poolCursor % 2), withPhoto, weekKey), nowMs);
}

/**
 * 지난 감사일기 샘플 (현재 주 이전 8주). 이미 있는 주는 건드리지 않는다.
 * 대부분 함께 공개, 일부는 한쪽만 봉인 / 둘 다 미작성 / 사진 포함
 */
export function seedGratitudeSamples(s: GratitudePreviewState, nowMs: number): { state: GratitudePreviewState; added: number } {
  const current = getLatestArrivedWeekKey(nowMs);
  const weeks = { ...s.weeks };
  let added = 0;
  const plan: ('BOTH' | 'BOTH_PHOTO' | 'ONLY_A' | 'ONLY_B' | 'NONE')[] = [
    'BOTH_PHOTO',
    'BOTH',
    'ONLY_B',
    'BOTH',
    'BOTH_PHOTO',
    'NONE',
    'ONLY_A',
    'BOTH',
  ];
  plan.forEach((kind, i) => {
    const key = addDaysToDateKey(current, -7 * (i + 1));
    if (weeks[key]) return;
    let w = createGratitudeWeek(key, getGratitudeArrivalMs(key));
    const sealAt = (h: number) => getGratitudeArrivalMs(key) + h * 3600000;
    const sealOne = (m: MemberKey, h: number, photo: boolean) => {
      poolCursor += 3;
      const r = sealGratitude(w, PREVIEW_MEMBERS[m].id, sampleGratitudeItems(m, 2 + ((i + (m === 'A' ? 1 : 2)) % 3), photo, key), sealAt(h), MEMBER_IDS);
      w = r.week;
    };
    if (kind === 'BOTH' || kind === 'BOTH_PHOTO') {
      sealOne('A', 3 + i, kind === 'BOTH_PHOTO');
      sealOne('B', 20 + i, kind === 'BOTH_PHOTO');
    } else if (kind === 'ONLY_A') sealOne('A', 5, false);
    else if (kind === 'ONLY_B') sealOne('B', 30, true);
    weeks[key] = w;
    added += 1;
  });
  return { state: { ...s, weeks }, added };
}
