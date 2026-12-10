/**
 * 우리의 우주 — 진행도 상태 머신 (순수 함수, Firebase 비의존)
 *
 * 규칙
 * 1. '시작하기' 시점의 기존 일기(id 목록)를 기준점으로 저장하고, 그 뒤 새로 봉인된 교환일기만 카운트한다.
 *    감사일기·오늘의 질문(kind ≠ 'exchange')은 카운트하지 않는다.
 * 2. 교환일기 한 편 = 한 단계(credit). 같은 diaryId 는 단 한 번만 인정 (수정·중복 저장·재접속 무관).
 * 3. 봉인(seal) → 부품 제작. 상대방이 개봉(open) → 조립 권한 해제. 작성자 본인의 개봉은 해제가 아니다.
 * 4. 조립은 단계 순서대로, 해제된 부품을 두 사람 중 누구나 할 수 있다. 획득은 조립과 무관하게 계속 쌓인다.
 * 5. 애니메이션 감상 여부(viewed)는 사람별로 독립. 조립 상태(assembled)는 공유.
 * 6. 진행도는 줄어들지 않는다 (쉬는 날 불이익 없음).
 * 7. 30단계 조립 완료 → 각자 '발사 준비' → 두 사람 모두 준비하면 발사(launchedAt)는 단 한 번 기록.
 * 8. 31편째부터는 탐험 진행 (journey.ts).
 *
 * 모든 함수는 입력 state 를 바꾸지 않고 새 state 를 돌려준다. 변화가 없으면 같은 객체를 돌려준다(멱등).
 */
import { TOTAL_STAGES } from './stages';
import type { DesignId } from './stages';
import { DEFAULT_CUSTOM, type Customization } from './customization';

export type DiaryKind = 'exchange' | 'gratitude' | 'question';

export interface UniverseDiary {
  diaryId: string;
  authorId: string;
  kind: DiaryKind;
  /** 작성(봉인) 시각 ms */
  createdAt: number;
  /** 봉인되어 전달된 시각. 초안이면 null */
  sealedAt: number | null;
  openedAt: number | null;
  openedBy?: string | null;
  title?: string;
  content?: string;
  photos?: string[];
  editedAt?: number | null;
}

export interface Credit {
  diaryId: string;
  /** 1부터. 1~30 = 제작 단계, 31~ = 탐험 */
  index: number;
  authorId: string;
  sealedAt: number;
  unlockedAt: number | null;
  assembledAt: number | null;
  assembledBy: string | null;
}

export interface ViewFlags {
  /** 작성자: 부품 제작·포장 연출 */
  crafted?: boolean;
  /** 받는 사람: 배송·언박싱 연출 */
  unboxed?: boolean;
  /** 조립·작동 테스트 연출 */
  assembled?: boolean;
  /** 탐험 이벤트 연출 */
  journey?: boolean;
}

export interface UniverseState {
  version: 1;
  members: [string, string];
  startedAt: number | null;
  startedBy: string | null;
  baseline: { diaryIds: string[]; count: number } | null;
  credits: Credit[];
  viewed: Record<string, Record<number, ViewFlags>>;
  launch: { ready: Record<string, number | null>; launchedAt: number | null; viewed: Record<string, boolean> };
  design: DesignId;
  custom: Customization;
  planetName: string | null;
  /** 마지막으로 반영한 이벤트 키 (재접속 복구 진단용) */
  rev: number;
}

/** 서버/클라이언트 시계 오차 허용 (ms) */
export const CLOCK_SKEW_MS = 5 * 60 * 1000;

export function createState(members: [string, string], design: DesignId = 'B'): UniverseState {
  return {
    version: 1,
    members,
    startedAt: null,
    startedBy: null,
    baseline: null,
    credits: [],
    viewed: { [members[0]]: {}, [members[1]]: {} },
    launch: { ready: { [members[0]]: null, [members[1]]: null }, launchedAt: null, viewed: { [members[0]]: false, [members[1]]: false } },
    design,
    custom: { ...DEFAULT_CUSTOM },
    planetName: null,
    rev: 0,
  };
}

function bump(s: UniverseState): UniverseState {
  return { ...s, rev: s.rev + 1 };
}

/** 프로젝트 시작: 기존 일기 전부를 기준점으로 고정 (이미 시작했다면 변화 없음) */
export function startProject(s: UniverseState, userId: string, existingDiaryIds: string[], now: number): UniverseState {
  if (s.startedAt !== null) return s;
  if (!s.members.includes(userId)) return s;
  const ids = [...new Set(existingDiaryIds)];
  return bump({ ...s, startedAt: now, startedBy: userId, baseline: { diaryIds: ids, count: ids.length } });
}

export type CountReason = 'ok' | 'not_started' | 'not_exchange' | 'baseline' | 'before_start' | 'not_sealed' | 'already' | 'not_member';

