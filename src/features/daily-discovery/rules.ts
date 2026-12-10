import type {
  DiscoveryAnswer,
  DiscoveryAnswerDraft,
  DiscoveryDayRecord,
  DiscoveryQuestion,
  MyProgress,
  PartnerProgress,
} from './types';
import { getDiscoveryArrivalMs, getDiscoveryCycleKey } from './schedule';

/**
 * 오늘의 질문 공개 규칙 (순수 함수, 저장소와 무관)
 */

export function isDiscoveryRevealed(day: DiscoveryDayRecord | null | undefined): boolean {
  return Boolean(day?.revealedAt);
}

export function getMyProgress(day: DiscoveryDayRecord | null | undefined, myId: string): MyProgress {
  const a = day?.answers[myId];
  if (!a) return 'WAITING';
  return a.status === 'SKIPPED' ? 'SKIPPED' : 'SEALED';
}

/** 개봉 전 상대방 상태: 완료 여부만 (건너뛴 경우에도 '완료'로만 표시해 내용을 유추할 수 없게 한다) */
export function getPartnerProgress(day: DiscoveryDayRecord | null | undefined, partnerId: string): PartnerProgress {
  return day?.answers[partnerId] ? 'DONE' : 'WAITING';
}

/**
 * 시청자가 볼 수 있는 상대방 답변
 * - 공개 전: 항상 null (서버/클라이언트 어디서든 이 함수를 거쳐 노출)
 * - 공개 후: 상대방 답변 (미답변이면 null)
 */
export function getVisiblePartnerAnswer(
  day: DiscoveryDayRecord | null | undefined,
  partnerId: string
): DiscoveryAnswer | null {
  if (!day || !isDiscoveryRevealed(day)) return null;
  return day.answers[partnerId] ?? null;
}

/** 공개 이후에는 답변을 새로 제출할 수 없다 (상대 답을 본 뒤 답하는 것을 막아 '동시 공개'를 지킨다) */
export function canAnswerDiscovery(day: DiscoveryDayRecord | null | undefined, myId: string): boolean {
  if (!day) return false;
  if (isDiscoveryRevealed(day)) return false;
  return !day.answers[myId];
}

export interface RevealableDiary {
  diaryId: string;
  discoveryDateKey?: string | null;
}

/**
 * 일기 개봉 시 호출: 해당 일기가 연결된 날짜의 답변을 동시에 공개한다.
 * - 일기 작성/전송 시에는 호출하지 않는다. 이미 공개된 경우 그대로 반환한다.
 * - 질문 도착(08:00) 전에 개봉한 경우에는 공개하지 않는다. (운영 정책 1)
 */
export function revealDiscoveryOnDiaryOpen(
  day: DiscoveryDayRecord | null | undefined,
  diary: RevealableDiary,
  openedAtIso: string
): DiscoveryDayRecord | null {
  if (!day || !diary.discoveryDateKey || day.dateKey !== diary.discoveryDateKey) return day ?? null;
  if (day.revealedAt) return day;
  const openedMs = Date.parse(openedAtIso);
  if (Number.isFinite(openedMs) && openedMs < getDiscoveryArrivalMs(day.dateKey)) return day;
  return { ...day, revealedAt: openedAtIso, revealedByDiaryId: diary.diaryId };
}

/** 두 사람 모두 답(봉인 또는 건너뛰기)했는지. 답변 상태는 방 멤버(최대 2명)별로 하나씩만 기록된다. */
export function isFullyAnswered(day: Pick<DiscoveryDayRecord, 'answers'> | null | undefined): boolean {
  return Object.keys(day?.answers ?? {}).length >= 2;
}

export interface RevealSelection {
  /** 개봉한 일기에 직접 연결된 날짜 */
  linked: string | null;
  /** 일기가 없거나 개봉되지 않아 봉인돼 있던 지난 날짜 (다음 일기 개봉 때 함께 공개, 운영 정책 2) */
  carryOver: string[];
}

/**
 * 일기 개봉 시 함께 공개할 날짜를 고른다 (순수 함수).
 * - linked: 일기에 연결된 날짜 (질문이 이미 도착한 경우만)
 * - carryOver: 아직 공개되지 않은 지난 날짜 중 답변이 하나 이상 있고, 아직 개봉되지 않은 일기가 연결돼 있지 않은 날
 *   (오늘 진행 중인 질문은 제외: 아직 답할 수 있어야 하므로. 단 두 사람이 모두 답한 경우는 포함)
 */
export function selectDaysToRevealOnDiaryOpen(
  days: DiscoveryDayRecord[],
  diary: RevealableDiary,
  openedMs: number,
  /** 아직 개봉되지 않은(다른) 일기가 연결된 날짜들 */
  pendingDiaryDateKeys: Iterable<string> = []
): RevealSelection {
  const pending = new Set(pendingDiaryDateKeys);
  const activeKey = getDiscoveryCycleKey(openedMs);
  let linked: string | null = null;
  const carryOver: string[] = [];
  for (const d of days) {
    if (!d || d.revealedAt) continue;
    if (getDiscoveryArrivalMs(d.dateKey) > openedMs) continue;
    if (d.dateKey === diary.discoveryDateKey) {
      linked = d.dateKey;
      continue;
    }
    // 진행 중인 날은 아직 답할 수 있어야 하므로 제외한다. 단, 두 사람이 이미 모두 답했다면 더 답할 사람이 없으므로 포함한다.
    if (d.dateKey >= activeKey && !isFullyAnswered(d)) continue;
    if (pending.has(d.dateKey)) continue;
    const hasAnswer = Object.values(d.answers ?? {}).some((a) => a?.status === 'SEALED');
    if (hasAnswer) carryOver.push(d.dateKey);
  }
  carryOver.sort();
  return { linked, carryOver };
}