/** 이 일기가 새 단계로 인정되는지 (이유 포함) */
export function countReason(s: UniverseState, d: UniverseDiary): CountReason {
  if (s.startedAt === null || !s.baseline) return 'not_started';
  if (!s.members.includes(d.authorId)) return 'not_member';
  if (d.kind !== 'exchange') return 'not_exchange';
  if (s.baseline.diaryIds.includes(d.diaryId)) return 'baseline';
  if (d.createdAt + CLOCK_SKEW_MS < s.startedAt) return 'before_start';
  if (d.sealedAt === null) return 'not_sealed';
  if (s.credits.some((c) => c.diaryId === d.diaryId)) return 'already';
  return 'ok';
}

/** 봉인 → 부품 제작 (멱등: 같은 diaryId 는 한 번만) */
export function onDiarySealed(s: UniverseState, d: UniverseDiary): UniverseState {
  if (countReason(s, d) !== 'ok') return s;
  const credit: Credit = {
    diaryId: d.diaryId,
    index: s.credits.length + 1,
    authorId: d.authorId,
    sealedAt: d.sealedAt as number,
    unlockedAt: null,
    assembledAt: null,
    assembledBy: null,
  };
  return bump({ ...s, credits: [...s.credits, credit] });
}

/** 상대방 개봉 → 조립 권한 해제. 작성자 본인의 개봉·중복 개봉은 무시 */
export function onDiaryOpened(s: UniverseState, diaryId: string, openerId: string, now: number): UniverseState {
  const i = s.credits.findIndex((c) => c.diaryId === diaryId);
  if (i < 0) return s;
  const c = s.credits[i];
  if (c.unlockedAt !== null) return s;
  if (openerId === c.authorId || !s.members.includes(openerId)) return s;
  const credits = s.credits.slice();
  credits[i] = { ...c, unlockedAt: now };
  return bump({ ...s, credits });
}

export function creditAt(s: UniverseState, index: number): Credit | null {
  return s.credits[index - 1] ?? null;
}

/** 연속으로 조립 완료된 마지막 단계 (0 = 아직 없음) */
export function assembledUpTo(s: UniverseState): number {
  let n = 0;
  for (const c of s.credits) {
    if (c.index > TOTAL_STAGES || c.assembledAt === null) break;
    n = c.index;
  }
  return n;
}

export type AssembleBlock = 'ok' | 'not_acquired' | 'locked' | 'already' | 'out_of_order' | 'not_member' | 'beyond';

export function canAssemble(s: UniverseState, stage: number, userId: string): AssembleBlock {
  if (!s.members.includes(userId)) return 'not_member';
  if (stage > TOTAL_STAGES) return 'beyond';
  const c = creditAt(s, stage);
  if (!c) return 'not_acquired';
  if (c.unlockedAt === null) return 'locked';
  if (c.assembledAt !== null) return 'already';
  if (stage > 1 && creditAt(s, stage - 1)?.assembledAt == null) return 'out_of_order';
  return 'ok';
}

/** 조립 (공유 상태). 조립한 사람은 바로 감상한 것으로 표시 */
export function assemble(s: UniverseState, stage: number, userId: string, now: number): UniverseState {
  if (canAssemble(s, stage, userId) !== 'ok') return s;
  const credits = s.credits.slice();
  credits[stage - 1] = { ...credits[stage - 1], assembledAt: now, assembledBy: userId };
  const next = { ...s, credits };
  return bump(markViewed(next, userId, stage, 'assembled'));
}

/** 작업대 위 미조립 부품 (획득 순서) — 해제된 것과 아직 잠긴 것 모두 */
export function workbenchQueue(s: UniverseState): Credit[] {
  return s.credits.filter((c) => c.index <= TOTAL_STAGES && c.assembledAt === null);
}

/** 지금 조립할 수 있는 다음 단계 (없으면 null) */
export function nextAssemblable(s: UniverseState, userId: string): number | null {
  const n = assembledUpTo(s) + 1;
  return canAssemble(s, n, userId) === 'ok' ? n : null;
}

export function markViewed(s: UniverseState, userId: string, index: number, flag: keyof ViewFlags): UniverseState {
  const mine = s.viewed[userId] ?? {};
  if (mine[index]?.[flag]) return s;
  return {
    ...s,
    viewed: { ...s.viewed, [userId]: { ...mine, [index]: { ...mine[index], [flag]: true } } },
  };
}

export type PendingShow =
  | { type: 'crafted'; index: number }
  | { type: 'unbox'; index: number }
  | { type: 'assembled'; index: number; by: string }
  | { type: 'launch' }
  | { type: 'journey'; index: number };

/**
 * 이 사용자가 아직 보지 못한 연출 목록 (재접속 시 처음부터 감상)
 * - 작성자: 제작·포장 / 받는 사람: 개봉 이후 언박싱 / 상대가 조립한 부품: 조립 연출 다시 보기
 */
export function pendingShows(s: UniverseState, userId: string): PendingShow[] {
  const out: PendingShow[] = [];
  const v = s.viewed[userId] ?? {};
  for (const c of s.credits) {
    const f = v[c.index] ?? {};
    if (c.index <= TOTAL_STAGES) {
      if (c.authorId === userId && !f.crafted) out.push({ type: 'crafted', index: c.index });
      if (c.authorId !== userId && c.unlockedAt !== null && !f.unboxed) out.push({ type: 'unbox', index: c.index });
      if (c.assembledAt !== null && c.assembledBy !== userId && !f.assembled) out.push({ type: 'assembled', index: c.index, by: c.assembledBy as string });
    } else if (s.launch.launchedAt !== null && c.unlockedAt !== null && !f.journey) {
      out.push({ type: 'journey', index: c.index });
    }
  }
  if (s.launch.launchedAt !== null && !s.launch.viewed[userId]) out.splice(0, 0, { type: 'launch' });
  return out;
}

// ───────────────────────── 발사 ─────────────────────────

export function canGetReady(s: UniverseState, userId: string): boolean {
  return s.members.includes(userId) && assembledUpTo(s) >= TOTAL_STAGES && s.launch.launchedAt === null;
}

export function setLaunchReady(s: UniverseState, userId: string, now: number): UniverseState {
  if (!canGetReady(s, userId) || s.launch.ready[userId]) return s;
  const ready = { ...s.launch.ready, [userId]: now };
  let next: UniverseState = { ...s, launch: { ...s.launch, ready } };
  // 두 사람 모두 준비 → 발사 기록 (단 한 번)
  if (s.members.every((m) => ready[m])) {
    next = { ...next, launch: { ...next.launch, launchedAt: now } };
  }
  return bump(next);
}

export function bothReady(s: UniverseState): boolean {
  return s.members.every((m) => !!s.launch.ready[m]);
}

export function markLaunchViewed(s: UniverseState, userId: string): UniverseState {
  if (s.launch.launchedAt === null || s.launch.viewed[userId]) return s;
  return { ...s, launch: { ...s.launch, viewed: { ...s.launch.viewed, [userId]: true } } };
}

// ───────────────────────── 탐험 ─────────────────────────

/** 누적 신규 일기 수(해제 여부 무관, 진행도 표시용) */
export function newDiaryCount(s: UniverseState): number {
  return s.credits.length;
}

/** 탐험 진행 = 발사 후, 상대가 개봉한(해제된) 신규 일기 수 기준 */
export function journeyCount(s: UniverseState): number {
  if (s.launch.launchedAt === null) return 0;
  let n = TOTAL_STAGES;
  for (const c of s.credits) {
    if (c.index <= TOTAL_STAGES) continue;
    if (c.unlockedAt === null) break;
    n = c.index;
  }
  return n;
}

export function setPlanetName(s: UniverseState, name: string): UniverseState {
  const clean = name.trim().slice(0, 16);
  if (!clean || journeyCount(s) < 365) return s;
  return bump({ ...s, planetName: clean });
}

// ───────────────────────── 추억 연결 · 봉인 보호 ─────────────────────────

export interface PartMemory {
  index: number;
  acquiredAt: number;
  assembledAt: number | null;
  authorId: string;
  assembledBy: string | null;
  /** 봉인된 상대 일기면 true — 제목·내용·사진을 내보내지 않는다 */
  sealed: boolean;
  title: string | null;
  content: string | null;
  photos: string[];
}

/** 부품 카드용 일기 정보. 봉인된 일기의 내용·사진은 작성자 본인 외에는 절대 노출하지 않는다 */
export function partMemory(s: UniverseState, index: number, viewerId: string, diaries: Record<string, UniverseDiary>): PartMemory | null {
  const c = creditAt(s, index);
  if (!c) return null;
  const d = diaries[c.diaryId];
  const isAuthor = c.authorId === viewerId;
  const opened = !!d && d.openedAt !== null && d.openedBy !== c.authorId;
  const visible = !!d && (isAuthor || opened || c.unlockedAt !== null);
  return {
    index,
    acquiredAt: c.sealedAt,
    assembledAt: c.assembledAt,
    authorId: c.authorId,
    assembledBy: c.assembledBy,
    sealed: !visible,
    title: visible ? d?.title ?? null : null,
    content: visible ? d?.content ?? null : null,
    photos: visible ? d?.photos ?? [] : [],
  };
}

export function setDesign(s: UniverseState, design: DesignId): UniverseState {
  if (s.design === design) return s;
  return bump({ ...s, design });
}

export function setCustom(s: UniverseState, patch: Partial<Customization>): UniverseState {
  return bump({ ...s, custom: { ...s.custom, ...patch } });
}