/**
 * 질문 봉투 개봉 여부 (사용자별)
 * - 내가 봉투를 연 기록이 있거나, 이미 답/건너뛰기를 했다면 개봉된 것으로 본다.
 * - 상대방의 개봉 여부와는 무관하며, 답변 공개(isDiscoveryRevealed)와도 별개다.
 */
export function isQuestionOpenedBy(day: DiscoveryDayRecord | null | undefined, memberId: string): boolean {
  if (!day) return false;
  return Boolean(day.questionOpenedAt?.[memberId]) || Boolean(day.answers[memberId]);
}

/** 내 질문 봉투만 개봉 처리 (답변 공개 상태·상대방 기록은 건드리지 않는다). 이미 열었다면 그대로 반환 */
export function markQuestionOpened(day: DiscoveryDayRecord, memberId: string, openedAtIso: string): DiscoveryDayRecord {
  if (day.questionOpenedAt?.[memberId]) return day;
  return { ...day, questionOpenedAt: { ...(day.questionOpenedAt ?? {}), [memberId]: openedAtIso } };
}

export const DISCOVERY_TEXT_MAX = 300;
/** 선택 첨부 사진 최대 장수 */
export const DISCOVERY_MAX_PHOTOS = 2;

/** 링크 정규화: http(s)만 허용, 스킴이 없으면 https:// 부여. 잘못된 형식이면 null */
export function normalizeDiscoveryLink(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function getLinkHostLabel(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return link;
  }
}

/**
 * 제출 가능 여부: 모든 질문은 텍스트 답변만으로 제출 가능하며, 사진·링크는 선택 사항이다.
 */
export function validateDiscoveryDraft(
  _question: DiscoveryQuestion,
  draft: DiscoveryAnswerDraft
): { ok: boolean; message?: string } {
  const text = draft.text.trim();
  if (!text) return { ok: false, message: '답변을 적어주세요.' };
  if (text.length > DISCOVERY_TEXT_MAX) {
    return { ok: false, message: `${DISCOVERY_TEXT_MAX}자 이내로 적어주세요.` };
  }
  if (draft.photos.length > DISCOVERY_MAX_PHOTOS) {
    return { ok: false, message: `사진은 최대 ${DISCOVERY_MAX_PHOTOS}장까지 담을 수 있어요.` };
  }
  return { ok: true };
}

export function buildDiscoveryAnswer(
  memberId: string,
  draft: DiscoveryAnswerDraft | null,
  nowIso: string
): DiscoveryAnswer {
  if (!draft) {
    return { memberId, status: 'SKIPPED', text: '', photos: [], link: null, sealedAt: nowIso };
  }
  return {
    memberId,
    status: 'SEALED',
    text: draft.text.trim(),
    photos: draft.photos.slice(0, DISCOVERY_MAX_PHOTOS),
    link: draft.link,
    sealedAt: nowIso,
  };
}

export interface OpenedDiaryMeta {
  diaryId: string;
  /** 연결된 질문 날짜 (04:00 일기 주기 기준) */
  linkedKey: string | null;
  /** 개봉 시각 (ISO) */
  openedAt: string;
}

export interface RecoverTarget {
  dateKey: string;
  diaryId: string;
}

/**
 * 복구: 이미 개봉된 편지가 있는데도 공개되지 않은 날짜를 찾는다 (순수 함수).
 * 두 사람이 모두 답한 날만 대상이다. 그래서 공개해도 누군가의 답변 기회를 빼앗지 않는다.
 * 일기 개봉 시 공개 규칙(selectDaysToRevealOnDiaryOpen)을 그대로 따른다:
 * - 그날에 연결된 편지가 질문 도착(08:00) 이후 개봉됐거나,
 * - 두 사람이 모두 답한 뒤 다른 편지가 개봉됐고, 그날에 연결된 개봉 전 편지가 없을 때.
 * 질문 도착 전에 개봉된 편지는 공개 근거가 되지 않는다.
 */
export function selectDaysToRecover(
  days: DiscoveryDayRecord[],
  opened: OpenedDiaryMeta[],
  pendingDiaryDateKeys: Iterable<string> = []
): RecoverTarget[] {
  const pending = new Set(pendingDiaryDateKeys);
  const out: RecoverTarget[] = [];
  for (const d of days) {
    if (!d || d.revealedAt || !isFullyAnswered(d)) continue;
    const arrival = getDiscoveryArrivalMs(d.dateKey);
    const lastAnswerMs = Math.max(
      ...Object.values(d.answers).map((a) => {
        const t = Date.parse(a?.sealedAt ?? '');
        return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
      })
    );
    const valid = opened
      .map((o) => ({ ...o, ms: Date.parse(o.openedAt) }))
      .filter((o) => Number.isFinite(o.ms) && o.ms >= arrival)
      .sort((a, b) => a.ms - b.ms);
    const linked = valid.find((o) => o.linkedKey === d.dateKey);
    const after = pending.has(d.dateKey) ? undefined : valid.find((o) => o.ms >= lastAnswerMs);
    const pick = linked ?? after;
    if (pick) out.push({ dateKey: d.dateKey, diaryId: pick.diaryId });
  }
  return out.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}
